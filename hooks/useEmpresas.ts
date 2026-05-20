import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export interface Empresa {
  id: number;
  codigo?: string | null;
  ruc?: string | null;
  razon_social?: string;
  /** Grupos empresariales a los que pertenece la empresa (N:N). Lo expone el backend en GET. */
  grupos?: Array<{ id: number; nombre: string }>;
  tipo_persona?: string | null;
  tipo_documento?: string | null;
  dni?: string | null;
  ap_paterno?: string | null;
  ap_materno?: string | null;
  nombres_completos?: string | null;
  direccion?: string | null;
  celular?: string | null;
  contacto?: string | null;
  email?: string | null;
  actividad_empresa?: string | null;
  ubigeo?: string | null;
  ciudad?: string | null;
  condicion?: string | null;
  departamento?: string | null;
  estado?: string | null;
  nombre_responsable_pagos?: string | null;
  telefono_responsable_pagos?: string | null;
  correo_responsable_pagos?: string | null;
  direccion_oficina_pagos?: string | null;
  fecha_presentacion_facturas?: string | null;
  created_at?: string;
  updated_at?: string;
}

export function useEmpresas() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getAllEmpresas = useCallback(async (filters?: {
    search?: string;
    estado?: string;
    tipo_persona?: string;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      // Ruta explícita: evita redirects con / y que /:id interprete mal el path.
      const res = await api.request<{ empresas?: Empresa[] }>('/api/empresas/todas', {
        token,
        query: {
          search: filters?.search,
          estado: filters?.estado,
          tipo_persona: filters?.tipo_persona,
        },
      });
      const list = res?.empresas;
      return Array.isArray(list) ? list : [];
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al obtener empresas';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const getMisEmpresas = useCallback(async (): Promise<Empresa[]> => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ empresas: Empresa[] }>('/api/empresas/mias', { token });
      return res.empresas ?? [];
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al obtener empresas';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const getEmpresaById = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ empresa: Empresa }>(`/api/empresas/${id}`, { token });
      return res.empresa;
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al obtener empresa';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const createEmpresa = useCallback(async (empresa: Partial<Empresa>) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ empresa: Empresa }>('/api/empresas', {
        method: 'POST',
        body: empresa as Record<string, unknown>,
        token,
      });
      return res.empresa;
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al crear empresa';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const updateEmpresa = useCallback(async (id: number, empresa: Partial<Empresa>) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ empresa: Empresa }>(`/api/empresas/${id}`, {
        method: 'PUT',
        body: empresa as Record<string, unknown>,
        token,
      });
      return res.empresa;
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al actualizar empresa';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const deleteEmpresa = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request(`/api/empresas/${id}`, { method: 'DELETE', token });
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al eliminar empresa';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  /** Quitar una empresa de "Mis empresas" del usuario (borra la fila en usuario_empresa, no la empresa). */
  const quitarEmpresaDeMiLista = useCallback(async (empresaId: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request(`/api/empresas/mias/${empresaId}`, { method: 'DELETE', token });
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al quitar empresa';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    loading,
    error,
    getAllEmpresas,
    getMisEmpresas,
    getEmpresaById,
    createEmpresa,
    updateEmpresa,
    deleteEmpresa,
    quitarEmpresaDeMiLista,
  };
}
