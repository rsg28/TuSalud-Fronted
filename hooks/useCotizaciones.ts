import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { Cotizacion, CreadorCotizacion } from '@/constants/ventasData';

export interface CotizacionItem {
  examen_id: number;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  variacion_pct?: number;
  subtotal?: number;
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
    examen_id: number;
    nombre?: string;
    examen_nombre?: string;
    cantidad: number;
    precio_base: number;
    precio_final: number;
    variacion_pct?: number;
    subtotal?: number;
    [key: string]: unknown;
  }>;
}

function mapRowToCotizacion(row: CotizacionRowApi, items: CotizacionItem[] = []): Cotizacion {
  const total = Number(row.total ?? 0);
  return {
    id: row.id,
    numero_cotizacion: row.numero_cotizacion,
    pedido_id: row.pedido_id,
    pedido_numero: row.numero_pedido ?? `PED-${row.pedido_id}`,
    cliente_nombre: row.empresa_nombre ?? '—',
    fecha: typeof row.fecha === 'string' ? row.fecha.split('T')[0] : String(row.fecha ?? ''),
    estado: row.estado as Cotizacion['estado'],
    items: items.map((i) => ({
      examen_id: i.examen_id,
      nombre: i.nombre,
      cantidad: i.cantidad,
      precio_base: Number(i.precio_base),
      precio_final: Number(i.precio_final),
      variacion_pct: i.variacion_pct ?? 0,
    })),
    total,
    solicitud_manager_pendiente: Boolean(row.solicitud_manager_pendiente),
    mensaje_rechazo: row.mensaje_rechazo ?? undefined,
    creador_tipo: (row.creador_tipo as CreadorCotizacion) ?? 'VENDEDOR',
    cotizacion_base_id: row.cotizacion_base_id ?? undefined,
    es_complementaria: Boolean(row.es_complementaria),
    notas_manager: row.notas_manager != null ? String(row.notas_manager) : undefined,
  };
}

function mapItemsFromApi(
  items: CotizacionDetalleApi['items']
): CotizacionItem[] {
  return items.map((i) => ({
    examen_id: i.examen_id,
    nombre: i.nombre ?? i.examen_nombre ?? 'Examen',
    cantidad: Number(i.cantidad),
    precio_base: Number(i.precio_base),
    precio_final: Number(i.precio_final),
    variacion_pct: Number(i.variacion_pct ?? 0),
    subtotal: i.subtotal != null ? Number(i.subtotal) : undefined,
  }));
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
      items: Array<{
        examen_id: number;
        nombre?: string;
        cantidad: number;
        precio_base?: number;
        precio_final: number;
      }>;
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
              items: body.items.map((i) => ({
                examen_id: i.examen_id,
                nombre: i.nombre ?? 'Examen',
                cantidad: i.cantidad,
                precio_base: i.precio_base ?? i.precio_final,
                precio_final: i.precio_final,
              })),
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
      items: Array<{
        examen_id: number;
        nombre?: string;
        cantidad: number;
        precio_base?: number;
        precio_final: number;
      }>;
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
            es_complementaria: body.es_complementaria ?? false,
            creador_tipo: body.creador_tipo ?? 'VENDEDOR',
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
        items?: Array<{
          examen_id: number;
          nombre?: string;
          cantidad: number;
          precio_base?: number;
          precio_final: number;
        }>;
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
            items: payload.items,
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
