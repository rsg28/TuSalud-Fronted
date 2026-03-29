/**
 * Cliente API para el backend TuSalud.
 * Por defecto: producción (https://api.tu-salud.xyz).
 * Desarrollo local: crea `.env` en TuSalud-Frontend con, por ejemplo:
 *   EXPO_PUBLIC_API_URL=http://localhost:3000
 * Tras cambiar .env, reinicia Metro (`npx expo start -c`).
 * En Android emulador, suele ser http://10.0.2.2:3000 ; en dispositivo físico, la IP LAN de tu PC.
 */
import { Platform } from 'react-native';

import { storage } from '@/services/storage';

const ACTING_USER_HEADER = 'X-TuSalud-Acting-User-Id';

async function appendActingUserId(headers: Record<string, string>): Promise<void> {
  try {
    const user = await storage.getUser();
    if (user?.id == null) return;
    const id = typeof user.id === 'number' ? user.id : parseInt(String(user.id), 10);
    if (Number.isFinite(id) && id > 0) headers[ACTING_USER_HEADER] = String(Math.trunc(id));
  } catch {
    /* sin usuario guardado */
  }
}

function getBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  const raw = (typeof fromEnv === 'string' && fromEnv.trim() !== ''
    ? fromEnv.trim()
    : 'https://api.tu-salud.xyz');
  return raw.replace(/\/$/, '');
}

const BASE_URL = getBaseUrl();

export type DocumentoOcrImportResponse = {
  text: string;
  mode?: string;
  textoParaImportar: string;
  extracted?: {
    dni?: string | null;
    nombre_completo?: string | null;
    fecha_nacimiento?: string | null;
    montos_cotizacion?: number[];
    texto_cotizacion_fragmento?: string | null;
  };
  maxPages?: number;
};

export const api = {
  baseUrl: BASE_URL,

  /**
   * PDF o imagen (JPEG/PNG/WebP): OCR en servidor + inferencia de DNI, nombre, fecha, montos (cotización).
   * `textoParaImportar` está listo para parseEmpleadosFile / mapeo de columnas.
   */
  async importDocumentoEmpleados(
    asset: {
      uri?: string;
      name?: string | null;
      file?: File | null;
      mimeType?: string | null;
    },
    token: string
  ): Promise<DocumentoOcrImportResponse> {
    const formData = new FormData();
    const defaultName = asset.name || 'documento.pdf';
    if (Platform.OS === 'web' && asset.file) {
      formData.append('file', asset.file, defaultName);
    } else if (asset.uri) {
      formData.append(
        'file',
        {
          uri: asset.uri,
          name: defaultName,
          type: asset.mimeType || 'application/pdf',
        } as unknown as Blob
      );
    } else {
      throw new Error('No se pudo leer el archivo.');
    }

    const url = `${BASE_URL}/api/import/documento-empleados`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    await appendActingUserId(headers);
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message =
        typeof data.error === 'string'
          ? data.error
          : res.status === 401
            ? 'Credenciales inválidas o usuario inactivo'
            : `Error ${res.status}`;
      throw new Error(message);
    }
    return data as DocumentoOcrImportResponse;
  },

  /**
   * @deprecated Usar importDocumentoEmpleados; conservado por compatibilidad (solo devuelve texto listo para import).
   */
  async importEmpleadosPdf(
    asset: {
      uri?: string;
      name?: string | null;
      file?: File | null;
      mimeType?: string | null;
    },
    token: string
  ): Promise<{ text: string; mode?: string }> {
    const d = await api.importDocumentoEmpleados(asset, token);
    const text = (d.textoParaImportar || d.text || '').trim();
    return { text, mode: d.mode };
  },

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
    await appendActingUserId(headers);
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
