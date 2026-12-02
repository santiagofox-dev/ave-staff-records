/* Comidas por horario: upload the registrations Excel (and/or No registrados), get it back with "Tipo de comida" */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('es-MX');
  const LABELS = ['Desayuno', 'Comida', 'Cena', 'Colación', 'TT', 'Fuera de horario'];
  const SW = { Desayuno: 't-des', Comida: 't-com', Cena: 't-cen', 'Colación': 't-col', TT: 't-tt' };
  const api = async (method, url, body) => {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent(location.pathname); throw new Error('Sesión terminada'); }
    const j = await r.json().catch(() => ({ error: 'Respuesta inesperada del servidor.' }));
    if (!r.ok) throw new Error(j.error || 'No se pudo.');
    return j;
  };

  /* ----- time frames ----- */
  let saved = [];
  const paintRanges = list => {
    $('#ranges').innerHTML = list.map((r, i) => `<tr><td><span class="sw ${SW[r.label]}"></span>${esc(r.label)}</td><td class="tm"><input type="time" id="rf${i}" value="${esc(r.from)}" aria-label="${esc(r.label)} desde"><span>a</span><input type="time" id="rt${i}" value="${esc(r.to)}" aria-label="${esc(r.label)} hasta"></td></tr>`).join('') +
      '<tr><td><span class="sw t-out"></span>Fuera de horario</td><td class="tm muted">cualquier otra hora</td></tr>';
    $('#ranges').querySelectorAll('input').forEach(inp => inp.addEventListener('input', mark));
  };
  const current = () => saved.map((r, i) => ({ label: r.label, from: $('#rf' + i).value, to: $('#rt' + i).value }));
  const mark = () => { current().forEach((r, i) => { $('#rf' + i).classList.toggle('changed', r.from !== saved[i].from); $('#rt' + i).classList.toggle('changed', r.to !== saved[i].to); }); $('#rstatus').textContent = current().some((r, i) => r.from !== saved[i].from || r.to !== saved[i].to) ? 'Sin guardar: se usan al subir el Excel aunque no los guardes.' : ''; };
  api('GET', '/api/meals/horarios/rangos').then(j => { saved = j.ranges; paintRanges(saved); }).catch(e => { $('#rstatus').textContent = e.message; });
  $('#rangesForm').addEventListener('submit', async e => {
    e.preventDefault();
    try { const j = await api('PUT', '/api/meals/horarios/rangos', { ranges: current() }); saved = j.ranges; paintRanges(saved); $('#rstatus').textContent = 'Horarios guardados.'; }
    catch (err) { $('#rstatus').textContent = err.message; }
  });
  $('#resetRanges').addEventListener('click', async () => {
    try { const j = await api('PUT', '/api/meals/horarios/rangos', { reset: true }); saved = j.ranges; paintRanges(saved); $('#rstatus').textContent = 'Se regresaron los horarios de siempre.'; }
    catch (err) { $('#rstatus').textContent = err.message; }
  });

  /* ----- files ----- */
  let file = null, extras = [];
  const paint = () => {
    $('#dropTxt').innerHTML = file ? `<b>${esc(file.name)}</b><br><span class="muted">${(file.size / 1024).toFixed(0)} KB · registros</span>` : '<b>Excel de registros</b><br><span class="muted">.xlsx, hasta 30 MB</span>';
    $('#dropTxt2').innerHTML = extras.length ? `<b>${extras.map(f => esc(f.name)).join('<br>')}</b><br><span class="muted">no registrados</span>` : '<b>No registrados</b> <span class="muted">(opcional)</span><br><span class="muted">Excel con Fecha, Hora, Motivo, Código</span>';
    $('#drop').classList.toggle('ok', !!file); $('#drop2').classList.toggle('ok', !!extras.length);
    $('#go').disabled = !file && !extras.length; $('#out').innerHTML = '';
  };
  $('#file').addEventListener('change', e => { file = e.target.files[0] || null; paint(); });
  $('#extra').addEventListener('change', e => { extras = [...e.target.files]; paint(); });
  for (const [id, set] of [['#drop', fs => { file = fs[0]; }], ['#drop2', fs => { extras = fs; }]]) {
    const d = $(id);
    d.addEventListener('dragover', e => { e.preventDefault(); d.classList.add('over'); });
    d.addEventListener('dragleave', () => d.classList.remove('over'));
    d.addEventListener('drop', e => { e.preventDefault(); d.classList.remove('over'); const fs = [...e.dataTransfer.files].filter(f => /\.xlsx$/i.test(f.name)); if (fs.length) { set(fs); paint(); } });
  }
  $('#go').addEventListener('click', async () => {
    if (!file && !extras.length) return;
    $('#go').disabled = true; $('#status').textContent = 'Leyendo…'; $('#out').innerHTML = '';
    try {
      const fd = new FormData(); if (file) fd.append('file', file); extras.forEach(f => fd.append('extra', f)); if (saved.length) fd.append('ranges', JSON.stringify(current()));
      const j = await api('POST', '/api/meals/horarios', fd);
      $('#status').textContent = '';
      const sheetRows = j.sheets.map(s => `<tr><td>${s.extra ? '<b>No registrados</b>' : esc(s.name)}<br><span class="muted small">${s.extra ? esc(s.file || '') + ' · ' : ''}hora en “${esc(s.column)}”</span></td>${LABELS.map(l => `<td>${fmt(s.counts[l])}</td>`).join('')}<td><b>${fmt(s.rows)}</b></td></tr>`).join('');
      $('#out').innerHTML = `<div class="res">
        <div class="tot">${LABELS.map(l => `<div><b>${fmt(j.totals[l])}</b><span>${esc(l)}${j.nrRows && j.nr[l] ? ` · ${fmt(j.nr[l])} no reg.` : ''}</span></div>`).join('')}</div>
        ${j.totals['Fuera de horario'] ? `<div class="warnmsg">${fmt(j.totals['Fuera de horario'])} registros quedaron fuera de los horarios; van marcados en rojo en el Excel.</div>` : ''}
        ${j.noTime ? `<div class="warnmsg">${fmt(j.noTime)} filas no tienen hora; van como “Sin hora”.</div>` : ''}
        <div class="scroll"><table class="sh"><thead><tr><th>Hoja</th>${LABELS.map(l => `<th>${esc(l)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${sheetRows}</tbody>
          ${j.sheets.length > 1 ? `<tfoot><tr><td><b>Total</b></td>${LABELS.map(l => `<td><b>${fmt(j.totals[l])}</b></td>`).join('')}<td><b>${fmt(j.rows)}</b></td></tr></tfoot>` : ''}</table></div>
        <div class="hrow"><a class="btn primary" href="/api/meals/horarios/${encodeURIComponent(j.token)}">Descargar Excel con tipo de comida</a><span class="muted small">${fmt(j.rows)} comidas${j.nrRows ? ` (${fmt(j.nrRows)} no registrados)` : ''} · ${fmt(j.days)} día${j.days === 1 ? '' : 's'} · incluye la hoja “Resumen por horario”</span></div>
      </div>`;
    } catch (e) { $('#status').textContent = ''; $('#out').innerHTML = `<div class="errmsg">${esc(e.message)}</div>`; }
    finally { $('#go').disabled = !file && !extras.length; }
  });
})();
