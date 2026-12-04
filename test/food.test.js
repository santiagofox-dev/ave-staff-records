'use strict';
const test = require('node:test');
const assert = require('node:assert');
const F = require('../acc/food');
const MSG = `Hiii semana 49
Tijuana 36,948
Monclova 241,196
Auto kabel 244,800
Jabil B3
Tradicional 207,101
Grill 57,305
Light 58,079
Burritos 4,067
Jabil F1
Tradicional 204,028
Grill 52,601
Light 45,837
Burritos 4,183
Mtc desayuno 32,308
Mtc burritos  19,901
Mtc receta modelo michoacana y cofre 25,932`;

test('reads the Friday message: plants, lines and the week', () => {
  const r = F.parse(MSG, '2026-11-27');
  assert.strictEqual(r.week, '2026-11-30'); assert.strictEqual(r.weekNo, 49);
  const by = Object.fromEntries(r.plants.map(p => [p.name, p]));
  assert.deepStrictEqual(Object.keys(by), ['Aptiv Tijuana', 'Versigent', 'ONE', 'Jabil B3', 'Jabil F1', 'MTC']);
  assert.strictEqual(by['Jabil B3'].total, 326552);
  assert.strictEqual(by['Jabil B3'].lines.length, 4);
  assert.strictEqual(by.MTC.total, 32308 + 19901 + 25932);
  assert.strictEqual(by.MTC.lines[2].name, 'Receta Modelo Michoacana Y Cofre');
  assert.deepStrictEqual(r.skipped, []);
});

test('a plant missing from this week keeps last week amount', () => {
  const books = { db: {}, snap() {}, log() {} };
  F.save(books, MSG, 'vero', '2026-11-27');
  F.save(books, 'semana 50\nTijuana 40,000', 'vero', '2026-12-04');
  const w50 = F.forWeek(books, '2026-12-07');
  assert.strictEqual(w50.plants['Aptiv Tijuana'].total, 40000);
  assert.strictEqual(w50.plants['Jabil B3'].total, 326552); assert.strictEqual(w50.plants['Jabil B3'].from, '2026-11-30');
  assert.strictEqual(F.forWeek(books, '2026-12-14').plants['Aptiv Tijuana'].total, 40000); // nothing loaded for week 51
});

test('comprado counts food facturas dated in the week, paid or not', () => {
  const os = require('os'), fs = require('fs'), path = require('path');
  const { Books } = require('../acc/core');
  const BUD = require('../acc/budget');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'food-'));
  const b = new Books(dir);
  const p = b.upsertPartner({ name: 'Carnes del Norte', supplier: true, terms: 30, budgetCat: 'comida', plants: ['MTC'] }, 'u');
  const q = b.upsertPartner({ name: 'Papelería X', supplier: true, terms: 30, budgetCat: 'otros', plants: ['MTC'] }, 'u');
  const mk = (partnerId, date, price) => { const d = b.newDoc('in_invoice', { partnerId, date, metodoPago: 'PPD', plant: 'MTC', lines: [{ description: 'x', qty: 1, price, account: '501.01.01', taxCodes: [] }] }, 'u'); b.postDoc(d.id, 'u'); return d; };
  mk(p.id, '2026-12-01', 10000); mk(p.id, '2026-12-03', 5000); mk(p.id, '2026-11-27', 999); mk(q.id, '2026-12-02', 700);
  F.save(b, 'semana 49\nMtc desayuno 32,308', 'vero', '2026-11-27');
  const row = BUD.report(b, '2026-11-30').food.rows.find(r => r.plant === 'MTC');
  assert.strictEqual(row.spent, 15000); // unpaid, this week, food supplier only
  assert.strictEqual(row.available, 32308 - 15000);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Jabil F1 and F3 add up into Jabil B1, kept as parts', () => {
  const books = { db: {}, snap() {}, log() {} };
  F.save(books, MSG + '\nJabil F3\nTradicional 177,510\nGrill 25,839', 'vero', '2026-11-27');
  const w = F.forWeek(books, '2026-11-30');
  assert.ok(!w.plants['Jabil F1'] && !w.plants['Jabil F3']);
  const b1 = w.plants['Jabil B1'];
  assert.strictEqual(b1.total, 306649 + 177510 + 25839);
  assert.deepStrictEqual(b1.parts.map(p => p.name), ['Jabil F1', 'Jabil F3']);
});

test('ONE y Auto Kabel son la misma planta en el presupuesto', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { Books } = require('../acc/core'); const FOOD = require('../acc/food'); const BUD = require('../acc/budget');
  const books = new Books(fs.mkdtempSync(path.join(os.tmpdir(), 'one-')));
  // a week saved before the alias existed, with both names
  books.db.budget = { weeks: {}, sites: [{ id: 'one', name: 'One Mobility', plants: ['ONE'] }], spend: [], food: { weeks: { '2026-11-30': { weekNo: 49, plants: { 'Auto Kabel': { total: 1000, lines: [] }, ONE: { total: 500, lines: [] } } } } } };
  const fw = FOOD.forWeek(books, '2026-11-30');
  assert.deepStrictEqual(Object.keys(fw.plants), ['ONE']); assert.strictEqual(fw.plants.ONE.total, 1500);
  const rep = BUD.report(books, '2026-11-30');
  const site = rep.sites.find(s => s.id === 'one');
  assert.strictEqual(site.name, 'ONE / Auto Kabel');
  assert.ok(!rep.sites.some(s => /kabel/i.test(s.name) && s.id !== 'one'));
});
