'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ExcelJS = require('exceljs');
const INC = require('../incidencias-xlsx');

/* A small made-up incidencias workbook with the nómina layout (no real people):
   Codigos, then week sheets newest first; A2 period, A3 week number, F6 Monday + formulas, data from row 8. */
async function book({ staleF6 = false } = {}) {
  const wb = new ExcelJS.Workbook();
  const c = wb.addWorksheet('Codigos');
  c.getCell('B5').value = 'INSIGNA'; ['RET', 'FINJ', 'PSS', 'INC', 'VAC'].forEach((k, i) => { c.getCell(`B${6 + i}`).value = k; });
  const week = (name, a2, num, mon, rows) => {
    const ws = wb.addWorksheet(name);
    ws.getCell('A1').value = 'Empresa de prueba';
    ws.getCell('A2').value = a2; ws.getCell('A3').value = `Semana Numero ${num}`;
    ['Código Empleado', 'Registro patronal', 'Puesto', 'NOMBRE', 'Departamento'].forEach((t, i) => { ws.getRow(6).getCell(i + 1).value = t; });
    ws.getCell('F6').value = mon; ws.getCell('F6').numFmt = 'dd/mm';
    for (let i = 7; i <= 12; i++) ws.getRow(6).getCell(i).value = { formula: `+${String.fromCharCode(63 + i)}6+1` };
    ws.getCell('N6').value = 'Comentarios';
    rows.forEach((r, i) => { const row = ws.getRow(8 + i); r.forEach((v, j) => { if (v != null) row.getCell(j + 1).value = v; }); row.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } }; });
    return ws;
  };
  const people = [
    ['001', 'A', 'COCINERA', 'PRUEBA UNO ANA MARIA', 'MONCLOVA', null, null, null, null, 'vac', null, null, null, 'nota de nómina'],
    ['002', 'A', 'AYUDANTE', 'PRUEBA DOS JOSE LUIS', 'MONCLOVA', 'DFT', null, null, null, null, null, null],
    [306, 'B', 'AYUDANTE', 'MUESTRA TRES ROSA', 'JUAREZ', 'FINJ', null, null, null, null, null, null],
  ];
  week('S49', 'Nomina del periodo del  30 de noviembre al 6 de diciembre 2026', 49, new Date(Date.UTC(2026, 10, 30)), people);
  week('S48', 'Nomina del periodo del  23 AL 29 DE NOVIEMBRE 2026', 48, new Date(Date.UTC(2026, 10, staleF6 ? 16 : 23)), people.map(r => r.slice(0, 5)));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function read(buf, name) {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  const ws = wb.getWorksheet(name);
  const row = r => [6, 7, 8, 9, 10, 11, 12].map(c => { const v = ws.getRow(r).getCell(c).value; return v == null ? '' : String(v); });
  return { wb, ws, row, names: wb.worksheets.map(w => w.name) };
}

