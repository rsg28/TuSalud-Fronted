/* eslint-disable no-console */
const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');

/** Nombres de ejemplo (≥40) para generar Excels de prueba; no depende del backend. */
const EJEMPLO_NOMBRES_EXAMENES = [
  'Hemograma completo', 'Glucosa en ayunas', 'Creatinina', 'Perfil lipídico', 'TGO', 'TGP',
  'Urea', 'BUN', 'Ácido úrico', 'TSH', 'T4 libre', 'Orina completa', 'EKG en reposo',
  'Radiografía de tórax PA', 'Audiometría', 'Espirometría', 'Visión de colores', 'Agudeza visual',
  'Examen físico ocupacional', 'Antígeno prostático PSA', 'VDRL', 'HIV', 'Hepatitis B',
  'Hepatitis C', 'Coprocultivo', 'Coprológico', 'Test de Ishihara', 'Campimetría', 'Test de Romberg',
  'Rayos X lumbar AP y LAT', 'Electrolitos séricos', 'Ferritina', 'Vitamina B12', 'Folate',
  'Test de Cooper modificado', 'Curva de tolerancia a la glucosa', 'Perfil hepático',
  'Perfil renal', 'Examen oftalmológico', 'Test de audiometría vocal', 'Prueba de esfuerzo',
  'Radiografía de rodillas', 'Densitometría ósea', 'Marcadores tumorales CEA', 'PSA total',
  'Colesterol HDL', 'Triglicéridos', 'Examen psicosensométrico',
];

function toMoney(n) {
  return Math.round(Number(n) * 100) / 100;
}

function applyHeaderCellStyle(cell) {
  cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0EA5E9' } }; // sky-500
  cell.border = {
    top: { style: 'thin', color: { argb: 'FF0F172A' } },
    left: { style: 'thin', color: { argb: 'FF0F172A' } },
    bottom: { style: 'thin', color: { argb: 'FF0F172A' } },
    right: { style: 'thin', color: { argb: 'FF0F172A' } },
  };
}

function applyDataCellStyle(cell) {
  cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  };
}

function addTitleBlock(ws, opts) {
  const { title, subtitle, accentArgb = 'FF10B981' } = opts;
  ws.mergeCells('A1:H1');
  ws.getCell('A1').value = title;
  ws.getCell('A1').font = { bold: true, size: 20, color: { argb: 'FF0F172A' } };
  ws.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 32;

  ws.mergeCells('A2:H2');
  ws.getCell('A2').value = subtitle;
  ws.getCell('A2').font = { italic: true, size: 12, color: { argb: 'FF334155' } };
  ws.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 20;

  ws.mergeCells('A3:H3');
  ws.getCell('A3').value = 'Tip: puedes reordenar columnas; el sistema detecta por nombre.';
  ws.getCell('A3').font = { size: 11, color: { argb: 'FF475569' } };
  ws.getCell('A3').alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(3).height = 18;

  // Accent bar
  ws.mergeCells('A4:H4');
  const bar = ws.getCell('A4');
  bar.value = '';
  bar.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentArgb } };
  ws.getRow(4).height = 6;
}

function setNiceColumns(ws, columns) {
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width }));
}

