/**
 * Formatea fecha/hora de creación para listados (cotizaciones, facturas, etc.).
 * Prefiere `created_at` (timestamp); si solo hay DATE (`YYYY-MM-DD`), muestra solo fecha.
 */
export function formatFechaCreacion(
  created_at?: string | null,
  fechaFallback?: string | null
): string | null {
  const raw = created_at ?? fechaFallback;
  if (!raw) return null;
  const iso = String(raw).trim();
  if (!iso) return null;
  const soloDia = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  try {
    if (soloDia) {
      const [y, m, d] = iso.split('-').map(Number);
      const local = new Date(y, m - 1, d);
      if (Number.isNaN(local.getTime())) return null;
      return local.toLocaleDateString('es-PE', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const fecha = d.toLocaleDateString('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const hora = d.toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${fecha} · ${hora}`;
  } catch {
    return null;
  }
}

/** Timestamp para ordenar listados (prefiere `created_at`, luego fecha DATE). */
export function timestampRegistro(
  created_at?: string | null,
  fechaFallback?: string | null
): number {
  const raw = created_at ?? fechaFallback;
  if (!raw) return 0;
  const t = new Date(String(raw).trim()).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** Más reciente primero; desempate por id descendente. */
export function compararPorRegistroReciente(
  a: { id: number; created_at?: string | null; fecha?: string | null },
  b: { id: number; created_at?: string | null; fecha?: string | null }
): number {
  const diff = timestampRegistro(b.created_at, b.fecha) - timestampRegistro(a.created_at, a.fecha);
  if (diff !== 0) return diff;
  return b.id - a.id;
}
