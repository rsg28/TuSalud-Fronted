import ExcelJS from 'exceljs';
import { esColumnaIndiceNumeracion } from '@/lib/columnaIndiceNumeracion';
import {
  derivarLabelsSubTablasFormatoVertical,
  detectarTipoEmoDesdeHeader,
  esMarcaActiva,
  esValorMarcaTextual,
} from '@/lib/protocoloSeccionesNumeradas';


function excelCellToText(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((t) => t.text).join('');
    }
    if ('text' in value && typeof value.text === 'string') return value.text;
    if ('result' in value && value.result != null) return String(value.result);
    return JSON.stringify(value);
  }
  return String(value);
}

/** Valor legible de celda; si está en un merge, ExcelJS solo guarda texto en el maestro. */
function resolvedCellText(cell: ExcelJS.Cell): string {
  const src = cell.isMerged ? cell.master : cell;
  return excelCellToText(src.value).replace(/\s+/g, ' ').trim();
}

export type ExcelSheetLog = {
  sheetName: string;
  sheetKind: 'programacion' | 'protocolo' | 'ppp' | 'vigencia' | 'criterios' | 'parametros' | 'otros';
  relevanceScore: number;
  headerRowNumber: number;
  dataRowCount: number;
  headers: string[];
  categoryByHeader: string[];
  groupedHeaders: Record<string, string[]>;
  rows: string[][];
  /**
   * Número de fila Excel (1-based) correspondiente a cada entrada de `rows`.
   * Útil cuando `rows` viene compactado (sin filas vacías) y necesitamos
   * detectar separaciones reales entre sub-bloques.
   */
  sheetRowNumbers?: number[];
  tableRows: Record<string, string>[];
  rowBlocks: Array<{
    block: string;
    rows: Array<{
      rowNumber: number;
      evaluacion: string;
      descripcion: string;
      activos: string[];
      /** Precio sugerido en el propio archivo (cuando hay columna PRECIO). */
      precioArchivo?: number | null;
    }>;
  }>;
  tableSections: Array<{
    startRow: number;
    endRow: number;
    rowCount: number;
    reasonStart: string;
    reasonEnd: string;
    sectionStrategy?: 'contiguous-nonempty';
    label?: string;
    borderSummary?: {
      topStrongRows: number;
      bottomStrongRows: number;
      sideStrongRows: number;
    };
  }>;
  /** Cada bloque de tabla (filas contiguas con datos, separados por filas vacías): cabeceras multinivel y datos. */
  parsedSubTables?: ParsedSubTable[];
};

export type ParsedSubTable = {
  startRow: number;
  endRow: number;
  /** Título inferido (p. ej. «TIPO DE EXAMEN · VIGENCIA», «CLÍNICAS · VIGENCIA»). */
  label: string;
  /**
   * `true` cuando la sub-tabla fue reconocida e identificada por el
   * detector de “formato vertical compacto con secciones numeradas”.
   * Útil para que la vista previa la trate como tabla de protocolo
   * relevante incluso si tiene pocas filas marcadas (p. ej. una sección
   * "EXAMEN CONDICIONAL" o "EXAMENES TOXICOLOGICOS" con un único examen).
   */
  isSeccionProtocoloEstructural?: boolean;
  headerRowCount: number;
  /** Filas de cabecera tal cual en Excel (sin recortar columnas). */
  headerRowsRaw: string[][];
  /** Nombre por columna: categoría > subcategoría (p. ej. «VIGENCIA > OFICINAS»). */
  columnNames: string[];
  dataStartRow: number;
  dataRows: Array<{ sheetRowNumber: number; record: Record<string, string> }>;
};

function normalizeHeaderToken(v: string): string {
  return v.toLowerCase().replace(/\s+/g, ' ').trim();
}

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function colLettersToNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n;
}

/** Rectángulos de celdas combinadas según el modelo de la hoja (más fiable que solo `cell.isMerged`). */
type SheetMergeRect = { top: number; left: number; bottom: number; right: number };

function parseSheetMergeRects(ws: ExcelJS.Worksheet): SheetMergeRect[] {
  const merges = ws.model?.merges ?? [];
  const out: SheetMergeRect[] = [];
  for (const raw of merges) {
    const m = typeof raw === 'string' ? raw : String(raw);
    const mm = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(m);
    if (!mm) continue;
    const left = colLettersToNumber(mm[1]);
    const top = parseInt(mm[2], 10);
    const right = colLettersToNumber(mm[3]);
    const bottom = parseInt(mm[4], 10);
    if (top > bottom || left > right) continue;
    out.push({ top, left, bottom, right });
  }
  return out;
}

/** Celda dentro de un merge que no es la esquina superior izquierda (ancla donde Excel guarda el valor). */
function isStrictMergeSlaveFromRects(rects: SheetMergeRect[], row: number, col: number): boolean {
  for (const r of rects) {
    if (row < r.top || row > r.bottom || col < r.left || col > r.right) continue;
    return row !== r.top || col !== r.left;
  }
  return false;
}

/**
 * Repeticiones del mismo texto largo en columnas seguidas (merge o copia en Excel).
 * Las celdas vacías **no** reinician la cadena (los esclavos de merge suelen quedar en blanco entre anclas).
 */
function collapseAdjacentDuplicateLongTextInRow(cells: string[], minLen: number): string[] {
  const out = [...cells];
  let prevKept: string | null = null;
  for (let i = 0; i < out.length; i++) {
    const t = (out[i] ?? '').trim();
    if (!t) continue;
    if (
      prevKept !== null &&
      t.length >= minLen &&
      prevKept.length >= minLen &&
      t === prevKept
    ) {
      out[i] = '';
      continue;
    }
    prevKept = t;
  }
  return out;
}

/** Quita columnas sin ningún texto en cabecera ni en ninguna fila de datos del bloque. */
function stripFullyEmptyColumnsFromSubTable(
  headerRowsRaw: string[][],
  columnNames: string[],
  dataRows: ParsedSubTable['dataRows']
): { headerRowsRaw: string[][]; columnNames: string[]; dataRows: ParsedSubTable['dataRows'] } {
  let n = Math.max(columnNames.length, 0, ...headerRowsRaw.map((r) => r.length));
  for (const dr of dataRows) {
    columnNames.forEach((k, i) => {
      if ((dr.record[k] ?? '').trim()) n = Math.max(n, i + 1);
    });
    for (const k of Object.keys(dr.record)) {
      const m = /^col_(\d+)$/i.exec(k);
      if (m) n = Math.max(n, parseInt(m[1], 10));
    }
  }
  if (n === 0) return { headerRowsRaw, columnNames, dataRows };

  const columnHasContent = (i: number): boolean => {
    for (const row of headerRowsRaw) {
      if ((row[i] ?? '').trim()) return true;
    }
    const key = columnNames[i] ?? `col_${i + 1}`;
    for (const dr of dataRows) {
      if ((dr.record[key] ?? '').trim()) return true;
    }
    return false;
  };

  const kept: number[] = [];
  for (let i = 0; i < n; i++) {
    if (columnHasContent(i)) kept.push(i);
  }

  if (kept.length === 0 || kept.length === n) {
    return { headerRowsRaw, columnNames, dataRows };
  }

  const newHeaderRows = headerRowsRaw.map((row) => kept.map((i) => row[i] ?? ''));
  const baseLabels = kept.map((i) => columnNames[i] ?? `col_${i + 1}`);
  const newColumnNames = ensureUniqueColumnLabels(baseLabels);
  const newDataRows = dataRows.map((dr) => {
    const rec: Record<string, string> = {};
    for (let j = 0; j < kept.length; j++) {
      const oldI = kept[j]!;
      const oldKey = columnNames[oldI] ?? `col_${oldI + 1}`;
      rec[newColumnNames[j] ?? `col_${j + 1}`] = dr.record[oldKey] ?? '';
    }
    return { sheetRowNumber: dr.sheetRowNumber, record: rec };
  });

  return { headerRowsRaw: newHeaderRows, columnNames: newColumnNames, dataRows: newDataRows };
}

/**
 * Para **filas de datos**: el valor del merge solo en el ancla (modelo `merges` + `cell.isMerged`).
 * Además se colapsan textos largos idénticos en columnas vecinas (respaldo si el libro no declara merge).
 */
function resolvedCellTextForDataCell(
  cell: ExcelJS.Cell,
  rowNumber: number,
  colNumber: number,
  mergeRects: SheetMergeRect[]
): string {
  if (mergeRects.length > 0 && isStrictMergeSlaveFromRects(mergeRects, rowNumber, colNumber)) {
    return '';
  }
  if (cell.isMerged) {
    const master = cell.master;
    const a = cell.fullAddress;
    const m = master.fullAddress;
    if (a.row !== m.row || a.col !== m.col) return '';
  }
  return resolvedCellText(cell);
}

function getRowCellsRawForData(
  ws: ExcelJS.Worksheet,
  rowNumber: number,
  maxCol: number,
  mergeRects: SheetMergeRect[]
): string[] {
  const row = ws.getRow(rowNumber);
  const cells: string[] = [];
  for (let c = 1; c <= maxCol; c++) {
    cells.push(resolvedCellTextForDataCell(row.getCell(c), rowNumber, c, mergeRects));
  }
  return collapseAdjacentDuplicateLongTextInRow(collapseAdjacentDuplicateLongTextInRow(cells, 18), 18);
}

function looksDecorativeCategory(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (t.length > 26) return true;
  if (/s\.?a\.?c|s\.?a\.?|e\.?i\.?r\.?l/i.test(t)) return true;
  return false;
}

function getCategoryByColumn(ws: ExcelJS.Worksheet, maxCol: number): string[] {
  const out = Array.from({ length: maxCol }, () => '');
  const merges = ws.model?.merges ?? [];
  for (const m of merges) {
    const mm = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(m);
    if (!mm) continue;
    const startCol = colLettersToNumber(mm[1]);
    const startRow = parseInt(mm[2], 10);
    const endCol = colLettersToNumber(mm[3]);
    const endRow = parseInt(mm[4], 10);
    if (!(startRow <= 1 && endRow >= 1)) continue;
    const title = excelCellToText(ws.getCell(startRow, startCol).value).replace(/\s+/g, ' ').trim();
    if (!title || looksDecorativeCategory(title)) continue;
    for (let c = startCol; c <= Math.min(endCol, maxCol); c++) out[c - 1] = title;
  }
  return out;
}

