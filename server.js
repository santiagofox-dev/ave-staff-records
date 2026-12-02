'use strict';
/*
 * AVE Staff Records — single-admin web app.
 * Data lives in DATA_DIR (a Render persistent disk in production):
 *   DATA_DIR/db.json       employees, trainings, document index, login
 *   DATA_DIR/uploads/      the uploaded files (never served without login)
 */
const express = require('express');
const multer = require('multer');
const cookieSession = require('cookie-session');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!SESSION_SECRET || SESSION_SECRET.length < 16) {
  console.error('SESSION_SECRET is missing or too short (16+ characters). Set it in the environment.');
  process.exit(1);
}
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ---------------- storage ---------------- */
function load() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch (e) {
    if (e.code !== 'ENOENT') { console.error('Could not read db.json:', e.message); process.exit(1); }
    return { employees: {}, auth: null };
  }
}
let state = load();
function persist() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  if (fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, DB_FILE + '.bak');
  fs.renameSync(tmp, DB_FILE);
}

/* ---------------- login ---------------- */
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
function setPassword(user, pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  state.auth = { user, salt, hash: hashPw(pw, salt), ver: crypto.randomBytes(8).toString('hex') };
  persist();
}
if (!state.auth || process.env.RESET_PASSWORD === '1') {
  const u = process.env.ADMIN_USER, p = process.env.ADMIN_PASSWORD;
  if (!u || !p) { console.error('Set ADMIN_USER and ADMIN_PASSWORD for the first start.'); process.exit(1); }
  setPassword(u, p);
  console.log(process.env.RESET_PASSWORD === '1' ? 'Login reset from environment.' : 'Admin login created.');
}
function checkLogin(user, pw) {
  const a = state.auth;
  if (typeof user !== 'string' || typeof pw !== 'string') return false;
  const okUser = crypto.timingSafeEqual(
    crypto.createHash('sha256').update(user).digest(),
    crypto.createHash('sha256').update(a.user).digest());
  const got = Buffer.from(hashPw(pw, a.salt), 'hex'), want = Buffer.from(a.hash, 'hex');
  return crypto.timingSafeEqual(got, want) && okUser;
}

// Lock an IP out for 15 minutes after 5 failed attempts.
const attempts = new Map();
const LOCK_MS = 15 * 60 * 1000, MAX_FAILS = 5;
function lockedOut(ip) {
  const a = attempts.get(ip);
  if (!a) return false;
  if (a.until && a.until > Date.now()) return true;
  if (a.until && a.until <= Date.now()) attempts.delete(ip);
  return false;
}
function recordFail(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  a.n += 1;
  if (a.n >= MAX_FAILS) { a.until = Date.now() + LOCK_MS; a.n = 0; }
  attempts.set(ip, a);
}

/* ---------------- app ---------------- */
const compression = require('compression');
const app = express();
app.set('trust proxy', 1);
app.use(compression());
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.set({
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});
/* gpoave.com/demoselector: public demo of the clients' monthly menu selector (static, client side only, no data) */
const DEMO_SEL_DIR = path.join(__dirname, 'public', 'demoselector');
app.use((req, res, next) => /^demoselector\./i.test(req.hostname || '') ? res.redirect(301, 'https://gpoave.com/demoselector/') : next());
app.use('/demoselector', (req, res, next) => { res.set('X-Robots-Tag', 'noindex'); next(); }, express.static(DEMO_SEL_DIR, { index: 'index.html', maxAge: '10m' }));
app.use(express.json({ limit: '2mb' }));
app.use(cookieSession({
  name: 'ave_s', keys: [SESSION_SECRET], maxAge: 12 * 60 * 60 * 1000,
  httpOnly: true, sameSite: 'strict', secure: PROD,
}));

