/**
 * Snapshot del nuevo pedido: solo pacientes con perfiles, exámenes de perfil y adicionales.
 * En nueva-cotizacion las vistas (Personas / Perfiles / Lista) se derivan de aquí.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { buildExamenDePerfilSnapshot } from '@/lib/cotizacionPreview';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import {
  congelarPrecioEnSnapshotPedido,
  previewItemsToPedidoSnapshotApi,
} from '@/lib/pedidoItemsSnapshot';

import type { CondicionesItemPerfil } from '@/lib/condicionesPerfil';
import {
  normalizarCondicionesItem,
  perfilCondKey,
} from '@/lib/condicionesPerfil';
import type { EmoTipo, NuevoPedidoState, Paciente } from './nuevoPedidoModel';

const TIPOS_EMO_VALIDOS = new Set<EmoTipo>(['PREOC', 'ANUAL', 'RETIRO', 'VISITA']);

export const STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT = 'tusalud:nuevo-pedido-snapshot:v1';

export type SnapshotExamenRef = {
  examen_id: number;
  /** Nombre congelado al escribir el snapshot (no se relee del catálogo). */
  nombre: string;
  /** Precio unitario propuesto (S/). Default 0 hasta que el cliente cotice o importe. Puede ser negativo en ajustes por ausencia. */
  precio: number;
  /** Marca exámenes retirados por cotización complementaria negativa (diferente de precio 0 legítimo). */
  retirado?: boolean;
  motivo_ausencia?: string;
};

/**
 * Perfil congelado en el snapshot.
 * Debe llevar siempre `perfil_nombre` + `examenes` con nombre (no solo ids):
 * las vistas Personas/Perfiles/Lista leen esto tal cual, sin resolver el perfil en BD.
 * `condiciones` son de ESTA asignación (no del catálogo); aíslan variantes.
 */
export type SnapshotPerfilPaciente = {
  perfil_id: number;
  perfil_nombre: string;
  emo_tipo: EmoTipo;
  examenes: SnapshotExamenRef[];
  condiciones?: CondicionesItemPerfil;
};

/** Paciente con perfiles y adicionales tal como en el wizard (paso 2). */
export type SnapshotPaciente = {
  /** ID de `pedido_pacientes` cuando el pedido ya existe en BD. */
  pedido_paciente_id?: number | null;
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  sexo?: 'HOMBRE' | 'MUJER' | null;
  fecha_nacimiento?: string | null;
  perfiles: SnapshotPerfilPaciente[];
  adicionales: SnapshotExamenRef[];
};

export type NuevoPedidoSnapshot = {
  version: 2;
  generado_en: string;
  sede_id: number | null;
  empresa_id: number | null;
  /** Pedido ya creado en backend (p. ej. al vincular cotización). */
  pedido_id?: number | null;
  /** Cotización del cliente vinculada al pedido (borrador). */
  cotizacion_id?: number | null;
  /** Evita re-vincular automáticamente tras desvincular manualmente. */
  cotizacion_desvinculada?: boolean;
  pacientes: SnapshotPaciente[];
};

export type CrearPedidoDesdeWizardPayload = {
  empresa_id: number;
  sede_id: number;
  total_empleados: number;
  /** Snapshot wizard: pacientes con perfiles, exámenes y precios. */
  pacientes: SnapshotPaciente[];
  /** @deprecated El backend deriva ítems desde `pacientes`. */
  examenes?: ReturnType<typeof previewItemsToPedidoSnapshotApi>;
  /** @deprecated El backend deriva empleados desde `pacientes`. */
  empleados?: Array<{
    dni: string;
    nombre_completo: string;
    cargo?: string;
    area?: string;
    examenes: number[];
    emo_tipo?: EmoTipo | null;
    emo_perfil_id?: number | null;
    perfiles_aplicados: Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: EmoTipo }>;
  }>;
};

/** Formato legacy (v1) — solo para migración al cargar. */
type NuevoPedidoSnapshotV1 = {
  version: 1;
  generado_en: string;
  sede_id: number | null;
  empresa_id: number | null;
  preview_items?: PreviewCotizacionItem[];
  pacientes_vista?: PacienteFacturaVista[];
  pacientes_detalle?: Array<{
    dni: string;
    nombre_completo: string;
    cargo?: string;
    area?: string;
    perfiles: Array<{ perfil_id: number; perfil_nombre: string; emo_tipo: EmoTipo }>;
    examenes: Array<{
      examen_id: number;
      nombre: string;
      origen: 'perfil' | 'individual';
      perfil_id?: number;
      perfil_nombre?: string;
      emo_tipo?: EmoTipo;
    }>;
  }>;
};

function clavePerfil(
  perfil_id: number,
  emo_tipo: EmoTipo,
  codigos?: string[] | null
): string {
  return perfilCondKey(perfil_id, emo_tipo, codigos);
}

function precioSnapshot(valor?: number): number {
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function precioSnapshotSigned(valor?: number): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function refExamen(examen_id: number, nombre: string, precio?: number): SnapshotExamenRef {
  return { examen_id, nombre, precio: precioSnapshot(precio) };
}

function refExamenRetirado(
  examen_id: number,
  nombre: string,
  precio: number,
  motivo_ausencia?: string
): SnapshotExamenRef {
  return {
    examen_id,
    nombre,
    precio: precioSnapshotSigned(precio),
    retirado: true,
    motivo_ausencia,
  };
}

function combinarPrecioAgregado(prev: number | undefined, next: number, retirado?: boolean): number {
  const n = retirado ? precioSnapshotSigned(next) : precioSnapshot(next);
  const p = retirado ? precioSnapshotSigned(prev) : precioSnapshot(prev);
  if (retirado || n < 0 || p < 0) return n;
  return n > 0 ? n : p;
}

/** Pone precio superficial 0 en todos los exámenes del snapshot (antes de aplicar cotización cliente). */
export function resetearPreciosEnSnapshot(snapshot: NuevoPedidoSnapshot): NuevoPedidoSnapshot {
  const ceros: Record<number, number> = {};
  for (const pac of snapshot.pacientes) {
    for (const pr of pac.perfiles) {
      for (const ex of pr.examenes) ceros[ex.examen_id] = 0;
    }
    for (const ex of pac.adicionales) ceros[ex.examen_id] = 0;
  }
  return aplicarPreciosPorExamenIdEnSnapshot(snapshot, ceros);
}

/** Mapa examen_id → precio superficial desde líneas de cotización del wizard (paso 4). */
export function preciosPorExamenIdDesdeItemsExtra(
  items: Array<{ examen_id?: number | null; precio_final?: number | null }>
): Record<number, number> {
  const out: Record<number, number> = {};
  for (const it of items) {
    if (it.examen_id == null) continue;
    out[Number(it.examen_id)] = Number(it.precio_final) || 0;
  }
  return out;
}

/** Fusiona `itemsExtra` con `preciosEditados` (por examen_id) para persistir en snapshot. */
export function itemsExtraConPreciosCliente(
  items: Array<{ examen_id?: number | null; precio_final?: number | null }>,
  preciosEditados: Record<number, number> = {}
): Array<{ examen_id: number; precio_final: number }> {
  return items
    .filter((it) => it.examen_id != null)
    .map((it) => {
      const exId = Number(it.examen_id);
      const p =
        preciosEditados[exId] !== undefined
          ? Number(preciosEditados[exId]) || 0
          : Number(it.precio_final) || 0;
      return { examen_id: exId, precio_final: p };
    });
}

/** Aplica precios del cliente al snapshot (items + overrides por examen_id). */
export function aplicarPreciosClienteAlSnapshot(
  snapshot: NuevoPedidoSnapshot,
  items: Array<{ examen_id?: number | null; precio_final?: number | null }>,
  preciosEditados: Record<number, number> = {}
): NuevoPedidoSnapshot {
  return sincronizarPreciosClienteEnSnapshot(
    snapshot,
    itemsExtraConPreciosCliente(items, preciosEditados)
  );
}

/**
 * Aplica precios del cliente al snapshot: primero 0 en todos, luego solo lo importado/editado.
 * Los precios de catálogo del paso 2 no deben persistirse como precio superficial.
 */
export function sincronizarPreciosClienteEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  items: Array<{ examen_id?: number | null; precio_final?: number | null }>
): NuevoPedidoSnapshot {
  return aplicarPreciosPorExamenIdEnSnapshot(
    resetearPreciosEnSnapshot(snapshot),
    preciosPorExamenIdDesdeItemsExtra(items)
  );
}

export function mapaPreciosPorExamenIdDesdeSnapshot(
  snapshot: NuevoPedidoSnapshot
): Record<number, number> {
  const out: Record<number, number> = {};
  for (const pac of snapshot.pacientes) {
    for (const pr of pac.perfiles) {
      for (const ex of pr.examenes) {
        out[ex.examen_id] = Number(ex.precio) || 0;
      }
    }
    for (const ex of pac.adicionales) {
      out[ex.examen_id] = Number(ex.precio) || 0;
    }
  }
  return out;
}

/** Conserva precios superficiales del cliente al actualizar estructura del wizard. */
export function restaurarPreciosSuperficialesEnSnapshot(
  estructura: NuevoPedidoSnapshot,
  preciosFuente: NuevoPedidoSnapshot
): NuevoPedidoSnapshot {
  const precios = mapaPreciosPorExamenIdDesdeSnapshot(preciosFuente);
  if (!Object.values(precios).some((p) => p > 0)) return estructura;
  return sincronizarPreciosClienteEnSnapshot(
    estructura,
    Object.entries(precios).map(([examen_id, precio_final]) => ({
      examen_id: Number(examen_id),
      precio_final,
    }))
  );
}

function normalizarExamenSnapshot(ex: SnapshotExamenRef): SnapshotExamenRef {
  const precio = ex.retirado ? precioSnapshotSigned(ex.precio) : precioSnapshot(ex.precio);
  return { ...ex, precio };
}

