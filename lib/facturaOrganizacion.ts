/**
 * Agrupación del detalle de factura para distintas vistas (perfiles, personas,
 * cotización, lista plana) y agrupación del listado de facturas.
 */

import type { PerfilSnapshot } from '@/hooks/useCotizaciones';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { compararPorRegistroReciente, timestampRegistro } from '@/lib/formatFechaCreacion';
import {
  agregarItemsListaPorExamenId,
  buildExamenDePerfilSnapshot,
  estadisticasListaCotizacion,
  extraerPerfilOrigenDesdeSnapshot,
  mergeItemsCotizacionConPreviewPedido,
  resumenPerfilesOrigenParaExamen,
  textoResumenListaOrigen,
  type ResumenPerfilOrigenLista,
} from '@/lib/cotizacionPreview';
import type { NuevoPedidoSnapshot } from '@/lib/nuevoPedidoSnapshot';
import { contarExamenesRetiradosDesdeSnapshots } from '@/lib/nuevoPedidoSnapshot';
import type { TipoEmo } from '@/lib/items';
import type { Factura } from '@/constants/ventasData';

export {
  agregarItemsListaPorExamenId,
  estadisticasListaCotizacion,
  resumenPerfilesOrigenParaExamen,
  textoResumenListaOrigen,
  type ResumenPerfilOrigenLista,
};

export type FacturaDetalleLinea = {
  descripcion?: string;
  cantidad?: number;
  precio_unitario?: number;
  subtotal?: number;
  examen_nombre?: string | null;
  perfil_nombre?: string | null;
  tipo_item?: 'PERFIL' | 'EXAMEN' | null;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | string | null;
  examen_id?: number | null;
  cotizacion_id?: number | null;
  cotizacion_numero?: string | null;
  cotizacion_es_complementaria?: number | boolean | null;
  examenes_snapshot?: PerfilSnapshot | null;
  examenes_snapshot_json?: string | Record<string, unknown> | null;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | string | null;
};

export type PerfilOrigenLineaFactura = {
  perfil_origen_id: number;
  perfil_origen_nombre: string | null;
  perfil_origen_tipo_emo: TipoEmo | null;
};

export type ModoDetalleFactura = 'PERFILES' | 'PERSONAS' | 'COTIZACION' | 'PLANA';

export type ModoListaFacturas = 'PLANA' | 'EMPRESA' | 'PEDIDO';

export type GrupoFacturaPerfil = {
  key: string;
  nombre: string;
  perfilId: number | null;
  tipoEmo: TipoEmo | null;
  lineaPerfil?: FacturaDetalleLinea;
  lineasExamenes: FacturaDetalleLinea[];
  subtotal: number;
  cantidadTotal: number;
};

export type GrupoFacturaCotizacion = {
  key: string;
  cotizacionId: number | null;
  numero: string;
  esComplementaria: boolean;
  lineas: FacturaDetalleLinea[];
  subtotal: number;
};

export type FacturaCotizacionVinculada = {
  cotizacion_id?: number | null;
  id?: number | null;
  numero_cotizacion?: string | null;
  es_complementaria?: boolean | number | null;
  es_principal?: boolean | number | null;
  monto?: number | null;
  cotizacion_total?: number | null;
};

type CotizacionItemSnapshot = {
  tipo_item?: string | null;
  perfil_id?: number | null;
  perfil_nombre?: string | null;
  tipo_emo?: string | null;
  examen_id?: number | null;
  nombre?: string | null;
  examenes_snapshot_json?: unknown;
  examenes_snapshot?: unknown;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: string | null;
};

function claveExamenCotizacion(cotizacionId: number, examenId: number): string {
  return `${cotizacionId}|${examenId}`;
}