const users = require('./users')(DATA_DIR);
/* Who is signed in: the original admin (uid "admin") or an extra user with a role. */
function whoAmI(req) {
  const s = req.session;
  if (!s || !s.ok) return null;
  if (!s.uid || s.uid === 'admin') return s.ver === state.auth.ver ? { id: 'admin', username: state.auth.user, name: state.auth.user, tools: users.ALL.slice(), owner: true } : null;
  const u = users.get(s.uid);
  if (!(u && u.active && u.ver === s.ver)) return null;
  return { id: u.id, username: u.username, name: u.name, tools: users.toolsOf(u) };
}
const authed = req => { if (req.user === undefined) req.user = whoAmI(req); return !!req.user; };
const homeFor = () => '/app';
function requireAuth(req, res, next) {
  if (authed(req)) return next();
  if (req.path.startsWith('/api/') || req.path.startsWith('/files/') || req.path.startsWith('/reports/')) return res.status(401).json({ error: 'Vuelve a iniciar sesión.' });
  return res.redirect('/login');
}

app.get('/healthz', (req, res) => res.send('ok'));

/* ---- Public website (gpoave.com landing page) ---- */
const SITE_DIR = path.join(__dirname, 'public', 'site');
app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(SITE_DIR, 'index.html')));
app.get('/aviso-de-privacidad', (req, res) => res.sendFile(path.join(SITE_DIR, 'aviso-de-privacidad.html')));
app.use(express.static(SITE_DIR, { index: false, maxAge: '1h' }));
// app assets are versioned (?v=N in the pages), so browsers can keep them for a week
app.use('/static', express.static(path.join(__dirname, 'public', 'static'), { maxAge: '7d' }));

