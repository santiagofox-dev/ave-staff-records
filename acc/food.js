'use strict';
/* Presupuesto de compras de comida (proteínas, verduras, abarrotes) por planta, from the message Vero gets every Friday:
     Hiii semana 49 / Tijuana 36,948 / Monclova 241,196 / Jabil B3 / Tradicional 207,101 / Grill 57,305 … / Mtc desayuno 32,308
   A plant can come as one amount or as lines (Tradicional, Grill, Light, Burritos…) under a heading or with its name in
   front ("Mtc desayuno"). A plant missing from a week's message keeps its amount from the last week that had it. */

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const strip = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const FOOD_CATS = ['comida', 'credito'];
/* Buildings that live inside a plant in Contabilidad (Allan, Dec 2 2026): their budget adds to that plant, shown as parts */
const PARENT = { 'Jabil F1': 'Jabil B1', 'Jabil F3': 'Jabil B1' }; // what counts as spending against it: suppliers in Proveedores comida or a crédito

/* How plants are written in the message → the plant name used in Contabilidad */
const ALIASES = [
  [/^jabil\s*torres\b/i, () => 'Jabil Torres'],
  [/^jabil\s*([a-z])\s*-?\s*(\d)\b/i, m => `Jabil ${m[1].toUpperCase()}${m[2]}`],
  [/^(aptiv\s*)?tijuana\b/i, () => 'Aptiv Tijuana'],
  [/^(monclova|versigent)\b/i, () => 'Versigent'],
  [/^auto\s*-?\s*kabel\b/i, () => 'ONE'], // ONE is Auto Kabel
  [/^mtc\b/i, () => 'MTC'],
  [/^one(\s*mobility)?\b/i, () => 'ONE'],
  [/^ford\b/i, () => 'Ford'],
  [/^wistron\b/i, () => 'Wistron'],
];
const title = s => s.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
function plantOf(text) {
  const t = text.trim();
  for (const [re, f] of ALIASES) { const m = t.match(re); if (m) return { plant: f(m), rest: t.slice(m[0].length).trim() }; }
  return null;
}
const AMOUNT = /^(.*?)[\s:=$-]*\$?\s*(\d{1,3}(?:[,.]\d{3})+(?:[.,]\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:mxn|pesos)?\s*$/i;
const num = s => { s = String(s).replace(/\s/g, ''); if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return +s.replace(/[.,]/g, ''); return +s.replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.'); };

/** Monday of ISO week `w`, in the year that puts it closest to `today`. */
function mondayOfWeek(w, today) {
  const t = Date.parse(today + 'T12:00:00Z'); let best = null;
  for (const y of [-1, 0, 1].map(k => +today.slice(0, 4) + k)) {
    const jan4 = new Date(Date.UTC(y, 0, 4, 12)); const mon = new Date(jan4); mon.setUTCDate(4 - ((jan4.getUTCDay() + 6) % 7) + (w - 1) * 7);
    if (!best || Math.abs(mon - t) < Math.abs(best - t)) best = mon;
  }
  return ymd(best);
}
const nextMonday = today => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + (((8 - d.getUTCDay()) % 7) || 7)); return ymd(d); };

/** Reads the message. today = YYYY-MM-DD (to place "semana 49" in the right year). */
function parse(text, today) {
  const out = { weekNo: null, week: null, plants: [], skipped: [] };
  const byName = new Map(); let cur = null;
  const plant = name => { if (!byName.has(name)) { const p = { name, total: 0, lines: [] }; byName.set(name, p); out.plants.push(p); } return byName.get(name); };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = strip(raw).replace(/[*_~]/g, '').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const wk = line.match(/\bsemana\s*#?\s*(\d{1,2})\b/i);
    if (wk) { out.weekNo = +wk[1]; continue; }
    const p = plantOf(line);
    if (p) {
      const pl = plant(p.plant), m = p.rest && p.rest.match(AMOUNT);
      if (!p.rest) { cur = pl; continue; } // "Jabil B3": the next lines are its lines
      if (m && !m[1].trim()) { pl.direct = r2((pl.direct || 0) + num(m[2])); cur = null; continue; } // "Tijuana 36,948"
      if (m) { pl.lines.push({ name: title(m[1].trim()), amount: r2(num(m[2])) }); cur = pl; continue; } // "Mtc desayuno 32,308"
      cur = plant(p.plant + ' ' + title(p.rest)); continue;
    }
    const m = line.match(AMOUNT), label = m ? m[1].trim() : '';
    if (!m) { cur = plant(title(line)); continue; } // a plant we don't know yet, as a heading
    if (label && cur) { cur.lines.push({ name: title(label), amount: r2(num(m[2])) }); continue; }
    if (label && /[a-z]/i.test(label)) { plant(title(label)).direct = r2(num(m[2])); continue; }
    out.skipped.push(raw.trim());
  }
  for (const p of out.plants) { p.total = r2((p.direct || 0) + p.lines.reduce((a, l) => a + l.amount, 0)); delete p.direct; }
  out.plants = out.plants.filter(p => p.total > 0);
  for (const p of out.plants) if (PARENT[p.name]) p.into = PARENT[p.name];
  out.week = out.weekNo ? mondayOfWeek(out.weekNo, today) : nextMonday(today);
  return out;
}

