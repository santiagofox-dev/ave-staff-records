'use strict';
/* Supplier portal. Each enabled supplier signs in with its own username and password (or opens its
   personal link, which fills in the username) and uploads its invoice (XML/PDF) plus a photo of the
   delivery receipt, choosing the plant it was delivered to (any of our plants; one plant per invoice).
   Uploads land in Contabilidad as drafts dated "received today", so credit days start from the upload.
   The admin can pause an account at any time; a paused account is signed out on its next request. */
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { importFiles, storeFile } = require('./importer');
const { TYPES, addDays } = require('./core');

const IMG = /\.(jpe?g|png|webp|heic|heif)$/i;
const IMG_TYPES = /^image\/(jpeg|png|webp|heic|heif)$/i;
const PLANTS = { B1: 'Jabil B1', B3: 'Jabil B3' };
// every supplier can pick any of our plants (Contabilidad → Configuración), grouped by city
const plantsFor = b => b.plantNames();
const plantGroups = b => { const g = []; for (const n of b.plantNames()) { const city = b.plantCity(n) || ''; let x = g.find(y => y.city === city); if (!x) g.push(x = { city, plants: [] }); x.plants.push(n); } return g; };
const WORDS = ['naranja', 'tortuga', 'ventana', 'canela', 'tomate', 'girasol', 'paloma', 'cereza', 'limonada', 'castillo', 'pradera', 'tortilla', 'mariposa', 'durazno', 'galleta', 'pelota', 'cometa', 'abanico', 'aguacate', 'ballena', 'bosque', 'caballo', 'camino', 'campana', 'cascada', 'cebolla', 'conejo', 'delfin', 'espiga', 'estrella', 'frijol', 'granero', 'guitarra', 'jardin', 'lechuga', 'lluvia', 'maceta', 'manzana', 'molino', 'nopal', 'oliva', 'panal', 'pepino', 'perico', 'pimienta', 'plátano', 'puente', 'rancho', 'sandia', 'semilla', 'sombrero', 'tambor', 'trigo', 'tulipan', 'verano', 'violeta', 'zanahoria', 'avena', 'brisa', 'cactus', 'colibri', 'coyote', 'elote', 'fogata', 'gaviota', 'higuera', 'laguna', 'mezquite', 'nogal', 'papaya', 'piñata'].map(w => w.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ñ/g, 'n'));
const pick = () => WORDS[crypto.randomInt(WORDS.length)];
const twoWords = () => { let a = pick(), b = pick(); while (b === a) b = pick(); return `${a}.${b}`; };
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');
/* So the admin can look a supplier's password up later, a copy is kept encrypted (AES-256-GCM, key from SESSION_SECRET);
   sign-in still checks the hash. Passwords set before this existed can't be shown: generate a new one. */
