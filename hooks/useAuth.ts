import { useState, useEffect, useCallback } from 'react';
import { storage } from '@/services/storage';
import { useUser } from '@/contexts/UserContext';
import { useRouter } from 'expo-router';
import { api } from '@/services/api';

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
  ruc?: string;
  tipo_ruc?: 'NINGUNO' | 'RUC10' | 'RUC20';
}

interface AuthUserResponse {
  id: number;
  nombre_usuario: string;
  email: string;
  nombre_completo: string;
  telefono?: string | null;
  ruc?: string | null;
  tipo_ruc?: string | null;
  rol: 'manager' | 'vendedor' | 'cliente';
}

interface LoginResponse {
  token: string;
  user: AuthUserResponse;
}

interface RegisterResponse {
  token: string;
  user: AuthUserResponse;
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
        ruc: data.user.ruc ?? undefined,
        tipo_ruc: data.user.tipo_ruc ?? undefined,
      };
      await storage.setToken(data.token);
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
          ruc: data.ruc || undefined,
          tipo_ruc: data.tipo_ruc || 'NINGUNO',
        },
      });
      const user = {
        ...res.user,
        telefono: res.user.telefono ?? undefined,
        ruc: res.user.ruc ?? undefined,
        tipo_ruc: res.user.tipo_ruc ?? undefined,
      };
      await storage.setToken(res.token);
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
