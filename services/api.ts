/**
 * Cliente API para el backend TuSalud.
 * Por defecto: producción (https://api.tu-salud.xyz).
 * Desarrollo local: crea `.env` en TuSalud-Frontend con, por ejemplo:
 *   EXPO_PUBLIC_API_URL=http://localhost:3000
 * Tras cambiar .env, reinicia Metro (`npx expo start -c`).
 * En Android emulador, suele ser http://10.0.2.2:3000 ; en dispositivo físico, la IP LAN de tu PC.
 */
import * as FileSystem from 'expo-file-system';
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

function arrayBufferToBase64(ab: ArrayBuffer): string {
  const bytes = new Uint8Array(ab);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk) as unknown as number[]);
  }
  return btoa(binary);
}

export type PdfTextoEmbebidoResponse = {
  text: string;
  numpages: number;
  mode: 'pdf-text';
};

export const api = {
  baseUrl: BASE_URL,

  /**
   * Solo texto embebido del PDF (sin OCR). Envía JSON `{ file_base64 }` (evita fallos de multipart en móvil).
   */
  async importPdfTextoEmbebido(
    asset: {
      uri?: string;
      name?: string | null;
      file?: File | null;
      mimeType?: string | null;
    },
    token: string
  ): Promise<PdfTextoEmbebidoResponse> {
    let fileBase64: string;
    if (Platform.OS === 'web' && asset.file) {
      const ab = await asset.file.arrayBuffer();
      fileBase64 = arrayBufferToBase64(ab);
    } else if (asset.uri) {
      fileBase64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: 'base64',
      });
    } else {
      throw new Error('No se pudo leer el archivo (sin uri ni file).');
    }

    return api.request<PdfTextoEmbebidoResponse>('/api/import/pdf-texto-embebido', {
      method: 'POST',
      body: { file_base64: fileBase64 },
      token,
    });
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