/**
 * Detección de tipo de EMO en filas que están ENCIMA de la fila de cabecera.
 *
 * En muchos protocolos la fila «PREOCUPACIONAL / PERIÓDICO / RETIRO …» se
 * coloca en una fila superior (mergeada o no) y la fila de cabecera real lleva
 * los nombres de los perfiles («BÁSICO OFICINA», «GES 1 (Altura)», …). Si esta
 * etiqueta no llega como merge a la fila 1, `getCategoryByColumn` no la captura
 * y los perfiles terminan etiquetados como «OTRO».
 *
 * Esta función escanea, para cada columna, cualquier celda (mergeada o no)
 * estrictamente por encima del header que contenga uno de los tipos de EMO y
 * devuelve la etiqueta tal cual aparece en el archivo (sin normalizar).
 */
const EMO_TYPE_RX = /\b(pre[\s-]?ocupacional|pre[\s-]?ingreso|preingreso|peri[oó]dic[oa]|anual|retiro|egreso|salida|visita|evento|reincorporaci[oó]n|ingreso)\b/i;

function getEmoTipoLabelByColumnAbove(
  ws: ExcelJS.Worksheet,
  maxCol: number,
  headerSheetRowNumber: number
): string[] {
  const out = Array.from({ length: maxCol }, () => '');
  if (headerSheetRowNumber <= 1) return out;
  for (let r = 1; r < headerSheetRowNumber; r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= maxCol; c++) {
      const text = resolvedCellText(row.getCell(c));
      if (!text) continue;
      if (text.length > 64) continue;
      if (!EMO_TYPE_RX.test(text)) continue;
      out[c - 1] = text;
    }
  }
  return out;
}

function detectHeaderRow(rows: string[][]): number {
  const tokens = [
    'dni',
    'apellidos',
    'nombres',
    'puesto',
    'cargo',
    'sede',
    'gerencia',
    'tipo de examen',
    'evaluación',
    'evaluacion',
    'especificacion',
    'especificación',
    'vigencia',
    'criterios',
    'aptitud',
    'parámetros',
    'parametros',
    'básico',
    'basico',
    'ges',
    'periodico',
    'retiro',
    'ingreso',
    'reincorporacion',
    'precio unitario',
    'precio sin igv',
    'precio',
    'costos sin igv',
    'costo sin igv',
    'costos',
    'costo',
    'descripcion',
    'descripción',
    'perfil',
    // Formatos "protocolo con precio por perfil en columnas" (SUNARP, MINSA, etc.)
    // suelen usar estos encabezados en la fila de cabecera real.
    'valor venta',
    'valor unitario',
    'pruebas medicas',
    'pruebas médicas',
    'protocolo',
  ];
  let bestIdx = -1;
  let bestHits = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] ?? [];
    // Filas de banner (mismo título largo repetido en muchas celdas por merge)
    // no son verdaderos headers: se saltan para no promoverlas por casualidad
    // al matchear tokens como "protocolo" o "periodico" en el título general.
    if (looksLikeRepeatedWideTitleRow(row)) continue;
    const joined = normalizeHeaderToken(stripAccents(row.join(' | ')));
    let hits = 0;
    for (const tk of tokens) {
      if (joined.includes(tk)) hits++;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestIdx = i;
    }
  }
  return bestHits >= 2 ? bestIdx : -1;
}

/**
 * Algunos protocolos colocan **dos filas de cabecera contiguas** (perfil
 * arriba y tipo de EMO abajo, p. ej. ADMINISTRATIVO / De Ingreso). Este
 * helper detecta si la fila inmediatamente anterior al header debe formar
 * parte del header (cabecera multinivel) en función del contenido distinto
 * por columna.
 */
function findHudbayEmpoCostoHeaderRow(rows: string[][]): number | null {
  // Patrón HUDBAY: fila con EMPO/EMOA/EMOR intercalados con "costo".
  // Debe ganar sobre secciones posteriores que solo repiten "Costo".
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const row = rows[i] ?? [];
    let emo = 0;
    let costo = 0;
    for (const cell of row) {
      const v = String(cell || '')
        .trim()
        .toLowerCase();
      if (v === 'empo' || v === 'emoa' || v === 'emor') emo += 1;
      else if (v === 'costo' || v === 'costos' || v === 'precio' || v === 'precios') costo += 1;
    }
    if (emo >= 1 && costo >= 1) return i;
  }
  return null;
}

function detectHeaderRowsRange(rows: string[][]): { from: number; to: number } {
  const hudbayIdx = findHudbayEmpoCostoHeaderRow(rows);
  if (hudbayIdx != null) {
    // Incluye hasta 2 filas arriba (nombre de perfil + sexo Mujeres/Varones).
    return { from: Math.max(0, hudbayIdx - 2), to: hudbayIdx };
  }

  const baseIdx = detectHeaderRow(rows);
  if (baseIdx < 0) return { from: baseIdx, to: baseIdx };
  const baseRow = rows[baseIdx] ?? [];
  const prevRow = baseIdx > 0 ? rows[baseIdx - 1] ?? [] : [];
  const nextRow = rows[baseIdx + 1] ?? [];
  const isEmoToken = (t: string) =>
    /\b(de\s+ingreso|^ingreso$|preocupacional|pre[\s-]?ocupacional|peri[oó]dic[oa]|anual|retiro|egreso|salida|visita|evento|reincorporaci[oó]n)\b/.test(
      t.trim().toLowerCase()
    );

  // Columnas en `baseRow` que parecen ser sub-headers de tipo EMO.
  const emoCols: number[] = [];
  for (let c = 0; c < baseRow.length; c++) {
    const t = (baseRow[c] ?? '').trim();
    if (!t) continue;
    if (isEmoToken(t)) emoCols.push(c);
  }
  if (emoCols.length >= 1 && baseIdx > 0) {
    // En esas columnas, contamos cuántas tienen contenido distinto encima
    // (algo que no sea el mismo sub-header tipo EMO).
    // GF TuSalud a menudo tiene un solo subtipo (p. ej. SEGURIDAD > VISITA).
    let distintos = 0;
    for (const c of emoCols) {
      const a = (prevRow[c] ?? '').trim();
      const b = (baseRow[c] ?? '').trim();
      if (!a) continue;
      if (a === b) continue;
      if (!isEmoToken(a)) distintos++;
    }
    const minDistintos = emoCols.length >= 2 ? 2 : 1;
    if (distintos >= minDistintos) return { from: baseIdx - 1, to: baseIdx };
  }

  /**
   * Caso GF TuSalud (y similares): la fila detectada como header tiene el
   * nombre del perfil (SEGURIDAD) y la fila SIGUIENTE tiene el subtipo EMO
   * (VISITA / INGRESO / …). Sin esto, VISITA se lee como fila de datos y
   * aparece el fantasma "DESCRIPCIÓN GENERAL — EXAMEN".
   */
  if (nextRow.length > 0) {
    const nextEmoCols: number[] = [];
    for (let c = 0; c < Math.max(baseRow.length, nextRow.length); c++) {
      const nextVal = (nextRow[c] ?? '').trim();
      if (!nextVal || !isEmoToken(nextVal)) continue;
      const baseVal = (baseRow[c] ?? '').trim();
      // Encima debe haber un nombre de perfil (no vacío, no el mismo EMO, no etiqueta de tabla).
      if (!baseVal) continue;
      if (baseVal === nextVal) continue;
      if (isEmoToken(baseVal)) continue;
      const baseLow = baseVal.toLowerCase();
      if (
        /descripci[oó]n|examen|precio|costo|categor|ruc|logo|propuesta/.test(baseLow)
      ) {
        continue;
      }
      nextEmoCols.push(c);
    }
    if (nextEmoCols.length >= 1) {
      return { from: baseIdx, to: baseIdx + 1 };
    }
  }

  // Formato "precio por perfil en columnas" (protocolos tipo SUNARP): la
  // fila de cabecera real repite la misma etiqueta ("Valor venta", "Precio",
  // etc.) en columnas contiguas y la fila anterior las diferencia con
  // títulos de perfil ("PERFIL 02: CHOFER", "PERFIL 03: …"). Detectamos
  // este caso promoviendo la fila anterior al header multinivel.
  const contPorTexto = new Map<string, number[]>();
  for (let c = 0; c < baseRow.length; c++) {
    const t = (baseRow[c] ?? '').trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (!contPorTexto.has(k)) contPorTexto.set(k, []);
    contPorTexto.get(k)!.push(c);
  }
  const colsRepetidas: number[] = [];
  for (const [, cols] of contPorTexto) {
    if (cols.length >= 2) colsRepetidas.push(...cols);
  }
  if (colsRepetidas.length >= 2 && baseIdx > 0) {
    const arribaDistintos = new Set<string>();
    let coberturaArriba = 0;
    for (const c of colsRepetidas) {
      const a = (prevRow[c] ?? '').trim();
      if (!a) continue;
      if (a === (baseRow[c] ?? '').trim()) continue;
      arribaDistintos.add(a.toLowerCase());
      coberturaArriba++;
    }
    if (coberturaArriba >= 2 && arribaDistintos.size >= 2) {
      return { from: baseIdx - 1, to: baseIdx };
    }
  }
  return { from: baseIdx, to: baseIdx };
}

/** Normaliza el nombre de pestaña para comparar con plantillas de referencia (sin importar). */
function normalizeSheetTabName(name: string): string {
  return stripAccents(name.toLowerCase()).replace(/\s+/g, ' ').trim();
}

/**
 * Pestañas que no deben usarse para protocolo/cotización (solo referencia u otros usos internos).
 * Coincide por nombre: "Criterios de aptitud", "Parámetros de referencia", "Emoril", "Vigencia de Emos", etc.
 */
