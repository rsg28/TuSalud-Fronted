/**
 * Feature flags temporales para activar/desactivar comportamientos del flujo
 * sin tocar el backend.
 *
 * Convención: cada flag tiene un comentario que indica desde cuándo está
 * activo, por qué y cuándo se debe volver a apagar.
 */

/**
 * Cuando es `true`, el vendedor envía las cotizaciones directamente al
 * cliente sin pasar por aprobación del manager, aunque haya variaciones de
 * precio mayores al `UMBRAL_VARIACION_PRECIO_MANAGER`.
 *
 * Estado actual (8-jun-2026): `false` — flujo normal con revisión del
 * manager cuando hay variaciones significativas de precio. El manager recibe
 * la cotización por WhatsApp/SMS y puede responder APROBAR/RECHAZAR igual
 * que el vendedor.
 *
 * Afecta:
 * - `app/nueva-cotizacion.tsx`  (botones "Enviar al manager"/"al cliente")
 * - `app/ver-cotizacion.tsx`    (botones "Enviar al manager"/"al cliente")
 */
export const BYPASS_MANAGER_REVIEW = false;

/**
 * Variación absoluta (precio_final vs precio_base) a partir de la cual se
 * exige revisión del manager. 0.2 → 20%.
 */
export const UMBRAL_VARIACION_PRECIO_MANAGER = 0.2;
