/**
 * Etiquetas por estado del pedido (valores de la base de datos).
 *
 * Flujo activo:
 *   ESPERA_COTIZACION → FALTA_APROBAR_COTIZACION → COTIZACION_APROBADA
 *     → FALTA_PAGO_FACTURA → FACTURADO → COMPLETADO
 *   También: COTIZACION_RECHAZADA, CANCELADO.
 *
 * Estados legacy (en el enum por compatibilidad histórica, pero no se asignan
 * por el flujo real del backend): `PENDIENTE`, `LISTO_PARA_COTIZACION`.
 */
export const ESTADO_PEDIDO_LABEL: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  ESPERA_COTIZACION: 'A la espera de cotización',
  LISTO_PARA_COTIZACION: 'Listo para cotización',
  FALTA_APROBAR_COTIZACION: 'Cotización en revisión',
  COTIZACION_APROBADA: 'Cotización aprobada',
  COTIZACION_RECHAZADA: 'Cotización rechazada',
  FALTA_PAGO_FACTURA: 'Factura por cobrar',
  FACTURADO: 'Facturado',
  COMPLETADO: 'Completado',
  CANCELADO: 'Cancelado',
};

function getLabelEstado(estado: string): string {
  return ESTADO_PEDIDO_LABEL[String(estado)] ?? String(estado);
}

export type CotizacionResumenPedido = {
  estado?: string;
  creador_tipo?: string | null;
  es_complementaria?: boolean | number | null;
};

const ESTADOS_COT_TERMINALES = new Set(['APROBADA', 'RECHAZADA']);

function esCotizacionComplementaria(c: CotizacionResumenPedido): boolean {
  return (
    c.es_complementaria === true ||
    c.es_complementaria === 1 ||
    String(c.es_complementaria) === '1'
  );
}

/** Cotizaciones que aún no están aprobadas ni rechazadas. */
export function cotizacionesPendientesDeResolucion(
  cotizaciones: CotizacionResumenPedido[] | undefined
): CotizacionResumenPedido[] {
  if (!Array.isArray(cotizaciones)) return [];
  return cotizaciones.filter((c) => {
    const est = String(c?.estado ?? '').toUpperCase();
    return est.length > 0 && !ESTADOS_COT_TERMINALES.has(est);
  });
}

export function hayCotizacionesPendientesDeResolucion(
  cotizaciones: CotizacionResumenPedido[] | undefined
): boolean {
  return cotizacionesPendientesDeResolucion(cotizaciones).length > 0;
}

/**
 * Etiqueta según el estado de las cotizaciones en curso (principal o complementaria).
 * Devuelve null si no hay ninguna pendiente.
 */
function labelDesdeCotizacionesEnCurso(
  pendientes: CotizacionResumenPedido[],
  paraCliente: boolean
): string | null {
  if (pendientes.length === 0) return null;

  const esComp = pendientes.some(esCotizacionComplementaria);
  const pref = esComp ? 'Complementaria · ' : '';

  if (pendientes.some((c) => c?.estado === 'ENVIADA_AL_CLIENTE')) {
    return paraCliente
      ? `${pref}Enviada, espera su aprobación`
      : `${pref}Enviada al cliente`;
  }
  if (pendientes.some((c) => c?.estado === 'APROBADA_POR_MANAGER')) {
    return `${pref}Aprobada por manager`;
  }
  if (pendientes.some((c) => c?.estado === 'ENVIADA_AL_MANAGER')) {
    return paraCliente ? `${pref}En revisión con manager` : `${pref}Enviada al manager`;
  }
  if (
    pendientes.some((c) => c?.estado === 'ENVIADA' && c?.creador_tipo === 'CLIENTE')
  ) {
    return paraCliente ? `${pref}Enviada al vendedor` : `${pref}Recibida del cliente`;
  }
  if (pendientes.some((c) => c?.estado === 'ENVIADA')) {
    return paraCliente ? `${pref}Cotización enviada` : `${pref}Cotización recibida`;
  }
  if (pendientes.some((c) => c?.estado === 'BORRADOR')) {
    return esComp
      ? paraCliente
        ? 'Complementaria en borrador'
        : 'Complementaria en borrador'
      : paraCliente
        ? 'Cotización en borrador'
        : 'Cotización en borrador';
  }
  return esComp
    ? paraCliente
      ? 'Complementaria en revisión'
      : 'Complementaria en revisión'
    : getLabelEstado('FALTA_APROBAR_COTIZACION');
}

/**
 * Estado visual para colores/chips: si hay cotizaciones pendientes, mostrar como
 * "en revisión" aunque el pedido siga en FALTA_PAGO_FACTURA / FACTURADO.
 */
export function getEstadoVisualPedido(pedido: {
  estado: string;
  cotizaciones?: CotizacionResumenPedido[];
}): string {
  const estado = String(pedido.estado ?? '');
  if (estado === 'CANCELADO' || estado === 'COMPLETADO') return estado;
  if (hayCotizacionesPendientesDeResolucion(pedido.cotizaciones)) {
    return 'FALTA_APROBAR_COTIZACION';
  }
  return estado;
}

/**
 * Devuelve la etiqueta a mostrar para el estado del pedido.
 * Si hay cotizaciones pendientes (p. ej. complementaria), prioriza ese mensaje
 * aunque el pedido conserve FALTA_PAGO_FACTURA en la base de datos.
 */
export function getLabelEstadoPedido(
  pedido: { estado: string; cotizaciones?: CotizacionResumenPedido[] },
  opts?: { paraCliente?: boolean }
): string {
  const cots = pedido.cotizaciones ?? [];
  const paraCliente = opts?.paraCliente === true;

  const labelEnCurso = labelDesdeCotizacionesEnCurso(
    cotizacionesPendientesDeResolucion(cots),
    paraCliente
  );
  if (labelEnCurso) return labelEnCurso;

  if (pedido.estado !== 'FALTA_APROBAR_COTIZACION') return getLabelEstado(pedido.estado);

  // Fallback si el pedido está en FALTA_APROBAR pero no hay pendientes indexadas
  return getLabelEstado(pedido.estado);
}