/** Índice (cotización, examen) → perfil EMO de origen, desde ítems de cotización. */
export function buildIndicePerfilOrigenPorCotizacion(
  itemsPorCotizacion: Map<number, CotizacionItemSnapshot[]>
): Map<string, PerfilOrigenLineaFactura> {
  const index = new Map<string, PerfilOrigenLineaFactura>();

  for (const [cotId, items] of itemsPorCotizacion) {
    for (const it of items) {
      const tipo = String(it.tipo_item ?? 'EXAMEN').toUpperCase();

      if (tipo === 'PERFIL' && it.perfil_id != null) {
        const perfilId = Number(it.perfil_id);
        const tipoEmo = (it.tipo_emo != null ? String(it.tipo_emo) : null) as TipoEmo | null;
        const nombre =
          it.perfil_nombre?.trim() ||
          it.nombre?.trim() ||
          `Perfil ${perfilId}`;
        const snap = parsePerfilSnapshot(it.examenes_snapshot ?? it.examenes_snapshot_json ?? null);
        for (const ex of flattenExamenesSnapshot(snap)) {
          index.set(claveExamenCotizacion(cotId, ex.id), {
            perfil_origen_id: perfilId,
            perfil_origen_nombre: nombre,
            perfil_origen_tipo_emo: tipoEmo,
          });
        }
        continue;
      }

      if (tipo !== 'EXAMEN' || it.examen_id == null) continue;
      const exId = Number(it.examen_id);
      if (!Number.isFinite(exId) || exId <= 0) continue;

      let origen: PerfilOrigenLineaFactura | null = null;
      if (it.perfil_origen_id != null && Number(it.perfil_origen_id) > 0) {
        origen = {
          perfil_origen_id: Number(it.perfil_origen_id),
          perfil_origen_nombre: it.perfil_origen_nombre?.trim() || null,
          perfil_origen_tipo_emo: (it.perfil_origen_tipo_emo as TipoEmo | null) ?? null,
        };
      } else {
        const snap = parsePerfilSnapshot(it.examenes_snapshot ?? it.examenes_snapshot_json ?? null);
        const extraido = extraerPerfilOrigenDesdeSnapshot(snap);
        if (extraido?.perfil_origen_id) {
          origen = {
            perfil_origen_id: extraido.perfil_origen_id,
            perfil_origen_nombre: extraido.perfil_origen_nombre,
            perfil_origen_tipo_emo: extraido.perfil_origen_tipo_emo,
          };
        }
      }
      if (origen) {
        index.set(claveExamenCotizacion(cotId, exId), origen);
      }
    }
  }

  return index;
}

/** Resuelve el perfil de origen de una línea EXAMEN de factura. */
export function resolverPerfilOrigenLineaFactura(
  d: FacturaDetalleLinea,
  indicePorCotizacion?: Map<string, PerfilOrigenLineaFactura>
): PerfilOrigenLineaFactura | null {
  if (tipoItemFactura(d) === 'PERFIL') return null;

  if (d.perfil_origen_id != null && Number(d.perfil_origen_id) > 0) {
    return {
      perfil_origen_id: Number(d.perfil_origen_id),
      perfil_origen_nombre: d.perfil_origen_nombre?.trim() || null,
      perfil_origen_tipo_emo: (d.perfil_origen_tipo_emo as TipoEmo | null) ?? null,
    };
  }

  const snap = parsePerfilSnapshot(d.examenes_snapshot ?? d.examenes_snapshot_json ?? null);
  const desdeSnap = extraerPerfilOrigenDesdeSnapshot(snap);
  if (desdeSnap?.perfil_origen_id) {
    return {
      perfil_origen_id: desdeSnap.perfil_origen_id,
      perfil_origen_nombre: desdeSnap.perfil_origen_nombre,
      perfil_origen_tipo_emo: desdeSnap.perfil_origen_tipo_emo,
    };
  }

  const cotId = d.cotizacion_id != null ? Number(d.cotizacion_id) : null;
  const exId = d.examen_id != null ? Number(d.examen_id) : null;
  if (indicePorCotizacion && cotId != null && exId != null && Number.isFinite(cotId) && Number.isFinite(exId)) {
    return indicePorCotizacion.get(claveExamenCotizacion(cotId, exId)) ?? null;
  }

  return null;
}

export function lineaFacturaEsAdicional(
  d: FacturaDetalleLinea,
  indicePorCotizacion?: Map<string, PerfilOrigenLineaFactura>
): boolean {
  if (tipoItemFactura(d) === 'PERFIL') return false;
  return resolverPerfilOrigenLineaFactura(d, indicePorCotizacion) == null;
}

function tipoItemFactura(d: FacturaDetalleLinea): string {
  const raw = String(d.tipo_item ?? '').toUpperCase();
  if (raw === 'PERFIL') return 'PERFIL';
  if (d.perfil_id != null && d.examen_id == null) return 'PERFIL';
  return raw === 'EXAMEN' ? 'EXAMEN' : raw || 'EXAMEN';
}

