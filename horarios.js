'use strict';
/* COMIDAS POR HORARIO: upload any Excel of meal registrations and get it back with a new column
   "Tipo de comida" assigned from the time each one was registered, plus a summary sheet by day.
     06:50–09:45 Desayuno · 11:20–16:50 Comida · 17:00–20:30 Cena · 21:30–00:00 Colación · 02:00–03:00 TT
   Both ends count (to the minute: 09:45:59 is still Desayuno). Anything else is "Fuera de horario". */
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const M = require('./meals-core');

const RANGES = [
  { label: 'Desayuno', from: '06:50', to: '09:45' },
  { label: 'Comida', from: '11:20', to: '16:50' },
  { label: 'Cena', from: '17:00', to: '20:30' },
  { label: 'Colación', from: '21:30', to: '00:00' },
  { label: 'TT', from: '02:00', to: '03:00' },
];
const OUT = 'Fuera de horario';
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** ranges from the page: same five meals, each with from/to as HH:MM */
function cleanRanges(list) {
  if (!Array.isArray(list)) return null;
  const out = RANGES.map(def => { const x = list.find(r => r && r.label === def.label) || {}; return { label: def.label, from: String(x.from || '').trim(), to: String(x.to || '').trim() }; });
  const bad = out.find(r => !HHMM.test(r.from) || !HHMM.test(r.to));
  if (bad) throw Object.assign(new Error(`Revisa el horario de ${bad.label}: usa HH:MM, por ejemplo 06:50.`), { status: 400 });
  return out;
}
const LABELS = [...RANGES.map(r => r.label), OUT];
const FILL = { Desayuno: 'FFFFF1D6', Comida: 'FFE3F1E8', Cena: 'FFE4ECF8', 'Colación': 'FFF1E6F7', TT: 'FFEDEDED', [OUT]: 'FFFBE1DE' };
const min = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/** seconds since midnight → meal type ('' when there is no time) */
function classify(sec, ranges = RANGES) {
  if (sec == null || !Number.isFinite(sec)) return '';
  const t = Math.floor(sec / 60) % 1440;
  for (const r of ranges) {
    const a = min(r.from), b = min(r.to);
    if (a <= b ? t >= a && t <= b : t >= a || t <= b) return r.label; // 21:30–00:00 crosses midnight
  }
  return OUT;
}

const txt = v => { if (v == null) return ''; if (v instanceof Date) return v.toISOString(); if (typeof v === 'object') return String(v.result ?? v.text ?? (v.richText ? v.richText.map(x => x.text).join('') : '')); return String(v); };
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const val = v => (v && typeof v === 'object' && !(v instanceof Date) && 'result' in v) ? v.result : v;
/** Does this cell carry a time of day? (a Date with hours, a fraction of a day, or text with h:mm) */
function hasTime(v) {
  v = val(v);
  if (v instanceof Date) return v.getUTCHours() + v.getUTCMinutes() + v.getUTCSeconds() > 0 || v.getUTCFullYear() < 1901;
  if (typeof v === 'number') return v > 0 && v % 1 !== 0;
  return /\b\d{1,2}:\d{2}/.test(String(v || ''));
}

/** Where are the header row, the time column and the date column in this sheet? */
function locate(ws) {
  const last = Math.min(ws.rowCount, 20);
  for (let r = 1; r <= last; r++) {
    const cells = []; ws.getRow(r).eachCell({ includeEmpty: false }, (c, n) => cells.push([n, norm(txt(c.value))]));
    if (!cells.length) continue;
    const timeH = cells.filter(([, v]) => /\bHORA\b|\bTIME\b|HORARIO|CHECADA|REGISTRO/.test(v));
    const dateH = cells.filter(([, v]) => /\bFECHA\b|\bDATE\b|\bDIA\b/.test(v));
    if (!timeH.length && !dateH.length) continue;
    const sample = c => { let n = 0, t = 0; for (let k = r + 1; k <= Math.min(ws.rowCount, r + 60); k++) { const v = ws.getRow(k).getCell(c).value; if (v == null || v === '') continue; n++; if (hasTime(v)) t++; } return n ? t / n : 0; };
    // the time column: a "Hora" header whose values have times; otherwise a "Fecha" column that also carries the time
    let timeCol = (timeH.find(([c]) => sample(c) >= 0.5) || [])[0];
    if (!timeCol) timeCol = (dateH.find(([c]) => sample(c) >= 0.5) || [])[0];
    if (!timeCol) continue;
    const dateCol = (dateH.find(([c]) => c !== timeCol) || dateH.find(([c]) => c === timeCol) || [])[0] || null;
    return { headerRow: r, timeCol, dateCol, timeName: txt(ws.getRow(r).getCell(timeCol).value).trim() };
  }
  return null;
}

