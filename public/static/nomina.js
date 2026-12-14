'use strict';
/* Nómina: weekly Lista de Raya (CONTPAQi) → cost per plant, synced with Contabilidad. */
(() => {
  const $ = s => document.querySelector(s);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (['value', 'checked', 'selected', 'disabled', 'hidden'].includes(k)) el[k] = v; else el.setAttribute(k, v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  const money = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  const M = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const fd = d => d ? `${+d.slice(8)} ${M[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : '';
  const fds = d => d ? `${+d.slice(8)} ${M[+d.slice(5, 7) - 1]}` : '';
  const span = (a, b) => a.slice(5, 7) === b.slice(5, 7) ? `${+a.slice(8)}–${fds(b)}` : `${fds(a)} – ${fds(b)}`;
  const pname = p => `${p.kind || 'Nómina'} ${p.periodNo || ''}`.trim();
  let toastT;
  const toast = (m, bad) => { const el = $('#toast'); el.textContent = m; el.hidden = false; el.classList.toggle('bad', !!bad); clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 4200); };
  async function api(method, url, body, isForm) {
    const r = await fetch(url, { method, headers: isForm || !body ? {} : { 'Content-Type': 'application/json' }, body: isForm ? body : body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (e) { j = null; }
    if (!r.ok) throw new Error((j && j.error) || 'No se pudo completar. Intenta de nuevo.');
    return j;
  }

  let META = { periods: [], plants: [], banks: [], matrix: { periods: [], rows: [] } }, openId = null, empQ = '';

  /* ---------- upload ---------- */
  const file = $('#file'), go = $('#go'), drop = $('#drop');
  const pick = f => { if (!f) return; const dt = new DataTransfer(); dt.items.add(f); file.files = dt.files; $('#dropTxt').innerHTML = ''; $('#dropTxt').append(h('b', {}, f.name), h('br'), h('span', { class: 'muted' }, `${(f.size / 1024).toFixed(0)} KB · listo para cargar`)); drop.classList.add('ok'); go.disabled = false; };
  file.addEventListener('change', () => pick(file.files[0]));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); });
  go.addEventListener('click', async () => {
    if (!file.files[0]) return;
    go.disabled = true; $('#status').textContent = 'Leyendo la lista de raya…';
    try {
      const fdta = new FormData(); fdta.append('file', file.files[0]);
      const r = await api('POST', '/api/nomina', fdta, true);
      const p = r.period;
      toast(`${pname(p)} (${span(p.from, p.to)}) ${r.replaced ? 'reemplazada' : 'cargada'}: ${p.totals.people} empleados, costo ${money(p.totals.cost)}.`);
      $('#status').textContent = '';
      file.value = ''; drop.classList.remove('ok'); $('#dropTxt').innerHTML = '<b>Lista de Raya (forma tabular)</b><br><span class="muted">Excel .xlsx de CONTPAQi Nóminas</span>';
      openId = p.id; await load(); await detail(p.id, true);
    } catch (e) { $('#status').textContent = ''; toast(e.message, true); go.disabled = false; }
  });

  /* ---------- vales de despensa: one drop for every file ---------- */
  const vFiles = $('#vFiles'), vGo = $('#vGo'), vDrop = $('#vDrop');
  const vPick = list => {
    if (!list || !list.length) return;
    const dt = new DataTransfer(); for (const f of list) dt.items.add(f); vFiles.files = dt.files;
    $('#vTxt').innerHTML = ''; $('#vTxt').append(h('b', {}, `${list.length} archivo${list.length > 1 ? 's' : ''}`), h('br'), h('span', { class: 'muted' }, [...list].map(f => f.name).join(' · ')));
    vDrop.classList.add('ok'); vGo.disabled = false;
  };
  vFiles.addEventListener('change', () => vPick(vFiles.files));
  vDrop.addEventListener('dragover', e => { e.preventDefault(); vDrop.classList.add('over'); });
  vDrop.addEventListener('dragleave', () => vDrop.classList.remove('over'));
  vDrop.addEventListener('drop', e => { e.preventDefault(); vDrop.classList.remove('over'); vPick(e.dataTransfer.files); });
  vGo.addEventListener('click', async () => {
    if (!vFiles.files.length) return;
    vGo.disabled = true; $('#vStatus').textContent = 'Leyendo archivos…';
    const fdta = new FormData(); for (const f of vFiles.files) fdta.append('files', f, f.name);
    try {
      const r = await api('POST', '/api/nomina/vales/archivos', fdta, true);
      $('#vRes').replaceChildren(...r.files.map(x => h('li', { class: x.ok ? 'ok' : 'bad' }, h('b', {}, x.file), ': ', x.text)));
      $('#vStatus').textContent = ''; vFiles.value = ''; vDrop.classList.remove('ok');
      $('#vTxt').innerHTML = '<b>Arrastra aquí los archivos</b><br><span class="muted">Excel .xlsx · puedes elegir varios a la vez</span>';
      if (r.periodId) openId = r.periodId;
      await load(); if (openId) await detail(openId); const v = $('#vales'); if (v) v.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { $('#vStatus').textContent = ''; toast(e.message, true); vGo.disabled = false; }
  });
  const when = s => s ? new Date(s).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '';
  async function valesBox(id) {
    const box = h('section', { class: 'vales', id: 'vales' }, h('h3', {}, 'Vales de despensa'), h('div', { class: 'muted small' }, 'Calculando…'));
    api('GET', `/api/nomina/${encodeURIComponent(id)}/vales`).then(v => {
      const L = v.lists;
      $('#valesLists').textContent = [L.toka ? `Toka: ${L.toka.cards} tarjetas (${when(L.toka.at)})` : 'Falta el reporte de tarjetas Toka', L.sivale ? `Si Vale: ${L.sivale.cards} tarjetas (${when(L.sivale.at)})` : 'Falta la base Si Vale', L.plantilla ? 'plantilla Si Vale guardada' : 'sin plantilla Si Vale (se arma igual)'].join(' · ');
      const enc = encodeURIComponent(id);
      const noteRows = [...v.toka.rows, ...v.sivale.rows].filter(r => r.note);
      box.replaceChildren(...[h('h3', {}, 'Vales de despensa'),
        v.oldFile ? h('div', { class: 'warnmsg' }, 'Esta semana se cargó antes de que existiera esta función: vuelve a subir su lista de raya para tomar el Bono de Despensa exacto.') : null,
        !L.toka || !L.sivale ? h('div', { class: 'warnmsg' }, `Sube ${[!L.toka ? 'el reporte de tarjetas Toka' : null, !L.sivale ? 'la base de tarjetahabientes Si Vale' : null].filter(Boolean).join(' y ')} arriba, en "Vales de despensa".`) : null,
        h('div', { class: 'tot' },
          h('div', {}, h('b', {}, v.people), h('span', {}, 'Con despensa')),
          h('div', {}, h('b', {}, money(v.toka.total)), h('span', {}, `Toka · ${v.toka.rows.length} personas`)),
          h('div', {}, h('b', {}, money(v.sivale.total)), h('span', {}, `Si Vale · ${v.sivale.rows.length} personas`)),
          h('div', { class: v.none.length ? 'bad' : '' }, h('b', {}, v.none.length), h('span', {}, 'Sin tarjeta'))),
        h('div', { class: 'acts' },
          h('a', { class: 'btn sm primary', href: `/api/nomina/${enc}/vales/toka.xlsx` }, 'Descargar layout Toka (Layoutdispersión)'),
          h('a', { class: 'btn sm primary', href: `/api/nomina/${enc}/vales/sivale.xlsx` }, 'Descargar plantilla Si Vale')),
        v.none.length ? h('div', { class: 'warnmsg' }, h('b', {}, 'No van en ningún archivo (no tienen tarjeta): '), v.none.map(r => `${r.code} ${r.name} (${r.dept}) ${money(r.monto)}`).join('; '), '. Pide su tarjeta o págales la despensa de otra forma.') : null,
        v.warnings.map(w => h('div', { class: 'warnmsg' }, w)),
        noteRows.length ? h('div', { class: 'small muted' }, h('b', {}, 'Para revisar: '), noteRows.map(r => `${r.code} ${r.name}: ${r.note}`).join('; '), '.') : null,
        h('details', { class: 'emps' }, h('summary', {}, `Ver quién va en cada archivo (${v.toka.rows.length + v.sivale.rows.length})`),
          h('div', { class: 'scroll' }, h('table', { class: 'nt' },
            h('thead', {}, h('tr', {}, ['Código', 'Empleado', 'Departamento', 'Tarjeta', 'Número / IUT'].map(x => h('th', {}, x)), h('th', { class: 'n' }, 'Monto'))),
            h('tbody', {}, [...v.toka.rows.map(r => ['Toka', r.nomina, r]), ...v.sivale.rows.map(r => ['Si Vale', r.iut, r])].map(([k, n, r]) =>
              h('tr', {}, h('td', { class: 'mono' }, r.code), h('td', {}, r.name), h('td', {}, r.dept), h('td', {}, k), h('td', { class: 'mono' }, n), h('td', { class: 'n' }, money(r.monto))))))))].flat().filter(Boolean));
    }).catch(e => box.replaceChildren(h('h3', {}, 'Vales de despensa'), h('div', { class: 'warnmsg' }, e.message)));
    return box;
  }

  /* ---------- overview ---------- */
  async function load() {
    try { META = await api('GET', '/api/nomina'); } catch (e) { $('#periods').textContent = e.message; return; }
    renderMatrix(); renderPeriods();
    if (!openId && META.periods.length) { openId = META.periods[0].id; detail(openId); }
  }
  function renderMatrix() {
    const mx = META.matrix, box = $('#matrix'); box.innerHTML = '';
    if (!mx.periods.length) { box.append(h('div', { class: 'empty' }, 'Todavía no hay nóminas cargadas. Sube la lista de raya de la semana para ver el costo por planta.')); $('#mxNote').textContent = ''; return; }
    $('#mxNote').textContent = mx.periods.length === 1 ? 'Costo empresa · última semana cargada' : `Costo empresa · últimas ${mx.periods.length} semanas`;
    const P = mx.periods;
    box.append(h('table', { class: 'nt mx' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Planta'), P.map(p => h('th', { class: 'n', title: `${p.from} a ${p.to}` }, h('span', {}, `Sem ${p.periodNo || ''}`), h('br'), h('span', { class: 'muted small' }, span(p.from, p.to)))), P.length > 1 ? h('th', { class: 'n' }, 'Promedio') : null)),
      h('tbody', {}, mx.rows.map(r => h('tr', { class: r.key ? '' : 'warnrow' }, h('td', {}, r.plant), P.map(p => h('td', { class: 'n' }, r.cells[p.id] != null ? money(r.cells[p.id]) : '—')), P.length > 1 ? h('td', { class: 'n b' }, money(r.total / P.filter(p => r.cells[p.id] != null).length)) : null))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), P.map(p => h('td', { class: 'n' }, money(p.total))), P.length > 1 ? h('td', { class: 'n' }, money(P.reduce((a, p) => a + p.total, 0) / P.length)) : null))));
  }
  function renderPeriods() {
    const box = $('#periods'); box.innerHTML = '';
    if (!META.periods.length) { box.append(h('div', { class: 'empty' }, 'Sin semanas cargadas.')); return; }
    box.append(h('div', { class: 'scroll' }, h('table', { class: 'nt click' },
      h('thead', {}, h('tr', {}, ['Semana', 'Periodo'].map(x => h('th', {}, x)), ['Empleados', 'Percepciones', 'Neto', 'Cuotas patronales', 'Costo empresa'].map(x => h('th', { class: 'n' }, x)), h('th', {}, 'Pago'))),
      h('tbody', {}, META.periods.map(p => {
        const tr = h('tr', { class: p.id === openId ? 'on' : '', tabindex: '0' },
          h('td', {}, h('b', {}, pname(p)), p.checks ? h('span', { class: 'chip warn' }, 'revisar') : null),
          h('td', {}, `${fd(p.from)} al ${fd(p.to)}`),
          h('td', { class: 'n' }, p.totals.people), h('td', { class: 'n' }, money(p.totals.perc)), h('td', { class: 'n' }, money(p.totals.neto)),
          h('td', { class: 'n' }, money(p.totals.obl)), h('td', { class: 'n b' }, money(p.totals.cost)),
          h('td', {}, p.paid ? h('span', { class: 'chip ok' }, 'Pagada') : h('span', { class: 'muted small' }, 'Programada ' + fds(p.payDate))));
        const open = () => { openId = p.id; renderPeriods(); detail(p.id, true); };
        tr.addEventListener('click', open); tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
        return tr;
      })))));
  }

  /* ---------- one week ---------- */
  async function detail(id, scroll) {
    const box = $('#detail');
    let p; try { p = await api('GET', '/api/nomina/' + encodeURIComponent(id)); } catch (e) { box.hidden = false; box.textContent = e.message; return; }
    box.innerHTML = ''; box.hidden = false;
    const t = p.totals;
    const plantSel = d => {
      const s = h('select', { 'aria-label': `Planta de ${d.name}`, class: d.plant ? '' : 'unset' }, META.plants.map(([v, l]) => h('option', { value: v, selected: v === d.plant }, l)));
      s.addEventListener('change', async () => { try { const r = await api('PUT', '/api/nomina-plantas', { dept: d.name, plant: s.value }); toast(`${d.name} → ${r.label}. Aplica a todas las semanas.`); await load(); detail(id); } catch (e) { toast(e.message, true); } });
      return s;
    };
    const unset = p.depts.filter(d => !d.plant), skipped = p.depts.filter(d => d.plant === '__skip');
    // payment
    const payBox = h('div', { class: 'pay' });
    if (p.paid) {
      payBox.append(h('span', { class: 'chip ok' }, 'Pagada'), ` ${fd(p.paid.date)} desde ${p.paid.bank} · ${money(p.paid.amount)} `,
        h('button', { class: 'btn sm quiet', type: 'button', onclick: async () => { try { await api('DELETE', `/api/nomina/${id}/pago`); toast('Se quitó el pago (y su póliza).'); await load(); detail(id); } catch (e) { toast(e.message, true); } } }, 'Quitar pago'));
    } else {
      const dt = h('input', { type: 'date', value: p.payDate, 'aria-label': 'Fecha de pago' });
      dt.addEventListener('change', async () => { try { await api('PUT', `/api/nomina/${id}/fecha-pago`, { date: dt.value }); toast('Fecha de pago guardada. Cuenta en el presupuesto de esa semana.'); load(); } catch (e) { toast(e.message, true); } });
      const bank = h('select', { 'aria-label': 'Cuenta de banco' }, META.banks.map(b => h('option', { value: b.id }, b.name)));
      payBox.append(h('label', { class: 'small' }, 'Fecha de pago ', dt), bank,
        h('button', { class: 'btn sm primary', type: 'button', onclick: async () => { try { await api('POST', `/api/nomina/${id}/pago`, { date: dt.value, bankId: bank.value }); toast(`Pago de ${money(t.neto)} registrado en Contabilidad.`); await load(); detail(id); } catch (e) { toast(e.message, true); } } }, `Registrar pago del neto (${money(t.neto)})`));
    }
    // delete (two taps)
    const del = h('button', { class: 'btn sm danger', type: 'button' }, 'Borrar semana');
    del.addEventListener('click', async () => {
      if (!del.classList.contains('armed')) { del.classList.add('armed'); del.textContent = 'Toca otra vez para borrar'; setTimeout(() => { del.classList.remove('armed'); del.textContent = 'Borrar semana'; }, 4000); return; }
      try { await api('DELETE', '/api/nomina/' + encodeURIComponent(id)); toast('Semana borrada; su póliza quedó cancelada.'); openId = null; box.hidden = true; load(); } catch (e) { toast(e.message, true); }
    });
    const emps = p.employees;
    const empTbody = h('tbody');
    const paintEmps = () => {
      const q = empQ.toLowerCase(); empTbody.innerHTML = '';
      const L = emps.filter(e => !q || `${e.code} ${e.name} ${e.dept} ${e.plant}`.toLowerCase().includes(q));
      for (const e of L) empTbody.append(h('tr', {}, h('td', { class: 'mono' }, e.code), h('td', {}, e.name), h('td', {}, e.dept), h('td', { class: 'n' }, money(e.perc)), h('td', { class: 'n' }, money(e.ded)), h('td', { class: 'n' }, money(e.neto)), h('td', { class: 'n' }, money(e.obl)), h('td', { class: 'n b' }, money(e.cost))));
      if (!L.length) empTbody.append(h('tr', {}, h('td', { colspan: 8, class: 'muted' }, 'Nadie coincide con la búsqueda.')));
    };
    const search = h('input', { type: 'search', placeholder: 'Buscar empleado, código o departamento', value: empQ, class: 'search' });
    search.addEventListener('input', () => { empQ = search.value; paintEmps(); });
    paintEmps();
    box.append(
      h('div', { class: 'chead' }, h('div', {}, h('h2', {}, `${pname(p)} · ${fd(p.from)} al ${fd(p.to)}`),
        h('div', { class: 'muted small' }, `Cargada por ${p.by} · ${new Date(p.at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}${p.fileName ? ' · ' + p.fileName : ''}`)),
      h('div', { class: 'acts' }, h('a', { class: 'btn sm', href: `/api/nomina/${encodeURIComponent(id)}/excel` }, 'Descargar Excel'), p.file ? h('a', { class: 'btn sm', href: `/api/nomina/${encodeURIComponent(id)}/archivo` }, 'Archivo original') : null, del)),
      p.checks.map(c => h('div', { class: 'warnmsg' }, c)),
      unset.length ? h('div', { class: 'warnmsg' }, `${unset.length === 1 ? 'El departamento' : 'Los departamentos'} ${unset.map(d => d.name).join(', ')} no ${unset.length === 1 ? 'tiene' : 'tienen'} planta en Contabilidad. Elígela abajo para que su costo cuente en esa planta (se recuerda para las siguientes semanas).`) : null,
      skipped.length ? h('div', { class: 'muted small' }, `${skipped.map(d => d.name).join(', ')}: va en la póliza (es gasto real) pero no se cuenta en ninguna planta ni en el presupuesto.`) : null,
      h('div', { class: 'tot' },
        h('div', {}, h('b', {}, t.people), h('span', {}, 'Empleados')),
        h('div', {}, h('b', {}, money(t.perc)), h('span', {}, 'Percepciones')),
        t.fuera ? h('div', {}, h('b', {}, money(t.fuera)), h('span', {}, (p.outsideNames || []).join(', ') + ' (fuera del neto)')) : null,
        h('div', {}, h('b', {}, money(t.neto)), h('span', {}, 'Neto a pagar')),
        h('div', {}, h('b', {}, money(t.obl)), h('span', {}, 'Cuotas patronales (IMSS, SAR, Infonavit, 2%)')),
        h('div', { class: 'big' }, h('b', {}, money(t.cost)), h('span', {}, 'Costo empresa'))),
      h('div', { class: 'sync' },
        h('div', {}, h('b', {}, 'Contabilidad: '), p.entryId ? [p.entryState === 'posted' ? `póliza ${p.entryNumber || ''} publicada` : 'póliza en borrador' + (p.entryNote ? ` (${p.entryNote})` : ''), ' · ', h('a', { href: `/contabilidad#/poliza/${p.entryId}` }, 'Ver póliza')] : 'sin póliza', ' · el costo por planta sale en ', h('a', { href: '/contabilidad#/plantas' }, 'Gasto por planta'), ' y el neto en ', h('a', { href: `/contabilidad#/presupuesto?week=${p.paid ? p.paid.date : p.payDate}` }, 'Presupuesto semanal'), '.'),
        payBox),
      await valesBox(id),
      h('h3', {}, 'Por planta'),
      h('div', { class: 'scroll' }, h('table', { class: 'nt' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Departamento (CONTPAQi)'), h('th', {}, 'Planta en Contabilidad'), ['Empleados', 'Percepciones', t.fuera ? 'Fuera del neto' : null, 'Neto', 'Cuotas patronales', 'Costo empresa'].filter(Boolean).map(x => h('th', { class: 'n' }, x)))),
        h('tbody', {}, p.depts.map(d => h('tr', { class: d.plant ? '' : 'warnrow' }, h('td', {}, d.name), h('td', {}, plantSel(d)), h('td', { class: 'n' }, d.people), h('td', { class: 'n' }, money(d.perc)), t.fuera ? h('td', { class: 'n' }, money(d.fuera)) : null, h('td', { class: 'n' }, money(d.neto)), h('td', { class: 'n' }, money(d.obl)), h('td', { class: 'n b' }, money(d.cost))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td'), h('td', { class: 'n' }, t.people), h('td', { class: 'n' }, money(t.perc)), t.fuera ? h('td', { class: 'n' }, money(t.fuera)) : null, h('td', { class: 'n' }, money(t.neto)), h('td', { class: 'n' }, money(t.obl)), h('td', { class: 'n' }, money(t.cost)))))),
      h('details', { class: 'emps' }, h('summary', {}, `Empleados (${emps.length})`), search,
        h('div', { class: 'scroll' }, h('table', { class: 'nt' }, h('thead', {}, h('tr', {}, ['Código', 'Empleado', 'Departamento'].map(x => h('th', {}, x)), ['Percepciones', 'Deducciones', 'Neto', 'Cuotas patronales', 'Costo empresa'].map(x => h('th', { class: 'n' }, x)))), empTbody))));
    if (scroll) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  load();
})();
