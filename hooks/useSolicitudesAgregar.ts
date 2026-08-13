import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export type EstadoSolicitud = 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';

export interface SolicitudAgregar {
  id: number;
  pedido_id: number;
  cliente_usuario_id: number;
  estado: EstadoSolicitud;
  mensaje_cliente: string | null;
  mensaje_rechazo: string | null;
  cotizacion_complementaria_id?: number | null;
  fecha_solicitud: string;
  fecha_revision: string | null;
  revisado_por_usuario_id: number | null;
  cliente_nombre?: string;
}

export interface SolicitudPaciente {
  id: number;
  solicitud_id: number;
  pedido_paciente_id: number | null;
  dni: string | null;
  nombre_completo: string | null;
  cargo: string | null;
  area: string | null;
  pedido_paciente_dni?: string;
  pedido_paciente_nombre?: string;
}

export interface SolicitudExamen {
  id: number;
  solicitud_id: number;
  solicitud_agregar_paciente_id: number | null;
  examen_id: number;
  cantidad: number;
  examen_nombre?: string;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: string | null;
}

export interface SolicitudDetalle {
  solicitud: SolicitudAgregar;
  pacientes: SolicitudPaciente[];
  examenes: SolicitudExamen[];
}

export function useSolicitudesAgregar() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listarPorPedido = useCallback(
    async (pedidoId: number) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ solicitudes: SolicitudAgregar[] }>(
          '/api/solicitudes-agregar-examenes',
          { token, query: { pedido_id: pedidoId } }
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

  const obtenerDetalle = useCallback(
    async (id: number) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<SolicitudDetalle>(
          `/api/solicitudes-agregar-examenes/${id}`,
          { token }
        );
        return res;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al obtener solicitud';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const crear = useCallback(
    async (body: {
      pedido_id: number;
      mensaje_cliente?: string;
      pacientes: Array<{
        pedido_paciente_id?: number;
        dni?: string;
        nombre_completo?: string;
        cargo?: string;
        area?: string;
      }>;
      examenes: Array<{
        examen_id: number;
        cantidad?: number;
        solicitud_agregar_paciente_id?: number | null;
        paciente_index?: number;
        perfil_origen_id?: number;
        perfil_origen_nombre?: string;
        perfil_origen_tipo_emo?: string;
      }>;
      wizard_snapshot?: unknown;
    }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ solicitud: SolicitudAgregar }>(
          '/api/solicitudes-agregar-examenes',
          { method: 'POST', token, body }
        );
        return res;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al crear solicitud';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const resolverCotizacionComplementaria = useCallback(
    async (id: number) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{
          cotizacion_complementaria_id: number;
          creado?: boolean;
          vinculado?: boolean;
        }>(`/api/solicitudes-agregar-examenes/${id}/cotizacion-complementaria`, {
          token,
        });
        return res;
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Error al resolver cotización complementaria';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  /** Detalle de la solicitud vinculada a una cotización complementaria (si existe). */
  const obtenerDetallePorComplementaria = useCallback(
    async (cotizacionComplementariaId: number, pedidoId: number) => {
      const { solicitudes } = await listarPorPedido(pedidoId);
      const sol = solicitudes.find(
        (s) => Number(s.cotizacion_complementaria_id) === cotizacionComplementariaId
      );
      if (!sol) return null;
      return obtenerDetalle(sol.id);
    },
    [listarPorPedido, obtenerDetalle]
  );

  const actualizarEstado = useCallback(
    async (id: number, estado: 'APROBADA' | 'RECHAZADA', mensaje_rechazo?: string) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ solicitud: SolicitudAgregar }>(
          `/api/solicitudes-agregar-examenes/${id}`,
          { method: 'PATCH', token, body: { estado, mensaje_rechazo } }
        );
        return res;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al actualizar solicitud';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  return {
    listarPorPedido,
    obtenerDetalle,
    obtenerDetallePorComplementaria,
    resolverCotizacionComplementaria,
    crear,
    actualizarEstado,
    loading,
    error,
  };
}
