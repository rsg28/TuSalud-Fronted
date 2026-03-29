/**
 * Parser flexible para archivos de empleados (CSV, TXT, etc.).
 *
 * - Detecta la fila de encabezados aunque haya filas previas (logo, título).
 * - Reconoce columnas por NOMBRE (DNI, Documento, Nombre, Cargo, Área, Examen, Precio...), no por posición:
 *   las columnas pueden venir en cualquier orden en el archivo.
 * - Las columnas de precio/cotización son OPCIONALES: si el documento no trae Precio, Monto, etc.,
 *   simplemente no se rellenan precios_por_examen ni precio_total_sugerido. Si las trae, se usan.
 * - Acepta delimitadores: coma, punto y coma, tab.
 * - Ignora filas vacías o que no parezcan datos válidos.
 * - Recorta espacios en blanco al inicio y al final de cada línea y de cada celda.
 */

/** Precio sugerido por la empresa para un examen (cotización propia). */
export interface PrecioExamenSugerido {
  nombre: string;
  precio: number;
}

export interface EmpleadoParseado {
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  /** Nombre del perfil EMO (columna PERFIL) cuando el archivo tiene formato EMO. */
  perfil_nombre?: string;
  /** Tipo de EMO marcada (PREOC/ANUAL/RETIRO/VISITA) cuando el archivo tiene formato EMO. */
  emo_tipo?: string;
  /** Nombres de exámenes leídos del archivo (sin resolver a IDs). Pueden no existir en la base de datos. */
  nombres_examenes?: string[];
  /** Cotización propia de la empresa: precio por examen (cuando hay columnas Examen 1/Precio 1, etc.). */
  precios_por_examen?: PrecioExamenSugerido[];
  /** Precio total sugerido por la empresa para la fila (cuando hay una sola columna Precio/Monto/Cotización). */
  precio_total_sugerido?: number;
}

/**
 * Normaliza un texto para comparación: minúsculas, sin tildes (si el usuario olvida acentos, sigue coincidiendo),
 * palabras ordenadas alfabéticamente. Así "Hemograma Completo" y "Completo Hemograma" dan el mismo resultado.
 */
export function normalizarParaComparacion(s: string): string {
  const t = normalizarTexto(s);
  const palabras = t.split(/\s+/).filter((p) => p.length > 0).sort();
  return palabras.join(' ');
}

export interface ResultadoParseoEmpleados {
  empleados: EmpleadoParseado[];
  /** Filas ignoradas antes de la fila de encabezados (logo, título, etc.) */
  filasIgnoradasAntes: number;
  /** Fila donde se detectó el encabezado (0-based) */
  filaEncabezado: number;
  /** Mensajes de advertencia o error */
  mensajes: string[];
}

/** Campo del sistema al que se asigna cada columna del archivo (mapeo explícito). */
export type CampoMapeo =
  | 'ignorar'
  | 'dni'
  | 'nombre_completo'
  | 'cargo'
  | 'area'
  | 'examen'
  | 'precio'
  | 'perfil'
  | 'emo_preoc'
  | 'emo_anual'
  | 'emo_retiro'
  | 'emo_visita'
  | 'evaluaciones_adicionales';

export const CAMPO_MAPEO_OPCIONES: { value: CampoMapeo; label: string }[] = [
  { value: 'ignorar', label: 'Ignorar' },
  { value: 'dni', label: 'DNI / Documento' },
  { value: 'nombre_completo', label: 'Nombre completo' },
  { value: 'cargo', label: 'Cargo' },
  { value: 'area', label: 'Área' },
  { value: 'examen', label: 'Examen (puede repetirse)' },
  { value: 'precio', label: 'Precio / Monto' },
  { value: 'perfil', label: 'Perfil EMO' },
  { value: 'emo_preoc', label: 'EMO — PREOC' },
  { value: 'emo_anual', label: 'EMO — Anual' },
  { value: 'emo_retiro', label: 'EMO — Retiro' },
  { value: 'emo_visita', label: 'EMO — Visita' },
  { value: 'evaluaciones_adicionales', label: 'Evaluaciones adicionales' },
];

export interface ParseEmpleadosOpciones {
  /** Si se indica, el parseo usa estos índices en lugar de inferir solo por encabezados. */
  mapeoPorColumna?: Record<number, CampoMapeo>;
  /** Índice 0-based dentro de `lineasNoVacias` donde está la fila de encabezados (obligatorio con `mapeoPorColumna`). */
  filaEncabezadoEnLineasNoVacias?: number;
}

export type VistaPreviaImportacion =
  | {
      ok: true;
      delimitador: string;
      encabezados: string[];
      /** Hasta 5 filas de datos de ejemplo (después del encabezado). */
      muestras: string[][];
      /** Una sugerencia por columna (mismo orden que encabezados). */
      sugerencias: CampoMapeo[];
      filaEncabezadoEnLineasNoVacias: number;
    }
  | { ok: false; mensaje: string };

