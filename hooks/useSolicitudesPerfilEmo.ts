/**
 * Hook para interactuar con /api/solicitudes-perfil-emo.
 */
import { useCallback } from 'react';
import { api } from '@/services/api';
import type { EmoTipo } from '@/hooks/useEmoPerfiles';

export type EstadoSolicitudPerfilEmo =
  | 'PENDIENTE'
  | 'APROBADA'
  | 'RECHAZADA'
  | 'CANCELADA';

export type SolicitudPerfilEmoMia = {
  id: number;
  empresa_id: number;
  usuario_id: number;
  nombre_propuesto: string;
  notas: string | null;
  estado: EstadoSolicitudPerfilEmo;
  motivo_rechazo: string | null;
  perfil_creado_id: number | null;
  perfil_nombre: string | null;
  created_at: string;
  resuelta_at: string | null;
};

export type SolicitudPerfilEmoStaff = SolicitudPerfilEmoMia & {
  solicitante_nombre: string | null;
  solicitante_email: string | null;
  empresa_nombre: string | null;
  empresa_ruc: string | null;
};

export type VisibilidadPerfilEmo = 'GLOBAL' | 'PRIVADO';

export type AprobarSolicitudPerfilOpts = {
  nombreFinal?: string;
  visibilidad?: VisibilidadPerfilEmo;
  tipo_emo?: EmoTipo;
};

export type PerfilPrivadoEmpresa = {
  id: number;
  nombre: string;
  visibilidad: 'GLOBAL' | 'PRIVADO';
  total_examenes: number;
};

const BASE = '/api/solicitudes-perfil-emo';

export function useSolicitudesPerfilEmo() {
  const crearSolicitud = useCallback(
    async (nombre_propuesto: string, notas?: string | null) => {
      const res = await api.request<{ solicitud: SolicitudPerfilEmoMia }>(BASE, {
        method: 'POST',
        body: { nombre_propuesto, notas: notas || null },
      });
      return res.solicitud;
    },
    []
  );

  const listarMias = useCallback(async () => {
    const res = await api.request<{ solicitudes: SolicitudPerfilEmoMia[] }>(
      `${BASE}/mias`
    );
    return res.solicitudes ?? [];
  }, []);

  const listarPerfilesPrivadosMiEmpresa = useCallback(async () => {
    const res = await api.request<{ perfiles: PerfilPrivadoEmpresa[] }>(
      `${BASE}/mi-empresa/perfiles-privados`
    );
    return res.perfiles ?? [];
  }, []);

  const cancelar = useCallback(async (id: number) => {
    await api.request(`${BASE}/${id}`, { method: 'DELETE' });
  }, []);

  const listarParaStaff = useCallback(
    async (estado: EstadoSolicitudPerfilEmo | 'ALL' = 'PENDIENTE') => {
      const res = await api.request<{ solicitudes: SolicitudPerfilEmoStaff[] }>(
        `${BASE}?estado=${encodeURIComponent(estado)}`
      );
      return res.solicitudes ?? [];
    },
    []
  );

  const aprobar = useCallback(async (id: number, opts?: AprobarSolicitudPerfilOpts) => {
    return api.request<{
      solicitud_id: number;
      perfil_id: number;
      nombre: string;
      visibilidad: VisibilidadPerfilEmo;
      tipo_emo: EmoTipo;
      estado: 'APROBADA';
    }>(`${BASE}/${id}/aprobar`, {
      method: 'POST',
      body: {
        nombre_final: opts?.nombreFinal || undefined,
        visibilidad: opts?.visibilidad,
        tipo_emo: opts?.tipo_emo,
      },
    });
  }, []);

  const rechazar = useCallback(async (id: number, motivo?: string) => {
    return api.request<{ solicitud_id: number; estado: 'RECHAZADA' }>(
      `${BASE}/${id}/rechazar`,
      {
        method: 'POST',
        body: { motivo: motivo || null },
      }
    );
  }, []);

  return {
    crearSolicitud,
    listarMias,
    listarPerfilesPrivadosMiEmpresa,
    cancelar,
    listarParaStaff,
    aprobar,
    rechazar,
  };
}
