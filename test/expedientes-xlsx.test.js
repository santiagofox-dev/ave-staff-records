'use strict';
const test = require('node:test'), assert = require('node:assert');
const X = require('../expedientes-xlsx');
test('expedientes Excel: resumen por planta, personal y capacitaciones', async () => {
  const emps = [
    { id: 'a', name: 'Ana Uno', site: 'Jabil B1', status: 'activo', hire: '2020-01-10', trainings: [{ name: 'NOM-251', done: '2024-01-01', expires: '2025-01-01' }, { name: 'DC-3', expires: '2026-12-20' }], docs: [{}], uniform: { camisa: { status: 'entregado', size: 'M' } } },
    { id: 'b', name: 'Beto Dos', site: 'Jabil B1', status: 'baja', bajaDate: '2026-05-01', hire: '2023-01-01' },
    { id: 'c', name: 'Caro Tres', site: 'MTC', status: 'activo' },
    { id: 'd', name: 'NO ES EMPLEADO prueba', status: 'activo' },
  ];
  const wb = X.build(emps, '2026-12-02');
  assert.deepStrictEqual(wb.worksheets.map(w => w.name), ['Resumen', 'Personal', 'Capacitaciones']);
  const P = wb.getWorksheet('Personal'); assert.strictEqual(P.rowCount, 3); // header + 2 activos
  const R = wb.getWorksheet('Resumen'); const b1 = R.getRow(2).values;
  assert.strictEqual(b1[1], 'Jabil B1'); assert.strictEqual(b1[2], 1); assert.strictEqual(b1[5], 1); assert.strictEqual(b1[6], 1);
  const C = wb.getWorksheet('Capacitaciones'); assert.strictEqual(C.getRow(2).getCell(8).value, 'Vencida'); assert.strictEqual(C.getRow(3).getCell(8).value, 'Por vencer');
  assert.strictEqual(X.build(emps, '2026-12-02', { bajas: true }).getWorksheet('Personal').rowCount, 4);
  const buf = await wb.xlsx.writeBuffer(); assert.ok(buf.length > 4000);
});
