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
const LABELS = [...RANGES.map(r => r.label), OUT];
const FILL = { Desayuno: 'FFFFF1D6', Comida: 'FFE3F1E8', Cena: 'FFE4ECF8', 'Colación': 'FFF1E6F7', TT: 'FFEDEDED', [OUT]: 'FFFBE1DE' };
const min = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/** seconds since midnight → meal type ('' when there is no time) */
function classify(sec) {
  if (sec == null || !Number.isFinite(sec)) return '';
  const t = Math.floor(sec / 60) % 1440;
  for (const r of RANGES) {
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

/** Adds the column to every sheet that has registration times. Returns the workbook and a summary. */
async function processFile(file) {
  const wb = await M.loadWorkbook(file);
  const sheets = [];
  const byDay = new Map(); // 'YYYY-MM-DD' → { label: n }
  const totals = Object.fromEntries(LABELS.map(l => [l, 0]));
  let rows = 0, noTime = 0;
  for (const ws of wb.worksheets.slice()) {
    const loc = locate(ws); if (!loc) continue;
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
      const tv = row.getCell(loc.timeCol).value, label = classify(hasTime(tv) || typeof val(tv) === 'string' ? M.toSeconds(tv) : null);
      const cell = row.getCell(newCol);
      if (!label) { cell.value = 'Sin hora'; blank++; noTime++; continue; }
      cell.value = label; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[label] } };
      counts[label]++; totals[label]++; n++; rows++;
      const d = loc.dateCol ? M.toYMD(row.getCell(loc.dateCol).value, order) : null;
      const key = d && d.y ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : 'Sin fecha';
      if (!byDay.has(key)) byDay.set(key, Object.fromEntries(LABELS.map(l => [l, 0])));
      byDay.get(key)[label]++;
    }
    sheets.push({ name: ws.name, column: loc.timeName || `columna ${loc.timeCol}`, rows: n, blank, counts });
  }
  if (!sheets.length) throw Object.assign(new Error('No encontré una columna con la hora de registro (un encabezado como "Hora", "Fecha y hora" o "Fecha" con la hora incluida).'), { status: 400 });

  // summary sheet: meals by day and type
  const name = 'Resumen por horario';
  if (wb.getWorksheet(name)) wb.removeWorksheet(wb.getWorksheet(name).id);
  const s = wb.addWorksheet(name);
  s.addRow(['Comidas por tipo según la hora de registro']).font = { bold: true, size: 14 };
  s.addRow([RANGES.map(r => `${r.label} ${r.from}–${r.to}`).join(' · ') + ' · Otra hora: Fuera de horario']).font = { italic: true, color: { argb: 'FF5B6470' } };
  s.addRow([]);
  const head = s.addRow(['Fecha', ...LABELS, 'Total']); head.font = { bold: true }; head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9ECEF' } }; });
  const days = [...byDay.keys()].sort();
  for (const k of days) {
    const c = byDay.get(k), tot = LABELS.reduce((a, l) => a + c[l], 0);
    const dv = /^\d{4}-\d{2}-\d{2}$/.test(k) ? new Date(k + 'T00:00:00Z') : k;
    const row = s.addRow([dv, ...LABELS.map(l => c[l]), tot]);
    if (dv instanceof Date) row.getCell(1).numFmt = 'dd/mm/yyyy';
  }
  const tr = s.addRow(['Total', ...LABELS.map(l => totals[l]), rows]); tr.font = { bold: true };
  s.getColumn(1).width = 14; for (let i = 2; i <= LABELS.length + 2; i++) s.getColumn(i).width = i === LABELS.length + 1 ? 17 : 11;
  return { wb, summary: { sheets, totals, rows, noTime, days: days.length, ranges: RANGES } };
}

module.exports = function (app) {
  const results = new Map(); // token → { file, name, exp }
  const sweep = () => { const now = Date.now(); for (const [k, v] of results) if (v.exp < now) { fs.rmSync(v.file, { force: true }); results.delete(k); } };
  const up = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } }).single('file');
  app.get('/comidas/horarios', (req, res) => res.sendFile(path.join(__dirname, 'public', 'horarios.html')));
  app.post('/api/meals/horarios', (req, res) => up(req, res, async err => {
    if (err || !req.file) return res.status(400).json({ error: err && err.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 30 MB.' : 'No se pudo recibir el archivo.' });
    if (!/\.xlsx?$/i.test(req.file.originalname)) return res.status(400).json({ error: 'Sube un Excel (.xlsx).' });
    sweep();
    const tmp = path.join(os.tmpdir(), 'hor-' + crypto.randomBytes(6).toString('hex') + '.xlsx');
    try {
      fs.writeFileSync(tmp, req.file.buffer);
      const { wb, summary } = await processFile(tmp);
      const token = crypto.randomBytes(12).toString('hex'), out = path.join(os.tmpdir(), 'hor-out-' + token + '.xlsx');
      await wb.xlsx.writeFile(out);
      const base = req.file.originalname.replace(/\.xlsx?$/i, '');
      results.set(token, { file: out, name: `${base} - tipo de comida.xlsx`, exp: Date.now() + 60 * 60e3 });
      res.json({ token, name: `${base} - tipo de comida.xlsx`, ...summary });
    } catch (e) { res.status(e.status || 400).json({ error: e.message || 'No pude leer el Excel.' }); }
    finally { fs.rmSync(tmp, { force: true }); }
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
