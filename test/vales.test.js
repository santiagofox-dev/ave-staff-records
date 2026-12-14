'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const ExcelJS = require('exceljs');
const { Books } = require('../acc/core');
const PR = require('../acc/payroll');
const VA = require('../acc/vales');

/* Made-up people only. Lista de raya: despensa 250 each; card lists in the Toka / Si Vale report layouts. */
const H = ['Código', 'Empleado', 'Sueldo', 'Bono de Despensa', '*TOTAL* *PERCEPCIONES*', 'I.S.R. (mes)', '*TOTAL* *DEDUCCIONES*', '*NETO*'];
const e = (code, name) => [code, name, 1000, 250, 1000, 100, 100, 900];
const RAYA = [['CONTPAQi'], ['Nóminas®', 'GRUPO DE PRUEBA'], [null, 'Lista de Raya (forma tabular)', null, null, null, null, 'Fecha: 03/Dic/2026'],
  [null, 'Periodo 49 al 49 Semanal del 23/11/2026 al 29/11/2026'], H,
  ['Departamento 1 MONCLOVA'], e('001', 'PRUEBA UNO ANA'), e('002', 'PRUEBA DOS LUIS'),
  ['Departamento 4 JUAREZ'], e('010', 'MUESTRA TRES ROSA ELENA'), e('011', 'MUESTRA CUATRO JUAN'), e('012', 'NUEVO SIN TARJETA PEDRO')];
async function book(rows, name = 'S') { const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(name); rows.forEach(r => ws.addRow(r)); return wb; }

test('vales: cada quien a su tarjeta (Si Vale en Monclova, Toka en las demás) con los archivos de cada empresa', async () => {
  const b = new Books(fs.mkdtempSync(path.join(os.tmpdir(), 'vales-')));
  const PAY = b.payroll = PR(b), V = VA(b, PAY);
  const raya = V.detect(await book(RAYA)); assert.strictEqual(raya.kind, 'raya');
  const id = PAY.load(raya.rows, 'raya.xlsx', null, 't').period.id;
  const toka = V.detect(await book([['© Toka'], ['Acciones', 'Número de empleado', 'Folio de pedido', 'Nómina', 'Tarjeta', 'Tipo de _Tarjeta', 'EMBOSADO', 'BENEFICIARIO', 'VEHÍCULO', 'Producto'],
    [null, 1, 1, 2, '5064****1111', 'TITULAR', '', 'LUIS PRUEBA DOS', null, 'TOKA DESPENSA CHIP'],
    [null, 2, 1, 11, '5064****2222', 'TITULAR', '', 'JUAN MUESTRA CUATRO', null, 'TOKA DESPENSA CHIP'],
    [null, 3, 1, 'TR_77', '5064****3333', 'TITULAR', '', 'ROSA ELENA MUESTRA TRES', null, 'TOKA DESPENSA CHIP']]));
  assert.strictEqual(toka.kind, 'toka');
  const siv = V.detect(await book([[], ['Lugar de Entrega', 'Num. Producto', 'IUT', 'Nro. Tarjeta', 'Nombre', 'No. Empleado/Ref.', 'Fecha Creación', 'IMPORTE '],
    ['00001', '88', 'IUT-A', '****1', 'ANA ', 1, '', 0], ['00001', '88', 'IUT-B', '****2', 'LUIS ', 2, '', 0]]));
  assert.strictEqual(siv.kind, 'sivale');
  await V.saveFile(toka, 'toka.xlsx', null, 't'); await V.saveFile(siv, 'siv.xlsx', null, 't');
  const B = V.build(id);
  assert.deepStrictEqual(B.sivale.rows.map(r => [r.code, r.iut, r.monto]), [['001', 'IUT-A', 250], ['002', 'IUT-B', 250]]); // Monclova uses Si Vale even with a Toka card
  assert.deepStrictEqual(B.toka.rows.map(r => [r.code, r.nomina]), [['011', '11'], ['010', '77']]);                      // 010's card is under an old number
  assert.deepStrictEqual(B.none.map(r => r.code), ['012']);
  assert.strictEqual(B.toka.total, 500); assert.strictEqual(B.sivale.total, 500);
  const t = V.tokaXlsx(id), rows = []; t.wb.worksheets[0].eachRow(r => rows.push(r.values.slice(1)));
  assert.deepStrictEqual(rows, [['ID', 'NOMINA', 'MONTO', 'PRODUCTO'], [30217, 11, 250, 'EASYVALE CHIP'], [30217, 77, 250, 'EASYVALE CHIP']]);
  const s = await V.sivaleXlsx(id), srows = []; s.wb.worksheets[0].eachRow((r, i) => { if (i >= 6) srows.push(r.values.slice(1, 4)); });
  assert.deepStrictEqual(srows, [['NOMBRE', 'IUT', 'MONTO DEPÓSITO'], ['ANA', 'IUT-A', 250], ['LUIS', 'IUT-B', 250]]);
});
