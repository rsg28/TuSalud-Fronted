/**
 * Generador del archivo Excel de descarga de una cotización, siguiendo el
 * formato "propuesta EMO" que usan los clientes (referencia: GF CONSULTOR /
 * PREMIER MOTORS). Cada perfil de la cotización se convierte en un bloque
 * de columnas (una por tipo EMO: INGRESO / PERIÓDICO / RETIRO / VISITA) y
 * los exámenes se agrupan por categoría en la primera columna (con merge
 * vertical). Los precios se muestran una sola vez (columna PRECIO
 * UNITARIO) y las columnas de perfil sólo llevan "X" cuando ese examen se
 * incluye para ese perfil × tipo EMO.
 *
 * Este módulo es puro (no depende de React ni de I/O) para poder testearse
 * y reutilizarse desde otros flujos si hiciera falta.
 */

import ExcelJS from 'exceljs';

/** Etiqueta legible del tipo EMO en las cabeceras del Excel. */
const TIPO_EMO_LABEL: Record<string, string> = {
  PREOC: 'INGRESO',
  ANUAL: 'PERIÓDICO',
  RETIRO: 'RETIRO',
  VISITA: 'VISITA',
};
const TIPO_EMO_ORDEN = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const;

export type CotizacionExportItem = {
  id?: number;
  tipo_item: 'PERFIL' | 'EXAMEN';
  perfil_id?: number | null;
  tipo_emo?: string | null;
  examen_id?: number | null;
  nombre: string;
  cantidad: number;
  precio_base?: number;
  precio_final: number;
  categoria_nombre?: string | null;
  perfil_nombre?: string | null;
  examenes_snapshot_json?: string | Record<string, unknown> | null;
};

export type CotizacionExportDetalle = {
  id: number;
  numero_cotizacion?: string;
  pedido_numero?: string;
  pedido_id?: number;
  total?: number;
  estado?: string;
  fecha?: string;
  cliente_nombre?: string;
  empresa_nombre?: string;
  empresa_ruc?: string;
};

type BuildCotizacionWorkbookOptions = {
  /** Data URI o base64 de logo para la franja derecha del encabezado. */
  logoBase64?: string | null;
  /**
   * Workbook existente donde agregar la hoja. Útil para consolidar varias
   * cotizaciones en un mismo archivo (una hoja por cotización). Si se omite,
   * se crea un workbook nuevo.
   */
  wb?: ExcelJS.Workbook;
  /**
   * Nombre para la hoja. Se sanitiza a los caracteres válidos de Excel y se
   * trunca a 31 caracteres. Por defecto 'Cotización'. Si el nombre ya está
   * en uso, se agrega sufijo numérico automático.
   */
  sheetName?: string;
};

/**
 * Sanitiza y trunca un nombre de hoja Excel: quita caracteres inválidos
 * (`\/?*[]:` ), colapsa espacios y limita a 31 chars. Reemplazos con `_`.
 */
export function sanitizarNombreHojaExcel(raw: string): string {
  const limpio = String(raw ?? '')
    .replace(/[\\/?*[\]:]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (!limpio) return 'Cotización';
  return limpio.slice(0, 31);
}

/** Devuelve un nombre único dentro del workbook (agrega sufijo `(2)`, `(3)`…). */
function nombreHojaUnico(wb: ExcelJS.Workbook, base: string): string {
  const existentes = new Set(wb.worksheets.map((s) => s.name));
  if (!existentes.has(base)) return base;
  const raiz = base.length > 27 ? base.slice(0, 27) : base;
  for (let i = 2; i < 999; i++) {
    const candidato = `${raiz} (${i})`.slice(0, 31);
    if (!existentes.has(candidato)) return candidato;
  }
  return base;
}

function parseSnapshot(raw: unknown): Record<string, unknown> | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  return null;
}

/**
 * Categoría para agrupar en Excel: usa datos del ítem o del snapshot;
 * si no hay, agrupa bajo etiqueta neutra (sin inferir por nombre de examen).
 *
 * Nota: `perfilSnapshot` histórico guardaba el nombre de categoría en `categorias[].id`
 * (string), no en `nombre`. Leemos ambos.
 */
