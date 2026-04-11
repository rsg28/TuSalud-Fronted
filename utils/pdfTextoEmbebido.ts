/**
 * Texto extraído de PDF con capa «no OCR» (solo texto embebido).
 * Prepara líneas para `parseEmpleadosFile` / `crearVistaPreviaImportacion`.
 */

const MIN_TEXTO_UTIL = 40;

/**
 * Cabecera TSV alineada con plantillas tipo Hochschild (N°, puesto, perfil, DNI, nombre, EMO, adicionales).
 * El PDF suele listar «puesto» en otro bloque de líneas; intentamos emparejar por orden (ver extraerFilasHochschild).
 */
const HEADER_HOCHSCHILD = [
  'N°',
  'Puesto de trabajo',
  'Perfil',
  'DNI',
  'Nombres Completos',
  'PREOC',
  'ANUAL',
  'RETIRO',
  'VISITA',
  'Evaluaciones adicionales / condicionales',
].join('\t');

type CuatroCeldasEmo = [string, string, string, string];

function padEmo4(marks: string[]): CuatroCeldasEmo {
  const out: string[] = ['', '', '', ''];
  for (let k = 0; k < Math.min(4, marks.length); k++) {
    out[k] = marks[k] ?? '';
  }
  return out as CuatroCeldasEmo;
}

/**
 * Desde la derecha, toma tokens que son solo marca (x/X/✓) como columnas EMO en orden PREOC→VISITA;
 * el resto es nombre.
 */
function separarNombreYMarcasTrasDni(tokens: string[]): { nombreTokens: string[]; marks: string[] } {
  const marks: string[] = [];
  const ts = [...tokens];
  while (ts.length) {
    const last = ts[ts.length - 1] ?? '';
    if (/^[xX✓]$/.test(last)) {
      marks.unshift(ts.pop()!);
      continue;
    }
    // PDF a veces pega la marca al último apellido/nombre: "Lucíax" en vez de "Lucía" + "x"
    const glued = /^(.+)([xX✓])$/u;
    const m = last.match(glued);
    if (m && m[1].length >= 1 && /[a-záéíóúÁÉÍÓÚñÑ]$/u.test(m[1])) {
      ts[ts.length - 1] = m[1];
      marks.unshift(m[2] === '✓' ? '✓' : 'x');
      continue;
    }
    break;
  }
  return { nombreTokens: ts, marks };
}

function filaHochschild10(
  num: string,
  puesto: string,
  perfil: string,
  dni: string,
  nombre: string,
  celdasEmo: CuatroCeldasEmo,
  adicionales: string
): string {
  return [num, puesto, perfil, dni, nombre, ...celdasEmo, adicionales].join('\t');
}

/** Fila de datos: correlativo + palabra de perfil + DNI + resto (nombre/marcas). */
const RE_FILA_HOCHSCHILD =
  /^(\d+)([a-zA-ZáéíóúÁÉÍÓÚñÑ][a-zA-ZáéíóúÁÉÍÓÚñÑ0-9]*)\s+(\d{7,9})(.*)$/i;

/** Fragmentos de nombre rotos por saltos de línea del PDF ("Apellido, Nombre" o líneas sueltas tipo "Martín"). */
function pareceFragmentoNombrePersona(linea: string): boolean {
  const L = linea.trim();
  if (/^[A-Za-zÁÉÍÓÚÑáéíóúñ]+\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+,\s+[A-Za-zÁÉÍÓÚÑ]/.test(L)) return true;
  if (/^[A-Za-zÁÉÍÓÚÑáéíóúñ]+,\s+[A-Za-zÁÉÍÓÚÑ]/.test(L)) return true;
  return false;
}

/** Una palabra suelta que parece profesión (no nombre propio corto). */
function palabraPareceProfesionUnaPalabra(w: string): boolean {
  const t = w.trim();
  if (t.length < 5) return false;
  const low = t.toLowerCase();
  if (/(ista|ólogo|ologo|ógrafo|ografo|grafo|ómetra|ometra|ero|dor|ante|ente|or)$/i.test(t)) return true;
  if (/^(soldador|conductor|electricista|almacenero|operario|vigilante|gerente|supervisor)$/i.test(low)) return true;
  return false;
}

/**
 * El PDF a veces saca el bloque «puesto» en líneas sueltas entre grupos de filas (orden de lectura distinto al visual).
 * Filtramos ruido y fragmentos de nombres; solo líneas con vocabulario típico de cargo o forma de profesión.
 */
