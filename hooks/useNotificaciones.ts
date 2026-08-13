import { useCallback, useState } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { filtrarNotificacionesVigentes } from '@/lib/notificacionesRetencion';

export type NotificacionTipo =
  | 'COTIZACION_CREADA'
  | 'PERFIL_ASIGNADO'
  | 'MENSAJE'
  | 'RESPUESTA';

export interface Notificacion {
  id: number;
  thread_id: number | null;
  tipo: NotificacionTipo;
  titulo: string;
  mensaje: string | null;
  contexto_json: Record<string, any> | null;
  remitente_usuario_id: number | null;
  destinatario_usuario_id: number | null;
  destinatario_empresa_id: number | null;
  leida: 0 | 1;
  created_at: string;
  remitente_nombre?: string | null;
  remitente_rol?: 'cliente' | 'vendedor' | 'manager' | null;
  destinatario_nombre?: string | null;
  destinatario_empresa_nombre?: string | null;
}

export function useNotificaciones() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listarMias = useCallback(
    async (opts?: { soloNoLeidas?: boolean; threadId?: number; limit?: number }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ notificaciones: Notificacion[] }>(
          '/api/notificaciones/mias',
          {
            token,
            query: {
              solo_no_leidas: opts?.soloNoLeidas ? '1' : undefined,
              thread_id: opts?.threadId,
              limit: opts?.limit,
            },
          }
        );
        return filtrarNotificacionesVigentes(res.notificaciones ?? []);
      } catch (err: any) {
        const msg = err?.message || 'Error al listar notificaciones';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const contadorNoLeidas = useCallback(async () => {
    try {
      const token = await getToken();
      const res = await api.request<{ no_leidas: number }>(
        '/api/notificaciones/no-leidas',
        { token }
      );
      return Number(res?.no_leidas ?? 0);
    } catch {
      return 0;
    }
  }, [getToken]);

  const marcarLeida = useCallback(
    async (id: number) => {
      const token = await getToken();
      await api.request(`/api/notificaciones/${id}/leida`, { method: 'PUT', token });
    },
    [getToken]
  );

  const marcarTodasLeidas = useCallback(async () => {
    const token = await getToken();
    await api.request('/api/notificaciones/leer-todas', { method: 'PUT', token });
  }, [getToken]);

  const crearNotificacion = useCallback(
    async (data: {
      titulo: string;
      mensaje?: string;
      destinatario_usuario_id?: number;
      destinatario_empresa_id?: number;
      contexto_json?: Record<string, unknown>;
    }) => {
      const token = await getToken();
      return await api.request<{ id: number }>('/api/notificaciones', {
        method: 'POST',
        token,
        body: data,
      });
    },
    [getToken]
  );

  const eliminar = useCallback(
    async (id: number) => {
      const token = await getToken();
      await api.request(`/api/notificaciones/${id}`, { method: 'DELETE', token });
    },
    [getToken]
  );

  const eliminarTodas = useCallback(async () => {
    const token = await getToken();
    await api.request('/api/notificaciones/mias', { method: 'DELETE', token });
  }, [getToken]);

  return {
    loading,
    error,
    listarMias,
    contadorNoLeidas,
    marcarLeida,
    marcarTodasLeidas,
    crearNotificacion,
    eliminar,
    eliminarTodas,
  };
}
