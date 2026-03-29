import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

// Tipos alineados al backend (y compatibles con dummyData donde aplica)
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

export interface PedidoArticulo {
  id?: number;
  examen_id: number;
  examen_nombre?: string;
  cantidad: number;
  precio_base: number;
  [key: string]: unknown;
}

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

  const obtenerHistorial = useCallback(async (pedidoId: number): Promise<HistorialItem[]> => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ historial: HistorialItem[] }>(`/api/pedidos/${pedidoId}/historial`, { token });
      return res.historial;
    } catch (err: any) {
      const msg = err?.message || 'Error al obtener historial';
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
    examenes?: Array<{ examen_id: number; cantidad?: number }>;
    empleados?: Array<{ dni: string; nombre_completo: string; cargo?: string; area?: string; examenes: number[] }>;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ message: string; pedido: Pedido }>('/api/pedidos', {
        method: 'POST',
        body: data,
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

  const agregarArticulo = useCallback(async (pedidoId: number, item: { examen_id: number; cantidad?: number }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      await api.request<{ message: string }>(`/api/pedidos/${pedidoId}/examenes`, {
        method: 'POST',
        body: { examen_id: item.examen_id, cantidad: item.cantidad ?? 1 },
        token,
      });
      return { message: 'Examen agregado' };
    } catch (err: any) {
      const msg = err?.message || 'Error al agregar artículo';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const solicitarAprobacion = useCallback(async (pedidoId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ message: string; pedido: { id: number; estado: string } }>(`/api/pedidos/${pedidoId}/estado`, {
        method: 'PATCH',
        token,
        body: { estado: 'LISTO_PARA_COTIZACION' },
      });
      return { message: res.message, pedido: res.pedido as unknown as Pedido };
    } catch (err: any) {
      const msg = err?.message || 'Error al solicitar aprobación';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const aprobarPrecioArticulo = useCallback(async (_articuloId: number, _aprobado: boolean) => {
    setError(null);
    throw new Error('Aprobación de precio por artículo no implementada en el backend actual');
  }, []);

  const cargarEmpleados = useCallback(async (pedidoId: number, empleados: Array<{
    dni: string;
    nombre_completo: string;
    cargo?: string;
    area?: string;
    examenes?: number[];
  }>) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      // Nota: la ruta POST /api/pedidos/:id/empleados fue eliminada. Para consultar use GET /api/pedidos/:id/pacientes-examenes.
      // Si necesita cargar empleados, restaure la ruta en el backend o use otro flujo (ej. crear pedido con empleados).
      const res = await api.request<{ message: string; empleados_agregados: number }>(
        `/api/pedidos/${pedidoId}/empleados`,
        { method: 'POST', body: { empleados }, token }
      );
      return { message: res.message, empleados_agregados: res.empleados_agregados };
    } catch (err: any) {
      const msg = err?.message || 'Error al cargar empleados';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const cerrarPedido = useCallback(async (pedidoId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ message: string; pedido: { id: number; estado: string } }>(`/api/pedidos/${pedidoId}/estado`, {
        method: 'PATCH',
        token,
        body: { estado: 'COMPLETADO' },
      });
      return { message: res.message, pedido: res.pedido as unknown as Pedido };
    } catch (err: any) {
      const msg = err?.message || 'Error al cerrar pedido';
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

  const generarFactura = useCallback(async (_pedidoId: number) => {
    setError(null);
    throw new Error('Usa el módulo de facturas (POST /api/facturas) para generar facturas');
  }, []);

  const obtenerArticulosPendientes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ articulos: unknown[] }>('/api/pedidos/pendientes-aprobacion', { token });
      return res.articulos;
    } catch (err: any) {
      const msg = err?.message || 'Error al obtener pendientes';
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
    obtenerHistorial,
    crearPedido,
    agregarArticulo,
    solicitarAprobacion,
    aprobarPrecioArticulo,
    cargarEmpleados,
    cerrarPedido,
    cancelarPedido,
    generarFactura,
    obtenerArticulosPendientes,
  };
}
