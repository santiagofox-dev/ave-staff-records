'use strict';
/* Nómina: the CONTPAQi "Lista de Raya (forma tabular)" the accountant sends every week.
   One row per employee, grouped by "Departamento N NOMBRE" (one per plant), columns = concepts:
     percepciones … *TOTAL* *PERCEPCIONES* · deducciones … *TOTAL* *DEDUCCIONES* · *NETO* · obligaciones (patrón) … *TOTAL* *OBLIGACIONES*
   CONTPAQi adds or drops concept columns from week to week, so everything is read by header name and the official totals.
   What the company spends on a person = total percepciones + percepciones paid outside the neto (despensa en vales)
   + obligaciones del patrón (IMSS, SAR, Infonavit, 2% estatal).
   Each week synchronizes with Contabilidad:
     · a posted póliza de nómina (expense by concept against what is owed to employees, SAT, IMSS, Infonavit…)
     · the company cost per plant in Gasto por planta
     · the cash paid (neto + vales) in the weekly budget, line Nómina, in the week it is paid */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const strip = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = s => strip(s).replace(/\*/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const MES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const pad = n => String(n).padStart(2, '0');
const dmy = s => { const m = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : ''; };
const dMonY = s => { const m = strip(s).match(/(\d{1,2})\/([a-z]{3})[a-z]*\/(\d{4})/i); return m && MES[m[2].toLowerCase()] ? `${m[3]}-${pad(MES[m[2].toLowerCase()])}-${pad(m[1])}` : ''; };
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mondayOf = s => { const d = new Date(s + 'T12:00:00Z'); return addDays(s, -((d.getUTCDay() + 6) % 7)); };
const err = (status, message) => Object.assign(new Error(message), { status, expose: true });

/* ---------- reading the Excel ---------- */
function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(t => t.text).join('');
    if (v.result != null) return cellText(v.result);
    if (v.text != null) return String(v.text);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return String(v);
}
function cellNum(v) {
  if (v && typeof v === 'object' && v.result != null) v = v.result;
  if (typeof v === 'number') return v;
  const s = String(v == null ? '' : v).replace(/[$,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? +s : 0;
}

/** rows: array of arrays (cell values). Returns the parsed lista de raya or throws a readable error. */
function parseRows(rows) {
  const txt = Array.from(rows, r => Array.from(r || [], cellText));
  const hi = txt.findIndex(r => norm(r[0]) === 'codigo' && r.slice(1, 4).some(x => norm(x) === 'empleado'));
  if (hi < 0) throw err(400, 'No encontré la tabla de la lista de raya (la fila con "Código" y "Empleado"). ¿Es la Lista de Raya (forma tabular) de CONTPAQi?');
  const H = txt[hi].map(x => x.replace(/\s+/g, ' ').trim());
  const N = H.map(norm);
  const at = name => N.findIndex(x => x === name);
  const cName = N.indexOf('empleado'), cPerc = at('total percepciones'), cDed = at('total deducciones'), cNeto = at('neto'), cObl = at('total obligaciones');
  if (cPerc < 0 || cDed < 0 || cNeto < 0) throw err(400, 'A la lista de raya le faltan las columnas de Total percepciones, Total deducciones o Neto.');
  const PERC = range(cName + 1, cPerc), DED = range(cPerc + 1, cDed), OBL = cObl > 0 ? range(cNeto + 1, cObl) : [];
  // meta from the title rows
  const head = txt.slice(0, hi).map(r => r.filter(Boolean).join(' ')).join('\n');
  const per = head.match(/Periodo\s+(\d+)\s+al\s+(\d+)\s+(\w+)\s+del\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+al\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const fecha = head.match(/Fecha:\s*([^\n]+?)(?:\s{2,}|\n|$)/i);
  const meta = {
    company: (txt.slice(0, hi).find(r => /S\.?A\.?|GRUPO|AVE/i.test(r[1] || '')) || [])[1] || '',
    periodNo: per ? +per[1] : null, periodTo: per ? +per[2] : null, kind: per ? per[3] : '', from: per ? dmy(per[4]) : '', to: per ? dmy(per[5]) : '',
    fileDate: fecha ? (dMonY(fecha[1]) || dmy(fecha[1])) : '',
  };
  if (!meta.from || !meta.to) throw err(400, 'No encontré el periodo de la nómina ("Periodo … del dd/mm/aaaa al dd/mm/aaaa") en el encabezado.');
  const employees = []; let dept = null, regPat = '', grand = null;
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || [], a = (txt[i][0] || '').trim();
    if (!a && !txt[i].some(Boolean)) continue;
    let m;
    if ((m = a.match(/Reg\.?\s*Pat\.?\s*IMSS:\s*(\S+)/i))) { regPat = m[1]; continue; }
    if ((m = a.match(/^Departamento\s+(\d+)\s+(.+)$/i))) { dept = { no: +m[1], name: m[2].trim(), regPat }; continue; }
    if (/^total\s+depto/i.test(a)) continue;
    if (/^total\s+gral/i.test(a)) { grand = { perc: cellNum(r[cPerc]), ded: cellNum(r[cDed]), neto: cellNum(r[cNeto]), obl: cObl > 0 ? cellNum(r[cObl]) : 0 }; continue; }
    if (!/^\d+$/.test(a)) continue;
    const c = {};
    for (const k of [...PERC, ...DED, ...OBL]) { const v = r2(cellNum(r[k])); if (v) c[k] = v; }
    employees.push({ code: a, name: (txt[i][cName] || '').replace(/\s+/g, ' ').trim(), dept: dept ? dept.name : 'Sin departamento', deptNo: dept ? dept.no : 0,
      perc: r2(cellNum(r[cPerc])), ded: r2(cellNum(r[cDed])), neto: r2(cellNum(r[cNeto])), obl: cObl > 0 ? r2(cellNum(r[cObl])) : 0, c });
  }
  if (!employees.length) throw err(400, 'La lista de raya no tiene empleados.');
  return { meta, header: H, cols: { PERC, DED, OBL, cPerc, cDed, cNeto, cObl }, employees, grand };
}
function range(a, b) { const o = []; for (let i = a; i < b; i++) o.push(i); return o; }

/* Percepciones shown in the list but left out of Total percepciones (despensa en vales): found per file by trying
   which column(s), left out, make the sum match the official total for every employee. */
function outsideCols(P) {
  const { PERC } = P.cols, E = P.employees;
  const used = PERC.filter(k => E.some(e => e.c[k]));
  const fits = skip => E.every(e => Math.abs(used.filter(k => !skip.includes(k)).reduce((a, k) => a + (e.c[k] || 0), 0) - e.perc) < 0.03);
  if (fits([])) return [];
  for (const k of used) if (fits([k])) return [k];
  for (let i = 0; i < used.length; i++) for (let j = i + 1; j < used.length; j++) if (fits([used[i], used[j]])) return [used[i], used[j]];
  return null; // could not tell: the difference stays visible as "por revisar"
}

/* ---------- accounts for the póliza ---------- */
const A = {
  sueldos: '601.01.01', vacaciones: '601.06.01', prima: '601.07.01', aguinaldo: '601.12.01', despensa: '601.15.01', fondoGasto: '601.19.01',
  imssGasto: '601.26.01', infonavitGasto: '601.27.01', sarGasto: '601.28.01', estatalGasto: '601.58.01',
  porPagar: '210.01.01', fondo: '210.04.01', imssPat: '211.01.01', sar: '211.02.01', infonavit: '211.03.01', estatal: '213.07.01',
  isr: '216.01.01', imssObr: '216.11.01', fonacot: '205.06.02', acreedores: '205.02.01', prestamos: '107.01.01', otrosIngresos: '403.01.01',
};
const PERC_RULES = [
  [/fondo de ahorro empleado|fondo ahorro empleado/, A.fondo, 'Devolución de fondo de ahorro'],
  [/prima (de )?vacacion|prima vacacional/, A.prima, 'Prima vacacional'],
  [/^vacaciones/, A.vacaciones, 'Vacaciones'],
  [/aguinaldo/, A.aguinaldo, 'Aguinaldo'],
  [/despensa/, A.despensa, 'Despensa'],
  [/fondo (de )?ahorro/, A.fondoGasto, 'Fondo de ahorro (empresa)'],
];
const DED_RULES = [ // only what really goes into Total deducciones; the rest of the columns are informative in CONTPAQi
  [/^i\.?s\.?r\.? \(mes\)$|^i\.?s\.?r\.? art ?174|^i\.?s\.?r\.? finiquito|^isr de ajuste mensual|subs(idio)? entregado que no|^ajuste en subs/, A.isr, 'ISR retenido'],
  [/^i\.?m\.?s\.?s\.?$/, A.imssObr, 'IMSS obrero retenido'],
  [/prestamo infonavit|seguro de vivienda/, A.infonavit, 'Crédito Infonavit retenido'],
  [/fonacot/, A.fonacot, 'FONACOT retenido'],
  [/prestamo empresa|ptmo\.? empresa/, A.prestamos, 'Préstamos a empleados recuperados'],
  [/fondo de ahorro/, A.fondo, 'Fondo de ahorro'],
  [/cafeter|comedor/, A.otrosIngresos, 'Cafetería descontada'],
  [/pension/, A.acreedores, 'Pensión alimenticia'],
  [/ajuste al neto/, A.porPagar, 'Ajuste al neto'],
  [/^otras deducciones$/, A.acreedores, 'Otras deducciones'],
];
const OBL_RULES = [
  [/^i\.?m\.?s\.?s\.? empresa|riesgo de trabajo|guarderia/, A.imssGasto, A.imssPat, 'IMSS patronal'],
  [/sar|fondo retiro/, A.sarGasto, A.sar, 'SAR'],
  [/infonavit empresa/, A.infonavitGasto, A.infonavit, 'Infonavit patronal'],
  [/impuesto estatal|impuesto sobre nomina|^2% /, A.estatalGasto, A.estatal, 'Impuesto estatal sobre nómina (2%)'],
];
const ruleOf = (rules, name) => rules.find(r => r[0].test(norm(name)));

/** The póliza lines for a parsed lista de raya: balanced by construction. */
function journalLines(P, outside) {
  const { PERC, DED, OBL } = P.cols, H = P.header, E = P.employees;
  const sum = k => r2(E.reduce((a, e) => a + (e.c[k] || 0), 0));
  const tot = f => r2(E.reduce((a, e) => a + e[f], 0));
  const L = new Map();
  const add = (account, label, debit, credit) => { const k = account + '|' + label; const l = L.get(k) || { account, label, debit: 0, credit: 0 }; l.debit = r2(l.debit + debit); l.credit = r2(l.credit + credit); L.set(k, l); };
  const out = outside || [];
  // percepciones (inside the total): expense by concept; whatever is left is sueldos
  let inside = 0;
  for (const k of PERC) {
    const v = sum(k); if (!v) continue;
    const ru = ruleOf(PERC_RULES, H[k]);
    if (out.includes(k)) { add(ru ? ru[1] : A.sueldos, (ru ? ru[2] : H[k]) + ' (fuera del neto)', v, 0); add(A.acreedores, `${H[k]} por pagar (fuera del neto)`, 0, v); continue; }
    if (ru) { add(ru[1], ru[2], v, 0); inside = r2(inside + v); }
  }
  add(A.sueldos, 'Sueldos, séptimo día, bonos y demás percepciones', r2(tot('perc') - inside), 0);
  // deducciones: who the retained money is owed to; anything not recognized stays visible to review
  let mapped = 0;
  for (const k of DED) {
    const v = sum(k); if (!v) continue;
    const ru = ruleOf(DED_RULES, H[k]); if (!ru) continue;
    add(ru[1], ru[2], 0, v); mapped = r2(mapped + v);
  }
  const rest = r2(tot('ded') - mapped);
  if (Math.abs(rest) >= 0.01) add(A.acreedores, 'Otras deducciones por revisar', 0, rest);
  add(A.porPagar, 'Neto a pagar a empleados', 0, tot('neto'));
  // obligaciones del patrón
  let oMapped = 0;
  for (const k of OBL) {
    const v = sum(k); if (!v) continue;
    const ru = ruleOf(OBL_RULES, H[k]); if (!ru) continue;
    add(ru[1], ru[3], v, 0); add(ru[2], ru[3] + ' por pagar', 0, v); oMapped = r2(oMapped + v);
  }
  const oRest = r2(tot('obl') - oMapped);
  if (Math.abs(oRest) >= 0.01) { add(A.imssGasto, 'Otras cuotas patronales por revisar', oRest, 0); add(A.imssPat, 'Otras cuotas patronales por revisar', 0, oRest); }
  const lines = [];
  for (const l of L.values()) { const net = r2(l.debit - l.credit); if (net) lines.push({ account: l.account, label: l.label, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 }); }
  return lines;
}

/* ---------- default plant for each department (the user can change it) ---------- */
const ADMIN = '__admin', SKIP = '__skip';
const DEPT_DEFAULTS = [
  [/monclova/, 'Versigent'], [/tijuana/, 'Aptiv Tijuana'], [/wistron/, 'Wistron'], [/juarez jabil|jabil juarez|torres/, 'Jabil Torres'],
  [/chihuahua b ?1|jabil b ?1/, 'Jabil B1'], [/chihuahua b ?3|jabil b ?3/, 'Jabil B3'], [/administra|oficina|corporativo/, ADMIN],
  [/auto ?kabel/, 'ONE'], [/guadalajara/, SKIP], // ONE = Auto Kabel (Allan, Dec 2 2026); Guadalajara closed, not counted per plant
  [/\bmtc\b/, 'MTC'], [/^juarez$/, 'MTC'] /* nómina department JUAREZ = MTC Juárez (Allan, Dec 10 2026) */, [/\bone\b/, 'ONE'], [/ford/, 'Ford'],
];

module.exports = function payroll(books) {
  const store = () => { const p = books.db.payroll = books.db.payroll || { map: {}, periods: {} }; p.map = p.map || {}; p.periods = p.periods || {}; return p; };
  const plants = () => books.plantNames();
  const plantFor = dept => {
    const m = store().map;
    if (Object.prototype.hasOwnProperty.call(m, dept)) return m[dept];
    const d = DEPT_DEFAULTS.find(([re]) => re.test(norm(dept)));
    return d && (d[1] === ADMIN || d[1] === SKIP || plants().includes(d[1])) ? d[1] : '';
  };
  const label = p => p === ADMIN ? 'Administración (gastos generales)' : p === SKIP ? 'No contar por planta' : p || 'Sin asignar';

  function summarize(P) {
    const out = outsideCols(P), outside = out || [];
    const depts = new Map();
    for (const e of P.employees) {
      e.fuera = r2(outside.reduce((a, k) => a + (e.c[k] || 0), 0));
      e.cost = r2(e.perc + e.fuera + e.obl);
      const d = depts.get(e.dept) || { name: e.dept, no: e.deptNo, people: 0, perc: 0, fuera: 0, ded: 0, neto: 0, obl: 0, cost: 0 };
      d.people++; for (const f of ['perc', 'fuera', 'ded', 'neto', 'obl', 'cost']) d[f] = r2(d[f] + e[f]);
      depts.set(e.dept, d);
    }
    const D = [...depts.values()].sort((a, b) => a.no - b.no);
    const totals = D.reduce((a, d) => { for (const f of ['people', 'perc', 'fuera', 'ded', 'neto', 'obl', 'cost']) a[f] = r2(a[f] + d[f]); return a; }, { people: 0, perc: 0, fuera: 0, ded: 0, neto: 0, obl: 0, cost: 0 });
    const checks = [];
    if (P.grand) for (const [f, l] of [['perc', 'percepciones'], ['ded', 'deducciones'], ['neto', 'neto'], ['obl', 'obligaciones']]) if (Math.abs(P.grand[f] - totals[f]) > 0.05) checks.push(`El total de ${l} de los empleados (${totals[f].toFixed(2)}) no cuadra con el Total general del archivo (${P.grand[f].toFixed(2)}).`);
    if (out === null) checks.push('Algunas percepciones no suman al Total percepciones y no pude saber cuáles van fuera del neto; quedan como "por revisar".');
    return { outside, outsideNames: outside.map(k => P.header[k]), depts: D, totals, checks };
  }

  function periodId(meta) { return `${meta.to.slice(0, 4)}-${(meta.kind || 'n').slice(0, 1).toUpperCase()}${pad(meta.periodNo || 0)}-${meta.from}`; }

  function postEntry(per, lines, user) {
    const ref = `Nómina ${per.kind.toLowerCase()} ${per.periodNo || ''} · ${per.from} a ${per.to}`.replace(/\s+/g, ' ');
    const e = books.saveEntry({ date: per.to, ref, lines }, user);
    e.source = 'nomina'; e.payrollId = per.id;
    try { books.postEntry(e.id, user); return { id: e.id, state: 'posted' }; }
    catch (x) { return { id: e.id, state: 'draft', note: x.message }; }
  }
  function dropEntry(id, user) {
    if (!id) return;
    const e = books.entry(id); if (!e) return;
    if (e.state === 'draft') { books.db.entries = books.db.entries.filter(x => x.id !== id); return; }
    if (e.state === 'posted') { try { books.cancelEntry(id, user); } catch (x) { /* locked period: leave it, the new one replaces the numbers going forward */ } }
  }

  /** Save a lista de raya (replaces the same period if it was loaded before). */
  function load(rows, fileName, fileBuf, user) {
    const P = parseRows(rows);
    const S = summarize(P), meta = P.meta;
    const id = periodId(meta), st = store(), prev = st.periods[id];
    const per = {
      id, kind: meta.kind || 'Semanal', periodNo: meta.periodNo, from: meta.from, to: meta.to, fileDate: meta.fileDate,
      payDate: (prev && prev.payDate) || meta.fileDate || addDays(meta.to, 4), paid: prev ? prev.paid || null : null,
      company: meta.company, fileName: String(fileName || '').slice(0, 200), by: user, at: new Date().toISOString(),
      outsideNames: S.outsideNames, totals: S.totals, depts: S.depts, checks: S.checks,
      // vales: the despensa column (paid on cards, Toka / Si Vale) — what goes into the dispersión layouts
      employees: (cDesp => P.employees.map(e => ({ code: e.code, name: e.name, dept: e.dept, perc: e.perc, fuera: e.fuera, vales: cDesp >= 0 ? r2(e.c[cDesp] || 0) : 0, ded: e.ded, neto: e.neto, obl: e.obl, cost: e.cost })))(P.cols.PERC.find(k => /despensa|vales/.test(norm(P.header[k]))) ?? -1),
      concepts: [...P.cols.PERC, ...P.cols.DED, ...P.cols.OBL].map(k => ({ name: P.header[k], group: P.cols.PERC.includes(k) ? 'P' : P.cols.DED.includes(k) ? 'D' : 'O', total: r2(P.employees.reduce((a, e) => a + (e.c[k] || 0), 0)) })).filter(c => c.total),
    };
    for (const d of per.depts) if (!Object.prototype.hasOwnProperty.call(st.map, d.name)) { const p = plantFor(d.name); if (p) st.map[d.name] = p; }
    if (fileBuf) { const f = `nomina-${id}-${crypto.randomBytes(4).toString('hex')}.xlsx`; fs.writeFileSync(path.join(books.filesDir, f), fileBuf); per.file = f; }
    if (prev) { dropEntry(prev.entryId, user); if (prev.file && prev.file !== per.file) { try { fs.unlinkSync(path.join(books.filesDir, prev.file)); } catch (x) { /* already gone */ } } }
    const lines = journalLines(P, S.outside);
    const en = postEntry(per, lines, user);
    per.entryId = en.id; per.entryState = en.state; per.entryNote = en.note || '';
    if (prev && prev.paid && prev.paid.entryId) per.paid = prev.paid;
    st.periods[id] = per;
    books.log(user, prev ? 'reemplazó' : 'cargó', 'nómina', id, `${per.kind} ${per.periodNo || ''} (${per.from} a ${per.to}): ${per.totals.people} empleados, costo ${per.totals.cost.toFixed(2)}`);
    return { period: view(per), replaced: !!prev };
  }

  function remove(id, user) {
    const st = store(), per = st.periods[id];
    if (!per) throw err(404, 'No se encontró esa nómina.');
    dropEntry(per.entryId, user); if (per.paid) dropEntry(per.paid.entryId, user);
    if (per.file) { try { fs.unlinkSync(path.join(books.filesDir, per.file)); } catch (x) { /* already gone */ } }
    delete st.periods[id];
    books.log(user, 'borró', 'nómina', id, `${per.kind} ${per.periodNo || ''} (${per.from} a ${per.to})`);
  }

  /** Mark the neto (and vales) as paid from a bank: posts the payment póliza. */
  function pay(id, { date, bankId }, user) {
    const per = store().periods[id];
    if (!per) throw err(404, 'No se encontró esa nómina.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw err(400, 'Pon la fecha de pago.');
    const bank = (books.db.banks || []).find(b => b.id === bankId);
    if (!bank) throw err(400, 'Elige la cuenta de banco.');
    if (per.paid) dropEntry(per.paid.entryId, user);
    const amount = per.totals.neto;
    const e = books.saveEntry({ date, ref: `Pago nómina ${per.kind.toLowerCase()} ${per.periodNo || ''} (${per.from} a ${per.to})`, lines: [
      { account: A.porPagar, label: 'Pago del neto de nómina', debit: amount, credit: 0 },
      { account: bank.account, label: 'Pago del neto de nómina', debit: 0, credit: amount }] }, user);
    e.source = 'nomina'; e.payrollId = id;
    books.postEntry(e.id, user);
    per.paid = { date, bankId, bank: bank.name, amount, entryId: e.id, by: user, at: new Date().toISOString() };
    per.payDate = date;
    books.log(user, 'pagó', 'nómina', id, `${amount.toFixed(2)} desde ${bank.name}`);
    return view(per);
  }
  function unpay(id, user) {
    const per = store().periods[id];
    if (!per || !per.paid) throw err(404, 'Esa nómina no tiene pago registrado.');
    dropEntry(per.paid.entryId, user); per.paid = null;
    books.log(user, 'quitó el pago de', 'nómina', id, '');
    return view(per);
  }
  function setPayDate(id, date, user) {
    const per = store().periods[id];
    if (!per) throw err(404, 'No se encontró esa nómina.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw err(400, 'Fecha no válida.');
    if (per.paid) throw err(400, 'Ya tiene pago registrado; quita el pago para cambiar la fecha.');
    per.payDate = date; books.log(user, 'cambió la fecha de pago de', 'nómina', id, date);
    return view(per);
  }
  function setMap(dept, plant, user) {
    if (plant && plant !== ADMIN && plant !== SKIP && !plants().includes(plant)) throw err(400, 'Esa planta no existe en Contabilidad.');
    const st = store(), before = plantFor(dept);
    st.map[dept] = plant || '';
    books.log(user, 'asignó planta a', 'departamento de nómina', dept, `${label(before)} → ${label(plant)}`);
    return { dept, plant: plant || '', label: label(plant) };
  }

  const view = per => ({
    ...per, employees: undefined, entryNumber: (books.entry(per.entryId) || {}).number || null,
    entryState: (books.entry(per.entryId) || {}).state || per.entryState,
    depts: per.depts.map(d => ({ ...d, plant: plantFor(d.name), plantLabel: label(plantFor(d.name)) })),
  });
  function list() {
    const P = Object.values(store().periods).sort((a, b) => b.to.localeCompare(a.to));
    return { periods: P.map(p => ({ id: p.id, kind: p.kind, periodNo: p.periodNo, from: p.from, to: p.to, payDate: p.payDate, paid: !!p.paid, totals: p.totals, at: p.at, by: p.by, checks: p.checks.length })),
      plants: [['', 'Sin asignar'], [ADMIN, label(ADMIN)], ...plants().map(p => [p, p]), [SKIP, label(SKIP)]], banks: (books.db.banks || []).map(b => ({ id: b.id, name: b.name })) };
  }
  function get(id) {
    const per = store().periods[id];
    if (!per) throw err(404, 'No se encontró esa nómina.');
    return { ...view(per), employees: per.employees.map(e => ({ ...e, plant: label(plantFor(e.dept)) })) };
  }
  function filePath(id) { const per = store().periods[id]; return per && per.file ? { path: path.join(books.filesDir, per.file), name: per.fileName || `nomina-${id}.xlsx` } : null; }

  /** Company cost per plant for the periods that END inside [from, to] (Gasto por planta). */
  function byPlant(from, to) {
    const out = {};
    for (const per of Object.values(store().periods)) {
      if ((from && per.to < from) || (to && per.to > to)) continue;
      for (const d of per.depts) {
        const p = plantFor(d.name); if (p === SKIP) continue;
        const k = p === ADMIN ? 'Administración' : p || 'Sin planta';
        const g = out[k] = out[k] || { plant: k, cost: 0, neto: 0, people: 0, periods: 0, depts: new Set() };
        g.cost = r2(g.cost + d.cost); g.neto = r2(g.neto + d.neto); g.people += d.people; g.periods++; g.depts.add(d.name);
      }
    }
    return Object.values(out).map(g => ({ ...g, depts: [...g.depts] }));
  }
  /** Cash paid to employees (neto + vales) per plant for periods PAID in the week starting `monday` (weekly budget). */
  function forBudgetWeek(monday) {
    const end = addDays(monday, 6), items = [];
    for (const per of Object.values(store().periods)) {
      const d0 = per.paid ? per.paid.date : per.payDate;
      if (!d0 || d0 < monday || d0 > end) continue;
      for (const d of per.depts) if (plantFor(d.name) !== SKIP) items.push({ plant: plantFor(d.name), dept: d.name, amount: r2(d.neto + d.fuera), date: d0, periodId: per.id, periodNo: per.periodNo, kind: per.kind, paid: !!per.paid, people: d.people });
    }
    return items;
  }
  /** Last n periods as a plant × period matrix of company cost (Nómina page). */
  function matrix(n = 8) {
    const P = Object.values(store().periods).sort((a, b) => a.to.localeCompare(b.to)).slice(-n);
    const rows = new Map();
    const tot = {};
    for (const per of P) for (const d of per.depts) {
      const p = plantFor(d.name), k = label(p); if (p === SKIP) continue;
      tot[per.id] = r2((tot[per.id] || 0) + d.cost);
      const r = rows.get(k) || { plant: k, key: p, cells: {}, total: 0 };
      r.cells[per.id] = r2((r.cells[per.id] || 0) + d.cost); r.total = r2(r.total + d.cost); rows.set(k, r);
    }
    return { periods: P.map(p => ({ id: p.id, periodNo: p.periodNo, from: p.from, to: p.to, total: tot[p.id] || 0 })), rows: [...rows.values()].sort((a, b) => b.total - a.total) };
  }

  return { parseRows, load, remove, pay, unpay, setPayDate, setMap, list, get, filePath, byPlant, forBudgetWeek, matrix, ADMIN, SKIP, label, plantFor };
};
module.exports.parseRows = parseRows;
module.exports.outsideCols = outsideCols;
module.exports.journalLines = journalLines;
module.exports.cellText = cellText;
module.exports.mondayOf = mondayOf;
