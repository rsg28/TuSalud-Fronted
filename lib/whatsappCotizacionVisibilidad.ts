/** Estados en los que la cotización sigue pendiente de decisión del cliente. */
const ESTADOS_PENDIENTES_CLIENTE = new Set(['ENVIADA_AL_CLIENTE']);

type CotizacionWhatsappMeta = {
  es_complementaria?: boolean | null;
  estado?: string | null;
};

/**
 * Vista vendedor/manager al editar o revisar una cotización:
 * solo mostramos WhatsApp si es complementaria y aún espera aprobación del cliente.
 * La cotización principal se aprueba en la app; no tiene sentido mostrar «esperando WhatsApp».
 */
export function debeMostrarWhatsappEnRevisionVendedor(cot: CotizacionWhatsappMeta): boolean {
  return !!cot.es_complementaria && ESTADOS_PENDIENTES_CLIENTE.has(String(cot.estado ?? ''));
}

/** Vista cliente: solo mientras la cotización está pendiente de su aprobación. */
export function debeMostrarWhatsappEnVistaCliente(cot: CotizacionWhatsappMeta): boolean {
  return ESTADOS_PENDIENTES_CLIENTE.has(String(cot.estado ?? ''));
}
