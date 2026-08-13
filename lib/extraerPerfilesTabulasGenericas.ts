/**
 * Extractores tabulares genéricos (sin nombres de cliente ni listas fijas de
 * exámenes). Cubren layouts que el pipeline principal no detecta bien:
 *
 *  - Grilla con columnas EMO y marcas textuales (Si, roles, condiciones).
 *  - Secciones al final del sheet: título + filas nombre/precio.
 *  - Filas en rowBlocks con precio unitario pero sin marca X.
 */

import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
import type { TipoEmo } from '@/lib/items';
import {
  detectarTipoEmoDesdeHeader,
  esMarcaActiva,
  esValorMarcaTextual,
} from '@/lib/protocoloSeccionesNumeradas';

export { esValorMarcaTextual };
import type {
  PerfilProtocoloExamen,
  PerfilProtocoloPropuesto,
} from '@/lib/extraerPerfilesProtocoloCotizacion';

function normalizarKeyPerfil(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parsearNumero(raw: string): number | null {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  if (/[a-zA-ZñÑ]/.test(t.replace(/^(s\/\.?|usd|\$)\s*/i, ''))) return null;
  const cleaned = t
    .replace(/[^\d.,-]/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(/,(\d{1,2})$/, '.$1')
    .replace(/,/g, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function esFilaTotalONota(texto: string): boolean {
  const t = String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (!t) return true;
  return (
    t.startsWith('precio') ||
    t.startsWith('total') ||
    t.startsWith('subtotal') ||
    t.startsWith('moneda') ||
    t.startsWith('nota') ||
    t.startsWith('***') ||
    t.startsWith('****') ||
    t.includes('precio sin igv') ||
    t.includes('precio incluido igv')
  );
}

function esTituloSeccionAdicionalValido(titulo: string): boolean {
  const raw = String(titulo ?? '').trim();
  if (!raw) return false;
  if (parsearNumero(raw) != null) return false;
  const n = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (
    n === 'descripcion general' ||
    n === 'descripcion' ||
    n === 'precio unitario' ||
    n === 'precio' ||
    n === 'ingreso' ||
    n === 'periodico' ||
    n === 'retiro' ||
    n === 'visita'
  ) {
    return false;
  }
  return true;
}

function nombrePerfilDesdeMarca(valor: string, fallback: string): string {
  const v = String(valor ?? '').trim();
  if (!v || !esValorMarcaTextual(v)) return fallback;
  const n = v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (esMarcaActiva(v)) return fallback || v;
  if (n === 'conductores') return fallback || 'Conductores';
  if (/^(si|sí|x|1)$/.test(n)) return fallback;
  // Sólo colapsamos "opcional" como marca cuando es la palabra suelta (sin
  // detalles de a quién aplica). "Opcional (varones >= 45 años)" y similares
  // SÍ son condiciones que definen un perfil condicional distinto.
  if (/^opcional\s*[\.:;\-]?$/.test(n)) return fallback;
  return v;
}

type GrillaEmoDetectada = {
  filaHeader: number;
  colDesc: number;
  colPrecio: number;
  colsEmo: Array<{ idx: number; tipo: TipoEmo; label: string }>;
  perfilesPorCol: string[];
};

function detectarGrillaEmoEnFilas(rows: string[][]): GrillaEmoDetectada | null {
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const row = rows[r] ?? [];
    const colsEmo: GrillaEmoDetectada['colsEmo'] = [];
    for (let c = 0; c < row.length; c++) {
      const t = String(row[c] ?? '').trim();
      const det = detectarTipoEmoDesdeHeader(t);
      if (det.tipo) colsEmo.push({ idx: c, tipo: det.tipo, label: det.label || t });
    }
    if (colsEmo.length < 2) continue;

    let colDesc = 0;
    for (let c = 0; c < (colsEmo[0]?.idx ?? 0); c++) {
      const t = String(row[c] ?? '').trim();
      if (t && !detectarTipoEmoDesdeHeader(t).tipo) colDesc = c;
    }

    let colPrecio = -1;
    for (let c = row.length - 1; c >= 0; c--) {
      const h = String(row[c] ?? '').trim().toLowerCase();
      if (/precio|costo/.test(h)) {
        colPrecio = c;
        break;
      }
    }
    if (colPrecio < 0) colPrecio = row.length - 1;

    const prev = r > 0 ? (rows[r - 1] ?? []) : [];
    const next = rows[r + 1] ?? [];
    // `next` sólo se considera "sub-header con nombre de perfil" cuando los
    // valores en las columnas EMO son textos NO-EMO NO-marca **iguales entre
    // sí** (típico "ADMINISTRATIVO / OPERATIVO" repetido debajo de PREOC /
    // PERIÓDICO / RETIRO). Si son distintos, es una fila de datos con
    // condiciones por columna (ej. "Sólo a diabéticos" / "Sólo a diabéticos"
    // / "No"), y usarla como fallback pisa las condiciones legítimas.
    const nextValoresNoEmo = colsEmo.map(({ idx }) => {
      const t = String(next[idx] ?? '').trim();
      if (!t) return '';
      if (t.length < 3) return '';
      if (detectarTipoEmoDesdeHeader(t).tipo) return '';
      if (esMarcaActiva(t)) return '';
      if (/^descrip/i.test(t)) return '';
      return t;
    });
    const nextValoresLlenos = nextValoresNoEmo.filter((v) => v.length > 0);
    const nextTodosIguales =
      nextValoresLlenos.length >= 2 &&
      nextValoresLlenos.every(
        (v) => v.toLowerCase() === nextValoresLlenos[0]!.toLowerCase()
      );
    // Si además hay un valor claramente "precio" en `next[colPrecio]`, entonces
    // `next` es realmente una fila de datos (aunque los EMO se repitan) y no
    // debe usarse como sub-header.
    const nextTienePrecio = /\d/.test(String(next[colPrecio] ?? '').trim());
    const usarNextComoSubHeader = nextTodosIguales && !nextTienePrecio;
    const perfilesPorCol = colsEmo.map(({ idx }, i) => {
      if (usarNextComoSubHeader) {
        const v = nextValoresNoEmo[i] ?? '';
        if (v) return v;
      }
      return String(prev[idx] ?? '').trim();
    });

    return { filaHeader: r, colDesc, colPrecio, colsEmo, perfilesPorCol };
  }
  return null;
}

function crearPerfil(
  sheet: ExcelSheetLog,
  sheetIndex: number,
  tipo: TipoEmo | null,
  nombre: string,
  cache: Map<string, PerfilProtocoloPropuesto>
): PerfilProtocoloPropuesto {
  const tipoKey = tipo ?? 'OTRO';
  const key = `${sheet.sheetName}|${tipoKey}|${normalizarKeyPerfil(nombre)}`;
  let p = cache.get(key);
  if (!p) {
    p = {
      key,
      sheet_name: sheet.sheetName,
      sheet_index: sheetIndex,
      tipo_emo: tipo,
      tipo_emo_label: tipo ?? 'ADICIONAL',
      nombre,
      examenes: [],
      examenes_sin_match: 0,
      total_precio_base: 0,
      total_precio_archivo: null,
    };
    cache.set(key, p);
  }
  return p;
}

function agregarExamen(
  perfil: PerfilProtocoloPropuesto,
  vistos: Set<string>,
  nombre: string,
  precio: number | null,
  evaluacionOrigen?: string
) {
  const k = normalizarKeyPerfil(nombre);
  if (vistos.has(k)) return;
  vistos.add(k);
  const precioNum = precio != null && Number.isFinite(precio) ? precio : 0;
  const ex: PerfilProtocoloExamen = {
    texto_origen: nombre,
    examen_id: null,
    nombre,
    precio_base: precioNum,
    precio_propuesto: precioNum,
    precio_archivo: precioNum > 0 ? precioNum : null,
  };
  if (evaluacionOrigen) ex.evaluacion_origen = evaluacionOrigen;
  perfil.examenes.push(ex);
}

/**
 * Tabla con columnas PREOCUPACIONAL/PERIÓDICO/RETIRO donde la marca puede
 * ser "Si", un rol ("Sólo soldadores") o una condición, y el precio en la
 * última columna.
 */
export function extraerPerfilesGrillaEmoMarcasTextuales(
  sheet: ExcelSheetLog,
  sheetIndex: number
): PerfilProtocoloPropuesto[] {
  const rows = sheet.rows ?? [];
  const grilla = detectarGrillaEmoEnFilas(rows);
  if (!grilla) return [];

  const cache = new Map<string, PerfilProtocoloPropuesto>();
  const vistosPorKey = new Map<string, Set<string>>();

  for (let r = grilla.filaHeader + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (!row.some((c) => String(c ?? '').trim())) continue;

    const nombreEx = String(row[grilla.colDesc] ?? '').trim();
    if (!nombreEx || nombreEx.length < 3 || esFilaTotalONota(nombreEx)) continue;
    if (
      detectarTipoEmoDesdeHeader(nombreEx).tipo &&
      row.filter((c) => esValorMarcaTextual(String(c ?? ''))).length >= 2
    ) {
      continue;
    }
    // Sub-headers repetidos: filas donde la col de "descripción" trae textos
    // como "DESCRIPCIÓN" / "EXÁMENES" / "EXAMEN" / "PRUEBAS ESPECIALES" y las
    // columnas EMO repiten los tipos EMO en vez de traer marcas. No son
    // filas de examen y hoy se estaban colando como "examen fantasma".
    const nombreExNorm = nombreEx
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const luceComoSubHeader =
      /^(descripci|examen(es)?|pruebas?)\b/i.test(nombreExNorm) &&
      grilla.colsEmo.every(({ idx }) => {
        const t = String(row[idx] ?? '').trim();
        if (!t) return true;
        // Todos los EMO son tipos EMO puros o vacíos → header repetido.
        return detectarTipoEmoDesdeHeader(t).tipo != null;
      });
    if (luceComoSubHeader) continue;

    const precio = parsearNumero(String(row[grilla.colPrecio] ?? ''));

    for (let i = 0; i < grilla.colsEmo.length; i++) {
      const { idx, tipo } = grilla.colsEmo[i]!;
      const raw = String(row[idx] ?? '').trim();
      if (!esValorMarcaTextual(raw)) continue;
      // Si la celda EMO trae de nuevo un tipo EMO (sub-header repetido en la
      // fila de datos), la ignoramos: no es un valor de marca ni un nombre
      // de perfil condicional.
      if (detectarTipoEmoDesdeHeader(raw).tipo != null) continue;
      const fallbackPerfil = grilla.perfilesPorCol[i] || tipo;
      const nombrePerfil = nombrePerfilDesdeMarca(raw, fallbackPerfil);
      if (!nombrePerfil) continue;
      const perfil = crearPerfil(sheet, sheetIndex, tipo, nombrePerfil, cache);
      const vKey = perfil.key;
      if (!vistosPorKey.has(vKey)) vistosPorKey.set(vKey, new Set());
      agregarExamen(perfil, vistosPorKey.get(vKey)!, nombreEx, precio);
    }
  }

  const out: PerfilProtocoloPropuesto[] = [];
  for (const p of cache.values()) {
    if (p.examenes.length === 0) continue;
    p.total_precio_base = p.examenes.reduce((a, e) => a + (e.precio_base || 0), 0);
    p.total_precio_archivo = p.examenes.reduce((a, e) => a + (e.precio_archivo ?? 0), 0);
    if (p.total_precio_archivo === 0) p.total_precio_archivo = null;
    out.push(p);
  }
  return out;
}

/**
 * Sección al pie del sheet: fila con "precio" en alguna celda, luego filas
 * nombre + monto (sin columnas de perfil).
 */
export function extraerPerfilesSeccionListaPrecio(
  sheet: ExcelSheetLog,
  sheetIndex: number
): PerfilProtocoloPropuesto[] {
  const rows = sheet.rows ?? [];
  const cache = new Map<string, PerfilProtocoloPropuesto>();
  const vistosPorKey = new Map<string, Set<string>>();

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const textos = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (textos.length === 0) continue;

    // Evita confundir la tabla principal del protocolo (con columnas EMO) con
    // una sección de adicionales.
    const emoColsEnFila = row.filter((c) => detectarTipoEmoDesdeHeader(String(c ?? '')).tipo).length;
    if (emoColsEnFila >= 2 || textos.length > 4) continue;

    const idxPrecio = row.findIndex((c) => /precio/i.test(String(c ?? '')));
    if (idxPrecio < 0) continue;

    const titulo = textos.find((t) => !/precio/i.test(t)) ?? 'LISTA DE PRECIOS';
    if (titulo.length < 3 || !esTituloSeccionAdicionalValido(titulo)) continue;
    const tituloNorm = titulo
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    // Tablas protocolo con columnas EVALUACIÓN + DESCRIPCIÓN + EMO: no es lista-precio.
    if (
      tituloNorm === 'evaluacion' ||
      tituloNorm === 'descripcion' ||
      tituloNorm === 'descripcion general'
    ) {
      continue;
    }

    const nombrePerfil = titulo.replace(/:$/, '').trim();
    let vaciasSeguidas = 0;

    for (let rr = r + 1; rr < rows.length; rr++) {
      const dataRow = rows[rr] ?? [];
      if (!dataRow.some((c) => String(c ?? '').trim())) {
        vaciasSeguidas++;
        if (vaciasSeguidas >= 2) break;
        continue;
      }
      vaciasSeguidas = 0;

      let nombre = '';
      let precio: number | null = null;
      for (let c = 0; c < dataRow.length; c++) {
        const t = String(dataRow[c] ?? '').trim();
        if (!t) continue;
        const n = parsearNumero(t);
        if (n != null) {
          if (precio == null) precio = n;
          continue;
        }
        if (!esFilaTotalONota(t) && t.length > nombre.length) nombre = t;
      }
      if (!nombre || nombre.length < 4 || precio == null) continue;

      const perfil = crearPerfil(sheet, sheetIndex, null, nombrePerfil, cache);
      const vKey = perfil.key;
      if (!vistosPorKey.has(vKey)) vistosPorKey.set(vKey, new Set());
      agregarExamen(perfil, vistosPorKey.get(vKey)!, nombre, precio);
    }
  }

  return [...cache.values()].filter((p) => p.examenes.length > 0);
}

/* -------------------------------------------------------------------------- */
/* Matriz transpuesta con secciones EMO por filas                             */
/*                                                                            */
/* Layout: filas = perfiles, columnas = exámenes.                             */
/*                                                                            */
/*   Row 0   :  [labelPerfil] | Exam1 | Exam2 | … | ExamN | [Total?]          */
/*   Row 1   :  <sección EMO 1> (misma celda repetida a lo ancho)             */
/*   Row 2..k:  PerfilA | precio | precio | … | precio                        */
/*   ...                                                                      */
/*   Row s   :  <sección EMO 2>                                               */
/*   Row s+1 :  PerfilA | precio | precio | …                                 */
/*                                                                            */
/* Un examen se considera "incluido" para un perfil si su celda tiene un      */
/* número > 0. Celdas vacías = examen no incluido para ese perfil.            */
/* -------------------------------------------------------------------------- */

const RX_LABEL_COL_PERFIL =
  /\b(tipo\s+de\s+evaluaci|tipo\s+evaluaci|perfil(?:es)?|puesto|cargo|rol|categor[ií]a|servicio)\b/i;

function esColumnaTotalOMeta(header: string): boolean {
  const n = String(header ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (!n) return true;
  if (n.startsWith('total')) return true;
  if (n.startsWith('subtotal')) return true;
  if (n.startsWith('sub-total')) return true;
  if (n.startsWith('precio ') || n === 'precio') return true;
  if (n.includes('precio sin igv')) return true;
  if (n.includes('precio con igv')) return true;
  if (n.includes('precio incluido igv')) return true;
  if (n.includes('monto')) return true;
  if (n.startsWith('nota') || n.startsWith('observ')) return true;
  return false;
}

function esFilaLegendaONota(row: string[]): boolean {
  const textos = row.map((c) => String(c ?? '').trim()).filter(Boolean);
  if (textos.length === 0) return true;
  const primero = textos[0]!;
  // Notas al pie del tipo "(1) Anexo 16 …", "(2) Anexo 16 A …"
  if (/^\(\s*\d+\s*\)/.test(primero)) return true;
  // Leyenda "Eval. Obligatoria", "Eval. Condicional", etc.
  if (/^eval\.?\b/i.test(primero) && textos.length <= 3) return true;
  return false;
}

/**
 * Detecta si una fila es un "encabezado de sección". Dos casos:
 *   - Celda mergeada explícita: mismo texto repetido en ≥ 3 celdas del rango.
 *   - "Sparse header": una sola celda (por lo general en la primera columna)
 *     con contenido y el resto vacías, típico cuando Excel guarda la fila con
 *     un merge que sólo persiste el valor en la primera celda al leerla desde
 *     `exceljs`.
 * Devuelve el texto de la sección o null si no lo es.
 */
function textoDeSeccionEnFila(row: string[], colInicio: number, colFin: number): string | null {
  const textos: string[] = [];
  for (let c = colInicio; c <= colFin; c++) {
    const t = String(row[c] ?? '').trim();
    if (t) textos.push(t);
  }
  if (textos.length === 0) return null;
  const primero = textos[0]!;
  if (textos.length >= 3) {
    const norm = (s: string) =>
      s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const nPrimero = norm(primero);
    const iguales = textos.filter((t) => norm(t) === nPrimero).length;
    if (iguales >= 3) return primero;
  }
  // Sparse: solo hay 1 o 2 celdas ocupadas y el primer valor es reconocible
  // como tipo EMO (evita confundirlo con una fila de datos legítima).
  if (textos.length <= 2 && detectarTipoEmoDesdeHeader(primero).tipo) {
    return primero;
  }
  return null;
}

/**
 * Extrae perfiles cuando la tabla es "transpuesta": filas = perfiles, columnas
 * = exámenes, celdas = precios. Las secciones EMO (Pre Ocupacional, Periódica,
 * Retiro, Visita) se detectan por filas separadoras con texto mergeado.
 *
 * Sin listas hardcodeadas: sólo usa señales estructurales:
 *   - header de columna A contiene "Perfil", "Tipo de Evaluación", "Cargo"…
 *   - filas de sección con el mismo texto repetido
 *   - resto de celdas numéricas → precio de examen
 */
export function extraerPerfilesMatrizTranspuestaSeccionesEmo(
  sheet: ExcelSheetLog,
  sheetIndex: number
): PerfilProtocoloPropuesto[] {
  const rows = sheet.rows ?? [];
  if (rows.length < 4) return [];

  // Detectar la fila de headers y columnas útiles. Habitualmente es R0.
  // Se acepta buscar en las primeras 3 filas por si hay un título superior.
  let headerRowIdx = -1;
  let colPerfil = -1;
  for (let r = 0; r < Math.min(3, rows.length); r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < Math.min(row.length, 5); c++) {
      const t = String(row[c] ?? '').trim();
      if (t && RX_LABEL_COL_PERFIL.test(t)) {
        headerRowIdx = r;
        colPerfil = c;
        break;
      }
    }
    if (headerRowIdx >= 0) break;
  }
  if (headerRowIdx < 0 || colPerfil < 0) return [];

  const headerRow = rows[headerRowIdx]!;
  // Última columna con header no vacío (para poder cortar bien la tabla).
  let colFin = colPerfil;
  for (let c = colPerfil + 1; c < headerRow.length; c++) {
    if (String(headerRow[c] ?? '').trim()) colFin = c;
  }
  if (colFin <= colPerfil) return [];

  // Columnas-examen: todas las columnas después de `colPerfil` con nombre que
  // no sea un "total"/"precio".
  const examenesPorCol: Array<{ idx: number; nombre: string }> = [];
  for (let c = colPerfil + 1; c <= colFin; c++) {
    const nombre = String(headerRow[c] ?? '').trim();
    if (!nombre) continue;
    if (esColumnaTotalOMeta(nombre)) continue;
    if (detectarTipoEmoDesdeHeader(nombre).tipo) continue;
    examenesPorCol.push({ idx: c, nombre });
  }
  if (examenesPorCol.length < 3) return [];

  // Necesitamos al menos una sección EMO detectable en las filas.
  let seccionesEncontradas = 0;
  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const seccion = textoDeSeccionEnFila(rows[r] ?? [], colPerfil, colFin);
    if (seccion && detectarTipoEmoDesdeHeader(seccion).tipo) seccionesEncontradas++;
  }
  if (seccionesEncontradas < 1) return [];

  const cache = new Map<string, PerfilProtocoloPropuesto>();
  const vistosPorKey = new Map<string, Set<string>>();
  let tipoActual: TipoEmo | null = null;

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (!row.some((c) => String(c ?? '').trim())) continue;

    // Sección EMO (fila mergeada)
    const seccion = textoDeSeccionEnFila(row, colPerfil, colFin);
    if (seccion) {
      const det = detectarTipoEmoDesdeHeader(seccion);
      if (det.tipo) {
        tipoActual = det.tipo;
        continue;
      }
      // Sección sin tipo EMO reconocible: la ignoramos (probable leyenda).
      continue;
    }

    if (esFilaLegendaONota(row)) continue;

    const nombrePerfil = String(row[colPerfil] ?? '').trim();
    if (!nombrePerfil || nombrePerfil.length < 3) continue;
    if (esFilaTotalONota(nombrePerfil)) continue;
    // Evita filas que sean sólo un número o un símbolo.
    if (/^[\d\W]+$/.test(nombrePerfil)) continue;

    // Si la fila no tiene ninguna celda numérica en columnas-examen, no es
    // una fila de datos (probable nota / bloque de comentario).
    let numericasCount = 0;
    for (const { idx } of examenesPorCol) {
      if (parsearNumero(String(row[idx] ?? '')) != null) numericasCount++;
    }
    if (numericasCount === 0) continue;

    const perfil = crearPerfil(sheet, sheetIndex, tipoActual, nombrePerfil, cache);
    const vKey = perfil.key;
    if (!vistosPorKey.has(vKey)) vistosPorKey.set(vKey, new Set());
    const vistos = vistosPorKey.get(vKey)!;

    for (const { idx, nombre } of examenesPorCol) {
      const raw = String(row[idx] ?? '').trim();
      if (!raw) continue;
      const precio = parsearNumero(raw);
      // Sólo cuenta como examen incluido si hay valor (precio ó marca).
      if (precio == null && !esValorMarcaTextual(raw)) continue;
      agregarExamen(perfil, vistos, nombre, precio);
    }
  }

  const out: PerfilProtocoloPropuesto[] = [];
  for (const p of cache.values()) {
    if (p.examenes.length === 0) continue;
    p.total_precio_base = p.examenes.reduce((a, e) => a + (e.precio_base || 0), 0);
    p.total_precio_archivo = p.examenes.reduce((a, e) => a + (e.precio_archivo ?? 0), 0);
    if (p.total_precio_archivo === 0) p.total_precio_archivo = null;
    out.push(p);
  }
  return out;
}