function esProbableLineaPuestoTrabajo(linea: string): boolean {
  const L = linea.trim();
  if (L.length < 4 || L.length > 120) return false;
  if (RE_FILA_HOCHSCHILD.test(L)) return false;
  if (/^x$/i.test(L)) return false;
  if (/^\d{1,4}$/.test(L)) return false;
  if (pareceFragmentoNombrePersona(L)) return false;
  const low = L.toLowerCase();
  if (low.startsWith('pd:') || low.startsWith('si su ') || low.startsWith('formato de ')) return false;
  if (low.includes('razon social') || low.includes('ruc:') || low.includes('responsable de')) return false;
  if (low === 'puesto de trabajo' || low.includes('marcar con')) return false;
  if (low.includes('evaluaciones adicionales') && L.length > 35) return false;
  if (/preoc\.?\s*anual|n[°º]?perfil|n[°º]?\s*perfil/i.test(L) && L.length < 80) return false;
  if (/^evaluaciones\s+adicionales/i.test(L)) return false;
  if (low.includes('cumplimiento') && L.length > 80) return false;
  if (low.includes('hochschild') && L.length > 60) return false;
  if ((L.match(/[a-záéíóúñ]/gi) ?? []).length < 3) return false;
  if (/telefono|teléfono|pagos|antes de su|muchas gracias|emo\.?\s*muchas/i.test(low)) return false;

  const palabrasCargo =
    /\b(auxiliar|seguridad|t[ée]cnico|supervisor|electricista|soldador|almacenero|conductor|operario|jefe|industrial|mantenimiento|planta|[áa]rea|soldadura|turno|electricidad)\b/i;
  if (palabrasCargo.test(L)) return true;

  const words = L.split(/\s+/).filter(Boolean);
  if (words.length === 1) return palabraPareceProfesionUnaPalabra(words[0]!);

  return false;
}

/**
 * Une líneas rotas por el PDF: "5" + siguiente línea "prueba 155618461..." → "5prueba 155618461...".
 */
function fusionarLineasHochschildRotas(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^\d{1,4}$/.test(t) && i + 1 < lines.length) {
      const next = lines[i + 1].trim();
      const m = next.match(/^([a-zA-ZáéíóúÁÉÍÓÚñÑ][a-zA-ZáéíóúÁÉÍÓÚñÑ0-9]*)\s+(\d{7,9})(.*)$/i);
      if (m) {
        out.push(`${t}${m[1]} ${m[2]}${m[3] ?? ''}`);
        i++;
        continue;
      }
    }
    out.push(t);
  }
  return out;
}

function terminaConMarcaEmo(rest: string): boolean {
  const toks = rest.trim().split(/\s+/).filter(Boolean);
  if (toks.length === 0) return false;
  const last = toks[toks.length - 1]!;
  if (/^[xX✓]$/.test(last)) return true;
  const glued = /^(.+)([xX✓])$/u.exec(last);
  return Boolean(glued && glued[1].length >= 1 && /[a-záéíóúÁÉÍÓÚñÑ]$/u.test(glued[1]));
}

type FilaEmp = {
  num: string;
  perfil: string;
  dni: string;
  nombre: string;
  emo: CuatroCeldasEmo;
};

/**
 * Extrae filas tipo Hochschild / EMO y, si el PDF listó líneas de puesto en bloques aparte, las alinea por orden.
 */
function extraerFilasHochschild(lines: string[]): string[] {
  const filasEmp: FilaEmp[] = [];
  const puestoOrden: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(RE_FILA_HOCHSCHILD);
    if (!m) {
      if (esProbableLineaPuestoTrabajo(line)) {
        puestoOrden.push(line.trim());
      }
      i++;
      continue;
    }
    const num = m[1];
    const perfil = m[2];
    const dni = m[3];
    const rest = (m[4] || '').trim();

    if (rest.length > 0 && terminaConMarcaEmo(rest)) {
      const toks = rest.split(/\s+/).filter(Boolean);
      const { nombreTokens, marks } = separarNombreYMarcasTrasDni(toks);
      const nombre = nombreTokens.join(' ');
      filasEmp.push({ num, perfil, dni, nombre, emo: padEmo4(marks) });
      i++;
      continue;
    }

    const nameParts: string[] = [];
    if (rest) nameParts.push(rest);
    i++;
    while (i < lines.length) {
      const L = lines[i].trim();
      if (RE_FILA_HOCHSCHILD.test(L.trim())) {
        break;
      }
      // Bloques de «puesto» entre grupos de empleados: no son continuación del nombre.
      if (esProbableLineaPuestoTrabajo(L)) {
        break;
      }
      if (L === 'x' || L === 'X') {
        nameParts.push('x');
        i++;
        break;
      }
      if (terminaConMarcaEmo(L) && L.length > 0) {
        nameParts.push(L);
        i++;
        break;
      }
      nameParts.push(L);
      i++;
    }
    const full = nameParts.join(' ').replace(/\s+/g, ' ').trim();
    const { nombreTokens, marks } = separarNombreYMarcasTrasDni(full.split(/\s+/).filter(Boolean));
    const nombre = nombreTokens.join(' ');
    filasEmp.push({ num, perfil, dni, nombre, emo: padEmo4(marks) });
  }

  const mismoN = puestoOrden.length === filasEmp.length && filasEmp.length > 0;
  return filasEmp.map((r, idx) =>
    filaHochschild10(
      r.num,
      mismoN ? puestoOrden[idx] ?? '' : '',
      r.perfil,
      r.dni,
      r.nombre,
      r.emo,
      ''
    )
  );
}

