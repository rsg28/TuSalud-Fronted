/**
 * Parser del texto que devuelve el OCR de imágenes embebidas en un xlsx.
 *
 * Cuando el Excel contiene una imagen (típicamente captura de PDF pegada) con
 * la tabla de perfiles, el backend nos devuelve el texto reconocido. Este
 * módulo intenta convertir ese texto en un `PerfilProtocoloPropuesto[]` con
 * dos estrategias combinadas:
 *
 *   1) Detectar cabeceras de perfil ("PROTOCOLO N", "PERFIL N: ...",
 *      "PUESTO N", etc.).
 *   2) Detectar exámenes por catálogo de keywords (con fuzzy Levenshtein
 *      tolerando ~3 errores por palabra, para amortiguar el ruido OCR).
 *
 * El resultado no es exacto (típico OCR): recuperamos 8-10 de 12 exámenes en
 * el archivo de referencia (Santander). La pantalla "Revisar perfiles" permite
 * al usuario editar/agregar los que falten.
 */
import type {
  PerfilProtocoloExamen,
  PerfilProtocoloPropuesto,
} from '@/lib/extraerPerfilesProtocoloCotizacion';
import type { TipoEmo } from '@/lib/items';

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalize(s: string): string {
  return stripAccents(String(s ?? ''))
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Distancia de Levenshtein con corte temprano por umbral (fast path). */
function similar(a: string, b: string, maxDist: number): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return false;
  const dp: number[] = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    let prev = i - 1;
    dp[0] = i;
    let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j - 1], dp[j]);
      prev = tmp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > maxDist) return false;
  }
  return dp[lb] <= maxDist;
}

/**
 * Verifica si `target` (posiblemente multi-palabra) aparece en `linea` tolerando
 * ruido: match exacto, subsecuencia contigua de tokens, o subcadena dentro de
 * un token largo. Todos con distancia máxima `maxDist`.
 */
