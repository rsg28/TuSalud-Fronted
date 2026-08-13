/** Callback global cuando la API indica sesión reemplazada (login en otro dispositivo). */
let onSessionReplaced: ((message: string) => void) | null = null;

export function registerSessionReplacedHandler(handler: ((message: string) => void) | null) {
  onSessionReplaced = handler;
}

export function notifySessionReplaced(message: string) {
  onSessionReplaced?.(message);
}

export class ApiError extends Error {
  code?: string;
  status?: number;

  constructor(message: string, opts?: { code?: string; status?: number }) {
    super(message);
    this.name = 'ApiError';
    this.code = opts?.code;
    this.status = opts?.status;
  }
}