/* Adds "Tipo de comida" to one sheet whose registration times are in loc.timeCol; counts go to `acc`. */
function annotate(ws, loc, ranges, acc, extra) {
  const hdr = ws.getRow(loc.headerRow);
  let lastCol = 0; hdr.eachCell({ includeEmpty: false }, (c, n) => { lastCol = Math.max(lastCol, n); });
  let newCol = lastCol + 1;
  hdr.eachCell({ includeEmpty: false }, (c, n) => { if (norm(txt(c.value)) === 'TIPO DE COMIDA') newCol = n; }); // processing the same file again replaces the column
  const hc = hdr.getCell(newCol), tc = hdr.getCell(loc.timeCol);
  hc.value = 'Tipo de comida'; hc.style = JSON.parse(JSON.stringify(tc.style || {})); hc.font = { ...(tc.font || {}), bold: true };
  ws.getColumn(newCol).width = Math.max(ws.getColumn(newCol).width || 0, 18);
  // text dates: decide once per sheet whether they read month-first (scanner exports) or day-first
  let mdy = 0, dmy = 0;
  if (loc.dateCol) for (let r = loc.headerRow + 1; r <= ws.rowCount; r++) { const m = String(val(ws.getRow(r).getCell(loc.dateCol).value) || '').match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-]\d{2,4}/); if (m) { if (+m[2] > 12) mdy++; else if (+m[1] > 12) dmy++; } }
  const order = mdy > dmy ? 'MDY' : 'DMY';
  const counts = Object.fromEntries(LABELS.map(l => [l, 0])); let n = 0, blank = 0;
  for (let r = loc.headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    let any = false; row.eachCell({ includeEmpty: false }, (c, k) => { if (k !== newCol) any = true; });
    if (!any) continue;
    const tv = row.getCell(loc.timeCol).value, label = classify(hasTime(tv) || typeof val(tv) === 'string' ? M.toSeconds(tv) : null, ranges);
    const cell = row.getCell(newCol);
    if (!label) { cell.value = 'Sin hora'; blank++; acc.noTime++; continue; }
    cell.value = label; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[label] } };
    counts[label]++; acc.totals[label]++; n++; acc.rows++;
    if (extra) { acc.nr[label]++; acc.nrRows++; }
    const d = loc.dateCol ? M.toYMD(row.getCell(loc.dateCol).value, order) : null;
    const key = d && d.y ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : 'Sin fecha';
    for (const [map, on] of [[acc.byDay, true], [acc.byDayNR, extra]]) { if (!on) continue; if (!map.has(key)) map.set(key, Object.fromEntries(LABELS.map(l => [l, 0]))); map.get(key)[label]++; }
  }
  acc.sheets.push({ name: ws.name, column: loc.timeName || `columna ${loc.timeCol}`, rows: n, blank, counts, extra: !!extra });
}

/** Copies a sheet (values, number formats, widths) into the output workbook under a new name. */
function copySheet(src, wb, name) {
  let nm = name.slice(0, 31), k = 2; while (wb.getWorksheet(nm)) nm = `${name.slice(0, 27)} ${k++}`;
  const ws = wb.addWorksheet(nm);
  src.eachRow({ includeEmpty: false }, (row, r) => { const to = ws.getRow(r); row.eachCell({ includeEmpty: false }, (c, n) => { const t = to.getCell(n); t.value = val(c.value); if (c.numFmt) t.numFmt = c.numFmt; if (c.font) t.font = c.font; }); });
  src.columns && src.columns.forEach((col, i) => { if (col && col.width) ws.getColumn(i + 1).width = col.width; });
  return ws;
}