function buildMedicalRows(examenesExistentes, opts) {
  const { conCotizacion } = opts;
  // Repartimos 36 exámenes (mayoría existentes) + 6 no existentes.
  const existentes = examenesExistentes.slice(0, 36);
  const noExistentes = [
    'Hemograma ultra avanzado (NO EXISTE)',
    'Resonancia cuántica de columna (NO EXISTE)',
    'Perfil metabólico intergaláctico (NO EXISTE)',
    'Test de vitamina X-99 (NO EXISTE)',
    'Electrocardiograma 128 derivadas (NO EXISTE)',
    'Radiografía de tórax PA - OIT 2027 (NO EXISTE)',
  ];
  const pool = [...existentes, ...noExistentes];

  const empleados = [
    { dni: '70123456', nombre: 'María Fernanda López', cargo: 'Operaria', area: 'Producción' },
    { dni: '70987654', nombre: 'José Luis Ramírez', cargo: 'Supervisor', area: 'Operaciones' },
    { dni: '71234567', nombre: 'Ana Paula Sánchez', cargo: 'Administrativa', area: 'Recursos Humanos' },
    { dni: '72345678', nombre: 'Carlos Alberto Torres', cargo: 'Conductor', area: 'Logística' },
    { dni: '73456789', nombre: 'Lucía Valeria Pérez', cargo: 'Analista', area: 'Calidad' },
    { dni: '74567890', nombre: 'Miguel Ángel Rojas', cargo: 'Técnico', area: 'Mantenimiento' },
    { dni: '75678901', nombre: 'Rosa Milagros Castro', cargo: 'Asistente', area: 'Compras' },
    { dni: '76789012', nombre: 'Diego Sebastián Flores', cargo: 'Operador', area: 'Planta' },
    { dni: '77890123', nombre: 'Paola Andrea Medina', cargo: 'Jefa de turno', area: 'Producción' },
    { dni: '78901234', nombre: 'Javier Eduardo Núñez', cargo: 'Seguridad', area: 'HSE' },
  ];

  // Cada empleado con 4 exámenes (algunos repetidos) → en total 40 asignaciones, con >30 nombres distintos.
  const rows = [];
  for (let i = 0; i < empleados.length; i++) {
    const base = empleados[i];
    const idx = i * 4;
    const e1 = pool[(idx + 0) % pool.length];
    const e2 = pool[(idx + 1) % pool.length];
    const e3 = pool[(idx + 2) % pool.length];
    const e4 = pool[(idx + 3) % pool.length];
    if (conCotizacion) {
      const p1 = toMoney(12 + (i % 5) * 2);
      const p2 = toMoney(18 + (i % 4) * 3);
      const p3 = toMoney(8 + (i % 6) * 1.5);
      rows.push({
        dni: base.dni,
        nombre: base.nombre,
        cargo: base.cargo,
        area: base.area,
        examen1: e1,
        precio1: p1,
        examen2: e2,
        precio2: p2,
        examen3: e3,
        precio3: p3,
        // extra: un 4to examen sin precio (igual se detecta cotización por los pares)
        examen4: e4,
      });
    } else {
      rows.push({
        dni: base.dni,
        nombre: base.nombre,
        cargo: base.cargo,
        area: base.area,
        examenes: [e1, e2, e3, e4].join('; '),
      });
    }
  }
  return { rows, noExistentes };
}