function claveItemFactura(
  cotizacionId: number,
  tipo: string,
  perfilId: number | null | undefined,
  tipoEmo: string | null | undefined,
  examenId: number | null | undefined
): string {
  return `${cotizacionId}|${tipo}|${perfilId ?? ''}|${tipoEmo ?? ''}|${examenId ?? ''}`;
}

/** Normaliza tipo_item y rellena snapshots / perfil_origen desde ítems de cotización. */
export function enriquecerDetallesFactura(
  detalles: FacturaDetalleLinea[],
  itemsPorCotizacion: Map<number, CotizacionItemSnapshot[]>
): FacturaDetalleLinea[] {
  const snapIndex = new Map<string, unknown>();
  for (const [cotId, items] of itemsPorCotizacion) {
    for (const it of items) {
      const tipo = String(it.tipo_item ?? 'EXAMEN').toUpperCase();
      const key = claveItemFactura(
        cotId,
        tipo,
        it.perfil_id,
        it.tipo_emo != null ? String(it.tipo_emo) : null,
        it.examen_id
      );
      const snapRaw = it.examenes_snapshot_json ?? it.examenes_snapshot ?? null;
      if (snapRaw != null) {
        snapIndex.set(key, snapRaw);
      }
      if (tipo === 'EXAMEN' && it.examen_id != null) {
        const exKey = claveItemFactura(cotId, 'EXAMEN', null, null, it.examen_id);
        if (snapRaw != null && !snapIndex.has(exKey)) {
          snapIndex.set(exKey, snapRaw);
        }
      }
    }
  }

  const indicePerfil = buildIndicePerfilOrigenPorCotizacion(itemsPorCotizacion);

  return detalles.map((d) => {
    const cotId = d.cotizacion_id != null ? Number(d.cotizacion_id) : null;
    const tipo = tipoItemFactura(d);
    const snapRaw = d.examenes_snapshot ?? d.examenes_snapshot_json ?? null;
    let snap = snapRaw;
    if (snap == null && cotId != null && Number.isFinite(cotId)) {
      const key = claveItemFactura(cotId, tipo, d.perfil_id, d.tipo_emo as string | null, d.examen_id);
      snap = snapIndex.get(key) ?? null;
      if (snap == null && tipo === 'EXAMEN' && d.examen_id != null) {
        const exKey = claveItemFactura(cotId, 'EXAMEN', null, null, d.examen_id);
        snap = snapIndex.get(exKey) ?? null;
      }
    }

    const origen = resolverPerfilOrigenLineaFactura(
      { ...d, examenes_snapshot_json: snap ?? d.examenes_snapshot_json },
      indicePerfil
    );

    let snapFinal = snap;
    if (origen && tipo === 'EXAMEN' && !extraerPerfilOrigenDesdeSnapshot(parsePerfilSnapshot(snap))) {
      snapFinal = buildExamenDePerfilSnapshot({
        perfil_origen_id: origen.perfil_origen_id,
        perfil_origen_nombre: origen.perfil_origen_nombre,
        perfil_origen_tipo_emo: origen.perfil_origen_tipo_emo,
        examen_id: d.examen_id,
        nombre: d.examen_nombre ?? d.descripcion ?? null,
      });
    }

    const parsed = snapFinal != null ? parsePerfilSnapshot(snapFinal) : null;
    return {
      ...d,
      tipo_item: tipo === 'PERFIL' ? 'PERFIL' : 'EXAMEN',
      examenes_snapshot: parsed,
      examenes_snapshot_json: snapFinal ?? d.examenes_snapshot_json,
      perfil_origen_id: origen?.perfil_origen_id ?? d.perfil_origen_id ?? null,
      perfil_origen_nombre: origen?.perfil_origen_nombre ?? d.perfil_origen_nombre ?? null,
      perfil_origen_tipo_emo: origen?.perfil_origen_tipo_emo ?? d.perfil_origen_tipo_emo ?? null,
    };
  });
}

/** Nombres y precios de referencia desde líneas de factura. */
export function examenesConocidosDesdeDetalleFactura(
  detalles: FacturaDetalleLinea[]
): Record<number, { nombre: string; precio?: number }> {
  const m: Record<number, { nombre: string; precio?: number }> = {};
  for (const d of detalles) {
    const exId = Number(d.examen_id);
    if (!Number.isFinite(exId) || exId <= 0 || m[exId]) continue;
    m[exId] = {
      nombre: (d.examen_nombre ?? d.descripcion ?? `Examen ${exId}`).trim(),
      precio: Number(d.precio_unitario) || 0,
    };
  }
  return m;
}

