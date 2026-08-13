import { useCallback, useState } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { CondicionesItemPerfil } from '@/lib/condicionesPerfil';

export type EmoTipo = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

export type EmoVisibilidad = 'GLOBAL' | 'PRIVADO';

export interface EmoEmpresaAsignada {
  empresa_id: number;
  nombre: string;
  ruc?: string | null;
}

export interface EmoGrupoAsignado {
  grupo_id: number;
  nombre: string;
  empresas_count?: number;
}

export interface EmoPerfil {
  id: number;
  nombre: string;
  /** Disponible cuando el backend lo expone (listar / crear). */
  visibilidad?: EmoVisibilidad;
  /** Condicionales del catálogo. `null` = sin condicional (aplica a todos). */
  condiciones?: CondicionesItemPerfil | null;
  /** Empresas asignadas directamente al perfil (solo PRIVADO). */
  empresas?: EmoEmpresaAsignada[];
  /** Grupos empresariales asignados al perfil (solo PRIVADO). */
  grupos?: EmoGrupoAsignado[];
}

export interface EmoPerfilVisible extends EmoPerfil {
  /**
   * Razones por las que el perfil es visible para una empresa específica
   * (al consultar /visibles-para-empresa/:id).
   *   - 'GLOBAL'           → catálogo abierto a cualquier empresa.
   *   - 'EMPRESA'          → asignación directa a la empresa.
   *   - 'GRUPO:<nombre>'   → asignado a un grupo del que la empresa es miembro.
   */
  origenes: string[];
  /**
   * Cuando se pide `include_examenes=1`, el backend devuelve los exámenes asociados
   * agrupados por tipo EMO (formato idéntico al de `listarPerfilesFiltrados`).
   */
  examenes_por_tipo?: Partial<Record<EmoTipo, Array<{ examen_id: number; nombre_examen: string }>>>;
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
    async (
      nombreOData:
        | string
        | {
            nombre: string;
            visibilidad?: EmoVisibilidad;
            empresa_ids?: number[];
            grupo_ids?: number[];
          }
    ): Promise<EmoPerfil> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const body =
          typeof nombreOData === 'string' ? { nombre: nombreOData } : nombreOData;
        const res = await api.request<{ perfil: EmoPerfil }>('/api/emo-perfiles', {
          method: 'POST',
          token,
          body,
        });
        return res.perfil;
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  /**
   * Actualiza visibilidad y asignaciones (empresas y/o grupos) de un perfil.
   * El backend fuerza visibilidad=PRIVADO si se envían asignaciones.
   */
  const actualizarVisibilidad = useCallback(
    async (
      perfilId: number,
      data: {
        visibilidad: EmoVisibilidad;
        empresa_ids?: number[];
        grupo_ids?: number[];
      }
    ) => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        return await api.request<{
          perfil_id: number;
          visibilidad: EmoVisibilidad;
          empresa_ids: number[];
          grupo_ids: number[];
        }>(`/api/emo-perfiles/${perfilId}/visibilidad`, {
          method: 'PUT',
          token,
          body: data,
        });
      } finally {
        setLoading(false);
      }
    },
    [getToken]
  );

  /**
   * Lista los perfiles visibles para una empresa específica
   * (catálogo del cliente al armar pedido).
   * Acepta `q` (búsqueda por nombre) y `tipo` para filtrar exactamente igual
   * que `listarPerfilesFiltrados`.
   */
  const listarVisiblesParaEmpresa = useCallback(
    async (
      empresaId: number,
      params?: { q?: string; tipo?: EmoTipo; silent?: boolean; includeExamenes?: boolean }
    ): Promise<EmoPerfilVisible[]> => {
      const silent = Boolean(params?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const token = await getToken();
        const res = await api.request<{ perfiles: EmoPerfilVisible[] }>(
          `/api/emo-perfiles/visibles-para-empresa/${empresaId}`,
          {
            token,
            query: {
              q: params?.q ? params.q : undefined,
              tipo_emo: params?.tipo ? params.tipo : undefined,
              include_examenes: params?.includeExamenes ? '1' : undefined,
            },
          }
        );
        return res.perfiles ?? [];
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [getToken]
  );

  const actualizarPerfil = useCallback(
    async (
      perfilId: number,
      patch: { nombre?: string; condiciones?: CondicionesItemPerfil | null }
    ): Promise<EmoPerfil> => {
      setLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const res = await api.request<{ perfil: EmoPerfil }>(`/api/emo-perfiles/${perfilId}`, {
          method: 'PATCH',
          token,
          body: patch,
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
        return (res.examenes ?? []).map((e) => ({
          ...e,
          precio: e.precio != null ? Number(e.precio) : undefined,
        }));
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

  /**
   * Resuelve el precio de un perfil para (perfil_id, tipo_emo, [empresa_id], [sede_id]).
   * Prioridad: empresa+sede > empresa > sede > global.
   * Si no hay precio configurado, devuelve la suma de precios base de los exámenes
   * en `precio_sugerido`.
   */
  const obtenerPrecioPerfil = useCallback(
    async (params: {
      perfil_id: number;
      tipo_emo: EmoTipo;
      empresa_id?: number | null;
      sede_id?: number | null;
    }): Promise<{
      precio: number | null;
      precio_sugerido: number | null;
      origen: 'empresa_sede' | 'empresa' | 'sede' | 'global' | null;
    }> => {
      const token = await getToken();
      const res = await api.request<{
        perfil_id: number;
        tipo_emo: EmoTipo;
        precio: number | null;
        precio_sugerido: number | null;
        origen: 'empresa_sede' | 'empresa' | 'sede' | 'global' | null;
      }>(`/api/emo-perfiles/${params.perfil_id}/precio`, {
        token,
        query: {
          tipo_emo: params.tipo_emo,
          empresa_id: params.empresa_id ?? undefined,
          sede_id: params.sede_id ?? undefined,
        },
      });
      return {
        precio: res.precio != null ? Number(res.precio) : null,
        precio_sugerido: res.precio_sugerido != null ? Number(res.precio_sugerido) : null,
        origen: res.origen ?? null,
      };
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
    actualizarVisibilidad,
    eliminarPerfil,
    guardarExamenesPorTipoReal,
    obtenerExamenesPorTipo,
    resolveEmoPerfil,
    obtenerPrecioPerfil,
    listarVisiblesParaEmpresa,
  };
}

