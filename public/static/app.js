(function () {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOC = 'es-MX';
let employees = [], loaded = false, filter = 'all', openId = null, isNew = false, plantSel = '';
try { plantSel = localStorage.getItem('ave-plant') || ''; } catch (e) {}
let win = 60; try { const v = localStorage.getItem('ave-win'); if (v) win = +v || 60; } catch (e) {}
$('#win').value = String(win);

/* ---------- servidor ---------- */
class ApiError extends Error {}
async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (body instanceof FormData) opt.body = body;
  else if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await (window.aveFetch || fetch)(url, opt); } catch (e) { throw new ApiError('Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.'); }
  if (r.status === 401) { location.href = '/login'; throw new ApiError('Tu sesión terminó. Vuelve a iniciar sesión.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error || 'Algo salió mal. Inténtalo de nuevo.');
  return j;
}
function put(emp) {
  const i = employees.findIndex(e => e.id === emp.id);
  if (i >= 0) employees[i] = emp; else employees.push(emp);
  render();
}
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

/* ---------- fechas ---------- */
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const parse = iso => { if (!iso) return null; const [y, m, d] = iso.split('-').map(Number); if (!y || !m || !d) return null; return new Date(y, m - 1, d); };
const daysUntil = d => Math.round((d - today()) / 864e5);
const fmt = iso => { const d = typeof iso === 'string' ? parse(iso) : iso; return d ? d.toLocaleDateString(LOC, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; };
const fmtShort = d => d.toLocaleDateString(LOC, { day: 'numeric', month: 'short' });
const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dias = n => `${n} día${n === 1 ? '' : 's'}`;
function nextBirthday(e) {
  if (!e.birthday) return null; const [y, m, d] = e.birthday.split('-').map(Number); if (!m || !d) return null;
  const t = today(); const mk = Y => new Date(Y, m - 1, (m === 2 && d === 29 && !isLeap(Y)) ? 28 : d);
  let c = mk(t.getFullYear()); if (c < t) c = mk(t.getFullYear() + 1);
  return { date: c, days: daysUntil(c), age: y ? c.getFullYear() - y : null };
}
function tStatus(t) {
  const d = parse(t.expires); if (!d) return { key: 'none', label: 'Sin fecha de vencimiento', days: Infinity };
  const n = daysUntil(d);
  if (n < 0) return { key: 'bad', label: `Venció hace ${dias(-n)}`, days: n };
  if (n === 0) return { key: 'warn', label: 'Vence hoy', days: 0 };
  if (n <= win) return { key: 'warn', label: `Vence en ${dias(n)}`, days: n };
  return { key: 'ok', label: `Vigente al ${fmt(t.expires)}`, days: n };
}
function eStatus(e) {
  const tr = e.trainings || []; if (!tr.length) return { key: 'none', label: 'Sin capacitaciones' };
  const st = tr.map(tStatus); const bad = st.filter(s => s.key === 'bad').length, warn = st.filter(s => s.key === 'warn').length;
  if (bad) return { key: 'bad', label: `${bad} vencida${bad === 1 ? '' : 's'}` + (warn ? `, ${warn} por vencer` : '') };
  if (warn) return { key: 'warn', label: `${warn} por vencer` };
  if (st.every(s => s.key === 'none')) return { key: 'none', label: `${tr.length} registrada${tr.length === 1 ? '' : 's'}` };
  return { key: 'ok', label: tr.length === 1 ? 'Vigente' : `Las ${tr.length} vigentes` };
}
const bdayLabel = b => b.days === 0 ? 'Hoy' : b.days === 1 ? 'Mañana' : `En ${dias(b.days)}`;

/* ---------- ayudas de interfaz ---------- */
let toastT; function toast(m) { if (!m) return; const el = $('#toast'); el.textContent = m; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, 3400); }
function armed(btn, label, fn) { // confirmación en dos pasos, sin ventanas emergentes
  btn.addEventListener('click', () => {
    if (btn.classList.contains('armed')) { btn.classList.remove('armed'); btn.textContent = btn.dataset.orig; fn(); return; }
    btn.dataset.orig = btn.dataset.orig || btn.textContent; btn.textContent = label; btn.classList.add('armed');
    setTimeout(() => { if (btn.classList.contains('armed')) { btn.classList.remove('armed'); btn.textContent = btn.dataset.orig; } }, 4000);
  });
}
const getEmp = id => employees.find(e => e.id === id);

/* ---------- pantalla ---------- */
function render() {
  const act = active(); const t = act.length; let expired = 0, expiring = 0; const tAlerts = [];
  act.forEach(e => (e.trainings || []).forEach(tr => {
    const s = tStatus(tr); if (s.key === 'bad') expired++; if (s.key === 'warn') expiring++;
    if (s.key === 'bad' || s.key === 'warn') tAlerts.push({ e, tr, s });
  }));
  const bdays = act.map(e => ({ e, b: nextBirthday(e) })).filter(x => x.b && x.b.days <= 30).sort((a, b) => a.b.days - b.b.days);
  const show = loaded || t;
  $('#sTotal').textContent = show ? t : '–'; $('#sExpired').textContent = show ? expired : '–';
  $('#sExpiring').textContent = show ? expiring : '–'; $('#sExpiringL').textContent = `Vencen en ${win} días`; $('#sBday').textContent = show ? bdays.length : '–';

  tAlerts.sort((a, b) => a.s.days - b.s.days);
  $('#trainAlerts').innerHTML = tAlerts.length ? tAlerts.map(a => `<button class="alert ${a.s.key}" data-open="${esc(a.e.id)}"><i></i>
    <span><span class="t">${esc(a.e.name)}</span><br><span class="s">${esc(a.tr.name)}</span></span>
    <span class="d">${a.s.key === 'bad' ? 'VENCIDA' : a.s.days === 0 ? 'HOY' : a.s.days + ' d'}<br><span class="muted">${fmt(a.tr.expires)}</span></span></button>`).join('')
    : `<div class="empty">${t ? `Nada vence en los próximos ${win} días.` : 'Aquí aparecerán los avisos cuando los empleados tengan capacitaciones con fecha de vencimiento.'}</div>`;

  $('#bdayAlerts').innerHTML = bdays.length ? bdays.map(x => `<button class="alert bday" data-open="${esc(x.e.id)}"><i></i>
    <span><span class="t">${esc(x.e.name)}</span><br><span class="s">${fmtShort(x.b.date)}${x.b.age ? ` · cumple ${x.b.age}` : ''}</span></span>
    <span class="d">${x.b.days === 0 ? 'HOY' : x.b.days + ' d'}</span></button>`).join('')
    : `<div class="empty">${t ? 'No hay cumpleaños en los próximos 30 días.' : 'Agrega la fecha de cumpleaños en el expediente para recibir avisos aquí.'}</div>`;

  renderPlants();
  renderRoster();
  if (openId && !isNew) renderFileLists();
}
function renderRoster() {
  const el = $('#roster');
  if (!employees.length) {
    el.innerHTML = loaded ? `<div class="empty"><strong>Todavía no hay empleados.</strong> Usa “Agregar empleado” para crear el primer expediente: datos, cumpleaños, capacitaciones con fecha de vencimiento y documentos como INE, CURP o NSS.</div>` : '<div class="state muted">Cargando expedientes…</div>';
    return;
  }
  const q = $('#q').value.trim().toLowerCase();
  let list = employees.filter(e => (plantSel === '__bajas' ? isBaja(e) : !isBaja(e) && (!plantSel || (e.site || '') === plantSel)) && (!q || [e.name, e.number, e.position, e.site, e.curp].some(v => (v || '').toLowerCase().includes(q))));
  if (filter === 'attn') list = list.filter(e => ['bad', 'warn'].includes(eStatus(e).key));
  if (filter === 'uni') list = list.filter(e => !uniDone(e));
  if (filter === 'vac') { el.innerHTML = vacListHTML(list); wireVacList(); return; }
  if (filter === 'bday') {
    // soonest birthday first; this week's highlighted at the top, then the rest of the year
    const withB = list.map(e => ({ e, b: nextBirthday(e) })).filter(x => x.b).sort((a, b) => a.b.days - b.b.days || (a.e.name || '').localeCompare(b.e.name || '', LOC));
    const noB = list.length - withB.length;
    if (!withB.length) { el.innerHTML = '<div class="empty">Nadie en esta vista tiene fecha de cumpleaños registrada.</div>'; return; }
    const week = withB.filter(x => x.b.days <= 7), month = withB.filter(x => x.b.days > 7 && x.b.days <= 30), later = withB.filter(x => x.b.days > 30);
    const sec = (title, arr, hot) => arr.length ? `<div class="group-head${hot ? ' hot' : ''}">${title}<span>${arr.length} empleado${arr.length === 1 ? '' : 's'}</span></div>` + arr.map(x => rowHTML(x.e, { hot, showSite: true })).join('') : '';
    el.innerHTML = `<div class="row head"><span>Empleado</span><span class="c-site">No.</span><span>Capacitaciones</span><span class="c-bday">Cumpleaños ↑</span><span class="c-uni">Uniforme</span><span class="c-docs">Docs</span></div>` +
      (week.length ? '' : '<div class="group-head hot">Esta semana<span>Nadie cumple años en los próximos 7 días</span></div>') +
      sec('Esta semana', week, true) + sec('Este mes', month, false) + sec('Más adelante', later, false) +
      (noB ? `<div class="empty small">${noB} empleado${noB === 1 ? '' : 's'} sin fecha de cumpleaños registrada.</div>` : '');
    return;
  }
  const rank = { bad: 0, warn: 1, none: 2, ok: 3 };
  const byNum = (a, b) => (parseInt(a.number, 10) || 1e9) - (parseInt(b.number, 10) || 1e9) || (a.name || '').localeCompare(b.name || '', LOC);
  list.sort((a, b) => filter === 'attn' ? (rank[eStatus(a).key] - rank[eStatus(b).key]) : byNum(a, b));
  if (!list.length) { el.innerHTML = `<div class="empty">${filter === 'attn' ? 'Nadie necesita atención por ahora.' : filter === 'uni' ? 'Todos tienen su uniforme completo entregado.' : 'Ningún empleado coincide con la búsqueda.'}</div>`; return; }
  const groups = new Map();
  for (const e of list) { const k = e.site || 'Sin planta'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  const order = [...groups.keys()].sort((a, b) => plantRank(a) - plantRank(b) || a.localeCompare(b, LOC));
  el.innerHTML = `<div class="row head"><span>Empleado</span><span class="c-site">No.</span><span>Capacitaciones</span><span class="c-bday">Cumpleaños</span><span class="c-uni">Uniforme</span><span class="c-docs">Docs</span></div>` +
    order.map(k => `<div class="group-head">${esc(k)}<span>${groups.get(k).length} empleado${groups.get(k).length === 1 ? '' : 's'}</span></div>` + groups.get(k).map(rowHTML).join('')).join('');
}
const PLANT_ORDER = ['Auto Kabel Juárez', 'Juárez', 'Monclova', 'Tijuana', 'Jabil Chihuahua', 'Wistron', 'Jabil Torres'];
const plantRank = p => { const i = PLANT_ORDER.indexOf(p); return i < 0 ? 99 : i; };
function renderPlants() {
  const counts = {}; employees.filter(e => !isBaja(e)).forEach(e => { const k = e.site || 'Sin planta'; counts[k] = (counts[k] || 0) + 1; });
  const nb = employees.filter(isBaja).length;
  const names = Object.keys(counts).sort((a, b) => plantRank(a) - plantRank(b) || a.localeCompare(b, LOC));
  if (plantSel && plantSel !== '__bajas' && !counts[plantSel]) plantSel = '';
  $('#plant').innerHTML = `<option value="">Todas las plantas (${employees.length - nb})</option>` + names.map(n => `<option value="${esc(n === 'Sin planta' ? '' : n)}"${n === plantSel ? ' selected' : ''}>${esc(n)} (${counts[n]})</option>`).join('')
    + (nb ? `<option value="__bajas"${plantSel === '__bajas' ? ' selected' : ''}>Bajas (${nb})</option>` : '');
  renderVacPlants(names, counts);
  $('#plantNames').innerHTML = [...new Set([...PLANT_ORDER, ...names.filter(n => n !== 'Sin planta')])].map(n => `<option value="${esc(n)}">`).join('');
}
/* Reporte de saldo de vacaciones: elegir plantas */
let vacPicked = null; // null = todas
function renderVacPlants(names, counts) {
  const box = $('#rVacList'); if (!box) return;
  if (vacPicked) vacPicked = new Set([...vacPicked].filter(n => names.includes(n)));
  box.innerHTML = names.map(n => `<label><input type="checkbox" data-vp="${esc(n)}"${!vacPicked || vacPicked.has(n) ? ' checked' : ''}> ${esc(n)} <span class="muted">(${counts[n]})</span></label>`).join('');
  syncVacReport();
}
function syncVacReport() {
  const boxes = [...document.querySelectorAll('#rVacList input[data-vp]')], on = boxes.filter(b => b.checked).map(b => b.dataset.vp);
  const all = on.length === boxes.length;
  vacPicked = all ? null : new Set(on);
  $('#rVacAll').checked = all; $('#rVacAll').indeterminate = !all && on.length > 0;
  $('#rVacSum').textContent = all ? 'Todas las plantas' : on.length ? (on.length <= 2 ? on.join(', ') : `${on.length} plantas`) : 'Ninguna planta';
  const a = $('#rVac'); a.classList.toggle('off', !on.length); a.setAttribute('aria-disabled', String(!on.length));
  a.href = '/reports/vacaciones.xlsx' + (all ? '' : '?' + on.map(n => 'planta=' + encodeURIComponent(n)).join('&'));
}
if ($('#rVacList')) {
  $('#rVacList').addEventListener('change', syncVacReport);
  $('#rVacAll').addEventListener('change', () => { const v = $('#rVacAll').checked; document.querySelectorAll('#rVacList input[data-vp]').forEach(b => { b.checked = v; }); syncVacReport(); });
  $('#rVac').addEventListener('click', ev => { if ($('#rVac').classList.contains('off')) { ev.preventDefault(); toast('Elige al menos una planta.', true); } });
}
function rowHTML(e, opt = {}) {
  {
      const s = eStatus(e), b = nextBirthday(e);
      return `<button class="row${opt.hot ? ' hot' : ''}" data-open="${esc(e.id)}">
      <span><span class="name">${esc(e.name)}</span><br><span class="sub">${esc([e.position || '—', opt.showSite ? e.site : ''].filter(Boolean).join(' · '))}</span></span>
      <span class="c-site sub mono">${esc(e.number || '—')}</span>
      <span><span class="chip ${s.key}">${esc(s.label)}</span></span>
      <span class="c-bday">${b ? (b.days <= 30 ? `<span class="chip bday">${fmtShort(b.date)} · ${bdayLabel(b)}</span>` : `<span class="mono muted">${fmtShort(b.date)}</span>`) : '<span class="muted">—</span>'}</span>
      <span class="c-uni">${uniChips(e)}</span>
      <span class="c-docs mono muted">${(e.docs || []).length}</span></button>`;
  }
}

/* ---------- expediente ---------- */
const P = ['name', 'number', 'position', 'site', 'curp', 'rfc', 'nss', 'contractType', 'address', 'status', 'bajaDate', 'birthday', 'hire', 'phone', 'emerg', 'notes'];
const isBaja = e => e.status === 'baja';
const active = () => employees.filter(e => !isBaja(e) && !/no es empleado/i.test(e.name));
function setLocked(v) { $('#uniCard').classList.toggle('locked', v); $('#vacCard').classList.toggle('locked', v); $('#trainCard').classList.toggle('locked', v); $('#docCard').classList.toggle('locked', v); }
/* ---------- uniforme ---------- */
const UNI = [['camisa', 'Camisa'], ['pantalon', 'Pantalón'], ['zapatos', 'Zapatos']];
const UNI_LABEL = { '': 'Pendiente', pedido: 'Pedido', entregado: 'Entregado' };
const uniOf = (e, k) => (e.uniform && e.uniform[k]) || {};
const uniDone = e => UNI.every(([k]) => uniOf(e, k).status === 'entregado');
// list buttons: first tap marks it ordered, then it toggles between ordered and given
const nextUni = s => (s === 'pedido' ? 'entregado' : 'pedido');
async function setUni(id, item, body) {
  try { put(await api('POST', `/api/employees/${id}/uniform`, { item, ...body })); if (openId === id) renderUni(); }
  catch (e) { toast(e.message, true); }
}
function uniChips(e) {
  return `<span class="unis">${UNI.map(([k, label]) => { const u = uniOf(e, k), st = u.status || ''; const d = st === 'entregado' ? u.given : st === 'pedido' ? u.ordered : ''; return `<span class="uchip ${st || 'none'}" data-uni="${esc(e.id)}" data-item="${k}" role="button" tabindex="0" title="${label}: ${UNI_LABEL[st]}${d ? ' el ' + fmt(d) : ''}${u.size ? ' · talla ' + esc(u.size) : ''}. Toca para cambiar entre pedido y entregado."><b>${label}</b><i>${st ? UNI_LABEL[st] : '—'}</i></span>`; }).join('')}</span>`;
}
function renderUni() {
  const e = getEmp(openId), box = $('#uniBox');
  if (!e) { box.innerHTML = ''; return; }
  box.innerHTML = UNI.map(([k, label]) => {
    const u = uniOf(e, k), st = u.status || '';
    return `<div class="uitem ${st || 'none'}">
      <div class="uhead"><b>${label}</b><span class="ust">${UNI_LABEL[st]}</span></div>
      <div class="useg" role="group" aria-label="${label}">${['', 'pedido', 'entregado'].map(s => `<button type="button" data-useg="${k}" data-st="${s}" aria-pressed="${s === st}">${UNI_LABEL[s]}</button>`).join('')}</div>
      <label class="usize">Pedido <input type="date" data-udate="${k}" data-field="ordered" value="${esc(u.ordered || '')}"></label>
      <label class="usize">Entregado <input type="date" data-udate="${k}" data-field="given" value="${esc(u.given || '')}"></label>
      <label class="usize">Talla <input data-usize="${k}" value="${esc(u.size || '')}" maxlength="12" placeholder="${k === 'zapatos' ? '26.5' : 'M'}"></label>
      <div class="uwhen">${u.by && st ? 'Último cambio: ' + esc(u.by) : ''}</div>
    </div>`;
  }).join('');
}
document.addEventListener('click', ev => {
  const seg = ev.target.closest('[data-useg]');
  if (seg) { setUni(openId, seg.dataset.useg, { status: seg.dataset.st }); return; }
});
document.addEventListener('change', ev => {
  const sz = ev.target.closest('[data-usize]');
  if (sz) setUni(openId, sz.dataset.usize, { size: sz.value.trim() });
  const dt = ev.target.closest('[data-udate]');
  if (dt) setUni(openId, dt.dataset.udate, { [dt.dataset.field]: dt.value });
});
function openFile(id) {
  const e = id ? getEmp(id) : null; isNew = !e;
  openId = e ? e.id : newId(); vacEdit = null;
  P.forEach(k => $('#p_' + k).value = e ? (e[k] || (k === 'status' ? 'activo' : '')) : '');
  if (!e && plantSel && plantSel !== '__bajas') $('#p_site').value = plantSel;
  if (!e) $('#p_status').value = 'activo';
  const ex = e && e.extra ? Object.entries(e.extra) : [];
  $('#extraBox').hidden = !ex.length;
  $('#extraList').innerHTML = ex.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('#dName').textContent = e ? e.name : 'Nuevo empleado';
  $('#dSub').textContent = e ? [e.position, e.site].filter(Boolean).join(' · ') : 'Guarda los datos para poder agregar capacitaciones y documentos.';
  $('#delEmp').hidden = !e;
  setLocked(isNew);
  $('#trainForm').reset(); $('#docForm').reset();
  renderFileLists();
  renderUni();
  renderVac();
  const d = $('#dlg'); if (!d.open) d.showModal();
  if (isNew) setTimeout(() => $('#p_name').focus(), 30);
}
function payload(emp, overrides) {
  const b = {}; P.forEach(k => b[k] = emp[k] || ''); b.trainings = emp.trainings || [];
  return Object.assign(b, overrides || {});
}
function renderFileLists() {
  const e = getEmp(openId); const tr = (e && e.trainings) || [], docs = (e && e.docs) || [];
  $('#trainList').innerHTML = tr.length ? tr.slice().sort((a, b) => tStatus(a).days - tStatus(b).days).map(t => {
    const s = tStatus(t); return `<div class="item">
      <span><span class="t">${esc(t.name)}</span><br><span class="s mono">${t.done ? 'Realizada el ' + fmt(t.done) : 'Sin fecha de realización'}</span></span>
      <span class="chip ${s.key}">${esc(s.label)}</span>
      <button class="btn sm danger" data-deltrain="${esc(t.id)}">Quitar</button></div>`;
  }).join('') : `<div class="empty">Sin capacitaciones registradas. Agrega cada curso con su fecha de vencimiento para recibir avisos antes de que venza.</div>`;
  $('#docList').innerHTML = docs.length ? docs.slice().sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || '')).map(d => `<div class="item">
      <span><span class="t">${esc(d.type)}</span><br><span class="s">${esc(d.fileName)} · <span class="mono">${(d.size / 1048576).toFixed(d.size < 1048576 ? 2 : 1)} MB · ${fmt((d.uploadedAt || '').slice(0, 10))}</span></span></span>
      <a href="/files/${esc(d.id)}" target="_blank" rel="noopener">${/pdf|image\/(png|jpeg|webp)/.test(d.mime || '') ? 'Abrir' : 'Descargar'}</a>
      <button class="btn sm danger" data-deldoc="${esc(d.id)}">Eliminar</button></div>`).join('')
    : `<div class="empty">Todavía no hay documentos. Sube escaneos o fotos de INE, CURP, NSS, contratos y constancias.</div>`;
  $('#trainList').querySelectorAll('[data-deltrain]').forEach(b => armed(b, 'Confirmar', async () => {
    const emp = getEmp(openId); if (!emp) return;
    try { put(await api('PUT', '/api/employees/' + openId, payload(emp, { trainings: emp.trainings.filter(t => t.id !== b.dataset.deltrain) }))); toast('Capacitación eliminada'); }
    catch (err) { toast(err.message); }
  }));
  $('#docList').querySelectorAll('[data-deldoc]').forEach(b => armed(b, 'Confirmar', async () => {
    try { put(await api('DELETE', `/api/employees/${openId}/docs/${b.dataset.deldoc}`)); toast('Documento eliminado'); }
    catch (err) { toast(err.message); }
  }));
}

$('#profile').addEventListener('submit', async ev => {
  ev.preventDefault(); const name = $('#p_name').value.trim();
  if (!name) { toast('Escribe el nombre completo del empleado.'); $('#p_name').focus(); return; }
  const prev = getEmp(openId) || { trainings: [] };
  const body = { trainings: prev.trainings || [] }; P.forEach(k => body[k] = $('#p_' + k).value.trim());
  const btn = $('#saveProfile'); btn.disabled = true;
  try {
    const emp = await api('PUT', '/api/employees/' + openId, body); put(emp);
    toast(isNew ? 'Empleado agregado' : 'Datos guardados');
    if (isNew) { isNew = false; setLocked(false); $('#delEmp').hidden = false; renderFileLists(); }
    $('#dName').textContent = emp.name; $('#dSub').textContent = [emp.position, emp.site].filter(Boolean).join(' · ');
  } catch (err) { toast(err.message); } finally { btn.disabled = false; }
});
armed($('#delEmp'), 'Confirmar: borrar expediente y documentos', async () => {
  try { await api('DELETE', '/api/employees/' + openId); employees = employees.filter(e => e.id !== openId); $('#dlg').close(); render(); toast('Empleado eliminado'); }
  catch (err) { toast(err.message); }
});
$('#trainForm').addEventListener('submit', async ev => {
  ev.preventDefault(); const name = $('#t_name').value.trim(), done = $('#t_done').value, exp = $('#t_exp').value;
  if (!name) { toast('Escribe el nombre de la capacitación.'); return; }
  if (!exp) { toast('Pon la fecha de vencimiento para recibir el aviso antes de que venza.'); return; }
  if (done && exp < done) { toast('La fecha de vencimiento es anterior a la de realización.'); return; }
  const emp = getEmp(openId); if (!emp) return; const list = (emp.trainings || []).slice();
  const i = list.findIndex(t => (t.name || '').toLowerCase() === name.toLowerCase());
  const rec = { id: i >= 0 ? list[i].id : newId().slice(0, 12), name, done, expires: exp };
  if (i >= 0) list[i] = rec; else list.push(rec);
  try { put(await api('PUT', '/api/employees/' + openId, payload(emp, { trainings: list }))); $('#trainForm').reset(); toast(i >= 0 ? 'Capacitación renovada' : 'Capacitación agregada'); }
  catch (err) { toast(err.message); }
});
$('#docForm').addEventListener('submit', async ev => {
  ev.preventDefault(); const f = $('#u_file').files[0]; if (!f) { toast('Elige un archivo para subir.'); return; }
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  if (!['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext)) { toast('Sube un PDF o una foto (JPG, PNG). Los archivos de Word guárdalos primero como PDF.'); return; }
  if (f.size > 20 * 1048576) { toast('El archivo pesa más de 20 MB. Escanéalo con menor resolución e inténtalo de nuevo.'); return; }
  const fd = new FormData(); fd.append('type', $('#u_type').value); fd.append('file', f);
  const btn = $('#upBtn'); btn.disabled = true; btn.textContent = 'Subiendo…';
  try { put(await api('POST', `/api/employees/${openId}/docs`, fd)); $('#docForm').reset(); toast('Documento subido'); }
  catch (err) { toast(err.message); }
  finally { btn.disabled = false; btn.textContent = 'Subir'; }
});

/* ---------- vacaciones (LFT art. 76) ---------- */
const isoToday = () => { const t = today(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const vacOf = e => VAC.summary(e, isoToday());
const num1 = n => (Math.round((n || 0) * 10) / 10).toLocaleString(LOC);
const antig = s => !s.hire ? '—' : s.years ? `${s.years} año${s.years === 1 ? '' : 's'}${s.months ? ` ${s.months} m` : ''}` : `${s.months} mes${s.months === 1 ? '' : 'es'}`;
let kdxFile = null, kdxPlan = null;
function vacListHTML(list) {
  const rows = list.map(e => ({ e, s: vacOf(e) })).sort((a, b) => (b.s.balance ?? -1e9) - (a.s.balance ?? -1e9) || (a.e.name || '').localeCompare(b.e.name || '', LOC));
  const noHire = rows.filter(r => !r.s.hire).length, withK = rows.filter(r => r.s.opening).length;
  const owed = rows.reduce((a, r) => a + Math.max(0, r.s.balance || 0), 0), lost = rows.reduce((a, r) => a + (r.s.expired || 0), 0);
  return `<div class="vhead"><span class="muted small">${rows.length} empleados · ${num1(owed)} días de vacaciones vigentes por tomar${lost ? ` · ${num1(lost)} vencidos` : ''}${withK ? ` · ${withK} con saldo inicial del Kárdex` : ''}${noHire ? ` · <b>${noHire} sin fecha de ingreso</b> (no se puede calcular)` : ''}</span>
    <label class="btn sm filebtn">Cargar Kárdex o reporte de vacaciones pendientes (CONTPAQi)<input type="file" id="kdxFile" accept=".xlsx,.xls"></label></div>
    <div id="vacPend"></div>
    <div id="kdxBox">${kdxPlan ? kdxHTML(kdxPlan) : ''}</div>
    <table class="vtable"><thead><tr><th>Empleado</th><th>No.</th><th>Ingreso</th><th>Antigüedad</th><th class="n">Días por ley (este año)</th><th class="n">Saldo</th><th class="n">Vencidos</th><th>Próximo vencimiento</th><th>Próximo aniversario</th></tr></thead><tbody>${rows.map(({ e, s }) => `<tr class="go" data-open="${esc(e.id)}">
      <td>${esc(e.name)}<br><span class="sub">${esc(e.site || '')}</span></td><td class="mono">${esc(e.number || '—')}</td><td class="mono">${s.hire ? fmt(s.hire) : '<span class="chip warn">Falta</span>'}</td><td>${antig(s)}</td>
      <td class="n">${s.hire ? s.thisYearDays : ''}</td><td class="n ${s.balance > 0 ? 'pos' : s.balance < 0 ? 'neg' : ''}">${s.balance == null ? '—' : num1(s.balance)}</td>
      <td class="n">${s.expired ? num1(s.expired) : ''}</td><td class="mono">${s.nextExpiry ? `${fmt(s.nextExpiry.date)} (${num1(s.nextExpiry.days)})` : ''}</td><td class="mono">${s.nextAnniversary ? `${fmt(s.nextAnniversary)} (+${s.nextDays})` : ''}</td></tr>`).join('')}</tbody></table>
    <div class="note small">Ley Federal del Trabajo art. 76 (reforma vigente desde 2023): 12 días al cumplir 1 año, 14, 16, 18, 20 al cumplir 5, y desde el sexto año +2 días por cada 5 años (22 de 6 a 10 años, 24 de 11 a 15…). Los días no se acumulan sin límite: deben darse dentro de los 6 meses después del aniversario (art. 81) y el derecho prescribe un año después (art. 516), así que cada periodo vence a los 18 meses de su aniversario. Los días tomados se descuentan del periodo más antiguo vigente. Si hay Kárdex de CONTPAQi, su saldo se respeta tal cual a su fecha y la ley aplica desde ahí. Prima vacacional de al menos 25% (art. 80). Saldo negativo: días adelantados.</div>`;
}
function kdxHTML(r) {
  const un = r.rows.filter(x => !x.match), hd = r.rows.filter(x => x.hireDiff), dup = r.rows.filter(x => x.dup), fill = r.rows.filter(x => x.fillHire);
  const what = r.kind === 'pendientes' ? 'reporte de vacaciones pendientes' : 'Kárdex';
  return `<div class="vmsg${un.length ? ' warn' : ''}"><b>${r.applied ? 'Cargado' : 'Revisión del ' + what} al ${fmt(r.asOf)}${r.company ? ' · ' + esc(r.company) : ''}:</b> ${r.matched} de ${r.total} empleados encontrados en Expedientes.
    ${r.applied ? 'Primero manda el Kárdex: su saldo a esa fecha se respeta tal cual. De ahí en adelante aplica la ley: ese saldo se debe dar dentro de 6 meses y vence a los 18 meses, cada aniversario nuevo suma su periodo y se restan los días tomados.' : 'Nada se ha guardado todavía.'}
    ${r.kind === 'pendientes' && !r.applied ? ' Este reporte calcula los pendientes como si la persona saliera ese día (incluye la parte proporcional del año en curso); aquí se guarda el saldo sin esa parte, porque los días del año en curso se suman solos en su aniversario.' : ''}
    ${fill.length ? ` A ${fill.length} se les pondrá la fecha de ingreso que trae el Kárdex.` : ''}
    ${r.rows.some(x => x.twins && x.twins.length) ? ` ${r.rows.filter(x => x.twins && x.twins.length).length} están repetidos en Expedientes; se actualizan todos sus registros.` : ''}${r.rows.some(x => x.match && x.match.baja) ? ` ${r.rows.filter(x => x.match && x.match.baja).length} ya están dados de baja.` : ''}
    ${!r.applied ? ' Si ya corregiste a mano el saldo o los registros del Kárdex de alguien, volver a cargarlo los reemplaza (lo anterior queda en su historial de cambios).' : ''}
    ${!r.applied && r.matched ? ' <button class="btn sm primary" type="button" id="kdxApply">Aplicar a los ' + r.matched + '</button>' : ''}</div>
    ${un.length || hd.length || dup.length ? `<details class="vplan"><summary class="small">${[un.length && `${un.length} sin encontrar`, hd.length && `${hd.length} con fecha de ingreso distinta`, dup.length && `${dup.length} repetidos`].filter(Boolean).join(' · ')}</summary>
      <table class="vtable"><thead><tr><th>Kárdex</th><th>Saldo</th><th>Ingreso (Kárdex)</th><th>Expedientes</th></tr></thead><tbody>${[...un, ...hd, ...dup].map(x => `<tr><td>${esc(x.number)} · ${esc(x.name)}</td><td class="n">${num1(x.saldo)}</td><td class="mono">${x.hire ? fmt(x.hire) : ''}</td><td>${x.match ? `${esc(x.match.name)} · ingreso ${x.match.hire ? fmt(x.match.hire) : '—'}${x.dup ? ' (ya usado)' : ''}` : '<span class="chip warn">No encontrado</span>'}</td></tr>`).join('')}</tbody></table></details>` : ''}`;
}
/* VAC days from Asistencia waiting for confirmation before they are taken from Expedientes */
async function loadVacPend() {
  const box = $('#vacPend'); if (!box) return;
  let j; try { j = await api('GET', '/api/vacaciones/pendientes'); } catch (e) { box.innerHTML = ''; return; }
  if (!$('#vacPend')) return;
  if (!j.items.length) { box.innerHTML = ''; return; }
  const empOpts = employees.filter(e => e.status !== 'baja').slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', LOC)).map(e => `<option value="${esc(e.id)}">${esc(e.name)}${e.number ? ' · ' + esc(e.number) : ''}${e.site ? ' · ' + esc(e.site) : ''}</option>`).join('');
  const why = x => x.need === 'devolver' ? `Ya no aparece como ${x.code} en Asistencia, pero el registro se editó a mano: ¿quitarlo?` : !x.emp ? 'No se encontró en Expedientes: elige a la persona.' : x.emp ? `Saldo actual ${num1(x.emp.balance)} días` : '';
  const pre = x => x.need === 'devolver' || (x.emp && !x.beforeKardex && !x.already);
  box.innerHTML = `<div class="vmsg warn"><b>Días de Asistencia por revisar: ${j.items.length}.</b> Las vacaciones (VAC), faltas injustificadas (FI) y permisos sin goce (PSS) de Asistencia pasan solos a cada expediente. Estos no se pudieron pasar solos.
    <table class="vtable"><thead><tr><th></th><th>Día</th><th>Planta</th><th>En Asistencia</th><th>En Expedientes</th><th>Nota</th></tr></thead><tbody>${j.items.map(x => `<tr>
      <td><input type="checkbox" data-pk="${esc(x.key)}"${pre(x) ? ' checked' : ''}></td><td class="mono">${fmt(x.ymd)} · <b>${esc(x.code || 'VAC')}</b></td><td>${esc(x.site || x.plant)}</td><td>${esc(x.person)} · ${esc(x.name)}${x.source === 'manual' ? '<br><span class="sub">marcado a mano</span>' : ''}</td>
      <td>${x.emp ? esc(x.emp.name) : x.need === 'devolver' ? '—' : `<select data-pe="${esc(x.key)}"><option value="">No encontrado: elige a la persona</option>${empOpts}</select>`}</td><td class="small">${esc(why(x))}</td></tr>`).join('')}</tbody></table>
    <div class="vacts"><button class="btn sm primary" type="button" id="vpOk">Aplicar seleccionados</button><button class="btn sm" type="button" id="vpNo">Dejar como está</button></div></div>`;
  box.querySelectorAll('[data-pe]').forEach(sel => sel.addEventListener('change', () => { const c = box.querySelector(`[data-pk="${CSS.escape(sel.dataset.pe)}"]`); if (c && sel.value) c.checked = true; }));
  const keys = () => [...box.querySelectorAll('[data-pk]:checked')].map(c => c.dataset.pk);
  const run = async (url, body, msg) => {
    try { const r = await api('POST', url, body); employees = await api('GET', '/api/employees'); renderRoster(); toast(msg(r)); }
    catch (err) { toast(err.message); }
  };
  $('#vpOk').addEventListener('click', () => { const k = keys(); if (!k.length) return toast('Selecciona al menos uno.'); const emp = {}; box.querySelectorAll('[data-pe]').forEach(s => { if (s.value) emp[s.dataset.pe] = s.value; }); run('/api/vacaciones/pendientes/confirmar', { keys: k, emp }, r => `${r.done} aplicados en Expedientes${r.skipped.length ? ` · ${r.skipped.length} sin persona elegida` : ''}`); });
  $('#vpNo').addEventListener('click', () => { const k = keys(); if (!k.length) return toast('Selecciona al menos uno.'); run('/api/vacaciones/pendientes/descartar', { keys: k }, r => `${r.done} marcados como "no descontar"`); });
}
function wireVacList() {
  loadVacPend();
  const f = $('#kdxFile'); if (f) f.addEventListener('change', async e => {
    kdxFile = e.target.files[0]; if (!kdxFile) return;
    const fd = new FormData(); fd.append('file', kdxFile);
    $('#kdxBox').innerHTML = '<div class="vmsg">Leyendo el archivo…</div>';
    try { kdxPlan = await api('POST', '/api/vacaciones/kardex', fd); $('#kdxBox').innerHTML = kdxHTML(kdxPlan); wireKdxApply(); }
    catch (err) { $('#kdxBox').innerHTML = `<div class="vmsg warn">${esc(err.message)}</div>`; }
  });
  wireKdxApply();
}
function wireKdxApply() {
  const b = $('#kdxApply'); if (!b) return;
  b.addEventListener('click', async () => {
    b.disabled = true; const fd = new FormData(); fd.append('file', kdxFile); fd.append('apply', '1');
    try { kdxPlan = await api('POST', '/api/vacaciones/kardex', fd); employees = await api('GET', '/api/employees'); render(); toast(`Saldos al ${fmt(kdxPlan.asOf)} aplicados a ${kdxPlan.matched} empleados`); }
    catch (err) { toast(err.message); b.disabled = false; }
  });
}
let vacEdit = null, vacLogOpen = false; // id of the entry being edited, or 'saldo'
const VKINDS = { FI: 'Falta sin justificar', falta: 'Falta pasada a vacaciones', vacaciones: 'Vacaciones', PSS: 'Permiso sin goce de sueldo', kardex: 'Kárdex CONTPAQi' };
const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(LOC, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const rng = x => x && x.from ? `${fmt(x.from)}${x.to && x.to !== x.from ? ' – ' + fmt(x.to) : ''}` : '';
function logText(l) {
  const ent = x => x ? `${rng(x)} · ${dias(x.days)} · ${VKINDS[x.kind] || x.kind}${x.note ? ' · “' + x.note + '”' : ''}` : '';
  const sal = x => x ? `${num1(x.saldo)} días al ${fmt(x.date)}` : 'sin saldo inicial';
  if (l.action === 'alta') return ['Registró', ent(l.after)];
  if (l.action === 'baja') return ['Quitó', ent(l.before)];
  if (l.action === 'saldo') return ['Cambió el saldo inicial', `${sal(l.before)} → ${sal(l.after)}`];
  if (l.action === 'kardex') return ['Cargó el Kárdex', `${l.before ? sal(l.before) + ' → ' : ''}${sal(l.after)}${l.after && l.after.file ? ' (' + l.after.file + ')' : ''}`];
  const b = l.before || {}, a = l.after || {}, ch = [];
  if (b.from !== a.from || b.to !== a.to) ch.push(`fechas ${rng(b)} → ${rng(a)}`);
  if (b.days !== a.days) ch.push(`días ${num1(b.days)} → ${num1(a.days)}`);
  if (b.kind !== a.kind) ch.push(`${VKINDS[b.kind] || b.kind} → ${VKINDS[a.kind] || a.kind}`);
  if ((b.note || '') !== (a.note || '')) ch.push(`nota “${b.note || ''}” → “${a.note || ''}”`);
  return [`Editó el registro del ${rng(b)}`, ch.join(' · ')];
}
function renderVac() {
  const e = getEmp(openId), box = $('#vacBox');
  if (!e) { box.innerHTML = ''; return; }
  const s = vacOf(e);
  if (!s.hire) { box.innerHTML = '<div class="empty">Pon la <b>fecha de ingreso</b> en los datos del empleado para calcular sus vacaciones.</div>'; return; }
  const chip = t => t.kind === 'kardex' ? '<span class="chip none">CONTPAQi</span>' : t.kind === 'FI' ? '<span class="chip bad">FI</span>' : t.kind === 'falta' ? '<span class="chip warn">Falta → vacaciones</span>' : t.kind === 'PSS' ? '<span class="chip warn">Sin goce</span>' : '<span class="chip none">Vacaciones</span>';
  const acts = t => `<span class="acts">${t.kind === 'FI' ? `<button class="btn sm" data-kind="falta" data-vid="${esc(t.id)}">Pasar a vacaciones</button>` : t.kind === 'falta' ? `<button class="btn sm" data-kind="FI" data-vid="${esc(t.id)}">Volver a falta</button>` : ''}<button class="btn sm" data-vedit="${esc(t.id)}">Editar</button><button class="btn sm danger" data-delvac="${esc(t.id)}">Quitar</button></span>`;
  const editForm = t => `<form class="vedit" data-vform="${esc(t.id)}" novalidate>
      <div class="field"><label>Desde</label><input name="from" type="date" value="${esc(t.from || '')}"></div>
      <div class="field"><label>Hasta</label><input name="to" type="date" value="${esc(t.to || t.from || '')}"></div>
      <div class="field"><label>Días</label><input name="days" type="number" min="0.5" max="60" step="0.5" value="${esc(String(t.days))}"></div>
      <div class="field"><label>Es</label>${t.kind === 'kardex' ? '<input value="Kárdex CONTPAQi" disabled>' : `<select name="kind">${['FI', 'falta', 'vacaciones', 'PSS'].map(k => `<option value="${k}"${k === t.kind ? ' selected' : ''}>${VKINDS[k]}</option>`).join('')}</select>`}</div>
      <div class="field n"><label>Nota</label><input name="note" maxlength="200" value="${esc(t.note || '')}"></div>
      <div class="field n"><label>Motivo del cambio</label><input name="reason" maxlength="200" placeholder="Opcional"></div>
      <span class="acts"><button class="btn sm primary" type="submit">Guardar</button><button class="btn sm" type="button" data-vcancel>Cancelar</button></span></form>`;
  const periodRow = p => `<tr class="${p.expired ? 'gone' : p.left <= 0 ? 'done' : ''}"><td>${p.opening ? 'Saldo inicial' : p.year}</td><td class="mono">${fmt(p.date)}</td><td class="n">${num1(p.days)}</td><td class="n">${!p.counted && !p.opening ? '—' : num1(p.left)}</td><td class="mono">${fmt(p.takeBy)}</td><td class="mono">${!p.counted && !p.opening ? 'incluido en el saldo inicial' : fmt(p.prescribes) + (p.expired ? ' · vencido' : '')}</td></tr>`;
  const o = s.opening;
  const saldoHTML = vacEdit === 'saldo' ? `<form class="vedit" id="vSaldoForm" novalidate>
      <div class="field"><label>Saldo al día</label><input name="date" type="date" value="${esc(o ? o.date : isoToday())}"></div>
      <div class="field"><label>Días</label><input name="saldo" type="number" step="0.5" min="-400" max="400" value="${o ? esc(String(o.saldo)) : ''}"></div>
      <div class="field n"><label>Motivo del cambio</label><input name="reason" maxlength="200" placeholder="Opcional"></div>
      <span class="acts"><button class="btn sm primary" type="submit">Guardar</button>${o ? '<button class="btn sm danger" type="button" id="vSaldoClear">Quitar saldo inicial</button>' : ''}<button class="btn sm" type="button" data-vcancel>Cancelar</button></span></form>`
    : o ? `<div class="note">Saldo inicial ${o.file && !o.edited ? 'del Kárdex de CONTPAQi' : o.file ? 'del Kárdex de CONTPAQi, corregido a mano' : 'capturado a mano'} al ${fmt(o.date)}: <b>${num1(o.saldo)}</b> días. Ese saldo se respeta tal cual; a partir de esa fecha aplica la ley: se debe dar antes del ${fmt(VAC.addMonths(o.date, 6))} y vence el ${fmt(VAC.addMonths(o.date, 18))}, y los aniversarios siguientes suman sus propios periodos. <button class="btn sm" type="button" id="vSaldoEdit">Editar saldo</button></div>`
    : `<div class="note">Sin saldo inicial: se calcula por ley desde la fecha de ingreso. <button class="btn sm" type="button" id="vSaldoEdit">Poner saldo inicial</button></div>`;
  const L = ((e.vac && e.vac.log) || []).slice().reverse();
  box.innerHTML = `<div class="vsum">
      <div class="${s.balance > 0 ? 'pos' : s.balance < 0 ? 'neg' : ''}"><b>${num1(s.balance)}</b><span>días vigentes por tomar${s.balance < 0 ? ' (adelantados)' : ''}</span></div>
      <div><b>${antig(s)}</b><span>antigüedad (ingreso ${fmt(s.hire)})</span></div>
      <div><b>${s.thisYearDays}</b><span>días por ley este año</span></div>
      <div><b>${s.nextDays}</b><span>gana el ${fmt(s.nextAnniversary)}</span></div>
      ${s.nextExpiry ? `<div><b>${fmt(s.nextExpiry.date)}</b><span>vencen ${num1(s.nextExpiry.days)} días${s.nextExpiry.takeBy >= isoToday() ? ` · darlos antes del ${fmt(s.nextExpiry.takeBy)} (art. 81)` : ''}</span></div>` : ''}
      ${s.expired ? `<div class="neg"><b>${num1(s.expired)}</b><span>días vencidos (art. 516)</span></div>` : ''}
      ${s.faltas ? `<div><b>${s.faltas}</b><span>faltas sin justificar</span></div>` : ''}
    </div>
    ${saldoHTML}
    ${s.expired > 0 ? `<div class="note">${num1(s.expired)} días son de periodos con más de 18 meses desde su aniversario: ya prescribieron (art. 516 LFT) y no cuentan en el saldo. La empresa puede darlos si quiere, pero ya no se pueden exigir.${o ? '' : ' Si ya los tomó, carga el Kárdex de CONTPAQi o regístralos.'}</div>` : ''}
    <details><summary class="small">Periodos por aniversario (${s.periods.length})</summary><table class="vtable"><thead><tr><th>Año</th><th>Aniversario</th><th class="n">Días</th><th class="n">Quedan</th><th>Darlos antes de</th><th>Vence</th></tr></thead><tbody>${s.periods.slice().reverse().map(periodRow).join('')}</tbody></table></details>
    <div class="list">${s.taken.length ? s.taken.slice().reverse().map(t => vacEdit === t.id ? `<div class="item editing">${editForm(t)}</div>` : `<div class="item"><span><span class="t">${t.from ? rng(t) : 'Antes del registro'} · ${dias(t.days)}</span><br><span class="s">${esc(VKINDS[t.kind] || t.kind)}${t.kind === 'FI' || t.kind === 'PSS' ? ' · no descuenta vacaciones' : ''}${t.src && String(t.src).startsWith('asis:') ? ' · desde Asistencia' : ''}${t.kind === 'kardex' && o && (t.from || '') <= o.date ? ' · ya incluido en el saldo inicial' : ''}${t.note ? ' · ' + esc(t.note) : ''}${t.by && t.kind !== 'kardex' ? ' · ' + esc(t.by) : ''}${t.changedBy ? ` · editado por ${esc(t.changedBy)} el ${esc(when(t.changedAt))}` : ''}</span></span>
      ${chip(t)}${acts(t)}</div>`).join('') : '<div class="empty">Sin faltas ni vacaciones registradas.</div>'}</div>
    <details class="vlog"${vacLogOpen ? ' open' : ''}><summary class="small">Historial de cambios (${L.length})</summary>${L.length ? `<table class="vtable"><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Antes → ahora</th></tr></thead><tbody>${L.map(l => { const [what, det] = logText(l); return `<tr><td class="mono">${esc(when(l.at))}</td><td>${esc(l.by || '')}</td><td>${esc(what)}${l.reason ? `<br><span class="sub">Motivo: ${esc(l.reason)}</span>` : ''}</td><td>${esc(det)}</td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">Sin cambios registrados todavía. A partir de ahora cada alta, edición o baja queda aquí con quién y cuándo.</div>'}</details>`;
  box.querySelector('details.vlog').addEventListener('toggle', ev => { vacLogOpen = ev.target.open; });
  const done = (r, msg) => { const emp = getEmp(openId); emp.vac = r.vac; vacEdit = null; renderVac(); if (filter === 'vac') renderRoster(); toast(msg); };
  box.querySelectorAll('[data-vid]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { const r = await api('PATCH', `/api/employees/${openId}/vacaciones/${b.dataset.vid}`, { kind: b.dataset.kind }); done(r, b.dataset.kind === 'falta' ? `Pasada a vacaciones. Le quedan ${num1(r.summary.balance)} días.` : 'Regresada a falta sin justificar'); }
    catch (err) { toast(err.message); b.disabled = false; }
  }));
  box.querySelectorAll('[data-vedit]').forEach(b => b.addEventListener('click', () => { vacEdit = b.dataset.vedit; renderVac(); }));
  box.querySelectorAll('[data-vcancel]').forEach(b => b.addEventListener('click', () => { vacEdit = null; renderVac(); }));
  box.querySelectorAll('[data-vform]').forEach(f => f.addEventListener('submit', async ev => {
    ev.preventDefault(); const d = Object.fromEntries(new FormData(f));
    try { const r = await api('PUT', `/api/employees/${openId}/vacaciones/${f.dataset.vform}`, d); done(r, `Cambio guardado. Le quedan ${num1(r.summary.balance)} días.`); }
    catch (err) { toast(err.message); }
  }));
  const se = $('#vSaldoEdit'); if (se) se.addEventListener('click', () => { vacEdit = 'saldo'; renderVac(); });
  const sf = $('#vSaldoForm'); if (sf) sf.addEventListener('submit', async ev => {
    ev.preventDefault(); const d = Object.fromEntries(new FormData(sf));
    if (d.saldo === '') { toast('Pon los días del saldo.'); return; }
    try { const r = await api('PUT', `/api/employees/${openId}/vacaciones-saldo`, d); done(r, `Saldo guardado. Le quedan ${num1(r.summary.balance)} días.`); }
    catch (err) { toast(err.message); }
  });
  const sc = $('#vSaldoClear'); if (sc) armed(sc, 'Confirmar', async () => {
    try { const r = await api('PUT', `/api/employees/${openId}/vacaciones-saldo`, { clear: true, reason: (sf && sf.reason.value) || '' }); done(r, 'Saldo inicial quitado'); }
    catch (err) { toast(err.message); }
  });
  box.querySelectorAll('[data-delvac]').forEach(b => armed(b, 'Confirmar', async () => {
    try { const r = await api('DELETE', `/api/employees/${openId}/vacaciones/${b.dataset.delvac}`); done(r, 'Registro quitado (queda en el historial)'); }
    catch (err) { toast(err.message); }
  }));
}
const vacDays = () => { const f = $('#v_from').value, t = $('#v_to').value || f; if (f) $('#v_days').value = VAC.workDays(f, t) || ''; };
$('#v_from').addEventListener('change', () => { if (!$('#v_to').value || $('#v_to').value < $('#v_from').value) $('#v_to').value = $('#v_from').value; vacDays(); });
$('#v_to').addEventListener('change', vacDays);
$('#vacForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  if (!$('#v_from').value) { toast('Pon la fecha de inicio.'); return; }
  try {
    $('#v_kind').dataset.last = $('#v_kind').value;
    const r = await api('POST', `/api/employees/${openId}/vacaciones`, { from: $('#v_from').value, to: $('#v_to').value, days: $('#v_days').value, kind: $('#v_kind').value, note: $('#v_note').value });
    const emp = getEmp(openId); emp.vac = r.vac; $('#vacForm').reset(); renderVac(); if (filter === 'vac') renderRoster();
    toast($('#v_kind').dataset.last === 'FI' ? 'Falta sin justificar registrada. No descuenta vacaciones.' : $('#v_kind').dataset.last === 'PSS' ? 'Permiso sin goce registrado. No descuenta vacaciones.' : `Registrado. Le quedan ${num1(r.summary.balance)} días.`);
  } catch (err) { toast(err.message); }
});

/* ---------- contraseña ---------- */
$('#pwBtn').addEventListener('click', () => { $('#pwForm').reset(); $('#pwErr').hidden = true; $('#pwDlg').showModal(); $('#pw_cur').focus(); });
$('#pwClose').addEventListener('click', () => $('#pwDlg').close());
$('#pwForm').addEventListener('submit', async ev => {
  ev.preventDefault(); const e = $('#pwErr'); e.hidden = true;
  const a = $('#pw_new').value, b = $('#pw_new2').value;
  if (a !== b) { e.textContent = 'Las dos contraseñas nuevas no coinciden.'; e.hidden = false; return; }
  try { await api('POST', '/api/password', { current: $('#pw_cur').value, next: a }); $('#pwDlg').close(); toast('Contraseña actualizada'); }
  catch (err) { e.textContent = err.message; e.hidden = false; }
});
$('#outBtn') && $('#outBtn').addEventListener('click', async () => { try { await api('POST', '/api/logout'); } catch (e) {} location.href = '/login'; });

/* ---------- conexiones ---------- */
document.addEventListener('click', ev => {
  // quick uniform toggle from the list: cycles Pendiente → Pedido → Entregado without opening the file
  const u = ev.target.closest('[data-uni]');
  if (u) { ev.preventDefault(); ev.stopPropagation(); const e = getEmp(u.dataset.uni); if (e) setUni(e.id, u.dataset.item, { status: nextUni(uniOf(e, u.dataset.item).status) }); return; }
  const b = ev.target.closest('[data-open]'); if (b) openFile(b.dataset.open);
});
document.addEventListener('keydown', ev => { const u = ev.target.closest && ev.target.closest('[data-uni]'); if (u && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); u.click(); } });
$('#dClose').addEventListener('click', () => $('#dlg').close());
$('#dlg').addEventListener('click', ev => { if (ev.target === ev.currentTarget) $('#dlg').close(); });
$('#pwDlg').addEventListener('click', ev => { if (ev.target === ev.currentTarget) $('#pwDlg').close(); });
$('#dlg').addEventListener('close', () => { openId = null; isNew = false; });
$('#addBtn').addEventListener('click', () => openFile(null));
$('#q').addEventListener('input', renderRoster);
$('#plant').addEventListener('change', () => { plantSel = $('#plant').value; try { localStorage.setItem('ave-plant', plantSel); } catch (e) {} renderRoster(); });
function setFilter(f) {
  filter = f;
  for (const [id, v] of [['#fAll', 'all'], ['#fAttn', 'attn'], ['#fBday', 'bday'], ['#fUni', 'uni'], ['#fVac', 'vac']]) $(id).setAttribute('aria-pressed', String(v === f));
  try { const u = new URL(location.href); if (f === 'bday') u.searchParams.set('vista', 'cumpleanos'); else u.searchParams.delete('vista'); history.replaceState(null, '', u); } catch (e) {}
  renderRoster();
}
$('#fAll').addEventListener('click', () => setFilter('all'));
$('#fAttn').addEventListener('click', () => setFilter('attn'));
$('#fBday').addEventListener('click', () => setFilter('bday'));
$('#fUni').addEventListener('click', () => setFilter('uni'));
$('#fVac').addEventListener('click', () => setFilter('vac'));
if (new URLSearchParams(location.search).get('vista') === 'cumpleanos') { filter = 'bday'; for (const [id, v] of [['#fAll', 'all'], ['#fAttn', 'attn'], ['#fBday', 'bday'], ['#fUni', 'uni']]) $(id).setAttribute('aria-pressed', String(v === 'bday')); }
function syncReports() {
  $('#rWeekly').href = '/reports/weekly.pdf?days=' + win;
  $('#rWeeklyS').textContent = `Vencidas, por vencer en ${win} días y cumpleaños`;
  $('#rCal').href = '/reports/calendar.pdf?month=' + ($('#rMonth').value || '');
  if ($('#rXls')) $('#rXls').href = '/reports/expedientes.xlsx' + ($('#rXlsBajas').checked ? '?bajas=1' : '');
}
{ const t = new Date(); $('#rMonth').value = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; }
$('#rMonth').addEventListener('change', syncReports);
$('#rXlsBajas').addEventListener('change', syncReports);
syncReports();
$('#win').addEventListener('change', () => { win = +$('#win').value; try { localStorage.setItem('ave-win', String(win)); } catch (e) {} syncReports(); render(); });

async function load() {
  try { employees = await api('GET', '/api/employees'); loaded = true; render(); }
  catch (err) { $('#roster').innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}
render(); load();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('#dlg').open) load(); });
})();
