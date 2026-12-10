'use strict';
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/static/vac');

test('LFT art. 76 table (2023 reform) and the old one before 2023', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 10, 11, 15, 16, 20, 21, 30, 31].map(n => V.daysForYear(n, '2026-01-01')), [12, 14, 16, 18, 20, 22, 22, 24, 24, 26, 26, 28, 30, 32]);
  assert.deepStrictEqual([1, 2, 3, 4, 5, 9, 10].map(n => V.daysForYear(n, '2022-05-01')), [6, 8, 10, 12, 14, 14, 16]);
});

test('balance: anniversaries minus days taken; opening balance from the kárdex', () => {
  const s = V.summary({ hire: '2024-06-17', vac: { taken: [{ from: '2025-07-01', to: '2025-07-03', days: 3 }] } }, '2026-11-26');
  assert.strictEqual(s.years, 2); assert.strictEqual(s.balance, 12 + 14 - 3); assert.strictEqual(s.nextDays, 16);
  const k = V.summary({ hire: '2024-06-17', vac: { opening: { date: '2026-09-21', saldo: 10 }, taken: [{ from: '2026-10-05', days: 2 }, { from: '2025-01-01', days: 5, kind: 'kardex' }] } }, '2027-07-01');
  assert.strictEqual(k.balance, 10 + 16 - 2); // 2027-06-17 anniversary (year 3) after the kárdex date
  assert.strictEqual(V.workDays('2026-11-23', '2026-11-29'), 6);
});

test('days are not cumulative: each period expires 18 months after its anniversary (arts. 81 and 516)', () => {
  // hired 2022-03-01: 2023-03-01 (12, expires 2024-09-01), 2024-03-01 (14, expires 2025-09-01), 2025-03-01 (16), 2026-03-01 (18)
  const s = V.summary({ hire: '2022-03-01', vac: { taken: [{ from: '2024-07-01', days: 5, kind: 'vacaciones' }, { from: '2025-10-01', days: 6, kind: 'vacaciones' }] } }, '2026-11-26');
  // 5 days used the 2023 period (oldest in force); 6 days in Oct-2025 used the 2025 period (2024 had already expired)
  const p = Object.fromEntries(s.periods.map(x => [x.year, x.left]));
  assert.deepStrictEqual(p, { 1: 7, 2: 14, 3: 10, 4: 18 });
  assert.strictEqual(s.expired, 7 + 14 + 10); // the 2025 period expired 2026-09-01 too
  assert.strictEqual(s.balance, 18);
  assert.deepStrictEqual(s.nextExpiry, { date: '2027-09-01', days: 18, year: 4, takeBy: '2026-09-01' });
  assert.strictEqual(V.summary({ hire: '2022-03-01', vac: s.opening ? {} : { taken: s.taken } }, '2026-08-01').balance, 10 + 18);
});

test('a falta sin justificar does not use vacation days; passed to vacaciones it does', () => {
  const base = { hire: '2024-06-17', vac: { taken: [{ from: '2025-08-04', days: 1, kind: 'FI' }] } };
  assert.strictEqual(V.summary(base, '2025-09-01').balance, 12);
  assert.strictEqual(V.summary(base, '2025-09-01').faltas, 1);
  base.vac.taken[0].kind = 'falta';
  assert.strictEqual(V.summary(base, '2025-09-01').balance, 11);
});

