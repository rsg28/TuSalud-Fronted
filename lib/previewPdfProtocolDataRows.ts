import { pdfTextoEsHeaderConocido } from '@/lib/extraerPerfilesProtocoloCotizacion';

function padRow(row: string[], len: number): string[] {
  const out = row.slice(0, len);
  while (out.length < len) out.push('');
  return out;
}

function isLabelLikeDataValue(val: string): boolean {
  const t = val.trim();
  if (!t) return false;
  if (t.length < 4) return false;
  if (/^[xX✓✔\-•·]$/.test(t)) return false;
  if (/^S\/\s*\d/i.test(t)) return false;
  if (/^\d+([.,]\d+)?$/.test(t)) return false;
  return /[A-Za-zÑñÁÉÍÓÚáéíóú]/.test(t);
}

function rowHasPdfPriceToken(row: string[]): boolean {
  return row.some((c) => /^S\//i.test(String(c).trim()));
}

export function rowIsPdfSummaryRow(row: string[]): boolean {
  if (rowHasPdfPriceToken(row)) return true;
  return row.some((c) => /PRECIO\s*(SIN\s+IGV)?/i.test(String(c).trim()));
}

const PREVIEW_SUB_EXAM_LINE_RE = /^\d{1,2}\s*[\)\.]/;

function previewStripPrefixForSubExam(s: string): string {
  const t = s.trim();
  const idx = t.indexOf(' — ');
  return idx >= 0 ? t.slice(idx + 3).trim() : t;
}

function previewIsSubExamLine(s: string): boolean {
  return PREVIEW_SUB_EXAM_LINE_RE.test(previewStripPrefixForSubExam(s));
}

function previewEsTokenEstructuralPdf(s: string): boolean {
  const t = s.trim();
  if (t.length < 3) return false;
  return pdfTextoEsHeaderConocido(t);
}

function previewIsCategoryLabel(s: string): boolean {
  const t = s.trim();
  if (!isLabelLikeDataValue(t)) return false;
  if (previewIsSubExamLine(t)) return false;
  if (previewEsTokenEstructuralPdf(t)) return false;
  return true;
}

function previewRowHasExamMarks(row: string[]): boolean {
  return row.some((c) => /^[xX✓✔]$/i.test(String(c).trim()));
}

/** Fila de examen autónomo (p. ej. Oftalmológico Básico), no bloque padre de numerados. */
function previewRowIsStandaloneExamRow(
  row: string[],
  descCols: number[],
  nextRow?: string[]
): boolean {
  if (rowHasSubExamInDescCols(row, descCols)) return false;
  const labels = descCols
    .map((c) => (row[c] ?? '').trim())
    .filter((v) => previewIsCategoryLabel(v));
  if (!labels.length) return false;
  if (labels.length >= 2 && labels[0]!.toLowerCase() === labels[1]!.toLowerCase()) return true;
  if (
    labels.length === 1 &&
    previewRowHasExamMarks(row) &&
    nextRow &&
    rowHasSubExamInDescCols(nextRow, descCols)
  ) {
    const firstSub = descCols
      .map((c) => nextRow[c] ?? '')
      .find((v) => previewIsSubExamLine(v));
    if (firstSub && /^1\s*[\)\.]/.test(previewStripPrefixForSubExam(firstSub))) return true;
  }
  return false;
}

function collectStandaloneExamLabels(rows: string[][], descCols: number[]): Set<string> {
  const labels = new Set<string>();
  for (let r = 0; r < rows.length; r++) {
    if (rowIsPdfSummaryRow(rows[r]!)) continue;
    if (!previewRowIsStandaloneExamRow(rows[r]!, descCols, rows[r + 1])) continue;
    for (const c of descCols) {
      const v = (rows[r]![c] ?? '').trim();
      if (v) labels.add(v.toLowerCase());
    }
  }
  return labels;
}