app.get('/login', (req, res) => {
  if (authed(req)) return res.redirect(homeFor(req.user));
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  if (lockedOut(ip)) return res.status(429).json({ error: 'Demasiados intentos fallidos. Inténtalo de nuevo en 15 minutos.' });
  const { username, password } = req.body || {};
  if (checkLogin(username, password)) {
    attempts.delete(ip);
    req.session = { ok: true, uid: 'admin', ver: state.auth.ver };
    return res.json({ ok: true, home: '/app' });
  }
  const u = users.check(username, password);
  if (!u) { recordFail(ip); return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' }); }
  attempts.delete(ip);
  req.session = { ok: true, uid: u.id, ver: u.ver };
  res.json({ ok: true, home: homeFor(u) });
});
app.post('/api/logout', (req, res) => { req.session = null; res.json({ ok: true }); });

/* Supplier portal: public, the private link is the key */
const portal = (() => { let x = null; try { x = require('./extract'); } catch (e) { x = null; }
  return require('./acc/portal')(app, { books: () => books, pdf: x && { text: x.pdfText, layout: x.pdfLayoutText }, publicUrl: process.env.PUBLIC_URL || (PROD ? 'https://gpoave.com' : ''), secret: SESSION_SECRET }); })();

/* On-site checador (face terminal PCs): they sync with a station token, not a login */
const checador = require('./checador')({ DATA_DIR });
checador.publicRoutes(app);
/* Meal Counter (comedor PCs with card reader): same idea, its own tokens */
const comedor = require('./comedor')({ DATA_DIR });
comedor.publicRoutes(app);

/* everything below needs a login */
app.use(requireAuth);
app.get('/api/me', (req, res) => res.json({ ...req.user, roleLabel: req.user.owner ? 'Administrador' : users.label(req.user.tools) }));
/* Which tool each path belongs to; a user opens a path only if they have that tool. */
const COMMON = p => p === '/app' || p === '/api/hub' || p === '/api/me' || p === '/api/logout' || p === '/api/password';
const TOOL_PATHS = {
  expedientes: p => p === '/expedientes' || p === '/api/employees' || p.startsWith('/api/employees/') || p.startsWith('/api/vacaciones') || p.startsWith('/files/') || p.startsWith('/reports/'),
  comidas: p => p === '/comidas' || p.startsWith('/comidas/') || p.startsWith('/api/meals') || p.startsWith('/api/comedor'),
  asistencia: p => p === '/asistencia' || p.startsWith('/asistencia/') || p.startsWith('/api/asis') || p.startsWith('/api/checador') || p.startsWith('/api/vacaciones/pendientes'),
  contabilidad: p => (p === '/contabilidad' || p.startsWith('/contabilidad/') || p.startsWith('/api/acc/')) && !p.startsWith('/api/acc/users'),
  nomina: p => p === '/nomina' || p === '/api/nomina' || p.startsWith('/api/nomina/') || p === '/api/nomina-plantas',
  usuarios: p => p === '/usuarios' || p.startsWith('/api/acc/users'),
};
const canOpen = (u, p) => COMMON(p) || Object.keys(TOOL_PATHS).some(t => users.can(u, t) && TOOL_PATHS[t](p));
app.use((req, res, next) => {
  if (canOpen(req.user, req.path)) return next();
  if (req.method === 'GET' && !req.path.startsWith('/api/')) return res.redirect('/app');
  return res.status(403).json({ error: 'Tu usuario no tiene acceso a esta sección.' });
});
app.use(['/api', '/files', '/reports', '/comidas', '/contabilidad', '/app', '/expedientes', '/usuarios', '/asistencia', '/nomina'], (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/app', (req, res) => res.sendFile(path.join(__dirname, 'public', 'hub.html')));
app.get('/expedientes', (req, res) => res.sendFile(path.join(__dirname, 'public', 'app.html')));
app.get('/usuarios', (req, res) => res.sendFile(path.join(__dirname, 'public', 'usuarios.html')));

app.post('/api/password', (req, res) => {
  const { current, next: nextPw } = req.body || {};
  if (req.user.id !== 'admin') {
    try { const u = users.changeOwn(req.user.id, current, nextPw); req.session = { ok: true, uid: u.id, ver: u.ver }; return res.json({ ok: true }); }
    catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  }
  if (!checkLogin(state.auth.user, current)) return res.status(400).json({ error: 'La contraseña actual no es correcta.' });
  if (typeof nextPw !== 'string' || nextPw.length < 10) return res.status(400).json({ error: 'La contraseña nueva debe tener al menos 10 caracteres.' });
  setPassword(state.auth.user, nextPw);
  req.session = { ok: true, uid: 'admin', ver: state.auth.ver }; // other devices are signed out
  res.json({ ok: true });
});

/* ---- employees ---- */
const ID = /^[A-Za-z0-9]{8,40}$/;
const S = (v, n = 200) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const D = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
const publicEmp = e => ({ ...e, docs: (e.docs || []).map(({ stored, ...d }) => d) });

app.get('/api/employees', (req, res) => res.json(Object.values(state.employees).map(publicEmp)));

app.put('/api/employees/:id', (req, res) => {
  const id = req.params.id;
  if (!ID.test(id)) return res.status(400).json({ error: 'Identificador de empleado no válido.' });
  const b = req.body || {};
  const name = S(b.name, 120);
  if (!name) return res.status(400).json({ error: 'Escribe el nombre completo del empleado.' });
  const prev = state.employees[id];
  const trainings = Array.isArray(b.trainings) ? b.trainings.slice(0, 100).map(t => ({
    id: (t && typeof t.id === 'string' && ID.test(t.id)) ? t.id : crypto.randomBytes(6).toString('hex'),
    name: S(t && t.name, 120), done: D(t && t.done), expires: D(t && t.expires),
  })).filter(t => t.name) : (prev ? prev.trainings : []);
  const emp = {
    id, name,
    position: S(b.position, 120), site: S(b.site, 120), phone: S(b.phone, 40),
    emerg: S(b.emerg, 160), notes: S(b.notes, 2000),
    birthday: D(b.birthday), hire: D(b.hire),
    number: S(b.number, 20), curp: S(b.curp, 18).toUpperCase(), rfc: S(b.rfc, 13).toUpperCase(), nss: S(b.nss, 20),
    address: S(b.address, 200), contractType: S(b.contractType, 40),
    status: b.status === 'baja' ? 'baja' : 'activo', bajaDate: b.status === 'baja' ? D(b.bajaDate) : '',
    filledFrom: prev && prev.filledFrom ? prev.filledFrom : undefined,
    extra: prev && prev.extra ? prev.extra : {},
    src: prev ? prev.src : undefined,
    trainings,
    uniform: prev ? prev.uniform : undefined,
    vac: prev ? prev.vac : undefined,
    docs: prev ? prev.docs : [],
    createdAt: prev ? prev.createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  state.employees[id] = emp;
  persist();
  res.json(publicEmp(emp));
});

/* Uniform per employee: shirt, pants, shoes — each '' (nothing yet), 'pedido' (ordered) or 'entregado' (given), with size and date */
const UNI_ITEMS = ['camisa', 'pantalon', 'zapatos'], UNI_STATES = ['', 'pedido', 'entregado'];
app.post('/api/employees/:id/uniform', (req, res) => {
  const e = state.employees[req.params.id];
  if (!e) return res.status(404).json({ error: 'No se encontró el empleado.' });
  const { item, status, size, ordered, given } = req.body || {};
  if (!UNI_ITEMS.includes(item)) return res.status(400).json({ error: 'Prenda no válida.' });
  e.uniform = e.uniform || {};
  const cur = e.uniform[item] || {};
  const next = { ...cur };
  if (status !== undefined) {
    if (!UNI_STATES.includes(status)) return res.status(400).json({ error: 'Estado no válido.' });
    next.status = status;
    const today = new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
    if (status === 'pedido') next.ordered = today;
    if (status === 'entregado') { next.given = today; next.ordered = next.ordered || today; }
    if (!status) { delete next.ordered; delete next.given; }
    next.by = (req.user && (req.user.name || req.user.username)) || 'admin';
  }
  if (size !== undefined) next.size = S(size, 12);
  // dates typed by the user: an ordered date marks it ordered, a given date marks it given
  if (ordered !== undefined) { next.ordered = D(ordered) || undefined; if (next.ordered && !next.status) next.status = 'pedido'; if (!next.ordered && next.status === 'pedido') next.status = ''; next.by = (req.user && (req.user.name || req.user.username)) || 'admin'; }
  if (given !== undefined) { next.given = D(given) || undefined; if (next.given) next.status = 'entregado'; else if (next.status === 'entregado') next.status = next.ordered ? 'pedido' : ''; next.by = (req.user && (req.user.name || req.user.username)) || 'admin'; }
  for (const k of ['ordered', 'given']) if (!next[k]) delete next[k];
  e.uniform[item] = next;
  e.updatedAt = new Date().toISOString();
  persist();
  res.json(publicEmp(e));
});

app.delete('/api/employees/:id', (req, res) => {
  const e = state.employees[req.params.id];
  if (!e) return res.json({ ok: true });
  (e.docs || []).forEach(d => fs.rm(path.join(UPLOAD_DIR, d.stored), { force: true }, () => {}));
  delete state.employees[req.params.id];
  persist();
  res.json({ ok: true });
});

/* ---- documents ---- */
const TYPES = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const VIEWABLE = new Set(Object.values(TYPES));
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + (path.extname(file.originalname).toLowerCase() || '')),
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (TYPES[ext]) return cb(null, true);
    cb(Object.assign(new Error('Sube un PDF o una foto (JPG, PNG). Los archivos de Word guárdalos primero como PDF.'), { status: 400 }));
  },
});

