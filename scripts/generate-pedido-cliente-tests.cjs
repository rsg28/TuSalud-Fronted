/* eslint-disable no-console */
/**
 * Genera archivos Excel con el MISMO formato visual del template real del cliente
 * ("FORMATO DE SOLICITUD DE ATENCIÓN MÉDICO OCUPACIONAL"), pero con datos diseñados
 * para cubrir varios escenarios de prueba:
 *
 *   1) test_pedido_perfiles_globales.xlsx  → solo perfiles GLOBAL (visibles a todos)
 *   2) test_pedido_perfiles_empresa.xlsx   → perfiles PRIVADO de la empresa del cliente
 *   3) test_pedido_perfil_grupo.xlsx       → perfil PRIVADO de un GRUPO al que pertenece
 *   4) test_pedido_mixto_y_no_existentes.xlsx → mezcla todos los casos + perfiles inventados
 *                                              + perfil PRIVADO de OTRA empresa (no visible)
 *
 * Replica exactamente el formato del archivo de referencia:
 *  - Título grande "FORMATO DE SOLICITUD DE ATENCIÓN..." en B3:M4
 *  - Cabecera de empresa en filas 6-8 (RAZÓN SOCIAL, RUC, RESPONSABLE...)
 *  - Headers verdes (#92D050) en filas 10-11 con merges
 *  - Datos desde fila 13: N°, Puesto, Perfil, DNI, Nombres, PREOC/ANUAL/RETIRO/VISITA + Eval. Adicionales
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');

const OUT_DIR = 'C:/Users/rgome/OneDrive/Desktop/testeo/excel/pruebas_pedidos_cliente';

const COLOR = {
  headerGreen: 'FF92D050',
  titleBlack: 'FF000000',
  border: 'FF000000',
  zebra: 'FFF2F2F2',
};

/** ─────────────────────────────────────────────────────────────────────
 *  Estilos auxiliares
 *  ────────────────────────────────────────────────────────────────────*/
function thinBorder(argb = COLOR.border) {
  return {
    top: { style: 'thin', color: { argb } },
    left: { style: 'thin', color: { argb } },
    bottom: { style: 'thin', color: { argb } },
    right: { style: 'thin', color: { argb } },
  };
}

function styleTitle(cell) {
  cell.font = { name: 'Calibri', size: 18, bold: true, color: { argb: COLOR.titleBlack } };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
}

function styleHeader(cell) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.headerGreen } };
  cell.font = { name: 'Calibri', size: 8, bold: true, color: { argb: COLOR.titleBlack } };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.border = thinBorder();
}

function styleDataCell(cell, zebra) {
  cell.font = { name: 'Calibri', size: 9 };
  cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  cell.border = thinBorder('FFBFBFBF');
  if (zebra) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.zebra } };
}

function styleLabel(cell) {
  cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: COLOR.titleBlack } };
  cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  cell.border = thinBorder('FFBFBFBF');
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
}

/** ─────────────────────────────────────────────────────────────────────
 *  Construye la hoja con el layout EXACTO del template real
 *  ────────────────────────────────────────────────────────────────────*/
