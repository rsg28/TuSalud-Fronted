/** Umbral estándar: variación > 20% respecto al precio base de BD. */
export const UMBRAL_VARIACION_MANAGER = 0.2;

export function precioRequiereAprobacionManager(
  precioFinal: number,
  precioBase: number,
  umbral = UMBRAL_VARIACION_MANAGER
): boolean {
  const base = Number(precioBase) || 0;
  const final = Number(precioFinal) || 0;
  if (base <= 0) return false;
  return Math.abs((final - base) / base) > umbral;
}

/**
 * Perfil expandido en exámenes: cada examen se compara contra SU precio base
 * de catálogo, no la suma contra el precio paquete del perfil en pedido_items.
 */
export function perfilExpandidoRequiereAprobacionManager(
  snap: Array<{ examen_id: number; precio_base?: number }>,
  getPrecioFinalExamen: (examenId: number) => number,
  umbral = UMBRAL_VARIACION_MANAGER
): boolean {
  if (!snap.length) return false;
  return snap.some((ex) =>
    precioRequiereAprobacionManager(
      getPrecioFinalExamen(Number(ex.examen_id)),
      Number(ex.precio_base) || 0,
      umbral
    )
  );
}

export type CotizacionItemVariacion = {
  precio_base?: number | null;
  precio_final?: number | null;
};

/**
 * Evalúa variación solo sobre las líneas que se envían al guardar la cotización.
 * Evita falsos positivos por exámenes duplicados del pedido cubiertos por un perfil.
 */
export function cotizacionItemsRequierenAprobacionManager(
  items: CotizacionItemVariacion[],
  umbral = UMBRAL_VARIACION_MANAGER
): boolean {
  return items.some((it) =>
    precioRequiereAprobacionManager(
      Number(it.precio_final) ?? 0,
      Number(it.precio_base) || 0,
      umbral
    )
  );
}
