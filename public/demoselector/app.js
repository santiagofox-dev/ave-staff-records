{
const LOGO = '/logo.png';
const DAYS = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
const MES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
// Base 7-day menu (Opciones del menú, formato cotización Ford). '' = that component is not served that day.
const BASE = {
  comida: {
    sopa:  ['','','','','Sopa de fideo','',''],
    g1:    ['Arroz rojo','Arroz amarillo','Spaghetti verde','Arroz rojo','Frijoles charros','Spaghetti a la boloñesa','Frijoles charros'],
    g2:    ['Frijoles puercos','Frijoles refritos','Puré de papa','Frijoles refritos','','Papas fritas',''],
    pf:    ['Discada','Asado rojo','Pastel de carne','Enchiladas rojas','Tacos de pastor','Pizza','Tacos de buche'],
    ant:   ['','Tacos dorados de picadillo','Pan a la mantequilla','Sopes','','','Nachos'],
    post:  ['Chilindrinas','','','','','Gelatina',''],
    beb:   ['Agua de limón','Agua de pepino','Agua de jamaica','Agua de plátano','Agua de café','Agua de sandía','Agua de melón'],
    extra: ['','Totopos','','','Pepino para tacos','Aderezo y crotones','Cilantro y cebolla']
  },
  desayuno: {
    pf1:   ['Huevo con jamón','Huevo con espinacas','Huevo con chorizo','Burritos de papas en chile rojo','Molletes','Huevo con tortilla','Huevo con tocino'],
    pf2:   ['Chicharrón en salsa roja','Winnie a la mexicana','','Burritos de rajas con queso','Huevo con salchichón','',''],
    esp:   ['Menudo','','Pozole rojo','Burritos de chicharrón','','Hotcakes','Pozole verde'],
    g1:    ['Frijoles refritos','Frijoles refritos','Frijoles refritos','Burritos de frijoles con queso','Frijoles refritos','Frijoles refritos','Frijoles refritos'],
    g2:    ['','','Acompañante de pozole','','Rajas con queso','Papas a la mexicana',''],
    beb:   ['Café','Café','Café','Café','Café','Café','Café']
  }
};
// What can replace what: same category only
const POOL = {
  sopa: ['Sopa de fideo','Sopa de estrellitas'],
  g: ['Arroz rojo','Arroz amarillo','Spaghetti verde','Spaghetti a la boloñesa','Frijoles charros','Frijoles puercos','Frijoles refritos','Puré de papa','Papas fritas'],
  pf: ['Discada','Asado rojo','Pastel de carne','Enchiladas rojas','Tacos de pastor','Pizza','Tacos de buche','Pollo teriyaki','Res con papa y chile morita'],
  ant: ['Tacos dorados de picadillo','Pan a la mantequilla','Sopes','Nachos','Tostada de frijol'],
  post: ['Chilindrinas','Gelatina'],
  beb: ['Agua de limón','Agua de pepino','Agua de jamaica','Agua de plátano','Agua de café','Agua de sandía','Agua de melón','Jugo verde'],
  extra: ['Totopos','Pepino para tacos','Aderezo y crotones','Cilantro y cebolla'],
  dpf: ['Huevo con jamón','Huevo con espinacas','Huevo con chorizo','Huevo con tortilla','Huevo con tocino','Huevo con salchichón','Burritos de papas en chile rojo','Burritos de rajas con queso','Molletes','Chicharrón en salsa roja','Winnie a la mexicana'],
  desp: ['Menudo','Pozole rojo','Pozole verde','Burritos de chicharrón','Hotcakes'],
  dg: ['Frijoles refritos','Burritos de frijoles con queso','Rajas con queso','Papas a la mexicana','Acompañante de pozole'],
  cafe: ['Café']
};
const VEG = new Set(['Arroz rojo','Arroz amarillo','Spaghetti verde','Puré de papa','Papas fritas','Frijoles refritos','Pan a la mantequilla','Tostada de frijol','Chilindrinas','Gelatina','Huevo con espinacas','Huevo con tortilla','Burritos de rajas con queso','Molletes','Hotcakes','Burritos de frijoles con queso','Rajas con queso','Papas a la mexicana']);
const ROWS = {
  comida: [['sopa','Sopa','sopa'],['pf','Plato fuerte','pf'],['g1','Guarnición 1','g'],['g2','Guarnición 2','g'],['ant','Complemento / antojito','ant'],['post','Postre','post'],['beb','Agua fresca','beb'],['extra','Extra del día','extra']],
  desayuno: [['pf1','Plato fuerte 1','dpf'],['pf2','Plato fuerte 2','dpf'],['esp','Platillo especial','desp'],['g1','Guarnición 1','dg'],['g2','Guarnición 2','dg'],['beb','Bebida','cafe']]
};
const FIXED = { comida: 'Todos los días: salsa verde, salsa roja, tortillas y limones.', desayuno: 'Todos los días: salsa verde, salsa roja y tortillas.' };
// Contract scope per demo client: which services, which days (0 = lunes)
const CLIENTS = {
  a: { name: 'Planta demo Chihuahua', plant: '3 turnos · 3,750 servicios/día', svcs: [
    { id: 'desayuno', label: 'Desayuno / merienda', base: 'desayuno', days: [0,1,2,3,4,5,6], shift: 0, hours: 'Turno 1 · 05:30–08:00' },
    { id: 'comida', label: 'Comida', base: 'comida', days: [0,1,2,3,4,5,6], shift: 0, hours: 'Turnos 1 y 2 · 11:30–15:00' },
    { id: 'cena', label: 'Cena', base: 'comida', days: [0,1,2,3,4,5], shift: 3, hours: 'Turnos 2 y 3 · 19:30–23:30' } ],
    bars: [ { t: 'Barra de ensaladas', d: 'Lunes a viernes, con la comida', items: ['Lechuga y verduras','4 opciones de proteína','5 toppings','6 aderezos','Crotones y tostadas'] },
            { t: 'Barra de café', d: 'Todos los días, 24 horas', items: ['2 tipos de café','4 tipos de té','Azúcar, sustituto y crema'] } ] },
  b: { name: 'Planta demo Juárez', plant: '1 turno · 1,000 servicios/día', svcs: [
    { id: 'comida', label: 'Comida', base: 'comida', days: [0,1,2,3,4], shift: 0, hours: 'Turno 1 · 12:00–14:30' } ],
    bars: [ { t: 'Barra de café', d: 'Lunes a viernes, 06:00–16:00', items: ['2 tipos de café','4 tipos de té'] } ] }
};
// Months: January opens for choices (closes Dec 20); December was approved last month
const MONTHS = [ { y: 2027, m: 0, closes: '20 de diciembre de 2026' }, { y: 2026, m: 11, closes: '20 de noviembre de 2026', locked: true } ];

const KEY = 'ave-menu-demo-v1';
let S = load();
function load() { try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && j.v === 1) return j; } catch (e) {} return fresh(); }
function fresh() { return { v: 1, in: true, client: 'a', view: 'cliente', mi: 0, svc: null, wk: 0, plans: {} }; }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function weeksOf(M) {
  const first = new Date(M.y, M.m, 1), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const out = []; const d = new Date(start);
  while (true) { const w = []; for (let i = 0; i < 7; i++) { w.push(new Date(d)); d.setDate(d.getDate() + 1); } out.push(w); if (d.getMonth() !== M.m || d > new Date(M.y, M.m + 1, 0)) break; }
  return out;
}
const pkey = () => `${S.client}:${MONTHS[S.mi].y}-${MONTHS[S.mi].m}`;
function plan() {
  const k = pkey();
  if (!S.plans[k]) S.plans[k] = { status: MONTHS[S.mi].locked ? 'ok' : 'draft', ch: {}, dec: {}, sentAt: null };
  return S.plans[k];
}
// The pre-filled dish for a cell: the base menu rotates two days each week so the month doesn't repeat
function baseDish(svc, comp, date, wi) {
  const dow = (date.getDay() + 6) % 7, src = (dow + 2 * wi + svc.shift) % 7;
  return BASE[svc.base][comp][src];
}
const cellKey = (svcId, comp, date) => `${svcId}|${comp}|${ymd(date)}`;
function dishAt(svc, comp, date, wi) { const p = plan(), k = cellKey(svc.id, comp, date); return p.ch[k] && p.dec[k] !== 'rej' ? p.ch[k] : baseDish(svc, comp, date, wi); }

