/**
 * Fallbacks para formatos de propuestas EMO poco estandarizados que el
 * extractor "principal" (extraerPerfilesProtocoloCotizacion) no cubre bien:
 *
 *  1) **HUDBAY multihoja**: cada hoja es un perfil (Básico, Equipo Liviano,
 *     Equipo Pesado, Altura >1.8m, Metales Pesados, ...). Los headers vienen
 *     en 3 filas apiladas: perfil / sexo (Mujeres/Varones) / (EMPO|EMOA|EMOR
 *     alternando con "costo"). Cada columna par contiene la MARCA X/X* y
 *     la columna impar siguiente contiene el PRECIO.
 *
 *  2) **BEAR CREEK transpuesto**: la primera columna lista los perfiles
 *     (Perfil Administrativo, Perfil Operativo, Manipulador de alimentos,
 *     Personal de Salud, Visitas) y las columnas siguientes son EXÁMENES
 *     con el precio directamente en cada celda. Además hay filas separadoras
 *     ("Evaluación Pre Ocupacional" / "Evaluación Periódica" /
 *     "Evaluación de Retiro") que delimitan el tipo EMO de las siguientes
 *     filas.
 *
 *  3) **MINSUR / MARCOBRE**: el pipeline principal detecta el bloque pero
 *     confunde el nombre del perfil ("INGRESO / ANUAL" en vez del real).
 *     Este módulo expone un helper para "rebautizar" perfiles cuando el
 *     nombre resultante es sólo un tipo EMO — buscamos la fila con
 *     "PERFIL <algo>" unas filas arriba.
 */

import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
import type { TipoEmo } from '@/lib/items';
import {
  detectarTipoEmoDesdeHeader,
  esMarcaActiva,
} from '@/lib/protocoloSeccionesNumeradas';
import type { PerfilProtocoloExamen, PerfilProtocoloPropuesto } from '@/lib/extraerPerfilesProtocoloCotizacion';