export function shouldIgnoreExcelSheetByName(sheetName: string): boolean {
  const n = normalizeSheetTabName(sheetName);
  if (!n) return false;
  if (n.includes('emoril')) return true;
  if (n.includes('aptitud') && (n.includes('criterios') || n.includes('criterio'))) return true;
  if ((n.includes('parametro') || n.includes('parametros')) && n.includes('referencia')) return true;
  if (n.includes('vigencia') && n.includes('emos')) return true;
  return false;
}

export type ReadExcelAllSheetsOptions = {
  /**
   * Cotización / vista previa vendedor: excluye hojas «PPP …» (programación de personal al pie del libro)
   * y hojas ocultas en Excel (solo `visible`).
   */
  forCotizacionPreview?: boolean;
};

function shouldIncludeWorksheetForRead(ws: ExcelJS.Worksheet, opts?: ReadExcelAllSheetsOptions): boolean {
  if (shouldIgnoreExcelSheetByName(ws.name)) return false;
  const state = (ws as ExcelJS.Worksheet & { state?: string }).state;
  if (state != null && state !== 'visible') return false;
  if (opts?.forCotizacionPreview) {
    const kind = detectSheetKind(ws.name, []);
    if (kind === 'ppp') return false;
  }
  return true;
}

function detectSheetKind(sheetName: string, rows: string[][]): ExcelSheetLog['sheetKind'] {
  const name = normalizeHeaderToken(sheetName);
  const sample = normalizeHeaderToken(rows.slice(0, 6).map((r) => r.join(' | ')).join(' || '));
  const text = `${name} ${sample}`;
  if (text.includes('programacion') || text.includes('programación')) return 'programacion';
  if (text.includes('ppp')) return 'ppp';
  if (text.includes('protocolo') || text.includes('prot.')) return 'protocolo';
  if (text.includes('vigencia')) return 'vigencia';
  if (text.includes('criterios') || text.includes('aptitud')) return 'criterios';
  if (text.includes('parametros') || text.includes('parámetros')) return 'parametros';
  // Formato "precios por perfil": encabezados «PERFIL X:» + «Valor venta» /
  // «Pruebas medicas» / «Valor unitario» son un protocolo aunque el nombre
  // de la pestaña no lo diga.
  if (/\bperfil\s*\d/.test(sample) && /(valor\s+venta|valor\s+unitario|pruebas?\s+medicas?)/.test(sample)) {
    return 'protocolo';
  }
  return 'otros';
}

function computeRelevanceScore(rows: string[][], kind: ExcelSheetLog['sheetKind']): number {
  // Miramos las primeras filas y las siguientes para detectar tablas con
  // datos aunque el header esté profundo (patrón HUDBAY donde las primeras
  // 5 filas son solo cabecera decorativa "Cuadro Resumen Perfiles EMO").
  const firstBlock = normalizeHeaderToken(rows.slice(0, 8).map((r) => r.join(' | ')).join(' || '));
  const extendedBlock = normalizeHeaderToken(rows.slice(0, 15).map((r) => r.join(' | ')).join(' || '));
  const wholeText = normalizeHeaderToken(rows.map((r) => r.join(' | ')).join(' || '));
  let score = 0;
  if (/(dni|apellidos|nombres|puesto|cargo|gerencia|tipo de examen)/.test(firstBlock)) score += 3;
  if (/(ges|b[aá]sico|preocupacional|peri[oó]dico|retiro|reincorporaci[oó]n)/.test(firstBlock)) score += 2;
  if (/(criterios|aptitud|vigencia|par[aá]metros)/.test(firstBlock)) score += 1;
  if (rows.length > 10) score += 1;
  if (kind !== 'otros') score += 1;
  // Señales fuertes de "protocolo con precios por perfil": múltiples encabezados
  // "PERFIL X: NOMBRE" o combinación de "Valor venta" + "Pruebas médicas".
  const matchesPerfil = firstBlock.match(/\bperfil\s*\d+/g) ?? [];
  if (matchesPerfil.length >= 2) score += 3;
  if (/\bvalor\s+venta\b/.test(firstBlock)) score += 1;
  if (/\bpruebas?\s+medicas?\b/.test(firstBlock)) score += 1;
  if (/\bprotocolo\b/.test(firstBlock)) score += 1;

  // Señales adicionales para hojas de cotización EMO específicas (HUDBAY,
  // Anglo American, etc.) donde el header decorativo empuja los datos hacia
  // abajo y el firstBlock no logra ver las palabras clave.
  //  1) Cabecera EMPO/EMOA/EMOR presente en alguna fila (patrón HUDBAY).
  if (/\b(empo|emoa|emor)\b/.test(extendedBlock)) score += 2;
  //  2) Múltiples celdas "Costo" o "Precio" repetidas en el header
  //     (patrón "Examen de visita", "Examen de control", etc.).
  const matchesCosto = (extendedBlock.match(/\bcost[oo]\b/g) ?? []).length;
  const matchesPrecio = (extendedBlock.match(/\bprecio\b/g) ?? []).length;
  if (matchesCosto + matchesPrecio >= 2) score += 2;
  //  3) Texto tipo "cuadro resumen perfiles emo" (hoja "General" HUDBAY).
  if (/cuadro\s+resumen\s+perfiles/.test(extendedBlock)) score += 2;
  //  4) Aparición de palabras clave típicas en el CUERPO de la hoja (no
  //     solo header). Cubre hojas donde el título decorativo ocupa muchas
  //     filas pero después hay contenido real ("audiometría", "hemograma",
  //     "espirometría", etc.).
  if (/\b(hemograma|audiometr[íi]a|espirometr[íi]a|electrocardiograma|ekg|oftalmol[oó]gic|odontol[oó]gic|psicol[oó]gic|toxicol[oó]gic|radiograf[íi]a)\b/.test(wholeText))
    score += 2;
  //  5) Nombre de hoja típicos de cotización EMO (aunque no tengan headers
  //     estándar): "Brigada", "Visita", "Control", "Altura", "Manipulador",
  //     "Soldadura", "Metales", "Espacios", "Equipo", "Conductor", etc.
  const nombreHoja = normalizeHeaderToken(rows[0]?.[0] ?? '');
  void nombreHoja;
  return score;
}

function isActiveMark(value: string): boolean {
  const v = value.trim().toLowerCase();
  return v === 'x' || v === '✓' || v === 'si' || v === 'sí' || v === '1';
}

type CompactSheetRow = {
  sheetRowNumber: number;
  cells: string[];
  nonEmptyCount: number;
  topAnyCount: number;
  bottomAnyCount: number;
  leftAnyCount: number;
  rightAnyCount: number;
  topStrongCount: number;
  bottomStrongCount: number;
  leftStrongCount: number;
  rightStrongCount: number;
  sideAnyCount: number;
  sideStrongCount: number;
};

function isStrongBorderStyle(style?: string): boolean {
  if (!style) return false;
  return style === 'medium' || style === 'thick' || style === 'double' || style === 'mediumDashed' || style === 'mediumDashDot' || style === 'mediumDashDotDot';
}

/** True si la fila tiene al menos una celda con texto (incluye celdas combinadas leídas en su ancla). */
function rowHasNonEmptyCell(ws: ExcelJS.Worksheet, rowNumber: number, maxCol: number): boolean {
  const row = ws.getRow(rowNumber);
  for (let c = 1; c <= maxCol; c++) {
    if (resolvedCellText(row.getCell(c)).length > 0) return true;
  }
  return false;
}

/** Cuenta en cuántas celdas hay borde por lado (útil para detectar separadores entre tablas). */
function getRowBorderEdgeTally(ws: ExcelJS.Worksheet, rowNumber: number, maxCol: number) {
  const row = ws.getRow(rowNumber);
  let leftAny = 0;
  let rightAny = 0;
  let topAny = 0;
  let bottomAny = 0;
  for (let c = 1; c <= maxCol; c++) {
    const border = row.getCell(c).border;
    if (border?.left?.style) leftAny++;
    if (border?.right?.style) rightAny++;
    if (border?.top?.style) topAny++;
    if (border?.bottom?.style) bottomAny++;
  }
  return { leftAny, rightAny, topAny, bottomAny };
}

/**
 * Fila que no pertenece al cuerpo de una tabla contigua:
 * - sin texto en ninguna celda (hueco “en blanco”), o
 * - sin ningún borde lateral en toda la fila pero sí borde superior o inferior (solo líneas horizontales),
 *   típico de separador visual entre dos tablas.
 */
function rowBreaksTableContinuity(ws: ExcelJS.Worksheet, rowNumber: number, maxCol: number): boolean {
  if (!rowHasNonEmptyCell(ws, rowNumber, maxCol)) return true;
  const t = getRowBorderEdgeTally(ws, rowNumber, maxCol);
  const hasVertical = t.leftAny > 0 || t.rightAny > 0;
  const hasHorizontal = t.topAny > 0 || t.bottomAny > 0;
  if (!hasVertical && hasHorizontal) return true;
  return false;
}

/**
 * Varias tablas en una misma hoja: bloques de filas consecutivas con al menos una celda con texto,
 * separados por filas vacías o por filas que solo dibujan bordes arriba/abajo (sin laterales).
 */
function detectContiguousNonEmptyTableBlocks(
  ws: ExcelJS.Worksheet,
  maxCol: number
): ExcelSheetLog['tableSections'] {
  const lastRow = ws.lastRow?.number ?? 0;
  if (lastRow < 1) return [];

  const blocks: ExcelSheetLog['tableSections'] = [];
  let blockStart: number | null = null;

  const pushBlock = (start: number, end: number, reasonEnd: string) => {
    const slice = compactRowsForRange(ws, maxCol, start, end);
    blocks.push({
      startRow: start,
      endRow: end,
      rowCount: end - start + 1,
      reasonStart: 'contiguous-nonempty',
      reasonEnd,
      sectionStrategy: 'contiguous-nonempty',
      label: guessTableTitleFromBlock(ws, maxCol, start, end),
      borderSummary: {
        topStrongRows: slice.filter((r) => r.topStrongCount > 0).length,
        bottomStrongRows: slice.filter((r) => r.bottomStrongCount > 0).length,
        sideStrongRows: slice.filter((r) => r.sideStrongCount > 0).length,
      },
    });
  };

  for (let r = 1; r <= lastRow; r++) {
    const breaksContinuity = rowBreaksTableContinuity(ws, r, maxCol);
    if (!breaksContinuity) {
      if (blockStart === null) blockStart = r;
    } else if (blockStart !== null) {
      const reason =
        rowHasNonEmptyCell(ws, r, maxCol) ? 'horizontal-border-only-row' : 'blank-row-gap';
      pushBlock(blockStart, r - 1, reason);
      blockStart = null;
    }
  }
  if (blockStart !== null) {
    pushBlock(blockStart, lastRow, 'eof');
  }
  return blocks;
}

