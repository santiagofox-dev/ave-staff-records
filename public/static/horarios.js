/* Comidas por horario: upload an Excel, get it back with "Tipo de comida" per registration time */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('es-MX');
  const LABELS = ['Desayuno', 'Comida', 'Cena', 'Colación', 'TT', 'Fuera de horario'];
  let file = null;
  const pick = f => { file = f || null; $('#dropTxt').innerHTML = file ? `<b>${esc(file.name)}</b><br><span class="muted">${(file.size / 1024).toFixed(0)} KB · listo</span>` : '<b>Elige o arrastra el Excel</b><br><span class="muted">.xlsx, hasta 30 MB</span>'; $('#go').disabled = !file; $('#out').innerHTML = ''; };
  $('#file').addEventListener('change', e => pick(e.target.files[0]));
  const drop = $('#drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]); });
  $('#go').addEventListener('click', async () => {
    if (!file) return;
    $('#go').disabled = true; $('#status').textContent = 'Leyendo el Excel…'; $('#out').innerHTML = '';
    try {
      const fd = new FormData(); fd.append('file', file);
      const r = await fetch('/api/meals/horarios', { method: 'POST', body: fd, credentials: 'same-origin' });
      if (r.status === 401) { location.href = '/login?next=' + encodeURIComponent(location.pathname); return; }
      const j = await r.json().catch(() => ({ error: 'Respuesta inesperada del servidor.' }));
      if (!r.ok) throw new Error(j.error || 'No se pudo procesar.');
      $('#status').textContent = '';
      const sheetRows = j.sheets.map(s => `<tr><td>${esc(s.name)}<br><span class="muted small">hora en “${esc(s.column)}”</span></td>${LABELS.map(l => `<td>${fmt(s.counts[l])}</td>`).join('')}<td><b>${fmt(s.rows)}</b></td></tr>`).join('');
      $('#out').innerHTML = `<div class="res">
        <div class="tot">${LABELS.map(l => `<div><b>${fmt(j.totals[l])}</b><span>${esc(l)}</span></div>`).join('')}</div>
        ${j.totals['Fuera de horario'] ? `<div class="warnmsg">${fmt(j.totals['Fuera de horario'])} registros quedaron fuera de los horarios; van marcados en rojo en el Excel.</div>` : ''}
        ${j.noTime ? `<div class="warnmsg">${fmt(j.noTime)} filas no tienen hora; van como “Sin hora”.</div>` : ''}
        <div class="scroll"><table class="sh"><thead><tr><th>Hoja</th>${LABELS.map(l => `<th>${esc(l)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${sheetRows}</tbody></table></div>
        <div class="hrow"><a class="btn primary" href="/api/meals/horarios/${encodeURIComponent(j.token)}">Descargar Excel con tipo de comida</a><span class="muted small">${fmt(j.rows)} registros · ${fmt(j.days)} día${j.days === 1 ? '' : 's'} · incluye la hoja “Resumen por horario”</span></div>
      </div>`;
    } catch (e) { $('#status').textContent = ''; $('#out').innerHTML = `<div class="errmsg">${esc(e.message)}</div>`; }
    finally { $('#go').disabled = !file; }
  });
})();
