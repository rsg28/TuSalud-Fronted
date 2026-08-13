/**
 * Construcción y agrupación de ítems para «Revisar cotización».
 * Agrupa exámenes bajo su perfil EMO de origen; el resto va en «adicionales».
 */

import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { getTipoItem, isPerfil, labelTipoEmo, type TipoEmo } from '@/lib/items';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import { normalizarTextoExamenImport } from '@/utils/parseEmpleadosFile';

export type EmpleadoCotizacionInput = {
  examenes_asignados: number[];
  /** Exámenes añadidos individualmente (paso 3 o columna adicionales del archivo). */
  examenes_adicionales_ids?: number[];
  /**
   * Exámenes aportados por cada perfil EMO en el paso 3.
   * Clave: `${emo_perfil_id}:${tipoEmo}` → IDs congelados al aplicar el perfil.
   */
  examenes_por_perfil?: Record<string, number[]>;
  perfiles_aplicados?: Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: TipoEmo }>;
  perfil_nombre?: string;
  emo_tipo?: TipoEmo;
  emo_perfil_id?: number | null;
  precios_por_examen?: { nombre: string; precio: number }[];
  precio_total_sugerido?: number | null;
};

type ExamenConocido = { id: number; nombre: string; precio: number };

/** Variante de un mismo nombre de perfil (distinto tipo EMO y/o perfil_id). */
export type VariantePerfilCotizacion = {
  key: string;
  perfilId: number | null;
  tipoEmo: TipoEmo | null;
  indicesPerfil: number[];
  indicesExamenes: number[];
  indices: number[];
};

export type GrupoPerfilCotizacion = {
  /** Clave por nombre normalizado (mismo nombre + varios tipos EMO → un bloque). */
  key: string;
  nombre: string;
  /** Variantes (PREOC / ANUAL / …) dentro del bloque. */
  variantes: VariantePerfilCotizacion[];
  /** Tipos EMO presentes, ordenados. */
  tiposEmo: TipoEmo[];
  /** Primera variante (compat UI legada). */
  perfilId: number | null;
  /** Null si hay más de un tipo EMO en el bloque. */
  tipoEmo: TipoEmo | null;
  /** Índices de líneas tipo PERFIL (paquete por paciente). */
  indicesPerfil: number[];
  /** Índices de exámenes incluidos en el perfil. */
  indicesExamenes: number[];
  /** Todos los índices del grupo (perfil + exámenes). */
  indices: number[];
};

const TIPO_EMO_ORDEN_UI: TipoEmo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

