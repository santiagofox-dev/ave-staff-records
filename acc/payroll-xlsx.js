'use strict';
/* Excel of one payroll week: cost per plant and the employees with their totals. */
const ExcelJS = require('exceljs');

const MONEY = '#,##0.00';
function header(ws) {
  const r = ws.getRow(1);
  r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  r.alignment = { vertical: 'middle', wrapText: true }; r.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}
const COLS = [
  { header: 'Percepciones', key: 'perc', width: 14, style: { numFmt: MONEY } },
  { header: 'Fuera del neto (vales)', key: 'fuera', width: 13, style: { numFmt: MONEY } },
  { header: 'Deducciones', key: 'ded', width: 13, style: { numFmt: MONEY } },
  { header: 'Neto pagado', key: 'neto', width: 14, style: { numFmt: MONEY } },
  { header: 'Cuotas patronales', key: 'obl', width: 14, style: { numFmt: MONEY } },
  { header: 'Costo empresa', key: 'cost', width: 15, style: { numFmt: MONEY } },
];

module.exports = function payrollXlsx(per) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Grupo AVE'; wb.created = new Date();
  const ws = wb.addWorksheet('Por planta');
  ws.columns = [{ header: 'Departamento', key: 'name', width: 26 }, { header: 'Planta en Contabilidad', key: 'plantLabel', width: 28 }, { header: 'Empleados', key: 'people', width: 10 }, ...COLS];
  for (const d of per.depts) ws.addRow(d);
  const t = ws.addRow({ name: 'Total', ...per.totals }); t.font = { bold: true }; t.border = { top: { style: 'thin' } };
  header(ws);
  ws.addRow([]);
  ws.addRow([`Nómina ${per.kind} ${per.periodNo || ''} del ${per.from.split('-').reverse().join('/')} al ${per.to.split('-').reverse().join('/')}. Costo empresa = percepciones + lo pagado fuera del neto (${(per.outsideNames || []).join(', ') || 'nada'}) + cuotas patronales (IMSS, SAR, Infonavit, 2% estatal).`]).font = { italic: true, color: { argb: 'FF666666' } };

  const we = wb.addWorksheet('Empleados');
  we.columns = [{ header: 'Código', key: 'code', width: 9 }, { header: 'Empleado', key: 'name', width: 36 }, { header: 'Departamento', key: 'dept', width: 22 }, { header: 'Planta', key: 'plant', width: 22 }, ...COLS];
  for (const e of per.employees) we.addRow(e);
  header(we); we.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: we.columnCount } };

  const wc = wb.addWorksheet('Conceptos');
  wc.columns = [{ header: 'Tipo', key: 'g', width: 14 }, { header: 'Concepto', key: 'name', width: 40 }, { header: 'Total', key: 'total', width: 15, style: { numFmt: MONEY } }];
  const G = { P: 'Percepción', D: 'Deducción', O: 'Obligación' };
  for (const c of per.concepts || []) wc.addRow({ g: G[c.group], name: c.name, total: c.total });
  header(wc);
  return wb;
};
