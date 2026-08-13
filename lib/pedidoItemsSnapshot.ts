/**
 * Snapshot de ítems del pedido: congela cada examen con su perfil EMO de origen
 * al crear el pedido (reemplaza líneas PERFIL resumidas).
 */

import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import {
  buildExamenDePerfilSnapshot,
  extraerPerfilOrigenDesdeSnapshot,
} from '@/lib/cotizacionPreview';
import { getTipoItem, nombreExamenLegible, type TipoEmo } from '@/lib/items';

export type PedidoItemSnapshotApi = {
  tipo_item: 'EXAMEN';
  examen_id: number;
  nombre: string;
  cantidad: number;
  precio_base: number;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
  examenes_snapshot_json?: Record<string, unknown> | string;
};

export type PedidoItemDesdeApi = {
  id?: number;
  tipo_item?: string | null;
  perfil_id?: number | null;
  tipo_emo?: string | null;
  examen_id?: number | null;
  nombre?: string | null;
  examen_nombre?: string | null;
  perfil_nombre?: string | null;
  cantidad?: number;
  precio_base?: number;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: string | null;
  examenes_snapshot_json?: unknown;
};

function parseSnapshotJson(raw: unknown): unknown {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw;
}

/** Precios congelados en el snapshot del pedido (catálogo + cotización del cliente). */
export type PreciosCongeladosPedidoSnapshot = {
  precio_catalogo: number;
  precio_cliente: number | null;
};

export function congelarPrecioEnSnapshotPedido(
  snap: Record<string, unknown> | undefined,
  precioCliente: number,
  precioCatalogo: number
): Record<string, unknown> {
  const base = snap ? { ...snap } : { origen: 'pedido_examen', snapshot_at: new Date().toISOString() };
  base.precio_catalogo = precioCatalogo;
  if (precioCliente > 0) {
    base.precio_cliente = precioCliente;
  }
  return base;
}

export function precioClienteDesdeSnapshotPedido(
  raw: unknown,
  precioBaseFallback: number
): PreciosCongeladosPedidoSnapshot {
  const snap = parseSnapshotJson(raw);
  const precioCatalogo =
    snap && typeof snap === 'object' && snap.precio_catalogo != null
      ? Number((snap as Record<string, unknown>).precio_catalogo) || 0
      : Number(precioBaseFallback) || 0;
  const precioClienteRaw =
    snap && typeof snap === 'object' ? (snap as Record<string, unknown>).precio_cliente : undefined;
  const precioCliente =
    precioClienteRaw != null && !Number.isNaN(Number(precioClienteRaw))
      ? Number(precioClienteRaw)
      : null;
  return { precio_catalogo: precioCatalogo, precio_cliente: precioCliente };
}

/** Arma el payload de pedido_items desde el preview del cliente (paso 4). */
export function previewItemsToPedidoSnapshotApi(
  items: PreviewCotizacionItem[]
): PedidoItemSnapshotApi[] {
  return items
    .filter((it) => Number(it.examen_id) > 0)
    .map((it) => {
      const exId = Number(it.examen_id);
      const precioCatalogo = Number(it.precio_base) || 0;
      const precioCliente = Number(it.precio_final) || 0;
      const snapBase =
        it.perfil_origen_id != null && it.perfil_origen_id > 0
          ? (buildExamenDePerfilSnapshot({
              perfil_origen_id: it.perfil_origen_id,
              perfil_origen_nombre: it.perfil_origen_nombre,
              perfil_origen_tipo_emo: it.perfil_origen_tipo_emo,
              examen_id: exId,
              nombre: it.nombre,
            }) as Record<string, unknown>)
          : ({
              origen: 'pedido_examen',
              snapshot_at: new Date().toISOString(),
              examen_id: exId,
              nombre_catalogo: it.nombre,
            } as Record<string, unknown>);
      const snap = congelarPrecioEnSnapshotPedido(snapBase, precioCliente, precioCatalogo);
      return {
        tipo_item: 'EXAMEN' as const,
        examen_id: exId,
        nombre: it.nombre,
        cantidad: Math.max(1, Number(it.cantidad) || 1),
        precio_base: precioCatalogo,
        perfil_origen_id: it.perfil_origen_id ?? null,
        perfil_origen_nombre: it.perfil_origen_nombre ?? null,
        perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
        examenes_snapshot_json: snap,
      };
    });
}

