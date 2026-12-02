'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'), fs = require('fs'), path = require('path');

test('users get tools one by one; old roles are read as tools', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'users-'));
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify([
    { id: 'old1', username: 'vero', name: 'Vero', role: 'personal', active: true, salt: 'aa', hash: 'bb' },
    { id: 'old2', username: 'lau', name: 'Lau', roles: ['admin'], active: true, salt: 'aa', hash: 'bb' },
    { id: 'old3', username: 'cont', name: 'C', roles: ['consulta', 'personal'], active: true, salt: 'aa', hash: 'bb' }]));
  const U = require('../users')(dir);
  const L = U.list();
  assert.deepStrictEqual(L[0].tools, ['expedientes']);
  assert.deepStrictEqual(L[1].tools, ['expedientes', 'comidas', 'asistencia', 'contabilidad', 'nomina', 'usuarios']);
  assert.strictEqual(L[1].roleLabel, 'Acceso completo');
  assert.deepStrictEqual(L[2].tools, ['expedientes', 'contabilidad:ver']);
  // everything but Usuarios
  const u = U.create({ username: 'gerente', tools: ['expedientes', 'comidas', 'asistencia', 'contabilidad', 'contabilidad:ver'], password: 'una-clave-larga' }, 'admin');
  assert.deepStrictEqual(u.tools, ['expedientes', 'comidas', 'asistencia', 'contabilidad']);
  const me = { tools: u.tools };
  assert.ok(U.can(me, 'comidas') && U.can(me, 'contabilidad:edit') && !U.can(me, 'usuarios'));
  assert.ok(U.can({ tools: ['contabilidad:ver'] }, 'contabilidad') && !U.can({ tools: ['contabilidad:ver'] }, 'contabilidad:edit'));
  assert.deepStrictEqual(U.update('old1', { tools: ['asistencia', 'expedientes'] }).tools, ['expedientes', 'asistencia']);
  assert.throws(() => U.update('old1', { tools: [] }), /al menos una herramienta/);
  fs.rmSync(dir, { recursive: true, force: true });
});
