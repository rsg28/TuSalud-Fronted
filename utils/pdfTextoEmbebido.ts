/**
 * Normalización del texto devuelto por el backend para importación (PDF con texto embebido o imagen vía OCR).
 * Prepara líneas para `parseEmpleadosFile` / `crearVistaPreviaImportacion`.
 */

const MIN_TEXTO_UTIL = 40;

/**
 * No usar `String#trim()` en líneas TSV: borra `\t` iniciales/finales y desplaza columnas cuando N° o celdas finales van vacíos
 * (p. ej. filas `\tPuesto\t…` del TSV sintético OCR). Solo quita CR, BOM y espacios/NBSP en extremos.
 */
export function normalizarLineaTextoImportacion(linea: string): string {
  let s = (linea ?? '').replace(/\r/g, '');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  s = s.replace(/^[ \u00a0]+/u, '');
  s = s.replace(/[ \u00a0]+$/u, '');
  return s;
}

/**
 * Cabecera TSV alineada con plantillas tipo Hochschild (N°, puesto, perfil, DNI, nombre, EMO, adicionales).
 * El PDF suele listar «puesto» en otro bloque de líneas; intentamos emparejar por orden (ver extraerFilasHochschild).
 */
/** Exportado para armar TSV sintético desde OCR sin fila de cabecera legible. */
export const HEADER_HOCHSCHILD = [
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

/**
 * Tras el N° de fila, localiza el DNI como el primer bloque de 7–9 dígitos.
 * Preferimos espacio(s) antes del DNI (p. ej. «prueba 193108353»); si el PDF lo pega («awstas27886866»),
 * tomamos el primer bloque de 7–9 dígitos con fin de token y el perfil es el texto previo con letras.
 */
function partPerfilDniYRestoTrasNumeroFila(tail: string): { perfil: string; dni: string; rest: string } | null {
  const t = tail.trimStart();
  if (!t) return null;
  /** No usar `\b` tras el DNI: entre dígito y letra ambos son «word» en JS y `\b` no corta (p. ej. `048Mendoza`). */
  let im = /\s+(\d{7,9})(?=\D|$)/.exec(t);
  if (im) {
    const perfil = t.slice(0, im.index).trim();
    if (!perfil) return null;
    const dni = im[1]!;
    const rest = t.slice(im.index + im[0].length);
    return { perfil, dni, rest };
  }

  im = /(\d{7,9})(?=\D|$)/.exec(t);
  if (!im) return null;
  const perfil = t.slice(0, im.index).trim();
  if (!perfil || !/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(perfil)) return null;
  const dni = im[1]!;
  const rest = t.slice(im.index + im[0].length);
  return { perfil, dni, rest };
}

function parseLineaFilaHochschild(line: string): { num: string; perfil: string; dni: string; rest: string } | null {
  const m = line.match(/^(\d+)\s*(.*)$/s);
  if (!m) return null;
  const num = m[1]!;
  const parsed = partPerfilDniYRestoTrasNumeroFila(m[2] ?? '');
  if (!parsed) return null;
  return { num, perfil: parsed.perfil, dni: parsed.dni, rest: parsed.rest };
}

function lineaPareceFilaHochschildDatos(line: string): boolean {
  return parseLineaFilaHochschild(line) != null;
}

/**
 * Tras localizar el DNI al inicio de la línea de datos, parte el resto entre perfil (puede ir vacío) y nombre
 * (p. ej. «prueba 1» solo, o «prueba 1Vargas Ramos, …» pegado).
 */
function splitTailPerfilRestoTrasDni(tail: string): { perfil: string; rest: string } {
  const t = tail.trim();
  if (!t) return { perfil: '', rest: '' };

  const nameTwoThenComma =
    /^[A-ZÁÉÍÓÚÑÀ-ÿ][a-záéíóúñÀ-ÿ]*\s+[A-ZÁÉÍÓÚÑÀ-ÿ][a-záéíóúñÀ-ÿ]*\s*,/u;
  if (nameTwoThenComma.test(t)) {
    return { perfil: '', rest: t };
  }

  const gluedPerfilAntesNombre = /^(.+?)(?=[A-ZÁÉÍÓÚÑÀ-ÿ][a-záéíóúñÀ-ÿ]+\s+[A-ZÁÉÍÓÚÑÀ-ÿ][a-záéíóúñÀ-ÿ]+\s*,)/u.exec(t);
  if (gluedPerfilAntesNombre && gluedPerfilAntesNombre[1].trim().length > 0) {
    const pref = gluedPerfilAntesNombre[1].trim();
    if (/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(pref)) {
      const idx = gluedPerfilAntesNombre.index! + gluedPerfilAntesNombre[1].length;
      return { perfil: pref, rest: t.slice(idx) };
    }
  }

  const nameOneThenComma = /^[A-ZÁÉÍÓÚÑÀ-ÿ][a-záéíóúñÀ-ÿ]+\s*,/u;
  if (nameOneThenComma.test(t)) {
    return { perfil: '', rest: t };
  }

  if (!t.includes(',') && t.length > 0 && t.length <= 44 && /[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(t)) {
    return { perfil: t, rest: '' };
  }

  return { perfil: '', rest: t };
}

function parseInicioLineaDniPerfilNombre(line: string): { num: string; dni: string; perfil: string; rest: string } | null {
  const s = line.trim();
  if (!s) return null;

  const tabbed = /^(\d{1,3})\t(\d{7,9})\s*(.*)$/s.exec(s);
  if (tabbed) {
    const tail = (tabbed[3] ?? '').trim();
    const { perfil, rest } = splitTailPerfilRestoTrasDni(tail);
    return { num: tabbed[1]!, dni: tabbed[2]!, perfil, rest };
  }

  const gluedRow = /^(\d{1,2})(\d{8})([\s\S]*)$/s.exec(s);
  if (gluedRow) {
    const rn = parseInt(gluedRow[1]!, 10);
    if (rn >= 1 && rn <= 99) {
      const tailRaw = gluedRow[3] ?? '';
      const tail = tailRaw.trimStart();
      const { perfil, rest } = splitTailPerfilRestoTrasDni(tail);
      return { num: gluedRow[1]!, dni: gluedRow[2]!, perfil, rest };
    }
  }

  const plain8 = /^(\d{8})(?=\s|$|[A-Za-zÀ-ÿ])([\s\S]*)$/s.exec(s);
  if (plain8) {
    const tail = (plain8[2] ?? '').trim();
    const { perfil, rest } = splitTailPerfilRestoTrasDni(tail);
    return { num: '', dni: plain8[1]!, perfil, rest };
  }

  return null;
}

function lineaPareceFilaDniPerfilDatos(line: string): boolean {
  return parseInicioLineaDniPerfilNombre(line) != null;
}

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
  if (lineaPareceFilaHochschildDatos(L)) return false;
  if (lineaPareceFilaDniPerfilDatos(L)) return false;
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
      const pd = partPerfilDniYRestoTrasNumeroFila(next);
      if (pd) {
        out.push(`${t}${pd.perfil} ${pd.dni}${pd.rest}`);
        i++;
        continue;
      }
    }
    out.push(t);
  }
  return out;
}