/** main: the registrations Excel (optional); extras: "No registrados" Excels, counted too and added as their own sheets. */
async function processFile(file, ranges = RANGES, extras = []) {
  ranges = ranges || RANGES;
  const wb = file ? await M.loadWorkbook(file) : new ExcelJS.Workbook();
  const acc = { sheets: [], byDay: new Map(), byDayNR: new Map(), totals: Object.fromEntries(LABELS.map(l => [l, 0])), nr: Object.fromEntries(LABELS.map(l => [l, 0])), rows: 0, nrRows: 0, noTime: 0 };
  if (file) for (const ws of wb.worksheets.slice()) { if (/^No registrados/i.test(ws.name) || ws.name === 'Resumen por horario') continue; const loc = locate(ws); if (loc) annotate(ws, loc, ranges, acc, false); }
  for (const x of extras) {
    const src = await M.loadWorkbook(x.path); let found = false;
    for (const sws of src.worksheets) {
      const loc = locate(sws); if (!loc) continue; found = true;
      const ws = copySheet(sws, wb, 'No registrados');
      annotate(ws, loc, ranges, acc, true);
      acc.sheets[acc.sheets.length - 1].file = x.name;
    }
    if (!found) throw Object.assign(new Error(`En "${x.name}" no encontré la columna con la hora (encabezado "Hora", "Fecha y hora" o "Fecha" con la hora).`), { status: 400 });
  }
  if (!acc.sheets.length) throw Object.assign(new Error('No encontré una columna con la hora de registro (un encabezado como "Hora", "Fecha y hora" o "Fecha" con la hora incluida).'), { status: 400 });

  // summary sheet: meals by day and type (registrations + no registrados), then the no registrados alone
  const name = 'Resumen por horario';
  if (wb.getWorksheet(name)) wb.removeWorksheet(wb.getWorksheet(name).id);
  const s = wb.addWorksheet(name);
  s.addRow(['Comidas por tipo según la hora de registro']).font = { bold: true, size: 14 };
  s.addRow([ranges.map(r => `${r.label} ${r.from}–${r.to}`).join(' · ') + ' · Otra hora: Fuera de horario']).font = { italic: true, color: { argb: 'FF5B6470' } };
  const table = (title, map, totals, total) => {
    s.addRow([]); s.addRow([title]).font = { bold: true };
    const head = s.addRow(['Fecha', ...LABELS, 'Total']); head.font = { bold: true }; head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9ECEF' } }; });
    for (const k of [...map.keys()].sort()) {
      const c = map.get(k), tot = LABELS.reduce((a, l) => a + c[l], 0);
      const dv = /^\d{4}-\d{2}-\d{2}$/.test(k) ? new Date(k + 'T00:00:00Z') : k;
      const row = s.addRow([dv, ...LABELS.map(l => c[l]), tot]);
      if (dv instanceof Date) row.getCell(1).numFmt = 'dd/mm/yyyy';
    }
    s.addRow(['Total', ...LABELS.map(l => totals[l]), total]).font = { bold: true };
  };
  table(acc.nrRows ? 'Todas las comidas (registros + no registrados)' : 'Todas las comidas', acc.byDay, acc.totals, acc.rows);
  if (acc.nrRows) table('De ellas, no registrados', acc.byDayNR, acc.nr, acc.nrRows);
  s.getColumn(1).width = 14; for (let i = 2; i <= LABELS.length + 2; i++) s.getColumn(i).width = i === LABELS.length + 1 ? 17 : 11;
  return { wb, summary: { sheets: acc.sheets, totals: acc.totals, nr: acc.nr, rows: acc.rows, nrRows: acc.nrRows, noTime: acc.noTime, days: acc.byDay.size, ranges } };
}

