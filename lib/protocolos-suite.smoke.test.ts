/**
 * Smoke test paramétrico para validar la lectura de tablas y extracción de
 * perfiles sobre archivos reales (Excel y PDF).
 *
 * No se ejecuta automáticamente: cada archivo se incluye sólo si la variable
 * de entorno correspondiente apunta a uno existente. Esto evita meter binarios
 * al repo y permite probar localmente cualquier combinación.
 *
 *   PROTOCOLO_XLSX_PATH      → 1 .xlsx (varios separados por ';')
 *   PROTOCOLO_PDF_PATH       → 1 .pdf  (varios separados por ';')
 *
 * El test reporta: nº de hojas/tablas detectadas y nº de perfiles + exámenes.
 * Asserta condiciones genéricas (al menos un perfil, sin nombres vacíos),
 * sin depender de textos específicos de ningún cliente.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { processLoadedExcelWorkbook } from './excelSheetLogsCore';
import {
  extraerPerfilesProtocoloCotizacion,
  extraerPerfilesProtocoloDesdePdfTablas,
} from './extraerPerfilesProtocoloCotizacion';

type AnyTableExtractor = (buffer: Buffer) => Promise<{
  ok: boolean;
  numpages: number;
  tables: Array<{ id: number; nombre: string; filas: number; columnas: number; celdas: string[][] }>;
}>;

let pdfExtractor: AnyTableExtractor | null = null;
function loadPdfExtractor(): AnyTableExtractor {
  if (pdfExtractor) return pdfExtractor;
  // El extractor vive en el backend; lo cargamos con `require` dinámico
  // (resolvemos la ruta relativa para no acoplar el frontend al backend).
  const backendPath = path.resolve(
    __dirname,
    '..',
    '..',
    'TuSalud-Backend',
    'utils',
    'extractPerfilPdfTablesV2.js'
  );
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require(backendPath) as { extractPerfilPdfTablesFromBuffer: AnyTableExtractor };
  pdfExtractor = mod.extractPerfilPdfTablesFromBuffer;
  return pdfExtractor;
}

function splitPaths(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

const xlsxPaths = splitPaths(process.env.PROTOCOLO_XLSX_PATH).filter((p) => fs.existsSync(p));
const pdfPaths = splitPaths(process.env.PROTOCOLO_PDF_PATH).filter((p) => fs.existsSync(p));

const hasAny = xlsxPaths.length > 0 || pdfPaths.length > 0;

type PerfilProtocoloLike = {
  tipo_emo: string | null;
  nombre: string;
  examenes: Array<{ precio_archivo?: number | null; precio_base?: number }>;
  total_precio_archivo?: number | null;
};

function summarizeMatrix(perfiles: PerfilProtocoloLike[]) {
  const tipos = new Map<string, number>();
  let totalEx = 0;
  let conPrecioArchivo = 0;
  let sinPrecio = 0;
  let sumaPrecioArchivoExamenes = 0;
  let sumaTotalArchivoPerfiles = 0;
  let perfilesConTotalArchivo = 0;
  for (const p of perfiles) {
    tipos.set(p.tipo_emo ?? 'OTRO', (tipos.get(p.tipo_emo ?? 'OTRO') ?? 0) + 1);
    totalEx += p.examenes.length;
    for (const ex of p.examenes) {
      const precio = Number(ex.precio_archivo ?? 0);
      if (precio > 0) {
        conPrecioArchivo += 1;
        sumaPrecioArchivoExamenes += precio;
      } else {
        sinPrecio += 1;
      }
    }
    if (p.total_precio_archivo != null && Number.isFinite(p.total_precio_archivo)) {
      perfilesConTotalArchivo += 1;
      sumaTotalArchivoPerfiles += Number(p.total_precio_archivo);
    }
  }
  return {
    tipos: Object.fromEntries(tipos.entries()),
    totalEx,
    conPrecioArchivo,
    sinPrecio,
    sumaPrecioArchivoExamenes: Math.round(sumaPrecioArchivoExamenes * 100) / 100,
    sumaTotalArchivoPerfiles: Math.round(sumaTotalArchivoPerfiles * 100) / 100,
    perfilesConTotalArchivo,
  };
}

describe('Smoke test — protocolos reales (Excel + PDF)', () => {
  it.skipIf(!hasAny)('puede procesar todos los archivos sin lanzar y produce perfiles', async () => {
    const reporte: Array<{
      archivo: string;
      tipo: 'excel' | 'pdf';
      hojas_o_tablas: number;
      perfiles: number;
      examenes: number;
      tipos: Record<string, number>;
      con_precio_archivo: number;
      sin_precio: number;
      suma_precio_examenes: number;
      suma_total_archivo_perfiles: number;
      perfiles_con_total: number;
      ok: boolean;
      problema?: string;
    }> = [];

    for (const file of xlsxPaths) {
      try {
        const buf = fs.readFileSync(file);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(new Uint8Array(buf) as never);
        const sheets = processLoadedExcelWorkbook(wb, { forCotizacionPreview: true });
        const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
        const r = summarizeMatrix(perfiles);
        reporte.push({
          archivo: path.basename(file),
          tipo: 'excel',
          hojas_o_tablas: sheets.length,
          perfiles: perfiles.length,
          examenes: r.totalEx,
          tipos: r.tipos,
          con_precio_archivo: r.conPrecioArchivo,
          sin_precio: r.sinPrecio,
          suma_precio_examenes: r.sumaPrecioArchivoExamenes,
          suma_total_archivo_perfiles: r.sumaTotalArchivoPerfiles,
          perfiles_con_total: r.perfilesConTotalArchivo,
          ok: perfiles.length > 0 && perfiles.every((p) => p.nombre.trim().length > 0),
          problema: perfiles.length === 0 ? 'sin perfiles detectados' : undefined,
        });
      } catch (e: unknown) {
        reporte.push({
          archivo: path.basename(file),
          tipo: 'excel',
          hojas_o_tablas: 0,
          perfiles: 0,
          examenes: 0,
          tipos: {},
          con_precio_archivo: 0,
          sin_precio: 0,
          suma_precio_examenes: 0,
          suma_total_archivo_perfiles: 0,
          perfiles_con_total: 0,
          ok: false,
          problema: e instanceof Error ? e.message : String(e),
        });
      }
    }

    if (pdfPaths.length > 0) {
      const extractor = loadPdfExtractor();
      for (const file of pdfPaths) {
        try {
          const buf = fs.readFileSync(file);
          const r = await extractor(buf);
          const perfiles = extraerPerfilesProtocoloDesdePdfTablas(r.tables ?? []);
          const s = summarizeMatrix(perfiles);
          reporte.push({
            archivo: path.basename(file),
            tipo: 'pdf',
            hojas_o_tablas: r.tables?.length ?? 0,
            perfiles: perfiles.length,
            examenes: s.totalEx,
            tipos: s.tipos,
            con_precio_archivo: s.conPrecioArchivo,
            sin_precio: s.sinPrecio,
            suma_precio_examenes: s.sumaPrecioArchivoExamenes,
            suma_total_archivo_perfiles: s.sumaTotalArchivoPerfiles,
            perfiles_con_total: s.perfilesConTotalArchivo,
            ok: perfiles.length > 0 && perfiles.every((p) => p.nombre.trim().length > 0),
            problema: perfiles.length === 0 ? 'sin perfiles detectados' : undefined,
          });
        } catch (e: unknown) {
          reporte.push({
            archivo: path.basename(file),
            tipo: 'pdf',
            hojas_o_tablas: 0,
            perfiles: 0,
            examenes: 0,
            tipos: {},
            con_precio_archivo: 0,
            sin_precio: 0,
            suma_precio_examenes: 0,
            suma_total_archivo_perfiles: 0,
            perfiles_con_total: 0,
            ok: false,
            problema: e instanceof Error ? e.message : String(e),
          });
        }
      }
    }

    // Reporte humano legible.
    // eslint-disable-next-line no-console
    console.log('\n┌── REPORTE DE PROTOCOLOS ──');
    for (const r of reporte) {
      const precioInfo =
        r.con_precio_archivo > 0
          ? `precios=${r.con_precio_archivo}/${r.examenes} examenes  Σ S/${r.suma_precio_examenes.toFixed(2)} examenes  Σ S/${r.suma_total_archivo_perfiles.toFixed(2)} totalesPerfiles (${r.perfiles_con_total} perfiles)`
          : `sin precios en archivo`;
      // eslint-disable-next-line no-console
      console.log(
        `│ [${r.tipo.toUpperCase()}] ${r.archivo}\n│    hojas/tablas=${r.hojas_o_tablas}  perfiles=${r.perfiles}  exámenes=${r.examenes}  tipos=${JSON.stringify(r.tipos)}\n│    ${precioInfo}  ok=${r.ok}${r.problema ? `  problema="${r.problema}"` : ''}`
      );
    }
    // eslint-disable-next-line no-console
    console.log('└──');

    // Resumen agregado del flujo cotización (depende de precios).
    const totalArchivos = reporte.length;
    const archivosConPrecios = reporte.filter((r) => r.con_precio_archivo > 0).length;
    const archivosConTotales = reporte.filter((r) => r.perfiles_con_total > 0).length;
    // eslint-disable-next-line no-console
    console.log(
      `\nResumen flujo cotización: ${archivosConPrecios}/${totalArchivos} archivos traen precios por examen, ${archivosConTotales}/${totalArchivos} traen totales por perfil.`
    );

    // Aserciones genéricas: al menos uno OK por tipo si se proporcionó.
    if (xlsxPaths.length > 0) {
      const xlsxOk = reporte.filter((r) => r.tipo === 'excel' && r.ok).length;
      expect(xlsxOk).toBeGreaterThan(0);
    }
    if (pdfPaths.length > 0) {
      const pdfOk = reporte.filter((r) => r.tipo === 'pdf' && r.ok).length;
      expect(pdfOk).toBeGreaterThan(0);
    }
  }, 120000);
});