/** Quita nombres de examen suelto repetidos por merge de Excel en filas con 1) 2)… */
function stripStandaloneLabelsFromNumberedSubRows(
  rows: string[][],
  descCols: number[],
  standaloneLabels: Set<string>
): void {
  if (!standaloneLabels.size) return;
  for (let r = 0; r < rows.length; r++) {
    if (rowIsPdfSummaryRow(rows[r]!)) continue;
    if (!rowHasSubExamInDescCols(rows[r]!, descCols)) continue;
    const row = rows[r]!;
    for (const c of descCols) {
      const v = (row[c] ?? '').trim();
      if (v && standaloneLabels.has(v.toLowerCase())) row[c] = '';
    }
  }
}

function firstSubExamNumber(row: string[], descCols: number[]): number | null {
  for (const c of descCols) {
    const v = (row[c] ?? '').trim();
    if (!previewIsSubExamLine(v)) continue;
    const m = /^(\d{1,2})\s*[\)\.]/.exec(previewStripPrefixForSubExam(v));
    if (m) return parseInt(m[1]!, 10);
  }
  return null;
}

/** Fila sin texto de examen (espaciado visual dentro de un merge, no fin de bloque). */
function previewRowIsSpacingInsideMerge(row: string[], descCols: number[]): boolean {
  if (rowIsPdfSummaryRow(row)) return false;
  if (rowHasSubExamInDescCols(row, descCols)) return false;
  for (const c of descCols) {
    const v = (row[c] ?? '').trim();
    if (v.length >= 4 && /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v) && !/^[xX✓✔]$/i.test(v)) return false;
  }
  return true;
}

function rowDescriptiveTextSlots(row: string[]): Map<number, string> {
  const out = new Map<number, string>();
  for (let c = 0; c < row.length; c++) {
    const v = (row[c] ?? '').trim();
    if (!v || v.length < 4) continue;
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v)) continue;
    if (/^[xX✓✔]$/i.test(v)) continue;
    if (previewIsSubExamLine(v)) continue;
    out.set(c, v.toLowerCase());
  }
  return out;
}

/**
 * Fila cuyo único contenido descriptivo es repetición de la fila vecina (típico
 * de Excel cuando un merge vertical propaga el rótulo de la columna ancla sin
 * aportar un examen nuevo). Visualmente forma parte del bloque superior y no
 * debe renderizarse como fila independiente en el preview.
 */
function previewRowOnlyDuplicatesNeighbourText(
  rows: string[][],
  r: number,
  descCols: number[]
): boolean {
  const row = rows[r]!;
  if (rowIsPdfSummaryRow(row)) return false;
  if (rowHasSubExamInDescCols(row, descCols)) return false;
  const ownSlots = rowDescriptiveTextSlots(row);
  if (ownSlots.size === 0) return false;
  let prev = r - 1;
  while (prev >= 0 && rowIsPdfSummaryRow(rows[prev]!)) prev--;
  let next = r + 1;
  while (next < rows.length && rowIsPdfSummaryRow(rows[next]!)) next++;
  const prevSlots = prev >= 0 ? rowDescriptiveTextSlots(rows[prev]!) : new Map<number, string>();
  const nextSlots = next < rows.length ? rowDescriptiveTextSlots(rows[next]!) : new Map<number, string>();
  if (prevSlots.size === 0 && nextSlots.size === 0) return false;
  for (const [c, v] of ownSlots) {
    if (prevSlots.get(c) === v) continue;
    if (nextSlots.get(c) === v) continue;
    return false;
  }
  return true;
}

function rowHasExamDetailRightOfColumn(
  row: string[],
  categoryCol: number,
  descCols: number[]
): boolean {
  for (const dc of descCols) {
    if (dc <= categoryCol) continue;
    const v = (row[dc] ?? '').trim();
    if (v.length >= 4 && /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v)) return true;
  }
  return false;
}

