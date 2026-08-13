import {
  HEADER_HOCHSCHILD,
  normalizePdfTextoEmbebidoParaImportacion,
  normalizarLineaTextoImportacion,
} from './pdfTextoEmbebido';

/**
 * Parser flexible para archivos de empleados (CSV, TXT, etc.).
 *
 * - Detecta la fila de encabezados aunque haya filas previas (logo, título).
 * - Reconoce columnas por NOMBRE (DNI, Documento, Perfil, Nombre, Cargo, Área, Examen, Precio…), no por posición:
 *   las columnas pueden venir en cualquier orden (p. ej. DNI–Perfil–Nombre o Perfil–DNI–Nombre–exámenes).
 * - En modo EMO, la corrección «1 pegado al DNI» / columna intermedia usa el mapeo real de Perfil y DNI, no el orden Hochschild.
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
  /** True si en la fila había más de una columna PREOC/ANual/Retiro/Visita con marca; `emo_tipo` es el elegido (el de la izquierda). */
  emo_multiples_tipos_marcados?: boolean;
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

const NORMALIZE_MAP_EXAMEN_IMPORT: Record<string, string> = {
  á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ñ: 'n',
  Á: 'a', É: 'e', Í: 'i', Ó: 'o', Ú: 'u', Ñ: 'n',
};

/**
 * Normaliza un nombre de examen para importación vs catálogo (sin reordenar palabras).
 * Así "Triaje (peso, talla, IMC, …)" puede coincidir con "Triaje" en la base, a diferencia
 * de `normalizarParaComparacion` que ordena alfabéticamente las palabras.
 */
export function normalizarTextoExamenImport(s: string): string {
  let t = (s || '').replace(/\u00a0/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');
  t = t.replace(/[^\wáéíóúñÁÉÍÓÚÑ\s]/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  t = t.toLowerCase();
  for (const [k, v] of Object.entries(NORMALIZE_MAP_EXAMEN_IMPORT)) {
    t = t.split(k).join(v);
  }
  return t;
}

function nucleoAntesParentesisExamen(s: string): string {
  return (s || '').split('(')[0]!.replace(/\u00a0/g, ' ').trim();
}

/**
 * Diccionario de sinónimos/abreviaturas comunes en protocolos peruanos.
 * Cada entrada se aplica en ambos sentidos: si en el texto aparece la
 * forma corta, se le añade la larga (y viceversa) antes de comparar.
 * No reemplaza palabras; las concatena con espacio para que el matcher
 * por overlap encuentre alguna en común sin perder las originales.
 */
const SINONIMOS_EXAMEN_IMPORT: Array<[string, string]> = [
  ['rx', 'radiografia'],
  ['rxs', 'radiografia'],
  ['rayos x', 'radiografia'],
  ['ekg', 'electrocardiograma'],
  ['ecg', 'electrocardiograma'],
  ['bk', 'bk esputo'],
  ['oit', 'oit'],
  ['rm', 'rm'],
  ['pa', 'postero anterior'],
  ['p a', 'postero anterior'],
  ['vih', 'hiv'],
  ['hbv', 'hepatitis b'],
  ['vhb', 'hepatitis b'],
  ['hcv', 'hepatitis c'],
  ['vhc', 'hepatitis c'],
  ['ag', 'antigeno'],
  ['glicemia', 'glucosa'],
  ['hba1c', 'hemoglobina glicosilada'],
  ['triglicerido', 'trigliceridos'],
  ['triglicéridos', 'trigliceridos'],
  ['triaje', 'triaje peso talla imc'],
  ['epwoth', 'epworth'],
  ['osea', 'oseas'],
  ['aerea', 'aereas'],
  ['t hcg', 'b hcg hcg embarazo'],
  ['hcg', 'embarazo'],
];

/**
 * Variantes morfológicas / de redacción frecuentes en protocolos EMO peruanos.
 * Si el texto contiene alguna palabra del grupo, se añaden las demás al comparar.
 */
const GRUPOS_EQUIVALENCIA_EXAMEN: readonly string[][] = [
  ['oftalmologia', 'oftalmologico', 'oftalmologica'],
  ['audiometria', 'audiometrica', 'audiometrico'],
  ['psicologia', 'psicologico', 'psicologica'],
  ['ginecologia', 'ginecologico', 'ginecologica'],
  ['cardiologia', 'cardiologico', 'cardiologica'],
  ['neurologia', 'neurologico', 'neurologica'],
  ['espirometria', 'espirometrica', 'espirometrico'],
  ['radiografia', 'radiologico', 'radiologica'],
];

const STOPWORDS_EXAMEN_IMPORT = new Set([
  'de','del','la','el','los','las','en','y','o','con','sin','para','por','que',
  'un','una','al','solo','tipo','rm','mas','etc','vs','a','d','sk','si','no',
  'al','su','ya','ser','sea','este','esta','estos','estas','muy','mas','solo',
  'sobre','segun','según','desde','hasta','entre','ante','tras','este','esta',
  'incluye','nota','y','o','u','e','condicional','condicionada',
]);

function expandirGruposEquivalenciaExamenImport(base: string): string {
  const tokens = base.split(/\s+/);
  const tokenSet = new Set(tokens);
  const extras: string[] = [];
  for (const grupo of GRUPOS_EQUIVALENCIA_EXAMEN) {
    if (!grupo.some((t) => tokenSet.has(t))) continue;
    for (const t of grupo) {
      if (!tokenSet.has(t)) extras.push(t);
    }
  }
  return extras.length > 0 ? `${base} ${extras.join(' ')}` : base;
}

/** Expande un texto añadiendo sinónimos al final (sin reemplazar nada). */
function expandirSinonimosExamenImport(s: string): string {
  const base = normalizarTextoExamenImport(s);
  if (!base) return base;
  const tokens = base.split(/\s+/);
  const tokenSet = new Set(tokens);
  const extras: string[] = [];
  for (const [a, b] of SINONIMOS_EXAMEN_IMPORT) {
    const aTok = a.split(/\s+/);
    const bTok = b.split(/\s+/);
    const tieneA = aTok.every((t) => tokenSet.has(t));
    const tieneB = bTok.every((t) => tokenSet.has(t));
    if (tieneA && !tieneB) extras.push(b);
    if (tieneB && !tieneA) extras.push(a);
  }
  const conSinonimos = extras.length > 0 ? `${base} ${extras.join(' ')}` : base;
  return expandirGruposEquivalenciaExamenImport(conSinonimos);
}

/** Tokens "significativos" de un texto (≥3 chars, sin stopwords, sin números cortos). */
export function tokensExamenImport(s: string): string[] {
  const expand = expandirSinonimosExamenImport(s);
  const out = new Set<string>();
  for (const tok of expand.split(/\s+/)) {
    if (tok.length < 3) continue;
    if (STOPWORDS_EXAMEN_IMPORT.has(tok)) continue;
    out.add(tok);
  }
  return [...out];
}

/**
 * Score de afinidad 0..1 entre el texto del archivo y `nombre` del catálogo.
 * Estrategia: número de tokens significativos del nombre BD que aparecen en
 * los tokens del archivo, dividido por el total de tokens del nombre BD.
 * Hace al revés también y devuelve el máximo (cualquier dirección sirve).
 */
export function scoreCoincidenciaExamenImport(archivo: string, nombreBd: string): number {
  const ta = new Set(tokensExamenImport(archivo));
  const tb = new Set(tokensExamenImport(nombreBd));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of tb) if (ta.has(t)) inter++;
  const ratioB = inter / tb.size;
  let inter2 = 0;
  for (const t of ta) if (tb.has(t)) inter2++;
  const ratioA = inter2 / ta.size;
  return Math.max(ratioA, ratioB);
}

/**
 * Archivo (columna) vs `examenes.nombre` en la base.
 *
 * Capas, de más estricto a más permisivo:
 *   1. Igualdad normalizada o mismo "núcleo" antes de paréntesis.
 *   2. Uno empieza por el otro + espacio (rótulo larga vs nombre corto).
 *   3. Overlap de tokens significativos (con sinónimos) ≥ umbral. Esto cubre
 *      casos como "Rx de tórax PA" ↔ "RAYOS X TÓRAX P.A." o
 *      "EkG en Reposo" ↔ "ELECTROCARDIOGRAMA EN REPOSO".
 *
 * El umbral exige cubrir prácticamente todos los tokens del nombre del
 * catálogo (que suele ser más corto y canónico) o, si el archivo es el más
 * corto, casi todos los suyos. Devolvemos `false` cuando solo coincide
 * 1 token compartido (evita falsos positivos por palabras genéricas).
 */
export function coincidenNombreExamenImport(archivo: string, nombreBd: string): boolean {
  const a = normalizarTextoExamenImport(archivo);
  const b = normalizarTextoExamenImport(nombreBd);
  if (!a || !b) return false;
  if (a === b) return true;
  const aN = normalizarTextoExamenImport(nucleoAntesParentesisExamen(archivo));
  const bN = normalizarTextoExamenImport(nucleoAntesParentesisExamen(nombreBd));
  if (aN && bN && aN === bN) return true;
  const MIN = 3;
  if (a.length >= MIN && a.startsWith(b + ' ')) return true;
  if (b.length >= MIN && b.startsWith(a + ' ')) return true;

  const ta = tokensExamenImport(archivo);
  const tb = tokensExamenImport(nombreBd);
  if (ta.length === 0 || tb.length === 0) return false;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let inter = 0;
  for (const t of setB) if (setA.has(t)) inter++;
  if (inter < 1) return false;
  // Cuando comparten exactamente 1 token significativo:
  //  - Si el nombre BD es de un solo token (p. ej. "Carboxihemoglobina")
  //    basta con encontrarlo. No genera falsos positivos.
  //  - Si el nombre BD tiene más tokens pero el token compartido es muy
  //    específico (≥10 chars, palabra técnica difícil de aparecer en otros
  //    nombres) lo aceptamos: cubre "Prueba de colinesterasa eritrocitaria"
  //    ↔ "Colinesterasa sérica".
  if (inter === 1) {
    const tokenComun = [...setB].find((t) => setA.has(t));
    if (!tokenComun) return false;
    // Nombre BD de un solo token: palabra debe ser específica (≥6 chars) para
    // evitar que "test" o "rx" hagan match con cualquier examen corto.
    if (setB.size === 1) return tokenComun.length >= 6;
    // Nombre BD con varios tokens: el token compartido debe ser técnico
    // (≥10 chars), suficientemente largo para no aparecer por azar.
    return tokenComun.length >= 10;
  }
  const ratioB = inter / setB.size;
  const ratioA = inter / setA.size;
  if (ratioB >= 0.8) return true;
  if (ratioA >= 0.8 && ratioB >= 0.5) return true;
  return false;
}

export interface ResultadoParseoEmpleados {
  empleados: EmpleadoParseado[];
  /** Filas ignoradas antes de la fila de encabezados (logo, título, etc.) */
  filasIgnoradasAntes: number;
  /** Fila donde se detectó el encabezado (0-based) */
  filaEncabezado: number;
  /** Mensajes de advertencia o error */
  mensajes: string[];
  /** Filas omitidas por DNI repetido (se conserva la primera aparición). */
  duplicados_dni_omitidos?: { dni: string; nombre_omitido: string }[];
}

/**
 * Clave estable para detectar el mismo documento (solo dígitos; 8+ ⇒ primeros 8, alineado con validación RENIEC).
 */
export function claveDniParaDedupImport(raw: string): string | null {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (d.length < 7) return null;
  return d.length >= 8 ? d.slice(0, 8) : d;
}

function deduplicarEmpleadosPorDniParseo(empleados: EmpleadoParseado[]): {
  empleados: EmpleadoParseado[];
  duplicados: { dni: string; nombre_omitido: string }[];
} {
  const seen = new Set<string>();
  const duplicados: { dni: string; nombre_omitido: string }[] = [];
  const out: EmpleadoParseado[] = [];
  for (const e of empleados) {
    const k = claveDniParaDedupImport(e.dni);
    if (k) {
      if (seen.has(k)) {
        duplicados.push({ dni: e.dni, nombre_omitido: e.nombre_completo });
        continue;
      }
      seen.add(k);
    }
    out.push(e);
  }
  return { empleados: out, duplicados };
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
  /** Una sola columna con texto PREOC, Anual, Retiro o Visita (plantillas sin casillas X). */
  | 'emo_tipo_literal'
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
  { value: 'emo_tipo_literal', label: 'EMO — Tipo en texto (PREOC, Anual…)' },
  { value: 'evaluaciones_adicionales', label: 'Evaluaciones adicionales' },
];

export interface ParseEmpleadosOpciones {
  /** Si se indica, el parseo usa estos índices en lugar de inferir solo por encabezados. */
  mapeoPorColumna?: Record<number, CampoMapeo>;
  /** Índice 0-based dentro de `lineasNoVacias` donde está la fila de encabezados (obligatorio con `mapeoPorColumna`). */
  filaEncabezadoEnLineasNoVacias?: number;
  /** Fusión de dos filas de cabecera (plantilla EMO con subcolumnas PREOC/ANUAL…). */
  fusionarEncabezadoConSiguiente?: boolean;
  /**
   * Encabezados ya colapsados exactamente como en `crearVistaPreviaImportacion` (mismo orden y longitud que `mapeoPorColumna`).
   * Si no se pasan, se recalcula el colapso aquí y puede diferir de la vista → mapeo desalineado.
   */
  encabezadosVistaPrevia?: string[];
  /** Índices de columnas crudas que quedaron tras colapsar; null/omitido = sin colapso (filas = ancho del encabezado crudo). */
  colIndicesOrdenVistaPrevia?: number[] | null;
  /**
   * Si true, no se vuelve a aplicar `normalizePdfTextoEmbebidoParaImportacion` (el texto ya pasó por esa normalización).
   * La pantalla «Revisar importación» lo usa para que vista previa y parseo usen exactamente el mismo contenido.
   */
  contenidoPdfYaNormalizado?: boolean;
  /** No volver a intentar `sintetizarTsvEmoDesdeTextoOcrBarrido` (evita recursión). */
  omitirSintesisOcrBarrido?: boolean;
}

/** Opciones opcionales de `crearVistaPreviaImportacion`. */
export interface CrearVistaPreviaImportacionOpciones {
  contenidoPdfYaNormalizado?: boolean;
  omitirSintesisOcrBarrido?: boolean;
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
      /** Índice 0-based en `lineasNoVacias` de la primera fila de cabecera de tabla. */
      filaEncabezadoEnLineasNoVacias: number;
      /** Si true, la fila siguiente es subcabecera EMO (PREOC/ANUAL/…) y se fusiona al parsear. */
      fusionarEncabezadoConSiguiente?: boolean;
      /** Índices de columnas del TSV crudo conservados al colapsar redundantes; null si no hubo colapso. */
      colIndicesOrden: number[] | null;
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

/**
 * Separa ítems en una celda cuando vienen unidos por coma, `;`, `|` o salto de línea.
 * No parte por comas dentro de `(…)` (p. ej. descripciones tipo «Triaje (peso, talla, imc)» en plantillas EMO).
 */
export function splitListaExamenesDesdeTextoCelda(texto: string): string[] {
  const t = texto ?? '';
  const partes: string[] = [];
  let depth = 0;
  let cur = '';
  const flush = () => {
    const p = cur.trim();
    if (p) partes.push(p);
    cur = '';
  };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (ch === '(') {
      depth++;
      cur += ch;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      cur += ch;
      continue;
    }
    if (depth === 0 && (ch === ',' || ch === ';' || ch === '|')) {
      flush();
      continue;
    }
    if (depth === 0 && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      flush();
      continue;
    }
    cur += ch;
  }
  flush();
  return partes;
}

function deduplicarNombresListaInsensible(nombres: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of nombres) {
    const trimmed = n.trim();
    if (!trimmed) continue;
    const k = normalizarTexto(trimmed);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(trimmed);
  }
  return out;
}