/** Filas del rowBlocks con precio en archivo pero sin marca en columnas perfil. */
export function extraerExamenesPrecioSinMarcaRowBlocks(
  sheet: ExcelSheetLog,
  sheetIndex: number,
  perfilesMap: Map<string, PerfilProtocoloPropuesto>,
  textosPorPerfil: Map<string, Set<string>>
): void {
  for (const block of sheet.rowBlocks ?? []) {
    const nombreBloque =
      block.block && block.block !== 'SIN BLOQUE' ? block.block : 'EXÁMENES ADICIONALES';

    for (const row of block.rows) {
      if (row.activos?.length) continue;
      if (row.precioArchivo == null || row.precioArchivo <= 0) continue;

      const partEval = (row.evaluacion ?? '').trim();
      const partDesc = (row.descripcion ?? '').trim();
      let nombre = partDesc.length >= 4 ? partDesc : partEval;
      if (partEval && partDesc && partEval !== partDesc) {
        nombre = `${partEval} — ${partDesc}`;
      }
      if (!nombre || esFilaTotalONota(nombre)) continue;

      const key = `${sheet.sheetName}|OTRO|${normalizarKeyPerfil(nombreBloque)}`;
      let perfil = perfilesMap.get(key);
      if (!perfil) {
        perfil = {
          key,
          sheet_name: sheet.sheetName,
          sheet_index: sheetIndex,
          tipo_emo: null,
          tipo_emo_label: 'ADICIONAL',
          nombre: nombreBloque,
          examenes: [],
          examenes_sin_match: 0,
          total_precio_base: 0,
          total_precio_archivo: null,
        };
        perfilesMap.set(key, perfil);
        textosPorPerfil.set(key, new Set());
      }

      const vistos = textosPorPerfil.get(key)!;
      const kEx = normalizarKeyPerfil(nombre);
      if (vistos.has(kEx)) continue;
      vistos.add(kEx);
      perfil.examenes.push({
        texto_origen: nombre,
        examen_id: null,
        nombre,
        evaluacion_origen: partEval || undefined,
        especificacion_origen: partDesc || undefined,
        precio_base: row.precioArchivo,
        precio_propuesto: row.precioArchivo,
        precio_archivo: row.precioArchivo,
      });
    }
  }
}