/**
 * Reconstruye líneas EXAMEN agrupadas por perfil usando la composición real del pedido
 * (misma estrategia que ver-cotizacion / ver-cotizacion-cliente).
 */
function previewItemAFacturaDetalleLinea(
  m: PreviewCotizacionItem,
  ctx: {
    precios: Map<number, number>;
    meta?: FacturaDetalleLinea | null;
  }
): FacturaDetalleLinea {
  const exId = Number(m.examen_id);
  const meta = ctx.meta;
  const precio = ctx.precios.get(exId) ?? (Number(m.precio_final) || 0);
  const cant = Math.max(0, Number(m.cantidad) || 0);
  const origen =
    m.perfil_origen_id != null && Number(m.perfil_origen_id) > 0
      ? {
          perfil_origen_id: Number(m.perfil_origen_id),
          perfil_origen_nombre: m.perfil_origen_nombre ?? null,
          perfil_origen_tipo_emo: (m.perfil_origen_tipo_emo as TipoEmo | null) ?? null,
        }
      : null;
  const snap = origen
    ? buildExamenDePerfilSnapshot({
        perfil_origen_id: origen.perfil_origen_id,
        perfil_origen_nombre: origen.perfil_origen_nombre,
        perfil_origen_tipo_emo: origen.perfil_origen_tipo_emo,
        examen_id: exId,
        nombre: m.nombre,
      })
    : null;
  const parsed = snap != null ? parsePerfilSnapshot(snap) : null;
  return {
    cotizacion_id: meta?.cotizacion_id ?? null,
    cotizacion_numero: meta?.cotizacion_numero ?? null,
    cotizacion_es_complementaria: false,
    descripcion: m.nombre,
    examen_nombre: m.nombre,
    examen_id: exId,
    tipo_item: 'EXAMEN',
    cantidad: cant,
    precio_unitario: precio,
    subtotal: Math.round(cant * precio * 100) / 100,
    perfil_origen_id: origen?.perfil_origen_id ?? null,
    perfil_origen_nombre: origen?.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: origen?.perfil_origen_tipo_emo ?? null,
    examenes_snapshot_json: snap,
    examenes_snapshot: parsed,
  };
}

/**
 * Vista factura con snapshot wizard: líneas principales = derivación directa del
 * snapshot (perfiles ordenados + adicionales), sin mezclar merge legacy.
 */
export function detallesFacturaDesdeSnapshotWizard(
  detalles: FacturaDetalleLinea[],
  previewSnapshot: PreviewCotizacionItem[]
): FacturaDetalleLinea[] {
  if (previewSnapshot.length === 0) return detalles;

  const lineasPerfil = detalles.filter((d) => tipoItemFactura(d) === 'PERFIL');
  const lineasComplementaria = detalles.filter((d) => Boolean(d.cotizacion_es_complementaria));
  const examenesSoloComplementaria = examenesIdsSoloComplementaria(detalles);
  const metaPrincipal = detalles.find(
    (d) => tipoItemFactura(d) !== 'PERFIL' && !d.cotizacion_es_complementaria
  );
  const precios = mapaPreciosFacturaPorExamen(detalles);

  const previewFiltrado = previewSnapshot.filter(
    (p) => !examenesSoloComplementaria.has(Number(p.examen_id))
  );

  const lineasReconstruidas = previewFiltrado.map((m) =>
    previewItemAFacturaDetalleLinea(m, { precios, meta: metaPrincipal })
  );

  return [...lineasPerfil, ...lineasReconstruidas, ...lineasComplementaria];
}

/** Solo exámenes adicionales reales del snapshot (bloque naranja en vista Perfiles). */
export function filtrarAdicionalesFacturaDesdePreview(
  adicionales: FacturaDetalleLinea[],
  previewPedido: PreviewCotizacionItem[]
): FacturaDetalleLinea[] {
  if (previewPedido.length === 0) return adicionales;
  const idsAdicionales = new Set(
    previewPedido
      .filter(
        (p) =>
          p.perfil_origen_id == null &&
          p.perfil_id == null &&
          Number(p.examen_id) > 0
      )
      .map((p) => Number(p.examen_id))
  );
  return adicionales.filter((d) => {
    if (d.cotizacion_es_complementaria) return false;
    const exId = Number(d.examen_id);
    return exId > 0 && idsAdicionales.has(exId);
  });
}