/** Palabras clave que identifican cada tipo de columna (normalizadas, sin acentos) */
const KEYWORDS_DNI = [
  'dni',
  'documento',
  'documento nacional',
  'numero de documento',
  'número de documento',
  'doc',
  'cedula',
  'cédula',
  'nro doc',
  'n doc',
  'identificacion',
  'identificación',
  'num doc',
  'nº doc',
  'n° documento',
  'id empleado',
  'id trabajador',
  'ruc',
];
const KEYWORDS_NOMBRE = [
  'nombre',
  'nombres',
  'nombre completo',
  'nombres completos',
  'empleado',
  'trabajador',
  'apellidos y nombres',
  'full name',
  'apellidos',
  'nombres y apellidos',
  'colaborador',
];
const KEYWORDS_CARGO = ['cargo', 'puesto', 'puesto de trabajo', 'posicion', 'position', 'job'];
const KEYWORDS_AREA = ['area', 'areas', 'departamento', 'depto', 'oficina', 'gerencia'];
const KEYWORDS_EXAMEN = ['examen', 'examenes', 'exámenes', 'tipo de examen', 'tipo examen', 'estudio', 'estudios', 'laboratorio', 'prueba', 'pruebas'];
const KEYWORDS_PRECIO = ['precio', 'precio unitario', 'monto', 'costo', 'valor', 'cotizacion', 'cotización', 'price', 'precio total', 'total', 'importe', 'tarifa'];
const KEYWORDS_PERFIL = [
  'perfil',
  'perfil emo',
  'perfil ocupacional',
  'tipo de perfil',
  'tipo perfil',
  'codigo perfil',
  'código perfil',
  'perfil segun',
  'perfil según',
];
/** Columna índice / correlativo (sin datos útiles). */
const KEYWORDS_COL_NUM = ['n°', 'nº', 'nro', 'nro.', 'num', 'numero', 'número', '#', 'item'];
/**
 * Encabezados típicos de la columna «evaluaciones adicionales / condicionales» (mayúsculas/minúsculas da igual).
 * El parser solo extrae texto; la comprobación de que cada nombre existe en el catálogo de la sede la hace
 * la pantalla de pedido llamando a `/api/precios/buscar` y asignando solo coincidencias exactas (normalizadas).
 */
const KEYWORDS_ADICIONALES = [
  'evaluaciones adicionales',
  'evaluaciones adicionales / condicionales',
  'evaluaciones adicionales condicionales',
  'condicionales',
  'examenes adicionales',
  'exámenes adicionales',
  'adicional',
];
const KEYWORDS_EMO_PREOC = ['preoc', 'preoc.', 'preocupacional', 'pre ingreso', 'preingreso'];
const KEYWORDS_EMO_ANUAL = ['anual', 'periódica', 'periodica', 'anual.'];
/** Encabezado de columna donde cada fila trae el tipo EMO como texto (no columna con marca X). */
const KEYWORDS_EMO_TIPO_LITERAL = [
  'tipo emo',
  'tipo emoe',
  'emo tipo',
  'tipo de emo',
  't emo',
  'evaluacion tipo',
  'evaluación tipo',
  'tipo evaluacion',
  'tipo evaluación',
  'tipo evaluacion ocupacional',
  'tipo evaluación ocupacional',
];
const KEYWORDS_EMO_RETIRO = ['retiro', 'retiro.', 'egreso', 'salida', 'retiro/'];
const KEYWORDS_EMO_VISITA = ['visita', 'visita.', 'evento'];

/**
 * Divide una línea de importación respetando comillas (RFC 4180).
 * Con tabulador, cada columna es un campo (Excel exporta TSV).
 */
export function splitImportLine(line: string, delim: string): string[] {
  if (!line.length) return [];
  if (delim === '\t') {
    return line.split('\t').map((c) => c.trim());
  }
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delim) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Alinea filas con el encabezado: rellena vacíos al final.
 * No trunca si la fila tiene **más** columnas que el encabezado (tabs extra); truncar perdía PREOC/X al final en filas largas.
 */
function padCeldasHasta(celdas: string[], numColumnas: number): string[] {
  if (numColumnas <= 0) return celdas;
  const need = Math.max(numColumnas, celdas.length);
  const out = celdas.slice(0, need);
  while (out.length < need) out.push('');
  return out;
}

