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
  FALTA_APROBAR_COTIZACION: 'Enviada al manager',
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

/**
 * Devuelve la etiqueta a mostrar para el estado del pedido.
 * Si el pedido está en FALTA_APROBAR_COTIZACION, usa el estado de las cotizaciones:
 * Enviada al cliente > Aprobada por manager > Enviada al manager.
 */
export function getLabelEstadoPedido(pedido: { estado: string; cotizaciones?: unknown[] }): string {
  if (pedido.estado !== 'FALTA_APROBAR_COTIZACION') return getLabelEstado(pedido.estado);
  const cots = (pedido.cotizaciones ?? []) as { estado?: string }[];
  if (cots.some((c) => c?.estado === 'ENVIADA_AL_CLIENTE')) return 'Enviada al cliente';
  if (cots.some((c) => c?.estado === 'APROBADA_POR_MANAGER')) return 'Aprobada por manager';
  return getLabelEstado(pedido.estado); // "Enviada al manager"
}