test('incidencias: fills the reviewed codes into the week sheet and leaves the rest alone', async () => {
  const buf = await book();
  assert.deepStrictEqual(await INC.inspect(buf), { weeks: 2, latest: { sheet: 'S49', monday: '2026-11-30' } });
  const r = await INC.fill(buf, { monday: '2026-11-30', plant: 'monclova', people: [
    { id: '1', name: 'PRUEBA UNO ANA MARIA', days: ['FI', null, 'PSS', undefined, 'VAC', null, null] },
    { id: '2', name: 'PRUEBA DOS JOSE LUIS', days: [null, 'RET', null, null, null, null, null], note: 'Mar salió 40 min antes' },
    { id: '77', name: 'NADIE INVENTADO', days: ['FI', null, null, null, null, null, null] },
    { id: '1306', name: 'MUESTRA TRES ROSA MARIA', days: [undefined, undefined, 'INC', undefined, undefined, undefined, undefined] },
  ] });
  assert.strictEqual(r.sheet, 'S49'); assert.strictEqual(r.created, false);
  assert.strictEqual(r.matched, 3); // 1306 in the checador is 306 in nómina
  assert.deepStrictEqual(r.missing.map(m => m.id), ['77']);
  const { row, ws } = await read(r.buffer, 'S49');
  assert.deepStrictEqual(row(8), ['FINJ', '', 'PSS', '', 'vac', '', '']); // 'vac' already there: same code, kept as written
  assert.deepStrictEqual(row(9), ['DFT', 'RET', '', '', '', '', '']);       // DFT is not decided by the review: kept
  assert.deepStrictEqual(row(10), ['FINJ', '', 'INC', '', '', '', '']);    // undefined days are left as they are
  assert.strictEqual(ws.getCell('N8').value, 'nota de nómina');
  assert.strictEqual(ws.getCell('N9').value, 'Checador: Mar salió 40 min antes');
  assert.strictEqual(ws.getCell('F8').fill.fgColor.argb, 'FFFFFF00');      // formatting kept
  // running it again changes nothing
  const again = await INC.fill(r.buffer, { monday: '2026-11-30', plant: 'monclova', people: [{ id: '1', name: 'PRUEBA UNO ANA MARIA', days: ['FI', null, 'PSS', undefined, 'VAC', null, null] }] });
  assert.strictEqual(again.written, 0);
  // a falta never overwrites a justified code nómina already has; it is reported instead
  const k = await INC.fill(r.buffer, { monday: '2026-11-30', plant: 'monclova', people: [{ id: '1', name: 'PRUEBA UNO ANA MARIA', days: [undefined, undefined, undefined, undefined, 'FI', undefined, undefined] }] });
  assert.deepStrictEqual(k.kept.map(x => [x.day, x.file]), [['Vie', 'vac']]); assert.strictEqual(k.written, 0);
  // RET the review can't see (plants without lateness tracking) stays
  const rr = await INC.fill(r.buffer, { monday: '2026-11-30', plant: 'monclova', people: [{ id: '2', name: 'PRUEBA DOS JOSE LUIS', days: [null, null, null, null, null, null, null], ret: false }] });
  assert.strictEqual(rr.written, 0);
  // a day the review now says was worked clears the old falta
  const cleared = await INC.fill(r.buffer, { monday: '2026-11-30', plant: 'monclova', people: [{ id: '001', name: 'PRUEBA UNO ANA', days: [null, null, null, null, null, null, null] }] });
  assert.deepStrictEqual((await read(cleared.buffer, 'S49')).row(8), ['', '', '', '', '', '', '']);
});

test('incidencias: the week is found by the period in A2 even when F6 is stale, and F6 is corrected', async () => {
  const buf = await book({ staleF6: true });
  const r = await INC.fill(buf, { monday: '2026-11-23', plant: 'monclova', people: [{ id: '2', name: 'PRUEBA DOS JOSE LUIS', days: ['VAC', null, null, null, null, null, null] }] });
  assert.strictEqual(r.sheet, 'S48'); assert.strictEqual(r.fixedDate, true);
  const { ws, row } = await read(r.buffer, 'S48');
  assert.strictEqual(new Date(ws.getCell('F6').value).toISOString().slice(0, 10), '2026-11-23');
  assert.deepStrictEqual(row(9).slice(0, 1), ['VAC']);
});

test('incidencias: a week that is not in the file gets a new sheet copied from the last one', async () => {
  const buf = await book();
  const r = await INC.fill(buf, { monday: '2026-12-07', plant: 'monclova', people: [{ id: '1', name: 'PRUEBA UNO ANA MARIA', days: ['INC', 'INC', null, null, null, null, null] }] });
  assert.strictEqual(r.sheet, 'S50'); assert.strictEqual(r.created, true);
  const { names, ws, row } = await read(r.buffer, 'S50');
  assert.deepStrictEqual(names, ['Codigos', 'S50', 'S49', 'S48']);
  assert.strictEqual(ws.getCell('A2').value, 'Nomina del periodo del 7 de diciembre al 13 de diciembre 2026');
  assert.strictEqual(ws.getCell('A3').value, 'Semana Numero 50');
  assert.strictEqual(new Date(ws.getCell('F6').value).toISOString().slice(0, 10), '2026-12-07');
  assert.deepStrictEqual(row(8), ['INC', 'INC', '', '', '', '', '']);
  assert.deepStrictEqual(row(10), ['', '', '', '', '', '', '']);  // last week's codes are not carried over
  assert.strictEqual(ws.getCell('N8').value, null);
  assert.strictEqual(ws.getCell('D10').value, 'MUESTRA TRES ROSA'); // same people as the last week
  assert.deepStrictEqual((await read(r.buffer, 'S49')).row(10), ['FINJ', '', '', '', '', '', '']);
  await assert.rejects(INC.fill(buf, { monday: '2026-11-16', plant: 'monclova', people: [] }), /anterior a la última hoja/);
});
