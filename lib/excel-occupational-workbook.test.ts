import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { processLoadedExcelWorkbook } from './excelSheetLogsCore';
import { extraerPerfilesProtocoloCotizacion } from './extraerPerfilesProtocoloCotizacion';

/**
 * Integración opcional: exporte la ruta absoluta de un .xlsx de propuesta EMO en
 * `EXCEL_OCCUPATIONAL_XLSX_PATH` (sin paths fijos en el repo).
 */
const xlsxPath = path.resolve((process.env.EXCEL_OCCUPATIONAL_XLSX_PATH ?? '').trim());
const hasFixture = xlsxPath.length > 0 && fs.existsSync(xlsxPath);

describe('Excel propuesta EMO / cotización (workbook)', () => {
  it.skipIf(!hasFixture)(
    'processLoadedExcelWorkbook: detecta tablas y permite crear perfiles sin etiquetas fijas',
    async () => {
      const buf = fs.readFileSync(xlsxPath);
      const wb = new ExcelJS.Workbook();
      // Tipos de `Buffer` (Node vs exceljs) no coinciden en TS; el runtime acepta `Uint8Array`.
      await wb.xlsx.load(new Uint8Array(buf) as never);

      const sheets = processLoadedExcelWorkbook(wb, { forCotizacionPreview: true });
      expect(sheets.length).toBeGreaterThan(0);
      expect(sheets.some((s) => (s.parsedSubTables?.length ?? 0) > 0)).toBe(true);

      const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
      expect(perfiles.length).toBeGreaterThan(0);

      // Validación genérica: el parser debe generar perfiles con al menos un examen
      // y un nombre usable, sin asumir textos específicos del cliente.
      const perfilesConExamenes = perfiles.filter((p) => p.examenes.length > 0);
      expect(perfilesConExamenes.length).toBeGreaterThan(0);
      expect(perfilesConExamenes.every((p) => p.nombre.trim().length > 0)).toBe(true);
      expect(
        perfilesConExamenes.some((p) =>
          p.examenes.some((ex) => ex.nombre.trim().length > 0 || ex.texto_origen.trim().length > 0)
        )
      ).toBe(true);
    }
  );
});
