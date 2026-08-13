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
import { ApiError, notifySessionReplaced } from '@/lib/sessionGuard';
import {
  subirMiArchivoCotizacionChunked,
  DIRECT_UPLOAD_MAX_BYTES,
  type FileUploadProgress,
  type MiArchivoUploadResult,
} from '@/lib/chunkedFileUpload';
import {
  subirBorradorCotizacionChunked,
  type BorradorUploadProgress,
  type BorradorUploadResult,
} from '@/lib/chunkedBorradorUpload';
import type { BorradorParseo } from '@/lib/borradorCotizacionParseo';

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

export type XlsxImagenOcr = {
  index: number;
  sheet: string;
  ext: string;
  chars: number;
  bytes: number;
  elapsed_ms: number;
  text: string;
  error?: string;
  skipped?: boolean;
  skipped_reason?: string;
};

export type XlsxImagenesOcrResponse = {
  imagenes: XlsxImagenOcr[];
  texto_combinado: string;
  total_imagenes: number;
  procesadas: number;
};

/** Archivador personal del usuario (típicamente vendedor) para cotizaciones que sube manualmente. */
export type MiArchivoCotizacion = {
  nombre: string;
  tamano: number;
  subido_at: string | null;
  key: string;
};
export type MisArchivosCotizacionesResponse = {
  files: MiArchivoCotizacion[];
  prefijo: string;
};

export type { FileUploadProgress, MiArchivoUploadResult };
export type { BorradorUploadProgress, BorradorUploadResult };

