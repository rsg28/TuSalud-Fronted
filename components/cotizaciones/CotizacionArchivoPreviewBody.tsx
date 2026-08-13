import { useState, useMemo, memo, useCallback, type ReactNode } from 'react';
import { StyleSheet, View, ScrollView, Platform, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import {
  ImportArchivoPreviewSheetToolbar,
  type ImportArchivoPreviewTab,
} from '@/components/import/ImportArchivoPreviewSheetToolbar';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { CotizacionArchivoPreviewState } from '@/contexts/VentasContext';
import type { ExcelSheetLog, ParsedSubTable } from '@/components/ventas/VentasPedidos';
import type { PdfPerfilTabla } from '@/services/api';
import { pdfTextoEsHeaderConocido, pdfTituloSeccionDesdeTabla } from '@/lib/extraerPerfilesProtocoloCotizacion';
import {
  computeDataVerticalMergeFlags,
  normalizeProtocolPreviewDataRows,
} from '@/lib/previewPdfProtocolDataRows';

const PREVIEW_EXCEL_DATA_ROWS = 48;
const PREVIEW_EXCEL_FLAT_ROWS = 40;
/** PDF: más filas visibles; la cabecera detectada no cuenta contra este tope de datos. */
const PREVIEW_PDF_DATA_ROWS = 120;

const FIRST_COL_W = 56;
const REST_COL_MIN = 108;
const REST_COL_MAX = 280;

const HEADER_LEVEL_BG_LIGHT = ['#93c5fd', '#6ee7b7', '#fcd34d', '#c4b5fd', '#fda4af'] as const;
const HEADER_LEVEL_BG_DARK = ['#1e3a5f', '#14532d', '#713f12', '#4c1d95', '#831843'] as const;

/**
 * Acorta nombres de columna multinivel ("CAT > SUB > LEAF") mostrando, para cada
 * columna, la menor cantidad de segmentos contando desde el final que la hagan
 * única en la lista. Ejemplos:
 *  - ["EXAMEN > EVALUACIÓN", "EXAMEN > ESPECIFICACION", "PRECIO"]
 *      -> ["EVALUACIÓN", "ESPECIFICACION", "PRECIO"]
 *  - ["ADMINISTRATIVO > De Ingreso", "OPERATIVOS > De Ingreso", "OPERATIVOS > Periódico"]
 *      -> ["ADMINISTRATIVO > De Ingreso", "OPERATIVOS > De Ingreso", "Periódico"]
 *
 * Es estable: si los nombres no son multinivel, se mantienen iguales.
 */
function shortenColumnLabelsForPreview(columnNames: string[]): string[] {
  if (columnNames.length < 2) return [...columnNames];
  const splitRe = /\s*>\s*/;
  const parts = columnNames.map((raw) =>
    raw
      .split(splitRe)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
  );
  if (parts.every((p) => p.length <= 1)) return [...columnNames];

  // Para cada columna, vamos agregando segmentos desde el final hasta que la cola
  // sea única respecto a las demás columnas.
  const shortened = parts.map((own, idx) => {
    if (own.length === 0) return columnNames[idx] ?? '';
    for (let take = 1; take <= own.length; take++) {
      const candidate = own.slice(own.length - take).join(' > ');
      const candKey = candidate.toLowerCase();
      let unique = true;
      for (let j = 0; j < parts.length; j++) {
        if (j === idx) continue;
        const other = parts[j];
        if (other.length === 0) continue;
        const otherTail = other.slice(Math.max(0, other.length - take)).join(' > ').toLowerCase();
        if (otherTail === candKey) {
          unique = false;
          break;
        }
      }
      if (unique || take === own.length) return candidate;
    }
    return own.join(' > ');
  });

  if (shortened.every((s) => !s.trim())) return [...columnNames];
  return shortened;
}

/** Etiqueta legible según el tipo inferido de la hoja (sin nombres de cliente). */
function excelSheetKindDescripcion(kind: ExcelSheetLog['sheetKind']): string {
  switch (kind) {
    case 'protocolo':
      return 'Protocolo EMO';
    case 'programacion':
      return 'Programación';
    case 'ppp':
      return 'Programación PPP';
    case 'vigencia':
      return 'Vigencia';
    case 'criterios':
      return 'Criterios de aptitud';
    case 'parametros':
      return 'Parámetros';
    default:
      return 'Datos del archivo';
  }
}

/**
 * Decide si una sub-tabla detectada es realmente una tabla de protocolo /
 * exámenes que merezca mostrarse en la vista previa. Sirve para descartar
 * los bloques de "metadatos del documento" (Código, Revisión, Vigencia, Alcance,
 * Leyenda, ...) que se detectan como sub-tablas pero no aportan al usuario.
 */
function subTablasVisiblesEnSheet(sheet: ExcelSheetLog): ParsedSubTable[] {
  const subTablasFiltradas =
    sheet.parsedSubTables && sheet.parsedSubTables.length > 0
      ? sheet.sheetKind === 'protocolo' || sheet.sheetKind === 'ppp'
        ? sheet.parsedSubTables.filter((s) => subTableLooksRelevanteParaProtocolo(s))
        : sheet.parsedSubTables
      : [];
  return subTablasFiltradas.length > 0
    ? subTablasFiltradas
    : sheet.parsedSubTables ?? [];
}

function subTableLooksRelevanteParaProtocolo(sub: ParsedSubTable): boolean {
  // Si el detector estructural ya identificó esta sub-tabla como sección
  // de protocolo (formato vertical compacto), la consideramos relevante
  // sin más, aunque tenga pocas filas marcadas (p. ej. EXAMEN CONDICIONAL
  // o EXAMENES TOXICOLOGICOS con un solo examen).
  if (sub.isSeccionProtocoloEstructural) return true;
  // Cualquier columna con tokens típicos de protocolo cuenta como relevante.
  const headerTieneTokenProtocolo = sub.columnNames.some((c) =>
    /(evaluaci[oó]n|especificaci[oó]n|tipo\s*de\s*examen|\bexamen\b|\bperfil\b|\bges\b|preocupacional|peri[oó]dic[oa]|retiro|ingreso|reincorporaci[oó]n|precio)/i.test(
      c
    )
  );
  // Filas de datos con marcas activas (X / ✓ / si) o con NR — claro indicador
  // de que es una matriz de protocolo.
  let filasConMarca = 0;
  for (const r of sub.dataRows) {
    for (const v of Object.values(r.record)) {
      const t = (v ?? '').trim().toLowerCase();
      if (t === 'x' || t === '✓' || t === '✔' || t === 'si' || t === 'sí' || t === 'nr') {
        filasConMarca++;
        break;
      }
    }
  }
  if (filasConMarca >= 2) return true;
  if (headerTieneTokenProtocolo && sub.dataRows.length >= 2) return true;
  // Caso típico de bloque "metadatos": pocas filas, sin marcas, sin tokens fuertes.
  return false;
}

function sheetHeaderRowBg(level: number, isLight: boolean): string {
  const arr = isLight ? HEADER_LEVEL_BG_LIGHT : HEADER_LEVEL_BG_DARK;
  return arr[level % arr.length];
}

/** Misma anchura por índice de columna en todas las filas → rejilla alineada. */
function computeFixedColumnWidths(rows: string[][]): number[] {
  if (rows.length === 0) return [];
  const n = Math.max(...rows.map((r) => r.length));
  const widths: number[] = [];
  for (let c = 0; c < n; c++) {
    if (c === 0) {
      widths.push(FIRST_COL_W);
      continue;
    }
    let maxLen = 0;
    for (const r of rows) {
      const s = (r[c] ?? '').replace(/\s+/g, ' ').trim();
      maxLen = Math.max(maxLen, Math.min(64, s.length));
    }
    const w = Math.round(18 + maxLen * 6.4);
    widths.push(Math.min(REST_COL_MAX, Math.max(REST_COL_MIN, w)));
  }
  return widths;
}

function padRow(row: string[], len: number): string[] {
  const out = row.slice(0, len);
  while (out.length < len) out.push('');
  return out;
}

function rowHasDescriptiveTextForPreview(row: string[]): boolean {
  // col 0 = número de fila en hoja (UI), no cuenta como descripción.
  for (let c = 1; c < row.length; c++) {
    const v = String(row[c] ?? '').trim();
    if (!v) continue;
    if (/^[xX✓✔]$/.test(v)) continue;
    if (/^NO\s*INDICA$/i.test(v)) continue;
    return true;
  }
  return false;
}

function rowHasMeaningfulExamTextForPreview(row: string[]): boolean {
  // Se usa ANTES de normalizar merges: evita que una fila puente vacía
  // (sólo X/NO INDICA) reciba luego la categoría propagada y sobreviva.
  for (let c = 1; c < row.length; c++) {
    const v = String(row[c] ?? '').trim();
    if (!v) continue;
    if (/^[xX✓✔]$/.test(v)) continue;
    if (/^NO\s*INDICA$/i.test(v)) continue;
    if (/^\d{1,2}\s*[\)\.]/.test(v)) return true;
    if (/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v)) return true;
  }
  return false;
}