export function categoriaDesdeItem(
  it: CotizacionExportItem,
  snap: Record<string, unknown> | null,
  nombreExamen: string
): string {
  const directa = String(
    it.categoria_nombre || (snap as { categoria_nombre?: string })?.categoria_nombre || ''
  ).trim();
  if (directa) return directa.toUpperCase();
  const evalOrigen = String(
    (snap as { evaluacion_origen?: string })?.evaluacion_origen || ''
  ).trim();
  if (evalOrigen) return evalOrigen.toUpperCase();

  // Snapshot histórico de perfil: categorías[{ id|nombre, examenes[...] }]
  const cats = (snap as { categorias?: unknown })?.categorias;
  if (Array.isArray(cats)) {
    const nombreNorm = nombreExamen.trim().toLowerCase().replace(/\s+/g, ' ');
    const exId = Number(it.examen_id) || 0;
    for (const cat of cats) {
      if (!cat || typeof cat !== 'object') continue;
      const rawId = (cat as { id?: unknown }).id;
      const catNombre = String(
        (cat as { nombre?: string }).nombre ||
          (cat as { categoria_nombre?: string }).categoria_nombre ||
          (typeof rawId === 'string' ? rawId : '') ||
          ''
      ).trim();
      const exams = (cat as { examenes?: unknown }).examenes;
      if (!catNombre || !Array.isArray(exams)) continue;
      for (const ex of exams) {
        if (!ex || typeof ex !== 'object') continue;
        const eid = Number((ex as { examen_id?: number }).examen_id) || 0;
        const enombre = String((ex as { nombre?: string }).nombre || '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ');
        if ((exId > 0 && eid === exId) || (enombre && enombre === nombreNorm)) {
          return catNombre.toUpperCase();
        }
      }
    }
  }
  return 'SIN CATEGORÍA';
}

type PerfilCol = {
  perfil_nombre: string;
  tipos_emo: string[]; // orden PREOC, ANUAL, RETIRO, VISITA (o el orden del origen)
  /** Columna inicial (1-based) en el sheet. */
  startCol: number;
};

type ExamenAgrupado = {
  nombre: string;
  precio: number;
  categoria: string;
  /** Map: `${perfil_nombre}::${tipo_emo}` → precio en ese perfil (mismo precio unitario). */
  incluidoEn: Map<string, number>;
};

/**
 * Genera el `ExcelJS.Workbook` de una cotización. La función no escribe a
 * disco ni al navegador — el caller debe hacer `wb.xlsx.writeBuffer()` /
 * `writeFile()` según el entorno.
 */
