/**
 * Textos y avisos de seguridad ante fallos de red / firewall (Fortinet, etc.).
 *
 * Contrato del sistema:
 *   - Mientras la subida no termina con éxito, el servidor NO persiste el
 *     archivo final (ni en S3 ni como perfil/cotización). Solo guarda chunks
 *     temporales en memoria que caducan solos.
 *   - Si falla a mitad, no hay "archivo a medias" visible para el usuario.
 *   - El archivo local del usuario no se modifica nunca.
 */

import type { ErrorKind } from '@/lib/uploadLogger';
import { friendlyMessageFor } from '@/lib/uploadLogger';

/** Aviso preventivo al empezar una subida por lotes (archivo grande). */
export const WARN_CHUNKED_START =
  'Archivo grande: se envía en lotes pequeños por si la red corporativa (firewall) bloquea paquetes grandes. Hasta terminar, no se guarda nada en el servidor.';

/** Aviso mientras se reintenta un lote fallido. */
export function warnRetrying(kind: ErrorKind, attempt: number, maxRetries: number): string {
  const n = attempt + 1;
  const of = maxRetries + 1;
  if (kind === 'firewall') {
    return `La red parece estar bloqueando un lote (posible firewall). Reintento ${n} de ${of}… Aún no se ha guardado nada.`;
  }
  if (kind === 'timeout') {
    return `Un lote tardó demasiado. Reintento ${n} de ${of}… Aún no se ha guardado nada.`;
  }
  if (kind === 'network') {
    return `Se interrumpió la conexión. Reintento ${n} de ${of}… Aún no se ha guardado nada.`;
  }
  return `Problema temporal al enviar. Reintento ${n} de ${of}… Aún no se ha guardado nada.`;
}

/** Pie fijo en errores finales: deja claro que no hubo pérdida de datos del lado servidor. */
export const NO_DATA_LOSS_FOOTER =
  'No se guardó nada a medias en el servidor. Su archivo local no se modificó. Puede volver a intentar con el mismo archivo.';

/**
 * Mensaje completo de fallo para Alert / banner.
 * Incluye causa + garantía de no pérdida de datos.
 */
export function failureMessageWithSafety(
  kind: ErrorKind,
  technicalMessage: string,
  stageLabel?: string
): string {
  const cause = friendlyMessageFor(kind, technicalMessage);
  const stage = stageLabel ? `\n\nFase: ${stageLabel}.` : '';
  return `${cause}${stage}\n\n${NO_DATA_LOSS_FOOTER}`;
}

export function stageLabelPdf(
  stage: 'read' | 'direct' | 'init' | 'chunk' | 'complete' | 'poll' | 'processing',
  chunkIndex?: number
): string {
  switch (stage) {
    case 'read':
      return 'leyendo el archivo';
    case 'direct':
      return 'enviando el archivo';
    case 'init':
      return 'iniciando la subida';
    case 'chunk':
      return chunkIndex != null ? `enviando el lote ${chunkIndex + 1}` : 'enviando un lote';
    case 'complete':
      return 'finalizando la subida';
    case 'poll':
    case 'processing':
      return 'procesando el PDF en el servidor';
    default:
      return 'subiendo';
  }
}

export function stageLabelArchivo(
  stage: 'read' | 'init' | 'chunk' | 'complete',
  chunkIndex?: number
): string {
  switch (stage) {
    case 'read':
      return 'leyendo el archivo';
    case 'init':
      return 'iniciando la subida';
    case 'chunk':
      return chunkIndex != null ? `enviando el lote ${chunkIndex + 1}` : 'enviando un lote';
    case 'complete':
      return 'guardando en la nube';
    default:
      return 'subiendo';
  }
}
