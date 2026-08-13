/** Suma el total de una cotización desde sus líneas (fuente de verdad en UI). */
export function sumarTotalCotizacionItems(
  items: Array<{
    precio_final?: number | null;
    cantidad?: number | null;
    subtotal?: number | null;
  }>
): number {
  return items.reduce((s, it) => {
    if (it.subtotal != null && Number.isFinite(Number(it.subtotal))) {
      return s + Number(it.subtotal);
    }
    return s + (Number(it.precio_final) || 0) * (Number(it.cantidad) || 1);
  }, 0);
}