function normalizarPacienteSnapshot(pac: SnapshotPaciente): SnapshotPaciente {
  const pedidoPacienteId = Number(pac.pedido_paciente_id);
  const sexoRaw = String(pac.sexo ?? '').trim().toUpperCase();
  const sexo =
    sexoRaw === 'HOMBRE' || sexoRaw === 'MUJER' ? (sexoRaw as 'HOMBRE' | 'MUJER') : null;
  const fechaRaw = pac.fecha_nacimiento != null ? String(pac.fecha_nacimiento).trim() : '';
  const fecha_nacimiento = /^\d{4}-\d{2}-\d{2}$/.test(fechaRaw) ? fechaRaw : null;
  return {
    ...pac,
    pedido_paciente_id:
      Number.isFinite(pedidoPacienteId) && pedidoPacienteId > 0 ? pedidoPacienteId : null,
    sexo,
    fecha_nacimiento,
    perfiles: pac.perfiles.map((pr) => ({
      ...pr,
      condiciones: normalizarCondicionesItem(pr.condiciones),
      examenes: pr.examenes.map(normalizarExamenSnapshot),
    })),
    adicionales: pac.adicionales.map(normalizarExamenSnapshot),
  };
}

export function normalizarSnapshot(snapshot: NuevoPedidoSnapshot): NuevoPedidoSnapshot {
  const pedido_id =
    snapshot.pedido_id != null && Number(snapshot.pedido_id) > 0
      ? Number(snapshot.pedido_id)
      : null;
  const cotizacion_id =
    snapshot.cotizacion_id != null && Number(snapshot.cotizacion_id) > 0
      ? Number(snapshot.cotizacion_id)
      : null;
  return {
    ...snapshot,
    pedido_id,
    cotizacion_id,
    pacientes: snapshot.pacientes.map(normalizarPacienteSnapshot),
  };
}

export function asignarPedidoIdEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  pedidoId: number
): NuevoPedidoSnapshot {
  const id = Number(pedidoId);
  if (!Number.isFinite(id) || id <= 0) return snapshot;
  return normalizarSnapshot({ ...snapshot, pedido_id: id });
}

export function asignarCotizacionIdEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  cotizacionId: number
): NuevoPedidoSnapshot {
  const id = Number(cotizacionId);
  if (!Number.isFinite(id) || id <= 0) return snapshot;
  return normalizarSnapshot({ ...snapshot, cotizacion_id: id, cotizacion_desvinculada: false });
}

export function limpiarCotizacionVinculadaEnSnapshot(
  snapshot: NuevoPedidoSnapshot
): NuevoPedidoSnapshot {
  return normalizarSnapshot({
    ...snapshot,
    cotizacion_id: null,
    cotizacion_desvinculada: true,
  });
}

/** Quita pedido/cotización vinculados (p. ej. pedido anterior al empezar uno nuevo). */
export function limpiarVinculosPedidoEnSnapshot(
  snapshot: NuevoPedidoSnapshot
): NuevoPedidoSnapshot {
  return normalizarSnapshot({
    ...snapshot,
    pedido_id: null,
    cotizacion_id: null,
    cotizacion_desvinculada: false,
  });
}

function contarExamenesPacienteSnapshot(pac: SnapshotPaciente): number {
  const enPerfil = pac.perfiles.reduce((n, pr) => n + pr.examenes.length, 0);
  return enPerfil + pac.adicionales.length;
}

/** El snapshot persistido describe el mismo wizard que el estado actual. */
export function snapshotCorrespondeAlWizard(
  persistido: NuevoPedidoSnapshot,
  actual: NuevoPedidoSnapshot
): boolean {
  if (persistido.sede_id !== actual.sede_id) return false;
  if ((persistido.empresa_id ?? null) !== (actual.empresa_id ?? null)) return false;
  if (persistido.pacientes.length !== actual.pacientes.length) return false;
  for (let i = 0; i < actual.pacientes.length; i++) {
    const a = actual.pacientes[i]!;
    const p = persistido.pacientes[i]!;
    if (a.dni !== p.dni) return false;
    if (contarExamenesPacienteSnapshot(a) !== contarExamenesPacienteSnapshot(p)) return false;
  }
  return true;
}

/** Actualiza el precio de cada examen (perfil o adicional) por `examen_id` en todo el snapshot. */
export function aplicarPreciosPorExamenIdEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  preciosPorExamenId: Record<number, number>
): NuevoPedidoSnapshot {
  const aplicar = (ex: SnapshotExamenRef): SnapshotExamenRef => {
    const p = preciosPorExamenId[ex.examen_id];
    if (p === undefined) return ex;
    const precio = ex.retirado ? precioSnapshotSigned(p) : precioSnapshot(p);
    return { ...ex, precio };
  };
  return normalizarSnapshot({
    ...snapshot,
    pacientes: snapshot.pacientes.map((pac) => ({
      ...pac,
      perfiles: pac.perfiles.map((pr) => ({
        ...pr,
        examenes: pr.examenes.map(aplicar),
      })),
      adicionales: pac.adicionales.map(aplicar),
    })),
  });
}

/** Recorre el snapshot y arma examen_id → precio con un resolver externo (p. ej. precio vigente en UI). */
export function mapaPreciosVigentesDesdeSnapshot(
  snapshot: NuevoPedidoSnapshot,
  resolver: (examenId: number) => number
): Record<number, number> {
  const out: Record<number, number> = {};
  const registrar = (examenId: number) => {
    if (!examenId) return;
    out[examenId] = resolver(examenId);
  };
  for (const pac of snapshot.pacientes) {
    for (const pr of pac.perfiles) {
      for (const ex of pr.examenes) registrar(ex.examen_id);
    }
    for (const ex of pac.adicionales) registrar(ex.examen_id);
  }
  return out;
}

/** Aplica precios vigentes (resolver) a cada examen del snapshot. */
export function aplicarPreciosVigentesEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  resolver: (examenId: number) => number
): NuevoPedidoSnapshot {
  return aplicarPreciosPorExamenIdEnSnapshot(
    snapshot,
    mapaPreciosVigentesDesdeSnapshot(snapshot, resolver)
  );
}

/** Sincroniza precios del snapshot con líneas de cotización (por examen_id). */
export function aplicarPreciosCotizacionEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  items: Array<{ examen_id?: number | null; precio_final?: number | null }>
): NuevoPedidoSnapshot {
  return aplicarPreciosPorExamenIdEnSnapshot(
    snapshot,
    preciosPorExamenIdDesdeCotizacionItems(items)
  );
}

export function pacienteModelToSnapshot(pac: Paciente): SnapshotPaciente {
  return {
    dni: pac.dni,
    nombre_completo: pac.nombre_completo,
    cargo: pac.cargo,
    area: pac.area,
    sexo: pac.sexo ?? null,
    fecha_nacimiento: pac.fecha_nacimiento ?? null,
    perfiles: pac.perfiles.map((pr) => {
      const condiciones = normalizarCondicionesItem(pr.condiciones);
      const key = perfilCondKey(pr.perfil_id, pr.emo_tipo, condiciones.codigos);
      return {
        perfil_id: pr.perfil_id,
        perfil_nombre: String(pr.perfil_nombre || `Perfil ${pr.perfil_id}`).trim(),
        emo_tipo: pr.emo_tipo,
        condiciones,
        examenes: pac.examenes
          .filter((e) => {
            if (e.origen.tipo !== 'perfil') return false;
            const firma = e.origen.condiciones_firma ?? '';
            const cods = firma ? firma.split(',').filter(Boolean) : [];
            return (
              perfilCondKey(e.origen.perfil_id, e.origen.emo_tipo, cods) === key
            );
          })
          .map((e) => refExamen(e.examen_id, e.nombre, Number(e.precio) || 0)),
      };
    }),
    adicionales: pac.examenes
      .filter((e) => e.origen.tipo === 'individual')
      .map((e) => refExamen(e.examen_id, e.nombre, Number(e.precio) || 0)),
  };
}

export function construirSnapshotDesdePedido(state: NuevoPedidoState): NuevoPedidoSnapshot {
  return normalizarSnapshot({
    version: 2,
    generado_en: new Date().toISOString(),
    sede_id: state.sede_id,
    empresa_id: state.empresa_id,
    pacientes: state.pacientes.map(pacienteModelToSnapshot),
  });
}

export function snapshotTieneExamenes(snapshot: NuevoPedidoSnapshot): boolean {
  return snapshot.pacientes.some(
    (p) => p.perfiles.some((pr) => pr.examenes.length > 0) || p.adicionales.length > 0
  );
}

type ExamenSolicitudSnapInput = {
  examen_id: number;
  nombre: string;
  cantidad: number;
  perfil_origen_id?: number;
  perfil_origen_nombre?: string;
  perfil_origen_tipo_emo?: string;
};

function pacienteSnapBase(
  dni: string,
  nombre_completo: string,
  cargo?: string | null,
  area?: string | null
): SnapshotPaciente {
  return {
    dni: dni.trim(),
    nombre_completo: nombre_completo.trim(),
    cargo: cargo != null ? String(cargo).trim() || undefined : undefined,
    area: area != null ? String(area).trim() || undefined : undefined,
    perfiles: [],
    adicionales: [],
  };
}

function agregarExamenAlPacienteSnap(pac: SnapshotPaciente, exam: ExamenSolicitudSnapInput): void {
  const count = Math.max(1, Number(exam.cantidad) || 1);
  const ref = refExamen(exam.examen_id, exam.nombre, 0);
  const perfilId = exam.perfil_origen_id != null ? Number(exam.perfil_origen_id) : null;
  const tipoRaw = exam.perfil_origen_tipo_emo?.trim().toUpperCase() as EmoTipo | undefined;
  if (perfilId && tipoRaw && TIPOS_EMO_VALIDOS.has(tipoRaw)) {
    let perfil = pac.perfiles.find((p) => p.perfil_id === perfilId && p.emo_tipo === tipoRaw);
    if (!perfil) {
      perfil = {
        perfil_id: perfilId,
        perfil_nombre: exam.perfil_origen_nombre?.trim() || `Perfil ${perfilId}`,
        emo_tipo: tipoRaw,
        examenes: [],
      };
      pac.perfiles.push(perfil);
    }
    for (let i = 0; i < count; i++) perfil.examenes.push({ ...ref });
  } else {
    for (let i = 0; i < count; i++) pac.adicionales.push({ ...ref });
  }
}

