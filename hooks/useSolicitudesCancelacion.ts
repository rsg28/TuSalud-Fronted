import { useCallback, useState } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export type EstadoSolicitudCancelacion = 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';

export interface SolicitudCancelacion {
  id: number;
  pedido_id: number;
  cliente_usuario_id: number;
  estado: EstadoSolicitudCancelacion;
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
  estado?: EstadoSolicitudCancelacion;
}

export function useSolicitudesCancelacion() {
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
        const res = await api.request<{ solicitudes: SolicitudCancelacion[] }>(
          '/api/solicitudes-cancelacion',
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
        const res = await api.request<{ solicitud: SolicitudCancelacion }>(
          '/api/solicitudes-cancelacion',
          {
            method: 'POST',
            token,
            body: { pedido_id: pedidoId, mensaje_cliente: mensajeCliente || null },
          }
        );
        return res.solicitud;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al solicitar cancelación';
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
          solicitud: SolicitudCancelacion;
          pedido_eliminado?: boolean;
        }>(`/api/solicitudes-cancelacion/${id}`, {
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
