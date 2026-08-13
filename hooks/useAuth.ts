import { useState, useEffect, useCallback } from 'react';
import { storage } from '@/services/storage';
import { useUser } from '@/contexts/UserContext';
import { useRouter } from 'expo-router';
import { api } from '@/services/api';
import { ApiError } from '@/lib/sessionGuard';

interface LoginCredentials {
  email: string;
  password: string;
}

interface RegisterData {
  nombre_usuario: string;
  email: string;
  password: string;
  nombre_completo: string;
  telefono?: string;
  /** DNI requerido para rol paciente; opcional para cliente. */
  dni?: string;
  ruc?: string;
  tipo_ruc?: 'NINGUNO' | 'RUC10' | 'RUC20';
  /** Razón social de la empresa que representará (obligatorio para cliente). */
  razon_social?: string;
  empresa_direccion?: string;
  empresa_contacto?: string;
  /** YYYY-MM-DD */
  fecha_nacimiento?: string;
  sexo?: 'HOMBRE' | 'MUJER';
  direccion?: string;
  /** Solo cliente y paciente para registro público. */
  rol?: 'cliente' | 'paciente';
}

interface AuthUserResponse {
  id: number;
  nombre_usuario: string;
  email: string;
  nombre_completo: string;
  telefono?: string | null;
  dni?: string | null;
  ruc?: string | null;
  tipo_ruc?: string | null;
  fecha_nacimiento?: string | null;
  sexo?: 'HOMBRE' | 'MUJER' | null;
  direccion?: string | null;
  empresa_id?: number | null;
  rol: 'manager' | 'vendedor' | 'cliente' | 'paciente';
}

interface LoginResponse {
  token: string;
  user: AuthUserResponse;
}

interface RegisterResponse {
  token?: string;
  user: AuthUserResponse;
  pending_approval?: boolean;
  message?: string;
}

export function useAuth() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { setUser } = useUser();
  const router = useRouter();

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const token = await storage.getToken();
      const user = await storage.getUser();
      if (token && user) {
        setUser(user);
      }
    } catch (e) {
      console.error('Error al verificar autenticación:', e);
    }
  }, [setUser]);

  const login = useCallback(async (credentials: LoginCredentials) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.request<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: {
          email: credentials.email.trim().toLowerCase(),
          password: credentials.password,
        },
      });
      const user = {
        ...data.user,
        telefono: data.user.telefono ?? undefined,
        dni: data.user.dni ?? undefined,
        ruc: data.user.ruc ?? undefined,
        tipo_ruc: data.user.tipo_ruc ?? undefined,
        fecha_nacimiento: data.user.fecha_nacimiento ?? undefined,
        sexo: data.user.sexo ?? undefined,
        direccion: data.user.direccion ?? undefined,
        empresa_id: data.user.empresa_id ?? undefined,
      };
      await storage.setToken(data.token);
      await storage.clearLogoutApiFlag();
      await storage.setUser(user);
      setUser(user);
      router.replace('/(tabs)');
      return { token: data.token, user };
    } catch (err: any) {
      const errorMessage = err?.message || 'Error de conexión. Revisa tu red o el servidor.';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, [setUser, router]);

  const register = useCallback(async (data: RegisterData) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.request<RegisterResponse>('/api/auth/register', {
        method: 'POST',
        body: {
          nombre_usuario: data.nombre_usuario,
          email: data.email.trim().toLowerCase(),
          password: data.password,
          nombre_completo: data.nombre_completo,
          telefono: data.telefono || undefined,
          dni: data.dni || undefined,
          ruc: data.ruc || undefined,
          tipo_ruc: data.tipo_ruc || 'NINGUNO',
          razon_social: data.razon_social || undefined,
          empresa_direccion: data.empresa_direccion || undefined,
          empresa_contacto: data.empresa_contacto || undefined,
          fecha_nacimiento: data.fecha_nacimiento || undefined,
          sexo: data.sexo || undefined,
          direccion: data.direccion || undefined,
          rol: data.rol || 'cliente',
        },
      });
      const user = {
        ...res.user,
        telefono: res.user.telefono ?? undefined,
        dni: res.user.dni ?? undefined,
        ruc: res.user.ruc ?? undefined,
        tipo_ruc: res.user.tipo_ruc ?? undefined,
        fecha_nacimiento: res.user.fecha_nacimiento ?? undefined,
        sexo: res.user.sexo ?? undefined,
        direccion: res.user.direccion ?? undefined,
        empresa_id: res.user.empresa_id ?? undefined,
      };
      if (res.pending_approval || !res.token) {
        return {
          pending_approval: true,
          user,
          message:
            res.message ||
            'Tu solicitud fue registrada. Un vendedor debe aprobar tu cuenta antes de que puedas iniciar sesión.',
        };
      }
      await storage.setToken(res.token);
      await storage.clearLogoutApiFlag();
      await storage.setUser(user);
      setUser(user);
      router.replace('/(tabs)');
      return { token: res.token, user };
    } catch (err: any) {
      const errorMessage = err?.message || 'Error de conexión. Revisa tu red o el servidor.';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, [setUser, router]);

  const logout = useCallback(async () => {
    try {
      const token = await storage.getToken();
      const logoutApiDisabled = (await storage.getLogoutApiAvailable()) === '0';
      if (token && !logoutApiDisabled) {
        try {
          await api.request('/api/auth/logout', { method: 'POST', token });
          await storage.setLogoutApiAvailable(true);
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            await storage.setLogoutApiAvailable(false);
          }
          /* invalidar local aunque falle la API */
        }
      }
      await storage.removeToken();
      setUser(null);
      router.replace('/login');
    } catch (err) {
      console.error('Error al cerrar sesión:', err);
    }
  }, [setUser, router]);

  const getCurrentUser = useCallback(async () => {
    try {
      const user = await storage.getUser();
      if (user) setUser(user);
      return user;
    } catch (e) {
      return null;
    }
  }, [setUser]);

  return {
    loading,
    error,
    login,
    register,
    logout,
    getCurrentUser,
    checkAuth,
  };
}
