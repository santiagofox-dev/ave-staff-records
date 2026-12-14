'use strict';
/* Daily counter sales from the plant's sales log (e.g. "VENTAS MONCLOVA"): one block per week, rows by day and shift
   (A, B, C) with columns COMENSALES · CONSUMO REAL · EFECTIVO · VAUCHERS · GASTOS · … · VENTA TOTAL DIA.
   CONSUMO REAL is billed to the client (factura), so it is not a counter sale. What the cafeteria collects at the
   counter is EFECTIVO (cash, into Caja) and VAUCHERS (card terminal, into the bank). Each day becomes up to two
   sales in Contabilidad: one paid in cash and one paid by card. A day already imported is skipped. */
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const pad = n => String(n).padStart(2, '0');
const isoOf = v => {
  if (v && typeof v === 'object' && !(v instanceof Date) && 'result' in v) return isoOf(v.result); // a formula like =B4+1
  if (v instanceof Date && !isNaN(v)) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === 'number' && v > 30000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return isoOf(d); } // Excel serial
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : '';
};
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mondayOf = s => { const d = new Date(s + 'T12:00:00Z'); return addDays(s, -((d.getUTCDay() + 6) % 7)); };
const num = v => { if (v && typeof v === 'object' && v.result != null) v = v.result; return typeof v === 'number' && isFinite(v) ? v : 0; };

/** sheets: [{ name, rows: [[cell…]] }]. Returns days sorted by date: { date, cash, card, diners, sheet }.
    Each week is a block: a header row, the days, then TOTAL SEMANA. A day is several rows (shifts A, B, C, or two
    unlabeled rows in the older layout) and its date can sit on any of them (in 2026 it is on the B row).
    SERVICIOS ESPECIALES / REINGRESO count in the week's total, so they go to the last day of that week. */
function parse(sheets) {
  const byDate = new Map();
  const addTo = (date, v, sheet) => { const x = byDate.get(date) || { date, cash: 0, card: 0, diners: 0, sheet }; x.cash = r2(x.cash + v.cash); x.card = r2(x.card + v.card); x.diners += v.diners; byDate.set(date, x); };
  const txt = c => norm(c && typeof c === 'object' && !(c instanceof Date) ? c.richText ? c.richText.map(t => t.text).join('') : c.text != null ? c.text : c.result != null ? c.result : '' : c);
  for (const sh of sheets) {
    let cols = null, groups = [], extra = [];
    const flush = () => {
      // a typo'd date (e.g. a July Sunday typed as December of next year) doesn't belong to its week: use the day before + 1
      const wk = groups.filter(g => g.date).map(g => mondayOf(g.date)), count = {};
      for (const w of wk) count[w] = (count[w] || 0) + 1;
      const anchor = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
      if (anchor) groups.forEach((g, i) => { if (g.date && mondayOf(g.date) !== anchor) { const prev = groups.slice(0, i).reverse().find(x => x.date && mondayOf(x.date) === anchor); g.fixedFrom = g.date; g.date = prev ? addDays(prev.date, 1) : ''; } });
      let last = null;
      for (const g of groups) if (g.date) { addTo(g.date, g, sh.name); last = g.date; }
      // rows before any date in a block that never got one stay out; specials go to the last day
      if (last) for (const e of extra) addTo(last, e, sh.name);
      groups = []; extra = [];
    };
    for (const r of sh.rows) {
      const cells = Array.from(r || []), N = cells.map(txt);
      if (N.some(x => /^v[ao]u?chers?$/.test(x)) && N.some(x => x === 'efectivo' || x === 'cofee' || x === 'coffee')) {
        flush();
        const at = re => N.findIndex(x => re.test(x));
        cols = { cash: at(/^efectivo$/), card: at(/^v[ao]u?chers?$/), diners: at(/^comensales$/), turn: at(/^turno$/), date: at(/^fecha$/) };
        continue;
      }
      if (!cols) continue;
      const label = N[0] || '';
      if (/^total/.test(label)) { flush(); continue; }
      const v = { cash: cols.cash >= 0 ? num(cells[cols.cash]) : 0, card: cols.card >= 0 ? num(cells[cols.card]) : 0, diners: cols.diners >= 0 ? num(cells[cols.diners]) : 0 };
      if (/^(servicios especiales|reingreso)/.test(label)) { if (v.cash || v.card) extra.push(v); continue; }
      const date = [cols.date, 0, 1, 2].filter(i => i >= 0).map(i => isoOf(cells[i])).find(Boolean) || '';
      const turn = cols.turn >= 0 ? N[cols.turn] : '';
      const g = groups[groups.length - 1];
      // a new day starts at shift A, or (older layout without shifts) at a row that carries a date
      const startsDay = cols.turn >= 0 ? (turn === 'a' || (!turn && !!date) || !g) : (!!date || !g);
      if (startsDay && !(g && g.date && date === g.date)) groups.push({ date, cash: v.cash, card: v.card, diners: v.diners });
      else { g.cash = r2(g.cash + v.cash); g.card = r2(g.card + v.card); g.diners += v.diners; if (!g.date && date) g.date = date; }
    }
    flush();
  }
  return [...byDate.values()].filter(d => d.cash || d.card || d.diners).sort((a, b) => a.date.localeCompare(b.date));
}

