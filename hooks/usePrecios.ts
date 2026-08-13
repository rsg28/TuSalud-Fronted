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
  precio_hasta_15?: number | null;
  precio_desde_16?: number | null;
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
  precio_hasta_15?: number | null;
  precio_desde_16?: number | null;
}

export type TipoEmo = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

export interface PrecioPerfilTipo {
  tipo_emo: TipoEmo;
  precio: number | null;
  origen: 'SEDE' | 'GLOBAL' | null;
}

export type ExamenEnPerfilPrecio = {
  examen_id: number;
  nombre_examen: string;
  precio_hasta_15?: number | null;
  precio_desde_16?: number | null;
};

export type ExamenesPerfilPorTipo = Partial<Record<TipoEmo, ExamenEnPerfilPrecio[]>>;

export interface PerfilConPrecio {
  perfil_id: number;
  nombre: string;
  tipo: 'PERFIL' | 'ADICIONAL';
  descripcion?: string | null;
  visibilidad: 'GLOBAL' | 'PRIVADO';
  created_at?: string | null;
  total_examenes: number;
  precios: PrecioPerfilTipo[];
  empresas: Array<{ empresa_id: number; nombre: string }>;
  grupos: Array<{ grupo_id: number; nombre: string }>;
  /** Suma de exámenes cuando todos tienen tarifa en la sede. */
  precio_perfil_completo?: boolean;
  precio_suma_hasta_15?: number | null;
  precio_suma_desde_16?: number | null;
  examenes_sin_precio?: number;
}

export interface ExamenConPrecio {
  examen_id: number;
  nombre_examen: string;
  /** 1 si el nombre en BD venía vacío; el API manda "Examen #id". */
  sin_nombre?: number | boolean;
  /** 1 si no hay tarifa vigente en la sede. */
  sin_precio?: number | boolean;
  examen_principal?: string;
  codigo?: string;
  precio: number | null;
  precio_hasta_15?: number | null;
  precio_desde_16?: number | null;
  precio_sede_id?: number | null;
  precio_general_id?: number | null;
}

export function usePrecios() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buscarExamenes = useCallback(async (sedeId: number, query: string, numPacientes?: number): Promise<ExamenBusqueda[]> => {
    const q = (query || '').trim();
    if (q.length < 2) return [];
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const queryParams: Record<string, string | number> = { sede_id: sedeId, q };
      if (numPacientes != null && numPacientes > 0) queryParams.num_pacientes = numPacientes;
      const res = await api.request<{ examenes: ExamenBusqueda[] }>(
        '/api/precios/buscar',
        { token, query: queryParams }
      );
      return (res.examenes ?? []).map((e) => ({
        ...e,
        precio: Number(e.precio) || 0,
        precio_hasta_15: e.precio_hasta_15 != null ? Number(e.precio_hasta_15) : null,
        precio_desde_16: e.precio_desde_16 != null ? Number(e.precio_desde_16) : null,
      }));
    } catch (err: any) {
      const msg = err?.message || 'Error al buscar exámenes';
      setError(msg);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const obtenerMatrizArticulos = useCallback(async (sedeId: number, empresaId?: number, numPacientes?: number): Promise<MatrizResponse> => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const query: Record<string, string | number> = { sede_id: sedeId };
      if (empresaId != null) query.empresa_id = empresaId;
      if (numPacientes != null && numPacientes > 0) query.num_pacientes = numPacientes;
      const res = await api.request<MatrizResponse>('/api/precios/matriz', {
        token,
        query,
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
    async (sedeId: number, categoria: string, numPacientes?: number): Promise<ExamenConPrecio[]> => {
      setLoading(true);
      setError(null);
      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Debes iniciar sesión');
        const query: Record<string, string | number> = { sede_id: sedeId };
        if (numPacientes != null && numPacientes > 0) query.num_pacientes = numPacientes;
        const res = await api.request<{ examenes: ExamenConPrecio[] }>(
          `/api/precios/categorias/${encodeURIComponent(categoria)}/examenes`,
          { token, query }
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

  const obtenerExamenesPerfil = useCallback(
    async (perfilId: number, sedeId: number): Promise<ExamenesPerfilPorTipo> => {
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ examenes_por_tipo: ExamenesPerfilPorTipo }>(
        `/api/precios/perfiles/${perfilId}/examenes`,
        { token, query: { sede_id: sedeId } }
      );
      return res.examenes_por_tipo ?? {};
    } catch (err: any) {
      const msg = err?.message || 'Error al cargar exámenes del perfil';
      setError(msg);
      return {};
    }
  },
  []
  );

  const setPrecioExamen = useCallback(
    async (
      examenId: number,
      precio: number,
      sedeId?: number,
      opts?: { precio_hasta_15?: number | null; precio_desde_16?: number | null }
    ) => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const body: Record<string, number | null | undefined> = { precio, sede_id: sedeId };
      if (opts?.precio_hasta_15 != null) body.precio_hasta_15 = opts.precio_hasta_15;
      if (opts?.precio_desde_16 != null) body.precio_desde_16 = opts.precio_desde_16;
      return await api.request<{ message: string }>(
        `/api/precios/examen/${examenId}`,
        { method: 'PUT', token, body }
      );
    },
    []
  );

  const actualizarExamenCatalogo = useCallback(
    async (
      examenId: number,
      data: { nombre: string; codigo?: string | null }
    ) => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      return await api.request<{ message: string; examen_id: number; nombre: string }>(
        `/api/precios/examen/${examenId}`,
        { method: 'PATCH', token, body: data }
      );
    },
    []
  );

  const crearExamenCatalogo = useCallback(
    async (data: {
      nombre: string;
      categoria: string;
      codigo?: string | null;
      sede_id?: number;
      precio_hasta_15?: number;
      precio_desde_16?: number;
    }) => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      return await api.request<{
        message: string;
        examen_id: number;
        nombre: string;
        categoria: string;
      }>('/api/precios/examenes', { method: 'POST', token, body: data });
    },
    []
  );

  const eliminarExamenCatalogo = useCallback(async (examenId: number) => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return await api.request<{
      message: string;
      examen_id: number;
      nombre: string;
      perfiles_afectados?: { perfil_id: number; perfil_nombre: string }[];
      mapeos_eliminados?: number;
    }>(`/api/precios/examen/${examenId}`, { method: 'DELETE', token });
  }, []);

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
    obtenerExamenesPerfil,
    setPrecioExamen,
    actualizarExamenCatalogo,
    crearExamenCatalogo,
    eliminarExamenCatalogo,
    setPrecioPerfil,
    listarPreciosSede,
    solicitarPrecio,
    listarPendientes,
    aprobarPrecio,
  };
}
