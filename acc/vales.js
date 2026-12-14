'use strict';
/* Vales de despensa: from the week's Lista de Raya (column "Bono de Despensa") to the two card companies' files.
   How it was done by hand (Dec 2026): each employee with despensa gets it on a card —
     · Si Vale (Monclova, Tijuana, Guadalajara): "plantilla_saldos" (STK.SALTIT) with NOMBRE, IUT, MONTO DEPÓSITO,
       the IUT taken from the Si Vale card-holder list by No. Empleado/Ref.;
     · Toka / EasyVale (everyone else): "Layoutdispersión" with ID (client), NOMINA (employee number), MONTO, PRODUCTO,
       checked against the Toka card report ("Nómina" = employee number; a re-hired person keeps the card under the old
       number, found by name).
   The card lists and the templates are uploaded once and remembered; each week only the lista de raya is needed. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const trunc2 = n => Math.floor((Number(n) || 0) * 100 + 1e-6) / 100; // Si Vale truncates to 2 decimals
const strip = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = s => strip(s).replace(/\s+/g, ' ').trim().toLowerCase();
const numKey = v => { const s = String(v == null ? '' : v).trim().replace(/^TR_/i, ''); return /^\d+$/.test(s) ? String(+s) : s.toUpperCase(); };
const words = s => strip(s).toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y'].includes(w));
const cellText = v => {
  if (v == null) return '';
  if (typeof v === 'object') { if (v.richText) return v.richText.map(t => t.text).join(''); if (v.result !== undefined) return cellText(v.result); if (v.text) return String(v.text); if (v.error) return ''; if (v instanceof Date) return v.toISOString(); }
  return String(v);
};
const err = (status, message) => Object.assign(new Error(message), { status });
const SIVALE_DEPTS = ['monclova', 'tijuana', 'guadalajara'];
const DEFAULTS = { tokaId: 30217, tokaProduct: 'EASYVALE CHIP', sivaleProceso: 'STK.SALTIT.P88', sivaleCliente: '10939680' };

/* ---------- reading the files ---------- */
function sheetRows(ws) {
  const rows = [];
  ws.eachRow({ includeEmpty: true }, (r, i) => { rows[i - 1] = Array.from({ length: Math.max(ws.columnCount, r.cellCount) }, (_, k) => r.getCell(k + 1).value); });
  for (let i = 0; i < rows.length; i++) rows[i] = rows[i] || [];
  return rows;
}
const headerAt = (rows, test) => rows.slice(0, 20).findIndex(r => test(r.map(x => norm(cellText(x)))));