function buildSheet(ws, opts) {
  const { razonSocial, ruc, responsablePagos, telefonoPagos, responsableProg, fechaProg, filas } = opts;

  ws.views = [{ state: 'normal' }];

  // Anchos aproximados de columnas del template
  ws.columns = [
    { width: 3 },   // A
    { width: 5 },   // B  (N°)
    { width: 18 },  // C  Puesto (merge C:E)
    { width: 18 },  // D
    { width: 18 },  // E
    { width: 22 },  // F  Perfil
    { width: 11 },  // G  DNI
    { width: 28 },  // H  Nombres
    { width: 8 },   // I  PREOC
    { width: 8 },   // J  ANUAL
    { width: 8 },   // K  RETIRO
    { width: 8 },   // L  VISITA
    { width: 26 },  // M  EVALUACIONES ADICIONALES
  ];

  // Título B3:M4
  ws.mergeCells('B3:M4');
  styleTitle(ws.getCell('B3'));
  ws.getCell('B3').value = 'FORMATO DE SOLICITUD DE ATENCIÓN MÉDICO OCUPACIONAL';
  ws.getRow(3).height = 28;
  ws.getRow(4).height = 28;

  // Bloque empresa filas 6-8
  // Fila 6: RAZON SOCIAL | RUC
  ws.getCell('C6').value = 'RAZON SOCIAL:'; styleLabel(ws.getCell('C6'));
  ws.mergeCells('D6:F6'); ws.getCell('D6').value = razonSocial; styleLabel(ws.getCell('D6'));
  ws.getCell('I6').value = 'RUC:'; styleLabel(ws.getCell('I6'));
  ws.mergeCells('J6:L6'); ws.getCell('J6').value = ruc; styleLabel(ws.getCell('J6'));

  // Fila 7: RESPONSABLE DE PAGOS | TELEFONO
  ws.getCell('C7').value = 'RESPONSABLE DE PAGOS:'; styleLabel(ws.getCell('C7'));
  ws.mergeCells('D7:F7'); ws.getCell('D7').value = responsablePagos; styleLabel(ws.getCell('D7'));
  ws.getCell('I7').value = 'TELEFONO RESPONSABLE PAGOS:'; styleLabel(ws.getCell('I7'));
  ws.mergeCells('J7:L7'); ws.getCell('J7').value = telefonoPagos; styleLabel(ws.getCell('J7'));

  // Fila 8: RESPONSABLE DE PROGRAMACIÓN | FECHA PROG
  ws.getCell('C8').value = 'RESPONSABLE DE PROGRAMACIÓN:'; styleLabel(ws.getCell('C8'));
  ws.mergeCells('D8:F8'); ws.getCell('D8').value = responsableProg; styleLabel(ws.getCell('D8'));
  ws.getCell('I8').value = 'FECHA PROGRAMACION:'; styleLabel(ws.getCell('I8'));
  ws.mergeCells('J8:L8'); ws.getCell('J8').value = fechaProg; styleLabel(ws.getCell('J8'));

  // Cabecera tabla: filas 10 (super-header) y 11 (sub-header)
  // Fila 10: B "N°"(merge B10:B11), C-E "Puesto de trabajo" (merge), F "Perfil"(merge F10:F11),
  //   G "DNI"(merge G10:G11), H "Nombres Completos"(merge H10:H11), I-L "MARCAR CON X" (merge I10:L10), M "EVALUACIONES" (merge M10:M11)
  ws.mergeCells('B10:B11');
  ws.getCell('B10').value = 'N°';
  styleHeader(ws.getCell('B10'));

  ws.mergeCells('C10:E11');
  ws.getCell('C10').value = 'Puesto de trabajo';
  styleHeader(ws.getCell('C10'));

  ws.mergeCells('F10:F11');
  ws.getCell('F10').value = 'Perfil';
  styleHeader(ws.getCell('F10'));

  ws.mergeCells('G10:G11');
  ws.getCell('G10').value = 'DNI';
  styleHeader(ws.getCell('G10'));

  ws.mergeCells('H10:H11');
  ws.getCell('H10').value = 'Nombres Completos';
  styleHeader(ws.getCell('H10'));

  ws.mergeCells('I10:L10');
  ws.getCell('I10').value = 'MARCAR CON "X" SEGÚN CORRESPONDA';
  styleHeader(ws.getCell('I10'));

  ws.mergeCells('M10:M11');
  ws.getCell('M10').value = 'EVALUACIONES ADICIONALES / CONDICIONALES';
  styleHeader(ws.getCell('M10'));

  // Fila 11: subheaders I,J,K,L
  ws.getCell('I11').value = 'PREOC.'; styleHeader(ws.getCell('I11'));
  ws.getCell('J11').value = 'ANUAL'; styleHeader(ws.getCell('J11'));
  ws.getCell('K11').value = 'RETIRO'; styleHeader(ws.getCell('K11'));
  ws.getCell('L11').value = 'VISITA'; styleHeader(ws.getCell('L11'));

  ws.getRow(10).height = 24;
  ws.getRow(11).height = 18;

  // Fila 12 disclaimer (merged C12:M12). Usamos el texto típico de plantilla EMO
  // que el parser reconoce como banner legal y descarta (palabra clave "normas emitidas").
  ws.mergeCells('C12:M12');
  ws.getCell('C12').value =
    'PD: EN CUMPLIMIENTO A LAS NORMAS EMITIDAS POR EL MINISTERIO DE TRABAJO Y SALUD, LOS COLABORADORES DEBEN PRESENTARSE CON MASCARILLA Y CUMPLIR EL PROTOCOLO SANITARIO VIGENTE.';
  ws.getCell('C12').font = { name: 'Calibri', size: 8, italic: true, color: { argb: 'FF707070' } };
  ws.getCell('C12').alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  ws.getRow(12).height = 26;

  // Datos desde fila 13
  filas.forEach((f, i) => {
    const r = 13 + i;
    const zebra = i % 2 === 1;

    ws.getCell(`B${r}`).value = i + 1;
    styleDataCell(ws.getCell(`B${r}`), zebra);
    ws.getCell(`B${r}`).alignment = { horizontal: 'center', vertical: 'middle' };

    // Puesto (merge C:E)
    ws.mergeCells(`C${r}:E${r}`);
    ws.getCell(`C${r}`).value = f.puesto;
    styleDataCell(ws.getCell(`C${r}`), zebra);

    ws.getCell(`F${r}`).value = f.perfil;
    styleDataCell(ws.getCell(`F${r}`), zebra);

    ws.getCell(`G${r}`).value = f.dni;
    styleDataCell(ws.getCell(`G${r}`), zebra);
    ws.getCell(`G${r}`).alignment = { horizontal: 'center', vertical: 'middle' };

    ws.getCell(`H${r}`).value = f.nombre;
    styleDataCell(ws.getCell(`H${r}`), zebra);

    ws.getCell(`I${r}`).value = f.tipo === 'PREOC' ? 'x' : '';
    styleDataCell(ws.getCell(`I${r}`), zebra);
    ws.getCell(`I${r}`).alignment = { horizontal: 'center', vertical: 'middle' };

    ws.getCell(`J${r}`).value = f.tipo === 'ANUAL' ? 'x' : '';
    styleDataCell(ws.getCell(`J${r}`), zebra);
    ws.getCell(`J${r}`).alignment = { horizontal: 'center', vertical: 'middle' };

    ws.getCell(`K${r}`).value = f.tipo === 'RETIRO' ? 'x' : '';
    styleDataCell(ws.getCell(`K${r}`), zebra);
    ws.getCell(`K${r}`).alignment = { horizontal: 'center', vertical: 'middle' };

    ws.getCell(`L${r}`).value = f.tipo === 'VISITA' ? 'x' : '';
    styleDataCell(ws.getCell(`L${r}`), zebra);
    ws.getCell(`L${r}`).alignment = { horizontal: 'center', vertical: 'middle' };

    ws.getCell(`M${r}`).value = f.adicionales || '';
    styleDataCell(ws.getCell(`M${r}`), zebra);
  });

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

/** ─────────────────────────────────────────────────────────────────────
 *  Datos: empleados ficticios y catálogos por escenario
 *  ────────────────────────────────────────────────────────────────────*/
const TRABAJADORES = [
  { puesto: 'Auxiliar administrativo', dni: '93108353', nombre: 'Mendoza Ruiz, Ana Lucía' },
  { puesto: 'Seguridad industrial', dni: '65006257', nombre: 'Flores Sánchez, Juan Pablo' },
  { puesto: 'Electricista', dni: '24660775', nombre: 'Cruz Mendoza, Henry Martín' },
  { puesto: 'Conductor de unidad pesada', dni: '47812366', nombre: 'Quispe Vargas, Carlos Eduardo' },
  { puesto: 'Operario de almacén', dni: '70451239', nombre: 'Ramos Gutiérrez, María Fernanda' },
  { puesto: 'Supervisor de seguridad', dni: '40912587', nombre: 'Huamán León, Luis Alberto' },
  { puesto: 'Técnico de mantenimiento', dni: '46578123', nombre: 'Vargas Ríos, José Antonio' },
  { puesto: 'Asistente contable', dni: '72145698', nombre: 'Castillo Pérez, Laura Beatriz' },
  { puesto: 'Mecánico automotriz', dni: '08456712', nombre: 'Rojas Medina, Pedro Manuel' },
  { puesto: 'Operario de planta', dni: '76234589', nombre: 'Sánchez Torres, Diego Alonso' },
  { puesto: 'Jefa de recursos humanos', dni: '10987654', nombre: 'Aguilar Núñez, Patricia Elena' },
  { puesto: 'Personal de limpieza', dni: '45612378', nombre: 'Morales Castro, Rosa Milagros' },
];

const EMPRESA_CLIENTE = {
  razonSocial: 'EMPRESA TRANSPORTES',
  ruc: 'TRANSPORTES',
  responsablePagos: 'Raul Gomero',
  telefonoPagos: '999-111-222',
  responsableProg: 'Raul Gomero',
  fechaProg: '21/05/2026',
};

/* ── Catálogos verificados contra la BD ─────────────────────────────── */

// Perfiles GLOBAL existentes (visibles para cualquier empresa)
const PERFILES_GLOBALES = [
  '1.- ADMINISTRATIVO',
  '2. MANIPULADOR DE ALIMENTOS',
  '3.- MERCADERISTA',
  '4. CONDUCTOR',
  '5.- JARDINERO',
  '6.- LIMPIEZA',
  '7. MANTENIMIENTO Y SERVICIOS GENERALES',
];

// Perfiles PRIVADO asignados a Empresa TRANSPORTES (RUC TRANSPORTES) — visibles SOLO para esta empresa
const PERFILES_EMPRESA_TRANSPORTES = [
  'BÁSICO SEDES',
  'GES 1 (Altura)',
  'GES 2 (E.C.)',
  'GES 7 (Conductor)',
  'BÁSICO OFICINA',
  'PREOCUPACIONAL',
  'RETIRO',
];

// Perfil PRIVADO asignado al grupo "prueba2" (al que pertenece Empresa TRANSPORTES)
const PERFILES_GRUPO_PRUEBA2 = ['PRUEBA GRUPO TEST'];

// Perfil PRIVADO asignado a OTRA empresa (no es TRANSPORTES) — NO debe verlo el cliente
const PERFIL_OTRA_EMPRESA = 'PRUEBA EMPRESA TEST';

// Perfiles intencionalmente inexistentes en el catálogo (debe activar diagnóstico)
const PERFILES_INEXISTENTES = [
  'PERFIL QUE NO EXISTE EN BD',
  'ULTRA MEGA PERFIL OCUPACIONAL XYZ',
  'OPERARIO INTERGALÁCTICO',
];

/**
 * Tipos EMO permitidos por perfil (validado contra `emo_perfil_examenes` en
 * producción 2026-05). Si un perfil no aparece en este mapa se usan los 4.
 *
 * Importante: si el archivo trae marca PREOC para un perfil que solo tiene
 * exámenes en ANUAL (caso real con `BÁSICO SEDES`), el sistema emite el
 * aviso "Perfil sin exámenes en catálogo (PREOC)". Para que las pruebas
 * NO disparen avisos falsos, el generador respeta el set permitido.
 */
const TIPOS_PERMITIDOS_POR_PERFIL = {
  // Globales: PREOC + ANUAL + RETIRO (no VISITA).
  '1.- ADMINISTRATIVO':                     ['PREOC', 'ANUAL', 'RETIRO'],
  '2. MANIPULADOR DE ALIMENTOS':            ['PREOC', 'ANUAL', 'RETIRO'],
  '3.- MERCADERISTA':                       ['PREOC', 'ANUAL', 'RETIRO'],
  '4. CONDUCTOR':                           ['PREOC', 'ANUAL', 'RETIRO'],
  '5.- JARDINERO':                          ['PREOC', 'ANUAL', 'RETIRO'],
  '6.- LIMPIEZA':                           ['PREOC', 'ANUAL', 'RETIRO'],
  '7. MANTENIMIENTO Y SERVICIOS GENERALES': ['PREOC', 'ANUAL', 'RETIRO'],
  // Privados TRANSPORTES: solo ANUAL en BD.
  'BÁSICO SEDES':       ['ANUAL'],
  'GES 1 (Altura)':     ['ANUAL'],
  'GES 2 (E.C.)':       ['ANUAL'],
  'GES 7 (Conductor)':  ['ANUAL'],
  'BÁSICO OFICINA':     ['ANUAL'],
  'PREOCUPACIONAL':     ['PREOC'],
  'RETIRO':             ['RETIRO'],
  // Perfiles de prueba PRUEBA GRUPO TEST / PRUEBA EMPRESA TEST: poblados con
  // exámenes para los 4 tipos por el seed `seed-perfiles-prueba.cjs`.
  'PRUEBA GRUPO TEST':   ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'],
  'PRUEBA EMPRESA TEST': ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'],
};

function tipoParaPerfil(perfilNombre, i) {
  const permitidos = TIPOS_PERMITIDOS_POR_PERFIL[perfilNombre] || ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];
  return permitidos[i % permitidos.length];
}

