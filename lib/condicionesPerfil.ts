/**
 * Condicionales aplicables a un perfil (en propuesta / cotización / pedido)
 * o a un examen dentro de un perfil EMO del catálogo.
 *
 * Catálogo EMO: `emo_perfil_examenes` (campos legacy + `condiciones_json`).
 * Cotización / pedido / borrador: campo `condiciones` en el ítem de perfil.
 */

export const CONDICIONALES_PERFIL = [
  { codigo: 'MUJER', label: 'Solo mujeres', grupo: 'sexo' },
  { codigo: 'HOMBRE', label: 'Solo hombres', grupo: 'sexo' },
  // Edad: códigos dinámicos EDAD_GE_N / EDAD_LE_N (pueden coexistir como rango).
  { codigo: 'EMBARAZO', label: 'Embarazo', grupo: 'clinico' },
  { codigo: 'DIABETES', label: 'Diabetes', grupo: 'clinico' },
  { codigo: 'HIPERTENSION', label: 'Hipertensión', grupo: 'clinico' },
  { codigo: 'ASMA', label: 'Asma', grupo: 'clinico' },
  { codigo: 'CARDIOVASCULAR', label: 'Cardiovascular', grupo: 'clinico' },
  { codigo: 'OBESIDAD', label: 'Obesidad', grupo: 'clinico' },
  { codigo: 'EPILEPSIA', label: 'Epilepsia', grupo: 'clinico' },
  { codigo: 'OTRO', label: 'Otro', grupo: 'otro' },
] as const;

/** Etiquetas solo lectura para códigos legacy (p. ej. datos viejos). */
const LEGACY_CONDICIONAL_LABELS: Record<string, string> = {
  ALTURA: 'Trabajo en altura',
  CONFINADO: 'Espacios confinados',
  SOLDADOR: 'Soldadores',
  CONDUCTOR: 'Conductores',
  MANIPULADOR_ALIMENTOS: 'Manipuladores de alimentos',
  TURNOS_NOCHE: 'Turnos nocturnos',
};

export type CodigoCondicionalPerfil = (typeof CONDICIONALES_PERFIL)[number]['codigo'];

export type GrupoCondicional = 'sexo' | 'edad' | 'clinico' | 'otro';

export const GRUPOS_CONDICIONAL_UI: Array<{
  id: GrupoCondicional;
  titulo: string;
  ayuda: string;
}> = [
  { id: 'sexo', titulo: 'Sexo', ayuda: 'Aplica según el sexo del trabajador.' },
  { id: 'edad', titulo: 'Edad', ayuda: 'Mayores o menores de la edad que indiques.' },
  { id: 'clinico', titulo: 'Clínico', ayuda: 'Situaciones clínicas específicas.' },
  { id: 'otro', titulo: 'Otros', ayuda: 'Condicional libre; puedes añadir una nota.' },
];

/** Condicionales de un ítem de perfil en cotización / pedido / propuesta. */
export type CondicionesItemPerfil = {
  codigos: string[];
  nota?: string | null;
};

export type CondicionesExamenPerfil = {
  /** Códigos de CONDICIONALES_PERFIL (y custom). */
  codigos: string[];
  /** Compat con columnas legacy. */
  sexo_aplicable?: 'AMBOS' | 'HOMBRE' | 'MUJER';
  edad_minima?: number | null;
  edad_maxima?: number | null;
  es_condicional?: boolean;
  nota?: string | null;
};

const RE_EDAD_GE = /^EDAD_GE_(\d+)$/i;
const RE_EDAD_LE = /^EDAD_LE_(\d+)$/i;

export type EdadCondicionalOp = 'GE' | 'LE';

export type EdadCondicional = {
  op: EdadCondicionalOp;
  n: number;
};

