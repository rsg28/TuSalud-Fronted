import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { Cotizacion, CreadorCotizacion } from '@/constants/ventasData';
import type { TipoItem, TipoEmo } from '@/lib/items';
import { getTipoItem, toApiItem } from '@/lib/items';
import { extraerPerfilOrigenDesdeSnapshot } from '@/lib/cotizacionPreview';
import { sumarTotalCotizacionItems } from '@/lib/cotizacionTotal';

/**
 * Item de cotización (modelo HÍBRIDO):
 *   - tipo_item = 'EXAMEN' → examen_id NOT NULL
 *   - tipo_item = 'PERFIL' → perfil_id + tipo_emo NOT NULL
 */
/**
 * Snapshot inmutable que el backend guarda en `cotizacion_items.examenes_snapshot_json`
 * cuando el ítem es un PERFIL. Contiene la lista de exámenes del perfil agrupados
 * por categoría tal como existían al momento de cotizar (ver utils/perfilSnapshot.js).
 */
export interface PerfilSnapshot {
  perfil_id?: number;
  perfil_nombre?: string;
  perfil_tipo?: string;
  tipo_emo?: string;
  snapshot_at?: string;
  total_examenes?: number;
  categorias?: Array<{
    id?: string | null;
    id_cola?: number | null;
    examenes?: Array<{
      examen_id: number;
      codigo_legacy?: string | null;
      nombre: string;
      nombre_cliente?: string | null;
      /** Precio unitario del examen (tarifa sede o general; 0 si no hay tarifa). */
      precio?: number;
      sexo_aplicable?: string;
      edad_minima?: number | null;
      edad_maxima?: number | null;
      es_condicional?: number;
    }>;
  }>;
}

export interface CotizacionItem {
  id?: number;
  tipo_item: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  variacion_pct?: number;
  subtotal?: number;
  examen_nombre?: string | null;
  perfil_nombre?: string | null;
  /** Snapshot del perfil con los exámenes y categorías incluidas (solo PERFIL). */
  examenes_snapshot?: PerfilSnapshot | null;
  /**
   * Perfil de origen para líneas EXAMEN que provienen de un perfil EMO expandido.
   * Se extrae de `examenes_snapshot_json` cuando el snapshot tiene
   * `origen: 'examen_de_perfil'` (ver `lib/cotizacionPreview.ts`). Permite
   * reconstruir la agrupación por perfil en vistas downstream (cliente, factura).
   */
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
}

// Respuesta lista: backend devuelve numero_pedido, empresa_nombre
interface CotizacionRowApi {
  id: number;
  numero_cotizacion: string;
  pedido_id: number;
  numero_pedido?: string;
  empresa_nombre?: string;
  empresa_ruc?: string;
  estado: string;
  total: number;
  fecha: string;
  created_at?: string | null;
  creador_tipo?: string;
  creador_id?: number | null;
  es_complementaria?: number | boolean;
  cotizacion_base_id?: number | null;
  solicitud_manager_pendiente?: number | boolean;
  mensaje_rechazo?: string | null;
  [key: string]: unknown;
}

// Respuesta detalle: cotizacion + items
interface CotizacionDetalleApi {
  cotizacion: CotizacionRowApi;
  items: Array<{
    id?: number;
    tipo_item?: string | null;
    perfil_id?: number | null;
    tipo_emo?: string | null;
    examen_id?: number | null;
    nombre?: string;
    examen_nombre?: string | null;
    perfil_nombre?: string | null;
    cantidad: number;
    precio_base: number;
    precio_final: number;
    variacion_pct?: number;
    subtotal?: number;
    /** Snapshot devuelto por el backend; viene como string JSON o como objeto. */
    examenes_snapshot_json?: string | Record<string, unknown> | null;
    [key: string]: unknown;
  }>;
}

/** Parsea el snapshot del backend (string JSON o objeto) a la forma tipada. */
function parsePerfilSnapshot(raw: unknown): PerfilSnapshot | null {
  if (raw == null) return null;
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (obj && typeof obj === 'object') return obj as PerfilSnapshot;
  } catch {
    // Snapshot inválido: ignoramos y dejamos null.
  }
  return null;
}