app.post('/api/employees/:id/docs', (req, res) => {
  const e = state.employees[req.params.id];
  if (!e) return res.status(404).json({ error: 'Guarda primero los datos del empleado.' });
  upload.single('file')(req, res, err => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 20 MB. Escanéalo con menor resolución e inténtalo de nuevo.' : err.message;
      return res.status(400).json({ error: msg });
    }
    if (!req.file) return res.status(400).json({ error: 'Elige un archivo para subir.' });
    const ext = path.extname(req.file.originalname).toLowerCase();
    const doc = {
      id: crypto.randomBytes(10).toString('hex'),
      type: S(req.body.type, 60) || 'Otro',
      fileName: S(req.file.originalname, 160),
      size: req.file.size,
      mime: TYPES[ext],
      stored: req.file.filename,
      uploadedAt: new Date().toISOString(),
    };
    e.docs = (e.docs || []).concat(doc);
    e.updatedAt = doc.uploadedAt;
    persist();
    res.json(publicEmp(e));
  });
});

app.delete('/api/employees/:id/docs/:docId', (req, res) => {
  const e = state.employees[req.params.id];
  if (!e) return res.status(404).json({ error: 'No se encontró el empleado.' });
  const d = (e.docs || []).find(x => x.id === req.params.docId);
  if (d) {
    fs.rm(path.join(UPLOAD_DIR, d.stored), { force: true }, () => {});
    e.docs = e.docs.filter(x => x !== d);
    persist();
  }
  res.json(publicEmp(e));
});

