'use strict';
/* Nómina incidencias workbook (e.g. 33_Incidencias_2026.xlsx): one sheet per week (S49, S48, …), one row per employee,
   codes Monday–Sunday in F..L, comments in N. After a week is reviewed in Asistencia, its codes are written into the
   company's own file. The sheet XML is edited in place so everything else in the workbook (formats, colours, comments,
   drop-down lists, other plants' rows) stays exactly as it was. (Allan, Dec 10 2026) */
const JSZip = require('jszip');
const crypto = require('crypto');
const { nameScore, normClave } = require('./asistencia-core');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const attr = (s, n) => { const m = new RegExp('(?:^|\\s)' + n + '="([^"]*)"').exec(s || ''); return m ? m[1] : null; };
const colNum = c => [...c].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
const serialOf = ymd => (Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5;
const ymdOf = serial => new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 864e5).toISOString().slice(0, 10);
const addDays = (ymd, n) => ymdOf(serialOf(ymd) + n);
const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const numKey = v => { const s = String(v == null ? '' : v).trim(); return /^\d+$/.test(s) ? String(+s) : s.toUpperCase(); };
const textOf = xml => (String(xml || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map(t => unesc(t.replace(/^<t[^>]*>|<\/t>$/g, ''))).join('');
const guid = () => '{' + crypto.randomUUID().toUpperCase() + '}';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const DAY_COLS = ['F', 'G', 'H', 'I', 'J', 'K', 'L']; // Monday … Sunday
const NOTE_COL = 'N';
const FIRST_ROW = 8;
// Codes the review decides. Anything else already in a cell (DFT, HE1, HE2, ALT…) is left alone.
const MANAGED = ['FI', 'INC', 'VAC', 'PSS', 'PCS', 'MAT', 'DFD', 'BAJ', 'RET'];
const JUSTIFIED_FILE = ['INC', 'VAC', 'PSS', 'PCS', 'MAT', 'DFD', 'DFT', 'BAJ', 'ALT'];
const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const OUT = { FI: 'FINJ', INC: 'INC', VAC: 'VAC', PSS: 'PSS', PCS: 'PCS', MAT: 'MAT', DFD: 'DFD', DFT: 'DFT', BAJ: 'BAJ', RET: 'RET' };
// Departamento (column E) of each Asistencia plant in the nómina file. Only used to prefer rows; matching is by number + name.
const DEPTS = { monclova: ['MONCLOVA'], 'mtc-juarez': ['JUAREZ'], torres: ['JABIL JUAREZ'], 'jabil-torres': ['JABIL JUAREZ'], 'jabil-chih': ['CHIHUAHUA', 'JABIL CHIHUAHUA'] };

/* ---------- reading ---------- */
function parseSst(xml) { return [...xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => textOf(m[1] || '')); }
const ROW_RE = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
function parseCells(inner) {
  return [...String(inner || '').matchAll(CELL_RE)].map(m => { const ref = attr(m[1], 'r') || ''; const col = ref.replace(/\d+/g, ''); return { col, n: colNum(col), attrs: m[1], inner: m[2] || '' }; });
}
function cellValue(c, sst) {
  if (!c) return null;
  const t = attr(c.attrs, 't'), v = /<v>([\s\S]*?)<\/v>/.exec(c.inner);
  if (t === 's') return v ? sst[+v[1]] ?? '' : '';
  if (t === 'inlineStr') return textOf(c.inner);
  if (t === 'str' || t === 'e') return v ? unesc(v[1]) : '';
  if (t === 'b') return v ? v[1] === '1' : null;
  return v ? +v[1] : null;
}
function rowsOf(xml) {
  const out = new Map();
  for (const m of xml.matchAll(ROW_RE)) { const r = +attr(m[1], 'r'); out.set(r, { r, start: m.index, end: m.index + m[0].length, open: m[1], cells: parseCells(m[2]) }); }
  return out;
}
/* Which week a sheet is: the period written in A2 ("Nomina del periodo del 23 AL 29 DE NOVIEMBRE 2026") wins, because
   F6 is sometimes left from the week it was copied from (S48 of 2026 says 16 Nov in F6). F6 is the fallback. */
const MES_RE = MESES.map(m => m.slice(0, 3)).join('|');
function periodStart(text) {
  const t = norm(text).toLowerCase();
  const m = new RegExp(`del (\\d{1,2})(?: de (${MES_RE})[a-z]*)? al (\\d{1,2}) de (${MES_RE})[a-z]*(?: del?)? (\\d{4})`).exec(t);
  if (!m) return null;
  const mi = k => MESES.findIndex(x => x.startsWith(k));
  const m2 = mi(m[4]), m1 = m[2] ? mi(m[2]) : (+m[1] > +m[3] ? (m2 + 11) % 12 : m2);
  const y = +m[5] - (m1 > m2 ? 1 : 0);
  const ymd = `${y}-${String(m1 + 1).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
  const dow = (serialOf(ymd) + 5) % 7; // 0 = Monday (serial 0 = Saturday 30 Dec 1899)
  return addDays(ymd, -dow);
}
function weekInfo(xml, sst) {
  const rows = rowsOf(xml), r6 = rows.get(6), r2 = rows.get(2);
  const f6 = r6 && cellValue(r6.cells.find(c => c.col === 'F'), sst);
  const f6day = typeof f6 === 'number' && f6 > 30000 ? ymdOf(f6) : null;
  const a2 = r2 && cellValue(r2.cells.find(c => c.col === 'A'), sst);
  const fromA2 = a2 ? periodStart(a2) : null;
  return { rows, monday: fromA2 || (f6day && r6.cells.some(c => c.col === 'G' && /<f[ >]/.test(c.inner)) ? f6day : null), f6day };
}
async function open(buf) {
  const zip = await JSZip.loadAsync(buf);
  const need = f => { const x = zip.file(f); if (!x) throw new Error('El archivo no es un Excel válido (.xlsx).'); return x.async('string'); };
  const wb = await need('xl/workbook.xml'), rels = await need('xl/_rels/workbook.xml.rels');
  const target = {}; for (const m of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) target[attr(m[1], 'Id')] = attr(m[1], 'Target');
  const sheets = [...wb.matchAll(/<sheet\b([^>]*?)\/>/g)].map((m, i) => {
    const t = target[attr(m[1], 'r:id')] || '';
    return { i, name: unesc(attr(m[1], 'name') || ''), sheetId: +attr(m[1], 'sheetId'), rid: attr(m[1], 'r:id'), path: t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '') };
  });
  const sstF = zip.file('xl/sharedStrings.xml');
  const sst = sstF ? parseSst(await sstF.async('string')) : [];
  const weeks = [];
  for (const s of sheets) {
    if (!zip.file(s.path)) continue;
    const xml = await zip.file(s.path).async('string');
    const w = weekInfo(xml, sst);
    if (w.monday) weeks.push({ ...s, monday: w.monday, f6day: w.f6day });
  }
  return { zip, wb, rels, sheets, sst, weeks };
}

/* Summary of an uploaded file, to check it is the right kind of workbook. */
async function inspect(buf) {
  const f = await open(buf);
  if (!f.weeks.length) throw new Error('No encontré hojas de semana (con la fecha del lunes en F6) en este archivo.');
  const latest = f.weeks.reduce((a, b) => (b.monday > a.monday ? b : a));
  return { weeks: f.weeks.length, latest: { sheet: latest.name, monday: latest.monday } };
}

/* ---------- writing ---------- */
function cellXml(c, text) {
  const ref = (/(?:^|\s)r="([^"]*)"/.exec(c.attrs) || [])[1];
  const rest = c.attrs.replace(/\s+r="[^"]*"/, '').replace(/\s+t="[^"]*"/, '');
  return text == null || text === '' ? `<c r="${ref}"${rest}/>` : `<c r="${ref}"${rest} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
}
/* Set (or clear) cells of one row; cells that don't exist are added in column order with the style of their neighbour. */
function setCells(row, sets) {
  for (const [col, text] of Object.entries(sets)) {
    let c = row.cells.find(x => x.col === col);
    if (!c) {
      const n = colNum(col), near = row.cells.filter(x => x.n < n).pop() || row.cells[0];
      const s = near && attr(near.attrs, 's');
      c = { col, n, attrs: ` r="${col}${row.r}"${s ? ` s="${s}"` : ''}`, inner: '' };
      row.cells.push(c); row.cells.sort((a, b) => a.n - b.n);
    }
    c.xml = cellXml(c, text);
  }
  row.dirty = true;
}
function rowXml(row) {
  const cells = row.cells.map(c => c.xml || (c.inner ? `<c${c.attrs}>${c.inner}</c>` : `<c${c.attrs}/>`)).join('');
  return `<row${row.open}>${cells}</row>`;
}
function applyRows(xml, rows) {
  const dirty = [...rows.values()].filter(r => r.dirty).sort((a, b) => b.start - a.start);
  for (const r of dirty) xml = xml.slice(0, r.start) + rowXml(r) + xml.slice(r.end);
  return xml;
}

/* Copy the most recent week sheet into a new, empty sheet for `monday`. */
async function addWeek(f, monday) {
  const ordered = [...f.weeks].sort((a, b) => a.monday.localeCompare(b.monday));
  const src = ordered[ordered.length - 1];
  if (monday < src.monday) throw new Error(`La semana del ${monday} no está en el archivo y es anterior a la última hoja (${src.name}).`);
  const gap = Math.round((serialOf(monday) - serialOf(src.monday)) / 7);
  const m = /(\d+)/.exec(src.name);
  let num = m ? +m[1] + gap : null;
  if (!num || num > 53) { const d = new Date(serialOf(monday) * 864e5 + Date.UTC(1899, 11, 30) + 3 * 864e5); const y0 = Date.UTC(d.getUTCFullYear(), 0, 1); num = Math.floor((d - y0) / 864e5 / 7) + 1; }
  let name = 'S' + String(num).padStart(2, '0');
  while (f.sheets.some(s => s.name === name)) name += '-' + monday.slice(5);

  let xml = await f.zip.file(src.path).async('string');
  // parts that belong to the old sheet only (drawings, comments, tables, links)
  xml = xml.replace(/<(drawing|legacyDrawing|legacyDrawingHF|picture)\b[^>]*\/>/g, '')
    .replace(/<(tableParts|oleObjects|controls|hyperlinks)\b[\s\S]*?<\/\1>/g, '')
    .replace(/\s+r:id="[^"]*"/g, '')
    .replace(/\s+tabSelected="1"/g, '').replace(/(<sheetView\b)/, '$1 tabSelected="1"')
    .replace(/(<sheetPr\b[^>]*?)\s+codeName="[^"]*"/, '$1')
    .replace(/(<pane\b[^>]*?\btopLeftCell=")[A-Z]+\d+"/, '$1A7"').replace(/(<sheetView\b[^>]*?\btopLeftCell=")[A-Z]+\d+"/, '$1A1"')
    .replace(/(<selection\b[^>]*?)\bactiveCell="[A-Z]+\d+"\s+sqref="[^"]*"/g, '$1activeCell="F8" sqref="F8"')
    .replace(/xr:uid="\{[^}]*\}"/g, () => `xr:uid="${guid()}"`);
  const rows = rowsOf(xml), end = addDays(monday, 6);
  const title = (r, col) => rows.get(r) && rows.get(r).cells.find(c => c.col === col);
  const d1 = +monday.slice(8), d2 = +end.slice(8), m1 = MESES[+monday.slice(5, 7) - 1], m2 = MESES[+end.slice(5, 7) - 1];
  if (title(2, 'A')) setCells(rows.get(2), { A: `Nomina del periodo del ${d1} de ${m1} al ${d2} de ${m2} ${end.slice(0, 4)}` });
  if (title(3, 'A')) setCells(rows.get(3), { A: `Semana Numero ${num}` });
  const r6 = rows.get(6);
  if (r6) for (const c of r6.cells) {
    if (c.col === 'F') c.xml = `<c${c.attrs.replace(/\s+t="[^"]*"/, '')}><v>${serialOf(monday)}</v></c>`;
    else if (/<f[ >]/.test(c.inner)) c.xml = `<c${c.attrs}>${c.inner.replace(/<v>[\s\S]*?<\/v>/, '')}</c>`; // recalculated when opened
  }
  if (r6) r6.dirty = true;
  for (const row of rows.values()) if (row.r >= FIRST_ROW) {
    const sets = {}; for (const c of row.cells) if ([...DAY_COLS, NOTE_COL].includes(c.col) && c.inner) sets[c.col] = null;
    if (Object.keys(sets).length) setCells(row, sets);
  }
  xml = applyRows(xml, rows);

  // register the sheet: file, relationship, content type, workbook entry (next to the source, keeping the file's order)
  const files = Object.keys(f.zip.files);
  const sheetNo = Math.max(0, ...files.map(p => +((/^xl\/worksheets\/sheet(\d+)\.xml$/.exec(p) || [])[1] || 0))) + 1;
  const path = `xl/worksheets/sheet${sheetNo}.xml`;
  f.zip.file(path, xml);
  const rid = 'rId' + (Math.max(0, ...[...f.rels.matchAll(/Id="rId(\d+)"/g)].map(x => +x[1])) + 1);
  f.rels = f.rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNo}.xml"/></Relationships>`);
  let ct = await f.zip.file('[Content_Types].xml').async('string');
  ct = ct.replace('</Types>', `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
  // the calculation chain is rebuilt by Excel; dropping it avoids a "repair" prompt after adding formulas
  if (f.zip.file('xl/calcChain.xml')) {
    f.zip.remove('xl/calcChain.xml');
    ct = ct.replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/, '');
    f.rels = f.rels.replace(/<Relationship\b[^>]*Target="(?:\/xl\/)?calcChain\.xml"[^>]*\/>/, '');
  }
  f.zip.file('[Content_Types].xml', ct);

  // week sheets newest first (S49, S48, …) → the new one goes before the source; oldest first → after it
  const isOlder = s => s && f.weeks.some(w => w.i === s.i && w.monday < src.monday);
  const newestFirst = isOlder(f.sheets[src.i + 1]) || (!f.sheets[src.i + 1] && !isOlder(f.sheets[src.i - 1]));
  const at = newestFirst ? src.i : src.i + 1;
  const sheetId = Math.max(...f.sheets.map(s => s.sheetId)) + 1;
  let wb = f.wb;
  const srcNames = [...wb.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)].filter(x => attr(x[1], 'localSheetId') === String(src.i));
  wb = wb.replace(/localSheetId="(\d+)"/g, (x, n) => `localSheetId="${+n >= at ? +n + 1 : +n}"`);
  const q = s => s.replace(/'/g, "''");
  const copies = srcNames.map(x => `<definedName${x[1].replace(/localSheetId="\d+"/, `localSheetId="${at}"`)}>${x[2].split(`'${q(src.name)}'!`).join(`'${q(name)}'!`).split(`${src.name}!`).join(`'${q(name)}'!`)}</definedName>`).join('');
  if (copies) wb = wb.replace('</definedNames>', copies + '</definedNames>');
  const tags = [...wb.matchAll(/<sheet\b[^>]*?\/>/g)];
  const entry = `<sheet name="${esc(name)}" sheetId="${sheetId}" r:id="${rid}"/>`;
  wb = at < tags.length ? wb.slice(0, tags[at].index) + entry + wb.slice(tags[at].index) : wb.replace('</sheets>', entry + '</sheets>');
  wb = wb.replace(/(<workbookView\b[^>]*?)\s+activeTab="\d+"/, '$1').replace(/<workbookView\b/, `<workbookView activeTab="${at}"`).replace(/\s+firstSheet="\d+"/, '');
  wb = /<calcPr\b/.test(wb) ? wb.replace(/(<calcPr\b[^>]*?)\s+fullCalcOnLoad="[^"]*"/, '$1').replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"')
    : wb.replace(/(<\/sheets>(?:[\s\S]*?<\/definedNames>)?)/, '$1<calcPr fullCalcOnLoad="1"/>');
  f.wb = wb;
  // the sheet that was selected before is no longer the active one
  for (const s of f.sheets) if (s.path !== path && f.zip.file(s.path)) {
    const sx = await f.zip.file(s.path).async('string');
    if (/tabSelected="1"/.test(sx)) f.zip.file(s.path, sx.replace(/\s+tabSelected="1"/g, ''));
  }
  const sheet = { i: at, name, sheetId, rid, path, monday };
  f.sheets.splice(at, 0, sheet); f.sheets.forEach((s, i) => { s.i = i; });
  f.weeks.push(sheet);
  return sheet;
}

/* people: [{ id, ids?, name, days: [7 × code | null | undefined], note?, ret? }]   ret: false → the review can't tell lateness, so RET already in the file stays
   code → written; null → the day has nothing to report (managed codes are cleared); undefined → cell left as it is. */
async function fill(buf, { monday, plant, people }) {
  const f = await open(buf);
  if (!f.weeks.length) throw new Error('El archivo de incidencias no tiene hojas de semana.');
  let sheet = f.weeks.find(w => w.monday === monday), created = false;
  if (!sheet) { sheet = await addWeek(f, monday); created = true; }
  let xml = await f.zip.file(sheet.path).async('string');
  const rows = rowsOf(xml);
  let fixedDate = false;
  const r6 = rows.get(6), f6 = r6 && r6.cells.find(c => c.col === 'F');
  if (!created && f6 && sheet.f6day && sheet.f6day !== monday) { // day headers G6..L6 follow F6
    f6.xml = `<c${f6.attrs.replace(/\s+t="[^"]*"/, '')}><v>${serialOf(monday)}</v></c>`;
    for (const c of r6.cells) if (c !== f6 && /<f[ >]/.test(c.inner)) c.xml = `<c${c.attrs}>${c.inner.replace(/<v>[\s\S]*?<\/v>/, '')}</c>`;
    r6.dirty = true; fixedDate = true;
    f.wb = f.wb.replace(/(<calcPr\b[^>]*?)\s+fullCalcOnLoad="[^"]*"/, '$1').replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"');
    if (!/<calcPr\b/.test(f.wb)) f.wb = f.wb.replace(/(<\/sheets>(?:[\s\S]*?<\/definedNames>)?)/, '$1<calcPr fullCalcOnLoad="1"/>');
  }
  const val = (row, col) => cellValue(row.cells.find(c => c.col === col), f.sst);
  const data = [...rows.values()].filter(r => r.r >= FIRST_ROW).map(row => ({ row, code: val(row, 'A'), name: String(val(row, 'D') || ''), dept: norm(val(row, 'E')) })).filter(x => x.name.trim());
  const depts = (DEPTS[plant] || []).map(norm);
  const inDept = x => depts.includes(x.dept);
  const used = new Set(), missing = [], matched = [], kept = [], changed = [];
  let written = 0;
  for (const p of people) {
    const keys = new Set([p.id, ...(p.ids || [])].filter(v => v != null && v !== '').map(numKey));
    const free = data.filter(x => !used.has(x.row.r));
    // checador numbers sometimes carry a prefix on top of the nómina code (1075 → 075, 500414 → 414)
    const numHit = x => { const k = numKey(x.code); return keys.has(k) || (/^\d+$/.test(k) && [...keys].some(id => /^\d+$/.test(id) && id.length > 3 && id.endsWith(k.padStart(3, '0')))); };
    const byNum = free.filter(x => numHit(x) && nameScore(x.name, p.name) >= 0.5).sort((a, b) => inDept(b) - inDept(a) || keys.has(numKey(b.code)) - keys.has(numKey(a.code)));
    let hit = byNum[0];
    if (!hit) {
      const pool = free.filter(inDept).length ? free.filter(inDept) : free;
      const best = pool.map(x => ({ x, s: nameScore(x.name, p.name) })).filter(y => y.s >= 0.8).sort((a, b) => b.s - a.s);
      if (best.length && (best.length === 1 || best[0].s > best[1].s)) hit = best[0].x;
    }
    if (!hit) {
      const sameNum = free.find(x => keys.has(numKey(x.code)));
      missing.push({ id: p.id, name: p.name, why: sameNum ? `El número ${sameNum.code} es de ${sameNum.name.trim()} en el archivo` : 'No está en el archivo' });
      continue;
    }
    used.add(hit.row.r);
    const sets = {};
    p.days.forEach((code, i) => {
      if (code === undefined || i > 6) return;
      const col = DAY_COLS[i], now = String(val(hit.row, col) || '').trim(), nowK = now ? normClave(now) : '';
      const day = DAY_NAMES[i];
      if (code) {
        if (nowK === normClave(code)) return;
        // a falta never replaces a justified absence nómina already captured (permiso, incapacidad, vacaciones…)
        if (code === 'FI' && JUSTIFIED_FILE.includes(nowK)) { kept.push({ id: p.id, name: p.name, day, file: now, review: OUT.FI }); return; }
        sets[col] = OUT[code] || code;
        if (now) changed.push({ id: p.id, name: p.name, day, from: now, to: sets[col] });
      } else if (now && MANAGED.includes(nowK) && !(nowK === 'RET' && p.ret === false)) {
        sets[col] = null; changed.push({ id: p.id, name: p.name, day, from: now, to: '' });
      }
    });
    if (p.note !== undefined) {
      const now = String(val(hit.row, NOTE_COL) || '').trim(), mine = /^Checador:/.test(now) || !now;
      const next = p.note ? 'Checador: ' + p.note : '';
      if (mine && now !== next) sets[NOTE_COL] = next || null;
      else if (!mine && p.note && !now.includes('Checador:')) sets[NOTE_COL] = `${now} | Checador: ${p.note}`;
    }
    const n = Object.keys(sets).length;
    if (n) { setCells(hit.row, sets); written += n; }
    matched.push({ id: p.id, name: p.name, row: hit.row.r, code: hit.code, changed: n });
  }
  xml = applyRows(xml, rows);
  f.zip.file(sheet.path, xml);
  f.zip.file('xl/workbook.xml', f.wb);
  f.zip.file('xl/_rels/workbook.xml.rels', f.rels);
  const buffer = await f.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { buffer, sheet: sheet.name, monday, created, fixedDate, written, matched: matched.length, changedPeople: matched.filter(m => m.changed).length, missing, kept, changed: created ? [] : changed };
}

module.exports = { inspect, fill, DEPTS, OUT, _t: { serialOf, ymdOf, numKey, norm, periodStart } };