/**
 * Tras parsear Excel, las celdas esclavas de un merge vertical quedan vacías en la columna
 * ancla; el bloque termina cuando esa columna vuelve a tener texto o la fila deja de ser
 * parte del grupo (p. ej. otro examen suelto).
 */
function extendVerticalCategoryBlockEnd(
  rows: string[][],
  anchorRow: number,
  categoryCol: number,
  descCols: number[],
  label: string,
  standaloneLabels: Set<string>
): number {
  let end = anchorRow;
  while (end + 1 < rows.length) {
    const next = rows[end + 1]!;
    if (rowIsPdfSummaryRow(next)) break;
    const atC = (next[categoryCol] ?? '').trim();
    if (atC) {
      if (standaloneLabels.has(atC.toLowerCase())) break;
      if (previewIsCategoryLabel(atC) && atC.toLowerCase() !== label.toLowerCase()) break;
      break;
    }
    if (
      rowHasExamDetailRightOfColumn(next, categoryCol, descCols) ||
      previewRowIsSpacingInsideMerge(next, descCols)
    ) {
      end++;
      continue;
    }
    break;
  }
  return end;
}

type VerticalCategoryBlock = { start: number; end: number; label: string; anchorCol: number };

function findVerticalCategoryBlocksFromMergedColumn(
  rows: string[][],
  descCols: number[],
  standaloneLabels: Set<string>
): VerticalCategoryBlock[] {
  const blocks: VerticalCategoryBlock[] = [];
  const coveredRows = new Set<number>();

  const colCount = Math.max(0, ...rows.map((row) => row.length));
  const colsAEscanear: number[] = Array.from(new Set([...descCols]));
  // Incluir también columnas que tengan al menos 1 categoría de tabla
  // adyacente a una columna de descripción (típico caso de celda combinada
  // vertical donde la ancla está en una columna que por sí sola tiene poco texto).
  for (let c = 1; c < colCount; c++) {
    if (colsAEscanear.includes(c)) continue;
    const vecinaDesc = descCols.some((dc) => Math.abs(dc - c) === 1);
    if (!vecinaDesc) continue;
    let categoryCount = 0;
    for (const row of rows) {
      if (rowIsPdfSummaryRow(row)) continue;
      const v = (row[c] ?? '').trim();
      if (v && previewIsCategoryLabel(v)) categoryCount++;
    }
    if (categoryCount >= 1) colsAEscanear.push(c);
  }

  for (const c of colsAEscanear) {
    for (let r = 0; r < rows.length; r++) {
      if (coveredRows.has(r) || rowIsPdfSummaryRow(rows[r]!)) continue;
      const val = (rows[r]![c] ?? '').trim();
      if (!val || !previewIsCategoryLabel(val)) continue;
      if (standaloneLabels.has(val.toLowerCase())) continue;
      if (previewRowIsStandaloneExamRow(rows[r]!, descCols, rows[r + 1])) continue;

      const end = extendVerticalCategoryBlockEnd(rows, r, c, descCols, val, standaloneLabels);
      if (end <= r) continue;

      let hasDetailBeside = false;
      for (let k = r; k <= end; k++) {
        if (rowHasExamDetailRightOfColumn(rows[k]!, c, descCols)) {
          hasDetailBeside = true;
          break;
        }
      }
      if (!hasDetailBeside) continue;

      blocks.push({ start: r, end, label: val, anchorCol: c });
      for (let k = r; k <= end; k++) coveredRows.add(k);
    }
  }
  return blocks;
}