const keyOf = (operation, date, kind) => `${norm(operation)}|${date}|${kind}`;
function imported(books) {
  const s = new Set();
  for (const d of books.db.docs) {
    if (!d.cashSale || d.state === 'cancelled' || d.erased || d.state === 'erased') continue;
    if (d.cashSale.importKey) { s.add(d.cashSale.importKey); continue; }
    // a sale typed in by hand for the same operation, day, way of paying and amount is that day's sale already
    const kind = ['04', '28'].includes(d.cashSale.method) ? 'tarjeta' : 'efectivo';
    s.add(`${keyOf(d.cashSale.operation || '', d.date, kind)}|${r2(d.total)}`);
  }
  return s;
}

/** What an import would do: per day, which sales are new and which were already loaded. */
function plan(books, days, { operation, from, to }) {
  const have = imported(books), out = [];
  for (const d of days) {
    if ((from && d.date < from) || (to && d.date > to)) continue;
    for (const [kind, amount] of [['efectivo', d.cash], ['tarjeta', d.card]]) {
      if (!(amount > 0)) continue;
      out.push({ date: d.date, kind, amount: r2(amount), exists: have.has(keyOf(operation, d.date, kind)) || have.has(`${keyOf(operation, d.date, kind)}|${r2(amount)}`) });
    }
  }
  const sum = (k, f) => r2(out.filter(x => x.kind === k && f(x)).reduce((a, x) => a + x.amount, 0));
  const months = {};
  for (const x of out) { const m = months[x.date.slice(0, 7)] = months[x.date.slice(0, 7)] || { month: x.date.slice(0, 7), days: new Set(), cash: 0, card: 0, already: 0 }; m.days.add(x.date); if (x.exists) m.already++; else m[x.kind === 'efectivo' ? 'cash' : 'card'] = r2(m[x.kind === 'efectivo' ? 'cash' : 'card'] + x.amount); }
  return {
    items: out, newCount: out.filter(x => !x.exists).length, existing: out.filter(x => x.exists).length,
    cash: sum('efectivo', x => !x.exists), card: sum('tarjeta', x => !x.exists),
    first: out.length ? out[0].date : null, last: out.length ? out[out.length - 1].date : null,
    months: Object.values(months).map(m => ({ ...m, days: m.days.size })),
  };
}

/** Record the new days. opts: { operation, from, to, tax, cashBankId, cardBankId, cardMethod } */
function apply(books, days, opts, user) {
  const p = plan(books, days, opts);
  let n = 0; const errors = [];
  for (const x of p.items) {
    if (x.exists) continue;
    const card = x.kind === 'tarjeta';
    try {
      books.recordCashSale({
        date: x.date, operation: opts.operation, total: x.amount, tax: opts.tax || 'IVA16',
        bankId: card ? opts.cardBankId : opts.cashBankId, method: card ? (opts.cardMethod === '28' ? '28' : '04') : '01',
        concept: `${card ? 'Ventas con tarjeta' : 'Ventas en efectivo'} del día · ${opts.operation}`,
        notes: `Importado del Excel de ventas${opts.fileName ? ' (' + String(opts.fileName).slice(0, 120) + ')' : ''}`,
        importKey: keyOf(opts.operation, x.date, x.kind),
      }, user);
      n++;
    } catch (e) { errors.push(`${x.date} ${x.kind}: ${e.message}`); if (errors.length > 20) break; }
  }
  books.log(user, 'importó', 'ventas de mostrador', opts.operation, `${n} ventas (${p.first} a ${p.last}): efectivo ${p.cash.toFixed(2)}, tarjeta ${p.card.toFixed(2)}`);
  return { created: n, skipped: p.existing, errors, cash: p.cash, card: p.card };
}

module.exports = { parse, plan, apply, keyOf };