function rowHasSubExamTokenForPreview(row: string[]): boolean {
  for (let c = 1; c < row.length; c++) {
    const v = String(row[c] ?? '').trim();
    if (/^\d{1,2}\s*[\)\.]/.test(v)) return true;
  }
  return false;
}

function rowTextCellsForBridgeCheck(row: string[]): Array<{ col: number; value: string }> {
  const out: Array<{ col: number; value: string }> = [];
  for (let c = 1; c < row.length; c++) {
    const v = String(row[c] ?? '').trim();
    if (!v) continue;
    if (/^[xX✓✔]$/.test(v)) continue;
    if (/^NO\s*INDICA$/i.test(v)) continue;
    if (/^\d{1,2}\s*[\)\.]/.test(v)) continue;
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v)) continue;
    out.push({ col: c, value: v.toLowerCase() });
  }
  return out;
}

function rowLooksDuplicatedBridgeBetweenSubExams(rows: string[][], idx: number): boolean {
  const row = rows[idx];
  if (!row) return false;
  if (rowHasSubExamTokenForPreview(row)) return false;
  let prevSubIdx = -1;
  for (let p = idx - 1; p >= 0; p--) {
    if (rowHasSubExamTokenForPreview(rows[p]!)) {
      prevSubIdx = p;
      break;
    }
    if (rowHasDescriptiveTextForPreview(rows[p]!) && rowTextCellsForBridgeCheck(rows[p]!).length > 0) break;
  }
  let nextSubIdx = -1;
  for (let n = idx + 1; n < rows.length; n++) {
    if (rowHasSubExamTokenForPreview(rows[n]!)) {
      nextSubIdx = n;
      break;
    }
    if (rowHasDescriptiveTextForPreview(rows[n]!) && rowTextCellsForBridgeCheck(rows[n]!).length > 0) break;
  }
  if (prevSubIdx < 0 || nextSubIdx < 0) return false;
  const prev = rows[prevSubIdx]!;
  const next = rows[nextSubIdx]!;
  const hasMark = row.some((c) => /^[xX✓✔]$/.test(String(c ?? '').trim()));
  if (!hasMark) return false;
  const texts = rowTextCellsForBridgeCheck(row);
  if (texts.length === 0) return false;
  return texts.every(({ col, value }) => {
    const pv = String(prev[col] ?? '').trim().toLowerCase();
    const nv = String(next[col] ?? '').trim().toLowerCase();
    return pv === value || nv === value;
  });
}

function hasNearbySubExam(rows: string[][], idx: number, direction: -1 | 1, maxSteps = 6): boolean {
  let steps = 0;
  let i = idx + direction;
  while (i >= 0 && i < rows.length && steps < maxSteps) {
    if (rowHasSubExamTokenForPreview(rows[i]!)) return true;
    i += direction;
    steps++;
  }
  return false;
}

function rowLooksBridgeRowAggressive(rows: string[][], idx: number): boolean {
  const row = rows[idx];
  if (!row) return false;
  if (rowHasSubExamTokenForPreview(row)) return false;
  const hasMark = row.some((c) => /^[xX✓✔]$/.test(String(c ?? '').trim()));
  if (!hasMark) return false;
  const hasPrevSub = hasNearbySubExam(rows, idx, -1);
  const hasNextSub = hasNearbySubExam(rows, idx, 1);
  if (!hasPrevSub || !hasNextSub) return false;

  const textCells = rowTextCellsForBridgeCheck(row);
  // Fila totalmente vacía de texto (sólo X/NO INDICA) entre sub-exámenes.
  if (textCells.length === 0) return true;

  // Texto único repetido por merge (p. ej. "Oftalmológica Completo") entre sub-exámenes.
  const uniq = new Set(textCells.map((t) => t.value));
  if (uniq.size === 1) {
    const val = textCells[0]!.value;
    const prev = idx > 0 ? rowTextCellsForBridgeCheck(rows[idx - 1] ?? []).some((x) => x.value === val) : false;
    const next =
      idx + 1 < rows.length ? rowTextCellsForBridgeCheck(rows[idx + 1] ?? []).some((x) => x.value === val) : false;
    if (prev || next) return true;
  }
  return false;
}

function isPropagatedCategoryText(rows: string[][], rowIdx: number, colIdx: number, value: string): boolean {
  const val = value.trim().toLowerCase();
  if (!val) return false;
  const row = rows[rowIdx] ?? [];
  if (rowHasSubExamTokenForPreview(row)) return false;
  const prev = rowIdx > 0 ? rows[rowIdx - 1] : undefined;
  const next = rowIdx + 1 < rows.length ? rows[rowIdx + 1] : undefined;
  const prevSame = prev ? String(prev[colIdx] ?? '').trim().toLowerCase() === val : false;
  const nextSame = next ? String(next[colIdx] ?? '').trim().toLowerCase() === val : false;
  if (!(prevSame || nextSame)) return false;
  return /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(value) && !/^\d{1,2}\s*[\)\.]/.test(value);
}

function rowHasOwnExamTextForRender(rows: string[][], idx: number): boolean {
  const row = rows[idx] ?? [];
  if (rowHasSubExamTokenForPreview(row)) return true;
  for (let c = 1; c < row.length; c++) {
    const v = String(row[c] ?? '').trim();
    if (!v) continue;
    if (/^[xX✓✔]$/.test(v)) continue;
    if (/^NO\s*INDICA$/i.test(v)) continue;
    if (isPropagatedCategoryText(rows, idx, c, v)) continue;
    if (/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v)) return true;
  }
  return false;
}

function compactPreviewBridgeRows(rows: string[][]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (!rowHasOwnExamTextForRender(rows, i)) continue;
    if (rowLooksBridgeRowAggressive(rows, i)) continue;
    if (rowLooksDuplicatedBridgeBetweenSubExams(rows, i)) continue;
    out.push(row);
  }
  return out;
}

type PreviewPalette = {
  border: string;
  borderStrong: string;
  headerBg: string;
  headerTitleRowBg: string;
  cellBg: string;
  cellBgStripe: string;
  firstColBg: string;
  firstColHeaderBg: string;
  muted: string;
  primary: string;
  cardBg: string;
  scrollHintBg: string;
  isLight: boolean;
};

type Props = {
  preview: CotizacionArchivoPreviewState;
  /** Textos de ayuda: cotizaciones (por defecto) vs perfiles EMO. */
  previewContext?: 'cotizaciones' | 'emo-perfiles';
};

/**
 * En filas de datos sólo queremos fusionar celdas horizontalmente cuando el valor
 * repetido es claramente una "etiqueta" extendida (por ejemplo un título que ocupa
 * varias columnas en el PDF original: "PERSONAL DE LIMPIEZA TODAS LAS SEDES").
 * NO debemos fusionar marcas (x, ✓), números, ni tokens de precio, porque cada
 * columna representa un examen distinto y la repetición es semánticamente válida.
 */
function isLabelLikeDataValue(val: string): boolean {
  const t = val.trim();
  if (!t) return false;
  if (t.length < 4) return false;
  if (/^[xX✓✔\-•·]$/.test(t)) return false;
  if (/^S\/\s*\d/i.test(t)) return false;
  if (/^\d+([.,]\d+)?$/.test(t)) return false;
  // Debe contener al menos una letra para considerarse etiqueta.
  return /[A-Za-zÑñÁÉÍÓÚáéíóú]/.test(t);
}

/**
 * Detecta tramos (i..i+k) de celdas idénticas no vacías y los fusiona visualmente en
 * un solo bloque con el ancho sumado. En filas de datos sólo fusionamos cuando el
 * valor parece una etiqueta (ver isLabelLikeDataValue) para no colapsar marcas
 * independientes (p. ej. "x | x | x" en una fila de exámenes).
 * La columna 0 es el indicador de tipo de fila (≡ / ·) y siempre se mantiene separada.
 */