/**
 * Une correlativo suelto («5») con la línea siguiente parseable como inicio de fila por DNI
 * (`parseInicioLineaDniPerfilNombre`), cuando el PDF parte la fila en dos líneas.
 */
function fusionarLineasCorrelativoYDni(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^\d{1,3}$/.test(t) && i + 1 < lines.length) {
      const next = lines[i + 1].trim();
      if (next && parseInicioLineaDniPerfilNombre(next) != null && !/^\d{1,3}$/.test(next)) {
        out.push(`${t}\t${next}`);
        i++;
        continue;
      }
    }
    out.push(t);
  }
  return out;
}

/** Puntuación simple para elegir entre dos extracciones sin mirar el orden de columnas del PDF. */
function puntuacionFilasExtraidas(filas: string[]): number {
  let score = filas.length * 1000;
  for (const row of filas) {
    const parts = row.split('\t');
    const dni = (parts[3] ?? '').replace(/\D/g, '');
    if (dni.length >= 7 && dni.length <= 9) score += 2;
    const nombre = (parts[4] ?? '').trim();
    if (nombre.length >= 6) score += 1;
  }
  return score;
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
 * Misma idea que `corregirPerfilEmoColumnaSiguientePdf` en importación: el «1» de «prueba 1» a veces queda
 * pegado al DNI (9+ dígitos). Lo aplicamos al armar el TSV para que vista previa y archivo coherente muestren bien.
 */
function corregirPerfilDniPegadosHochschild(perfil: string, dni: string): { perfil: string; dni: string } {
  const base = perfil
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const digits = String(dni ?? '').replace(/\D/g, '');
  if (!base || !/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(base)) {
    return { perfil: base, dni: digits };
  }
  if (digits.length > 8) {
    const rest = digits.slice(1);
    if (/^\d{7,9}$/.test(rest)) {
      return {
        perfil: `${base} ${digits[0]}`.replace(/\s+/g, ' ').trim(),
        dni: rest,
      };
    }
  }
  return { perfil: base, dni: digits };
}

/** Corrige columnas Perfil (índ. 2) y DNI (índ. 3) en cada fila de datos del TSV Hochschild sintético. */
function aplicarCorreccionPerfilDniEnTsvHochschild(tsv: string): string {
  const lines = tsv.split('\n');
  if (lines.length === 0) return tsv;
  if (lines[0]?.trim() !== HEADER_HOCHSCHILD) return tsv;
  const out: string[] = [lines[0]!];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const t = line.trimEnd();
    if (!t.trim()) {
      out.push(line);
      continue;
    }
    if (!t.includes('\t')) {
      out.push(line);
      continue;
    }
    const parts = t.split('\t');
    if (parts.length < 4) {
      out.push(line);
      continue;
    }
    const { perfil, dni } = corregirPerfilDniPegadosHochschild(parts[2] ?? '', parts[3] ?? '');
    parts[2] = perfil;
    parts[3] = dni;
    out.push(parts.join('\t'));
  }
  return out.join('\n');
}

