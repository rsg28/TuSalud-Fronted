/**
 * Test ad-hoc para reproducir el archivo CORPORACION PESQUERA INCA:
 * volcamos los perfiles detectados, marcando los vacíos.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { processLoadedExcelWorkbook } from './excelSheetLogsCore';
import { extraerPerfilesProtocoloCotizacion } from './extraerPerfilesProtocoloCotizacion';

const ARCHIVO =
  'C:\\Users\\rgome\\OneDrive\\Desktop\\excel-trials\\CORPORACION PESQUERA INCA S.A.C. - PROTOCOLO SIN PRECIOS (1).xlsx';

describe('pesquera-debug', () => {
  it('volcado de perfiles detectados', async () => {
    if (!fs.existsSync(ARCHIVO)) {
      console.log('Archivo no presente, omitiendo:', ARCHIVO);
      return;
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fs.readFileSync(ARCHIVO) as unknown as ExcelJS.Buffer);
    const sheets = processLoadedExcelWorkbook(wb, { forCotizacionPreview: true });
    console.log(
      '=== Sheets:',
      sheets.map((s) => ({ name: s.sheetName, kind: s.sheetKind, headers: s.headers.length, rows: s.tableRows?.length ?? 0 }))
    );
    const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
    console.log(`=== Total perfiles: ${perfiles.length}`);
    const porSheet = new Map<string, typeof perfiles>();
    for (const p of perfiles) {
      const arr = porSheet.get(p.sheet_name) ?? [];
      arr.push(p);
      porSheet.set(p.sheet_name, arr);
    }
    for (const [sheet, lst] of porSheet) {
      const vacios = lst.filter((p) => p.examenes.length === 0).length;
      console.log(`SHEET: ${sheet}  (${lst.length} perfiles, ${vacios} vacíos)`);
      for (const p of lst) {
        const mark = p.examenes.length === 0 ? '  [VACIO]' : '';
        console.log(`  - [${p.tipo_emo ?? 'OTRO'}] "${p.nombre}" (${p.examenes.length})${mark}`);
      }
    }
    expect(perfiles.length).toBeGreaterThanOrEqual(0);
  });
});
