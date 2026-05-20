import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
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

/**
 * Limpia el nombre del perfil quitando el segmento que se identificó como tipo de EMO.
 * Mantiene el resto sin reformatear.
 */
function nombrePerfilDesdeHeader(header: string): string {
  const partes = header.split(/\s*>\s*/).map((p) => p.trim()).filter(Boolean);
  if (partes.length === 0) return header.trim();
  // Quitar segmentos que coincidan con cualquiera de los patrones tipo EMO.
  const limpio = partes.filter((p) => !detectarTipoEmoDesdeHeader(p).tipo);
  if (limpio.length > 0) return limpio.join(' · ');
  return partes.join(' · ');
}

function normalizarKeyPerfil(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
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
  const perfilesMap = new Map<string, PerfilProtocoloPropuesto>();
  const textosPorPerfil = new Map<string, Set<string>>();
  // Llaves de perfiles que provienen de parsers estructurados (rowBlocks o
  // secciones numeradas). Estos no se filtran por “1 examen sin tipo EMO”
  // porque sabemos que la procedencia es confiable.
  const keysEstructurados = new Set<string>();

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
          if (evN && dsN && evN !== dsN && !dsN.includes(evN)) {
            nombreVisible = `${partEval} — ${partDesc}`;
          }
        }

        const precioArchivo =
          row.precioArchivo != null && row.precioArchivo > 0 ? row.precioArchivo : null;

        for (const headerActivo of row.activos) {
          const { tipo, label } = detectarTipoEmoDesdeHeader(headerActivo);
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

    if (sheet.sheetKind === 'programacion' && hojaProgramacionConColumnasPerfil(sheet)) {
      extraerPerfilesDesdeProgramacionColumnasPerfil(
        sheet,
        sheetIndex,
        perfilesMap,
        keysEstructurados
      );
    }
  }

  // Filtro final: descartamos perfiles con un único examen sin tipo EMO
  // (típico falso positivo del fallback de filas marcadas en hojas que no
  // son protocolos). Un perfil real siempre lleva varios exámenes; los
  // de un solo examen sólo se conservan si el archivo expuso un tipo EMO
  // explícito (vienen de rowBlocks/secciones numeradas, donde sabemos que
  // sí es un protocolo).
  return [...perfilesMap.values()]
    .filter(
      (p) =>
        keysEstructurados.has(p.key) ||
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
};

function rowIsBlank(row: string[]): boolean {
  return !row || !row.some((c) => String(c ?? '').trim());
}