async function createMedicalXlsx(outPath, seedSqlPath, opts) {
  const seedSql = fs.readFileSync(seedSqlPath, 'utf8');
  const examenesExistentes = extractExamenesFromSeedSql(seedSql);
  if (examenesExistentes.length < 40) {
    throw new Error(`No pude extraer suficientes exámenes del seed SQL. Encontré: ${examenesExistentes.length}`);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'TuSalud';
  wb.created = new Date();

  const ws = wb.addWorksheet('Empleados', {
    views: [{ state: 'frozen', ySplit: 5 }],
    properties: { defaultRowHeight: 18 },
  });

  addTitleBlock(ws, {
    title: opts.conCotizacion ? 'Ejemplo (Excel) - Pedido con cotización' : 'Ejemplo (Excel) - Pedido sin cotización',
    subtitle: 'Archivo de prueba para la pantalla “Realizar pedido” (Cliente)',
    accentArgb: opts.conCotizacion ? 'FF7C3AED' : 'FF10B981', // purple / emerald
  });

  const { rows, noExistentes } = buildMedicalRows(examenesExistentes, opts);

  let columns;
  if (opts.conCotizacion) {
    columns = [
      { header: 'DNI', key: 'dni', width: 14 },
      { header: 'Nombre completo', key: 'nombre', width: 26 },
      { header: 'Cargo', key: 'cargo', width: 18 },
      { header: 'Área', key: 'area', width: 16 },
      { header: 'Examen 1', key: 'examen1', width: 38 },
      { header: 'Precio 1', key: 'precio1', width: 12 },
      { header: 'Examen 2', key: 'examen2', width: 38 },
      { header: 'Precio 2', key: 'precio2', width: 12 },
      { header: 'Examen 3', key: 'examen3', width: 38 },
      { header: 'Precio 3', key: 'precio3', width: 12 },
      { header: 'Examen 4', key: 'examen4', width: 38 },
    ];
  } else {
    columns = [
      { header: 'Documento', key: 'dni', width: 14 },
      { header: 'Empleado', key: 'nombre', width: 26 },
      { header: 'Puesto', key: 'cargo', width: 18 },
      { header: 'Departamento', key: 'area', width: 16 },
      { header: 'Exámenes', key: 'examenes', width: 64 },
    ];
  }

  const headerRowIndex = 5;
  // Put headers at row 5 (after title block)
  const headerRow = ws.getRow(headerRowIndex);
  columns.forEach((c, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = c.header;
    applyHeaderCellStyle(cell);
  });
  headerRow.height = 26;

  // Data
  for (let i = 0; i < rows.length; i++) {
    const excelRow = ws.getRow(headerRowIndex + 1 + i);
    columns.forEach((c, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      cell.value = rows[i][c.key] ?? '';
      applyDataCellStyle(cell);
      if (String(c.header).toLowerCase().includes('precio')) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '"S/ "0.00';
      }
    });
    excelRow.height = 20;
    // zebra
    if (i % 2 === 0) {
      columns.forEach((_, colIdx) => {
        const cell = excelRow.getCell(colIdx + 1);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }; // slate-50
      });
    }
  }

  // Autofilter
  ws.autoFilter = {
    from: { row: headerRowIndex, column: 1 },
    to: { row: headerRowIndex, column: columns.length },
  };

  // Note box with “no existentes”
  const noteStartRow = headerRowIndex + 1 + rows.length + 2;
  const noteCols = Math.min(8, columns.length);
  ws.mergeCells(noteStartRow, 1, noteStartRow, noteCols);
  const noteTitle = ws.getCell(noteStartRow, 1);
  noteTitle.value = 'Notas de prueba';
  noteTitle.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
  noteTitle.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(noteStartRow).height = 22;

  ws.mergeCells(noteStartRow + 1, 1, noteStartRow + 4, noteCols);
  const note = ws.getCell(noteStartRow + 1, 1);
  note.value =
    'Este archivo incluye >30 exámenes en total. Algunos fueron intencionalmente inventados para probar la alerta de "exámenes no encontrados".\n\n' +
    'Exámenes no existentes (deberían aparecer en la alerta):\n- ' +
    noExistentes.join('\n- ');
  note.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
  note.font = { size: 11, color: { argb: 'FF334155' } };
  note.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } }; // emerald-50
  note.border = {
    top: { style: 'thin', color: { argb: 'FF10B981' } },
    left: { style: 'thin', color: { argb: 'FF10B981' } },
    bottom: { style: 'thin', color: { argb: 'FF10B981' } },
    right: { style: 'thin', color: { argb: 'FF10B981' } },
  };
  ws.getRow(noteStartRow + 1).height = 90;

  // Column widths
  ws.columns = columns.map((c) => ({ key: c.key, width: c.width }));

  await wb.xlsx.writeFile(outPath);
}

