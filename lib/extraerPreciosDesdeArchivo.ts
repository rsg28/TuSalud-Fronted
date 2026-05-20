/**
 * Extrae pares { nombre, precio } desde un archivo importado (Excel / PDF)
 * usando el mismo pipeline (`useProtocoloImporter`) que ya se usa para
 * cotizaciones. Pensado para que, en "Nueva cotización", el vendedor pueda
 * subir un archivo con precios y se actualicen automáticamente los precios
 * de los ítems (perfiles / exámenes) que coincidan por nombre.
 */

import type { ArchivoProtocoloPreview } from '@/hooks/useProtocoloImporter';
import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
import type { PdfPerfilTabla } from '@/services/api';

export type PrecioImportado = {
  /** Texto tal cual aparece en el archivo (sirve para listar coincidencias y depurar). */
  texto: string;
  precio: number;
};

const PRICE_HEADER_RE =
  /(^|\s|>|·)(precio|precios|costo|monto|valor|tarifa|importe|p\.\s*unit)\b/i;

/** Convierte "S/ 25,50", "$ 1,234.56", "25.50", "25" → number (>=0) o NaN. */
function parsePrecioCelda(raw: string): number {
  const s = String(raw ?? '').trim();
  if (!s) return NaN;
  // Si el texto contiene letras (más de un símbolo), probablemente no es un precio.
  const onlyTextChars = s.replace(/[\s\d.,$/sS]/g, '');
  if (onlyTextChars.length > 2 && !/^[A-Za-z]\.\s*$/.test(onlyTextChars)) {
    // Solo intentar parsear si arranca con dígito o S/ / $.
    if (!/^\s*(s\/|\$)?\s*[\d.,-]/i.test(s)) return NaN;
  }
  const cleaned = s
    .replace(/[^\d.,-]/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '') // miles con punto: 1.234,56
    .replace(/,(\d{1,2})$/, '.$1') // decimales con coma al final
    .replace(/,/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

/** True si una cadena parece un nombre de examen/perfil (no un número ni un encabezado vacío). */
function pareceNombre(s: string): boolean {
  const t = String(s ?? '').trim();
  if (t.length < 3) return false;
  // Debe tener al menos 2 letras (no solo dígitos / símbolos / S/).
  const letras = t.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  return letras.length >= 2;
}

function fromExcelSheets(sheets: ExcelSheetLog[]): PrecioImportado[] {
  const out: PrecioImportado[] = [];
  const seen = new Set<string>();
  const push = (texto: string, precio: number) => {
    const t = (texto || '').replace(/\s+/g, ' ').trim();
    if (!pareceNombre(t)) return;
    if (!Number.isFinite(precio) || precio <= 0) return;
    const key = `${t.toLowerCase()}|${precio.toFixed(2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ texto: t, precio });
  };

  for (const sheet of sheets) {
    if (sheet.sheetKind === 'vigencia' || sheet.sheetKind === 'criterios' || sheet.sheetKind === 'parametros') {
      continue;
    }

    // 1) Usar rowBlocks: el parser ya detecta una columna PRECIO y la deja en `precioArchivo`.
    for (const block of sheet.rowBlocks ?? []) {
      for (const row of block.rows) {
        const precio = Number(row.precioArchivo ?? NaN);
        if (!Number.isFinite(precio) || precio <= 0) continue;
        const nombre = row.descripcion?.trim() || row.evaluacion?.trim() || '';
        push(nombre, precio);
      }
    }

    // 2) Fallback genérico: hojas que NO encajan en el patrón de protocolo
    //    suelen ser listas planas con columnas tipo NOMBRE / PRECIO.
    const headers = (sheet.headers ?? []).map((h) => String(h || ''));
    const headerNorm = headers.map((h) => h.toLowerCase());
    const idxPrecio = headerNorm.findIndex((h) => PRICE_HEADER_RE.test(h));
    if (idxPrecio >= 0) {
      // Heurística para nombre: primera columna con texto que NO sea la del precio.
      const idxNombreCandidatos = headers
        .map((_, i) => i)
        .filter((i) => i !== idxPrecio);
      for (const row of sheet.rows ?? []) {
        const precio = parsePrecioCelda(String(row[idxPrecio] ?? ''));
        if (!Number.isFinite(precio) || precio <= 0) continue;
        let nombre = '';
        for (const i of idxNombreCandidatos) {
          const v = String(row[i] ?? '').trim();
          if (pareceNombre(v)) {
            nombre = v;
            break;
          }
        }
        push(nombre, precio);
      }
    }
  }

  return out;
}

function fromPdfTables(tables: PdfPerfilTabla[]): PrecioImportado[] {
  const out: PrecioImportado[] = [];
  const seen = new Set<string>();
  const push = (texto: string, precio: number) => {
    const t = (texto || '').replace(/\s+/g, ' ').trim();
    if (!pareceNombre(t)) return;
    if (!Number.isFinite(precio) || precio <= 0) return;
    const key = `${t.toLowerCase()}|${precio.toFixed(2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ texto: t, precio });
  };

  for (const tabla of tables) {
    const filas = tabla.celdas ?? [];
    if (filas.length < 2) continue;

    // Buscar fila de encabezado: contiene una celda con "PRECIO"
    let headerRowIdx = -1;
    let priceColIdx = -1;
    for (let r = 0; r < Math.min(filas.length, 6); r += 1) {
      const fila = filas[r] ?? [];
      const idx = fila.findIndex((c) => PRICE_HEADER_RE.test(String(c ?? '')));
      if (idx >= 0) {
        headerRowIdx = r;
        priceColIdx = idx;
        break;
      }
    }
    if (priceColIdx < 0) continue;

    for (let r = headerRowIdx + 1; r < filas.length; r += 1) {
      const fila = filas[r] ?? [];
      const precio = parsePrecioCelda(String(fila[priceColIdx] ?? ''));
      if (!Number.isFinite(precio) || precio <= 0) continue;
      // Nombre: primera celda no vacía distinta de la del precio.
      let nombre = '';
      for (let c = 0; c < fila.length; c += 1) {
        if (c === priceColIdx) continue;
        const v = String(fila[c] ?? '').trim();
        if (pareceNombre(v)) {
          nombre = v;
          break;
        }
      }
      push(nombre, precio);
    }
  }
  return out;
}

/**
 * Punto de entrada principal: recibe el preview ya parseado por
 * `useProtocoloImporter` y devuelve los pares (nombre, precio) detectados.
 */
export function extraerPreciosDesdeArchivo(
  preview: ArchivoProtocoloPreview
): PrecioImportado[] {
  if (preview.kind === 'excel') return fromExcelSheets(preview.sheets);
  if (preview.kind === 'pdf') return fromPdfTables(preview.tables);
  return [];
}