function normalizarNombrePerfilGrupo(nombre: string): string {
  return (nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function ordenarTiposEmo(tipos: Iterable<TipoEmo | null | undefined>): TipoEmo[] {
  const set = new Set<TipoEmo>();
  for (const t of tipos) {
    if (t) set.add(t);
  }
  const ordenados = TIPO_EMO_ORDEN_UI.filter((t) => set.has(t));
  for (const t of set) {
    if (!ordenados.includes(t)) ordenados.push(t);
  }
  return ordenados;
}

/** Perfiles de catálogo aplicados a un paciente (array + campos legacy). */
export function perfilesCatalogoDeEmpleado(
  emp: EmpleadoCotizacionInput
): Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: TipoEmo }> {
  const base = [...(emp.perfiles_aplicados ?? [])];
  if (
    emp.emo_perfil_id != null &&
    emp.emo_tipo &&
    !base.some((x) => x.emo_perfil_id === emp.emo_perfil_id && x.emo_tipo === emp.emo_tipo)
  ) {
    base.push({
      emo_perfil_id: emp.emo_perfil_id,
      perfil_nombre: emp.perfil_nombre ?? `Perfil ${emp.emo_perfil_id}`,
      emo_tipo: emp.emo_tipo,
    });
  }
  return base;
}

/** Clave estable perfil+tipo (misma que en el paso 3 del pedido). */
export function clavePerfilEmoCatalogo(
  perfilId: number,
  tipoEmo: TipoEmo | string | null | undefined
): string {
  return `${perfilId}:${String(tipoEmo ?? 'PREOC').trim().toUpperCase()}`;
}

/** Unión de exámenes registrados bajo algún perfil del paciente (paso 3). */
export function unionExamenesPerfilDeEmpleado(emp: EmpleadoCotizacionInput): Set<number> {
  const union = new Set<number>();
  for (const p of perfilesCatalogoDeEmpleado(emp).filter((x) => x.emo_perfil_id)) {
    for (const exId of examenesPerfilDeEmpleado(emp, p.emo_perfil_id, p.emo_tipo)) {
      union.add(exId);
    }
  }
  /** Ids congelados al aplicar perfil (respaldo si falla la clave). */
  for (const exId of Object.values(emp.examenes_por_perfil ?? {}).flat()) {
    if (emp.examenes_asignados.includes(exId)) union.add(exId);
  }
  return union;
}

type ExamenConocidoMin = { nombre?: string };

/** Todos los IDs registrados en `examenes_por_perfil` (sin filtrar asignados). */
export function idsRegistradosEnExamenesPorPerfil(emp: EmpleadoCotizacionInput): number[] {
  return Object.values(emp.examenes_por_perfil ?? {}).flat();
}

/**
 * ¿El examen pertenece al perfil del paciente?
 * Por ID en `examenes_por_perfil` / unión, o por mismo nombre (columna adicionales duplicada).
 */
export function examenPerteneceAlPerfil(
  emp: EmpleadoCotizacionInput,
  examenId: number,
  examenesConocidos?: Record<number, ExamenConocidoMin>
): boolean {
  if (!emp.examenes_asignados.includes(examenId)) return false;
  if (unionExamenesPerfilDeEmpleado(emp).has(examenId)) return true;
  const flat = idsRegistradosEnExamenesPorPerfil(emp);
  if (flat.includes(examenId)) return true;
  if (!examenesConocidos) return false;
  const nom = examenesConocidos[examenId]?.nombre;
  if (!nom?.trim()) return false;
  const norm = normalizarNombreExamen(nom);
  for (const pid of flat) {
    const pn = examenesConocidos[pid]?.nombre;
    if (pn && normalizarNombreExamen(pn) === norm) return true;
  }
  return false;
}

/**
 * Regla única perfil vs adicional:
 * - Marcado adicional en paso 3/archivo Y sigue asignado Y NO está en ningún perfil → adicional.
 * - Si el adicional también está en el perfil (mismo ID o mismo nombre) → se ignora.
 */
export function esExamenAdicionalEfectivo(
  emp: EmpleadoCotizacionInput,
  examenId: number,
  examenesConocidos?: Record<number, ExamenConocidoMin>
): boolean {
  if (!emp.examenes_asignados.includes(examenId)) return false;
  if (examenPerteneceAlPerfil(emp, examenId, examenesConocidos)) return false;
  const flagged = emp.examenes_adicionales_ids ?? [];
  if (flagged.length > 0) {
    return flagged.includes(examenId);
  }
  /** Pedidos legacy sin bandera explícita: todo lo asignado fuera del perfil. */
  return true;
}

/** Limpia `examenes_adicionales_ids`: quita los que ya están en el perfil (ID o nombre). */
export function sanitizarExamenesAdicionalesIds(
  emp: EmpleadoCotizacionInput,
  examenesConocidos?: Record<number, ExamenConocidoMin>
): number[] {
  return (emp.examenes_adicionales_ids ?? []).filter(
    (id) =>
      emp.examenes_asignados.includes(id) &&
      !examenPerteneceAlPerfil(emp, id, examenesConocidos)
  );
}

/** IDs de exámenes adicionales efectivos (con la regla de solapamiento perfil > adicional). */
export function examenesAdicionalesEfectivosDeEmpleado(
  emp: EmpleadoCotizacionInput,
  examenesConocidos?: Record<number, ExamenConocidoMin>
): number[] {
  const flagged = emp.examenes_adicionales_ids ?? [];
  if (flagged.length > 0) {
    return flagged.filter(
      (id) =>
        emp.examenes_asignados.includes(id) &&
        !examenPerteneceAlPerfil(emp, id, examenesConocidos)
    );
  }
  const delPerfil = unionExamenesPerfilDeEmpleado(emp);
  return emp.examenes_asignados.filter((id) => !delPerfil.has(id));
}

/**
 * Exámenes que el paso 3 registró bajo un perfil concreto.
 * Solo devuelve IDs que siguen en `examenes_asignados` del paciente.
 */
function idsExamenesPerfilAlmacenados(
  emp: EmpleadoCotizacionInput,
  perfilId: number,
  tipoEmo: TipoEmo
): number[] | undefined {
  const key = clavePerfilEmoCatalogo(perfilId, tipoEmo);
  const direct = emp.examenes_por_perfil?.[key];
  if (direct?.length) return direct;
  for (const [k, v] of Object.entries(emp.examenes_por_perfil ?? {})) {
    const sep = k.indexOf(':');
    if (sep <= 0 || !v?.length) continue;
    const pid = Number(k.slice(0, sep));
    const tipo = k.slice(sep + 1).trim().toUpperCase();
    if (pid === perfilId && tipo === String(tipoEmo).trim().toUpperCase()) return v;
  }
  return undefined;
}

export function examenesPerfilDeEmpleado(
  emp: EmpleadoCotizacionInput,
  perfilId: number,
  tipoEmo: TipoEmo
): number[] {
  const stored = idsExamenesPerfilAlmacenados(emp, perfilId, tipoEmo);
  if (stored?.length) {
    const asignados = new Set(emp.examenes_asignados);
    return stored.filter((id) => asignados.has(id));
  }
  return [];
}

function normalizarNombreExamen(s: string): string {
  return normalizarTextoExamenImport(s);
}

function normalizarParaComparacion(s: string): string {
  return normalizarNombreExamen(s);
}

/** True si el paciente tiene perfil resuelto pero falta `examenes_por_perfil` con catálogo. */
export function empleadoNecesitaSnapshotPerfil(emp: EmpleadoCotizacionInput): boolean {
  const perfiles = perfilesCatalogoDeEmpleado(emp).filter((p) => p.emo_perfil_id);
  if (!perfiles.length || !(emp.examenes_asignados?.length ?? 0)) return false;
  return perfiles.some(
    (p) => !idsExamenesPerfilAlmacenados(emp, p.emo_perfil_id, p.emo_tipo)?.length
  );
}

function resolverPrecioFinal(
  exId: number,
  nombreExamen: string,
  _precioBase: number,
  empleados: EmpleadoCotizacionInput[]
): number {
  /** Sin precios en el archivo importado → 0. El catálogo queda solo en `precio_base` (botón restablecer). */
  let precioFinal = 0;
  const empConPrecio = empleados.find(
    (e) =>
      e.examenes_asignados.includes(exId) &&
      ((e.precios_por_examen?.length ?? 0) > 0 || e.precio_total_sugerido != null)
  );
  if (empConPrecio?.precios_por_examen?.length) {
    const item = empConPrecio.precios_por_examen.find(
      (p) => normalizarParaComparacion(p.nombre) === normalizarParaComparacion(nombreExamen)
    );
    if (item) precioFinal = item.precio;
  } else if (
    empConPrecio?.precio_total_sugerido != null &&
    empConPrecio.examenes_asignados.length === 1
  ) {
    precioFinal = empConPrecio.precio_total_sugerido;
  } else if (
    empConPrecio?.precio_total_sugerido != null &&
    empConPrecio.examenes_asignados.length > 1
  ) {
    precioFinal = empConPrecio.precio_total_sugerido / empConPrecio.examenes_asignados.length;
  }
  return precioFinal;
}

export type ObtenerExamenesPerfilFn = (
  perfilId: number,
  tipoEmo: TipoEmo
) => Promise<Array<{ examen_id: number }>>;

function crearCacheIdsPerfil(
  obtenerExamenesPorTipo: ObtenerExamenesPerfilFn,
  cache?: Map<string, Set<number>>
) {
  const cacheIdsPerfil = cache ?? new Map<string, Set<number>>();
  const idsDePerfil = async (perfilId: number, tipoEmo: TipoEmo): Promise<Set<number>> => {
    const k = `${perfilId}:${tipoEmo}`;
    if (cacheIdsPerfil.has(k)) return cacheIdsPerfil.get(k)!;
    try {
      const lista = await obtenerExamenesPorTipo(perfilId, tipoEmo);
      const set = new Set(lista.map((x) => x.examen_id));
      cacheIdsPerfil.set(k, set);
      return set;
    } catch {
      const vacio = new Set<number>();
      cacheIdsPerfil.set(k, vacio);
      return vacio;
    }
  };
  return { cacheIdsPerfil, idsDePerfil };
}

/**
 * Unión de exámenes definidos en el catálogo de los perfiles EMO del paciente.
 * Si un examen está aquí y también en «evaluaciones adicionales», cuenta solo como perfil.
 */
export async function idsExamenesCatalogoPerfilesPaciente(
  input: EmpleadoCotizacionInput,
  obtenerExamenesPorTipo: ObtenerExamenesPerfilFn,
  cache?: Map<string, Set<number>>
): Promise<Set<number>> {
  const { idsDePerfil } = crearCacheIdsPerfil(obtenerExamenesPorTipo, cache);
  const cubiertos = new Set<number>();
  for (const p of perfilesCatalogoDeEmpleado(input).filter((x) => x.emo_perfil_id)) {
    const idsPerfil = await idsDePerfil(p.emo_perfil_id, p.emo_tipo);
    for (const id of idsPerfil) cubiertos.add(id);
  }
  return cubiertos;
}

/** Alias: exámenes del paciente que NO son adicionales (pertenecen al catálogo de sus perfiles). */
export async function idsExamenesDePerfilesPaciente(
  input: EmpleadoCotizacionInput,
  obtenerExamenesPorTipo: ObtenerExamenesPerfilFn,
  cache?: Map<string, Set<number>>
): Promise<Set<number>> {
  return idsExamenesCatalogoPerfilesPaciente(input, obtenerExamenesPorTipo, cache);
}

/** Examen asignado al paciente que no está en el catálogo de ninguno de sus perfiles. */
export function esExamenAdicionalParaPaciente(
  examenId: number,
  catalogoPerfiles: Set<number>
): boolean {
  return !catalogoPerfiles.has(examenId);
}

/**
 * Regla única para la etiqueta «Adicional» en vista Personas:
 * - Si el examen pertenece al catálogo de un perfil del paciente → nunca adicional.
 * - Si ya se marcó como no adicional (p. ej. enriquecimiento por catálogo) → conservar.
 */
/** Origen perfil/adicional congelado en el paciente (wizard paso 2, import, API paso 3). */
export function flagsOrigenExamenPacienteVista(
  p: PacienteFacturaVista,
  examenId: number
): { marcadoEnPerfilPaciente: boolean; marcadoAdicionalPaciente: boolean } {
  const idsPerfil = new Set(
    Object.values(p.examenes_por_perfil ?? {})
      .flat()
      .map(Number)
      .filter((id) => Number.isFinite(id) && id > 0)
  );
  const enPerfil = idsPerfil.has(examenId);
  const enAdicionales = (p.examenes_adicionales_ids ?? []).includes(examenId);
  return {
    marcadoEnPerfilPaciente: enPerfil,
    marcadoAdicionalPaciente: enAdicionales && !enPerfil,
  };
}

export function resolverEsAdicionalVistaPersonas(opts: {
  perteneceAPerfilDelPaciente: boolean;
  esAdicionalPrevio?: boolean;
  agregarComoAdicionalDesdeCotizacion?: boolean;
  marcadoEnPerfilPaciente?: boolean;
  marcadoAdicionalPaciente?: boolean;
}): boolean {
  if (opts.marcadoEnPerfilPaciente) return false;
  if (opts.esAdicionalPrevio === true) return true;
  if (opts.esAdicionalPrevio === false) return false;
  if (opts.marcadoAdicionalPaciente) return true;
  if (opts.perteneceAPerfilDelPaciente) return false;
  return opts.agregarComoAdicionalDesdeCotizacion === true;
}

/** Marca `es_adicional` en vista Personas: perfil (paso 3) vs individual. */
export async function enriquecerPacientesConExamenesAdicionales(
  pacientes: PacienteFacturaVista[],
  _obtenerExamenesPorTipo?: ObtenerExamenesPerfilFn
): Promise<PacienteFacturaVista[]> {
  return pacientes.map((p) => {
    const examIds = (p.examenes ?? []).map((e) => e.examen_id);
    const input: EmpleadoCotizacionInput = {
      examenes_asignados: examIds,
      examenes_adicionales_ids: p.examenes_adicionales_ids,
      examenes_por_perfil: p.examenes_por_perfil,
      perfiles_aplicados: (p.perfiles_aplicados ?? [])
        .map((pr) => ({
          emo_perfil_id: Number(pr.emo_perfil_id),
          perfil_nombre: String(pr.perfil_nombre ?? ''),
          emo_tipo: (pr.emo_tipo ?? 'PREOC') as TipoEmo,
        }))
        .filter((x) => Number.isFinite(x.emo_perfil_id) && x.emo_perfil_id > 0),
      emo_perfil_id: p.emo_perfil_id ?? null,
      emo_tipo: (p.emo_tipo as TipoEmo) ?? undefined,
    };
    const conocidos: Record<number, ExamenConocidoMin> = {};
    for (const ex of p.examenes ?? []) {
      if (ex.nombre) conocidos[ex.examen_id] = { nombre: ex.nombre };
    }
    return {
      ...p,
      examenes: (p.examenes ?? []).map((ex) => ({
        ...ex,
        es_adicional: esExamenAdicionalEfectivo(input, ex.examen_id, conocidos),
      })),
    };
  });
}

/**
 * Arma ítems de cotización leyendo el paso 3:
 * - exámenes en `examenes_por_perfil` → bloque del perfil;
 * - exámenes con bandera adicional (`examenes_adicionales_ids`) fuera del perfil → «Exámenes adicionales»;
 * - si un adicional también está en el perfil → se ignora (solo cuenta el perfil).
 */
export async function buildPreviewItemsFromEmpleados(
  empleados: EmpleadoCotizacionInput[],
  examenesConocidos: Record<number, ExamenConocido>,
  _obtenerExamenesPorTipo?: ObtenerExamenesPerfilFn
): Promise<PreviewCotizacionItem[]> {
  type MetaPerfil = { perfilId: number; perfilNombre: string; tipoEmo: TipoEmo };
  const perfilBuckets = new Map<string, Map<number, { cantidad: number; meta: MetaPerfil }>>();
  const extraBucket = new Map<number, number>();

  for (const emp of empleados) {
    const enPerfil = new Set<number>();
    const perfilesEmp = perfilesCatalogoDeEmpleado(emp).filter((p) => p.emo_perfil_id);

    for (const p of perfilesEmp) {
      const examIds = examenesPerfilDeEmpleado(emp, p.emo_perfil_id, p.emo_tipo);
      const bucketKey = `perfil:${p.emo_perfil_id}:${p.emo_tipo}`;
      let bucket = perfilBuckets.get(bucketKey);
      if (!bucket) {
        bucket = new Map();
        perfilBuckets.set(bucketKey, bucket);
      }
      for (const exId of examIds) {
        enPerfil.add(exId);
        const prev = bucket.get(exId);
        bucket.set(exId, {
          cantidad: (prev?.cantidad ?? 0) + 1,
          meta: {
            perfilId: p.emo_perfil_id,
            perfilNombre: p.perfil_nombre,
            tipoEmo: p.emo_tipo,
          },
        });
      }
    }

    for (const exId of examenesAdicionalesEfectivosDeEmpleado(emp, examenesConocidos)) {
      extraBucket.set(exId, (extraBucket.get(exId) ?? 0) + 1);
    }
  }

  const items: PreviewCotizacionItem[] = [];

  /** Solo exámenes bajo cada perfil (sin línea PERFIL duplicada); el encabezado del grupo es el perfil. */
  const perfilKeysOrdenados = [...perfilBuckets.keys()].sort((a, b) => {
    const na = perfilBuckets.get(a)?.values().next().value?.meta.perfilNombre ?? a;
    const nb = perfilBuckets.get(b)?.values().next().value?.meta.perfilNombre ?? b;
    return na.localeCompare(nb, 'es');
  });

  for (const bucketKey of perfilKeysOrdenados) {
    const bucket = perfilBuckets.get(bucketKey);
    if (!bucket) continue;
    const examIds = [...bucket.keys()].sort((a, b) => a - b);
    for (const exId of examIds) {
      const { cantidad, meta } = bucket.get(exId)!;
      const ex = examenesConocidos[exId];
      const nombre = ex?.nombre ?? `Examen ${exId}`;
      const precioBase = ex?.precio ?? 0;
      items.push({
        examen_id: exId,
        nombre,
        cantidad,
        precio_base: precioBase,
        precio_final: resolverPrecioFinal(exId, nombre, precioBase, empleados),
        tipo_item: 'EXAMEN',
        perfil_origen_id: meta.perfilId,
        perfil_origen_nombre: meta.perfilNombre,
        perfil_origen_tipo_emo: meta.tipoEmo,
      });
    }
  }

  const extraIds = [...extraBucket.keys()].sort((a, b) => a - b);
  for (const exId of extraIds) {
    const cantidad = extraBucket.get(exId)!;
    const ex = examenesConocidos[exId];
    const nombre = ex?.nombre ?? `Examen ${exId}`;
    const precioBase = ex?.precio ?? 0;
    items.push({
      examen_id: exId,
      nombre,
      cantidad,
      precio_base: precioBase,
      precio_final: resolverPrecioFinal(exId, nombre, precioBase, empleados),
      tipo_item: 'EXAMEN',
    });
  }

  return items;
}

function claveVariantePerfil(
  perfilId: number | null,
  tipoEmo: TipoEmo | null | undefined
): string {
  return `perfil:${perfilId ?? 'local'}:${tipoEmo ?? 'PREOC'}`;
}

function asegurarVariante(
  g: GrupoPerfilCotizacion,
  seed: { perfilId: number | null; tipoEmo: TipoEmo | null }
): VariantePerfilCotizacion {
  const vKey = claveVariantePerfil(seed.perfilId, seed.tipoEmo);
  let v = g.variantes.find((x) => x.key === vKey);
  if (!v) {
    v = {
      key: vKey,
      perfilId: seed.perfilId,
      tipoEmo: seed.tipoEmo,
      indicesPerfil: [],
      indicesExamenes: [],
      indices: [],
    };
    g.variantes.push(v);
  }
  return v;
}

function asegurarGrupoPorNombre(
  mapPerfil: Map<string, GrupoPerfilCotizacion>,
  seed: { nombre: string; perfilId: number | null; tipoEmo: TipoEmo | null }
): GrupoPerfilCotizacion {
  const key = `nombre:${normalizarNombrePerfilGrupo(seed.nombre) || `id-${seed.perfilId ?? 'local'}`}`;
  let g = mapPerfil.get(key);
  if (!g) {
    g = {
      key,
      nombre: seed.nombre,
      variantes: [],
      tiposEmo: [],
      perfilId: seed.perfilId,
      tipoEmo: seed.tipoEmo,
      indicesPerfil: [],
      indicesExamenes: [],
      indices: [],
    };
    mapPerfil.set(key, g);
  }
  return g;
}

/**
 * Agrupa ítems por nombre de perfil: mismo nombre + distintos tipos EMO
 * quedan en un solo bloque con variantes. Exámenes sin perfil van a extras.
 * Shells PERFIL sin perfil_id (creados desde cero) van a perfiles, no a extras.
 */
export function agruparPreviewCotizacionItems(items: PreviewCotizacionItem[]): {
  perfiles: GrupoPerfilCotizacion[];
  extras: number[];
} {
  const mapPerfil = new Map<string, GrupoPerfilCotizacion>();
  const extras: number[] = [];

  items.forEach((it, idx) => {
    const esLineaPerfil = getTipoItem(it) === 'PERFIL' || isPerfil(it);
    const perfilId = esLineaPerfil
      ? (it.perfil_id ?? it.perfil_origen_id ?? null)
      : (it.perfil_origen_id ?? null);

    if (perfilId != null && perfilId > 0) {
      const tipoEmo = (esLineaPerfil
        ? it.tipo_emo
        : it.perfil_origen_tipo_emo ?? it.tipo_emo ?? 'PREOC') as TipoEmo;
      const nombre =
        (esLineaPerfil ? it.perfil_nombre ?? it.nombre : it.perfil_origen_nombre) ??
        `Perfil #${perfilId}`;
      const g = asegurarGrupoPorNombre(mapPerfil, { nombre, perfilId, tipoEmo });
      const v = asegurarVariante(g, { perfilId, tipoEmo });
      g.indices.push(idx);
      v.indices.push(idx);
      if (esLineaPerfil) {
        g.indicesPerfil.push(idx);
        v.indicesPerfil.push(idx);
      } else {
        g.indicesExamenes.push(idx);
        v.indicesExamenes.push(idx);
      }
      return;
    }

    // Perfil local / creado desde cero (sin id de catálogo).
    if (esLineaPerfil) {
      const tipoEmo = (it.tipo_emo ?? 'PREOC') as TipoEmo;
      const nombre = (it.perfil_nombre ?? it.nombre ?? 'Perfil').trim() || 'Perfil';
      const g = asegurarGrupoPorNombre(mapPerfil, {
        nombre,
        perfilId: null,
        tipoEmo,
      });
      const v = asegurarVariante(g, { perfilId: null, tipoEmo });
      g.indices.push(idx);
      v.indices.push(idx);
      g.indicesPerfil.push(idx);
      v.indicesPerfil.push(idx);
      return;
    }

    extras.push(idx);
  });

  const perfiles = Array.from(mapPerfil.values())
    .map((g) => {
      g.variantes.sort((a, b) => {
        const ia = TIPO_EMO_ORDEN_UI.indexOf((a.tipoEmo as TipoEmo) || 'PREOC');
        const ib = TIPO_EMO_ORDEN_UI.indexOf((b.tipoEmo as TipoEmo) || 'PREOC');
        const oa = ia < 0 ? 99 : ia;
        const ob = ib < 0 ? 99 : ib;
        if (oa !== ob) return oa - ob;
        return (a.perfilId ?? 0) - (b.perfilId ?? 0);
      });
      g.tiposEmo = ordenarTiposEmo(g.variantes.map((v) => v.tipoEmo));
      g.perfilId = g.variantes[0]?.perfilId ?? g.perfilId;
      g.tipoEmo = g.tiposEmo.length === 1 ? g.tiposEmo[0]! : null;
      return g;
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { perfiles, extras };
}

/**
 * Vista «Lista»: un renglón por examen con la cantidad total entre todos los pacientes.
 * Los ítems internos pueden repetir `examen_id` (p. ej. mismo examen bajo perfiles distintos).
 */
function claveLineaCotizacion(it: {
  examen_id?: number | null;
  perfil_origen_id?: number | null;
  perfil_id?: number | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
  tipo_emo?: TipoEmo | null;
}): string {
  const exId = Number(it.examen_id) || 0;
  const perfilId = it.perfil_origen_id ?? it.perfil_id ?? 0;
  if (!perfilId) return `${exId}|0`;
  const tipo = it.perfil_origen_tipo_emo ?? it.tipo_emo ?? 'PREOC';
  return `${exId}|${perfilId}|${tipo}`;
}

/**
 * Completa la cotización guardada con líneas esperadas desde el pedido actual
 * (todos los perfiles / exámenes de pacientes), conservando precios ya cotizados.
 */
export function mergeItemsCotizacionConPreviewPedido<T extends PreviewCotizacionItem>(
  itemsCot: T[],
  previewPedido: PreviewCotizacionItem[]
): T[] {
  const porClave = new Map<string, T>();
  const precioPorExamen = new Map<number, { precio_final: number; precio_base: number }>();

  for (const it of itemsCot) {
    porClave.set(claveLineaCotizacion(it), it);
    const exId = Number(it.examen_id);
    if (exId > 0 && !precioPorExamen.has(exId)) {
      precioPorExamen.set(exId, {
        precio_final: Number(it.precio_final) || 0,
        precio_base: Number(it.precio_base) || 0,
      });
    }
  }

  const out: T[] = [];
  const seen = new Set<string>();
  /** Líneas planas reutilizadas como precio/cantidad para un perfil — no duplicar al final. */
  const consumidosComoFallback = new Set<string>();
  /** Exámenes que en el pedido actual ya van bajo perfil (no reincorporar «adicional» legacy). */
  const examenesConPerfilEnPedido = new Set<number>();
  for (const pv of previewPedido) {
    if (pv.perfil_origen_id != null && Number(pv.examen_id) > 0) {
      examenesConPerfilEnPedido.add(Number(pv.examen_id));
    }
  }
  const examenesEnPreview = examenesIdsEnPreviewPedido(previewPedido);

  for (const pv of previewPedido) {
    const k = claveLineaCotizacion(pv);
    if (seen.has(k)) continue;
    seen.add(k);

    let existente = porClave.get(k);
    if (!existente && pv.perfil_origen_id) {
      const plano = itemsCot.find(
        (i) =>
          Number(i.examen_id) === Number(pv.examen_id) &&
          !i.perfil_origen_id &&
          !i.perfil_id
      );
      if (plano) {
        existente = plano;
        consumidosComoFallback.add(claveLineaCotizacion(plano));
      }
    }

    const exId = Number(pv.examen_id);
    const precioRef = existente
      ? {
          precio_final: Number(existente.precio_final) || 0,
          precio_base: Number(existente.precio_base) || 0,
        }
      : precioPorExamen.get(exId) ?? {
          precio_final: Number(pv.precio_final) || 0,
          precio_base: Number(pv.precio_base) || 0,
        };

    const merged = {
      ...(existente ?? ({} as T)),
      examen_id: pv.examen_id,
      nombre: existente?.nombre ?? pv.nombre,
      cantidad: pv.cantidad,
      precio_base: precioRef.precio_base,
      precio_final: precioRef.precio_final,
      tipo_item: (pv.tipo_item ?? existente?.tipo_item ?? 'EXAMEN') as T['tipo_item'],
      perfil_origen_id: pv.perfil_origen_id ?? existente?.perfil_origen_id ?? null,
      perfil_origen_nombre: pv.perfil_origen_nombre ?? existente?.perfil_origen_nombre ?? null,
      perfil_origen_tipo_emo:
        pv.perfil_origen_tipo_emo ?? existente?.perfil_origen_tipo_emo ?? null,
      perfil_id: pv.perfil_id ?? existente?.perfil_id ?? null,
      tipo_emo: pv.tipo_emo ?? existente?.tipo_emo ?? null,
    } as T;
    out.push(merged);
  }

  for (const it of itemsCot) {
    const k = claveLineaCotizacion(it);
    if (seen.has(k) || consumidosComoFallback.has(k)) continue;
    const exId = Number(it.examen_id);
    const esAdicionalLegacy =
      exId > 0 &&
      it.perfil_origen_id == null &&
      it.perfil_id == null &&
      examenesConPerfilEnPedido.has(exId);
    if (esAdicionalLegacy) continue;
    /** Línea huérfana en BD: no está en el pedido actual ni como perfil ni adicional. */
    const esHuerfanaSinPedido =
      exId > 0 &&
      it.perfil_origen_id == null &&
      it.perfil_id == null &&
      !examenesEnPreview.has(exId);
    if (esHuerfanaSinPedido) continue;
    out.push(it);
    seen.add(k);
  }

  return out;
}

/** Exámenes presentes en el preview del pedido (perfiles + adicionales reales). */
function examenesIdsEnPreviewPedido(previewPedido: PreviewCotizacionItem[]): Set<number> {
  const ids = new Set<number>();
  for (const pv of previewPedido) {
    const exId = Number(pv.examen_id);
    if (exId > 0) ids.add(exId);
  }
  return ids;
}

/**
 * Deja en «extras» solo exámenes adicionales reales del pedido (sin perfil_origen en preview).
 * Evita mostrar líneas legacy del catálogo que ya no aplican a ningún paciente.
 */
export function filtrarIndicesExtrasDesdePreviewPedido(
  items: PreviewCotizacionItem[],
  indicesExtras: number[],
  previewPedido: PreviewCotizacionItem[]
): number[] {
  if (previewPedido.length === 0) return indicesExtras;
  const adicionalesPreview = new Set(
    previewPedido
      .filter(
        (pv) =>
          pv.perfil_origen_id == null &&
          pv.perfil_id == null &&
          Number(pv.examen_id) > 0
      )
      .map((pv) => Number(pv.examen_id))
  );
  return indicesExtras.filter((idx) => {
    const it = items[idx];
    if (!it) return false;
    if (it.perfil_origen_id != null || it.perfil_id != null) return false;
    const exId = Number(it.examen_id);
    return exId > 0 && adicionalesPreview.has(exId);
  });
}

export type ResumenPerfilOrigenLista = {
  nombre: string;
  tipoEmo: TipoEmo | null;
  cantidad: number;
};

/** Totales de cantidad por examen_id en las líneas internas (sin agrupar). */
export function totalesCantidadPorExamenId(
  items: PreviewCotizacionItem[]
): Map<number, number> {
  const m = new Map<number, number>();
  for (const it of items) {
    const exId = Number(it.examen_id);
    if (!exId) continue;
    m.set(exId, (m.get(exId) ?? 0) + Math.max(0, Number(it.cantidad) || 0));
  }
  return m;
}

/** Desglose por perfil EMO de origen para un examen en vista Lista. */
export function resumenPerfilesOrigenParaExamen(
  items: PreviewCotizacionItem[],
  examenId: number
): ResumenPerfilOrigenLista[] {
  const map = new Map<string, ResumenPerfilOrigenLista>();
  for (const it of items) {
    if (Number(it.examen_id) !== examenId) continue;
    const origenId = it.perfil_origen_id != null ? Number(it.perfil_origen_id) : 0;
    if (!origenId) {
      const nombre = 'Adicional';
      const key = `0||${nombre}`;
      const cant = Math.max(0, Number(it.cantidad) || 0);
      const prev = map.get(key);
      if (prev) prev.cantidad += cant;
      else map.set(key, { nombre, tipoEmo: null, cantidad: cant });
      continue;
    }
    const nombre = it.perfil_origen_nombre?.trim() || `Perfil ${origenId}`;
    const tipoEmo = it.perfil_origen_tipo_emo ?? null;
    const key = `${it.perfil_origen_id ?? 0}|${tipoEmo ?? ''}|${nombre}`;
    const cant = Math.max(0, Number(it.cantidad) || 0);
    const prev = map.get(key);
    if (prev) prev.cantidad += cant;
    else map.set(key, { nombre, tipoEmo, cantidad: cant });
  }
  return [...map.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Texto bajo cada fila en vista Lista: de qué perfiles proviene la cantidad. */
export function textoResumenListaOrigen(resumen: ResumenPerfilOrigenLista[]): string {
  if (resumen.length === 0) return 'Adicional';
  return resumen
    .map((r) => {
      const emo = r.tipoEmo ? ` ${labelTipoEmo(r.tipoEmo)}` : '';
      return `${r.nombre}${emo} (${r.cantidad})`;
    })
    .join(' · ');
}

export function agregarItemsListaPorExamenId(items: PreviewCotizacionItem[]): PreviewCotizacionItem[] {
  const map = new Map<number, PreviewCotizacionItem>();
  const order: number[] = [];

  for (const it of items) {
    const exId = Number(it.examen_id);
    if (!exId) continue;
    const cant = Math.max(0, Number(it.cantidad) || 0);
    const prev = map.get(exId);
    if (!prev) {
      map.set(exId, {
        ...it,
        cantidad: cant,
        perfil_origen_id: null,
        perfil_origen_nombre: null,
        perfil_origen_tipo_emo: null,
      });
      order.push(exId);
      continue;
    }
    const precioPrev = Number(prev.precio_final);
    const precioNuevo = Number(it.precio_final);
    const pxPrev = Number.isFinite(precioPrev) ? precioPrev : 0;
    const pxNuevo = Number.isFinite(precioNuevo) ? precioNuevo : 0;
    map.set(exId, {
      ...prev,
      cantidad: (Number(prev.cantidad) || 0) + cant,
      precio_base: pxPrev !== 0 ? prev.precio_base : it.precio_base,
      precio_final: pxPrev !== 0 ? pxPrev : pxNuevo,
      retirado_de_cotizacion: Boolean(prev.retirado_de_cotizacion || it.retirado_de_cotizacion),
    });
  }

  return order
    .map((id) => map.get(id)!)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Estadísticas coherentes entre vista Lista y resúmenes de pantalla. */
export function estadisticasListaCotizacion(items: PreviewCotizacionItem[]): {
  examenesUnicos: number;
  lineasInternas: number;
  unidades: number;
} {
  const lista = agregarItemsListaPorExamenId(items);
  let unidades = 0;
  for (const row of lista) {
    unidades += Math.max(0, Number(row.cantidad) || 0);
  }
  return {
    examenesUnicos: lista.length,
    lineasInternas: items.length,
    unidades,
  };
}

/** Precios vigentes por examen_id (p. ej. desde un preview editado por el usuario). */
export function mapaPreciosPorExamenDesdeItems(
  items: PreviewCotizacionItem[]
): Map<number, { precio_final: number; precio_base: number }> {
  const m = new Map<number, { precio_final: number; precio_base: number }>();
  for (const it of items) {
    const exId = Number(it.examen_id);
    if (!exId || m.has(exId)) continue;
    m.set(exId, {
      precio_final: Number(it.precio_final) || 0,
      precio_base: Number(it.precio_base) || 0,
    });
  }
  return m;
}

/** Conserva cantidades/orígenes de `items` y aplica precios del mapa por examen_id. */
export function fusionarPreciosEnItemsCotizacion(
  items: PreviewCotizacionItem[],
  preciosPorExamenId: Map<number, { precio_final: number; precio_base: number }>
): PreviewCotizacionItem[] {
  return items.map((it) => {
    const exId = Number(it.examen_id);
    const p = exId > 0 ? preciosPorExamenId.get(exId) : undefined;
    if (!p) return it;
    return { ...it, precio_final: p.precio_final, precio_base: p.precio_base };
  });
}

export type ModoVistaCotizacion = 'PERFILES' | 'PERSONAS' | 'PLANA';

export const OPCIONES_MODO_VISTA_COTIZACION: Array<{
  value: ModoVistaCotizacion;
  label: string;
  icon: string;
}> = [
  { value: 'PERFILES', label: 'Perfiles', icon: 'layers-outline' },
  { value: 'PERSONAS', label: 'Personas', icon: 'people-outline' },
  { value: 'PLANA', label: 'Lista', icon: 'list-outline' },
];

/**
 * Snapshot guardado en `cotizacion_items.examenes_snapshot_json` para EXÁMENES que
 * provienen de un perfil EMO. Permite reconstruir el grupo al re-abrir la cotización.
 *
 * Se usa solo para `tipo_item='EXAMEN'`; los items `tipo_item='PERFIL'` ya tienen
 * snapshot propio (definición completa del perfil).
 */
export type ExamenDePerfilSnapshot = {
  origen: 'examen_de_perfil';
  snapshot_at?: string;
  perfil_id: number;
  perfil_nombre?: string | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre_catalogo?: string | null;
  /** Condicionales de la variante de perfil (identidad de línea). */
  condiciones?: { codigos: string[]; nota?: string | null } | null;
  condiciones_firma?: string;
};

export function buildExamenDePerfilSnapshot(item: {
  perfil_origen_id: number;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre?: string | null;
  condiciones?: { codigos?: string[]; nota?: string | null } | null;
}): ExamenDePerfilSnapshot {
  const codigos = Array.isArray(item.condiciones?.codigos)
    ? [...new Set(item.condiciones!.codigos.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b)
      )
    : [];
  const notaRaw = item.condiciones?.nota != null ? String(item.condiciones.nota).trim() : '';
  const condiciones =
    codigos.length > 0 || notaRaw
      ? { codigos, nota: notaRaw ? notaRaw.slice(0, 240) : null }
      : { codigos: [] as string[], nota: null };
  return {
    origen: 'examen_de_perfil',
    snapshot_at: new Date().toISOString(),
    perfil_id: item.perfil_origen_id,
    perfil_nombre: item.perfil_origen_nombre ?? null,
    tipo_emo: item.perfil_origen_tipo_emo ?? null,
    examen_id: item.examen_id ?? null,
    nombre_catalogo: item.nombre ?? null,
    condiciones,
    condiciones_firma: codigos.join(','),
  };
}

/** Extrae `perfil_origen_*` desde un snapshot si tiene formato `examen_de_perfil`. */
export function extraerPerfilOrigenDesdeSnapshot(snap: unknown): {
  perfil_origen_id: number | null;
  perfil_origen_nombre: string | null;
  perfil_origen_tipo_emo: TipoEmo | null;
} | null {
  if (!snap || typeof snap !== 'object') return null;
  const obj = snap as Record<string, unknown>;
  if (obj.origen !== 'examen_de_perfil') return null;
  const perfilId = Number(obj.perfil_id);
  if (!Number.isFinite(perfilId) || perfilId <= 0) return null;
  const tipoEmo = typeof obj.tipo_emo === 'string' ? (obj.tipo_emo as TipoEmo) : null;
  const nombre = typeof obj.perfil_nombre === 'string' ? obj.perfil_nombre : null;
  return {
    perfil_origen_id: perfilId,
    perfil_origen_nombre: nombre,
    perfil_origen_tipo_emo: tipoEmo,
  };
}

export function subtotalIndices(items: PreviewCotizacionItem[], indices: number[]): number {
  return indices.reduce((acc, idx) => {
    const it = items[idx];
    if (!it) return acc;
    const cant = Math.max(0, Number(it.cantidad) || 0);
    const p = Math.max(0, Number(it.precio_final) || 0);
    return acc + p * cant;
  }, 0);
}

export type SolicitudPacienteVistaInput = {
  id: number;
  pedido_paciente_id?: number | null;
  dni?: string | null;
  nombre_completo?: string | null;
  cargo?: string | null;
  area?: string | null;
  pedido_paciente_dni?: string;
  pedido_paciente_nombre?: string;
};

export type SolicitudExamenVistaInput = {
  solicitud_agregar_paciente_id?: number | null;
  examen_id: number;
  cantidad?: number;
  examen_nombre?: string;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: string | null;
};

function perfilesDesdeExamenesSolicitud(examenes: SolicitudExamenVistaInput[]) {
  const map = new Map<
    string,
    { emo_perfil_id: number; perfil_nombre: string; emo_tipo: string }
  >();
  for (const e of examenes) {
    const pid = e.perfil_origen_id != null ? Number(e.perfil_origen_id) : null;
    if (pid == null || !Number.isFinite(pid)) continue;
    const tipo = e.perfil_origen_tipo_emo?.trim() || 'PREOC';
    const k = `${pid}:${tipo}`;
    if (!map.has(k)) {
      map.set(k, {
        emo_perfil_id: pid,
        perfil_nombre: e.perfil_origen_nombre?.trim() || `Perfil ${pid}`,
        emo_tipo: tipo,
      });
    }
  }
  return Array.from(map.values());
}

function snapshotObjDeItem(it: PreviewCotizacionItem): unknown {
  const raw = it.examenes_snapshot_json;
  if (raw == null || raw === '') return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function clavePerfilEmo(
  perfilId: number,
  tipoEmo: TipoEmo | string | null | undefined,
  codigos?: string[] | null
): string {
  const firma = (codigos ?? [])
    .map((c) => String(c || '').trim().toUpperCase())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .join(',');
  return `${perfilId}:${String(tipoEmo ?? 'PREOC').toUpperCase()}:${firma}`;
}

function pacienteTienePerfilVista(
  p: PacienteFacturaVista,
  perfilId: number,
  tipoEmo: TipoEmo,
  codigos?: string[] | null
): boolean {
  const clave = clavePerfilEmo(perfilId, tipoEmo, codigos);
  if (
    (p.perfiles_aplicados ?? []).some((x) => {
      const cond = (x as { condiciones?: { codigos?: string[] } }).condiciones?.codigos;
      return clavePerfilEmo(x.emo_perfil_id, x.emo_tipo, cond) === clave;
    })
  ) {
    return true;
  }
  if ((codigos ?? []).length > 0) return false;
  return (
    p.emo_perfil_id != null &&
    Number(p.emo_perfil_id) === perfilId &&
    clavePerfilEmo(p.emo_perfil_id, p.emo_tipo) === clave &&
    (p.perfiles_aplicados ?? []).length === 0
  );
}

/** ¿Este perfil de la cotización aplica a este paciente (no a todos)? */
function perfilCorrespondeAPaciente(
  p: PacienteFacturaVista,
  pr: { emo_perfil_id: number; emo_tipo: TipoEmo }
): boolean {
  return pacienteTienePerfilVista(p, pr.emo_perfil_id, pr.emo_tipo);
}

function perfilesDesdeItemsCotizacion(items: PreviewCotizacionItem[]) {
  const map = new Map<
    string,
    { emo_perfil_id: number; perfil_nombre: string; emo_tipo: TipoEmo }
  >();

  for (const it of items) {
    if (getTipoItem(it) === 'PERFIL' || isPerfil(it)) {
      const pid = Number(it.perfil_id ?? it.perfil_origen_id);
      const tipo = (it.tipo_emo ?? it.perfil_origen_tipo_emo ?? 'PREOC') as TipoEmo;
      if (!Number.isFinite(pid) || pid <= 0) continue;
      const k = `${pid}:${tipo}`;
      if (!map.has(k)) {
        map.set(k, {
          emo_perfil_id: pid,
          perfil_nombre: (it.nombre ?? it.perfil_origen_nombre ?? `Perfil ${pid}`).trim(),
          emo_tipo: tipo,
        });
      }
      continue;
    }

    const snap = snapshotObjDeItem(it);
    const desdeSnap = extraerPerfilOrigenDesdeSnapshot(snap);
    const pid = Number(it.perfil_origen_id ?? desdeSnap?.perfil_origen_id ?? 0);
    const tipo = (it.perfil_origen_tipo_emo ??
      desdeSnap?.perfil_origen_tipo_emo ??
      'PREOC') as TipoEmo;
    if (!Number.isFinite(pid) || pid <= 0) continue;
    const k = `${pid}:${tipo}`;
    if (!map.has(k)) {
      map.set(k, {
        emo_perfil_id: pid,
        perfil_nombre: (
          it.perfil_origen_nombre ??
          desdeSnap?.perfil_origen_nombre ??
          `Perfil ${pid}`
        ).trim(),
        emo_tipo: tipo,
      });
    }
  }

  return Array.from(map.values());
}

/** Rellena perfiles y marca exámenes de perfil usando líneas PERFIL/snapshot de la cotización. */
export function complementarPacientesVistaConItemsCotizacion(
  pacientes: PacienteFacturaVista[],
  items: PreviewCotizacionItem[]
): PacienteFacturaVista[] {
  if (!pacientes.length || !items.length) return pacientes;

  const perfilesItems = perfilesDesdeItemsCotizacion(items);
  if (!perfilesItems.length) return pacientes;

  return pacientes.map((p) => {
    const mergedPerfiles = [...(p.perfiles_aplicados ?? [])];
    for (const pr of perfilesItems) {
      if (!perfilCorrespondeAPaciente(p, pr)) continue;
      const k = clavePerfilEmo(pr.emo_perfil_id, pr.emo_tipo);
      if (
        !mergedPerfiles.some(
          (x) => clavePerfilEmo(x.emo_perfil_id, x.emo_tipo) === k
        )
      ) {
        mergedPerfiles.push(pr);
      }
    }

    const pConPerfiles = { ...p, perfiles_aplicados: mergedPerfiles };

    const examenes = (p.examenes ?? []).map((ex) => {
      const lineas = items.filter(
        (it) =>
          getTipoItem(it) !== 'PERFIL' &&
          !isPerfil(it) &&
          Number(it.examen_id) === ex.examen_id
      );
      const perteneceAPerfil = lineas.some((l) => {
        const snap = snapshotObjDeItem(l);
        const desdeSnap = extraerPerfilOrigenDesdeSnapshot(snap);
        const origenId =
          l.perfil_origen_id != null
            ? Number(l.perfil_origen_id)
            : desdeSnap?.perfil_origen_id ?? null;
        const origenTipo = (l.perfil_origen_tipo_emo ??
          desdeSnap?.perfil_origen_tipo_emo ??
          'PREOC') as TipoEmo;
        if (origenId == null) return false;
        return pacienteTienePerfilVista(pConPerfiles, origenId, origenTipo);
      });
      const origenPac = flagsOrigenExamenPacienteVista(pConPerfiles, ex.examen_id);
      const esAdicional = resolverEsAdicionalVistaPersonas({
        perteneceAPerfilDelPaciente: perteneceAPerfil,
        esAdicionalPrevio: ex.es_adicional,
        marcadoEnPerfilPaciente: origenPac.marcadoEnPerfilPaciente,
        marcadoAdicionalPaciente: origenPac.marcadoAdicionalPaciente,
      });
      if (esAdicional !== ex.es_adicional) {
        return { ...ex, es_adicional: esAdicional };
      }
      return ex;
    });

    return { ...pConPerfiles, examenes };
  });
}

function examenesVistaDesdeSolicitud(examenes: SolicitudExamenVistaInput[]) {
  return examenes.map((e) => ({
    examen_id: e.examen_id,
    nombre: e.examen_nombre?.trim() || `Examen ${e.examen_id}`,
    estado: 'PENDIENTE',
    completado: false,
    es_adicional: e.perfil_origen_id == null,
  }));
}

/**
 * Pacientes de una solicitud complementaria (solo lo que el cliente pidió agregar).
 * Si la solicitud es solo «para todos» sin filas de paciente, opcionalmente replica
 * los exámenes globales sobre los pacientes del pedido.
 */
export function buildPacientesVistaDesdeSolicitud(
  detalle: {
    pacientes: SolicitudPacienteVistaInput[];
    examenes: SolicitudExamenVistaInput[];
  },
  opciones?: { pedidoPacientes?: PacienteFacturaVista[] }
): PacienteFacturaVista[] {
  const globalRows = detalle.examenes.filter((e) => e.solicitud_agregar_paciente_id == null);

  if (detalle.pacientes.length > 0) {
    return detalle.pacientes.map((p) => {
      const especificos = detalle.examenes.filter(
        (e) => e.solicitud_agregar_paciente_id === p.id
      );
      const todos = [...especificos, ...globalRows];
      return {
        id: p.pedido_paciente_id ?? p.id,
        dni: p.dni?.trim() || p.pedido_paciente_dni?.trim() || '',
        nombre_completo:
          p.nombre_completo?.trim() || p.pedido_paciente_nombre?.trim() || 'Paciente',
        cargo: p.cargo ?? null,
        area: p.area ?? null,
        perfiles_aplicados: perfilesDesdeExamenesSolicitud(todos),
        examenes: examenesVistaDesdeSolicitud(todos),
      };
    });
  }

  if (globalRows.length > 0 && opciones?.pedidoPacientes?.length) {
    return opciones.pedidoPacientes.map((pp) => ({
      id: pp.id,
      dni: pp.dni,
      nombre_completo: pp.nombre_completo,
      cargo: pp.cargo ?? null,
      area: pp.area ?? null,
      emo_perfil_id: pp.emo_perfil_id ?? null,
      emo_tipo: pp.emo_tipo ?? null,
      perfiles_aplicados: perfilesDesdeExamenesSolicitud(globalRows),
      examenes: examenesVistaDesdeSolicitud(globalRows),
    }));
  }

  if (globalRows.length > 0) {
    return [
      {
        id: 0,
        dni: '—',
        nombre_completo: 'Todos los pacientes',
        perfiles_aplicados: perfilesDesdeExamenesSolicitud(globalRows),
        examenes: examenesVistaDesdeSolicitud(globalRows),
      },
    ];
  }

  return [];
}

/** Pacientes del wizard (pedido aún no guardado) para la vista «Personas» en revisar cotización. */
export async function buildPacientesVistaDesdeEmpleados(
  empleados: Array<
    EmpleadoCotizacionInput & {
      dni: string;
      nombre_completo: string;
      cargo?: string;
      area?: string;
    }
  >,
  examenesConocidos: Record<number, ExamenConocido>,
  obtenerExamenesPorTipo?: ObtenerExamenesPerfilFn
): Promise<PacienteFacturaVista[]> {
  const base = empleados.map((emp, idx) => {
    const perfiles = perfilesCatalogoDeEmpleado(emp).map((p) => ({
      emo_perfil_id: p.emo_perfil_id,
      perfil_nombre: p.perfil_nombre,
      emo_tipo: p.emo_tipo,
    }));
    const examenes = emp.examenes_asignados.map((exId) => {
      const ex = examenesConocidos[exId];
      return {
        examen_id: exId,
        nombre: ex?.nombre ?? `Examen ${exId}`,
        estado: 'PENDIENTE',
        completado: false,
      };
    });
    return {
      id: idx + 1,
      dni: emp.dni,
      nombre_completo: emp.nombre_completo,
      cargo: emp.cargo ?? null,
      area: emp.area ?? null,
      emo_perfil_id: emp.emo_perfil_id ?? null,
      emo_tipo: emp.emo_tipo ?? null,
      perfiles_aplicados: perfiles,
      examenes,
      examenes_adicionales_ids: emp.examenes_adicionales_ids,
      examenes_por_perfil: emp.examenes_por_perfil,
    } satisfies PacienteFacturaVista;
  });
  return enriquecerPacientesConExamenesAdicionales(base, obtenerExamenesPorTipo);
}

/**
 * Alinea la vista Personas con las líneas internas de la cotización (tras merge con el pedido):
 * nombres actualizados, `es_adicional` coherente con `perfil_origen_*` y exámenes que figuran
 * en la cotización pero aún no en la API del paciente.
 */
export function alinearPacientesConItemsCotizacion(
  pacientes: PacienteFacturaVista[],
  items: PreviewCotizacionItem[]
): PacienteFacturaVista[] {
  if (!pacientes.length || !items.length) return pacientes;

  const nombrePorExamen = new Map<number, string>();
  const lineasPorExamen = new Map<number, PreviewCotizacionItem[]>();

  for (const it of items) {
    if (getTipoItem(it) === 'PERFIL' || isPerfil(it)) continue;
    const exId = Number(it.examen_id);
    if (!exId) continue;
    if (it.nombre) nombrePorExamen.set(exId, it.nombre);
    const arr = lineasPorExamen.get(exId) ?? [];
    arr.push(it);
    lineasPorExamen.set(exId, arr);
  }

  const examenesSoloAdicional = new Set<number>();
  for (const [exId, lineas] of lineasPorExamen) {
    if (lineas.every((l) => (l.perfil_origen_id ?? 0) <= 0 && (l.perfil_id ?? 0) <= 0)) {
      examenesSoloAdicional.add(exId);
    }
  }

  return pacientes.map((p) => {
    const examenesMap = new Map<
      number,
      NonNullable<PacienteFacturaVista['examenes']>[number]
    >();

    for (const ex of p.examenes ?? []) {
      examenesMap.set(ex.examen_id, { ...ex });
    }

    for (const [exId, lineas] of lineasPorExamen) {
      const nombre = nombrePorExamen.get(exId) ?? `Examen ${exId}`;
      const perteneceAPerfil = lineas.some((l) => {
        const origenId = l.perfil_origen_id != null ? Number(l.perfil_origen_id) : null;
        if (origenId == null) return false;
        const origenTipo = (l.perfil_origen_tipo_emo ?? 'PREOC') as TipoEmo;
        return pacienteTienePerfilVista(p, origenId, origenTipo);
      });

      const existente = examenesMap.get(exId);
      const agregarComoAdicionalDesdeCotizacion =
        !existente &&
        !perteneceAPerfil &&
        (examenesSoloAdicional.has(exId) ||
          lineas.some((l) => !l.perfil_origen_id && !l.perfil_id));

      if (!existente && !agregarComoAdicionalDesdeCotizacion && !perteneceAPerfil) continue;

      const origenPac = flagsOrigenExamenPacienteVista(p, exId);
      const esAdicional = resolverEsAdicionalVistaPersonas({
        perteneceAPerfilDelPaciente: perteneceAPerfil,
        esAdicionalPrevio: existente?.es_adicional,
        agregarComoAdicionalDesdeCotizacion,
        marcadoEnPerfilPaciente: origenPac.marcadoEnPerfilPaciente,
        marcadoAdicionalPaciente: origenPac.marcadoAdicionalPaciente,
      });

      if (existente) {
        examenesMap.set(exId, {
          ...existente,
          nombre,
          es_adicional: esAdicional,
        });
      } else {
        examenesMap.set(exId, {
          examen_id: exId,
          nombre,
          estado: 'PENDIENTE',
          completado: false,
          es_adicional: esAdicional,
        });
      }
    }

    return {
      ...p,
      examenes: [...examenesMap.values()].sort((a, b) =>
        a.nombre.localeCompare(b.nombre, 'es')
      ),
    };
  });
}

/** Vista Personas alineada con ítems del preview/cotización (misma fuente que Lista y Perfiles). */
export function pacientesAlineadosConPreviewItems(
  pacientes: PacienteFacturaVista[],
  items: PreviewCotizacionItem[]
): PacienteFacturaVista[] {
  if (!pacientes.length || !items.length) return pacientes;
  return alinearPacientesConItemsCotizacion(
    complementarPacientesVistaConItemsCotizacion(pacientes, items),
    items
  );
}