test('days given in advance come out of the next anniversary; kárdex balance goes to the newest periods', () => {
  const a = V.summary({ hire: '2024-06-17', vac: { taken: [{ from: '2025-03-03', days: 4, kind: 'vacaciones' }] } }, '2025-05-01');
  assert.strictEqual(a.balance, -4); assert.strictEqual(a.advanced, 4);
  assert.strictEqual(V.summary({ hire: '2024-06-17', vac: { taken: [{ from: '2025-03-03', days: 4, kind: 'vacaciones' }] } }, '2025-07-01').balance, 8);
  // the kárdex is trusted first: 20 days on 2025-01-15 stand as they are, even if old periods would have expired by law;
  // from then on the law applies: that balance is due on the kárdex date and expires 18 months later
  const emp = { hire: '2021-02-01', vac: { opening: { date: '2025-01-15', saldo: 20 }, taken: [{ from: '2025-03-03', days: 5, kind: 'vacaciones' }] } };
  const k = V.summary(emp, '2025-06-01');
  assert.strictEqual(k.expired, 0);
  assert.strictEqual(k.balance, 15 + 18); // 20 − 5 from the kárdex balance (oldest first) + 2025-02-01 (year 4 = 18)
  const later = V.summary(emp, '2026-08-01'); // kárdex balance expired 2026-07-15; the 2025 period on 2026-08-01 (not yet)
  assert.strictEqual(later.expired, 15); assert.strictEqual(later.balance, 18 + 20);
});

test('kárdex matching: same number with small name typos, repeated records, and bajas', () => {
  const state = { employees: {
    a: { id: 'a', number: '258', name: 'Norma Elena Martinez Carraso' },
    b: { id: 'b', number: '131', name: 'Nancy Ramos Martinez' }, c: { id: 'c', number: '131', name: 'Nancy Ramos Martinez', status: 'activo' },
    d: { id: 'd', number: '253', name: 'Alma Rosa Villalobos Ramos', status: 'baja' },
    e: { id: 'e', number: '99', name: 'Victor Manuel Peña Garibay' } } };
  const m = require('../vacaciones')({ post() {}, get() {}, patch() {}, put() {}, delete() {} }, { state, persist() {}, who() {} });
  const plan = m.planKardex({ people: [
    { number: '258', name: 'MARTINEZ CARRASCO NORMA ELENA', taken: [] }, { number: '131', name: 'RAMOS MARTINEZ NANCY', taken: [] },
    { number: '253', name: 'VILLALOBOS RAMOS ALMA ROSA', taken: [] }, { number: '99', name: 'TORRES MUÑIZ VICTOR MANUEL', taken: [] }] });
  assert.strictEqual(plan[0].match.id, 'a');
  assert.strictEqual(plan[1].match.id, 'b'); assert.deepStrictEqual(plan[1].twins, ['c']);
  assert.strictEqual(plan[2].match.id, 'd');
  assert.strictEqual(plan[3].match, null); // same number, different person
});

test('every change to vacaciones is editable and leaves a trace (before, after, who, when)', () => {
  const routes = {}; const app = {}; for (const m of ['get', 'post', 'put', 'patch', 'delete']) app[m] = (p, h) => { routes[m + ' ' + p] = h; };
  const state = { employees: { a: { id: 'a', number: '1', name: 'Ana Lopez Ruiz', hire: '2022-01-10', vac: { opening: { date: '2026-09-21', saldo: 11 }, taken: [{ id: 'k1', from: '2025-12-01', to: '2025-12-07', days: 6, kind: 'kardex', note: '' }] } } } };
  require('../vacaciones')(app, { state, persist() {}, who: req => req.user });
  const call = (m, p, params, body, user = 'laura') => { let out; routes[m + ' ' + p]({ params, body, query: {}, user }, { json: x => { out = x; }, status: c => ({ json: x => { out = { status: c, ...x }; } }) }); return out; };
  let r = call('post', '/api/employees/:id/vacaciones', { id: 'a' }, { from: '2026-11-20', days: 1 });
  const fi = r.vac.taken.find(t => t.kind === 'FI');
  r = call('put', '/api/employees/:id/vacaciones/:entry', { id: 'a', entry: fi.id }, { days: 2, kind: 'falta', reason: 'Eran dos días' }, 'allan');
  r = call('put', '/api/employees/:id/vacaciones/:entry', { id: 'a', entry: 'k1' }, { days: 5 });
  assert.strictEqual(r.vac.taken.find(t => t.id === 'k1').days, 5); // kárdex rows are editable too
  r = call('put', '/api/employees/:id/vacaciones-saldo', { id: 'a' }, { date: '2026-09-21', saldo: 9, reason: 'Corrección RH' });
  r = call('delete', '/api/employees/:id/vacaciones/:entry', { id: 'a', entry: fi.id }, {});
  const L = state.employees.a.vac.log;
  assert.deepStrictEqual(L.map(x => x.action), ['alta', 'cambio', 'cambio', 'saldo', 'baja']);
  assert.strictEqual(L[1].by, 'allan'); assert.strictEqual(L[1].before.days, 1); assert.strictEqual(L[1].after.days, 2); assert.strictEqual(L[1].after.kind, 'falta'); assert.strictEqual(L[1].reason, 'Eran dos días');
  assert.deepStrictEqual([L[3].before.saldo, L[3].after.saldo], [11, 9]);
  assert.ok(L.every(x => x.at && x.by));
  assert.strictEqual(r.summary.balance, 9);
  assert.strictEqual(call('put', '/api/employees/:id/vacaciones/:entry', { id: 'a', entry: 'k1' }, { from: '2025-12-09', to: '2025-12-01' }).status, 400);
});

