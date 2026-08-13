/**
 * Logger estructurado para subidas de archivos.
 *
 * Objetivo: cuando un usuario reporta "no puedo subir", tener en la consola
 * (F12 en web / debugger en móvil) una traza legible con:
 *   - un `sessionId` corto (ej. `up_a3f9`) que agrupa todos los eventos de
 *     una misma subida (init + N chunks + complete + poll),
 *   - tamaños, duraciones y códigos de error por request,
 *   - clasificación heurística de errores de red (Fortinet, DNS, TLS,
 *     timeout, servidor caído, respuesta HTML del firewall, etc.),
 *   - resumen final legible al terminar (éxito o fallo).
 *
 * Uso mínimo:
 *
 *   const log = createUploadLogger({ scope: 'pdf-perfil', fileName });
 *   log.info('start', { bytes });
 *   try {
 *     await log.step('init', () => api.request(...));
 *     log.done({ ... });
 *   } catch (e) {
 *     log.fail(e);
 *   }
 *
 * No usa flags de build: en producción se emite `console.debug` (silencioso
 * salvo que el usuario abra la consola). Los errores siempre van a
 * `console.warn`/`console.error` porque son datos que necesitamos.
 */

let _seq = 0;

function shortId(prefix: string): string {
  _seq = (_seq + 1) % 0xffff;
  const rand = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0');
  const seq = _seq.toString(16).padStart(4, '0');
  return `${prefix}_${rand}${seq}`;
}

/** Categoría heurística del error para ayudar en el mensaje al usuario. */
export type ErrorKind =
  | 'network'         // fetch failed, DNS, offline, socket cortado
  | 'firewall'        // sospecha Fortinet: HTML en respuesta JSON, headers extraños, ERR_CERT_*
  | 'timeout'         // AbortError o superó el deadline
  | 'server'          // 5xx
  | 'client'          // 4xx (auth, validación, límite)
  | 'unknown';

export function classifyError(err: unknown): { kind: ErrorKind; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const name = err instanceof Error ? err.name : '';
  const lower = raw.toLowerCase();

  if (name === 'AbortError' || /timeout|tardó demasiado|tardo demasiado/.test(lower)) {
    return { kind: 'timeout', message: raw };
  }
  // Fortinet, Squid, Zscaler, etc. suelen devolver HTML / redirecciones a
  // portal cautivo cuando bloquean. También `SSL_ERROR_*`, `ERR_CERT_*`.
  if (
    /fortinet|forticlient|fortigate|firewall|proxy|blocked by|access denied|denied by|zscaler|portal cautivo|captive portal/.test(
      lower
    ) ||
    /err_cert_|ssl_error_|net::err_ssl|ssl handshake/.test(lower) ||
    /<html|<!doctype/i.test(raw) // el servidor devolvió HTML donde esperábamos JSON
  ) {
    return { kind: 'firewall', message: raw };
  }
  if (
    name === 'TypeError' &&
    /failed to fetch|networkerror|load failed|network request failed/i.test(lower)
  ) {
    return { kind: 'network', message: raw };
  }
  if (/error 5\d\d|internal server error|bad gateway|gateway timeout|service unavailable/.test(lower)) {
    return { kind: 'server', message: raw };
  }
  if (/error 4\d\d|unauthor|forbidden|not found|payload too large|entity too large/.test(lower)) {
    return { kind: 'client', message: raw };
  }
  return { kind: 'unknown', message: raw };
}

/** Mensaje amigable para mostrar al usuario según la categoría de error. */
export function friendlyMessageFor(kind: ErrorKind, fallback: string): string {
  switch (kind) {
    case 'firewall':
      return 'La red parece estar bloqueando la subida (firewall corporativo, Fortinet o similar). Pruebe con datos móviles o coordine con el equipo de red para permitir el dominio del servidor.';
    case 'network':
      return 'No hay conexión a internet o la red interrumpió la subida. Verifique el Wi-Fi/datos y vuelva a intentar.';
    case 'timeout':
      return 'La subida tardó demasiado. La red podría estar lenta o cortando la conexión: intente de nuevo o use otra red.';
    case 'server':
      return 'El servidor tuvo un problema temporal procesando la subida. Espere unos segundos y vuelva a intentar.';
    case 'client':
      return fallback || 'El archivo no fue aceptado por el servidor.';
    default:
      return fallback || 'No se pudo completar la subida.';
  }
}

export interface UploadLogger {
  readonly sessionId: string;
  readonly scope: string;
  info(event: string, data?: Record<string, unknown>): void;
  warn(event: string, data?: Record<string, unknown>): void;
  error(event: string, data?: Record<string, unknown>): void;
  /** Ejecuta un async y loguea inicio/fin con duración. Re-lanza el error. */
  step<T>(name: string, fn: () => Promise<T>, meta?: Record<string, unknown>): Promise<T>;
  /** Marca la subida como exitosa (log resumen). */
  done(data?: Record<string, unknown>): void;
  /** Marca la subida como fallida (log resumen + clasifica el error). */
  fail(err: unknown, data?: Record<string, unknown>): { kind: ErrorKind; message: string };
}

export interface CreateUploadLoggerOptions {
  /** Prefijo corto que identifica el flujo (ej. `pdf-perfil`, `mis-archivos`). */
  scope: string;
  /** Nombre del archivo (para el resumen final). */
  fileName?: string | null;
  /** Bytes originales del archivo (para el resumen final). */
  fileBytes?: number | null;
}

export function createUploadLogger(opts: CreateUploadLoggerOptions): UploadLogger {
  const sessionId = shortId('up');
  const scope = opts.scope;
  const startedAt = Date.now();

  const tag = `[upload:${scope}:${sessionId}]`;

  const emit = (
    level: 'info' | 'warn' | 'error',
    event: string,
    data?: Record<string, unknown>
  ): void => {
    const payload = {
      t: `+${Date.now() - startedAt}ms`,
      event,
      ...(opts.fileName ? { file: opts.fileName } : {}),
      ...(opts.fileBytes != null ? { bytes: opts.fileBytes } : {}),
      ...(data || {}),
    };
    const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.debug;
    try {
      fn(tag, payload);
    } catch {
      /* algunos entornos de RN colapsan si el payload es circular */
    }
  };

  return {
    sessionId,
    scope,
    info(event, data) {
      emit('info', event, data);
    },
    warn(event, data) {
      emit('warn', event, data);
    },
    error(event, data) {
      emit('error', event, data);
    },
    async step<T>(name: string, fn: () => Promise<T>, meta?: Record<string, unknown>): Promise<T> {
      const t0 = Date.now();
      emit('info', `${name}:start`, meta);
      try {
        const out = await fn();
        emit('info', `${name}:ok`, { ms: Date.now() - t0 });
        return out;
      } catch (err) {
        const { kind, message } = classifyError(err);
        emit('warn', `${name}:fail`, { ms: Date.now() - t0, kind, message });
        throw err;
      }
    },
    done(data) {
      emit('info', 'session:done', {
        totalMs: Date.now() - startedAt,
        ...(data || {}),
      });
    },
    fail(err, data) {
      const cls = classifyError(err);
      emit('error', 'session:fail', {
        totalMs: Date.now() - startedAt,
        kind: cls.kind,
        message: cls.message,
        ...(data || {}),
      });
      return cls;
    },
  };
}