const NORMALIZE_MAP: Record<string, string> = {
  á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ñ: 'n',
  Á: 'a', É: 'e', Í: 'i', Ó: 'o', Ú: 'u', Ñ: 'n',
};

function normalizarTexto(s: string): string {
  let t = (s || '').trim().toLowerCase();
  for (const [k, v] of Object.entries(NORMALIZE_MAP)) {
    t = t.split(k).join(v);
  }
  return t;
}

/** Palabras clave que identifican cada tipo de columna (normalizadas, sin acentos) */
const KEYWORDS_DNI = ['dni', 'documento', 'doc', 'cedula', 'cedula', 'nro doc', 'n doc', 'identificacion', 'num doc', 'nº doc', 'ruc'];
const KEYWORDS_NOMBRE = ['nombre', 'nombres', 'nombre completo', 'empleado', 'trabajador', 'apellidos y nombres', 'full name', 'apellidos', 'nombres y apellidos', 'colaborador'];
const KEYWORDS_CARGO = ['cargo', 'puesto', 'posicion', 'position', 'job'];
const KEYWORDS_AREA = ['area', 'areas', 'departamento', 'depto', 'oficina', 'gerencia'];
const KEYWORDS_EXAMEN = ['examen', 'examenes', 'exámenes', 'tipo de examen', 'tipo examen', 'estudio', 'estudios', 'laboratorio', 'prueba', 'pruebas'];
const KEYWORDS_PRECIO = ['precio', 'precio unitario', 'monto', 'costo', 'valor', 'cotizacion', 'cotización', 'price', 'precio total', 'total', 'importe', 'tarifa'];
const KEYWORDS_PERFIL = ['perfil'];
const KEYWORDS_ADICIONALES = [
  'evaluaciones adicionales',
  'evaluaciones adicionales / condicionales',
  'condicionales',
  'examenes adicionales',
  'exámenes adicionales',
  'adicional',
];
const KEYWORDS_EMO_PREOC = ['preoc', 'preoc.', 'preocupacional', 'pre ingreso', 'preingreso'];
const KEYWORDS_EMO_ANUAL = ['anual', 'periódica', 'periodica', 'anual.'];
const KEYWORDS_EMO_RETIRO = ['retiro', 'retiro.', 'egreso', 'salida', 'retiro/'];
const KEYWORDS_EMO_VISITA = ['visita', 'visita.', 'evento'];