export function parseEdadDesdeCodigo(codigo: string): EdadCondicional | null {
  const ge = RE_EDAD_GE.exec(String(codigo || '').trim());
  if (ge) {
    const n = Number(ge[1]);
    return Number.isFinite(n) && n > 0 ? { op: 'GE', n } : null;
  }
  const le = RE_EDAD_LE.exec(String(codigo || '').trim());
  if (le) {
    const n = Number(le[1]);
    return Number.isFinite(n) && n > 0 ? { op: 'LE', n } : null;
  }
  return null;
}

export function codigoEdadCondicional(op: EdadCondicionalOp, n: number): string | null {
  const age = Math.round(Number(n));
  if (!Number.isFinite(age) || age < 1 || age > 120) return null;
  return op === 'GE' ? `EDAD_GE_${age}` : `EDAD_LE_${age}`;
}

/** Lee GE y/o LE desde la lista de códigos. */
export function parseRangoEdadDesdeCodigos(codigos?: string[] | null): {
  ge: number | null;
  le: number | null;
} {
  let ge: number | null = null;
  let le: number | null = null;
  for (const c of normalizarCodigosCondicion(codigos || [])) {
    const parsed = parseEdadDesdeCodigo(c);
    if (!parsed) continue;
    if (parsed.op === 'GE') ge = parsed.n;
    if (parsed.op === 'LE') le = parsed.n;
  }
  return { ge, le };
}

/** @deprecated Preferir parseRangoEdadDesdeCodigos. */
export function parseEdadDesdeCodigos(codigos?: string[] | null): EdadCondicional | null {
  const { ge, le } = parseRangoEdadDesdeCodigos(codigos);
  if (ge != null) return { op: 'GE', n: ge };
  if (le != null) return { op: 'LE', n: le };
  return null;
}

/**
 * Actualiza un extremo del rango de edad (GE o LE) sin borrar el otro.
 * Si ambos quedan y GE >= LE, descarta el extremo que se está editando.
 */
export function setEdadEnCodigos(
  actuales: string[],
  op: EdadCondicionalOp | null,
  n: number | null
): string[] {
  const sinEdad = normalizarCodigosCondicion(actuales).filter((c) => !c.startsWith('EDAD_'));
  const { ge, le } = parseRangoEdadDesdeCodigos(actuales);
  let nextGe = ge;
  let nextLe = le;

  if (op === 'GE') {
    nextGe = n != null && Number.isFinite(n) && n >= 1 && n <= 120 ? Math.round(n) : null;
  } else if (op === 'LE') {
    nextLe = n != null && Number.isFinite(n) && n >= 1 && n <= 120 ? Math.round(n) : null;
  } else if (op == null) {
    nextGe = null;
    nextLe = null;
  }

  // Rango sin sentido: mayores ≥ menores → no guardar el extremo recién tocado.
  if (nextGe != null && nextLe != null && nextGe >= nextLe) {
    if (op === 'GE') nextGe = null;
    else if (op === 'LE') nextLe = null;
  }

  const codes: string[] = [...sinEdad];
  if (nextGe != null) {
    const c = codigoEdadCondicional('GE', nextGe);
    if (c) codes.push(c);
  }
  if (nextLe != null) {
    const c = codigoEdadCondicional('LE', nextLe);
    if (c) codes.push(c);
  }
  return normalizarCodigosCondicion(codes);
}

/** ¿El rango (ge, le) es válido? Ambos opcionales; si hay ambos, ge < le. */
export function rangoEdadEsValido(ge: number | null, le: number | null): boolean {
  if (ge != null && (ge < 1 || ge > 120)) return false;
  if (le != null && (le < 1 || le > 120)) return false;
  if (ge != null && le != null && ge >= le) return false;
  return true;
}

export function labelCondicional(codigo: string): string {
  const found = CONDICIONALES_PERFIL.find((c) => c.codigo === codigo);
  if (found) return found.label;
  const legacy = LEGACY_CONDICIONAL_LABELS[String(codigo || '').trim().toUpperCase()];
  if (legacy) return legacy;
  const edad = parseEdadDesdeCodigo(codigo);
  if (edad?.op === 'GE') return `Mayores de ${edad.n} años`;
  if (edad?.op === 'LE') return `Menores de ${edad.n} años`;
  return codigo;
}

