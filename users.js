'use strict';
/* Extra logins, each with the tools it may open. The original admin (ADMIN_USER) keeps full access and lives in db.json. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* Each user has the tools they may open, chosen one by one:
     expedientes · comidas · asistencia · contabilidad (edit) or contabilidad:ver (read only) · nomina · usuarios
   Old users stored roles (admin / contador / consulta / personal); they are read as the matching tools. */
const TOOLS = { expedientes: 'Expedientes', comidas: 'Comidas', asistencia: 'Asistencia', contabilidad: 'Contabilidad', 'contabilidad:ver': 'Contabilidad (solo ver)', nomina: 'Nómina', usuarios: 'Usuarios y permisos' };
const ORDER = Object.keys(TOOLS);
const ALL = ['expedientes', 'comidas', 'asistencia', 'contabilidad', 'nomina', 'usuarios'];
const FROM_ROLE = { admin: ALL, contador: ['contabilidad'], consulta: ['contabilidad:ver'], personal: ['expedientes'] };
function clean(list) {
  let t = ORDER.filter(k => list.includes(k));
  if (t.includes('contabilidad')) t = t.filter(k => k !== 'contabilidad:ver');
  return t;
}
const fromRoles = roles => clean(roles.flatMap(r => FROM_ROLE[r] || []));
const toolsOf = u => Array.isArray(u.tools) ? clean(u.tools) : fromRoles(Array.isArray(u.roles) && u.roles.length ? u.roles : u.role ? [u.role] : []);
const label = tools => tools.length === ALL.length && ALL.every(k => tools.includes(k)) ? 'Acceso completo' : tools.map(k => TOOLS[k]).join(', ');
/** From a request body: tools: [...] (or the old roles / role). null = not being changed. */
function pickTools(b) {
  if (Array.isArray(b.tools)) return clean(b.tools);
  if (Array.isArray(b.roles)) return fromRoles(b.roles);
  if (b.role != null) return fromRoles([b.role]);
  return null;
}
/** May this signed-in user open this tool? ('contabilidad' is satisfied by read-only too; use 'contabilidad:edit' for writing) */
function can(u, tool) {
  const t = (u && u.tools) || [];
  if (tool === 'contabilidad') return t.includes('contabilidad') || t.includes('contabilidad:ver');
  if (tool === 'contabilidad:edit') return t.includes('contabilidad');
  return t.includes(tool);
}
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');

module.exports = function users(DATA_DIR) {
  const file = path.join(DATA_DIR, 'users.json');
  let list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const save = () => { const t = file + '.tmp'; fs.writeFileSync(t, JSON.stringify(list, null, 1)); fs.renameSync(t, file); };
  const pub = u => { const tools = toolsOf(u); return { id: u.id, username: u.username, name: u.name, tools, roleLabel: label(tools), active: u.active, created: u.created, lastLogin: u.lastLogin || null }; };
  const norm = s => String(s || '').trim().toLowerCase();

  function setPw(u, pw) {
    if (typeof pw !== 'string' || pw.length < 10) { const e = new Error('La contraseña debe tener al menos 10 caracteres.'); e.status = 400; throw e; }
    u.salt = crypto.randomBytes(16).toString('hex'); u.hash = hash(pw, u.salt); u.ver = crypto.randomBytes(8).toString('hex');
  }
  return {
    TOOLS, ALL, toolsOf, label, can,
    list: () => list.map(pub),
    get: id => list.find(u => u.id === id),
    pub,
    create(b, reserved) {
      let { username, name, password } = b; const tools = pickTools(b) || [];
      username = norm(username);
      const bad = m => { const e = new Error(m); e.status = 400; return e; };
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw bad('El usuario debe tener de 3 a 32 letras, números, punto, guion o guion bajo.');
      if (username === norm(reserved) || list.some(u => u.username === username)) throw bad('Ese usuario ya existe.');
      if (!tools.length) throw bad('Elige al menos una herramienta.');
      const u = { id: crypto.randomBytes(6).toString('hex'), username, name: String(name || username).trim().slice(0, 80), tools, active: true, created: new Date().toISOString() };
      setPw(u, password);
      list.push(u); save(); return pub(u);
    },
    update(id, b) {
      const { name, active, password } = b, tools = pickTools(b);
      const u = list.find(x => x.id === id);
      if (!u) { const e = new Error('No se encontró el usuario.'); e.status = 404; throw e; }
      if (name != null) u.name = String(name).trim().slice(0, 80) || u.username;
      if (tools != null) {
        if (!tools.length) { const e = new Error('Elige al menos una herramienta.'); e.status = 400; throw e; }
        if (tools.join() !== toolsOf(u).join()) { u.tools = tools; delete u.roles; delete u.role; u.ver = crypto.randomBytes(8).toString('hex'); }
      }
      if (active != null) { u.active = !!active; u.ver = crypto.randomBytes(8).toString('hex'); }
      if (password) setPw(u, password);
      save(); return pub(u);
    },
    check(username, pw) {
      const u = list.find(x => x.username === norm(username));
      // always spend the hashing time so a wrong username is not faster than a wrong password
      const salt = u ? u.salt : '00', got = Buffer.from(hash(String(pw || ''), salt), 'hex');
      if (!u || !u.active) return null;
      if (!crypto.timingSafeEqual(got, Buffer.from(u.hash, 'hex'))) return null;
      u.lastLogin = new Date().toISOString(); save();
      return u;
    },
    changeOwn(id, current, next) {
      const u = list.find(x => x.id === id);
      if (!u || !crypto.timingSafeEqual(Buffer.from(hash(String(current || ''), u.salt), 'hex'), Buffer.from(u.hash, 'hex'))) { const e = new Error('La contraseña actual no es correcta.'); e.status = 400; throw e; }
      setPw(u, next); save(); return u;
    },
  };
};

module.exports.can = can;
module.exports.TOOLS = TOOLS;
