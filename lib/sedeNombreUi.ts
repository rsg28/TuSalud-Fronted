/**
 * Nombres amigables de sede en UI.
 * En BD pueden vivir etiquetas legacy; la app muestra Arequipa / Ilo.
 */
const SEDE_NOMBRE_UI: Record<string, string> = {
  'sede legacy 1': 'Arequipa',
  'sede legacy 3': 'Ilo',
};

export function nombreSedeParaUi(nombre: string | null | undefined): string {
  if (!nombre) return '';
  const key = nombre.trim().toLowerCase();
  return SEDE_NOMBRE_UI[key] ?? nombre;
}
