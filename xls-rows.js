'use strict';
/* Reads an old Excel 97-2003 (.xls) file and prints its first sheet as JSON rows (arrays of cell values).
   Always run as its own short-lived process with a time limit (see xlsToXlsx in vacaciones.js): the xls reader
   (SheetJS 0.18.5, the last one on npm) has known issues with maliciously crafted files, so it never runs inside the
   app; a bad file can at most break this throwaway process. Only cell values come back. */
const XLSX = require('xlsx');
const wb = XLSX.readFile(process.argv[2], { cellDates: true, cellFormula: false, cellHTML: false, cellStyles: false, cellNF: false, sheetRows: 20000 });
const ws = wb.Sheets[wb.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
const clean = v => v instanceof Date ? { d: v.toISOString() } : typeof v === 'number' || typeof v === 'boolean' ? v : v == null ? null : String(v).slice(0, 2000);
process.stdout.write(JSON.stringify(rows.slice(0, 20000).map(r => Array.from(r || []).slice(0, 200).map(clean))));