/** Pedidos legacy guardaban líneas PERFIL; los nuevos solo líneas EXAMEN con snapshot. */
export function pedidoTieneLineasPerfilResumen(
  examenes: Array<{ tipo_item?: string | null; perfil_id?: number | null; examen_id?: number | null }>
): boolean {
  return (examenes ?? []).some((e) => getTipoItem(e) === 'PERFIL');
}

export function perfilOrigenDesdePedidoItem(e: PedidoItemDesdeApi): {
  perfil_origen_id: number | null;
  perfil_origen_nombre: string | null;
  perfil_origen_tipo_emo: TipoEmo | null;
} {
  const snap = parseSnapshotJson(e.examenes_snapshot_json);
  const desdeSnap = extraerPerfilOrigenDesdeSnapshot(snap);
  if (desdeSnap?.perfil_origen_id) {
    return {
      perfil_origen_id: desdeSnap.perfil_origen_id,
      perfil_origen_nombre: desdeSnap.perfil_origen_nombre,
      perfil_origen_tipo_emo: desdeSnap.perfil_origen_tipo_emo,
    };
  }
  const id = e.perfil_origen_id != null ? Number(e.perfil_origen_id) : 0;
  return {
    perfil_origen_id: Number.isFinite(id) && id > 0 ? id : null,
    perfil_origen_nombre: e.perfil_origen_nombre?.trim() || null,
    perfil_origen_tipo_emo: (e.perfil_origen_tipo_emo as TipoEmo) ?? null,
  };
}

/** Convierte una fila EXAMEN del pedido al input de cotización (sin expandir catálogo). */
export function pedidoExamenSnapshotToCotizacionInput(
  e: PedidoItemDesdeApi & { id: number },
  precioFinal: number,
  opts?: { respetarCero?: boolean }
): {
  tipo_item: 'EXAMEN';
  examen_id: number;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  examenes_snapshot_json?: Record<string, unknown>;
} {
  const exId = Number(e.examen_id);
  const origen = perfilOrigenDesdePedidoItem(e);
  const nombre = nombreExamenLegible(
    { examen_nombre: e.examen_nombre ?? null, nombre: e.nombre ?? null },
    exId
  );
  const preciosSnap = precioClienteDesdeSnapshotPedido(
    e.examenes_snapshot_json,
    Number(e.precio_base) || 0
  );
  const precioBase = preciosSnap.precio_catalogo;
  const precioFinalResuelto =
    opts?.respetarCero || precioFinal > 0
      ? precioFinal
      : preciosSnap.precio_cliente != null
        ? preciosSnap.precio_cliente
        : precioBase;

  const snapRaw = parseSnapshotJson(e.examenes_snapshot_json);
  const snap =
    snapRaw && typeof snapRaw === 'object'
      ? (snapRaw as Record<string, unknown>)
      : origen.perfil_origen_id
        ? (buildExamenDePerfilSnapshot({
            perfil_origen_id: origen.perfil_origen_id,
            perfil_origen_nombre: origen.perfil_origen_nombre,
            perfil_origen_tipo_emo: origen.perfil_origen_tipo_emo,
            examen_id: exId,
            nombre,
          }) as Record<string, unknown>)
        : undefined;
  return {
    tipo_item: 'EXAMEN',
    examen_id: exId,
    nombre,
    cantidad: Math.max(1, Number(e.cantidad) || 1),
    precio_base: precioBase,
    precio_final: precioFinalResuelto,
    ...(snap ? { examenes_snapshot_json: snap } : {}),
  };
}