function normalizarKeyPerfil(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parsearNumero(raw: string): number | null {
  const t = (raw || '').trim();
  if (!t) return null;
  const cleaned = t
    .replace(/[^\d.,-]/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(/,(\d{1,2})$/, '.$1')
    .replace(/,/g, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Como `parsearNumero`, pero exige que la celda sea "esencialmente
 * numérica": solo tolera prefijos monetarios (S/, USD, US$) y
 * dígitos/separadores. Rechaza celdas con texto (p. ej. "SOLO SÍ SCORE
 * DE FRAMINGHAN ES > 10" no debe extraerse como 10).
 */
function parsearNumeroEstricto(raw: string): number | null {
  const t = (raw || '').trim();
  if (!t) return null;
  // Permitimos S/, US$, USD, %, y hasta 3 letras al inicio.
  const sinPrefijo = t
    .replace(/^\s*(s\/\.?|usd|us\$|\$)\s*/i, '')
    .replace(/\s*(soles|dolares|d[oó]lares)\s*$/i, '')
    .trim();
  // La cadena restante NO debe contener letras.
  if (/[a-zA-ZñÑáéíóúÁÉÍÓÚ]/.test(sinPrefijo)) return null;
  return parsearNumero(sinPrefijo);
}

function contieneMarca(raw: string): boolean {
  const v = String(raw || '').trim();
  if (!v) return false;
  if (esMarcaActiva(v)) return true;
  // HUDBAY usa marcas con asterisco (X*), y también EAR/MEF como marcadores
  // "condicionales" que aún cuentan como examen aplicable.
  const norm = v.toLowerCase().replace(/\s+/g, '');
  if (norm === 'x*' || norm === 'x**' || norm === 'ear' || norm === 'mef' || norm === '✔*') {
    return true;
  }
  return false;
}

/* ========================================================================== */
/* Formato HUDBAY multihoja                                                    */
/* ========================================================================== */

/**
 * Retorna `true` si al menos una hoja del workbook tiene el layout HUDBAY:
 * en las primeras filas hay una fila con la secuencia (EMPO|EMOA|EMOR|costo)
 * alternando en columnas contiguas.
 */
export function esFormatoHudbayMultihoja(sheets: ExcelSheetLog[]): boolean {
  for (const s of sheets) {
    if (detectarFilaHeaderTiposHudbay(s.rows) != null) return true;
  }
  return false;
}

/**
 * Busca la fila (0-based) que contiene los headers finales
 * `EMPO / costo / EMOA / costo / EMOR / costo` (aunque solo estén algunos).
 * Retorna el índice de la fila o `null` si no encaja el patrón.
 */
function detectarFilaHeaderTiposHudbay(rows: string[][]): number | null {
  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const row = rows[i] ?? [];
    let empo = 0;
    let emoa = 0;
    let emor = 0;
    let costo = 0;
    for (const cell of row) {
      const v = String(cell || '').trim().toLowerCase();
      if (v === 'empo') empo += 1;
      else if (v === 'emoa') emoa += 1;
      else if (v === 'emor') emor += 1;
      else if (v === 'costo' || v === 'costos' || v === 'precio' || v === 'precios') costo += 1;
    }
    // Al menos un tipo EMO + al menos un "costo".
    if (empo + emoa + emor >= 1 && costo >= 1) return i;
  }
  return null;
}

type ColumnaHudbay = {
  colMarca: number;
  colCosto: number;
  sexo: 'Mujeres' | 'Varones' | '';
  tipo: TipoEmo | null;
  tipoLabel: string;
};

/**
 * Interpreta las 1-3 filas de header apiladas y devuelve la lista de
 * columnas de marca (con su columna de costo asociada, sexo y tipo EMO).
 */
function columnasHudbayDesdeRows(rows: string[][], rowHeaderTipos: number): ColumnaHudbay[] {
  const rowTipos = rows[rowHeaderTipos] ?? [];
  const rowSexo = rowHeaderTipos > 0 ? rows[rowHeaderTipos - 1] ?? [] : [];
  const cols: ColumnaHudbay[] = [];
  for (let c = 0; c < rowTipos.length; c++) {
    const tv = String(rowTipos[c] ?? '').trim().toLowerCase();
    if (tv !== 'empo' && tv !== 'emoa' && tv !== 'emor') continue;
    const tipo: TipoEmo | null =
      tv === 'empo' ? 'PREOC' : tv === 'emoa' ? 'ANUAL' : tv === 'emor' ? 'RETIRO' : null;
    if (!tipo) continue;
    const tipoLabel =
      tipo === 'PREOC' ? 'Pre-Ocupacional (EMPO)' :
      tipo === 'ANUAL' ? 'Periódico / Anual (EMOA)' :
      'Retiro (EMOR)';
    // La columna de costo suele ser la siguiente ("costo"); si no, se busca
    // la primera columna a la derecha cuyo header sea "costo".
    let colCosto = -1;
    for (let cc = c + 1; cc < Math.min(rowTipos.length, c + 4); cc++) {
      const v = String(rowTipos[cc] ?? '').trim().toLowerCase();
      if (v === 'costo' || v === 'costos' || v === 'precio' || v === 'precios') {
        colCosto = cc;
        break;
      }
      if (v === 'empo' || v === 'emoa' || v === 'emor') break;
    }
    // Sexo del header de la fila anterior (o de dos filas arriba si aplica).
    let sexo: 'Mujeres' | 'Varones' | '' = '';
    const sexoRaw = String(rowSexo[c] ?? '').trim().toLowerCase();
    if (sexoRaw.includes('mujer')) sexo = 'Mujeres';
    else if (sexoRaw.includes('varon') || sexoRaw.includes('hombre')) sexo = 'Varones';
    cols.push({ colMarca: c, colCosto, sexo, tipo, tipoLabel });
  }
  return cols;
}

/**
 * Nombre del perfil para el patrón HUDBAY: nombre de la hoja "normalizado".
 * Ej. "Básico" → "PERFIL BÁSICO", "Manipulador Alimentos" →
 * "PERFIL MANIPULADOR DE ALIMENTOS", "Altura >1.8m" → "PERFIL ALTURA >1.8M".
 */
function nombrePerfilDesdeHojaHudbay(sheetName: string): string {
  const s = sheetName.trim();
  if (!s) return 'PERFIL';
  if (/^perfil\b/i.test(s)) return s.toUpperCase();
  return `PERFIL ${s.toUpperCase()}`;
}

/**
 * Nombre del examen a partir de las primeras columnas de la fila. Ignora
 * la columna 0 si es un número/enumeración (1, 2, 3, 11, 13, ...) y toma
 * la col 1 (o combinación 0+1) como descripción.
 */
function nombreExamenHudbay(row: string[]): string {
  const c0 = String(row[0] ?? '').trim();
  const c1 = String(row[1] ?? '').trim();
  // Si col 0 es número puro, usar col 1.
  if (/^\d{1,3}(\.\d+)?$/.test(c0) || !c0) return c1;
  // Si col 1 es más larga y descriptiva, preferirla.
  if (c1.length >= c0.length) return c1;
  return c0;
}

/**
 * Extrae perfiles del formato HUDBAY. Procesa TODAS las hojas del workbook
 * cuando al menos una hoja tiene la fila-header (EMPO/EMOA/EMOR + costo);
 * las hojas adicionales heredan el layout de columnas de la hoja principal
 * (típicamente "Básico") — en esas hojas no se repite el header EMPO/…/costo
 * pero sí se conserva el orden de columnas marca/costo.
 */
export function extraerPerfilesHudbay(sheets: ExcelSheetLog[]): PerfilProtocoloPropuesto[] {
  const perfilesMap = new Map<string, PerfilProtocoloPropuesto>();
  const textosPorPerfil = new Map<string, Set<string>>();

  // Primera pasada: encontrar el "layout base" (columnas marca/costo/tipo/sexo)
  // usando la primera hoja que tenga el header explícito. Ese layout se
  // reutilizará para las hojas hermanas que no lo repiten.
  let layoutBase: ColumnaHudbay[] | null = null;
  for (const s of sheets) {
    const rows = s.rows ?? [];
    const rt = detectarFilaHeaderTiposHudbay(rows);
    if (rt != null) {
      const cols = columnasHudbayDesdeRows(rows, rt);
      if (cols.length > 0) { layoutBase = cols; break; }
    }
  }
  if (!layoutBase) return [];

  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const sheet = sheets[sheetIndex]!;
    const rows = sheet.rows ?? [];
    let rowTipos = detectarFilaHeaderTiposHudbay(rows);
    let cols: ColumnaHudbay[];
    if (rowTipos != null) {
      cols = columnasHudbayDesdeRows(rows, rowTipos);
    } else {
      // Layout heredado: usa el base. Los datos empiezan en la primera fila
      // que tenga al menos una MARCA activa o un PRECIO > 0 en las columnas
      // del layout base (patrón "Caliente sin soldadura" / "Brigada": el
      // examen solo tiene precio, sin marca X porque el "perfil" se
      // interpreta como "todo lo del básico" y solo cambia el costo).
      let filaPrimeraData = -1;
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] ?? [];
        const hayMarcaEnColBase = layoutBase.some((cb) => contieneMarca(String(row[cb.colMarca] ?? '')));
        const hayPrecioEnColBase = layoutBase.some((cb) => {
          if (cb.colCosto < 0) return false;
          const n = parsearNumero(String(row[cb.colCosto] ?? ''));
          return n != null && n > 0;
        });
        if (hayMarcaEnColBase || hayPrecioEnColBase) { filaPrimeraData = r; break; }
      }
      if (filaPrimeraData < 0) continue;
      // El bucle de datos comienza en `rowTipos + 1`, por eso se ajusta a
      // filaPrimeraData - 1 (puede ser -1 cuando la primera fila del array
      // `rows` ya son datos, tras el `processLoadedExcelWorkbook` que se
      // "comió" el header decorativo).
      rowTipos = filaPrimeraData - 1;
      cols = layoutBase.map((c) => ({ ...c }));
    }
    if (cols.length === 0) continue;

    const nombreBase = nombrePerfilDesdeHojaHudbay(sheet.sheetName);

    // Uno o dos perfiles por tipo EMO. Si el archivo tiene columnas para
    // Mujeres y Varones, se genera un perfil por sexo. Si no, uno solo.
    const sexosPresentes = new Set(cols.map((c) => c.sexo).filter(Boolean));
    const usarPorSexo = sexosPresentes.size >= 2;

    for (const col of cols) {
      const nombrePerfil = usarPorSexo && col.sexo ? `${nombreBase} (${col.sexo})` : nombreBase;
      const key = `${sheet.sheetName}|${col.tipo}|${normalizarKeyPerfil(nombrePerfil)}`;
      if (!perfilesMap.has(key)) {
        perfilesMap.set(key, {
          key,
          sheet_name: sheet.sheetName,
          sheet_index: sheetIndex,
          tipo_emo: col.tipo,
          tipo_emo_label: col.tipoLabel,
          nombre: nombrePerfil,
          notas: usarPorSexo ? null : (sexosPresentes.size === 1 ? `Sexo: ${[...sexosPresentes][0]}` : null),
          examenes: [],
          examenes_sin_match: 0,
          total_precio_base: 0,
          total_precio_archivo: null,
        });
        textosPorPerfil.set(key, new Set());
      }
    }

    // Filas de datos: desde la fila siguiente al header.
    for (let r = rowTipos + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      if (!row.some((c) => String(c ?? '').trim().length > 0)) continue;
      const nombreEx = nombreExamenHudbay(row);
      if (!nombreEx || nombreEx.length < 3) continue;
      // Ignora filas "PRECIO SIN IGV" y notas.
      const nombreExN = nombreEx.toLowerCase();
      if (nombreExN.includes('precio sin igv')) continue;
      if (nombreExN.includes('precio inc igv')) continue;
      if (nombreExN.startsWith('* ')) continue;
      if (nombreExN.startsWith('evaluaciones que ')) continue;
      // Si es el título de sub-bloque ("Evaluaciones de Perfil Básico +
      // Equipo Pesado") lo ignoramos como examen.
      if (/^evaluaciones de perfil /i.test(nombreEx)) continue;
      // Tampoco los que son puramente numéricos.
      if (/^\d+(\.\d+)?$/.test(nombreEx.trim())) continue;

      for (const col of cols) {
        const marcaRaw = String(row[col.colMarca] ?? '').trim();
        const precio =
          col.colCosto >= 0 ? parsearNumero(String(row[col.colCosto] ?? '')) : null;
        // El examen aplica al perfil si:
        //  - la celda de marca tiene X/X*/EAR/MEF, o
        //  - la celda de marca está vacía pero el precio en la columna de costo es > 0
        //    (patrón HUDBAY 'Caliente sin soldadura' / 'Brigada' donde solo se indica el
        //    costo sin marcar X, y también HUDBAY hojas específicas donde la fila del
        //    examen solo trae precio para los perfiles a los que aplica).
        const marcaValida = marcaRaw && contieneMarca(marcaRaw);
        const soloPrecio = !marcaValida && precio != null && precio > 0;
        if (!marcaValida && !soloPrecio) continue;
        const nombrePerfil = usarPorSexo && col.sexo ? `${nombreBase} (${col.sexo})` : nombreBase;
        const key = `${sheet.sheetName}|${col.tipo}|${normalizarKeyPerfil(nombrePerfil)}`;
        const perfil = perfilesMap.get(key);
        if (!perfil) continue;
        const vistos = textosPorPerfil.get(key)!;
        const keyEx = normalizarKeyPerfil(nombreEx);
        if (vistos.has(keyEx)) continue;
        vistos.add(keyEx);
        const item: PerfilProtocoloExamen = {
          texto_origen: nombreEx,
          examen_id: null,
          nombre: nombreEx,
          precio_base: precio != null && precio > 0 ? precio : 0,
          precio_propuesto: precio != null && precio > 0 ? precio : 0,
          precio_archivo: precio != null && precio > 0 ? precio : null,
        };
        perfil.examenes.push(item);
      }
    }
  }

  // Segunda pasada: hojas sin header EMPO/EMOA/EMOR pero que sí son de HUDBAY.
  //  - "Examen de visita" / "Examen de control" / "Brigada" / "Caliente sin
  //    soldadura": layout plano con columnas "Costo" repetidas.
  //  - "General": layout con muchos perfiles apilados en columnas × EMPO/EMOA/EMOR.
  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const sheet = sheets[sheetIndex]!;
    const rows = sheet.rows ?? [];
    if (rows.length < 3) continue;

    // Saltar hojas que ya se procesaron en la primera pasada (tienen perfil
    // con exámenes registrados desde esta hoja).
    let yaProcesada = false;
    for (const p of perfilesMap.values()) {
      if (p.sheet_name === sheet.sheetName && p.examenes.length > 0) {
        yaProcesada = true;
        break;
      }
    }
    if (yaProcesada) continue;

    // Intentar layout "General" (multi-perfil × EMPO/EMOA/EMOR en headers apilados)
    const generalPerfiles = extraerPerfilesHudbayGeneral(sheet, sheetIndex);
    if (generalPerfiles.length > 0) {
      for (const p of generalPerfiles) {
        if (!perfilesMap.has(p.key)) perfilesMap.set(p.key, p);
      }
      continue;
    }

    // Intentar layout plano "Costo|Costo|...|Costo" (hojas de visita/control/brigada).
    const planos = extraerPerfilesHudbayPlanoPorCostos(sheet, sheetIndex);
    if (planos.length > 0) {
      for (const p of planos) {
        if (!perfilesMap.has(p.key)) perfilesMap.set(p.key, p);
      }
    }
  }

  return [...perfilesMap.values()];
}