module.exports = function (app, opts = {}) {
  const STORE = opts.DATA_DIR ? path.join(opts.DATA_DIR, 'horarios.json') : null;
  const saved = () => { try { return cleanRanges(JSON.parse(fs.readFileSync(STORE, 'utf8')).ranges) || RANGES; } catch (e) { return RANGES; } };
  app.get('/api/meals/horarios/rangos', (req, res) => res.json({ ranges: saved(), defaults: RANGES }));
  app.put('/api/meals/horarios/rangos', require('express').json(), (req, res) => {
    try {
      const r = (req.body || {}).reset ? RANGES : cleanRanges((req.body || {}).ranges);
      if (!r) return res.status(400).json({ error: 'Faltan los horarios.' });
      if (STORE) fs.writeFileSync(STORE, JSON.stringify({ ranges: r, at: new Date().toISOString(), by: req.user ? req.user.name || req.user.username : '' }, null, 2));
      res.json({ ranges: r, defaults: RANGES });
    } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
  });

  const results = new Map(); // token → { file, name, exp }
  const sweep = () => { const now = Date.now(); for (const [k, v] of results) if (v.exp < now) { fs.rmSync(v.file, { force: true }); results.delete(k); } };
  const up = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 11 } }).fields([{ name: 'file', maxCount: 1 }, { name: 'extra', maxCount: 10 }]);
  app.get('/comidas/horarios', (req, res) => res.sendFile(path.join(__dirname, 'public', 'horarios.html')));
  app.post('/api/meals/horarios', (req, res) => up(req, res, async err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Un archivo pesa más de 30 MB.' : 'No se pudieron recibir los archivos.' });
    const main = (req.files && req.files.file || [])[0], extras = (req.files && req.files.extra) || [];
    if (!main && !extras.length) return res.status(400).json({ error: 'Sube el Excel de registros o el de no registrados.' });
    const all = [main, ...extras].filter(Boolean);
    const badf = all.find(f => !/\.xlsx?$/i.test(f.originalname)); if (badf) return res.status(400).json({ error: `"${badf.originalname}" no es un Excel (.xlsx).` });
    sweep();
    const tmps = [];
    const tmpOf = f => { const t = path.join(os.tmpdir(), 'hor-' + crypto.randomBytes(6).toString('hex') + '.xlsx'); fs.writeFileSync(t, f.buffer); tmps.push(t); return t; };
    try {
      let ranges = saved();
      if (req.body && req.body.ranges) ranges = cleanRanges(JSON.parse(req.body.ranges)) || ranges;
      const { wb, summary } = await processFile(main ? tmpOf(main) : null, ranges, extras.map(f => ({ path: tmpOf(f), name: Buffer.from(f.originalname, 'latin1').toString('utf8') })));
      const token = crypto.randomBytes(12).toString('hex'), out = path.join(os.tmpdir(), 'hor-out-' + token + '.xlsx');
      await wb.xlsx.writeFile(out);
      const base = (main || extras[0]).originalname.replace(/\.xlsx?$/i, '');
      results.set(token, { file: out, name: `${base} - tipo de comida.xlsx`, exp: Date.now() + 60 * 60e3 });
      res.json({ token, name: `${base} - tipo de comida.xlsx`, ...summary });
    } catch (e) { res.status(e.status || 400).json({ error: e.message || 'No pude leer el Excel.' }); }
    finally { for (const t of tmps) fs.rmSync(t, { force: true }); }
  }));
  app.get('/api/meals/horarios/:token', (req, res) => {
    const r = results.get(req.params.token);
    if (!r || r.exp < Date.now()) return res.status(404).send('El archivo ya no está disponible; vuelve a subir el Excel.');
    res.download(r.file, r.name);
  });
  return { classify, processFile };
};
module.exports.classify = classify;
module.exports.processFile = processFile;
module.exports.RANGES = RANGES;
module.exports.cleanRanges = cleanRanges;
