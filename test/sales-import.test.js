'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Books } = require('../acc/core');
const SI = require('../acc/sales-import');
const D = s => new Date(s + 'T00:00:00Z');

const OLD = [ // 2025 layout: date on the first of two rows, no shift column
  ['Fecha', null, null, 'COMENSALES', null, 'CONSUMO REAL', 'EFECTIVO', 'vauchers', 'GASTOS', null, 'TOTAL VENTA COFFE', null, null, 'VENTA TOTAL DIA'],
  ['LUNES', D('2025-01-20'), null, 409, null, 22495, 5700, 0, 0, 20, 5700],
  [null, null, null, 227, null, 12485, 4430, 0, 0, 0, 4430],
  ['MARTES', { formula: 'B2+1', result: D('2025-01-21') }, null, 300, null, 16500, 1000, 50],
  [null, null, null, 100, null, 5500, 500, 0],
  ['SERVICIOS ESPECIALES', null, null, 390, null, 21450, 4460, 0],
  ['REINGRESO'],
  ['TOTAL SEMANA', null, null, 1426, null, 0, 16090, 50],
];
const NEW = [ // 2026 layout: shifts A, B, C and the date on the B row
  ['Dia ', 'Fecha ', 'Turno ', 'Comensales ', 'Extras', 'CONSUMO REAL', 'Efectivo ', 'Vauchers', 'Gastos '],
  [null, null, 'A', 761, null, 47182, 11150.5, 4856],
  ['LUNES ', D('2026-08-31'), 'B', 737, null, 45694, 12009, 504],
  [null, null, 'C', null, null, 0, null, null],
  [null, null, 'A', null, null, 0, 9863.5, 4340],
  ['MARTES ', D('2026-09-01'), 'B', 1628, null, 100936, 14623, 0],
  [null, null, 'C'],
  ['Sabado ', D('2026-09-05'), 'A', null, null, 0, 160, 432],
  [null, null, 'B'],
  ['DOMINGO', D('2027-12-06'), null, 5, null, 0, 70, 0], // typo: should be 6 sep 2026
  ['TOTAL SEMANA'],
];

test('lee los dos formatos del Excel de ventas por día', () => {
  const days = SI.parse([{ name: '2025', rows: [...OLD, ...NEW] }]);
  const by = Object.fromEntries(days.map(d => [d.date, d]));
  assert.strictEqual(by['2025-01-20'].cash, 10130);
  assert.strictEqual(by['2025-01-21'].cash, 1500 + 4460); // servicios especiales → last day of the week
  assert.strictEqual(by['2025-01-21'].card, 50);
  assert.strictEqual(by['2026-08-31'].cash, 23159.5); assert.strictEqual(by['2026-08-31'].card, 5360); // A + B of Monday
  assert.strictEqual(by['2026-09-01'].cash, 24486.5);
  assert.strictEqual(by['2026-09-05'].card, 432);
  assert.ok(!by['2027-12-06']); assert.strictEqual(by['2026-09-06'].cash, 70);
});

test('importa efectivo a caja y vauchers al banco, sin duplicar', () => {
  const books = new Books(fs.mkdtempSync(path.join(os.tmpdir(), 'si-')));
  const days = SI.parse([{ name: 's', rows: NEW }]);
  const o = { operation: 'Monclova', from: '2026-01-01', to: '2026-12-31', tax: 'IVA16', cashBankId: 'b2', cardBankId: 'b1', cardMethod: '04' };
  const r = SI.apply(books, days, o, 'prueba');
  assert.strictEqual(r.created, 7); assert.strictEqual(r.errors.length, 0);
  const card = books.db.docs.filter(d => d.cashSale && d.cashSale.method === '04');
  assert.strictEqual(card.length, 3); assert.strictEqual(card[0].formaPago, '04');
  const bal = books.balances('2026-01-01', '2026-12-31');
  assert.strictEqual(bal['102.01.01'].debit, 5360 + 4340 + 432); // banco
  assert.strictEqual(bal['101.01.01'].debit, 23159.5 + 24486.5 + 160 + 70); // caja
  const again = SI.apply(books, days, o, 'prueba');
  assert.strictEqual(again.created, 0); assert.strictEqual(again.skipped, 7);
});

test('una venta capturada a mano el mismo día y por el mismo monto no se vuelve a registrar', () => {
  const books = new Books(fs.mkdtempSync(path.join(os.tmpdir(), 'si-')));
  books.recordCashSale({ operation: 'Monclova', date: '2026-08-31', total: 23159.5, method: '01', tax: 'IVA16' }, 'u');
  const days = SI.parse([{ name: 's', rows: NEW }]);
  const p = SI.plan(books, days, { operation: 'Monclova', from: '2026-01-01', to: '2026-12-31' });
  assert.strictEqual(p.existing, 1); assert.strictEqual(p.newCount, 6);
  assert.ok(p.items.find(x => x.date === '2026-08-31' && x.kind === 'efectivo').exists);
  assert.ok(!p.items.find(x => x.date === '2026-08-31' && x.kind === 'tarjeta').exists);
});
