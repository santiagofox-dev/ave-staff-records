'use strict';
/* Usuarios y permisos (admin only): who can sign in and which tools each role opens. */
(() => {
  const $ = s => document.querySelector(s);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (['value', 'checked', 'selected', 'disabled'].includes(k)) el[k] = v; else el.setAttribute(k, v); }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  /* What each tool lets the person do. Contabilidad can be full or read only. Usuarios = manage users and permissions. */
  const TOOL_INFO = [
    { k: 'expedientes', label: 'Expedientes', desc: 'Empleados, documentos, capacitaciones, vacaciones y cumpleaños.' },
    { k: 'comidas', label: 'Comidas', desc: 'Nuevos ingresos (DELPHI), Meal Counter y comidas por horario.' },
    { k: 'asistencia', label: 'Asistencia', desc: 'Revisión semanal de asistencia, checadores y vacaciones por confirmar.' },
    { k: 'contabilidad', label: 'Contabilidad', desc: 'Facturas, pagos, presupuesto, proveedores y reportes.', modes: [['contabilidad', 'Puede editar'], ['contabilidad:ver', 'Solo ver']] },
    { k: 'nomina', label: 'Nómina', desc: 'Lista de raya semanal, sueldos por empleado y costo de nómina por planta. Se sincroniza con Contabilidad.' },
    { k: 'usuarios', label: 'Usuarios y permisos', desc: 'Crear usuarios y decidir qué herramientas abre cada uno.', warn: true },
  ];
  const ALL = ['expedientes', 'comidas', 'asistencia', 'contabilidad', 'nomina', 'usuarios'];
  const hasT = (tools, k) => k === 'contabilidad' ? tools.includes('contabilidad') || tools.includes('contabilidad:ver') : tools.includes(k);
  const tlabel = tools => ALL.every(k => tools.includes(k)) ? ['Acceso completo'] : TOOL_INFO.filter(t => hasT(tools, t.k)).map(t => t.k === 'contabilidad' && !tools.includes('contabilidad') ? 'Contabilidad (solo ver)' : t.label);
  const api = async (m, u, b) => { const r = await (window.aveFetch || fetch)(u, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }); if (r.status === 401) location.href = '/login'; const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Error ' + r.status); return j; };
  let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 3000); };
  const when = s => s ? new Date(s).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : 'Nunca';

  $('#roles').append(...TOOL_INFO.map(t => h('div', { class: 'role t-' + t.k }, h('b', {}, t.label), h('p', {}, t.desc))));

  let roles = {};
  async function load() {
    let d;
    try { d = await api('GET', '/api/acc/users'); } catch (e) { $('#list').textContent = e.message; return; }
    roles = d.roles;
    const rows = [{ owner: true, name: d.owner, username: d.owner, tools: ALL.slice(), active: true }, ...d.users];
    const t = h('table', { class: 'ut' }, h('thead', {}, h('tr', {}, ['Usuario', 'Puede abrir', 'Último acceso', 'Estado'].map((x, i) => h('th', { class: i === 2 ? 'hide-s' : '' }, x)))),
      h('tbody', {}, rows.map(u => {
        const full = ALL.every(k => u.tools.includes(k));
        const tr = h('tr', { class: u.owner ? '' : 'click' },
          h('td', {}, h('div', { class: 'who2' }, h('div', { class: 'av ' + (full ? 'r-admin' : u.tools.includes('usuarios') ? 'r-admin' : 'r-contador') }, String(u.name || u.username).charAt(0).toUpperCase()), h('div', {}, h('div', {}, u.name + (u.owner ? ' (dueño)' : '')), h('div', { class: 'sub' }, u.username)))),
          h('td', {}, h('div', { class: 'rchips' }, tlabel(u.tools).map(x => h('span', { class: 'rchip' + (x === 'Acceso completo' ? ' r-admin' : x === 'Usuarios y permisos' ? ' r-warn' : '') }, x)))),
          h('td', { class: 'hide-s sub' }, u.owner ? '—' : when(u.lastLogin)),
          h('td', {}, h('span', { class: 'pill ' + (u.active ? 'on' : 'off') }, u.active ? 'Activo' : 'Desactivado')));
        if (!u.owner) tr.addEventListener('click', () => edit(u));
        return tr;
      })));
    $('#list').replaceWith(Object.assign(t, { id: 'list' }));
  }

  function edit(u) {
    const f = $('#uform'); f.replaceChildren();
    const v = u ? { name: u.name, tools: u.tools.slice(), active: u.active, password: '' } : { username: '', name: '', tools: ['expedientes'], password: '' };
    const err = h('div', { class: 'err', role: 'alert' });
    const hint = h('p', { class: 'hint' });
    const boxes = {};
    const paint = () => {
      for (const t of TOOL_INFO) { boxes[t.k].box.checked = hasT(v.tools, t.k); if (boxes[t.k].modes) boxes[t.k].modes.forEach(([val, r]) => { r.checked = v.tools.includes(val); r.disabled = !hasT(v.tools, t.k); }); }
      hint.textContent = v.tools.length ? 'Podrá abrir: ' + tlabel(v.tools).join(', ') + '.' : 'Elige al menos una herramienta.';
    };
    const setTool = (k, on) => {
      v.tools = v.tools.filter(x => x !== k && !(k.startsWith('contabilidad') && x.startsWith('contabilidad')));
      if (on) v.tools.push(k);
      paint();
    };
    const roleSel = h('fieldset', { class: 'rolechecks' }, h('legend', {}, 'Herramientas que puede abrir'),
      h('div', { class: 'presets' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { v.tools = ['expedientes', 'comidas', 'asistencia', 'contabilidad', 'nomina']; paint(); } }, 'Todo menos Usuarios'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => { v.tools = ALL.slice(); paint(); } }, 'Acceso completo'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => { v.tools = []; paint(); } }, 'Ninguna')),
      TOOL_INFO.map(t => {
        const box = h('input', { type: 'checkbox', onchange: e => setTool(t.k, e.target.checked) });
        const modes = t.modes ? t.modes.map(([val, lbl]) => { const r = h('input', { type: 'radio', name: 'mode-' + t.k, onchange: () => setTool(val, true) }); return [val, r, lbl]; }) : null;
        boxes[t.k] = { box, modes: modes && modes.map(([val, r]) => [val, r]) };
        return h('label', { class: 'rcheck' + (t.warn ? ' warn' : '') }, box,
          h('span', {}, h('b', {}, t.label), h('span', { class: 'sub' }, t.desc + (t.warn ? ' Dale esto solo a quien deba administrar accesos.' : '')),
            modes ? h('span', { class: 'modes' }, modes.map(([, r, lbl]) => h('label', {}, r, ' ', lbl))) : null));
      }));
    paint();
    f.append(h('h2', {}, u ? 'Editar usuario' : 'Nuevo usuario'),
      u ? h('label', {}, 'Usuario', h('input', { value: u.username, disabled: true })) : h('label', {}, 'Usuario (para entrar)', h('input', { autocomplete: 'off', placeholder: 'maria.lopez', oninput: e => { v.username = e.target.value; } })),
      h('label', {}, 'Nombre', h('input', { value: v.name, oninput: e => { v.name = e.target.value; } })),
      roleSel, hint,
      h('label', {}, u ? 'Nueva contraseña (déjala vacía para no cambiarla)' : 'Contraseña inicial (mínimo 10 caracteres)', h('input', { type: 'password', autocomplete: 'new-password', oninput: e => { v.password = e.target.value; } })),
      u ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: v.active, onchange: e => { v.active = e.target.checked; } }), 'Activo (puede entrar)') : '',
      err,
      h('div', { class: 'acts' }, h('button', { class: 'btn', type: 'button', onclick: () => $('#dlg').close() }, 'Cancelar'),
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          err.textContent = '';
          if (!v.tools.length) { err.textContent = 'Elige al menos una herramienta.'; return; }
          try { if (u) await api('PUT', '/api/acc/users/' + u.id, v); else await api('POST', '/api/acc/users', v); $('#dlg').close(); toast(u ? 'Usuario actualizado.' : 'Usuario creado. Ya puede entrar.'); load(); }
          catch (e) { err.textContent = e.message; }
        } }, 'Guardar')));
    $('#dlg').showModal();
  }
  $('#newUser').addEventListener('click', () => edit(null));
  load();
})();
