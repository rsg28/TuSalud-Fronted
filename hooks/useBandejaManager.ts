import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { Cotizacion, CreadorCotizacion } from '@/constants/ventasData';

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

function mapRowToCotizacion(row: CotizacionRowApi): Cotizacion {
  const total = Number(row.total ?? 0);
  return {
    id: row.id,
    numero_cotizacion: row.numero_cotizacion,
    pedido_id: row.pedido_id,
    pedido_numero: row.numero_pedido ?? `PED-${row.pedido_id}`,
    cliente_nombre: row.empresa_nombre ?? '—',
    fecha: typeof row.fecha === 'string' ? row.fecha.split('T')[0] : String(row.fecha ?? ''),
    estado: row.estado as Cotizacion['estado'],
    items: [],
    total,
    solicitud_manager_pendiente: Boolean(row.solicitud_manager_pendiente),
    mensaje_rechazo: row.mensaje_rechazo ?? undefined,
    creador_tipo: (row.creador_tipo as CreadorCotizacion) ?? 'VENDEDOR',
    cotizacion_base_id: row.cotizacion_base_id ?? undefined,
    es_complementaria: Boolean(row.es_complementaria),
  };
}

/**
 * Hook para la Bandeja de entrada del manager.
 * Obtiene cotizaciones desde GET /api/cotizaciones/enviadas-al-manager
 * (ENVIADA_AL_MANAGER y APROBADA_POR_MANAGER).
 */
export function useBandejaManager() {
  const [cotizaciones, setCotizaciones] = useState<Cotizacion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ cotizaciones: CotizacionRowApi[] }>(
        '/api/cotizaciones/enviadas-al-manager',
        { token }
      );
      const list = (res.cotizaciones ?? []).map((row) => mapRowToCotizacion(row));
      setCotizaciones(list);
      return { cotizaciones: list };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cargar bandeja';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  return {
    cotizaciones,
    loading,
    error,
    listar,
  };
}