/** Respaldo PDF: bloque por secuencia 1)→2)→… cuando no hay merge en los datos. */
function extendNumberedBlockEnd(rows: string[][], start: number, descCols: number[]): number {
  let end = start;
  let lastNum = firstSubExamNumber(rows[start]!, descCols);
  if (lastNum == null) return start;

  let scan = start + 1;
  while (scan < rows.length) {
    if (rowIsPdfSummaryRow(rows[scan]!)) break;

    const sn = firstSubExamNumber(rows[scan]!, descCols);
    if (sn != null) {
      if (sn === lastNum + 1) {
        end = scan;
        lastNum = sn;
        scan++;
        continue;
      }
      break;
    }

    if (!previewRowIsSpacingInsideMerge(rows[scan]!, descCols)) break;

    let peek = scan;
    while (
      peek < rows.length &&
      !rowIsPdfSummaryRow(rows[peek]!) &&
      previewRowIsSpacingInsideMerge(rows[peek]!, descCols)
    ) {
      peek++;
    }
    if (peek >= rows.length || rowIsPdfSummaryRow(rows[peek]!)) break;
    const pn = firstSubExamNumber(rows[peek]!, descCols);
    if (pn != null && pn === lastNum + 1) {
      end = peek;
      lastNum = pn;
      scan = peek + 1;
      continue;
    }
    break;
  }
  return end;
}

function findNumberedBlockStart(rows: string[][], fromRow: number, descCols: number[]): number {
  const n = firstSubExamNumber(rows[fromRow]!, descCols);
  if (n == null) return fromRow;
  if (n === 1) return fromRow;

  let scan = fromRow - 1;
  while (scan >= 0 && !rowIsPdfSummaryRow(rows[scan]!)) {
    const sn = firstSubExamNumber(rows[scan]!, descCols);
    if (sn != null) {
      if (sn === 1) return scan;
      scan--;
      continue;
    }
    if (previewRowIsSpacingInsideMerge(rows[scan]!, descCols)) {
      scan--;
      continue;
    }
    break;
  }
  return fromRow;
}

function pickParentLabelForNumberedBlock(
  rows: string[][],
  blockStart: number,
  end: number,
  descCols: number[],
  standaloneLabels: Set<string>
): string {
  const candidates: string[] = [];
  const consider = (row: string[]) => {
    for (const c of descCols) {
      const v = (row[c] ?? '').trim();
      if (!v || !previewIsCategoryLabel(v)) continue;
      if (standaloneLabels.has(v.toLowerCase())) continue;
      candidates.push(v);
    }
  };
  const searchFrom = blockStart > 0 ? blockStart - 1 : blockStart;
  const searchTo = Math.min(rows.length - 1, end + 2);
  for (let k = searchFrom; k <= searchTo; k++) {
    if (rowIsPdfSummaryRow(rows[k]!)) continue;
    consider(rows[k]!);
  }
  if (!candidates.length) return '';
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0]!;
}

/** Etiqueta que agrupa sub-exámenes numerados (p. ej. Oftalmológica Completo), no un examen suelto. */
function previewIsParentCategoryLabel(
  label: string,
  row: string[],
  descCols: number[],
  nextRow?: string[],
  standaloneLabels?: Set<string>
): boolean {
  if (!previewIsCategoryLabel(label)) return false;
  if (standaloneLabels?.has(label.toLowerCase())) return false;
  if (previewRowIsStandaloneExamRow(row, descCols, nextRow)) return false;
  if (rowHasSubExamInDescCols(row, descCols)) {
    const sub = descCols.map((c) => row[c] ?? '').find((v) => previewIsSubExamLine(v));
    if (sub && /^1\s*[\)\.]/.test(previewStripPrefixForSubExam(sub))) return true;
    return false;
  }
  if (!previewRowHasExamMarks(row) && !rowHasSubExamInDescCols(row, descCols)) {
    const texts = descCols.map((c) => (row[c] ?? '').trim()).filter(Boolean);
    if (texts.length && texts.every((t) => t.toLowerCase() === label.toLowerCase())) return true;
  }
  if (nextRow && rowHasSubExamInDescCols(nextRow, descCols)) {
    const texts = descCols.map((c) => (row[c] ?? '').trim()).filter(Boolean);
    if (texts.length && texts.every((t) => previewIsCategoryLabel(t))) return true;
  }
  return false;
}

