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
