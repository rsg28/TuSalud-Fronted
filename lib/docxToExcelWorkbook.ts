/**
 * Convierte un archivo .docx (Word) que contenga tablas de protocolo/cotización
 * (patrón "DESCRIPCIÓN | PREOCUPACIONAL | PERIÓDICO | RETIRO", tal como el
 * archivo de ANGLO AMERICAN QUELLAVECO) en un `ExcelJS.Workbook` en memoria
 * con una hoja por tabla del documento. De este modo podemos reutilizar todo
 * el pipeline de parseo de Excel (`processLoadedExcelWorkbook` +
 * `extraerPerfilesProtocoloCotizacion`) sin duplicar lógica.
 *
 * Cubierto:
 *   - Múltiples tablas por documento (una hoja por tabla).
 *   - Celdas con múltiples <w:p> / <w:r> (se concatenan con espacio).
 *   - `<w:gridSpan>` (span horizontal): la celda se repite N veces en la fila.
 *   - `<w:vMerge>` (merge vertical): la celda continuada hereda el texto de la
 *     celda "restart" inmediatamente superior en la misma columna.
 *
 * No cubierto (limitaciones aceptables):
 *   - Texto libre entre tablas: se ignora (no forma parte del cuadro).
 *   - Estilos, colores, formato numérico avanzado.
 */
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

interface CeldaDocx {
  texto: string;
  span: number; // gridSpan horizontal (>=1)
  vMerge: 'restart' | 'continue' | null;
}

type FilaDocx = CeldaDocx[];

type TablaDocx = FilaDocx[];

/**
 * Extrae el texto plano de un fragmento XML `<w:tc>...</w:tc>`. Concatena
 * los <w:t> y agrega un espacio entre <w:p> distintos para no pegar palabras
 * de párrafos diferentes.
 */
/**
 * Extrae el texto de un <w:tc>...</w:tc>. Notas:
 *   - `<w:t>` es el "text run" de Word (contiene el texto real). NO confundir
 *     con `<w:tab>`, `<w:tbl>`, `<w:tblPr>`, etc. → el regex exige un carácter
 *     que no sea `[a-zA-Z]` justo después de "w:t" para no matchear parientes.
 *   - Antes de escanear removemos las "propiedades" del párrafo (<w:pPr>...
 *     </w:pPr>) y las del run (<w:rPr>...</w:rPr>) para que no contengan
 *     ningún `<w:t>` residual (algunos plantillas raras los tienen).
 */
function textoDeCelda(tcXml: string): string {
  const limpio = tcXml
    .replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '')
    .replace(/<w:rPr>[\s\S]*?<\/w:rPr>/g, '');
  const partes: string[] = [];
  const paragrafos = limpio.split(/<w:p(?=[\s>])/);
  for (const par of paragrafos) {
    const runs = par.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g) ?? [];
    const trozos: string[] = [];
    for (const run of runs) {
      const m = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/.exec(run);
      if (!m) continue;
      trozos.push(
        (m[1] ?? '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
      );
    }
    if (trozos.length > 0) partes.push(trozos.join(''));
  }
  return partes.join(' ').replace(/\s+/g, ' ').trim();
}

function parsearCelda(tcXml: string): CeldaDocx {
  const texto = textoDeCelda(tcXml);
  const spanMatch = /<w:gridSpan[^>]*w:val="(\d+)"/.exec(tcXml);
  const span = spanMatch ? Math.max(1, parseInt(spanMatch[1]!, 10) || 1) : 1;
  let vMerge: CeldaDocx['vMerge'] = null;
  const vmMatch = /<w:vMerge(\s[^>]*)?\/?>/.exec(tcXml);
  if (vmMatch) {
    const valMatch = /w:val="(restart|continue)"/.exec(vmMatch[1] ?? '');
    vMerge = valMatch ? (valMatch[1] as 'restart' | 'continue') : 'continue';
  }
  return { texto, span, vMerge };
}

function parsearFila(trXml: string): FilaDocx {
  const celdas: FilaDocx = [];
  const tcRegex = /<w:tc>([\s\S]*?)<\/w:tc>/g;
  let m: RegExpExecArray | null;
  while ((m = tcRegex.exec(trXml)) !== null) {
    celdas.push(parsearCelda(m[1] ?? ''));
  }
  return celdas;
}

interface TablaExtraida {
  filas: string[][];
  /** Título contextual que precede a la tabla (p. ej. "PERFIL: ..."), o ''. */
  tituloPrevio: string;
}

/**
 * Devuelve la lista de tablas del documento en orden. Cada tabla es una matriz
 * de celdas ya "resuelta" para gridSpan y vMerge (equivalente a lo que verías
 * si abrieras el documento y copiaras la tabla). Además, para cada tabla se
 * captura el "título previo" — el último párrafo relevante entre la tabla
 * anterior y ésta que contenga "PERFIL", "PROTOCOLO", "PERSONAL", "GRUPO",
 * "PUESTO" u otro marcador típico. Esto ayuda a que la hoja se llame como el
 * perfil real y no "Tabla 1".
 */
