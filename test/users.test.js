'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'), fs = require('fs'), path = require('path');

test('a user can have several roles; old single-role users still work', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'users-'));
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify([{ id: 'old1', username: 'vero', name: 'Vero', role: 'personal', active: true, salt: 'aa', hash: 'bb' }]));
  const U = require('../users')(dir);
  assert.deepStrictEqual(U.list()[0].roles, ['personal']);
  const u = U.create({ username: 'laura', name: 'Laura', roles: ['personal', 'contador', 'consulta'], password: 'una-clave-larga' }, 'admin');
  assert.deepStrictEqual(u.roles, ['contador', 'personal']); // contador already covers consulta
  assert.strictEqual(u.roleLabel, 'Contador + Personal');
  let r = U.update('old1', { roles: ['personal', 'consulta'] });
  assert.deepStrictEqual(r.roles, ['consulta', 'personal']);
  r = U.update('old1', { role: 'admin' }); // old clients still send one role
  assert.deepStrictEqual(r.roles, ['admin']);
  assert.throws(() => U.update('old1', { roles: [] }), /al menos un rol/);
  assert.throws(() => U.create({ username: 'pepe', roles: ['nada'], password: 'una-clave-larga' }, 'admin'), /al menos un rol/);
  fs.rmSync(dir, { recursive: true, force: true });
});