test('VAC, FI y PSS de Asistencia pasan solos a Expedientes; si se corrige la semana se quitan', () => {
  const routes = {}; const app = {}; for (const m of ['get', 'post', 'put', 'patch', 'delete']) app[m] = (p, h) => { routes[m + ' ' + p] = h; };
  const state = { employees: { a: { id: 'a', number: '15', name: 'Luis Soto Rivas', hire: '2020-01-06', site: 'Jabil Chihuahua', vac: { taken: [] } } } };
  const m = require('../vacaciones')(app, { state, persist() {}, who: req => req.user });
  const call = (mth, p, body, query = {}) => { let out; routes[mth + ' ' + p]({ params: {}, body, query, user: 'laura' }, { json: x => { out = x; }, status: c => ({ json: x => { out = { status: c, ...x }; } }) }); return out; };
  const run = { id: 'r1', plant: 'jabil-chihuahua', site: 'Jabil Chihuahua', monday: '2026-11-16' };
  const VAC = require('../public/static/vac'), sum = () => VAC.summary(state.employees.a, '2026-11-26');
  const b0 = sum().balance;
  const L = (ymd, code, person = '15', name = 'SOTO RIVAS LUIS') => ({ person, name, ymd, code, source: 'excel' });
  m.syncRun(run, [L('2026-11-17', 'VAC'), L('2026-11-18', 'VAC'), L('2026-11-19', 'FI'), L('2026-11-20', 'PSS'), L('2026-11-18', 'VAC', '99', 'NADIE NADIE')], 'x');
  // applied right away: 2 vacation days taken, the falta and the permiso recorded without touching the balance
  assert.strictEqual(sum().balance, b0 - 2);
  assert.strictEqual(sum().faltas, 1); assert.strictEqual(sum().permisos, 1);
  assert.deepStrictEqual(state.employees.a.vac.taken.map(t => t.kind).sort(), ['FI', 'PSS', 'vacaciones', 'vacaciones']);
  // only the person not found in Expedientes waits
  let p = call('get', '/api/vacaciones/pendientes', {}).items;
  assert.deepStrictEqual(p.map(x => [x.person, x.need]), [['99', 'persona']]);
  // reopening the week: no duplicates
  m.syncRun(run, [L('2026-11-17', 'VAC'), L('2026-11-18', 'VAC'), L('2026-11-19', 'FI'), L('2026-11-20', 'PSS'), L('2026-11-18', 'VAC', '99', 'NADIE NADIE')], 'x');
  assert.strictEqual(state.employees.a.vac.taken.length, 4);
  // the week is corrected: the 18th is no longer VAC and the 19th becomes PSS → taken out / swapped on their own
  m.syncRun(run, [L('2026-11-17', 'VAC'), L('2026-11-19', 'PSS'), L('2026-11-20', 'PSS'), L('2026-11-18', 'VAC', '99', 'NADIE NADIE')], 'x');
  assert.strictEqual(sum().balance, b0 - 1); assert.strictEqual(sum().faltas, 0); assert.strictEqual(sum().permisos, 2);
  // an entry edited by hand is not removed silently: it asks
  const t = state.employees.a.vac.taken.find(x => x.kind === 'vacaciones'); t.changedAt = '2026-11-25T00:00:00Z';
  m.syncRun(run, [L('2026-11-19', 'PSS'), L('2026-11-20', 'PSS'), L('2026-11-18', 'VAC', '99', 'NADIE NADIE')], 'x');
  assert.strictEqual(sum().balance, b0 - 1);
  p = call('get', '/api/vacaciones/pendientes', {}).items;
  assert.ok(p.some(x => x.ymd === '2026-11-17' && x.need === 'devolver'));
  // picking the person for the unknown one applies it
  const k99 = p.find(x => x.person === '99').key;
  const r = call('post', '/api/vacaciones/pendientes/confirmar', { keys: [k99], emp: { [k99]: 'a' } });
  assert.strictEqual(r.done, 1);
  assert.ok(state.employees.a.vac.log.every(x => ['alta', 'baja'].includes(x.action)));
  // someone dado de baja gets nothing more
  state.employees.a.status = 'baja'; state.employees.a.bajaDate = '2026-11-21';
  const before = state.employees.a.vac.taken.length;
  m.syncRun({ ...run, id: 'r2' }, [L('2026-11-21', 'FI'), L('2026-11-22', 'FI')], 'x');
  assert.strictEqual(state.employees.a.vac.taken.length, before);
});

