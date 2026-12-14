'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'), fs = require('fs'), path = require('path');
const { Books } = require('../acc/core');
const BUD = require('../acc/budget');

test('presupuesto: una compra a crédito cuenta en la semana en que se compró, no cuando se paga', () => {
  const b = new Books(fs.mkdtempSync(path.join(os.tmpdir(), 'bud-')));
  const p = b.upsertPartner({ name: 'Distribuidora de Prueba', supplier: true, terms: 30, budgetCat: 'credito', plants: ['MTC'] }, 'u');
  const d = b.newDoc('in_invoice', { partnerId: p.id, date: '2026-12-01', metodoPago: 'PPD', plant: 'MTC', lines: [{ description: 'x', qty: 1, price: 10000, account: '501.01.01', taxCodes: [] }] }, 'u');
  b.postDoc(d.id, 'u');
  const w1 = BUD.report(b, '2026-11-30');
  const row = w1.sites.find(s => s.id === 'mtc').rows.find(r => r.cat === 'credito');
  assert.strictEqual(row.spent, 10000); assert.strictEqual(row.owed, 10000); assert.strictEqual(row.items[0].pay, 'pendiente');
  assert.strictEqual(w1.basis, 'compras');
  // paid three weeks later: still the purchase of week 1, not new spending in the week of the payment
  const bank = b.db.banks[0];
  b.createPayment({ dir: 'out', partnerId: p.id, bankId: bank.id, date: '2026-12-22', amount: 10000, allocations: [{ docId: d.id, amount: 10000 }] }, 'u');
  const r1 = BUD.report(b, '2026-11-30').sites.find(s => s.id === 'mtc').rows.find(r => r.cat === 'credito');
  assert.strictEqual(r1.spent, 10000); assert.strictEqual(r1.owed, 0);
  const w4 = BUD.report(b, '2026-12-21');
  assert.ok(!(w4.sites.find(s => s.id === 'mtc').rows.find(r => r.cat === 'credito') || { spent: 0 }).spent);
  // the payments view still shows the money that went out that week
  const pg = BUD.report(b, '2026-12-21', 'pagos').sites.find(s => s.id === 'mtc').rows.find(r => r.cat === 'credito');
  assert.strictEqual(pg.spent, 10000);
});

test('calendario: ventas y compras por día, y la semana contra su presupuesto', () => {
  const b = new Books(fs.mkdtempSync(path.join(os.tmpdir(), 'cal-')));
  const p = b.upsertPartner({ name: 'Proveedor de Prueba', supplier: true, terms: 30, budgetCat: 'comida', plants: ['MTC'] }, 'u');
  const c = b.upsertPartner({ name: 'Cliente de Prueba', customer: true, plants: ['MTC'] }, 'u');
  const doc = (type, pid, date, price) => { const d = b.newDoc(type, { partnerId: pid, date, metodoPago: 'PPD', plant: 'MTC', lines: [{ description: 'x', qty: 1, price, account: type === 'out_invoice' ? '401.01.01' : '501.01.01', taxCodes: [] }] }, 'u'); b.postDoc(d.id, 'u'); return d; };
  doc('in_invoice', p.id, '2026-12-02', 1000); doc('out_invoice', c.id, '2026-12-02', 5000); doc('in_invoice', p.id, '2026-12-09', 300);
  const cal = BUD.calendar(b, '2026-12');
  const day = cal.weeks.flatMap(w => w.days).find(d => d.date === '2026-12-02');
  assert.strictEqual(day.income, 5000); assert.strictEqual(day.spend, 1000);
  assert.deepStrictEqual(cal.totals, { income: 5000, spend: 1300, net: 3700 });
  assert.strictEqual(cal.weeks[0].monday, '2026-11-30'); assert.ok(cal.weeks[0].budget > 0); assert.strictEqual(cal.weeks[0].spend, 1000);
  assert.strictEqual(BUD.calendar(b, '2026-12', 'compras', 'jabil').totals.spend, 0); // another sucursal
  assert.strictEqual(BUD.calendar(b, '2026-12', 'pagos').totals.spend, 0);             // nothing paid yet
});
