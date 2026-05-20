import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { TipoItem, TipoEmo } from '@/lib/items';
import { getTipoItem, toApiItem } from '@/lib/items';

// Tipos alineados al backend.
export type EstadoPedido =
  | 'PENDIENTE'
  | 'LISTO_PARA_COTIZACION'
  | 'FALTA_APROBAR_COTIZACION'
  | 'COTIZACION_APROBADA'
  | 'FALTA_PAGO_FACTURA'
  | 'COTIZACION_RECHAZADA'
  | 'FACTURADO'
  | 'COMPLETADO'
  | string;

export interface Pedido {
  id: number;
  numero_pedido: string;
  empresa_id: number;
  empresa_nombre?: string;
  empresa_ruc?: string;
  sede_id: number;
  sede_nombre?: string;
  vendedor_id?: number | null;
  vendedor_nombre?: string | null;
  cliente_usuario_id?: number | null;
  estado: EstadoPedido;
  total_empleados?: number;
  fecha_creacion?: string;
  fecha_vencimiento?: string | null;
  observaciones?: string | null;
  condiciones_pago?: string | null;
  cotizacion_principal_id?: number | null;
  factura_id?: number | null;
  /** Incluido en listado para mostrar etiqueta correcta cuando estado es FALTA_APROBAR_COTIZACION */
  cotizaciones?: { estado?: string }[];
  [key: string]: unknown;
}

/**
 * Item de pedido (modelo HÍBRIDO):
 *   - tipo_item = 'EXAMEN' → examen_id NOT NULL
 *   - tipo_item = 'PERFIL' → perfil_id + tipo_emo NOT NULL
 *
 * Mantenemos el alias `examen_id` opcional/nullable para compat con backend legacy.
 */
export interface PedidoArticulo {
  id?: number;
  tipo_item?: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  examen_nombre?: string | null;
  perfil_nombre?: string | null;
  /** Nombre a mostrar (resuelto, fallback a examen_nombre/perfil_nombre). */
  nombre?: string;
  cantidad: number;
  precio_base: number;
  [key: string]: unknown;
}

/** Input flexible para agregar items a un pedido (PERFIL o EXAMEN). */
export type PedidoItemInput = {
  tipo_item?: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre?: string;
  cantidad?: number;
  precio_base?: number;
};

export interface PedidoEmpleado {
  id: number;
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  total_examenes?: number;
  examenes_completados?: number;
  [key: string]: unknown;
}

export interface HistorialItem {
  id?: number;
  tipo_evento: string;
  descripcion: string;
  usuario_nombre?: string | null;
  valor_anterior?: number | null;
  valor_nuevo?: number | null;
  atendidos?: number | null;
  no_atendidos?: number | null;
  created_at?: string;
  [key: string]: unknown;
}

export interface ArticuloMatriz {
  examen_id: number;
  nombre_examen: string;
  examen_principal?: string;
  precio_lista: number;
  precio_aplicable?: number;
  precio_empresa?: number;
  sede_id?: number;
  [key: string]: unknown;
}

export interface MatrizResponse {
  matriz: Record<string, ArticuloMatriz[]>;
  total_articulos: number;
  sede_id: number;
  empresa_id: number | null;
}

export interface Sede {
  id: number;
  nombre: string;
  activa: boolean;
}

export interface PedidoDetail extends Pedido {
  examenes?: PedidoArticulo[];
  cotizaciones?: unknown[];
  factura?: unknown;
  pacientes?: PedidoEmpleado[];
  historial?: HistorialItem[];
}