async function createIrrelevantSalesXlsx(outPath) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TuSalud';
  wb.created = new Date();

  const ws = wb.addWorksheet('Ventas', {
    views: [{ state: 'frozen', ySplit: 4 }],
    properties: { defaultRowHeight: 18 },
  });

  addTitleBlock(ws, {
    title: 'Reporte de ventas (Supermercado) - Ejemplo NO relacionado',
    subtitle: 'Este archivo debería ser rechazado por el importador de pedidos médicos',
    accentArgb: 'FFF97316', // orange-500
  });

  const columns = [
    { header: 'Fecha', key: 'fecha', width: 12 },
    { header: 'Tienda', key: 'tienda', width: 16 },
    { header: 'SKU', key: 'sku', width: 12 },
    { header: 'Producto', key: 'producto', width: 28 },
    { header: 'Categoría', key: 'categoria', width: 16 },
    { header: 'Unidades', key: 'unidades', width: 10 },
    { header: 'Precio unitario', key: 'precio', width: 14 },
    { header: 'Total', key: 'total', width: 14 },
  ];

  const headerRowIndex = 5;
  const headerRow = ws.getRow(headerRowIndex);
  columns.forEach((c, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = c.header;
    applyHeaderCellStyle(cell);
    // change header color to orange-ish for variety
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF97316' } };
  });
  headerRow.height = 26;

  const data = [
    { fecha: '2026-03-01', tienda: 'Sucursal Lima', sku: 'ARZ-001', producto: 'Arroz 1kg', categoria: 'Abarrotes', unidades: 120, precio: 3.8, total: 456 },
    { fecha: '2026-03-01', tienda: 'Sucursal Lima', sku: 'LEC-002', producto: 'Leche 1L', categoria: 'Lácteos', unidades: 85, precio: 4.2, total: 357 },
    { fecha: '2026-03-02', tienda: 'Sucursal Cusco', sku: 'PAN-010', producto: 'Pan integral', categoria: 'Panadería', unidades: 64, precio: 6.5, total: 416 },
    { fecha: '2026-03-02', tienda: 'Sucursal Arequipa', sku: 'FRU-120', producto: 'Manzana (kg)', categoria: 'Frutas', unidades: 42, precio: 5.9, total: 248 },
    { fecha: '2026-03-03', tienda: 'Sucursal Lima', sku: 'BEB-404', producto: 'Gaseosa 2.25L', categoria: 'Bebidas', unidades: 33, precio: 9.5, total: 313.5 },
  ];

  for (let i = 0; i < data.length; i++) {
    const r = ws.getRow(headerRowIndex + 1 + i);
    columns.forEach((c, colIdx) => {
      const cell = r.getCell(colIdx + 1);
      cell.value = data[i][c.key] ?? '';
      applyDataCellStyle(cell);
      if (c.key === 'precio' || c.key === 'total') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '"S/ "0.00';
      }
      if (c.key === 'unidades') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }
    });
    r.height = 20;
    if (i % 2 === 0) {
      columns.forEach((_, colIdx) => {
        const cell = r.getCell(colIdx + 1);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF7ED' } }; // orange-50
      });
    }
  }

  ws.autoFilter = {
    from: { row: headerRowIndex, column: 1 },
    to: { row: headerRowIndex, column: columns.length },
  };

  ws.columns = columns.map((c) => ({ key: c.key, width: c.width }));

  await wb.xlsx.writeFile(outPath);
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const ejemplosDir = path.join(root, 'ejemplos-archivos-importacion');

  if (!fs.existsSync(ejemplosDir)) {
    throw new Error(`No existe la carpeta: ${ejemplosDir}`);
  }

  const out1 = path.join(ejemplosDir, 'ejemplo_excel_pedido_sin_cotizacion.xlsx');
  const out2 = path.join(ejemplosDir, 'ejemplo_excel_pedido_con_cotizacion.xlsx');
  const out3 = path.join(ejemplosDir, 'ejemplo_excel_datos_ajenos_supermercado.xlsx');

  console.log('Generando:', out1);
  await createMedicalXlsx(out1, { conCotizacion: false });
  console.log('Generando:', out2);
  await createMedicalXlsx(out2, { conCotizacion: true });
  console.log('Generando:', out3);
  await createIrrelevantSalesXlsx(out3);

  console.log('OK: archivos .xlsx generados en', ejemplosDir);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