function mapRowToCotizacion(row: CotizacionRowApi, items: CotizacionItem[] = []): Cotizacion {
  const total =
    items.length > 0
      ? sumarTotalCotizacionItems(items)
      : Number(row.total ?? 0);
  return {
    id: row.id,
    numero_cotizacion: row.numero_cotizacion,
    pedido_id: row.pedido_id,
    pedido_numero: row.numero_pedido ?? `PED-${row.pedido_id}`,
    cliente_nombre: row.empresa_nombre ?? '—',
    fecha: typeof row.fecha === 'string' ? row.fecha.split('T')[0] : String(row.fecha ?? ''),
    created_at:
      row.created_at != null && String(row.created_at).trim() !== ''
        ? String(row.created_at)
        : null,
    estado: row.estado as Cotizacion['estado'],
    items: items.map((i) => ({
      tipo_item: i.tipo_item,
      perfil_id: i.perfil_id ?? null,
      tipo_emo: i.tipo_emo ?? null,
      examen_id: i.examen_id ?? null,
      nombre: i.nombre,
      cantidad: i.cantidad,
      precio_base: Number(i.precio_base),
      precio_final: Number(i.precio_final),
      variacion_pct: i.variacion_pct ?? 0,
      perfil_nombre: i.perfil_nombre ?? null,
      examen_nombre: i.examen_nombre ?? null,
      perfil_origen_id: i.perfil_origen_id ?? null,
      perfil_origen_nombre: i.perfil_origen_nombre ?? null,
      perfil_origen_tipo_emo: i.perfil_origen_tipo_emo ?? null,
    })),
    total,
    solicitud_manager_pendiente: Boolean(row.solicitud_manager_pendiente),
    mensaje_rechazo: row.mensaje_rechazo ?? undefined,
    creador_tipo: (row.creador_tipo as CreadorCotizacion) ?? 'VENDEDOR',
    cotizacion_base_id: row.cotizacion_base_id ?? undefined,
    es_complementaria: Boolean(row.es_complementaria),
    wizard_snapshot_json: row.wizard_snapshot_json ?? undefined,
    notas_manager: row.notas_manager != null ? String(row.notas_manager) : undefined,
  };
}

function mapItemsFromApi(
  items: CotizacionDetalleApi['items']
): CotizacionItem[] {
  return items.map((i) => {
    const tipo_item = getTipoItem(i);
    const nombre = i.nombre
      ?? (tipo_item === 'PERFIL' ? i.perfil_nombre : i.examen_nombre)
      ?? (tipo_item === 'PERFIL' ? 'Perfil' : 'Examen');
    const snapshot = parsePerfilSnapshot(i.examenes_snapshot_json);
    // Si el snapshot es de tipo `examen_de_perfil` (línea EXAMEN expandida de un
    // perfil EMO), extraemos los campos `perfil_origen_*` para que las vistas
    // downstream puedan re-agrupar bajo el perfil.
    const perfilOrigen =
      tipo_item === 'EXAMEN'
        ? extraerPerfilOrigenDesdeSnapshot(snapshot)
        : null;
    return {
      id: i.id,
      tipo_item,
      perfil_id: i.perfil_id ?? null,
      tipo_emo: (i.tipo_emo as TipoEmo | null) ?? null,
      examen_id: i.examen_id ?? null,
      nombre,
      cantidad: Number(i.cantidad),
      precio_base: Number(i.precio_base),
      precio_final: Number(i.precio_final),
      variacion_pct: Number(i.variacion_pct ?? 0),
      subtotal: i.subtotal != null ? Number(i.subtotal) : undefined,
      examen_nombre: i.examen_nombre ?? null,
      perfil_nombre: i.perfil_nombre ?? null,
      examenes_snapshot: snapshot,
      perfil_origen_id: perfilOrigen?.perfil_origen_id ?? null,
      perfil_origen_nombre: perfilOrigen?.perfil_origen_nombre ?? null,
      perfil_origen_tipo_emo: perfilOrigen?.perfil_origen_tipo_emo ?? null,
    };
  });
}

