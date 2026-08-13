import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
import { esColumnaIndiceNumeracion } from '@/lib/columnaIndiceNumeracion';
import {
  candidatosBusquedaExamenDesdeTexto,
  elegirExamenCatalogoParaImport,
  type ExamenBusquedaRow,
} from '@/lib/resolverExamenesAdicionalesImport';
import { normalizarTextoExamenImport } from '@/utils/parseEmpleadosFile';
import { nombreExamenLegible } from '@/lib/items';
import type { TipoEmo } from '@/lib/items';
import type { PdfPerfilTabla } from '@/services/api';
import {
  detectarTipoEmoDesdeHeader,
  detectarTipoEmoDesdeContextoEncimaApilado,
  esMarcaActiva,
  parseEmoHeaderInline,
  detectarFormatoSeccionesNumeradas,
  detectarSeccionesExtraSinNumero,
} from '@/lib/protocoloSeccionesNumeradas';
import {
  esFormatoHudbayMultihoja,
  extraerPerfilesHudbay,
  esFormatoTranspuesto,
  extraerPerfilesTranspuesto,
  reescribirNombresPerfilesDesdeContexto,
  esFormatoMinsurMultitabla,
  extraerPerfilesMinsurMultitabla,
} from '@/lib/extraerPerfilesFormatosEspeciales';
import {
  extraerExamenesPrecioSinMarcaRowBlocks,
  extraerPerfilesGrillaEmoMarcasTextuales,
  extraerPerfilesMatrizEmoPerfilColumnas,
  extraerPerfilesMatrizTranspuestaSeccionesEmo,
  extraerPerfilesSeccionListaPrecio,
  esFormatoMatrizEmoPerfilColumnas,
  esValorMarcaTextual,
  fusionarPerfilesSuplementarios,
} from '@/lib/extraerPerfilesTabulasGenericas';

/** Examen propuesto dentro de un perfil del protocolo. Si `examen_id` está, vino del catálogo. */
export type PerfilProtocoloExamen = {
  texto_origen: string;
  examen_id: number | null;
  nombre: string;
  /**
   * Texto adicional con la "evaluación" o categoría del examen tal como vino del archivo
   * (p. ej. "Evaluación Médica Ocupacional", "Laboratorio Clínico"). Si el archivo no
   * trae esa columna queda vacío. Se usa solo para mostrarse al usuario.
   */
  evaluacion_origen?: string;
  /**
   * Especificación o detalle del examen tal como apareció en el Excel
   * (la columna "ESPECIFICACION" / "Descripción" / etc.). Útil para
   * almacenar cuando el archivo trae esta información extra.
   */
  especificacion_origen?: string;
  precio_base: number;
  /** Precio editable en el flujo de cotización (default 0, por examen). */
  precio_propuesto: number;
  /**
   * Si el archivo trae explícitamente un precio para este examen (columna PRECIO),
   * se guarda aquí para usarlo como sugerencia / default del precio_propuesto.
   */
  precio_archivo?: number | null;
};

/** Perfil detectado en el Excel de protocolo (1 por columna marcada con X). */
export type PerfilProtocoloPropuesto = {
  /** Identificador estable: tipo_emo + nombre normalizado. */
  key: string;
  /** Nombre de la pestaña Excel de origen (para ordenar/mostrar por pestaña). */
  sheet_name: string;
  /** Índice de pestaña dentro del workbook (0-based). */
  sheet_index: number;
  tipo_emo: TipoEmo | null;
  /** Texto crudo del tipo de EMO tal como aparece (p. ej. "PRE OCUPACIONAL"). */
  tipo_emo_label: string;
  /** Nombre del perfil tal como aparece en la columna (p. ej. "BÁSICO OFICINA"). */
  nombre: string;
  /**
   * Texto descriptivo asociado al perfil que NO forma parte del nombre ni del
   * tipo EMO (p. ej. "TRABAJADOR REGULAR (OPERATIVO / ADMINISTRATIVO)" o el
   * sub-grupo escrito después del guión en el header de sección). Opcional.
   */
  notas?: string | null;
  /** Lista de exámenes en el orden detectado. */
  examenes: PerfilProtocoloExamen[];
  /** Cuántos exámenes del Excel no se pudieron resolver contra catálogo. */
  examenes_sin_match: number;
  /** Sumatoria de precios base (catálogo) de los exámenes resueltos — referencia. */
  total_precio_base: number;
  /**
   * Total referencial leído desde la fila "PRECIO SIN IGV" de la columna del perfil
   * (cuando el archivo la trae). Se usa para mostrar discrepancias de control.
   */
  total_precio_archivo?: number | null;
};

/** Segmentos de header que son etiquetas de columna, no nombres de perfil. */
const SEGMENTO_ETIQUETA_COLUMNA_RX =
  /^\s*(valor\s+venta|valor\s+unitario|precio(\s+(unitario|sin\s+igv|de\s+lista|venta))?|descripci[oó]n|especificaci[oó]n|pruebas?\s+m[eé]dicas?|examen|examenes|categor[ií]a|tipo\s+de\s+examen)\s*$/i;

/**
 * Limpia el nombre del perfil quitando segmentos que son tipo EMO o
 * etiquetas de columna ("Valor venta", "Descripción", "Pruebas médicas",
 * etc.). Mantiene el resto sin reformatear.
 */
function nombrePerfilDesdeHeader(header: string): string {
  const partes = header.split(/\s*>\s*/).map((p) => p.trim()).filter(Boolean);
  if (partes.length === 0) return header.trim();
  const limpio = partes.filter((p) => {
    if (detectarTipoEmoDesdeHeader(p).tipo) return false;
    if (SEGMENTO_ETIQUETA_COLUMNA_RX.test(p)) return false;
    return true;
  });
  if (limpio.length > 0) return limpio.join(' · ');
  return partes.join(' · ');
}

/**
 * `true` cuando el header luce como una columna con un valor de perfil real
 * (contiene "PERFIL N:" o palabras típicas de perfiles). Se usa para filtrar
 * headers en formato matriz-de-precios donde muchas columnas son metadatos.
 */
function headerLuceComoColumnaDePerfil(header: string): boolean {
  const partes = header.split(/\s*>\s*/).map((p) => p.trim()).filter(Boolean);
  for (const p of partes) {
    if (/\bperfil\s*(\d+|[a-zA-Z])?\s*[:.-]/i.test(p)) return true;
    // También aceptamos segmentos etiquetados como "puesto:" o "grupo:".
    if (/^\s*(puesto|grupo|cargo)\s*[:.-]/i.test(p)) return true;
  }
  return false;
}

function normalizarKeyPerfil(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * `true` cuando el nombre del perfil es sólo un tipo EMO puro (o una
 * combinación de tipos EMO), sin información adicional que lo identifique.
 * Ejemplos: "PREOCUPACIONAL", "Periódico", "RETIRO", "INGRESO / ANUAL",
 * "PRE OCUPACIONAL". Estos son perfiles "placeholder" que el pipeline
 * genera cuando no encontró un nombre real y que deben ceder terreno a
 * los perfiles condicionales (con nombres como "Sólo soldadores",
 * "Manipuladores de Alimentos", etc.) cuando la grilla los ofrece.
 */
function nombrePerfilEsGenericoTipoEmo(nombre: string): boolean {
  const n = (nombre ?? '').trim();
  if (!n) return true;
  const norm = n
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!norm) return true;
  const palabras = norm.split(/\s+/).filter((p) => p.length >= 2);
  if (palabras.length === 0) return true;
  const emoWords = new Set([
    'pre',
    'preo',
    'preoc',
    'preocupacional',
    'preocupacionales',
    'ocupacional',
    'ocupacionales',
    'ingreso',
    'ingresos',
    'anual',
    'anuales',
    'periodico',
    'periodicos',
    'periodica',
    'periodicas',
    'retiro',
    'retiros',
    'visita',
    'visitas',
    'egreso',
    'egresos',
    'reincorporacion',
    'reincorporaciones',
    'rein',
    'salida',
  ]);
  return palabras.every((p) => emoWords.has(p));
}

function parsearNumeroMoneda(raw: string): number | null {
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
 * Extrae perfiles del formato vertical de secciones numeradas (típico de
 * LIMTECK). Soporta:
 *
 *  - Sección con título “puro” (sin tipo EMO en la línea numerada): cada
 *    sub-bloque debajo es un perfil cuyo nombre es el título de la
 *    sección y cuyo tipo viene del encabezado del sub-bloque.
 *  - Sección con tipo EMO en la línea numerada (“PRE OCUPACIONAL - X”):
 *    el nombre del perfil es lo que esté después del separador y el tipo
 *    se deduce del prefijo.
 *  - “TIPO + TIPO - NOMBRE”: crea un perfil por tipo, todos con el mismo
 *    nombre.
 *  - Notas: combinamos el sub-grupo después del guión (cuando aplique) y
 *    la fila inmediatamente debajo del header del sub-bloque (si existe
 *    y no contiene marca).
 *
 * Devuelve el número de perfiles añadidos (0 si el formato no aplica o no
 * produjo perfiles válidos).
 */
function extraerPerfilesFormatoSeccionesNumeradas(
  sheet: ExcelSheetLog,
  sheetIndex: number,
  perfilesMap: Map<string, PerfilProtocoloPropuesto>,
  textosPorPerfil: Map<string, Set<string>>,
  keysEstructurados: Set<string>
): number {
  const filasOrig = sheet.rows ?? [];
  if (!filasOrig.length) return 0;
  const filas: string[][] = filasOrig.map((r) =>
    (r ?? []).map((c) => String(c ?? '').replace(/\s+/g, ' ').trim())
  );
  const sheetRowNumbers = sheet.sheetRowNumbers;
  const inicios = detectarFormatoSeccionesNumeradas(filas);
  if (!inicios) return 0;

  const extras = detectarSeccionesExtraSinNumero(
    filas,
    inicios[inicios.length - 1] + 1,
    sheetRowNumbers
  );
  const puntos: { fila: number; numerado: boolean }[] = [
    ...inicios.map((f) => ({ fila: f, numerado: true })),
    ...extras.map((f) => ({ fila: f, numerado: false })),
  ].sort((a, b) => a.fila - b.fila);

  let creados = 0;
  for (let s = 0; s < puntos.length; s++) {
    const start = puntos[s].fila;
    const end = s + 1 < puntos.length ? puntos[s + 1].fila : filas.length;
    const headerRow = filas[start] || [];
    const headerText = headerRow.slice(1).find((c) => c.length > 0) ?? headerRow[0] ?? '';
    const headerParsed = parseEmoHeaderInline(headerText);

    type SubBloque = {
      headerIdx: number;
      headerText: string;
      notaText: string;
      // Cada elemento es (índice de fila, texto del examen explícito) — el
      // texto explícito permite manejar filas “spanned” (texto duplicado en
      // varias columnas) que representan exámenes pero sin marca X formal.
      marcas: Array<{ rowIdx: number; texto: string | null }>;
    };
    const subBloques: SubBloque[] = [];
    let curHeaderIdx = -1;
    let curHeaderText = '';
    let curNotaText = '';
    let curMarcas: SubBloque['marcas'] = [];

    const flushSubBloque = () => {
      if (curHeaderIdx >= 0 && curMarcas.length > 0) {
        subBloques.push({
          headerIdx: curHeaderIdx,
          headerText: curHeaderText,
          notaText: curNotaText,
          marcas: curMarcas,
        });
      }
      curHeaderIdx = -1;
      curHeaderText = '';
      curNotaText = '';
      curMarcas = [];
    };

    // Texto que NO debe tomarse en cuenta (resúmenes/totales y similares).
    const RX_TOTAL_RESUMEN = /^\s*(total|precio|sub[\s-]?total)\s+(sin|con)?\s*igv\b|^\s*total\s*$/i;

    for (let r = start + 1; r < end; r++) {
      const row = filas[r] || [];
      const tieneTexto = row.some((c) => c.length > 0);
      if (!tieneTexto) {
        flushSubBloque();
        continue;
      }
      const conTexto = row.filter((c) => c.length > 0);
      const textoSpanned =
        conTexto.length >= 2 && conTexto.every((c) => c === conTexto[0]) ? conTexto[0] : '';
      const textoPrincipal =
        row.slice(1).find((c) => c.length > 0) ?? row[0] ?? '';

      // Filas “de resumen de precio” se ignoran totalmente.
      if (RX_TOTAL_RESUMEN.test(textoPrincipal)) continue;

      const tieneMarca = row.some((c) => esMarcaActiva(c));
      // Una fila es “examen spanned” si su texto está duplicado en ≥ 2
      // columnas y comienza con un bullet típico de listado de exámenes
      // (asterisco, bullet, guión). En ese caso es un examen sin “X”
      // explícita (Excel a veces hace esto al combinar celdas).
      const esExamenSpanned = !!textoSpanned && /^\s*[*•·\-]/.test(textoSpanned);

      if (tieneMarca || esExamenSpanned) {
        if (curHeaderIdx < 0) {
          curHeaderIdx = start;
          curHeaderText = headerText;
          curNotaText = '';
        }
        const textoExamen = (() => {
          if (tieneMarca) {
            const marcaIdx = row.findIndex((c) => esMarcaActiva(c));
            return (
              row
                .map((c, i) => (i === marcaIdx ? '' : c))
                .find((c) => c && c.length >= 2) ?? null
            );
          }
          return textoSpanned || null;
        })();
        curMarcas.push({ rowIdx: r, texto: textoExamen });
      } else {
        const txt = textoPrincipal;
        if (curHeaderIdx < 0) {
          curHeaderIdx = r;
          curHeaderText = txt;
        } else if (curMarcas.length === 0 && !curNotaText) {
          curNotaText = txt;
        } else {
          flushSubBloque();
          curHeaderIdx = r;
          curHeaderText = txt;
        }
      }
    }
    flushSubBloque();

    if (subBloques.length === 0) continue;

    const tieneTituloGlobalPuro =
      headerParsed.tipos.length === 0 && headerParsed.titulo.length >= 4;
    const tituloGlobal = tieneTituloGlobalPuro
      ? headerParsed.titulo
      : headerParsed.titulo || headerText;
    const tiposDeSeccion = headerParsed.tipos;

    for (const sb of subBloques) {
      const sbParsed = parseEmoHeaderInline(sb.headerText);
      let nombrePerfil = '';
      if (tieneTituloGlobalPuro) {
        nombrePerfil = tituloGlobal;
      } else if (sbParsed.titulo) {
        nombrePerfil = sbParsed.titulo;
      } else {
        nombrePerfil = tituloGlobal || sb.headerText;
      }
      nombrePerfil = nombrePerfil.replace(/\s+/g, ' ').trim();
      if (!nombrePerfil) continue;

      let tiposAplicables: TipoEmo[] = [];
      let labelsAplicables: string[] = [];
      if (sbParsed.tipos.length > 0) {
        tiposAplicables = sbParsed.tipos;
        labelsAplicables = sbParsed.labels;
      } else if (tiposDeSeccion.length > 0) {
        tiposAplicables = tiposDeSeccion;
        labelsAplicables = headerParsed.labels;
      }
      const noTipo = tiposAplicables.length === 0;

      const notas: string[] = [];
      if (sbParsed.titulo && tieneTituloGlobalPuro && sbParsed.titulo !== nombrePerfil) {
        notas.push(sbParsed.titulo);
      }
      if (sb.notaText && sb.notaText !== nombrePerfil) notas.push(sb.notaText);
      const notasFinal = notas.length > 0 ? notas.join(' · ') : null;

      const examenes: Array<{ texto: string }> = [];
      for (const m of sb.marcas) {
        const txt = (m.texto ?? '').trim();
        if (txt && txt.length >= 2) examenes.push({ texto: txt });
      }
      if (examenes.length === 0) continue;

      const targetTipos: Array<{ tipo: TipoEmo | null; label: string }> = noTipo
        ? [{ tipo: null, label: 'Otro' }]
        : tiposAplicables.map((t, i) => ({ tipo: t, label: labelsAplicables[i] || t }));

      for (const tt of targetTipos) {
        const key = `${sheet.sheetName}|${tt.tipo ?? 'OTRO'}|${normalizarKeyPerfil(nombrePerfil)}|${notasFinal ?? ''}`;
        let perfil = perfilesMap.get(key);
        const esNuevo = !perfil;
        keysEstructurados.add(key);
        if (!perfil) {
          perfil = {
            key,
            sheet_name: sheet.sheetName,
            sheet_index: sheetIndex,
            tipo_emo: tt.tipo,
            tipo_emo_label: tt.label,
            nombre: nombrePerfil,
            notas: notasFinal,
            examenes: [],
            examenes_sin_match: 0,
            total_precio_base: 0,
            total_precio_archivo: null,
          };
          perfilesMap.set(key, perfil);
          textosPorPerfil.set(key, new Set());
        }
        const vistos = textosPorPerfil.get(key)!;
        for (const ex of examenes) {
          const norm = normalizarTextoExamenImport(ex.texto);
          if (!norm || vistos.has(norm)) continue;
          vistos.add(norm);
          perfil.examenes.push({
            texto_origen: ex.texto,
            examen_id: null,
            nombre: ex.texto,
            precio_base: 0,
            precio_propuesto: 0,
            precio_archivo: null,
          });
        }
        if (esNuevo && perfil.examenes.length > 0) creados++;
      }
    }
  }
  return creados;
}

/**
 * Fallback genérico para plantillas compactas en formato vertical:
 * - filas con marca (X/✓/Sí/1) => examen activo del perfil actual
 * - filas sin marca => actualizan contexto (tipo EMO / nombre de perfil)
 *
 * No depende de textos fijos de cliente; solo de patrones de marcas y continuidad.
 */
function extraerPerfilesDesdeFilasMarcadas(
  sheet: ExcelSheetLog,
  sheetIndex: number,
  perfilesMap: Map<string, PerfilProtocoloPropuesto>,
  textosPorPerfil: Map<string, Set<string>>
): void {
  const filas = sheet.rows ?? [];
  if (!filas.length) return;

  let tipoActual: TipoEmo | null = null;
  let tipoLabelActual = '';
  let nombrePerfilActual = '';

  for (const row of filas) {
    const cells = row.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim());
    if (!cells.some(Boolean)) continue;
    const marcaIdx = cells.findIndex((c) => esMarcaActiva(c));
    const textosNoMarca = cells.filter((c, i) => i !== marcaIdx && c);
    const primerTexto = textosNoMarca[0] ?? '';
    if (!primerTexto) continue;

    if (marcaIdx >= 0) {
      if (!nombrePerfilActual) continue;
      const key = `${sheet.sheetName}|${tipoActual ?? 'OTRO'}|${normalizarKeyPerfil(nombrePerfilActual)}`;
      let perfil = perfilesMap.get(key);
      if (!perfil) {
        perfil = {
          key,
          sheet_name: sheet.sheetName,
          sheet_index: sheetIndex,
          tipo_emo: tipoActual,
          tipo_emo_label: tipoLabelActual || (tipoActual ?? 'OTRO'),
          nombre: nombrePerfilActual,
          examenes: [],
          examenes_sin_match: 0,
          total_precio_base: 0,
          total_precio_archivo: null,
        };
        perfilesMap.set(key, perfil);
        textosPorPerfil.set(key, new Set());
      }
      const textoNorm = normalizarTextoExamenImport(primerTexto);
      if (!textoNorm) continue;
      const vistos = textosPorPerfil.get(key)!;
      if (vistos.has(textoNorm)) continue;
      vistos.add(textoNorm);
      perfil.examenes.push({
        texto_origen: primerTexto,
        examen_id: null,
        nombre: primerTexto,
        precio_base: 0,
        precio_propuesto: 0,
        precio_archivo: null,
      });
      continue;
    }

    const { tipo, label } = detectarTipoEmoDesdeHeader(primerTexto);
    if (tipo) {
      tipoActual = tipo;
      tipoLabelActual = label || primerTexto;
      continue;
    }

    // Candidata a fila de perfil cuando repite etiqueta en más de una celda
    // o cuando viene inmediatamente después del tipo EMO.
    const repetido = textosNoMarca.length >= 2 && textosNoMarca.some((t) => t === primerTexto);
    if (repetido || (tipoActual != null && primerTexto.length >= 3)) {
      nombrePerfilActual = primerTexto;
    }
  }
}

