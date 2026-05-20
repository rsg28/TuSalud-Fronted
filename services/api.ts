/**
 * Cliente API para el backend TuSalud.
 *
 * URL por defecto (sin EXPO_PUBLIC_API_URL): API pública HTTPS.
 * Para otro entorno, crea `.env` en TuSalud-Frontend (ver `.env.example`):
 *   EXPO_PUBLIC_API_URL=https://api.tu-salud.xyz
 *   EXPO_PUBLIC_API_URL=http://localhost:3000
 * Tras cambiar .env, reinicia Metro (`npx expo start -c`).
 * En Android emulador: http://10.0.2.2:3000 ; dispositivo físico + PC local: IP LAN de tu PC.
 * Si usas `http://` en builds Android release, puede hacer falta `usesCleartextTraffic` (expo-build-properties).
 */
/** Backend por defecto cuando no hay `EXPO_PUBLIC_API_URL` (producción web segura). */
const DEFAULT_API_BASE = 'https://api.tu-salud.xyz';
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
  let raw =
    typeof fromEnv === 'string' && fromEnv.trim() !== '' ? fromEnv.trim() : DEFAULT_API_BASE;
  // En web HTTPS, el navegador bloquea mixed-content contra http://.
  // Solo auto-upgradeamos hosts no locales; localhost/10.0.2.2 se mantienen para dev.
  const isWebHttps =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    typeof window.location?.protocol === 'string' &&
    window.location.protocol === 'https:';
  if (isWebHttps && /^http:\/\//i.test(raw)) {
    const host = raw
      .replace(/^http:\/\//i, '')
      .split('/')[0]
      .split(':')[0]
      .toLowerCase();
    const isLocalHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '10.0.2.2';
    if (!isLocalHost) {
      raw = raw.replace(/^http:\/\//i, 'https://');
    }
  }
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
  mode: 'pdf-text' | 'image-ocr';
};

/** Respuesta de scripts/extract_perfil_pdf_tables.py (PyMuPDF + Python). */
export type PdfPerfilTablaCelda = string;
export type PdfPerfilTabla = {
  id: number;
  nombre: string;
  filas: number;
  columnas: number;
  celdas: PdfPerfilTablaCelda[][];
  /**
   * Texto libre detectado por geometría justo encima de la primera fila de
   * la rejilla (p. ej. “EXAMEN MÉDICO PREOCUPACIONAL O INGRESO”, ANEXO…).
   * Lo envía el backend cuando el tipo EMO no está dentro de las celdas.
   */
  contexto_encima?: string | null;
  /**
   * Solo el bloque geométrico inmediato encima de la rejilla (sin anclas de
   * slice/página). Sirve para inferir tipo EMO sin arrastrar un “RETIRO” u
   * otro tipo de tablas anteriores del mismo PDF.
   */
  contexto_encima_tipo?: string | null;
};

export type PdfPerfilTablasResponse = {
  ok: boolean;
  numpages: number;
  tables: PdfPerfilTabla[];
};

export const api = {
  baseUrl: BASE_URL,

  /**
   * PDF: texto embebido (sin OCR). Imagen JPEG/PNG/WebP/GIF: OCR en servidor (spa+eng).
   * Envía JSON `{ file_base64 }` (evita fallos de multipart en móvil).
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

  /**
   * PDF de perfil EMO: tablas ordenadas (PyMuPDF en el servidor vía Python).
   * Requiere Python 3 + pymupdf en el backend.
   */
  async importPdfPerfilTablas(
    asset: {
      uri?: string;
      name?: string | null;
      file?: File | null;
      mimeType?: string | null;
    },
    token: string
  ): Promise<PdfPerfilTablasResponse> {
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

    return api.request<PdfPerfilTablasResponse>('/api/import/pdf-perfil-tablas', {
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
      let message =
        typeof data.error === 'string'
          ? data.error
          : Array.isArray(data.errors)
            ? data.errors.map((e: { msg?: string }) => e.msg || JSON.stringify(e)).join(', ')
            : data.message ||
              (res.status === 401 ? 'Credenciales inválidas o usuario inactivo' : `Error ${res.status}`);
      const detail =
        typeof (data as { detail?: unknown }).detail === 'string'
          ? (data as { detail: string }).detail.trim()
          : '';
      if (detail) message = `${message} (${detail})`;
      throw new Error(message);
    }
    return data as T;
  },
};