function tokenizarEncabezado(celdaNorm: string): string[] {
  return (celdaNorm || '')
    .split(/[^a-z0-9]+/g)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

function celdaCoincideConKeywords(celdaNorm: string, keywords: string[]): boolean {
  const tokens = tokenizarEncabezado(celdaNorm);
  return keywords.some((kw) => {
    const kwNorm = normalizarTexto(kw);
    if (!kwNorm) return false;
    if (celdaNorm === kwNorm) return true;
    // Si el keyword es una frase, permitimos contains sobre el encabezado completo.
    if (kwNorm.includes(' ') && celdaNorm.includes(kwNorm)) return true;
    // Si es una sola palabra, exigimos match por token (evita falsos positivos por substring).
    return tokens.includes(kwNorm);
  });
}

function detectarDelimitador(lineas: string[]): string {
  const candidatos = [',', ';', '\t'] as const;
  const sample = lineas.slice(0, 12).filter((l) => l.trim().length > 0);
  if (sample.length === 0) return ',';

  // Elegimos el delimitador que produce un número de columnas más CONSISTENTE entre líneas.
  // Esto evita confundir ';' dentro de celdas (p. ej. lista de exámenes "A; B; C") como separador de columnas.
  let mejor: typeof candidatos[number] = ',';
  let mejorScore = -Infinity;

  for (const sep of candidatos) {
    const counts = sample
      .filter((l) => l.includes(sep))
      .map((l) => l.split(sep).length)
      .filter((n) => n >= 2);

    if (counts.length < 2) continue;

    const sorted = [...counts].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const matchesMedian = counts.filter((n) => n === median).length;
    const mean = counts.reduce((s, n) => s + n, 0) / counts.length;
    const variance = counts.reduce((s, n) => s + (n - mean) * (n - mean), 0) / counts.length;

    // Score: preferimos más columnas (median) pero premiamos consistencia (matchesMedian) y penalizamos varianza.
    const score = median * 2 + matchesMedian * 3 - variance;
    if (score > mejorScore) {
      mejorScore = score;
      mejor = sep;
    }
  }

  return mejor;
}

type ColumnaTipo = 'dni' | 'nombre_completo' | 'cargo' | 'area' | 'examen' | 'precio';

function puntuarFilaComoEncabezado(celdas: string[]): {
  puntuacion: number;
  mapa: Partial<Record<ColumnaTipo, number>>;
  columnasExamen: number[];
  columnasPrecio: number[];
  flags: { hasDni: boolean; hasNombre: boolean; hasCargo: boolean; hasArea: boolean; hasExamen: boolean; hasPrecio: boolean };
} {
  const mapa: Partial<Record<ColumnaTipo, number>> = {};
  const columnasExamen: number[] = [];
  const columnasPrecio: number[] = [];
  const flags = { hasDni: false, hasNombre: false, hasCargo: false, hasArea: false, hasExamen: false, hasPrecio: false };
  let puntuacion = 0;
  celdas.forEach((celda, idx) => {
    const n = normalizarTexto(celda);
    if (celdaCoincideConKeywords(n, KEYWORDS_DNI)) {
      mapa.dni = idx;
      flags.hasDni = true;
      puntuacion += 3;
    } else if (celdaCoincideConKeywords(n, KEYWORDS_NOMBRE)) {
      mapa.nombre_completo = idx;
      flags.hasNombre = true;
      puntuacion += 3;
    } else if (celdaCoincideConKeywords(n, KEYWORDS_CARGO)) {
      mapa.cargo = idx;
      flags.hasCargo = true;
      puntuacion += 1;
    } else if (celdaCoincideConKeywords(n, KEYWORDS_AREA)) {
      mapa.area = idx;
      flags.hasArea = true;
      puntuacion += 1;
    } else if (celdaCoincideConKeywords(n, KEYWORDS_EXAMEN)) {
      columnasExamen.push(idx);
      flags.hasExamen = true;
      puntuacion += 1;
    } else if (celdaCoincideConKeywords(n, KEYWORDS_PRECIO)) {
      columnasPrecio.push(idx);
      flags.hasPrecio = true;
      puntuacion += 1;
    }
  });
  return { puntuacion, mapa, columnasExamen, columnasPrecio, flags };
}

/** Clasifica una sola celda de encabezado según palabras clave (orden: más específico primero). */
function clasificarEncabezadoCelda(celda: string): CampoMapeo | null {
  const n = normalizarTexto(celda);
  if (!n) return null;
  if (celdaCoincideConKeywords(n, KEYWORDS_DNI)) return 'dni';
  if (celdaCoincideConKeywords(n, KEYWORDS_NOMBRE)) return 'nombre_completo';
  if (celdaCoincideConKeywords(n, KEYWORDS_PERFIL)) return 'perfil';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_PREOC)) return 'emo_preoc';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_ANUAL)) return 'emo_anual';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_RETIRO)) return 'emo_retiro';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_VISITA)) return 'emo_visita';
  if (celdaCoincideConKeywords(n, KEYWORDS_ADICIONALES)) return 'evaluaciones_adicionales';
  if (celdaCoincideConKeywords(n, KEYWORDS_CARGO)) return 'cargo';
  if (celdaCoincideConKeywords(n, KEYWORDS_AREA)) return 'area';
  if (celdaCoincideConKeywords(n, KEYWORDS_EXAMEN)) return 'examen';
  if (celdaCoincideConKeywords(n, KEYWORDS_PRECIO)) return 'precio';
  return null;
}