export function reconstruirDetallesFacturaConPerfiles(
  detalles: FacturaDetalleLinea[],
  previewPedido: PreviewCotizacionItem[]
): FacturaDetalleLinea[] {
  if (previewPedido.length === 0) return detalles;

  const lineasPerfil = detalles.filter((d) => tipoItemFactura(d) === 'PERFIL');
  const lineasComplementaria = detalles.filter((d) => Boolean(d.cotizacion_es_complementaria));
  /** Exámenes facturados solo en complementaria: no deben mezclarse con la principal. */
  const examenesSoloComplementaria = new Set<number>();
  for (const d of lineasComplementaria) {
    const exId = Number(d.examen_id);
    if (Number.isFinite(exId) && exId > 0) examenesSoloComplementaria.add(exId);
  }

  const lineasPrincipales = detalles.filter(
    (d) =>
      tipoItemFactura(d) !== 'PERFIL' &&
      !d.cotizacion_es_complementaria &&
      !examenesSoloComplementaria.has(Number(d.examen_id))
  );

  const previewFiltrado = previewPedido.filter(
    (p) => !examenesSoloComplementaria.has(Number(p.examen_id))
  );

  const metaPorExamen = new Map<number, FacturaDetalleLinea>();
  for (const d of lineasPrincipales) {
    const exId = Number(d.examen_id);
    if (exId > 0 && !metaPorExamen.has(exId)) metaPorExamen.set(exId, d);
  }

  const itemsCot: PreviewCotizacionItem[] = lineasPrincipales.map((d) => ({
    tipo_item: 'EXAMEN',
    examen_id: Number(d.examen_id) || 0,
    nombre: (d.examen_nombre ?? d.descripcion ?? `Examen ${d.examen_id}`).trim(),
    cantidad: Math.max(0, Number(d.cantidad) || 0),
    precio_base: Number(d.precio_unitario) || 0,
    precio_final: Number(d.precio_unitario) || 0,
    perfil_origen_id: d.perfil_origen_id ?? null,
    perfil_origen_nombre: d.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: (d.perfil_origen_tipo_emo as TipoEmo | null) ?? null,
    perfil_id: null,
    tipo_emo: null,
  }));

  const merged = mergeItemsCotizacionConPreviewPedido(itemsCot, previewFiltrado);

  const lineasReconstruidas: FacturaDetalleLinea[] = merged
    .filter((m) => !examenesSoloComplementaria.has(Number(m.examen_id)))
    .map((m) => {
      const exId = Number(m.examen_id);
      return previewItemAFacturaDetalleLinea(m, {
        precios: metaPorExamenPrecios(metaPorExamen),
        meta: metaPorExamen.get(exId) ?? metaPorExamen.values().next().value,
      });
    });

  return [...lineasPerfil, ...lineasReconstruidas, ...lineasComplementaria];
}

function metaPorExamenPrecios(metaPorExamen: Map<number, FacturaDetalleLinea>): Map<number, number> {
  const m = new Map<number, number>();
  for (const [exId, d] of metaPorExamen) {
    m.set(exId, Number(d.precio_unitario) || 0);
  }
  return m;
}

/** examen_id presentes únicamente en líneas de cotización complementaria de la factura. */
export function examenesIdsSoloComplementaria(detalles: FacturaDetalleLinea[]): Set<number> {
  const ids = new Set<number>();
  for (const d of detalles) {
    if (!d.cotizacion_es_complementaria) continue;
    const exId = Number(d.examen_id);
    if (Number.isFinite(exId) && exId > 0) ids.add(exId);
  }
  return ids;
}

/** Mapa examen_id → precio unitario facturado (primera línea encontrada). */
export function mapaPreciosFacturaPorExamen(
  detalles: FacturaDetalleLinea[]
): Map<number, number> {
  const m = new Map<number, number>();
  for (const d of detalles) {
    if (tipoItemFactura(d) === 'PERFIL') continue;
    const exId = Number(d.examen_id);
    if (!Number.isFinite(exId) || exId <= 0 || m.has(exId)) continue;
    m.set(exId, Number(d.precio_unitario) || 0);
  }
  return m;
}

