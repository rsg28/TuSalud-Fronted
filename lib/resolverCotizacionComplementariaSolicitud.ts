import type { SolicitudAgregar } from '@/hooks/useSolicitudesAgregar';

export type CotizacionPedidoRef = {
  id: number;
  es_complementaria?: boolean | number | null;
  estado?: string | null;
  creador_tipo?: string | null;
  fecha?: string | null;
  created_at?: string | null;
};

const ESTADOS_ABIERTOS = new Set(['ENVIADA', 'BORRADOR', 'ENVIADA_AL_CLIENTE']);

/**
 * Resuelve el id de la cotización complementaria vinculada a una solicitud pendiente.
 */
export function resolverCotizacionComplementariaSolicitud(
  sol: SolicitudAgregar,
  cotizacionesPedido: CotizacionPedidoRef[],
  mapaHeuristico?: Map<number, number>
): number | null {
  const directo = sol.cotizacion_complementaria_id ?? mapaHeuristico?.get(sol.id);
  if (directo != null && Number(directo) > 0) return Number(directo);

  const esComplementaria = (c: CotizacionPedidoRef) =>
    c.es_complementaria === true ||
    c.es_complementaria === 1 ||
    String(c.es_complementaria) === '1';

  const comps = cotizacionesPedido.filter((c) => esComplementaria(c) && Number(c.id) > 0);
  if (comps.length === 0) return null;

  const abiertas = comps.filter((c) =>
    ESTADOS_ABIERTOS.has(String(c.estado ?? '').toUpperCase())
  );
  const pool = abiertas.length > 0 ? abiertas : comps;

  if (pool.length === 1) return Number(pool[0].id);

  const solMs = new Date(sol.fecha_solicitud).getTime();
  if (!Number.isFinite(solMs)) {
    return Number(pool[pool.length - 1].id);
  }

  const ranked = pool
    .map((c) => {
      const cMs = new Date(String(c.fecha ?? c.created_at ?? '')).getTime();
      return {
        id: Number(c.id),
        diff: Number.isFinite(cMs) ? Math.abs(cMs - solMs) : Number.POSITIVE_INFINITY,
      };
    })
    .filter((x) => x.id > 0)
    .sort((a, b) => a.diff - b.diff);

  return ranked[0]?.id ?? null;
}