function compactRowsForRange(
  ws: ExcelJS.Worksheet,
  maxCol: number,
  startRow: number,
  endRow: number
): CompactSheetRow[] {
  const out: CompactSheetRow[] = [];
  for (let r = startRow; r <= endRow; r++) {
    if (!rowHasNonEmptyCell(ws, r, maxCol)) continue;
    const row = ws.getRow(r);
    const cells: string[] = [];
    let nonEmptyCount = 0;
    let topAnyCount = 0;
    let bottomAnyCount = 0;
    let leftAnyCount = 0;
    let rightAnyCount = 0;
    let topStrongCount = 0;
    let bottomStrongCount = 0;
    let leftStrongCount = 0;
    let rightStrongCount = 0;
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      const text = resolvedCellText(cell);
      cells.push(text);
      if (text.length > 0) nonEmptyCount++;
      const border = cell.border;
      const topStyle = border?.top?.style;
      const bottomStyle = border?.bottom?.style;
      const leftStyle = border?.left?.style;
      const rightStyle = border?.right?.style;
      if (topStyle) {
        topAnyCount++;
        if (isStrongBorderStyle(topStyle)) topStrongCount++;
      }
      if (bottomStyle) {
        bottomAnyCount++;
        if (isStrongBorderStyle(bottomStyle)) bottomStrongCount++;
      }
      if (leftStyle) {
        leftAnyCount++;
        if (isStrongBorderStyle(leftStyle)) leftStrongCount++;
      }
      if (rightStyle) {
        rightAnyCount++;
        if (isStrongBorderStyle(rightStyle)) rightStrongCount++;
      }
    }
    const sideAnyCount = leftAnyCount + rightAnyCount;
    const sideStrongCount = leftStrongCount + rightStrongCount;
    out.push({
      sheetRowNumber: r,
      cells,
      nonEmptyCount,
      topAnyCount,
      bottomAnyCount,
      leftAnyCount,
      rightAnyCount,
      topStrongCount,
      bottomStrongCount,
      leftStrongCount,
      rightStrongCount,
      sideAnyCount,
      sideStrongCount,
    });
  }
  return out;
}

function getRowCellsRaw(ws: ExcelJS.Worksheet, rowNumber: number, maxCol: number): string[] {
  const row = ws.getRow(rowNumber);
  const cells: string[] = [];
  for (let c = 1; c <= maxCol; c++) {
    cells.push(resolvedCellText(row.getCell(c)));
  }
  return cells;
}

/**
 * Relleno horizontal tipo merge visual: una celda vacía hereda la inmediata izquierda.
 * No se extiende a columnas que tienen texto propio en una fila inferior del mismo bloque
 * de cabecera (evita que la última fila de subcabeceras quede tapada por el título de la izquierda).
 */
function fillHorizontalMergedSelectiveMatrix(headerRows: string[][]): string[][] {
  if (headerRows.length === 0) return [];
  const maxCol = Math.max(0, ...headerRows.map((r) => r.length));
  const padded = headerRows.map((r) => {
    const x = [...r];
    while (x.length < maxCol) x.push('');
    return x;
  });
  return padded.map((rowCells, rowIndex) => {
    if (looksLikeRepeatedWideTitleRow(rowCells)) {
      return compressUniformBannerHeaderRow(rowCells);
    }
    const out = [...rowCells];
    let last = '';
    for (let c = 0; c < maxCol; c++) {
      const v = (out[c] ?? '').trim();
      if (v) {
        last = v;
        continue;
      }
      let hasDedicatedBelow = false;
      for (let r2 = rowIndex + 1; r2 < padded.length; r2++) {
        if ((padded[r2][c] ?? '').trim()) {
          hasDedicatedBelow = true;
          break;
        }
      }
      if (!hasDedicatedBelow && last) out[c] = last;
    }
    return out;
  });
}

/** Puntuación heurística: primera fila de datos (DNI, EMO/GMP/BASC, muchas celdas, marcas X). */
function scoreRowAsDataRow(cells: string[]): number {
  const joined = cells.join(' ').trim();
  const lower = joined.toLowerCase();
  let s = 0;
  if (/\b\d{7,9}\b/.test(joined)) s += 10;
  if (/^emo$/i.test((cells[0] ?? '').trim()) || /^gmp$/i.test((cells[0] ?? '').trim()) || /^basc$/i.test((cells[0] ?? '').trim())) {
    s += 8;
  }
  const nonEmpty = cells.filter((c) => c.trim().length > 0).length;
  if (nonEmpty >= 5) s += 5;
  else if (nonEmpty >= 4) s += 4;
  else if (nonEmpty >= 3) s += 1;
  if (cells.some((c) => /^x$/i.test(c.trim()))) s += 4;
  // Filas con ≥2 precios numéricos son fuertes indicadores de "datos"
  // (no header). Cubre el patrón MINSUR "METALES PESADOS", donde
  // r55-r58 estaban siendo tragadas como parte del header multinivel:
  // "Pb en Sangre (SOLDADOR) | Evaluaciones adicionales | | 100 | 100"
  // → 2 números 100 → +5, sube el score sobre el umbral de 6.
  const numericos = cells.filter((c) => {
    const t = c.trim();
    if (!t) return false;
    // Evita marcar códigos DNI/RUC/teléfono como precio.
    if (/^\d{6,}$/.test(t)) return false;
    return /^s\/\s*[\d.,]+$/i.test(t) || /^\$?\s*\d+(\.\d+)?(,\d+)?$/.test(t);
  }).length;
  if (numericos >= 2) s += 5;
  if (/triaje|antecedentes|examen clínico|evaluación psicológica/i.test(lower) && nonEmpty >= 3) s += 6;
  if (
    /gerencia|\bsede\b|categoría|categoria|\bcargo\b|\boficinas\b|lima|chimbote/i.test(lower) &&
    nonEmpty >= 4 &&
    !/tipo de examen|vigencia|clínicas|clinicas|precio\s+unitario|descripcion\s+general|\bperfil\b/i.test(lower)
  ) {
    s += 5;
  }
  return s;
}

/** Fila solo con subcolumnas tipo OFICINAS / SEDES / FLOTA (cabecera de 2.º nivel). */
function looksLikeColumnHeaderSubrow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 2 || nonEmpty.length > 6) return false;
  // Evita clasificar como subcabecera filas descriptivas largas (p. ej. "Básico reincorporación + ...").
  if (nonEmpty.some((v) => v.length > 28)) return false;
  if (nonEmpty.join(' ').length > 90) return false;
  const j = nonEmpty.join(' ').toLowerCase();
  return /oficinas|sedes|flota|embarcaciones|ges\s*\d|básico|basico|altura|e\.c\.|p\.g\.|quimi/i.test(j);
}

function looksLikeTitleHeaderRow(cells: string[]): boolean {
  const j = cells.join(' ').toLowerCase();
  if (/^emo$/i.test((cells[0] ?? '').trim())) return false;
  return /tipo de examen|vigencia|clínicas|clinicas|gerencia|categoría|categoria|protocolo|evaluaciones especiales/i.test(j);
}

/** Listado de ciudades / valores en columnas C+ (tabla CLÍNICAS). */
function looksLikeCityListDataRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return false;
  return nonEmpty.every((v) => v.length < 40 && /^[A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9\s\.\-]{0,35}$/u.test(v));
}

/** Título ancho repetido en muchas columnas (merge leído igual en cada celda). */
function looksLikeRepeatedWideTitleRow(cells: string[]): boolean {
  const texts = cells.map((c) => c.trim()).filter(Boolean);
  if (texts.length < 4) return false;
  const freq = new Map<string, number>();
  for (const t of texts) freq.set(t, (freq.get(t) ?? 0) + 1);
  let best = 0;
  let bestLen = 0;
  for (const [s, n] of freq) {
    if (n > best || (n === best && s.length > bestLen)) {
      best = n;
      bestLen = s.length;
    }
  }
  if (best < 3) return false;
  const topStr = [...freq.entries()].find(([, n]) => n === best)?.[0] ?? '';
  if (topStr.length < 16) return false;
  return best >= Math.ceil(texts.length * 0.45);
}

/**
 * Fila de título ancho: el mismo texto largo en muchas columnas (merge en Excel).
 * Deja **una sola** celda con ese texto (la primera donde aparece) y vacía el resto
 * para que el relleno horizontal y los nombres compuestos no dupliquen 30+ columnas falsas.
 */
function compressUniformBannerHeaderRow(cells: string[]): string[] {
  if (!looksLikeRepeatedWideTitleRow(cells)) return [...cells];
  const freq = new Map<string, number>();
  for (const c of cells) {
    const t = c.trim();
    if (!t || t.length < 16) continue;
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  let dominant = '';
  let domCount = 0;
  for (const [t, n] of freq) {
    if (n > domCount) {
      domCount = n;
      dominant = t;
    }
  }
  if (domCount < 4 || !dominant) return [...cells];
  const out = [...cells];
  let kept = false;
  for (let i = 0; i < out.length; i++) {
    const t = (out[i] ?? '').trim();
    if (t !== dominant) continue;
    if (!kept) {
      out[i] = dominant;
      kept = true;
    } else {
      out[i] = '';
    }
  }
  return out;
}

/**
 * Pocas celdas con textos cortos tipo subcabecera (sin DNI ni marcas de dato), frente a un ancho de fila grande.
 * Evita tratarlas como fila de datos cuando aún es cabecera de tabla.
 */
function looksLikeSparseShortLabelHeaderRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 2 || nonEmpty.length > 18) return false;
  if (nonEmpty.some((v) => v.length > 52)) return false;
  if (/\b\d{7,9}\b/.test(nonEmpty.join(' '))) return false;
  if (nonEmpty.some((v) => /^x$/i.test(v) || /^✓$/u.test(v) || /^1$/u.test(v))) return false;
  if (looksLikeCityListDataRow(cells)) return false;
  const withContent = cells.filter((c) => c.trim()).length;
  if (withContent > 20) return false;
  return nonEmpty.length <= withContent && nonEmpty.length <= 12;
}

