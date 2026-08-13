export type CotizacionRef = {
  id?: number;
  estado?: string | null;
  es_complementaria?: boolean | number | null;
};

export function esCotizacionComplementaria(c: CotizacionRef): boolean {
  return (
    c.es_complementaria === true ||
    c.es_complementaria === 1 ||
    String(c.es_complementaria) === '1'
  );
}

/** Hay al menos una cotización principal con estado APROBADA en el pedido. */
export function tieneCotizacionPrincipalAprobada(cotizaciones: CotizacionRef[] | unknown[]): boolean {
  if (!Array.isArray(cotizaciones)) return false;
  return cotizaciones.some(
    (c) =>
      !esCotizacionComplementaria(c as CotizacionRef) &&
      String((c as CotizacionRef).estado ?? '').toUpperCase() === 'APROBADA'
  );
}

export const MSG_SIN_PRINCIPAL_APROBADA =
  'Disponible cuando la cotización principal esté aprobada.';

const ESTADOS_COT_TERMINALES = new Set(['APROBADA', 'RECHAZADA']);

/** Hay cotizaciones del pedido aún en revisión (ni aprobadas ni rechazadas). */
export function hayCotizacionesPendientesDeResolucion(
  cotizaciones: CotizacionRef[] | unknown[]
): boolean {
  if (!Array.isArray(cotizaciones)) return false;
  return cotizaciones.some((c) => {
    const est = String((c as CotizacionRef).estado ?? '').toUpperCase();
    return est.length > 0 && !ESTADOS_COT_TERMINALES.has(est);
  });
}

/**
 * Principal aprobada y cada cotización no rechazada está APROBADA
 * (complementarias incluidas).
 */
export function todasCotizacionesActivasAprobadas(
  cotizaciones: CotizacionRef[] | unknown[]
): boolean {
  if (!tieneCotizacionPrincipalAprobada(cotizaciones)) return false;
  if (hayCotizacionesPendientesDeResolucion(cotizaciones)) return false;
  const lista = Array.isArray(cotizaciones) ? cotizaciones : [];
  return lista
    .filter((c) => String((c as CotizacionRef).estado ?? '').toUpperCase() !== 'RECHAZADA')
    .every((c) => String((c as CotizacionRef).estado ?? '').toUpperCase() === 'APROBADA');
}