export function condicionalesDelGrupo(grupo: GrupoCondicional) {
  return CONDICIONALES_PERFIL.filter((c) => c.grupo === grupo);
}

/** Normaliza lista de códigos (uppercase, únicos, ordenados). */
export function normalizarCodigosCondicion(codigos: unknown): string[] {
  if (!Array.isArray(codigos)) return [];
  const set = new Set<string>();
  for (const c of codigos) {
    const s = String(c || '')
      .trim()
      .toUpperCase();
    if (s) set.add(s);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function normalizarCondicionesItem(
  raw: unknown
): CondicionesItemPerfil {
  if (!raw || typeof raw !== 'object') {
    return { codigos: [], nota: null };
  }
  const obj = raw as { codigos?: unknown; nota?: unknown };
  const codigos = normalizarCodigosCondicion(obj.codigos);
  const notaRaw = obj.nota != null ? String(obj.nota).trim() : '';
  return {
    codigos,
    nota: notaRaw ? notaRaw.slice(0, 240) : null,
  };
}

/**
 * Clave de identidad perfil+tipo+condicionales.
 * Vacío de códigos = perfil “base” (sin condicional).
 */
export function perfilCondKey(
  perfilId: number | string | null | undefined,
  tipoEmo: string | null | undefined,
  codigos?: string[] | null
): string {
  const id = perfilId != null && Number(perfilId) > 0 ? String(Number(perfilId)) : '0';
  const tipo = String(tipoEmo || '')
    .trim()
    .toUpperCase() || '—';
  const firma = normalizarCodigosCondicion(codigos || []).join(',');
  return `${id}|${tipo}|${firma}`;
}

/** Firma corta solo de códigos (para item_key en pedido). */
export function firmaCondiciones(codigos?: string[] | null): string {
  const n = normalizarCodigosCondicion(codigos || []);
  return n.length ? n.join(',') : '';
}

export function labelsCondiciones(codigos?: string[] | null): string[] {
  return normalizarCodigosCondicion(codigos || []).map(labelCondicional);
}

export function edadDesdeFechaNacimiento(iso?: string | null): number | null {
  const raw = String(iso || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split('-').map((x) => Number(x));
  if (!y || !m || !d) return null;
  const hoy = new Date();
  let edad = hoy.getFullYear() - y;
  const mes = hoy.getMonth() + 1;
  if (mes < m || (mes === m && hoy.getDate() < d)) edad -= 1;
  return edad >= 0 && edad < 150 ? edad : null;
}

/**
 * Aviso suave si las condicionales del perfil no encajan con sexo/edad del paciente.
 * Vacío = compatible o datos insuficientes para juzgar.
 */
export function avisoIncompatibilidadCondicionesPaciente(
  condiciones: CondicionesItemPerfil | null | undefined,
  paciente: {
    sexo?: 'HOMBRE' | 'MUJER' | null;
    fecha_nacimiento?: string | null;
  }
): string | null {
  const codigos = normalizarCondicionesItem(condiciones).codigos;
  if (codigos.length === 0) return null;

  if (paciente.sexo === 'HOMBRE' && codigos.includes('MUJER')) {
    return 'Este perfil es solo para mujeres y el trabajador está marcado como hombre.';
  }
  if (paciente.sexo === 'MUJER' && codigos.includes('HOMBRE')) {
    return 'Este perfil es solo para hombres y el trabajador está marcado como mujer.';
  }

  const edad = edadDesdeFechaNacimiento(paciente.fecha_nacimiento);
  if (edad == null) return null;

  for (const c of codigos) {
    const edadCond = parseEdadDesdeCodigo(c);
    if (!edadCond) continue;
    if (edadCond.op === 'GE' && edad < edadCond.n) {
      return `Este perfil es para mayores de ${edadCond.n} años y el trabajador tiene ${edad}.`;
    }
    if (edadCond.op === 'LE' && edad > edadCond.n) {
      return `Este perfil es para menores de ${edadCond.n} años y el trabajador tiene ${edad}.`;
    }
  }
  return null;
}

export function resumenCondiciones(condiciones?: CondicionesItemPerfil | null): string {
  const c = normalizarCondicionesItem(condiciones);
  if (c.codigos.length === 0) return 'Sin condicional';
  const labels = labelsCondiciones(c.codigos);
  const base = labels.join(' · ');
  return c.nota ? `${base} (${c.nota})` : base;
}

/**
 * Al toggle: MUJER/HOMBRE se excluyen mutuamente.
 * EDAD_* se maneja con setEdadEnCodigos (rango GE+LE).
 */
export function toggleCodigoCondicional(
  actuales: string[],
  codigo: string
): string[] {
  const code = String(codigo || '')
    .trim()
    .toUpperCase();
  if (!code) return normalizarCodigosCondicion(actuales);
  if (code.startsWith('EDAD_')) {
    const edad = parseEdadDesdeCodigo(code);
    if (!edad) return normalizarCodigosCondicion(actuales);
    const { ge, le } = parseRangoEdadDesdeCodigos(actuales);
    const ya =
      (edad.op === 'GE' && ge === edad.n) || (edad.op === 'LE' && le === edad.n);
    return setEdadEnCodigos(actuales, edad.op, ya ? null : edad.n);
  }
  const set = new Set(normalizarCodigosCondicion(actuales));
  if (set.has(code)) {
    set.delete(code);
    return [...set].sort((a, b) => a.localeCompare(b));
  }
  if (code === 'MUJER' || code === 'HOMBRE') {
    set.delete('MUJER');
    set.delete('HOMBRE');
  }
  set.add(code);
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** Deriva sexo/edad/flag desde la lista de códigos (para persistir columnas legacy). */
export function condicionesAColumnasLegacy(codigos: string[]): {
  sexo_aplicable: 'AMBOS' | 'HOMBRE' | 'MUJER';
  edad_minima: number | null;
  edad_maxima: number | null;
  es_condicional: boolean;
} {
  const set = new Set(codigos.map((c) => String(c || '').toUpperCase()));
  let sexo_aplicable: 'AMBOS' | 'HOMBRE' | 'MUJER' = 'AMBOS';
  if (set.has('MUJER') || set.has('EMBARAZO')) sexo_aplicable = 'MUJER';
  else if (set.has('HOMBRE')) sexo_aplicable = 'HOMBRE';

  let edad_minima: number | null = null;
  let edad_maxima: number | null = null;
  for (const c of set) {
    const edad = parseEdadDesdeCodigo(c);
    if (!edad) continue;
    if (edad.op === 'GE') edad_minima = edad.n;
    if (edad.op === 'LE') edad_maxima = edad.n;
  }

  const es_condicional =
    set.size > 0 &&
    !(set.size === 1 && (set.has('MUJER') || set.has('HOMBRE')) && !set.has('EMBARAZO'));

  return {
    sexo_aplicable,
    edad_minima,
    edad_maxima,
    es_condicional: es_condicional || set.has('EMBARAZO') || set.has('OTRO') || set.size > 1,
  };
}

/** Interpreta filas legacy hacia códigos de condicional. */
export function columnasLegacyACondiciones(row: {
  sexo_aplicable?: string | null;
  edad_minima?: number | null;
  edad_maxima?: number | null;
  es_condicional?: number | boolean | null;
  condiciones_json?: unknown;
}): string[] {
  const fromJson = parseCondicionesJson(row.condiciones_json);
  if (fromJson.length) return fromJson;

  const out: string[] = [];
  const sexo = String(row.sexo_aplicable || 'AMBOS').toUpperCase();
  if (sexo === 'MUJER') out.push('MUJER');
  if (sexo === 'HOMBRE') out.push('HOMBRE');
  const emin = row.edad_minima != null ? Number(row.edad_minima) : null;
  if (Number.isFinite(emin) && (emin as number) > 0) {
    const code = codigoEdadCondicional('GE', emin as number);
    if (code) out.push(code);
  }
  const emax = row.edad_maxima != null ? Number(row.edad_maxima) : null;
  if (Number.isFinite(emax) && (emax as number) > 0) {
    const code = codigoEdadCondicional('LE', emax as number);
    if (code) out.push(code);
  }
  if (row.es_condicional && out.length === 0) out.push('OTRO');
  return out;
}

function parseCondicionesJson(raw: unknown): string[] {
  if (raw == null) return [];
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (Array.isArray(parsed)) {
    return parsed.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean);
  }
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { codigos?: unknown }).codigos)) {
    return ((parsed as { codigos: unknown[] }).codigos)
      .map((x) => String(x || '').trim().toUpperCase())
      .filter(Boolean);
  }
  return [];
}

