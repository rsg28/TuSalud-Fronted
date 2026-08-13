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
  /**
   * Timestamp del último cambio del pedido. El backend lo calcula como
   * MAX(historial_pedido.created_at), con fallback a `updated_at` / `created_at`
   * del pedido. Tiene resolución de segundos, a diferencia de `fecha_creacion`
   * que es DATE (sin hora). Las cards muestran la hora desde aquí.
   */
  ultima_actividad_at?: string | null;
  fecha_vencimiento?: string | null;
  observaciones?: string | null;
  condiciones_pago?: string | null;
  centro_costo?: string | null;
  cotizacion_principal_id?: number | null;
  factura_id?: number | null;
  /**
   * Flag por pedido: si es 1, el cliente puede ver los precios individuales
   * de exámenes dentro de un perfil y de los adicionales sueltos en las
   * pantallas de cotización recibida y factura. Se activa cuando el
   * vendedor/manager aprueba una solicitud `solicitudes_ver_precios_detalle`.
   * Default 0: el cliente solo ve precios agregados por perfil.
   */
  cliente_ve_precios_individuales?: 0 | 1 | boolean;
  /** Incluido en listado para mostrar etiqueta correcta cuando estado es FALTA_APROBAR_COTIZACION */
  cotizaciones?: {
    estado?: string;
    creador_tipo?: string | null;
    es_complementaria?: boolean | number | null;
  }[];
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
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
  examenes_snapshot_json?: Record<string, unknown> | string;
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
    centro_costo?: string | null;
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
      perfiles_aplicados?: Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: TipoEmo }>;
    }>;
    /** Snapshot wizard (nuevo pedido cliente): pacientes → perfiles + adicionales + precio. */
    pacientes?: Array<{
      dni: string;
      nombre_completo: string;
      cargo?: string | null;
      area?: string | null;
      perfiles: Array<{
        perfil_id: number;
        perfil_nombre: string;
        emo_tipo: TipoEmo;
        examenes: Array<{ examen_id: number; nombre: string; precio?: number }>;
      }>;
      adicionales: Array<{ examen_id: number; nombre: string; precio?: number }>;
    }>;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const examenesNorm = data.examenes
        ? data.examenes.map((it) => {
            const base = toApiItem({
              tipo_item: getTipoItem(it),
              perfil_id: it.perfil_id ?? null,
              tipo_emo: (it.tipo_emo ?? null) as TipoEmo | null,
              examen_id: it.examen_id ?? null,
              nombre: it.nombre ?? '',
              cantidad: Math.max(1, Number(it.cantidad ?? 1)),
              precio_base: Number(it.precio_base ?? 0),
            });
            return {
              ...base,
              ...(it.perfil_origen_id != null ? { perfil_origen_id: it.perfil_origen_id } : {}),
              ...(it.perfil_origen_nombre != null
                ? { perfil_origen_nombre: it.perfil_origen_nombre }
                : {}),
              ...(it.perfil_origen_tipo_emo != null
                ? { perfil_origen_tipo_emo: it.perfil_origen_tipo_emo }
                : {}),
              ...(it.examenes_snapshot_json != null
                ? { examenes_snapshot_json: it.examenes_snapshot_json }
                : {}),
            };
          })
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
      const res = await api.request<{ message: string; estado?: string }>(`/api/pedidos/${pedidoId}/cancelar`, {
        method: 'POST',
        token,
      });
      return { message: res?.message ?? 'Pedido marcado como cancelado' };
    } catch (err: any) {
      const msg = err?.message || 'Error al cancelar pedido';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  /** Borrado permanente en BD. Solo manager; el pedido debe estar CANCELADO. */
  const eliminarPedido = useCallback(async (pedidoId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ message: string; numero_pedido?: string }>(
        `/api/pedidos/${pedidoId}`,
        { method: 'DELETE', token }
      );
      return { message: res?.message ?? 'Pedido eliminado de la base de datos' };
    } catch (err: any) {
      const msg = err?.message || 'Error al eliminar pedido';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  /**
   * Aplica los ajustes de exámenes no realizados directamente sobre la
   * cotización principal del pedido (reduce cantidades o elimina líneas).
   * Devuelve `cotizacion_id` (la principal modificada), conteos de
   * `modificados`, `eliminados`, `en_perfil`, `sin_match` y `nuevo_total`.
   * Si la cotización principal ya está aprobada, lanza error con code 409.
   */
  const aplicarAjustesDirectos = useCallback(
    async (pedidoId: number) => {
      const token = await getToken();
      return api.request<{
        cotizacion_id: number | null;
        cotizacion_estado?: string;
        modificados: number;
        eliminados: number;
        en_perfil: number;
        sin_match: number;
        nuevo_total?: number;
        mensaje?: string;
      }>(`/api/pedidos/${pedidoId}/aplicar-ajustes-directos`, {
        method: 'POST',
        token,
      });
    },
    [getToken]
  );

  const actualizarPedido = useCallback(
    async (
      pedidoId: number,
      data: {
        observaciones?: string | null;
        condiciones_pago?: string | null;
        centro_costo?: string | null;
        fecha_vencimiento?: string | null;
      }
    ) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ message: string; pedido: Pedido }>(
          `/api/pedidos/${pedidoId}`,
          { method: 'PUT', body: data, token }
        );
        return res;
      } catch (err: any) {
        const msg = err?.message || 'Error al actualizar pedido';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const actualizarWizardSnapshotPedido = useCallback(
    async (
      pedidoId: number,
      pacientes: NonNullable<Parameters<typeof crearPedido>[0]['pacientes']>
    ) => {
      const token = await getToken();
      return api.request<{ ok: boolean; pedido_id: number }>(
        `/api/pedidos/${pedidoId}/wizard-snapshot`,
        {
          method: 'PATCH',
          token,
          body: { pacientes },
        }
      );
    },
    [getToken]
  );

  return {
    loading,
    error,
    listarPedidos,
    listarMisPedidos,
    listarPedidosConCotizacionAprobada,
    obtenerPedido,
    crearPedido,
    actualizarPedido,
    marcarCompletado,
    cancelarPedido,
    eliminarPedido,
    aplicarAjustesDirectos,
    actualizarWizardSnapshotPedido,
  };
}
