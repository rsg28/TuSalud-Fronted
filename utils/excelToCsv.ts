/**
 * Convierte un archivo Excel .xlsx a texto CSV (primera hoja) para reutilizar el parser de empleados.
 * Usa ExcelJS (no SheetJS `xlsx`) para evitar dependencias con CVEs sin parche en npm.
 * El formato antiguo .xls no está soportado aquí.
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

function escapeCsvField(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Primera hoja como TSV: evita que comas dentro de celdas rompan el import (plantillas EMO con texto largo). */
function escapeTsvField(val: unknown): string {
  if (val === null || val === undefined) return '';
  // Saltos de línea en celdas fusionadas (p. ej. «Perfil\n(Según cotización)») parten el TSV al hacer split('\n').
  const s = String(val).replace(/[\r\n\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/[\t"]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function cellToPrimitive(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && value !== null && !(value instanceof Date)) {
    const v = value as ExcelJS.CellRichTextValue | ExcelJS.CellFormulaValue | ExcelJS.CellHyperlinkValue;
    if ('richText' in v && Array.isArray(v.richText)) {
      return v.richText.map((t) => t.text).join('');
    }
    if ('text' in v && typeof (v as { text?: string }).text === 'string') {
      return (v as { text: string }).text;
    }
    if ('result' in v) {
      return (v as { result: unknown }).result;
    }
  }
  return value;
}

/**
 * Plantillas reales (p. ej. FOR-ADM-001) traen logo/imagen en `xl/drawings` + `xl/media`.
 * ExcelJS 4.4 falla al reconciliar anchors huérfanos (`Cannot read properties of undefined (reading 'anchors')`).
 * Para importación solo necesitamos celdas: quitamos dibujos/comentarios/media antes de cargar.
 */
async function sanitizeXlsxForImport(data: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(data);
  const toRemove: string[] = [];
  for (const name of Object.keys(zip.files)) {
    if (
      name.startsWith('xl/drawings/') ||
      name.startsWith('xl/media/') ||
      name.startsWith('xl/comments/') ||
      // ExcelJS 4.4 no reconcilia hilos de comentarios modernos (Office 365) y lanza «anchors undefined».
      name.startsWith('xl/threadedComments/')
    ) {
      toRemove.push(name);
    }
  }
  for (const name of toRemove) zip.remove(name);

  const sheetPaths = Object.keys(zip.files).filter(
    (f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f) && !zip.files[f].dir
  );
  for (const sheetPath of sheetPaths) {
    const entry = zip.file(sheetPath);
    if (!entry) continue;
    let xml = await entry.async('string');
    xml = xml
      .replace(/<drawing[^>]*\/>/gi, '')
      .replace(/<legacyDrawing[^>]*\/>/gi, '');
    zip.file(sheetPath, xml);
  }

  const relsPaths = Object.keys(zip.files).filter(
    (f) => /^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(f) && !zip.files[f].dir
  );
  for (const relsPath of relsPaths) {
    const entry = zip.file(relsPath);
    if (!entry) continue;
    let rels = await entry.async('string');
    rels = rels.replace(
      /<Relationship[^>]*Type="[^"]*(?:drawing|comments|vmlDrawing|threadedComments)[^"]*"[^>]*\/>/gi,
      ''
    );
    zip.file(relsPath, rels);
  }

  const out = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  return out;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const B = (globalThis as unknown as { Buffer?: typeof import('buffer').Buffer }).Buffer;
  if (B?.from) {
    return new Uint8Array(B.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * Convierte el contenido de un .xlsx a CSV (primera hoja).
 * @param data - ArrayBuffer (web) o string base64 (native)
 * @param isBase64 - true si data es base64
 */
export async function excelToCsv(data: ArrayBuffer | string, isBase64 = false): Promise<string> {
  const uint8 = isBase64 ? base64ToUint8Array(data as string) : new Uint8Array(data as ArrayBuffer);
  const sanitized = await sanitizeXlsxForImport(uint8);
  const wb = new ExcelJS.Workbook();
  const B = (globalThis as unknown as { Buffer?: { from(data: Uint8Array): import('buffer').Buffer } }).Buffer;
  const payload = B?.from ? B.from(sanitized) : sanitized.buffer;
  // ExcelJS acepta Buffer | ArrayBuffer; los tipos antiguos solo listan Buffer.
  await wb.xlsx.load(payload as ExcelJS.Buffer);

  const ws = wb.worksheets[0];
  if (!ws) return '';

  const lines: string[] = [];
  // Antes se usaba `row.actualCellCount` (solo celdas no vacías): cada fila tenía distinto número
  // de columnas y el TSV desalineaba cabeceras fusionadas vs datos. `columnCount` de la hoja es
  // el máximo de `row.cellCount` entre todas las filas (incluye huecos por celdas combinadas).
  const maxCol = Math.max(1, ws.columnCount);

  ws.eachRow((row) => {
    const cells: string[] = [];
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      cells.push(escapeTsvField(cellToPrimitive(cell.value)));
    }
    if (cells.every((c) => !c.trim())) return;
    lines.push(cells.join('\t'));
  });
  return lines.join('\n');
}