/**
 * Exámenes reales del catálogo (validados contra producción 2026-05).
 * Sirven para probar la columna "EVALUACIONES ADICIONALES / CONDICIONALES":
 * el parser los extrae como `nombres_examenes` y el flujo de "Nuevo pedido"
 * los resuelve contra la BD con `buscarExamenes(sedeId, q)` para asignarlos
 * como exámenes adicionales al paciente (fuera del perfil EMO).
 */
const EXAMENES_REALES_CATALOGO = [
  'HEMOGRAMA COMPLETO',
  'AUDIOMETRIA',
  'ELECTROCARDIOGRAMA',
  'ESPIROMETRIA',
  'RAYOS X TÓRAX P.A.',
  'GLUCOSA',
  'EXAMEN OFTALMOLOGICO',
  'COLESTEROL',
];

/**
 * Genera un texto para la celda M (ADICIONALES) según el índice. Algunos
 * pacientes quedan sin adicionales (string vacío), otros con 1 examen real,
 * otros con 2 separados por coma. Esto cubre los casos típicos del parser.
 */
function adicionalesParaFila(i) {
  switch (i % 4) {
    case 0:
      return 'HEMOGRAMA COMPLETO';
    case 1:
      return EXAMENES_REALES_CATALOGO[i % EXAMENES_REALES_CATALOGO.length];
    case 2:
      return `${EXAMENES_REALES_CATALOGO[i % EXAMENES_REALES_CATALOGO.length]}, ${EXAMENES_REALES_CATALOGO[(i + 3) % EXAMENES_REALES_CATALOGO.length]}`;
    default:
      return '';
  }
}

