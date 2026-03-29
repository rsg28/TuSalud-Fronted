/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

async function excelToCsv(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) return '';
  const escape = (val) => {
    if (val === null || val === undefined) return '';
    const s = String(val);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [];
  ws.eachRow((row) => {
    const maxCol = Math.max(row.columnCount, row.actualCellCount);
    const cells = [];
    for (let c = 1; c <= maxCol; c++) {
      const v = row.getCell(c).value;
      let t = v;
      if (v && typeof v === 'object' && 'richText' in v) {
        t = v.richText.map((x) => x.text).join('');
      } else if (v && typeof v === 'object' && 'text' in v) {
        t = v.text;
      } else if (v && typeof v === 'object' && 'result' in v) {
        t = v.result;
      }
      cells.push(escape(t));
    }
    lines.push(cells.join(','));
  });
  return lines.join('\n');
}

// Simple transpile-free import: parseEmpleadosFile is TS; we re-implement a tiny require via ts-node is not installed.
// Instead, we load the built JS if it exists; fallback: just show CSV preview.
function tryLoadParser() {
  try {
    // In some setups, TS is not directly require-able. This script is best-effort.
    // eslint-disable-next-line import/no-dynamic-require, global-require
    return require(path.join(__dirname, '..', 'dist', 'utils', 'parseEmpleadosFile.js'));
  } catch {
    return null;
  }
}

async function main() {
  const ejemplosDir = path.join(__dirname, '..', 'ejemplos-archivos-importacion');
  const files = [
    'ejemplo_excel_pedido_sin_cotizacion.xlsx',
    'ejemplo_excel_pedido_con_cotizacion.xlsx',
    'ejemplo_excel_datos_ajenos_supermercado.xlsx',
  ];

  const parserModule = tryLoadParser();
  if (!parserModule?.parseEmpleadosFile) {
    console.log('Parser JS no disponible (OK). CSV previews:');
    for (const f of files) {
      const p = path.join(ejemplosDir, f);
      const buf = fs.readFileSync(p);
      const csv = await excelToCsv(buf);
      console.log('\n==', f, '==');
      console.log(csv.split('\n').slice(0, 8).join('\n'));
    }
    return;
  }

  const { parseEmpleadosFile } = parserModule;
  for (const f of files) {
    const p = path.join(ejemplosDir, f);
    const buf = fs.readFileSync(p);
    const csv = await excelToCsv(buf);
    const res = parseEmpleadosFile(csv);
    console.log('\n==', f, '==');
    console.log({ empleados: res.empleados.length, mensajes: res.mensajes });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