type ExamenAjusteAusenciaInput = {
  examen_id: number;
  nombre: string;
  precio_negativo: number;
  motivo_ausencia?: string;
  perfil_origen_id?: number;
  perfil_origen_nombre?: string;
  perfil_origen_tipo_emo?: string;
};

function agregarExamenRetiradoAlPacienteSnap(
  pac: SnapshotPaciente,
  exam: ExamenAjusteAusenciaInput
): void {
  const ref = refExamenRetirado(
    exam.examen_id,
    exam.nombre,
    exam.precio_negativo,
    exam.motivo_ausencia
  );
  const perfilId = exam.perfil_origen_id != null ? Number(exam.perfil_origen_id) : null;
  const tipoRaw = exam.perfil_origen_tipo_emo?.trim().toUpperCase() as EmoTipo | undefined;
  if (perfilId && tipoRaw && TIPOS_EMO_VALIDOS.has(tipoRaw)) {
    let perfil = pac.perfiles.find((p) => p.perfil_id === perfilId && p.emo_tipo === tipoRaw);
    if (!perfil) {
      perfil = {
        perfil_id: perfilId,
        perfil_nombre: exam.perfil_origen_nombre?.trim() || `Perfil ${perfilId}`,
        emo_tipo: tipoRaw,
        examenes: [],
      };
      pac.perfiles.push(perfil);
    }
    perfil.examenes.push({ ...ref });
  } else {
    pac.adicionales.push({ ...ref });
  }
}

type PedidoPacienteContextAjuste = {
  id?: number;
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  examenes_por_perfil?: Record<string, number[]>;
  perfiles_aplicados?: Array<{
    emo_perfil_id: number;
    perfil_nombre: string;
    emo_tipo?: string | null;
  }>;
};

function resolverPerfilOrigenEnPedido(
  paciente: PedidoPacienteContextAjuste | undefined,
  examenId: number
): Pick<ExamenAjusteAusenciaInput, 'perfil_origen_id' | 'perfil_origen_nombre' | 'perfil_origen_tipo_emo'> {
  if (!paciente?.examenes_por_perfil) return {};
  const exId = Number(examenId);
  for (const [key, ids] of Object.entries(paciente.examenes_por_perfil)) {
    if (!ids.includes(exId)) continue;
    const [perfilIdStr, tipoStr] = key.split(':');
    const perfilId = Number(perfilIdStr);
    if (!Number.isFinite(perfilId) || perfilId <= 0) continue;
    const tipo = (tipoStr || 'PREOC').toUpperCase();
    const perfil = paciente.perfiles_aplicados?.find((p) => p.emo_perfil_id === perfilId);
    return {
      perfil_origen_id: perfilId,
      perfil_origen_nombre: perfil?.perfil_nombre ?? `Perfil ${perfilId}`,
      perfil_origen_tipo_emo: tipo,
    };
  }
  return {};
}

/** Arma snapshot v2 para cotización complementaria negativa (ajuste por ausencia). */
export function buildSnapshotComplementariaNegativaDesdeAjustes(params: {
  pedido_id: number;
  empresa_id: number | null;
  sede_id: number | null;
  items: Array<{
    paciente_id: number;
    paciente_dni: string;
    paciente_nombre: string;
    paciente_cargo?: string | null;
    paciente_area?: string | null;
    examen_id: number;
    examen_nombre: string;
    precio_unitario: number | null;
    estado: string;
    motivo?: string | null;
  }>;
  pedidoPacientes?: PedidoPacienteContextAjuste[];
}): NuevoPedidoSnapshot | null {
  if (!params.items.length) return null;

  const pacientesPorId = new Map<number, SnapshotPaciente>();
  const pacientesPorDni = new Map<string, SnapshotPaciente>();

  for (const it of params.items) {
    const dni = it.paciente_dni.trim();
    const nombre = it.paciente_nombre.trim();
    if (!dni || !nombre) continue;

    let pac = pacientesPorId.get(it.paciente_id);
    if (!pac) {
      pac = pacienteSnapBase(dni, nombre, it.paciente_cargo, it.paciente_area);
      pacientesPorId.set(it.paciente_id, pac);
      pacientesPorDni.set(dni, pac);
    }

    const ctx =
      params.pedidoPacientes?.find(
        (p) => p.id === it.paciente_id || p.dni.trim() === dni
      ) ?? params.pedidoPacientes?.find((p) => p.dni.trim() === dni);

    const montoRef = it.precio_unitario != null ? Number(it.precio_unitario) : 0;
    const precioNegativo = Number.isFinite(montoRef) && montoRef > 0 ? -montoRef : 0;

    agregarExamenRetiradoAlPacienteSnap(pac, {
      examen_id: it.examen_id,
      nombre: it.examen_nombre.trim() || `Examen ${it.examen_id}`,
      precio_negativo: precioNegativo,
      motivo_ausencia: it.estado,
      ...resolverPerfilOrigenEnPedido(ctx, it.examen_id),
    });
  }

  const pacientesOut = [...pacientesPorId.values()].filter(
    (p) => p.perfiles.some((pr) => pr.examenes.length > 0) || p.adicionales.length > 0
  );
  if (!pacientesOut.length) return null;

  return normalizarSnapshot({
    version: 2,
    generado_en: new Date().toISOString(),
    sede_id: params.sede_id,
    empresa_id: params.empresa_id,
    pedido_id: params.pedido_id,
    pacientes: pacientesOut,
  });
}

/** Cuenta exámenes marcados como retirados en snapshots de cotizaciones negativas. */
export function contarExamenesRetiradosDesdeSnapshots(
  snapshots: NuevoPedidoSnapshot[]
): Map<number, { nombre: string; cantidad: number; precio: number }> {
  const map = new Map<number, { nombre: string; cantidad: number; precio: number }>();
  for (const snap of snapshots) {
    for (const pac of snap.pacientes) {
      for (const pr of pac.perfiles) {
        for (const ex of pr.examenes) {
          if (!ex.retirado) continue;
          const prev = map.get(ex.examen_id);
          map.set(ex.examen_id, {
            nombre: ex.nombre,
            cantidad: (prev?.cantidad ?? 0) + 1,
            precio: ex.precio,
          });
        }
      }
      for (const ex of pac.adicionales) {
        if (!ex.retirado) continue;
        const prev = map.get(ex.examen_id);
        map.set(ex.examen_id, {
          nombre: ex.nombre,
          cantidad: (prev?.cantidad ?? 0) + 1,
          precio: ex.precio,
        });
      }
    }
  }
  return map;
}

/** Fallback: reconstruye snapshot negativo desde ítems planos de cotización (legacy). */
export function buildSnapshotComplementariaNegativaDesdeItems(
  items: Array<{
    examen_id?: number | null;
    nombre?: string | null;
    precio_final?: number | null;
    cantidad?: number | null;
  }>,
  meta: { pedido_id: number; empresa_id: number | null; sede_id: number | null }
): NuevoPedidoSnapshot | null {
  const ajusteItems: Parameters<typeof buildSnapshotComplementariaNegativaDesdeAjustes>[0]['items'] =
    [];
  let pacienteIdx = 0;
  for (const it of items) {
    if (it.examen_id == null) continue;
    const nombreFull = String(it.nombre ?? '').trim();
    const parts = nombreFull.split(' — ');
    const examenNombre = parts[0]?.trim() || nombreFull || `Examen ${it.examen_id}`;
    const pacienteNombre = parts[1]?.trim() || `Paciente ${++pacienteIdx}`;
    const precio = Number(it.precio_final);
    const precioPositivo =
      Number.isFinite(precio) && precio < 0 ? Math.abs(precio) : null;
    const count = Math.max(1, Number(it.cantidad) || 1);
    for (let i = 0; i < count; i++) {
      ajusteItems.push({
        paciente_id: pacienteIdx,
        paciente_dni: pacienteNombre,
        paciente_nombre: pacienteNombre,
        examen_id: Number(it.examen_id),
        examen_nombre: examenNombre,
        precio_unitario: precioPositivo,
        estado: 'AUSENTE',
      });
    }
  }
  return buildSnapshotComplementariaNegativaDesdeAjustes({ ...meta, items: ajusteItems });
}

/** Parsea `cotizaciones.wizard_snapshot_json` (objeto o string JSON). */
export function parseSnapshotCotizacionWizard(raw: unknown): NuevoPedidoSnapshot | null {
  if (raw == null) return null;
  if (typeof raw === 'string') return deserializarSnapshot(raw);
  if (typeof raw === 'object') {
    const parsed = raw as NuevoPedidoSnapshot;
    if (parsed.version === 2 && Array.isArray(parsed.pacientes)) {
      return normalizarSnapshot(parsed);
    }
  }
  return null;
}