/**
 * Tipo flexible para crear/actualizar items en cotizaciones.
 * Soporta tanto el formato legacy (solo examen_id) como el HÍBRIDO nuevo.
 */
export type CotizacionItemInput = {
  tipo_item?: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre?: string;
  cantidad: number;
  precio_base?: number;
  precio_final: number;
  /** Texto exacto del protocolo (import); el backend lo guarda en examenes_snapshot_json para EXAMEN. */
  nombre_cliente_protocolo?: string;
  /** Para ítems PERFIL: mapa examen_id → texto del protocolo (fusionado en snapshot). */
  examenes_nombre_cliente?: Array<{ examen_id: number; nombre_cliente: string }>;
  examenes_snapshot_json?: Record<string, unknown> | string;
};

function normalizeInputItems(items: CotizacionItemInput[]) {
  return items.map((i) => {
    const base = toApiItem({
      tipo_item: getTipoItem(i),
      perfil_id: i.perfil_id ?? null,
      tipo_emo: (i.tipo_emo ?? null) as TipoEmo | null,
      examen_id: i.examen_id ?? null,
      nombre: i.nombre ?? '',
      cantidad: i.cantidad,
      precio_base: i.precio_base ?? i.precio_final,
      precio_final: i.precio_final,
    });
    const extra: Record<string, unknown> = { ...base };
    const nc = i.nombre_cliente_protocolo?.trim();
    if (nc) extra.nombre_cliente_protocolo = nc;
    if (i.examenes_nombre_cliente?.length) extra.examenes_nombre_cliente = i.examenes_nombre_cliente;
    if (i.examenes_snapshot_json != null) extra.examenes_snapshot_json = i.examenes_snapshot_json;
    return extra;
  });
}

