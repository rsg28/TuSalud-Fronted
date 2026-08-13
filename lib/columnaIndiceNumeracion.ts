/**
 * Columnas de numeración de filas (N°, Nro, #, etc.).
 * No son perfiles ocupacionales — se excluyen de forma explícita.
 */
export function esColumnaIndiceNumeracion(textoHeader: string): boolean {
  const t = String(textoHeader ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (/^n$/i.test(t)) return true;
  if (/^n\s*[°ºo.]?\s*$/i.test(t)) return true;
  if (/^(nro|num|nº|no)\s*\.?\s*$/i.test(t)) return true;
  if (/^#+\s*$/i.test(t)) return true;
  if (/^item\s*\.?\s*$/i.test(t)) return true;
  if (/^i\.?\s*d\.?\s*$/i.test(t)) return true;
  if (/^n[uú]m(?:ero)?\s*\.?\s*$/i.test(t)) return true;
  return false;
}