/** Arma snapshot v2 desde el formulario de solicitud complementaria (cliente). */
export function buildSnapshotComplementariaDesdeSolicitudLocal(params: {
  pedido_id: number;
  empresa_id: number | null;
  sede_id: number | null;
  pacientes: Array<
    | { type: 'existing'; id: number; dni: string; nombre_completo: string; cargo?: string; area?: string }
    | { type: 'new'; dni: string; nombre_completo: string; cargo?: string; area?: string }
  >;
  examenesParaTodos: ExamenSolicitudSnapInput[];
  examenesPorPaciente: Record<number, ExamenSolicitudSnapInput[]>;
  pacientesPedidoTodos?: Array<{
    dni: string;
    nombre_completo: string;
    cargo?: string | null;
    area?: string | null;
  }>;
}): NuevoPedidoSnapshot | null {
  const pacientesOut: SnapshotPaciente[] = [];

  const pushExamenes = (pac: SnapshotPaciente, exams: ExamenSolicitudSnapInput[]) => {
    for (const ex of exams) agregarExamenAlPacienteSnap(pac, ex);
  };

  if (params.pacientes.length > 0) {
    params.pacientes.forEach((p, idx) => {
      const pac = pacienteSnapBase(p.dni, p.nombre_completo, p.cargo, p.area);
      const especificos = params.examenesPorPaciente[idx] ?? [];
      pushExamenes(pac, [...especificos, ...params.examenesParaTodos]);
      if (pac.perfiles.length > 0 || pac.adicionales.length > 0) pacientesOut.push(pac);
    });
  } else if (params.examenesParaTodos.length > 0) {
    const lista =
      params.pacientesPedidoTodos?.length
        ? params.pacientesPedidoTodos
        : [{ dni: '—', nombre_completo: 'Todos los pacientes' }];
    for (const pp of lista) {
      const pac = pacienteSnapBase(pp.dni, pp.nombre_completo, pp.cargo, pp.area);
      pushExamenes(pac, params.examenesParaTodos);
      if (pac.perfiles.length > 0 || pac.adicionales.length > 0) pacientesOut.push(pac);
    }
  }

  if (!pacientesOut.length) return null;

  return normalizarSnapshot({
    version: 2,
    generado_en: new Date().toISOString(),
    sede_id: params.sede_id,
    empresa_id: params.empresa_id,
    pedido_id: params.pedido_id,
    pacientes: pacientesOut,
  });
}

/** Reconstruye snapshot complementaria desde detalle de solicitud (fallback en vendedor). */
export function buildSnapshotDesdeSolicitudDetalle(
  detalle: {
    pacientes: Array<{
      id: number;
      dni?: string | null;
      nombre_completo?: string | null;
      cargo?: string | null;
      area?: string | null;
      pedido_paciente_dni?: string | null;
      pedido_paciente_nombre?: string | null;
      pedido_paciente_cargo?: string | null;
      pedido_paciente_area?: string | null;
    }>;
    examenes: Array<{
      solicitud_agregar_paciente_id?: number | null;
      examen_id: number;
      cantidad: number;
      examen_nombre?: string | null;
      perfil_origen_id?: number | null;
      perfil_origen_nombre?: string | null;
      perfil_origen_tipo_emo?: string | null;
    }>;
  },
  meta: { pedido_id: number; empresa_id: number | null; sede_id: number | null },
  opciones?: {
    pedidoPacientes?: Array<{
      dni: string;
      nombre_completo: string;
      cargo?: string | null;
      area?: string | null;
    }>;
  }
): NuevoPedidoSnapshot | null {
  const globalRows = detalle.examenes.filter((e) => e.solicitud_agregar_paciente_id == null);
  const pacientesOut: SnapshotPaciente[] = [];

  const rowToExam = (row: (typeof detalle.examenes)[number]): ExamenSolicitudSnapInput => ({
    examen_id: row.examen_id,
    nombre: row.examen_nombre?.trim() || `Examen ${row.examen_id}`,
    cantidad: row.cantidad,
    perfil_origen_id: row.perfil_origen_id ?? undefined,
    perfil_origen_nombre: row.perfil_origen_nombre ?? undefined,
    perfil_origen_tipo_emo: row.perfil_origen_tipo_emo ?? undefined,
  });

  if (detalle.pacientes.length > 0) {
    for (const p of detalle.pacientes) {
      const dni = (p.dni || p.pedido_paciente_dni || '').trim();
      const nombre = (p.nombre_completo || p.pedido_paciente_nombre || '').trim();
      if (!dni || !nombre) continue;
      const pac = pacienteSnapBase(
        dni,
        nombre,
        p.cargo ?? p.pedido_paciente_cargo,
        p.area ?? p.pedido_paciente_area
      );
      const especificos = detalle.examenes.filter((e) => e.solicitud_agregar_paciente_id === p.id);
      for (const ex of [...especificos, ...globalRows].map(rowToExam)) {
        agregarExamenAlPacienteSnap(pac, ex);
      }
      if (pac.perfiles.length > 0 || pac.adicionales.length > 0) pacientesOut.push(pac);
    }
  } else if (globalRows.length > 0) {
    const lista =
      opciones?.pedidoPacientes?.length
        ? opciones.pedidoPacientes
        : [{ dni: '—', nombre_completo: 'Todos los pacientes' }];
    for (const pp of lista) {
      const pac = pacienteSnapBase(pp.dni, pp.nombre_completo, pp.cargo, pp.area);
      for (const ex of globalRows.map(rowToExam)) agregarExamenAlPacienteSnap(pac, ex);
      if (pac.perfiles.length > 0 || pac.adicionales.length > 0) pacientesOut.push(pac);
    }
  }

  if (!pacientesOut.length) return null;

  return normalizarSnapshot({
    version: 2,
    generado_en: new Date().toISOString(),
    sede_id: meta.sede_id,
    empresa_id: meta.empresa_id,
    pedido_id: meta.pedido_id,
    pacientes: pacientesOut,
  });
}

/**
 * Vista Personas: copia directa del snapshot (perfiles + adicionales por paciente).
 */
export function derivarPacientesVistaDesdeSnapshot(
  snapshot: NuevoPedidoSnapshot
): PacienteFacturaVista[] {
  return snapshot.pacientes.map((pac, idx) => {
    const examenes_por_perfil: Record<string, number[]> = {};
    for (const pr of pac.perfiles) {
      examenes_por_perfil[clavePerfil(pr.perfil_id, pr.emo_tipo, pr.condiciones?.codigos)] =
        pr.examenes.map(
        (e) => e.examen_id
      );
    }

    const examenes: NonNullable<PacienteFacturaVista['examenes']> = [
      ...pac.perfiles.flatMap((pr) =>
        pr.examenes.map((e) => ({
          examen_id: e.examen_id,
          nombre: e.nombre,
          estado: 'PENDIENTE' as const,
          completado: false,
          es_adicional: false,
        }))
      ),
      ...pac.adicionales.map((e) => ({
        examen_id: e.examen_id,
        nombre: e.nombre,
        estado: 'PENDIENTE' as const,
        completado: false,
        es_adicional: true,
      })),
    ];

    const pedidoPacienteId = Number(pac.pedido_paciente_id);
    return {
      // Preferir el id real de pedido_pacientes; nunca inventar 1..n (rompe asignaciones).
      id:
        Number.isFinite(pedidoPacienteId) && pedidoPacienteId > 0
          ? pedidoPacienteId
          : -(idx + 1),
      dni: pac.dni,
      nombre_completo: pac.nombre_completo,
      cargo: pac.cargo ?? null,
      area: pac.area ?? null,
      emo_perfil_id: pac.perfiles[0]?.perfil_id ?? null,
      emo_tipo: pac.perfiles[0]?.emo_tipo ?? null,
      perfiles_aplicados: pac.perfiles.map((p) => ({
        emo_perfil_id: p.perfil_id,
        perfil_nombre: p.perfil_nombre,
        emo_tipo: p.emo_tipo,
        condiciones: p.condiciones ?? { codigos: [], nota: null },
      })),
      examenes,
      examenes_adicionales_ids: pac.adicionales.map((e) => e.examen_id),
      examenes_por_perfil,
    };
  });
}

/** Sustituye ids temporales/inventados por los `pedido_pacientes.id` reales (match por DNI). */
export function alinearIdsPacientesVistaConPedido(
  vista: PacienteFacturaVista[],
  pacientesPedido: Array<{ id: number; dni?: string | null }>
): PacienteFacturaVista[] {
  const byDni = new Map<string, number>();
  for (const p of pacientesPedido) {
    const id = Number(p.id);
    const dni = String(p.dni ?? '')
      .trim()
      .toLowerCase();
    if (!dni || !Number.isFinite(id) || id <= 0) continue;
    byDni.set(dni, id);
  }
  return vista.map((p, idx) => {
    const realId = byDni.get(
      String(p.dni ?? '')
        .trim()
        .toLowerCase()
    );
    if (realId != null) return { ...p, id: realId };
    const current = Number(p.id);
    if (Number.isFinite(current) && current > 0 && [...byDni.values()].includes(current)) {
      return p;
    }
    return { ...p, id: -(idx + 1) };
  });
}

/**
 * Vista Perfiles / Lista / itemsExtra: recorre cada paciente, agrupa exámenes de perfil
 * y acumula adicionales (incluye precio por examen del snapshot).
 */
