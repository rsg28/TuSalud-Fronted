/**
 * Helper compartido para cargar el logo TuSalud como data-URI / base64.
 * Se usa en los exportadores Excel (formato GF).
 *
 * Preferimos el PNG embebido (`tusaludLogoPngBase64.ts`) porque en web
 * `Image.resolveAssetSource` + `fetch` a menudo falla en silencio y el
 * Excel queda sin logo en E2. No hace falta instalar ningún paquete extra.
 */

import { Image } from 'react-native';
import { TUSALUD_LOGO_PNG_BASE64 } from '@/lib/tusaludLogoPngBase64';

export const TU_SALUD_LOGO = require('../assets/tusalud-logo.png');

/** Base64 crudo (sin prefijo data:) listo para ExcelJS. */
export function getTuSaludLogoBase64ForExcel(): string {
  return TUSALUD_LOGO_PNG_BASE64;
}

/** Data-URI completa; siempre resuelve al logo embebido. */
export async function assetToDataUri(_moduleId?: number): Promise<string | null> {
  if (TUSALUD_LOGO_PNG_BASE64) {
    return `data:image/png;base64,${TUSALUD_LOGO_PNG_BASE64}`;
  }
  try {
    const source = Image.resolveAssetSource(TU_SALUD_LOGO);
    const uri = source?.uri;
    if (!uri) return null;
    const res = await fetch(uri);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    const bytes = new Uint8Array(arr);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:image/png;base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}
