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

module.exports = { build, trainingState };