export function derivarPreviewItemsDesdeSnapshot(
  snapshot: NuevoPedidoSnapshot
): PreviewCotizacionItem[] {
  type MetaPerfil = {
    perfilId: number;
    perfilNombre: string;
    tipoEmo: EmoTipo;
    condiciones: CondicionesItemPerfil;
  };
  const perfilBuckets = new Map<
    string,
    Map<
      number,
      {
        cantidad: number;
        meta: MetaPerfil;
        nombre: string;
        precio: number;
        retirado?: boolean;
      }
    >
  >();
  const extraBucket = new Map<
    number,
    { cantidad: number; nombre: string; precio: number; retirado?: boolean }
  >();

  for (const pac of snapshot.pacientes) {
    for (const pr of pac.perfiles) {
      const condiciones = normalizarCondicionesItem(pr.condiciones);
      const bucketKey = clavePerfil(pr.perfil_id, pr.emo_tipo, condiciones.codigos);
      let bucket = perfilBuckets.get(bucketKey);
      if (!bucket) {
        bucket = new Map();
        perfilBuckets.set(bucketKey, bucket);
      }
      for (const ex of pr.examenes) {
        const prev = bucket.get(ex.examen_id);
        bucket.set(ex.examen_id, {
          cantidad: (prev?.cantidad ?? 0) + 1,
          nombre: ex.nombre,
          precio: combinarPrecioAgregado(prev?.precio, ex.precio, ex.retirado || prev?.retirado),
          retirado: Boolean(ex.retirado || prev?.retirado),
          meta: {
            perfilId: pr.perfil_id,
            perfilNombre: pr.perfil_nombre,
            tipoEmo: pr.emo_tipo,
            condiciones,
          },
        });
      }
    }
    for (const ex of pac.adicionales) {
      const prev = extraBucket.get(ex.examen_id);
      extraBucket.set(ex.examen_id, {
        cantidad: (prev?.cantidad ?? 0) + 1,
        nombre: ex.nombre,
        precio: combinarPrecioAgregado(prev?.precio, ex.precio, ex.retirado || prev?.retirado),
        retirado: Boolean(ex.retirado || prev?.retirado),
      });
    }
  }

  const items: PreviewCotizacionItem[] = [];

  const perfilKeysOrdenados = [...perfilBuckets.keys()].sort((a, b) => {
    const na = perfilBuckets.get(a)?.values().next().value?.meta.perfilNombre ?? a;
    const nb = perfilBuckets.get(b)?.values().next().value?.meta.perfilNombre ?? b;
    return na.localeCompare(nb, 'es');
  });

  for (const bucketKey of perfilKeysOrdenados) {
    const bucket = perfilBuckets.get(bucketKey);
    if (!bucket) continue;
    for (const exId of [...bucket.keys()].sort((a, b) => a - b)) {
      const { cantidad, meta, nombre, precio, retirado } = bucket.get(exId)!;
      items.push({
        examen_id: exId,
        nombre,
        cantidad,
        precio_base: precio,
        precio_final: precio,
        tipo_item: 'EXAMEN',
        perfil_origen_id: meta.perfilId,
        perfil_origen_nombre: meta.perfilNombre,
        perfil_origen_tipo_emo: meta.tipoEmo,
        perfil_origen_condiciones: meta.condiciones,
        ...(retirado ? { retirado_de_cotizacion: true } : {}),
      });
    }
  }

  for (const exId of [...extraBucket.keys()].sort((a, b) => a - b)) {
    const { cantidad, nombre, precio, retirado } = extraBucket.get(exId)!;
    items.push({
      examen_id: exId,
      nombre,
      cantidad,
      precio_base: precio,
      precio_final: precio,
      tipo_item: 'EXAMEN',
      ...(retirado ? { retirado_de_cotizacion: true } : {}),
    });
  }

  return items;
}

/** Ítems de cotización API derivados del snapshot (misma lógica que preview + snapshots de perfil). */
export function derivarCotizacionItemsDesdeSnapshot(snapshot: NuevoPedidoSnapshot): Array<{
  tipo_item: 'EXAMEN';
  examen_id: number;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  examenes_snapshot_json?: Record<string, unknown>;
}> {
  return derivarPreviewItemsDesdeSnapshot(snapshot).map((p) => {
    const precioRaw = Number(p.precio_final);
    const precioCliente = Number.isFinite(precioRaw) ? precioRaw : 0;
    const snapBase = (
      p.perfil_origen_id
        ? buildExamenDePerfilSnapshot({
            perfil_origen_id: p.perfil_origen_id,
            perfil_origen_nombre: p.perfil_origen_nombre ?? null,
            perfil_origen_tipo_emo: p.perfil_origen_tipo_emo ?? null,
            examen_id: p.examen_id,
            nombre: p.nombre,
            condiciones: p.perfil_origen_condiciones ?? null,
          })
        : {
            origen: 'pedido_examen',
            snapshot_at: new Date().toISOString(),
            examen_id: p.examen_id,
            nombre_catalogo: p.nombre,
          }
    ) as Record<string, unknown>;
    const snap = congelarPrecioEnSnapshotPedido(snapBase, precioCliente, 0);
    return {
      tipo_item: 'EXAMEN' as const,
      examen_id: p.examen_id,
      nombre: p.nombre,
      cantidad: p.cantidad,
      precio_base: 0,
      precio_final: precioCliente,
      examenes_snapshot_json: snap,
    };
  });
}

/** @deprecated Usar derivarPreviewItemsDesdeSnapshot(construirSnapshotDesdePedido(state)). */
export function buildPreviewItemsFromNuevoPedido(state: NuevoPedidoState): PreviewCotizacionItem[] {
  return derivarPreviewItemsDesdeSnapshot(construirSnapshotDesdePedido(state));
}

/** @deprecated Usar derivarPacientesVistaDesdeSnapshot. */
export function buildPacientesVistaFromNuevoPedido(state: NuevoPedidoState): PacienteFacturaVista[] {
  return derivarPacientesVistaDesdeSnapshot(construirSnapshotDesdePedido(state));
}

export function buildCrearPedidoPayloadDesdeSnapshot(
  snapshot: NuevoPedidoSnapshot
): CrearPedidoDesdeWizardPayload | null {
  if (!snapshot.empresa_id || !snapshot.sede_id || snapshot.pacientes.length === 0) return null;
  if (!snapshotTieneExamenes(snapshot)) return null;

  return {
    empresa_id: snapshot.empresa_id,
    sede_id: snapshot.sede_id,
    total_empleados: snapshot.pacientes.length,
    pacientes: snapshot.pacientes,
  };
}

export function buildCrearPedidoDesdeWizard(state: NuevoPedidoState): CrearPedidoDesdeWizardPayload | null {
  return buildCrearPedidoPayloadDesdeSnapshot(construirSnapshotDesdePedido(state));
}

function migrarSnapshotV1(raw: NuevoPedidoSnapshotV1): NuevoPedidoSnapshot | null {
  if (Array.isArray((raw as NuevoPedidoSnapshot).pacientes)) {
    return normalizarSnapshot(raw as unknown as NuevoPedidoSnapshot);
  }

  if (raw.pacientes_detalle?.length) {
    return normalizarSnapshot({
      version: 2,
      generado_en: raw.generado_en,
      sede_id: raw.sede_id,
      empresa_id: raw.empresa_id,
      pacientes: raw.pacientes_detalle.map((det) => ({
        dni: det.dni,
        nombre_completo: det.nombre_completo,
        cargo: det.cargo,
        area: det.area,
        perfiles: det.perfiles.map((pr) => ({
          perfil_id: pr.perfil_id,
          perfil_nombre: pr.perfil_nombre,
          emo_tipo: pr.emo_tipo,
          examenes: det.examenes
            .filter(
              (e) =>
                e.origen === 'perfil' &&
                e.perfil_id === pr.perfil_id &&
                e.emo_tipo === pr.emo_tipo
            )
            .map((e) => refExamen(e.examen_id, e.nombre)),
        })),
        adicionales: det.examenes
          .filter((e) => e.origen === 'individual')
          .map((e) => refExamen(e.examen_id, e.nombre)),
      })),
    });
  }

  if (raw.pacientes_vista?.length) {
    return normalizarSnapshot({
      version: 2,
      generado_en: raw.generado_en,
      sede_id: raw.sede_id,
      empresa_id: raw.empresa_id,
      pacientes: raw.pacientes_vista.map((pv) => {
        const perfiles: SnapshotPerfilPaciente[] = [];
        for (const pr of pv.perfiles_aplicados ?? []) {
          const perfilId = Number(pr.emo_perfil_id);
          const emoTipo = String(pr.emo_tipo ?? '').toUpperCase() as EmoTipo;
          if (!Number.isFinite(perfilId) || perfilId <= 0 || !TIPOS_EMO_VALIDOS.has(emoTipo)) {
            continue;
          }
          const cond = normalizarCondicionesItem(
            (pr as { condiciones?: unknown }).condiciones
          );
          const key = clavePerfil(perfilId, emoTipo, cond.codigos);
          const ids =
            pv.examenes_por_perfil?.[key] ??
            pv.examenes_por_perfil?.[`${perfilId}|${emoTipo}`] ??
            [];
          perfiles.push({
            perfil_id: perfilId,
            perfil_nombre: String(pr.perfil_nombre ?? `Perfil ${perfilId}`),
            emo_tipo: emoTipo,
            condiciones: cond,
            examenes: ids.map((id) => {
              const ex = pv.examenes?.find((e) => e.examen_id === id);
              return refExamen(id, ex?.nombre ?? `Examen ${id}`);
            }),
          });
        }
        const adicionales = (pv.examenes_adicionales_ids ?? []).map((id) => {
          const ex = pv.examenes?.find((e) => e.examen_id === id);
          return refExamen(id, ex?.nombre ?? `Examen ${id}`);
        });
        return {
          dni: pv.dni,
          nombre_completo: pv.nombre_completo,
          cargo: pv.cargo ?? undefined,
          area: pv.area ?? undefined,
          perfiles,
          adicionales,
        };
      }),
    });
  }

  return normalizarSnapshot({
    version: 2,
    generado_en: raw.generado_en,
    sede_id: raw.sede_id,
    empresa_id: raw.empresa_id,
    pacientes: [],
  });
}

function parseSnapshotJsonField(raw: unknown): Record<string, unknown> | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
}

function parseExamenRefDesdePedido(raw: unknown): SnapshotExamenRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const examen_id = Number(o.examen_id ?? o.id);
  if (!Number.isFinite(examen_id) || examen_id <= 0) return null;
  const nombre = o.nombre != null ? String(o.nombre).trim() : '';
  const precioRaw = o.precio ?? o.precio_cliente;
  const retirado = Boolean(o.retirado);
  const motivo_ausencia =
    o.motivo_ausencia != null ? String(o.motivo_ausencia).trim() || undefined : undefined;
  if (retirado) {
    return refExamenRetirado(
      examen_id,
      nombre || `Examen ${examen_id}`,
      precioSnapshotSigned(Number(precioRaw)),
      motivo_ausencia
    );
  }
  return refExamen(examen_id, nombre || `Examen ${examen_id}`, precioSnapshot(Number(precioRaw)));
}