export type PacienteFacturaVista = {
  id: number;
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  emo_perfil_id?: number | null;
  emo_tipo?: string | null;
  perfiles_aplicados?: Array<{
    emo_perfil_id?: number;
    perfil_nombre?: string;
    emo_tipo?: string;
    condiciones?: { codigos?: string[]; nota?: string | null } | null;
  }>;
  examenes?: Array<{
    examen_id: number;
    nombre: string;
    estado?: string;
    completado?: boolean;
    /** true si el examen no pertenece a ningún perfil EMO del paciente. */
    es_adicional?: boolean;
  }>;
  /**
   * IDs de exámenes marcados como «adicionales» (vienen de la columna
   * «evaluaciones adicionales/condicionales» del archivo importado o de un
   * etiquetado manual). Cuando se proporciona, esos exámenes se muestran como
   * adicionales (etiqueta naranja) aunque también figuren en el catálogo del
   * perfil EMO del paciente.
   */
  examenes_adicionales_ids?: number[];
  /**
   * Exámenes por perfil EMO (paso 3). Clave: `${emo_perfil_id}:${tipoEmo}`.
   */
  examenes_por_perfil?: Record<string, number[]>;
};

export function parsePerfilSnapshot(raw: unknown): PerfilSnapshot | null {
  if (raw == null) return null;
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (obj && typeof obj === 'object') return obj as PerfilSnapshot;
  } catch {
    /* ignorar */
  }
  return null;
}

/** Convierte una línea EXAMEN de factura al formato usado por la vista Lista de cotización. */
export function facturaDetalleLineaAPreviewItem(d: FacturaDetalleLinea): PreviewCotizacionItem | null {
  if (tipoItemFactura(d) === 'PERFIL') return null;
  const exId = Number(d.examen_id);
  if (!Number.isFinite(exId) || exId <= 0) return null;
  const origen = resolverPerfilOrigenLineaFactura(d);
  const precioRaw = Number(d.precio_unitario);
  const precio = Number.isFinite(precioRaw) ? precioRaw : 0;
  return {
    examen_id: exId,
    nombre: (d.examen_nombre ?? d.descripcion ?? `Examen ${exId}`).trim(),
    cantidad: Math.max(0, Number(d.cantidad) || 0),
    precio_base: precio,
    precio_final: precio,
    tipo_item: 'EXAMEN',
    perfil_origen_id: origen?.perfil_origen_id ?? null,
    perfil_origen_nombre: origen?.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: origen?.perfil_origen_tipo_emo ?? null,
  };
}

/**
 * Vista Lista de factura: combina snapshot principal del pedido con líneas facturadas
 * (incl. complementarias) y marca exámenes retirados por cotización negativa.
 */
export function fusionarPreviewFacturaLista(
  previewPrincipal: PreviewCotizacionItem[] | null,
  detalles: FacturaDetalleLinea[],
  snapshotsNegativos: NuevoPedidoSnapshot[] = []
): PreviewCotizacionItem[] {
  const retirados = contarExamenesRetiradosDesdeSnapshots(snapshotsNegativos);
  const todosDetalle = previewItemsDesdeDetalleFactura(detalles);

  let merged: PreviewCotizacionItem[];
  if (previewPrincipal?.length) {
    merged = mergeItemsCotizacionConPreviewPedido(todosDetalle, previewPrincipal);
  } else {
    merged = todosDetalle;
  }

  merged = merged.map((it) => {
    const meta = retirados.get(Number(it.examen_id));
    if (!meta) return it;
    return { ...it, retirado_de_cotizacion: true };
  });

  const idsEnMerged = new Set(merged.map((i) => Number(i.examen_id)));
  for (const [exId, meta] of retirados) {
    if (idsEnMerged.has(exId)) continue;
    const netQty = todosDetalle
      .filter((i) => Number(i.examen_id) === exId)
      .reduce((s, i) => s + Math.max(0, Number(i.cantidad) || 0), 0);
    if (netQty > 0) continue;
    merged.push({
      examen_id: exId,
      nombre: meta.nombre,
      cantidad: meta.cantidad,
      precio_base: meta.precio,
      precio_final: meta.precio,
      retirado_de_cotizacion: true,
      tipo_item: 'EXAMEN',
    });
  }

  return merged;
}

export function previewItemsDesdeDetalleFactura(
  detalles: FacturaDetalleLinea[]
): PreviewCotizacionItem[] {
  const out: PreviewCotizacionItem[] = [];
  for (const d of detalles) {
    const row = facturaDetalleLineaAPreviewItem(d);
    if (row) out.push(row);
  }
  return out;
}