/** Sólo tokens cortos de cabecera propagada (no nombres de examen con "evaluación"). */
function previewCeldaEsPropagacionHeaderPdf(s: string): boolean {
  const t = s.trim();
  if (!t || t.length < 3) return false;
  // Nombres de examen suelen ser frases largas; los headers propagados son cortos.
  if (t.length > 28) return false;
  if (/\bRUC\b/i.test(t)) return true;
  if (/\bgrupo\s+ocupacional\b/i.test(t)) return true;
  if (/\btipo\s+de\s+examen\b/i.test(t)) return true;
  if (/^\s*(pre\s+ocupacional|anual|retiro|operativo|administrativ[oa])\s*$/i.test(t)) return true;
  if (/^\s*(n\s*[°º]|nro\.?|#)\s*$/i.test(t)) return true;
  return pdfTextoEsHeaderConocido(t);
}

function stripPropagatedPdfHeaderCells(rows: string[][]): void {
  for (let r = 0; r < rows.length; r++) {
    if (rowIsPdfSummaryRow(rows[r]!)) continue;
    const row = rows[r]!;
    for (let c = 1; c < row.length; c++) {
      const v = (row[c] ?? '').trim();
      if (v && previewCeldaEsPropagacionHeaderPdf(v)) row[c] = '';
    }
  }
}

export function findPreviewDescriptionColumns(rows: string[][]): number[] {
  const colCount = Math.max(0, ...rows.map((r) => r.length));
  const cols: number[] = [];
  for (let c = 1; c < colCount; c++) {
    let textCells = 0;
    let markCells = 0;
    for (const row of rows) {
      if (rowIsPdfSummaryRow(row)) continue;
      const v = (row[c] ?? '').trim();
      if (!v) continue;
      if (/^[xX✓✔]$/i.test(v) || /^NO\s*INDICA/i.test(v)) markCells++;
      else if (previewIsCategoryLabel(v) || previewIsSubExamLine(v)) textCells++;
      else if (v.length >= 4 && /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v)) textCells++;
    }
    if (textCells >= 2 && textCells >= markCells) cols.push(c);
  }
  if (!cols.length) {
    for (let c = 1; c < Math.min(colCount, 4); c++) cols.push(c);
  }
  return cols;
}

/**
 * Para filtrar filas puente necesitamos columnas de descripción "amplias":
 * además de `findPreviewDescriptionColumns`, incluir columnas adyacentes donde
 * aparezcan sub-exámenes numerados (1), 2), ...). En algunos layouts de
 * Transaltisa la columna de ítems queda con pocas celdas de texto y el filtro
 * base puede omitirla.
 */
function findPreviewDescriptionColumnsForSpacing(rows: string[][]): number[] {
  const base = findPreviewDescriptionColumns(rows);
  const colCount = Math.max(0, ...rows.map((r) => r.length));
  const out = new Set<number>(base);
  for (let c = 1; c < colCount; c++) {
    let hasSubExam = false;
    for (const row of rows) {
      if (rowIsPdfSummaryRow(row)) continue;
      if (previewIsSubExamLine((row[c] ?? '').trim())) {
        hasSubExam = true;
        break;
      }
    }
    if (!hasSubExam) continue;
    out.add(c);
    if (c > 1) out.add(c - 1);
    if (c + 1 < colCount) out.add(c + 1);
  }
  return [...out].sort((a, b) => a - b);
}

function rowHasSubExamInDescCols(row: string[], descCols: number[]): boolean {
  return descCols.some((c) => previewIsSubExamLine(row[c] ?? ''));
}

export function rowHasDistinctTextInOtherDescCols(
  row: string[],
  _descCols: number[],
  skipCol: number,
  excludeVal: string
): boolean {
  const ex = excludeVal.trim().toLowerCase();
  // Revisar todas las columnas de datos (no sólo descCols): una subfila puede
  // traer el segundo examen en una columna con una sola celda de texto.
  for (let c = 1; c < row.length; c++) {
    if (c === skipCol) continue;
    const v = (row[c] ?? '').trim();
    if (v.length < 4 || !/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(v)) continue;
    if (v.toLowerCase() === ex) continue;
    if (/^[xX✓✔]$/i.test(v) || /^NO\s*INDICA/i.test(v)) continue;
    return true;
  }
  return false;
}

/**
 * Quita filas "puente" introducidas por el merge vertical de Excel:
 *
 * 1. Fila sin texto en columnas de descripción entre dos filas con texto:
 *    es un hueco visual dentro del merge, no debe renderizarse.
 * 2. Fila cuyo único texto descriptivo duplica el de las filas vecinas en
 *    la misma columna (la celda ancla del merge se repite, pero la fila no
 *    aporta un examen propio): pertenece al bloque superior.
 */
function dropMergeSpacingRows(out: string[][], descCols: number[]): string[][] {
  if (out.length === 0) return out;
  const keep: boolean[] = [];
  const isFillerRow = (r: number): boolean => {
    if (r < 0 || r >= out.length) return false;
    const row = out[r]!;
    if (rowIsPdfSummaryRow(row)) return false;
    if (previewRowIsSpacingInsideMerge(row, descCols)) return true;
    return previewRowOnlyDuplicatesNeighbourText(out, r, descCols);
  };
  for (let r = 0; r < out.length; r++) {
    const row = out[r]!;
    if (rowIsPdfSummaryRow(row)) {
      keep.push(true);
      continue;
    }
    if (!isFillerRow(r)) {
      keep.push(true);
      continue;
    }
    let prevIdx = r - 1;
    while (prevIdx >= 0 && (rowIsPdfSummaryRow(out[prevIdx]!) || isFillerRow(prevIdx))) prevIdx--;
    let nextIdx = r + 1;
    while (nextIdx < out.length && (rowIsPdfSummaryRow(out[nextIdx]!) || isFillerRow(nextIdx))) nextIdx++;
    const hasPrev = prevIdx >= 0 && !rowIsPdfSummaryRow(out[prevIdx]!);
    const hasNext = nextIdx < out.length && !rowIsPdfSummaryRow(out[nextIdx]!);
    keep.push(!(hasPrev && hasNext));
  }
  return out.filter((_, i) => keep[i]);
}

export function normalizeProtocolPreviewDataRows(rows: string[][]): string[][] {
  if (rows.length === 0) return rows;
  const colCount = Math.max(0, ...rows.map((r) => r.length));
  let out = rows.map((r) => padRow([...r], colCount));
  stripPropagatedPdfHeaderCells(out);
  const descColsInit = findPreviewDescriptionColumnsForSpacing(out);
  if (descColsInit.length) {
    out = dropMergeSpacingRows(out, descColsInit);
  }
  const descCols = findPreviewDescriptionColumns(out);
  if (!descCols.length) return out;
  let categoryCol = descCols[0]!;
  if (descCols.length === 1) {
    const only = descCols[0]!;
    const hasSub = out.some(
      (r) => !rowIsPdfSummaryRow(r) && previewIsSubExamLine(r[only] ?? '')
    );
    const hasCatHere = out.some(
      (r) => !rowIsPdfSummaryRow(r) && previewIsCategoryLabel((r[only] ?? '').trim())
    );
    const hasCatLeft =
      only > 1 &&
      out.some(
        (r) => !rowIsPdfSummaryRow(r) && previewIsCategoryLabel((r[only - 1] ?? '').trim())
      );
    if (hasSub && only > 1 && (hasCatHere || hasCatLeft)) {
      categoryCol = only - 1;
    }
  }

  const standaloneLabels = collectStandaloneExamLabels(out, descCols);
  stripStandaloneLabelsFromNumberedSubRows(out, descCols, standaloneLabels);

  for (let r = 0; r < out.length; r++) {
    if (rowIsPdfSummaryRow(out[r]!)) continue;
    const row = out[r]!;
    for (let i = descCols.length - 1; i >= 0; i--) {
      const c = descCols[i]!;
      const val = (row[c] ?? '').trim();
      if (!previewIsParentCategoryLabel(val, row, descCols, out[r + 1], standaloneLabels)) continue;
      const leftEmpty = !(row[categoryCol] ?? '').trim();
      const sameRowHasSub = rowHasSubExamInDescCols(row, descCols);
      if (i > 0 && leftEmpty && sameRowHasSub) {
        row[categoryCol] = val;
        row[c] = '';
      }
    }
  }

  const verticalBlocks = findVerticalCategoryBlocksFromMergedColumn(out, descCols, standaloneLabels);
  const rowsInVerticalBlock = new Set<number>();
  for (const block of verticalBlocks) {
    for (let k = block.start; k <= block.end; k++) rowsInVerticalBlock.add(k);
    for (let k = block.start; k <= block.end; k++) {
      out[k]![categoryCol] = block.label;
      for (const c of descCols) {
        if (c === categoryCol) continue;
        if ((out[k]![c] ?? '').trim().toLowerCase() === block.label.toLowerCase()) {
          out[k]![c] = '';
        }
      }
    }
  }

  let r = 0;
  while (r < out.length) {
    if (rowIsPdfSummaryRow(out[r]!) || rowsInVerticalBlock.has(r)) {
      r++;
      continue;
    }
    if (!rowHasSubExamInDescCols(out[r]!, descCols)) {
      r++;
      continue;
    }
    let blockStart = findNumberedBlockStart(out, r, descCols);
    let end = extendNumberedBlockEnd(out, blockStart, descCols);
    if (blockStart > 0 && !rowIsPdfSummaryRow(out[blockStart - 1]!)) {
      const prev = out[blockStart - 1]!;
      if (
        !rowHasSubExamInDescCols(prev, descCols) &&
        !previewRowIsStandaloneExamRow(prev, descCols, out[blockStart])
      ) {
        let hasParent = false;
        for (const c of descCols) {
          const v = (prev[c] ?? '').trim();
          if (v && previewIsCategoryLabel(v) && !standaloneLabels.has(v.toLowerCase())) {
            hasParent = true;
            break;
          }
        }
        if (hasParent) blockStart = blockStart - 1;
      }
    }
    const category = pickParentLabelForNumberedBlock(
      out,
      blockStart,
      end,
      descCols,
      standaloneLabels
    );
    if (category) {
      for (let k = blockStart; k <= end; k++) {
        if (rowsInVerticalBlock.has(k)) continue;
        out[k]![categoryCol] = category;
        for (const c of descCols) {
          if (c === categoryCol) continue;
          if ((out[k]![c] ?? '').trim() === category) out[k]![c] = '';
        }
      }
    }
    r = end + 1;
  }

  for (const c of descCols) {
    r = 0;
    while (r < out.length) {
      if (rowIsPdfSummaryRow(out[r]!)) {
        r++;
        continue;
      }
      const val = (out[r]![c] ?? '').trim();
      if (!previewIsParentCategoryLabel(val, out[r]!, descCols, out[r + 1], standaloneLabels)) {
        r++;
        continue;
      }
      let end = r;
      while (end + 1 < out.length && !rowIsPdfSummaryRow(out[end + 1]!)) {
        const next = out[end + 1]!;
        const atC = (next[c] ?? '').trim();
        if (atC && atC.toLowerCase() !== val.toLowerCase()) break;
        if (rowHasDistinctTextInOtherDescCols(next, descCols, c, val)) {
          const otherParent = descCols
            .map((dc) => (next[dc] ?? '').trim())
            .find((v) => previewIsParentCategoryLabel(v, next, descCols, out[end + 2]));
          if (otherParent && otherParent.toLowerCase() !== val.toLowerCase()) break;
          if (!rowHasSubExamInDescCols(next, descCols)) break;
        }
        if (!rowHasSubExamInDescCols(next, descCols) && !atC) break;
        if (
          !atC &&
          rowHasSubExamInDescCols(next, descCols) &&
          previewRowIsStandaloneExamRow(out[r]!, descCols, out[r + 1])
        ) {
          break;
        }
        end++;
      }
      if (end > r) {
        for (let k = r + 1; k <= end; k++) {
          if (rowHasDistinctTextInOtherDescCols(out[k]!, descCols, c, val)) continue;
          out[k]![c] = val;
          for (const dc of descCols) {
            if (dc === c) continue;
            if ((out[k]![dc] ?? '').trim().toLowerCase() === val.toLowerCase()) {
              out[k]![dc] = '';
            }
          }
        }
      }
      r = Math.max(r + 1, end + 1);
    }
  }

  return out;
}

export type PreviewVerticalMergeFlags = {
  continuationCols: Set<number>;
  suppressBottomCols: Set<number>;
  cellBgOverrides: Map<number, string>;
  verticalLabelCols?: Set<number>;
};

/** Fusión vertical en filas de datos (categoría + sub-exámenes numerados). */
export function computeDataVerticalMergeFlags(
  dataRows: string[][],
  categoryBg: string
): PreviewVerticalMergeFlags[] {
  const R = dataRows.length;
  const flags: PreviewVerticalMergeFlags[] = Array.from({ length: R }, () => ({
    continuationCols: new Set<number>(),
    suppressBottomCols: new Set<number>(),
    cellBgOverrides: new Map<number, string>(),
  }));
  if (R === 0) return flags;
  const colCount = Math.max(0, ...dataRows.map((row) => row.length));
  const descCols = findPreviewDescriptionColumns(dataRows);
  const standaloneLabels = collectStandaloneExamLabels(dataRows, descCols);

  for (let c = 1; c < colCount; c++) {
    let r = 0;
    while (r < R) {
      if (rowIsPdfSummaryRow(dataRows[r] ?? [])) {
        r++;
        continue;
      }
      const val = (dataRows[r]?.[c] ?? '').trim();
      if (!val || standaloneLabels.has(val.toLowerCase())) {
        r++;
        continue;
      }
      let end = r;
      while (
        end + 1 < R &&
        !rowIsPdfSummaryRow(dataRows[end + 1] ?? []) &&
        (dataRows[end + 1]?.[c] ?? '').trim() === val
      ) {
        const nextRow = dataRows[end + 1] ?? [];
        if (rowHasDistinctTextInOtherDescCols(nextRow, descCols, c, val)) {
          const onlySubExamsBeside =
            previewIsCategoryLabel(val) &&
            descCols.every((dc) => {
              if (dc === c) return true;
              const v = (nextRow[dc] ?? '').trim();
              if (!v || v.toLowerCase() === val.toLowerCase()) return true;
              return previewIsSubExamLine(v);
            });
          if (!onlySubExamsBeside) break;
        }
        end++;
      }
      if (end > r) {
        const anchor = Math.floor((r + end) / 2);
        for (let k = r; k < end; k++) flags[k]!.suppressBottomCols.add(c);
        for (let k = r; k <= end; k++) {
          if (k !== anchor) flags[k]!.continuationCols.add(c);
          flags[k]!.cellBgOverrides.set(c, categoryBg);
        }
        if (
          previewIsParentCategoryLabel(
            val,
            dataRows[r] ?? [],
            descCols,
            dataRows[r + 1],
            standaloneLabels
          ) &&
          !previewEsTokenEstructuralPdf(val)
        ) {
          if (!flags[anchor]!.verticalLabelCols) flags[anchor]!.verticalLabelCols = new Set();
          flags[anchor]!.verticalLabelCols!.add(c);
        }
      }
      r = end + 1;
    }
  }
  return flags;
}
