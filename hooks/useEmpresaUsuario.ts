import { useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { Empresa } from '@/hooks/useEmpresas';

export function useEmpresaUsuario() {
  const getEmpresaUsuario = useCallback(async (userId: number): Promise<Empresa | null> => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    const res = await api.request<{ empresa: Empresa | null }>(`/api/usuarios/${userId}/empresa`, { token });
    return res.empresa ?? null;
  }, []);

  const deleteEmpresaUsuario = useCallback(async (userId: number): Promise<void> => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    await api.request(`/api/usuarios/${userId}/empresa`, { method: 'DELETE', token });
  }, []);

  const setEmpresaUsuario = useCallback(
    async (
      userId: number,
      body: { empresa_id: number } | { razon_social: string; ruc?: string; direccion?: string; contacto?: string }
    ): Promise<Empresa> => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ empresa: Empresa }>(`/api/usuarios/${userId}/empresa`, {
        method: 'POST',
        token,
        body: body as Record<string, unknown>,
      });
      return res.empresa;
    },
    []
  );

  return { getEmpresaUsuario, deleteEmpresaUsuario, setEmpresaUsuario };
}