/**
 * Extractor para hojas HUDBAY sin header EMPO/EMOA/EMOR pero con una o más
 * columnas de "Costo" repetidas (patrón "Examen de visita", "Examen de
 * control", "Brigada", "Caliente sin soldadura"). Crea UN solo perfil por
 * hoja con el nombre de la hoja como nombre del perfil; el precio se toma
 * de la primera columna de costo no vacía.
 */
function extraerPerfilesHudbayPlanoPorCostos(
  sheet: ExcelSheetLog,
  sheetIndex: number
): PerfilProtocoloPropuesto[] {
  const rows = sheet.rows ?? [];
  if (rows.length < 3) return [];
  // Buscar la primera fila con al menos 2 celdas cuyo texto sea "costo" /
  // "precio" (case-insensitive). Esa es la fila header.
  let filaHeader = -1;
  const colsCostoSet = new Set<number>();
  for (let r = 0; r < Math.min(rows.length, 12); r++) {
    const row = rows[r] ?? [];
    let n = 0;
    for (let c = 0; c < row.length; c++) {
      const v = String(row[c] ?? '').trim().toLowerCase();
      if (v === 'costo' || v === 'costos' || v === 'precio' || v === 'precios') {
        n += 1;
      }
    }
    if (n >= 2) {
      filaHeader = r;
      for (let c = 0; c < row.length; c++) {
        const v = String(row[c] ?? '').trim().toLowerCase();
        if (v === 'costo' || v === 'costos' || v === 'precio' || v === 'precios') {
          colsCostoSet.add(c);
        }
      }
      break;
    }
  }
  if (filaHeader < 0 || colsCostoSet.size === 0) return [];
  const colsCosto = [...colsCostoSet].sort((a, b) => a - b);

  const nombreBase = nombrePerfilDesdeHojaHudbay(sheet.sheetName);
  const key = `${sheet.sheetName}|OTRO|${normalizarKeyPerfil(nombreBase)}`;
  const perfil: PerfilProtocoloPropuesto = {
    key,
    sheet_name: sheet.sheetName,
    sheet_index: sheetIndex,
    tipo_emo: null,
    tipo_emo_label: 'OTRO',
    nombre: nombreBase,
    examenes: [],
    examenes_sin_match: 0,
    total_precio_base: 0,
    total_precio_archivo: null,
  };

  const vistos = new Set<string>();
  for (let r = filaHeader + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (!row.some((c) => String(c ?? '').trim().length > 0)) continue;
    const nombreEx = nombreExamenHudbay(row);
    if (!nombreEx || nombreEx.length < 3) continue;
    const nN = nombreEx.toLowerCase();
    if (nN.startsWith('* ') || nN.startsWith('evaluaciones que ')) continue;
    if (/^\d+(\.\d+)?$/.test(nombreEx.trim())) continue;
    if (/^ex[aá]menes que /i.test(nombreEx)) continue;
    // Buscar precio en cualquiera de las columnas de costo (primera que dé >0).
    let precio: number | null = null;
    for (const c of colsCosto) {
      const p = parsearNumero(String(row[c] ?? ''));
      if (p != null && p > 0) { precio = p; break; }
    }
    if (precio == null) continue;
    const kEx = normalizarKeyPerfil(nombreEx);
    if (vistos.has(kEx)) continue;
    vistos.add(kEx);
    perfil.examenes.push({
      texto_origen: nombreEx,
      examen_id: null,
      nombre: nombreEx,
      precio_base: precio,
      precio_propuesto: precio,
      precio_archivo: precio,
    });
  }

  if (perfil.examenes.length === 0) return [];
  return [perfil];
}

/**
 * Extractor para la hoja HUDBAY "General": cuadro-resumen con muchos perfiles
 * apilados en columnas (BÁSICO / Op. Eq. LIVIANO / Op. Eq. PESADO / etc.) ×
 * (Mujeres/Varones) × (EMPO/EMOA/EMOR). Cada columna con marca X → 1 perfil.
 * Sin precios (esos viven en las hojas específicas), pero sí con la lista
 * completa de exámenes marcados.
 */