export async function buildCotizacionWorkbook(
  detalle: CotizacionExportDetalle,
  items: CotizacionExportItem[],
  options?: BuildCotizacionWorkbookOptions
): Promise<ExcelJS.Workbook> {
  const wb = options?.wb ?? new ExcelJS.Workbook();
  if (!options?.wb) {
    wb.creator = 'TuSalud';
    wb.created = new Date();
  }

  // ------------------------------------------------------------------
  // Paleta de estilos (inspirada en la propuesta GF CONSULTOR)
  // ------------------------------------------------------------------
  const bordo = 'FFC00000'; // header y col categoría
  const gris = 'FF585858'; // fila totales / adicionales
  const beige = 'FFDDD9C4'; // celdas de precios totales
  const amarillo = 'FFFFFF00'; // adicionales
  const grisCelda = 'FFD9D9D9';
  const borderDark = 'FF000000';
  const white = 'FFFFFFFF';

  const thin = { style: 'thin' as const, color: { argb: borderDark } };
  const bordered = { top: thin, left: thin, bottom: thin, right: thin };

  const styleHeaderBordo = (cell: ExcelJS.Cell) => {
    cell.font = { bold: true, color: { argb: white }, size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bordo } };
    cell.border = bordered;
  };
  const styleHeaderGris = (cell: ExcelJS.Cell) => {
    cell.font = { bold: true, color: { argb: white }, size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: gris } };
    cell.border = bordered;
  };
  const styleCategoriaBordo = (cell: ExcelJS.Cell) => {
    cell.font = { bold: true, color: { argb: white }, size: 10 };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bordo } };
    cell.border = bordered;
  };
  const styleTexto = (cell: ExcelJS.Cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.font = { size: 10 };
    cell.border = bordered;
  };
  const stylePrecio = (cell: ExcelJS.Cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.font = { size: 10 };
    cell.numFmt = '0.00';
    cell.border = bordered;
  };
  const styleMarca = (cell: ExcelJS.Cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.font = { bold: true, size: 10 };
    cell.border = bordered;
  };
  const styleTotalBeige = (cell: ExcelJS.Cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.font = { bold: true, size: 11 };
    cell.numFmt = '0.00';
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: beige } };
    cell.border = bordered;
  };
  const styleLogoBox = (cell: ExcelJS.Cell) => {
    cell.font = { bold: true, size: 12, color: { argb: 'FF1F2937' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = bordered;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: white } };
  };

  // ------------------------------------------------------------------
  // 1. AGRUPAR items en perfiles × tipo EMO
  // ------------------------------------------------------------------
  const perfilesMap = new Map<string, Set<string>>();
  const examenesMap = new Map<string, ExamenAgrupado>();
  const adicionales: Array<{ nombre: string; precio: number }> = [];
  const perfilesAgrupados: Array<{
    nombre: string;
    tipo: string | null;
    precio: number;
  }> = [];

  for (const it of items) {
    if (it.tipo_item === 'PERFIL') {
      const perfilNombre = String(it.perfil_nombre || it.nombre || 'PERFIL');
      const tipo = it.tipo_emo ? String(it.tipo_emo).toUpperCase() : null;
      perfilesAgrupados.push({
        nombre: perfilNombre,
        tipo,
        precio: Number(it.precio_final) || 0,
      });
      continue;
    }
    const snap = parseSnapshot(it.examenes_snapshot_json);
    const origen = snap?.origen;
    const perfilNombreSnap = snap?.perfil_nombre;
    const tipoEmoSnap = snap?.tipo_emo;

    if (origen === 'examen_de_perfil' && perfilNombreSnap && tipoEmoSnap) {
      const perfilNombre = String(perfilNombreSnap).trim();
      const tipoEmo = String(tipoEmoSnap).toUpperCase().trim();
      if (!perfilesMap.has(perfilNombre)) perfilesMap.set(perfilNombre, new Set());
      perfilesMap.get(perfilNombre)!.add(tipoEmo);

      const nombreExamen = String(it.nombre || snap?.nombre_catalogo || 'Examen').trim();
      const key = nombreExamen.toUpperCase();
      const precio = Number(it.precio_final) || 0;
      const categoria = categoriaDesdeItem(it, snap, nombreExamen);
      let ex = examenesMap.get(key);
      if (!ex) {
        ex = { nombre: nombreExamen, precio, categoria, incluidoEn: new Map() };
        examenesMap.set(key, ex);
      } else {
        if (!ex.precio && precio) ex.precio = precio;
        if (!ex.categoria || ex.categoria === 'SIN CATEGORÍA') ex.categoria = categoria;
      }
      ex.incluidoEn.set(`${perfilNombre}::${tipoEmo}`, precio);
      continue;
    }

    // EXAMEN suelto (adicional).
    const cantidad = Math.max(1, Math.trunc(Number(it.cantidad) || 1));
    const precio = (Number(it.precio_final) || 0) * cantidad;
    adicionales.push({ nombre: String(it.nombre || 'Examen'), precio });
  }

  // ------------------------------------------------------------------
  // 2. Definir columnas de perfil (una por cada perfil × tipo EMO)
  // ------------------------------------------------------------------
  const perfilesOrdenados = [...perfilesMap.entries()].sort((a, b) =>
    a[0].localeCompare(b[0], 'es', { sensitivity: 'base' })
  );

  const BASE_COL = 2; // Columna A queda vacía, iniciamos en B.
  const COL_CATEGORIA = BASE_COL; // B
  const COL_NOMBRE = BASE_COL + 1; // C
  const COL_PRECIO = BASE_COL + 2; // D
  const PERFIL_START_COL = BASE_COL + 3; // E en adelante

  let cursor = PERFIL_START_COL;
  const perfilCols: PerfilCol[] = perfilesOrdenados.map(([nombre, tipos]) => {
    const tiposOrdenados: string[] = TIPO_EMO_ORDEN.filter((t) => tipos.has(t));
    for (const t of tipos) {
      if (!(TIPO_EMO_ORDEN as readonly string[]).includes(t)) tiposOrdenados.push(t);
    }
    const startCol = cursor;
    cursor += Math.max(1, tiposOrdenados.length);
    return { perfil_nombre: nombre, tipos_emo: tiposOrdenados, startCol };
  });
  const totalPerfilCols = cursor - PERFIL_START_COL;
  const totalCols = BASE_COL + 2 + totalPerfilCols;
  const maxTableCol = Math.max(totalCols, BASE_COL + 3);

  // Ordenar exámenes por primera aparición de categoría, luego por nombre.
  const ordenCategoria = new Map<string, number>();
  let catSeq = 0;
  for (const ex of examenesMap.values()) {
    if (!ordenCategoria.has(ex.categoria)) ordenCategoria.set(ex.categoria, catSeq++);
  }
  const examenesArr = [...examenesMap.values()].sort((a, b) => {
    const oa = ordenCategoria.get(a.categoria) ?? 9999;
    const ob = ordenCategoria.get(b.categoria) ?? 9999;
    if (oa !== ob) return oa - ob;
    return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
  });

  // ------------------------------------------------------------------
  // 4. Construir la hoja principal
  // ------------------------------------------------------------------
  const sheetNameBase = sanitizarNombreHojaExcel(options?.sheetName ?? 'Cotización');
  const sheet = wb.addWorksheet(nombreHojaUnico(wb, sheetNameBase), {
    views: [{ showGridLines: false, state: 'frozen', ySplit: 5 }],
  });

  sheet.getColumn(1).width = 3;
  sheet.getColumn(COL_CATEGORIA).width = 31;
  sheet.getColumn(COL_NOMBRE).width = 43;
  sheet.getColumn(COL_PRECIO).width = 12;

  // Logo TuSalud en E2: ~324×100 px (proporción nativa). La celda merge
  // derecha debe ser al menos tan ancha/alta como esa imagen o se ve descolocada.
  const LOGO_NAT_W = 337;
  const LOGO_NAT_H = 104;
  const LOGO_H_PX = 100;
  const LOGO_W_PX = Math.round((LOGO_H_PX * LOGO_NAT_W) / LOGO_NAT_H);
  /** Excel: ~7 px por unidad de ancho de columna (Calibri 11). */
  const LOGO_AREA_MIN_WIDTH = Math.ceil(LOGO_W_PX / 7) + 6; // margen interno
  const logoColCount = Math.max(1, maxTableCol - PERFIL_START_COL + 1);
  const logoColWidth = Math.max(14, Math.ceil(LOGO_AREA_MIN_WIDTH / logoColCount));
  for (let i = 0; i < totalPerfilCols; i++) {
    sheet.getColumn(PERFIL_START_COL + i).width = logoColWidth;
  }
  // Si hay menos columnas de perfil que el merge (p. ej. solo E), igual ampliar.
  if (totalPerfilCols === 0) {
    sheet.getColumn(PERFIL_START_COL).width = LOGO_AREA_MIN_WIDTH;
  }

  const colLetter = (n: number) => {
    let s = '';
    let x = n;
    while (x > 0) {
      const rem = (x - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      x = Math.floor((x - 1) / 26);
    }
    return s;
  };
  const range = (r1: number, c1: number, r2: number, c2: number) =>
    `${colLetter(c1)}${r1}:${colLetter(c2)}${r2}`;

  // 4a. Fila 1: título superior (igual al formato GF).
  const titulo = 'PROPUESTA SERVICIOS EXAMENES MEDICOS OCUPACIONALES 2026';
  sheet.mergeCells(range(1, BASE_COL, 1, maxTableCol));
  const tCell = sheet.getCell(1, BASE_COL);
  tCell.value = titulo;
  tCell.font = { bold: true, color: { argb: 'FF111827' }, size: 10 };
  tCell.alignment = { horizontal: 'center', vertical: 'middle' };
  tCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: white } };
  tCell.border = bordered;
  sheet.getRow(1).height = 24;

  // 4b. Fila 2: logo cliente (B–D) + logo TuSalud anclado en E2.
  const logoRightStartCol = PERFIL_START_COL; // E
  sheet.mergeCells(range(2, BASE_COL, 2, COL_PRECIO));
  sheet.mergeCells(range(2, logoRightStartCol, 2, maxTableCol));
  const logoLeft = sheet.getCell(2, BASE_COL);
  logoLeft.value = 'LOGO CLIENTE';
  styleLogoBox(logoLeft);
  const logoRight = sheet.getCell(2, logoRightStartCol); // E2
  logoRight.value = '';
  styleLogoBox(logoRight);
  // Aplicar borde también a celdas del merge derecho.
  for (let c = logoRightStartCol; c <= maxTableCol; c++) {
    sheet.getCell(2, c).border = bordered;
  }
  // Misma imagen (324×100); solo agrandar la fila para que quepa con margen.
  sheet.getRow(2).height = 148;
  if (options?.logoBase64) {
    const rawB64 = String(options.logoBase64).replace(/^data:image\/\w+;base64,/i, '');
    if (rawB64) {
      const logoId = wb.addImage({
        base64: rawB64,
        extension: 'png',
      });
      sheet.addImage(logoId, {
        tl: { col: logoRightStartCol - 1 + 0.12, row: 1.12 },
        ext: { width: LOGO_W_PX, height: LOGO_H_PX },
      });
    }
  }

  // 4c. Fila 3: RUC de la empresa vinculada.
  sheet.mergeCells(range(3, BASE_COL, 3, maxTableCol));
  const cCell = sheet.getCell(3, BASE_COL);
  const rucTxt = String(detalle.empresa_ruc || '').trim();
  const empTxt = String(detalle.empresa_nombre || '').trim();
  cCell.value = rucTxt
    ? empTxt
      ? `RUC ${rucTxt} — ${empTxt}`
      : `RUC ${rucTxt}`
    : empTxt
      ? `RUC — ${empTxt}`
      : 'RUC';
  cCell.font = { bold: true, size: 11, color: { argb: 'FF1F2937' } };
  cCell.alignment = { horizontal: 'center', vertical: 'middle' };
  cCell.border = bordered;
  cCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: white } };
  sheet.getRow(3).height = 28;

  // 4d. Cabecera de tabla (filas 4-5)
  const headerRow1 = 4;
  const headerRow2 = 5;
  sheet.mergeCells(range(headerRow1, COL_CATEGORIA, headerRow2, COL_CATEGORIA));
  const hCat = sheet.getCell(headerRow1, COL_CATEGORIA);
  hCat.value = 'DESCRIPCIÓN GENERAL';
  styleHeaderBordo(hCat);

  sheet.mergeCells(range(headerRow1, COL_NOMBRE, headerRow2, COL_NOMBRE));
  const hNom = sheet.getCell(headerRow1, COL_NOMBRE);
  hNom.value = 'EXAMEN';
  styleHeaderBordo(hNom);

  sheet.mergeCells(range(headerRow1, COL_PRECIO, headerRow2, COL_PRECIO));
  const hPre = sheet.getCell(headerRow1, COL_PRECIO);
  hPre.value = 'PRECIO UNITARIO';
  styleHeaderBordo(hPre);

  for (const pc of perfilCols) {
    const startCol = pc.startCol;
    const endCol = pc.startCol + Math.max(1, pc.tipos_emo.length) - 1;
    if (endCol > startCol) sheet.mergeCells(range(headerRow1, startCol, headerRow1, endCol));
    const hPerfil = sheet.getCell(headerRow1, startCol);
    hPerfil.value = pc.perfil_nombre.toUpperCase();
    styleHeaderBordo(hPerfil);
    if (pc.tipos_emo.length === 0) {
      const cell = sheet.getCell(headerRow2, startCol);
      cell.value = '—';
      styleHeaderBordo(cell);
    } else {
      for (let i = 0; i < pc.tipos_emo.length; i++) {
        const tipo = pc.tipos_emo[i]!;
        const cell = sheet.getCell(headerRow2, startCol + i);
        cell.value = TIPO_EMO_LABEL[tipo] || tipo;
        styleHeaderBordo(cell);
      }
    }
  }

  sheet.getRow(headerRow1).height = 24;
  sheet.getRow(headerRow2).height = 20;

  // 4e. Filas de exámenes agrupados por categoría (merge vertical en col A)
  let currentRow = headerRow2 + 1;
  const rowsPorPerfilTipo = new Map<string, number[]>();
  let ultimaCategoria = '';
  let inicioCategoria = currentRow;
  const escribirCategoria = (categoria: string, rInicio: number, rFin: number) => {
    if (rFin < rInicio) return;
    if (rFin > rInicio) {
      sheet.mergeCells(range(rInicio, COL_CATEGORIA, rFin, COL_CATEGORIA));
    }
    const cell = sheet.getCell(rInicio, COL_CATEGORIA);
    cell.value = categoria;
    styleCategoriaBordo(cell);
  };

  for (const ex of examenesArr) {
    if (ex.categoria !== ultimaCategoria) {
      if (ultimaCategoria) escribirCategoria(ultimaCategoria, inicioCategoria, currentRow - 1);
      ultimaCategoria = ex.categoria;
      inicioCategoria = currentRow;
    }

    const cellNombre = sheet.getCell(currentRow, COL_NOMBRE);
    cellNombre.value = ex.nombre;
    styleTexto(cellNombre);

    const cellPrecio = sheet.getCell(currentRow, COL_PRECIO);
    cellPrecio.value = Number(ex.precio.toFixed(2));
    stylePrecio(cellPrecio);

    for (const pc of perfilCols) {
      for (let i = 0; i < pc.tipos_emo.length; i++) {
        const tipo = pc.tipos_emo[i]!;
        const col = pc.startCol + i;
        const cell = sheet.getCell(currentRow, col);
        const key = `${pc.perfil_nombre}::${tipo}`;
        if (ex.incluidoEn.has(key)) {
          cell.value = 'X';
          styleMarca(cell);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: white } };
          const arr = rowsPorPerfilTipo.get(key) ?? [];
          arr.push(currentRow);
          rowsPorPerfilTipo.set(key, arr);
        } else {
          cell.value = '';
          styleMarca(cell);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: grisCelda } };
        }
      }
    }

    currentRow += 1;
  }
  if (ultimaCategoria) escribirCategoria(ultimaCategoria, inicioCategoria, currentRow - 1);

  // 4f. Fila de totales por perfil/tipo
  if (examenesArr.length > 0 && perfilCols.length > 0) {
    const totalRow = currentRow;
    sheet.mergeCells(range(totalRow, COL_CATEGORIA, totalRow, COL_PRECIO));
    const cellTot = sheet.getCell(totalRow, COL_CATEGORIA);
    cellTot.value = 'PRECIO ( NO INCLUYE IGV) | Moneda: Soles |';
    styleHeaderGris(cellTot);
    cellTot.alignment = { horizontal: 'right', vertical: 'middle' };

    for (const pc of perfilCols) {
      for (let i = 0; i < pc.tipos_emo.length; i++) {
        const tipo = pc.tipos_emo[i]!;
        const col = pc.startCol + i;
        const key = `${pc.perfil_nombre}::${tipo}`;
        const filas = rowsPorPerfilTipo.get(key) ?? [];
        const total = filas.reduce((acc, r) => {
          const raw = sheet.getCell(r, COL_PRECIO).value;
          return acc + (typeof raw === 'number' ? raw : Number(raw) || 0);
        }, 0);
        const cell = sheet.getCell(totalRow, col);
        cell.value = Number(total.toFixed(2));
        styleTotalBeige(cell);
      }
    }
    sheet.getRow(totalRow).height = 22;
    currentRow = totalRow + 1;
  }

  // 4g. Perfiles sin desglose (paquete cerrado)
  if (perfilesAgrupados.length > 0) {
    currentRow += 1;
    sheet.mergeCells(range(currentRow, COL_CATEGORIA, currentRow, COL_PRECIO));
    const cell = sheet.getCell(currentRow, COL_CATEGORIA);
    cell.value = 'PERFILES (paquete cerrado)';
    styleHeaderGris(cell);
    if (totalPerfilCols > 0) {
      sheet.mergeCells(
        range(currentRow, PERFIL_START_COL, currentRow, PERFIL_START_COL + totalPerfilCols - 1)
      );
      const c2 = sheet.getCell(currentRow, PERFIL_START_COL);
      c2.value = 'PRECIO';
      styleHeaderGris(c2);
    }
    currentRow += 1;
    for (const p of perfilesAgrupados) {
      sheet.mergeCells(range(currentRow, COL_CATEGORIA, currentRow, COL_NOMBRE));
      const cN = sheet.getCell(currentRow, COL_CATEGORIA);
      cN.value = p.tipo ? `${p.nombre} — ${TIPO_EMO_LABEL[p.tipo] || p.tipo}` : p.nombre;
      styleTexto(cN);
      const cP = sheet.getCell(currentRow, COL_PRECIO);
      cP.value = Number(p.precio.toFixed(2));
      styleTotalBeige(cP);
      if (totalPerfilCols > 1) {
        sheet.mergeCells(
          range(currentRow, PERFIL_START_COL, currentRow, PERFIL_START_COL + totalPerfilCols - 1)
        );
      }
      currentRow += 1;
    }
  }

  // 4h. Evaluaciones adicionales (exámenes sueltos)
  if (adicionales.length > 0) {
    currentRow += 1;
    sheet.mergeCells(range(currentRow, COL_CATEGORIA, currentRow, COL_NOMBRE));
    const hAd = sheet.getCell(currentRow, COL_CATEGORIA);
    hAd.value = 'EVALUACIONES ADICIONALES';
    styleHeaderGris(hAd);
    const hAdP = sheet.getCell(currentRow, COL_PRECIO);
    hAdP.value = 'PRECIO (SIN IGV)';
    styleHeaderGris(hAdP);
    if (totalPerfilCols > 0) {
      sheet.mergeCells(
        range(currentRow, PERFIL_START_COL, currentRow, PERFIL_START_COL + totalPerfilCols - 1)
      );
      const rest = sheet.getCell(currentRow, PERFIL_START_COL);
      rest.value = '';
      styleHeaderGris(rest);
    }
    currentRow += 1;
    for (const ad of adicionales) {
      sheet.mergeCells(range(currentRow, COL_CATEGORIA, currentRow, COL_NOMBRE));
      const cN = sheet.getCell(currentRow, COL_CATEGORIA);
      cN.value = ad.nombre;
      styleTexto(cN);
      cN.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: amarillo } };
      const cP = sheet.getCell(currentRow, COL_PRECIO);
      cP.value = Number(ad.precio.toFixed(2));
      styleTotalBeige(cP);
      if (totalPerfilCols > 1) {
        sheet.mergeCells(
          range(currentRow, PERFIL_START_COL, currentRow, PERFIL_START_COL + totalPerfilCols - 1)
        );
      }
      currentRow += 1;
    }
  }

  // 4i. Total final
  currentRow += 1;
  const total = Number(detalle.total ?? 0);
  sheet.mergeCells(range(currentRow, COL_CATEGORIA, currentRow, Math.max(2, totalCols - 1)));
  const cellT = sheet.getCell(currentRow, COL_CATEGORIA);
  cellT.value = 'TOTAL COTIZACIÓN';
  styleHeaderGris(cellT);
  cellT.alignment = { horizontal: 'right', vertical: 'middle' };
  const cellV = sheet.getCell(currentRow, totalCols);
  cellV.value = Number(total.toFixed(2));
  styleTotalBeige(cellV);
  cellV.numFmt = '"S/ "0.00';
  cellV.font = { bold: true, size: 12 };

  return wb;
}
