/**
 * Subida de archivos en lotes pequeños + espera async (polling).
 *
 * Pensado para redes corporativas con Fortinet u otros firewalls que
 * inspeccionan SSL y suelen bloquear o truncar un único POST JSON enorme.
 *
 * Estrategia:
 *   1. Leer el archivo en memoria (ArrayBuffer).
 *   2. Si es pequeño → un solo POST directo (endpoint clásico).
 *   3. Si es grande → init + N chunks de ~200 KB + complete + poll async.
 *   4. Cada request (init, chunk, complete, poll) tiene:
 *        - timeout individual (AbortController)
 *        - reintentos con backoff exponencial ante errores de red / firewall
 *        - logs con `sessionId` para trazabilidad (F12 → consola).
 *   5. Los errores se clasifican (`network`, `firewall`, `timeout`, …) para
 *      mostrar mensajes útiles al usuario.
 */

import * as FileSystem from 'expo-file-system';
import { Platform } from 'react-native';
import { api } from '@/services/api';
import type { PdfPerfilTablasResponse } from '@/services/api';
import {
  createUploadLogger,
  classifyError,
  type UploadLogger,
  type ErrorKind,
} from '@/lib/uploadLogger';
import { WARN_CHUNKED_START, warnRetrying } from '@/lib/uploadSafety';

/** Tamaño de cada lote en bytes (antes de base64). ~200 KB → ~270 KB por request. */
const CHUNK_BYTES = 200 * 1024;

/** Pausa entre lotes para que el firewall termine de inspeccionar. */
const CHUNK_DELAY_MS = 450;

/** Cada cuánto consultar el job en el servidor. */
const POLL_INTERVAL_MS = 1200;

/** Tiempo máximo de espera al procesamiento async. */
const POLL_TIMEOUT_MS = 180_000;

/** Archivos menores a esto usan el endpoint clásico (un solo POST). */
const DIRECT_UPLOAD_MAX_BYTES = 400 * 1024;

/** Reintentos máximos por chunk (además del intento inicial). */
const CHUNK_MAX_RETRIES = 4;

/** Timeout individual por chunk (ms). Fortinet suele cortar > 30 s. */
const CHUNK_TIMEOUT_MS = 25_000;

/** Timeout para init / complete. */
const CONTROL_TIMEOUT_MS = 20_000;

/** Timeout para cada consulta de estado del job. */
const POLL_REQUEST_TIMEOUT_MS = 15_000;

/** Delay inicial de backoff (ms). Se duplica en cada reintento. */
const BACKOFF_BASE_MS = 700;

export type ChunkedUploadProgress = {
  phase: 'reading' | 'uploading' | 'processing' | 'done';
  /** 0–1 durante upload */
  fraction?: number;
  chunkIndex?: number;
  totalChunks?: number;
  message?: string;
  /**
   * Aviso visible al usuario (firewall / reintento / archivo grande).
   * Mientras haya `warning`, la UI debe resaltarlo: aún no se guardó nada.
   */
  warning?: string | null;
  /** true mientras se espera un reintento tras un fallo de red/firewall. */
  retrying?: boolean;
};

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function arrayBufferToBase64(ab: ArrayBuffer): string {
  const bytes = new Uint8Array(ab);
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step) as unknown as number[]);
  }
  return btoa(binary);
}

function base64ChunkFromBuffer(buffer: ArrayBuffer, start: number, end: number): string {
  return arrayBufferToBase64(buffer.slice(start, end));
}

async function readFileAsArrayBuffer(asset: {
  uri?: string;
  file?: File | null;
}): Promise<ArrayBuffer> {
  if (Platform.OS === 'web' && asset.file) {
    return asset.file.arrayBuffer();
  }
  if (asset.uri) {
    const b64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' });
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }
  throw new Error('No se pudo leer el archivo (sin uri ni file).');
}

/**
 * Errores donde NO reintentamos: son fallos determinísticos del cliente.
 * (4xx que no son 408/429 → problema de datos, reintentar solo empeora).
 */
