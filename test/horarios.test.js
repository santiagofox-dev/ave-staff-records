'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'), fs = require('fs'), path = require('path');
const ExcelJS = require('exceljs');
const H = require('../horarios');
const S = t => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };

test('meal type by registration time, both ends included', () => {
  const cases = { '06:49:59': 'Fuera de horario', '06:50': 'Desayuno', '09:45:59': 'Desayuno', '09:46': 'Fuera de horario', '11:20': 'Comida', '16:50': 'Comida',
    '16:55': 'Fuera de horario', '17:00': 'Cena', '20:30': 'Cena', '21:00': 'Fuera de horario', '21:30': 'Colación', '23:59': 'Colación', '00:00:30': 'Colación',
    '00:01': 'Fuera de horario', '02:00': 'TT', '03:00': 'TT', '03:01': 'Fuera de horario' };
  for (const [t, want] of Object.entries(cases)) assert.strictEqual(H.classify(S(t)), want, t);
  assert.strictEqual(H.classify(null), '');
});

test('adds "Tipo de comida" to the sheet and a summary by day', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Registros');
  ws.addRow(['Gafete', 'Nombre', 'Fecha', 'Hora']);
  ws.addRow([101, 'ANA', new Date(Date.UTC(2026, 10, 30)), '07:15']);
  ws.addRow([102, 'LUIS', new Date(Date.UTC(2026, 10, 30)), 0.5]); // 12:00 as an Excel time
  ws.addRow([103, 'EVA', '12/01/2026', '10:30 PM']); // text date, 22:30
  ws.addRow([104, 'JOSE', '12/01/2026', '02:30']);
  ws.addRow([105, 'MARA', '12/01/2026', '10:15']);
  const f = path.join(os.tmpdir(), 'horarios-test.xlsx'); await wb.xlsx.writeFile(f);
  const { wb: out, summary } = await H.processFile(f);
  const col = out.getWorksheet('Registros').getColumn(5).values.slice(1);
  assert.deepStrictEqual(col, ['Tipo de comida', 'Desayuno', 'Comida', 'Colación', 'TT', 'Fuera de horario']);
  assert.strictEqual(summary.rows, 5); assert.strictEqual(summary.totals.Comida, 1);
  assert.ok(out.getWorksheet('Resumen por horario'));
  fs.rmSync(f, { force: true });
});

test('a combined "Fecha y hora" column works too', async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Hoja1');
  ws.addRow(['ID', 'Fecha y hora']);
  ws.addRow([1, new Date(Date.UTC(2026, 10, 30, 18, 5))]);
  ws.addRow([2, '30/11/2026 08:00']);
  const f = path.join(os.tmpdir(), 'horarios-test2.xlsx'); await wb.xlsx.writeFile(f);
  const { wb: out } = await H.processFile(f);
  assert.deepStrictEqual(out.getWorksheet('Hoja1').getColumn(3).values.slice(1), ['Tipo de comida', 'Cena', 'Desayuno']);
  fs.rmSync(f, { force: true });
});

test('custom time frames and a No registrados Excel counted too', async () => {
  const mk = async (rows, name) => { const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Hoja1'); rows.forEach(r => ws.addRow(r)); const f = path.join(os.tmpdir(), name); await wb.xlsx.writeFile(f); return f; };
  const main = await mk([['Gafete', 'Fecha', 'Hora'], [1, new Date(Date.UTC(2026, 10, 23)), '07:00'], [2, new Date(Date.UTC(2026, 10, 23)), '10:00']], 'hor-main.xlsx');
  const nr = await mk([['Fecha', 'Hora', 'Motivo', 'Servicio', 'Terminal', 'Código'], [new Date(Date.UTC(2026, 10, 23)), '12:54:14', 'COMENSAL NO REGISTRADO', 'UNICO', 'T01', '196'], [new Date(Date.UTC(2026, 10, 24)), '09:06:19', 'COMENSAL NO REGISTRADO', 'UNICO', 'T01', '61897']], 'hor-nr.xlsx');
  const ranges = H.cleanRanges([{ label: 'Desayuno', from: '06:00', to: '10:30' }, { label: 'Comida', from: '11:00', to: '16:00' }, { label: 'Cena', from: '17:00', to: '20:30' }, { label: 'Colación', from: '21:30', to: '00:00' }, { label: 'TT', from: '02:00', to: '03:00' }]);
  const { wb, summary } = await H.processFile(main, ranges, [{ path: nr, name: 'No registrados.xlsx' }]);
  assert.strictEqual(summary.totals.Desayuno, 3); // 07:00, 10:00 (wider breakfast) and 09:06 from No registrados
  assert.strictEqual(summary.totals.Comida, 1);
  assert.strictEqual(summary.nrRows, 2); assert.strictEqual(summary.rows, 4);
  const nrs = wb.getWorksheet('No registrados');
  assert.deepStrictEqual(nrs.getColumn(7).values.slice(1), ['Tipo de comida', 'Comida', 'Desayuno']);
  assert.throws(() => H.cleanRanges([{ label: 'Desayuno', from: '6', to: '10:30' }]), /Desayuno/);
  // only the No registrados file
  const only = await H.processFile(null, H.RANGES, [{ path: nr, name: 'nr.xlsx' }]);
  assert.strictEqual(only.summary.rows, 2);
  [main, nr].forEach(f => fs.rmSync(f, { force: true }));
});