/** Resumen de un borrador de cotización (respuesta de listar). */
export type BorradorCotizacionResumen = {
  id: string;
  nombre_archivo: string;
  mime_type: string;
  tamano_bytes: number;
  subido_at: string;
  updated_at: string;
  /** Empresa asociada al borrador (puede ser null si aún no fue asignada). */
  empresa_id?: number | null;
  empresa_nombre?: string | null;
  empresa_ruc?: string | null;
  resumen: {
    perfiles_total: number;
    perfiles_matched: number;
    perfiles_unmatched_nombres: string[];
    examenes_total: number;
    examenes_matched: number;
    examenes_unmatched_nombres: string[];
    puede_adjuntar: boolean;
  };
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
   * PDF de perfil EMO — un solo POST (archivos pequeños o redes sin restricciones).
   */
  async importPdfPerfilTablasDirect(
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

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000);
    try {
      return await api.request<PdfPerfilTablasResponse>('/api/import/pdf-perfil-tablas', {
        method: 'POST',
        body: { file_base64: fileBase64 },
        token,
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('El servidor tardó demasiado en leer el PDF. Espere un momento e intente de nuevo.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  /**
   * OCR de las imágenes embebidas en un archivo .xlsx.
   * Se usa como fallback cuando el Excel no tiene datos tabulares (la "tabla"
   * es en realidad una captura de PDF pegada como imagen). Es lento (~2-3 s
   * por imagen distinta) y solo debe llamarse cuando el parser normal detectó
   * 0 perfiles.
   */
  async ocrXlsxImagenes(
    asset: {
      uri?: string;
      name?: string | null;
      file?: File | null;
      mimeType?: string | null;
    },
    token: string
  ): Promise<XlsxImagenesOcrResponse> {
    let fileBase64: string;
    if (Platform.OS === 'web' && asset.file) {
      const ab = await asset.file.arrayBuffer();
      fileBase64 = arrayBufferToBase64(ab);
    } else if (asset.uri) {
      fileBase64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' });
    } else {
      throw new Error('No se pudo leer el archivo (sin uri ni file).');
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90_000);
    try {
      return await api.request<XlsxImagenesOcrResponse>(
        '/api/import/pdf-perfil-tablas/xlsx-imagenes-ocr',
        {
          method: 'POST',
          body: { file_base64: fileBase64, filename: asset.name ?? undefined },
          token,
          signal: controller.signal,
        }
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('El servidor tardó demasiado leyendo las imágenes del Excel. Intente de nuevo.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  /** Lista los archivos de cotizaciones del usuario autenticado. */
  async listarMisArchivosCotizaciones(token: string): Promise<MisArchivosCotizacionesResponse> {
    return api.request<MisArchivosCotizacionesResponse>('/api/mis-archivos-cotizaciones', {
      method: 'GET',
      token,
    });
  },

  /**
   * Sube un archivo al archivador personal del usuario. NO valida contenido: se
   * guarda tal cual. Sobrescribe si ya existe un archivo con el mismo nombre.
   *
   * Estrategia:
   *   - Archivos pequeños (≤ `DIRECT_UPLOAD_MAX_BYTES`, ~400 KB): un solo POST
   *     JSON con `file_base64`. Rápido y compatible con el endpoint clásico.
   *   - Archivos grandes: subida por chunks (init/chunk/complete) con
   *     reintentos y timeouts pensados para redes con Fortinet u otros
   *     firewalls que cortan POSTs grandes.
   *
   * Si se provee `onProgress`, se emiten eventos de progreso (útil para
   * mostrar barra al usuario).
   */
  async subirMiArchivoCotizacion(
    asset: {
      uri?: string;
      name?: string | null;
      file?: File | null;
      mimeType?: string | null;
    },
    token: string,
    onProgress?: (p: FileUploadProgress) => void
  ): Promise<MiArchivoUploadResult> {
    const nombre = String(asset.name ?? 'archivo').trim() || 'archivo';
    const mimeType = asset.mimeType || 'application/octet-stream';

    let buffer: ArrayBuffer;
    onProgress?.({ phase: 'reading', message: 'Leyendo archivo…' });
    if (Platform.OS === 'web' && asset.file) {
      buffer = await asset.file.arrayBuffer();
    } else if (asset.uri) {
      const b64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' });
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      buffer = bytes.buffer;
    } else {
      throw new Error('No se pudo leer el archivo (sin uri ni file).');
    }

    if (buffer.byteLength > DIRECT_UPLOAD_MAX_BYTES) {
      return subirMiArchivoCotizacionChunked(asset, token, onProgress);
    }

    onProgress?.({ phase: 'uploading', fraction: 0.5, message: 'Enviando archivo…' });
    const fileBase64 = arrayBufferToBase64(buffer);
    const out = await api.request<MiArchivoUploadResult>('/api/mis-archivos-cotizaciones', {
      method: 'POST',
      body: {
        nombre,
        file_base64: fileBase64,
        mime_type: mimeType,
      },
      token,
    });
    onProgress?.({ phase: 'done', fraction: 1, message: 'Listo' });
    return out;
  },

  /** Obtiene una URL firmada (pre-signed) para descargar el archivo del usuario. */
  async urlDescargaMiArchivoCotizacion(
    nombre: string,
    token: string
  ): Promise<{ url: string; expira_en: number }> {
    return api.request('/api/mis-archivos-cotizaciones/descargar', {
      method: 'POST',
      body: { nombre },
      token,
    });
  },

  /** Elimina un archivo del archivador personal del usuario. */
  async eliminarMiArchivoCotizacion(
    nombre: string,
    token: string
  ): Promise<{ ok: boolean; nombre: string }> {
    return api.request('/api/mis-archivos-cotizaciones', {
      method: 'DELETE',
      query: { nombre },
      token,
    });
  },

  /* ------------------------------------------------------------------------ */
  /* Borradores de cotización (pre-cotización sin pedido)                      */
  /* ------------------------------------------------------------------------ */

  /** Lista los borradores de cotización del usuario autenticado. */
  async listarBorradoresCotizacion(
    token: string
  ): Promise<{ borradores: BorradorCotizacionResumen[] }> {
    return api.request<{ borradores: BorradorCotizacionResumen[] }>(
      '/api/borradores-cotizacion',
      { method: 'GET', token }
    );
  },

  /** Detalle de un borrador (parseo completo con items). */
  async obtenerBorradorCotizacion(
    brdId: string,
    token: string
  ): Promise<{ borrador: BorradorParseo }> {
    return api.request<{ borrador: BorradorParseo }>(
      `/api/borradores-cotizacion/${encodeURIComponent(brdId)}`,
      { method: 'GET', token }
    );
  },

  /**
   * Sube un nuevo borrador: archivo (por chunks) + JSON de parseo opcional.
   * Si `parseo` viene, se guarda inmediatamente con el original.
   */
  async subirBorradorCotizacion(
    asset: {
      uri?: string;
      name?: string | null;
      file?: File | null;
      mimeType?: string | null;
    },
    parseo: BorradorParseo | null,
    token: string,
    onProgress?: (p: BorradorUploadProgress) => void
  ): Promise<BorradorUploadResult> {
    return subirBorradorCotizacionChunked(asset, parseo, token, onProgress);
  },

  /**
   * Crea una propuesta/plantilla armada a mano (sin archivo), misma carpeta
   * que los borradores subidos. Luego se puede adjuntar a un pedido.
   */
  async crearBorradorCotizacionManual(
    body: {
      nombre?: string;
      parseo: BorradorParseo;
      empresa_id?: number | null;
      empresa_nombre?: string | null;
      empresa_ruc?: string | null;
    },
    token: string
  ): Promise<{ ok: boolean; brd_id: string; parseo: BorradorParseo }> {
    return api.request('/api/borradores-cotizacion/manual', {
      method: 'POST',
      token,
      body,
    });
  },

  /** Sobreescribe el JSON de parseo de un borrador (para re-resolver contra BD). */
  async actualizarParseoBorrador(
    brdId: string,
    parseo: BorradorParseo,
    token: string
  ): Promise<{ ok: boolean; parseo: BorradorParseo }> {
    return api.request(
      `/api/borradores-cotizacion/${encodeURIComponent(brdId)}/parseo`,
      { method: 'PATCH', body: { parseo }, token }
    );
  },

  /**
   * Asigna (o desasigna) la empresa de un borrador sin necesidad de
   * reenviar todo el parseo. `empresa_id: null` desvincula.
   */
  async asignarEmpresaBorrador(
    brdId: string,
    empresa: {
      empresa_id: number | null;
      empresa_nombre?: string | null;
      empresa_ruc?: string | null;
    },
    token: string
  ): Promise<{
    ok: boolean;
    empresa_id: number | null;
    empresa_nombre: string | null;
    empresa_ruc?: string | null;
  }> {
    return api.request(
      `/api/borradores-cotizacion/${encodeURIComponent(brdId)}/empresa`,
      { method: 'PATCH', body: empresa, token }
    );
  },

  /** URL firmada para descargar el archivo original del borrador. */
  async urlDescargaBorrador(
    brdId: string,
    token: string
  ): Promise<{ url: string; expira_en: number }> {
    return api.request(
      `/api/borradores-cotizacion/${encodeURIComponent(brdId)}/descargar`,
      { method: 'POST', token }
    );
  },

  /** Borra un borrador (original + parseo) de S3. */
  async eliminarBorradorCotizacion(
    brdId: string,
    token: string
  ): Promise<{ ok: boolean; id: string }> {
    return api.request(
      `/api/borradores-cotizacion/${encodeURIComponent(brdId)}`,
      { method: 'DELETE', token }
    );
  },

  /**
   * Crea la cotización real en BD adjuntando el borrador al pedido indicado.
   * Falla si el borrador tiene items sin matchear.
   */
  async adjuntarBorradorAPedido(
    brdId: string,
    pedidoId: number,
    token: string
  ): Promise<{
    ok: boolean;
    cotizacion_id: number;
    numero_cotizacion: string;
    pedido_id: number;
    total: number;
    items_count: number;
  }> {
    return api.request(
      `/api/borradores-cotizacion/${encodeURIComponent(brdId)}/adjuntar`,
      { method: 'POST', body: { pedido_id: pedidoId }, token }
    );
  },

  /** Busca exámenes activos por letra (sin sede) para vincular en propuestas. */
  async buscarExamenesBorradorCatalogo(
    q: string,
    token: string
  ): Promise<{ examenes: Array<{ examen_id: number; nombre_examen: string }> }> {
    return api.request('/api/borradores-cotizacion/buscar-examenes', {
      method: 'GET',
      token,
      query: { q },
    });
  },

  /** Busca perfiles EMO por letra (y opcionalmente por tipo EMO / empresa) para vincular en propuestas. */
  async buscarPerfilesBorradorCatalogo(
    q: string,
    token: string,
    opts?: { tipo_emo?: string | null; empresa_id?: number | null }
  ): Promise<{
    perfiles: Array<{
      perfil_id: number;
      nombre: string;
      tipos_emo?: string[];
      visibilidad?: 'PUBLICO' | 'PRIVADO';
      tiene_tipo_filtro?: boolean;
    }>;
  }> {
    return api.request('/api/borradores-cotizacion/buscar-perfiles', {
      method: 'GET',
      token,
      query: {
        q,
        ...(opts?.tipo_emo ? { tipo_emo: opts.tipo_emo } : {}),
        ...(opts?.empresa_id ? { empresa_id: opts.empresa_id } : {}),
      },
    });
  },

  async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: object;
      token?: string | null;
      query?: Record<string, string | number | undefined>;
      signal?: AbortSignal;
    } = {}
  ): Promise<T> {
    const { method = 'GET', body, token, query, signal } = options;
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
      ...(signal != null && { signal }),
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
          : typeof (data as { details?: unknown }).details === 'string'
            ? (data as { details: string }).details.trim()
            : '';
      if (detail) message = `${message} (${detail})`;
      const code = typeof (data as { code?: unknown }).code === 'string'
        ? (data as { code: string }).code
        : undefined;
      const err = new ApiError(message, { code, status: res.status });
      if (code === 'SESSION_REPLACED' && token && !path.includes('/api/auth/login')) {
        notifySessionReplaced(message);
      }
      throw err;
    }
    return data as T;
  },
};