/** Normaliza texto de propuesta/protocolo para matching de condicionales. */
function normalizarTextoCondicional(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Infiere condicionales de perfil desde el nombre y/o notas del archivo
 * (p. ej. "Básico (Mujeres)", "Sexo: Varones", "Personas >= 45 años",
 * "Sólo a diabéticos", "Opcional (varones >= 45 años)").
 *
 * Solo mira identidad del perfil (nombre/notas), no nombres de exámenes
 * internos: un ECG "mayores de 45" dentro de un perfil base no convierte
 * todo el perfil en variante condicional.
 */
export function inferirCondicionesDesdeTexto(
  nombre?: string | null,
  notas?: string | null
): CondicionesItemPerfil {
  const text = normalizarTextoCondicional(`${nombre || ''} · ${notas || ''}`);
  if (!text) return { codigos: [], nota: null };

  const codigos: string[] = [];
  let notaExtra: string | null = null;

  const mencionaMujer =
    /\bmujeres?\b/.test(text) ||
    /\bdamas?\b/.test(text) ||
    /\bfemenin[oa]s?\b/.test(text) ||
    /\(\s*mujeres?\s*\)/.test(text) ||
    /sexo\s*:\s*mujeres?/.test(text);
  const mencionaHombre =
    /\b(varones?|hombres?)\b/.test(text) ||
    /\bmasculin[oa]s?\b/.test(text) ||
    /\(\s*(varones?|hombres?)\s*\)/.test(text) ||
    /sexo\s*:\s*(varones?|hombres?)/.test(text);

  // Si aparecen ambos (texto genérico), no forzar sexo.
  if (mencionaMujer && !mencionaHombre) codigos.push('MUJER');
  if (mencionaHombre && !mencionaMujer) codigos.push('HOMBRE');

  if (/edad\s+fertil/.test(text)) {
    if (!codigos.includes('MUJER')) codigos.push('MUJER');
    notaExtra = 'Edad fértil';
  }

  const geNums = new Set<number>();
  const leNums = new Set<number>();
  // Edad: exigir "años/anos" o la palabra "mayores/menores" para no confundir
  // umbrales clínicos (p. ej. "Score Framingham >=10%" o "IMC >=35").
  const reGe = /(?:mayores?(?:\s+de)?\s*(\d{1,3})(?:\s*(?:a[nñ]os?))?|(?:>=|≥)\s*(\d{1,3})\s*(?:a[nñ]os?))/g;
  const reGeAlt =
    /(?:personas?|trabajadores?|personal)\s+mayores?\s+(\d{1,3})(?:\s*(?:a[nñ]os?))?/g;
  const reLe =
    /(?:menores?(?:\s+de)?\s*(\d{1,3})(?:\s*(?:a[nñ]os?))?|(?:<=|≤)\s*(\d{1,3})\s*(?:a[nñ]os?))/g;
  for (const re of [reGe, reGeAlt]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) != null) {
      const n = Number(m[1] || m[2]);
      if (Number.isFinite(n) && n >= 1 && n <= 120) geNums.add(Math.round(n));
    }
  }
  reLe.lastIndex = 0;
  let mLe: RegExpExecArray | null;
  while ((mLe = reLe.exec(text)) != null) {
    const n = Number(mLe[1] || mLe[2]);
    if (Number.isFinite(n) && n >= 1 && n <= 120) leNums.add(Math.round(n));
  }
  // Si hay varios umbrales, nos quedamos con el más frecuente en propuestas (uno solo).
  if (geNums.size > 0) {
    const n = [...geNums].sort((a, b) => a - b)[0]!;
    const c = codigoEdadCondicional('GE', n);
    if (c) codigos.push(c);
  }
  if (leNums.size > 0) {
    const n = [...leNums].sort((a, b) => a - b)[0]!;
    const c = codigoEdadCondicional('LE', n);
    if (c) codigos.push(c);
  }

  if (/\bdiabet/.test(text)) codigos.push('DIABETES');
  if (/\bembaraz|\bpregnost/.test(text)) codigos.push('EMBARAZO');
  if (/\bhiperten/.test(text)) codigos.push('HIPERTENSION');
  if (/\basma\b/.test(text)) codigos.push('ASMA');
  if (/\bcardiovascular\b|\bcardiopat/.test(text)) codigos.push('CARDIOVASCULAR');
  if (/\bobesidad\b|\bimc\s*(?:>=|>|≥)\s*3\d/.test(text)) codigos.push('OBESIDAD');
  if (/\bepile/.test(text)) codigos.push('EPILEPSIA');

  // Marcas "opcional (...)" u "otro" genérico: si no hubo códigos concretos
  // pero el nombre declara una condición libre, conservar como OTRO+nota.
  if (
    codigos.length === 0 &&
    (/^opcional\b/.test(text) ||
      /\bcondicional(es)?\b/.test(text) ||
      /\bsolo\s+a\b/.test(text) ||
      /\bsolo\s+para\b/.test(text))
  ) {
    const fuente = String(nombre || notas || '').trim();
    if (fuente) {
      codigos.push('OTRO');
      notaExtra = fuente.slice(0, 240);
    }
  }

  return normalizarCondicionesItem({
    codigos,
    nota: notaExtra,
  });
}