/** Subtotal facturado de un examen sumando todas sus líneas internas. */
export function subtotalFacturaPorExamenId(
  items: PreviewCotizacionItem[],
  examenId: number
): number {
  return items
    .filter((it) => Number(it.examen_id) === examenId)
    .reduce((s, it) => {
      const precio = Number(it.precio_final);
      const px = Number.isFinite(precio) ? precio : 0;
      return s + px * Math.max(0, Number(it.cantidad) || 0);
    }, 0);
}

export function flattenExamenesSnapshot(
  snap: PerfilSnapshot | null | undefined
): Array<{ id: number; nombre: string; categoria: string | null; precio: number }> {
  if (!snap?.categorias?.length) return [];
  const out: Array<{ id: number; nombre: string; categoria: string | null; precio: number }> = [];
  for (const cat of snap.categorias) {
    for (const ex of cat.examenes ?? []) {
      const precio = Number(ex.precio);
      out.push({
        id: ex.examen_id,
        nombre: ex.nombre_cliente?.trim() || ex.nombre,
        categoria: (cat.id as string | null) ?? null,
        precio: Number.isFinite(precio) ? precio : 0,
      });
    }
  }
  return out;
}

/** Agrupa líneas de factura por perfil EMO (misma lógica que ver-factura / cotización). */
export function agruparFacturaPorPerfil(detalles: FacturaDetalleLinea[]): {
  grupos: GrupoFacturaPerfil[];
  examenesAdicionales: FacturaDetalleLinea[];
} {
  const mapaGrupos = new Map<string, GrupoFacturaPerfil>();
  const examenesAdicionales: FacturaDetalleLinea[] = [];

  for (const d of detalles) {
    if (d.cotizacion_es_complementaria) continue;
    const subtotalRow = Number(d.subtotal ?? 0) || 0;
    const cantRow = Number(d.cantidad ?? 0) || 0;
    const tipoItem = tipoItemFactura(d);

    if (tipoItem === 'PERFIL' && d.perfil_id != null) {
      const tipoEmo = (d.tipo_emo ?? null) as TipoEmo | null;
      const key = `perfil:${d.perfil_id}:${tipoEmo ?? ''}`;
      let g = mapaGrupos.get(key);
      if (!g) {
        g = {
          key,
          nombre: d.perfil_nombre ?? d.descripcion ?? `Perfil ${d.perfil_id}`,
          perfilId: Number(d.perfil_id),
          tipoEmo,
          lineasExamenes: [],
          subtotal: 0,
          cantidadTotal: 0,
        };
        mapaGrupos.set(key, g);
      }
      g.lineaPerfil = d;
      g.nombre = d.perfil_nombre ?? d.descripcion ?? g.nombre;
      g.subtotal += subtotalRow;
      g.cantidadTotal += cantRow;
      continue;
    }

    if (tipoItem !== 'PERFIL') {
      const perfilOrigen = resolverPerfilOrigenLineaFactura(d);
      if (perfilOrigen?.perfil_origen_id) {
        const key = `perfil:${perfilOrigen.perfil_origen_id}:${perfilOrigen.perfil_origen_tipo_emo ?? ''}`;
        let g = mapaGrupos.get(key);
        if (!g) {
          g = {
            key,
            nombre: perfilOrigen.perfil_origen_nombre ?? `Perfil #${perfilOrigen.perfil_origen_id}`,
            perfilId: Number(perfilOrigen.perfil_origen_id),
            tipoEmo: perfilOrigen.perfil_origen_tipo_emo,
            lineasExamenes: [],
            subtotal: 0,
            cantidadTotal: 0,
          };
          mapaGrupos.set(key, g);
        }
        g.lineasExamenes.push(d);
        g.subtotal += subtotalRow;
        g.cantidadTotal = Math.max(g.cantidadTotal, cantRow);
        continue;
      }
    }

    examenesAdicionales.push(d);
  }

  const grupos = Array.from(mapaGrupos.values()).sort((a, b) =>
    a.nombre.localeCompare(b.nombre, 'es')
  );
  return { grupos, examenesAdicionales };
}