function store(books) {
  const b = books.db.budget = books.db.budget || { weeks: {}, sites: null, spend: [] };
  b.food = b.food || { weeks: {} };
  return b.food;
}
function save(books, text, user, today, weekOverride) {
  const p = parse(text, today);
  if (!p.plants.length) throw Object.assign(new Error('No encontré plantas con importe en el mensaje.'), { status: 400 });
  const week = weekOverride || p.week;
  books.snap('budget', { id: 'b' });
  const F = store(books);
  F.weeks[week] = { weekNo: p.weekNo, plants: Object.fromEntries(p.plants.map(x => [x.name, { total: x.total, lines: x.lines }])), raw: String(text).slice(0, 5000), by: user, at: new Date().toISOString() };
  books.log(user, 'cargó', 'presupuesto de comida', week, `Semana ${p.weekNo || ''} (${week}): ${p.plants.length} plantas`);
  return { week, ...p };
}
function remove(books, week, user) {
  books.snap('budget', { id: 'b' }); const F = store(books);
  if (!F.weeks[week]) throw Object.assign(new Error('Esa semana no tiene mensaje cargado.'), { status: 404 });
  delete F.weeks[week]; books.log(user, 'borró', 'presupuesto de comida', week, `Semana del ${week}`);
}
/** Each plant's amount for a week: that week's message, else the latest earlier week that had the plant. */
function forWeek(books, week) {
  const F = store(books), weeks = Object.keys(F.weeks).filter(w => w <= week).sort();
  const raw = {};
  // names as saved; older weeks may say "Auto Kabel", which is ONE (same plant/operation)
  const canon = n => { const p = plantOf(n); return p && !p.rest ? p.plant : n; };
  for (const w of weeks) {
    const merged = {};
    for (const [name, v] of Object.entries(F.weeks[w].plants)) {
      const k = canon(name), m = merged[k];
      merged[k] = m ? { ...m, total: r2(m.total + v.total), lines: [...(m.lines || []), ...(v.lines || [])] } : { ...v };
    }
    for (const [name, v] of Object.entries(merged)) raw[name] = { ...v, from: w, weekNo: F.weeks[w].weekNo };
  }
  // fold F1 / F3 into Jabil B1: one budget for the plant, the buildings kept as parts
  const plants = {};
  for (const [name, v] of Object.entries(raw)) {
    const parent = PARENT[name];
    if (!parent) { plants[name] = { ...v, parts: (plants[name] && plants[name].parts) || [] }; continue; }
    const p = plants[parent] = plants[parent] || { total: 0, lines: [], parts: [], from: v.from, weekNo: v.weekNo, folded: true };
    p.parts.push({ name, total: v.total, lines: v.lines, from: v.from, weekNo: v.weekNo });
  }
  for (const p of Object.values(plants)) if (p.parts.length) {
    p.total = r2((p.folded ? 0 : p.total) + p.parts.reduce((a, x) => a + x.total, 0));
    const latest = [p.from, ...p.parts.map(x => x.from)].filter(Boolean).sort().pop();
    if (latest) { p.from = latest; p.weekNo = [p, ...p.parts].find(x => x.from === latest).weekNo; }
  }
  return { own: !!F.weeks[week], weekNo: F.weeks[week] ? F.weeks[week].weekNo : null, plants };
}

module.exports = { parse, save, remove, forWeek, FOOD_CATS, PARENT, mondayOfWeek };
