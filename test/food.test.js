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
  assert.deepStrictEqual(Object.keys(by), ['Aptiv Tijuana', 'Versigent', 'Auto Kabel', 'Jabil B3', 'Jabil F1', 'MTC']);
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
