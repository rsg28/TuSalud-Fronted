import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { LayoutChangeEvent, StyleSheet, View, TouchableOpacity, ScrollView, TextInput, ActivityIndicator, RefreshControl, Modal, Pressable } from 'react-native';
import { Platform } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import ExcelJS from 'exceljs';
import { useVentasContext } from '@/contexts/VentasContext';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';
import { getLabelEstadoPedido } from '@/utils/estadoPedido';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

interface VentasPedidosProps {
  onNavigateToCotizaciones: (pedidoId?: number) => void;
  onNavigateToFacturas: (pedidoId?: number) => void;
}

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

function base64ToUint8Array(b64: string): Uint8Array {
  const B = (globalThis as unknown as { Buffer?: typeof import('buffer').Buffer }).Buffer;
  if (B?.from) return new Uint8Array(B.from(b64, 'base64'));
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

type ExcelSheetLog = {
  sheetName: string;
  sheetKind: 'programacion' | 'protocolo' | 'ppp' | 'vigencia' | 'criterios' | 'parametros' | 'otros';
  relevanceScore: number;
  headerRowNumber: number;
  dataRowCount: number;
  headers: string[];
  categoryByHeader: string[];
  groupedHeaders: Record<string, string[]>;
  rows: string[][];
  tableRows: Record<string, string>[];
  rowBlocks: Array<{
    block: string;
    rows: Array<{
      rowNumber: number;
      evaluacion: string;
      descripcion: string;
      activos: string[];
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

type ParsedSubTable = {
  startRow: number;
  endRow: number;
  /** Título inferido (p. ej. «TIPO DE EXAMEN · VIGENCIA», «CLÍNICAS · VIGENCIA»). */
  label: string;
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

function colLettersToNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n;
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
    'vigencia',
    'criterios',
    'aptitud',
    'parámetros',
    'parametros',
    'básico',
    'basico',
    'ges',
  ];
  let bestIdx = -1;
  let bestHits = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const joined = normalizeHeaderToken(row.join(' | '));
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

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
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
  return 'otros';
}

function computeRelevanceScore(rows: string[][], kind: ExcelSheetLog['sheetKind']): number {
  const firstBlock = normalizeHeaderToken(rows.slice(0, 8).map((r) => r.join(' | ')).join(' || '));
  let score = 0;
  if (/(dni|apellidos|nombres|puesto|cargo|gerencia|tipo de examen)/.test(firstBlock)) score += 3;
  if (/(ges|b[aá]sico|preocupacional|peri[oó]dico|retiro|reincorporaci[oó]n)/.test(firstBlock)) score += 2;
  if (/(criterios|aptitud|vigencia|par[aá]metros)/.test(firstBlock)) score += 1;
  if (rows.length > 10) score += 1;
  if (kind !== 'otros') score += 1;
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
    const t = excelCellToText(row.getCell(c).value).replace(/\s+/g, ' ').trim();
    if (t.length > 0) return true;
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
      const text = excelCellToText(cell.value).replace(/\s+/g, ' ').trim();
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
    cells.push(excelCellToText(row.getCell(c).value).replace(/\s+/g, ' ').trim());
  }
  return cells;
}

/** Celdas vacías en una fila heredan el texto de la celda izquierda (cabeceras combinadas en horizontal). */
function fillHorizontalMerged(cells: string[]): string[] {
  const out = [...cells];
  let last = '';
  for (let i = 0; i < out.length; i++) {
    const v = (out[i] ?? '').trim();
    if (v) last = v;
    else if (last) out[i] = last;
  }
  return out;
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
  if (/triaje|antecedentes|examen clínico|evaluación psicológica/i.test(lower) && nonEmpty >= 3) s += 6;
  if (/gerencia|sede|categoría|categoria|cargo|oficina|lima|chimbote/i.test(lower) && nonEmpty >= 4 && !/tipo de examen|vigencia|clínicas|clinicas/i.test(lower)) {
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

    if (looksLikeTitleHeaderRow(cells) || looksLikeColumnHeaderSubrow(cells)) {
      headerCount++;
      continue;
    }

    const s = scoreRowAsDataRow(cells);
    if (s >= 6) return headerCount;
    if (/^emo$|^gmp$|^basc$/i.test((cells[0] ?? '').trim())) return headerCount;
    if (/\b\d{7,9}\b/.test(cells.join(' '))) return headerCount;
    if (looksLikeCityListDataRow(cells)) return headerCount;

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
  }
  return copy;
}

function buildCompositeColumnNames(headerRows: string[][]): string[] {
  if (headerRows.length === 0) return [];
  const maxCol = Math.max(0, ...headerRows.map((r) => r.length));
  const filled = fillVerticalHeaderInMatrix(headerRows.map((r) => fillHorizontalMerged(r)));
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
  const label = guessTableTitleFromBlock(ws, maxCol, startRow, endRow);
  const headerRowCount = inferHeaderRowCountInBlock(ws, startRow, endRow, maxCol);
  const dataStartRow = startRow + headerRowCount;

  const headerRowsRaw: string[][] = [];
  for (let r = startRow; r < dataStartRow; r++) {
    headerRowsRaw.push(getRowCellsRaw(ws, r, maxCol));
  }
  const columnNames = buildCompositeColumnNames(headerRowsRaw);

  const dataRows: ParsedSubTable['dataRows'] = [];
  for (let r = dataStartRow; r <= endRow; r++) {
    const cells = getRowCellsRaw(ws, r, maxCol);
    if (!cells.some((c) => c.trim())) continue;
    const record: Record<string, string> = {};
    for (let c = 0; c < Math.max(columnNames.length, cells.length); c++) {
      const key = columnNames[c] ?? `col_${c + 1}`;
      record[key] = cells[c] ?? '';
    }
    dataRows.push({ sheetRowNumber: r, record });
  }

  return {
    startRow,
    endRow,
    label,
    headerRowCount,
    headerRowsRaw,
    columnNames,
    dataStartRow,
    dataRows,
  };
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
      const text = excelCellToText(cell.value).replace(/\s+/g, ' ').trim();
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

function buildRowBlocks(
  dataRows: string[][],
  headers: string[],
  dataRowNumbers: number[]
): ExcelSheetLog['rowBlocks'] {
  const headerNorm = headers.map((h) => normalizeHeaderToken(h));
  const idxTipo = headerNorm.findIndex((h) => h.includes('tipo de examen') || h === 'emo');
  const idxEval = headerNorm.findIndex((h) => h.includes('evaluación') || h.includes('evaluacion'));
  const idxDesc = headerNorm.findIndex((h) => h.includes('triaje') || h.includes('descripción') || h.includes('descripcion'));

  const activeColIdx = headers
    .map((h, i) => ({ h: normalizeHeaderToken(h), i }))
    .filter(({ h }) => {
      if (!h) return false;
      if (h.includes('tipo de examen')) return false;
      if (h.includes('evaluación') || h.includes('evaluacion')) return false;
      if (h.includes('descripción') || h.includes('descripcion')) return false;
      if (h.includes('col_')) return false;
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
      .filter((colIdx) => isActiveMark(row[colIdx] ?? ''))
      .map((colIdx) => headers[colIdx] || `col_${colIdx + 1}`);

    if (!evaluacion && !descripcion && activos.length === 0) return;

    ensureBlock(currentBlock).rows.push({
      rowNumber: dataRowNumbers[idx] ?? -1,
      evaluacion,
      descripcion,
      activos,
    });
  });

  return out.filter((b) => b.rows.length > 0);
}

export async function readExcelAllSheetsForConsole(asset: DocumentPicker.DocumentPickerAsset): Promise<ExcelSheetLog[]> {
  let bytes: Uint8Array;
  if (Platform.OS === 'web' && asset.file) {
    bytes = new Uint8Array(await asset.file.arrayBuffer());
  } else {
    const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' });
    bytes = base64ToUint8Array(base64);
  }

  const wb = new ExcelJS.Workbook();
  const B = (globalThis as unknown as { Buffer?: { from(data: Uint8Array): import('buffer').Buffer } }).Buffer;
  const payload = B?.from ? B.from(bytes) : bytes.buffer;
  await wb.xlsx.load(payload as ExcelJS.Buffer);

  const sheets = wb.worksheets.filter((ws) => !shouldIgnoreExcelSheetByName(ws.name)).map((ws) => {
    const maxCol = Math.max(1, ws.columnCount);
    const categoryByCol = getCategoryByColumn(ws, maxCol);
    const compactRows = buildCompactRows(ws, maxCol);
    const rows = compactRows.map((r) => r.cells);

    const headerRowIdx = detectHeaderRow(rows);
    const headerSheetRowNumber = headerRowIdx >= 0 ? compactRows[headerRowIdx]?.sheetRowNumber ?? -1 : -1;
    const sheetKind = detectSheetKind(ws.name, rows);
    const relevanceScore = computeRelevanceScore(rows, sheetKind);
    const headersBase = headerRowIdx >= 0 ? (rows[headerRowIdx] ?? []) : [];
    const headers = headersBase.map((h, i) => {
      const sub = (h || '').trim();
      const cat = (categoryByCol[i] || '').trim();
      if (!cat) return sub || `col_${i + 1}`;
      if (!sub) return `${cat} > col_${i + 1}`;
      if (normalizeHeaderToken(cat) === normalizeHeaderToken(sub)) return sub;
      return `${cat} > ${sub}`;
    });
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

    return {
      sheetName: ws.name,
      sheetKind,
      relevanceScore,
      headerRowNumber: headerSheetRowNumber,
      dataRowCount: tableRows.length,
      headers,
      categoryByHeader,
      groupedHeaders,
      rows: headerRowIdx >= 0 ? rows.slice(headerRowIdx) : rows,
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

export function VentasPedidos({ onNavigateToCotizaciones, onNavigateToFacturas }: VentasPedidosProps) {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const {
    pedidoIdParaCotizar,
    pedidoIdParaFacturar,
    setPedidoIdParaCotizar,
    setPedidoIdParaFacturar,
    pedidoIdParaVer,
    setPedidoIdParaVer,
  } = useVentasContext();
  const { listarPedidos, cancelarPedido, loading, error } = usePedidos();

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ScrollView | null>(null);
  const yByPedidoIdRef = useRef<Record<number, number>>({});
  const [highlightPedidoId, setHighlightPedidoId] = useState<number | null>(null);
  const [buscar, setBuscar] = useState('');
  const [pedidoAEliminar, setPedidoAEliminar] = useState<Pedido | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);

  const cargarPedidos = useCallback(async () => {
    try {
      const res = await listarPedidos({ limit: 100 });
      setPedidos(res.pedidos);
    } catch {
      // error en hook
    }
  }, [listarPedidos]);

  useEffect(() => {
    cargarPedidos();
  }, [cargarPedidos]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await cargarPedidos();
    setRefreshing(false);
  }, [cargarPedidos]);

  const pedidosFiltrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    if (!q) return pedidos;
    return pedidos.filter(
      (p) =>
        (p.numero_pedido || '').toLowerCase().includes(q) ||
        (p.empresa_nombre && p.empresa_nombre.toLowerCase().includes(q))
    );
  }, [pedidos, buscar]);

  useEffect(() => {
    if (pedidoIdParaCotizar) {
      onNavigateToCotizaciones(pedidoIdParaCotizar);
    }
  }, [pedidoIdParaCotizar]);

  useEffect(() => {
    if (pedidoIdParaFacturar) {
      onNavigateToFacturas(pedidoIdParaFacturar);
    }
  }, [pedidoIdParaFacturar]);

  useEffect(() => {
    if (!pedidoIdParaVer) return;
    // Intentar scrollear al pedido (si ya tenemos su y)
    const y = yByPedidoIdRef.current[pedidoIdParaVer];
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
      setHighlightPedidoId(pedidoIdParaVer);
      const t = setTimeout(() => setHighlightPedidoId(null), 1200);
      setPedidoIdParaVer(null);
      return () => clearTimeout(t);
    }
    // Si aún no está medido, lo dejamos para el próximo layout pass.
  }, [pedidoIdParaVer]);

  const onCardLayout = (pedidoId: number) => (e: LayoutChangeEvent) => {
    yByPedidoIdRef.current[pedidoId] = e.nativeEvent.layout.y;
    // Si nos estaban pidiendo ver este pedido, ahora sí scrolleamos
    if (pedidoIdParaVer === pedidoId) {
      scrollRef.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 12), animated: true });
      setHighlightPedidoId(pedidoId);
      setTimeout(() => setHighlightPedidoId(null), 1200);
      setPedidoIdParaVer(null);
    }
  };

  const handlePedidoPress = (pedidoId: number) => {
    router.push({ pathname: '/detalle-pedido', params: { id: String(pedidoId) } });
  };

  const handleCancelar = (p: Pedido) => {
    setErrorEliminar(null);
    setPedidoAEliminar(p);
  };

  const clienteNombre = (p: Pedido) => (p.empresa_nombre ?? (p as { cliente_nombre?: string }).cliente_nombre ?? '—');

  if (loading && pedidos.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={primaryColor} />
        <ThemedText style={styles.loadingText}>Cargando pedidos...</ThemedText>
      </View>
    );
  }

  if (error && pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <Ionicons name="alert-circle-outline" size={48} color={primaryColor} />
        <ThemedText style={styles.emptyText}>{error}</ThemedText>
        <TouchableOpacity style={[styles.retryButton, { borderColor: primaryColor }]} onPress={cargarPedidos}>
          <ThemedText style={[styles.retryButtonText, { color: primaryColor }]}>Reintentar</ThemedText>
        </TouchableOpacity>
      </View>
    );
  }

  if (pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
          <Ionicons name="cube-outline" size={56} color={primaryColor} />
        </View>
        <ThemedText style={styles.emptyTitle}>No hay pedidos</ThemedText>
        <ThemedText style={styles.emptyText}>Los pedidos de tus clientes aparecerán aquí cuando los crees.</ThemedText>
      </View>
    );
  }

  return (
    <>
      <View style={[styles.buscarWrap, { borderColor: primaryColor + '25' }]}>
        <Ionicons name="search" size={20} color={primaryColor} />
        <TextInput
          style={styles.buscarInput}
          placeholder="Buscar por número de pedido o empresa..."
          placeholderTextColor="#999"
          value={buscar}
          onChangeText={setBuscar}
          autoCapitalize="none"
        />
      </View>
      <ScrollView
        ref={(r) => {
          scrollRef.current = r;
        }}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
      {pedidosFiltrados.map((p) => (
        <View
          key={p.id}
          style={[styles.card, { borderColor: primaryColor + '30' }]}
          onLayout={onCardLayout(p.id)}
        >
          {highlightPedidoId === p.id && (
            <View style={[styles.highlightOverlay, { backgroundColor: primaryColor + '12' }]} />
          )}
          <View style={styles.cardMain}>
            <View style={styles.cardBody}>
              <ThemedText style={[styles.numero, { color: primaryColor }]}>
                {p.numero_pedido}
              </ThemedText>
              <View style={[styles.badgeWrap, { backgroundColor: primaryColor + '20' }]}>
                <ThemedText style={[styles.badgeText, { color: primaryColor }]}>
                  {getLabelEstadoPedido(p)}
                </ThemedText>
              </View>
              <ThemedText style={styles.cliente}>{clienteNombre(p)}</ThemedText>
              <View style={styles.metaRow}>
                <View style={styles.metaItem}>
                  <Ionicons name="people-outline" size={16} color="#64748b" />
                  <ThemedText style={styles.metaLabel} numberOfLines={1}>
                    {p.total_empleados ?? 0} empleados
                  </ThemedText>
                </View>
              </View>
            </View>
            <View style={styles.cardActions}>
              <TouchableOpacity
                style={[styles.cardBtn, { borderColor: primaryColor, backgroundColor: primaryColor + '12' }]}
                onPress={() => handlePedidoPress(p.id)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.7}
              >
                <Ionicons name="open-outline" size={24} color={primaryColor} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.cardBtn, { borderColor: '#e74c3c', backgroundColor: '#e74c3c12' }]}
                onPress={() => handleCancelar(p)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.7}
              >
                <Ionicons name="trash-outline" size={24} color="#e74c3c" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ))}
      </ScrollView>
      {pedidosFiltrados.length === 0 && pedidos.length > 0 && (
        <View style={styles.emptyResult}>
          <ThemedText style={styles.emptyResultText}>Ningún pedido coincide con la búsqueda</ThemedText>
        </View>
      )}
      <Modal visible={!!pedidoAEliminar} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => (!eliminando ? setPedidoAEliminar(null) : undefined)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>Cancelar pedido</ThemedText>
            <ThemedText style={styles.modalMessage}>
              ¿Cancelar el pedido {pedidoAEliminar?.numero_pedido}?{'\n'}
              Se eliminará el pedido y todos sus datos (cotizaciones, facturas e historial). Esta acción no se puede deshacer.
            </ThemedText>
            {errorEliminar && (
              <ThemedText style={styles.modalError}>{errorEliminar}</ThemedText>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                disabled={eliminando}
                onPress={() => setPedidoAEliminar(null)}
              >
                <ThemedText style={styles.modalBtnCancelText}>No</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalBtnDelete}
                disabled={eliminando}
                onPress={async () => {
                  if (!pedidoAEliminar) return;
                  setEliminando(true);
                  setErrorEliminar(null);
                  try {
                    await cancelarPedido(pedidoAEliminar.id);
                    setPedidoAEliminar(null);
                    await cargarPedidos();
                  } catch (err: any) {
                    setErrorEliminar(err?.message ?? 'No se pudo cancelar el pedido');
                  } finally {
                    setEliminando(false);
                  }
                }}
              >
                {eliminando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnDeleteText}>Sí, cancelar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  buscarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  buscarInput: { flex: 1, fontSize: 15, color: '#334155' },
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  cardMain: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  cardBody: { flex: 1, minWidth: 0, flexShrink: 1 },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
    minWidth: 104,
  },
  cardBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlightOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  numero: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  badgeWrap: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 8,
  },
  badgeText: { fontSize: 12, fontWeight: '600' },
  cliente: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  metaLabel: { fontSize: 13, opacity: 0.85, fontWeight: '500' },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  loadingText: { fontSize: 15, opacity: 0.8 },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 32,
  },
  emptyIconWrap: {
    width: 96,
    height: 96,
    borderRadius: 48,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  emptyText: { fontSize: 15, opacity: 0.7, textAlign: 'center' },
  retryButton: {
    marginTop: 20,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
    borderWidth: 2,
  },
  retryButtonText: { fontSize: 15, fontWeight: '600' },
  emptyResult: { paddingVertical: 24, alignItems: 'center' },
  emptyResultText: { fontSize: 14, opacity: 0.7 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
    color: '#111827',
  },
  modalMessage: {
    fontSize: 14,
    color: '#374151',
    marginBottom: 10,
  },
  modalError: {
    fontSize: 13,
    color: '#b91c1c',
    marginBottom: 8,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  modalBtnCancel: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#e5e7eb',
  },
  modalBtnCancelText: {
    fontSize: 14,
    color: '#111827',
  },
  modalBtnDelete: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#dc2626',
  },
  modalBtnDeleteText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '600',
  },
});