/**
 * Fusiona perfiles extraídos por parsers suplementarios en el mapa principal.
 */
export function fusionarPerfilesSuplementarios(
  perfilesMap: Map<string, PerfilProtocoloPropuesto>,
  textosPorPerfil: Map<string, Set<string>>,
  keysEstructurados: Set<string>,
  extras: PerfilProtocoloPropuesto[]
): void {
  for (const p of extras) {
    if (p.examenes.length === 0) continue;
    const dest = perfilesMap.get(p.key);
    if (!dest) {
      perfilesMap.set(p.key, p);
      textosPorPerfil.set(
        p.key,
        new Set(p.examenes.map((e) => normalizarKeyPerfil(e.nombre)))
      );
      keysEstructurados.add(p.key);
      continue;
    }
    const vistos = textosPorPerfil.get(dest.key) ?? new Set<string>();
    for (const ex of p.examenes) {
      const k = normalizarKeyPerfil(ex.nombre);
      if (vistos.has(k)) continue;
      vistos.add(k);
      dest.examenes.push(ex);
    }
    textosPorPerfil.set(dest.key, vistos);
    keysEstructurados.add(dest.key);
  }
}

/* -------------------------------------------------------------------------- */
/* Matriz: fila 0 = secciones EMO, fila 1 = perfiles por columna, datos = X   */
/* -------------------------------------------------------------------------- */