/** Cabecera tipo propuesta/cotización EMO: DESCRIPCIÓN GENERAL + PRECIO UNITARIO + PERFILES. */
function looksLikeCotizacionPrecioPerfilHeaderRow(cells: string[]): boolean {
  const j = stripAccents(cells.join(' ')).toLowerCase();
  if (!/precio\s+unitario/.test(j)) return false;
  if (!/descripcion\s+general/.test(j)) return false;
  if (!/\bperfil\b/.test(j)) return false;
  return true;
}

/** Subcabecera INGRESO / PERIÓDICO / RETIRO (sin filas de evaluaciones ni marcas X). */
function looksLikeEmoTipoColumnSubheaderRow(cells: string[]): boolean {
  const j = stripAccents(cells.join(' ')).toLowerCase();
  const keys = ['ingreso', 'periodico', 'retiro', 'reincorporacion'];
  const n = keys.filter((k) => j.includes(k)).length;
  if (n < 2) return false;
  if (/\b\d{7,9}\b/.test(cells.join(' '))) return false;
  if (cells.some((c) => /^x$/i.test((c ?? '').trim()))) return false;
  if (/antecedentes|triaje|examen cl[ií]nico|laboratorio|radiolog|espirom/i.test(j)) return false;
  return true;
}

/**
 * Cuántas filas iniciales del bloque son cabecera (título + subcabeceras tipo OFICINAS/SEDES/FLOTA).
 */
function inferHeaderRowCountInBlock(ws: ExcelJS.Worksheet, startRow: number, endRow: number, maxCol: number): number {
  const maxRows = endRow - startRow + 1;
  if (maxRows <= 1) {
    if (maxRows !== 1) return 0;
    const onlyRow = getRowCellsRaw(ws, startRow, maxCol);
    const score = scoreRowAsDataRow(onlyRow);
    const nonEmpty = onlyRow.filter((c) => c.trim().length > 0).length;
    // En bloques de 1 fila (p. ej. "Evaluaciones especiales"), si hay varias celdas con contenido,
    // tratarla como datos para no perder la tabla por asumir cabecera.
    if (score >= 6 || nonEmpty >= 2) return 0;
    return 1;
  }
  let headerCount = 0;
  for (let r = startRow; r <= Math.min(startRow + 5, endRow); r++) {
    const cells = getRowCellsRaw(ws, r, maxCol);
    if (!cells.some((c) => c.trim())) continue;

    if (
      looksLikeTitleHeaderRow(cells) ||
      looksLikeColumnHeaderSubrow(cells) ||
      looksLikeRepeatedWideTitleRow(cells)
    ) {
      headerCount++;
      continue;
    }

    if (looksLikeCotizacionPrecioPerfilHeaderRow(cells)) {
      headerCount++;
      continue;
    }
    if (looksLikeEmoTipoColumnSubheaderRow(cells)) {
      headerCount++;
      continue;
    }

    const s = scoreRowAsDataRow(cells);
    if (s >= 6) return headerCount;
    if (/^emo$|^gmp$|^basc$/i.test((cells[0] ?? '').trim())) return headerCount;
    if (/\b\d{7,9}\b/.test(cells.join(' '))) return headerCount;
    if (looksLikeCityListDataRow(cells)) return headerCount;

    if (looksLikeSparseShortLabelHeaderRow(cells)) {
      headerCount++;
      continue;
    }

    return Math.max(1, headerCount);
  }
  return Math.max(1, Math.min(headerCount, maxRows - 1));
}

function fillVerticalHeaderInMatrix(rows: string[][]): string[][] {
  const copy = rows.map((r) => [...r]);
  const maxC = Math.max(0, ...copy.map((r) => r.length));
  for (let c = 0; c < maxC; c++) {
    let last = '';
    for (let r = 0; r < copy.length; r++) {
      const v = (copy[r][c] ?? '').trim();
      if (v) last = v;
      else if (last) copy[r][c] = last;
    }
    last = '';
    for (let r = copy.length - 1; r >= 0; r--) {
      const v = (copy[r][c] ?? '').trim();
      if (v) last = v;
      else if (last) copy[r][c] = last;
    }
  }
  return copy;
}

function buildCompositeColumnNames(headerRows: string[][]): string[] {
  if (headerRows.length === 0) return [];
  const headerInput = headerRows.map((row) =>
    looksLikeRepeatedWideTitleRow(row) ? compressUniformBannerHeaderRow(row) : [...row]
  );
  const maxCol = Math.max(0, ...headerInput.map((r) => r.length));
  const filled = fillVerticalHeaderInMatrix(fillHorizontalMergedSelectiveMatrix(headerInput));
  const names: string[] = [];
  for (let c = 0; c < maxCol; c++) {
    const parts: string[] = [];
    for (let r = 0; r < filled.length; r++) {
      const v = (filled[r][c] ?? '').trim();
      if (v && v !== parts[parts.length - 1]) parts.push(v);
    }
    names.push(parts.length > 0 ? parts.join(' > ') : `col_${c + 1}`);
  }
  return names;
}

/**
 * Cabeceras multinivel pueden producir el mismo texto en dos columnas distintas
 * (p. ej. dos columnas «EVALUACIÓN»: subtipo y descripción). En un `Record` eso
 * pisa valores — se fuerza unicidad por índice de columna sin depender de textos fijos.
 */