function rowEnumerableCellCount(row: string[]): number {
  if (!row) return 0;
  return row.filter((c) => String(c ?? '').trim().length > 0).length;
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
    if (/^\s*(n[°ºo]?|nro\.?|num\.?|#|item|i?d)\s*$/i.test(h)) {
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

  const colsDescripcion = noPerfil.filter((c) => c !== colNumero);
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

function pdfTextoEsHeaderConocido(s: string): boolean {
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
 * prioriza `contexto_encima` (ANEXO, NOTA, tipo de EMO…); si no hay,
 * el `nombre` de tabla limpio de errores de celda; fallback `Tabla N`.
 */
export function pdfTituloSeccionDesdeTabla(tabla: PdfPerfilTabla): string {
  const ctxRaw = String((tabla as { contexto_encima?: string | null }).contexto_encima ?? '').trim();
  const lines = ctxRaw
    ? ctxRaw
        .split(/\n+/)
        .map((l) => limpiarErroresExcelEnTextoPdf(l))
        .filter((l) => l.length > 0)
    : [];
  const seen = new Set<string>();
  const dedup: string[] = [];
  for (const l of lines) {
    const k = l.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    dedup.push(l);
  }
  let out = dedup.join(' · ').trim();
  if (!out) {
    out = limpiarErroresExcelEnTextoPdf(String(tabla.nombre ?? '').trim());
  }
  if (!out || pdfNombreTablaEsGenerico(out)) {
    out = `Tabla ${tabla.id ?? 0}`;
  }
  const MAX = 200;
  if (out.length > MAX) {
    let t = out.slice(0, MAX).trimEnd();
    const lastSep = t.lastIndexOf(' · ');
    if (lastSep > 40) t = t.slice(0, lastSep).trim();
    out = `${t}…`;
  }
  return out;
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
export function splitPdfTablasEnSubtablas(tables: PdfPerfilTabla[]): PdfPerfilTabla[] {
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
      plantillaPendiente = null;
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
        const { tipo, label } = detectarTipoEmoDesdeHeader(String(headerRow[c] ?? ''));
        if (tipo) columnasPerfil.push({ idx: c, tipo, label, desdeHeader: true });
      }
      filasDatos = filas.slice(primeraFilaDatos);

      // Si no encontramos tipos EMO en headerRow pero hay plantilla
      // pendiente y las marcas se alinean en cantidad → aplicar plantilla.
      if (columnasPerfil.length === 0 && plantillaPendiente && !ctxTituloPresente) {
        const colsConMarcas: number[] = [];
        for (let c = 0; c < totalCols; c++) {
          if (countMarksInColumn(filasDatos, c) >= 2) colsConMarcas.push(c);
        }
        if (colsConMarcas.length === plantillaPendiente.perfiles.length) {
          columnasPerfil = colsConMarcas.map((c, i) => ({
            idx: c,
            tipo: plantillaPendiente!.perfiles[i].tipo,
            label: plantillaPendiente!.perfiles[i].label,
            desdeHeader: true,
          }));
          // Reusamos los headerRows de la plantilla pero re-mapeados a las
          // nuevas posiciones de columna para que `nombreDesdeHeadersPdf`
          // siga funcionando con el idx correcto.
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

      // Si AÚN no hay columnas-perfil → camino “tabla por puesto” (sin tipos EMO).
      if (columnasPerfil.length === 0) {
        for (let c = 0; c < totalCols; c++) {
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
        if (detResc.tipo) {
          for (let c = 0; c < totalCols; c++) {
            if (countMarksInColumn(filasDatos, c) < 1) continue;
            columnasPerfil.push({
              idx: c,
              tipo: detResc.tipo,
              label: detResc.label,
              desdeHeader: true,
              tipoDesdeContextoEncima: true,
            });
          }
        }
      }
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
        const { tipo, label } = detectarTipoEmoDesdeHeader(String(candidateHeaderRow[c] ?? ''));
        if (tipo) perfiles.push({ idxOriginal: c, tipo, label });
      }
      if (perfiles.length > 0) {
        plantillaPendiente = {
          headerRows: headerOnlyRows,
          perfiles,
          sheetName: pdfTituloSeccionDesdeTabla(tabla),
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
      plantillaPendiente = {
        headerRows,
        perfiles: columnasPerfil
          .filter((cp) => cp.tipo != null)
          .map((cp) => ({ idxOriginal: cp.idx, tipo: cp.tipo, label: cp.label })),
        sheetName,
      };
    }

    for (const cp of columnasPerfil) {
      const nombrePorHeader = limpiarErroresExcelEnTextoPdf(nombreDesdeHeadersPdf(headerRows, cp.idx));
      // El título de sección / pestaña va en `sheet_name` (desde
      // `contexto_encima` + anclas). El nombre del perfil es sólo lo que
      // describe la columna en la cabecera de la tabla (evita duplicar
      // “ANEXO 1 · EXAMEN…” en cada tarjeta y evita mezclar #¡REF! de Excel).
      const tipoLabel = cp.label || (cp.tipo ?? 'OTRO');
      const nombrePerfilBase = nombrePorHeader || `Perfil ${tipoLabel}`.trim();
      const key = `pdf|${tabla.id ?? tablaIdx}|${cp.tipo ?? 'OTRO'}|${normalizarKeyPerfil(
        nombrePerfilBase
      )}|col${cp.idx}`;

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
        const ordenadas = [...partes].sort((a, b) => a.length - b.length);
        const partEval = ordenadas.length > 1 ? ordenadas[0] : '';
        const partDesc = ordenadas[ordenadas.length - 1];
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
