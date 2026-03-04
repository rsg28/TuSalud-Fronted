import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export interface Paciente {
  id: number;
  pedido_id?: number;
  numero_pedido?: string;
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  examenes_asignados?: number[];
  examenes_completados?: Array<{ examen_id: number; fecha_completado?: string }>;
  created_at?: string;
}

export function usePacientes() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getAllPacientes = useCallback(async (filters?: { pedido_id?: number; search?: string }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ pacientes: Paciente[] }>('/api/pacientes', {
        token,
        query: {
          pedido_id: filters?.pedido_id,
          search: filters?.search,
        },
      });
      return res.pacientes;
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al obtener pacientes';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const getPacienteById = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ paciente: Paciente }>(`/api/pacientes/${id}`, { token });
      return res.paciente;
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al obtener paciente';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const createPaciente = useCallback(async (data: {
    pedido_id: number;
    dni: string;
    nombre_completo: string;
    cargo?: string;
    area?: string;
    examenes?: number[];
  }) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ paciente: Paciente }>('/api/pacientes', {
        method: 'POST',
        body: data,
        token,
      });
      return res.paciente;
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al crear paciente';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const updatePaciente = useCallback(async (id: number, data: Partial<{
    dni: string;
    nombre_completo: string;
    cargo: string;
    area: string;
    examenes: number[];
  }>) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ paciente: Paciente }>(`/api/pacientes/${id}`, {
        method: 'PUT',
        body: data,
        token,
      });
      return res.paciente;
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al actualizar paciente';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const deletePaciente = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      await api.request(`/api/pacientes/${id}`, { method: 'DELETE', token });
    } catch (err: any) {
      const errorMessage = err?.message || 'Error al eliminar paciente';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    loading,
    error,
    getAllPacientes,
    getPacienteById,
    createPaciente,
    updatePaciente,
    deletePaciente,
  };
}
