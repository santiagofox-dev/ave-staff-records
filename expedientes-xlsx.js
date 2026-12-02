'use strict';
/* Resumen de Expedientes de personal en Excel: una hoja de resumen por planta, una fila por empleado con sus datos,
   vacaciones, capacitaciones, uniforme y documentos, y una hoja con todas las capacitaciones. */
const ExcelJS = require('exceljs');
const VAC = require('./public/static/vac.js');

const UNI = [['camisa', 'Camisa'], ['pantalon', 'Pantalón'], ['zapatos', 'Zapatos']];
const UNI_LABEL = { '': 'Pendiente', pedido: 'Pedido', entregado: 'Entregado' };
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const asDate = s => (YMD.test(s || '') ? new Date(s + 'T12:00:00Z') : null);
const daysTo = (s, today) => Math.round((Date.parse(s + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 864e5);
const notEmployee = e => /no es empleado/i.test(e.name || '');

function trainingState(t, today, warn = 30) {
  if (!YMD.test(t.expires || '')) return t.done ? 'Sin vencimiento' : 'Sin fecha';
  const n = daysTo(t.expires, today);
  return n < 0 ? 'Vencida' : n <= warn ? 'Por vencer' : 'Vigente';
}

function styleHeader(ws) {
  const r = ws.getRow(1);
  r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  r.alignment = { vertical: 'middle', wrapText: true };
  r.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (ws.rowCount > 1) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
}

/** employees: all records; opts.bajas = include people marked as baja. Returns an ExcelJS workbook. */
function build(employees, today, opts = {}) {
  const list = employees.filter(e => !notEmployee(e) && (opts.bajas || e.status !== 'baja'))
    .sort((a, b) => (a.status === 'baja') - (b.status === 'baja') || (a.site || '').localeCompare(b.site || '', 'es') || (a.name || '').localeCompare(b.name || '', 'es'));
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Grupo AVE'; wb.created = new Date();

  const rs = wb.addWorksheet('Resumen', { properties: { tabColor: { argb: 'FF1F3A5F' } } }); // filled after Personal
  /* Personal */
  const ws = wb.addWorksheet('Personal');
  ws.columns = [
    { header: 'No. empleado', key: 'number', width: 12 },
    { header: 'Nombre', key: 'name', width: 34 },
    { header: 'Puesto', key: 'position', width: 20 },
    { header: 'Planta', key: 'site', width: 18 },
    { header: 'Estatus', key: 'status', width: 10 },
    { header: 'Fecha de baja', key: 'bajaDate', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Fecha de ingreso', key: 'hire', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Antigüedad', key: 'seniority', width: 14 },
    { header: 'Cumpleaños', key: 'birthday', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Teléfono', key: 'phone', width: 14 },
    { header: 'Contacto de emergencia', key: 'emerg', width: 26 },
    { header: 'CURP', key: 'curp', width: 20 },
    { header: 'RFC', key: 'rfc', width: 15 },
    { header: 'NSS', key: 'nss', width: 13 },
    { header: 'Tipo de contrato', key: 'contractType', width: 14 },
    { header: 'Dirección', key: 'address', width: 32 },
    { header: 'Vacaciones disponibles', key: 'vacBalance', width: 12, style: { numFmt: '0.0' } },
    { header: 'Próximo aniversario', key: 'nextAnniv', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Días que gana en ese aniversario', key: 'nextDays', width: 12 },
    { header: 'Días por vencer', key: 'expDays', width: 10, style: { numFmt: '0.0' } },
    { header: 'Vencen el', key: 'expDate', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Faltas sin justificar', key: 'faltas', width: 10 },
    { header: 'Capacitaciones', key: 'trainings', width: 10 },
    { header: 'Vencidas', key: 'expired', width: 9 },
    { header: 'Por vencer (30 días)', key: 'expiring', width: 10 },
    ...UNI.map(([k, l]) => ({ header: l, key: 'u_' + k, width: 11 })),
    { header: 'Documentos', key: 'docs', width: 11 },
    { header: 'Notas', key: 'notes', width: 40 },
  ];
  const bySite = new Map();
  for (const e of list) {
    const s = VAC.summary(e, today), tr = e.trainings || [];
    const st = tr.map(t => trainingState(t, today));
    const expired = st.filter(x => x === 'Vencida').length, expiring = st.filter(x => x === 'Por vencer').length;
    const hasHire = YMD.test(e.hire || '') && e.hire <= today;
    const row = {
      number: e.number || '', name: e.name || '', position: e.position || '', site: e.site || '',
      status: e.status === 'baja' ? 'Baja' : 'Activo', bajaDate: asDate(e.bajaDate),
      hire: asDate(e.hire), seniority: hasHire ? `${s.years} año${s.years === 1 ? '' : 's'} ${s.months} mes${s.months === 1 ? '' : 'es'}` : '',
      birthday: asDate(e.birthday), phone: e.phone || '', emerg: e.emerg || '',
      curp: e.curp || '', rfc: e.rfc || '', nss: e.nss || '', contractType: e.contractType || '', address: e.address || '',
      vacBalance: s.balance == null ? null : s.balance, nextAnniv: asDate(s.nextAnniversary), nextDays: s.nextDays,
      expDays: s.nextExpiry ? s.nextExpiry.days : null, expDate: s.nextExpiry ? asDate(s.nextExpiry.date) : null,
      faltas: s.faltas || 0, trainings: tr.length, expired, expiring,
      docs: (e.docs || []).length, notes: e.notes || '',
    };
    for (const [k] of UNI) { const u = (e.uniform && e.uniform[k]) || {}; row['u_' + k] = UNI_LABEL[u.status || ''] + (u.size ? ` (${u.size})` : ''); }
    const r = ws.addRow(row);
    if (expired) r.getCell('expired').font = { bold: true, color: { argb: 'FFB42318' } };
    if (e.status === 'baja') r.font = { color: { argb: 'FF888888' } };

    if (e.status !== 'baja') {
      const key = e.site || '(Sin planta)';
      const g = bySite.get(key) || { site: key, people: 0, vac: 0, trainings: 0, expired: 0, expiring: 0, uni: 0, noDocs: 0 };
      g.people++; g.vac += s.balance || 0; g.trainings += tr.length; g.expired += expired; g.expiring += expiring;
      if (UNI.every(([k]) => ((e.uniform && e.uniform[k]) || {}).status === 'entregado')) g.uni++;
      if (!(e.docs || []).length) g.noDocs++;
      bySite.set(key, g);
    }
  }
  styleHeader(ws);

  /* Resumen por planta (first sheet) */
  rs.columns = [
    { header: 'Planta', key: 'site', width: 24 },
    { header: 'Empleados activos', key: 'people', width: 12 },
    { header: 'Días de vacaciones disponibles', key: 'vac', width: 14, style: { numFmt: '#,##0.0' } },
    { header: 'Capacitaciones', key: 'trainings', width: 13 },
    { header: 'Vencidas', key: 'expired', width: 10 },
    { header: 'Por vencer (30 días)', key: 'expiring', width: 12 },
    { header: 'Uniforme completo', key: 'uni', width: 12 },
    { header: 'Sin documentos', key: 'noDocs', width: 12 },
  ];
  const groups = [...bySite.values()].sort((a, b) => b.people - a.people || a.site.localeCompare(b.site, 'es'));
  for (const g of groups) rs.addRow({ ...g, vac: Math.round(g.vac * 10) / 10 });
  const tot = rs.addRow({ site: 'Total', ...Object.fromEntries(['people', 'vac', 'trainings', 'expired', 'expiring', 'uni', 'noDocs'].map(k => [k, Math.round(groups.reduce((a, g) => a + g[k], 0) * 10) / 10])) });
  tot.font = { bold: true }; tot.border = { top: { style: 'thin' } };
  styleHeader(rs); rs.autoFilter = undefined;
  rs.addRow([]);
  const note = rs.addRow([`Generado el ${today.split('-').reverse().join('/')}. ${opts.bajas ? 'La hoja Personal incluye bajas; el resumen cuenta solo activos.' : 'Solo empleados activos.'}`]);
  note.font = { italic: true, color: { argb: 'FF666666' } };

  /* Capacitaciones */
  const tc = wb.addWorksheet('Capacitaciones');
  tc.columns = [
    { header: 'No. empleado', key: 'number', width: 12 },
    { header: 'Nombre', key: 'name', width: 34 },
    { header: 'Planta', key: 'site', width: 18 },
    { header: 'Capacitación', key: 'training', width: 36 },
    { header: 'Realizada', key: 'done', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Vence', key: 'expires', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Días para vencer', key: 'days', width: 11 },
    { header: 'Estado', key: 'state', width: 14 },
  ];
  const rows = [];
  for (const e of list) if (e.status !== 'baja') for (const t of e.trainings || []) {
    rows.push({ number: e.number || '', name: e.name, site: e.site || '', training: t.name, done: asDate(t.done), expires: asDate(t.expires),
      days: YMD.test(t.expires || '') ? daysTo(t.expires, today) : null, state: trainingState(t, today), _k: t.expires || '9999' });
  }
  rows.sort((a, b) => a._k.localeCompare(b._k));
  for (const { _k, ...r } of rows) {
    const x = tc.addRow(r);
    if (r.state === 'Vencida') x.getCell('state').font = { bold: true, color: { argb: 'FFB42318' } };
    else if (r.state === 'Por vencer') x.getCell('state').font = { bold: true, color: { argb: 'FFB54708' } };
  }
  styleHeader(tc);
  return wb;
}

/* ---- Saldo de vacaciones por planta: a summary sheet and one sheet per selected plant (active staff only) ---- */
const NO_SITE = 'Sin planta';
const sheetName = (name, used) => {
  let base = String(name).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Planta', n = base, i = 2;
  while (used.has(n.toLowerCase())) { const suf = ` (${i++})`; n = base.slice(0, 31 - suf.length) + suf; }
  used.add(n.toLowerCase()); return n;
};
const r1 = x => Math.round((+x || 0) * 10) / 10;

/** plants: names as written in the expediente ('' or 'Sin planta' = no plant). Empty/missing = every plant. */
function buildVacaciones(employees, today, plants) {
  const want = plants && plants.length ? new Set(plants.map(p => (p === NO_SITE ? '' : p))) : null;
  const act = employees.filter(e => e.status !== 'baja' && !notEmployee(e) && (!want || want.has(e.site || '')));
  const groups = new Map();
  for (const e of act) { const k = e.site || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  const order = [...groups.keys()].sort((a, b) => (!a) - (!b) || a.localeCompare(b, 'es'));

  const wb = new ExcelJS.Workbook(); wb.creator = 'Grupo AVE'; wb.created = new Date();
  const used = new Set();
  const rs = wb.addWorksheet(sheetName('Resumen', used), { properties: { tabColor: { argb: 'FF1F3A5F' } } });
  rs.columns = [
    { header: 'Planta', key: 'site', width: 24 },
    { header: 'Empleados', key: 'people', width: 11 },
    { header: 'Días disponibles', key: 'balance', width: 12, style: { numFmt: '#,##0.0' } },
    { header: 'Promedio por empleado', key: 'avg', width: 12, style: { numFmt: '0.0' } },
    { header: 'Días que vencen en los próximos 90 días', key: 'soon', width: 16, style: { numFmt: '#,##0.0' } },
    { header: 'Días ya vencidos (no se dieron a tiempo)', key: 'expired', width: 16, style: { numFmt: '#,##0.0' } },
    { header: 'Días adelantados (saldo negativo)', key: 'advanced', width: 14, style: { numFmt: '#,##0.0' } },
    { header: 'Proporcional del año en curso', key: 'prop', width: 14, style: { numFmt: '#,##0.0' } },
    { header: 'Sin fecha de ingreso', key: 'noHire', width: 11 },
  ];
  const COLS = [
    { header: 'No. empleado', key: 'number', width: 12 },
    { header: 'Nombre', key: 'name', width: 34 },
    { header: 'Puesto', key: 'position', width: 20 },
    { header: 'Fecha de ingreso', key: 'hire', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Antigüedad', key: 'seniority', width: 14 },
    { header: 'Días del último aniversario', key: 'thisYear', width: 12 },
    { header: 'Saldo disponible', key: 'balance', width: 11, style: { numFmt: '0.0' } },
    { header: 'Próximos días en vencer', key: 'expDays', width: 11, style: { numFmt: '0.0' } },
    { header: 'Darlos antes de', key: 'takeBy', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Vencen el', key: 'expDate', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Días vencidos', key: 'expired', width: 10, style: { numFmt: '0.0' } },
    { header: 'Días adelantados', key: 'advanced', width: 11, style: { numFmt: '0.0' } },
    { header: 'Proporcional año en curso', key: 'prop', width: 12, style: { numFmt: '0.00' } },
    { header: 'Próximo aniversario', key: 'nextAnniv', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Días que gana', key: 'nextDays', width: 9 },
    { header: 'Días tomados (registrados)', key: 'used', width: 11, style: { numFmt: '0.0' } },
    { header: 'Faltas sin justificar', key: 'faltas', width: 10 },
    { header: 'Saldo del kárdex', key: 'kdx', width: 10, style: { numFmt: '0.0' } },
    { header: 'Fecha del kárdex', key: 'kdxDate', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Observaciones', key: 'obs', width: 34 },
  ];
  const tot = { people: 0, balance: 0, soon: 0, expired: 0, advanced: 0, prop: 0, noHire: 0 };
  const soonLimit = new Date(Date.parse(today + 'T12:00:00Z') + 90 * 864e5).toISOString().slice(0, 10);
  for (const site of order) {
    const label = site || NO_SITE;
    const ws = wb.addWorksheet(sheetName(label, used)); ws.columns = COLS;
    const g = { site: label, people: 0, balance: 0, soon: 0, expired: 0, advanced: 0, prop: 0, noHire: 0 };
    const people = groups.get(site).slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
    for (const e of people) {
      const s = VAC.summary(e, today), ok = s.balance != null;
      const op = s.opening, obs = [];
      if (!ok) obs.push(YMD.test(e.hire || '') ? 'Fecha de ingreso en el futuro' : 'Sin fecha de ingreso');
      else if (!s.years && !op) obs.push('Aún no cumple su primer año');
      if (s.advanced > 0) obs.push('Tomó días por adelantado');
      if (s.expired > 0) obs.push('Tiene días vencidos');
      if (s.takeBy && s.takeBy < today && s.nextExpiry) obs.push('Ya pasó la fecha para darle sus días');
      const row = ws.addRow({
        number: e.number || '', name: e.name || '', position: e.position || '', hire: asDate(e.hire),
        seniority: ok ? `${s.years} año${s.years === 1 ? '' : 's'} ${s.months} mes${s.months === 1 ? '' : 'es'}` : '',
        thisYear: ok ? s.thisYearDays : null, balance: ok ? s.balance : null,
        expDays: s.nextExpiry ? s.nextExpiry.days : null, takeBy: asDate(s.takeBy), expDate: s.nextExpiry ? asDate(s.nextExpiry.date) : null,
        expired: ok ? s.expired : null, advanced: ok ? s.advanced : null, prop: ok ? s.proportional : null,
        nextAnniv: asDate(s.nextAnniversary), nextDays: s.nextDays, used: ok ? s.used : null, faltas: s.faltas || 0,
        kdx: op ? +op.saldo : null, kdxDate: op ? asDate(op.date) : null, obs: obs.join('. '),
      });
      if (ok && s.balance < 0) row.getCell('balance').font = { bold: true, color: { argb: 'FFB42318' } };
      if (s.expired > 0) row.getCell('expired').font = { bold: true, color: { argb: 'FFB42318' } };
      g.people++;
      if (!ok) { g.noHire++; continue; }
      g.balance += s.balance; g.expired += s.expired; g.advanced += s.advanced; g.prop += s.proportional || 0;
      if (s.nextExpiry && s.nextExpiry.date <= soonLimit) g.soon += s.nextExpiry.days;
    }
    const n = ws.rowCount;
    const t = ws.addRow({ name: 'Total', balance: r1(g.balance), expired: r1(g.expired), advanced: r1(g.advanced), prop: r1(g.prop) });
    t.font = { bold: true }; t.border = { top: { style: 'thin' } };
    styleHeader(ws);
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: n, column: COLS.length } };
    rs.addRow({ ...g, balance: r1(g.balance), soon: r1(g.soon), expired: r1(g.expired), advanced: r1(g.advanced), prop: r1(g.prop), avg: g.people - g.noHire ? r1(g.balance / (g.people - g.noHire)) : null });
    for (const k of Object.keys(tot)) tot[k] += g[k];
  }
  const tr = rs.addRow({ site: 'Total', ...Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, r1(v)])), avg: tot.people - tot.noHire ? r1(tot.balance / (tot.people - tot.noHire)) : null });
  tr.font = { bold: true }; tr.border = { top: { style: 'thin' } };
  styleHeader(rs); rs.autoFilter = undefined;
  rs.addRow([]);
  rs.addRow([`Generado el ${today.split('-').reverse().join('/')}. Solo empleados activos. Saldo según el kárdex de CONTPAQi y la LFT (art. 76, 81 y 516): los días se dan dentro de 6 meses y vencen a los 18 meses del aniversario.`]).font = { italic: true, color: { argb: 'FF666666' } };
  if (!order.length) rs.addRow(['No hay empleados activos en las plantas elegidas.']);
  return wb;
}

module.exports = { build, buildVacaciones, trainingState };
