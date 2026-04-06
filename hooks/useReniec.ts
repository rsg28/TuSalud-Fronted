import { useCallback } from 'react';
import { api } from '@/services/api';

export type ReniecValidacionRespuesta = {
  ok: boolean;
  reniec: {
    id: string | number | null;
    nombres: string | null;
    apellido_paterno: string | null;
    apellido_materno: string | null;
    codigo_verificacion: string | null;
    nombre_completo?: string | null;
  } | null;
  error?: string;
};

export function useReniec() {
  const validarDni = useCallback(async (dni: string): Promise<ReniecValidacionRespuesta> => {
    // Se usa un proxy en el backend (evita CORS y centraliza el parse de la respuesta del endpoint externo).
    return api.request<ReniecValidacionRespuesta>('/api/reniec/validate', {
      query: { dni },
    });
  }, []);

  return { validarDni };
}