/**
 * Extrae filas tipo Hochschild / EMO y, si el PDF listó líneas de puesto en bloques aparte, las alinea por orden.
 */
function extraerFilasHochschild(lines: string[]): string[] {
  const filasEmp: FilaEmp[] = [];
  const puestoOrden: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = parseLineaFilaHochschild(line);
    if (!m) {
      if (esProbableLineaPuestoTrabajo(line)) {
        puestoOrden.push(line.trim());
      }
      i++;
      continue;
    }
    const { num, perfil, dni, rest: restRaw } = m;
    const rest = restRaw.trim();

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
      if (lineaPareceFilaHochschildDatos(L.trim())) {
        break;
      }
      if (lineaPareceFilaDniPerfilDatos(L.trim())) {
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
  return filasEmp.map((r, idx) => {
    const { perfil, dni } = corregirPerfilDniPegadosHochschild(r.perfil, r.dni);
    return filaHochschild10(
      r.num,
      mismoN ? puestoOrden[idx] ?? '' : '',
      perfil,
      dni,
      r.nombre,
      r.emo,
      ''
    );
  });
}

/** Igual que `extraerFilasHochschild` pero filas reconocidas por `parseInicioLineaDniPerfilNombre` (DNI al inicio del bloque de datos). */
function extraerFilasDniPerfilNombre(lines: string[]): string[] {
  const filasEmp: FilaEmp[] = [];
  const puestoOrden: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = parseInicioLineaDniPerfilNombre(line);
    if (!m) {
      if (esProbableLineaPuestoTrabajo(line)) {
        puestoOrden.push(line.trim());
      }
      i++;
      continue;
    }
    const num = m.num;
    let { perfil, dni, rest: restRaw } = m;
    const rest = restRaw.trim();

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
      if (lineaPareceFilaDniPerfilDatos(L)) {
        break;
      }
      if (lineaPareceFilaHochschildDatos(L)) {
        break;
      }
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
  return filasEmp.map((r, idx) => {
    const { perfil, dni } = corregirPerfilDniPegadosHochschild(r.perfil, r.dni);
    return filaHochschild10(
      r.num,
      mismoN ? puestoOrden[idx] ?? '' : '',
      perfil,
      dni,
      r.nombre,
      r.emo,
      ''
    );
  });
}

/**
 * Si el texto ya es el TSV que generamos (p. ej. `normalize` llamado dos veces: vista previa + parse),
 * no volver a pasar por `extraerFilasHochschild`: reparsearía `1\tPuesto\t…` como línea «espaciada»,
 * mezclaría puesto+perfil y desplazaría DNI/nombre.
 */
function primeraLineaEsEncabezadoHochschildSintetico(lines: string[]): boolean {
  const h = lines[0]?.trim() ?? '';
  return h === HEADER_HOCHSCHILD;
}

/**
 * `.xlsx` → TSV (`excelToCsv`): ancho de línea dominante = misma cantidad de tabulaciones en muchas filas
 * (incluye filas de título con menos columnas: no asumimos que las 4 primeras filas sean la tabla).
 * Criterio puramente estructural. Si esto falla, `transformarPlantillaPdfHochschildEmo` puede reordenar columnas.
 */
function textoPareceTsvExcelPlantillaEmoCompleta(raw: string): boolean {
  const t = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!t.includes('\t')) return false;

  const lineas = t.split('\n').filter((l) => l.trim().length > 0);
  if (lineas.length < 3) return false;

  const tabCounts = lineas.map((l) => (l.match(/\t/g) || []).length);
  /** ≥7 columnas útiles ⇒ al menos 6 tabs (plantillas anchas típicas de lista EMO exportada desde Excel). */
  const MIN_TABS_REJILLA = 6;
  const freq = new Map<number, number>();
  for (const c of tabCounts) {
    if (c >= MIN_TABS_REJILLA) freq.set(c, (freq.get(c) ?? 0) + 1);
  }

  let mejorTabs = -1;
  let mejorN = 0;
  for (const [c, n] of freq) {
    if (n > mejorN || (n === mejorN && c > mejorTabs)) {
      mejorN = n;
      mejorTabs = c;
    }
  }
  if (mejorTabs < MIN_TABS_REJILLA || mejorN < 3) return false;

  let filasDelAnchoDominante = 0;
  for (let i = 0; i < lineas.length; i++) {
    if (tabCounts[i] === mejorTabs && lineas[i].split('\t').length >= 8) filasDelAnchoDominante++;
  }
  return filasDelAnchoDominante >= 3;
}