/**
 * Formato "matriz de precios por perfil": la hoja lista exámenes por fila y
 * tiene una columna por perfil (con el precio de ese examen en ese perfil).
 * El nombre del perfil suele venir en la fila superior a la de encabezados
 * ("PERFIL 02: CHOFER", "PERFIL 03: …") y las celdas contienen precios
 * (números, "S/ 5.00") o marcadores de exclusión ("-", "N.A", "N/A", vacío).
 *
 * Este parser corre como fallback cuando los detectores basados en marcas X
 * no encontraron perfiles. Extrae perfiles a partir de los headers que
 * contienen el patrón "PERFIL X:" y añade cada examen cuyo valor en esa
 * columna sea un precio válido.
 */
function extraerPerfilesDesdeMatrizPrecios(
  sheet: ExcelSheetLog,
  sheetIndex: number,
  perfilesMap: Map<string, PerfilProtocoloPropuesto>,
  textosPorPerfil: Map<string, Set<string>>,
  keysEstructurados: Set<string>
): number {
  const headers = sheet.headers ?? [];
  if (headers.length < 3) return 0;

  // Identifica columnas cuyo header contiene "PERFIL X" o el nombre viene
  // separado con `>` (multinivel). Extrae el nombre del perfil (todo lo que
  // sigue al "PERFIL") como texto legible.
  const perfilCols: Array<{ colIdx: number; nombrePerfil: string }> = [];
  for (let i = 0; i < headers.length; i++) {
    const h = String(headers[i] ?? '').trim();
    if (!h) continue;
    const partes = h.split('>').map((s) => s.trim()).filter(Boolean);
    // El nombre del perfil suele ser el primer segmento que contenga "PERFIL X".
    const perfilSeg = partes.find((s) => /\bperfil\s*\d/i.test(s));
    if (!perfilSeg) continue;
    perfilCols.push({ colIdx: i, nombrePerfil: perfilSeg });
  }
  if (perfilCols.length < 2) return 0;

  // Todas las demás columnas son candidatas a "descripción del examen".
  const nonPerfilCols = headers
    .map((_, i) => i)
    .filter((i) => !perfilCols.some((p) => p.colIdx === i));
  if (nonPerfilCols.length === 0) return 0;

  // Convención SUNARP-like: primera columna = categoría/evaluación,
  // segunda = descripción del examen. Si sólo hay una, la usamos como texto
  // del examen (evaluación).
  const idxEval = nonPerfilCols[0];
  const idxDesc = nonPerfilCols.length > 1 ? nonPerfilCols[1] : -1;

  const parts = (v: string) => v.split('>').map((s) => s.trim()).filter(Boolean);
  const cellFinal = (v: string) => {
    const p = parts(v);
    return p.length > 0 ? p[p.length - 1] : '';
  };

  const esCeldaExclusion = (raw: string): boolean => {
    const v = raw.trim().toLowerCase().replace(/\s+/g, '');
    if (!v) return true;
    if (v === '-' || v === '—' || v === '–') return true;
    if (v === 'n.a' || v === 'na' || v === 'n/a' || v === 'nc') return true;
    if (v === '0' || v === '0.00' || v === '0.0') return true;
    return false;
  };

  const esFilaMetadato = (evalText: string, descText: string): boolean => {
    const t = `${evalText} ${descText}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!t.trim()) return true;
    if (t.includes('total valor venta')) return true;
    if (t.includes('precio total por protocolo')) return true;
    if (t.includes('total por protocolo')) return true;
    if (/\bigv\s*\(?\s*18/.test(t)) return true;
    if (/^\s*condicionante\s*$/.test(evalText.toLowerCase())) return true;
    if (/^\s*(total|subtotal)\s*$/.test(evalText.toLowerCase())) return true;
    if (/^\s*(total|subtotal)\s*$/.test(descText.toLowerCase())) return true;
    return false;
  };

  let creados = 0;
  let currentEval = '';
  const emoDesdeHoja = detectarTipoEmoDesdeHeader(sheet.sheetName);

  for (const rowObj of sheet.tableRows ?? []) {
    const rowValueAt = (colIdx: number): string => {
      const key = headers[colIdx];
      if (!key) return '';
      return String(rowObj[key] ?? '').trim();
    };

    const evalText = idxEval >= 0 ? rowValueAt(idxEval) : '';
    const descText = idxDesc >= 0 ? rowValueAt(idxDesc) : '';

    if (esFilaMetadato(evalText, descText)) continue;
    if (evalText) currentEval = evalText;

    const nombreExamen = descText || evalText || currentEval;
    if (!nombreExamen || nombreExamen.length < 3) continue;

    for (const { colIdx, nombrePerfil } of perfilCols) {
      const raw = rowValueAt(colIdx);
      if (esCeldaExclusion(raw)) continue;

      const precio = parsearNumeroMoneda(raw);
      // Guardamos el valor incluso cuando no fue parseable como número
      // (por ejemplo, "SI" o "INCLUIDO"), tratándolo como examen incluido
      // sin precio de archivo específico.
      const precioArchivo = precio != null && precio > 0 ? precio : null;

      const { tipo: tipoHdr, label: labelHdr } = detectarTipoEmoDesdeHeader(nombrePerfil);
      const tipo = tipoHdr ?? emoDesdeHoja.tipo;
      const label = labelHdr || emoDesdeHoja.label;
      const nombreLimpio = nombrePerfilDesdeHeader(nombrePerfil).trim() || nombrePerfil;
      const key = `${sheet.sheetName}|${tipo ?? 'OTRO'}|${normalizarKeyPerfil(nombreLimpio)}`;

      let perfil = perfilesMap.get(key);
      if (!perfil) {
        perfil = {
          key,
          sheet_name: sheet.sheetName,
          sheet_index: sheetIndex,
          tipo_emo: tipo,
          tipo_emo_label: label || (tipo ?? 'OTRO'),
          nombre: nombreLimpio,
          examenes: [],
          examenes_sin_match: 0,
          total_precio_base: 0,
          total_precio_archivo: null,
        };
        perfilesMap.set(key, perfil);
        textosPorPerfil.set(key, new Set());
        keysEstructurados.add(key);
        creados += 1;
      }

      const evalCell = cellFinal(currentEval || evalText);
      const descCell = cellFinal(descText);
      const textoKey = `${normalizarTextoExamenImport(evalCell)}||${normalizarTextoExamenImport(descCell || nombreExamen)}`;
      const vistos = textosPorPerfil.get(key)!;
      if (vistos.has(textoKey)) continue;
      vistos.add(textoKey);

      const nombreVisible = descCell || evalCell || nombreExamen;
      perfil.examenes.push({
        texto_origen: nombreVisible,
        examen_id: null,
        nombre: nombreVisible,
        evaluacion_origen: evalCell || undefined,
        especificacion_origen: descCell || undefined,
        precio_base: precioArchivo ?? 0,
        precio_propuesto: precioArchivo ?? 0,
        precio_archivo: precioArchivo,
      });
    }
  }

  return creados;
}

/** Extrae perfiles propuestos del protocolo Excel sin resolver catálogo (paso 1). */
/**
 * Hoja de programación con columnas «PERFIL > …» y marcas X por trabajador
 * (sin matriz de exámenes). Crea un perfil por columna con al menos una X.
 */
function extraerPerfilesDesdeProgramacionColumnasPerfil(
  sheet: ExcelSheetLog,
  sheetIndex: number,
  perfilesMap: Map<string, PerfilProtocoloPropuesto>,
  keysEstructurados: Set<string>
): number {
  const headers = (sheet.headers ?? []).filter((h) => /\bperfil\b/i.test(String(h)));
  if (headers.length === 0) return 0;
  let creados = 0;
  for (const header of headers) {
    const tieneMarca = (sheet.tableRows ?? []).some((r) =>
      esMarcaActiva(String(r[header] ?? ''))
    );
    if (!tieneMarca) continue;
    const { tipo, label } = detectarTipoEmoDesdeHeader(header);
    const partesHeader = String(header)
      .split(/\s*>\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    const nombrePerfil =
      (partesHeader.length >= 2
        ? partesHeader[partesHeader.length - 1]
        : nombrePerfilDesdeHeader(header)
      )?.trim() ?? '';
    if (!nombrePerfil) continue;
    const key = `${sheet.sheetName}|${tipo ?? 'OTRO'}|${normalizarKeyPerfil(nombrePerfil)}`;
    if (perfilesMap.has(key)) continue;
    perfilesMap.set(key, {
      key,
      sheet_name: sheet.sheetName,
      sheet_index: sheetIndex,
      tipo_emo: tipo,
      tipo_emo_label: label || (tipo ?? 'OTRO'),
      nombre: nombrePerfil,
      examenes: [],
      examenes_sin_match: 0,
      total_precio_base: 0,
      total_precio_archivo: null,
    });
    keysEstructurados.add(key);
    creados += 1;
  }
  return creados;
}

/**
 * Enumera los headers del sheet que parecen una columna-perfil
 * (descarta TIPO DE EXAMEN, EVALUACIÓN, DESCRIPCIÓN, PRECIO y col_N
 * placeholders). Replica el filtrado de `activeColIdx` en
 * `buildRowBlocks` para mantenerse alineados.
 */
function enumerarHeadersPerfilDeSheet(sheet: ExcelSheetLog): string[] {
  const rawHeaders = (sheet.headers ?? []).filter((h): h is string => !!h);
  // Detectar duplicados por "sufijo corto" (parte después del último `>`).
  // Cuando el extractor de Excel encuentra una celda merged grande (p.ej.
  // el título del archivo), termina añadiéndola como prefijo de algunos
  // headers — apareciendo así dos versiones de la misma columna: una
  // limpia ("PRUEBA BASC") y otra con prefijo ("PROTOCOLO ... > PRUEBA
  // BASC"). En ese caso preferimos siempre la versión más corta.
  const sufijoMasCorto = new Map<string, string>();
  for (const h of rawHeaders) {
    const sufijo = h.split('>').pop()!.trim().toLowerCase();
    if (!sufijo) continue;
    const actual = sufijoMasCorto.get(sufijo);
    if (!actual || h.length < actual.length) sufijoMasCorto.set(sufijo, h);
  }
  // Cuando la hoja tiene columnas "PERFIL X:" (formato matriz de precios),
  // preferimos SOLO esas y descartamos el ruido (celdas de descripción, texto
  // del destinatario, etc.). Si ninguna columna cumple ese patrón, caemos al
  // heurístico genérico.
  const hayColumnasDePerfilExplicitas = rawHeaders.some(headerLuceComoColumnaDePerfil);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const h of rawHeaders) {
    const norm = h.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!norm) continue;
    if (norm.includes('tipo de examen')) continue;
    if (norm.includes('evaluación') || norm.includes('evaluacion')) continue;
    if (norm.includes('descripción') || norm.includes('descripcion')) continue;
    if (norm.includes('especificación') || norm.includes('especificacion')) continue;
    // Filtrar columnas que después del último `>` son etiquetas de columna
    // ("Valor venta", "Pruebas médicas", etc.) sin nada útil detrás.
    if (
      /(^|\s|>)\s*(valor\s+venta|valor\s+unitario|pruebas?\s+medicas?|categor[ií]a)\s*($|>)/.test(norm)
    ) {
      // Sólo descartar cuando NO haya un segmento de perfil en el mismo header.
      if (!headerLuceComoColumnaDePerfil(h)) continue;
    }
    if (/(^|\s|>)\s*precio(\s+(unitario|sin\s+igv|venta|de\s+lista))?\s*($|>)/.test(norm)) continue;
    if (norm.startsWith('col_')) continue;
    // El separador " · " es introducido por el extractor cuando concatena
    // varias celdas (merged/duplicadas). Un header de perfil real proviene
    // de UNA celda y nunca contiene ese separador; sí lo tienen títulos
    // largos del archivo y disambiguaciones sintéticas " · N".
    if (/\s·\s/.test(h)) continue;
    // Si existe otra versión con el MISMO sufijo (parte después del último
    // `>`) y más corta, ésta es ruido del prefijo del título → descartar.
    const sufijo = h.split('>').pop()!.trim().toLowerCase();
    if (esColumnaIndiceNumeracion(sufijo) || esColumnaIndiceNumeracion(h)) continue;
    const masCorto = sufijoMasCorto.get(sufijo);
    if (masCorto && masCorto !== h) continue;
    // En hojas con "PERFIL X:" explícitos, sólo enumeramos esas columnas.
    // El resto son metadatos (dirigido, fechas, RUC, categorías…) que no
    // deben convertirse en perfiles fantasma.
    if (hayColumnasDePerfilExplicitas && !headerLuceComoColumnaDePerfil(h)) continue;
    if (seen.has(h)) continue;
    seen.add(h);
    out.push(h);
  }
  return out;
}

/** Hoja de programación que también trae columnas PERFIL / marcas X (asignación por empleado). */
function hojaProgramacionConColumnasPerfil(sheet: ExcelSheetLog): boolean {
  const headers = sheet.headers ?? [];
  if (headers.some((h) => /\bperfil\b/i.test(String(h)))) return true;
  for (const block of sheet.rowBlocks ?? []) {
    for (const row of block.rows) {
      if (row.activos?.some((h) => /\bperfil\b/i.test(String(h)))) return true;
    }
  }
  return false;
}

export function extraerPerfilesProtocoloCotizacion(
  sheets: ExcelSheetLog[]
): PerfilProtocoloPropuesto[] {
  // Atajo para el patrón HUDBAY (varias hojas con headers apilados
  // sexo × EMPO/EMOA/EMOR + costo). El extractor "genérico" abajo confunde
  // las columnas de costo con nombres de examen, así que si detectamos
  // este layout, delegamos a un extractor dedicado y devolvemos ya el
  // resultado limpio, sin correr el pipeline principal (evitando "ruido").
  if (esFormatoHudbayMultihoja(sheets)) {
    const perfiles = extraerPerfilesHudbay(sheets)
      .filter((p) => p.examenes.length > 0)
      .sort((a, b) => {
        if (a.sheet_index !== b.sheet_index) return a.sheet_index - b.sheet_index;
        if (a.tipo_emo === b.tipo_emo) return a.nombre.localeCompare(b.nombre);
        if (a.tipo_emo == null) return 1;
        if (b.tipo_emo == null) return -1;
        return a.tipo_emo.localeCompare(b.tipo_emo);
      });
    if (perfiles.length > 0) return perfiles;
  }

  // Atajo para el patrón "matriz transpuesta" (BEAR CREEK y similares):
  // filas = perfiles, columnas = exámenes con precios, filas separadoras
  // por tipo EMO ("Evaluación Pre Ocupacional", "Periódica", "Retiro").
  // Se corre ANTES del atajo MINSUR porque el detector de "múltiples
  // sub-tablas apiladas" da falsos positivos con este layout (las tres
  // secciones EMO parecen sub-tablas independientes).
  {
    const perfilesMatriz: PerfilProtocoloPropuesto[] = [];
    for (let i = 0; i < sheets.length; i++) {
      const s = sheets[i]!;
      if (s.sheetKind === 'vigencia' || s.sheetKind === 'criterios' || s.sheetKind === 'parametros') {
        continue;
      }
      perfilesMatriz.push(...extraerPerfilesMatrizTranspuestaSeccionesEmo(s, i));
    }
    if (perfilesMatriz.length > 0) {
      return perfilesMatriz.sort((a, b) => {
        if (a.sheet_index !== b.sheet_index) return a.sheet_index - b.sheet_index;
        if (a.nombre !== b.nombre) return a.nombre.localeCompare(b.nombre);
        if (a.tipo_emo === b.tipo_emo) return 0;
        if (a.tipo_emo == null) return 1;
        if (b.tipo_emo == null) return -1;
        return String(a.tipo_emo).localeCompare(String(b.tipo_emo));
      });
    }
  }

  // Atajo para el patrón MINSUR / MARCOBRE (una sola hoja con muchas
  // sub-tablas apiladas: PERFIL GENERAL, EVALUACIÓN ADICIONAL,
  // CONDUCTORES, MANIPULADORES DE ALIMENTOS, METALES PESADOS, VISITA,
  // EXÁMENES CONDICIONALES). El extractor genérico sólo veía la
  // primera sub-tabla; este delegado arma un perfil por cada bloque.
  if (esFormatoMinsurMultitabla(sheets)) {
    const perfiles = extraerPerfilesMinsurMultitabla(sheets)
      .filter((p) => p.examenes.length > 0)
      .sort((a, b) => {
        if (a.sheet_index !== b.sheet_index) return a.sheet_index - b.sheet_index;
        if (a.nombre !== b.nombre) return a.nombre.localeCompare(b.nombre);
        if (a.tipo_emo === b.tipo_emo) return 0;
        if (a.tipo_emo == null) return 1;
        if (b.tipo_emo == null) return -1;
        return String(a.tipo_emo).localeCompare(String(b.tipo_emo));
      });
    if (perfiles.length > 0) return perfiles;
  }

  const perfilesMap = new Map<string, PerfilProtocoloPropuesto>();
  const textosPorPerfil = new Map<string, Set<string>>();
  // Llaves de perfiles que provienen de parsers estructurados (rowBlocks o
  // secciones numeradas). Estos no se filtran por “1 examen sin tipo EMO”
  // porque sabemos que la procedencia es confiable.
  const keysEstructurados = new Set<string>();
  // Subconjunto: perfiles "vacíos por diseño" creados al enumerar las
  // columnas-perfil del header del sheet (sin marcas en el archivo). Estos
  // sí pueden quedar con 0 exámenes y se conservan para mostrarse como
  // aviso en la UI ("perfiles del archivo sin exámenes marcados").
  const keysVaciosDelHeader = new Set<string>();

  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const sheet = sheets[sheetIndex]!;
    if (
      sheet.sheetKind === 'vigencia' ||
      sheet.sheetKind === 'criterios' ||
      sheet.sheetKind === 'parametros' ||
      // PROGRAMACION pura (solo empleados/fechas) se omite; si trae columnas
      // PERFIL con marcas X (COPEINCA / asignación por trabajador) sí se procesa.
      (sheet.sheetKind === 'programacion' && !hojaProgramacionConColumnasPerfil(sheet))
    ) {
      continue;
    }
    const perfilesAntes = perfilesMap.size;
    // Mapa: nombre de columna/header -> total de esa columna según fila "PRECIO SIN IGV".
    const totalPerfilPorHeader = new Map<string, number>();
    const primeraCol = sheet.headers[0];
    if (primeraCol && sheet.tableRows?.length) {
      const filaTotal = sheet.tableRows.find((r) => {
        const marker = String(r[primeraCol] ?? '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
        return marker.includes('precio sin igv');
      });
      if (filaTotal) {
        for (const h of sheet.headers) {
          const n = parsearNumeroMoneda(String(filaTotal[h] ?? ''));
          if (n != null && n > 0) totalPerfilPorHeader.set(h, n);
        }
      }
    }

    for (const block of sheet.rowBlocks ?? []) {
      for (const row of block.rows) {
        if (!row.activos?.length) continue;
        const partEval = (row.evaluacion ?? '').trim();
        const partDesc = (row.descripcion ?? '').trim();
        // Para el matching contra catálogo, preferimos la especificación cuando
        // existe (suele ser el nombre real del examen). Si no hay especificación,
        // caemos a la evaluación.
        let textoResolver = '';
        if (partDesc.length >= 4) textoResolver = partDesc;
        else if (partEval && partDesc) textoResolver = `${partEval} — ${partDesc}`;
        else textoResolver = partEval || partDesc;
        textoResolver = textoResolver.replace(/\s+/g, ' ').trim();
        if (textoResolver.length < 2) continue;

        // Nombre que se muestra al usuario: combina evaluación y especificación
        // cuando ambas existen y son distintas (ej.
        //   "Evaluación Musculo esquelética — Formato Anexo 16 del DS 024-2016").
        // Esto evita que dos exámenes diferentes con la misma especificación se
        // colapsen visual y lógicamente en el mismo registro.
        let nombreVisible = textoResolver;
        if (partEval && partDesc) {
          const evN = normalizarTextoExamenImport(partEval);
          const dsN = normalizarTextoExamenImport(partDesc);
          // Categoría de columna GF ("SIN CATEGORÍA", "Laboratorio"…) no forma
          // parte del nombre del examen.
          const evalEsCategoria =
            /^sin\s+categor/.test(evN) ||
            /^categor/.test(evN) ||
            /^descripci[oó]n\s+general$/.test(evN) ||
            (/^(laboratorio|triaje|oftalmolog|audiolog|radiolog|psicolog|odontolog|cardiolog)/.test(
              evN
            ) &&
              evN.length < 48);
          if (evalEsCategoria) {
            nombreVisible = partDesc;
          } else if (evN && dsN && evN !== dsN && !dsN.includes(evN)) {
            nombreVisible = `${partEval} — ${partDesc}`;
          }
        }

        const precioArchivo =
          row.precioArchivo != null && row.precioArchivo > 0 ? row.precioArchivo : null;

        // Fallback: cuando el header del perfil no informa el tipo de EMO
        // (p. ej. "PERFIL 1: ADMINISTRATIVO"), intentamos derivarlo del nombre
        // de la hoja ("PRE OCUPACIONAL", "PERIODICO", "RETIRO", etc.).
        const emoDesdeHoja = detectarTipoEmoDesdeHeader(sheet.sheetName);
        for (const headerActivo of row.activos) {
          const { tipo: tipoHdr, label: labelHdr } = detectarTipoEmoDesdeHeader(headerActivo);
          const tipo = tipoHdr ?? emoDesdeHoja.tipo;
          const label = labelHdr || emoDesdeHoja.label;
          const nombrePerfil = nombrePerfilDesdeHeader(headerActivo).trim();
          if (!nombrePerfil) continue;
          const tipoLabel = label || (tipo ?? 'OTRO');
          const key = `${sheet.sheetName}|${tipo ?? 'OTRO'}|${normalizarKeyPerfil(nombrePerfil)}`;

          let perfil = perfilesMap.get(key);
          if (!perfil) {
            perfil = {
              key,
              sheet_name: sheet.sheetName,
              sheet_index: sheetIndex,
              tipo_emo: tipo,
              tipo_emo_label: tipoLabel,
              nombre: nombrePerfil,
              examenes: [],
              examenes_sin_match: 0,
              total_precio_base: 0,
              total_precio_archivo: totalPerfilPorHeader.get(headerActivo) ?? null,
            };
            perfilesMap.set(key, perfil);
            textosPorPerfil.set(key, new Set());
          }

          const textosVistos = textosPorPerfil.get(key)!;
          // La clave de deduplicación es (evaluación + especificación), no solo
          // la especificación, para no perder filas que comparten el mismo texto
          // de descripción pero pertenecen a evaluaciones distintas (caso real:
          // "Formato Anexo 16 del DS 024-2016" aparece para varias evaluaciones).
          const textoKey = `${normalizarTextoExamenImport(partEval)}||${normalizarTextoExamenImport(partDesc || textoResolver)}`;
          if (textosVistos.has(textoKey)) continue;
          textosVistos.add(textoKey);

          perfil.examenes.push({
            texto_origen: textoResolver,
            examen_id: null,
            nombre: nombreVisible,
            evaluacion_origen: partEval || undefined,
            especificacion_origen: partDesc || undefined,
            precio_base: precioArchivo ?? 0,
            precio_propuesto: precioArchivo ?? 0,
            precio_archivo: precioArchivo,
          });
        }
      }
    }

    extraerExamenesPrecioSinMarcaRowBlocks(
      sheet,
      sheetIndex,
      perfilesMap,
      textosPorPerfil
    );

    // Fallback para formatos compactos donde rowBlocks no logra reconocer
    // columnas de evaluación/descripción, pero sí existen filas marcadas.
    // Antes de caer al fallback genérico, intentamos el parser específico de
    // “secciones numeradas verticales” (LIMTECK y similares); si la hoja
    // sigue ese formato, los perfiles salen mejor estructurados (con notas).
    if (perfilesMap.size === perfilesAntes) {
      const conSecciones = extraerPerfilesFormatoSeccionesNumeradas(
        sheet,
        sheetIndex,
        perfilesMap,
        textosPorPerfil,
        keysEstructurados
      );
      if (conSecciones === 0) {
        extraerPerfilesDesdeFilasMarcadas(sheet, sheetIndex, perfilesMap, textosPorPerfil);
      }
    }

    // Último fallback: formato "matriz de precios por perfil en columnas".
    // Muchas propuestas comerciales (SUNARP, MINSA, etc.) usan una columna
    // por perfil con precios en cada fila de examen. Si los detectores
    // anteriores no encontraron perfiles, este parser mira los headers en
    // busca de columnas "PERFIL X: …" y lee sus precios.
    if (perfilesMap.size === perfilesAntes) {
      extraerPerfilesDesdeMatrizPrecios(
        sheet,
        sheetIndex,
        perfilesMap,
        textosPorPerfil,
        keysEstructurados
      );
    }

    if (sheet.sheetKind === 'programacion' && hojaProgramacionConColumnasPerfil(sheet)) {
      extraerPerfilesDesdeProgramacionColumnasPerfil(
        sheet,
        sheetIndex,
        perfilesMap,
        keysEstructurados
      );
    }

    // Enumera columnas-perfil del header del sheet que NO recibieron
    // ningún examen marcado: generamos un perfil "vacío" por cada una
    // para mostrarlas en la UI como aviso ("perfiles sin exámenes") y
    // así el usuario los detecte. Estos perfiles se conservan en la
    // salida pero la UI los excluye al guardar en la base de datos.
    //
    // Sólo se hace para hojas claramente "de protocolo" — evita
    // generar perfiles fantasma desde archivos de programación o
    // hojas auxiliares donde las columnas no son verdaderos perfiles.
    if (sheet.sheetKind === 'protocolo' || sheet.sheetKind === 'ppp') {
      const headersPerfilEnumerados = enumerarHeadersPerfilDeSheet(sheet);
      const emoDesdeHoja = detectarTipoEmoDesdeHeader(sheet.sheetName);
      for (const header of headersPerfilEnumerados) {
        const { tipo: tipoHdr, label: labelHdr } = detectarTipoEmoDesdeHeader(header);
        const tipo = tipoHdr ?? emoDesdeHoja.tipo;
        const label = labelHdr || emoDesdeHoja.label;
        const nombrePerfil = nombrePerfilDesdeHeader(header).trim();
        if (!nombrePerfil) continue;
        const tipoLabel = label || (tipo ?? 'OTRO');
        const key = `${sheet.sheetName}|${tipo ?? 'OTRO'}|${normalizarKeyPerfil(nombrePerfil)}`;
        if (perfilesMap.has(key)) continue;
        perfilesMap.set(key, {
          key,
          sheet_name: sheet.sheetName,
          sheet_index: sheetIndex,
          tipo_emo: tipo,
          tipo_emo_label: tipoLabel,
          nombre: nombrePerfil,
          examenes: [],
          examenes_sin_match: 0,
          total_precio_base: 0,
          total_precio_archivo: null,
        });
        textosPorPerfil.set(key, new Set());
        keysEstructurados.add(key);
        keysVaciosDelHeader.add(key);
      }
    }
  }

  // Parsers suplementarios: grillas con marcas textuales (roles/condiciones),
  // secciones lista-precio al pie, etc.
  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const sheet = sheets[sheetIndex]!;
    if (
      sheet.sheetKind === 'vigencia' ||
      sheet.sheetKind === 'criterios' ||
      sheet.sheetKind === 'parametros'
    ) {
      continue;
    }
    let perfilesEnHoja = 0;
    for (const p of perfilesMap.values()) {
      if (p.sheet_name === sheet.sheetName && p.examenes.length > 0) perfilesEnHoja++;
    }

    const extras: PerfilProtocoloPropuesto[] = [
      ...extraerPerfilesSeccionListaPrecio(sheet, sheetIndex),
    ];

    const rows = sheet.rows ?? [];
    let grillaConMarcasTextuales = false;
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const row = rows[r] ?? [];
      let emoCols = 0;
      for (let c = 0; c < row.length; c++) {
        if (detectarTipoEmoDesdeHeader(String(row[c] ?? '')).tipo) emoCols++;
      }
      if (emoCols < 2) continue;
      for (let rr = r + 1; rr < rows.length; rr++) {
        const data = rows[rr] ?? [];
        for (let c = 0; c < row.length; c++) {
          if (!detectarTipoEmoDesdeHeader(String(row[c] ?? '')).tipo) continue;
          const raw = String(data[c] ?? '').trim();
          if (esValorMarcaTextual(raw) && !esMarcaActiva(raw) && raw.length > 4) {
            grillaConMarcasTextuales = true;
            break;
          }
        }
        if (grillaConMarcasTextuales) break;
      }
      if (grillaConMarcasTextuales) break;
    }

    if (grillaConMarcasTextuales) {
      // La hoja trae "condiciones" (SÓLO SOLDADORES, MANIPULADORES DE
      // ALIMENTOS, etc.) en las columnas EMO. El pipeline principal, al
      // interpretar cualquier texto no-negativo como marca activa, colapsa
      // todos los exámenes bajo un mismo perfil por tipo EMO. Los perfiles
      // reales son las condiciones: los extraemos aquí y descartamos los
      // "placeholder" (aquellos cuyo nombre es sólo un tipo EMO puro) que
      // dejó el pipeline principal para esta misma hoja.
      const condicionales = extraerPerfilesGrillaEmoMarcasTextuales(
        sheet,
        sheetIndex
      );
      // Filtramos condicionales cuyo nombre es también genérico (evita
      // duplicar los perfiles PREOC/PERIÓDICO/RETIRO ya que serán
      // reemplazados por versiones con nombre real).
      const condicionalesReales = condicionales.filter(
        (p) => !nombrePerfilEsGenericoTipoEmo(p.nombre)
      );
      if (condicionalesReales.length > 0) {
        for (const key of [...perfilesMap.keys()]) {
          const p = perfilesMap.get(key)!;
          if (
            p.sheet_name === sheet.sheetName &&
            nombrePerfilEsGenericoTipoEmo(p.nombre)
          ) {
            perfilesMap.delete(key);
            textosPorPerfil.delete(key);
            keysEstructurados.delete(key);
            keysVaciosDelHeader.delete(key);
          }
        }
        extras.push(...condicionalesReales);
      } else if (perfilesEnHoja === 0) {
        // Sin condicionales reales y sin perfiles previos → mejor
        // conservar lo que salga (aunque sea genérico) que no tener nada.
        extras.push(...condicionales);
      }
    } else if (perfilesEnHoja === 0) {
      extras.push(...extraerPerfilesGrillaEmoMarcasTextuales(sheet, sheetIndex));
    }

    fusionarPerfilesSuplementarios(
      perfilesMap,
      textosPorPerfil,
      keysEstructurados,
      extras
    );

    // Matriz EMO × perfil (fila 0 = secciones EMO, fila 1 = perfiles).
    if (esFormatoMatrizEmoPerfilColumnas(rows)) {
      const matrizPerfiles = extraerPerfilesMatrizEmoPerfilColumnas(sheet, sheetIndex);
      if (matrizPerfiles.length > 0) {
        for (const key of [...perfilesMap.keys()]) {
          const p = perfilesMap.get(key)!;
          if (p.sheet_name === sheet.sheetName) {
            perfilesMap.delete(key);
            textosPorPerfil.delete(key);
            keysEstructurados.delete(key);
            keysVaciosDelHeader.delete(key);
          }
        }
        fusionarPerfilesSuplementarios(
          perfilesMap,
          textosPorPerfil,
          keysEstructurados,
          matrizPerfiles
        );
      }
    }
  }

  // Fallback #N: formato TRANSPUESTO (perfiles en filas, exámenes en cols,
  // precios directamente en las celdas — patrón "Bear Creek / CORANI"). Se
  // corre solo cuando la hoja luce transpuesta y el extractor principal no
  // logró generar perfiles para esa hoja.
  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const sheet = sheets[sheetIndex]!;
    // ¿Ya tenemos perfiles reales para esta hoja?
    let yaHay = false;
    for (const p of perfilesMap.values()) {
      if (p.sheet_name === sheet.sheetName && p.examenes.length > 0) { yaHay = true; break; }
    }
    if (yaHay) continue;
    if (!esFormatoTranspuesto(sheet)) continue;
    const nuevos = extraerPerfilesTranspuesto(sheet, sheetIndex);
    if (nuevos.length === 0) continue;
    // El fallback transpuesto se hace cargo COMPLETAMENTE de la hoja: los
    // perfiles fantasma que dejó el pipeline principal (nombres de examenes
    // enumerados por el detector de headers, sin exámenes reales) se descartan
    // para evitar mezclar dos vistas del mismo archivo.
    for (const key of [...perfilesMap.keys()]) {
      const p = perfilesMap.get(key)!;
      if (p.sheet_name === sheet.sheetName && p.examenes.length === 0) {
        perfilesMap.delete(key);
        textosPorPerfil.delete(key);
        keysEstructurados.delete(key);
      }
    }
    for (const p of nuevos) {
      if (perfilesMap.has(p.key)) continue;
      perfilesMap.set(p.key, p);
      textosPorPerfil.set(p.key, new Set(p.examenes.map((e) => e.nombre.toLowerCase())));
      keysEstructurados.add(p.key);
    }
  }

  // Reescritura de nombres: para MINSUR / MARCOBRE, el pipeline principal
  // deja el nombre del perfil como el tipo EMO ("INGRESO / ANUAL"). Aquí
  // buscamos el "nombre real" del perfil en las primeras filas de la hoja
  // y lo aplicamos donde corresponde.
  reescribirNombresPerfilesDesdeContexto(sheets, [...perfilesMap.values()]);

  // Si el workbook completo no aportó ni un solo examen (caso típico de un
  // archivo de "programación de empleados" donde sólo hay marcas X de
  // asignación de perfil), descartamos los perfiles vacíos. Sin exámenes no
  // hay nada que cotizar; preferimos devolver 0 perfiles y dejar que la UI
  // pida un archivo de protocolo real, antes que mostrar perfiles fantasma.
  const examenesTotales = [...perfilesMap.values()].reduce(
    (acc, p) => acc + p.examenes.length,
    0
  );
  if (examenesTotales === 0) {
    return [];
  }

  // Filtro final: descartamos perfiles con un único examen sin tipo EMO
  // (típico falso positivo del fallback de filas marcadas en hojas que no
  // son protocolos). Un perfil real siempre lleva varios exámenes; los
  // de un solo examen sólo se conservan si el archivo expuso un tipo EMO
  // explícito (vienen de rowBlocks/secciones numeradas, donde sabemos que
  // sí es un protocolo). Los perfiles estructurados (header de sheet con
  // columna-perfil identificada) se conservan SIEMPRE — incluso vacíos —
  // para que la UI los muestre como aviso y permita al usuario decidir
  // qué hacer con ellos antes de guardarlos en la base de datos.
  // Construimos un índice (sheet, nombre normalizado) → ¿existe en otra
  // combinación con exámenes? Esto permite conservar perfiles vacíos
  // legítimos (p.ej. "GES 1 (Altura)" en RETIRO con 0 marcas) cuando el
  // mismo nombre sí aparece poblado en otra combinación tipo EMO del mismo
  // archivo: son perfiles reales del protocolo que el usuario no marcó.
  const nombresConExamenesPorSheet = new Map<string, Set<string>>();
  for (const p of perfilesMap.values()) {
    if (p.examenes.length < 1) continue;
    const k = `${p.sheet_name}|${normalizarKeyPerfil(p.nombre)}`;
    let set = nombresConExamenesPorSheet.get(k);
    if (!set) {
      set = new Set();
      nombresConExamenesPorSheet.set(k, set);
    }
    set.add(p.key);
  }
  const esNombreLegitimo = (p: PerfilProtocoloPropuesto): boolean => {
    const k = `${p.sheet_name}|${normalizarKeyPerfil(p.nombre)}`;
    return (nombresConExamenesPorSheet.get(k)?.size ?? 0) > 0;
  };

  return [...perfilesMap.values()]
    .filter(
      (p) =>
        // Perfiles "vacíos por diseño" enumerados del header del sheet
        // protocolo/ppp se conservan SIEMPRE (incluso con 0 exámenes) para
        // que la UI los muestre como aviso.
        keysVaciosDelHeader.has(p.key) ||
        // Perfiles estructurados vacíos cuyo nombre sí está poblado en
        // otra combinación tipo EMO del mismo sheet: también son legítimos
        // (el usuario olvidó marcar exámenes para ese tipo).
        (keysEstructurados.has(p.key) && p.examenes.length === 0 && esNombreLegitimo(p)) ||
        (keysEstructurados.has(p.key) && p.examenes.length >= 1) ||
        p.examenes.length >= 2 ||
        (p.tipo_emo != null && p.examenes.length >= 1)
    )
    .sort((a, b) => {
      if (a.sheet_index !== b.sheet_index) return a.sheet_index - b.sheet_index;
      if (a.tipo_emo === b.tipo_emo) return a.nombre.localeCompare(b.nombre);
      if (a.tipo_emo == null) return 1;
      if (b.tipo_emo == null) return -1;
      return a.tipo_emo.localeCompare(b.tipo_emo);
    });
}

/* -----------------------------------------------------------------------
 *  Soporte para tablas de PDF (mismo flujo de cotización pero con preview
 *  proveniente de `api.importPdfPerfilTablas`). Cada `PdfPerfilTabla`
 *  representa una rejilla rectangular ya consolidada por el backend a
 *  partir del análisis geométrico del PDF.
 *
 *  Tres estrategias se complementan para sobrevivir a formatos disímiles:
 *   1. Header con tipos EMO en una fila + sub-cabeceras (encima y debajo)
 *      para enriquecer el nombre del perfil. Caso típico: cabecera con
 *      “PRE OCUPACIONAL / ANUAL / RETIRO” y debajo “OPERATIVO / ADMIN…”.
 *   2. Tabla sin tipos EMO pero con varias columnas de marcas: cada
 *      columna se trata como un perfil tipo OTRO usando los headers
 *      superiores como nombre (caso “perfiles por puesto”).
 *   3. Fusión de fragmentos: si una tabla tiene header EMO sin datos y
 *      la siguiente tiene mismo nº de columnas y comienza con datos sin
 *      header EMO, se unen como una sola tabla lógica.
 *
 *  Los anclajes para reconocer “fila de header” y “fila de datos” son
 *  patrones genéricos (presencia de marcas activas y/o tipos EMO), nunca
 *  textos de cliente.
 * --------------------------------------------------------------------- */

type ColumnaPerfilPdf = {
  idx: number;
  tipo: TipoEmo | null;
  label: string;
  /** True si el tipo EMO se infirió del header de la propia columna. False si esa columna entró como “perfil OTRO” por hallarse en una tabla sin tipos. */
  desdeHeader: boolean;
  /** True si `tipo` vino de texto encima de la rejilla, no de la fila de cabecera de columnas. No debe alimentar plantilla heredable. */
  tipoDesdeContextoEncima?: boolean;
  /**
   * Si la columna proviene de heredar una plantilla `EmoHeaderTemplate`, ID
   * de la tabla dueña original. Se usa para que las tablas hermanas (fragmentos
   * de una sola tabla lógica del PDF que el extractor partió en geometría)
   * compartan la misma `key` de perfil y se acumulen sus exámenes en lugar
   * de generar duplicados con nombres genéricos.
   */
  heredadoDeTablaId?: number | string;
  /** Si proviene de plantilla, índice de columna en la plantilla original (para conservar nombre). */
  heredadoIdxOriginal?: number;
};

function rowIsBlank(row: string[]): boolean {
  return !row || !row.some((c) => String(c ?? '').trim());
}

function rowEnumerableCellCount(row: string[]): number {
  if (!row) return 0;
  return row.filter((c) => String(c ?? '').trim().length > 0).length;
}

function esColumnaIndiceNumeracionPdf(
  colIdx: number,
  headerRows: string[][],
  headerRow: string[],
  filasDatos: string[][]
): boolean {
  for (const row of headerRows) {
    if (esColumnaIndiceNumeracion(String(row[colIdx] ?? ''))) return true;
  }
  if (esColumnaIndiceNumeracion(String(headerRow[colIdx] ?? ''))) return true;
  if (filasDatos.length >= 2) {
    let numericos = 0;
    let total = 0;
    let largoTotal = 0;
    for (const row of filasDatos) {
      const v = String(row[colIdx] ?? '').trim();
      if (!v) continue;
      total++;
      largoTotal += v.length;
      if (/^\d+(?:[.,)]\s*)?$/.test(v)) numericos++;
    }
    if (total >= 2 && numericos / total >= 0.7 && largoTotal / total <= 4) return true;
  }
  return false;
}

function filtrarColumnasIndiceNumeracionPdf(
  columnas: ColumnaPerfilPdf[],
  headerRows: string[][],
  headerRow: string[],
  filasDatos: string[][]
): ColumnaPerfilPdf[] {
  return columnas.filter(
    (cp) => !esColumnaIndiceNumeracionPdf(cp.idx, headerRows, headerRow, filasDatos)
  );
}

function countMarksInColumn(filas: string[][], colIdx: number, fromRow = 0): number {
  let n = 0;
  for (let i = fromRow; i < filas.length; i++) {
    if (esMarcaActiva(String(filas[i]?.[colIdx] ?? ''))) n++;
  }
  return n;
}

function countTipoEmoInRow(row: string[]): number {
  if (!row) return 0;
  return row.reduce(
    (acc, c) => (detectarTipoEmoDesdeHeader(String(c ?? '')).tipo ? acc + 1 : acc),
    0
  );
}

/**
 * Devuelve el índice de la fila que actúa como header de columnas
 * “principal”. Definimos header principal como la fila más profunda dentro
 * de la cabecera (las primeras filas no-blank antes de las filas-de-datos)
 * que contenga al menos un tipo EMO. Si ninguna fila de la cabecera tiene
 * tipo EMO, devuelve la última fila no-blank antes de los datos para
 * permitir el camino “tabla sin tipos EMO”.
 */
function detectarFilaHeaderPdf(filas: string[][]): {
  filaHeaderIdx: number;
  primeraFilaDatos: number;
} {
  // Primera fila “de datos” = primera con al menos una marca activa.
  let primeraFilaDatos = -1;
  for (let i = 0; i < filas.length; i++) {
    const r = filas[i];
    if (!r) continue;
    if (r.some((c) => esMarcaActiva(String(c ?? '')))) {
      primeraFilaDatos = i;
      break;
    }
  }
  if (primeraFilaDatos < 0) return { filaHeaderIdx: -1, primeraFilaDatos: -1 };

  // Buscar dentro de la cabecera (filas 0..primeraFilaDatos-1) la última
  // fila con tipos EMO. Si ninguna, la última fila no-blank.
  let filaHeaderIdx = -1;
  for (let i = primeraFilaDatos - 1; i >= 0; i--) {
    if (countTipoEmoInRow(filas[i] ?? []) > 0) {
      filaHeaderIdx = i;
      break;
    }
  }
  if (filaHeaderIdx === -1) {
    for (let i = primeraFilaDatos - 1; i >= 0; i--) {
      if (!rowIsBlank(filas[i] ?? [])) {
        filaHeaderIdx = i;
        break;
      }
    }
  }
  return { filaHeaderIdx, primeraFilaDatos };
}

/**
 * Combina varias filas (encima y debajo del header EMO) en el nombre del
 * perfil para una columna. Deduplica strings repetidos y respeta el orden
 * de aparición.
 */
function nombreDesdeHeadersPdf(rowsHeader: string[][], colIdx: number): string {
  const visto = new Set<string>();
  const partes: string[] = [];
  for (const row of rowsHeader) {
    const raw = limpiarErroresExcelEnTextoPdf(String(row?.[colIdx] ?? '').replace(/\s+/g, ' ').trim());
    if (!raw) continue;
    const k = raw.toLowerCase();
    if (visto.has(k)) continue;
    // Si parece un tipo EMO puro, no lo incluimos en el nombre (ya está en tipo_emo_label).
    if (detectarTipoEmoDesdeHeader(raw).tipo && raw.length <= 32) continue;
    visto.add(k);
    partes.push(raw);
  }
  return partes.join(' · ');
}

/**
 * Identifica las columnas que sirven como descripción del examen
 * (todas las que no son columnas-perfil ni columna-N°). La columna-N° se
 * detecta por header (“N°/Nº/Nro/#”) o por contenido predominantemente
 * numérico corto en filas de datos.
 */
function detectarColumnasDescripcionPdf(
  filasDatos: string[][],
  columnasPerfil: ColumnaPerfilPdf[],
  totalCols: number,
  headerRow: string[]
): { colsDescripcion: number[]; colNumero: number } {
  const idxsPerfil = new Set(columnasPerfil.map((c) => c.idx));
  const noPerfil: number[] = [];
  for (let i = 0; i < totalCols; i++) {
    if (!idxsPerfil.has(i)) noPerfil.push(i);
  }

  let colNumero = -1;
  for (const c of noPerfil) {
    const h = String(headerRow[c] ?? '').trim();
    if (esColumnaIndiceNumeracion(h)) {
      colNumero = c;
      break;
    }
  }
  if (colNumero === -1 && filasDatos.length > 0) {
    let mejor = -1;
    let mejorScore = -1;
    for (const c of noPerfil) {
      let numericos = 0;
      let total = 0;
      let largoTotal = 0;
      for (const row of filasDatos) {
        const v = String(row[c] ?? '').trim();
        if (!v) continue;
        total++;
        largoTotal += v.length;
        if (/^\d+(?:[.,)]|$)/.test(v)) numericos++;
      }
      if (total === 0) continue;
      const ratio = numericos / total;
      const largoProm = largoTotal / total;
      const score = ratio - largoProm * 0.05;
      if (ratio >= 0.6 && largoProm <= 4 && score > mejorScore) {
        mejor = c;
        mejorScore = score;
      }
    }
    colNumero = mejor;
  }

  // Descartar columnas "label propagado": cuando una columna no-perfil
  // repite siempre el mismo valor en todas las filas con dato (típico de
  // headers propagados como "GRUPO OCUPACIONAL" en cols 0-2). Esas
  // columnas no aportan información de descripción del examen y, si las
  // dejamos, se cuelan como `partDesc` por ser el texto más largo, ocultando
  // el nombre real del examen (caso: "Anexo 16 A" sobrescrito por "GRUPO
  // OCUPACIONAL"). Se preserva la columna si trae variación real entre filas.
  const colsSinPropagacion: number[] = [];
  for (const c of noPerfil) {
    if (c === colNumero) continue;
    const valores: string[] = [];
    let valoresQueParecenHeader = 0;
    for (const row of filasDatos) {
      const v = String(row[c] ?? '').trim();
      if (v) {
        valores.push(v.toLowerCase());
        if (pdfTextoEsHeaderConocido(v)) valoresQueParecenHeader += 1;
      }
    }
    if (valores.length === 0) {
      colsSinPropagacion.push(c);
      continue;
    }
    const uniq = new Set(valores);
    // Si la columna tiene un único valor a lo largo de TODAS las filas con dato
    // y aparece en ≥ 3 filas, es propagación: la descartamos.
    if (uniq.size === 1 && valores.length >= 3) continue;
    // Si la columna tiene como máximo 2 valores únicos repartidos en ≥ 6
    // filas con poca variación (proporción de únicos muy baja) también es
    // propagación parcial; mantenemos la heurística conservadora.
    if (uniq.size <= 2 && valores.length >= 6 && uniq.size / valores.length < 0.2) continue;
    // Si TODOS los valores no-vacíos son tokens "header" conocidos (p. ej.
    // "GRUPO OCUPACIONAL", "TIPO DE EXAMEN", "PRECIO SIN IGV"), la columna
    // no aporta descripción real del examen — es residuo de cabeceras
    // propagadas verticalmente en sub-tablas (caso ADICIONALES /
    // CONDICIONAL). Se descarta sin importar la cantidad de valores únicos.
    if (
      valores.length >= 2 &&
      valoresQueParecenHeader === valores.length
    ) {
      continue;
    }
    colsSinPropagacion.push(c);
  }
  const colsDescripcion = colsSinPropagacion.length > 0
    ? colsSinPropagacion
    : noPerfil.filter((c) => c !== colNumero);
  return { colsDescripcion, colNumero };
}

/**
 * Algunas tablas reinician su cabecera en medio de los datos (ej. una fila
 * con “OPERATIVO / ADMINISTRATIVO” reiterada antes de un nuevo bloque de
 * exámenes “ADICIONALES”). Esas filas no aportan exámenes y deben saltarse.
 * Las identificamos como filas donde la mayoría de las celdas no-perfil son
 * idénticas a las de la fila header inmediata anterior.
 */
function rowParecidoAHeader(row: string[], headerRow: string[]): boolean {
  let coincidencias = 0;
  let totalNoVacios = 0;
  for (let i = 0; i < Math.max(row.length, headerRow.length); i++) {
    const a = String(row[i] ?? '').trim().toLowerCase();
    const b = String(headerRow[i] ?? '').trim().toLowerCase();
    if (!a && !b) continue;
    if (a) totalNoVacios++;
    if (a && a === b) coincidencias++;
  }
  return totalNoVacios >= 3 && coincidencias / Math.max(1, totalNoVacios) >= 0.6;
}

/**
 * Las celdas “PRECIO SIN IGV” / “TOTAL” / “SUBTOTAL” marcan filas-resumen
 * que no son exámenes. También se reconocen filas con muchos `S/ ` numéricos.
 */
function rowEsResumenPrecio(row: string[]): boolean {
  if (!row) return false;
  const txtUnido = row.map((c) => String(c ?? '').toLowerCase()).join(' ');
  if (/(precio|total|subtotal)/.test(txtUnido) && /(igv|s\/)/.test(txtUnido)) return true;
  let cuentaMoneda = 0;
  for (const c of row) {
    const t = String(c ?? '').trim();
    if (/^s\/\.?\s*\d/i.test(t)) cuentaMoneda++;
  }
  return cuentaMoneda >= 2;
}

/**
 * “Plantilla EMO” extraída de una tabla con tipos EMO en su cabecera. Se
 * usa para heredar el header a tablas siguientes que no traigan tipos EMO
 * propios (caso típico: header en una tabla y datos en la siguiente).
 */
type EmoHeaderTemplate = {
  /** Filas de cabecera completas (encima del header EMO) para reconstruir nombre. */
  headerRows: string[][];
  /** Para cada columna-perfil del header original: tipo, label e índice en el header. */
  perfiles: Array<{ idxOriginal: number; tipo: TipoEmo | null; label: string }>;
  /** Nombre original de la tabla, por si necesitamos referenciarlo. */
  sheetName: string;
  /**
   * ID de la tabla que aportó la plantilla. Las tablas hijas que hereden
   * esta plantilla deben reutilizar este `tablaId` en su `key` de perfil
   * para fusionar exámenes (en vez de crear perfiles duplicados con nombres
   * genéricos cuando una sola tabla lógica se reparte entre varias tablas
   * geométricas en el PDF).
   */
  ownerTablaId?: number | string;
  /** Nombre por columna heredado de la plantilla (no genérico). */
  nombresPorColumna?: Map<number, string>;
};

/* -----------------------------------------------------------------------
 *  División de tablas PDF en sub-tablas reales
 *
 *  El extractor del backend a veces devuelve una sola rejilla rectangular
 *  que contiene varias tablas visualmente separadas (con un título-banda
 *  intermedio como "ADICIONALES" / "CONDICIONAL" / "EXAMENES PSICOLOGICOS"
 *  / "PERFIL ALTURA"). Esta función las separa de nuevo en tablas
 *  individuales, transfiriendo el título a cada una. También fusiona el
 *  nombre de tablas previas que sólo tenían cabecera (sin filas con
 *  marcas) en la primera sub-tabla con datos.
 * ----------------------------------------------------------------------- */

/** Patrones de filas-cabecera estándar (no son títulos de sección). */
const RX_HEADER_TOKENS = [
  /\bprecio\s+sin\s+igv\b/i,
  /\btotal\s+sin\s+igv\b/i,
  /\bsub[\s-]?total\b/i,
  /\bgrupo\s+ocupacional\b/i,
  /\btipo\s+de\s+examen\b/i,
  /\bevaluaci[oó]n\b/i,
  /\bespecificaci[oó]n\b/i,
  /\bdescripci[oó]n\b/i,
  /\bvigencia\b/i,
  /\bcl[ií]nicas?\b/i,
  /\boficinas?\b/i,
  /\bcampo\b/i,
  /\bevaluaciones?\s+especiales?\b/i,
  /\boperativ[oa]\b/i,
  /\badministrativ[oa]\b/i,
  /^\s*pre\s*ocupacional\s*$/i,
  /^\s*ocupacional\s*$/i,
  /^\s*peri[oó]dic[oa]\s*$/i,
  /^\s*anual\s*$/i,
  /^\s*retiro\s*$/i,
  /^\s*ingreso\s*$/i,
  /^\s*reincorporaci[oó]n\s*$/i,
  /^\s*\d+(?:[.,]\d+)?\s*$/,
  /^\s*[xX✓✔]\s*$/,
  /^\s*s\/\.?\s*\d/i,
];

/** Tokens de cabecera propagados en tablas PDF (no son categorías ni exámenes). */
export function pdfTextoEsHeaderConocido(s: string): boolean {
  const t = String(s ?? '').trim();
  if (!t) return true;
  if (t.length < 3) return true;
  return RX_HEADER_TOKENS.some((rx) => rx.test(t));
}

function pdfRowTieneMarcaActiva(row: string[]): boolean {
  for (const c of row) {
    if (esMarcaActiva(String(c ?? ''))) return true;
  }
  return false;
}

// Subconjunto de tokens propios de una fila-header textual (sin marcas
// X / ✓ / dígitos). Nos sirve para confirmar que tras un título-banda
// la tabla se reinicia con su propio encabezado de sub-headers.
const RX_HEADER_TEXTUAL_TOKENS = [
  /\bgrupo\s+ocupacional\b/i,
  /\btipo\s+de\s+examen\b/i,
  /\bevaluaci[oó]n\b/i,
  /\bespecificaci[oó]n\b/i,
  /\bdescripci[oó]n\b/i,
  /\bvigencia\b/i,
  /\bcl[ií]nicas?\b/i,
  /\boficinas?\b/i,
  /\bcampo\b/i,
  /\bevaluaciones?\s+especiales?\b/i,
  /\boperativ[oa]\b/i,
  /\badministrativ[oa]\b/i,
  /^\s*pre\s*ocupacional\s*$/i,
  /^\s*ocupacional\s*$/i,
  /^\s*peri[oó]dic[oa]\s*$/i,
  /^\s*anual\s*$/i,
  /^\s*retiro\s*$/i,
  /^\s*ingreso\s*$/i,
  /^\s*reincorporaci[oó]n\s*$/i,
];

/**
 * `true` cuando la fila tiene varios tokens textuales de header
 * conocidos (OPERATIVO, ADMINISTRATIVO, PRE OCUPACIONAL, etc.) y
 * NO está dominada por marcas X / ✓. Sirve como señal de que la tabla
 * está reiniciando su cabecera, distinguiendo un verdadero título de
 * sub-tabla de una simple fila-categoría.
 */
function pdfRowEsFilaHeader(row: string[]): boolean {
  let marcas = 0;
  for (const c of row) {
    if (esMarcaActiva(String(c ?? ''))) marcas++;
  }
  if (marcas >= 2) return false;
  let hits = 0;
  for (const c of row) {
    const t = String(c ?? '').trim();
    if (!t) continue;
    if (RX_HEADER_TEXTUAL_TOKENS.some((rx) => rx.test(t))) hits++;
  }
  return hits >= 2;
}

/**
 * Si la fila parece ser un “título de sección” (banda con un solo texto
 * descriptivo, posiblemente acompañado por celdas vacías o por celdas
 * residuales del PRECIO SIN IGV / cabeceras), devuelve ese texto.
 * En otro caso devuelve null.
 */
function pdfRowComoTituloSeccion(row: string[]): string | null {
  if (pdfRowTieneMarcaActiva(row)) return null;
  // Recolectamos textos no vacíos y descartamos los que sean headers conocidos.
  const significativos = new Set<string>();
  for (const cell of row) {
    const t = String(cell ?? '').trim();
    if (!t) continue;
    if (pdfTextoEsHeaderConocido(t)) continue;
    significativos.add(t);
  }
  if (significativos.size !== 1) return null;
  const unico = [...significativos][0]!;
  if (unico.length < 4) return null;
  // Evitar que números, monedas o porcentajes pasen como título.
  if (/^[\d\s.,/%-]+$/.test(unico)) return null;
  // Si el mismo texto no-header se repite en varias columnas, suele ser la
  // cabecera superior de perfiles (mismo subtítulo repetido), no una banda
  // de título que deba partir la tabla (p. ej. "RED + EKG" ×3).
  let repeticiones = 0;
  let noVaciasNoHeader = 0;
  for (const cell of row) {
    const t = String(cell ?? '').trim();
    if (!t) continue;
    if (pdfTextoEsHeaderConocido(t)) continue;
    noVaciasNoHeader++;
    if (t === unico) repeticiones++;
  }
  if (repeticiones >= 2 && noVaciasNoHeader >= 2) return null;
  return unico;
}

/** Una tabla es “solo cabeceras” si no tiene ninguna fila con marca activa. */
function pdfTablaEsSoloCabeceras(tabla: PdfPerfilTabla): boolean {
  for (const row of tabla.celdas ?? []) {
    if (pdfRowTieneMarcaActiva(row ?? [])) return false;
  }
  return true;
}

/** Texto usado solo para inferir tipo EMO: prioriza bloque geométrico (`contexto_encima_tipo`). */
function ctxEncimaParaInferenciaTipoEmoPdf(tabla: PdfPerfilTabla): string {
  const geo = String((tabla as { contexto_encima_tipo?: string | null }).contexto_encima_tipo ?? '').trim();
  if (geo) return geo.replace(/\r\n/g, '\n').trim();
  return String(tabla.contexto_encima ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
}

function pdfNombreTablaEsGenerico(nombre: string): boolean {
  const t = (nombre || '').trim();
  if (!t) return true;
  return /^tabla\s*\d*$/i.test(t);
}

/** Errores típicos de Excel que a veces aparecen como texto en PDF exportados. */
const RX_CELDA_ERROR_EXCEL =
  /#+\s*¡?\s*REF\s*!|#+\s*REF\s*!|#+\s*N\/\s*A|#+\s*VALUE\s*!|#+\s*DIV\s*\/\s*0\s*!|#+\s*NULL\s*!|#+\s*NUM\s*!|#+\s*NAME\s*\??/gi;

/**
 * Detecta un banner expandido en las primeras filas: un mismo texto
 * no-header significativo repetido en al menos 2 celdas y sin marcas
 * activas en la fila. Devuelve el texto del banner o `null`.
 */
/** Líneas de razón social / RUC fuera de la rejilla (no son título de tabla). */
function pdfLineaEsMetadataEmpresa(line: string): boolean {
  const t = String(line ?? '').trim();
  if (!t) return true;
  if (/\bRUC\b/i.test(t)) return true;
  if (/\b\d{11}\b/.test(t) && t.length < 160) return true;
  return false;
}

/** Cabeceras de columna EMO (ingreso/periódico/retiro), no título de tabla. */
function pdfLineaEsCabeceraColumnaProtocolo(line: string): boolean {
  const t = String(line ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return true;
  // Título de sección fuera de la rejilla (p. ej. "EXAMEN MÉDICO ANUAL O PERIÓDICO").
  if (/^examen\s+m[eé]dic/i.test(t)) return false;
  const examDe = t.match(/\bexamen\s+de\s+/gi) ?? [];
  if (examDe.length >= 2) return true;
  if (/^examen(es)?(\s+medicos?)?(\s+a\s+realizar)?$/i.test(t)) return true;
  if (/^examen\s+de\s+(ingreso|periodic[oa]|peri[oó]dic[oa]|retiro|anual)/i.test(t)) return true;
  if (pdfRowEsFilaHeader([t])) return true;
  if (detectarTipoEmoDesdeHeader(t).tipo && /^examen\s+de\s+/i.test(t) && t.length <= 40) return true;
  return false;
}

const RX_PREFIJO_ANEXO_FUERA_TABLA =
  /^\s*anexo\s*(?:n[°ºo.]?\s*)?\d+\s*[a-z]?\s*[:\-–·.]*\s*/i;
const RX_SOLO_ANEXO_FUERA_TABLA =
  /^\s*anexo\s*(?:n[°ºo.]?\s*)?\d+\s*[a-z]?\s*[:\-–·.]?\s*$/i;
const RX_PREFIJO_NOTA_FUERA_TABLA =
  /^\s*nota\s*(?:n[°ºo.]?\s*)?\d*\s*[:\-–·.]*\s*/i;
const RX_SOLO_NOTA_FUERA_TABLA =
  /^\s*nota\s*(?:n[°ºo.]?\s*)?\d*\s*[:\-–·.]?\s*$/i;

/**
 * Quita la marca "ANEXO N" o "NOTA N" cuando aparece **fuera** de la rejilla,
 * ya sea en una línea propia o como prefijo de la línea de título. Sólo aplica
 * al contexto encima de la tabla; las celdas internas se procesan aparte y ahí
 * "ANEXO 16", "Anexo 16 A", etc. siguen siendo nombres de examen válidos.
 */
function pdfLimpiarAnexoFueraDeTabla(line: string): string | null {
  let t = String(line ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (RX_SOLO_ANEXO_FUERA_TABLA.test(t) || RX_SOLO_NOTA_FUERA_TABLA.test(t)) return null;
  // Una misma línea puede arrastrar varios "NOTA N:" o "ANEXO N:" consecutivos
  // cuando provienen de columnas distintas pegadas a la misma altura Y
  // (p. ej. "NOTA 4: NOTA 5: NOTA 6:"). Despejamos todas las anclas
  // hasta que el texto se estabilice.
  for (let i = 0; i < 8; i++) {
    const before = t;
    t = t.replace(RX_PREFIJO_ANEXO_FUERA_TABLA, '').trim();
    t = t.replace(RX_PREFIJO_NOTA_FUERA_TABLA, '').trim();
    if (t === before) break;
  }
  if (!t) return null;
  if (RX_SOLO_ANEXO_FUERA_TABLA.test(t) || RX_SOLO_NOTA_FUERA_TABLA.test(t)) return null;
  return t;
}

const RX_TITULO_PALABRA_RELEVANTE =
  /\b(examen|examenes|control|protocolo|trabajo|trabajos|adicional(?:es)?|preocupacional|periodic[oa]|anual|retiro|reincorporaci[oó]n|condicional|complementari[oa]s?|manipulador|altura|confinad[oa]s?|alimento|psicol[oó]gic[oa]|toxicol[oó]gic[oa]|m[eé]dic[oa])\b/i;

/** Línea que parece nombre/marca de empresa solitaria (1 palabra mayúsculas, sin verbos/contexto de examen). */
function pdfLineaPareceMarcaEmpresa(line: string): boolean {
  const t = String(line ?? '').trim();
  if (!t) return false;
  if (RX_TITULO_PALABRA_RELEVANTE.test(t)) return false;
  if (/\s/.test(t)) return false;
  if (t.length > 20) return false;
  return /^[A-ZÑÁÉÍÓÚ&.\-]+$/.test(t);
}

/**
 * Palabras-ancla que comienzan un título de sección típico en
 * documentos de protocolos EMO. Si una misma palabra-ancla aparece dos
 * o más veces en una sola línea de contexto encima, la línea
 * probablemente está concatenando dos títulos que estaban a la misma
 * altura Y en columnas distintas del PDF; en ese caso la partimos.
 */
/**
 * Cada entrada agrupa variantes que se cuentan como una sola familia al
 * detectar repeticiones (p. ej. "EXAMEN" y "EXAMENES" comparten familia).
 */
const FAMILIAS_ANCLA_TITULO_PROTOCOLO: Record<string, string[]> = {
  CONTROL: ['CONTROL', 'CONTROLES'],
  EXAMEN: ['EXAMEN', 'EXAMENES', 'EXAMENS'],
  PROTOCOLO: ['PROTOCOLO', 'PROTOCOLOS'],
  PERFIL: ['PERFIL', 'PERFILES'],
  NOTA: ['NOTA', 'NOTAS'],
  ANEXO: ['ANEXO', 'ANEXOS'],
  TRABAJO: ['TRABAJO', 'TRABAJOS'],
};

function pdfNormalizarParaAncla(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/**
 * Parte una línea de contexto encima en segmentos cuando una misma
 * palabra-ancla (CONTROL, EXAMEN, EXAMENES, PROTOCOLO, NOTA, …) aparece
 * dos o más veces como inicio de palabra. Cada repetición abre un nuevo
 * segmento. Si no hay repeticiones, devuelve la línea íntegra.
 *
 * Ejemplo: "CONTROL ANUAL EXAMEN MANIPULADOR DE ALIMENTOS CONTROL
 * TRIMESTRAL ALEATOREO DE DROGAS PARA CHOFERES Y CONDUCTORES"
 *  → ["CONTROL ANUAL EXAMEN MANIPULADOR DE ALIMENTOS",
 *     "CONTROL TRIMESTRAL ALEATOREO DE DROGAS PARA CHOFERES Y CONDUCTORES"]
 */
function pdfDividirTitulosConcatenados(linea: string): string[] {
  const t = String(linea ?? '').trim();
  if (!t) return [];
  const upper = pdfNormalizarParaAncla(t);
  type Hit = { idx: number; familia: string };
  const hits: Hit[] = [];
  for (const [familia, variantes] of Object.entries(FAMILIAS_ANCLA_TITULO_PROTOCOLO)) {
    for (const word of variantes) {
      let from = 0;
      while (from < upper.length) {
        const idx = upper.indexOf(word, from);
        if (idx < 0) break;
        const prevOk = idx === 0 || /\s/.test(upper[idx - 1]!);
        const endIdx = idx + word.length;
        const nextOk = endIdx === upper.length || /\s/.test(upper[endIdx]!);
        if (prevOk && nextOk) hits.push({ idx, familia });
        from = idx + 1;
      }
    }
  }
  hits.sort((a, b) => a.idx - b.idx);
  // Deduplicar matches que comparten idx (p. ej. "EXAMEN" hace match dentro de
  // "EXAMENES" si una variante fuera prefijo; el filtro de boundary lo evita,
  // pero conservamos sólo la primera familia por posición por seguridad).
  const dedup: Hit[] = [];
  const seenIdx = new Set<number>();
  for (const h of hits) {
    if (seenIdx.has(h.idx)) continue;
    seenIdx.add(h.idx);
    dedup.push(h);
  }
  const counts = new Map<string, number>();
  for (const h of dedup) counts.set(h.familia, (counts.get(h.familia) ?? 0) + 1);
  const seenFirst = new Map<string, boolean>();
  const cutsRaw: number[] = [];
  for (const h of dedup) {
    if ((counts.get(h.familia) ?? 0) < 2) continue;
    if (!seenFirst.get(h.familia)) {
      seenFirst.set(h.familia, true);
      continue;
    }
    cutsRaw.push(h.idx);
  }
  const cuts = [...new Set(cutsRaw)].sort((a, b) => a - b);
  if (!cuts.length) return [t];
  const segments: string[] = [];
  let last = 0;
  for (const c of cuts) {
    const seg = t.slice(last, c).trim();
    if (seg.length >= 4) segments.push(seg);
    last = c;
  }
  const tail = t.slice(last).trim();
  if (tail.length >= 4) segments.push(tail);
  return segments.length ? segments : [t];
}

/**
 * Si un segmento de título empieza con una familia-ancla (p. ej. EXAMEN,
 * CONTROL, PROTOCOLO) y más adelante aparece otra familia distinta con
 * un remanente "corto" (≤ 25 chars), trata ese remanente como banda
 * interna de la tabla que quedó pegada al título por compartir altura Y
 * en el PDF y la recorta. Si no, devuelve el segmento sin tocar.
 *
 * Ejemplo: "EXÁMENES ADICIONALES PARA PERSONAL BBVA TRABAJOS EN ALTURA"
 *          → "EXÁMENES ADICIONALES PARA PERSONAL BBVA"
 *
 * No recorta cuando la cola no es corta (la palabra-ancla forma parte
 * legítima del propio título), p. ej.:
 *   "EXAMENES ADICIONALES PARA TRABAJOS EN ESPACIOS CONFINADOS NESTLE"
 *   (la cola "TRABAJOS EN ESPACIOS CONFINADOS NESTLE" es > 25 chars).
 */
function pdfDescolarBandaInternaPegada(segmento: string): string {
  const t = String(segmento ?? '').trim();
  if (!t) return t;
  const upper = pdfNormalizarParaAncla(t);
  type Hit = { idx: number; familia: string };
  const hits: Hit[] = [];
  for (const [familia, variantes] of Object.entries(FAMILIAS_ANCLA_TITULO_PROTOCOLO)) {
    for (const word of variantes) {
      let from = 0;
      while (from < upper.length) {
        const idx = upper.indexOf(word, from);
        if (idx < 0) break;
        const prevOk = idx === 0 || /\s/.test(upper[idx - 1]!);
        const endIdx = idx + word.length;
        const nextOk = endIdx === upper.length || /\s/.test(upper[endIdx]!);
        if (prevOk && nextOk) hits.push({ idx, familia });
        from = idx + 1;
      }
    }
  }
  hits.sort((a, b) => a.idx - b.idx);
  if (hits.length < 2) return t;
  const familiaInicial = hits[0]!.familia;
  const UMBRAL_COLA_CORTA = 25;
  for (let i = 1; i < hits.length; i++) {
    const h = hits[i]!;
    if (h.familia === familiaInicial) continue;
    const tail = t.slice(h.idx).trim();
    if (tail.length >= 4 && tail.length <= UMBRAL_COLA_CORTA) {
      return t.slice(0, h.idx).trim();
    }
  }
  return t;
}

function pdfLineaPredominaMayusculas(s: string): boolean {
  const letras = String(s ?? '').replace(/[^\p{L}]/gu, '');
  if (!letras) return false;
  let upper = 0;
  for (const ch of letras) {
    if (ch === ch.toUpperCase() && ch !== ch.toLowerCase()) upper++;
  }
  return upper / letras.length >= 0.8;
}

/**
 * Devuelve el texto que aparece arriba a la izquierda inmediatamente
 * antes de la tabla, en una sola línea. Reglas:
 *
 *   1. Filtra líneas de metadata/empresa/cabeceras de columna EMO.
 *   2. Si hay líneas predominantemente en MAYÚSCULAS, las prefiere
 *      (los títulos de sección suelen ir en caja alta).
 *   3. De las elegidas, toma la ÚLTIMA (la más cercana a la tabla,
 *      dado que el backend ordena por Y descendente: más arriba
 *      primero, más cerca de la rejilla último).
 *   4. Si esa línea contiene varios títulos concatenados por una misma
 *      palabra-ancla repetida (ver `pdfDividirTitulosConcatenados`),
 *      devuelve el último segmento.
 *
 * Esto evita que tablas como la cuarta de SODEXO hereden títulos de
 * tablas previas a la misma altura ("CONTROL ANUAL EXAMEN MANIPULADOR
 * DE ALIMENTOS CONTROL TRIMESTRAL ALEATOREO DE DROGAS PARA CHOFERES Y
 * CONDUCTORES" se queda en su segmento real "CONTROL TRIMESTRAL …").
 */
function pdfContextoEncimaParaTitulo(raw: string): string {
  const lines: string[] = [];
  for (const linea of raw.split(/\n+/)) {
    const limpia = limpiarErroresExcelEnTextoPdf(linea);
    if (!limpia) continue;
    if (pdfLineaEsMetadataEmpresa(limpia)) continue;
    if (pdfLineaEsCabeceraColumnaProtocolo(limpia)) continue;
    const sinAnexoNota = pdfLimpiarAnexoFueraDeTabla(limpia);
    if (!sinAnexoNota) continue;
    if (pdfLineaPareceMarcaEmpresa(sinAnexoNota)) continue;
    lines.push(sinAnexoNota);
  }
  const seen = new Set<string>();
  const dedup: string[] = [];
  for (const l of lines) {
    const k = l.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    dedup.push(l);
  }
  if (dedup.length === 0) return '';

  // Toma el último segmento (más cercano a la tabla) y, dentro de él,
  // descola la banda interna pegada (familia distinta con cola corta).
  const pickUltimoSegmento = (linea: string): string => {
    const segs = pdfDividirTitulosConcatenados(linea);
    const ultimo = segs.length ? segs[segs.length - 1]! : linea;
    return pdfDescolarBandaInternaPegada(ultimo);
  };

  if (dedup.length === 1) return pickUltimoSegmento(dedup[0]!);

  const enMayus = dedup.filter((l) => pdfLineaPredominaMayusculas(l));
  if (enMayus.length > 0) {
    return pickUltimoSegmento(enMayus[enMayus.length - 1]!);
  }

  const conKeyword = dedup.filter((l) => RX_TITULO_PALABRA_RELEVANTE.test(l));
  if (conKeyword.length > 0) {
    return pickUltimoSegmento(conKeyword[conKeyword.length - 1]!);
  }

  return pickUltimoSegmento(dedup[dedup.length - 1]!);
}

/**
 * El `contexto_encima` capturado por el extractor PDF está "contaminado"
 * con filas / textos de la tabla anterior: aparecen precios "S/ NN.NN",
 * la línea "PRECIO SIN IGV" o cabeceras de columnas EMO repetidas
 * (OPERATIVO / ADMINISTRATIVO / PRE OCUPACIONAL / GRUPO OCUPACIONAL).
 * En estos casos preferimos la banda interna de la tabla (p. ej.
 * "ADICIONALES" / "CONDICIONAL") como título, en vez de la línea
 * con keyword más larga del contexto.
 */
function pdfContextoEncimaPareceContaminadoConTablaPrevia(raw: string): boolean {
  const t = String(raw ?? '').trim();
  if (!t) return false;
  if (/\bS\s*\/\s*\d/.test(t)) return true;
  if (/\bPRECIO\s+SIN\s+IGV\b/i.test(t)) return true;
  if ((t.match(/\bNO\s+INDICA\b/gi) ?? []).length >= 2) return true;
  const lineas = t
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);
  let headerLines = 0;
  for (const l of lineas) {
    if (
      /\b(GRUPO\s+OCUPACIONAL|TIPO\s+DE\s+EXAMEN|OPERATIVO|ADMINISTRATIVO|PRE\s*OCUPACIONAL|PERIODIC[OA]|ANUAL|RETIRO)\b/i.test(
        l
      )
    ) {
      headerLines++;
    }
  }
  return headerLines >= 2;
}

function pdfTituloPareceBandaCorta(titulo: string): boolean {
  const t = String(titulo ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (t.length < 4 || t.length > 42) return false;
  if (pdfTextoEsHeaderConocido(t)) return false;
  if (pdfLineaEsMetadataEmpresa(t)) return false;
  if (/\bno\s+indica\b/i.test(t)) return false;
  if (/^[\d\s.,/%-]+$/.test(t)) return false;
  const tieneSenalTitulo =
    /[+&/]/.test(t) ||
    /\bred\b/i.test(t) ||
    RX_TITULO_PALABRA_RELEVANTE.test(t);
  if (!tieneSenalTitulo) return false;
  return pdfLineaPredominaMayusculas(t);
}

function pdfContextoEncimaBannerCorto(raw: string): string | null {
  const lineas: string[] = [];
  for (const linea of String(raw ?? '').split(/\n+/)) {
    const limpia = limpiarErroresExcelEnTextoPdf(linea);
    if (!limpia) continue;
    if (pdfLineaEsMetadataEmpresa(limpia)) continue;
    if (pdfLineaEsCabeceraColumnaProtocolo(limpia)) continue;
    const sinAnexoNota = pdfLimpiarAnexoFueraDeTabla(limpia);
    if (!sinAnexoNota) continue;
    if (pdfLineaPareceMarcaEmpresa(sinAnexoNota)) continue;
    lineas.push(sinAnexoNota);
  }
  for (const l of lineas) {
    if (pdfTituloPareceBandaCorta(l)) return l;
  }
  return null;
}

/** ANEXO/NOTA/tipo EMO fuera de la rejilla: priorizar sobre `nombre` de tabla. */
function pdfContextoEncimaEsTituloSeccionPrioritario(raw: string): boolean {
  const titulo = pdfContextoEncimaParaTitulo(raw);
  if (!titulo || pdfNombreTablaEsGenerico(titulo)) return false;
  if (/\banexo\s*\d/i.test(raw) || /\banexo\s*\d/i.test(titulo)) return true;
  if (/\bnota\s*\d/i.test(raw) || /\bnota\s*\d/i.test(titulo)) return true;
  if (/examen\s+m[eé]dic/i.test(raw) || /examen\s+m[eé]dic/i.test(titulo)) return true;
  // Título descriptivo arriba de la tabla con palabras claras de protocolo
  // (control, examen, trabajo, manipulador, confinado, …) gana frente a
  // banderas cortas dentro de la rejilla (p. ej. "FOOD", etiquetas de grupo).
  if (
    RX_TITULO_PALABRA_RELEVANTE.test(titulo) &&
    titulo.replace(/\s+/g, '').length >= 16
  ) {
    return true;
  }
  return false;
}

function pdfNombreTablaPareceConcatenacionCabeceras(nombre: string): boolean {
  const t = String(nombre ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (pdfLineaEsCabeceraColumnaProtocolo(t)) return true;
  const examDe = t.match(/\bexamen\s+de\s+/gi) ?? [];
  if (examDe.length >= 2) return true;
  if (
    /examen\s+de\s+ingreso/i.test(t) &&
    (/examen\s+periodic/i.test(t) || /examen\s+retiro/i.test(t))
  ) {
    return true;
  }
  return false;
}

function pdfPrimeraFilaDatosIndex(matrix: string[][]): number {
  for (let i = 0; i < matrix.length; i++) {
    const row = matrix[i] ?? [];
    if (pdfRowTieneMarcaActiva(row)) return i;
    if (
      row.some((v) => {
        const t = String(v ?? '').trim();
        return /^x$/i.test(t) || /^[✓✔]$/.test(t) || /^no\s*indica/i.test(t);
      })
    ) {
      return i;
    }
  }
  return -1;
}

/**
 * Primera fila de cabecera (arriba de los datos) que actúa como banda-título
 * de la tabla: un solo rótulo (p. ej. "RED + EKG"), no la fila de tipos EMO
 * en columnas ni el subtítulo largo del perfil.
 */
function pdfFilaEsBandaTituloTabla(row: string[]): string | null {
  if (!row?.length || pdfRowTieneMarcaActiva(row)) return null;
  if (pdfRowEsFilaHeader(row)) return null;

  const textos: Array<{ raw: string; lower: string }> = [];
  for (const cell of row) {
    const raw = String(cell ?? '').replace(/\s+/g, ' ').trim();
    if (!raw || raw.length < 3) continue;
    if (pdfTextoEsHeaderConocido(raw)) continue;
    if (pdfLineaEsMetadataEmpresa(raw)) continue;
    if (esColumnaIndiceNumeracion(raw)) continue;
    if (/^examen\s+de\s+/i.test(raw)) continue;
    textos.push({ raw, lower: raw.toLowerCase() });
  }
  if (!textos.length) return null;

  if (textos.filter((t) => /^examen\s+de\s+/i.test(t.raw)).length >= 2) return null;
  const uniq = new Set(textos.map((t) => t.lower));
  if (uniq.size >= 2) return null;

  const candidato = textos[0]!.raw;
  if (/^examen\s+de\s+/i.test(candidato)) return null;

  if (textos.length === 1 && candidato.length <= 90) return candidato;

  let rep = 0;
  for (const cell of row) {
    if (String(cell ?? '').trim().toLowerCase() === candidato.toLowerCase()) rep++;
  }
  if (rep >= 2 && candidato.length <= 90) return candidato;
  return null;
}

function pdfTituloBandaDesdePosicionEnRejilla(tabla: PdfPerfilTabla): string | null {
  const matrix = tabla.celdas ?? [];
  if (!matrix.length) return null;
  const firstData = pdfPrimeraFilaDatosIndex(matrix);
  const headerRows =
    firstData >= 0
      ? matrix.slice(0, firstData)
      : matrix.slice(0, Math.min(4, matrix.length));
  for (const row of headerRows) {
    const banda = pdfFilaEsBandaTituloTabla(row);
    if (banda) return banda;
  }
  return null;
}

/** Candidatos a título en filas de cabecera (antes de la primera fila con marcas). */
function pdfCandidatosTituloDesdeCeldas(tabla: PdfPerfilTabla): string[] {
  const cellsMatrix = tabla.celdas ?? [];
  if (cellsMatrix.length === 0) return [];

  let firstDataRow = -1;
  for (let i = 0; i < cellsMatrix.length; i++) {
    const row = cellsMatrix[i] ?? [];
    if (pdfRowTieneMarcaActiva(row)) {
      firstDataRow = i;
      break;
    }
    const hasMark = row.some((v) => {
      const t = String(v ?? '').trim();
      return /^x$/i.test(t) || /^[✓✔]$/.test(t) || /^no\s*indica$/i.test(t) || /^no\s*aplica$/i.test(t);
    });
    if (hasMark) {
      firstDataRow = i;
      break;
    }
  }
  const headerRows =
    firstDataRow >= 0
      ? cellsMatrix.slice(0, firstDataRow)
      : cellsMatrix.slice(0, Math.min(4, cellsMatrix.length));

  const HEADER_TOKEN_RX = [
    /^(n\s*[°º.o]?|nro\.?|num\.?|#|item|i?d)$/i,
    /^examen(es)?(\s+(medicos?|m[eé]dicos?))?(\s+a\s+realizar)?$/i,
    /^examen\s+(de\s+)?(ingreso|periodic[oa]|peri[oó]dic[oa]|retiro|anual|complementari[oa])$/i,
    /^(pre\s+ocupacional|preocupacional|pre[\s-]?ingreso|preingreso|peri[oó]dic[oa]|anual|retiro|egreso|empo|emoa|empr|emrp|emr)$/i,
    /^(operativo|administrativo|administrativ[oa]s?|empleados?)$/i,
    /^(tipo\s+de\s+examen|grupo\s+ocupacional|descripci[oó]n(\s+de\s+evaluaciones)?|evaluaciones?)$/i,
    /^(precio\s+sin\s+igv|total|subtotal|adicionales|condicional)$/i,
    /^#(¡)?(ref|n\s*\/?\s*a|null|name|value|div\s*\/?\s*0|num)!?\??$/i,
  ];

  const seen = new Set<string>();
  const cands: string[] = [];
  for (const row of headerRows) {
    const dedupCols = new Set<string>();
    for (const cell of row ?? []) {
      const v = String(cell ?? '').replace(/\s+/g, ' ').trim();
      if (!v || v.length < 4) continue;
      if (pdfTextoEsHeaderConocido(v)) continue;
      if (pdfLineaEsMetadataEmpresa(v)) continue;
      if (dedupCols.has(v)) continue;
      dedupCols.add(v);
      if (HEADER_TOKEN_RX.some((rx) => rx.test(v))) continue;
      if (seen.has(v)) continue;
      seen.add(v);
      cands.push(v);
    }
  }
  return cands;
}

function pdfBannerDesdeFilasInicio(tabla: PdfPerfilTabla, primerasFilas = 3): string | null {
  for (const row of (tabla.celdas ?? []).slice(0, primerasFilas)) {
    if (!row || row.length === 0) continue;
    if (pdfRowTieneMarcaActiva(row)) continue;
    const significativos = new Set<string>();
    let repeticionesUnico = 0;
    let candidato: string | null = null;
    for (const cell of row) {
      const t = String(cell ?? '').trim();
      if (!t) continue;
      if (pdfTextoEsHeaderConocido(t)) continue;
      if (pdfLineaEsMetadataEmpresa(t)) continue;
      significativos.add(t);
    }
    if (significativos.size !== 1) continue;
    candidato = [...significativos][0]!;
    for (const cell of row) {
      const t = String(cell ?? '').trim();
      if (t === candidato) repeticionesUnico++;
    }
    const nonEmpty = row.filter((c) => String(c ?? '').trim()).length;
    if (
      candidato.length >= 4 &&
      !/^[\d\s.,/%-]+$/.test(candidato) &&
      (repeticionesUnico >= 2 || (repeticionesUnico >= 1 && nonEmpty <= 2))
    ) {
      return candidato;
    }
  }
  return null;
}

function limpiarErroresExcelEnTextoPdf(s: string): string {
  let x = String(s ?? '')
    .replace(RX_CELDA_ERROR_EXCEL, ' ')
    .replace(/\s*[·•]\s*[·•]+/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
  x = x.replace(/^[·•]\s*/, '').replace(/\s*[·•]\s*$/g, '').trim();
  return x;
}

/**
 * Título visible de una tabla PDF (vista previa, revisión de perfiles):
 * banda superior en la rejilla, banner repetido, contexto ANEXO/NOTA,
 * `nombre` de tabla, candidatos en cabecera; fallback `Tabla N`.
 */
function pdfTruncarTituloSeccion(out: string): string {
  const MAX = 200;
  if (out.length <= MAX) return out;
  let t = out.slice(0, MAX).trimEnd();
  const lastSep = t.lastIndexOf(' · ');
  if (lastSep > 40) t = t.slice(0, lastSep).trim();
  return `${t}…`;
}

export function pdfTituloSeccionDesdeTabla(tabla: PdfPerfilTabla): string {
  const ctxRaw = String((tabla as { contexto_encima?: string | null }).contexto_encima ?? '').trim();
  const ctxTitulo = ctxRaw ? pdfContextoEncimaParaTitulo(ctxRaw) : '';
  const nombreLimpio = limpiarErroresExcelEnTextoPdf(String(tabla.nombre ?? '').trim());

  const bandaPosicion = pdfTituloBandaDesdePosicionEnRejilla(tabla);
  const bandaCorta = bandaPosicion && pdfTituloPareceBandaCorta(bandaPosicion) ? bandaPosicion : null;
  const ctxBannerCorto = ctxRaw ? pdfContextoEncimaBannerCorto(ctxRaw) : null;
  const ctxContaminado = ctxRaw
    ? pdfContextoEncimaPareceContaminadoConTablaPrevia(ctxRaw)
    : false;

  // 0a) Si el contexto está contaminado con datos de la tabla previa
  //     (precios, "PRECIO SIN IGV", cabeceras EMO repetidas) y existe
  //     una banda-título sólida dentro de la rejilla (texto único
  //     repetido), preferir la banda interna como título de la sección.
  //     Caso típico: "ADICIONALES" / "CONDICIONAL" en Transaltisa, donde
  //     el contexto arrastró líneas de la tabla principal.
  if (bandaPosicion && ctxContaminado) {
    return pdfTruncarTituloSeccion(bandaPosicion);
  }

  // 0b) Si la propia rejilla tiene una banda corta en mayúsculas (p.ej. "RED + EKG"),
  //     usarla antes que contextos largos que suelen venir arrastrados de exámenes.
  if (bandaCorta) {
    return pdfTruncarTituloSeccion(bandaCorta);
  }

  // 0c) Si encima de la tabla aparece una línea corta tipo banner y la banda interna
  //     no está disponible, usar esa línea inmediata de contexto.
  if (ctxBannerCorto && !pdfNombreTablaEsGenerico(ctxBannerCorto)) {
    return pdfTruncarTituloSeccion(ctxBannerCorto);
  }

  // 0) Contexto fuera de la rejilla con título de sección "fuerte" (ANEXO/NOTA + EXAMEN MÉDIC/CONTROL/…).
  //    Tiene prioridad sobre banderas internas cortas tipo "FOOD" o etiquetas de grupo,
  //    pero NO sobre la banda interna si el contexto vino contaminado de la tabla previa.
  if (
    ctxTitulo &&
    !pdfNombreTablaEsGenerico(ctxTitulo) &&
    !ctxContaminado &&
    pdfContextoEncimaEsTituloSeccionPrioritario(ctxRaw)
  ) {
    return pdfTruncarTituloSeccion(ctxTitulo);
  }

  // 1) Primera banda-título dentro de la rejilla (fila superior antes de los datos).
  if (bandaPosicion) return pdfTruncarTituloSeccion(bandaPosicion);

  // 2) Banner repetido en celdas de las primeras filas (p. ej. "RED + EKG").
  const banner = pdfBannerDesdeFilasInicio(tabla);
  if (banner) return pdfTruncarTituloSeccion(banner);

  // 3) Contexto fuera de la rejilla — sólo si `nombre` parece concatenación de cabeceras.
  if (
    ctxTitulo &&
    !pdfNombreTablaEsGenerico(ctxTitulo) &&
    pdfNombreTablaPareceConcatenacionCabeceras(nombreLimpio)
  ) {
    return pdfTruncarTituloSeccion(ctxTitulo);
  }

  // 4) Nombre asignado por el backend (si no es genérico ni concatenación de cabeceras).
  if (
    nombreLimpio &&
    !pdfNombreTablaEsGenerico(nombreLimpio) &&
    !pdfLineaEsMetadataEmpresa(nombreLimpio) &&
    !pdfNombreTablaPareceConcatenacionCabeceras(nombreLimpio)
  ) {
    return pdfTruncarTituloSeccion(nombreLimpio);
  }

  // 5) Primer candidato en cabecera que no sea cabecera de columna EMO.
  for (const cand of pdfCandidatosTituloDesdeCeldas(tabla)) {
    if (cand.length >= 4 && !pdfLineaEsMetadataEmpresa(cand) && !pdfLineaEsCabeceraColumnaProtocolo(cand)) {
      return pdfTruncarTituloSeccion(cand);
    }
  }

  // 6) Contexto geométrico restante (sin RUC ni cabeceras EMO en columnas).
  if (ctxTitulo && !pdfNombreTablaEsGenerico(ctxTitulo)) {
    return pdfTruncarTituloSeccion(ctxTitulo);
  }

  return pdfTruncarTituloSeccion(`Tabla ${tabla.id ?? 0}`);
}

function clonarPdfTabla(tabla: PdfPerfilTabla): PdfPerfilTabla {
  const out: PdfPerfilTabla = {
    id: tabla.id,
    nombre: tabla.nombre,
    filas: tabla.filas,
    columnas: tabla.columnas,
    celdas: (tabla.celdas ?? []).map((r) => [...(r ?? [])]),
  };
  const ctx = (tabla.contexto_encima ?? '').trim();
  if (ctx) out.contexto_encima = ctx;
  const ctxTipo = String((tabla as { contexto_encima_tipo?: string | null }).contexto_encima_tipo ?? '').trim();
  if (ctxTipo) (out as { contexto_encima_tipo?: string }).contexto_encima_tipo = ctxTipo;
  return out;
}

/**
 * Detecta filas-título dentro de una tabla y las usa para partir la
 * tabla en sub-tablas. Las filas-título no se incluyen en los datos
 * (no son exámenes) sino que se usan como `nombre` de la sub-tabla.
 *
 * Si la tabla no contiene filas-título internas, se devuelve tal cual.
 */
function pdfPartirTablaPorTitulosInternos(tabla: PdfPerfilTabla): PdfPerfilTabla[] {
  const celdas = tabla.celdas ?? [];
  const filas: string[][] = celdas.map((r) =>
    (r ?? []).map((c) => String(c ?? '').replace(/\s+/g, ' ').trim())
  );
  const nFilas = filas.length;
  if (nFilas === 0) return [tabla];

  const titulos: Array<{ rowIdx: number; texto: string }> = [];
  for (let i = 0; i < nFilas; i++) {
    const tit = pdfRowComoTituloSeccion(filas[i]!);
    if (!tit) continue;
    // Sólo consideramos esta fila como un verdadero corte de tabla si la
    // siguiente fila no vacía vuelve a ser una fila-header (la tabla se
    // “reinicia” con sus propias cabeceras OPERATIVO / ADMINISTRATIVO /
    // PRE OCUPACIONAL / etc.). Si simplemente es una fila-subcategoría
    // tipo "3. EVALUACIÓN OFTALMOLÓGICA" no debe partir nada.
    let siguienteHeader = false;
    for (let j = i + 1; j < nFilas; j++) {
      const r = filas[j]!;
      const tieneTexto = r.some((c) => String(c ?? '').trim());
      if (!tieneTexto) continue;
      if (pdfRowEsFilaHeader(r)) siguienteHeader = true;
      break;
    }
    if (!siguienteHeader) continue;
    titulos.push({ rowIdx: i, texto: tit });
  }
  if (titulos.length === 0) return [tabla];

  const subTablas: PdfPerfilTabla[] = [];
  let currentStart = 0;
  let currentTitle = (tabla.nombre || '').trim();

  const flush = (endExclusivo: number) => {
    if (endExclusivo <= currentStart) return;
    const slice = celdas.slice(currentStart, endExclusivo);
    // Sólo emitimos la sub-tabla si tiene contenido útil (>=1 fila con marca
    // o >=2 filas con texto significativo).
    let tieneMarca = false;
    let conTexto = 0;
    for (const r of slice) {
      if (pdfRowTieneMarcaActiva(r ?? [])) tieneMarca = true;
      if ((r ?? []).some((c) => String(c ?? '').trim())) conTexto++;
    }
    if (!tieneMarca && conTexto < 2) return;
    const frag: PdfPerfilTabla = {
      id: tabla.id,
      nombre: currentTitle || (tabla.nombre || ''),
      filas: slice.length,
      columnas: tabla.columnas,
      celdas: slice.map((r) => [...(r ?? [])]),
    };
    const ctxPadre = (tabla.contexto_encima ?? '').trim();
    if (ctxPadre) frag.contexto_encima = ctxPadre;
    const ctxTipoPadre = String((tabla as { contexto_encima_tipo?: string | null }).contexto_encima_tipo ?? '').trim();
    if (ctxTipoPadre) (frag as { contexto_encima_tipo?: string }).contexto_encima_tipo = ctxTipoPadre;
    subTablas.push(frag);
  };

  for (const t of titulos) {
    flush(t.rowIdx);
    currentStart = t.rowIdx + 1;
    currentTitle = t.texto;
  }
  flush(nFilas);

  if (subTablas.length === 0) return [tabla];
  return subTablas;
}

/**
 * Alinea (paddea o recorta a la izquierda) las filas-cabecera de una
 * tabla "solo cabeceras" para que tengan el mismo número de columnas
 * que la tabla de datos a la que se van a anteponer. Asumimos que la
 * cabecera "más estrecha" cubre las mismas columnas perfiles del lado
 * derecho que la tabla de datos.
 */
function pdfCabecerasAlineadas(
  cabecerasRows: string[][],
  targetCols: number
): string[][] {
  const srcCols = cabecerasRows.reduce((m, r) => Math.max(m, (r ?? []).length), 0);
  if (srcCols === targetCols) {
    return cabecerasRows.map((r) => [...(r ?? [])]);
  }
  if (srcCols < targetCols) {
    const padding = targetCols - srcCols;
    return cabecerasRows.map((r) => [
      ...(new Array(padding).fill('') as string[]),
      ...((r ?? []) as string[]),
    ]);
  }
  // Si el header tiene MÁS columnas que la tabla de datos, recortamos
  // por la izquierda (las columnas extra suelen ser de margen lateral).
  return cabecerasRows.map((r) => (r ?? []).slice(srcCols - targetCols));
}

/**
 * Pre-procesa el array de tablas PDF:
 *  - Detecta tablas "solo cabeceras" (sin filas con marcas) y las
 *    retiene para anteponerlas a la primera tabla con datos siguiente,
 *    transfiriendo además su nombre.
 *  - Parte tablas que internamente contienen varias secciones
 *    (ADICIONALES / CONDICIONAL / etc.) detectando filas-título
 *    spanned, y a cada sub-tabla resultante le antepone las filas
 *    cabecera capturadas para que conserven el header EMO original.
 */
/**
 * Fusiona tablas consecutivas que en realidad son una sola lógica que el
 * extractor del backend partió por un gap vertical (típico cuando hay
 * sub-rows numeradas que generan filas casi vacías y rompen la rejilla).
 *
 * Criterio genérico (sin patrones por cliente):
 *  - Mismo número de columnas.
 *  - La tabla padre (anterior) trae al menos una fila con tipos EMO o
 *    una fila-título de sección reconocible: es claramente "la tabla buena".
 *  - La candidata a continuación NO tiene su propio header EMO en sus
 *    primeras 3 filas (no aparece PRE OCUPACIONAL / ANUAL / RETIRO …).
 *  - La candidata NO empieza con una fila-título banner (ADICIONALES,
 *    CONDICIONAL, etc.) que indique un cambio de sección.
 *
 * Cuando coinciden todos los criterios, las celdas de la candidata se
 * concatenan al final del padre y la candidata se descarta. Esto evita
 * tablas "fantasma" con cabeceras genéricas tipo "Columna 1, Columna 2"
 * en la vista previa, y permite que el parser de perfiles trate todo el
 * cuerpo como un solo bloque sin necesidad de heredar plantilla.
 */
function fusionarTablasContinuacion(tables: PdfPerfilTabla[]): PdfPerfilTabla[] {
  if (tables.length < 2) return tables;

  const tieneHeaderEmoPropio = (tabla: PdfPerfilTabla, primerasFilas = 3): boolean => {
    for (const row of (tabla.celdas ?? []).slice(0, primerasFilas)) {
      if (countTipoEmoInRow(row ?? []) > 0) return true;
    }
    return false;
  };
  const tieneFilaTituloBanner = (tabla: PdfPerfilTabla, primerasFilas = 3): boolean => {
    for (const row of (tabla.celdas ?? []).slice(0, primerasFilas)) {
      if (pdfRowComoTituloSeccion(row ?? []) != null) return true;
      // Caso típico: un mismo texto NO-header se repite en varias celdas
      // contiguas (banner de sección expandido tipo "ADICIONALES" / "CONDICIONAL").
      // `pdfRowComoTituloSeccion` lo descarta por la regla de repeticiones,
      // pero a efectos de fusión sí queremos respetarlo como un cambio de
      // sección y NO unir esta tabla con la anterior.
      if (pdfRowTieneMarcaActiva(row ?? [])) continue;
      const significativos = new Set<string>();
      for (const cell of row ?? []) {
        const t = String(cell ?? '').trim();
        if (!t) continue;
        if (pdfTextoEsHeaderConocido(t)) continue;
        significativos.add(t);
      }
      if (significativos.size === 1) {
        const unico = [...significativos][0]!;
        if (unico.length >= 4 && !/^[\d\s.,/%-]+$/.test(unico)) return true;
      }
    }
    return false;
  };

  const fusionadas: PdfPerfilTabla[] = [];
  for (const tabla of tables) {
    const last = fusionadas[fusionadas.length - 1];
    const mismoAncho =
      last != null && (last.columnas ?? 0) > 0 && tabla.columnas === last.columnas;
    const padreEsBuena = last != null && (tieneHeaderEmoPropio(last) || tieneFilaTituloBanner(last));
    const hijaEsContinuacion =
      !!tabla.celdas?.length &&
      !tieneHeaderEmoPropio(tabla) &&
      !tieneFilaTituloBanner(tabla);
    if (last && mismoAncho && padreEsBuena && hijaEsContinuacion) {
      const celdasUnidas = [
        ...(last.celdas ?? []).map((r) => [...(r ?? [])]),
        ...(tabla.celdas ?? []).map((r) => [...(r ?? [])]),
      ];
      fusionadas[fusionadas.length - 1] = {
        ...last,
        filas: celdasUnidas.length,
        celdas: celdasUnidas,
      };
      continue;
    }
    fusionadas.push(tabla);
  }
  return fusionadas;
}

export function splitPdfTablasEnSubtablas(tablesEntrada: PdfPerfilTabla[]): PdfPerfilTabla[] {
  const tables = fusionarTablasContinuacion(tablesEntrada ?? []);
  const out: PdfPerfilTabla[] = [];
  let cabecerasPendientes: string[][] | null = null;
  let nombrePendiente: string | null = null;

  // Las cabeceras compartidas entre sub-tablas son las filas que NO son
  // “fila-título spanned” (esas son banner del propio PDF y se reflejarán
  // en el `nombre` de cada sub-tabla, no necesitan duplicarse en cada
  // matriz). Así anteponemos a cada sub-tabla las filas TIPO DE EXAMEN /
  // PRE OCUPACIONAL / GRUPO OCUPACIONAL etc. que daban a la tabla original
  // su estructura de tipos EMO.
  const filtrarFilasNoTitulo = (rows: string[][]): string[][] =>
    rows.filter((r) => {
      const tit = pdfRowComoTituloSeccion(r ?? []);
      return tit == null;
    });

  const aplicarCabecerasYNombre = (
    sub: PdfPerfilTabla,
    esPrimera: boolean
  ): PdfPerfilTabla => {
    let celdas = (sub.celdas ?? []).map((r) => [...(r ?? [])]);
    let nombre = sub.nombre || '';

    if (cabecerasPendientes && cabecerasPendientes.length > 0) {
      const sinTitulo = filtrarFilasNoTitulo(cabecerasPendientes);
      if (sinTitulo.length > 0) {
        const alineadas = pdfCabecerasAlineadas(sinTitulo, sub.columnas);
        celdas = [...alineadas, ...celdas];
      }
    }
    if (esPrimera && (!nombre || pdfNombreTablaEsGenerico(nombre)) && nombrePendiente) {
      nombre = nombrePendiente;
    }
    const out: PdfPerfilTabla = {
      id: sub.id,
      nombre,
      filas: celdas.length,
      columnas: sub.columnas,
      celdas,
    };
    const ctx = (sub.contexto_encima ?? '').trim();
    if (ctx) out.contexto_encima = ctx;
    const ctxTipoSub = String((sub as { contexto_encima_tipo?: string | null }).contexto_encima_tipo ?? '').trim();
    if (ctxTipoSub) (out as { contexto_encima_tipo?: string }).contexto_encima_tipo = ctxTipoSub;
    return out;
  };

  for (let idx = 0; idx < tables.length; idx++) {
    const tabla = tables[idx]!;
    if (pdfTablaEsSoloCabeceras(tabla)) {
      // Acumulamos sus filas — pueden ser varias tablas de cabecera
      // consecutivas (algunos PDF las parten en 2).
      const nuevasCabeceras = (tabla.celdas ?? [])
        .map((r) => (r ?? []).map((c) => String(c ?? '')))
        .filter((r) => r.some((c) => c.trim().length > 0));
      if (nuevasCabeceras.length > 0) {
        const previas: string[][] = cabecerasPendientes ?? [];
        cabecerasPendientes = [...previas, ...nuevasCabeceras];
      }
      const nm = (tabla.nombre || '').trim();
      if (nm && !pdfNombreTablaEsGenerico(nm)) {
        nombrePendiente = nm;
      }
      continue;
    }
    const subTablas = pdfPartirTablaPorTitulosInternos(tabla);
    for (let i = 0; i < subTablas.length; i++) {
      out.push(aplicarCabecerasYNombre(subTablas[i]!, i === 0));
    }
    cabecerasPendientes = null;
    nombrePendiente = null;
  }

  // Re-asignamos id correlativos para que la UI los muestre 1..N y
  // damos un nombre fallback cuando aplique.
  return out.map((t, i) => ({
    ...clonarPdfTabla(t),
    id: i + 1,
    nombre: t.nombre && !pdfNombreTablaEsGenerico(t.nombre) ? t.nombre : `Tabla ${i + 1}`,
  }));
}

/**
 * Extrae los perfiles propuestos a partir de tablas de PDF (ya parseadas
 * por el backend). Es independiente de los textos del cliente: solo se
 * apoya en patrones de tipo EMO y de marcas activas.
 */
export function extraerPerfilesProtocoloDesdePdfTablas(
  tablesEntrada: PdfPerfilTabla[]
): PerfilProtocoloPropuesto[] {
  const tables = splitPdfTablasEnSubtablas(tablesEntrada ?? []);
  const perfilesMap = new Map<string, PerfilProtocoloPropuesto>();
  const textosPorPerfil = new Map<string, Set<string>>();

  /**
   * Plantilla heredable: si una tabla tiene tipos EMO en su header pero
   * está partida con la(s) siguiente(s) (sin datos suficientes propios),
   * guardamos su header y lo aplicamos a las próximas tablas que sí tengan
   * datos, alineando por orden de columnas con marcas activas.
   */
  let plantillaPendiente: EmoHeaderTemplate | null = null;

  for (let tablaIdx = 0; tablaIdx < tables.length; tablaIdx++) {
    const tabla = tables[tablaIdx]!;
    const ctxTituloPresente = String(
      (tabla as { contexto_encima?: string | null }).contexto_encima ?? ''
    )
      .replace(/\r\n/g, '\n')
      .trim();
    if (ctxTituloPresente) {
      // Sólo descartamos la plantilla pendiente si el contexto encima
      // introduce un tipo EMO o sección genuinamente nueva. Cuando el
      // extractor del backend arrastra texto del cuerpo de la tabla anterior
      // (caso típico: la tabla principal se parte en dos por gap vertical),
      // mantener la plantilla evita perfiles duplicados con nombres genéricos.
      const detCtx = detectarTipoEmoDesdeContextoEncimaApilado(ctxTituloPresente);
      const tiposEnPlantilla = new Set(
        (plantillaPendiente?.perfiles ?? []).map((p) => p.tipo).filter((t): t is TipoEmo => t != null)
      );
      const traeTipoNuevo =
        detCtx.tipo != null && tiposEnPlantilla.size > 0 && !tiposEnPlantilla.has(detCtx.tipo);
      // Sin plantilla activa o con tipo realmente nuevo → reseteamos.
      if (!plantillaPendiente || traeTipoNuevo) {
        plantillaPendiente = null;
      }
    }
    const filas: string[][] = (tabla.celdas ?? []).map((row) =>
      (row ?? []).map((c) => String(c ?? '').replace(/\s+/g, ' ').trim())
    );
    if (filas.length < 2) continue;
    const totalCols = filas.reduce((m, r) => Math.max(m, r.length), 0);
    if (totalCols < 2) continue;

    const { filaHeaderIdx, primeraFilaDatos } = detectarFilaHeaderPdf(filas);
    let headerRow: string[] = [];
    let headerRows: string[][] = [];
    let columnasPerfil: ColumnaPerfilPdf[] = [];
    let filasDatos: string[][] = [];

    // Camino A: la tabla tiene filas de datos detectables (con o sin header propio).
    if (primeraFilaDatos >= 0) {
      headerRow = filaHeaderIdx >= 0 ? filas[filaHeaderIdx] : [];
      for (let r = 0; r < primeraFilaDatos; r++) {
        const row = filas[r];
        if (!rowIsBlank(row ?? [])) headerRows.push(row ?? []);
      }
      for (let c = 0; c < totalCols; c++) {
        if (esColumnaIndiceNumeracionPdf(c, headerRows, headerRow, filas.slice(primeraFilaDatos))) {
          continue;
        }
        const { tipo, label } = detectarTipoEmoDesdeHeader(String(headerRow[c] ?? ''));
        if (tipo) columnasPerfil.push({ idx: c, tipo, label, desdeHeader: true });
      }
      filasDatos = filas.slice(primeraFilaDatos);

      // Si no encontramos tipos EMO en headerRow pero hay plantilla
      // pendiente y las marcas se alinean en cantidad → aplicar plantilla.
      // (El guard original `!ctxTituloPresente` era demasiado estricto: el
      // backend a veces empaqueta el cuerpo de la tabla anterior como
      // `contexto_encima` cuando una tabla lógica se fragmenta. La lógica de
      // reseteo de `plantillaPendiente` arriba ya filtra los casos en que
      // el contexto introduce un tipo EMO realmente nuevo.)
      if (columnasPerfil.length === 0 && plantillaPendiente) {
        // Estrategia 1 (preferida): la tabla nueva conserva las mismas
        // posiciones de columna que la plantilla original (caso típico de
        // sub-tablas de protocolo: PERFIL / ADICIONALES / CONDICIONAL todas
        // mantienen las mismas columnas-perfil). En ese caso aplicamos la
        // plantilla sobre las posiciones exactas `idxOriginal`, incluso si
        // alguna columna trae 0 o 1 marca — así no perdemos perfiles
        // administrativos (o de retiro) con pocas marcas.
        const perfilesEnRango = plantillaPendiente.perfiles.filter(
          (p) =>
            p.idxOriginal < totalCols &&
            !esColumnaIndiceNumeracionPdf(p.idxOriginal, headerRows, headerRow, filasDatos)
        );
        const algunaConMarca =
          perfilesEnRango.length > 0 &&
          perfilesEnRango.some(
            (p) => countMarksInColumn(filasDatos, p.idxOriginal) >= 1
          );
        if (
          perfilesEnRango.length === plantillaPendiente.perfiles.length &&
          algunaConMarca
        ) {
          // Si esta tabla trae su propio banner-título (ADICIONALES,
          // CONDICIONAL, EXAMENES PSICOLÓGICOS, etc.) — distinto al sheet
          // de la plantilla origen — los perfiles deben quedar en una
          // pestaña separada, no fusionarse con los de la tabla padre.
          // En cambio, si es un fragmento geométrico de la misma tabla
          // lógica (mismo sheet) sí queremos fusionar para no duplicar
          // perfiles con nombres genéricos.
          const sheetTablaActual = pdfTituloSeccionDesdeTabla(tabla);
          const fusionar =
            sheetTablaActual.trim().toLowerCase() ===
            (plantillaPendiente.sheetName || '').trim().toLowerCase();
          // Cuando esta tabla trae su propio banner-título distinto (ADICIONALES,
          // CONDICIONAL, EXÁMENES PSICOLÓGICOS, …) NO podemos seguir afirmando
          // que sus columnas son PREOC/ANUAL/RETIRO solo por compartir geometría
          // con la tabla padre: la tabla nueva no rotula explícitamente esos
          // tipos. Esos perfiles deben quedar como tipo=null (caerán en "Otros").
          // Si en cambio es un fragmento geométrico de la misma tabla lógica
          // (mismo banner) sí heredamos tipo para fusionar con el padre.
          columnasPerfil = perfilesEnRango.map((p) => ({
            idx: p.idxOriginal,
            tipo: fusionar ? p.tipo : null,
            label: fusionar ? p.label : 'Otro',
            desdeHeader: true,
            heredadoDeTablaId: fusionar ? plantillaPendiente!.ownerTablaId : undefined,
            heredadoIdxOriginal: p.idxOriginal,
          }));
          // Conservamos los headerRows de la plantilla porque las
          // posiciones de columna no cambiaron.
          headerRows = plantillaPendiente.headerRows;
          headerRow = headerRows[headerRows.length - 1] ?? [];
        }
        // Estrategia 2 (fallback): la geometría cambió, intentamos el match
        // por orden con el criterio antiguo (≥2 marcas).
        if (columnasPerfil.length === 0) {
          const colsConMarcas: number[] = [];
          for (let c = 0; c < totalCols; c++) {
            if (esColumnaIndiceNumeracionPdf(c, headerRows, headerRow, filasDatos)) continue;
            if (countMarksInColumn(filasDatos, c) >= 2) colsConMarcas.push(c);
          }
          if (colsConMarcas.length === plantillaPendiente.perfiles.length) {
            // Mismo razonamiento que en Estrategia 1: si la tabla actual no
            // trae su propia cabecera de tipo EMO, no podemos afirmar el tipo
            // heredado salvo que sea un fragmento del mismo banner.
            const sheetTablaActual = pdfTituloSeccionDesdeTabla(tabla);
            const fusionar =
              sheetTablaActual.trim().toLowerCase() ===
              (plantillaPendiente.sheetName || '').trim().toLowerCase();
            columnasPerfil = colsConMarcas.map((c, i) => ({
              idx: c,
              tipo: fusionar ? plantillaPendiente!.perfiles[i].tipo : null,
              label: fusionar ? plantillaPendiente!.perfiles[i].label : 'Otro',
              desdeHeader: true,
              heredadoDeTablaId: fusionar ? plantillaPendiente!.ownerTablaId : undefined,
              heredadoIdxOriginal: plantillaPendiente!.perfiles[i].idxOriginal,
            }));
            headerRows = plantillaPendiente.headerRows.map((row) => {
              const nueva: string[] = new Array(totalCols).fill('');
              colsConMarcas.forEach((c, i) => {
                nueva[c] = row[plantillaPendiente!.perfiles[i].idxOriginal] ?? '';
              });
              return nueva;
            });
            headerRow = headerRows[headerRows.length - 1] ?? [];
          }
        }
      }

      // Si AÚN no hay columnas-perfil → camino “tabla por puesto” (sin tipos EMO).
      if (columnasPerfil.length === 0) {
        for (let c = 0; c < totalCols; c++) {
          if (esColumnaIndiceNumeracionPdf(c, headerRows, headerRow, filasDatos)) continue;
          const marcas = countMarksInColumn(filasDatos, c);
          if (marcas >= 2) {
            const tieneNombre = headerRows.some((r) => String(r[c] ?? '').trim().length > 0);
            if (tieneNombre) {
              columnasPerfil.push({ idx: c, tipo: null, label: 'Otro', desdeHeader: false });
            }
          }
        }
      }

      // Texto libre encima de la rejilla (PDF): el backend lo coloca en
      // `contexto_encima` cuando el tipo EMO (PREOC / ANUAL / RETIRO…)
      // aparece como título fuera de las celdas, típico de protocolos con
      // ANEXO + frase de tipo antes de la tabla de perfiles por cargo.
      const ctxEncima = String(
        (tabla as { contexto_encima?: string | null }).contexto_encima ?? ''
      )
        .replace(/\n+/g, ' ')
        .trim();
      const ctxParaTipoEmo = ctxEncimaParaInferenciaTipoEmoPdf(tabla);
      if (ctxEncima) {
        const detCtx = detectarTipoEmoDesdeContextoEncimaApilado(ctxParaTipoEmo);
        if (detCtx.tipo && columnasPerfil.some((cp) => cp.tipo == null)) {
          columnasPerfil = columnasPerfil.map((cp) =>
            cp.tipo == null
              ? {
                  ...cp,
                  tipo: detCtx.tipo,
                  label: detCtx.label || cp.label,
                  tipoDesdeContextoEncima: true,
                }
              : cp
          );
        }
        if (detCtx.tipo) {
          const ya = new Set(columnasPerfil.map((cp) => cp.idx));
          for (let c = 0; c < totalCols; c++) {
            if (ya.has(c)) continue;
            if (esColumnaIndiceNumeracionPdf(c, headerRows, headerRow, filasDatos)) continue;
            if (countMarksInColumn(filasDatos, c) < 1) continue;
            const tieneNombre = headerRows.some((r) => String(r[c] ?? '').trim().length > 0);
            if (!tieneNombre) continue;
            columnasPerfil.push({
              idx: c,
              tipo: detCtx.tipo,
              label: detCtx.label || 'Otro',
              desdeHeader: true,
              tipoDesdeContextoEncima: true,
            });
          }
        }
      }

      // Si ninguna columna alcanzó el umbral ≥2 marcas (tablas con pocos
      // exámenes por perfil) pero el PDF trae el tipo EMO fuera de la rejilla
      // (`contexto_encima`), reconstruimos columnas con ≥1 marca para no
      // perder perfiles (caso típico: SODEXO / anexos con columnas “finas”).
      if (columnasPerfil.length === 0 && ctxEncima) {
        const detResc = detectarTipoEmoDesdeContextoEncimaApilado(ctxParaTipoEmo);
        // Si el contexto trae un tipo EMO explícito, una columna con ≥1
        // marca se acepta como perfil con ese tipo. Si NO trae tipo
        // (p. ej. "EXAMENES ADICIONALES PARA TRABAJOS EN ESPACIOS
        // CONFINADOS"), tratamos la tabla como un único perfil de tipo
        // "Otro" usando el título como nombre. Siempre tomamos la columna
        // con más marcas para no incluir columnas vacías o decorativas.
        let mejorCol = -1;
        let mejorMarcas = 0;
        for (let c = 0; c < totalCols; c++) {
          if (esColumnaIndiceNumeracionPdf(c, headerRows, headerRow, filasDatos)) continue;
          const m = countMarksInColumn(filasDatos, c);
          if (m > mejorMarcas) {
            mejorMarcas = m;
            mejorCol = c;
          }
        }
        if (mejorCol >= 0 && mejorMarcas >= 1) {
          if (detResc.tipo) {
            for (let c = 0; c < totalCols; c++) {
              if (esColumnaIndiceNumeracionPdf(c, headerRows, headerRow, filasDatos)) continue;
              if (countMarksInColumn(filasDatos, c) < 1) continue;
              columnasPerfil.push({
                idx: c,
                tipo: detResc.tipo,
                label: detResc.label,
                desdeHeader: true,
                tipoDesdeContextoEncima: true,
              });
            }
          } else {
            columnasPerfil.push({
              idx: mejorCol,
              tipo: null,
              label: 'Otro',
              desdeHeader: false,
              tipoDesdeContextoEncima: true,
            });
          }
        }
      }

      columnasPerfil = filtrarColumnasIndiceNumeracionPdf(
        columnasPerfil,
        headerRows,
        headerRow,
        filasDatos
      );
    }

    // Camino B: la tabla no tiene fila de datos detectable, pero podría
    // exponer tipos EMO en alguna fila → guardarla como plantilla heredable.
    if (primeraFilaDatos < 0) {
      const headerOnlyRows: string[][] = [];
      let candidateHeaderRow: string[] = [];
      for (let r = 0; r < filas.length; r++) {
        const row = filas[r] ?? [];
        if (!rowIsBlank(row)) {
          headerOnlyRows.push(row);
          if (countTipoEmoInRow(row) > 0) candidateHeaderRow = row;
        }
      }
      const perfiles: Array<{ idxOriginal: number; tipo: TipoEmo | null; label: string }> = [];
      for (let c = 0; c < totalCols; c++) {
        if (esColumnaIndiceNumeracion(String(candidateHeaderRow[c] ?? ''))) continue;
        const { tipo, label } = detectarTipoEmoDesdeHeader(String(candidateHeaderRow[c] ?? ''));
        if (tipo) perfiles.push({ idxOriginal: c, tipo, label });
      }
      if (perfiles.length > 0) {
        const nombresPorColumna = new Map<number, string>();
        for (const p of perfiles) {
          const nm = limpiarErroresExcelEnTextoPdf(nombreDesdeHeadersPdf(headerOnlyRows, p.idxOriginal));
          if (nm) nombresPorColumna.set(p.idxOriginal, nm);
        }
        plantillaPendiente = {
          headerRows: headerOnlyRows,
          perfiles,
          sheetName: pdfTituloSeccionDesdeTabla(tabla),
          ownerTablaId: tabla.id ?? tablaIdx,
          nombresPorColumna,
        };
      }
      continue;
    }

    if (columnasPerfil.length === 0) continue;
    if (filasDatos.length === 0) continue;

    const { colsDescripcion } = detectarColumnasDescripcionPdf(
      filasDatos,
      columnasPerfil,
      totalCols,
      headerRow
    );
    if (colsDescripcion.length === 0) continue;

    const sheetName = pdfTituloSeccionDesdeTabla(tabla);

    // Si justamente esta tabla SÍ tiene tipos EMO en cabecera de columnas
    // (no solo inferidos desde `contexto_encima`), la usamos como plantilla
    // heredable para fragmentos siguientes sin cabecera EMO propia.
    const tieneTiposEmoEnHeaderDeColumnas = columnasPerfil.some(
      (cp) => cp.tipo != null && cp.desdeHeader && !cp.tipoDesdeContextoEncima
    );
    if (tieneTiposEmoEnHeaderDeColumnas) {
      const nombresPorColumna = new Map<number, string>();
      for (const cp of columnasPerfil) {
        if (cp.tipo == null) continue;
        const nm = limpiarErroresExcelEnTextoPdf(nombreDesdeHeadersPdf(headerRows, cp.idx));
        if (nm) nombresPorColumna.set(cp.idx, nm);
      }
      plantillaPendiente = {
        headerRows,
        perfiles: columnasPerfil
          .filter((cp) => cp.tipo != null)
          .map((cp) => ({ idxOriginal: cp.idx, tipo: cp.tipo, label: cp.label })),
        sheetName,
        ownerTablaId: tabla.id ?? tablaIdx,
        nombresPorColumna,
      };
    }

    for (const cp of columnasPerfil) {
      // Si la columna se hereda de una plantilla (la tabla actual es un
      // fragmento de una tabla lógica del PDF), preferimos el nombre del
      // perfil de la tabla origen para no terminar con "Perfil ANUAL"
      // genérico cuando la sub-tabla no tiene su propio header EMO.
      let nombrePorHeader = '';
      if (cp.heredadoDeTablaId != null) {
        // 1) Mapa de nombres por columna preservado en la plantilla.
        const nombreHeredado = plantillaPendiente?.nombresPorColumna?.get(
          cp.heredadoIdxOriginal ?? cp.idx
        );
        if (nombreHeredado) nombrePorHeader = nombreHeredado;
      }
      if (!nombrePorHeader) {
        nombrePorHeader = limpiarErroresExcelEnTextoPdf(nombreDesdeHeadersPdf(headerRows, cp.idx));
      }
      // El título de sección / pestaña va en `sheet_name` (desde
      // `contexto_encima` + anclas). El nombre del perfil es sólo lo que
      // describe la columna en la cabecera de la tabla (evita duplicar
      // “ANEXO 1 · EXAMEN…” en cada tarjeta y evita mezclar #¡REF! de Excel).
      // Excepción: cuando la tabla no tiene cabecera de columna usable
      // (caso "tabla = 1 perfil" inferido del título), usamos el título
      // como nombre para no terminar con "Perfil Otro".
      const tipoLabel = cp.label || (cp.tipo ?? 'OTRO');
      const fallbackSheetComoNombre =
        columnasPerfil.length === 1 && !nombrePorHeader && sheetName && !pdfNombreTablaEsGenerico(sheetName);
      const nombrePerfilBase = nombrePorHeader
        || (fallbackSheetComoNombre ? sheetName : `Perfil ${tipoLabel}`.trim());
      // Cuando la columna proviene de una plantilla heredada, reutilizamos
      // el `tabla.id` de la tabla origen en la `key` y el `idx` de columna
      // original de la plantilla. Así fusionamos los exámenes de tablas
      // hermanas que cubren la misma columna lógica de perfiles.
      const tablaIdKey = cp.heredadoDeTablaId ?? tabla.id ?? tablaIdx;
      const colIdxKey = cp.heredadoDeTablaId != null
        ? cp.heredadoIdxOriginal ?? cp.idx
        : cp.idx;
      const key = `pdf|${tablaIdKey}|${cp.tipo ?? 'OTRO'}|${normalizarKeyPerfil(
        nombrePerfilBase
      )}|col${colIdxKey}`;

      let perfil = perfilesMap.get(key);
      if (!perfil) {
        perfil = {
          key,
          sheet_name: sheetName,
          sheet_index: tablaIdx,
          tipo_emo: cp.tipo,
          tipo_emo_label: tipoLabel,
          nombre: nombrePerfilBase,
          examenes: [],
          examenes_sin_match: 0,
          total_precio_base: 0,
          total_precio_archivo: null,
        };
        perfilesMap.set(key, perfil);
        textosPorPerfil.set(key, new Set());
      }

      const textosVistos = textosPorPerfil.get(key)!;
      for (const row of filasDatos) {
        // Saltar filas-resumen y filas que reproduzcan el header (subheaders intercalados).
        if (rowEsResumenPrecio(row)) continue;
        if (rowEnumerableCellCount(row) >= 3 && rowParecidoAHeader(row, headerRow)) continue;

        const valorCel = String(row[cp.idx] ?? '').trim();
        if (!esMarcaActiva(valorCel)) continue;
        const partes = colsDescripcion
          .map((i) => String(row[i] ?? '').trim())
          .filter((t) => t.length >= 2);
        if (partes.length === 0) continue;
        // Únicos (case-insensitive) preservando orden.
        const uniqByCase = (() => {
          const visto = new Set<string>();
          const out: string[] = [];
          for (const t of partes) {
            const k = t.toLowerCase();
            if (visto.has(k)) continue;
            visto.add(k);
            out.push(t);
          }
          return out;
        })();
        // Si todas las celdas-descripción contienen el MISMO texto (típico
        // de un colspan horizontal donde una sola etiqueta cubre dos
        // columnas, p. ej. "Anexo 16 (Evaluación clínica)" en TIPO DE
        // EXAMEN y GRUPO OCUPACIONAL fusionadas), la fila representa un
        // único examen sin categoría — `partEval` debe quedar vacío.
        const partDesc = uniqByCase[uniqByCase.length - 1]!;
        let partEval = '';
        if (uniqByCase.length > 1) {
          const ordenadas = [...uniqByCase].sort((a, b) => a.length - b.length);
          // Solo tratamos la celda más corta como "evaluación/categoría" si
          // realmente está propagada verticalmente (= aparece en otra fila
          // de la misma columna, p. ej. una celda combinada como
          // "Oftalmológica Completo" cubriendo varios sub-exámenes). Si
          // aparece sólo en esta fila, es parte del mismo nombre y la
          // concatenamos como descripción extendida.
          const candidatoEval = ordenadas[0]!;
          const idxEval = colsDescripcion.find(
            (i) => String(row[i] ?? '').trim().toLowerCase() === candidatoEval.toLowerCase()
          );
          if (idxEval != null) {
            let repeticionesVerticales = 0;
            for (const otro of filasDatos) {
              if (otro === row) continue;
              const val = String(otro[idxEval] ?? '').trim();
              if (val && val.toLowerCase() === candidatoEval.toLowerCase()) {
                repeticionesVerticales += 1;
                if (repeticionesVerticales >= 1) break;
              }
            }
            if (repeticionesVerticales >= 1) partEval = candidatoEval;
          }
        }
        const textoVisible =
          partEval && partDesc && partEval.toLowerCase() !== partDesc.toLowerCase()
            ? `${partEval} — ${partDesc}`
            : partDesc;
        const textoResolver = (partDesc.length >= 4 ? partDesc : textoVisible).trim();
        if (textoResolver.length < 2) continue;

        const textoKey = `${normalizarTextoExamenImport(partEval)}||${normalizarTextoExamenImport(
          partDesc || textoResolver
        )}`;
        if (textosVistos.has(textoKey)) continue;
        textosVistos.add(textoKey);

        perfil.examenes.push({
          texto_origen: textoResolver,
          examen_id: null,
          nombre: textoVisible,
          evaluacion_origen: partEval || undefined,
          especificacion_origen: partDesc || undefined,
          precio_base: 0,
          precio_propuesto: 0,
          precio_archivo: null,
        });
      }
    }
  }

  // Post-procesamiento: reasigna la categoría de bloques de sub-exámenes
  // numerados (1, 2, 3, 4…) cuando una etiqueta de categoría real aparece
  // intercalada entre ellos. Esto ocurre típicamente cuando el extractor
  // PDF rompe una celda combinada vertical (p. ej. "Oftalmológica
  // Completo") al cruzar un salto de página y reubica el texto como una
  // fila independiente entre los sub-exámenes.
  for (const perfil of perfilesMap.values()) {
    reasignarCategoriaDeSubexamenesNumerados(perfil);
  }

  // Solo devolvemos perfiles con al menos un examen marcado, para no
  // mostrar columnas “fantasma” (p. ej. RETIRO con todo en NO INDICA).
  return [...perfilesMap.values()]
    .filter((p) => p.examenes.length > 0)
    .sort((a, b) => {
      if (a.sheet_index !== b.sheet_index) return a.sheet_index - b.sheet_index;
      if (a.tipo_emo === b.tipo_emo) return a.nombre.localeCompare(b.nombre);
      if (a.tipo_emo == null) return 1;
      if (b.tipo_emo == null) return -1;
      return a.tipo_emo.localeCompare(b.tipo_emo);
    });
}

/* -----------------------------------------------------------------------
 *  Heurística: agrupar sub-exámenes numerados bajo su categoría real.
 *
 *  Detecta el patrón "sandwich": una secuencia continua de items numerados
 *  (1) X / 2) Y / 3) Z / 4) W) que en mitad de la secuencia incluye una
 *  fila NO numerada. Esa fila intermedia suele ser la etiqueta de la
 *  celda combinada vertical en el PDF, mal posicionada por el extractor
 *  al cruzar un salto de página. En ese caso:
 *    - se elige el texto NO numerado como categoría real del bloque,
 *    - se reescribe `evaluacion_origen` y `nombre` de TODOS los items
 *      numerados en la misma secuencia (incluso los que tenían otra
 *      categoría incorrecta heredada de col2),
 *    - se elimina el item NO numerado de la lista de exámenes porque
 *      no representa un examen autónomo, sólo la etiqueta de la categoría.
 *
 *  La heurística es no-hardcodeada: funciona para cualquier archivo con
 *  el mismo patrón (sub-exámenes numerados con etiqueta combinada rota).
 * --------------------------------------------------------------------- */
function extraerNumeroDeSubexamen(texto: string): number | null {
  const t = (texto || '').trim();
  // Quita un prefijo "Cat — " que el parser hubiera concatenado: lo que
  // realmente importa es el "n)" al inicio del nombre del sub-examen.
  const sinPrefijoCategoria = t.replace(/^[^—)]+ — /, '');
  const m = /^(\d{1,2})\s*[\)\.]/.exec(sinPrefijoCategoria);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n >= 1 && n <= 30 ? n : null;
}

function nombreSinPrefijoCategoria(texto: string): string {
  const t = (texto || '').trim();
  const idx = t.indexOf(' — ');
  return idx >= 0 ? t.slice(idx + 3).trim() : t;
}

function reasignarCategoriaDeSubexamenesNumerados(perfil: PerfilProtocoloPropuesto): void {
  const examenes = perfil.examenes;
  if (examenes.length < 3) return;

  type Entry = { idx: number; num: number | null };
  const entries: Entry[] = examenes.map((ex, idx) => ({
    idx,
    num: extraerNumeroDeSubexamen(ex.texto_origen || ex.nombre || ''),
  }));

  type Grupo = {
    numbered: number[]; // índices en `examenes` de items numerados
    intercalados: number[]; // índices de items NO numerados entre numerados
  };
  const grupos: Grupo[] = [];
  let i = 0;
  while (i < entries.length) {
    if (entries[i].num === null) {
      i++;
      continue;
    }
    const g: Grupo = { numbered: [entries[i].idx], intercalados: [] };
    let ultimoNum = entries[i].num!;
    let j = i + 1;
    while (j < entries.length) {
      const ej = entries[j];
      if (ej.num !== null && ej.num > ultimoNum) {
        g.numbered.push(ej.idx);
        ultimoNum = ej.num;
        j++;
        continue;
      }
      if (ej.num === null) {
        // ¿Continúa la secuencia numérica justo después?
        const k = entries
          .slice(j + 1)
          .findIndex((e) => e.num !== null);
        if (k >= 0) {
          const siguienteNumerado = entries[j + 1 + k];
          if (siguienteNumerado.num! > ultimoNum) {
            g.intercalados.push(ej.idx);
            j++;
            continue;
          }
        }
      }
      break;
    }
    grupos.push(g);
    i = j;
  }

  const aEliminar = new Set<number>();
  for (const g of grupos) {
    if (g.numbered.length < 2) continue;
    if (g.intercalados.length === 0) continue;
    // Elegimos la categoría intercalada con el nombre más largo (suele
    // ser la etiqueta real "Oftalmológica Completo" vs un texto corto
    // espurio). Si hay varios intercalados con el mismo nombre, da igual.
    let mejorIdx = g.intercalados[0]!;
    let mejorLen = (examenes[mejorIdx].nombre || '').length;
    for (let k = 1; k < g.intercalados.length; k++) {
      const cand = g.intercalados[k]!;
      const len = (examenes[cand].nombre || '').length;
      if (len > mejorLen) {
        mejorIdx = cand;
        mejorLen = len;
      }
    }
    const categoriaNombre = (examenes[mejorIdx].nombre || '').trim();
    if (!categoriaNombre) continue;

    for (const ni of g.numbered) {
      const ex = examenes[ni];
      const subNombre = nombreSinPrefijoCategoria(ex.nombre || ex.texto_origen || '');
      ex.evaluacion_origen = categoriaNombre;
      ex.nombre = `${categoriaNombre} — ${subNombre}`.trim();
    }
    for (const ci of g.intercalados) aEliminar.add(ci);
  }

  if (aEliminar.size > 0) {
    perfil.examenes = examenes.filter((_, idx) => !aEliminar.has(idx));
  }
}

type BuscarExamenesFn = (sedeId: number, query: string) => Promise<ExamenBusquedaRow[]>;

/**
 * Resuelve los exámenes contra el catálogo (precio por sede), reutilizando el caché por texto
 * para no repetir búsquedas si el mismo examen aparece en varios perfiles.
 */
export async function resolverPerfilesProtocoloCotizacion(
  perfiles: PerfilProtocoloPropuesto[],
  sedeId: number,
  buscarExamenes: BuscarExamenesFn
): Promise<{
  perfiles: PerfilProtocoloPropuesto[];
  textosNoEncontrados: string[];
}> {
  const cache = new Map<string, ExamenBusquedaRow | null>();
  const noEncontrados = new Set<string>();

  async function resolverTexto(texto: string): Promise<ExamenBusquedaRow | null> {
    const key = normalizarTextoExamenImport(texto);
    if (cache.has(key)) return cache.get(key) ?? null;
    const cands = candidatosBusquedaExamenDesdeTexto(texto);
    let elegido: ExamenBusquedaRow | null = null;
    for (const q of cands) {
      const res = await buscarExamenes(sedeId, q);
      if (res.length === 0) continue;
      elegido = elegirExamenCatalogoParaImport(texto, res);
      if (elegido) break;
    }
    cache.set(key, elegido);
    if (!elegido) noEncontrados.add(texto);
    return elegido;
  }

  const out: PerfilProtocoloPropuesto[] = [];
  for (const perfil of perfiles) {
    const examenesResueltos: PerfilProtocoloExamen[] = [];
    let sinMatch = 0;
    let total = 0;
    for (const ex of perfil.examenes) {
      let elegido = await resolverTexto(ex.texto_origen);
      // Fallback: cuando la descripción no resuelve (ej: "Incluye: Audiometría y
      // Otoscopia", "EkG en Reposo. Nota:…"), intentar con la evaluación que suele
      // contener el nombre limpio del examen ("Audiometría", "Electrocardiograma"…).
      if (!elegido && ex.evaluacion_origen) {
        const evalNorm = normalizarTextoExamenImport(ex.evaluacion_origen);
        const descNorm = normalizarTextoExamenImport(ex.texto_origen);
        if (evalNorm && evalNorm !== descNorm) {
          elegido = await resolverTexto(ex.evaluacion_origen);
        }
      }
      // Fallback 2: la celda trae varios estudios concatenados (p. ej.
      // "Triaje, Antecedentes ocupacionales y Evaluación clínica"). Quitar
      // muletillas tipo "Incluye:" / "Nota:" y partir por coma o " y "; al
      // tomar el primer fragmento >= 4 chars solemos quedarnos con el
      // estudio canónico que ya está en el catálogo.
      if (!elegido) {
        const fragmentos = fragmentarCeldaCompuesta(ex.texto_origen);
        for (const frag of fragmentos) {
          if (frag === ex.texto_origen) continue;
          const cand = await resolverTexto(frag);
          if (cand) { elegido = cand; break; }
        }
      }
      if (elegido) {
        const precioCat = Number(elegido.precio) || 0;
        // Si el archivo trae precio explícito y el catálogo no, usamos el del archivo
        // como base. Si ambos existen, preferimos el del catálogo (es la fuente de verdad
        // de la sede). El precio_propuesto editable mantiene el que ya viene del usuario
        // o el del archivo si aún no editó.
        const precioBaseFinal = precioCat > 0 ? precioCat : ex.precio_archivo ?? 0;
        const precioPropuestoFinal =
          ex.precio_propuesto > 0 ? ex.precio_propuesto : ex.precio_archivo ?? 0;
        examenesResueltos.push({
          texto_origen: ex.texto_origen,
          examen_id: elegido.examen_id,
          nombre: nombreExamenLegible({ examen_nombre: elegido.nombre_examen }, elegido.examen_id),
          evaluacion_origen: ex.evaluacion_origen,
          especificacion_origen: ex.especificacion_origen,
          precio_base: precioBaseFinal,
          precio_propuesto: precioPropuestoFinal,
          precio_archivo: ex.precio_archivo ?? null,
        });
        total += precioBaseFinal;
      } else {
        sinMatch += 1;
        examenesResueltos.push({
          texto_origen: ex.texto_origen,
          examen_id: null,
          nombre: ex.texto_origen,
          evaluacion_origen: ex.evaluacion_origen,
          especificacion_origen: ex.especificacion_origen,
          precio_base: ex.precio_archivo ?? 0,
          precio_propuesto:
            ex.precio_propuesto > 0 ? ex.precio_propuesto : ex.precio_archivo ?? 0,
          precio_archivo: ex.precio_archivo ?? null,
        });
      }
    }
    out.push({
      ...perfil,
      examenes: examenesResueltos,
      examenes_sin_match: sinMatch,
      total_precio_base: Math.round(total * 100) / 100,
    });
  }

  return { perfiles: out, textosNoEncontrados: [...noEncontrados] };
}

/**
 * Cuando una celda del protocolo concatena varios estudios — patrón habitual
 * en columnas tipo "Especificación" — devuelve los fragmentos individuales
 * en orden, listos para reintentar la resolución uno por uno.
 *
 * Reglas:
 * - Quita muletillas iniciales como "Incluye:" o "Nota:".
 * - Corta por las separaciones más probables: punto y coma, " y " (con
 *   espacios), coma cuando va seguida de palabra que parece nuevo estudio
 *   (mayúscula al inicio de la siguiente palabra de >=4 letras).
 * - Conservador: si el resultado son fragmentos de menos de 4 chars o solo
 *   queda 1 fragmento idéntico al original, devuelve un array vacío para
 *   no añadir consultas inútiles.
 */
export function fragmentarCeldaCompuesta(texto: string): string[] {
  const base = (texto ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .trim();
  if (!base) return [];
  const limpio = base
    .replace(/^\s*(incluye|nota|obs|observaci[oó]n|condicional|condicionada)\s*[:\-–]\s*/i, '')
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (limpio.length < 4) return [];
  const partes = limpio
    .split(/\s*[;]\s*|\s+y\s+|\s+e\s+|\s*[/]\s*|,\s*(?=[A-ZÁÉÍÓÚÑ])/)
    .map((s) => s.trim())
    // Cada fragmento útil debe tener ≥2 palabras O una palabra larga (≥7 chars).
    // Así "Grupo sanguineo y factor" → ["Grupo sanguineo"] (descarta "factor"
    // suelto, demasiado genérico) pero "Audiometría y Otoscopía" → ambas.
    .filter((s) => {
      if (s.length < 4) return false;
      const palabras = s.split(/\s+/).filter(Boolean);
      if (palabras.length >= 2) return true;
      return palabras[0]!.length >= 7;
    });
  if (partes.length <= 1) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of partes) {
    const k = p.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}
