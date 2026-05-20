import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { Factura } from '@/constants/ventasData';

// Respuesta lista: backend devuelve numero_pedido, empresa_nombre, fecha_emision
interface FacturaRowApi {
  id: number;
  numero_factura: string;
  pedido_id: number;
  numero_pedido?: string;
  empresa_nombre?: string;
  empresa_ruc?: string;
  estado: string;
  total: number;
  subtotal?: number;
  igv?: number;
  fecha_emision?: string;
  fecha_pago?: string | null;
  [key: string]: unknown;
}

// Respuesta detalle: factura + cotizaciones + detalles
// `detalles` ahora soporta el modelo HÍBRIDO (PERFIL/EXAMEN) que devuelve el backend.
export interface FacturaDetalleItem {
  descripcion?: string;
  cantidad?: number;
  precio_unitario?: number;
  subtotal?: number;
  /** Nombre del examen cuando tipo_item = 'EXAMEN'. */
  examen_nombre?: string | null;
  /** Nombre del perfil cuando tipo_item = 'PERFIL'. */
  perfil_nombre?: string | null;
  tipo_item?: 'PERFIL' | 'EXAMEN' | null;
  perfil_id?: number | null;
  tipo_emo?: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null;
  examen_id?: number | null;
  /** Cotización origen (incluida desde la migración factura_detalle.cotizacion_id). */
  cotizacion_id?: number | null;
  cotizacion_numero?: string | null;
  cotizacion_es_complementaria?: number | boolean | null;
}

export interface FacturaDetalleApi {
  factura: FacturaRowApi;
  cotizaciones?: Array<{ numero_cotizacion?: string; monto?: number; es_principal?: number }>;
  detalles?: FacturaDetalleItem[];
}

function mapRowToFactura(row: FacturaRowApi, cotizacionNumero?: string): Factura {
  const fecha = row.fecha_emision
    ? String(row.fecha_emision).split('T')[0]
    : '';
  return {
    id: row.id,
    numero_factura: row.numero_factura,
    pedido_id: row.pedido_id,
    pedido_numero: row.numero_pedido ?? `PED-${row.pedido_id}`,
    cotizacion_numero: cotizacionNumero ?? '—',
    cliente_nombre: row.empresa_nombre ?? '—',
    fecha,
    estado: (row.estado === 'PAGADA' ? 'PAGADA' : 'PENDIENTE') as Factura['estado'],
    total: Number(row.total ?? 0),
  };
}

export function useFacturas() {
  const [facturas, setFacturas] = useState<Factura[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listarFacturas = useCallback(
    async (filters?: { pedido_id?: number; estado?: string; empresa_id?: number }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ facturas: FacturaRowApi[] }>('/api/facturas', {
          token,
          query: {
            pedido_id: filters?.pedido_id,
            estado: filters?.estado,
            empresa_id: filters?.empresa_id,
          },
        });
        const list = (res.facturas ?? []).map((row) => mapRowToFactura(row));
        setFacturas(list);
        return { facturas: list };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al listar facturas';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const obtenerFactura = useCallback(
    async (id: number): Promise<Factura> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<FacturaDetalleApi>(`/api/facturas/${id}`, { token });
        const cotNum = res.cotizaciones?.[0]?.numero_cotizacion;
        return mapRowToFactura(res.factura, cotNum);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al obtener factura';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  /** Obtiene factura con cotizaciones y detalles (para vista Ver Factura). */
  const obtenerFacturaDetalle = useCallback(
    async (id: number): Promise<FacturaDetalleApi> => {
      const token = await getToken();
      return api.request<FacturaDetalleApi>(`/api/facturas/${id}`, { token });
    },
    [getToken]
  );

  const crearFactura = useCallback(
    async (pedido_id: number) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ factura: FacturaRowApi }>('/api/facturas', {
          method: 'POST',
          token,
          body: { pedido_id },
        });
        const nueva = mapRowToFactura(res.factura);
        setFacturas((prev) => [...prev.filter((f) => f.id !== nueva.id), nueva]);
        return nueva;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al crear factura';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const actualizarFactura = useCallback(
    async (id: number, payload: { estado?: 'PENDIENTE' | 'PAGADA'; fecha_pago?: string }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ factura: FacturaRowApi }>(`/api/facturas/${id}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        const updated = mapRowToFactura(res.factura);
        setFacturas((prev) => prev.map((f) => (f.id === id ? updated : f)));
        return updated;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al actualizar factura';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const eliminarFactura = useCallback(
    async (id: number) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        await api.request(`/api/facturas/${id}`, { method: 'DELETE', token });
        setFacturas((prev) => prev.filter((f) => f.id !== id));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al eliminar factura';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const enviarFacturaAlCliente = useCallback(
    async (id: number) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        await api.request(`/api/facturas/${id}/enviar-cliente`, { method: 'POST', token });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al enviar factura al cliente';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  return {
    facturas,
    loading,
    error,
    listarFacturas,
    obtenerFactura,
    obtenerFacturaDetalle,
    crearFactura,
    actualizarFactura,
    eliminarFactura,
    enviarFacturaAlCliente,
  };
}