function extraerTablas(documentXml: string): TablaExtraida[] {
  // Recolectamos "eventos" (tabla o párrafo con texto) en orden de aparición.
  interface Ev {
    kind: 'tbl' | 'p';
    inicio: number;
    fin: number;
    xml: string;
  }
  const eventos: Ev[] = [];

  const rgTbl = /<w:tbl>([\s\S]*?)<\/w:tbl>/g;
  let m: RegExpExecArray | null;
  while ((m = rgTbl.exec(documentXml)) !== null) {
    eventos.push({ kind: 'tbl', inicio: m.index, fin: m.index + m[0].length, xml: m[1] ?? '' });
  }
  const rgP = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  while ((m = rgP.exec(documentXml)) !== null) {
    // Sólo párrafos que NO estén dentro de una tabla.
    const dentro = eventos.some((e) => e.kind === 'tbl' && m!.index > e.inicio && m!.index < e.fin);
    if (dentro) continue;
    eventos.push({ kind: 'p', inicio: m.index, fin: m.index + m[0].length, xml: m[0] });
  }
  eventos.sort((a, b) => a.inicio - b.inicio);

  const rxTitulo = /(perfil|protocolo|personal|grupo|puesto|cargo|categor[ií]a)\b/i;
  const tablas: TablaExtraida[] = [];
  let tituloPendiente = '';
  for (const ev of eventos) {
    if (ev.kind === 'p') {
      const texto = textoDeCelda(ev.xml);
      if (texto.length > 0 && rxTitulo.test(texto) && texto.length <= 200) {
        tituloPendiente = texto;
      }
      continue;
    }
    // ev.kind === 'tbl'
    const filasRaw: FilaDocx[] = [];
    const rgTr = /<w:tr[\s>][\s\S]*?<\/w:tr>/g;
    let rm: RegExpExecArray | null;
    while ((rm = rgTr.exec(ev.xml)) !== null) {
      filasRaw.push(parsearFila(rm[0]));
    }
    if (filasRaw.length === 0) continue;

    // Resolvemos gridSpan (repetimos celda N veces) y vMerge (heredamos texto
    // de la celda "restart" de la fila anterior en la misma columna).
    const resueltas: string[][] = [];
    const ultimoTextoPorCol = new Map<number, string>();
    for (const fila of filasRaw) {
      const filaOut: string[] = [];
      let colIdx = 0;
      for (const celda of fila) {
        let texto = celda.texto;
        if (celda.vMerge === 'continue') {
          const prev = ultimoTextoPorCol.get(colIdx);
          if (prev !== undefined) texto = prev;
        } else if (celda.vMerge === 'restart') {
          ultimoTextoPorCol.set(colIdx, texto);
        }
        for (let s = 0; s < celda.span; s++) {
          filaOut.push(s === 0 ? texto : '');
          colIdx++;
        }
      }
      resueltas.push(filaOut);
    }
    tablas.push({ filas: resueltas, tituloPrevio: tituloPendiente });
    tituloPendiente = '';
  }
  return tablas;
}

/**
 * Nombre "seguro" para una hoja de Excel (Excel limita a 31 chars y prohíbe
 * ciertos caracteres). Si `preferido` está vacío usa el fallback.
 */
function nombreHojaSeguro(preferido: string, idx: number): string {
  const base = preferido.replace(/[\\/*?:\[\]]/g, ' ').trim();
  const limpio = base.length > 0 ? base.slice(0, 28) : `Tabla ${idx + 1}`;
  return limpio;
}

/**
 * Convierte el buffer de un .docx en un `ExcelJS.Workbook` con una hoja por
 * tabla. Si el docx no contiene tablas, devuelve un workbook vacío (0 hojas).
 */
export async function docxBufferToExcelWorkbook(
  buffer: ArrayBuffer | Uint8Array | Buffer
): Promise<ExcelJS.Workbook> {
  const zip = await JSZip.loadAsync(buffer as unknown as ArrayBuffer);
  const docFile = zip.file('word/document.xml');
  const wb = new ExcelJS.Workbook();
  if (!docFile) return wb;
  const xml = await docFile.async('string');
  const tablas = extraerTablas(xml);
  const nombresUsados = new Set<string>();
  tablas.forEach((t, i) => {
    // Preferimos el título contextual del docx (ej. "PERFIL: PERSONAL
    // ADMINISTRATIVO Y OPERATIVO...") sobre "Tabla N". Se recorta a 28
    // caracteres para respetar el límite de Excel.
    const nombreBase = t.tituloPrevio
      ? t.tituloPrevio.replace(/^perfil\s*:\s*/i, '').replace(/^protocolo\s*:\s*/i, '')
      : `Tabla ${i + 1}`;
    const nombre = nombreHojaSeguro(nombreBase, i);
    let candidato = nombre;
    let suf = 2;
    while (nombresUsados.has(candidato.toLowerCase())) {
      candidato = `${nombre.slice(0, 26)} (${suf++})`;
    }
    nombresUsados.add(candidato.toLowerCase());
    const ws = wb.addWorksheet(candidato);
    t.filas.forEach((fila, ri) => {
      // Excel columnas 1-based.
      fila.forEach((valor, ci) => {
        if (valor === '' || valor == null) return;
        ws.getCell(ri + 1, ci + 1).value = valor;
      });
    });
  });
  return wb;
}

/**
 * Detecta si un archivo (por su nombre) debería tratarse como .docx.
 */
export function esNombreDocx(nombre: string | null | undefined): boolean {
  if (!nombre) return false;
  return /\.docx$/i.test(nombre.trim());
}
