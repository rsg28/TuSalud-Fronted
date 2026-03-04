import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export interface Sede {
  id: number;
  nombre: string;
  activa: boolean;
}

export function useSedes() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listarSedes = useCallback(async (): Promise<Sede[]> => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ sedes: Array<{ id: number; nombre: string; activa: number }> }>('/api/sedes', { token });
      return res.sedes.map((s) => ({ ...s, activa: Boolean(s.activa) }));
    } catch (err: any) {
      const msg = err?.message || 'Error al listar sedes';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  return { loading, error, listarSedes };
}
