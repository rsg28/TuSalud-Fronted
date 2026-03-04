/**
 * Cliente API para el backend TuSalud.
 * Base URL: EC2 o EXPO_PUBLIC_API_URL si está definida.
 */
const BASE_URL =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://54.235.48.67:3000';

export const api = {
  baseUrl: BASE_URL,

  async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: object;
      token?: string | null;
      query?: Record<string, string | number | undefined>;
    } = {}
  ): Promise<T> {
    const { method = 'GET', body, token, query } = options;
    let url = `${BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
    if (query && Object.keys(query).length > 0) {
      const params = new URLSearchParams();
      Object.entries(query).forEach(([k, v]) => {
        if (v !== undefined && v !== '') params.set(k, String(v));
      });
      const qs = params.toString();
      if (qs) url += (url.includes('?') ? '&' : '?') + qs;
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(url, {
      method,
      headers,
      ...(body != null && { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message =
        typeof data.error === 'string'
          ? data.error
          : Array.isArray(data.errors)
            ? data.errors.map((e: { msg?: string }) => e.msg || JSON.stringify(e)).join(', ')
            : data.message ||
              (res.status === 401 ? 'Credenciales inválidas o usuario inactivo' : `Error ${res.status}`);
      throw new Error(message);
    }
    return data as T;
  },
};