function isRetryable(err: unknown): boolean {
  const { kind } = classifyError(err);
  if (kind === 'client') {
    // Excepciones dentro de `client`: 408 (timeout) y 429 (rate-limit) sí reintentan.
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    return /error 408|error 429|timeout|too many requests|rate/.test(msg);
  }
  // network, firewall, timeout, server, unknown → sí reintentamos
  return true;
}

/**
 * Ejecuta `fn` con timeout individual y reintentos con backoff exponencial.
 * Loguea cada intento y fallo. Reintenta solo errores transitorios.
 * Si hay `onRetry`, avisa a la UI (sin guardar nada a medias).
 */
async function callWithRetry<T>(
  log: UploadLogger,
  label: string,
  fn: (signal: AbortSignal) => Promise<T>,
  opts: {
    timeoutMs: number;
    maxRetries: number;
    onRetry?: (info: { attempt: number; maxRetries: number; kind: ErrorKind }) => void;
  }
): Promise<T> {
  const { timeoutMs, maxRetries, onRetry } = opts;
  let attempt = 0;
  // Total de intentos = 1 + maxRetries
  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const t0 = Date.now();
    try {
      const out = await fn(controller.signal);
      clearTimeout(timer);
      if (attempt > 0) {
        log.info(`${label}:recovered`, { attempt, ms: Date.now() - t0 });
      }
      return out;
    } catch (err) {
      clearTimeout(timer);
      const cls = classifyError(err);
      const retryable = isRetryable(err);
      const canRetry = retryable && attempt < maxRetries;
      log.warn(`${label}:attempt-fail`, {
        attempt,
        ms: Date.now() - t0,
        kind: cls.kind,
        message: cls.message,
        willRetry: canRetry,
      });
      if (!canRetry) {
        throw err;
      }
      onRetry?.({ attempt, maxRetries, kind: cls.kind });
      // Backoff exponencial con jitter para no golpear todos a la vez.
      const backoff = BACKOFF_BASE_MS * Math.pow(2, attempt);
      const jitter = Math.floor(Math.random() * 250);
      await sleep(backoff + jitter);
      attempt++;
    }
  }
}

type JobStatusResponse = {
  jobId: string;
  status: 'queued' | 'processing' | 'done' | 'error';
  result?: PdfPerfilTablasResponse;
  error?: string | null;
};

/**
 * Error específico de subida por chunks. Trae `kind` para que la UI decida
 * el mensaje sin volver a clasificar.
 */
export class ChunkedUploadError extends Error {
  readonly kind: ErrorKind;
  readonly stage:
    | 'read'
    | 'direct'
    | 'init'
    | 'chunk'
    | 'complete'
    | 'poll'
    | 'processing';
  readonly chunkIndex?: number;
  constructor(
    stage: ChunkedUploadError['stage'],
    kind: ErrorKind,
    message: string,
    chunkIndex?: number
  ) {
    super(message);
    this.name = 'ChunkedUploadError';
    this.stage = stage;
    this.kind = kind;
    this.chunkIndex = chunkIndex;
  }
}

function wrapError(
  stage: ChunkedUploadError['stage'],
  err: unknown,
  chunkIndex?: number
): ChunkedUploadError {
  if (err instanceof ChunkedUploadError) return err;
  const { kind, message } = classifyError(err);
  return new ChunkedUploadError(stage, kind, message, chunkIndex);
}

/**
 * Sube un PDF en lotes, dispara procesamiento async y hace polling hasta obtener tablas.
 */