function extraerPerfilesHudbayGeneral(
  sheet: ExcelSheetLog,
  sheetIndex: number
): PerfilProtocoloPropuesto[] {
  const rows = sheet.rows ?? [];
  if (rows.length < 6) return [];

  // Buscar la fila con EMPO/EMOA/EMOR (sin necesidad de "costo"). Debe tener
  // varios EMPO/EMOA/EMOR juntos (típicamente ≥ 6).
  let filaTipos = -1;
  for (let r = 0; r < Math.min(rows.length, 12); r++) {
    const row = rows[r] ?? [];
    let n = 0;
    for (const c of row) {
      const v = String(c || '').trim().toLowerCase();
      if (v === 'empo' || v === 'emoa' || v === 'emor') n += 1;
    }
    if (n >= 6) { filaTipos = r; break; }
  }
  if (filaTipos < 0) return [];

  // Filas de contexto: 2 arriba (perfil / sexo) opcionales.
  const rowTipos = rows[filaTipos] ?? [];
  const rowSexo = filaTipos > 0 ? rows[filaTipos - 1] ?? [] : [];
  const rowPerfil = filaTipos > 1 ? rows[filaTipos - 2] ?? [] : [];

  type ColG = { col: number; tipo: TipoEmo; tipoLabel: string; sexo: string; perfil: string };
  const colsG: ColG[] = [];
  for (let c = 0; c < rowTipos.length; c++) {
    const tv = String(rowTipos[c] ?? '').trim().toLowerCase();
    if (tv !== 'empo' && tv !== 'emoa' && tv !== 'emor') continue;
    const tipo: TipoEmo = tv === 'empo' ? 'PREOC' : tv === 'emoa' ? 'ANUAL' : 'RETIRO';
    const tipoLabel =
      tipo === 'PREOC' ? 'Pre-Ocupacional (EMPO)' :
      tipo === 'ANUAL' ? 'Periódico / Anual (EMOA)' : 'Retiro (EMOR)';
    const sexoRaw = String(rowSexo[c] ?? '').trim().toLowerCase();
    const sexo = sexoRaw.includes('mujer') ? 'Mujeres' :
                 sexoRaw.includes('varon') || sexoRaw.includes('hombre') ? 'Varones' : '';
    const perfilRaw = String(rowPerfil[c] ?? '').trim();
    colsG.push({ col: c, tipo, tipoLabel, sexo, perfil: perfilRaw });
  }
  if (colsG.length === 0) return [];

  // El nombre del perfil de cada columna se hereda hacia la derecha cuando
  // la fila superior tiene celdas mergeadas (ExcelJS ya expone el merge, pero
  // por seguridad rellenamos hacia la derecha en caso contrario).
  let ultimo = '';
  for (const c of colsG) {
    if (c.perfil) ultimo = c.perfil;
    else c.perfil = ultimo;
  }

  const perfilesMap = new Map<string, PerfilProtocoloPropuesto>();
  const textosPorPerfil = new Map<string, Set<string>>();
  for (const c of colsG) {
    const nombreBase = c.perfil ? `PERFIL ${c.perfil.toUpperCase()}` : 'PERFIL GENERAL';
    const nombrePerfil = c.sexo ? `${nombreBase} (${c.sexo})` : nombreBase;
    const key = `${sheet.sheetName}|${c.tipo}|${normalizarKeyPerfil(nombrePerfil)}`;
    if (!perfilesMap.has(key)) {
      perfilesMap.set(key, {
        key,
        sheet_name: sheet.sheetName,
        sheet_index: sheetIndex,
        tipo_emo: c.tipo,
        tipo_emo_label: c.tipoLabel,
        nombre: nombrePerfil,
        examenes: [],
        examenes_sin_match: 0,
        total_precio_base: 0,
        total_precio_archivo: null,
      });
      textosPorPerfil.set(key, new Set());
    }
  }

  // Filas de datos: desde filaTipos+1 hasta el fin.
  for (let r = filaTipos + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (!row.some((c) => String(c ?? '').trim().length > 0)) continue;
    const nombreEx = nombreExamenHudbay(row);
    if (!nombreEx || nombreEx.length < 3) continue;
    const nN = nombreEx.toLowerCase();
    if (nN.startsWith('* ') || nN.startsWith('leyenda:') || nN.startsWith('* evaluaciones')) continue;
    if (/^\d+(\.\d+)?$/.test(nombreEx.trim())) continue;
    for (const c of colsG) {
      const v = String(row[c.col] ?? '').trim();
      if (!contieneMarca(v)) continue;
      const nombreBase = c.perfil ? `PERFIL ${c.perfil.toUpperCase()}` : 'PERFIL GENERAL';
      const nombrePerfil = c.sexo ? `${nombreBase} (${c.sexo})` : nombreBase;
      const key = `${sheet.sheetName}|${c.tipo}|${normalizarKeyPerfil(nombrePerfil)}`;
      const perfil = perfilesMap.get(key);
      if (!perfil) continue;
      const vistos = textosPorPerfil.get(key)!;
      const kEx = normalizarKeyPerfil(nombreEx);
      if (vistos.has(kEx)) continue;
      vistos.add(kEx);
      perfil.examenes.push({
        texto_origen: nombreEx,
        examen_id: null,
        nombre: nombreEx,
        precio_base: 0,
        precio_propuesto: 0,
        precio_archivo: null,
      });
    }
  }

  return [...perfilesMap.values()].filter((p) => p.examenes.length > 0);
}

/* ========================================================================== */
/* Formato transpuesto (BEAR CREEK)                                            */
/* ========================================================================== */

/**
 * Detecta patrón transpuesto: primera columna con nombres tipo perfil
 * (Perfil Administrativo, Manipulador de alimentos, Visitas...) y las
 * columnas siguientes con valores numéricos (precios) — sin marca X.
 */
export function esFormatoTranspuesto(sheet: ExcelSheetLog): boolean {
  const rows = sheet.rows ?? [];
  if (rows.length < 4) return false;
  // Se considera transpuesto si:
  //   - hay ≥ 2 filas cuyo primer valor luce como nombre de perfil, y
  //   - todas las celdas de esas filas (columnas 1+) que no estén vacías
  //     son números.
  const RX_PERFIL = /\b(perfil|administrativ|operativ|conductor|manipulador|visita|brigada|salud|liviano|pesado|almacen|caliente)/i;
  let filasPerfil = 0;
  let filasNumericas = 0;
  for (const row of rows) {
    const primero = String(row[0] ?? '').trim();
    if (!primero || primero.length < 4) continue;
    if (!RX_PERFIL.test(primero)) continue;
    let tieneNum = 0;
    let tieneNoNum = 0;
    for (let c = 1; c < Math.min(row.length, 20); c++) {
      const v = String(row[c] ?? '').trim();
      if (!v) continue;
      if (/^\d+(\.\d+)?$/.test(v)) tieneNum += 1;
      else tieneNoNum += 1;
    }
    if (tieneNum >= 3 && tieneNoNum === 0) {
      filasPerfil += 1;
      filasNumericas += 1;
    } else if (tieneNum >= 3) {
      filasPerfil += 1;
    }
  }
  return filasPerfil >= 2 && filasNumericas >= 2;
}