function contieneKeyword(linea: string, target: string, maxDist: number): boolean {
  if (linea.includes(target)) return true;
  const tokensTarget = target.split(' ').filter(Boolean);
  const tokensLinea = linea.split(' ').filter(Boolean);
  if (tokensTarget.length === 0) return false;

  // Umbral por longitud: para tokens cortos exigimos match casi exacto para
  // evitar falsos positivos ("AMET" no debería matchear "ORINA").
  const distMaxSeguro = (tokenLen: number) => {
    if (tokenLen <= 4) return 0;
    if (tokenLen <= 6) return 1;
    if (tokenLen <= 8) return 2;
    return Math.min(maxDist, 3);
  };

  for (let i = 0; i + tokensTarget.length <= tokensLinea.length; i++) {
    let ok = true;
    for (let k = 0; k < tokensTarget.length; k++) {
      const d = distMaxSeguro(tokensTarget[k].length);
      if (!similar(tokensLinea[i + k], tokensTarget[k], d)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  for (const tt of tokensTarget) {
    if (tt.length < 5) continue;
    const d = distMaxSeguro(tt.length);
    for (const tokLinea of tokensLinea) {
      if (tokLinea.length < 5) continue;
      if (tokLinea.includes(tt)) return true;
      for (let s = 0; s + tt.length <= tokLinea.length + 2; s++) {
        const sub = tokLinea.slice(s, Math.min(tokLinea.length, s + tt.length));
        if (sub.length >= Math.max(4, tt.length - 2) && similar(sub, tt, d)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Catálogo de exámenes ocupacionales muy comunes en cotizaciones EMO peruanas.
 * Cada entrada tiene:
 *  - `orden`: posición esperada dentro de la tabla (para depuración).
 *  - `nombre`: nombre canónico que aparecerá en el perfil detectado.
 *  - `keys`: keywords que pueden aparecer en el OCR. Se busca cualquier match.
 *  - `maxDist`: distancia Levenshtein permitida (más laxo para palabras cortas).
 */
type ExamenCatalogo = {
  orden: number;
  nombre: string;
  keys: string[];
  maxDist?: number;
};

const CATALOGO_EXAMENES: ExamenCatalogo[] = [
  { orden: 1, nombre: 'Antropometría, Signos Vitales y Filiación', keys: ['ANTROPOMETRIA', 'SIGNOS VITALES', 'FILIACION'] },
  { orden: 2, nombre: 'Evaluación Musculoesquelética (R.M. N° 312-2011-MINSA)', keys: ['MUSCULO ESQUELETICO', 'ESQUELETICO', 'MUSCULOESQUELETICO'] },
  { orden: 3, nombre: 'Examen Oftalmológico (Agudeza Visual, Ishihara, Estereopsis)', keys: ['EXAMEN OCULAR', 'AGUDEZA VISUAL', 'ISHIHARA', 'ESTEREOPSIS', 'OFTALMOLOGICO'] },
  { orden: 4, nombre: 'Evaluación Psicológica (RM-312)', keys: ['EXAMEN PSICOLOGICO', 'PSICOLOGICO', 'RM 312', 'PSICOLOGIA'] },
  { orden: 5, nombre: 'Escala de Autoevaluación de Ansiedad y Depresión (EAA Zung)', keys: ['AUTOEVALUACION', 'ANSIEDAD DEPRESION', 'ZUNG', 'EAA ZUNG'] },
  { orden: 6, nombre: 'Grupo Sanguíneo y Factor Rh', keys: ['GRUPO SANGUINEO', 'FACTOR RH', 'SANGUINEO'] },
  { orden: 7, nombre: 'Hemograma Completo', keys: ['HEMOGRAMA', 'HEMOGRAMA COMPLETO'] },
  { orden: 8, nombre: 'Glucosa', keys: ['GLUCOSA'] },
  { orden: 9, nombre: 'Colesterol', keys: ['COLESTEROL'] },
  { orden: 10, nombre: 'Triglicéridos', keys: ['TRIGLICERIDOS', 'TRIGLICERIDO'] },
  { orden: 11, nombre: 'Examen Completo de Orina', keys: ['EXAMEN COMPLETO DE ORINA', 'COMPLETO DE ORINA', 'EXAMEN ORINA'] },
  { orden: 12, nombre: 'Electrocardiograma', keys: ['ELECTROCARDIOGRAMA', 'ELECTRO CARDIOGRAMA'] },
  // Extras frecuentes en EMOs peruanos que también intentamos detectar:
  { orden: 13, nombre: 'Radiografía de Tórax', keys: ['RADIOGRAFIA DE TORAX', 'RX DE TORAX', 'RX TORAX', 'TORAX'] },
  { orden: 14, nombre: 'Audiometría', keys: ['AUDIOMETRIA'] },
  { orden: 15, nombre: 'Espirometría', keys: ['ESPIROMETRIA'] },
  { orden: 16, nombre: 'Perfil Lipídico', keys: ['PERFIL LIPIDICO', 'LIPIDICO'] },
  { orden: 17, nombre: 'Perfil Hepático', keys: ['PERFIL HEPATICO', 'HEPATICO'] },
  { orden: 18, nombre: 'Perfil Renal', keys: ['PERFIL RENAL'] },
  { orden: 19, nombre: 'Coprológico / Coprocultivo', keys: ['COPROLOGICO', 'COPROCULTIVO'] },
  { orden: 20, nombre: 'Urea', keys: ['UREA'] },
  { orden: 21, nombre: 'Creatinina', keys: ['CREATININA'] },
];

function detectarExamenesDesdeTexto(texto: string): PerfilProtocoloExamen[] {
  const lineasNorm = texto
    .split(/\r?\n/)
    .map(normalize)
    .filter((l) => l.length > 0);

  const detectados: PerfilProtocoloExamen[] = [];
  const yaAgregado = new Set<number>();

  for (const item of CATALOGO_EXAMENES) {
    if (yaAgregado.has(item.orden)) continue;
    const maxDist = item.maxDist ?? 3;
    let match = false;
    for (const linea of lineasNorm) {
      for (const k of item.keys) {
        const nk = normalize(k);
        if (contieneKeyword(linea, nk, maxDist)) {
          match = true;
          break;
        }
      }
      if (match) break;
    }
    if (match) {
      yaAgregado.add(item.orden);
      detectados.push({
        texto_origen: item.nombre,
        examen_id: null,
        nombre: item.nombre,
        precio_base: 0,
        precio_propuesto: 0,
      });
    }
  }
  return detectados;
}

/**
 * Detecta nombres de perfiles en el texto OCR. Busca "PROTOCOLO N ...",
 * "PERFIL N: ...", "PUESTO N", "PLAN N", cortando en el siguiente marcador.
 */
function detectarNombresPerfil(texto: string): string[] {
  const nombres = new Set<string>();
  for (const linea of texto.split(/\r?\n/)) {
    const nl = normalize(linea);
    if (!nl) continue;
    // Regex: PROTOCOLO/PERFIL/PUESTO/PLAN + dígitos + hasta 10 tokens que NO
    // vuelvan a empezar con otro marcador.
    const rx =
      /(PROTOCOLO|PERFIL|PUESTO|PLAN)\s*\d+(?:\s+(?!PROTOCOLO|PERFIL|PUESTO|PLAN)[^\s]+){0,10}/gi;
    for (const m of nl.matchAll(rx)) {
      const label = m[0].replace(/\s+/g, ' ').trim();
      if (label.length < 5 || label.length > 60) continue;
      // Excluir falsos positivos evidentes: "PROTOCOLO 1 A 45" quizá quiera decir "≥ 45"
      const cleaned = label
        .replace(/\bA\s*45\s*ANOS?\b/gi, '≥ 45 años')
        .replace(/\bA\s*45\b/gi, '≥ 45');
      nombres.add(cleaned);
    }
  }
  return Array.from(nombres);
}

export interface ParsearOcrOptions {
  sheetName?: string;
  /**
   * Índice de la hoja donde se detectó la imagen (0-based). Se guarda en el
   * PerfilProtocoloPropuesto para consistencia con el pipeline normal.
   */
  sheetIndex?: number;
  /**
   * Tipo de EMO por defecto para los perfiles detectados. Los archivos con
   * tabla como imagen normalmente no traen esta info claramente, así que
   * dejamos `null` (el usuario lo elige en Revisar perfiles).
   */
  tipoEmo?: TipoEmo | null;
}

/**
 * Convierte el texto OCR de una hoja en 1 o más `PerfilProtocoloPropuesto`.
 * Si no hay marcadores de perfil pero sí hay exámenes detectados, devuelve
 * un solo perfil llamado "Perfil detectado por OCR" con esos exámenes.
 */
export function parsearOcrAPerfiles(
  texto: string,
  opts: ParsearOcrOptions = {}
): PerfilProtocoloPropuesto[] {
  const nombresPerfil = detectarNombresPerfil(texto);
  const examenes = detectarExamenesDesdeTexto(texto);

  if (examenes.length === 0 && nombresPerfil.length === 0) return [];

  const sheetName = opts.sheetName ?? 'OCR';
  const sheetIndex = opts.sheetIndex ?? 0;
  const tipoEmo = opts.tipoEmo ?? null;
  const tipoEmoLabel = tipoEmo ? String(tipoEmo) : '';

  const perfiles: PerfilProtocoloPropuesto[] = [];
  if (nombresPerfil.length > 0) {
    for (const nombre of nombresPerfil) {
      perfiles.push({
        key: `ocr:${normalize(nombre)}`,
        sheet_name: sheetName,
        sheet_index: sheetIndex,
        tipo_emo: tipoEmo,
        tipo_emo_label: tipoEmoLabel,
        nombre,
        notas: 'Detectado por reconocimiento óptico (OCR) de una imagen del archivo. Revise los exámenes.',
        examenes: examenes.map((e) => ({ ...e })),
        examenes_sin_match: examenes.length,
        total_precio_base: 0,
        total_precio_archivo: null,
      });
    }
  } else {
    perfiles.push({
      key: 'ocr:perfil-detectado',
      sheet_name: sheetName,
      sheet_index: sheetIndex,
      tipo_emo: tipoEmo,
      tipo_emo_label: tipoEmoLabel,
      nombre: 'Perfil detectado por OCR',
      notas: 'Detectado por reconocimiento óptico (OCR) de una imagen del archivo. Revise nombre y exámenes.',
      examenes,
      examenes_sin_match: examenes.length,
      total_precio_base: 0,
      total_precio_archivo: null,
    });
  }
  return perfiles;
}