function render() {
  const app = document.getElementById('app');
  const C = CLIENTS[S.client];
  if (!S.svc || !C.svcs.some(s => s.id === S.svc) && S.svc !== 'barras') S.svc = C.svcs[0].id;
  const top = `<div class="top pad"><img src="${LOGO}" alt="Grupo AVE"><span class="portal">Portal de clientes</span><span class="sp"></span>
    ${S.in ? `<select id="cli" aria-label="Cliente">${Object.entries(CLIENTS).map(([k, c]) => `<option value="${k}"${k === S.client ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <span class="who">RH · Demo</span><button id="out" class="btn outb">Salir</button>` : ''}</div>
    <div class="demo pad">Demostración: los clientes, el alcance y los cambios son de ejemplo. Los platillos son opciones reales del menú de Grupo AVE. <button id="rst" class="rstb">Reiniciar demo</button></div>`;
  if (!S.in) { app.innerHTML = top + loginHTML(); wire(); return; }
  const M = MONTHS[S.mi], p = plan(), W = weeksOf(M), nch = Object.keys(p.ch).length;
  const served = C.svcs.reduce((a, s) => a + W.flat().filter(d => d.getMonth() === M.m && s.days.includes((d.getDay() + 6) % 7)).length, 0);
  const pending = Object.keys(p.ch).filter(k => !p.dec[k]).length;
  const st = p.status === 'ok' ? '<span class="pill ok">Aprobado</span>' : p.status === 'sent' ? '<span class="pill sent">En revisión por Grupo AVE</span>' : '<span class="pill draft">Borrador · editable</span>';
  const head = `<div class="head pad"><div>
      <div class="months">${MONTHS.map((x, i) => `<button data-mi="${i}" aria-pressed="${i === S.mi}">${MES[x.m][0].toUpperCase() + MES[x.m].slice(1)} ${x.y}</button>`).join('')}</div>
      <h1>Menú de ${MES[M.m]} ${M.y}</h1>
      <div class="sub">${esc(C.name)} · ${esc(C.plant)} &nbsp;${st}</div>
      <div class="sub">${M.locked ? 'Este mes ya está cerrado y aprobado; se sirve tal como aparece.' : p.status === 'ok' ? `Menú aprobado. Todavía puede pedir cambios hasta el <b>${M.closes}</b>.` : `Prellenado con el alcance de su contrato. Puede cambiar platillos hasta el <b>${M.closes}</b>.`}</div></div>
    <div class="figs"><div><b>${served.toLocaleString('es-MX')}</b><span>días-servicio programados</span></div><div><b>${C.svcs.length}</b><span>servicios</span></div><div><b>${nch}</b><span>cambios pedidos</span></div><div><b>${pending}</b><span>por aprobar</span></div></div></div>`;
  app.innerHTML = top + head + clientHTML(C, M, p, W) + sendHTML(p, M, nch);
  wire();
}

function loginHTML() {
  return `<div class="login pad"><form class="box" id="lg"><h1 class="h36">Portal de clientes</h1>
    <div class="mut">Programe cada mes los menús de su comedor, dentro del alcance de su contrato.</div>
    <label for="lgc">Cliente</label><select id="lgc">${Object.entries(CLIENTS).map(([k, c]) => `<option value="${k}">${esc(c.name)} (demo)</option>`).join('')}</select>
    <label for="lgu">Usuario</label><input id="lgu" value="rh.demo" autocomplete="off">
    <label for="lgp">Contraseña</label><input id="lgp" type="password" value="demo1234" autocomplete="off">
    <button class="btn pri" type="submit">Entrar a la demo</button>
    <div class="fine">Demostración: cualquier usuario y contraseña funcionan.</div></form></div>`;
}

function scopeHTML(C) {
  return `<aside class="scope"><h2>Alcance del contrato</h2><div class="note">Lo define su contrato con Grupo AVE. Para cambiarlo, hable con su ejecutivo de cuenta.</div>
    ${C.svcs.map(s => `<div class="svc"><span class="d">${s.days.length === 7 ? 'L a D' : s.days.length === 6 ? 'L a S' : 'L a V'}</span><b>${esc(s.label)}</b><div class="fine">${esc(s.hours)}</div>
      <ul>${ROWS[s.base].map(r => `<li>${esc(r[1])}</li>`).join('')}<li>${esc(FIXED[s.base].replace('Todos los días: ', ''))}</li></ul></div>`).join('')}
    ${C.bars.map(b => `<div class="svc"><b>${esc(b.t)}</b><div class="fine">${esc(b.d)}</div></div>`).join('')}</aside>`;
}

function clientHTML(C, M, p, W) {
  const tabs = `<div class="tabs">${C.svcs.map(s => { const n = Object.keys(p.ch).filter(k => k.startsWith(s.id + '|')).length; return `<button class="tab" data-svc="${s.id}" aria-pressed="${S.svc === s.id}">${esc(s.label)}${n ? `<small>${n}</small>` : ''}</button>`; }).join('')}<button class="tab" data-svc="barras" aria-pressed="${S.svc === 'barras'}">Barras</button></div>`;
  if (S.svc === 'barras') return `<div class="main pad">${scopeHTML(C)}<section>${tabs}<p class="mut">Las barras se surten igual todo el mes según el contrato; no requieren selección.</p>
    <div class="bars">${C.bars.map(b => `<div class="bar"><h3>${esc(b.t)}</h3><p>${esc(b.d)}</p><ul>${b.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div></section></div>`;
  const svc = C.svcs.find(s => s.id === S.svc);
  S.wk = Math.min(S.wk, W.length - 1);
  const wk = W[S.wk], lock = p.status !== 'draft';
  const weeks = `<div class="weeks">${W.map((w, i) => { const n = Object.keys(p.ch).filter(k => k.startsWith(svc.id + '|') && w.some(d => k.endsWith('|' + ymd(d)))).length; return `<button data-wk="${i}" aria-pressed="${i === S.wk}">Semana ${i + 1} · ${w[0].getDate()} ${MES[w[0].getMonth()].slice(0, 3)}–${w[6].getDate()} ${MES[w[6].getMonth()].slice(0, 3)}${n ? `<i>${n}</i>` : ''}</button>`; }).join('')}</div>`;
  const cols = wk.map(d => ({ d, out: d.getMonth() !== M.m, served: svc.days.includes((d.getDay() + 6) % 7) }));
  const body = ROWS[svc.base].map(([comp, label, pool]) => `<tr><th class="row">${esc(label)}</th>${cols.map(c => {
    if (c.out) return '<td class="out"></td>';
    if (!c.served) return '<td><div class="none">Sin servicio</div></td>';
    const base = baseDish(svc, comp, c.d, S.wk);
    if (!base) return '<td><div class="none">—</div></td>';
    const k = cellKey(svc.id, comp, c.d), ch = p.ch[k], rej = ch && p.dec[k] === 'rej', cur = ch && !rej ? ch : base;
    return `<td><button class="dish${ch ? (rej ? ' ch rej' : ' ch') : ''}" data-cell="${esc(k)}" data-pool="${pool}" data-base="${esc(base)}" data-label="${esc(label)}"${lock ? ' disabled' : ''}>${esc(cur)}${ch ? `<span class="was">${esc(rej ? ch : base)}</span>` : ''}${VEG.has(cur) || ch ? `<span class="ft"><span class="veg">${VEG.has(cur) ? 'Sin carne' : ''}</span>${ch ? `<b>${rej ? 'Rechazado' : 'Cambio'}</b>` : ''}</span>` : ''}</button></td>`;
  }).join('')}</tr>`).join('');
  return `<div class="main pad">${scopeHTML(C)}<section>${tabs}${weeks}
    <div class="swipe">Deslice la tabla para ver toda la semana.</div><div class="gridwrap"><table class="g"><thead><tr><th class="thc">${esc(svc.label)}</th>${cols.map(c => `<th class="${c.out ? 'out' : ''}">${DAYS[(c.d.getDay() + 6) % 7]}<small>${c.d.getDate()} de ${MES[c.d.getMonth()]}</small></th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>
    <div class="fixed">${esc(FIXED[svc.base])} ${lock ? '' : 'Toque un platillo para cambiarlo por otra opción de la misma categoría.'}</div></section></div>`;
}

function sendHTML(p, M, nch) {
  if (M.locked) return '';
  if (false) {
    if (p.status !== 'sent') return '';
    const left = Object.keys(p.ch).filter(k => !p.dec[k]).length;
    return `<div class="send pad"><div class="msg">${left ? `${left} cambio${left === 1 ? '' : 's'} sin revisar` : 'Todos los cambios revisados.'}</div><button class="btn" id="okAll"${left ? '' : ' disabled'}>Aprobar todos</button><button class="btn okb" id="close"${left ? ' disabled' : ''}>Aprobar menú del mes</button></div>`;
  }
  if (p.status === 'draft') return `<div class="send pad"><div class="msg">${nch ? `<b>${nch} cambio${nch === 1 ? '' : 's'}</b> sobre el menú prellenado.` : 'Sin cambios: se servirá el menú prellenado.'} Fecha límite: ${M.closes}.</div>${nch ? '<button class="btn" id="reset">Quitar cambios</button>' : ''}<button class="btn pri" id="sendBtn">Enviar a Grupo AVE</button></div>`;
  if (p.status === 'sent') return `<div class="send pad"><div class="msg">Enviado. Grupo AVE revisa los cambios y le confirma por este portal.</div><button class="btn" id="reopen">Editar de nuevo</button></div>`;
  const rej = Object.values(p.dec).filter(x => x === 'rej').length;
  return `<div class="send pad"><div class="msg"><b>Menú aprobado.</b>${rej ? ` ${rej} cambio${rej === 1 ? '' : 's'} no se aceptaron y quedó el platillo original (marcados en rojo).` : ''}</div><button class="btn" id="reopen">Pedir más cambios</button></div>`;
}

function picker(btn) {
  const k = btn.dataset.cell, pool = POOL[btn.dataset.pool], base = btn.dataset.base, p = plan();
  const cur = p.ch[k] || base, [sid, comp, day] = k.split('|'), d = new Date(day + 'T12:00');
  const C = CLIENTS[S.client], svc = C.svcs.find(s => s.id === sid), W = weeksOf(MONTHS[S.mi]);
  const week = W.find(w => w.some(x => ymd(x) === day)), wi = W.indexOf(week);
  const usedThisWeek = n => week.filter(x => ymd(x) !== day && svc.days.includes((x.getDay() + 6) % 7) && x.getMonth() === MONTHS[S.mi].m).some(x => dishAt(svc, comp, x, wi) === n);
  const el = document.createElement('div'); el.className = 'dr';
  el.innerHTML = `<div class="p" role="dialog" aria-modal="true" aria-label="Cambiar platillo"><button class="btn xbtn" data-x>Cerrar</button>
    <div class="ctx">${esc(svc.label)} · ${DAYS[(d.getDay() + 6) % 7]} ${d.getDate()} de ${MES[d.getMonth()]}</div><h2>${esc(btn.dataset.label)}</h2>
    <div class="rule">Solo puede elegir opciones de la misma categoría, así el alcance y el costo del contrato no cambian.</div>
    ${pool.map(n => `<button class="opt${n === cur ? ' cur' : ''}" data-pick="${esc(n)}"><span>${esc(n)}${VEG.has(n) ? ' <small class="vg">Sin carne</small>' : ''}</span><small>${n === base ? 'Propuesto por AVE' : usedThisWeek(n) ? 'Ya está esta semana' : ''}</small></button>`).join('')}
    <div class="warnl" id="rep" hidden></div></div>`;
  document.body.appendChild(el);
  const close = () => { el.remove(); btn.focus(); };
  el.addEventListener('click', e => {
    if (e.target === el || e.target.closest('[data-x]')) return close();
    const o = e.target.closest('[data-pick]'); if (!o) return;
    const n = o.dataset.pick;
    if (n === base) { delete p.ch[k]; } else p.ch[k] = n;
    delete p.dec[k]; save(); close(); render();
    if (n !== base && usedThisWeek(n)) toast(`${n} ya se sirve otro día de esta semana.`);
  });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  el.querySelector('.opt.cur, .opt').focus();
}

function toast(t) { const n = document.createElement('div'); n.className = 'warnl toast'; n.textContent = t; document.body.appendChild(n); setTimeout(() => n.remove(), 3500); }

function wire() {
  const $ = s => document.querySelector(s), on = (s, f) => { const x = $(s); if (x) x.addEventListener('click', f); };
  const lg = $('#lg'); if (lg) lg.addEventListener('submit', e => { e.preventDefault(); S.in = true; S.client = $('#lgc').value; S.svc = null; save(); render(); });
  const cli = $('#cli'); if (cli) cli.addEventListener('change', () => { S.client = cli.value; S.svc = null; S.wk = 0; save(); render(); });
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { S.view = b.dataset.view; save(); render(); }));
  document.querySelectorAll('[data-mi]').forEach(b => b.addEventListener('click', () => { S.mi = +b.dataset.mi; S.wk = 0; save(); render(); }));
  document.querySelectorAll('[data-svc]').forEach(b => b.addEventListener('click', () => { S.svc = b.dataset.svc; save(); render(); }));
  document.querySelectorAll('[data-wk]').forEach(b => b.addEventListener('click', () => { S.wk = +b.dataset.wk; save(); render(); }));
  document.querySelectorAll('[data-cell]').forEach(b => b.addEventListener('click', () => picker(b)));
  const p = S.in ? plan() : null;
  on('#rst', () => { S = fresh(); S.seeded = false; save(); location.reload(); });
  on('#out', () => { S.in = false; save(); render(); });
  on('#reset', e => { const b = e.currentTarget; if (b.dataset.arm) { p.ch = {}; p.dec = {}; save(); render(); } else { b.dataset.arm = 1; b.textContent = 'Confirmar: quitar todos'; } });
  on('#sendBtn', () => {
    p.status = 'sent'; p.sentAt = new Date().toISOString(); if (!Object.keys(p.ch).length) p.status = 'ok'; save(); render();
    if (p.status === 'ok') return toast('Enviado sin cambios: menú aprobado.');
    toast('Enviado a Grupo AVE. En la demo, la revisión llega en unos segundos.');
    const key = pkey();
    setTimeout(() => { const q = S.plans[key]; if (!q || q.status !== 'sent') return; for (const k of Object.keys(q.ch)) q.dec[k] = 'ok'; q.status = 'ok'; save(); render(); toast('Grupo AVE aprobó su menú.'); }, 6000);
  });
  on('#reopen', () => { p.status = 'draft'; p.dec = {}; save(); render(); });
  document.querySelectorAll('[data-ok]').forEach(b => b.addEventListener('click', () => { p.dec[b.dataset.ok] = 'ok'; save(); render(); }));
  document.querySelectorAll('[data-rej]').forEach(b => b.addEventListener('click', () => { p.dec[b.dataset.rej] = 'rej'; save(); render(); }));
  document.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', () => { delete p.dec[b.dataset.undo]; save(); render(); }));
  on('#okAll', () => { Object.keys(p.ch).forEach(k => { if (!p.dec[k]) p.dec[k] = 'ok'; }); save(); render(); });
  on('#close', () => { p.status = 'ok'; save(); render(); toast('Menú aprobado. El cliente ya lo ve como aprobado.'); });
}

// sample state: a few changes already requested in January, so the demo opens mid-use
if (!S.seeded) {
  S.seeded = true;
  const p = (S.plans['a:2027-0'] = { status: 'draft', ch: {}, dec: {}, sentAt: null });
  p.ch['comida|pf|2027-01-06'] = 'Pollo teriyaki';
  p.ch['comida|beb|2027-01-08'] = 'Jugo verde';
  p.ch['desayuno|pf1|2027-01-05'] = 'Huevo con salchichón';
  p.ch['comida|ant|2027-01-04'] = 'Tostada de frijol';
  S.wk = 1; save();
}
render();
}