/** Líneas `nombre:precio` por examen_id único en el snapshot (debug / verificación). */
export function listaPreciosSnapshotDebug(snapshot: NuevoPedidoSnapshot): string[] {
  const porExamen = new Map<number, { nombre: string; precio: number }>();
  for (const pac of snapshot.pacientes) {
    for (const pr of pac.perfiles) {
      for (const ex of pr.examenes) {
        porExamen.set(ex.examen_id, {
          nombre: ex.nombre.trim() || `examen_${ex.examen_id}`,
          precio: Number(ex.precio) || 0,
        });
      }
    }
    for (const ex of pac.adicionales) {
      porExamen.set(ex.examen_id, {
        nombre: ex.nombre.trim() || `examen_${ex.examen_id}`,
        precio: Number(ex.precio) || 0,
      });
    }
  }
  return [...porExamen.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, { nombre, precio }]) => `${nombre}:${precio}`);
}

/** Líneas `nombre:precio` con precio superficial distinto de 0. */
export function listaPreciosSnapshotSoloNoCero(snapshot: NuevoPedidoSnapshot): string[] {
  return listaPreciosSnapshotDebug(snapshot).filter((line) => !line.endsWith(':0'));
}

export type ResumenPacienteSnapshotDebug = {
  dni: string;
  nombre: string;
  perfiles: Array<{
    perfil: string;
    emo_tipo: string;
    examenes: string[];
  }>;
  adicionales: string[];
};

/** Resumen jerárquico paciente → perfiles → exámenes + adicionales (debug / consola). */
export function resumenEstructuraSnapshotParaDebug(
  snapshot: NuevoPedidoSnapshot
): ResumenPacienteSnapshotDebug[] {
  const fmtEx = (nombre: string, precio: number) => {
    const p = Number(precio) || 0;
    const n = nombre.trim() || '—';
    return p > 0 ? `${n}:${p}` : n;
  };
  return snapshot.pacientes.map((pac) => ({
    dni: pac.dni,
    nombre: pac.nombre_completo,
    perfiles: pac.perfiles.map((pr) => ({
      perfil: pr.perfil_nombre,
      emo_tipo: pr.emo_tipo,
      examenes: pr.examenes.map((ex) => fmtEx(ex.nombre, ex.precio)),
    })),
    adicionales: pac.adicionales.map((ex) => fmtEx(ex.nombre, ex.precio)),
  }));
}

/** Mapa examen_id → precio desde ítems de cotización (prefiere el mayor precio > 0 por examen). */
export function preciosPorExamenIdDesdeCotizacionItems(
  items: Array<{ examen_id?: number | null; precio_final?: number | null }>
): Record<number, number> {
  const out: Record<number, number> = {};
  for (const it of items) {
    if (it.examen_id == null) continue;
    const id = Number(it.examen_id);
    const p = Number(it.precio_final);
    if (!Number.isFinite(p)) continue;
    const prev = out[id];
    if (prev === undefined) {
      out[id] = p;
    } else if (p > 0 && prev <= 0) {
      out[id] = p;
    } else if (p > prev) {
      out[id] = p;
    }
  }
  return out;
}

function parsePerfilDesdePedido(raw: unknown): SnapshotPerfilPaciente | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const perfil_id = Number(o.perfil_id);
  const emo_tipo = String(o.emo_tipo ?? '').toUpperCase() as EmoTipo;
  if (!Number.isFinite(perfil_id) || perfil_id <= 0) return null;
  if (!TIPOS_EMO_VALIDOS.has(emo_tipo)) return null;
  const examenes = (Array.isArray(o.examenes) ? o.examenes : [])
    .map(parseExamenRefDesdePedido)
    .filter((x): x is SnapshotExamenRef => x != null);
  return {
    perfil_id,
    perfil_nombre: String(o.perfil_nombre ?? `Perfil ${perfil_id}`).trim(),
    emo_tipo,
    examenes,
    condiciones: normalizarCondicionesItem(o.condiciones),
  };
}

/** Quita un examen de adicionales (todas las ocurrencias del id). */
function removerExamenDeAdicionales(pac: SnapshotPaciente, examenId: number): void {
  pac.adicionales = pac.adicionales.filter((e) => Number(e.examen_id) !== Number(examenId));
}

/**
 * Asigna un perfil EMO a pacientes del snapshot (por DNI o a todos).
 * Escribe el perfil completo (id + nombre + examenes con nombre/precio).
 * No consulta el catálogo: `examenes` debe venir ya resuelto del picker.
 */
export function asignarPerfilEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  opts: {
    /** DNIs normalizados (lowercase). Vacío / omitido = todos. */
    dnis?: Set<string> | string[];
    perfil_id: number;
    perfil_nombre: string;
    emo_tipo: EmoTipo | string;
    examenes: Array<{ examen_id: number; nombre: string; precio?: number }>;
    /** Condicionales de ESTA asignación (vacío = perfil base). */
    condiciones?: CondicionesItemPerfil | null;
  }
): NuevoPedidoSnapshot {
  const perfilId = Number(opts.perfil_id);
  const tipo = String(opts.emo_tipo ?? 'PREOC').toUpperCase() as EmoTipo;
  const perfilNombre = String(opts.perfil_nombre ?? '').trim() || `Perfil ${perfilId}`;
  const condiciones = normalizarCondicionesItem(opts.condiciones);
  if (!Number.isFinite(perfilId) || perfilId <= 0 || !TIPOS_EMO_VALIDOS.has(tipo)) {
    return normalizarSnapshot(snapshot);
  }
  const dnisFiltro =
    opts.dnis == null
      ? null
      : opts.dnis instanceof Set
        ? opts.dnis
        : new Set(
            [...opts.dnis]
              .map((d) => String(d ?? '').trim().toLowerCase())
              .filter(Boolean)
          );
  const examenesIn = (opts.examenes ?? [])
    .map((e) => ({
      examen_id: Number(e.examen_id),
      nombre: String(e.nombre || `Examen ${e.examen_id}`).trim(),
      precio: Number(e.precio) || 0,
    }))
    .filter((e) => Number.isFinite(e.examen_id) && e.examen_id > 0 && e.nombre.length > 0);

  const keyNueva = perfilCondKey(perfilId, tipo, condiciones.codigos);
  const out = clonarSnapshotCompleto(snapshot);
  out.generado_en = new Date().toISOString();
  out.pacientes = out.pacientes.map((pac) => {
    const dni = dniNormalizadoSnapshot(pac.dni);
    if (dnisFiltro && dnisFiltro.size > 0 && !dnisFiltro.has(dni)) return pac;

    const ya = pac.perfiles.find(
      (pr) =>
        perfilCondKey(pr.perfil_id, pr.emo_tipo, pr.condiciones?.codigos) === keyNueva
    );
    if (ya) {
      // Actualiza nombre si venía vacío / genérico.
      if (!String(ya.perfil_nombre ?? '').trim()) {
        ya.perfil_nombre = perfilNombre;
      }
      ya.condiciones = condiciones;
      const idsYa = new Set(ya.examenes.map((e) => Number(e.examen_id)));
      for (const ex of examenesIn) {
        if (idsYa.has(ex.examen_id)) continue;
        ya.examenes.push(refExamen(ex.examen_id, ex.nombre, ex.precio));
        idsYa.add(ex.examen_id);
        removerExamenDeAdicionales(pac, ex.examen_id);
      }
      return pac;
    }

    const examenesNuevos = examenesIn.map((ex) => refExamen(ex.examen_id, ex.nombre, ex.precio));
    for (const ex of examenesNuevos) {
      removerExamenDeAdicionales(pac, ex.examen_id);
    }
    pac.perfiles = [
      ...pac.perfiles,
      {
        perfil_id: perfilId,
        perfil_nombre: perfilNombre,
        emo_tipo: tipo,
        examenes: examenesNuevos,
        condiciones,
      },
    ];
    return pac;
  });
  return normalizarSnapshot(out);
}

/**
 * Actualiza condicionales de UNA variante de perfil en el snapshot
 * (identidad = perfil_id + tipo + firma previa de códigos).
 */
export function actualizarCondicionesPerfilEnSnapshot(
  snapshot: NuevoPedidoSnapshot,
  opts: {
    perfil_id: number;
    emo_tipo: EmoTipo | string;
    /** Códigos actuales de la variante a editar (identidad previa). */
    codigosPrevios?: string[] | null;
    condiciones: CondicionesItemPerfil;
    dnis?: Set<string> | string[];
  }
): NuevoPedidoSnapshot {
  const perfilId = Number(opts.perfil_id);
  const tipo = String(opts.emo_tipo ?? '').toUpperCase() as EmoTipo;
  const keyPrev = perfilCondKey(perfilId, tipo, opts.codigosPrevios);
  const nextCond = normalizarCondicionesItem(opts.condiciones);
  const dnisFiltro =
    opts.dnis == null
      ? null
      : opts.dnis instanceof Set
        ? opts.dnis
        : new Set(
            [...opts.dnis]
              .map((d) => String(d ?? '').trim().toLowerCase())
              .filter(Boolean)
          );
  const out = clonarSnapshotCompleto(snapshot);
  out.generado_en = new Date().toISOString();
  out.pacientes = out.pacientes.map((pac) => {
    const dni = dniNormalizadoSnapshot(pac.dni);
    if (dnisFiltro && dnisFiltro.size > 0 && !dnisFiltro.has(dni)) return pac;
    pac.perfiles = pac.perfiles.map((pr) => {
      if (perfilCondKey(pr.perfil_id, pr.emo_tipo, pr.condiciones?.codigos) !== keyPrev) {
        return pr;
      }
      return { ...pr, condiciones: nextCond };
    });
    return pac;
  });
  return normalizarSnapshot(out);
}

/**
 * Reconstruye snapshot v2 desde pacientes del pedido + líneas de cotización con `perfil_origen_*`.
 * Útil cuando el JSON wizard de pacientes se corrompió (p. ej. snapshot plano al asignar).
 */