/**
 * Plantilla tipo EMO Hochschild: intenta dos lecturas de fila (perfil→DNI y DNI→perfil en el texto)
 * y elige la que produce más filas plausibles, sin depender del orden de columnas en el encabezado del PDF.
 */
export function transformarPlantillaPdfHochschildEmo(text: string): string | null {
  const raw = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (textoPareceTsvExcelPlantillaEmoCompleta(raw)) {
    return null;
  }
  const lines = raw
    .split('\n')
    .map((l) => normalizarLineaTextoImportacion(l))
    .filter((l) => l.length > 0);
  if (primeraLineaEsEncabezadoHochschildSintetico(lines)) {
    return null;
  }

  const mergedH = fusionarLineasHochschildRotas(lines);
  const filasH = extraerFilasHochschild(mergedH);
  const mergedD = fusionarLineasCorrelativoYDni(lines);
  const filasD = extraerFilasDniPerfilNombre(mergedD);

  const scoreH = puntuacionFilasExtraidas(filasH);
  const scoreD = puntuacionFilasExtraidas(filasD);
  const elegirD = scoreD > scoreH;
  const filas = elegirD ? filasD : filasH;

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
  if (typeof process !== 'undefined' && process.env?.VITEST) return;
  const isDev =
    typeof __DEV__ !== 'undefined'
      ? __DEV__
      : typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
  if (!isDev) return;

  const lines = contenidoNormalizado
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => normalizarLineaTextoImportacion(l))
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
        const t = normalizarLineaTextoImportacion(line);
        if (!t) return '';
        if (t.includes('\t')) return t;
        const commaCols = t.split(',').length;
        const semiCols = t.split(';').length;
        if (commaCols >= 4 || semiCols >= 4) return t;
        return t.replace(/\s{2,}/g, '\t');
      })
      .join('\n');

  const outCorregido =
    out.split('\n')[0]?.trim() === HEADER_HOCHSCHILD ? aplicarCorreccionPerfilDniEnTsvHochschild(out) : out;
  logPdfTablaParaImportacion(outCorregido);
  return outCorregido;
}

/** True si el texto extraído del PDF parece vacío o inútil para importar (p. ej. solo escaneo sin capa de texto). */
export function pdfTextoEmbebidoEsProbablementeVacio(text: string): boolean {
  const compact = (text || '').replace(/\s/g, '');
  return compact.length < MIN_TEXTO_UTIL;
}
