import { useCallback } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { Empresa } from '@/hooks/useEmpresas';

const EMPRESA_ME = '/api/usuarios/me/empresa';

export function useEmpresaUsuario() {
  /** Usa el usuario del JWT; no depende del id guardado en el dispositivo. */
  const getEmpresaUsuario = useCallback(async (): Promise<Empresa | null> => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    const res = await api.request<{ empresa: Empresa | null }>(EMPRESA_ME, { token });
    return res.empresa ?? null;
  }, []);

  const deleteEmpresaUsuario = useCallback(async (): Promise<void> => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    await api.request(EMPRESA_ME, { method: 'DELETE', token });
  }, []);

  const setEmpresaUsuario = useCallback(
    async (
      body:
        | { empresa_id: number }
        | { razon_social: string; ruc?: string; direccion?: string; contacto?: string }
        | { ruc: string }
    ): Promise<Empresa> => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ empresa: Empresa }>(EMPRESA_ME, {
        method: 'POST',
        token,
        body: body as Record<string, unknown>,
      });
      return res.empresa;
    },
    []
  );

  const updateEmpresaUsuario = useCallback(
    async (body: {
      direccion?: string;
      contacto?: string;
      email?: string;
      ruc?: string;
    }): Promise<Empresa> => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      const res = await api.request<{ empresa: Empresa }>(EMPRESA_ME, {
        method: 'PATCH',
        token,
        body: body as Record<string, unknown>,
      });
      return res.empresa;
    },
    []
  );

  const getSolicitudCambioEmpresa = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    const res = await api.request<{ solicitud: Record<string, unknown> | null }>(
      '/api/usuarios/me/solicitud-cambio-empresa',
      { token }
    );
    return res.solicitud;
  }, []);

  const solicitarCambioEmpresa = useCallback(
    async (
      body:
        | { empresa_id: number }
        | { razon_social: string; ruc?: string; direccion?: string; contacto?: string }
    ) => {
      const token = await storage.getToken();
      if (!token) throw new Error('Debes iniciar sesión');
      return api.request<{ message: string; solicitud_id: number }>(
        '/api/usuarios/me/solicitud-cambio-empresa',
        { method: 'POST', token, body: body as Record<string, unknown> }
      );
    },
    []
  );

  return {
    getEmpresaUsuario,
    deleteEmpresaUsuario,
    setEmpresaUsuario,
    updateEmpresaUsuario,
    getSolicitudCambioEmpresa,
    solicitarCambioEmpresa,
  };
}