/**
 * Extrae perfiles del formato transpuesto. Cada fila cuya primera celda
 * parece nombre de perfil se convierte en un perfil, con los headers como
 * exámenes y los valores numéricos como precios.
 */
export function extraerPerfilesTranspuesto(
  sheet: ExcelSheetLog,
  sheetIndex: number
): PerfilProtocoloPropuesto[] {
  const rows = sheet.rows ?? [];
  if (!rows.length) return [];
  // La fila 0 asumimos que trae los nombres de exámenes; si no, usar los headers.
  const headers = (sheet.headers ?? []).slice(0);
  const RX_TIPO_SECCION = /^(evaluaci[oó]n\s+(pre[- ]?ocupacional|peri[oó]dica|de\s+retiro|retiro))/i;
  const RX_PERFIL = /\b(perfil|administrativ|operativ|conductor|manipulador|visita|brigada|salud|liviano|pesado|almacen|caliente)/i;

  // Fila que contiene los nombres de exámenes (headers de columna). Suele
  // ser la primera fila donde col 0 es "Tipo de Evaluación" o similar y
  // las columnas siguientes son etiquetas de examen (no números).
  let filaHeaderExamenes = -1;
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const row = rows[i] ?? [];
    const c0 = String(row[0] ?? '').trim();
    if (!c0) continue;
    let etiquetas = 0;
    for (let c = 1; c < row.length; c++) {
      const v = String(row[c] ?? '').trim();
      if (!v) continue;
      if (/^\d+(\.\d+)?$/.test(v)) { etiquetas = 0; break; }
      if (v.length >= 4) etiquetas += 1;
    }
    if (etiquetas >= 3) { filaHeaderExamenes = i; break; }
  }

  const examenesPorCol = new Map<number, string>();
  if (filaHeaderExamenes >= 0) {
    const rowH = rows[filaHeaderExamenes] ?? [];
    for (let c = 1; c < rowH.length; c++) {
      const v = String(rowH[c] ?? '').trim();
      if (v && v.length >= 3) examenesPorCol.set(c, v);
    }
  } else {
    for (let c = 0; c < headers.length; c++) {
      const h = String(headers[c] ?? '').trim();
      if (h && !/^col_\d+$/.test(h) && h.length >= 3) examenesPorCol.set(c, h);
    }
  }

  const perfiles: PerfilProtocoloPropuesto[] = [];
  const perfilesMap = new Map<string, PerfilProtocoloPropuesto>();
  const textosPorPerfil = new Map<string, Set<string>>();

  let tipoSeccion: TipoEmo | null = null;
  let tipoSeccionLabel = '';

  for (let r = Math.max(0, filaHeaderExamenes + 1); r < rows.length; r++) {
    const row = rows[r] ?? [];
    const primero = String(row[0] ?? '').trim();
    if (!primero) continue;

    // Cambio de sección: "Evaluación Pre Ocupacional" etc.
    const mSec = primero.match(RX_TIPO_SECCION);
    if (mSec) {
      const detectado = detectarTipoEmoDesdeHeader(primero);
      if (detectado.tipo) {
        tipoSeccion = detectado.tipo;
        tipoSeccionLabel = detectado.label || primero;
      }
      continue;
    }

    if (!RX_PERFIL.test(primero)) continue;

    // Verificar que la fila tenga al menos 3 valores numéricos.
    let numCount = 0;
    for (let c = 1; c < row.length; c++) {
      const v = String(row[c] ?? '').trim();
      if (v && /^\d+(\.\d+)?$/.test(v)) numCount += 1;
    }
    if (numCount < 3) continue;

    const nombrePerfil = primero;
    const key = `${sheet.sheetName}|${tipoSeccion ?? 'OTRO'}|${normalizarKeyPerfil(nombrePerfil)}`;
    let perfil = perfilesMap.get(key);
    if (!perfil) {
      perfil = {
        key,
        sheet_name: sheet.sheetName,
        sheet_index: sheetIndex,
        tipo_emo: tipoSeccion,
        tipo_emo_label: tipoSeccionLabel || (tipoSeccion ?? 'OTRO'),
        nombre: nombrePerfil,
        examenes: [],
        examenes_sin_match: 0,
        total_precio_base: 0,
        total_precio_archivo: null,
      };
      perfilesMap.set(key, perfil);
      textosPorPerfil.set(key, new Set());
      perfiles.push(perfil);
    }

    const vistos = textosPorPerfil.get(key)!;
    for (const [c, nombreExamen] of examenesPorCol) {
      const raw = String(row[c] ?? '').trim();
      if (!raw) continue;
      const precio = parsearNumero(raw);
      if (precio == null) continue;
      const kEx = normalizarKeyPerfil(nombreExamen);
      if (vistos.has(kEx)) continue;
      vistos.add(kEx);
      perfil.examenes.push({
        texto_origen: nombreExamen,
        examen_id: null,
        nombre: nombreExamen,
        precio_base: precio,
        precio_propuesto: precio,
        precio_archivo: precio > 0 ? precio : null,
      });
    }
  }

  return perfiles;
}

/* ========================================================================== */
/* MINSUR / MARCOBRE: rebautizar perfiles cuyo nombre quedó como tipo EMO      */
/* ========================================================================== */

/**
 * Cuando el extractor principal genera perfiles con nombre "INGRESO",
 * "INGRESO / ANUAL", "PERIÓDICO" etc. (o sea, un texto que en sí mismo
 * ya es un tipo EMO), es porque el header real del perfil está unas filas
 * más arriba (patrón MINSUR/MARCOBRE). Este helper busca esa fila y
 * reescribe el nombre en su lugar.
 */
export function reescribirNombresPerfilesDesdeContexto(
  sheets: ExcelSheetLog[],
  perfiles: PerfilProtocoloPropuesto[]
): void {
  const RX_EMPIEZA_PERFIL = /^\s*(perfil|trabajador|puesto)\b/i;
  const RX_EXCLUIR = /^\s*(precio|total|subtotal|nota|seg[uú]n|adicional|evaluaci[oó]n|examen)/i;
  const esTipoPuro = (t: string) =>
    /^(ingreso|periodico|peri[oó]dico|anual|retiro|egreso|visita)$/.test(t);

  for (const sheet of sheets) {
    if (!sheet.parsedSubTables?.length) continue;

    // Recorremos las subTablas en orden. Cuando encontramos una subTabla
    // cuyo primer dataRow contiene un texto tipo "PERFIL ..." (y no es
    // una fila de "PRECIO/TOTAL/NOTA"), lo guardamos como nombre candidato
    // para la SIGUIENTE subTabla con datos tabulares.
    const nombrePorSubTablaIdx = new Map<number, string>();
    let pendiente: string | null = null;
    for (let i = 0; i < sheet.parsedSubTables.length; i++) {
      const st = sheet.parsedSubTables[i]!;
      const primerData = st.dataRows[0]?.record ?? {};
      const valores = Object.values(primerData).map((v) => String(v ?? '').trim());
      const primero = valores.find((v) => v.length > 0) ?? '';
      const esTitulo =
        primero &&
        RX_EMPIEZA_PERFIL.test(primero) &&
        !RX_EXCLUIR.test(primero) &&
        st.dataRows.length <= 2 &&
        !valores.some((v) => esMarcaActiva(v));
      if (esTitulo) {
        pendiente = primero;
        continue;
      }
      if (pendiente && st.dataRows.length > 3) {
        nombrePorSubTablaIdx.set(i, pendiente);
        pendiente = null;
      }
    }

    // Para cada perfil de la hoja cuyo nombre sea "solo tipo EMO", lo
    // reemplazamos por el primer nombre real disponible.
    const nombresDisponibles = [...nombrePorSubTablaIdx.values()];
    if (nombresDisponibles.length === 0) continue;
    const nombreDefault = nombresDisponibles[0]!;
    for (const p of perfiles) {
      if (p.sheet_name !== sheet.sheetName) continue;
      const nombreN = p.nombre.trim().toLowerCase();
      const partes = nombreN.split(/\s*[\/,+]\s*/).filter((s) => s.length > 0);
      const esSoloTipoEmo = partes.length > 0 && partes.every(esTipoPuro);
      if (!esSoloTipoEmo) continue;
      p.notas = p.nombre;
      p.nombre = nombreDefault;
      p.key = `${p.sheet_name}|${p.tipo_emo ?? 'OTRO'}|${normalizarKeyPerfil(p.nombre)}`;
    }
  }
}

