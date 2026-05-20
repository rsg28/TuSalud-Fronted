import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export interface ArticuloMatriz {
  examen_id: number;
  nombre_examen: string;
  examen_principal?: string;
  codigo?: string;
  precio_lista: number;
  precio_aplicable: number;
  precio_empresa?: number;
  sede_id?: number;
}

export interface MatrizResponse {
  matriz: Record<string, ArticuloMatriz[]>;
  total_articulos: number;
  sede_id: number;
  empresa_id: number | null;
}

export interface ExamenBusqueda {
  examen_id: number;
  nombre_examen: string;
  examen_principal?: string;
  precio: number;
}

export type TipoEmo = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

export interface PrecioPerfilTipo {
  tipo_emo: TipoEmo;
  precio: number | null;
  origen: 'SEDE' | 'GLOBAL' | null;
}

export interface PerfilConPrecio {
  perfil_id: number;
  nombre: string;
  tipo: 'PERFIL' | 'ADICIONAL';
  descripcion?: string | null;
  visibilidad: 'GLOBAL' | 'PRIVADO';
  total_examenes: number;
  precios: PrecioPerfilTipo[];
  empresas: Array<{ empresa_id: number; nombre: string }>;
  grupos: Array<{ grupo_id: number; nombre: string }>;
}

export interface ExamenConPrecio {
  examen_id: number;
  nombre_examen: string;
  examen_principal?: string;
  codigo?: string;
  precio: number | null;
  precio_sede_id?: number | null;
  precio_general_id?: number | null;
}

export function usePrecios() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buscarExamenes = useCallback(async (sedeId: number, query: string): Promise<ExamenBusqueda[]> => {
    const q = (query || '').trim();
    if (q.length < 2) return [];
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ examenes: Array<{ examen_id: number; nombre_examen: string; examen_principal?: string; precio: number }> }>(
        '/api/precios/buscar',
        { token, query: { sede_id: sedeId, q } }
      );
      return res.examenes ?? [];
    } catch (err: any) {
      const msg = err?.message || 'Error al buscar exámenes';
      setError(msg);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const obtenerMatrizArticulos = useCallback(async (sedeId: number, empresaId?: number): Promise<MatrizResponse> => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<MatrizResponse>('/api/precios/matriz', {
        token,
        query: { sede_id: sedeId, empresa_id: empresaId },
      });
      return res;
    } catch (err: any) {
      const msg = err?.message || 'Error al obtener matriz de artículos';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const listarCategorias = useCallback(
    async (
      sedeId: number
    ): Promise<Array<{ nombre: string; cantidad: number; sin_precio?: number }>> => {
      setLoading(true);
      setError(null);
      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Debes iniciar sesión');
        const res = await api.request<{
          categorias: Array<{ nombre: string; cantidad: number; sin_precio?: number }>;
        }>('/api/precios/categorias', { token, query: { sede_id: sedeId } });
        return res.categorias ?? [];
      } catch (err: any) {
        const msg = err?.message || 'Error al listar categorías';
        setError(msg);
        return [];
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const listarExamenesPorCategoria = useCallback(
    async (sedeId: number, categoria: string): Promise<ExamenConPrecio[]> => {
      setLoading(true);
      setError(null);
      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Debes iniciar sesión');
        const res = await api.request<{ examenes: ExamenConPrecio[] }>(
          `/api/precios/categorias/${encodeURIComponent(categoria)}/examenes`,
          { token, query: { sede_id: sedeId } }
        );
        return res.examenes ?? [];
      } catch (err: any) {
        const msg = err?.message || 'Error al listar exámenes';
        setError(msg);
        return [];
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const listarPerfilesConPrecio = useCallback(
    async (sedeId: number): Promise<PerfilConPrecio[]> => {
      setLoading(true);
      setError(null);
      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Debes iniciar sesión');
        const res = await api.request<{ perfiles: PerfilConPrecio[] }>(
          '/api/precios/perfiles',
          { token, query: { sede_id: sedeId } }
        );
        return res.perfiles ?? [];
      } catch (err: any) {
        const msg = err?.message || 'Error al listar perfiles con precio';
        setError(msg);
        return [];
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const setPrecioExamen = useCallback(
    async (examenId: number, precio: number, sedeId?: number) => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      return await api.request<{ message: string }>(
        `/api/precios/examen/${examenId}`,
        { method: 'PUT', token, body: { precio, sede_id: sedeId } }
      );
    },
    []
  );

  const setPrecioPerfil = useCallback(
    async (
      perfilId: number,
      tipoEmo: TipoEmo,
      precio: number,
      sedeId?: number
    ) => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      return await api.request<{ message: string }>(
        `/api/precios/perfil/${perfilId}`,
        {
          method: 'PUT',
          token,
          body: { tipo_emo: tipoEmo, precio, sede_id: sedeId },
        }
      );
    },
    []
  );

  const listarPreciosSede = useCallback(async (sedeId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ precios: unknown[] }>(`/api/precios/sede/${sedeId}`, { token });
      return res.precios;
    } catch (err: any) {
      const msg = err?.message || 'Error al listar precios';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const solicitarPrecio = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request('/api/precios/solicitar', { method: 'POST', token });
      return { message: 'Solicitud enviada', solicitud: {} };
    } catch (err: any) {
      const msg = err?.message || 'Error al solicitar precio';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const listarPendientes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ solicitudes: unknown[] }>('/api/precios/pendientes', { token });
      return res.solicitudes;
    } catch (err: any) {
      const msg = err?.message || 'Error al listar pendientes';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const aprobarPrecio = useCallback(async (_solicitudId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request(`/api/precios/${_solicitudId}/aprobar`, { method: 'POST', token });
      return { message: 'Precio aprobado', estado: 'APROBADO' };
    } catch (err: any) {
      const msg = err?.message || 'Error al aprobar precio';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    loading,
    error,
    buscarExamenes,
    obtenerMatrizArticulos,
    listarCategorias,
    listarExamenesPorCategoria,
    listarPerfilesConPrecio,
    setPrecioExamen,
    setPrecioPerfil,
    listarPreciosSede,
    solicitarPrecio,
    listarPendientes,
    aprobarPrecio,
  };
}