test('lee el reporte de vacaciones pendientes de CONTPAQi y quita la parte proporcional', async () => {
  const ExcelJS = require('exceljs'), fs = require('fs'), os = require('os'), path = require('path');
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Reporte de Compac');
  ws.addRow(['CONTPAQi']); ws.addRow(['Nóminas®', null, 'EMPRESA DE PRUEBA SA DE CV']);
  ws.addRow([' ', null, 'Reporte de Vacaciones pendientes por Empleado al 03/12/2026']);
  ws.addRow([]); ws.addRow(['Código del', null, 'Estado', 'Fecha', 'Años']); ws.addRow(['Empleado', 'NSS', 'Nombre', 'Actual']);
  ws.addRow(['1  PLANTA']);
  ws.addRow([1, 11111111111, 'PEREZ LOPEZ ANA', 'Alta', '17/06/2024', 2, 170, 0, 16, 17.452, 0, 4, 4.363]);
  ws.addRow([153, 22222222222, 'GOMEZ RUIZ LUIS', 'Alta', '06/01/2026', 0, 332, 0, 6, 4.915, 0, 1.5, 1.229]);
  ws.addRow(['Total', null, null, null, null, null, null, 0, 22, 22.367]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vp-')), 'r.xlsx'); await wb.xlsx.writeFile(f);
  const app = {}; for (const m of ['get', 'post', 'put', 'patch', 'delete']) app[m] = () => {};
  const m = require('../vacaciones')(app, { state: { employees: {} }, persist() {}, who: () => 'x' });
  const k = await m.readKardex(f);
  assert.strictEqual(k.kind, 'pendientes'); assert.strictEqual(k.asOf, '2026-12-03'); assert.strictEqual(k.people.length, 2);
  assert.strictEqual(k.people[0].saldo, 10); assert.strictEqual(k.people[0].hire, '2024-06-17'); // 26 earned − 16 taken
  assert.strictEqual(k.people[1].saldo, -6); // 6 taken before the first anniversary
});
