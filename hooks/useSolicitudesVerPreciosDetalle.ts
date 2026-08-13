import { useCallback, useState } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export type EstadoSolicitudVerPreciosDetalle = 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';

export interface SolicitudVerPreciosDetalle {
  id: number;
  pedido_id: number;
  cliente_usuario_id: number;
  estado: EstadoSolicitudVerPreciosDetalle;
  mensaje_cliente: string | null;
  mensaje_rechazo: string | null;
  fecha_solicitud: string;
  fecha_revision: string | null;
  revisado_por_usuario_id: number | null;
  cliente_nombre?: string;
  revisor_nombre?: string;
  numero_pedido?: string;
}

interface ListarOptions {
  pedidoId?: number;
  estado?: EstadoSolicitudVerPreciosDetalle;
}

/**
 * Hook para el flujo «solicitud de ver el detalle de precios individuales».
 *
 * Contexto: por regla nueva, el cliente NO ve el precio individual de los
 * exámenes dentro de un perfil (ni de los adicionales sueltos) en cotización
 * / factura recibida. Puede pedir ver ese detalle enviando una solicitud que
 * el vendedor/manager APRUEBA o RECHAZA. Al aprobar, se activa
 * `pedidos.cliente_ve_precios_individuales = 1` para ese pedido.
 */
export function useSolicitudesVerPreciosDetalle() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listar = useCallback(
    async (opts: ListarOptions = {}) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const query: Record<string, string | number> = {};
        if (opts.pedidoId != null) query.pedido_id = opts.pedidoId;
        if (opts.estado) query.estado = opts.estado;
        const res = await api.request<{ solicitudes: SolicitudVerPreciosDetalle[] }>(
          '/api/solicitudes-ver-precios-detalle',
          { token, query }
        );
        return { solicitudes: res.solicitudes ?? [] };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al listar solicitudes';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const crear = useCallback(
    async (pedidoId: number, mensajeCliente?: string) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ solicitud: SolicitudVerPreciosDetalle }>(
          '/api/solicitudes-ver-precios-detalle',
          {
            method: 'POST',
            token,
            body: { pedido_id: pedidoId, mensaje_cliente: mensajeCliente || null },
          }
        );
        return res.solicitud;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al enviar la solicitud';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const responder = useCallback(
    async (
      id: number,
      estado: 'APROBADA' | 'RECHAZADA',
      mensajeRechazo?: string
    ) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{
          solicitud: SolicitudVerPreciosDetalle;
          pedido_actualizado?: { id: number; cliente_ve_precios_individuales: 0 | 1 };
        }>(`/api/solicitudes-ver-precios-detalle/${id}`, {
          method: 'PATCH',
          token,
          body: { estado, mensaje_rechazo: mensajeRechazo || null },
        });
        return res;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al responder solicitud';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  return { listar, crear, responder, loading, error };
}