const PW_KEY = crypto.createHash('sha256').update('portal-pw:' + (process.env.SESSION_SECRET || 'dev')).digest();
function sealPw(pw) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', PW_KEY, iv); const enc = Buffer.concat([c.update(String(pw), 'utf8'), c.final()]); return [iv, c.getAuthTag(), enc].map(x => x.toString('base64')).join('.'); }
function openPw(sealed) { try { const [iv, tag, enc] = String(sealed).split('.').map(x => Buffer.from(x, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', PW_KEY, iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); } catch (e) { return null; } }

module.exports = function portal(app, { books: getBooks, pdf, publicUrl, secret }) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { files: 21, fileSize: 15 * 1024 * 1024 } });
  const hits = new Map(), fails = new Map();
  const localToday = () => new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10); // Ciudad Juárez
  const PROD = process.env.NODE_ENV === 'production';

  /* ---- vendor session: signed cookie, separate from the staff login ---- */
  const sign = s => crypto.createHmac('sha256', secret).update('portal:' + s).digest('base64url');
  const COOKIE = 'ave_v', MAX = 30 * 864e5;
  function setSession(res, v) {
    const val = `${v.id}.${v.portal.account.ver}.${Date.now() + MAX}`;
    res.cookie(COOKIE, `${val}.${sign(val)}`, { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: MAX, path: '/' });
  }
  function current(req) {
    const raw = String((req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '=')) || '').slice(COOKIE.length + 1);
    const parts = decodeURIComponent(raw).split('.'); if (parts.length !== 4) return null;
    const [id, ver, exp, sig] = parts, val = `${id}.${ver}.${exp}`, want = sign(val);
    if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) || +exp < Date.now()) return null;
    const v = getBooks().partner(id);
    return v && v.portal && v.portal.enabled && v.portal.account && v.portal.account.ver === ver ? v : null;
  }
  const needVendor = (req, res, next) => {
    const v = current(req);
    if (!v) return res.status(401).json({ error: 'Tu sesión terminó o tu acceso está pausado. Vuelve a entrar.' });
    req.vendor = v; next();
  };

  const statusOf = (b, d) => {
    if (d.state === 'cancelled') return { key: 'rechazada', label: 'Cancelada' };
    if (d.state === 'erased') return { key: 'rechazada', label: 'Eliminada por Grupo AVE' };
    if (d.state === 'draft') return { key: 'revision', label: 'En revisión' };
    // suppliers don't see whether or when we paid: an accepted factura just says so
    return { key: 'aceptada', label: 'Aceptada' };
  };

  const page = (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, '..', 'public', 'proveedor.html')); };
  app.get('/proveedores', page);
  app.get('/proveedor/:token', page);

  // personal link → fills in the username on the sign-in screen
  app.get('/api/portal/hint/:token', (req, res) => {
    const t = String(req.params.token || '');
    const v = /^[A-Za-z0-9_-]{24,64}$/.test(t) && getBooks().db.partners.find(p => p.portal && p.portal.token === t);
    if (!v) return res.status(404).json({ error: 'Este enlace no es válido. Entra con tu usuario y contraseña.' });
    res.json({ name: v.name, username: v.portal.account ? v.portal.account.username : '', paused: !v.portal.enabled });
  });

  app.post('/api/portal/login', (req, res) => {
    const ip = req.ip, f = fails.get(ip) || { n: 0, until: 0 };
    if (f.until > Date.now()) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
    const { username, password } = req.body || {};
    const u = String(username || '').trim().toLowerCase();
    const v = getBooks().db.partners.find(p => p.portal && p.portal.account && p.portal.account.username === u);
    const salt = v ? v.portal.account.salt : '00', got = Buffer.from(hashPw(String(password || '').trim().toLowerCase(), salt), 'hex');
    if (!v || !crypto.timingSafeEqual(got, Buffer.from(v.portal.account.hash, 'hex'))) {
      f.n++; if (f.n >= 8) { f.until = Date.now() + 15 * 60e3; f.n = 0; } fails.set(ip, f);
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
    }
    if (!v.portal.enabled) return res.status(403).json({ error: 'Tu acceso al portal está pausado. Comunícate con Grupo AVE.' });
    fails.delete(ip);
    v.portal.account.lastLogin = new Date().toISOString(); getBooks().save();
    setSession(res, v); res.json({ ok: true });
  });
  app.post('/api/portal/logout', (req, res) => { res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true }); });

  app.post('/api/portal/password', needVendor, (req, res) => {
    const { current: cur, next } = req.body || {}, a = req.vendor.portal.account;
    if (!crypto.timingSafeEqual(Buffer.from(hashPw(String(cur || '').trim().toLowerCase(), a.salt), 'hex'), Buffer.from(a.hash, 'hex'))) return res.status(400).json({ error: 'La contraseña actual no es correcta.' });
    const n = String(next || '').trim().toLowerCase();
    if (n.length < 8) return res.status(400).json({ error: 'La contraseña nueva debe tener al menos 8 caracteres.' });
    a.salt = crypto.randomBytes(16).toString('hex'); a.hash = hashPw(n, a.salt); a.sealed = sealPw(n); a.ver = crypto.randomBytes(6).toString('hex'); a.changedByVendor = new Date().toISOString();
    getBooks().log(`Proveedor: ${req.vendor.name}`, 'cambió su contraseña', 'portal', req.vendor.id, '');
    getBooks().save(); setSession(res, req.vendor); res.json({ ok: true });
  });

  /* An invoice is the supplier's when it is on their record, or when its XML was issued with their RFC (the same
     supplier can have a second record, e.g. one created by the accountant's import before the portal account). */
  const emisorRfc = d => String((d.cfdi && d.cfdi.emisor && d.cfdi.emisor.rfc) || '').toUpperCase();
  const ownsDoc = (v, d) => d.partnerId === v.id || (!!v.rfc && emisorRfc(d) === String(v.rfc).toUpperCase());
  /* every upload is remembered on the supplier, also the ones where nothing was saved, so we can see why */
  function noteAttempt(v, a) {
    v.portal.attempts = [...(v.portal.attempts || []), a].slice(-25);
  }

  app.get('/api/portal/me', needVendor, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = getBooks(), v = req.vendor;
    // the supplier only sees what they uploaded themselves, and invoices of ours they sent too (to confirm or already confirmed)
    const docs = b.db.docs.filter(d => ownsDoc(v, d) && TYPES[d.type].side === 'ap' && d.state !== 'erased' && (d.portal || d.vendorReview)).sort((a, c) => (c.received || c.date).localeCompare(a.received || a.date)).slice(0, 60)
      .map(d => ({ ...reviewView(b, d), status: statusOf(b, d) }));
    res.json({ vendor: { name: v.name, rfc: v.rfc || '', terms: v.terms || 0, username: v.portal.account.username, test: !!v.portal.test }, company: { name: b.db.company.name }, plants: plantsFor(b), plantGroups: plantGroups(b), docs });
  });

  /* An invoice our team already loaded (e.g. from the accountant's package) is shown back to the supplier with
     the data we have, so they confirm it matches or say what's wrong. */
  const hasReceipt = d => (d.files || []).some(f => f.receipt);
  function reviewView(b, d) {
    const r = d.vendorReview || (d.portal ? { status: 'ok' } : null);
    return { id: d.id, folio: `${d.serie || ''}${d.folio || ''}` || (d.uuid || '').slice(0, 8), date: d.date, received: d.received || d.date,
      plant: b.plantOf(d) || '', due: d.state === 'posted' ? d.due : addDays(d.received || d.date, (b.partner(d.partnerId) || {}).terms || 0),
      subtotal: Math.round(((d.subtotal || 0) - (d.discount || 0)) * 100) / 100, iva: d.traslados || 0, retenciones: d.retenciones || 0, total: d.total,
      hasReceipt: hasReceipt(d), review: r ? { status: r.status, plant: r.plant || '', comment: r.comment || '', at: r.doneAt || r.at } : null };
  }
  /* Confirm or dispute an invoice we already have. Confirming needs the delivery-receipt photo (sent now, or
     already attached when they uploaded it); multipart so the photo comes with the answer. */
  app.post('/api/portal/review', needVendor, (req, res, next) => {
    upload.fields([{ name: 'recibo', maxCount: 15 }])(req, res, err => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'La foto pasa de 15 MB.' : err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT' ? 'Son demasiadas fotos: hasta 15 por factura.' : 'No se pudo recibir la foto.' });
      try {
        const b = getBooks(), v = req.vendor, body = req.body || {};
        const ok = body.ok === true || body.ok === 'true', comment = body.comment, plant = body.plant;
        const d = b.doc(String(body.id || ''));
        if (!d || !ownsDoc(v, d) || d.state === 'erased' || !(d.portal || d.vendorReview)) return res.status(404).json({ error: 'No encontramos esa factura.' });
        const name = f => Buffer.from(f.originalname, 'latin1').toString('utf8');
        const recs = ((req.files || {}).recibo || []).filter(f => IMG.test(name(f)) || IMG_TYPES.test(f.mimetype));
        for (const f of recs) {
          const sha = crypto.createHash('sha1').update(f.buffer).digest('hex').slice(0, 16);
          if ((d.files || []).some(x => x.sha === sha)) continue;
          d.files.push({ ...storeFile(b, `Recibo de entrega (proveedor)${(path.extname(name(f)) || '.jpg').toLowerCase()}`, f.buffer), kind: 'img', receipt: true });
        }
        if (ok && !hasReceipt(d)) return res.status(400).json({ error: 'Sube la foto del recibo de entrega de esta factura para confirmarla.' });
        const now = new Date().toISOString(), day = localToday().split('-').reverse().join('/');
        const r = d.vendorReview = { ...(d.vendorReview || {}), doneAt: now };
        const pl = plantsFor(b).includes(String(plant || '')) ? String(plant) : (r.plant || '');
        if (ok) {
          r.status = 'ok'; r.comment = '';
          if (pl && !d.plant) d.plant = pl;
          d.warnings = [`El proveedor confirmó el ${day} que los datos coinciden${pl ? ` (planta ${pl})` : ''}, con foto del recibo de entrega.`, ...(d.warnings || []).filter(w => !/^El proveedor (confirmó|indicó)/.test(w))];
        } else {
          const c = String(comment || '').trim().slice(0, 500);
          if (!c) return res.status(400).json({ error: 'Escribe qué no coincide.' });
          r.status = 'disputed'; r.comment = c;
          d.warnings = [`El proveedor indicó el ${day} que NO coincide: "${c}"`, ...(d.warnings || []).filter(w => !/^El proveedor (confirmó|indicó)/.test(w))];
        }
        b.log(`Proveedor: ${v.name}`, ok ? 'confirmó factura' : 'reportó diferencia en factura', 'documento', d.id, `${d.serie || ''}${d.folio || ''}${ok ? '' : ': ' + r.comment}`);
        b.save();
        res.json(reviewView(b, d));
      } catch (e) { next(e); }
    });
  });

  app.post('/api/portal/upload', needVendor, (req, res, next) => {
    const v = req.vendor, now = Date.now(), list = (hits.get(v.id) || []).filter(t => now - t < 3600e3);
    if (list.length >= 40) return res.status(429).json({ error: 'Demasiadas cargas en la última hora. Intenta más tarde.' });
    upload.fields([{ name: 'factura', maxCount: 6 }, { name: 'recibo', maxCount: 15 }])(req, res, async err => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Un archivo pasa de 15 MB.' : err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT' ? 'Son demasiados archivos: hasta 6 de factura y 15 fotos del recibo.' : 'No se pudieron recibir los archivos.' });
      try {
        const raw = String((req.body || {}).plant || '').trim(), allowed = plantsFor(getBooks());
        const plantName = allowed.find(x => x === raw) || PLANTS[raw.toUpperCase()] && allowed.includes(PLANTS[raw.toUpperCase()]) && PLANTS[raw.toUpperCase()] || (allowed.length === 1 ? allowed[0] : '');
        if (!plantName) return res.status(400).json({ error: 'Elige la planta de la factura.' });
        const name = f => Buffer.from(f.originalname, 'latin1').toString('utf8');
        const fact = (req.files.factura || []).map(f => ({ name: name(f), buf: f.buffer })).filter(f => /\.(xml|pdf)$/i.test(f.name));
        const recs = (req.files.recibo || []).filter(f => IMG.test(name(f)) || IMG_TYPES.test(f.mimetype));
        if (!fact.length) return res.status(400).json({ error: 'Sube la factura: el XML (y el PDF si lo tienes).' });
        if (!recs.length) return res.status(400).json({ error: 'Falta la foto del recibo de entrega.' });
        list.push(now); hits.set(v.id, list);
        const b = getBooks();
        const out = await importFiles(b, fact, `Proveedor: ${v.name}`, pdf, { vendor: v, test: !!v.portal.test });
        const created = out.created.map(c => b.doc(c.id)).filter(Boolean);
        const at = new Date().toISOString(), recv = localToday();
        for (const d of created) {
          recs.forEach((f, i) => {
            const ext = (path.extname(name(f)) || ('.' + (f.mimetype.split('/')[1] || 'jpg'))).toLowerCase();
            d.files.push({ ...storeFile(b, `Recibo de entrega${recs.length > 1 ? ' ' + (i + 1) : ''}${ext}`, f.buffer), kind: 'img', receipt: true });
          });
          d.portal = { at, ip: req.ip }; d.plant = plantName;
          d.received = recv; d.due = b.defaultDue(d);
          d.ref = d.ref || plantName;
          d.warnings = [`Subida por el proveedor desde el portal el ${recv} para ${plantName}, con foto del recibo de entrega.`, ...(d.warnings || [])];
          if (v.portal.test) { d.test = true; d.warnings.unshift('FACTURA DE PRUEBA del proveedor fantasma: no la publiques; elimínala cuando termines.'); }
        }
        // already registered by us: attach their receipt photo and ask them to confirm our data
        const keyU = s => String(s || '').toUpperCase();
        const dupDocs = [...new Set(out.duplicates.map(x => x.id || (b.db.docs.find(d => x.uuid && keyU(d.uuid) === keyU(x.uuid) && d.state !== 'erased') || {}).id).filter(Boolean))]
          .map(id => b.doc(id)).filter(d => d && d.state !== 'erased');
        const already = dupDocs.filter(d => ownsDoc(v, d));
        // already registered under another supplier record with the RFC of the XML: keep their photo there and flag
        // the account so it can be joined to that record (before, this was silently dropped — Dec 12 2026)
        const conflicts = dupDocs.filter(d => !ownsDoc(v, d) && emisorRfc(d) && TYPES[d.type].side === 'ap');
        for (const d of conflicts) {
          for (const f of recs) {
            const sha = crypto.createHash('sha1').update(f.buffer).digest('hex').slice(0, 16);
            if ((d.files || []).some(x => x.sha === sha)) continue;
            d.files.push({ ...storeFile(b, `Recibo de entrega (proveedor)${(path.extname(name(f)) || '.jpg').toLowerCase()}`, f.buffer), kind: 'img', receipt: true });
          }
          d.warnings = [`El proveedor la volvió a subir desde el portal (cuenta «${v.name}») el ${recv} con foto del recibo; esa cuenta está en otro registro de proveedor: únelos en Portal de proveedores.`, ...(d.warnings || []).filter(w => !/^El proveedor la volvió a subir desde el portal/.test(w))];
          if (!d.vendorReview || d.vendorReview.status !== 'ok') d.vendorReview = { ...(d.vendorReview || {}), status: d.vendorReview && d.vendorReview.status === 'disputed' ? 'disputed' : 'pending', at, plant: plantName };
          const o = b.partner(d.partnerId);
          v.portal.conflict = { rfc: emisorRfc(d), partnerId: d.partnerId, name: o ? o.name : '', at };
        }
        for (const e of out.errors) {
          const m = /El RFC (\S+) pertenece a otro proveedor registrado/.exec(e.error || '');
          const o = m && b.findPartnerByRfc(m[1]);
          if (o && o.id !== v.id) v.portal.conflict = { rfc: m[1], partnerId: o.id, name: o.name, at };
        }
        for (const d of already) {
          for (const f of recs) {
            const sha = crypto.createHash('sha1').update(f.buffer).digest('hex').slice(0, 16);
            if ((d.files || []).some(x => x.sha === sha)) continue;
            d.files.push({ ...storeFile(b, `Recibo de entrega (proveedor)${(path.extname(name(f)) || '.jpg').toLowerCase()}`, f.buffer), kind: 'img', receipt: true });
          }
          if (!d.vendorReview || d.vendorReview.status !== 'ok') d.vendorReview = { ...(d.vendorReview || {}), status: d.vendorReview && d.vendorReview.status === 'disputed' ? 'disputed' : 'pending', at, plant: plantName };
        }
        const reasons = [...out.errors.map(e => `${e.file}: ${e.error}`), ...out.skipped.map(x => `${x.file}: ${x.reason}`)];
        if (conflicts.length) reasons.push(`${conflicts.length} ya registrada(s) en otro registro del proveedor (RFC ${emisorRfc(conflicts[0])})`);
        noteAttempt(v, { at, plant: plantName, files: fact.map(f => f.name).slice(0, 8), created: created.length, already: already.length, conflicts: conflicts.length, reasons: reasons.slice(0, 8) });
        b.log(`Proveedor: ${v.name}`, 'subió desde el portal', 'facturas', v.id, `${created.length} facturas nuevas, ${already.length} ya registradas, para ${plantName}, ${recs.length} fotos${reasons.length ? ' · ' + reasons.join(' · ') : ''}`);
        b.save();
        if (conflicts.length) out.errors.push(...conflicts.map(d => ({ error: `La factura ${d.serie || ''}${d.folio || ''} ya la tenemos registrada con tu RFC ${emisorRfc(d)}; guardamos tu foto del recibo y avisamos a Grupo AVE para que aparezca en tu cuenta. No tienes que volver a subirla.` })));
        const errs = out.errors.map(e => /pertenece a otro proveedor registrado/.test(e.error || '') ? { ...e, error: `Tu RFC ya está dado de alta en Grupo AVE en otro registro de proveedor, por eso no se guardó ${e.file || 'la factura'}. Ya avisamos a Grupo AVE para unirlo a tu cuenta; vuelve a subirla cuando te confirmen.` } : e);
        out.errors.length = 0; out.errors.push(...errs);
        res.json({ plant: plantName, review: already.map(d => reviewView(b, d)), created: created.map(d => ({ folio: `${d.serie || ''}${d.folio || ''}`, total: d.total, due: d.due })), duplicates: out.duplicates.length - conflicts.length, errors: out.errors.map(e => e.error), skipped: out.skipped.map(s => s.reason), pdfOnly: out.created.filter(c => c.pdfOnly).length });
      } catch (e) { next(e); }
    });
  });

  /* ---------- admin side (behind login; role checks in acc/routes.js) ---------- */
  const base = req => publicUrl || (req.protocol + '://' + req.get('host'));
  const newToken = () => crypto.randomBytes(24).toString('base64url');
  const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 32);
  function setPassword(p, pw) { const a = p.portal.account; a.salt = crypto.randomBytes(16).toString('hex'); a.hash = hashPw(pw, a.salt); a.sealed = sealPw(pw); a.ver = crypto.randomBytes(6).toString('hex'); a.set = new Date().toISOString(); }
  return {
    list(req) {
      const b = getBooks();
      return b.db.partners.filter(p => p.portal).map(p => {
        const docs = b.db.docs.filter(d => d.portal && ownsDoc(p, d));
        const last = docs.map(d => d.portal.at).sort().pop() || null, acc = p.portal.account || null;
        const tries = p.portal.attempts || [], lastTry = tries[tries.length - 1] || null;
        const conflict = p.portal.conflict && b.partner(p.portal.conflict.partnerId) && !(b.partner(p.portal.conflict.partnerId).portal || {}).enabled ? p.portal.conflict : null;
        // no RFC yet: a record with an RFC whose name contains this one's is very likely the same supplier
        const words = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(s\.?\s?a\.?|de|c\.?v\.?|r\.?l\.?|sapi|sas|la|el|los|las|y)\b/g, ' ').replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).filter(w => w.length > 1);
        const mine = words(p.name), twin = !conflict && !p.rfc && !p.portal.test && mine.length >= 2 && b.db.partners.find(o => o.id !== p.id && o.rfc && !(o.portal && o.portal.enabled) && (w => mine.every(x => w.includes(x)))(words(o.name)));
        const suggest = conflict || (twin ? { rfc: twin.rfc, partnerId: twin.id, name: twin.name, guess: true } : null);
        return { test: !!p.portal.test, id: p.id, name: p.name, rfc: p.rfc, terms: p.terms, region: p.portal.region, enabled: !!p.portal.enabled, link: `${base(req)}/proveedor/${p.portal.token}`, login: `${base(req)}/proveedores`,
          username: acc ? acc.username : '', hasPassword: !!(acc && acc.hash), canShow: !!(acc && acc.sealed), lastLogin: acc ? acc.lastLogin || null : null, changedByVendor: !!(acc && acc.changedByVendor), uploads: docs.length, pending: docs.filter(d => d.state === 'draft').length, last, lastTry, attempts: tries.slice(-10).reverse(), conflict: suggest };
      }).sort((a, c) => a.name.localeCompare(c.name, 'es'));
    },
    enable(req, partnerId, region, user, test) {
      const b = getBooks(), p = b.partner(partnerId);
      if (!p) { const e = new Error('No se encontró el proveedor.'); e.status = 404; throw e; }
      p.portal = { ...(p.portal || {}), token: (p.portal && p.portal.token) || newToken(), enabled: true, region: region || (p.portal && p.portal.region) || 'Chihuahua', test: !!(test || (p.portal && p.portal.test)), since: (p.portal && p.portal.since) || new Date().toISOString() };
      p.supplier = true;
      b.log(user, 'activó portal', 'contacto', p.id, p.name);
      return p;
    },
    /* Move a supplier's portal account onto their other record (the one with the RFC and the invoices), so what they
       uploaded and what we already had show up together. Drafts the account created move with it. */
    link(partnerId, targetId, user) {
      const b = getBooks(), p = b.partner(partnerId), t = b.partner(targetId);
      if (!p || !p.portal || !t || p.id === t.id) { const e = new Error('No se encontró el proveedor.'); e.status = 404; throw e; }
      if (t.portal && t.portal.enabled) { const e = new Error(`${t.name} ya tiene su propio acceso al portal.`); e.status = 400; throw e; }
      if (p.rfc && t.rfc && p.rfc !== t.rfc) { const e = new Error(`Los RFC no coinciden (${p.rfc} y ${t.rfc}).`); e.status = 400; throw e; }
      let moved = 0;
      for (const d of b.db.docs) if (d.partnerId === p.id && d.state === 'draft') { d.partnerId = t.id; moved++; }
      t.portal = { ...p.portal, conflict: undefined, region: p.portal.region || (t.portal && t.portal.region) };
      delete t.portal.conflict;
      t.supplier = true;
      if (!t.terms && p.terms) t.terms = p.terms;
      delete p.portal;
      b.log(user, 'unió el acceso al portal', 'contacto', t.id, `${p.name} → ${t.name}${moved ? `, ${moved} borradores movidos` : ''}`);
      return { ok: true, moved, name: t.name };
    },
    disable(partnerId, user) { const b = getBooks(), p = b.partner(partnerId); if (p && p.portal) { p.portal.enabled = false; b.log(user, 'pausó el acceso al portal', 'contacto', p.id, p.name); } return p; },
    regenerate(partnerId, user) { const b = getBooks(), p = b.partner(partnerId); if (p && p.portal) { p.portal.token = newToken(); b.log(user, 'cambió el enlace del portal', 'contacto', p.id, p.name); } return p; },
    /* the admin looks up a supplier's current password (logged) */
    password(partnerId, user) {
      const b = getBooks(), p = b.partner(partnerId), a = p && p.portal && p.portal.account;
      if (!a || !a.hash) { const e = new Error('Este proveedor todavía no tiene contraseña.'); e.status = 404; throw e; }
      const pw = a.sealed ? openPw(a.sealed) : null;
      if (!pw) { const e = new Error('Esta contraseña se creó antes de que se guardaran para consulta. Genera una nueva para poder verla después.'); e.status = 404; throw e; }
      b.log(user, 'vio la contraseña del portal', 'contacto', p.id, p.name);
      return { id: p.id, name: p.name, username: a.username, password: pw, changedByVendor: a.changedByVendor || null };
    },
    /* create the account if missing (username from the request or the name) and set a fresh two-word password; returns it once */
    credentials(partnerId, wantUser, user, wantPw) {
      const b = getBooks(), p = b.partner(partnerId);
      if (!p || !p.portal) { const e = new Error('Primero agrega el proveedor al portal.'); e.status = 400; throw e; }
      let username = p.portal.account && p.portal.account.username;
      if (wantUser || !username) {
        let u = slug(wantUser || p.name.split(/\s+/).slice(0, 2).join(' '));
        if (!/^[a-z0-9][a-z0-9.]{2,31}$/.test(u)) { const e = new Error('Usuario no válido: usa letras, números y punto (3 a 32).'); e.status = 400; throw e; }
        const taken = b.db.partners.some(x => x.id !== p.id && x.portal && x.portal.account && x.portal.account.username === u);
        if (taken) { const e = new Error(`El usuario ${u} ya lo tiene otro proveedor.`); e.status = 400; throw e; }
        username = u;
      }
      const password = wantPw ? String(wantPw).trim().toLowerCase() : twoWords();
      if (password.length < 8) { const e = new Error('La contraseña debe tener al menos 8 caracteres.'); e.status = 400; throw e; }
      p.portal.account = { ...(p.portal.account || {}), username };
      delete p.portal.account.changedByVendor;
      setPassword(p, password);
      b.log(user, 'generó contraseña del portal', 'contacto', p.id, `${p.name} (${username})`);
      return { id: p.id, name: p.name, username, password };
    },
    pendingCount() { return getBooks().db.docs.filter(d => d.portal && d.state === 'draft' && !d.test).length; },
  };
};