/** Perfiles-cajón cuyo nombre no describe la condición, pero sí sus exámenes. */
function esPerfilCuboCondicional(nombre: string): boolean {
  const n = normalizarTextoCondicional(nombre);
  return (
    /evaluacion(es)?\s+condicional/.test(n) ||
    /examenes?\s+condicional/.test(n) ||
    /evaluacion(es)?\s+adicional/.test(n) ||
    /examenes?\s+adicional/.test(n)
  );
}

/**
 * Inferencia para un ítem de perfil de propuesta: nombre/notas, y si es un
 * bloque "condicionales/adicionales", también los nombres de exámenes.
 */
export function inferirCondicionesDesdePerfil(
  nombre?: string | null,
  notas?: string | null,
  examenesNombres?: Array<string | null | undefined> | null
): CondicionesItemPerfil {
  const base = inferirCondicionesDesdeTexto(nombre, notas);
  const soloOtro =
    base.codigos.length === 1 && base.codigos[0] === 'OTRO' && Boolean(base.nota);
  const tieneCondicionClara = base.codigos.some((c) => c !== 'OTRO');
  if (tieneCondicionClara) return base;

  const esCubo =
    esPerfilCuboCondicional(nombre || '') || esPerfilCuboCondicional(notas || '');
  if (!esCubo) return base;

  const merged = new Set<string>();
  let nota: string | null = soloOtro ? null : base.nota;
  for (const ex of examenesNombres || []) {
    const c = inferirCondicionesDesdeTexto(ex, null);
    for (const code of c.codigos) {
      if (code !== 'OTRO') merged.add(code);
    }
    if (!nota && c.nota) nota = c.nota;
  }
  if (merged.size === 0) return base;
  return normalizarCondicionesItem({ codigos: [...merged], nota });
}