function computeRowSegments(
  cells: string[],
  variant: 'columnLabels' | 'sheetHeader' | 'data'
): { start: number; end: number }[] {
  const n = cells.length;
  const segments: { start: number; end: number }[] = [];
  if (n === 0) return segments;
  // La columna indicadora (i=0) nunca se fusiona.
  segments.push({ start: 0, end: 0 });
  const isDataVariant = variant === 'data';
  let i = 1;
  while (i < n) {
    const val = (cells[i] ?? '').trim();
    const mergeableValue = isDataVariant ? isLabelLikeDataValue(val) : !!val;
    if (!mergeableValue) {
      segments.push({ start: i, end: i });
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < n && (cells[j + 1] ?? '').trim() === val) j += 1;
    segments.push({ start: i, end: j });
    i = j + 1;
  }
  return segments;
}

type HeaderRowMeta = {
  variant: 'columnLabels' | 'sheetHeader';
  sheetHeaderLevel?: number;
};

type VerticalMergeFlags = {
  /** Columnas cuya celda en esta fila es continuación de la celda de la fila anterior (se renderizan vacías). */
  continuationCols: Set<number>;
  /** Columnas cuya celda en esta fila debe ocultar su borde inferior (la fila siguiente continúa el valor). */
  suppressBottomCols: Set<number>;
  /** Override de color de fondo por columna (se usa en celdas de continuación para igualar el color de la celda raíz). */
  cellBgOverrides: Map<number, string>;
  /** Etiqueta de categoría en bloque alto: texto vertical en la fila ancla del grupo. */
  verticalLabelCols?: Set<number>;
};

/**
 * Color de fondo para una celda de cabecera. Extraído para poder reutilizarlo al calcular
 * el color de fondo de la celda raíz de un bloque vertical fusionado.
 */
function getHeaderCellBg(
  meta: HeaderRowMeta,
  colIndex: number,
  palette: PreviewPalette
): string {
  const { variant, sheetHeaderLevel } = meta;
  const isFirst = colIndex === 0;
  if (isFirst) {
    if (variant === 'sheetHeader' && sheetHeaderLevel != null) {
      return sheetHeaderRowBg(sheetHeaderLevel, palette.isLight);
    }
    return palette.firstColHeaderBg;
  }
  if (variant === 'columnLabels') return palette.headerTitleRowBg;
  if (variant === 'sheetHeader' && sheetHeaderLevel != null) {
    return sheetHeaderRowBg(sheetHeaderLevel, palette.isLight);
  }
  return palette.cellBg;
}

/**
 * Dado un arreglo de filas de cabecera (ya normalizadas al mismo número de columnas),
 * calcula para cada fila las columnas que son continuación de la celda de arriba y las
 * columnas cuyo borde inferior debe ocultarse (porque la celda de abajo es continuación).
 * También calcula un override de color para que cada grupo fusionado verticalmente
 * muestre el mismo color de fondo que la celda raíz.
 * Solo se fusiona en la columna i >= 1 y cuando el valor no está vacío.
 */
function computeVerticalMergeFlags(
  headerRows: string[][],
  rowMeta: HeaderRowMeta[],
  palette: PreviewPalette
): VerticalMergeFlags[] {
  const R = headerRows.length;
  const flags: VerticalMergeFlags[] = Array.from({ length: R }, () => ({
    continuationCols: new Set<number>(),
    suppressBottomCols: new Set<number>(),
    cellBgOverrides: new Map<number, string>(),
  }));
  if (R === 0) return flags;
  const colCount = Math.max(0, ...headerRows.map((r) => r.length));
  for (let c = 1; c < colCount; c++) {
    let r = 0;
    while (r < R) {
      const val = (headerRows[r]?.[c] ?? '').trim();
      if (!val) {
        r += 1;
        continue;
      }
      let end = r;
      while (end + 1 < R && (headerRows[end + 1]?.[c] ?? '').trim() === val) end += 1;
      if (end > r) {
        const rootMeta = rowMeta[r];
        const rootBg = rootMeta ? getHeaderCellBg(rootMeta, c, palette) : undefined;
        // Fila ancla: la del medio del grupo para aproximar un centrado vertical
        // del texto dentro del bloque visual fusionado.
        const anchor = Math.floor((r + end) / 2);
        for (let k = r; k < end; k++) {
          flags[k]!.suppressBottomCols.add(c);
        }
        for (let k = r; k <= end; k++) {
          if (k !== anchor) flags[k]!.continuationCols.add(c);
          if (rootBg) flags[k]!.cellBgOverrides.set(c, rootBg);
        }
      }
      r = end + 1;
    }
  }
  return flags;
}

const PreviewTableRow = memo(function PreviewTableRow({
  cells,
  variant,
  palette,
  dataRowIndex,
  sheetHeaderLevel,
  columnWidths,
  continuationCols,
  suppressBottomCols,
  cellBgOverrides,
  verticalLabelCols,
}: {
  cells: string[];
  variant: 'columnLabels' | 'sheetHeader' | 'data';
  palette: PreviewPalette;
  dataRowIndex?: number;
  sheetHeaderLevel?: number;
  columnWidths: number[];
  continuationCols?: Set<number>;
  suppressBottomCols?: Set<number>;
  cellBgOverrides?: Map<number, string>;
  verticalLabelCols?: Set<number>;
}) {
  const isData = variant === 'data';
  const stripe = isData && dataRowIndex != null && dataRowIndex % 2 === 1;
  const bgRow = stripe ? palette.cellBgStripe : palette.cellBg;
  const n = columnWidths.length;
  const padded = padRow(cells, n);
  const segments = computeRowSegments(padded, variant);

  return (
    <View style={styles.gridRow}>
      {segments.map(({ start, end }) => {
        const i = start;
        let w = 0;
        for (let k = start; k <= end; k++) w += columnWidths[k] ?? FIRST_COL_W;
        const text = padded[i] ?? '';
        const isFirst = i === 0;
        const isHeaderKind = variant !== 'data';

        // Fusión vertical: como las celdas dentro de un segmento horizontal
        // ya tienen el mismo valor, basta con chequear la columna de inicio.
        const isContinuation = !!(continuationCols && continuationCols.has(i));
        const hideBottom = !!(suppressBottomCols && suppressBottomCols.has(i));
        const bgOverride = cellBgOverrides?.get(i);

        // Un "bloque grande" es una celda fusionada horizontal u verticalmente.
        const isHorizontallyMerged = end > start;
        const isVerticallyMerged = hideBottom || isContinuation;
        const isLargeBlock = isHorizontallyMerged || isVerticallyMerged;

        let cellBg: string;
        if (bgOverride) {
          cellBg = bgOverride;
        } else if (isFirst) {
          if (variant === 'sheetHeader' && sheetHeaderLevel != null) {
            cellBg = sheetHeaderRowBg(sheetHeaderLevel, palette.isLight);
          } else if (isHeaderKind) {
            cellBg = palette.firstColHeaderBg;
          } else {
            cellBg = palette.firstColBg;
          }
        } else if (variant === 'columnLabels') {
          cellBg = palette.headerTitleRowBg;
        } else if (variant === 'sheetHeader' && sheetHeaderLevel != null) {
          cellBg = sheetHeaderRowBg(sheetHeaderLevel, palette.isLight);
        } else {
          cellBg = bgRow;
        }

        const isColumnLabelRow = variant === 'columnLabels';
        // La fila de títulos de columna mantiene su acento inferior grueso salvo que
        // su valor continúe hacia abajo (lo cual no ocurre porque las siguientes son filas de datos).
        const bottomAccent =
          isColumnLabelRow && i > 0 && !hideBottom
            ? { borderBottomWidth: 2, borderBottomColor: palette.primary }
            : {};

        const bottomBorderColor = hideBottom ? 'transparent' : palette.border;
        const centerStyle = isLargeBlock && !isFirst
          ? ({ justifyContent: 'center', alignItems: 'center' } as const)
          : null;
        const centerTextStyle = isLargeBlock && !isFirst ? { textAlign: 'center' as const } : null;
        const useVerticalLabel =
          !isContinuation &&
          !isColumnLabelRow &&
          !!(verticalLabelCols && verticalLabelCols.has(i)) &&
          !!text;

        return (
          <View
            key={i}
            style={[
              styles.gridCell,
              {
                width: w,
                minWidth: w,
                maxWidth: w,
                flexShrink: 0,
                backgroundColor: cellBg,
                borderRightColor: palette.border,
                borderBottomColor: bottomBorderColor,
                paddingVertical: isContinuation && !isFirst ? 5 : 10,
              },
              isFirst && styles.gridCellFirst,
              centerStyle,
              bottomAccent,
            ]}
          >
            {isColumnLabelRow && i > 0 ? (
              <ThemedText
                lightColor="#0c4a6e"
                darkColor="#bae6fd"
                style={[styles.gridCellText, styles.gridCellTextStrong, centerTextStyle]}
                numberOfLines={10}
              >
                {isContinuation ? '' : text}
              </ThemedText>
            ) : useVerticalLabel ? (
              <View style={styles.verticalLabelWrap}>
                <ThemedText
                  lightColor={palette.primary}
                  darkColor={palette.primary}
                  style={[styles.gridCellText, styles.gridCellTextStrong, styles.verticalLabelText]}
                  numberOfLines={12}
                >
                  {text}
                </ThemedText>
              </View>
            ) : (
              <ThemedText
                lightColor={
                  variant === 'sheetHeader' && !isFirst
                    ? '#0f172a'
                    : variant === 'sheetHeader' && isFirst
                      ? '#475569'
                      : undefined
                }
                darkColor={
                  variant === 'sheetHeader' && !isFirst
                    ? '#f8fafc'
                    : variant === 'sheetHeader' && isFirst
                      ? '#e2e8f0'
                      : undefined
                }
                style={[
                  styles.gridCellText,
                  (isHeaderKind || isFirst) && styles.gridCellTextStrong,
                  isFirst && isData && styles.gridCellTextMono,
                  centerTextStyle,
                ]}
                numberOfLines={isHeaderKind ? 8 : 12}
              >
                {isContinuation ? '' : text || (isFirst && isHeaderKind ? '·' : '')}
              </ThemedText>
            )}
          </View>
        );
      })}
    </View>
  );
});