export async function importPdfPerfilTablasChunked(
  asset: {
    uri?: string;
    name?: string | null;
    file?: File | null;
    mimeType?: string | null;
  },
  token: string,
  onProgress?: (p: ChunkedUploadProgress) => void
): Promise<PdfPerfilTablasResponse> {
  const fileName = asset.name ?? 'documento.pdf';
  const log = createUploadLogger({ scope: 'pdf-perfil', fileName });

  onProgress?.({ phase: 'reading', message: 'Leyendo archivo…' });

  let buffer: ArrayBuffer;
  try {
    buffer = await log.step('read-file', () => readFileAsArrayBuffer(asset), {
      platform: Platform.OS,
      hasFile: !!asset.file,
      hasUri: !!asset.uri,
    });
  } catch (err) {
    log.fail(err, { stage: 'read' });
    throw wrapError('read', err);
  }

  log.info('file-loaded', { bytes: buffer.byteLength });

  if (buffer.byteLength <= DIRECT_UPLOAD_MAX_BYTES) {
    onProgress?.({ phase: 'uploading', fraction: 0.5, message: 'Enviando archivo…' });
    try {
      const res = await log.step(
        'direct-upload',
        () => api.importPdfPerfilTablasDirect(asset, token),
        { bytes: buffer.byteLength }
      );
      onProgress?.({ phase: 'done', fraction: 1 });
      log.done({ mode: 'direct', bytes: buffer.byteLength });
      return res;
    } catch (err) {
      log.fail(err, { stage: 'direct' });
      throw wrapError('direct', err);
    }
  }

  const totalChunks = Math.ceil(buffer.byteLength / CHUNK_BYTES);
  let lastFraction = 0;
  let lastChunkIndex = 0;

  const emitProgress = (partial: Partial<ChunkedUploadProgress> & { phase: ChunkedUploadProgress['phase'] }) => {
    onProgress?.({
      fraction: lastFraction,
      chunkIndex: lastChunkIndex,
      totalChunks,
      warning: null,
      retrying: false,
      ...partial,
    });
  };

  emitProgress({
    phase: 'uploading',
    fraction: 0,
    chunkIndex: 0,
    message: `Preparando ${totalChunks} lotes…`,
    warning: WARN_CHUNKED_START,
  });

  const notifyRetry = (info: { attempt: number; maxRetries: number; kind: ErrorKind }) => {
    emitProgress({
      phase: 'uploading',
      message: `Reintentando envío (intento ${info.attempt + 1} de ${info.maxRetries + 1})…`,
      warning: warnRetrying(info.kind, info.attempt, info.maxRetries),
      retrying: true,
    });
  };

  // -------------------------- INIT --------------------------
  let uploadId: string;
  try {
    const initRes = await callWithRetry(
      log,
      'init',
      (signal) =>
        api.request<{ upload_id?: string; uploadId?: string }>(
          '/api/import/pdf-perfil-tablas/upload/init',
          {
            method: 'POST',
            body: { file_name: fileName, total_chunks: totalChunks },
            token,
            signal,
          }
        ),
      { timeoutMs: CONTROL_TIMEOUT_MS, maxRetries: 3, onRetry: notifyRetry }
    );
    uploadId = initRes.upload_id ?? initRes.uploadId ?? '';
    if (!uploadId) throw new Error('El servidor no devolvió upload_id');
    log.info('init:ok', { uploadId, totalChunks });
  } catch (err) {
    log.fail(err, { stage: 'init' });
    throw wrapError('init', err);
  }

  // -------------------------- CHUNKS --------------------------
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_BYTES;
    const end = Math.min(start + CHUNK_BYTES, buffer.byteLength);
    const rawBytes = end - start;
    const chunkBase64 = base64ChunkFromBuffer(buffer, start, end);
    const b64Bytes = chunkBase64.length;

    try {
      await callWithRetry(
        log,
        `chunk#${i}`,
        (signal) =>
          api.request('/api/import/pdf-perfil-tablas/upload/chunk', {
            method: 'POST',
            body: {
              upload_id: uploadId,
              index: i,
              total: totalChunks,
              chunk_base64: chunkBase64,
            },
            token,
            signal,
          }),
        { timeoutMs: CHUNK_TIMEOUT_MS, maxRetries: CHUNK_MAX_RETRIES, onRetry: notifyRetry }
      );
    } catch (err) {
      log.fail(err, { stage: 'chunk', chunkIndex: i, rawBytes, b64Bytes });
      throw wrapError('chunk', err, i);
    }

    lastFraction = (i + 1) / totalChunks;
    lastChunkIndex = i + 1;
    emitProgress({
      phase: 'uploading',
      fraction: lastFraction,
      chunkIndex: lastChunkIndex,
      message: `Enviando lote ${i + 1} de ${totalChunks}…`,
      // Tras recuperar, quitamos el aviso de reintento pero mantenemos el tip preventivo
      // solo al inicio; durante el progreso normal no hace falta repetir el banner largo.
      warning: null,
      retrying: false,
    });

    if (i < totalChunks - 1) {
      await sleep(CHUNK_DELAY_MS);
    }
  }
  log.info('chunks:all-uploaded', { totalChunks });

  // -------------------------- COMPLETE --------------------------
  let jobId: string;
  try {
    const completeRes = await callWithRetry(
      log,
      'complete',
      (signal) =>
        api.request<{ job_id?: string; jobId?: string }>(
          '/api/import/pdf-perfil-tablas/upload/complete',
          {
            method: 'POST',
            body: { upload_id: uploadId },
            token,
            signal,
          }
        ),
      { timeoutMs: CONTROL_TIMEOUT_MS, maxRetries: 3, onRetry: notifyRetry }
    );
    jobId = completeRes.job_id ?? completeRes.jobId ?? '';
    if (!jobId) throw new Error('El servidor no devolvió job_id');
    log.info('complete:ok', { jobId });
  } catch (err) {
    log.fail(err, { stage: 'complete' });
    throw wrapError('complete', err);
  }

  emitProgress({
    phase: 'processing',
    message: 'Esperando análisis del PDF en el servidor…',
    warning: null,
    retrying: false,
  });

  // -------------------------- POLL --------------------------
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let pollAttempts = 0;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    pollAttempts++;

    let status: JobStatusResponse;
    try {
      // Reintentos suaves también en el polling: si un GET falla por Fortinet
      // el siguiente intento del bucle lo vuelve a intentar naturalmente,
      // así que aquí solo damos 2 reintentos rápidos por request.
      status = await callWithRetry(
        log,
        `poll#${pollAttempts}`,
        (signal) =>
          api.request<JobStatusResponse>(
            `/api/import/pdf-perfil-tablas/upload/status/${jobId}`,
            { method: 'GET', token, signal }
          ),
        {
          timeoutMs: POLL_REQUEST_TIMEOUT_MS,
          maxRetries: 2,
          onRetry: (info) => {
            emitProgress({
              phase: 'processing',
              message: 'Reintentando consulta al servidor…',
              warning: warnRetrying(info.kind, info.attempt, info.maxRetries),
              retrying: true,
            });
          },
        }
      );
    } catch (err) {
      // El polling puede fallar transitoriamente sin abortar la subida:
      // seguimos intentando hasta el deadline.
      const cls = classifyError(err);
      log.warn('poll:soft-fail', { attempt: pollAttempts, kind: cls.kind, message: cls.message });
      emitProgress({
        phase: 'processing',
        message: 'Problema de red al consultar el estado. Seguimos intentando…',
        warning: warnRetrying(cls.kind, 0, 1),
        retrying: true,
      });
      continue;
    }

    if (status.status === 'done' && status.result) {
      emitProgress({ phase: 'done', fraction: 1, message: 'Listo', warning: null, retrying: false });
      log.done({ mode: 'chunked', totalChunks, pollAttempts, jobId });
      return status.result;
    }
    if (status.status === 'error') {
      const err = new Error(status.error || 'Error al procesar el PDF en el servidor');
      log.fail(err, { stage: 'processing', jobId, pollAttempts });
      throw wrapError('processing', err);
    }
    emitProgress({
      phase: 'processing',
      message: 'El servidor sigue procesando el PDF…',
      warning: null,
      retrying: false,
    });
  }

  const timeoutErr = new Error(
    'El servidor tardó demasiado en procesar el PDF. Intente de nuevo en unos minutos.'
  );
  log.fail(timeoutErr, { stage: 'processing', jobId, pollAttempts, timedOut: true });
  throw new ChunkedUploadError('processing', 'timeout', timeoutErr.message);
}