export function reconstruirSnapshotDesdePacientesYItemsCotizacion(
  meta: { empresa_id: number | null; sede_id: number | null; pedido_id?: number | null; cotizacion_id?: number | null },
  pacientesRaw: Array<{
    id?: number;
    dni?: string | null;
    nombre_completo?: string | null;
    cargo?: string | null;
    area?: string | null;
    perfiles_aplicados?: Array<{
      emo_perfil_id?: number;
      perfil_nombre?: string;
      emo_tipo?: string | null;
    }>;
    emo_perfil_id?: number | null;
    emo_tipo?: string | null;
    examenes?: Array<{ examen_id: number; nombre?: string }>;
  }>,
  items: Array<{
    examen_id?: number | null;
    nombre?: string;
    cantidad?: number;
    precio_final?: number | null;
    precio_base?: number | null;
    perfil_origen_id?: number | null;
    perfil_origen_nombre?: string | null;
    perfil_origen_tipo_emo?: string | null;
    tipo_item?: string | null;
    perfil_id?: number | null;
    tipo_emo?: string | null;
  }>
): NuevoPedidoSnapshot | null {
  if (!Array.isArray(pacientesRaw) || pacientesRaw.length === 0) return null;

  const pacientes: SnapshotPaciente[] = [];
  for (const raw of pacientesRaw) {
    const dni = String(raw.dni ?? '').trim();
    const nombre_completo = String(raw.nombre_completo ?? '').trim();
    if (!dni || !nombre_completo) continue;
    const pedidoPacienteId = Number(raw.id);
    const perfilesMap = new Map<string, SnapshotPerfilPaciente>();

    const registrarPerfilMeta = (
      perfilId: number,
      nombre: string,
      tipoRaw: string | null | undefined
    ) => {
      const tipo = String(tipoRaw ?? 'PREOC').toUpperCase() as EmoTipo;
      if (!TIPOS_EMO_VALIDOS.has(tipo) || !(perfilId > 0)) return;
      const key = clavePerfil(perfilId, tipo);
      if (!perfilesMap.has(key)) {
        perfilesMap.set(key, {
          perfil_id: perfilId,
          perfil_nombre: nombre || `Perfil ${perfilId}`,
          emo_tipo: tipo,
          examenes: [],
        });
      }
    };

    for (const pf of raw.perfiles_aplicados ?? []) {
      registrarPerfilMeta(
        Number(pf.emo_perfil_id),
        String(pf.perfil_nombre ?? ''),
        pf.emo_tipo
      );
    }
    if (raw.emo_perfil_id != null) {
      registrarPerfilMeta(Number(raw.emo_perfil_id), '', raw.emo_tipo);
    }

    pacientes.push({
      pedido_paciente_id:
        Number.isFinite(pedidoPacienteId) && pedidoPacienteId > 0 ? pedidoPacienteId : null,
      dni,
      nombre_completo,
      cargo: raw.cargo != null ? String(raw.cargo).trim() || undefined : undefined,
      area: raw.area != null ? String(raw.area).trim() || undefined : undefined,
      perfiles: [...perfilesMap.values()],
      adicionales: [],
    });
  }

  if (!pacientes.length) return null;

  const pacientePorDni = pacientes;
  const examenesAsignadosPorPac = new Map<string, Set<number>>();
  for (let i = 0; i < pacientesRaw.length; i++) {
    const raw = pacientesRaw[i]!;
    const dni = dniNormalizadoSnapshot(String(raw.dni ?? ''));
    const ids = new Set(
      (raw.examenes ?? []).map((e) => Number(e.examen_id)).filter((id) => id > 0)
    );
    examenesAsignadosPorPac.set(dni, ids);
  }

  for (const it of items ?? []) {
    const exId = Number(it.examen_id);
    if (!Number.isFinite(exId) || exId <= 0) continue;
    const precio = Number(it.precio_final ?? it.precio_base) || 0;
    const nombre = String(it.nombre || `Examen ${exId}`);
    const origenId = Number(it.perfil_origen_id ?? 0);
    const tipoOrigen = String(it.perfil_origen_tipo_emo ?? '').toUpperCase() as EmoTipo;
    const esLineaPerfil =
      String(it.tipo_item ?? '').toUpperCase() === 'PERFIL' ||
      (Number(it.perfil_id) > 0 && !(exId > 0));

    if (esLineaPerfil) {
      const pid = Number(it.perfil_id ?? it.perfil_origen_id);
      const tipo = String(it.tipo_emo ?? it.perfil_origen_tipo_emo ?? 'PREOC').toUpperCase() as EmoTipo;
      if (!(pid > 0) || !TIPOS_EMO_VALIDOS.has(tipo)) continue;
      for (const pac of pacientePorDni) {
        const tiene = pac.perfiles.some(
          (pr) => Number(pr.perfil_id) === pid && String(pr.emo_tipo).toUpperCase() === tipo
        );
        if (!tiene) {
          pac.perfiles.push({
            perfil_id: pid,
            perfil_nombre: String(it.nombre || `Perfil ${pid}`),
            emo_tipo: tipo,
            examenes: [],
          });
        }
      }
      continue;
    }

    if (origenId > 0 && TIPOS_EMO_VALIDOS.has(tipoOrigen)) {
      const destinos = pacientePorDni.filter((pac) =>
        pac.perfiles.some(
          (pr) =>
            Number(pr.perfil_id) === origenId &&
            String(pr.emo_tipo).toUpperCase() === tipoOrigen
        )
      );
      const targets = destinos.length > 0 ? destinos : pacientePorDni;
      for (const pac of targets) {
        let perfil = pac.perfiles.find(
          (pr) =>
            Number(pr.perfil_id) === origenId &&
            String(pr.emo_tipo).toUpperCase() === tipoOrigen
        );
        if (!perfil) {
          perfil = {
            perfil_id: origenId,
            perfil_nombre: String(it.perfil_origen_nombre || `Perfil ${origenId}`),
            emo_tipo: tipoOrigen,
            examenes: [],
          };
          pac.perfiles.push(perfil);
        }
        if (!perfil.examenes.some((e) => Number(e.examen_id) === exId)) {
          perfil.examenes.push(refExamen(exId, nombre, precio));
        }
        removerExamenDeAdicionales(pac, exId);
      }
      continue;
    }

    // Sin origen: adicional para quien lo tiene asignado, o a todos si no hay data.
    let puestos = 0;
    for (const pac of pacientePorDni) {
      const asignados = examenesAsignadosPorPac.get(dniNormalizadoSnapshot(pac.dni));
      if (asignados && asignados.size > 0 && !asignados.has(exId)) continue;
      if (pac.perfiles.some((pr) => pr.examenes.some((e) => Number(e.examen_id) === exId))) {
        continue;
      }
      if (!pac.adicionales.some((e) => Number(e.examen_id) === exId)) {
        pac.adicionales.push(refExamen(exId, nombre, precio));
      }
      puestos += 1;
    }
    if (puestos === 0) {
      for (const pac of pacientePorDni) {
        if (pac.perfiles.some((pr) => pr.examenes.some((e) => Number(e.examen_id) === exId))) {
          continue;
        }
        if (!pac.adicionales.some((e) => Number(e.examen_id) === exId)) {
          pac.adicionales.push(refExamen(exId, nombre, precio));
        }
      }
    }
  }

  // Rellenar exámenes de paciente no cubiertos por ítems → adicionales
  for (let i = 0; i < pacientesRaw.length; i++) {
    const raw = pacientesRaw[i]!;
    const pac = pacientes.find(
      (p) => dniNormalizadoSnapshot(p.dni) === dniNormalizadoSnapshot(String(raw.dni ?? ''))
    );
    if (!pac) continue;
    for (const ex of raw.examenes ?? []) {
      const exId = Number(ex.examen_id);
      if (!(exId > 0)) continue;
      const enPerfil = pac.perfiles.some((pr) =>
        pr.examenes.some((e) => Number(e.examen_id) === exId)
      );
      if (enPerfil) continue;
      if (!pac.adicionales.some((e) => Number(e.examen_id) === exId)) {
        pac.adicionales.push(refExamen(exId, String(ex.nombre || `Examen ${exId}`), 0));
      }
    }
  }

  // No dejar perfiles vacíos: dispara la desincronía Personas (tag) vs Perfiles (sin grupo).
  for (const pac of pacientes) {
    limpiarPerfilesVacios(pac);
  }

  if (!snapshotTieneExamenes({ version: 2, generado_en: '', ...meta, pacientes })) {
    return null;
  }

  return normalizarSnapshot({
    version: 2,
    generado_en: new Date().toISOString(),
    sede_id: meta.sede_id,
    empresa_id: meta.empresa_id,
    pedido_id: meta.pedido_id ?? null,
    cotizacion_id: meta.cotizacion_id ?? null,
    pacientes,
  });
}

/** Parsea `pedido_pacientes.examenes_snapshot_json` del wizard (origen `nuevo_pedido_wizard`). */
export function parseWizardPacienteSnapshotJson(raw: unknown): {
  perfiles: SnapshotPerfilPaciente[];
  adicionales: SnapshotExamenRef[];
} | null {
  const snap = parseSnapshotJsonField(raw);
  if (!snap || snap.origen !== 'nuevo_pedido_wizard') return null;
  const perfiles = (Array.isArray(snap.perfiles) ? snap.perfiles : [])
    .map(parsePerfilDesdePedido)
    .filter((x): x is SnapshotPerfilPaciente => x != null);
  const adicionales = (Array.isArray(snap.adicionales) ? snap.adicionales : [])
    .map(parseExamenRefDesdePedido)
    .filter((x): x is SnapshotExamenRef => x != null);
  if (!perfiles.length && !adicionales.length) return null;
  return { perfiles, adicionales };
}

export type PacientePedidoSnapshotRaw = {
  id?: number;
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  examenes_snapshot_json?: unknown;
};