function pareceNombreCompleto(valor: string): boolean {
  const t = (valor || '').trim();
  if (!t) return false;
  const solo = t.replace(/\s+/g, ' ');
  const palabras = solo.split(' ').filter(Boolean);
  if (palabras.length < 2) return false;
  return /[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(solo);
}

/** Verifica si un valor parece DNI (7-9 dígitos, opcionalmente con espacios o guiones) */
function pareceDni(valor: string): boolean {
  const limpio = (valor || '').replace(/\s/g, '').replace(/-/g, '');
  return /^\d{7,9}$/.test(limpio);
}

/** Extrae solo dígitos para DNI (7-9 dígitos) */
function extraerDni(valor: string): string {
  const limpio = (valor || '').replace(/\D/g, '');
  if (limpio.length >= 7 && limpio.length <= 9) return limpio;
  return '';
}

/** Parsea un valor como precio (acepta coma o punto decimal). Devuelve null si no es número válido. */
function parsePrecio(valor: string): number | null {
  const s = (valor || '')
    .trim()
    .replace(/,/g, '.')
    .replace(/\s/g, '')
    .replace(/[^0-9.-]/g, '');
  if (!s) return null;
  const n = parseFloat(s);
  if (Number.isNaN(n) || n < 0) return null;
  return n;
}

function inferirCampoSugerido(header: string, samples: string[]): CampoMapeo {
  const fromHeader = clasificarEncabezadoCelda(header);
  if (fromHeader) return fromHeader;

  const nonEmpty = samples.filter((s) => (s || '').trim().length > 0);
  if (nonEmpty.length === 0) return 'ignorar';

  let dniHits = 0;
  let nombreHits = 0;
  let precioHits = 0;
  for (const s of nonEmpty) {
    if (pareceDni(s)) dniHits++;
    if (pareceNombreCompleto(s)) nombreHits++;
    if (parsePrecio(s) != null) precioHits++;
  }
  const ratio = (hits: number) => hits / nonEmpty.length;
  if (ratio(dniHits) >= 0.6) return 'dni';
  if (ratio(nombreHits) >= 0.6) return 'nombre_completo';
  if (ratio(precioHits) >= 0.6) return 'precio';
  return 'ignorar';
}

function aplicarMapeoUsuario(mapeo: Record<number, CampoMapeo>, numCols: number) {
  const mejorMapa: Partial<Record<ColumnaTipo, number>> = {};
  const mejorColumnasExamen: number[] = [];
  const mejorColumnasPrecio: number[] = [];
  const emoCols: Partial<Record<'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA', number>> = {};
  let perfilNombreCol = -1;
  let adicionalesCol = -1;

  for (let i = 0; i < numCols; i++) {
    const field = mapeo[i] ?? 'ignorar';
    switch (field) {
      case 'dni':
        if (mejorMapa.dni === undefined) mejorMapa.dni = i;
        break;
      case 'nombre_completo':
        if (mejorMapa.nombre_completo === undefined) mejorMapa.nombre_completo = i;
        break;
      case 'cargo':
        if (mejorMapa.cargo === undefined) mejorMapa.cargo = i;
        break;
      case 'area':
        if (mejorMapa.area === undefined) mejorMapa.area = i;
        break;
      case 'examen':
        mejorColumnasExamen.push(i);
        break;
      case 'precio':
        mejorColumnasPrecio.push(i);
        break;
      case 'perfil':
        if (perfilNombreCol < 0) perfilNombreCol = i;
        break;
      case 'emo_preoc':
        if (emoCols.PREOC == null) emoCols.PREOC = i;
        break;
      case 'emo_anual':
        if (emoCols.ANUAL == null) emoCols.ANUAL = i;
        break;
      case 'emo_retiro':
        if (emoCols.RETIRO == null) emoCols.RETIRO = i;
        break;
      case 'emo_visita':
        if (emoCols.VISITA == null) emoCols.VISITA = i;
        break;
      case 'evaluaciones_adicionales':
        if (adicionalesCol < 0) adicionalesCol = i;
        break;
      default:
        break;
    }
  }

  const mejorFlags = {
    hasDni: mejorMapa.dni !== undefined,
    hasNombre: mejorMapa.nombre_completo !== undefined,
    hasCargo: mejorMapa.cargo !== undefined,
    hasArea: mejorMapa.area !== undefined,
    hasExamen: mejorColumnasExamen.length > 0,
    hasPrecio: mejorColumnasPrecio.length > 0,
  };

  const modoEmo = perfilNombreCol >= 0 && Object.keys(emoCols).length > 0;

  return { mejorMapa, mejorColumnasExamen, mejorColumnasPrecio, mejorFlags, perfilNombreCol, emoCols, adicionalesCol, modoEmo };
}

/** Devuelve mensaje de error o null si el mapeo es mínimamente válido para importar. */
export function validarMapeoParaImportacion(mapeo: Record<number, CampoMapeo>, numCols: number): string | null {
  const fields = new Set<CampoMapeo>();
  for (let i = 0; i < numCols; i++) {
    fields.add(mapeo[i] ?? 'ignorar');
  }
  if (!fields.has('nombre_completo')) {
    return 'Debe asignar la columna "Nombre completo".';
  }
  const tieneDni = fields.has('dni');
  const tieneCargo = fields.has('cargo');
  const tieneArea = fields.has('area');
  const tienePerfilEmo =
    fields.has('perfil') &&
    (fields.has('emo_preoc') || fields.has('emo_anual') || fields.has('emo_retiro') || fields.has('emo_visita'));
  if (!tieneDni && !tieneCargo && !tieneArea && !tienePerfilEmo) {
    return 'Indique al menos DNI, Cargo, Área, o el conjunto Perfil EMO + un tipo (PREOC, Anual, Retiro o Visita).';
  }
  return null;
}

/**
 * Vista previa: encabezados detectados, muestras y sugerencia de mapeo por columna (encabezado + datos de ejemplo).
 */
export function crearVistaPreviaImportacion(contenido: string): VistaPreviaImportacion {
  const lineas = contenido
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim());

  const lineasNoVacias = lineas
    .map((l, i) => ({ linea: l, index: i }))
    .filter(({ linea }) => linea.length > 0);

  if (lineasNoVacias.length === 0) {
    return { ok: false, mensaje: 'El archivo está vacío o no tiene líneas con contenido.' };
  }

  const delimitador = detectarDelimitador(lineasNoVacias.map((x) => x.linea));
  const MAX_FILAS_BUSCAR_ENCABEZADO = 15;
  let mejorPuntuacion = 0;
  let mejorFlags = { hasDni: false, hasNombre: false, hasCargo: false, hasArea: false };
  let filaEncabezadoIndex = 0;

  for (let i = 0; i < Math.min(lineasNoVacias.length, MAX_FILAS_BUSCAR_ENCABEZADO); i++) {
    const { linea } = lineasNoVacias[i];
    const celdas = linea.split(delimitador).map((c) => c.trim());
    const { puntuacion, flags } = puntuarFilaComoEncabezado(celdas);
    const pareceEncabezado = flags.hasNombre && (flags.hasDni || flags.hasCargo || flags.hasArea);
    if (pareceEncabezado && puntuacion >= 5 && puntuacion > mejorPuntuacion) {
      mejorPuntuacion = puntuacion;
      mejorFlags = flags;
      filaEncabezadoIndex = i;
    }
  }

  if (mejorPuntuacion < 5 || !mejorFlags.hasNombre || (!mejorFlags.hasDni && !mejorFlags.hasCargo && !mejorFlags.hasArea)) {
    return {
      ok: false,
      mensaje:
        'No se detectó una fila de encabezados clara. Incluya columnas reconocibles (Nombre y DNI, Cargo o Área).',
    };
  }

  const headerLine = lineasNoVacias[filaEncabezadoIndex]?.linea ?? '';
  const encabezados = headerLine.split(delimitador).map((c) => c.trim());
  const numCols = encabezados.length;
  const muestras: string[][] = [];
  const maxMuestras = 5;
  for (let r = filaEncabezadoIndex + 1; r < lineasNoVacias.length && muestras.length < maxMuestras; r++) {
    const celdas = lineasNoVacias[r].linea.split(delimitador).map((c) => c.trim());
    if (celdas.every((c) => !c.trim())) continue;
    const fila: string[] = [];
    for (let j = 0; j < numCols; j++) fila.push(celdas[j] ?? '');
    muestras.push(fila);
  }

  const sugerencias: CampoMapeo[] = [];
  for (let j = 0; j < numCols; j++) {
    const samples = muestras.map((row) => row[j] ?? '');
    sugerencias.push(inferirCampoSugerido(encabezados[j] ?? '', samples));
  }

  return {
    ok: true,
    delimitador,
    encabezados,
    muestras,
    sugerencias,
    filaEncabezadoEnLineasNoVacias: filaEncabezadoIndex,
  };
}

