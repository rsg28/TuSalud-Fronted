import {
  coincidenNombreExamenImport,
  normalizarTextoExamenImport,
  scoreCoincidenciaExamenImport,
  tokensExamenImport,
} from '@/utils/parseEmpleadosFile';

export type ExamenBusquedaRow = {
  examen_id: number;
  nombre_examen: string;
  precio: number;
};

/** Palabras demasiado genéricas: no usarlas solas para buscar en catálogo (evita «COMPLETO» → orina). */
const TOKENS_BUSQUEDA_GENERICOS = new Set([
  'completo',
  'completa',
  'examen',
  'examenes',
  'exámenes',
  'general',
  'generales',
  'basico',
  'basica',
  'básico',
  'básica',
  'total',
  'perfil',
  'laboratorio',
  'medico',
  'médico',
  'ocupacional',
  'ocupacionales',
]);

function tokensDistintivosImport(texto: string): string[] {
  return tokensExamenImport(texto).filter(
    (tk) => tk.length >= 4 && !TOKENS_BUSQUEDA_GENERICOS.has(tk)
  );
}

function candidatoBusquedaEsUtil(token: string, textoCompleto: string): boolean {
  const tk = token.trim().toLowerCase();
  if (tk.length < 2) return false;
  if (!TOKENS_BUSQUEDA_GENERICOS.has(tk)) return true;
  // Solo permitir token genérico si el archivo es una sola palabra (p. ej. «Glucosa»).
  const distintivos = tokensDistintivosImport(textoCompleto);
  return distintivos.length === 0;
}

/**
 * Genera términos de búsqueda amplios → específicos para el catálogo, sin nombres de negocio fijos.
 *
 * Filosofía: el backend ya soporta búsqueda por **AND de tokens** (ver
 * `preciosEmpresaController.buscarExamenes`). Por eso conviene mandar
 * primero un texto con varias palabras significativas (más selectivo,
 * menos chance de sobre-recuperar y perder la fila buena por LIMIT) y
 * caer a fragmentos cada vez más amplios después.
 *
 * Orden de candidatos (más específico → más amplio):
 *   1. Texto completo del archivo (deja que el AND de tokens del backend filtre).
 *   2. Núcleo antes del primer `(`.
 *   3. Tokens significativos individuales (≥4 chars), ordenados por longitud
 *      descendente. Útil para acrónimos / palabras clave ("hemograma",
 *      "audiometria", "epworth"...).
 *   4. Primer token "limpio" sin puntuación final.
 */
export function candidatosBusquedaExamenDesdeTexto(archivo: string): string[] {
  const t = (archivo ?? '').replace(/\u00a0/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '').trim();
  if (t.length < 2) return [];
  const nucleo = t.split('(')[0]!.trim();
  const toks = nucleo.split(/\s+/).filter(Boolean);
  const firstTok = toks[0] ?? '';
  const firstTokClean = firstTok.replace(/[^\wáéíóúñÁÉÍÓÚÑ]+$/, '');

  const out: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => {
    const v = s.trim();
    if (v.length < 2) return;
    if (!candidatoBusquedaEsUtil(v, t)) return;
    const k = v.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(v);
  };

  if (t.length >= 2) add(t);
  if (nucleo.length >= 2 && nucleo !== t) add(nucleo);
  // Primero el "primer token" (sin puntuación). Suele ser la categoría o
  // examen principal de la celda ("Triaje, Antecedentes..." → "Triaje") y da
  // un match más limpio que un token largo intermedio (ej. "ocupacionales").
  if (firstTokClean.length >= 2) add(firstTokClean);
  if (firstTok.length >= 2 && firstTok !== firstTokClean) add(firstTok);
  // Luego, tokens significativos largos como último recurso (cubren palabras
  // técnicas únicas: "carboxihemoglobina", "colinesterasa", "epworth"…).
  const significativos = tokensExamenImport(nucleo)
    .filter((tk) => tk.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const tk of significativos) add(tk);
  return out;
}

/**
 * Elige la fila de catálogo que corresponde al texto del archivo (si hay).
 *
 * Antes filtraba con `coincidenNombreExamenImport` y ordenaba por longitud
 * del nombre. Ahora rankea por **score de overlap de tokens** (ver
 * `scoreCoincidenciaExamenImport`) y aplica un umbral mínimo. En empate de
 * score se prefiere el nombre más corto (canónico) y luego el id menor.
 */
/** Si el servidor devolvió candidatos pero el filtro estricto ninguno, ordenamos solo por overlap (riesgo menor que dejar todo en pendiente cuando la API sí responde). */
const MIN_SCORE_SIN_COINCIDENCIA_ESTRICTA = 0.38;

export function elegirExamenCatalogoParaImport(
  textoArchivo: string,
  resultados: ExamenBusquedaRow[]
): ExamenBusquedaRow | null {
  const t = (textoArchivo ?? '').trim();
  if (!t || !resultados.length) return null;

  const ordenarPreferencia = (
    filas: ExamenBusquedaRow[]
  ): ExamenBusquedaRow => {
    if (filas.length === 1) return filas[0]!;
    return [...filas]
      .map((r) => ({
        r,
        score: scoreCoincidenciaExamenImport(textoArchivo, r.nombre_examen),
        len: normalizarTextoExamenImport(r.nombre_examen).length,
      }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.len - b.len ||
          a.r.examen_id - b.r.examen_id
      )[0]!.r;
  };

  const distintivosArchivo = tokensDistintivosImport(textoArchivo);

  const comparteTokenDistintivo = (nombreCatalogo: string): boolean => {
    if (distintivosArchivo.length === 0) return true;
    const toksCat = new Set(tokensExamenImport(nombreCatalogo));
    return distintivosArchivo.some((tk) => toksCat.has(tk));
  };

  const validas = resultados.filter(
    (r) =>
      coincidenNombreExamenImport(textoArchivo, r.nombre_examen) &&
      comparteTokenDistintivo(r.nombre_examen)
  );
  if (validas.length > 0) return ordenarPreferencia(validas);

  const sueltas = resultados.filter((r) => {
    if (!comparteTokenDistintivo(r.nombre_examen)) return false;
    const s = scoreCoincidenciaExamenImport(textoArchivo, r.nombre_examen);
    if (s >= MIN_SCORE_SIN_COINCIDENCIA_ESTRICTA) return true;
    const nt = normalizarTextoExamenImport(textoArchivo);
    const nb = normalizarTextoExamenImport(r.nombre_examen);
    if (nt.length >= 5 && nt.length <= 52 && nb.length >= nt.length && nb.startsWith(nt + ' ')) return true;
    return false;
  });
  return sueltas.length === 0 ? null : ordenarPreferencia(sueltas);
}