app.get('/files/:docId', (req, res) => {
  for (const e of Object.values(state.employees)) {
    const d = (e.docs || []).find(x => x.id === req.params.docId);
    if (d) {
      res.set('Content-Type', d.mime || 'application/octet-stream');
      res.set('Content-Disposition', `${VIEWABLE.has(d.mime) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.fileName)}`);
      return res.sendFile(path.join(UPLOAD_DIR, d.stored), err => { if (err && !res.headersSent) res.status(404).send('No se encontró el archivo.'); });
    }
  }
  res.status(404).send('No se encontró el archivo.');
});

/* ---- downloadable reports ---- */
const reports = require('./reports');
const empList = () => Object.values(state.employees).filter(e => e.status !== 'baja' && !/no es empleado/i.test(e.name));
app.get('/reports/weekly.pdf', (req, res) => {
  const w = [30, 60, 90].includes(+req.query.days) ? +req.query.days : 60;
  reports.weekly(res, empList(), w);
});
app.get('/reports/past-due.pdf', (req, res) => reports.pastDue(res, empList()));
app.get('/reports/vacaciones.xlsx', async (req, res, next) => {
  try {
    const q = req.query.planta, plants = (Array.isArray(q) ? q : q != null ? [q] : []).map(String).slice(0, 100);
    const today = reports.todayISO(), wb = require('./expedientes-xlsx').buildVacaciones(Object.values(state.employees), today, plants);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="Saldo_vacaciones_${today}.xlsx"`);
    await wb.xlsx.write(res); res.end();
  } catch (e) { next(e); }
});
app.get('/reports/expedientes.xlsx', async (req, res, next) => {
  try {
    const today = reports.todayISO(), wb = require('./expedientes-xlsx').build(Object.values(state.employees), today, { bajas: req.query.bajas === '1' });
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="Expedientes_${today}.xlsx"`);
    await wb.xlsx.write(res); res.end();
  } catch (e) { next(e); }
});
app.get('/reports/calendar.pdf', (req, res) => {
  const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '') ? req.query.month : reports.todayISO().slice(0, 7);
  reports.calendar(res, empList(), m);
});

/* ---- Dropbox import (admin only, runs as a background job) ---- */
require('./importer')(app, { state, persist, UPLOAD_DIR, DATA_DIR });

/* ---- Comidas de Nuevos Ingresos (DELPHI) ---- */
require('./meals')(app, { DATA_DIR, getUser: () => state.auth.user });
require('./horarios')(app, { DATA_DIR });

/* ---- Asistente asistencia (Monclova) ---- */
/* ---- Vacaciones (Expedientes): LFT art. 76, kárdex CONTPAQi, días tomados ---- */
const vacaciones = require('./vacaciones')(app, { state, persist, who: req => (req.user && (req.user.name || req.user.username)) || 'admin' });
const asistencia = require('./asistencia')(app, { DATA_DIR, checador, vacaciones });
checador.adminRoutes(app, { who: req => (req.user && (req.user.name || req.user.username)) || 'admin' });
comedor.adminRoutes(app, { who: req => (req.user && (req.user.name || req.user.username)) || 'admin' });

/* ---- Contabilidad (accounting) ---- */
const books = require('./acc/routes')(app, { portal, DATA_DIR, users, ownerName: () => state.auth.user, rfc: process.env.COMPANY_RFC });