function ScrollHint({ palette }: { palette: PreviewPalette }) {
  return (
    <View
      style={[
        styles.scrollHint,
        {
          backgroundColor: palette.isLight ? palette.primary + '12' : palette.primary + '22',
          borderColor: palette.primary + (palette.isLight ? '55' : '66'),
        },
      ]}
    >
      <Ionicons name="swap-horizontal" size={20} color={palette.primary} />
      <View style={styles.scrollHintTextWrap}>
        <ThemedText lightColor="#0f172a" darkColor="#f1f5f9" style={styles.scrollHintTitle}>
          Hay más columnas a la derecha
        </ThemedText>
        <ThemedText style={[styles.scrollHintSub, { color: palette.muted }]}>
          Deslice horizontalmente sobre la tabla (barra inferior en escritorio).
        </ThemedText>
      </View>
    </View>
  );
}

function TableScrollArea({
  children,
  palette,
  compact,
}: {
  children: React.ReactNode;
  palette: PreviewPalette;
  /** Sin banda de ayuda ni degradado/chevron lateral (vista previa cotizaciones). */
  compact?: boolean;
}) {
  const fadeEnd = palette.cardBg;
  const fadeMid = palette.isLight ? 'rgba(255,255,255,0.5)' : 'rgba(39,53,72,0.25)';

  if (compact) {
    return (
      <View style={styles.tableOuter}>
        <View style={styles.scrollClip}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator
            nestedScrollEnabled
            removeClippedSubviews={Platform.OS === 'android'}
            style={styles.hScroll}
            contentContainerStyle={[styles.hScrollContent, styles.hScrollContentCompact]}
            {...(Platform.OS === 'web' ? { persistentScrollbar: true as const } : {})}
          >
            <View style={[styles.tableInner, { borderColor: palette.borderStrong }]}>{children}</View>
          </ScrollView>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.tableOuter}>
      <ScrollHint palette={palette} />
      <View style={styles.scrollClip}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          nestedScrollEnabled
          removeClippedSubviews={Platform.OS === 'android'}
          style={styles.hScroll}
          contentContainerStyle={styles.hScrollContent}
          {...(Platform.OS === 'web' ? { persistentScrollbar: true as const } : {})}
        >
          <View style={[styles.tableInner, { borderColor: palette.borderStrong }]}>{children}</View>
        </ScrollView>
        <LinearGradient
          colors={[fadeMid, fadeEnd]}
          locations={[0.15, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.scrollFadeRight}
          pointerEvents="none"
        />
        <View style={styles.scrollMoreHint} pointerEvents="none">
          <ThemedText style={[styles.scrollMoreHintText, { color: palette.muted }]}>···</ThemedText>
        </View>
      </View>
    </View>
  );
}

function CollapsibleSection({
  title,
  subtitle,
  badge,
  defaultExpanded,
  palette,
  children,
  depth,
  compact,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  defaultExpanded: boolean;
  palette: PreviewPalette;
  children: React.ReactNode;
  /** 0 = pestaña Excel, 1 = tabla dentro de la pestaña */
  depth: 0 | 1;
  /** Menos bordes de acento (vista cotizaciones). */
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const toggle = () => setExpanded((e) => !e);

  return (
    <ThemedView
      style={[
        styles.collapsibleOuter,
        { borderColor: palette.border, backgroundColor: palette.cardBg },
        depth === 1 && styles.collapsibleNested,
        depth === 1 && { borderTopColor: palette.border },
        compact && depth === 1 && styles.collapsibleNestedCompact,
      ]}
    >
      <Pressable
        onPress={toggle}
        style={({ pressed }) => [
          styles.collapsibleHead,
          compact && styles.collapsibleHeadCompact,
          { backgroundColor: pressed ? palette.scrollHintBg : palette.cardBg },
          depth === 0 && !compact && { borderLeftWidth: 4, borderLeftColor: palette.primary },
        ]}
      >
        <Ionicons
          name={expanded ? 'chevron-down' : 'chevron-forward'}
          size={compact ? 20 : 22}
          color={palette.primary}
        />
        <View style={styles.collapsibleHeadText}>
          <ThemedText type="defaultSemiBold" style={depth === 0 ? styles.collapsibleTitle0 : styles.collapsibleTitle1} numberOfLines={3}>
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText style={[styles.collapsibleSub, { color: palette.muted }]} numberOfLines={2}>
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {badge ? (
          <View style={[styles.badgePill, { backgroundColor: palette.primary + '18' }]}>
            <ThemedText lightColor={palette.primary} darkColor={palette.primary} style={styles.badgePillText}>
              {badge}
            </ThemedText>
          </View>
        ) : null}
      </Pressable>
      {expanded ? <View style={styles.collapsibleBody}>{children}</View> : null}
    </ThemedView>
  );
}

function ExcelParsedSubTableInner({
  sheetKind,
  sub,
  palette,
  compact,
}: {
  sheetKind: string;
  sub: ParsedSubTable;
  palette: PreviewPalette;
  compact?: boolean;
}) {
  const {
    columns,
    displayCols,
    dataSlice,
    omitted,
    headerRowsUi,
    dataRowsUi,
    colCount,
    normalized,
    columnWidths,
    headerMergeFlags,
    dataMergeFlags,
    showSyntheticColumnLabels,
  } = useMemo(() => {
    const columns = sub.columnNames;
    const displayCols = shortenColumnLabelsForPreview(columns);
    const dataSlice = sub.dataRows.slice(0, PREVIEW_EXCEL_DATA_ROWS);
    const omitted = sub.dataRows.length - dataSlice.length;

    const nameRow = ['≡', ...displayCols];
    const headerRowsUi = sub.headerRowsRaw.map((row) => ['', ...columns.map((_, ci) => (row[ci] ?? '').trim())]);
    const dataRowsUi = dataSlice.map((dr) => [
      String(dr.sheetRowNumber),
      ...columns.map((c) => (dr.record[c] ?? '').trim()),
    ]);

    // Si ya tenemos las filas jerárquicas reconstruidas del archivo
    // (`headerRowsRaw`), la fila azul de "nombres acortados" duplica el
    // mismo contenido que la jerarquía. Sólo la mostramos cuando no hay
    // jerarquía, para que cada tabla tenga al menos una fila de títulos.
    const showSyntheticColumnLabels = headerRowsUi.length === 0;
    const headerRowsForGrid = showSyntheticColumnLabels
      ? [nameRow, ...headerRowsUi]
      : [...headerRowsUi];

    const allRows = [...headerRowsForGrid, ...dataRowsUi];
    const colCount = Math.max(...allRows.map((r) => r.length));
    const normalized = allRows.map((r) => padRow(r, colCount));
    const columnWidths = computeFixedColumnWidths(normalized);

    const paddedHeaderRows = headerRowsUi.map((r) => padRow(r, colCount));
    const paddedNameRow = padRow(nameRow, colCount);
    // Mantenemos el mismo orden lógico que se renderiza arriba:
    //  - sin headerRowsRaw → [columnLabels, ...sheetHeaders]
    //  - con headerRowsRaw → [...sheetHeaders] (sin columnLabels para evitar duplicación)
    const headerRowsForMerge = showSyntheticColumnLabels
      ? [paddedNameRow, ...paddedHeaderRows]
      : [...paddedHeaderRows];
    const headerRowsMeta: HeaderRowMeta[] = showSyntheticColumnLabels
      ? [
          { variant: 'columnLabels' as const },
          ...paddedHeaderRows.map((_, ri) => ({ variant: 'sheetHeader' as const, sheetHeaderLevel: ri })),
        ]
      : paddedHeaderRows.map((_, ri) => ({ variant: 'sheetHeader' as const, sheetHeaderLevel: ri }));
    const headerMergeFlags = computeVerticalMergeFlags(headerRowsForMerge, headerRowsMeta, palette);

    const dataRowsPadded = dataRowsUi
      .map((r) => padRow(r, colCount))
      .filter((r) => rowHasMeaningfulExamTextForPreview(r));
    const dataRowsNormalized = normalizeProtocolPreviewDataRows(dataRowsPadded);
    const dataRowsFiltered = compactPreviewBridgeRows(dataRowsNormalized);
    const categoryBg = palette.isLight ? palette.primary + '16' : palette.primary + '30';
    const dataMergeFlags = computeDataVerticalMergeFlags(dataRowsFiltered, categoryBg);

    return {
      columns,
      displayCols,
      dataSlice,
      omitted,
      headerRowsUi,
      dataRowsUi: dataRowsFiltered,
      colCount,
      normalized,
      columnWidths,
      headerMergeFlags,
      dataMergeFlags,
      showSyntheticColumnLabels,
    };
  }, [sub, palette]);

  return (
    <View style={styles.tableInnerBlock}>
      {!compact ? (
        <>
          <ThemedText style={[styles.tableMeta, { color: palette.muted }]}>
            {sheetKind} · {columns.length} columnas · {sub.dataRows.length} filas
            {omitted > 0 ? ` · Vista: ${dataSlice.length} filas` : ''}
          </ThemedText>
          {displayCols.some((d, i) => d !== columns[i]) ? (
            <ThemedText style={[styles.shortenNote, { color: palette.muted }]}>
              Títulos de columna acortados (texto común repetido). Los datos siguen enlazados a las columnas originales.
            </ThemedText>
          ) : null}
        </>
      ) : displayCols.some((d, i) => d !== columns[i]) ? (
        <ThemedText style={[styles.shortenNote, styles.shortenNoteOneLine, { color: palette.muted }]}>
          Títulos de columna abreviados en esta vista
        </ThemedText>
      ) : null}
      <TableScrollArea palette={palette} compact={compact}>
        {showSyntheticColumnLabels ? (
          <PreviewTableRow
            cells={normalized[0] ?? padRow(['≡', ...displayCols], colCount)}
            variant="columnLabels"
            palette={palette}
            columnWidths={columnWidths}
            continuationCols={headerMergeFlags[0]?.continuationCols}
            suppressBottomCols={headerMergeFlags[0]?.suppressBottomCols}
            cellBgOverrides={headerMergeFlags[0]?.cellBgOverrides}
          />
        ) : null}
        {headerRowsUi.map((cells, ri) => {
          const flagsIndex = showSyntheticColumnLabels ? ri + 1 : ri;
          return (
            <PreviewTableRow
              key={`h-${ri}`}
              cells={padRow(cells, colCount)}
              variant="sheetHeader"
              palette={palette}
              sheetHeaderLevel={ri}
              columnWidths={columnWidths}
              continuationCols={headerMergeFlags[flagsIndex]?.continuationCols}
              suppressBottomCols={headerMergeFlags[flagsIndex]?.suppressBottomCols}
              cellBgOverrides={headerMergeFlags[flagsIndex]?.cellBgOverrides}
            />
          );
        })}
        {dataRowsUi.map((cells, ri) => (
          <PreviewTableRow
            key={`d-${ri}`}
            cells={cells}
            variant="data"
            palette={palette}
            dataRowIndex={ri}
            columnWidths={columnWidths}
            continuationCols={dataMergeFlags[ri]?.continuationCols}
            suppressBottomCols={dataMergeFlags[ri]?.suppressBottomCols}
            cellBgOverrides={dataMergeFlags[ri]?.cellBgOverrides}
            verticalLabelCols={dataMergeFlags[ri]?.verticalLabelCols}
          />
        ))}
      </TableScrollArea>
    </View>
  );
}

function ExcelSheetFlatInner({
  sheet,
  palette,
  compact,
}: {
  sheet: ExcelSheetLog;
  palette: PreviewPalette;
  compact?: boolean;
}) {
  const prepared = useMemo(() => {
    const { headers, tableRows } = sheet;
    if (!headers.length || !tableRows.length) return null;
    const slice = tableRows.slice(0, PREVIEW_EXCEL_FLAT_ROWS);
    const omitted = tableRows.length - slice.length;
    const keys = headers;
    const displayKeys = shortenColumnLabelsForPreview(keys);

    const headerRow = ['≡', ...displayKeys];
    const dataRowsRaw = slice.map((row) => [
      String(row.__row ?? ''),
      ...keys.map((k) => String(row[k] ?? '')),
    ]);
    // Mismo tratamiento que la vista de sub-tablas: colapsamos las filas
    // "puente" del merge vertical (típicas de protocolos como Transaltisa),
    // unificamos categorías padre y calculamos las banderas de merge.
    const colCountPreNormalize = Math.max(
      headerRow.length,
      ...dataRowsRaw.map((r) => r.length)
    );
    const dataRowsPadded = dataRowsRaw
      .map((r) => padRow(r, colCountPreNormalize))
      .filter((r) => rowHasMeaningfulExamTextForPreview(r));
    const dataRowsUiRaw = normalizeProtocolPreviewDataRows(dataRowsPadded);
    const dataRowsUi = compactPreviewBridgeRows(dataRowsUiRaw);
    const categoryBg = palette.isLight ? palette.primary + '16' : palette.primary + '30';
    const dataMergeFlags = computeDataVerticalMergeFlags(dataRowsUi, categoryBg);

    const allRows = [headerRow, ...dataRowsUi];
    const colCount = Math.max(...allRows.map((r) => r.length));
    const normalized = allRows.map((r) => padRow(r, colCount));
    const columnWidths = computeFixedColumnWidths(normalized);

    return {
      keys,
      tableRows,
      slice,
      omitted,
      displayKeys,
      dataRowsUi,
      colCount,
      normalized,
      columnWidths,
      dataMergeFlags,
    };
  }, [sheet, palette]);

  if (!prepared) return null;

  const {
    keys,
    tableRows,
    slice,
    omitted,
    displayKeys,
    dataRowsUi,
    colCount,
    normalized,
    columnWidths,
    dataMergeFlags,
  } = prepared;

  return (
    <View style={styles.tableInnerBlock}>
      {!compact ? (
        <>
          <ThemedText style={[styles.tableMeta, { color: palette.muted }]}>
            {keys.length} columnas · {tableRows.length} filas
            {omitted > 0 ? ` · Vista: ${slice.length} filas` : ''}
          </ThemedText>
          {displayKeys.some((d, i) => d !== keys[i]) ? (
            <ThemedText style={[styles.shortenNote, { color: palette.muted }]}>
              Títulos de columna acortados en esta vista.
            </ThemedText>
          ) : null}
        </>
      ) : displayKeys.some((d, i) => d !== keys[i]) ? (
        <ThemedText style={[styles.shortenNote, styles.shortenNoteOneLine, { color: palette.muted }]}>
          Títulos de columna abreviados
        </ThemedText>
      ) : null}
      <TableScrollArea palette={palette} compact={compact}>
        <PreviewTableRow cells={normalized[0] ?? []} variant="columnLabels" palette={palette} columnWidths={columnWidths} />
        {dataRowsUi.map((cells, ri) => (
          <PreviewTableRow
            key={ri}
            cells={padRow(cells, colCount)}
            variant="data"
            palette={palette}
            dataRowIndex={ri}
            columnWidths={columnWidths}
            continuationCols={dataMergeFlags[ri]?.continuationCols}
            suppressBottomCols={dataMergeFlags[ri]?.suppressBottomCols}
            cellBgOverrides={dataMergeFlags[ri]?.cellBgOverrides}
            verticalLabelCols={dataMergeFlags[ri]?.verticalLabelCols}
          />
        ))}
      </TableScrollArea>
    </View>
  );
}

function countPdfRowMarks(row: string[]): number {
  return row.filter((c) => /^[xX✓✔]$/.test(String(c).trim())).length;
}

function rowHasPdfPriceToken(row: string[]): boolean {
  return row.some((c) => /^S\//i.test(String(c).trim()));
}

/** Primera fila del cuerpo (marcas / precios típicos de protocolo EMO). Las anteriores se muestran como cabeceras con color. */
function findFirstPdfDataRowIndex(rows: string[][]): number {
  for (let r = 0; r < rows.length; r++) {
    if (countPdfRowMarks(rows[r]) >= 2) return r;
    if (rowHasPdfPriceToken(rows[r])) return r;
  }
  return 0;
}

function PdfTableInner({
  tabla,
  palette,
  compact,
}: {
  tabla: PdfPerfilTabla;
  palette: PreviewPalette;
  compact?: boolean;
}) {
  const {
    filas,
    columnas,
    columnWidths,
    columnLabelRow,
    sheetHeaderRowsUi,
    dataRowsUi,
    dataShown,
    dataTotal,
    omitted,
    leadHeaderRows,
    headerMergeFlags,
    dataMergeFlags,
  } = useMemo(() => {
    const { celdas, filas, columnas } = tabla;
    const colCount = Math.max(
      1,
      columnas,
      ...Array.from({ length: filas }, (_, r) => (celdas[r] ? (celdas[r] as string[]).length : 0))
    );

    const fullRows: string[][] = [];
    for (let r = 0; r < filas; r++) {
      const row = celdas[r] ?? [];
      const cells: string[] = [];
      for (let c = 0; c < colCount; c++) {
        cells.push(String(row[c] ?? '').trim());
      }
      fullRows.push(cells);
    }

    const firstData = findFirstPdfDataRowIndex(fullRows);
    const headerBlock = firstData > 0 ? fullRows.slice(0, firstData) : [];
    const dataAll = fullRows.slice(firstData);
    const dataSlice = dataAll.slice(0, PREVIEW_PDF_DATA_ROWS);
    const omitted = Math.max(0, dataAll.length - dataSlice.length);

    let columnLabelCells: string[];
    let sheetHdr: string[][];
    if (headerBlock.length === 0) {
      columnLabelCells = Array.from({ length: colCount }, (_, i) => `Columna ${i + 1}`);
      sheetHdr = [];
    } else if (headerBlock.length === 1) {
      columnLabelCells = padRow(headerBlock[0]!, colCount);
      sheetHdr = [];
    } else {
      sheetHdr = headerBlock.slice(0, -1).map((h) => padRow(h, colCount));
      columnLabelCells = padRow(headerBlock[headerBlock.length - 1]!, colCount);
    }

    const columnLabelRowRaw = ['≡', ...padRow(columnLabelCells, colCount)];
    const sheetHeaderRowsUiRaw = sheetHdr.map((h) => ['', ...padRow(h, colCount)]);
    const dataRowsUiRaw = dataSlice.map((row) => ['', ...padRow(row, colCount)]);

    const gridColCount = Math.max(
      1,
      columnLabelRowRaw.length,
      ...sheetHeaderRowsUiRaw.map((r) => r.length),
      ...dataRowsUiRaw.map((r) => r.length)
    );
    const normalized = [columnLabelRowRaw, ...sheetHeaderRowsUiRaw, ...dataRowsUiRaw].map((r) =>
      padRow(r, gridColCount)
    );
    const columnWidths = computeFixedColumnWidths(normalized);

    const sheetHeaderRowsUi = sheetHeaderRowsUiRaw.map((r) => padRow(r, gridColCount));
    const columnLabelRowPadded = padRow(columnLabelRowRaw, gridColCount);
    const headerRowsForMerge = [...sheetHeaderRowsUi, columnLabelRowPadded];
    const headerRowsMeta: HeaderRowMeta[] = [
      ...sheetHeaderRowsUi.map((_, ri) => ({ variant: 'sheetHeader' as const, sheetHeaderLevel: ri })),
      { variant: 'columnLabels' as const },
    ];
    const headerMergeFlags = computeVerticalMergeFlags(headerRowsForMerge, headerRowsMeta, palette);
    const dataRowsUi = normalizeProtocolPreviewDataRows(
      dataRowsUiRaw.map((r) => padRow(r, gridColCount))
    );
    const categoryBg = palette.isLight ? palette.primary + '16' : palette.primary + '30';
    const dataMergeFlags = computeDataVerticalMergeFlags(dataRowsUi, categoryBg);

    return {
      filas,
      columnas,
      columnWidths,
      columnLabelRow: columnLabelRowPadded,
      sheetHeaderRowsUi,
      dataRowsUi,
      dataShown: dataSlice.length,
      dataTotal: dataAll.length,
      omitted,
      leadHeaderRows: firstData,
      headerMergeFlags,
      dataMergeFlags,
    };
  }, [tabla, palette]);

  return (
    <View
      style={[
        styles.tableInnerBlock,
        !compact && styles.pdfTableSection,
        !compact && {
          borderColor: palette.border,
          borderLeftColor: palette.primary,
          backgroundColor: palette.isLight ? 'rgba(248, 250, 252, 0.92)' : 'rgba(15, 23, 42, 0.5)',
        },
        compact && {
          borderRadius: 10,
          borderWidth: 1,
          borderColor: palette.border,
          backgroundColor: palette.isLight ? 'rgba(255,255,255,0.5)' : palette.cardBg,
          overflow: 'hidden',
        },
      ]}
    >
      {compact ? (
        dataTotal > 0 ? (
          <ThemedText style={[styles.tableMeta, styles.tableMetaCompact, { color: palette.muted }]}>
            {dataShown}
            {omitted > 0 ? ` de ${dataTotal}` : ''} filas
            {omitted > 0 ? ' (vista)' : ''}
            {' · '}
            {columnas} col.
          </ThemedText>
        ) : (
          <ThemedText style={[styles.tableMeta, styles.tableMetaCompact, { color: palette.muted }]}>
            {filas} filas · {columnas} col.
          </ThemedText>
        )
      ) : (
        <ThemedText style={[styles.tableMeta, { color: palette.muted }]}>
          {filas} × {columnas}
          {leadHeaderRows > 0 ? ` · ${leadHeaderRows} fila(s) de encabezado (colores) + títulos de columna` : ''}
          {dataTotal > 0
            ? ` · Datos: ${dataShown}${omitted > 0 ? ` de ${dataTotal} (resto omitido en vista)` : ''}`
            : ''}
        </ThemedText>
      )}
      <TableScrollArea palette={palette} compact={compact}>
        {sheetHeaderRowsUi.map((cells, ri) => (
          <PreviewTableRow
            key={`ph-${ri}`}
            cells={cells}
            variant="sheetHeader"
            palette={palette}
            sheetHeaderLevel={ri}
            columnWidths={columnWidths}
            continuationCols={headerMergeFlags[ri]?.continuationCols}
            suppressBottomCols={headerMergeFlags[ri]?.suppressBottomCols}
            cellBgOverrides={headerMergeFlags[ri]?.cellBgOverrides}
          />
        ))}
        <PreviewTableRow
          cells={columnLabelRow}
          variant="columnLabels"
          palette={palette}
          columnWidths={columnWidths}
          continuationCols={headerMergeFlags[sheetHeaderRowsUi.length]?.continuationCols}
          suppressBottomCols={headerMergeFlags[sheetHeaderRowsUi.length]?.suppressBottomCols}
          cellBgOverrides={headerMergeFlags[sheetHeaderRowsUi.length]?.cellBgOverrides}
        />
        {dataRowsUi.map((cells, ri) => (
          <PreviewTableRow
            key={`d-${ri}`}
            cells={cells}
            variant="data"
            palette={palette}
            dataRowIndex={ri}
            columnWidths={columnWidths}
            continuationCols={dataMergeFlags[ri]?.continuationCols}
            suppressBottomCols={dataMergeFlags[ri]?.suppressBottomCols}
            cellBgOverrides={dataMergeFlags[ri]?.cellBgOverrides}
            verticalLabelCols={dataMergeFlags[ri]?.verticalLabelCols}
          />
        ))}
      </TableScrollArea>
    </View>
  );
}

function SummaryIntro({
  kind,
  fileName,
  extraLine,
  footNote,
  palette,
}: {
  kind: 'excel' | 'pdf';
  fileName: string;
  extraLine: string;
  footNote?: string;
  palette: PreviewPalette;
}) {
  const colorScheme = useColorScheme() ?? 'light';
  const elevated =
    colorScheme === 'light'
      ? {
          shadowColor: '#0f172a',
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.08,
          shadowRadius: 14,
          elevation: 4,
        }
      : { elevation: 0 };

  return (
    <ThemedView style={[styles.summaryCard, { borderColor: palette.border, backgroundColor: palette.cardBg }, elevated]}>
      <View style={styles.summaryTop}>
        <View style={[styles.kindBadge, { backgroundColor: palette.primary + '22' }]}>
          <ThemedText lightColor={palette.primary} darkColor={palette.primary} style={styles.kindBadgeText}>
            {kind === 'excel' ? 'Excel' : 'PDF'}
          </ThemedText>
        </View>
      </View>
      <ThemedText type="defaultSemiBold" style={styles.summaryFileName} numberOfLines={3}>
        {fileName}
      </ThemedText>
      <ThemedText style={[styles.summaryHint, { color: palette.muted }]}>{extraLine}</ThemedText>
      {footNote ? (
        <ThemedText style={[styles.summaryFoot, { color: palette.muted, borderTopColor: palette.border }]}>
          {footNote}
        </ThemedText>
      ) : null}
    </ThemedView>
  );
}

function renderExcelSheetContent(
  sheet: ExcelSheetLog,
  sheetIdx: number,
  opts: {
    isCotizaciones: boolean;
    palette: PreviewPalette;
    muted: string;
    expandNestedByDefault: boolean;
  }
) {
  const { isCotizaciones, palette, muted, expandNestedByDefault } = opts;
  const subTablasParaMostrar = subTablasVisiblesEnSheet(sheet);

  if (subTablasParaMostrar.length > 0) {
    return (
      <View style={[styles.nestedStack, isCotizaciones && styles.nestedStackTight]}>
        {subTablasParaMostrar.map((sub, idx) => {
          const nSub = subTablasParaMostrar.length;
          const expandNested =
            expandNestedByDefault && (nSub <= 5 || idx === 0 || (nSub <= 8 && idx < 3));
          const subTitleBase = (sub.label || '').trim();
          const subTitulo =
            subTitleBase.length > 0 ? subTitleBase : `Bloque ${idx + 1} · ${sheet.sheetName}`;
          return (
            <CollapsibleSection
              key={`${sheet.sheetName}-${sub.startRow}-${idx}`}
              title={subTitulo}
              subtitle={
                isCotizaciones
                  ? `${excelSheetKindDescripcion(sheet.sheetKind)} · Filas ${sub.startRow}–${sub.endRow}`
                  : `${sheet.sheetName} · Filas ${sub.startRow}–${sub.endRow} · ${sub.dataRows.length} filas de datos`
              }
              badge={isCotizaciones ? undefined : `${sub.columnNames.length} col.`}
              defaultExpanded={expandNested}
              palette={palette}
              depth={1}
              compact={isCotizaciones}
            >
              <ExcelParsedSubTableInner
                sheetKind={sheet.sheetKind}
                sub={sub}
                palette={palette}
                compact={isCotizaciones}
              />
            </CollapsibleSection>
          );
        })}
      </View>
    );
  }

  if (sheet.tableRows && sheet.tableRows.length > 0 && sheet.headers.length > 0) {
    return (
      <CollapsibleSection
        title={`${sheet.sheetName} · vista plana`}
        subtitle={`${excelSheetKindDescripcion(sheet.sheetKind)} · ${sheet.headers.length} columnas`}
        defaultExpanded
        palette={palette}
        depth={1}
        compact={isCotizaciones}
      >
        <ExcelSheetFlatInner sheet={sheet} palette={palette} compact={isCotizaciones} />
      </CollapsibleSection>
    );
  }

  return (
    <ThemedText style={[styles.sheetEmpty, { color: muted }]}>
      No hay tablas en bloques ni filas planas para esta hoja.
    </ThemedText>
  );
}

function PreviewSingleTabHeader({
  esPdf,
  title,
  badge,
  subtitle,
  palette,
}: {
  esPdf: boolean;
  title: string;
  badge?: string;
  subtitle?: string;
  palette: PreviewPalette;
}) {
  return (
    <View style={previewTabStyles.singleSheetHeader}>
      <Ionicons
        name={esPdf ? 'document-text-outline' : 'grid-outline'}
        size={14}
        color={palette.primary}
      />
      <ThemedText
        style={[previewTabStyles.singleSheetHeaderText, { color: palette.primary }]}
        numberOfLines={2}
      >
        {title}
      </ThemedText>
      {badge ? (
        <View
          style={[
            previewTabStyles.singleSheetCount,
            { borderColor: palette.primary + '44', backgroundColor: palette.primary + '12' },
          ]}
        >
          <ThemedText style={[previewTabStyles.singleSheetCountText, { color: palette.primary }]}>
            {badge}
          </ThemedText>
        </View>
      ) : null}
      {subtitle ? (
        <ThemedText style={[previewTabStyles.singleSheetSubtitle, { color: palette.muted }]}>
          {subtitle}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function CotizacionArchivoPreviewBody({ preview, previewContext = 'cotizaciones' }: Props) {
  const colorScheme = useColorScheme() ?? 'light';
  const isLight = colorScheme === 'light';
  const primary = useThemeColor({}, 'primary');
  const border = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const borderStrong = useThemeColor({ light: '#cbd5e1', dark: '#475569' }, 'border');
  const headerBg = useThemeColor({ light: '#f1f5f9', dark: '#1e293b' }, 'surface');
  /** Fila de títulos de columna (Excel/PDF): más contraste para encabezados. */
  const headerTitleRowBg = useThemeColor({ light: '#bae6fd', dark: '#075985' }, 'surface');
  const cardBg = useThemeColor({}, 'cardBackground');
  const cellBg = useThemeColor({ light: '#ffffff', dark: '#273548' }, 'cardBackground');
  const cellBgStripe = useThemeColor({ light: '#f1f5f9', dark: '#2d3d52' }, 'surface');
  const firstColBg = useThemeColor({ light: '#f8fafc', dark: '#1e293b' }, 'surface');
  const firstColHeaderBg = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'surface');
  const muted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const scrollHintBg = useThemeColor({ light: '#f8fafc', dark: '#1e293b' }, 'surface');

  const palette: PreviewPalette = useMemo(
    () => ({
      border,
      borderStrong,
      headerBg,
      headerTitleRowBg,
      cellBg,
      cellBgStripe,
      firstColBg,
      firstColHeaderBg,
      muted,
      primary,
      cardBg,
      scrollHintBg,
      isLight,
    }),
    [
      border,
      borderStrong,
      headerBg,
      headerTitleRowBg,
      cellBg,
      cellBgStripe,
      firstColBg,
      firstColHeaderBg,
      muted,
      primary,
      cardBg,
      scrollHintBg,
      isLight,
    ]
  );

  const isCotizaciones = previewContext === 'cotizaciones';
  const [tabActivoIdx, setTabActivoIdx] = useState(0);

  const excelFoot =
    previewContext === 'emo-perfiles'
      ? 'Las pestañas coinciden con el libro Excel. Se listan las hojas con datos útiles para revisar perfiles (protocolos, programación PPP, etc.), según el archivo.'
      : undefined;

  const renderPreviewTabs = useCallback(
    (esPdf: boolean, tabs: ImportArchivoPreviewTab[], panel: ReactNode) => {
      const n = tabs.length;
      const idx = n > 0 ? Math.min(tabActivoIdx, n - 1) : 0;
      const tabActivo = tabs[idx];
      return (
        <View style={[styles.previewTabsWrap, isCotizaciones && styles.previewTabsWrapTight]}>
          <ImportArchivoPreviewSheetToolbar
            esPdf={esPdf}
            tabs={tabs}
            activeIndex={idx}
            onActiveIndexChange={setTabActivoIdx}
          />
          {n === 1 && tabActivo ? (
            <PreviewSingleTabHeader
              esPdf={esPdf}
              title={tabActivo.title}
              badge={tabActivo.badge != null ? String(tabActivo.badge) : undefined}
              subtitle={tabActivo.subtitle}
              palette={palette}
            />
          ) : null}
          <View style={styles.activeTabPanel}>{panel}</View>
        </View>
      );
    },
    [isCotizaciones, palette, tabActivoIdx]
  );

  if (preview.kind === 'pdf') {
    const { fileName, numpages, tables } = preview;
    const pdfExtra =
      previewContext === 'emo-perfiles'
        ? `${numpages} página(s) · ${tables.length} tabla(s). Compare con el PDF original antes de usarlo en perfiles.`
        : `${numpages} página(s) · ${tables.length} tabla(s). Compare con su PDF original.`;
    const pdfTabs: ImportArchivoPreviewTab[] = tables.map((t, i) => ({
      key: `pdf-t-${t.id}-${i}`,
      title: pdfTituloSeccionDesdeTabla(t),
      badge: t.filas,
      subtitle: `${t.filas} × ${t.columnas}`,
    }));
    const pdfIdx = tables.length > 0 ? Math.min(tabActivoIdx, tables.length - 1) : 0;
    const tablaActiva = tables[pdfIdx];

    return (
      <View style={[styles.root, isCotizaciones && styles.rootCompact]}>
        {!isCotizaciones && (
          <SummaryIntro
            kind="pdf"
            fileName={fileName}
            palette={palette}
            extraLine={pdfExtra}
          />
        )}
        {tables.length === 0 ? (
          <ThemedText style={[styles.empty, { color: muted }]}>No se extrajeron tablas de este PDF.</ThemedText>
        ) : (
          renderPreviewTabs(
            true,
            pdfTabs,
            tablaActiva ? (
              <PdfTableInner tabla={tablaActiva} palette={palette} compact={isCotizaciones} />
            ) : null
          )
        )}
      </View>
    );
  }

  const { fileName, sheets } = preview;
  const excelExtra =
    previewContext === 'emo-perfiles'
      ? `${sheets.length} pestaña(s) en vista previa. Revise columnas y tablas antes de enlazar exámenes al perfil.`
      : `${sheets.length} pestaña(s) en vista previa.`;
  const excelEmptyMsg =
    previewContext === 'emo-perfiles'
      ? 'No se detectaron hojas con datos reconocibles en este archivo.'
      : 'No se detectaron hojas con datos reconocibles para cotización.';
  return (
    <View style={[styles.root, isCotizaciones && styles.rootCompact]}>
      {!isCotizaciones && (
        <SummaryIntro
          kind="excel"
          fileName={fileName}
          palette={palette}
          extraLine={excelExtra}
          footNote={excelFoot}
        />
      )}
      {sheets.length === 0 ? (
        <ThemedText style={[styles.empty, { color: muted }]}>{excelEmptyMsg}</ThemedText>
      ) : (
        (() => {
          const excelTabs: ImportArchivoPreviewTab[] = sheets.map((sheet, sheetIdx) => {
            const subTablas = subTablasVisiblesEnSheet(sheet);
            const badge =
              subTablas.length > 0
                ? subTablas.length
                : sheet.tableRows?.length
                  ? '—'
                  : 0;
            return {
              key: `${sheet.sheetName}-${sheetIdx}`,
              title: sheet.sheetName,
              badge,
              subtitle: isCotizaciones
                ? excelSheetKindDescripcion(sheet.sheetKind)
                : `${excelSheetKindDescripcion(sheet.sheetKind)} · Pestaña del libro Excel`,
            };
          });
          const excelIdx = Math.min(tabActivoIdx, sheets.length - 1);
          const sheetActiva = sheets[excelIdx]!;
          return renderPreviewTabs(
            false,
            excelTabs,
            renderExcelSheetContent(sheetActiva, excelIdx, {
              isCotizaciones,
              palette,
              muted,
              expandNestedByDefault: true,
            })
          );
        })()
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 20,
    paddingBottom: 24,
  },
  rootCompact: {
    gap: 12,
  },
  blockList: {
    gap: 18,
  },
  blockListTight: {
    gap: 10,
  },
  previewTabsWrap: {
    gap: 12,
  },
  previewTabsWrapTight: {
    gap: 8,
  },
  activeTabPanel: {
    gap: 10,
  },
  nestedStack: {
    gap: 16,
  },
  nestedStackTight: {
    gap: 8,
  },
  summaryCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    overflow: 'hidden',
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  kindBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
  },
  kindBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  summaryFileName: {
    fontSize: 17,
    lineHeight: 24,
    marginBottom: 8,
  },
  summaryHint: {
    fontSize: 14,
    lineHeight: 21,
  },
  summaryFoot: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    fontSize: 12,
    lineHeight: 18,
  },
  empty: {
    fontSize: 15,
    lineHeight: 22,
    paddingVertical: 8,
  },
  sheetEmpty: {
    fontSize: 14,
    lineHeight: 20,
    paddingVertical: 8,
  },
  shortenNote: {
    fontSize: 12,
    lineHeight: 17,
    fontStyle: 'italic',
    marginBottom: 6,
  },
  shortenNoteOneLine: {
    fontStyle: 'normal',
    fontSize: 11,
    lineHeight: 16,
    marginBottom: 4,
    opacity: 0.8,
  },
  collapsibleOuter: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  collapsibleNested: {
    marginLeft: 2,
    marginTop: 6,
    borderRadius: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  collapsibleNestedCompact: {
    marginLeft: 0,
    marginTop: 4,
    paddingTop: 6,
  },
  pdfTableSection: {
    marginTop: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  collapsibleHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  collapsibleHeadCompact: {
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  collapsibleHeadText: {
    flex: 1,
    minWidth: 0,
  },
  collapsibleTitle0: {
    fontSize: 17,
    lineHeight: 23,
  },
  collapsibleTitle1: {
    fontSize: 15,
    lineHeight: 21,
  },
  collapsibleSub: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  badgePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    flexShrink: 0,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  collapsibleBody: {
    paddingHorizontal: 10,
    paddingBottom: 12,
    paddingTop: 4,
  },
  tableInnerBlock: {
    gap: 6,
  },
  tableMeta: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 2,
  },
  tableMetaCompact: {
    fontSize: 11,
    marginBottom: 6,
    opacity: 0.9,
  },
  tableOuter: {
    marginTop: 4,
    borderRadius: 12,
    overflow: 'hidden',
  },
  scrollHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    marginBottom: 10,
    borderWidth: 1.5,
  },
  scrollHintTextWrap: {
    flex: 1,
    marginLeft: 4,
  },
  scrollHintTitle: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
  },
  scrollHintSub: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  scrollClip: {
    position: 'relative',
    borderRadius: 10,
    overflow: 'hidden',
  },
  hScroll: {
    flexGrow: 0,
  },
  hScrollContent: {
    paddingVertical: 10,
    paddingRight: 20,
    paddingLeft: 4,
  },
  hScrollContentCompact: {
    paddingVertical: 6,
    paddingRight: 8,
    paddingLeft: 0,
  },
  scrollFadeRight: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 40,
    zIndex: 2,
  },
  /** Indicador pasivo (no botón): más contenido a la derecha. */
  scrollMoreHint: {
    position: 'absolute',
    right: 4,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    zIndex: 3,
    paddingHorizontal: 2,
  },
  scrollMoreHintText: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 2,
    opacity: 0.55,
  },
  tableInner: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  gridRow: {
    flexDirection: 'row',
  },
  gridCell: {
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    justifyContent: 'flex-start',
  },
  gridCellFirst: {
    alignItems: 'center',
  },
  gridCellText: {
    fontSize: 13,
    lineHeight: 19,
  },
  gridCellTextStrong: {
    fontWeight: '600',
  },
  gridCellTextMono: {
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  verticalLabelWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 4,
    minWidth: 28,
  },
  verticalLabelText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    textAlign: 'center',
    ...Platform.select({
      web: {
        writingMode: 'vertical-rl',
        transform: [{ rotate: '180deg' }],
        maxHeight: 200,
      } as object,
      default: {},
    }),
  },
});

const previewTabStyles = StyleSheet.create({
  singleSheetHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  singleSheetHeaderText: { fontSize: 14, fontWeight: '800', flexShrink: 1, flexGrow: 1 },
  singleSheetCount: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  singleSheetCountText: { fontSize: 11, fontWeight: '700' },
  singleSheetSubtitle: { fontSize: 12, width: '100%', lineHeight: 17 },
});
