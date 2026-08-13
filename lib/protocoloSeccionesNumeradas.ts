/**
 * Utilidades compartidas para reconocer protocolos de EMO en formato
 * “vertical compacto con secciones numeradas”. Estas funciones se usan
 * tanto desde el extractor de perfiles propuestos como desde la vista
 * previa para etiquetar de forma legible cada sub-tabla.
 *
 * Todas las heurísticas son puramente estructurales (separadores estándar,
 * patrones de tipo EMO, marcas X/✓/Sí) — sin nombres de cliente
 * hardcodeados.
 */

import type { TipoEmo } from '@/lib/items';

export type TipoEmoDetectado = { tipo: TipoEmo | null; label: string };

const TIPO_EMO_PATRONES: Array<{ tipo: TipoEmo; label: string; rx: RegExp }> = [
  // Texto explícito y acrónimos comunes (EMPO = Examen Médico Pre-Ocupacional, etc.)
  {
    tipo: 'PREOC',
    label: 'Pre-Ocupacional',
    rx: /\b(pre[\s-]?ocupacional(?:es)?|pre[\s-]?ingreso|preingreso|ingreso|empos?)\b/i,
  },
  {
    tipo: 'ANUAL',
    label: 'Periódico / Anual',
    rx: /\b(peri[oó]dic[oa]s?|anual(?:es)?|emoa|emo[\s-]?anual|cada\s+\d+\s+a[ñn]os?)\b/i,
  },
  {
    tipo: 'RETIRO',
    label: 'Retiro',
    // EMOR es un acrónimo común en Hudbay/Anglo (EMO de Retiro).
    rx: /\b(retiro|egreso|salida|emr|emrp|emor|emo[\s-]?retiro)\b/i,
  },
  { tipo: 'VISITA', label: 'Visita', rx: /\b(visita|evento)\b/i },
  // Reincorporación se trata como ANUAL (revaluación periódica).
  { tipo: 'ANUAL', label: 'Reincorporación', rx: /\breincorporaci[oó]n\b/i },
];

export function detectarTipoEmoDesdeHeader(header: string): TipoEmoDetectado {
  const h = (header || '').toLowerCase();
  for (const p of TIPO_EMO_PATRONES) {
    if (!p.rx.test(h)) continue;
    const partes = (header || '').split(/\s*>\s*/).map((s) => s.trim()).filter(Boolean);
    const segmento = partes.find((s) => p.rx.test(s.toLowerCase())) ?? '';
    const label = segmento || p.label;
    return { tipo: p.tipo, label };
  }
  return { tipo: null, label: '' };
}

/**
 * Texto de `contexto_encima` a veces trae varias líneas (ancla + bloque
 * geométrico). Si se analiza el string completo, un tipo EMO en una línea
 * superior puede “ganar” aunque la tabla corresponda a una sección posterior
 * sin ese tipo. Recorremos líneas de **abajo hacia arriba** y usamos la
 * primera línea que tenga un tipo EMO explícito; si ninguna, no hay tipo.
 */
export function detectarTipoEmoDesdeContextoEncimaApilado(raw: string): TipoEmoDetectado {
  const s = String(raw ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!s) return { tipo: null, label: '' };
  const lines = s
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
  for (let i = lines.length - 1; i >= 0; i--) {
    const det = detectarTipoEmoDesdeHeader(lines[i]!);
    if (det.tipo) return det;
  }
  return { tipo: null, label: '' };
}

export function esMarcaActiva(raw: string): boolean {
  const v = (raw || '').trim().toLowerCase();
  return v === 'x' || v === '✓' || v === '✔' || v === 'si' || v === 'sí' || v === '1';
}

