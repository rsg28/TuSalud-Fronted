import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { processLoadedExcelWorkbook } from './excelSheetLogsCore';
import { extraerPerfilesProtocoloCotizacion } from './extraerPerfilesProtocoloCotizacion';

describe('debug-empty', () => {
  it('inspecciona sheet kind y rowBlocks', async () => {
    const wb = new ExcelJS.Workbook();
    const sh = wb.addWorksheet('Hoja');
    const rows = [
      ['PROGRAMACION DE EMOS'],
      [],
      ['SOCIEDAD', 'DNI', 'APELLIDOS Y NOMBRES', 'PUESTO', 'SEDE', 'TIPO DE EXAMEN', 'PERFIL > BASICO', 'PERFIL > GES 1', 'PERFIL > GES 2'],
      ['EMPRESA', '40000001', 'PEREZ JUAN', 'OPERADOR', 'LIMA', 'PREOCUPACIONAL', 'X', '', ''],
      ['EMPRESA', '40000002', 'GARCIA ANA', 'ANALISTA', 'LIMA', 'ANUAL', '', 'X', ''],
    ];
    rows.forEach((r, i) => (sh.getRow(i + 1).values = ['', ...r]));
    const sheets = processLoadedExcelWorkbook(wb, { forCotizacionPreview: true });
    for (const s of sheets) {
      console.log('SHEET', s.sheetName, 'kind=', s.sheetKind, 'headers=', s.headers);
      console.log('rowBlocks=', JSON.stringify(s.rowBlocks, null, 2));
      console.log('tableRows[0]=', s.tableRows?.[0]);
    }
    const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
    console.log('PERFILES:', JSON.stringify(perfiles, null, 2));
    expect(true).toBe(true);
  });
});
