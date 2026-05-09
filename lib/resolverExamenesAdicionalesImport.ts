import { coincidenNombreExamenImport, normalizarTextoExamenImport } from '@/utils/parseEmpleadosFile';

export type ExamenBusquedaRow = {
  examen_id: number;
  nombre_examen: string;
  precio: number;
};

/**
 * Genera términos de búsqueda amplios → específicos para el catálogo, sin nombres de negocio fijos.
 * - Primera palabra del rótulo (núcleo antes de `(`) sirve para encontrar "Triaje" aunque
 *   el Excel traiga "TRIAJE (peso, talla, …)`.
 * - Evita depender de un solo string largo en búsquedas tipo LIKE del servidor.
 */
export function candidatosBusquedaExamenDesdeTexto(archivo: string): string[] {
  const t = (archivo ?? '').replace(/\u00a0/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '').trim();
  if (t.length < 2) return [];
  const nucleo = t.split('(')[0]!.trim();
  const toks = nucleo.split(/\s+/).filter(Boolean);
  const firstTok = toks[0] ?? '';
  // Primer token sin puntuación final (ej: "Triaje," → "Triaje") para que INSTR
  // encuentre "TRIAJE (PESO, TALLA, …)" aunque el Excel traiga la coma.
  const firstTokClean = firstTok.replace(/[^\wáéíóúñÁÉÍÓÚÑ]+$/, '');
  const out: string[] = [];
  const add = (s: string) => {
    if (s.trim().length >= 2) out.push(s.trim());
  };
  if (firstTokClean.length >= 2 && firstTokClean !== firstTok) add(firstTokClean);
  if (firstTok.length >= 2) add(firstTok);
  if (nucleo.length >= 2 && nucleo !== firstTok) add(nucleo);
  if (t.length >= 2 && t !== nucleo && t !== firstTok) add(t);
  return [...new Set(out)];
}

/**
 * Elige la fila de catálogo que corresponde al texto del archivo (si hay).
 * Si varias coinciden (mismo criterio semántico, rótulo largo en Excel y nombre breve en BD, etc.),
 * se prefiere el `nombre_examen` más corto: suele ser el canónico del catálogo.
 */
export function elegirExamenCatalogoParaImport(
  textoArchivo: string,
  resultados: ExamenBusquedaRow[]
): ExamenBusquedaRow | null {
  const t = (textoArchivo ?? '').trim();
  if (!t || !resultados.length) return null;
  const ok = resultados.filter((r) => coincidenNombreExamenImport(textoArchivo, r.nombre_examen));
  if (ok.length === 0) return null;
  if (ok.length === 1) return ok[0]!;
  return [...ok].sort(
    (a, b) =>
      normalizarTextoExamenImport(a.nombre_examen).length - normalizarTextoExamenImport(b.nombre_examen).length ||
      a.examen_id - b.examen_id
  )[0]!;
}