/** Agrupa líneas por cotización de origen (principal / complementarias). */
export function agruparFacturaPorCotizacion(
  detalles: FacturaDetalleLinea[],
  cotizacionesVinculadas?: FacturaCotizacionVinculada[]
): GrupoFacturaCotizacion[] {
  const mapa = new Map<string, GrupoFacturaCotizacion>();

  for (const c of cotizacionesVinculadas ?? []) {
    const cotId = c.cotizacion_id ?? c.id ?? null;
    if (cotId == null) continue;
    const id = Number(cotId);
    const esComplementaria =
      c.es_complementaria === true ||
      c.es_complementaria === 1 ||
      String(c.es_complementaria) === '1' ||
      (c.es_principal === 0 || c.es_principal === false);
    const key = `cot:${id}`;
    mapa.set(key, {
      key,
      cotizacionId: id,
      numero: c.numero_cotizacion?.trim() || `Cot. ${id}`,
      esComplementaria,
      lineas: [],
      subtotal: Number(c.monto ?? c.cotizacion_total ?? 0) || 0,
    });
  }

  for (const d of detalles) {
    const cotId = d.cotizacion_id != null ? Number(d.cotizacion_id) : null;
    const numero = d.cotizacion_numero ?? (cotId != null ? `Cot. ${cotId}` : 'Sin cotización');
    const esComplementaria = Boolean(d.cotizacion_es_complementaria);
    const key = cotId != null ? `cot:${cotId}` : `cot:0:${numero}`;
    let g = mapa.get(key);
    if (!g) {
      g = {
        key,
        cotizacionId: cotId,
        numero,
        esComplementaria,
        lineas: [],
        subtotal: 0,
      };
      mapa.set(key, g);
    }
    g.lineas.push(d);
    g.subtotal = g.lineas.reduce((s, ln) => s + (Number(ln.subtotal ?? 0) || 0), 0);
  }

  return Array.from(mapa.values()).sort((a, b) => {
    if (a.esComplementaria !== b.esComplementaria) return a.esComplementaria ? 1 : -1;
    return a.numero.localeCompare(b.numero, 'es');
  });
}

/** Agrupa el listado de facturas por empresa o por pedido. */
export function agruparListadoFacturas(
  facturas: Factura[],
  modo: ModoListaFacturas
): Array<{ key: string; titulo: string; subtitulo?: string; facturas: Factura[]; subtotal: number }> {
  if (modo === 'PLANA') {
    const subtotal = facturas.reduce((s, f) => s + Number(f.total ?? 0), 0);
    return [{ key: 'all', titulo: 'Todas', facturas, subtotal }];
  }

  const mapa = new Map<string, { titulo: string; subtitulo?: string; facturas: Factura[] }>();

  for (const f of facturas) {
    const key =
      modo === 'EMPRESA'
        ? (f.cliente_nombre || 'Sin empresa').trim()
        : (f.pedido_numero || `Pedido ${f.pedido_id}`).trim();
    const titulo = modo === 'EMPRESA' ? key : `Pedido ${f.pedido_numero || f.pedido_id}`;
    const subtitulo = modo === 'EMPRESA' ? undefined : f.cliente_nombre;
    if (!mapa.has(key)) {
      mapa.set(key, { titulo, subtitulo, facturas: [] });
    }
    mapa.get(key)!.facturas.push(f);
  }

  return Array.from(mapa.entries())
    .map(([key, g]) => ({
      key,
      titulo: g.titulo,
      subtitulo: g.subtitulo,
      facturas: [...g.facturas].sort(compararPorRegistroReciente),
      subtotal: g.facturas.reduce((s, f) => s + Number(f.total ?? 0), 0),
    }))
    .sort((a, b) => {
      const ta = Math.max(
        ...a.facturas.map((f) => timestampRegistro(f.created_at, f.fecha)),
        0
      );
      const tb = Math.max(
        ...b.facturas.map((f) => timestampRegistro(f.created_at, f.fecha)),
        0
      );
      if (tb !== ta) return tb - ta;
      return a.titulo.localeCompare(b.titulo, 'es');
    });
}

export const OPCIONES_MODO_DETALLE: Array<{
  value: ModoDetalleFactura;
  label: string;
  icon: string;
}> = [
  { value: 'PERFILES', label: 'Perfiles', icon: 'layers-outline' },
  { value: 'PERSONAS', label: 'Personas', icon: 'people-outline' },
  { value: 'COTIZACION', label: 'Por cotización', icon: 'documents-outline' },
  { value: 'PLANA', label: 'Lista', icon: 'list-outline' },
];

export const OPCIONES_MODO_LISTA: Array<{
  value: ModoListaFacturas;
  label: string;
  icon: string;
}> = [
  { value: 'PLANA', label: 'Todas', icon: 'apps-outline' },
  { value: 'EMPRESA', label: 'Por empresa', icon: 'business-outline' },
  { value: 'PEDIDO', label: 'Por pedido', icon: 'document-text-outline' },
];