/**
 * Plantilla Hochschild / similar: cabecera pegada `N°PerfilDNINombres Completos` y filas `Nprueba DNI nombre…x`.
 * Si detecta suficientes filas, devuelve TSV con encabezado reconocible por `parseEmpleadosFile`.
 */
export function transformarPlantillaPdfHochschildEmo(text: string): string | null {
  const raw = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const merged = fusionarLineasHochschildRotas(lines);
  const filas = extraerFilasHochschild(merged);
  if (filas.length < 1) return null;
  return [HEADER_HOCHSCHILD, ...filas].join('\n');
}

/**
 * Normaliza saltos de línea y, por línea, convierte espacios múltiples en tabuladores
 * para que el detector de columnas pueda partir la fila.
 * Si el texto coincide con la plantilla Hochschild (PDF EMO típico), devuelve tabla TSV lista para importar.
 */
const MAX_LOG_FILAS_PDF = 200;

/**
 * Depuración: una traza por fila del texto ya normalizado para importación (encabezado + celdas por columna).
 * Limita filas de datos para no inundar la consola.
 */
export function logPdfTablaParaImportacion(contenidoNormalizado: string): void {
  const isDev =
    typeof __DEV__ !== 'undefined'
      ? __DEV__
      : typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
  if (!isDev) return;

  const lines = contenidoNormalizado
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) {
    console.log('[Import][PDF] Sin líneas tras normalizar.');
    return;
  }

  const useTab = lines[0].includes('\t');
  const delim: '\t' | ',' = useTab ? '\t' : lines[0].split(',').length >= 4 ? ',' : '\t';
  const splitRow = (s: string) => s.split(delim).map((c) => c.trim());
  const header = splitRow(lines[0]);
  console.log('[Import][PDF] Encabezado (columnas):', header);

  const nDatos = Math.min(lines.length - 1, MAX_LOG_FILAS_PDF);
  for (let r = 1; r <= nDatos; r++) {
    const raw = lines[r];
    const cells = splitRow(raw);
    const row: Record<string, string> = {};
    for (let j = 0; j < Math.max(header.length, cells.length); j++) {
      const key = (header[j] && header[j].length > 0 ? header[j] : `col_${j + 1}`) as string;
      row[key] = cells[j] ?? '';
    }
    console.log(`[Import][PDF] Fila ${r} (datos):`, JSON.stringify(row));
  }
  const restantes = lines.length - 1 - nDatos;
  if (restantes > 0) {
    console.log(`[Import][PDF] … ${restantes} fila(s) más omitidas del log (límite ${MAX_LOG_FILAS_PDF}).`);
  }
  if (lines.length === 1) {
    console.log('[Import][PDF] Solo encabezado, sin filas de datos.');
  }
}

export function normalizePdfTextoEmbebidoParaImportacion(text: string): string {
  const hoch = transformarPlantillaPdfHochschildEmo(text);
  const out =
    hoch ??
    text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => {
        const t = line.trim();
        if (!t) return '';
        if (t.includes('\t')) return t;
        const commaCols = t.split(',').length;
        const semiCols = t.split(';').length;
        if (commaCols >= 4 || semiCols >= 4) return t;
        return t.replace(/\s{2,}/g, '\t');
      })
      .join('\n');

  logPdfTablaParaImportacion(out);
  return out;
}

/** True si el texto extraído del PDF parece vacío o inútil para importar (p. ej. solo escaneo sin capa de texto). */
export function pdfTextoEmbebidoEsProbablementeVacio(text: string): boolean {
  const compact = (text || '').replace(/\s/g, '');
  return compact.length < MIN_TEXTO_UTIL;
}