/* Central dashboard: a few live numbers from each tool, limited to what the user may open */
app.get('/api/hub', (req, res, next) => {
  try {
    const can = t => users.can(req.user, t);
    const out = { user: { name: req.user.name, tools: req.user.tools, roleLabel: req.user.owner ? 'Administrador' : users.label(req.user.tools) }, tools: {} };
    const now = new Date(Date.now() - 7 * 3600e3), today = now.toISOString().slice(0, 10);
    const days = d => Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 864e5);
    if (can('expedientes')) {
      const emps = empList(); let expired = 0, expiring = 0; const alerts = [], bdays = [];
      for (const e of emps) {
        for (const t of e.trainings || []) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(t.expires || '')) continue;
          const n = days(t.expires); if (n < 0) expired++; else if (n <= 30) expiring++;
          if (n <= 30) alerts.push({ name: e.name, what: t.name, days: n });
        }
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.birthday || '');
        if (m) { let y = +today.slice(0, 4), d = `${y}-${m[2]}-${m[3]}`; if (d < today) d = `${y + 1}-${m[2]}-${m[3]}`; const n = days(d); if (n <= 30) bdays.push({ name: e.name, days: n }); }
      }
      alerts.sort((a, b) => a.days - b.days); bdays.sort((a, b) => a.days - b.days);
      const plants = {}; for (const e of emps) { const k = e.site || 'Sin planta'; plants[k] = (plants[k] || 0) + 1; }
      out.tools.expedientes = { total: emps.length, expired, expiring, birthdays: bdays.length, birthdaysWeek: bdays.filter(x => x.days <= 7).length, plants: Object.entries(plants).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })), alerts: alerts.slice(0, 4), nextBirthdays: bdays.slice(0, 3) };
    }
    if (can('comidas')) {
      let hist = []; try { hist = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'meals', 'history.json'), 'utf8')); } catch (e) { hist = []; }
      hist.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const last = hist[hist.length - 1] || null, since = new Date(Date.now() - 30 * 864e5).toISOString();
      const recent = hist.filter(h => h.at >= since);
      out.tools.comidas = { runs: hist.length, last: last && { label: last.label, at: last.at, meals: last.meals, added: last.added, employees: last.employees, confFinal: last.confFinal, pending: last.pending }, added30: recent.reduce((a, h) => a + (h.added || 0), 0), runs30: recent.length, series: hist.slice(-8).map(h => ({ label: h.label, added: h.added || 0 })) };
    }
    if (can('asistencia')) { try { out.tools.asistencia = asistencia.summary(); } catch (e) { console.error(e); } }
    if (can('contabilidad')) {
    const d = books.withCache(() => books.dashboard());
    out.tools.contabilidad = { payable: d.payable, payableOverdue: d.payableOverdue, receivable: d.receivable, receivableOverdue: d.receivableOverdue, banks: r2h(d.banks.reduce((a, b) => a + b.balance, 0)), drafts: d.drafts, portalPending: portal.pendingCount(), month: d.month, pnl: d.pnl, series: d.series.slice(-6), dueSoon: d.dueSoon.slice(0, 3).map(x => ({ partner: x.partner, due: x.due, amount: x.amount })) };
    }
    if (can('nomina') && books.payroll) {
      const L = books.payroll.list(), mx = books.payroll.matrix(8);
      out.tools.nomina = { last: L.periods[0] || null, count: L.periods.length, series: mx.periods.map(p => ({ label: `S${p.periodNo || ''}`, cost: p.total })), plants: mx.rows.slice(0, 4).map(r => ({ plant: r.plant, cost: L.periods[0] ? r.cells[L.periods[0].id] || 0 : 0 })) };
    }
    res.json(out);
  } catch (e) { next(e); }
});
const r2h = n => Math.round(n * 100) / 100;

app.use((err, req, res, next) => { console.error(err); res.status(err.status || 500).json({ error: 'Ocurrió un error en el servidor.' }); });

app.listen(PORT, () => console.log(`AVE Staff Records on port ${PORT}, data in ${DATA_DIR}`));