/** ─────────────────────────────────────────────────────────────────────
 *  Generadores de filas por escenario
 *  ────────────────────────────────────────────────────────────────────*/
function filasGlobales() {
  return TRABAJADORES.slice(0, 8).map((t, i) => {
    const perfil = PERFILES_GLOBALES[i % PERFILES_GLOBALES.length];
    return {
      ...t,
      perfil,
      tipo: tipoParaPerfil(perfil, i),
      adicionales: adicionalesParaFila(i),
    };
  });
}

function filasEmpresa() {
  return TRABAJADORES.slice(0, 8).map((t, i) => {
    const perfil = PERFILES_EMPRESA_TRANSPORTES[i % PERFILES_EMPRESA_TRANSPORTES.length];
    return {
      ...t,
      perfil,
      tipo: tipoParaPerfil(perfil, i),
      adicionales: adicionalesParaFila(i),
    };
  });
}

function filasGrupo() {
  const perfil = PERFILES_GRUPO_PRUEBA2[0];
  return TRABAJADORES.slice(0, 6).map((t, i) => ({
    ...t,
    perfil,
    tipo: tipoParaPerfil(perfil, i),
    adicionales: adicionalesParaFila(i),
  }));
}

function filasMixto() {
  const out = [];
  // 3 globales (con adicionales reales)
  for (let i = 0; i < 3; i++) {
    const perfil = PERFILES_GLOBALES[i];
    out.push({
      ...TRABAJADORES[i],
      perfil,
      tipo: tipoParaPerfil(perfil, i),
      adicionales: adicionalesParaFila(i + 1),
    });
  }
  // 2 perfiles de empresa (válidos para TRANSPORTES) + un examen inventado para diagnóstico
  for (let i = 0; i < 2; i++) {
    const perfil = PERFILES_EMPRESA_TRANSPORTES[i];
    out.push({
      ...TRABAJADORES[3 + i],
      perfil,
      tipo: tipoParaPerfil(perfil, i + 1),
      adicionales:
        i === 0
          ? 'HEMOGRAMA COMPLETO, EXAMEN INVENTADO XYZ123'
          : 'AUDIOMETRIA',
    });
  }
  // 1 perfil de grupo
  out.push({
    ...TRABAJADORES[5],
    perfil: PERFILES_GRUPO_PRUEBA2[0],
    tipo: tipoParaPerfil(PERFILES_GRUPO_PRUEBA2[0], 1),
    adicionales: 'ESPIROMETRIA',
  });
  // 1 perfil de OTRA empresa (no visible → debe rechazarse). Va con PREOC, el
  // sistema lo bloqueará por catálogo (no por tipo).
  out.push({
    ...TRABAJADORES[6],
    perfil: PERFIL_OTRA_EMPRESA,
    tipo: 'PREOC',
    adicionales: 'Perfil de otra empresa (no visible)',
  });
  // 3 perfiles inexistentes (con o sin adicionales). Como no existen en BD,
  // no importa el tipo EMO elegido.
  PERFILES_INEXISTENTES.forEach((p, i) => {
    out.push({
      ...TRABAJADORES[7 + i],
      perfil: p,
      tipo: ['PREOC', 'ANUAL', 'RETIRO'][i % 3],
      adicionales: i === 0 ? 'GLUCOSA' : 'Perfil inventado',
    });
  });
  return out;
}