/** What kind of file this is: lista de raya, Toka report, Si Vale list, Si Vale template or Toka layout. */
function detect(wb) {
  for (const ws of wb.worksheets) {
    const rows = sheetRows(ws);
    let h;
    if ((h = headerAt(rows, r => r[0] === 'codigo' && r.slice(1, 4).includes('empleado'))) >= 0) return { kind: 'raya', ws, rows };
    if ((h = headerAt(rows, r => r.includes('nomina') && r.includes('tarjeta') && r.some(x => x.startsWith('beneficiario')))) >= 0) return { kind: 'toka', ws, rows, h };
    if ((h = headerAt(rows, r => r.includes('iut') && r.some(x => x.startsWith('no. empleado')))) >= 0) return { kind: 'sivale', ws, rows, h };
    if ((h = headerAt(rows, r => r[0] === 'nombre' && r[1] === 'iut' && (r[2] || '').startsWith('monto'))) >= 0) return { kind: 'plantilla', ws, rows, h };
    if ((h = headerAt(rows, r => r[0] === 'id' && r[1] === 'nomina' && r[2] === 'monto')) >= 0) return { kind: 'layout', ws, rows, h };
  }
  return { kind: null };
}
function readToka({ rows, h }) {
  const H = rows[h].map(x => norm(cellText(x))), c = n => H.findIndex(x => x.startsWith(n));
  const cN = c('nomina'), cB = c('beneficiario'), cP = c('producto'), cT = c('tarjeta');
  const cards = [];
  for (const r of rows.slice(h + 1)) {
    const nomina = cellText(r[cN]).trim(), name = cellText(r[cB]).replace(/\s+/g, ' ').trim();
    if (!nomina || !name || name === '.') continue;
    cards.push({ nomina, key: numKey(nomina), name, product: cellText(r[cP]).trim(), last4: cellText(r[cT]).replace(/\D/g, '').slice(-4) });
  }
  if (!cards.length) throw err(400, 'El reporte de tarjetas Toka no tiene tarjetas.');
  return cards;
}
function readSivale({ rows, h }) {
  const H = rows[h].map(x => norm(cellText(x))), c = n => H.findIndex(x => x.startsWith(n));
  const cR = c('no. empleado'), cI = c('iut'), cNm = c('nombre'), cT = c('nro. tarjeta');
  const cards = [];
  for (const r of rows.slice(h + 1)) {
    const ref = cellText(r[cR]).trim(), iut = cellText(r[cI]).trim();
    if (!ref || !iut) continue;
    cards.push({ ref, key: numKey(ref), iut, name: cellText(r[cNm]).replace(/\s+/g, ' ').trim(), last4: cellText(r[cT]).replace(/\D/g, '').slice(-4) });
  }
  if (!cards.length) throw err(400, 'La lista de tarjetahabientes Si Vale no tiene tarjetas.');
  return cards;
}
function readPlantillaInfo({ rows }) {
  const out = {};
  for (const r of rows.slice(0, 8)) {
    const t = r.map(x => cellText(x).trim()), i = t.findIndex(x => /^proceso$/i.test(x)), j = t.findIndex(x => /^no\.? ?cliente$/i.test(x));
    if (i >= 0 && t[i + 1]) out.sivaleProceso = t[i + 1];
    if (j >= 0 && t[j + 1]) out.sivaleCliente = t[j + 1];
  }
  return out;
}
function readLayoutInfo({ rows, h }) {
  const r = rows[h + 1] || [];
  const id = cellText(r[0]).trim(), prod = cellText(r[3]).trim();
  return { ...(id ? { tokaId: /^\d+$/.test(id) ? +id : id } : {}), ...(prod ? { tokaProduct: prod } : {}) };
}

/* Same person? Lista de raya writes "APELLIDOS NOMBRES", Toka "NOMBRES APELLIDOS" (sometimes cut). */
function sameName(a, b) {
  const A = words(a), B = words(b);
  if (A.length < 2 || B.length < 2) return 0;
  const hit = A.filter(w => B.some(x => x === w || (w.length >= 4 && x.length >= 4 && (x.startsWith(w) || w.startsWith(x))))).length;
  return hit >= 3 ? hit / Math.min(A.length, B.length) : 0;
}