export function usePedidos() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listarPedidos = useCallback(async (filters?: {
    estado?: string;
    empresa_id?: number;
    page?: number;
    limit?: number;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ pedidos: Pedido[]; page: number; limit: number }>('/api/pedidos', {
        token,
        query: {
          estado: filters?.estado,
          empresa_id: filters?.empresa_id,
          page: filters?.page,
          limit: filters?.limit,
        },
      });
      return { pedidos: res.pedidos, page: res.page, limit: res.limit };
    } catch (err: any) {
      const msg = err?.message || 'Error al listar pedidos';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  /** Lista los pedidos del usuario autenticado (cliente). Usar en pantallas de rol cliente. */
  const listarMisPedidos = useCallback(async (filters?: { page?: number; limit?: number }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ pedidos: Pedido[]; page: number; limit: number }>('/api/pedidos/mios', {
        token,
        query: {
          page: filters?.page,
          limit: filters?.limit,
        },
      });
      return { pedidos: res.pedidos ?? [], page: res.page ?? 1, limit: res.limit ?? 20 };
    } catch (err: any) {
      const msg = err?.message || 'Error al listar pedidos';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  /** Lista pedidos con al menos una cotización aprobada por el cliente (para facturación). GET /api/pedidos/con-cotizacion-aprobada */
  const listarPedidosConCotizacionAprobada = useCallback(async (filters?: { estado?: string; empresa_id?: number; page?: number; limit?: number }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ pedidos: Pedido[]; page: number; limit: number }>('/api/pedidos/con-cotizacion-aprobada', {
        token,
        query: {
          estado: filters?.estado,
          empresa_id: filters?.empresa_id,
          page: filters?.page,
          limit: filters?.limit,
        },
      });
      return { pedidos: res.pedidos ?? [], page: res.page ?? 1, limit: res.limit ?? 20 };
    } catch (err: any) {
      const msg = err?.message || 'Error al listar pedidos';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const obtenerPedido = useCallback(async (pedidoId: number): Promise<PedidoDetail> => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<PedidoDetail>(`/api/pedidos/${pedidoId}`, { token });
      return res;
    } catch (err: any) {
      const msg = err?.message || 'Error al obtener pedido';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const crearPedido = useCallback(async (data: {
    empresa_id: number;
    sede_id: number;
    total_empleados?: number;
    cliente_usuario_id?: number | null;
    observaciones?: string;
    condiciones_pago?: string;
    fecha_vencimiento?: string | null;
    /**
     * Items del pedido. Soporta el formato legacy (solo examen_id) y el HÍBRIDO
     * nuevo (PERFIL/EXAMEN). El backend acepta ambos por retrocompatibilidad.
     */
    examenes?: PedidoItemInput[];
    empleados?: Array<{
      dni: string;
      nombre_completo: string;
      cargo?: string;
      area?: string;
      examenes: number[];
      emo_tipo?: TipoEmo | null;
      emo_perfil_id?: number | null;
      /** Varias filas de catálogo por paciente (el backend puede ignorar campos extra). */
      perfiles_aplicados?: Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: TipoEmo }>;
    }>;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const examenesNorm = data.examenes
        ? data.examenes.map((it) =>
            toApiItem({
              tipo_item: getTipoItem(it),
              perfil_id: it.perfil_id ?? null,
              tipo_emo: (it.tipo_emo ?? null) as TipoEmo | null,
              examen_id: it.examen_id ?? null,
              nombre: it.nombre ?? '',
              cantidad: Math.max(1, Number(it.cantidad ?? 1)),
              precio_base: Number(it.precio_base ?? 0),
            })
          )
        : undefined;
      const res = await api.request<{ message: string; pedido: Pedido }>('/api/pedidos', {
        method: 'POST',
        body: { ...data, examenes: examenesNorm },
        token,
      });
      return { message: res.message, pedido: res.pedido };
    } catch (err: any) {
      const msg = err?.message || 'Error al crear pedido';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  /**
   * Marca el pedido como COMPLETADO. Solo es válido cuando el pedido está
   * `FACTURADO` (es decir, la factura ya fue pagada). Acción típica del
   * manager: cierra el ciclo del pedido.
   */
  const marcarCompletado = useCallback(async (pedidoId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ message: string; pedido: Pedido }>(
        `/api/pedidos/${pedidoId}/completar`,
        { method: 'POST', token }
      );
      return res;
    } catch (err: any) {
      const msg = err?.message || 'Error al marcar el pedido como completado';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const cancelarPedido = useCallback(async (pedidoId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ message: string }>(`/api/pedidos/${pedidoId}/cancelar`, {
        method: 'POST',
        token,
      });
      return { message: res?.message ?? 'Pedido cancelado y eliminado' };
    } catch (err: any) {
      const msg = err?.message || 'Error al cancelar pedido';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  return {
    loading,
    error,
    listarPedidos,
    listarMisPedidos,
    listarPedidosConCotizacionAprobada,
    obtenerPedido,
    crearPedido,
    marcarCompletado,
    cancelarPedido,
  };
}