function tokenizarEncabezado(celdaNorm: string): string[] {
  return (celdaNorm || '')
    .split(/[^a-z0-9]+/g)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * OCR suele volcar toda la fila de cabecera en una sola «celda». Partimos por etiquetas típicas del formulario EMO.
 */
function partirEncabezadoTablaEmoDesdeTextoPlano(linea: string): string[] | null {
  const raw = linea.replace(/\s+/g, ' ').trim();
  if (raw.length < 25) return null;
  const n = normalizarTexto(raw);
  const plausible =
    /\bdni\b/i.test(raw) &&
    (n.includes('nombres') ||
      n.includes('completos') ||
      n.includes('completo') ||
      n.includes('apellido') ||
      (n.includes('nombre') && n.includes('complet'))) &&
    (/\bperfil\b/i.test(raw) || n.includes('perfil')) &&
    (n.includes('puesto') || n.includes('trabajo') || n.includes('cargo'));
  if (!plausible) return null;

  let pieces = raw
    .split(
      /\s+(?=(?:[Nn]\s*[°º.]?\s)|Puesto\s+de\s+trabajo\b|\bPerfil\b|\bDNI\b|Nombres\s+completos\b|MARCAR\b|PREOC\b|EVALUACIONES\b|Evaluaciones\b|CONDICIONALES\b|ANUAL\b|RETIRO\b|VISITA\b)/i
    )
    .map((s) => s.trim())
    .filter(Boolean);
  if (pieces.length >= 4) return pieces;

  pieces = raw
    .split(/\s{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  return pieces.length >= 4 ? pieces : null;
}

function celdasEncabezadoCandidatasOcr(line: string, delim: string): string[] {
  const raw = splitImportLine(line, delim).map((c) => c.trim());
  if (raw.length === 1 && raw[0].length > 35) {
    const exp = partirEncabezadoTablaEmoDesdeTextoPlano(raw[0]);
    if (exp && exp.length >= 4) return exp;
  }
  return raw;
}

/**
 * Fila de datos en una línea (OCR): N° … texto … DNI … nombre y marcas. Rellena hasta numCols.
 */
function partirFilaDatosTablaEmoPorDni(linea: string, numCols: number): string[] | null {
  if (numCols < 4) return null;
  const raw = linea.trim().replace(/\s+/g, ' ');
  const m = raw.match(/^(\d{1,3})\s+(.+?)\s+(\d{7,9})\s+([\s\S]+)$/);
  if (!m) return null;
  const [, n0, mid, dni, tail] = m;
  const base = [n0, mid.trim(), '', dni, tail.trim()];
  while (base.length < numCols) base.push('');
  return base.slice(0, numCols);
}

function celdasFilaDatosCandidatasOcr(line: string, delim: string, numCols: number): string[] {
  let c = splitImportLine(line, delim).map((x) => x.trim());
  /** Coma en «Apellido, Nombre» hace que `detectarDelimitador` elija ',' y rompa filas OCR de una sola línea. */
  if (
    numCols >= 5 &&
    c.length < numCols &&
    /\d{7,9}/.test(line) &&
    (c.length === 1 || delim === ',')
  ) {
    c = [line.replace(/\r?\n/g, ' ').trim()];
  }
  if (c.length === 1 && numCols >= 4) {
    const byDoble = c[0].split(/\s{2,}/).map((x) => x.trim()).filter(Boolean);
    if (byDoble.length === numCols) return byDoble;
    const byDni = partirFilaDatosTablaEmoPorDni(c[0], numCols);
    if (byDni) return byDni;
  }
  return c;
}

const MIN_FILAS_SINTESIS_OCR_EMO = 4;

function lineaPareceDisclaimerOcrEmo(line: string): boolean {
  return /HOCHSCHILD|PROGRAMACION|PROGRAMACIÓN|VACUNACION|VACUNACIÓN|CARNET|ADMISION|ADMISIÓN|MUCHAS GRACIAS|MASCARILLA|CUMPLIMIENTO|NORMAS EMITIDAS|TRIPLE\s+PUE|KN\s*95|NUESTRO GOBIERNO|INSTALACIONES\s+PORTANDO|PD:\s*EN\s+CUMPLIMIENTO/i.test(
    line
  );
}

function extraerMejorBloqueDniOcr(line: string): { dni: string; start: number } | null {
  const re = /\d{7,9}/g;
  let best: { dni: string; start: number } | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    const d = m[0];
    if (/^(\d)\1{6,8}$/.test(d)) continue;
    if (!best || d.length > best.dni.length) best = { dni: d, start: m.index };
  }
  return best;
}

/**
 * Interpreta una línea de tabla EMO muy ruidosa (OCR de foto): columnas a menudo separadas por | y sin cabecera «DNI» legible.
 */
function parseLineaDatosTablaEmoDesdeOcrRuidoso(line: string): string[] | null {
  const L = line.trim();
  if (L.length < 15) return null;
  if (lineaPareceDisclaimerOcrEmo(L)) return null;
  if (!L.includes('|') && !/\bprueb/i.test(L) && !/\b(auxiliar|seguridad|almacenero|conductor|soldad|electric|manten)/i.test(L))
    return null;
  if (/^(EE|EJE|ES CE|salud)$/i.test(L) || (/^kE E/i.test(L) && L.length < 40)) return null;

  const dniHit = extraerMejorBloqueDniOcr(L);
  if (!dniHit) return null;

  const { dni, start: di } = dniHit;
  let after = L.slice(di + dni.length);
  const cut = after.search(/[|]|«|\[ff|222Ñ|PT 2|\bE{3,}\b/i);
  if (cut >= 0) after = after.slice(0, cut);
  let nombre = after.replace(/^[\s=\-–—:.\[\]0O]+/i, '').replace(/\s+/g, ' ').trim();
  if (nombre.length < 2) nombre = 'Sin nombre legible (OCR)';

  let rowNum = '';
  let mid = L.slice(0, di);
  const rnStart = mid.match(/^[\s\[\(\|]*(\d{1,2})\s+/);
  if (rnStart) {
    const n = parseInt(rnStart[1], 10);
    if (n >= 1 && n <= 99) {
      rowNum = rnStart[1];
      mid = mid.slice(rnStart[0].length);
    }
  }
  mid = mid.trim();

  let puesto = '';
  let perfil = '';
  const pipeIdx = mid.indexOf('|');
  if (pipeIdx >= 0) {
    puesto = mid.slice(0, pipeIdx).replace(/\s+/g, ' ').trim();
    perfil = mid
      .slice(pipeIdx + 1)
      .replace(/\s+/g, ' ')
      .replace(/[fF]$/g, '')
      .trim();
  } else {
    const pm = mid.match(/^(.+?)\s+(prueb\w*|dos\s*palabras|perfil\s*invalid\w*|guebad|euebal|pubes|pwebai|peba\w*)\s*$/i);
    if (pm) {
      puesto = pm[1].trim();
      perfil = pm[2].trim();
    } else {
      puesto = mid.replace(/\s+/g, ' ').trim();
    }
  }

  const preoc = /[x«✓]/i.test(L.slice(di)) ? 'x' : '';

  return [rowNum, puesto, perfil, dni, nombre, preoc, '', '', '', ''];
}

/**
 * Si el OCR no deja una fila de encabezado reconocible pero sí varias filas de datos tipo EMO (| + DNI),
 * genera el mismo TSV que la plantilla Hochschild para reutilizar mapeo y parseo.
 */
export function sintetizarTsvEmoDesdeTextoOcrBarrido(texto: string): string | null {
  const lines = texto.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const filas: string[][] = [];
  for (const line of lines) {
    const parsed = parseLineaDatosTablaEmoDesdeOcrRuidoso(line);
    if (parsed) filas.push(parsed);
  }
  if (filas.length < MIN_FILAS_SINTESIS_OCR_EMO) return null;
  const body = filas.map((cells) => cells.join('\t')).join('\n');
  return `${HEADER_HOCHSCHILD}\n${body}`;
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

/** Encabezado de columna de perfil EMO (debe ir antes que «nombre» del paciente: evita «Nombre del perfil» → nombre_completo). */
function encabezadoEsColumnaPerfilEmo(celdaNorm: string): boolean {
  return (
    celdaCoincideConKeywords(celdaNorm, KEYWORDS_PERFIL) ||
    (celdaNorm.includes('segun') && celdaNorm.includes('cotizacion')) ||
    (celdaNorm.startsWith('(') && celdaNorm.includes('cotizacion'))
  );
}

type EmoTipoParser = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

/** Interpreta celdas tipo «PREOC», «Preocupacional», «Anual», etc. (plantillas sin marca en casilla). */
function parsearTipoEmoDesdeTexto(valor: string): EmoTipoParser | null {
  const raw = (valor ?? '').trim();
  if (!raw) return null;
  // Normalizamos guiones/puntos como separadores para reconocer variantes como «PRE-OCUPACIONAL»,
  // «PRE OCUPACIONAL» o «pre.ingreso» exactamente igual que «PREOCUPACIONAL» / «pre ingreso».
  const n = normalizarTexto(raw)
    .replace(/\./g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const sinEspacios = n.replace(/\s/g, '');
  if (
    n.includes('preoc') ||
    n.includes('preocup') ||
    n.includes('pre ocup') ||
    n.includes('pre ingreso') ||
    n.includes('preingreso') ||
    sinEspacios.includes('preocupacional') ||
    sinEspacios.includes('preocup')
  )
    return 'PREOC';
  if (n.includes('anual') || n.includes('period')) return 'ANUAL';
  if (n.includes('retiro') || n.includes('egreso') || n.includes('salida')) return 'RETIRO';
  if (n.includes('visita') || n.includes('reintegro') || n.includes('seguimiento')) return 'VISITA';
  return null;
}

type LineaNoVacia = { linea: string; index: number };

/**
 * Si no hay encabezado «Tipo EMO» reconocido pero sí columna Perfil, detecta por datos
 * (celdas con PREOC, Anual…) — p. ej. encabezado solo «Tipo».
 */
function detectarColumnaTipoEmoLiteralPorFilas(
  lineasNoVacias: LineaNoVacia[],
  filaInicioDatos: number,
  delimitador: string,
  numCols: number,
  colIndicesOrden: number[] | null
): number {
  if (numCols <= 0) return -1;
  let bestJ = -1;
  let bestHits = 0;
  for (let j = 0; j < numCols; j++) {
    let hits = 0;
    let total = 0;
    for (let r = filaInicioDatos; r < lineasNoVacias.length && total < 20; r++) {
      let celdas = celdasFilaDatosCandidatasOcr(lineasNoVacias[r].linea, delimitador, numCols).map((c) =>
        c.trim()
      );
      if (colIndicesOrden && colIndicesOrden.length > 0) {
        celdas = colIndicesOrden.map((ix) => celdas[ix] ?? '');
      }
      if (pareceFilaDisclaimerImport(celdas)) continue;
      if (celdas.every((c) => !c.trim())) continue;
      celdas = padCeldasHasta(celdas, numCols);
      const v = celdas[j] ?? '';
      if (!v.trim()) continue;
      total++;
      if (parsearTipoEmoDesdeTexto(v)) hits++;
    }
    if (total >= 2 && hits >= Math.max(2, Math.ceil(total * 0.45)) && hits > bestHits) {
      bestHits = hits;
      bestJ = j;
    }
  }
  if (bestJ >= 0 && bestHits > 0) return bestJ;
  return -1;
}

/**
 * Si la primera línea ya es TSV con varias columnas, usar tab aunque haya comas en celdas (p. ej. «Ruiz, Ana»),
 * para no elegir ',' y partir mal encabezados Hochschild (N°/Perfil/DNI/…).
 */
function delimitadorPreferidoSiPrimeraLineaEsTsv(
  lineasNoVacias: { linea: string }[],
  detectado: string
): string {
  const first = lineasNoVacias[0]?.linea ?? '';
  if (!first.includes('\t')) return detectado;
  const n = splitImportLine(first, '\t').length;
  if (n < 4) return detectado;
  const tabLines = lineasNoVacias.filter((x) => x.linea.includes('\t'));
  if (tabLines.length < 2) return '\t';
  const counts = tabLines.map((x) => splitImportLine(x.linea, '\t').length);
  const same = counts.every((c) => c === n);
  return same ? '\t' : detectado;
}

function detectarDelimitador(lineas: string[]): string {
  const candidatos = [',', ';', '\t'] as const;
  const sample = lineas.slice(0, 12).filter((l) => l.trim().length > 0);
  if (sample.length === 0) return ',';

  const tabLines = sample.filter((l) => l.includes('\t'));
  if (tabLines.length >= 2) {
    const counts = tabLines.map((l) => splitImportLine(l, '\t').length);
    const sorted = [...counts].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const matchesMedian = counts.filter((n) => n === median).length;
    if (median >= 4 && matchesMedian >= Math.ceil(counts.length * 0.75)) {
      return '\t';
    }
  }

  // Elegimos el delimitador que produce un número de columnas más CONSISTENTE entre líneas.
  // Esto evita confundir ';' dentro de celdas (p. ej. lista de exámenes "A; B; C") como separador de columnas.
  let mejor: typeof candidatos[number] = ',';
  let mejorScore = -Infinity;

  for (const sep of candidatos) {
    const counts = sample
      .filter((l) => l.includes(sep))
      .map((l) => splitImportLine(l, sep).length)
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
  flags: {
    hasDni: boolean;
    hasNombre: boolean;
    hasCargo: boolean;
    hasArea: boolean;
    hasExamen: boolean;
    hasPrecio: boolean;
    hasPerfil: boolean;
    hasEmoTipo: boolean;
    /** Columna «Tipo EMO» con texto PREOC/Anual por fila. */
    hasEmoTipoLiteral: boolean;
  };
} {
  const mapa: Partial<Record<ColumnaTipo, number>> = {};
  const columnasExamen: number[] = [];
  const columnasPrecio: number[] = [];
  const flags = {
    hasDni: false,
    hasNombre: false,
    hasCargo: false,
    hasArea: false,
    hasExamen: false,
    hasPrecio: false,
    hasPerfil: false,
    hasEmoTipo: false,
    hasEmoTipoLiteral: false,
  };
  let puntuacion = 0;
  celdas.forEach((celda, idx) => {
    const n = normalizarTexto(celda);
    /** Varias etiquetas en la misma celda (OCR en una sola línea): no usar else-if. */
    if (encabezadoEsColumnaPerfilEmo(n)) {
      flags.hasPerfil = true;
      puntuacion += 2;
    }
    if (celdaCoincideConKeywords(n, KEYWORDS_NOMBRE)) {
      if (mapa.nombre_completo === undefined) mapa.nombre_completo = idx;
      flags.hasNombre = true;
      puntuacion += 3;
    }
    if (celdaCoincideConKeywords(n, KEYWORDS_DNI)) {
      if (mapa.dni === undefined) mapa.dni = idx;
      flags.hasDni = true;
      puntuacion += 3;
    }
    if (celdaCoincideConKeywords(n, KEYWORDS_CARGO)) {
      if (mapa.cargo === undefined) mapa.cargo = idx;
      flags.hasCargo = true;
      puntuacion += 1;
    }
    if (celdaCoincideConKeywords(n, KEYWORDS_AREA)) {
      if (mapa.area === undefined) mapa.area = idx;
      flags.hasArea = true;
      puntuacion += 1;
    }
    if (celdaCoincideConKeywords(n, KEYWORDS_EXAMEN)) {
      columnasExamen.push(idx);
      flags.hasExamen = true;
      puntuacion += 1;
    }
    if (celdaCoincideConKeywords(n, KEYWORDS_PRECIO)) {
      columnasPrecio.push(idx);
      flags.hasPrecio = true;
      puntuacion += 1;
    }
    if (
      celdaCoincideConKeywords(n, KEYWORDS_EMO_PREOC) ||
      celdaCoincideConKeywords(n, KEYWORDS_EMO_ANUAL) ||
      celdaCoincideConKeywords(n, KEYWORDS_EMO_RETIRO) ||
      celdaCoincideConKeywords(n, KEYWORDS_EMO_VISITA)
    ) {
      flags.hasEmoTipo = true;
      puntuacion += 2;
    }
    if (celdaCoincideConKeywords(n, KEYWORDS_EMO_TIPO_LITERAL)) {
      flags.hasEmoTipoLiteral = true;
      puntuacion += 2;
    }
  });
  return { puntuacion, mapa, columnasExamen, columnasPrecio, flags };
}

/** Fila tipo aviso legal (banner amarillo) que no es cabecera ni datos de tabla. */
function pareceFilaDisclaimerImport(celdas: string[]): boolean {
  const nonEmpty = celdas.map((c) => c.trim()).filter((c) => c.length > 0);
  const texto = celdas.join(' ');
  const n = normalizarTexto(texto);

  // Texto típico de plantillas EMO (mascarillas, vacunas, normas).
  if (
    /cumplimiento\s+(a\s+)?las\s+normas|normas\s+emitidas|mascarilla|vacunacion|vacunación|uso\s+obligatorio|protocolo\s+sanitario/i.test(
      texto
    )
  ) {
    return true;
  }
  if (/^p\.?d\.?\s*:/i.test((celdas[0] ?? '').trim()) && texto.length > 80) {
    return true;
  }

  // Párrafo largo en pocas columnas distintas.
  if (texto.length >= 120) {
    const colsConTexto = nonEmpty.length;
    if (colsConTexto <= 3) return true;
    // Excel: celdas combinadas hacen que cada columna tenga el MISMO texto largo al leer.
    const longs = nonEmpty.filter((c) => c.length > 80);
    if (longs.length >= 3) {
      const pref = longs[0].slice(0, 100);
      const mismas = longs.filter((c) => c.slice(0, 100) === pref).length;
      if (mismas >= 3) return true;
    }
  }

  return false;
}

/** Segunda fila típica de plantilla EMO: solo PREOC/ANUAL/RETIRO/VISITA bajo “marcar con X”. */
function filaPareceSubcabeceraEmo(celdas: string[]): boolean {
  const tieneNombre = celdas.some((c) => celdaCoincideConKeywords(normalizarTexto(c), KEYWORDS_NOMBRE));
  if (tieneNombre) return false;
  let emoHits = 0;
  for (const c of celdas) {
    const t = normalizarTexto(c);
    if (celdaCoincideConKeywords(t, KEYWORDS_EMO_PREOC)) emoHits++;
    if (celdaCoincideConKeywords(t, KEYWORDS_EMO_ANUAL)) emoHits++;
    if (celdaCoincideConKeywords(t, KEYWORDS_EMO_RETIRO)) emoHits++;
    if (celdaCoincideConKeywords(t, KEYWORDS_EMO_VISITA)) emoHits++;
  }
  return emoHits >= 2;
}

/** Une fila de grupos (MARCAR CON X…) con fila de subcolumnas PREOC/ANUAL/… */
function fusionarEncabezadoDosFilas(celdasA: string[], celdasB: string[]): string[] {
  const maxC = Math.max(celdasA.length, celdasB.length);
  const merged: string[] = [];
  for (let j = 0; j < maxC; j++) {
    const ca = (celdasA[j] ?? '').trim();
    const cb = (celdasB[j] ?? '').trim();
    const clsB = cb ? clasificarEncabezadoCelda(cb) : null;
    if (cb && clsB && (clsB.startsWith('emo_') || clsB === 'evaluaciones_adicionales')) {
      merged.push(cb);
    } else if (ca && cb && clsB?.startsWith('emo_')) {
      merged.push(cb);
    } else {
      merged.push(cb || ca);
    }
  }
  return merged;
}

/** Clasifica una sola celda de encabezado según palabras clave (orden: más específico primero). */
function clasificarEncabezadoCelda(celda: string): CampoMapeo | null {
  const raw = (celda || '').trim();
  const n = normalizarTexto(celda);
  if (!n) return null;
  // Correlativo (Nº, №, #…). Incluye fusiones raras tipo «Nº PERFIL» en una celda: ahí van 1,2,3… no «prueba 1».
  if (
    /^n[°º]?\s*$/i.test(raw) ||
    /^n[°º]?\s*perfil\b/i.test(raw) ||
    /^№\s*$/u.test(raw) ||
    celdaCoincideConKeywords(n, KEYWORDS_COL_NUM)
  ) {
    return 'ignorar';
  }
  // Perfil EMO antes que «nombre»: encabezados tipo «Nombre del perfil» / «Perfil según…» no son la columna del paciente.
  if (encabezadoEsColumnaPerfilEmo(n)) return 'perfil';
  // Nombre del paciente antes que DNI (evita coincidencias raras con «documento» en encabezados largos).
  if (celdaCoincideConKeywords(n, KEYWORDS_NOMBRE)) return 'nombre_completo';
  if (celdaCoincideConKeywords(n, KEYWORDS_DNI)) return 'dni';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_PREOC)) return 'emo_preoc';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_ANUAL)) return 'emo_anual';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_RETIRO)) return 'emo_retiro';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_VISITA)) return 'emo_visita';
  if (celdaCoincideConKeywords(n, KEYWORDS_EMO_TIPO_LITERAL)) return 'emo_tipo_literal';
  if (celdaCoincideConKeywords(n, KEYWORDS_ADICIONALES)) return 'evaluaciones_adicionales';
  // Tolerar typos comunes en «adicional» (p. ej. «adicioonal», «adicionaal», «adicionale»).
  // Patrón: adici + una o más vocales + n + letras opcionales; también variantes plurales/errores en la raíz.
  if (
    /^adici[oó]+n[a-z]*$/i.test(n.replace(/\s+/g, '')) ||
    /^adicion[a-z]{0,4}[e]?s?$/i.test(n.replace(/\s+/g, '')) ||
    /^evaluacion(es)?\s+adici[oó]+n[a-z]*/i.test(n)
  ) {
    return 'evaluaciones_adicionales';
  }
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
export function pareceDni(valor: string): boolean {
  const limpio = (valor || '').replace(/\s/g, '').replace(/-/g, '');
  return /^\d{7,9}$/.test(limpio);
}

/** Normaliza el texto del perfil EMO para comparar y enviar al API (espacios, NBSP). */
export function normalizarNombrePerfilEmoImport(s: string): string {
  return (s || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function esPosibleNumeroFilaCorrelativo(s: string): boolean {
  const t = normalizarNombrePerfilEmoImport(s);
  return t.length > 0 && /^[0-9]{1,4}$/.test(t);
}

/**
 * Lee el nombre del perfil en la columna mapeada; si está vacío, es el Nº de fila o hay desalineación,
 * busca en las celdas siguientes de la misma fila (misma lógica para todas las filas).
 */
function resolverTextoPerfilEmoDesdeFila(celdas: string[], perfilCol: number): string {
  const raw0 = normalizarNombrePerfilEmoImport(celdas[perfilCol] ?? '');
  if (raw0 && !esPosibleNumeroFilaCorrelativo(raw0)) {
    return raw0;
  }
  for (let d = 0; d <= 12; d++) {
    const t = normalizarNombrePerfilEmoImport(celdas[perfilCol + d] ?? '');
    if (!t) continue;
    if (esPosibleNumeroFilaCorrelativo(t)) continue;
    if (pareceDni(t)) continue;
    if (pareceNombreCompleto(t) && !/\d/.test(t)) continue;
    if (/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(t)) return t;
  }
  return esPosibleNumeroFilaCorrelativo(raw0) ? '' : raw0;
}

/**
 * PDF/TSV a veces separa «prueba 1» en dos columnas o pega el «1» al DNI (más de 8 dígitos en la celda DNI).
 * Solo aplica en modo EMO cuando el perfil ya tiene letras (nombre de perfil plausible).
 * Usa las columnas **mapeadas** de Perfil y DNI: el orden en el archivo puede ser cualquiera (DNI–Perfil–Nombre, etc.).
 *
 * - Si la celda en la columna DNI mapeada tiene **más de 8** dígitos: el **primer** dígito se añade al perfil;
 *   el resto es el DNI (p. ej. 1 + 93108353).
 * - Si hay una columna **entre** Perfil y DNI con entero corto (1–4 dígitos), se concatena al perfil (caso «1» aparte).
 * - Si Perfil y DNI son adyacentes y el corto está justo a la derecha del perfil, misma lógica (retrocompatibilidad).
 */
function corregirPerfilEmoColumnaSiguientePdf(
  perfilNombre: string,
  celdas: string[],
  perfilCol: number,
  dniCol: number | undefined
): { perfilNombre: string; dniDigitosOverride: string | null } {
  const base = normalizarNombrePerfilEmoImport(perfilNombre);
  if (perfilCol < 0 || !base) {
    return { perfilNombre: base, dniDigitosOverride: null };
  }
  if (!/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(base)) {
    return { perfilNombre: base, dniDigitosOverride: null };
  }

  let perfil = base;
  const dniMapped = dniCol !== undefined && dniCol >= 0 ? dniCol : -1;

  const appendCortoSiAplica = (val: string): boolean => {
    const nextVal = normalizarNombrePerfilEmoImport(val);
    if (!nextVal || !/^[0-9]{1,4}$/.test(nextVal)) return false;
    const yaTerminaAsi = new RegExp(`(?:^|\\s)${nextVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(perfil);
    if (yaTerminaAsi) return false;
    perfil = normalizarNombrePerfilEmoImport(`${perfil} ${nextVal}`);
    return true;
  };

  // 1) Celda DNI mapeada (cualquier posición respecto al perfil): >8 dígitos → repartir 1 + DNI.
  if (dniMapped >= 0 && dniMapped < celdas.length) {
    const raw = String(celdas[dniMapped] ?? '');
    const digits = raw.replace(/\D/g, '');
    if (digits.length > 8) {
      const rest = digits.slice(1);
      const dniOk = extraerDni(rest);
      if (dniOk) {
        return {
          perfilNombre: normalizarNombrePerfilEmoImport(`${perfil} ${digits[0]}`),
          dniDigitosOverride: dniOk,
        };
      }
    }
  }

  // 2) Columnas estrictamente entre índice de Perfil e índice de DNI: «1» suelto entre ambas.
  if (dniMapped >= 0 && dniMapped !== perfilCol) {
    const lo = Math.min(perfilCol, dniMapped);
    const hi = Math.max(perfilCol, dniMapped);
    for (let j = lo + 1; j < hi; j++) {
      if (appendCortoSiAplica(celdas[j] ?? '')) {
        return { perfilNombre: perfil, dniDigitosOverride: null };
      }
    }
  }

  // 3) Inmediatamente a la derecha del perfil (si no era ya la celda DNI analizada arriba como entero corto).
  const nextIdx = perfilCol + 1;
  if (nextIdx < celdas.length && nextIdx !== dniMapped) {
    if (appendCortoSiAplica(celdas[nextIdx] ?? '')) {
      return { perfilNombre: perfil, dniDigitosOverride: null };
    }
  }

  return { perfilNombre: perfil, dniDigitosOverride: null };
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
  const nonEmpty = samples.filter((s) => (s || '').trim().length > 0);

  let dniHits = 0;
  let nombreHits = 0;
  let precioHits = 0;
  for (const s of nonEmpty) {
    if (pareceDni(s)) dniHits++;
    if (pareceNombreCompleto(s)) nombreHits++;
    if (parsePrecio(s) != null) precioHits++;
  }
  let emoTipoHits = 0;
  for (const s of nonEmpty) {
    if (parsearTipoEmoDesdeTexto(s)) emoTipoHits++;
  }
  const emoRatio = nonEmpty.length > 0 ? emoTipoHits / nonEmpty.length : 0;
  const ratio = (hits: number) => (nonEmpty.length > 0 ? hits / nonEmpty.length : 0);
  const headerNorm = normalizarTexto(header);
  const muestrasPidenTipoEmoLiteral =
    emoTipoHits > 0 &&
    (nonEmpty.length === 1 ? emoRatio === 1 : emoRatio >= 0.45) &&
    (headerNorm === 'tipo' ||
      headerNorm === '' ||
      celdaCoincideConKeywords(headerNorm, KEYWORDS_EMO_TIPO_LITERAL));

  // Cabeceras «Tipo de examen [médico]» con valores tipo PREOC/RETIRO/... en la columna
  // deben mapearse a emo_tipo_literal aunque el header por sí solo caiga en 'examen'.
  const headerParacePrimosdelExamen =
    headerNorm.includes('tipo de examen') ||
    headerNorm.includes('tipo examen') ||
    headerNorm.includes('tipo de emo') ||
    headerNorm.includes('tipo emo') ||
    headerNorm.includes('tipo evaluacion') ||
    headerNorm.includes('tipo de evaluacion');
  const muestrasFuertementeEmoLiteral =
    emoTipoHits > 0 &&
    nonEmpty.length >= 1 &&
    (nonEmpty.length === 1 ? emoRatio === 1 : emoRatio >= 0.6);
  if (headerParacePrimosdelExamen && muestrasFuertementeEmoLiteral) {
    return 'emo_tipo_literal';
  }

  // Encabezado claro distinto de "ignorar" (N°, etc.)
  if (fromHeader && fromHeader !== 'ignorar') {
    return fromHeader;
  }

  // Encabezado vacío o solo "ignorar": confiar en las muestras (desalineación o celda fusionada vacía).
  if (nonEmpty.length === 0) {
    return fromHeader === 'ignorar' ? 'ignorar' : (fromHeader ?? 'ignorar');
  }

  if (fromHeader === 'ignorar') {
    if (muestrasPidenTipoEmoLiteral) return 'emo_tipo_literal';
    if (ratio(nombreHits) >= 0.5) return 'nombre_completo';
    if (ratio(dniHits) >= 0.5) return 'dni';
    return 'ignorar';
  }

  // fromHeader === null
  if (muestrasPidenTipoEmoLiteral) return 'emo_tipo_literal';
  if (ratio(dniHits) >= 0.5) return 'dni';
  if (ratio(nombreHits) >= 0.5) return 'nombre_completo';
  if (ratio(precioHits) >= 0.6) return 'precio';
  return 'ignorar';
}

/** Si ninguna columna quedó como nombre, elige la que más parece lista de nombres (pocas filas, umbral suave). */
function reforzarSugerenciaNombreCompleto(
  encabezados: string[],
  sugerencias: CampoMapeo[],
  muestras: string[][]
): void {
  if (sugerencias.some((s) => s === 'nombre_completo')) return;
  const numCols = encabezados.length;
  let bestJ = -1;
  let bestScore = -1;
  for (let j = 0; j < numCols; j++) {
    const samples = muestras.map((row) => row[j] ?? '');
    const nonEmpty = samples.filter((s) => (s || '').trim().length > 0);
    if (nonEmpty.length === 0) continue;
    const hits = nonEmpty.filter((s) => pareceNombreCompleto(s)).length;
    const r = hits / nonEmpty.length;
    const score = hits * 10 + r;
    if (score > bestScore) {
      bestScore = score;
      bestJ = j;
    }
  }
  if (bestJ >= 0 && bestScore > 0) {
    const samples = muestras.map((row) => row[bestJ] ?? '');
    const nonEmpty = samples.filter((s) => (s || '').trim().length > 0);
    const hits = nonEmpty.filter((s) => pareceNombreCompleto(s)).length;
    if (nonEmpty.length >= 1 && hits >= Math.min(2, nonEmpty.length)) {
      sugerencias[bestJ] = 'nombre_completo';
    }
  }
}

/** Campos que en importación solo pueden aportar una columna (el parser ya toma la primera). */
const CAMPOS_MAPEO_UNA_COLUMNA: ReadonlySet<CampoMapeo> = new Set([
  'dni',
  'nombre_completo',
  'cargo',
  'area',
  'perfil',
  'emo_preoc',
  'emo_anual',
  'emo_retiro',
  'emo_visita',
  'emo_tipo_literal',
  'evaluaciones_adicionales',
]);

/**
 * Evita sugerir el mismo campo único en varias columnas (p. ej. Excel repite «Puesto de trabajo»
 * en celdas vecinas tras quitar combinaciones): solo la primera columna queda sugerida; el resto pasa a Ignorar.
 */
function deduplicarSugerenciasCamposUnicos(sugerencias: CampoMapeo[]): void {
  const visto = new Set<CampoMapeo>();
  for (let j = 0; j < sugerencias.length; j++) {
    const s = sugerencias[j];
    if (s === 'ignorar' || !CAMPOS_MAPEO_UNA_COLUMNA.has(s)) continue;
    if (visto.has(s)) sugerencias[j] = 'ignorar';
    else visto.add(s);
  }
}

/**
 * Primera línea del TSV generado desde PDF Hochschild (N°, Puesto de trabajo, Perfil, DNI, Nombres, PREOC…).
 * Si el buscador heurístico elige otra fila del PDF, los valores quedan desalineados; priorizamos siempre esta línea.
 */
function lineaPareceEncabezadoHochschildSintetico(linea: string): boolean {
  const c = splitImportLine(linea, '\t').map((x) => x.trim());
  if (c.length < 9) return false;
  if (!celdaCoincideConKeywords(normalizarTexto(c[0] ?? ''), KEYWORDS_COL_NUM)) return false;
  if (!celdaCoincideConKeywords(normalizarTexto(c[1] ?? ''), KEYWORDS_CARGO)) return false;
  if (!encabezadoEsColumnaPerfilEmo(normalizarTexto(c[2] ?? ''))) return false;
  if (!celdaCoincideConKeywords(normalizarTexto(c[3] ?? ''), KEYWORDS_DNI)) return false;
  if (!celdaCoincideConKeywords(normalizarTexto(c[4] ?? ''), KEYWORDS_NOMBRE)) return false;
  return (
    celdaCoincideConKeywords(normalizarTexto(c[5] ?? ''), KEYWORDS_EMO_PREOC) ||
    celdaCoincideConKeywords(normalizarTexto(c[6] ?? ''), KEYWORDS_EMO_ANUAL) ||
    celdaCoincideConKeywords(normalizarTexto(c[7] ?? ''), KEYWORDS_EMO_RETIRO) ||
    celdaCoincideConKeywords(normalizarTexto(c[8] ?? ''), KEYWORDS_EMO_VISITA)
  );
}

/** Celda combinada en Excel: solo la primera columna trae título; las vecinas van vacías pero repiten el mismo valor. */
function encabezadosPermitenColapsoAdyacente(hpRaw: string, hjRaw: string): boolean {
  const hj = (hjRaw ?? '').trim();
  if (!hj) return true;
  const hp = (hpRaw ?? '').trim();
  if (!hp) return false;
  return normalizarTexto(hp) === normalizarTexto(hj);
}

/** True si en todas las filas de datos (muestra) las celdas prevIdx y j coinciden (trim). */
function valoresIgualesEnFilasDatos(
  lineasNoVacias: { linea: string }[],
  filaInicioDatos: number,
  delimitador: string,
  prevIdx: number,
  j: number,
  numColsEncabezado: number,
  maxFilasARevisar = 2000
): boolean {
  let usadas = 0;
  for (let r = filaInicioDatos; r < lineasNoVacias.length && usadas < maxFilasARevisar; r++) {
    const celdas = celdasFilaDatosCandidatasOcr(lineasNoVacias[r].linea, delimitador, numColsEncabezado).map((c) =>
      c.trim()
    );
    if (pareceFilaDisclaimerImport(celdas)) continue;
    if (celdas.every((c) => !c.trim())) continue;
    const a = (celdas[prevIdx] ?? '').trim();
    const b = (celdas[j] ?? '').trim();
    if (a !== b) return false;
    usadas++;
  }
  return true;
}

/**
 * Quita columnas adyacentes redundantes (mismo texto de cabecera o continuación de combinación + mismos valores en datos).
 * Así desaparecen 2–3 «Puesto de trabajo» idénticos que Excel exporta como columnas separadas.
 */
function indicesColumnasTrasColapsarRedundantes(
  encabezados: string[],
  lineasNoVacias: { linea: string }[],
  filaInicioDatos: number,
  delimitador: string
): number[] {
  const n = encabezados.length;
  if (n <= 1) return encabezados.map((_, i) => i);
  const mantenidos: number[] = [0];
  for (let j = 1; j < n; j++) {
    const prev = mantenidos[mantenidos.length - 1];
    const hp = encabezados[prev] ?? '';
    const hj = encabezados[j] ?? '';
    if (!encabezadosPermitenColapsoAdyacente(hp, hj)) {
      mantenidos.push(j);
      continue;
    }
    if (!valoresIgualesEnFilasDatos(lineasNoVacias, filaInicioDatos, delimitador, prev, j, n)) {
      mantenidos.push(j);
      continue;
    }
  }
  return mantenidos;
}

function aplicarColapsoIndices(encabezados: string[], muestras: string[][], indicesMantenidos: number[]) {
  const enc = indicesMantenidos.map((i) => encabezados[i] ?? '');
  const mue = muestras.map((row) => indicesMantenidos.map((i) => row[i] ?? ''));
  return { encabezados: enc, muestras: mue };
}

/**
 * Igual que al importar: sin DNI ni nombre reconocible en la fila no hay paciente que mostrar.
 * Filtra filas vacías de Excel (solo N° 11, 12…), pies de página (67.3…) y avisos sueltos.
 */
function filaImportacionSinDatosUtiles(celdas: string[]): boolean {
  let tieneDni = false;
  let tieneNombre = false;
  for (const c of celdas) {
    const t = (c || '').trim();
    if (!t) continue;
    if (pareceDni(t) || extraerDni(t).length >= 7) tieneDni = true;
    if (pareceNombreCompleto(t)) tieneNombre = true;
  }
  return !tieneDni && !tieneNombre;
}

/** Lee filas de datos bajo el encabezado detectado (misma lógica que `muestras` en vista previa). */
function extraerFilasDatosTablaImportacion(
  lineasNoVacias: LineaNoVacia[],
  params: {
    delimitador: string;
    filaEncabezadoIndex: number;
    fusionarEncabezadoConSiguiente: boolean;
    numColsOrig: number;
    colIndicesOrden: number[] | null;
    maxFilas?: number;
  }
): string[][] {
  const {
    delimitador,
    filaEncabezadoIndex,
    fusionarEncabezadoConSiguiente,
    numColsOrig,
    colIndicesOrden,
    maxFilas,
  } = params;
  const filaInicioDatos = filaEncabezadoIndex + (fusionarEncabezadoConSiguiente ? 2 : 1);
  const filas: string[][] = [];
  for (let r = filaInicioDatos; r < lineasNoVacias.length; r++) {
    if (maxFilas != null && filas.length >= maxFilas) break;
    const lineaR = lineasNoVacias[r].linea;
    const celdasRaw = splitImportLine(lineaR, delimitador).map((c) => c.trim());
    if (pareceFilaDisclaimerImport(celdasRaw)) continue;
    const celdas = celdasFilaDatosCandidatasOcr(lineaR, delimitador, numColsOrig).map((c) => c.trim());
    if (filaImportacionSinDatosUtiles(celdas)) continue;
    const fila: string[] = [];
    for (let j = 0; j < numColsOrig; j++) fila.push(celdas[j] ?? '');
    filas.push(fila);
  }
  let result = filas;
  if (colIndicesOrden && colIndicesOrden.length < numColsOrig) {
    result = filas.map((row) => colIndicesOrden.map((i) => row[i] ?? ''));
  }
  return result.filter((row) => !filaImportacionSinDatosUtiles(row));
}

/**
 * Todas las filas de datos de la tabla importada (sin el límite de 5 de `muestras`).
 * Usar en «Revisar importación» para paginar la vista previa.
 */
export function obtenerFilasVistaPreviaImportacion(
  contenido: string,
  vista: Extract<VistaPreviaImportacion, { ok: true }>,
  opciones?: { contenidoPdfYaNormalizado?: boolean }
): string[][] {
  const raw = (contenido || '').replace(/^\uFEFF/, '').trim();
  const contenidoNorm = opciones?.contenidoPdfYaNormalizado
    ? raw
    : normalizePdfTextoEmbebidoParaImportacion(raw);
  const lineas = contenidoNorm
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => normalizarLineaTextoImportacion(l));
  const lineasNoVacias = lineas
    .map((l, i) => ({ linea: l, index: i }))
    .filter(({ linea }) => linea.length > 0);
  const numColsOrig = vista.colIndicesOrden?.length
    ? Math.max(...vista.colIndicesOrden, vista.encabezados.length - 1) + 1
    : vista.encabezados.length;
  return extraerFilasDatosTablaImportacion(lineasNoVacias, {
    delimitador: vista.delimitador,
    filaEncabezadoIndex: vista.filaEncabezadoEnLineasNoVacias,
    fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente === true,
    numColsOrig,
    colIndicesOrden: vista.colIndicesOrden,
  });
}

function remapearIndiceTrasColapso(orig: number, indicesMantenidos: number[]): number {
  return indicesMantenidos.indexOf(orig);
}

function remapearMejorMapaTrasColapso(
  mapa: Partial<Record<ColumnaTipo, number>>,
  indicesMantenidos: number[]
): Partial<Record<ColumnaTipo, number>> {
  const out: Partial<Record<ColumnaTipo, number>> = {};
  for (const k of ['dni', 'nombre_completo', 'cargo', 'area'] as const) {
    if (mapa[k] === undefined) continue;
    const ni = remapearIndiceTrasColapso(mapa[k]!, indicesMantenidos);
    if (ni >= 0) out[k] = ni;
  }
  return out;
}

function remapearListaColumnasTrasColapso(arr: number[], indicesMantenidos: number[]): number[] {
  const out: number[] = [];
  for (const o of arr) {
    const ni = remapearIndiceTrasColapso(o, indicesMantenidos);
    if (ni >= 0) out.push(ni);
  }
  return out;
}

function aplicarMapeoUsuario(mapeo: Record<number, CampoMapeo>, numCols: number) {
  const mejorMapa: Partial<Record<ColumnaTipo, number>> = {};
  const mejorColumnasExamen: number[] = [];
  const mejorColumnasPrecio: number[] = [];
  const emoCols: Partial<Record<'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA', number>> = {};
  let perfilNombreCol = -1;
  let emoTipoLiteralCol = -1;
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
      case 'emo_tipo_literal':
        if (emoTipoLiteralCol < 0) emoTipoLiteralCol = i;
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

  /** Con columna «Perfil» aunque el archivo no traiga PREOC/Anual/… (p. ej. PDF Hochschild solo con N°/Perfil/DNI/Nombre). */
  const modoEmo = perfilNombreCol >= 0;

  return {
    mejorMapa,
    mejorColumnasExamen,
    mejorColumnasPrecio,
    mejorFlags,
    perfilNombreCol,
    emoTipoLiteralCol,
    emoCols,
    adicionalesCol,
    modoEmo,
  };
}

/** Devuelve mensaje de error o null si el mapeo es mínimamente válido para importar. */
export function validarMapeoParaImportacion(mapeo: Record<number, CampoMapeo>, numCols: number): string | null {
  const fields = new Set<CampoMapeo>();
  for (let i = 0; i < numCols; i++) {
    fields.add(mapeo[i] ?? 'ignorar');
  }
  if (!fields.has('nombre_completo')) {
    return 'Use el botón de la derecha y asigne una columna a «Nombre completo» (la que en el Excel sea «Nombres y apellidos» u otro título de nombres).';
  }
  const tieneDni = fields.has('dni');
  const tieneCargo = fields.has('cargo');
  const tieneArea = fields.has('area');
  const tienePerfilEmo =
    fields.has('perfil') &&
    (fields.has('emo_preoc') ||
      fields.has('emo_anual') ||
      fields.has('emo_retiro') ||
      fields.has('emo_visita') ||
      fields.has('emo_tipo_literal'));
  const tieneSoloColumnaPerfil = fields.has('perfil');
  if (!tieneDni && !tieneCargo && !tieneArea && !tienePerfilEmo && !tieneSoloColumnaPerfil) {
    return 'Indique al menos DNI, Cargo, Área, o columna Perfil EMO (y si puede, columnas PREOC/Anual/Retiro/Visita o tipo en texto).';
  }
  return null;
}

/**
 * Vista previa: encabezados detectados, muestras y sugerencia de mapeo por columna (encabezado + datos de ejemplo).
 */
export function crearVistaPreviaImportacion(
  contenido: string,
  opciones?: CrearVistaPreviaImportacionOpciones
): VistaPreviaImportacion {
  const raw = (contenido || '').replace(/^\uFEFF/, '').trim();
  const contenidoNorm = opciones?.contenidoPdfYaNormalizado
    ? raw
    : normalizePdfTextoEmbebidoParaImportacion(raw);
  const lineas = contenidoNorm
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => normalizarLineaTextoImportacion(l));

  const lineasNoVacias = lineas
    .map((l, i) => ({ linea: l, index: i }))
    .filter(({ linea }) => linea.length > 0);

  if (lineasNoVacias.length === 0) {
    return { ok: false, mensaje: 'El archivo está vacío o no tiene líneas con contenido.' };
  }

  const MAX_FILAS_BUSCAR_ENCABEZADO = 40;

  function buscarEncabezadoVistaPrevia(delimitador: string) {
    let mejorPuntuacion = 0;
    let mejorFlags = {
      hasDni: false,
      hasNombre: false,
      hasCargo: false,
      hasArea: false,
      hasPerfil: false,
      hasEmoTipo: false,
      hasEmoTipoLiteral: false,
    };
    let filaEncabezadoIndex = 0;
    let mejorEmoSubcabeceraSiguiente = false;

    for (let i = 0; i < Math.min(lineasNoVacias.length, MAX_FILAS_BUSCAR_ENCABEZADO); i++) {
      const { linea } = lineasNoVacias[i];
      const celdasRaw = splitImportLine(linea, delimitador).map((c) => c.trim());
      if (pareceFilaDisclaimerImport(celdasRaw)) continue;
      const celdas = celdasEncabezadoCandidatasOcr(linea, delimitador);

      let emoSubcabeceraOk = false;
      if (i + 1 < lineasNoVacias.length) {
        const nextRaw = splitImportLine(lineasNoVacias[i + 1].linea, delimitador).map((c) => c.trim());
        const nextExp = celdasEncabezadoCandidatasOcr(lineasNoVacias[i + 1].linea, delimitador);
        emoSubcabeceraOk =
          filaPareceSubcabeceraEmo(nextRaw) ||
          (nextExp.length > nextRaw.length && filaPareceSubcabeceraEmo(nextExp));
      }

      const { puntuacion, flags } = puntuarFilaComoEncabezado(celdas);
      const pareceEncabezado =
        flags.hasNombre &&
        (flags.hasDni ||
          flags.hasCargo ||
          flags.hasArea ||
          (flags.hasPerfil && flags.hasEmoTipo) ||
          (flags.hasPerfil && flags.hasEmoTipoLiteral) ||
          (flags.hasPerfil && flags.hasDni && emoSubcabeceraOk));
      if (!pareceEncabezado || puntuacion < 5) continue;

      const gana =
        puntuacion > mejorPuntuacion ||
        (puntuacion === mejorPuntuacion && i > filaEncabezadoIndex);
      if (gana) {
        mejorPuntuacion = puntuacion;
        mejorFlags = flags;
        filaEncabezadoIndex = i;
        mejorEmoSubcabeceraSiguiente = emoSubcabeceraOk;
      }
    }

    const encabezadoTablaValido =
      mejorFlags.hasNombre &&
      (mejorFlags.hasDni ||
        mejorFlags.hasCargo ||
        mejorFlags.hasArea ||
        (mejorFlags.hasPerfil && mejorFlags.hasEmoTipo) ||
        (mejorFlags.hasPerfil && mejorFlags.hasEmoTipoLiteral) ||
        (mejorFlags.hasPerfil && mejorFlags.hasDni && mejorEmoSubcabeceraSiguiente));

    if (mejorPuntuacion < 5 || !encabezadoTablaValido) return null;
    return {
      mejorPuntuacion,
      mejorFlags,
      filaEncabezadoIndex,
      mejorEmoSubcabeceraSiguiente,
    };
  }

  let delimitador = delimitadorPreferidoSiPrimeraLineaEsTsv(
    lineasNoVacias,
    detectarDelimitador(lineasNoVacias.map((x) => x.linea))
  );
  let hallado = buscarEncabezadoVistaPrevia(delimitador);
  if (!hallado && delimitador !== '\t') {
    hallado = buscarEncabezadoVistaPrevia('\t');
    if (hallado) delimitador = '\t';
  }
  if (lineasNoVacias.length > 0 && lineaPareceEncabezadoHochschildSintetico(lineasNoVacias[0].linea)) {
    delimitador = '\t';
    const c0 = splitImportLine(lineasNoVacias[0].linea, '\t').map((x) => x.trim());
    const { flags: f0 } = puntuarFilaComoEncabezado(c0);
    const siguienteEmo =
      lineasNoVacias.length > 1 &&
      filaPareceSubcabeceraEmo(
        splitImportLine(lineasNoVacias[1].linea, '\t').map((x) => x.trim())
      );
    hallado = {
      mejorPuntuacion: 999,
      mejorFlags: f0,
      filaEncabezadoIndex: 0,
      mejorEmoSubcabeceraSiguiente: siguienteEmo,
    };
  }
  if (!hallado) {
    if (!opciones?.omitirSintesisOcrBarrido) {
      const synth = sintetizarTsvEmoDesdeTextoOcrBarrido(contenidoNorm);
      if (synth) {
        return crearVistaPreviaImportacion(synth, {
          ...opciones,
          contenidoPdfYaNormalizado: true,
          omitirSintesisOcrBarrido: true,
        });
      }
    }
    return {
      ok: false,
      mensaje:
        'No se detectó una fila de encabezados clara. Incluya columnas reconocibles (Nombre y DNI, Cargo, Área, o Perfil EMO + tipos).',
    };
  }

  const { mejorFlags, filaEncabezadoIndex, mejorEmoSubcabeceraSiguiente } = hallado;

  const headerLine = lineasNoVacias[filaEncabezadoIndex]?.linea ?? '';
  let encabezados = celdasEncabezadoCandidatasOcr(headerLine, delimitador).map((c) => c.trim());
  let fusionarEncabezadoConSiguiente = false;
  const siguienteIdx = filaEncabezadoIndex + 1;
  if (siguienteIdx < lineasNoVacias.length) {
    const linea2 = lineasNoVacias[siguienteIdx].linea;
    const celdas2raw = splitImportLine(linea2, delimitador).map((c) => c.trim());
    const celdas2exp = celdasEncabezadoCandidatasOcr(linea2, delimitador);
    const celdas2Fusion = filaPareceSubcabeceraEmo(celdas2raw)
      ? celdas2raw
      : filaPareceSubcabeceraEmo(celdas2exp)
        ? celdas2exp
        : null;
    if (celdas2Fusion) {
      encabezados = fusionarEncabezadoDosFilas(encabezados, celdas2Fusion);
      fusionarEncabezadoConSiguiente = true;
    }
  }

  const numColsOrig = encabezados.length;
  const filaInicioDatos = filaEncabezadoIndex + (fusionarEncabezadoConSiguiente ? 2 : 1);
  const idxColapso = indicesColumnasTrasColapsarRedundantes(
    encabezados,
    lineasNoVacias,
    filaInicioDatos,
    delimitador
  );
  let colIndicesOrden: number[] | null = null;
  let numCols = numColsOrig;
  if (idxColapso.length < encabezados.length) {
    colIndicesOrden = idxColapso;
    numCols = idxColapso.length;
    encabezados = idxColapso.map((i) => encabezados[i] ?? '');
  }

  let muestras = extraerFilasDatosTablaImportacion(lineasNoVacias, {
    delimitador,
    filaEncabezadoIndex,
    fusionarEncabezadoConSiguiente,
    numColsOrig,
    colIndicesOrden,
    maxFilas: 5,
  });

  const sugerencias: CampoMapeo[] = [];
  for (let j = 0; j < numCols; j++) {
    const samples = muestras.map((row) => row[j] ?? '');
    sugerencias.push(inferirCampoSugerido(encabezados[j] ?? '', samples));
  }
  reforzarSugerenciaNombreCompleto(encabezados, sugerencias, muestras);
  deduplicarSugerenciasCamposUnicos(sugerencias);

  return {
    ok: true,
    delimitador,
    encabezados,
    muestras,
    sugerencias,
    filaEncabezadoEnLineasNoVacias: filaEncabezadoIndex,
    fusionarEncabezadoConSiguiente,
    colIndicesOrden,
  };
}

/**
 * Parsea el contenido de un archivo (CSV, TXT, etc.) y extrae la lista de empleados.
 * Detecta encabezados por nombre de columna e ignora filas previas (logo, título).
 * Con `opciones.mapeoPorColumna` se respeta el mapeo confirmado por el usuario.
 */
export function parseEmpleadosFile(contenido: string, opciones?: ParseEmpleadosOpciones): ResultadoParseoEmpleados {
  const mensajes: string[] = [];
  let empleados: EmpleadoParseado[] = [];

  const rawIn = (contenido || '').replace(/^\uFEFF/, '').trim();
  const contenidoNorm = opciones?.contenidoPdfYaNormalizado
    ? rawIn
    : normalizePdfTextoEmbebidoParaImportacion(rawIn);
  const lineas = contenidoNorm
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => normalizarLineaTextoImportacion(l));

  const lineasNoVacias = lineas
    .map((l, i) => ({ linea: l, index: i }))
    .filter(({ linea }) => linea.length > 0);

  if (lineasNoVacias.length === 0) {
    return {
      empleados: [],
      filasIgnoradasAntes: 0,
      filaEncabezado: 0,
      mensajes: ['El archivo está vacío o no tiene líneas con contenido.'],
    };
  }

  let delimitador = delimitadorPreferidoSiPrimeraLineaEsTsv(
    lineasNoVacias,
    detectarDelimitador(lineasNoVacias.map((x) => x.linea))
  );
  /** TSV Hochschild (PDF): nombres llevan comas; `detectarDelimitador` suele elegir ',' y desarma columnas. */
  const primeraLinea = lineasNoVacias[0]?.linea ?? '';
  if (
    lineaPareceEncabezadoHochschildSintetico(primeraLinea) ||
    (primeraLinea.includes('\t') &&
      /\tPerfil\t/i.test(primeraLinea) &&
      /\tDNI\t/i.test(primeraLinea))
  ) {
    delimitador = '\t';
  }
  const MAX_FILAS_BUSCAR_ENCABEZADO = 40;
  let mejorPuntuacion = 0;
  let mejorMapa: Partial<Record<ColumnaTipo, number>> = {};
  let mejorColumnasExamen: number[] = [];
  let mejorColumnasPrecio: number[] = [];
  let mejorFlags = {
    hasDni: false,
    hasNombre: false,
    hasCargo: false,
    hasArea: false,
    hasExamen: false,
    hasPrecio: false,
    hasPerfil: false,
    hasEmoTipo: false,
    hasEmoTipoLiteral: false,
  };
  let filaEncabezadoIndex = 0;
  let filaEncabezadoGlobal = 0;
  let perfilNombreCol = -1;
  let emoTipoLiteralCol = -1;
  let emoCols: Partial<Record<'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA', number>> = {};
  let adicionalesCol = -1;
  let modoEmo = false;
  /** Segunda fila de cabecera EMO fusionada con la primera (solo modo auto o confirmado desde vista previa). */
  let fusionarEncabezadoConSiguiente = false;
  let mejorEmoSubcabeceraSiguiente = false;
  /** Columnas esperadas por fila (encabezado fusionado); las filas cortas se rellenan con ''. */
  let numColumnasEsperadas = 0;
  /** Si se colapsaron columnas redundantes, índices en la fila cruda → columnas lógicas (mismo orden que encabezado). */
  let colIndicesOrden: number[] | null = null;

  if (opciones?.mapeoPorColumna && opciones.filaEncabezadoEnLineasNoVacias != null) {
    let idxEnc = opciones.filaEncabezadoEnLineasNoVacias;
    if (lineasNoVacias.length > 0 && lineaPareceEncabezadoHochschildSintetico(lineasNoVacias[0].linea)) {
      idxEnc = 0;
    }
    filaEncabezadoIndex = idxEnc;
    filaEncabezadoGlobal = lineasNoVacias[filaEncabezadoIndex]?.index ?? 0;
    fusionarEncabezadoConSiguiente = opciones.fusionarEncabezadoConSiguiente ?? false;
    const headerLine = lineasNoVacias[filaEncabezadoIndex]?.linea ?? '';
    let headerCeldas = celdasEncabezadoCandidatasOcr(headerLine, delimitador).map((c) => c.trim());
    const siguienteIdx = filaEncabezadoIndex + 1;
    if (fusionarEncabezadoConSiguiente && siguienteIdx < lineasNoVacias.length) {
      const linea2m = lineasNoVacias[siguienteIdx].linea;
      const c2raw = splitImportLine(linea2m, delimitador).map((c) => c.trim());
      const c2exp = celdasEncabezadoCandidatasOcr(linea2m, delimitador);
      const c2fus = filaPareceSubcabeceraEmo(c2raw)
        ? c2raw
        : filaPareceSubcabeceraEmo(c2exp)
          ? c2exp
          : null;
      if (c2fus) {
        headerCeldas = fusionarEncabezadoDosFilas(headerCeldas, c2fus);
      } else {
        fusionarEncabezadoConSiguiente = false;
      }
    }
    const filaInicioDatosMapeo = filaEncabezadoIndex + (fusionarEncabezadoConSiguiente ? 2 : 1);
    const nHeadMapeo = headerCeldas.length;
    if (opciones.encabezadosVistaPrevia && opciones.encabezadosVistaPrevia.length > 0) {
      headerCeldas = opciones.encabezadosVistaPrevia.map((c) => c.trim());
      colIndicesOrden =
        opciones.colIndicesOrdenVistaPrevia != null && opciones.colIndicesOrdenVistaPrevia.length > 0
          ? [...opciones.colIndicesOrdenVistaPrevia]
          : null;
    } else {
      const idxColMapeo = indicesColumnasTrasColapsarRedundantes(
        headerCeldas,
        lineasNoVacias,
        filaInicioDatosMapeo,
        delimitador
      );
      if (idxColMapeo.length < nHeadMapeo) {
        headerCeldas = idxColMapeo.map((i) => headerCeldas[i] ?? '');
        colIndicesOrden = idxColMapeo;
      }
    }
    const numCols = headerCeldas.length;
    numColumnasEsperadas = numCols;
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
    mejorFlags = {
      ...applied.mejorFlags,
      hasPerfil: false,
      hasEmoTipo: false,
      hasEmoTipoLiteral: false,
    };
    perfilNombreCol = applied.perfilNombreCol;
    emoTipoLiteralCol = applied.emoTipoLiteralCol;
    emoCols = applied.emoCols;
    adicionalesCol = applied.adicionalesCol;
    modoEmo = applied.modoEmo;
  } else {
    const buscarEncabezadoConDelimitador = (d: string) => {
      mejorPuntuacion = 0;
      mejorMapa = {};
      mejorColumnasExamen = [];
      mejorColumnasPrecio = [];
      mejorFlags = {
        hasDni: false,
        hasNombre: false,
        hasCargo: false,
        hasArea: false,
        hasExamen: false,
        hasPrecio: false,
        hasPerfil: false,
        hasEmoTipo: false,
        hasEmoTipoLiteral: false,
      };
      filaEncabezadoIndex = 0;
      filaEncabezadoGlobal = 0;
      mejorEmoSubcabeceraSiguiente = false;
      for (let i = 0; i < Math.min(lineasNoVacias.length, MAX_FILAS_BUSCAR_ENCABEZADO); i++) {
        const { linea, index } = lineasNoVacias[i];
        const celdasRaw = splitImportLine(linea, d).map((c) => c.trim());
        if (pareceFilaDisclaimerImport(celdasRaw)) continue;
        const celdas = celdasEncabezadoCandidatasOcr(linea, d);

        let emoSubcabeceraOk = false;
        if (i + 1 < lineasNoVacias.length) {
          const ln1 = lineasNoVacias[i + 1].linea;
          const nextRaw = splitImportLine(ln1, d).map((c) => c.trim());
          const nextExp = celdasEncabezadoCandidatasOcr(ln1, d);
          emoSubcabeceraOk =
            filaPareceSubcabeceraEmo(nextRaw) ||
            (nextExp.length > nextRaw.length && filaPareceSubcabeceraEmo(nextExp));
        }

        const { puntuacion, mapa, columnasExamen, columnasPrecio, flags } = puntuarFilaComoEncabezado(celdas);
        const pareceEncabezado =
          flags.hasNombre &&
          (flags.hasDni ||
            flags.hasCargo ||
            flags.hasArea ||
            (flags.hasPerfil && flags.hasEmoTipo) ||
            (flags.hasPerfil && flags.hasEmoTipoLiteral) ||
            (flags.hasPerfil && flags.hasDni && emoSubcabeceraOk));
        if (!pareceEncabezado || puntuacion < 5) continue;
        const gana =
          puntuacion > mejorPuntuacion ||
          (puntuacion === mejorPuntuacion && i > filaEncabezadoIndex);
        if (gana) {
          mejorPuntuacion = puntuacion;
          mejorMapa = mapa;
          mejorColumnasExamen = columnasExamen;
          mejorColumnasPrecio = columnasPrecio;
          mejorFlags = flags;
          filaEncabezadoIndex = i;
          filaEncabezadoGlobal = index;
          mejorEmoSubcabeceraSiguiente = emoSubcabeceraOk;
        }
      }
    };

    buscarEncabezadoConDelimitador(delimitador);
    let encabezadoTablaValido =
      mejorFlags.hasNombre &&
      (mejorFlags.hasDni ||
        mejorFlags.hasCargo ||
        mejorFlags.hasArea ||
        (mejorFlags.hasPerfil && mejorFlags.hasEmoTipo) ||
        (mejorFlags.hasPerfil && mejorFlags.hasEmoTipoLiteral) ||
        (mejorFlags.hasPerfil && mejorFlags.hasDni && mejorEmoSubcabeceraSiguiente));

    if ((mejorPuntuacion < 5 || !encabezadoTablaValido) && delimitador !== '\t') {
      delimitador = '\t';
      buscarEncabezadoConDelimitador('\t');
      encabezadoTablaValido =
        mejorFlags.hasNombre &&
        (mejorFlags.hasDni ||
          mejorFlags.hasCargo ||
          mejorFlags.hasArea ||
          (mejorFlags.hasPerfil && mejorFlags.hasEmoTipo) ||
          (mejorFlags.hasPerfil && mejorFlags.hasEmoTipoLiteral) ||
          (mejorFlags.hasPerfil && mejorFlags.hasDni && mejorEmoSubcabeceraSiguiente));
    }

    if (lineasNoVacias.length > 0 && lineaPareceEncabezadoHochschildSintetico(lineasNoVacias[0].linea)) {
      delimitador = '\t';
      const c0 = splitImportLine(lineasNoVacias[0].linea, '\t').map((c) => c.trim());
      const { puntuacion, mapa, columnasExamen, columnasPrecio, flags } = puntuarFilaComoEncabezado(c0);
      mejorPuntuacion = Math.max(mejorPuntuacion, puntuacion, 999);
      mejorMapa = mapa;
      mejorColumnasExamen = columnasExamen;
      mejorColumnasPrecio = columnasPrecio;
      mejorFlags = flags;
      filaEncabezadoIndex = 0;
      filaEncabezadoGlobal = lineasNoVacias[0].index;
      mejorEmoSubcabeceraSiguiente =
        lineasNoVacias.length > 1 &&
        filaPareceSubcabeceraEmo(splitImportLine(lineasNoVacias[1].linea, '\t').map((c) => c.trim()));
      encabezadoTablaValido =
        mejorFlags.hasNombre &&
        (mejorFlags.hasDni ||
          mejorFlags.hasCargo ||
          mejorFlags.hasArea ||
          (mejorFlags.hasPerfil && mejorFlags.hasEmoTipo) ||
          (mejorFlags.hasPerfil && mejorFlags.hasEmoTipoLiteral) ||
          (mejorFlags.hasPerfil && mejorFlags.hasDni && mejorEmoSubcabeceraSiguiente));
    }

    if (mejorPuntuacion < 5 || !encabezadoTablaValido) {
      if (!opciones?.omitirSintesisOcrBarrido) {
        const synth = sintetizarTsvEmoDesdeTextoOcrBarrido(contenidoNorm);
        if (synth) {
          return parseEmpleadosFile(synth, {
            ...opciones,
            contenidoPdfYaNormalizado: true,
            omitirSintesisOcrBarrido: true,
          });
        }
      }
      mensajes.push(
        'El archivo no parece contener un listado de empleados para pedidos médicos. Verifique que incluya columnas como Nombre/Empleado y (DNI/Documento o Cargo o Área, o formato EMO con Perfil y tipos PREOC/Anual).'
      );
      return {
        empleados: [],
        filasIgnoradasAntes: 0,
        filaEncabezado: 0,
        mensajes,
      };
    }

    const headerLine = lineasNoVacias[filaEncabezadoIndex]?.linea ?? '';
    let headerCeldas = celdasEncabezadoCandidatasOcr(headerLine, delimitador).map((c) => c.trim());
    const siguienteIdx = filaEncabezadoIndex + 1;
    if (siguienteIdx < lineasNoVacias.length) {
      const linea2a = lineasNoVacias[siguienteIdx].linea;
      const c2rawA = splitImportLine(linea2a, delimitador).map((c) => c.trim());
      const c2expA = celdasEncabezadoCandidatasOcr(linea2a, delimitador);
      const c2fusA = filaPareceSubcabeceraEmo(c2rawA)
        ? c2rawA
        : filaPareceSubcabeceraEmo(c2expA)
          ? c2expA
          : null;
      if (c2fusA) {
        headerCeldas = fusionarEncabezadoDosFilas(headerCeldas, c2fusA);
        fusionarEncabezadoConSiguiente = true;
      }
    }
    const filaInicioDatosAuto = filaEncabezadoIndex + (fusionarEncabezadoConSiguiente ? 2 : 1);
    const nHeadAuto = headerCeldas.length;
    const idxColAuto = indicesColumnasTrasColapsarRedundantes(
      headerCeldas,
      lineasNoVacias,
      filaInicioDatosAuto,
      delimitador
    );
    if (idxColAuto.length < nHeadAuto) {
      headerCeldas = idxColAuto.map((i) => headerCeldas[i] ?? '');
      mejorMapa = remapearMejorMapaTrasColapso(mejorMapa, idxColAuto);
      mejorColumnasExamen = remapearListaColumnasTrasColapso(mejorColumnasExamen, idxColAuto);
      mejorColumnasPrecio = remapearListaColumnasTrasColapso(mejorColumnasPrecio, idxColAuto);
      colIndicesOrden = idxColAuto;
    }
    perfilNombreCol = headerCeldas.findIndex((c) => clasificarEncabezadoCelda(c) === 'perfil');
    emoCols = {};
    headerCeldas.forEach((c, idx) => {
      const n = normalizarTexto(c);
      if (emoCols.PREOC == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_PREOC)) emoCols.PREOC = idx;
      else if (emoCols.ANUAL == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_ANUAL)) emoCols.ANUAL = idx;
      else if (emoCols.RETIRO == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_RETIRO)) emoCols.RETIRO = idx;
      else if (emoCols.VISITA == null && celdaCoincideConKeywords(n, KEYWORDS_EMO_VISITA)) emoCols.VISITA = idx;
    });
    adicionalesCol = headerCeldas.findIndex((c) => celdaCoincideConKeywords(normalizarTexto(c), KEYWORDS_ADICIONALES));
    emoTipoLiteralCol = headerCeldas.findIndex((c) => clasificarEncabezadoCelda(c) === 'emo_tipo_literal');
    if (emoTipoLiteralCol < 0 && perfilNombreCol >= 0 && Object.keys(emoCols).length === 0) {
      emoTipoLiteralCol = detectarColumnaTipoEmoLiteralPorFilas(
        lineasNoVacias,
        filaInicioDatosAuto,
        delimitador,
        headerCeldas.length,
        colIndicesOrden
      );
    }
    modoEmo = perfilNombreCol >= 0;
    numColumnasEsperadas = headerCeldas.length;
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
      nombres.push(...splitListaExamenesDesdeTextoCelda(valor));
    }
    return deduplicarNombresListaInsensible(nombres);
  }

  function extraerNombresDesdeTexto(texto: string): string[] {
    return deduplicarNombresListaInsensible(splitListaExamenesDesdeTextoCelda(texto || ''));
  }

  /** Modo no-EMO: nombres en columnas «examen» + columna evaluaciones adicionales (si hay). */
  function fusionarNombresExamenesNoEmo(celdas: string[]): string[] | undefined {
    const desdeColsExamen = columnasExamen.length > 0 ? extraerNombresExamenes(celdas) : [];
    const desdeAdicionales =
      adicionalesCol >= 0 ? extraerNombresDesdeTexto(celdas[adicionalesCol] ?? '') : [];
    const merged = [...new Set([...desdeColsExamen, ...desdeAdicionales])];
    return merged.length > 0 ? merged : undefined;
  }

  /**
   * En columnas PREOC/Anual/Retiro/Visita: cualquier carácter distinto de `' '` (espacio)
   * cuenta como marca.
   * Esto hace el parseo más abierto para Excel (no depende de que sea exactamente «x»).
   * Solo una columna debería tener marca; si hay varias, usa la más a la izquierda.
   */
  function celdaMarcadaTipoEmo(valor: string): boolean {
    const raw = (valor ?? '').replace(/\u00a0/g, ' ');
    // Removemos SOLO espacios ' ' (no trim), porque tu regla es:
    // "cualquier caracter que no sea espacio cuenta como marcado".
    return raw.replace(/ /g, '').length > 0;
  }

  const EMO_TIPOS_ORDEN = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const;

  /**
   * Tipo EMO: columnas PREOC…VISITA; una sola debe estar marcada (cualquier carácter visible en la casilla).
   * Si varias tienen contenido, gana la más a la izquierda.
   * Si las celdas bajo los encabezados están vacías pero hay contenido entre esas columnas (desalineación leve),
   * se toma la primera marca de izquierda a derecha dentro del bloque EMO y se asigna al tipo más cercano.
   */
  function resolverTipoEmoDesdeMarcasEnFila(
    celdas: string[],
    cols: Partial<Record<(typeof EMO_TIPOS_ORDEN)[number], number>>
  ): (typeof EMO_TIPOS_ORDEN)[number] | null {
    const types = EMO_TIPOS_ORDEN;
    const marcados: { t: (typeof types)[number]; col: number }[] = [];
    for (const t of types) {
      const col = cols[t];
      if (col == null) continue;
      if (celdaMarcadaTipoEmo(celdas[col] ?? '')) marcados.push({ t, col });
    }
    if (marcados.length >= 1) {
      marcados.sort((a, b) => a.col - b.col);
      return marcados[0].t;
    }

    const colIndices = types.map((t) => cols[t]).filter((c): c is number => c != null);
    if (colIndices.length === 0) return null;
    const emoMin = Math.min(...colIndices);
    const emoMax = Math.max(...colIndices);

    for (let j = emoMin; j <= emoMax; j++) {
      if (!celdaMarcadaTipoEmo(celdas[j] ?? '')) continue;
      let best: { t: (typeof types)[number]; dist: number; col: number } | null = null;
      for (const t of types) {
        const col = cols[t];
        if (col == null) continue;
        const dist = Math.abs(j - col);
        if (!best || dist < best.dist || (dist === best.dist && col < best.col)) {
          best = { t, dist, col };
        }
      }
      if (best) return best.t;
    }
    return null;
  }

  /** Tipos EMO con marca explícita en las columnas PREOC…VISITA (más de uno ⇒ conflicto por fila). */
  function listarTiposEmoMarcadosEnColumnas(
    celdas: string[],
    cols: Partial<Record<(typeof EMO_TIPOS_ORDEN)[number], number>>
  ): (typeof EMO_TIPOS_ORDEN)[number][] {
    const out: (typeof EMO_TIPOS_ORDEN)[number][] = [];
    for (const t of EMO_TIPOS_ORDEN) {
      const col = cols[t];
      if (col == null) continue;
      if (celdaMarcadaTipoEmo(celdas[col] ?? '')) out.push(t);
    }
    return out;
  }

  /** Marca en columnas PREOC… o, si no hay, texto en columna «Tipo EMO» (PREOC, Anual…). */
  function resolverTipoEmoUnificado(celdas: string[]): (typeof EMO_TIPOS_ORDEN)[number] | null {
    const desdeMarca = resolverTipoEmoDesdeMarcasEnFila(celdas, emoCols);
    if (desdeMarca) return desdeMarca;
    if (emoTipoLiteralCol >= 0) return parsearTipoEmoDesdeTexto(celdas[emoTipoLiteralCol] ?? '');
    return null;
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

  let filasSinDni = 0;
  let filasConNombrePlausible = 0;
  let filasConDniPlausible = 0;

  const filaInicioDatos = filaEncabezadoIndex + (fusionarEncabezadoConSiguiente ? 2 : 1);

  for (let i = filaInicioDatos; i < lineasNoVacias.length; i++) {
    const linea = lineasNoVacias[i].linea;
    let celdas = celdasFilaDatosCandidatasOcr(linea, delimitador, numColumnasEsperadas).map((c) => c.trim());
    if (colIndicesOrden && colIndicesOrden.length > 0) {
      celdas = colIndicesOrden.map((ix) => celdas[ix] ?? '');
    }
    if (numColumnasEsperadas > 0) {
      celdas = padCeldasHasta(celdas, numColumnasEsperadas);
    }
    if (pareceFilaDisclaimerImport(celdas)) continue;
    let dniRaw = mejorMapa.dni !== undefined ? (celdas[mejorMapa.dni] ?? '') : '';
    let nombreRaw =
      mejorMapa.nombre_completo !== undefined ? (celdas[mejorMapa.nombre_completo] ?? '') : '';
    const cargoRaw = cargoCol !== undefined ? (celdas[cargoCol] ?? '') : '';
    const areaRaw = areaCol !== undefined ? (celdas[areaCol] ?? '') : '';

    // Plantilla EMO: a veces DNI y nombre quedan intercambiados entre columnas (nombre en «DNI» y dígitos en «Nombre»).
    if (mejorMapa.dni !== undefined && mejorMapa.nombre_completo !== undefined) {
      const dniEnColDni = extraerDni(dniRaw);
      const dniEnColNombre = extraerDni(nombreRaw);
      const colDniPareceNombre =
        pareceNombreCompleto(dniRaw) && !dniEnColDni && (dniRaw || '').trim().length > 0;
      const colNombreTieneDni = Boolean(dniEnColNombre);
      if (colDniPareceNombre && colNombreTieneDni) {
        const swap = dniRaw;
        dniRaw = nombreRaw;
        nombreRaw = swap;
      }
    }

    let dni = extraerDni(dniRaw);
    // Columnas intercambiadas en plantillas: DNI a veces queda en la celda mapeada como nombre.
    if (!dni && nombreRaw) {
      const dniEnNombre = extraerDni(nombreRaw);
      if (dniEnNombre) dni = dniEnNombre;
    }
    // Fila desalineada: el documento puede estar en otra columna (no solo DNI/Nombre mapeados).
    if (!dni && mejorMapa.dni !== undefined && mejorMapa.nombre_completo !== undefined) {
      const evitar = new Set([mejorMapa.dni, mejorMapa.nombre_completo]);
      for (let ci = 0; ci < celdas.length; ci++) {
        if (evitar.has(ci)) continue;
        const d = extraerDni(celdas[ci] ?? '');
        if (d) {
          dni = d;
          break;
        }
      }
    }

    let perfilNombreEmoFinal = '';
    if (modoEmo && perfilNombreCol >= 0) {
      const pn0 = resolverTextoPerfilEmoDesdeFila(celdas, perfilNombreCol);
      const adj = corregirPerfilEmoColumnaSiguientePdf(pn0, celdas, perfilNombreCol, mejorMapa.dni);
      perfilNombreEmoFinal = adj.perfilNombre;
      if (adj.dniDigitosOverride) {
        dni = adj.dniDigitosOverride;
      }
    }

    const nombre = (nombreRaw || '').trim() || 'Sin nombre';
    const cargo = (cargoRaw || '').trim() || undefined;
    const area = (areaRaw || '').trim() || undefined;

    if (pareceNombreCompleto(nombreRaw)) filasConNombrePlausible++;
    if (pareceDni(dniRaw)) filasConDniPlausible++;

    if (!dni && !nombreRaw.trim()) {
      continue;
    }
    if (!dni) {
      filasSinDni++;
      if (nombre !== 'Sin nombre') {
        if (modoEmo) {
          const perfilNombre = perfilNombreEmoFinal;
          const tiposMarcadosCols = listarTiposEmoMarcadosEnColumnas(celdas, emoCols);
          const emoMultiplesMarcas = tiposMarcadosCols.length > 1;
          const emoSeleccionada = resolverTipoEmoUnificado(celdas);
          const nombresAdicionales =
            adicionalesCol >= 0 ? extraerNombresDesdeTexto(celdas[adicionalesCol] ?? '') : undefined;
          empleados.push({
            // El DNI es obligatorio: si no se pudo extraer, se deja vacío
            // para que se registre como error en la pantalla de diagnósticos.
            dni: '',
            nombre_completo: nombre,
            cargo,
            area,
            ...(perfilNombre ? { perfil_nombre: perfilNombre } : {}),
            ...(emoSeleccionada ? { emo_tipo: emoSeleccionada } : {}),
            ...(emoMultiplesMarcas ? { emo_multiples_tipos_marcados: true } : {}),
            ...(nombresAdicionales && nombresAdicionales.length > 0 ? { nombres_examenes: nombresAdicionales } : {}),
          });
        } else {
          const nombresExamenes = fusionarNombresExamenesNoEmo(celdas);
          const precios = extraerPrecios(celdas);
          empleados.push({
            // El DNI es obligatorio: si no se pudo extraer, se deja vacío
            // para que se registre como error en la pantalla de diagnósticos.
            dni: '',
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
      continue;
    }
    if (modoEmo) {
      const perfilNombre = perfilNombreEmoFinal;
      const tiposMarcadosCols = listarTiposEmoMarcadosEnColumnas(celdas, emoCols);
      const emoMultiplesMarcas = tiposMarcadosCols.length > 1;
      const emoSeleccionada = resolverTipoEmoUnificado(celdas);

      const nombresAdicionales =
        adicionalesCol >= 0 ? extraerNombresDesdeTexto(celdas[adicionalesCol] ?? '') : undefined;
      empleados.push({
        dni: dni.length <= 9 ? dni : dni.slice(0, 9),
        nombre_completo: nombre,
        cargo,
        area,
        ...(perfilNombre ? { perfil_nombre: perfilNombre } : {}),
        ...(emoSeleccionada ? { emo_tipo: emoSeleccionada } : {}),
        ...(emoMultiplesMarcas ? { emo_multiples_tipos_marcados: true } : {}),
        ...(nombresAdicionales && nombresAdicionales.length > 0 ? { nombres_examenes: nombresAdicionales } : {}),
      });
    } else {
      const nombresExamenes = fusionarNombresExamenesNoEmo(celdas);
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

  const dedup = deduplicarEmpleadosPorDniParseo(empleados);
  empleados = dedup.empleados;
  const duplicados_dni_omitidos = dedup.duplicados.length > 0 ? dedup.duplicados : undefined;

  if (filasSinDni > 0) {
    mensajes.push(`${filasSinDni} fila(s) sin DNI fueron detectadas. Se marcarán como error y no se podrán importar sin corrección.`);
  }
  /** Incidencias «falta tipo EMO» / marcas vacías: ya van en `diagnosticosDesdeResultadoParseo`; no duplicar como INFO. */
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
    return {
      empleados: [],
      filasIgnoradasAntes: 0,
      filaEncabezado: 0,
      mensajes: [
        'El archivo no parece estar relacionado con pedidos médicos (empleados). Asegúrese de que contenga nombres de empleados y, de ser posible, DNI/documento.',
      ],
    };
  }

  return {
    empleados,
    filasIgnoradasAntes: filaEncabezadoGlobal,
    filaEncabezado: filaEncabezadoGlobal,
    mensajes,
    ...(duplicados_dni_omitidos ? { duplicados_dni_omitidos } : {}),
  };
}

/** Razón social / RUC leídos del encabezado de plantillas (p. ej. formato EMO TuSalud), no de la tabla de empleados. */
export type MetadatosEmpresaImport = { razon_social?: string; ruc?: string };

/** Igual que en Excel: NBSP y espacios raros pueden impedir reconocer «RAZON SOCIAL» como etiqueta sola. */
function normalizarCeldaEmpresaMeta(texto: string): string {
  return (texto || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Celda que solo dice «Razón social» (sin valor): el valor va en la celda de la derecha en plantillas EMO. */
function esSoloEtiquetaRazonSocial(texto: string): boolean {
  const t = normalizarCeldaEmpresaMeta(texto);
  if (!t) return false;
  const n = normalizarTexto(t);
  return n === 'razon social' || n === 'razon social:' || /^razon\s+social\s*:?\s*$/i.test(n);
}

/** No aceptar como razón social el texto de la etiqueta ni variantes vacías. */
function esTextoEtiquetaRazonSocialRechazable(texto: string): boolean {
  const t = normalizarCeldaEmpresaMeta(texto);
  if (!t) return true;
  const n = normalizarTexto(t);
  if (n === 'razon social' || n === 'razon social:') return true;
  if (/^razon\s+social\s*:?\s*$/i.test(n)) return true;
  return false;
}

/**
 * Título del documento TuSalud (misma fila/celda que «RAZON SOCIAL:») — no es el nombre de la empresa.
 */
function esTextoTituloPlantillaNoRazonSocial(v: string): boolean {
  const n = normalizarTexto(normalizarCeldaEmpresaMeta(v));
  if (n.length < 10) return false;
  if (/\bformato\s+de\s+solicitud\b/.test(n)) return true;
  if (/\batencion\s+para\s+emo\b/.test(n)) return true;
  if (/\bsolicitud\s+de\s+atencion\b/.test(n) && /\bemo\b/.test(n)) return true;
  if (n.includes('formato') && n.includes('solicitud') && n.includes('atencion')) return true;
  return false;
}

/**
 * El nombre de la empresa **no** puede ser solo la etiqueta del formulario («Razón social», «RAZON SOCIAL», etc.).
 */
export function esRazonSocialInvalidaComoNombreEmpresa(valor: string): boolean {
  const t = normalizarCeldaEmpresaMeta(valor);
  return esTextoEtiquetaRazonSocialRechazable(valor) || esTextoTituloPlantillaNoRazonSocial(t);
}

export function sanitizarMetadatosEmpresaImport(meta: MetadatosEmpresaImport): MetadatosEmpresaImport {
  const out: MetadatosEmpresaImport = { ...meta };
  if (out.razon_social != null) {
    const t = normalizarCeldaEmpresaMeta(out.razon_social);
    if (!t || esRazonSocialInvalidaComoNombreEmpresa(t)) {
      delete out.razon_social;
    } else {
      out.razon_social = t;
    }
  }
  return out;
}

/** Quita prefijos de etiqueta por si el valor vino en la misma celda. */
function limpiarValorRazonSocialImport(raw: string): string {
  let val = normalizarCeldaEmpresaMeta(raw).slice(0, 400);
  val = val.replace(/^\s*RAZ[OÓ]N\s+SOCIAL\s*[:\s.-]*\s*/i, '').trim();
  if (!val || esSoloEtiquetaRazonSocial(val)) return '';
  if (/^ruc\s*:?\s*$/i.test(val)) return '';
  if (esTextoTituloPlantillaNoRazonSocial(val)) return '';
  return val;
}

/**
 * Columnas de una fila de metadatos (Excel→TSV: tabs; si no hay tabs, 2+ espacios entre etiqueta y valor).
 */
function celdasLineaMetaEmpresa(line: string): string[] {
  const ln = line.replace(/\u00a0/g, ' ').trim();
  if (!ln) return [];
  if (ln.includes('\t')) {
    return splitImportLine(ln, '\t').map((c) => normalizarCeldaEmpresaMeta(c));
  }
  if (/\braz[oó]n\s+social/i.test(ln)) {
    const partes = ln
      .split(/\s{2,}/)
      .map((c) => normalizarCeldaEmpresaMeta(c))
      .filter((c) => c.length > 0);
    if (partes.length >= 2) return partes;
  }
  return [normalizarCeldaEmpresaMeta(ln)];
}

/** No usar como razón social: RUC numérico, etiqueta repetida, vacío, título del formulario. */
function esValorVecinoRazonSocialInvalido(v: string): boolean {
  const t = normalizarCeldaEmpresaMeta(v);
  if (!t || t.length < 2) return true;
  if (esTextoEtiquetaRazonSocialRechazable(t)) return true;
  if (esTextoTituloPlantillaNoRazonSocial(t)) return true;
  const soloDig = t.replace(/\D/g, '');
  if (soloDig.length >= 9 && soloDig.length <= 11 && /^[\d\s.-]+$/.test(t.trim())) return true;
  const nt = normalizarTexto(t);
  if (nt === 'ruc' || /^ruc\s*:?\s*$/i.test(t)) return true;
  return false;
}

/**
 * Valor de empresa = primera celda no vacía a la **derecha** de la etiqueta (solo se saltan huecos vacíos).
 */
function extraerRazonSocialVecinoDerecho(cells: string[], kEtiqueta: number): string | undefined {
  for (let off = 1; off <= 15; off++) {
    const raw = cells[kEtiqueta + off] ?? '';
    if (!normalizarCeldaEmpresaMeta(raw)) continue;
    let v = limpiarValorRazonSocialImport(raw);
    if (!v) v = normalizarCeldaEmpresaMeta(raw);
    if (esValorVecinoRazonSocialInvalido(v)) continue;
    return v;
  }
  return undefined;
}

/**
 * Busca en las primeras líneas del texto exportado (CSV, Excel→CSV, etc.) etiquetas típicas
 * RAZON SOCIAL / RUC para sincronizar empresa del cliente sin pasar por “Modificar empresa”.
 * La razón social es el valor en la celda a la **derecha** de «RAZON SOCIAL» (plantilla TuSalud).
 */
export function extraerMetadatosEmpresaDesdeTextoImport(contenido: string): MetadatosEmpresaImport {
  const head = (contenido || '').slice(0, 16000);
  const out: MetadatosEmpresaImport = {};

  const rucMatch = head.match(/\bRUC\s*[:\s.-]*\s*(\d{9,11})\b/i);
  if (rucMatch) out.ruc = rucMatch[1];

  const lines = head.split(/\r?\n/);

  for (let i = 0; i < Math.min(lines.length, 60); i++) {
    const line = lines[i].replace(/\u00a0/g, ' ').trim();
    if (!line) continue;

    const cells = celdasLineaMetaEmpresa(line);
    if (cells.length === 0) continue;

    for (let k = 0; k < cells.length; k++) {
      const cell = cells[k];
      const n = normalizarTexto(cell);

      if (/^ruc\s*$/.test(n) || n === 'ruc') {
        const nextDigits = (cells[k + 1] ?? '').replace(/\D/g, '');
        if (nextDigits.length >= 9 && nextDigits.length <= 11 && !out.ruc) out.ruc = nextDigits;
        continue;
      }

      const inline = limpiarValorRazonSocialImport(cell);
      if (inline && !esValorVecinoRazonSocialInvalido(inline)) {
        out.razon_social = inline;
        break;
      }

      if (esSoloEtiquetaRazonSocial(cell)) {
        const der = extraerRazonSocialVecinoDerecho(cells, k);
        if (der) {
          out.razon_social = der;
          break;
        }
        continue;
      }

      if (/^razon\s+social\b/i.test(n) && !inline) {
        const der = extraerRazonSocialVecinoDerecho(cells, k);
        if (der) {
          out.razon_social = der;
          break;
        }
      }
    }

    if (out.razon_social) break;
  }

  if (!out.razon_social) {
    for (let i = 0; i < Math.min(lines.length, 25); i++) {
      const line = lines[i].replace(/\u00a0/g, ' ').trim();
      if (!line || line.includes('\t')) continue;
      const solo = normalizarCeldaEmpresaMeta(line);
      if (!/\braz[oó]n\s+social/i.test(solo)) continue;
      const v = limpiarValorRazonSocialImport(solo);
      if (v && !esValorVecinoRazonSocialInvalido(v)) {
        out.razon_social = v;
        break;
      }
    }
  }

  return sanitizarMetadatosEmpresaImport(out);
}
