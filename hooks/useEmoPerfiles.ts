import { useCallback, useState } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export type EmoTipo = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

export interface EmoPerfil {
  id: number;
  nombre: string;
}

export interface EmoPerfilExamen {
  examen_id: number;
  nombre_examen: string;
  precio?: number;
}

export interface EmoPerfilConExamenes extends EmoPerfil {
  /**
   * Mapa opcional: para cuando el backend envía include_examenes=1.
   * Contiene los exámenes asociados al tipo EMO para mostrar conteo en UI.
   */
  examenes_por_tipo?: Partial<Record<EmoTipo, Array<{ examen_id: number; nombre_examen: string }>>>;
}

export function useEmoPerfiles() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const listarPerfiles = useCallback(async (): Promise<EmoPerfil[]> => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<{ perfiles: EmoPerfil[] }>('/api/emo-perfiles', { token });
      return res.perfiles ?? [];
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const listarPerfilesFiltrados = useCallback(
    async (params?: { q?: string; tipo?: EmoTipo; silent?: boolean }): Promise<EmoPerfilConExamenes[]> => {
      const silent = Boolean(params?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const token = await getToken();
        const res = await api.request<{ perfiles: EmoPerfilConExamenes[] }>('/api/emo-perfiles', {
          token,
          query: {
            q: params?.q ? params.q : undefined,
            tipo_emo: params?.tipo ? params.tipo : undefined,
            include_examenes: '1',
          },
        });
        return res.perfiles ?? [];
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [getToken]
  );

  const crearPerfil = useCallback(
    async (nombre: string): Promise<EmoPerfil> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ perfil: EmoPerfil }>('/api/emo-perfiles', {
          method: 'POST',
          token,
          body: { nombre },
        });
        return res.perfil;
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const actualizarPerfil = useCallback(
    async (perfilId: number, nombre: string): Promise<EmoPerfil> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ perfil: EmoPerfil }>(`/api/emo-perfiles/${perfilId}`, {
          method: 'PATCH',
          token,
          body: { nombre },
        });
        return res.perfil;
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const eliminarPerfil = useCallback(
    async (perfilId: number): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        await api.request(`/api/emo-perfiles/${perfilId}`, { method: 'DELETE', token });
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  // Endpoint correcto separado para evitar confusión de types
  const guardarExamenesPorTipoReal = useCallback(
    async (perfilId: number, tipo_emo: EmoTipo, examenes: number[]): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        await api.request(`/api/emo-perfiles/${perfilId}/examenes`, {
          method: 'POST',
          token,
          body: { tipo_emo, examenes },
        });
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const obtenerExamenesPorTipo = useCallback(
    async (perfilId: number, tipo_emo: EmoTipo): Promise<EmoPerfilExamen[]> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ examenes: EmoPerfilExamen[] }>(
          `/api/emo-perfiles/${perfilId}/examenes`,
          {
            token,
            query: { tipo_emo },
          }
        );
        return res.examenes ?? [];
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  const resolveEmoPerfil = useCallback(
    async (params: { perfilNombre: string; emoTipo: EmoTipo; sedeId: number }): Promise<{
      perfil_id: number;
      tipo_emo: EmoTipo;
      examenes: EmoPerfilExamen[];
      /** Nombre canónico del perfil en base de datos. */
      nombre_perfil_bd?: string;
      /** Coincidió solo comparando sin espacios (nombre del archivo vs BD). */
      coincidencia_laxa?: boolean;
      /** Coincidió por contención parcial del nombre. */
      coincidencia_parcial?: boolean;
      /** Texto solicitado distinto al nombre en BD (espacios unificados). */
      texto_distinto_de_bd?: boolean;
    }> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        return await api.request(`/api/emo-perfiles/resolve`, {
          token,
          query: {
            perfilNombre: params.perfilNombre,
            emoTipo: params.emoTipo,
            sede_id: params.sedeId,
          },
        });
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  return {
    loading,
    error,
    listarPerfiles,
    listarPerfilesFiltrados,
    crearPerfil,
    actualizarPerfil,
    eliminarPerfil,
    guardarExamenesPorTipoReal,
    obtenerExamenesPorTipo,
    resolveEmoPerfil,
  };
}