function ensureUniqueColumnLabels(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((raw, idx) => {
    const base = (raw && raw.trim()) || `col_${idx + 1}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    if (n === 0) return base;
    return `${base} · ${idx + 1}`;
  });
}

function guessTableTitleFromBlock(ws: ExcelJS.Worksheet, maxCol: number, startRow: number, endRow: number): string {
  const tags = new Set<string>();
  for (let r = startRow; r <= Math.min(startRow + 3, endRow); r++) {
    const row = getRowCellsRaw(ws, r, maxCol);
    const j = row.join(' ').toLowerCase();
    if (j.includes('tipo de examen')) tags.add('TIPO DE EXAMEN');
    if (j.includes('vigencia')) tags.add('VIGENCIA');
    if (j.includes('clínicas') || j.includes('clinicas')) tags.add('CLÍNICAS');
    if (j.includes('evaluaciones especiales')) tags.add('EVALUACIONES ESPECIALES');
  }
  if (tags.size > 0) return [...tags].join(' · ');
  const first = getRowCellsRaw(ws, startRow, maxCol).find((c) => c.trim());
  return first ? first.slice(0, 80) : `Tabla (${startRow})`;
}

function parseSubTableFromBlock(
  ws: ExcelJS.Worksheet,
  maxCol: number,
  startRow: number,
  endRow: number
): ParsedSubTable {
  const mergeRects = parseSheetMergeRects(ws);
  const blockMaxCol = inferMaxColumnInSheetRowRange(ws, startRow, endRow, maxCol);
  const label = guessTableTitleFromBlock(ws, blockMaxCol, startRow, endRow);
  let headerRowCount = inferHeaderRowCountInBlock(ws, startRow, endRow, blockMaxCol);
  // Si la fila justo después del header parece un sub-header (tokens "EVALUACIÓN",
  // "ESPECIFICACION", "PRECIO", o tipos EMO sub-header como "De Ingreso", "Periódico",
  // "Retiro") y la fila previa tiene textos distintos en esas columnas, la incluimos
  // dentro del header. Esto evita los nombres duplicados tipo "EXAMEN · 2/3" cuando
  // el archivo trae cabecera de dos niveles.
  if (headerRowCount >= 1 && startRow + headerRowCount <= endRow) {
    const subHeaderRow = getRowCellsRaw(ws, startRow + headerRowCount, blockMaxCol);
    const prevHeaderRow = getRowCellsRaw(ws, startRow + headerRowCount - 1, blockMaxCol);
    const tokenSubHeader = (t: string): boolean => {
      const s = t.trim().toLowerCase();
      if (!s) return false;
      if (
        /\b(evaluaci[oó]n|especificaci[oó]n|precio(\s+(unitario|sin\s+igv))?)\b/.test(s)
      )
        return true;
      if (
        /\b(de\s+ingreso|^ingreso$|preocupacional|pre[\s-]?ocupacional|peri[oó]dic[oa]|anual|retiro|egreso|salida|visita|evento|reincorporaci[oó]n)\b/.test(
          s
        )
      )
        return true;
      return false;
    };
    let subHeaderHits = 0;
    let cellsConDistintos = 0;
    for (let c = 0; c < subHeaderRow.length; c++) {
      const sub = (subHeaderRow[c] ?? '').trim();
      const prev = (prevHeaderRow[c] ?? '').trim();
      if (!sub) continue;
      if (tokenSubHeader(sub)) subHeaderHits++;
      if (sub && prev && sub.toLowerCase() !== prev.toLowerCase()) cellsConDistintos++;
    }
    // Sólo extendemos si hay al menos 2 sub-headers reconocibles y la fila aporta
    // diferenciación efectiva respecto a la cabecera anterior.
    if (subHeaderHits >= 2 && cellsConDistintos >= 2) {
      headerRowCount += 1;
    }
  }
  const dataStartRow = startRow + headerRowCount;

  const headerRowsRaw: string[][] = [];
  for (let r = startRow; r < dataStartRow; r++) {
    const raw = getRowCellsRaw(ws, r, blockMaxCol);
    headerRowsRaw.push(looksLikeRepeatedWideTitleRow(raw) ? compressUniformBannerHeaderRow(raw) : raw);
  }
  const columnNames = ensureUniqueColumnLabels(buildCompositeColumnNames(headerRowsRaw));

  const dataRows: ParsedSubTable['dataRows'] = [];
  for (let r = dataStartRow; r <= endRow; r++) {
    const cells = getRowCellsRawForData(ws, r, blockMaxCol, mergeRects);
    if (!cells.some((c) => c.trim())) continue;
    const record: Record<string, string> = {};
    for (let c = 0; c < Math.max(columnNames.length, cells.length); c++) {
      const key = columnNames[c] ?? `col_${c + 1}`;
      record[key] = cells[c] ?? '';
    }
    dataRows.push({ sheetRowNumber: r, record });
  }

  const stripped = stripFullyEmptyColumnsFromSubTable(headerRowsRaw, columnNames, dataRows);

  return {
    startRow,
    endRow,
    label,
    headerRowCount,
    headerRowsRaw: stripped.headerRowsRaw,
    columnNames: stripped.columnNames,
    dataStartRow,
    dataRows: stripped.dataRows,
  };
}

/** Última columna de Excel (XFD). Algunos archivos ponen merges decorativos `A15:XFD15`. */
const EXCEL_ABS_MAX_COL = 16384;
/**
 * Anchos ≥ este umbral en `dimensions`/`columnCount` casi nunca son tablas reales:
 * suelen venir de merges a todo el ancho (p. ej. A:XFD). En ese caso preferimos
 * el máximo por celdas con valor / merges acotados; si no, el browser se congela
 * iterando decenas de miles de columnas por fila.
 */
const UNRELIABLE_REPORTED_WIDTH = 512;

function cellHasStoredValue(cell: ExcelJS.Cell): boolean {
  const v = cell.value;
  if (v == null || v === '') return false;
  return true;
}

/**
 * Columnas a leer por fila.
 *
 * `worksheet.columnCount` / `dimensions.right` a veces quedan por debajo del
 * rango con datos — tomamos el máximo con el scan de celdas.
 *
 * También puede pasar lo inverso: merges `A:XFD` hacen que ExcelJS reporte
 * 16384 columnas y materialice miles de celdas-esclavas vacías. Eso no se
 * confía: se ignora el ancho reportado si es absurdo y se usa sólo contenido
 * real + merges que no lleguen a XFD.
 */
function inferWorksheetMaxColumn(ws: ExcelJS.Worksheet): number {
  let maxFromCells = 0;
  ws.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      // ExcelJS incluye esclavos de merge A:XFD con value=null en
      // includeEmpty:false; sin este filtro maxCol vuelve a 16384.
      if (!cellHasStoredValue(cell)) return;
      if (typeof colNumber === 'number' && colNumber > maxFromCells) maxFromCells = colNumber;
    });
  });

  let maxFromMerges = 0;
  for (const rect of parseSheetMergeRects(ws)) {
    // Merges decorativos a todo el ancho (leyendas / separadores).
    if (rect.right >= EXCEL_ABS_MAX_COL) continue;
    if (rect.right > maxFromMerges) maxFromMerges = rect.right;
  }

  const dm = ws.dimensions as { model?: { right?: number } } | undefined;
  let fromDim = typeof dm?.model?.right === 'number' ? dm.model.right : 0;
  let fromCount = ws.columnCount || 0;
  if (fromDim >= UNRELIABLE_REPORTED_WIDTH) fromDim = 0;
  if (fromCount >= UNRELIABLE_REPORTED_WIDTH) fromCount = 0;

  return Math.max(1, maxFromCells, maxFromMerges, fromDim, fromCount);
}

/** Máxima columna con valor en un rango de filas (p. ej. un bloque de tabla), sin depender del ancho global. */
function inferMaxColumnInSheetRowRange(ws: ExcelJS.Worksheet, startRow: number, endRow: number, floorMin: number): number {
  let max = Math.max(1, floorMin);
  for (let r = startRow; r <= endRow; r++) {
    const row = ws.getRow(r);
    if (!row.hasValues) continue;
    row.eachCell({ includeEmpty: false }, (_cell, colNumber) => {
      if (typeof colNumber === 'number' && colNumber > max) max = colNumber;
    });
  }
  return max;
}

/**
 * `console.table` en Chrome/Edge suele mostrar solo un subconjunto de columnas cuando hay muchas.
 * Aquí se registran siempre el listado completo de cabeceras y la matriz de datos (mismo orden de columnas).
 */
export function logParsedSubTableToConsole(t: ParsedSubTable, title: string): void {
  const ncol = t.columnNames.length;
  const nrow = t.dataRows.length;
  console.log(`${title} — resumen: ${ncol} columnas, ${nrow} filas de datos, ${t.headerRowsRaw.length} filas de cabecera en hoja`);
  console.log(`${title} — nombres de columna [orden 1…${ncol}] (p. ej. PREOCUPACIONAL, PERIÓDICO, RETIRO, REINCORPORACIÓN…):`, [...t.columnNames]);
  console.log(`${title} — cabeceras (filas del Excel, cada array = una fila, índice = columna):`, t.headerRowsRaw);
  const dataMatrix = t.dataRows.map((dr) => t.columnNames.map((col) => dr.record[col] ?? ''));
  console.log(`${title} — datos como matriz [fila de hoja, [col1…colN]] (mismo orden que «nombres de columna»):`);
  console.log(t.dataRows.map((dr, i) => [dr.sheetRowNumber, dataMatrix[i]]));

  const smallEnoughForTable = ncol <= 12 && nrow <= 40;
  if (smallEnoughForTable) {
    const headerAsTable = t.headerRowsRaw.map((row, rowIdx) => {
      const out: Record<string, string | number> = { filaCabecera: rowIdx + 1 };
      for (let i = 0; i < t.columnNames.length; i++) {
        const key = t.columnNames[i] || `col_${i + 1}`;
        out[key] = row[i] ?? '';
      }
      return out;
    });
    console.log(`${title} — cabecera (console.table):`);
    console.table(headerAsTable);
    console.log(`${title} — datos (console.table):`);
    console.table(t.dataRows.map((dr) => ({ fila: dr.sheetRowNumber, ...dr.record })));
  } else {
    console.log(
      `${title} — (console.table omitido: ${ncol} columnas y/o ${nrow} filas; la consola recortaría columnas. Usar la matriz y los nombres de arriba.)`
    );
  }
}

function buildCompactRows(ws: ExcelJS.Worksheet, maxCol: number): CompactSheetRow[] {
  const out: CompactSheetRow[] = [];
  ws.eachRow((row) => {
    const cells: string[] = [];
    let nonEmptyCount = 0;
    let topAnyCount = 0;
    let bottomAnyCount = 0;
    let leftAnyCount = 0;
    let rightAnyCount = 0;
    let topStrongCount = 0;
    let bottomStrongCount = 0;
    let leftStrongCount = 0;
    let rightStrongCount = 0;

    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      const text = resolvedCellText(cell);
      cells.push(text);
      if (text.length > 0) nonEmptyCount++;

      const border = cell.border;
      const topStyle = border?.top?.style;
      const bottomStyle = border?.bottom?.style;
      const leftStyle = border?.left?.style;
      const rightStyle = border?.right?.style;
      if (topStyle) {
        topAnyCount++;
        if (isStrongBorderStyle(topStyle)) topStrongCount++;
      }
      if (bottomStyle) {
        bottomAnyCount++;
        if (isStrongBorderStyle(bottomStyle)) bottomStrongCount++;
      }
      if (leftStyle) {
        leftAnyCount++;
        if (isStrongBorderStyle(leftStyle)) leftStrongCount++;
      }
      if (rightStyle) {
        rightAnyCount++;
        if (isStrongBorderStyle(rightStyle)) rightStrongCount++;
      }
    }

    if (nonEmptyCount > 0) {
      const sideAnyCount = leftAnyCount + rightAnyCount;
      const sideStrongCount = leftStrongCount + rightStrongCount;
      out.push({
        sheetRowNumber: row.number,
        cells,
        nonEmptyCount,
        topAnyCount,
        bottomAnyCount,
        leftAnyCount,
        rightAnyCount,
        topStrongCount,
        bottomStrongCount,
        leftStrongCount,
        rightStrongCount,
        sideAnyCount,
        sideStrongCount,
      });
    }
  });
  return out;
}

function limpiarNombreExamenEmbebido(nombre: string): string {
  return String(nombre ?? '')
    .replace(/^ex[aá]men\s+m[eé]dico\s+ocupacional\s+/i, '')
    .replace(/^pruebas\s+\w+\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Algunos DOCX fusionan varios exámenes con marcas Si/Sí en una sola celda:
 * "Funciones Vitales Si Si Si Anamnesis y examen físico Si Si Si".
 */
function expandirExamenesEmbebidosEnTexto(
  texto: string,
  activeColIdx: number[],
  headers: string[]
): Array<{ nombre: string; activos: string[] }> {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (!t || activeColIdx.length < 1) return [];
  if (!/\b(si|sí)\b/i.test(t)) return [];

  const markToken = '(?:Si|Sí|SI|No|NO|NA|N\\/A)';
  const marksGroup =
    activeColIdx.length === 1
      ? markToken
      : `${markToken}(?:\\s+${markToken}){${activeColIdx.length - 1}}`;
  const re = new RegExp(
    `([A-Za-zÁÉÍÓÚáéíóúñÑ][A-Za-zÁÉÍÓÚáéíóúñÑ0-9\\s/(),.'\\-]{2,90}?)\\s+(${marksGroup})`,
    'gi'
  );

  const out: Array<{ nombre: string; activos: string[] }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null) {
    const nombre = limpiarNombreExamenEmbebido(m[1]!.trim());
    if (nombre.length < 4) continue;
    const marks = m[2]!.trim().split(/\s+/);
    if (marks.length !== activeColIdx.length) continue;
    const activos = activeColIdx
      .filter((_, i) => esValorMarcaTextual(marks[i] ?? ''))
      .map((colIdx) => headers[colIdx] || `col_${colIdx + 1}`);
    if (activos.length === 0) continue;
    out.push({ nombre, activos });
  }
  return out;
}

function buildRowBlocks(
  dataRows: string[][],
  headers: string[],
  dataRowNumbers: number[]
): ExcelSheetLog['rowBlocks'] {
  const headerNorm = headers.map((h) => normalizeHeaderToken(h));
  // Detecta grupos de columnas contiguas cuyo header base (sin sufijo " · N")
  // es idéntico — típico de banners mergeados en Excel donde el header real
  // se pierde y solo queda el texto del banner replicado. Cada columna del
  // grupo tiene contenido distinto en las filas de datos (p. ej. categoría /
  // evaluación / descripción del examen).
  const stripDisambig = (h: string): string => h.replace(/\s*·\s*\d+\s*$/, '').trim();
  const bannerGroup: number[] = (() => {
    if (headers.length < 3) return [];
    let bestGroup: number[] = [];
    let curGroup: number[] = [];
    let curBase = '';
    for (let i = 0; i < headers.length; i++) {
      const raw = String(headers[i] ?? '').trim();
      const base = stripDisambig(raw).toLowerCase();
      const parece =
        base.length >= 12 &&
        !base.startsWith('col_') &&
        !/(precio|costo|perfil\s*\d|valor\s+venta|valor\s+unitario)/.test(base);
      if (parece && base === curBase) {
        curGroup.push(i);
      } else {
        if (curGroup.length > bestGroup.length) bestGroup = curGroup;
        curGroup = parece ? [i] : [];
        curBase = parece ? base : '';
      }
    }
    if (curGroup.length > bestGroup.length) bestGroup = curGroup;
    return bestGroup.length >= 2 ? bestGroup : [];
  })();

  const idxTipo = (() => {
    const t = headerNorm.findIndex((h) => h.includes('tipo de examen') || h === 'emo');
    if (t >= 0) return t;
    if (bannerGroup.length >= 3) return bannerGroup[0]!;
    return -1;
  })();
  // Caso "GF CONSULTOR" clásico: dos columnas "DESCRIPCIÓN GENERAL" contiguas —
  // la primera es CATEGORÍA (evaluación) y la segunda el examen.
  // Caso "GF export TuSalud": DESCRIPCIÓN GENERAL | EXAMEN | PRECIO UNITARIO | perfiles…
  // — la categoría va en DESCRIPCIÓN GENERAL y el nombre del estudio en EXAMEN.
  const descIdxs: number[] = [];
  for (let i = 0; i < headerNorm.length; i++) {
    const h = headerNorm[i]!;
    if (h.includes('descripción') || h.includes('descripcion')) descIdxs.push(i);
  }
  const hayDobleDescripcion =
    descIdxs.length >= 2 && descIdxs[1]! - descIdxs[0]! === 1;

  const idxExamenCol = (() => {
    return headerNorm.findIndex(
      (h) =>
        (/\bex[aá]menes?\b/.test(h) || h === 'examen' || h === 'examenes') &&
        !h.includes('tipo de examen') &&
        !h.includes('medico ocupacional') &&
        !h.includes('descripcion') &&
        !h.includes('descripción')
    );
  })();
  /** Export GF TuSalud / Premier: categoría + columna EXAMEN dedicada. */
  const hayDescYExamen =
    descIdxs.length >= 1 && idxExamenCol >= 0 && idxExamenCol !== descIdxs[0];

  const idxEval = (() => {
    const evalReal = headerNorm.findIndex((h) => h.includes('evaluación') || h.includes('evaluacion'));
    if (evalReal >= 0) return evalReal;
    if (hayDobleDescripcion) return descIdxs[0]!;
    // GF TuSalud: DESCRIPCIÓN GENERAL = categoría (SIN CATEGORÍA, Laboratorio…)
    if (hayDescYExamen) return descIdxs[0]!;
    if (bannerGroup.length >= 2) {
      return bannerGroup[bannerGroup.length - 2]!;
    }
    return -1;
  })();
  const idxDesc = (() => {
    if (hayDobleDescripcion) return descIdxs[1]!;
    // Preferir la columna EXAMEN sobre "descripción…" (evita tomar "SIN CATEGORÍA"
    // como nombre del examen).
    if (hayDescYExamen) return idxExamenCol;
    if (bannerGroup.length >= 2) {
      return bannerGroup[bannerGroup.length - 1]!;
    }
    if (idxExamenCol >= 0) return idxExamenCol;
    let d = headerNorm.findIndex(
      (h) =>
        h.includes('triaje') ||
        h.includes('descripción') ||
        h.includes('descripcion') ||
        h.includes('especificación') ||
        h.includes('especificacion') ||
        h.includes('detalle') ||
        h.includes('observaciones')
    );
    if (d >= 0) return d;
    // COPEINCA y similares: col. A = tipo, B = subcategoría, C = texto del estudio
    if (idxTipo >= 0 && idxEval >= 0) {
      const candidate = idxEval + 1;
      if (candidate !== idxTipo && candidate < headers.length) return candidate;
    }
    return -1;
  })();
  // Columna que contiene el precio en el propio archivo (no perfil, no metadata).
  const idxPrecio = (() => {
    return headerNorm.findIndex((h, i) => {
      if (i === idxTipo || i === idxEval || i === idxDesc) return false;
      // 'precio' o 'costo' solos u con calificadores (unitario, sin igv, con igv),
      // sin que sea un nombre de perfil.
      return /(^|\s|>)\s*(precio|costos?)(\s+(unitario|sin\s+igv|con\s+igv|inc\s+igv))?\s*($|>)/.test(
        h
      );
    });
  })();

  const activeColIdx = headers
    .map((h, i) => ({ h: normalizeHeaderToken(h), i }))
    .filter(({ h, i }) => {
      if (i === idxTipo || i === idxEval || i === idxDesc || i === idxPrecio) return false;
      if (!h) return false;
      if (h.includes('tipo de examen')) return false;
      if (h.includes('evaluación') || h.includes('evaluacion')) return false;
      if (h.includes('descripción') || h.includes('descripcion')) return false;
      if (h.includes('especificación') || h.includes('especificacion')) return false;
      // Columna etiqueta "EXAMEN" / "EXÁMENES" (no es un perfil).
      if (
        (/^ex[aá]menes?$/.test(h) || h === 'examen' || h === 'examenes') &&
        !h.includes('tipo de examen')
      ) {
        return false;
      }
      // Solo descartar 'precio' cuando es claramente el header de la columna PRECIO,
      // no cuando aparece dentro del nombre de un perfil (poco común, pero seguro).
      if (/(^|\s|>)\s*precio(\s+(unitario|sin\s+igv))?\s*($|>)/.test(h)) return false;
      if (/(^|\s|>)\s*costo(\s+(sin\s+igv|unitario))?\s*($|>)/.test(h)) return false;
      if (h.startsWith('col_')) return false;
      if (esColumnaIndiceNumeracion(h)) return false;
      return true;
    })
    .map(({ i }) => i);

  const out: ExcelSheetLog['rowBlocks'] = [];
  let currentBlock = 'SIN BLOQUE';
  const ensureBlock = (name: string) => {
    let b = out.find((x) => x.block === name);
    if (!b) {
      b = { block: name, rows: [] };
      out.push(b);
    }
    return b;
  };

  dataRows.forEach((row, idx) => {
    const tipo = idxTipo >= 0 ? (row[idxTipo] ?? '').trim() : '';
    if (tipo) currentBlock = tipo;
    const evaluacion = idxEval >= 0 ? (row[idxEval] ?? '').trim() : '';
    const descripcion = idxDesc >= 0 ? (row[idxDesc] ?? '').trim() : '';
    const activos = activeColIdx
      .filter((colIdx) => esValorMarcaTextual(row[colIdx] ?? ''))
      .map((colIdx) => headers[colIdx] || `col_${colIdx + 1}`);

    const textoCelda = [evaluacion, descripcion].filter(Boolean).join(' ').trim();
    const embebidos =
      activos.length === 0 && textoCelda
        ? expandirExamenesEmbebidosEnTexto(textoCelda, activeColIdx, headers)
        : [];

    if (embebidos.length > 0) {
      for (const emb of embebidos) {
        let precioArchivo: number | null = null;
        if (idxPrecio >= 0) {
          const raw = (row[idxPrecio] ?? '').trim();
          if (raw) {
            const cleaned = raw
              .replace(/[^\d.,-]/g, '')
              .replace(/\.(?=\d{3}(\D|$))/g, '')
              .replace(/,(\d{1,2})$/, '.$1')
              .replace(/,/g, '');
            const num = parseFloat(cleaned);
            if (Number.isFinite(num) && num > 0) precioArchivo = num;
          }
        }
        ensureBlock(currentBlock).rows.push({
          rowNumber: dataRowNumbers[idx] ?? -1,
          evaluacion: '',
          descripcion: emb.nombre,
          activos: emb.activos,
          precioArchivo,
        });
      }
      return;
    }

    if (
      activos.length >= 2 &&
      descripcion.length < 50 &&
      detectarTipoEmoDesdeHeader(descripcion).tipo
    ) {
      return;
    }
    const descNormHeader = stripAccents(descripcion).toLowerCase();
    if (activos.length >= 2 && /^descrip/.test(descNormHeader)) return;
    if (
      activos.length >= 2 &&
      /^pruebas\s+(especiales|oftalmolog|otorrinolaringolog|psicolog|laboratorio|ginecolog)/.test(
        descNormHeader
      )
    ) {
      return;
    }

    if (!evaluacion && !descripcion && activos.length === 0) return;

    // Eco de cabecera GF (fila VISITA mal clasificada como datos): "DESCRIPCIÓN GENERAL" + "EXAMEN".
    const evalNormEarly = stripAccents(evaluacion).toLowerCase();
    const descNormEarly = stripAccents(descripcion).toLowerCase();
    if (
      (/^descrip/.test(evalNormEarly) || /^descrip/.test(descNormEarly)) &&
      (/^examen(es)?$/.test(descNormEarly) ||
        /^examen(es)?$/.test(evalNormEarly) ||
        /^precio/.test(descNormEarly) ||
        /^precio/.test(evalNormEarly))
    ) {
      return;
    }
    if (/^examen(es)?$/.test(descNormEarly) && activos.length > 0 && !evaluacion) {
      return;
    }

    // Saltar filas que en realidad son totales/notas/leyendas, no exámenes.
    const evalNorm = evalNormEarly;
    const descNorm = descNormEarly;
    const esFilaTotalOLeyenda =
      evalNorm.startsWith('precio sin igv') ||
      evalNorm.startsWith('precio (') ||
      evalNorm.startsWith('precio no incluye') ||
      evalNorm.includes('no incluye igv') ||
      evalNorm.startsWith('precio total') ||
      evalNorm.startsWith('total cotiz') ||
      evalNorm.startsWith('total ') ||
      evalNorm === 'total' ||
      evalNorm.startsWith('subtotal') ||
      evalNorm.startsWith('leyenda') ||
      descNorm.startsWith('precio sin igv') ||
      descNorm.startsWith('precio (') ||
      descNorm.startsWith('precio no incluye') ||
      descNorm.includes('no incluye igv') ||
      descNorm.startsWith('precio total') ||
      descNorm.startsWith('total cotiz') ||
      descNorm.startsWith('total ') ||
      descNorm === 'total' ||
      descNorm.startsWith('subtotal');
    if (esFilaTotalOLeyenda) {
      return;
    }

    let precioArchivo: number | null = null;
    if (idxPrecio >= 0) {
      const raw = (row[idxPrecio] ?? '').trim();
      if (raw) {
        // Acepta formatos "S/ 25.50", "25,50", "25"
        const cleaned = raw
          .replace(/[^\d.,-]/g, '')
          .replace(/\.(?=\d{3}(\D|$))/g, '') // miles con punto
          .replace(/,(\d{1,2})$/, '.$1') // decimal con coma
          .replace(/,/g, '');
        const num = parseFloat(cleaned);
        if (Number.isFinite(num) && num > 0) precioArchivo = num;
      }
    }

    ensureBlock(currentBlock).rows.push({
      rowNumber: dataRowNumbers[idx] ?? -1,
      evaluacion,
      descripcion,
      activos,
      precioArchivo,
    });
  });

  return out.filter((b) => b.rows.length > 0);
}


export function processLoadedExcelWorkbook(wb: ExcelJS.Workbook, options?: ReadExcelAllSheetsOptions): ExcelSheetLog[] {
  const sheets = wb.worksheets.filter((ws) => shouldIncludeWorksheetForRead(ws, options)).map((ws) => {
    const maxCol = inferWorksheetMaxColumn(ws);
    const categoryByCol = getCategoryByColumn(ws, maxCol);
    const compactRows = buildCompactRows(ws, maxCol);
    const rows = compactRows.map((r) => r.cells);

    const headerRange = detectHeaderRowsRange(rows);
    const headerRowIdx = headerRange.to;
    const headerSheetRowNumber = headerRowIdx >= 0 ? compactRows[headerRowIdx]?.sheetRowNumber ?? -1 : -1;
    const sheetKind = detectSheetKind(ws.name, rows);
    const relevanceScore = computeRelevanceScore(rows, sheetKind);
    const headerRowsRaw =
      headerRange.from >= 0 && headerRange.to >= headerRange.from
        ? rows.slice(headerRange.from, headerRange.to + 1)
        : [];
    // Si la cabecera es multi-fila (perfil + tipo EMO), construye nombres
    // compuestos jerárquicos. Si es una sola, queda igual que antes.
    const composedHeaders =
      headerRowsRaw.length > 1 ? buildCompositeColumnNames(headerRowsRaw) : (headerRowsRaw[0] ?? []);
    const emoTipoByCol = getEmoTipoLabelByColumnAbove(ws, maxCol, headerSheetRowNumber);
    const headers = ensureUniqueColumnLabels(
      composedHeaders.map((h, i) => {
        const sub = (h || '').trim();
        const cat = (categoryByCol[i] || '').trim();
        const emo = (emoTipoByCol[i] || '').trim();
        const parts: string[] = [];
        const seen = new Set<string>();
        const tryPush = (v: string) => {
          const t = v.trim();
          if (!t) return;
          const k = normalizeHeaderToken(t);
          if (!k || seen.has(k)) return;
          // Si el valor compuesto ya contiene la categoría/emo, no la repetimos.
          for (const existing of parts) {
            if (normalizeHeaderToken(existing).includes(k)) return;
          }
          seen.add(k);
          parts.push(t);
        };
        tryPush(emo);
        tryPush(cat);
        tryPush(sub);
        if (parts.length === 0) return `col_${i + 1}`;
        return parts.join(' > ');
      })
    );
    const categoryByHeader = headers.map((_, i) => (categoryByCol[i] || 'GENERAL').trim() || 'GENERAL');
    const groupedHeaders: Record<string, string[]> = {};
    headers.forEach((header, i) => {
      const category = categoryByHeader[i];
      if (!groupedHeaders[category]) groupedHeaders[category] = [];
      groupedHeaders[category].push(header);
    });

    const dataRowsRaw = headerRowIdx >= 0 ? compactRows.slice(headerRowIdx + 1) : [];
    const dataRows = dataRowsRaw.filter((r) => r.cells.some((cell) => cell.trim().length > 0));
    const tableRows = dataRows.map((rowMeta) => {
      const row = rowMeta.cells;
      const obj: Record<string, string> = {};
      for (let i = 0; i < Math.max(headers.length, row.length); i++) {
        const key = (headers[i] && headers[i].trim()) || `col_${i + 1}`;
        obj[key] = row[i] ?? '';
      }
      obj.__row = String(rowMeta.sheetRowNumber);
      return obj;
    });

    const rowBlocks = buildRowBlocks(
      dataRows.map((r) => r.cells),
      headers,
      dataRows.map((r) => r.sheetRowNumber)
    );
    /** Todas las pestañas: tablas = bloques de filas consecutivas con datos, separados por filas vacías. */
    const tableSections = detectContiguousNonEmptyTableBlocks(ws, maxCol);
    const parsedSubTables = tableSections.map((sec) =>
      parseSubTableFromBlock(ws, maxCol, sec.startRow, sec.endRow)
    );

    // Si la hoja sigue el formato “vertical compacto con secciones numeradas”
    // (LIMTECK y similares), reescribimos los `label` de cada sub-tabla con
    // un texto significativo derivado del título de sección y del tipo EMO,
    // ya que el heurístico de bloques solo ve la primera celda y a menudo
    // termina con labels poco útiles tipo "1", "OCUPACIONAL ANUAL", etc.
    const sugeridos = derivarLabelsSubTablasFormatoVertical(
      rows,
      compactRows.map((r) => r.sheetRowNumber)
    );
    if (sugeridos.length > 0) {
      const usados = new Set<number>();
      for (const sub of parsedSubTables) {
        // Buscamos el label sugerido cuyo `startRowSheet1Based` cae dentro
        // del rango [startRow, endRow] de esta sub-tabla; en caso de
        // empate, preferimos el más cercano al startRow real.
        let mejor = -1;
        let mejorDist = Number.POSITIVE_INFINITY;
        for (let i = 0; i < sugeridos.length; i++) {
          if (usados.has(i)) continue;
          const s = sugeridos[i];
          if (s.startRowSheet1Based < sub.startRow || s.startRowSheet1Based > sub.endRow) continue;
          const dist = Math.abs(s.startRowSheet1Based - sub.startRow);
          if (dist < mejorDist) {
            mejor = i;
            mejorDist = dist;
          }
        }
        if (mejor >= 0) {
          usados.add(mejor);
          sub.label = sugeridos[mejor].label;
          sub.isSeccionProtocoloEstructural = true;
        }
      }
    }

    const allSheetRowNumbers = compactRows.map((r) => r.sheetRowNumber);
    // Con cabecera multinivel (p. ej. HUDBAY: perfil + sexo + EMPO/costo)
    // conservamos desde `from` para que extractores especializados lean el
    // sexo. En cabecera de 1 fila, from === to y el comportamiento no cambia.
    const rowsSliceFrom =
      headerRange.from >= 0 && headerRange.from <= headerRowIdx
        ? headerRange.from
        : headerRowIdx;
    const sheetRowNumbersOut =
      rowsSliceFrom >= 0 ? allSheetRowNumbers.slice(rowsSliceFrom) : allSheetRowNumbers;
    return {
      sheetName: ws.name,
      sheetKind,
      relevanceScore,
      headerRowNumber: headerSheetRowNumber,
      dataRowCount: tableRows.length,
      headers,
      categoryByHeader,
      groupedHeaders,
      rows: rowsSliceFrom >= 0 ? rows.slice(rowsSliceFrom) : rows,
      sheetRowNumbers: sheetRowNumbersOut,
      tableRows,
      rowBlocks,
      tableSections,
      parsedSubTables,
    };
  });

  const kindOrder: Record<ExcelSheetLog['sheetKind'], number> = {
    programacion: 1,
    protocolo: 2,
    ppp: 3,
    vigencia: 4,
    criterios: 5,
    parametros: 6,
    otros: 7,
  };

  // Si hay hoja de programación con datos (caso plantilla de carga), priorizar solo esa.
  const programacionConDatos = sheets.filter((s) => s.sheetKind === 'programacion' && s.dataRowCount > 0);
  if (programacionConDatos.length > 0) {
    return programacionConDatos.sort((a, b) => b.relevanceScore - a.relevanceScore || a.sheetName.localeCompare(b.sheetName));
  }

  // Si no hay programación, incluir varias pestañas útiles (como protocolos sin precios), ordenadas por tipo y relevancia.
  return sheets
    .filter((s) => s.relevanceScore >= 2 && s.rows.length > 0)
    .sort(
      (a, b) =>
        kindOrder[a.sheetKind] - kindOrder[b.sheetKind] ||
        b.relevanceScore - a.relevanceScore ||
        b.dataRowCount - a.dataRowCount ||
        a.sheetName.localeCompare(b.sheetName)
    );
}

