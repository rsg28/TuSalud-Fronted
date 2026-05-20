import { useCallback, useState } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export interface GrupoEmpresarial {
  id: number;
  nombre: string;
  descripcion?: string | null;
  empresas_count?: number;
  empresas?: Array<{ id: number; razon_social?: string; ruc?: string | null }>;
  created_at?: string;
  updated_at?: string;
}

/**
 * CRUD de grupos empresariales y asociaciones empresa↔grupo.
 *
 * Un grupo agrupa empresas con el ÚNICO fin de definir qué perfiles tienen
 * acceso (visibilidad). No se relaciona con pedidos.
 */
export function useGruposEmpresariales() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listarGrupos = useCallback(
    async (opts?: { search?: string; with_empresas?: boolean }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Debes iniciar sesión');
        const res = await api.request<{ grupos?: GrupoEmpresarial[] }>(
          '/api/grupos-empresariales',
          {
            token,
            query: {
              search: opts?.search,
              with_empresas: opts?.with_empresas ? '1' : undefined,
            },
          }
        );
        return Array.isArray(res?.grupos) ? res!.grupos! : [];
      } catch (err: any) {
        const msg = err?.message || 'Error al listar grupos empresariales';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const crearGrupo = useCallback(
    async (data: { nombre: string; descripcion?: string; empresa_ids?: number[] }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Debes iniciar sesión');
        const res = await api.request<{ grupo: GrupoEmpresarial }>(
          '/api/grupos-empresariales',
          { method: 'POST', body: data as Record<string, unknown>, token }
        );
        return res.grupo;
      } catch (err: any) {
        const msg = err?.message || 'Error al crear grupo';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const actualizarGrupo = useCallback(
    async (id: number, data: { nombre: string; descripcion?: string }) => {
      setLoading(true);
      setError(null);
      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Debes iniciar sesión');
        const res = await api.request<{ grupo: GrupoEmpresarial }>(
          `/api/grupos-empresariales/${id}`,
          { method: 'PUT', body: data as Record<string, unknown>, token }
        );
        return res.grupo;
      } catch (err: any) {
        const msg = err?.message || 'Error al actualizar grupo';
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const eliminarGrupo = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request(`/api/grupos-empresariales/${id}`, { method: 'DELETE', token });
    } catch (err: any) {
      const msg = err?.message || 'Error al eliminar grupo';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  /** Reemplaza la lista de empresas que pertenecen a un grupo. */
  const setEmpresasDeGrupo = useCallback(async (grupoId: number, empresaIds: number[]) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request(`/api/grupos-empresariales/${grupoId}/empresas`, {
        method: 'PUT',
        body: { empresa_ids: empresaIds },
        token,
      });
    } catch (err: any) {
      const msg = err?.message || 'Error al actualizar empresas del grupo';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  /** Reemplaza los grupos a los que pertenece una empresa. */
  const setGruposDeEmpresa = useCallback(async (empresaId: number, grupoIds: number[]) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request(`/api/grupos-empresariales/empresas/${empresaId}/grupos`, {
        method: 'PUT',
        body: { grupo_ids: grupoIds },
        token,
      });
    } catch (err: any) {
      const msg = err?.message || 'Error al actualizar grupos de la empresa';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    loading,
    error,
    listarGrupos,
    crearGrupo,
    actualizarGrupo,
    eliminarGrupo,
    setEmpresasDeGrupo,
    setGruposDeEmpresa,
  };
}