module.exports = function vales(books, PAY) {
  const store = () => { const v = books.db.vales = books.db.vales || {}; v.settings = { ...DEFAULTS, ...(v.settings || {}) }; return v; };
  const who = x => x || '';

  /** Save an uploaded card list / template / previous layout. Returns a short description for the screen. */
  async function saveFile(det, fileName, buf, user) {
    const st = store(), at = new Date().toISOString(), base = { file: String(fileName || '').slice(0, 200), at, by: who(user) };
    if (det.kind === 'toka') { const cards = readToka(det); st.toka = { ...base, cards }; books.log(user, 'subió el reporte de tarjetas', 'Toka', '', `${cards.length} tarjetas`); return `Reporte de tarjetas Toka: ${cards.length} tarjetas.`; }
    if (det.kind === 'sivale') { const cards = readSivale(det); st.sivale = { ...base, cards }; books.log(user, 'subió la lista de tarjetahabientes', 'Si Vale', '', `${cards.length} tarjetas`); return `Tarjetahabientes Si Vale: ${cards.length} tarjetas.`; }
    if (det.kind === 'plantilla') {
      const f = `vales-plantilla-${crypto.randomBytes(4).toString('hex')}.xlsx`;
      fs.writeFileSync(path.join(books.filesDir, f), buf);
      if (st.plantilla && st.plantilla.stored) { try { fs.unlinkSync(path.join(books.filesDir, st.plantilla.stored)); } catch (e) { /* gone */ } }
      st.plantilla = { ...base, stored: f }; Object.assign(st.settings, readPlantillaInfo(det));
      return `Plantilla de saldos Si Vale guardada (proceso ${st.settings.sivaleProceso}, cliente ${st.settings.sivaleCliente}).`;
    }
    if (det.kind === 'layout') { Object.assign(st.settings, readLayoutInfo(det)); st.layout = base; return `Layout de dispersión Toka: se usará ID ${st.settings.tokaId} y producto ${st.settings.tokaProduct}.`; }
    throw err(400, 'No reconocí este archivo.');
  }

  /** Who gets vales this week, on which card. */
  function build(periodId) {
    const per = PAY.get(periodId), st = store();
    const toka = (st.toka && st.toka.cards) || [], siv = (st.sivale && st.sivale.cards) || [];
    const tokaBy = new Map(), sivBy = new Map();
    for (const c of toka) { const l = tokaBy.get(c.key) || []; l.push(c); tokaBy.set(c.key, l); }
    for (const c of siv) if (!sivBy.has(c.key)) sivBy.set(c.key, c);
    const listed = new Set(per.employees.map(e => numKey(e.code)));
    const oldVales = !per.employees.some(e => e.vales != null);
    const amount = e => r2(e.vales != null ? e.vales : (oldVales && (per.outsideNames || []).some(n => /despensa|vales/i.test(n)) ? e.fuera : 0));
    const tokaRows = [], sivRows = [], none = [];
    for (const e of per.employees) {
      const monto = amount(e); if (!(monto > 0)) continue;
      const k = numKey(e.code), prefSiv = SIVALE_DEPTS.some(d => norm(e.dept).includes(d));
      const tk = (tokaBy.get(k) || [])[0], sv = sivBy.get(k);
      const base = { code: e.code, name: e.name, dept: e.dept, monto };
      if (prefSiv && sv) { sivRows.push({ ...base, iut: sv.iut, cardName: sv.name }); continue; }
      if (!prefSiv && tk) { tokaRows.push({ ...base, nomina: k }); continue; }
      if (sv) { sivRows.push({ ...base, iut: sv.iut, cardName: sv.name, note: 'Usa su tarjeta Si Vale (no tiene Toka)' }); continue; }
      if (tk) { tokaRows.push({ ...base, nomina: k, note: 'Usa su tarjeta Toka (no tiene Si Vale)' }); continue; }
      // a card under another number: same person by name, number not used by anyone in this week's list
      const cand = toka.filter(c => !listed.has(c.key)).map(c => ({ c, s: sameName(e.name, c.name) })).filter(x => x.s >= 0.99).sort((a, b) => b.s - a.s);
      const cardNums = [...new Set(cand.map(x => x.c.key))];
      if (cardNums.length === 1) { tokaRows.push({ ...base, nomina: cardNums[0], note: `Su tarjeta Toka está con el número ${cand[0].c.nomina} (${cand[0].c.name})` }); continue; }
      none.push({ ...base, why: toka.length || siv.length ? 'No tiene tarjeta Toka ni Si Vale con su número' : 'Falta subir las listas de tarjetas' });
    }
    const byNum = (a, b) => (+a.nomina || 0) - (+b.nomina || 0) || String(a.nomina).localeCompare(String(b.nomina));
    tokaRows.sort(byNum);
    const sivOrder = new Map(siv.map((c, i) => [c.iut, i])); sivRows.sort((a, b) => (sivOrder.get(a.iut) ?? 1e9) - (sivOrder.get(b.iut) ?? 1e9));
    const dup = (rows, key) => { const seen = new Map(), d = []; for (const r of rows) { if (seen.has(r[key])) d.push(`${r.name} y ${seen.get(r[key]).name} usan la misma tarjeta (${r[key]})`); else seen.set(r[key], r); } return d; };
    const total = rows => r2(rows.reduce((a, r) => a + r.monto, 0));
    return {
      period: { id: per.id, periodNo: per.periodNo, kind: per.kind, from: per.from, to: per.to }, settings: st.settings,
      lists: { toka: st.toka ? { file: st.toka.file, at: st.toka.at, by: st.toka.by, cards: toka.length } : null, sivale: st.sivale ? { file: st.sivale.file, at: st.sivale.at, by: st.sivale.by, cards: siv.length } : null, plantilla: st.plantilla ? { file: st.plantilla.file, at: st.plantilla.at } : null },
      toka: { rows: tokaRows, total: total(tokaRows) }, sivale: { rows: sivRows, total: total(sivRows) }, none,
      warnings: [...dup(tokaRows, 'nomina'), ...dup(sivRows, 'iut')], oldFile: oldVales,
      people: per.employees.filter(e => amount(e) > 0).length, total: total([...tokaRows, ...sivRows, ...none]),
    };
  }

  /** Toka / EasyVale "Layoutdispersión": ID, NOMINA, MONTO, PRODUCTO. */
  function tokaXlsx(periodId) {
    const B = build(periodId), ExcelJS = require('exceljs'), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Sheet1');
    ws.addRow(['ID', 'NOMINA', 'MONTO', 'PRODUCTO']);
    for (const r of B.toka.rows) ws.addRow([B.settings.tokaId, /^\d+$/.test(r.nomina) ? +r.nomina : r.nomina, r.monto, B.settings.tokaProduct]);
    ws.columns.forEach((c, i) => { c.width = [10, 10, 10, 18][i]; });
    return { wb, B };
  }
  /** Si Vale "plantilla_saldos" (STK.SALTIT): their own template with the rows replaced, or the same layout rebuilt. */
  async function sivaleXlsx(periodId) {
    const B = build(periodId), st = store(), ExcelJS = require('exceljs'), wb = new ExcelJS.Workbook();
    let ws, h = -1;
    const tpl = st.plantilla && st.plantilla.stored && path.join(books.filesDir, st.plantilla.stored);
    if (tpl && fs.existsSync(tpl)) {
      await wb.xlsx.readFile(tpl);
      const det = detect(wb);
      if (det.kind === 'plantilla') { ws = det.ws; h = det.h; }
    }
    if (!ws) {
      ws = wb.addWorksheet('STK.SALTIT');
      ws.addRow(['ARCHIVO PARA SOLICITAR CARGA DE SALDOS']);
      ws.addRow([null, null, 'Proceso', B.settings.sivaleProceso]);
      ws.addRow([null, null, 'No. Cliente', B.settings.sivaleCliente]);
      ws.addRow([]); ws.addRow([]);
      ws.addRow(['NOMBRE', 'IUT', 'MONTO DEPÓSITO']);
      ws.columns.forEach((c, i) => { c.width = [28, 18, 18][i] || 12; });
      h = 5;
    }
    const first = h + 2; // 1-based row after the header
    const keepStyle = [1, 2, 3].map(c => ws.getRow(first).getCell(c).style);
    if (ws.rowCount >= first) ws.spliceRows(first, ws.rowCount - first + 1);
    B.sivale.rows.forEach((r, i) => {
      const row = ws.getRow(first + i);
      row.getCell(1).value = r.cardName || r.name; row.getCell(2).value = r.iut; row.getCell(3).value = trunc2(r.monto);
      [1, 2, 3].forEach((c, j) => { if (keepStyle[j] && Object.keys(keepStyle[j]).length) row.getCell(c).style = keepStyle[j]; });
      row.commit && row.commit();
    });
    return { wb, B };
  }

  return { detect, saveFile, build, tokaXlsx, sivaleXlsx };
};
module.exports._t = { sameName, numKey, detect, readToka, readSivale };
