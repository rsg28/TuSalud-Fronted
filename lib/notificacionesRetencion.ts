/** Debe coincidir con `RETENCION_HORAS` del backend (notificacionesController). */
export const NOTIFICACIONES_RETENCION_HORAS = 24;

export const NOTIFICACIONES_RETENCION_MS = NOTIFICACIONES_RETENCION_HORAS * 60 * 60 * 1000;

export function notificacionDentroDeRetencion(createdAt: string): boolean {
  const t = new Date(createdAt).getTime();
  if (!Number.isFinite(t)) return false;
  return Date.now() - t < NOTIFICACIONES_RETENCION_MS;
}

export function filtrarNotificacionesVigentes<T extends { created_at: string }>(items: T[]): T[] {
  return items.filter((n) => notificacionDentroDeRetencion(n.created_at));
}
