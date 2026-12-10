'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Books } = require('../acc/core');
const PR = require('../acc/payroll');
const BUD = require('../acc/budget');

/* A small made-up Lista de Raya with the same layout as CONTPAQi's (no real people). */
const H = ['Código', 'Empleado', 'Sueldo', 'Séptimo día', 'Bono de Despensa', 'Vacaciones a tiempo', '*TOTAL* *PERCEPCIONES*',
  'Ret. Cesantia', 'Subs al Empleo acreditado', 'I.S.R. (mes)', 'I.M.S.S.', 'Fondo de ahorro de Empleado', 'Cafeteria', 'Infonavit CF correspondiente', '*TOTAL* *DEDUCCIONES*', '*NETO*',
  'Invalidez y Vida', 'I.M.S.S. empresa', '2% Fondo retiro SAR (8)', '2% Impuesto estatal', 'Infonavit empresa', '*TOTAL* *OBLIGACIONES*'];
const emp = (code, name, sueldo, vac) => {
  const sep = sueldo / 6, perc = sueldo + sep + vac, isr = Math.round(perc * 0.08 * 100) / 100, imss = 50, fondo = 100, caf = 80;
  const ded = isr + imss + fondo + caf, neto = Math.round((perc - ded) * 100) / 100;
  return [code, name, sueldo, sep, 250, vac, perc, 30, -20, isr, imss, fondo, caf, 999, ded, neto, 40, 400, 60, perc * 0.02, 120, 400 + 60 + perc * 0.02 + 120];
};
const ROWS = [
  ['CONTPAQi'], ['Nóminas®', 'GRUPO DE PRUEBA'],
  [null, 'Lista de Raya (forma tabular)', null, null, null, null, 'Fecha: 26/Nov/2026'],
  [null, 'Periodo 48 al 48 Semanal del 16/11/2026 al 22/11/2026'], [],
  H, ['    Reg. Pat. IMSS:  X1'], ['Departamento 1 MONCLOVA'],
  emp('001', 'PERSONA UNO', 2100, 0), emp('002', 'PERSONA DOS', 1800, 600), ['Total Depto'],
  ['Departamento 4 JUAREZ'], emp('010', 'PERSONA TRES', 2400, 0), ['Total Depto'],
  ['Departamento 5 ADMINISTRATIVO'], emp('020', 'PERSONA CUATRO', 5000, 0), ['Total Depto'],
];

test('lee la lista de raya, detecta lo pagado fuera del neto y arma una póliza que cuadra', () => {
  const P = PR.parseRows(ROWS);
  assert.strictEqual(P.meta.from, '2026-11-16'); assert.strictEqual(P.meta.to, '2026-11-22'); assert.strictEqual(P.meta.fileDate, '2026-11-26'); assert.strictEqual(P.meta.periodNo, 48);
  assert.strictEqual(P.employees.length, 4); assert.deepStrictEqual([...new Set(P.employees.map(e => e.dept))], ['MONCLOVA', 'JUAREZ', 'ADMINISTRATIVO']);
  const out = PR.outsideCols(P); assert.deepStrictEqual(out.map(k => P.header[k]), ['Bono de Despensa']);
  const L = PR.journalLines(P, out);
  const dr = L.reduce((a, l) => a + l.debit, 0), cr = L.reduce((a, l) => a + l.credit, 0);
  assert.ok(Math.abs(dr - cr) < 0.01, `cuadra ${dr} vs ${cr}`);
  assert.ok(!L.some(l => /revisar/.test(l.label)), 'no quedan deducciones por revisar');
  assert.ok(L.find(l => l.account === '601.15.01' && l.debit === 1000)); // despensa 4 × 250
  assert.ok(L.find(l => l.account === '403.01.01' && l.credit === 320)); // cafetería
});

test('sincroniza con Contabilidad: póliza, gasto por planta y presupuesto', () => {
  const books = new Books(fs.mkdtempSync(path.join(os.tmpdir(), 'nom-')));
  const N = books.payroll = PR(books);
  const r = N.load(ROWS, 'raya.xlsx', null, 'prueba');
  const per = r.period;
  assert.strictEqual(per.entryState, 'posted');
  assert.strictEqual(per.depts.find(d => d.name === 'MONCLOVA').plant, 'Versigent');
  assert.strictEqual(per.depts.find(d => d.name === 'ADMINISTRATIVO').plant, N.ADMIN);
  assert.strictEqual(per.depts.find(d => d.name === 'JUAREZ').plant, 'MTC'); // JUAREZ = MTC Juárez (Allan, Dec 10 2026)
  assert.strictEqual(N.plantFor('JUAREZ AUTOKABEL'), 'ONE'); assert.strictEqual(N.plantFor('GUADALAJARA'), N.SKIP);
  const cost = per.totals.cost;
  assert.ok(Math.abs(cost - (per.totals.perc + per.totals.fuera + per.totals.obl)) < 0.01);
  // P&L shows the payroll expense
  const tb = books.balances('2026-11-01', '2026-11-30');
  assert.ok(tb['601.01.01'].debit > 0 && tb['210.01.01'].credit === per.totals.neto);
  // gasto por planta
  const bp = N.byPlant('2026-11-01', '2026-11-30');
  assert.ok(Math.abs(bp.reduce((a, g) => a + g.cost, 0) - cost) < 0.01);
  N.setMap('JUAREZ', 'MTC', 'prueba');
  assert.ok(N.byPlant('2026-11-01', '2026-11-30').some(g => g.plant === 'MTC'));
  // presupuesto: neto + vales in the week it is paid (26 nov)
  const rep = BUD.report(books, '2026-11-26');
  const mon = rep.sites.find(s => s.id === 'monclova').rows.find(x => x.cat === 'nomina');
  const d = per.depts.find(x => x.name === 'MONCLOVA');
  assert.strictEqual(mon.payroll, Math.round((d.neto + d.fuera) * 100) / 100);
  assert.ok(rep.sites.find(s => s.id === 'admin'));
  // pay, replace keeps the payment, delete cancels both pólizas
  N.pay(per.id, { date: '2026-11-27', bankId: 'b1' }, 'prueba');
  assert.strictEqual(books.balances('2026-11-01', '2026-11-30')['210.01.01'].debit, per.totals.neto);
  const again = N.load(ROWS, 'raya.xlsx', null, 'prueba');
  assert.ok(again.replaced && again.period.paid);
  assert.strictEqual(books.db.entries.filter(e => e.state === 'posted' && e.source === 'nomina').length, 2);
  N.remove(per.id, 'prueba');
  assert.strictEqual(books.db.entries.filter(e => e.state === 'posted' && e.source === 'nomina').length, 0);
});

test('avisa si no es una lista de raya', () => {
  assert.throws(() => PR.parseRows([['Hola'], ['Nombre', 'Monto']]), /lista de raya/i);
});