export function useCotizaciones() {
  const [cotizaciones, setCotizaciones] = useState<Cotizacion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listarCotizaciones = useCallback(
    async (filters?: { pedido_id?: number; estado?: string; empresa_id?: number }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ cotizaciones: CotizacionRowApi[] }>('/api/cotizaciones', {
          token,
          query: {
            pedido_id: filters?.pedido_id,
            estado: filters?.estado,
            empresa_id: filters?.empresa_id,
          },
        });
        const list = (res.cotizaciones ?? []).map((row) => mapRowToCotizacion(row, []));
        setCotizaciones(list);
        return { cotizaciones: list };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al listar cotizaciones';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const obtenerCotizacion = useCallback(
    async (id: number): Promise<Cotizacion> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<CotizacionDetalleApi>(`/api/cotizaciones/${id}`, { token });
        const items = mapItemsFromApi(res.items ?? []);
        return mapRowToCotizacion(res.cotizacion, items);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al obtener cotización';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  /** GET /api/cotizaciones/:id/items — Obtiene solo los ítems de una cotización. */
  const obtenerItemsCotizacion = useCallback(
    async (id: number): Promise<CotizacionItem[]> => {
      const token = await getToken();
      const res = await api.request<{ items: CotizacionDetalleApi['items'] }>(`/api/cotizaciones/${id}/items`, { token });
      return mapItemsFromApi(res.items ?? []);
    },
    [getToken]
  );

  /** POST /api/cotizaciones/complementarias — Crea una cotización complementaria (vendedor/manager). */
  const crearCotizacionComplementaria = useCallback(
    async (body: {
      pedido_id: number;
      cotizacion_base_id?: number | null;
      items: CotizacionItemInput[];
      wizard_snapshot_json?: unknown;
    }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ cotizacion: CotizacionRowApi; numero_cotizacion: string }>(
          '/api/cotizaciones/complementarias',
          {
            method: 'POST',
            token,
            body: {
              pedido_id: body.pedido_id,
              cotizacion_base_id: body.cotizacion_base_id ?? undefined,
              items: normalizeInputItems(body.items),
              wizard_snapshot_json: body.wizard_snapshot_json,
            },
          }
        );
        const cot = mapRowToCotizacion(res.cotizacion, []);
        setCotizaciones((prev) => [...prev.filter((c) => c.id !== cot.id), cot]);
        return cot;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al crear cotización complementaria';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const crearCotizacion = useCallback(
    async (body: {
      pedido_id: number;
      cotizacion_base_id?: number | null;
      es_complementaria?: boolean;
      creador_tipo?: string;
      items: CotizacionItemInput[];
      wizard_snapshot_json?: unknown;
    }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ cotizacion: CotizacionRowApi }>('/api/cotizaciones', {
          method: 'POST',
          token,
          body: {
            ...body,
            items: normalizeInputItems(body.items),
            es_complementaria: body.es_complementaria ?? false,
            creador_tipo: body.creador_tipo ?? 'VENDEDOR',
            wizard_snapshot_json: body.wizard_snapshot_json,
          },
        });
        const cot = mapRowToCotizacion(res.cotizacion, []);
        setCotizaciones((prev) => [...prev.filter((c) => c.id !== cot.id), cot]);
        return cot;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al crear cotización';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const actualizarCotizacion = useCallback(
    async (
      id: number,
      payload: {
        estado?: 'BORRADOR' | 'ENVIADA' | 'ENVIADA_AL_CLIENTE' | 'ENVIADA_AL_MANAGER' | 'APROBADA_POR_MANAGER' | 'APROBADA' | 'RECHAZADA';
        solicitud_manager_pendiente?: boolean;
        mensaje_rechazo?: string;
        notas_manager?: string;
        items?: CotizacionItemInput[];
        wizard_snapshot_json?: unknown;
      }
    ) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ cotizacion: CotizacionRowApi }>(`/api/cotizaciones/${id}`, {
          method: 'PUT',
          token,
          body: {
            estado: payload.estado,
            solicitud_manager_pendiente: payload.solicitud_manager_pendiente,
            mensaje_rechazo: payload.mensaje_rechazo,
            notas_manager: payload.notas_manager,
            items: payload.items ? normalizeInputItems(payload.items) : undefined,
            wizard_snapshot_json: payload.wizard_snapshot_json,
          },
        });
        const cot = mapRowToCotizacion(res.cotizacion, []);
        setCotizaciones((prev) => prev.map((c) => (c.id === id ? { ...c, ...cot } : c)));
        return cot;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al actualizar cotización';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  /** Actualiza solo el estado de la cotización vía PATCH /api/cotizaciones/:id/estado (updateEstadoCotizacion). */
  const actualizarEstado = useCallback(
    async (
      id: number,
      estado: 'ENVIADA' | 'ENVIADA_AL_CLIENTE' | 'ENVIADA_AL_MANAGER' | 'APROBADA_POR_MANAGER' | 'APROBADA' | 'RECHAZADA',
      opts?: { mensaje_rechazo?: string; notas_manager?: string }
    ) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ cotizacion: CotizacionRowApi }>(`/api/cotizaciones/${id}/estado`, {
          method: 'PATCH',
          token,
          body: { estado, mensaje_rechazo: opts?.mensaje_rechazo, notas_manager: opts?.notas_manager },
        });
        const cot = mapRowToCotizacion(res.cotizacion, []);
        setCotizaciones((prev) => prev.map((c) => (c.id === id ? { ...c, ...cot } : c)));
        return cot;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al actualizar estado';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const eliminarCotizacion = useCallback(
    async (id: number) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        await api.request(`/api/cotizaciones/${id}`, { method: 'DELETE', token });
        setCotizaciones((prev) => prev.filter((c) => c.id !== id));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al eliminar cotización';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  return {
    cotizaciones,
    loading,
    error,
    listarCotizaciones,
    obtenerCotizacion,
    obtenerItemsCotizacion,
    crearCotizacion,
    crearCotizacionComplementaria,
    actualizarCotizacion,
    actualizarEstado,
    eliminarCotizacion,
  };
}