/* ========================================================================== */
/* MINSUR / MARCOBRE: extractor por sub-tablas apiladas en la misma hoja       */
/* ========================================================================== */

/**
 * Formato "MINSUR / MARCOBRE": una única hoja con múltiples sub-tablas
 * apiladas, separadas por filas vacías. Cada sub-tabla es un "perfil"
 * distinto (PERFIL GENERAL, EVALUACIÓN ADICIONAL, CONDUCTORES,
 * MANIPULADORES DE ALIMENTOS, METALES PESADOS, EXAMEN MEDICO VISITA,
 * EXÁMENES CONDICIONALES, etc.). Cada tabla tiene columnas de tipo EMO
 * (INGRESO / ANUAL / RETIRO) con marca "X" o directamente un precio.
 *
 * El extractor genérico sólo detecta el primer bloque tabular ("PERFIL
 * GENERAL") y omite los demás porque no repiten el mismo header. Este
 * fallback recorre sub-tablas y arma un perfil por cada una.
 */

function labelLimpio(label: string): string {
  return String(label || '')
    .replace(/[*·]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Sub-tabla con filas de protocolo: descripción + marcas o precios. */
function esSubtablaProtocoloApilada(
  st: import('@/lib/excelSheetLogsCore').ParsedSubTable
): boolean {
  const label = labelLimpio(st.label);
  if (!label || label.length < 3) return false;
  if (!st.dataRows?.length) return false;
  const colDesc = columnaDescripcionMinsur(st);
  if (!colDesc) return false;
  const emoCols = columnasTipoEmoMinsur(st);
  for (const dr of st.dataRows) {
    for (const [col, raw] of Object.entries(dr.record)) {
      if (col === colDesc) continue;
      const v = String(raw ?? '').trim();
      if (!v) continue;
      if (contieneMarca(v)) return true;
      const n = parsearNumeroEstricto(v);
      if (n != null && n > 0) return true;
      if (emoCols.some((e) => e.col === col) && v.length >= 2 && !esFilaNotaMinsur(v)) return true;
    }
  }
  return false;
}

/** Nombres de examen embebidos en encabezados apilados (col 0) + precios en cols EMO. */
function extraerExamenesDesdeEncabezadosApilados(
  st: import('@/lib/excelSheetLogsCore').ParsedSubTable,
  columnasEmo: Array<{ col: string; tipo: TipoEmo; label: string }>,
  registrarExamen: (
    tipo: TipoEmo | null,
    nombreExamen: string,
    precio: number | null,
    evaluacionOrigen: string
  ) => void
): void {
  const primeraCol = st.columnNames?.[0];
  if (!primeraCol || columnasEmo.length === 0) return;
  const partes = primeraCol.split('>').map((p) => p.trim()).filter(Boolean);
  const idxEval = partes.findIndex((p) => /^evaluaci/i.test(p));
  if (idxEval < 0) return;
  const nombresExam = partes.slice(idxEval + 1).filter((p) => p.length >= 4);
  if (nombresExam.length === 0) return;

  for (const { col, tipo } of columnasEmo) {
    const segmentos = col.split('>').map((p) => p.trim()).filter(Boolean);
    const idxTipo = segmentos.findIndex((p) => detectarTipoEmoDesdeHeader(p).tipo != null);
    if (idxTipo < 0) continue;
    const precios: number[] = [];
    for (let i = idxTipo + 1; i < segmentos.length; i++) {
      const n = parsearNumeroEstricto(segmentos[i]!);
      if (n != null && n > 0) precios.push(n);
    }
    for (let i = 0; i < nombresExam.length; i++) {
      registrarExamen(tipo, nombresExam[i]!, precios[i] ?? null, 'EVALUACIÓN');
    }
  }
}

/**
 * Deriva un nombre de perfil legible desde el label + el primer dataRow
 * "de título" (si lo hay). Cuando el label es genérico ("EVALUACIÓN",
 * "EXAMEN MEDICO OCUPACIONAL"), buscamos en la sub-tabla previa un
 * texto tipo "PERFIL X" para completar.
 */
function derivarNombrePerfilMinsur(
  st: import('@/lib/excelSheetLogsCore').ParsedSubTable,
  subTablaPrevia: import('@/lib/excelSheetLogsCore').ParsedSubTable | null
): string {
  const label = labelLimpio(st.label);
  const labelUpper = label.toUpperCase();
  const empiezaConEval = /^EVALUACI[OÓ]N(?!\s+ADICIONAL|\s+M[EÉ]DICA|ES\s+CONDICIONALES)/i;
  const esGenerico = empiezaConEval.test(labelUpper) || labelUpper === 'EXAMEN MEDICO OCUPACIONAL';
  if (esGenerico) {
    // Buscar "PERFIL ..." en la sub-tabla previa (título) o en primer dataRow del actual.
    const candidatos: string[] = [];
    if (subTablaPrevia) {
      for (const dr of subTablaPrevia.dataRows) {
        for (const v of Object.values(dr.record)) {
          const s = String(v ?? '').trim();
          if (/^PERFIL\b/i.test(s) || /^EXAMEN\s+MEDICO\b/i.test(s)) candidatos.push(s);
        }
      }
    }
    if (candidatos.length > 0) {
      return candidatos[0]!.replace(/\s*\([^)]*\)\s*$/, '').trim();
    }
    return 'PERFIL GENERAL';
  }
  // Para "EXAMEN MEDICO VISITA" (label ok), unir con primer dataRow si trae texto tipo "PERFIL ANEXO ...".
  if (/^EXAMEN\s+MEDICO\b/i.test(label)) {
    const primerData = st.dataRows[0]?.record ?? {};
    for (const v of Object.values(primerData)) {
      const s = String(v ?? '').trim();
      if (/^PERFIL\b/i.test(s)) return `${label} — ${s}`.replace(/\s{2,}/g, ' ');
    }
    return label;
  }
  return label;
}

/**
 * Retorna las columnas de la sub-tabla que corresponden a un tipo EMO
 * (INGRESO / ANUAL / RETIRO / VISITA). Considera columnNames y también
 * el label / el primer dataRow por si el header quedó "colapsado".
 */
function columnasTipoEmoMinsur(
  st: import('@/lib/excelSheetLogsCore').ParsedSubTable
): Array<{ col: string; tipo: TipoEmo; label: string }> {
  const out: Array<{ col: string; tipo: TipoEmo; label: string }> = [];
  const seen = new Set<string>();
  for (const col of st.columnNames ?? []) {
    if (seen.has(col)) continue;
    const detectado = detectarTipoEmoDesdeHeader(col);
    if (detectado.tipo) {
      out.push({ col, tipo: detectado.tipo, label: detectado.label });
      seen.add(col);
    }
  }
  return out;
}

/**
 * Identifica cuál columna contiene el "nombre del examen" (DESCRIPCIÓN)
 * dentro de la sub-tabla. Prefiere columnas que empiezan con
 * "DESCRIPCIÓN" o "DESCRIPCION"; si no hay, toma la 1a o 2a columna
 * (según qué tenga más texto no vacío).
 */
function columnaDescripcionMinsur(
  st: import('@/lib/excelSheetLogsCore').ParsedSubTable
): string | null {
  const cols = st.columnNames ?? [];
  const scoreDeCol = (c: string): { count: number; unicos: number } => {
    let count = 0;
    const set = new Set<string>();
    for (const dr of st.dataRows) {
      const v = String(dr.record[c] ?? '').trim();
      if (!v) continue;
      if (parsearNumeroEstricto(v) != null) continue;
      if (esFilaNotaMinsur(v)) continue;
      count++;
      set.add(v.toLowerCase());
    }
    return { count, unicos: set.size };
  };

  const candidatas = cols.filter((c) => /descrip/i.test(c));
  // Preferimos "DESCRIPCIÓN" — pero solo si aporta variedad; si todos
  // los valores son iguales (como en la tabla "SEGÚN GRUPO DE EXPOSICIÓN
  // A METALES PESADOS", donde la col "DESCRIPCIÓN" repite el mismo
  // texto "Evaluaciones adicionales SOLDADOR"), buscamos otra col.
  let mejor: string | null = null;
  let mejorScore = { count: -1, unicos: -1 };
  const evaluar = (c: string) => {
    const s = scoreDeCol(c);
    // Ordenamos primero por "unicos" (variedad) y luego por count.
    if (
      s.unicos > mejorScore.unicos ||
      (s.unicos === mejorScore.unicos && s.count > mejorScore.count)
    ) {
      mejor = c;
      mejorScore = s;
    }
  };
  for (const c of candidatas) evaluar(c);
  // Si "DESCRIPCIÓN" tiene <2 valores únicos, exploramos también las
  // otras columnas.
  if (mejorScore.unicos < 2) {
    for (const c of cols) {
      if (candidatas.includes(c)) continue;
      evaluar(c);
    }
  } else {
    // Cobertura pobre: la "DESCRIPCIÓN" elegida sólo aporta valor en
    // menos del 60% de las filas de la sub-tabla. Típico de tablas
    // donde la col "DESCRIPCIÓN" queda vacía en las primeras filas y
    // sólo se completa en las últimas (patrón MINSUR "METALES
    // PESADOS", filas r55-r58 sin descripción propia). En ese caso
    // exploramos también otras columnas para no perder esas filas.
    const totalFilasUtiles = Math.max(1, st.dataRows.length);
    const cobertura = mejorScore.count / totalFilasUtiles;
    if (cobertura < 0.6) {
      for (const c of cols) {
        if (candidatas.includes(c)) continue;
        const s = scoreDeCol(c);
        // Sólo desplazamos la elección si la nueva col tiene MÁS
        // cobertura Y también aporta variedad razonable.
        if (
          s.count > mejorScore.count &&
          s.unicos >= Math.max(2, mejorScore.unicos)
        ) {
          mejor = c;
          mejorScore = s;
        }
      }
    }
  }
  return mejor;
}

/** Descarta filas que son notas al pie o instrucciones ("Precio no incluye IGV", "Nota:", "*Los precios..."). */
function esFilaNotaMinsur(texto: string): boolean {
  const t = String(texto || '').trim().toLowerCase();
  if (!t) return true;
  if (/^(descripci[oó]n|evaluaci[oó]n|precio|total)$/.test(t.replace(/\s+/g, ' '))) return true;
  return (
    /^(\*|nota|precio\s+(no\s+)?incluye|precio\s+incluido|\*los\s+precios|los\s+resultados|el\s+precio)/i.test(t) ||
    /precio\s+(no\s+)?incluye\s+igv/i.test(t)
  );
}

function debePrefijarCategoriaMinsur(categoria: string, nombreExamen: string): boolean {
  const c = String(categoria || '').trim();
  const n = String(nombreExamen || '').trim();
  if (!c || !n) return false;
  const cNorm = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const nNorm = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (nNorm.includes(cNorm)) return false;
  // Categorías demasiado generales no aportan al nombre visible.
  if (/^EVALUACION(\s+MEDICA)?$/.test(cNorm) || /^LABORATORIO$/.test(cNorm)) return false;
  return true;
}

/**
 * `true` cuando al menos una hoja tiene >=3 sub-tablas de protocolo apiladas
 * (descripción + marcas/precios), sin depender de nombres de cliente.
 */
export function esFormatoMinsurMultitabla(sheets: ExcelSheetLog[]): boolean {
  for (const s of sheets) {
    if (!s.parsedSubTables?.length) continue;
    const reconocidas = s.parsedSubTables.filter(esSubtablaProtocoloApilada).length;
    if (reconocidas >= 3) return true;
  }
  return false;
}

export function extraerPerfilesMinsurMultitabla(
  sheets: ExcelSheetLog[]
): PerfilProtocoloPropuesto[] {
  const perfiles: PerfilProtocoloPropuesto[] = [];

  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const sheet = sheets[sheetIndex]!;
    const subs = sheet.parsedSubTables ?? [];
    if (!subs.length) continue;

    for (let i = 0; i < subs.length; i++) {
      const st = subs[i]!;
      const label = labelLimpio(st.label);
      if (!label) continue;
      if (!esSubtablaProtocoloApilada(st)) continue;

      const subTablaPrevia = i > 0 ? subs[i - 1]! : null;
      const nombreBase = derivarNombrePerfilMinsur(st, subTablaPrevia);

      const colDescripcion = columnaDescripcionMinsur(st);
      if (!colDescripcion) continue;

      const columnasEmo = columnasTipoEmoMinsur(st);

      // Detectamos si esta sub-tabla usa "X" como marca o el precio
      // aparece directamente en una columna sin header EMO (patrón
      // "EVALUACIÓN ADICIONAL*" y "EXAMENES CONDICIONALES").
      const colsNumericas: string[] = (st.columnNames ?? []).filter((c) => {
        if (columnasEmo.some((ce) => ce.col === c)) return true; // ya cuentan
        if (c === colDescripcion) return false;
        for (const dr of st.dataRows) {
          const v = String(dr.record[c] ?? '').trim();
          const n = parsearNumeroEstricto(v);
          if (n != null && n > 0) return true;
        }
        return false;
      });

      const usoDirectoPrecios =
        columnasEmo.length === 0 &&
        colsNumericas.some((c) =>
          st.dataRows.some((dr) => {
            const n = parsearNumeroEstricto(String(dr.record[c] ?? '').trim());
            return n != null && n > 0;
          })
        );

      /**
       * Crea (o recupera) un perfil para el tipo EMO dado y le agrega
       * examen; evitamos duplicados por nombre de examen.
       */
      const perfilPorTipo = new Map<TipoEmo | 'SIN', PerfilProtocoloPropuesto>();
      const vistosPorTipo = new Map<TipoEmo | 'SIN', Set<string>>();
      const registrarExamen = (
        tipo: TipoEmo | null,
        nombreExamen: string,
        precio: number | null,
        evaluacionOrigen: string,
        rowSheetNumber: number
      ) => {
        if (!nombreExamen) return;
        const tipoKey: TipoEmo | 'SIN' = tipo ?? 'SIN';
        const cacheKey = `${sheet.sheetName}|${tipoKey}|${normalizarKeyPerfil(nombreBase)}`;
        let perfil = perfilPorTipo.get(tipoKey);
        if (!perfil) {
          perfil = {
            key: cacheKey,
            sheet_index: sheetIndex,
            sheet_name: sheet.sheetName,
            tipo_emo: tipo,
            tipo_emo_label: tipo ?? 'ADICIONAL',
            nombre: nombreBase,
            examenes: [],
            examenes_sin_match: 0,
            total_precio_base: 0,
            total_precio_archivo: null,
          };
          perfilPorTipo.set(tipoKey, perfil);
          vistosPorTipo.set(tipoKey, new Set());
        }
        const vistos = vistosPorTipo.get(tipoKey)!;
        const kEx = normalizarKeyPerfil(nombreExamen);
        if (vistos.has(kEx)) return;
        vistos.add(kEx);
        const precioNum = precio != null && Number.isFinite(precio) ? precio : 0;
        const examen: PerfilProtocoloExamen = {
          texto_origen: nombreExamen,
          examen_id: null,
          nombre: nombreExamen,
          precio_base: precioNum,
          precio_propuesto: precioNum,
          precio_archivo: precioNum > 0 ? precioNum : null,
        };
        if (evaluacionOrigen) examen.evaluacion_origen = evaluacionOrigen;
        perfil.examenes.push(examen);
      };

      // Estado: última "categoría" (col antes de la descripción)
      // recordada para filas donde ese valor viene vacío por rowspan.
      let categoriaActual = '';
      const cols = st.columnNames ?? [];
      const idxDescripcion = cols.indexOf(colDescripcion);
      // Sólo la columna INMEDIATAMENTE anterior a la descripción se
      // considera "columna categoría / sub-nombre" (patrón MINSUR:
      // EVALUACIÓN | DESCRIPCIÓN | precios). Si la descripción es la
      // primera col, no hay columna previa.
      const colCategoria = idxDescripcion > 0 ? cols[idxDescripcion - 1]! : '';

      let filasConMarcaEnSubtabla = 0;
      for (const dr0 of st.dataRows) {
        for (const { col } of columnasEmo) {
          const raw0 = String(dr0.record[col] ?? '').trim();
          if (contieneMarca(raw0)) {
            filasConMarcaEnSubtabla++;
            break;
          }
          const p0 = parsearNumeroEstricto(raw0);
          if (p0 != null && p0 > 0) {
            filasConMarcaEnSubtabla++;
            break;
          }
        }
      }
      const mayoriaFilasMarcadas =
        filasConMarcaEnSubtabla > Math.max(1, Math.floor(st.dataRows.length / 2));

      const hayDescripcionReal = st.dataRows.some((drx) => {
        const v = String(drx.record[colDescripcion] ?? '').trim();
        return v.length >= 4 && !esFilaNotaMinsur(v);
      });
      if (!hayDescripcionReal) {
        extraerExamenesDesdeEncabezadosApilados(st, columnasEmo, (tipo, nombreEx, precio, evalOrigen) => {
          registrarExamen(tipo, nombreEx, precio, evalOrigen, -1);
        });
      }

      for (const dr of st.dataRows) {
        const rec = dr.record;
        let nombreExamen = String(rec[colDescripcion] ?? '').trim();
        if (esFilaNotaMinsur(nombreExamen)) continue;

        if (colCategoria) {
          const v0 = String(rec[colCategoria] ?? '').trim();
          if (v0 && !parsearNumeroEstricto(v0) && !esFilaNotaMinsur(v0)) {
            const pareceCategoria =
              v0 === v0.toUpperCase() && v0.length <= 48 && !/\d/.test(v0);
            if (pareceCategoria && !nombreExamen) {
              categoriaActual = v0;
            } else if (pareceCategoria && nombreExamen) {
              categoriaActual = v0;
              if (debePrefijarCategoriaMinsur(v0, nombreExamen)) {
                nombreExamen = `${v0} — ${nombreExamen}`;
              }
            } else if (!nombreExamen) {
              nombreExamen = v0;
            } else {
              nombreExamen = `${v0} — ${nombreExamen}`;
            }
          }
        }

        if (!nombreExamen) continue;

        if (columnasEmo.length > 0) {
          let seRegistroAlgunTipo = false;
          for (const { col, tipo } of columnasEmo) {
            const raw = String(rec[col] ?? '').trim();
            if (!raw) continue;
            const precio = parsearNumeroEstricto(raw);
            const marcaX = contieneMarca(raw);
            if (!marcaX && (precio == null || precio <= 0)) continue;
            registrarExamen(
              tipo,
              nombreExamen,
              precio,
              categoriaActual,
              dr.sheetRowNumber
            );
            seRegistroAlgunTipo = true;
          }
          if (!seRegistroAlgunTipo && !mayoriaFilasMarcadas && columnasEmo.length > 0) {
            registrarExamen(
              columnasEmo[0]!.tipo,
              nombreExamen,
              null,
              categoriaActual,
              dr.sheetRowNumber
            );
          } else if (!seRegistroAlgunTipo) {
            continue;
          }
        } else if (usoDirectoPrecios) {
          // Cada fila trae un precio directamente en alguna columna;
          // asignamos a un perfil "sin tipo EMO" (ADICIONAL).
          let precio: number | null = null;
          for (const c of colsNumericas) {
            const raw = String(rec[c] ?? '').trim();
            const n = parsearNumeroEstricto(raw);
            if (n != null && n > 0) { precio = n; break; }
          }
          if (precio == null) continue;
          registrarExamen(null, nombreExamen, precio, categoriaActual, dr.sheetRowNumber);
        }
      }

      for (const p of perfilPorTipo.values()) {
        if (p.examenes.length === 0) continue;
        p.total_precio_base = p.examenes.reduce((a, e) => a + (e.precio_base || 0), 0);
        p.total_precio_archivo = p.examenes.reduce(
          (a, e) => a + (e.precio_archivo ?? 0),
          0
        );
        if (p.total_precio_archivo === 0) p.total_precio_archivo = null;
        perfiles.push(p);
      }
    }
  }

  return perfiles;
}