/**
 * Parsea el contenido de un archivo (CSV, TXT, etc.) y extrae la lista de empleados.
 * Detecta encabezados por nombre de columna e ignora filas previas (logo, título).
 * Con `opciones.mapeoPorColumna` se respeta el mapeo confirmado por el usuario.
 */
export function parseEmpleadosFile(contenido: string, opciones?: ParseEmpleadosOpciones): ResultadoParseoEmpleados {
  const mensajes: string[] = [];
  const empleados: EmpleadoParseado[] = [];

  const lineas = contenido
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim());

  const lineasNoVacias = lineas
    .map((l, i) => ({ linea: l, index: i }))
    .filter(({ linea }) => linea.length > 0);

  console.log('[Import] parseEmpleadosFile:', {
    contentLength: contenido?.length,
    lineasTotal: lineas.length,
    lineasNoVacias: lineasNoVacias.length,
    primerasLineas: lineasNoVacias.slice(0, 3).map((x) => x.linea),
  });

  if (lineasNoVacias.length === 0) {
    console.log('[Import] Parser: devolviendo vacío (sin líneas con contenido)');
    return {
      empleados: [],
      filasIgnoradasAntes: 0,
      filaEncabezado: 0,
      mensajes: ['El archivo está vacío o no tiene líneas con contenido.'],
    };
  }

  const delimitador = detectarDelimitador(lineasNoVacias.map((x) => x.linea));
  const MAX_FILAS_BUSCAR_ENCABEZADO = 15;
  let mejorPuntuacion = 0;
  let mejorMapa: Partial<Record<ColumnaTipo, number>> = {};
  let mejorColumnasExamen: number[] = [];
  let mejorColumnasPrecio: number[] = [];
  let mejorFlags = { hasDni: false, hasNombre: false, hasCargo: false, hasArea: false, hasExamen: false, hasPrecio: false };
  let filaEncabezadoIndex = 0;
  let filaEncabezadoGlobal = 0;
  let perfilNombreCol = -1;
  let emoCols: Partial<Record<'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA', number>> = {};
  let adicionalesCol = -1;
  let modoEmo = false;

  if (opciones?.mapeoPorColumna && opciones.filaEncabezadoEnLineasNoVacias != null) {
    filaEncabezadoIndex = opciones.filaEncabezadoEnLineasNoVacias;
    filaEncabezadoGlobal = lineasNoVacias[filaEncabezadoIndex]?.index ?? 0;
    const headerLine = lineasNoVacias[filaEncabezadoIndex]?.linea ?? '';
    const headerCeldas = headerLine.split(delimitador).map((c) => c.trim());
    const numCols = headerCeldas.length;
    const fullMapeo: Record<number, CampoMapeo> = {};
    for (let j = 0; j < numCols; j++) {
      fullMapeo[j] = opciones.mapeoPorColumna![j] ?? 'ignorar';
    }
    const errMsg = validarMapeoParaImportacion(fullMapeo, numCols);
    if (errMsg) {
      return { empleados: [], filasIgnoradasAntes: 0, filaEncabezado: 0, mensajes: [errMsg] };
    }
    const applied = aplicarMapeoUsuario(fullMapeo, numCols);
    mejorMapa = applied.mejorMapa;
    mejorColumnasExamen = applied.mejorColumnasExamen;
    mejorColumnasPrecio = applied.mejorColumnasPrecio;
    mejorFlags = applied.mejorFlags;
    perfilNombreCol = applied.perfilNombreCol;
    emoCols = applied.emoCols;
    adicionalesCol = applied.adicionalesCol;
    modoEmo = applied.modoEmo;
  } else {
    for (let i = 0; i < Math.min(lineasNoVacias.length, MAX_FILAS_BUSCAR_ENCABEZADO); i++) {
      const { linea, index } = lineasNoVacias[i];
      const celdas = linea.split(delimitador).map((c) => c.trim());
      const { puntuacion, mapa, columnasExamen, columnasPrecio, flags } = puntuarFilaComoEncabezado(celdas);
      const pareceEncabezado = flags.hasNombre && (flags.hasDni || flags.hasCargo || flags.hasArea);
      if (pareceEncabezado && puntuacion >= 5 && puntuacion > mejorPuntuacion) {
        mejorPuntuacion = puntuacion;
        mejorMapa = mapa;
        mejorColumnasExamen = columnasExamen;
        mejorColumnasPrecio = columnasPrecio;
        mejorFlags = flags;
        filaEncabezadoIndex = i;
        filaEncabezadoGlobal = index;
      }
    }

    if (mejorPuntuacion < 5 || !mejorFlags.hasNombre || (!mejorFlags.hasDni && !mejorFlags.hasCargo && !mejorFlags.hasArea)) {
      console.log('[Import] Parser: sin encabezado válido, mejorPuntuacion=', mejorPuntuacion, 'mapa=', mejorMapa);
      mensajes.push(
        'El archivo no parece contener un listado de empleados para pedidos médicos. Verifique que incluya columnas como Nombre/Empleado y (DNI/Documento o Cargo o Área).'
      );
      return {
        empleados: [],
        filasIgnoradasAntes: 0,
        filaEncabezado: 0,
        mensajes,
      };
    }

    const headerLine = lineasNoVacias[filaEncabezadoIndex]?.linea ?? '';
    const headerCeldas = headerLine.split(delimitador).map((c) => c.trim());
    perfilNombreCol = headerCeldas.findIndex((c) => celdaCoincideConKeywords(normalizarTexto(c), KEYWORDS_PERFIL));
    emoCols = {};
    headerCeldas.forEach((c, idx) => {
      const n = normalizarTexto(c);
      if (emoCols.PREOC == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_PREOC)) emoCols.PREOC = idx;
      else if (emoCols.ANUAL == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_ANUAL)) emoCols.ANUAL = idx;
      else if (emoCols.RETIRO == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_RETIRO)) emoCols.RETIRO = idx;
      else if (emoCols.VISITA == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_VISITA)) emoCols.VISITA = idx;
    });
    adicionalesCol = headerCeldas.findIndex((c) => celdaCoincideConKeywords(normalizarTexto(c), KEYWORDS_ADICIONALES));
    modoEmo = perfilNombreCol >= 0 && Object.keys(emoCols).length > 0;
  }

  const cargoCol = mejorMapa.cargo;
  const areaCol = mejorMapa.area;
  const columnasExamen = mejorColumnasExamen;
  const columnasPrecio = mejorColumnasPrecio;

  function extraerNombresExamenes(celdas: string[]): string[] {
    const nombres: string[] = [];
    for (const colIdx of columnasExamen) {
      const valor = (celdas[colIdx] ?? '').trim();
      if (!valor) continue;
      const partes = valor.split(/[,;]/).map((p) => p.trim()).filter((p) => p.length > 0);
      nombres.push(...partes);
    }
    return [...new Set(nombres)];
  }

  function extraerNombresDesdeTexto(texto: string): string[] {
    const t = (texto || '').trim();
    if (!t) return [];
    const partes = t
      .split(/[,;|\n\r]+/g)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    return [...new Set(partes)];
  }

  function isMarcadoEmo(valor: string): boolean {
    const t = (valor ?? '').trim();
    if (!t) return false;
    const tn = normalizarTexto(t);
    // Valores típicos que pueden venir como "no marcado"
    if (['n', 'no', 'false', '0', '-', '—', 'none', 'ninguno'].includes(tn)) return false;
    // Valores típicos de marcado
    if (['x', '1', 'si', 'sí', 'y', 'true', 'checked'].includes(tn)) return true;
    // Regla acordada: cualquier valor no vacío cuenta como marcado
    return true;
  }

  /** Extrae precios por examen (cuando hay pares Examen/Precio) o precio total. Si no hay columnas de precio, devuelve {}. */
  function extraerPrecios(celdas: string[]): {
    precios_por_examen?: PrecioExamenSugerido[];
    precio_total_sugerido?: number;
  } {
    if (modoEmo) return {}; // En el formato EMO no vienen columnas de precio por examen
    if (columnasPrecio.length === 0) return {}; // Documentos sin cotización: no se añade ningún precio

    // Caso común: pares Examen/Precio (no necesariamente mismo número de columnas, por ejemplo Examen 1..4 y Precio 1..3).
    if (columnasExamen.length > 0 && columnasPrecio.length > 0) {
      const pares: PrecioExamenSugerido[] = [];
      const n = Math.min(columnasExamen.length, columnasPrecio.length);
      for (let i = 0; i < n; i++) {
        const nombre = (celdas[columnasExamen[i]] ?? '').trim();
        const precioVal = parsePrecio(celdas[columnasPrecio[i]] ?? '');
        if (nombre && precioVal != null) pares.push({ nombre, precio: precioVal });
      }
      if (pares.length > 0) return { precios_por_examen: pares };
    }

    if (columnasExamen.length > 0 && columnasPrecio.length === 1) {
      const nombres = extraerNombresExamenes(celdas);
      const precioTotal = parsePrecio(celdas[columnasPrecio[0]] ?? '');
      if (precioTotal != null && nombres.length > 0)
        return { precio_total_sugerido: precioTotal };
    }

    if (columnasPrecio.length === 1) {
      const p = parsePrecio(celdas[columnasPrecio[0]] ?? '');
      if (p != null) return { precio_total_sugerido: p };
    }

    if (columnasExamen.length === 1 && columnasPrecio.length > 1) {
      const valorExamen = (celdas[columnasExamen[0]] ?? '').trim();
      const nombres = valorExamen.split(/[,;]/).map((p) => p.trim()).filter((p) => p.length > 0);
      const pares: PrecioExamenSugerido[] = [];
      for (let i = 0; i < Math.min(nombres.length, columnasPrecio.length); i++) {
        const precioVal = parsePrecio(celdas[columnasPrecio[i]] ?? '');
        if (precioVal != null) pares.push({ nombre: nombres[i], precio: precioVal });
      }
      if (pares.length > 0) return { precios_por_examen: pares };
    }

    return {};
  }

  let filasOmitidas = 0;
  let filasSinDni = 0;
  let filasConNombrePlausible = 0;
  let filasConDniPlausible = 0;

  for (let i = filaEncabezadoIndex + 1; i < lineasNoVacias.length; i++) {
    const linea = lineasNoVacias[i].linea;
    // Recortar espacios al inicio/final de cada celda (el usuario puede tener espacios en blanco)
    const celdas = linea.split(delimitador).map((c) => c.trim());
    const dniRaw = mejorMapa.dni !== undefined ? (celdas[mejorMapa.dni] ?? '') : '';
    const nombreRaw = (celdas[mejorMapa.nombre_completo ?? 1] ?? '');
    const cargoRaw = cargoCol !== undefined ? (celdas[cargoCol] ?? '') : '';
    const areaRaw = areaCol !== undefined ? (celdas[areaCol] ?? '') : '';

    const dni = extraerDni(dniRaw);
    const nombre = (nombreRaw || '').trim() || 'Sin nombre';
    const cargo = (cargoRaw || '').trim() || undefined;
    const area = (areaRaw || '').trim() || undefined;

    if (pareceNombreCompleto(nombreRaw)) filasConNombrePlausible++;
    if (pareceDni(dniRaw)) filasConDniPlausible++;

    if (!dni && !nombreRaw.trim()) {
      filasOmitidas++;
      continue;
    }
    if (!dni) {
      filasSinDni++;
      if (nombre !== 'Sin nombre') {
        if (modoEmo) {
          const perfilNombre = perfilNombreCol >= 0 ? (celdas[perfilNombreCol] ?? '').trim() : '';
          let emoSeleccionada: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null = null;
          (['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const).forEach((t) => {
            if (emoSeleccionada) return;
            const col = emoCols[t];
            if (col != null && isMarcadoEmo(celdas[col] ?? '')) emoSeleccionada = t;
          });
          const nombresAdicionales =
            adicionalesCol >= 0 ? extraerNombresDesdeTexto(celdas[adicionalesCol] ?? '') : undefined;
          empleados.push({
            dni: nombreRaw.trim().slice(0, 20) || 'SIN-DNI',
            nombre_completo: nombre,
            cargo,
            area,
            ...(perfilNombre ? { perfil_nombre: perfilNombre } : {}),
            ...(emoSeleccionada ? { emo_tipo: emoSeleccionada } : {}),
            ...(nombresAdicionales && nombresAdicionales.length > 0 ? { nombres_examenes: nombresAdicionales } : {}),
          });
        } else {
          const nombresExamenes = columnasExamen.length > 0 ? extraerNombresExamenes(celdas) : undefined;
          const precios = extraerPrecios(celdas);
          empleados.push({
            dni: nombreRaw.trim().slice(0, 20) || 'SIN-DNI',
            nombre_completo: nombre,
            cargo,
            area,
            ...(nombresExamenes && nombresExamenes.length > 0 ? { nombres_examenes: nombresExamenes } : {}),
            ...precios,
          });
        }
      }
      continue;
    }
    if (!pareceDni(dni) && dni.length < 5) {
      filasOmitidas++;
      continue;
    }
    if (modoEmo) {
      const perfilNombre = perfilNombreCol >= 0 ? (celdas[perfilNombreCol] ?? '').trim() : '';
      let emoSeleccionada: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null = null;
      (['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const).forEach((t) => {
        if (emoSeleccionada) return;
        const col = emoCols[t];
        if (col != null && isMarcadoEmo(celdas[col] ?? '')) emoSeleccionada = t;
      });

      const nombresAdicionales =
        adicionalesCol >= 0 ? extraerNombresDesdeTexto(celdas[adicionalesCol] ?? '') : undefined;
      empleados.push({
        dni: dni.length <= 9 ? dni : dni.slice(0, 9),
        nombre_completo: nombre,
        cargo,
        area,
        ...(perfilNombre ? { perfil_nombre: perfilNombre } : {}),
        ...(emoSeleccionada ? { emo_tipo: emoSeleccionada } : {}),
        ...(nombresAdicionales && nombresAdicionales.length > 0 ? { nombres_examenes: nombresAdicionales } : {}),
      });
    } else {
      const nombresExamenes = columnasExamen.length > 0 ? extraerNombresExamenes(celdas) : undefined;
      const precios = extraerPrecios(celdas);
      empleados.push({
        dni: dni.length <= 9 ? dni : dni.slice(0, 9),
        nombre_completo: nombre,
        cargo,
        area,
        ...(nombresExamenes && nombresExamenes.length > 0 ? { nombres_examenes: nombresExamenes } : {}),
        ...precios,
      });
    }
  }

  if (filasSinDni > 0) {
    mensajes.push(`${filasSinDni} fila(s) sin DNI válido se importaron usando el nombre como referencia. Revise los datos.`);
  }
  if (filasOmitidas > 0) {
    mensajes.push(`${filasOmitidas} fila(s) omitidas por estar vacías o no tener datos válidos.`);
  }
  if (empleados.length === 0) {
    mensajes.push('No se encontraron filas de datos válidas después del encabezado.');
  }

  // Validación final: evitar aceptar hojas no relacionadas (p. ej. reportes de ventas).
  // Requerimos al menos 2 filas con nombres plausibles y, si hay columna DNI, al menos 1 DNI plausible.
  const requiereDniPlausible = opciones?.mapeoPorColumna
    ? Object.values(opciones.mapeoPorColumna).includes('dni')
    : mejorFlags.hasDni;
  const okContenido =
    filasConNombrePlausible >= 2 &&
    (!requiereDniPlausible || filasConDniPlausible >= 1);

  if (!okContenido) {
    console.log('[Import] Parser: contenido no parece de empleados', {
      filasConNombrePlausible,
      filasConDniPlausible,
      requiereDniPlausible,
      mejorPuntuacion,
      mejorMapa,
    });
    return {
      empleados: [],
      filasIgnoradasAntes: 0,
      filaEncabezado: 0,
      mensajes: [
        'El archivo no parece estar relacionado con pedidos médicos (empleados). Asegúrese de que contenga nombres de empleados y, de ser posible, DNI/documento.',
      ],
    };
  }

  console.log('[Import] Parser: fin, empleados=', empleados.length, 'mensajes=', mensajes.length);
  return {
    empleados,
    filasIgnoradasAntes: filaEncabezadoGlobal,
    filaEncabezado: filaEncabezadoGlobal,
    mensajes,
  };
}