/** ─────────────────────────────────────────────────────────────────────
 *  Main
 *  ────────────────────────────────────────────────────────────────────*/
async function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const escenarios = [
    {
      file: 'test_pedido_perfiles_globales.xlsx',
      filas: filasGlobales(),
      descripcion: 'Solo perfiles GLOBAL (catálogo abierto a todas las empresas)',
    },
    {
      file: 'test_pedido_perfiles_empresa.xlsx',
      filas: filasEmpresa(),
      descripcion: 'Perfiles PRIVADO asignados a la empresa del cliente (TRANSPORTES)',
    },
    {
      file: 'test_pedido_perfil_grupo.xlsx',
      filas: filasGrupo(),
      descripcion: 'Perfil PRIVADO asignado al grupo "prueba2" (TRANSPORTES es miembro)',
    },
    {
      file: 'test_pedido_mixto_y_no_existentes.xlsx',
      filas: filasMixto(),
      descripcion: 'Mezcla GLOBAL + empresa + grupo + perfil de OTRA empresa + perfiles inventados',
    },
  ];

  for (const esc of escenarios) {
    const outPath = path.join(OUT_DIR, esc.file);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'TuSalud - QA';
    wb.created = new Date();

    const ws = wb.addWorksheet('Hoja1');
    buildSheet(ws, {
      ...EMPRESA_CLIENTE,
      filas: esc.filas,
    });

    await wb.xlsx.writeFile(outPath);
    console.log(`✓ ${esc.file}  (${esc.filas.length} filas)  — ${esc.descripcion}`);
  }

  console.log(`\nTodos los archivos generados en: ${OUT_DIR}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
