/**
 * Subida por chunks para BORRADORES DE COTIZACIÓN.
 *
 * A diferencia de `chunkedFileUpload` (archivador personal), aquí el
 * `complete` puede llevar además el JSON de "parseo" ya resuelto contra
 * la base de datos (perfiles + exámenes matched). Si el parseo es válido,
 * el servidor lo guarda junto al original en el mismo folder S3.
 *
 * Endpoints:
 *   POST /api/borradores-cotizacion/upload/init      → { upload_id }
 *   POST /api/borradores-cotizacion/upload/chunk     → { received, total }
 *   POST /api/borradores-cotizacion/upload/complete  → { ok, brd_id, ... }
 */

import * as FileSystem from 'expo-file-system';
import { Platform } from 'react-native';
import { api } from '@/services/api';
import {
  createUploadLogger,
  classifyError,
  type UploadLogger,
  type ErrorKind,
} from '@/lib/uploadLogger';
import { WARN_CHUNKED_START, warnRetrying } from '@/lib/uploadSafety';
import type { BorradorParseo } from '@/lib/borradorCotizacionParseo';

const CHUNK_BYTES = 200 * 1024;
const CHUNK_DELAY_MS = 300;
const CHUNK_MAX_RETRIES = 4;
const CHUNK_TIMEOUT_MS = 25_000;
const CONTROL_TIMEOUT_MS = 20_000;
const BACKOFF_BASE_MS = 700;

export type BorradorUploadProgress = {
  phase: 'reading' | 'parsing' | 'uploading' | 'finalizing' | 'done';
  fraction?: number;
  chunkIndex?: number;
  totalChunks?: number;
  message?: string;
  warning?: string | null;
  retrying?: boolean;
};

export type BorradorUploadResult = {
  ok: boolean;
  brd_id: string;
  nombre: string;
  tamano: number;
  key: string;
  parseo?: BorradorParseo | null;
};

export class ChunkedBorradorUploadError extends Error {
  readonly kind: ErrorKind;
  readonly stage: 'read' | 'init' | 'chunk' | 'complete';
  readonly chunkIndex?: number;
  constructor(
    stage: ChunkedBorradorUploadError['stage'],
    kind: ErrorKind,
    message: string,
    chunkIndex?: number
  ) {
    super(message);
    this.name = 'ChunkedBorradorUploadError';
    this.stage = stage;
    this.kind = kind;
    this.chunkIndex = chunkIndex;
  }
}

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

function isRetryable(err: unknown): boolean {
  const { kind } = classifyError(err);
  if (kind === 'client') {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    return /error 408|error 429|timeout|too many requests|rate/.test(msg);
  }
  return true;
}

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
      const canRetry = isRetryable(err) && attempt < maxRetries;
      log.warn(`${label}:attempt-fail`, {
        attempt,
        ms: Date.now() - t0,
        kind: cls.kind,
        message: cls.message,
        willRetry: canRetry,
      });
      if (!canRetry) throw err;
      onRetry?.({ attempt, maxRetries, kind: cls.kind });
      const backoff = BACKOFF_BASE_MS * Math.pow(2, attempt);
      const jitter = Math.floor(Math.random() * 250);
      await sleep(backoff + jitter);
      attempt++;
    }
  }
}

function wrapError(
  stage: ChunkedBorradorUploadError['stage'],
  err: unknown,
  chunkIndex?: number
): ChunkedBorradorUploadError {
  if (err instanceof ChunkedBorradorUploadError) return err;
  const { kind, message } = classifyError(err);
  return new ChunkedBorradorUploadError(stage, kind, message, chunkIndex);
}

/**
 * Sube un archivo (PDF/Excel) como borrador de cotización.
 * `parseo` es opcional: si viene, se guarda en el mismo complete; si no,
 * el borrador queda sin parseo y no puede adjuntarse a un pedido hasta que
 * se envíe uno vía `PATCH /:brd_id/parseo`.
 */
export async function subirBorradorCotizacionChunked(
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
  const nombre = String(asset.name ?? 'archivo').trim() || 'archivo';
  const log = createUploadLogger({ scope: 'borradores-cotizacion', fileName: nombre });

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

  const totalBytes = buffer.byteLength;
  const totalChunks = Math.max(1, Math.ceil(totalBytes / CHUNK_BYTES));
  const mimeType = (asset.mimeType || 'application/octet-stream').toString().slice(0, 150);

  let lastFraction = 0;
  let lastChunkIndex = 0;

  const emitProgress = (
    partial: Partial<BorradorUploadProgress> & { phase: BorradorUploadProgress['phase'] }
  ) => {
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
    message: `Preparando ${totalChunks} lote${totalChunks === 1 ? '' : 's'}…`,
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
          '/api/borradores-cotizacion/upload/init',
          {
            method: 'POST',
            body: {
              nombre,
              total_chunks: totalChunks,
              mime_type: mimeType,
              total_bytes: totalBytes,
            },
            token,
            signal,
          }
        ),
      { timeoutMs: CONTROL_TIMEOUT_MS, maxRetries: 3, onRetry: notifyRetry }
    );
    uploadId = initRes.upload_id ?? initRes.uploadId ?? '';
    if (!uploadId) throw new Error('El servidor no devolvió upload_id');
    log.info('init:ok', { uploadId, totalChunks, mimeType });
  } catch (err) {
    log.fail(err, { stage: 'init' });
    throw wrapError('init', err);
  }

  // -------------------------- CHUNKS --------------------------
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_BYTES;
    const end = Math.min(start + CHUNK_BYTES, totalBytes);
    const chunkBase64 = base64ChunkFromBuffer(buffer, start, end);

    try {
      await callWithRetry(
        log,
        `chunk#${i}`,
        (signal) =>
          api.request('/api/borradores-cotizacion/upload/chunk', {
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
      log.fail(err, { stage: 'chunk', chunkIndex: i, rawBytes: end - start });
      throw wrapError('chunk', err, i);
    }

    lastFraction = (i + 1) / totalChunks;
    lastChunkIndex = i + 1;
    emitProgress({
      phase: 'uploading',
      fraction: lastFraction,
      chunkIndex: lastChunkIndex,
      message: `Enviando lote ${i + 1} de ${totalChunks}…`,
      warning: null,
      retrying: false,
    });

    if (i < totalChunks - 1) {
      await sleep(CHUNK_DELAY_MS);
    }
  }
  log.info('chunks:all-uploaded', { totalChunks });

  // -------------------------- COMPLETE --------------------------
  emitProgress({
    phase: 'finalizing',
    message: 'Guardando en la nube…',
    warning: null,
    retrying: false,
  });

  let result: BorradorUploadResult;
  try {
    result = await callWithRetry(
      log,
      'complete',
      (signal) =>
        api.request<BorradorUploadResult>(
          '/api/borradores-cotizacion/upload/complete',
          {
            method: 'POST',
            body: {
              upload_id: uploadId,
              ...(parseo ? { parseo } : {}),
            },
            token,
            signal,
          }
        ),
      { timeoutMs: 60_000, maxRetries: 2, onRetry: notifyRetry }
    );
    log.info('complete:ok', { brd_id: result.brd_id, tamano: result.tamano });
  } catch (err) {
    log.fail(err, { stage: 'complete' });
    throw wrapError('complete', err);
  }

  emitProgress({ phase: 'done', fraction: 1, message: 'Listo', warning: null, retrying: false });
  log.done({ mode: 'chunked', bytes: totalBytes, totalChunks });
  return result;
}