type ColumnaMatrizEmoPerfil = {
  idx: number;
  tipo: TipoEmo | null;
  label: string;
  nombrePerfil: string;
};

function detectarColumnasMatrizEmoPerfil(rows: string[][]): ColumnaMatrizEmoPerfil[] {
  if (rows.length < 3) return [];
  const r0 = rows[0] ?? [];
  const r1 = rows[1] ?? [];
  const out: ColumnaMatrizEmoPerfil[] = [];
  let emoSecActual = '';

  for (let c = 1; c < Math.max(r0.length, r1.length); c++) {
    const emoSecRaw = String(r0[c] ?? '').trim();
    if (emoSecRaw) emoSecActual = emoSecRaw;
    const emoSec = emoSecActual;
    const perfil = String(r1[c] ?? '').trim();
    if (!perfil || perfil.length < 3) continue;
    if (esMarcaActiva(perfil)) continue;
    const det = detectarTipoEmoDesdeHeader(emoSec);
    if (!det.tipo && !/\bexamenes?\b/i.test(emoSec)) continue;
    out.push({
      idx: c,
      tipo: det.tipo,
      label: det.label || emoSec,
      nombrePerfil: perfil,
    });
  }
  return out;
}

export function esFormatoMatrizEmoPerfilColumnas(rows: string[][]): boolean {
  const cols = detectarColumnasMatrizEmoPerfil(rows);
  if (cols.length < 2) return false;

  const r0 = rows[0] ?? [];
  const col0 = String(r0[0] ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  // Grilla estándar (DESCRIPCIÓN | PREOC | PERI | RETIRO): no es matriz EMO×perfil.
  if (/^descrip/i.test(col0)) return false;

  // Secciones tipo "EXAMENES PREOCUPACIONALES" / "EXAMENES ANUALES" en fila superior.
  let emoSecActual = '';
  let seccionesConExamenes = 0;
  for (let c = 1; c < r0.length; c++) {
    const t = String(r0[c] ?? '').trim();
    if (t) emoSecActual = t;
    if (/\bexamenes?\b/i.test(emoSecActual)) seccionesConExamenes++;
  }
  if (seccionesConExamenes < 1) return false;

  // Perfiles distintos por columna (p. ej. ADMINISTRATIVO vs OPERATIVO).
  const uniqPerfiles = new Set(cols.map((c) => normalizarKeyPerfil(c.nombrePerfil)));
  if (uniqPerfiles.size < 2) return false;

  let filasConMarcas = 0;
  let filasNumeradasOLargas = 0;
  for (let r = 2; r < Math.min(rows.length, 12); r++) {
    const row = rows[r] ?? [];
    const exam = String(row[0] ?? '').trim();
    if (!exam || exam.length < 4 || /^\*/.test(exam)) continue;
    if (/^\d+(?:\.\d+)*\s+\S/.test(exam) || exam.length >= 55) filasNumeradasOLargas++;
    let marcas = 0;
    for (const { idx } of cols) {
      const raw = String(row[idx] ?? '').trim();
      if (esValorMarcaTextual(raw)) marcas++;
    }
    if (marcas >= 1) filasConMarcas++;
  }
  return filasConMarcas >= 2 && filasNumeradasOLargas >= 1;
}

/**
 * Tabla con fila superior de tipos EMO (PREOCUPACIONALES, ANUALES, RETIRO),
 * fila inferior con nombre de perfil por columna, y filas de datos con X/texto.
 */
export function extraerPerfilesMatrizEmoPerfilColumnas(
  sheet: ExcelSheetLog,
  sheetIndex: number
): PerfilProtocoloPropuesto[] {
  const rows = sheet.rows ?? [];
  const cols = detectarColumnasMatrizEmoPerfil(rows);
  if (cols.length < 2) return [];

  const cache = new Map<string, PerfilProtocoloPropuesto>();
  const vistosPorKey = new Map<string, Set<string>>();

  for (let r = 2; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const examRaw = String(row[0] ?? '').trim();
    if (!examRaw || examRaw.length < 4) continue;
    if (/^\*/.test(examRaw)) continue;
    if (esFilaTotalONota(examRaw)) continue;

    // Nombre del examen: quitar prefijo numérico "1.1 …"
    const nombreEx = examRaw.replace(/^\d+(?:\.\d+)*\s+/, '').trim();
    if (nombreEx.length < 4) continue;

    for (const { idx, tipo, label, nombrePerfil } of cols) {
      const raw = String(row[idx] ?? '').trim();
      if (!esValorMarcaTextual(raw)) continue;
      const perfil = crearPerfil(sheet, sheetIndex, tipo, nombrePerfil, cache);
      perfil.tipo_emo_label = label || perfil.tipo_emo_label;
      const vKey = perfil.key;
      if (!vistosPorKey.has(vKey)) vistosPorKey.set(vKey, new Set());
      agregarExamen(perfil, vistosPorKey.get(vKey)!, nombreEx, null, examRaw);
    }
  }

  const out: PerfilProtocoloPropuesto[] = [];
  for (const p of cache.values()) {
    if (p.examenes.length === 0) continue;
    p.total_precio_base = p.examenes.reduce((a, e) => a + (e.precio_base || 0), 0);
    p.total_precio_archivo = p.examenes.reduce((a, e) => a + (e.precio_archivo ?? 0), 0);
    if (p.total_precio_archivo === 0) p.total_precio_archivo = null;
    out.push(p);
  }
  return out;
}