/**
 * Reconstruye el snapshot v2 desde pacientes del pedido (GET pacientes-examenes).
 * Requiere `examenes_snapshot_json` con origen wizard en cada fila.
 */
export function reconstruirSnapshotDesdePedidoPacientes(
  meta: { empresa_id: number | null; sede_id: number | null },
  pacientesRaw: PacientePedidoSnapshotRaw[]
): NuevoPedidoSnapshot | null {
  if (!Array.isArray(pacientesRaw) || pacientesRaw.length === 0) return null;

  const pacientes: SnapshotPaciente[] = [];
  for (const raw of pacientesRaw) {
    const dni = String(raw.dni ?? '').trim();
    const nombre_completo = String(raw.nombre_completo ?? '').trim();
    if (!dni || !nombre_completo) return null;
    const parsed = parseWizardPacienteSnapshotJson(raw.examenes_snapshot_json);
    if (!parsed) return null;
    const pedidoPacienteId = Number(raw.id);
    pacientes.push({
      pedido_paciente_id:
        Number.isFinite(pedidoPacienteId) && pedidoPacienteId > 0 ? pedidoPacienteId : null,
      dni,
      nombre_completo,
      cargo: raw.cargo != null ? String(raw.cargo).trim() || undefined : undefined,
      area: raw.area != null ? String(raw.area).trim() || undefined : undefined,
      perfiles: parsed.perfiles,
      adicionales: parsed.adicionales,
    });
  }

  if (!pacientes.length || !snapshotTieneExamenes({ version: 2, generado_en: '', ...meta, pacientes })) {
    return null;
  }

  return normalizarSnapshot({
    version: 2,
    generado_en: new Date().toISOString(),
    sede_id: meta.sede_id,
    empresa_id: meta.empresa_id,
    pacientes,
  });
}

function dniNormalizadoSnapshot(dni: string): string {
  return String(dni ?? '').trim().toLowerCase();
}

function clonarExamenRef(ex: SnapshotExamenRef): SnapshotExamenRef {
  return { ...ex };
}

function clonarSnapshotPaciente(pac: SnapshotPaciente): SnapshotPaciente {
  return {
    ...pac,
    pedido_paciente_id: pac.pedido_paciente_id ?? null,
    perfiles: pac.perfiles.map((pr) => ({
      ...pr,
      examenes: pr.examenes.map(clonarExamenRef),
    })),
    adicionales: pac.adicionales.map(clonarExamenRef),
  };
}

function clonarSnapshotCompleto(snapshot: NuevoPedidoSnapshot): NuevoPedidoSnapshot {
  return normalizarSnapshot({
    ...snapshot,
    pacientes: snapshot.pacientes.map(clonarSnapshotPaciente),
  });
}

function removerUnExamenDePerfil(perfil: SnapshotPerfilPaciente, examenId: number): boolean {
  const idx = perfil.examenes.findIndex((e) => e.examen_id === examenId);
  if (idx < 0) return false;
  perfil.examenes.splice(idx, 1);
  return true;
}

function removerUnExamenDePaciente(pac: SnapshotPaciente, examenId: number): void {
  for (const pr of pac.perfiles) {
    if (removerUnExamenDePerfil(pr, examenId)) return;
  }
  const idx = pac.adicionales.findIndex((e) => e.examen_id === examenId);
  if (idx >= 0) pac.adicionales.splice(idx, 1);
}

function limpiarPerfilesVacios(pac: SnapshotPaciente): void {
  pac.perfiles = pac.perfiles.filter((pr) => pr.examenes.length > 0);
}

function aplicarDeltaPacienteEnBase(pacBase: SnapshotPaciente, pacDelta: SnapshotPaciente): void {
  for (const prDelta of pacDelta.perfiles) {
    for (const ex of prDelta.examenes) {
      if (ex.retirado) {
        removerUnExamenDePaciente(pacBase, ex.examen_id);
        continue;
      }
      agregarExamenAlPacienteSnap(pacBase, {
        examen_id: ex.examen_id,
        nombre: ex.nombre,
        cantidad: 1,
        perfil_origen_id: prDelta.perfil_id,
        perfil_origen_nombre: prDelta.perfil_nombre,
        perfil_origen_tipo_emo: prDelta.emo_tipo,
      });
    }
  }
  for (const ex of pacDelta.adicionales) {
    if (ex.retirado) {
      removerUnExamenDePaciente(pacBase, ex.examen_id);
      continue;
    }
    agregarExamenAlPacienteSnap(pacBase, {
      examen_id: ex.examen_id,
      nombre: ex.nombre,
      cantidad: 1,
    });
  }
  limpiarPerfilesVacios(pacBase);
}

/** Fusiona un snapshot delta (complementaria) sobre la base acumulada. */
export function fusionarSnapshotDeltaEnBase(
  base: NuevoPedidoSnapshot,
  delta: NuevoPedidoSnapshot
): NuevoPedidoSnapshot {
  const out = clonarSnapshotCompleto(base);
  const mapa = new Map(out.pacientes.map((p) => [dniNormalizadoSnapshot(p.dni), p]));

  for (const pacDelta of delta.pacientes) {
    const key = dniNormalizadoSnapshot(pacDelta.dni);
    const existente = mapa.get(key);
    if (!existente) {
      const nuevo = clonarSnapshotPaciente(pacDelta);
      limpiarPerfilesVacios(nuevo);
      if (nuevo.perfiles.length > 0 || nuevo.adicionales.length > 0) {
        out.pacientes.push(nuevo);
        mapa.set(key, nuevo);
      }
      continue;
    }
    aplicarDeltaPacienteEnBase(existente, pacDelta);
  }

  out.pacientes = out.pacientes.filter(
    (p) => p.perfiles.some((pr) => pr.examenes.length > 0) || p.adicionales.length > 0
  );

  return normalizarSnapshot(out);
}

/** Combina snapshots en orden (principal primero, luego complementarias). */
export function combinarSnapshotsEnOrden(
  snapshots: NuevoPedidoSnapshot[],
  meta: { pedido_id?: number; empresa_id: number | null; sede_id: number | null }
): NuevoPedidoSnapshot | null {
  const validos = snapshots.filter((s) => s && snapshotTieneExamenes(s));
  if (!validos.length) return null;

  let acc = clonarSnapshotCompleto(validos[0]!);
  for (let i = 1; i < validos.length; i++) {
    acc = fusionarSnapshotDeltaEnBase(acc, validos[i]!);
  }

  return normalizarSnapshot({
    ...acc,
    pedido_id: meta.pedido_id ?? acc.pedido_id,
    empresa_id: meta.empresa_id ?? acc.empresa_id,
    sede_id: meta.sede_id ?? acc.sede_id,
  });
}

export type PacienteExamenesSolicitudVista = {
  id: number;
  dni: string;
  nombre_completo: string;
  emo_tipo?: string | null;
  emo_perfil_id?: number | null;
  perfiles_aplicados?: Array<{
    emo_perfil_id: number;
    perfil_nombre: string;
    emo_tipo?: string | null;
  }>;
  examenes: { examen_id: number; nombre: string }[];
};

/** Mapea snapshot combinado a la vista de pacientes/exámenes usada en solicitar-agregar-examenes. */
export function derivarPacientesExamenesSolicitudDesdeSnapshot(
  snapshot: NuevoPedidoSnapshot,
  pacientesPedido: Array<{
    id: number;
    dni: string;
    nombre_completo: string;
    cargo?: string | null;
    area?: string | null;
  }>
): PacienteExamenesSolicitudVista[] {
  const snapPorDni = new Map(
    snapshot.pacientes.map((p) => [dniNormalizadoSnapshot(p.dni), p])
  );

  return pacientesPedido.map((pp) => {
    const snapPac = snapPorDni.get(dniNormalizadoSnapshot(pp.dni));
    if (!snapPac) {
      return {
        id: pp.id,
        dni: pp.dni,
        nombre_completo: pp.nombre_completo,
        examenes: [],
        perfiles_aplicados: [],
      };
    }

    const examenes: { examen_id: number; nombre: string }[] = [];
    for (const pr of snapPac.perfiles) {
      for (const ex of pr.examenes) {
        if (!ex.retirado) examenes.push({ examen_id: ex.examen_id, nombre: ex.nombre });
      }
    }
    for (const ex of snapPac.adicionales) {
      if (!ex.retirado) examenes.push({ examen_id: ex.examen_id, nombre: ex.nombre });
    }

    return {
      id: pp.id,
      dni: pp.dni,
      nombre_completo: pp.nombre_completo,
      emo_tipo: snapPac.perfiles[0]?.emo_tipo ?? null,
      emo_perfil_id: snapPac.perfiles[0]?.perfil_id ?? null,
      perfiles_aplicados: snapPac.perfiles.map((pr) => ({
        emo_perfil_id: pr.perfil_id,
        perfil_nombre: pr.perfil_nombre,
        emo_tipo: pr.emo_tipo,
      })),
      examenes,
    };
  });
}

export function serializarSnapshot(snapshot: NuevoPedidoSnapshot): string {
  return JSON.stringify(normalizarSnapshot(snapshot));
}

export function deserializarSnapshot(raw: string | null | undefined): NuevoPedidoSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as NuevoPedidoSnapshot | NuevoPedidoSnapshotV1;
    if (!parsed || !Array.isArray((parsed as NuevoPedidoSnapshot).pacientes)) {
      if (parsed.version === 1) return migrarSnapshotV1(parsed as NuevoPedidoSnapshotV1);
      return null;
    }
    if ((parsed as NuevoPedidoSnapshot).version !== 2) return null;
    return normalizarSnapshot(parsed as NuevoPedidoSnapshot);
  } catch {
    return null;
  }
}

export async function guardarSnapshot(snapshot: NuevoPedidoSnapshot): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT, serializarSnapshot(snapshot));
}

export async function cargarSnapshot(): Promise<NuevoPedidoSnapshot | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT);
  return deserializarSnapshot(raw);
}

export async function limpiarSnapshotPersistido(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT);
}