/** Celda que indica inclusión del examen (no vacía y no es negación explícita). */
export function esValorMarcaTextual(raw: string): boolean {
  const v = String(raw ?? '').trim();
  if (!v) return false;
  if (esMarcaActiva(v)) return true;
  const n = v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (['no', 'na', 'n/a', 'n.a', '-', '—', 'ninguno', 'ninguna'].includes(n)) return false;
  // "no aplica" / "no procede" / "no requiere" / "no corresponde" y abreviaciones.
  if (/^no\s*(aplic|proced|requier|corresp|va|indic)/.test(n)) return false;
  if (/^total\b/.test(n)) return false;
  // Montos / precios (p. ej. "S/ 255.00", "S/ 130.00 AQP S / 120.00 ILO") no son marcas.
  if (/^s\//i.test(v) && /\d/.test(v)) return false;
  if (/^(usd|\$)\s*[\d.,]/i.test(v)) return false;
  if (/^(s\/\.?\s*|usd\s*\$?\s*|\$\s*)?\d[\d.,]*(\s*(soles|usd))?$/i.test(v)) return false;
  return true;
}

/**
 * Parsea el texto de un encabezado e intenta separar prefijo(s) de tipo EMO
 * del “título” real del perfil. Soporta:
 *
 *   "PROTOCOLOS EXAMEN MEDICO OCUPACIONAL"
 *      → tipos=[], titulo="PROTOCOLOS EXAMEN MEDICO OCUPACIONAL"
 *   "PRE OCUPACIONAL INICIO"
 *      → tipos=[PREOC], titulo="" (label preservado)
 *   "PRE OCUPACIONAL INICIO - ESPACIOS CONFINADOS"
 *      → tipos=[PREOC], titulo="ESPACIOS CONFINADOS"
 *   "PRE OCUPACIONAL INICIO + OCUPACIONAL ANUAL - PROTOCOLO HITACHI"
 *      → tipos=[PREOC, ANUAL], titulo="PROTOCOLO HITACHI"
 */
export function parseEmoHeaderInline(text: string): {
  tipos: TipoEmo[];
  labels: string[];
  titulo: string;
} {
  const raw = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return { tipos: [], labels: [], titulo: '' };

  const sepMatch = raw.match(/\s+[-–—]\s+/);
  let leftPart = raw;
  let rightPart = '';
  if (sepMatch && sepMatch.index != null) {
    leftPart = raw.slice(0, sepMatch.index).trim();
    rightPart = raw.slice(sepMatch.index + sepMatch[0].length).trim();
  }

  const partes = leftPart.split(/\s*[+/]\s*/).map((s) => s.trim()).filter(Boolean);
  const tipos: TipoEmo[] = [];
  const labels: string[] = [];
  let allMatched = partes.length > 0;
  for (const p of partes) {
    const r = detectarTipoEmoDesdeHeader(p);
    if (r.tipo) {
      if (!tipos.includes(r.tipo)) {
        tipos.push(r.tipo);
        labels.push(r.label || p);
      }
    } else {
      allMatched = false;
      break;
    }
  }
  if (!allMatched) {
    return { tipos: [], labels: [], titulo: raw };
  }
  return { tipos, labels, titulo: rightPart };
}

/**
 * Detecta si una hoja sigue el formato “vertical compacto con secciones
 * numeradas”: la primera columna lleva un número (1, 2, 3, …) que abre
 * cada bloque y las filas siguientes tienen el texto del examen + marca X.
 * Devuelve los índices de fila (0-based) de cada inicio de sección si hay
 * ≥ 2 secciones bien formadas; null en caso contrario.
 */
export function detectarFormatoSeccionesNumeradas(filas: string[][]): number[] | null {
  const inicios: number[] = [];
  for (let i = 0; i < filas.length; i++) {
    const r = filas[i] || [];
    const c0 = String(r[0] ?? '').trim();
    const c1 = String(r[1] ?? '').trim();
    if (/^\d{1,3}$/.test(c0) && c1.length >= 4) {
      inicios.push(i);
    }
  }
  if (inicios.length < 2) return null;
  let conMarcas = 0;
  for (let s = 0; s < inicios.length; s++) {
    const start = inicios[s] + 1;
    const end = s + 1 < inicios.length ? inicios[s + 1] : filas.length;
    for (let r = start; r < end; r++) {
      const row = filas[r] || [];
      if (row.some((c) => esMarcaActiva(String(c ?? '')))) {
        conMarcas++;
        break;
      }
    }
    if (conMarcas >= 2) break;
  }
  return conMarcas >= 2 ? inicios : null;
}

/**
 * Identifica las filas “título extra” (sin número en col 0) que aparecen
 * tras la última sección numerada y que abren un sub-bloque adicional.
 *
 * Una fila se considera “sección extra” si:
 *  - No tiene número en col 0.
 *  - Tiene texto descriptivo (≥ 4 chars).
 *  - No es una marca activa.
 *  - NO contiene un tipo EMO + título (formato "TIPO - X"): ése sería un
 *    sub-bloque dentro de la sección numerada anterior, no una sección
 *    propia. En cambio, si el texto es solo el tipo EMO puro
 *    ("REINCORPORACION"), sí lo tomamos como sección extra propia.
 *  - La siguiente fila no vacía contiene una marca (X/✓/Sí/1) o es un
 *    examen "spanned" (mismo texto duplicado con bullet).
 */
export function detectarSeccionesExtraSinNumero(
  filas: string[][],
  desdeFila: number,
  sheetRowNumbers?: number[]
): number[] {
  const out: number[] = [];
  // Si las filas vienen compactadas (sin vacías), la separación entre filas
  // se mide por el “salto” en el número de fila Excel original. Si no se
  // proveen `sheetRowNumbers`, asumimos que `filas` está sin filtrar y la
  // diferencia consecutiva siempre es 1.
  const sepConPrevia = (idx: number): number => {
    if (idx <= 0) return Number.POSITIVE_INFINITY;
    if (sheetRowNumbers && sheetRowNumbers[idx] != null && sheetRowNumbers[idx - 1] != null) {
      return sheetRowNumbers[idx]! - sheetRowNumbers[idx - 1]!;
    }
    const prev = filas[idx - 1] || [];
    return prev.some((c) => String(c ?? '').trim()) ? 1 : 2;
  };
  for (let i = desdeFila; i < filas.length; i++) {
    const r = filas[i] || [];
    if (!r.some((c) => String(c ?? '').trim())) continue;
    const c0 = String(r[0] ?? '').trim();
    if (/^\d+$/.test(c0)) continue;
    const txt = (r[1] ?? r[0] ?? '').trim();
    if (txt.length < 4) continue;
    if (esMarcaActiva(String(r[2] ?? r[r.length - 1] ?? ''))) continue;
    // Si el texto es "TIPO EMO - TÍTULO" (con separador), es un sub-bloque,
    // no una sección extra. En cambio, "TIPO EMO" puro (p. ej.
    // "REINCORPORACION") puede abrir una sección extra propia, pero solo
    // si está separada de la fila anterior por al menos una fila vacía
    // del Excel (gap ≥ 2). Así distinguimos:
    //   - "PRE OCUPACIONAL INICIO" justo debajo del header numerado
    //     (gap=1) → sub-bloque, no extra.
    //   - "REINCORPORACION" tras una fila en blanco (gap≥2) → extra.
    const parsed = parseEmoHeaderInline(txt);
    if (parsed.tipos.length > 0 && parsed.titulo.length > 0) continue;
    if (parsed.tipos.length > 0 && parsed.titulo.length === 0) {
      if (sepConPrevia(i) < 2) continue;
    }
    let nextDataRow = -1;
    for (let j = i + 1; j < Math.min(filas.length, i + 6); j++) {
      const rr = filas[j] || [];
      if (rr.some((c) => esMarcaActiva(String(c ?? '')))) {
        nextDataRow = j;
        break;
      }
      const hasText = rr.some((c) => String(c ?? '').trim());
      if (hasText) break;
    }
    if (nextDataRow > i) out.push(i);
  }
  return out;
}

/**
 * Resultado de etiquetar las sub-tablas de una hoja en formato vertical:
 * un par (`startRowSheet1Based`, `label`) por cada sub-bloque detectado.
 * `startRowSheet1Based` es el número de fila del Excel (1-based) de la
 * primera fila del sub-bloque (la del header del perfil), no la del
 * encabezado de sección.
 */
export type SubTablaEtiquetada = { startRowSheet1Based: number; label: string };

/**
 * Genera labels descriptivos para cada sub-bloque del formato vertical
 * compacto. Cada sub-bloque corresponde a un perfil y se etiqueta como:
 *
 *   "<TÍTULO DE SECCIÓN> · <Tipo EMO> · <NOTA>"
 *
 * Reglas:
 *  - Si la línea numerada de la sección NO contiene tipo EMO, su texto es
 *    el TÍTULO de la sección y los sub-bloques toman su tipo de la línea
 *    interna (p. ej. "PRE OCUPACIONAL INICIO"). La fila descriptiva
 *    inmediatamente debajo (si existe y no es vacía) se incluye como
 *    "NOTA" del perfil.
 *  - Si la línea numerada SÍ contiene tipo EMO ("PRE OCUPACIONAL - X"),
 *    el TÍTULO es lo que va después del separador y el tipo viene del
 *    prefijo. Cuando hay varios tipos ("TIPO + TIPO - X"), aparecen
 *    ambos en la etiqueta separados por "+" en el segmento de tipo.
 *
 * @param filas - Matriz de celdas de la hoja en orden.
 * @param sheetRowNumbers - (Opcional) número de fila Excel (1-based) que
 *   corresponde a `filas[i]`. Si se provee, `startRowSheet1Based` usa esos
 *   números reales (importante cuando `filas` viene compactado, sin
 *   filas vacías). Si se omite, asumimos `filas[i]` = fila `i+1` del Excel.
 */
export function derivarLabelsSubTablasFormatoVertical(
  filas: string[][],
  sheetRowNumbers?: number[]
): SubTablaEtiquetada[] {
  const indexToSheetRow = (idx: number): number =>
    sheetRowNumbers && sheetRowNumbers[idx] != null ? sheetRowNumbers[idx]! : idx + 1;
  const inicios = detectarFormatoSeccionesNumeradas(filas);
  if (!inicios) return [];
  const extras = detectarSeccionesExtraSinNumero(
    filas,
    inicios[inicios.length - 1] + 1,
    sheetRowNumbers
  );
  const puntos: Array<{ fila: number; numerado: boolean }> = [
    ...inicios.map((f) => ({ fila: f, numerado: true })),
    ...extras.map((f) => ({ fila: f, numerado: false })),
  ].sort((a, b) => a.fila - b.fila);

  const out: SubTablaEtiquetada[] = [];

  for (let s = 0; s < puntos.length; s++) {
    const start = puntos[s].fila;
    const end = s + 1 < puntos.length ? puntos[s + 1].fila : filas.length;
    const headerRow = filas[start] || [];
    const headerText = headerRow.slice(1).find((c) => (c ?? '').trim().length > 0) ?? headerRow[0] ?? '';
    const headerParsed = parseEmoHeaderInline(headerText);
    const tieneTituloGlobalPuro =
      headerParsed.tipos.length === 0 && headerParsed.titulo.length >= 4;
    const tituloGlobal = tieneTituloGlobalPuro
      ? headerParsed.titulo
      : headerParsed.titulo || headerText;

    type SubBloque = {
      headerIdx: number; // 0-based dentro de filas
      headerText: string;
      notaText: string;
      primerMarcaRowIdx: number;
    };
    const subBloques: SubBloque[] = [];
    let curHeaderIdx = -1;
    let curHeaderText = '';
    let curNotaText = '';
    let curHasMarca = false;
    let curPrimerMarca = -1;

    const flushSub = () => {
      if (curHeaderIdx >= 0 && curHasMarca) {
        subBloques.push({
          headerIdx: curHeaderIdx,
          headerText: curHeaderText,
          notaText: curNotaText,
          primerMarcaRowIdx: curPrimerMarca,
        });
      }
      curHeaderIdx = -1;
      curHeaderText = '';
      curNotaText = '';
      curHasMarca = false;
      curPrimerMarca = -1;
    };

    const RX_TOTAL = /^\s*(total|precio|sub[\s-]?total)\s+(sin|con)?\s*igv\b|^\s*total\s*$/i;
    for (let r = start + 1; r < end; r++) {
      const row = filas[r] || [];
      const tieneTexto = row.some((c) => (c ?? '').trim().length > 0);
      if (!tieneTexto) {
        flushSub();
        continue;
      }
      const conTexto = row.filter((c) => (c ?? '').trim().length > 0).map((c) => (c ?? '').trim());
      const textoSpanned =
        conTexto.length >= 2 && conTexto.every((c) => c === conTexto[0]) ? conTexto[0] : '';
      const textoPrincipal = (row.slice(1).find((c) => (c ?? '').trim()) ?? row[0] ?? '').trim();
      if (RX_TOTAL.test(textoPrincipal)) continue;

      const tieneMarca = row.some((c) => esMarcaActiva(String(c ?? '')));
      const esExamenSpanned = !!textoSpanned && /^\s*[*•·\-]/.test(textoSpanned);

      if (tieneMarca || esExamenSpanned) {
        if (curHeaderIdx < 0) {
          // Las filas de marcas comienzan inmediatamente después del header
          // de sección (sin sub-header propio): se asocian a la sección.
          curHeaderIdx = start;
          curHeaderText = headerText;
          curNotaText = '';
        }
        if (!curHasMarca) {
          curHasMarca = true;
          curPrimerMarca = r;
        }
      } else {
        if (curHeaderIdx < 0) {
          curHeaderIdx = r;
          curHeaderText = textoPrincipal;
        } else if (!curHasMarca && !curNotaText) {
          curNotaText = textoPrincipal;
        } else {
          flushSub();
          curHeaderIdx = r;
          curHeaderText = textoPrincipal;
        }
      }
    }
    flushSub();

    if (subBloques.length === 0) continue;

    const tiposDeSeccion = headerParsed.tipos;
    const labelsDeSeccion = headerParsed.labels;

    for (const sb of subBloques) {
      const sbParsed = parseEmoHeaderInline(sb.headerText);
      const tipos = sbParsed.tipos.length > 0 ? sbParsed.tipos : tiposDeSeccion;
      const tiposLabels = sbParsed.tipos.length > 0 ? sbParsed.labels : labelsDeSeccion;

      let nombre = '';
      if (tieneTituloGlobalPuro) {
        nombre = tituloGlobal;
      } else if (sbParsed.titulo) {
        nombre = sbParsed.titulo;
      } else {
        nombre = tituloGlobal || sb.headerText;
      }
      nombre = (nombre || '').replace(/\s+/g, ' ').trim();
      if (!nombre) nombre = sb.headerText;

      const partesLabel: string[] = [];
      if (nombre) partesLabel.push(nombre);
      if (tipos.length > 0) {
        const tipoTxt = tipos.length === 1 ? tiposLabels[0] : tiposLabels.join(' + ');
        // Evitar duplicar el segmento si el nombre ya es el mismo texto
        // (caso típico de secciones extra cuyo título es el propio tipo EMO,
        // p. ej. "REINCORPORACION").
        if (tipoTxt.toLowerCase().trim() !== nombre.toLowerCase().trim()) {
          partesLabel.push(tipoTxt);
        }
      }
      const notas: string[] = [];
      if (sbParsed.titulo && tieneTituloGlobalPuro && sbParsed.titulo !== nombre) {
        notas.push(sbParsed.titulo);
      }
      if (sb.notaText && sb.notaText !== nombre) notas.push(sb.notaText);
      if (notas.length > 0) partesLabel.push(notas.join(' · '));

      const label = partesLabel.filter(Boolean).join(' · ');
      // El startRow “público” es el de la primera fila del sub-bloque que
      // realmente arranca con texto (header del perfil) o, si la sección
      // arranca directo con marcas, el de la propia fila numerada.
      out.push({
        startRowSheet1Based: indexToSheetRow(sb.headerIdx),
        label,
      });
    }
  }

  return out;
}
