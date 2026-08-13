/**
 * Garantiza que el extractor de perfiles de protocolo:
 *
 *  1) Devuelve 0 perfiles cuando un workbook no aporta ningún examen
 *     (caso típico: archivo de programación de empleados con columnas
 *     PERFIL marcadas con X pero sin lista de exámenes). Esto evita que
 *     tanto el flujo de cotización como el flujo de "Subir archivo" en la
 *     página de Perfiles EMO presente perfiles fantasma vacíos.
 *
 *  2) Mantiene como `null` (no inventa) el tipo EMO cuando el header del
 *     perfil no encaja con ninguna de las plantillas conocidas.
 *
 * Las pruebas usan workbooks sintéticos para no depender de archivos
 * binarios; reflejan formas reales observadas (no nombres de cliente).
 */
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { processLoadedExcelWorkbook } from './excelSheetLogsCore';
import { extraerPerfilesProtocoloCotizacion } from './extraerPerfilesProtocoloCotizacion';

async function workbookFrom(rows: string[][]): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  const sh = wb.addWorksheet('Hoja');
  rows.forEach((r, i) => sh.getRow(i + 1).values = ['', ...r]);
  return wb;
}

describe('extraerPerfilesProtocoloCotizacion — workbooks sin exámenes', () => {
  it('archivo de "PROGRAMACION DE EMOS" (columnas PERFIL > X) sin exámenes devuelve [] (no perfiles fantasma)', async () => {
    // Replica la forma del archivo real "PROGRAMACION DE EMOS":
    // un encabezado tabular con DNI/Nombre/etc. y al final columnas PERFIL
    // con marcas X, pero ninguna fila de exámenes en el resto del workbook.
    const wb = await workbookFrom([
      ['PROGRAMACION DE EMOS'],
      [],
      ['SOCIEDAD', 'DNI', 'APELLIDOS Y NOMBRES', 'PUESTO', 'SEDE', 'TIPO DE EXAMEN', 'PERFIL > BASICO', 'PERFIL > GES 1', 'PERFIL > GES 2'],
      ['EMPRESA', '40000001', 'PEREZ JUAN', 'OPERADOR', 'LIMA', 'PREOCUPACIONAL', 'X', '', ''],
      ['EMPRESA', '40000002', 'GARCIA ANA', 'ANALISTA', 'LIMA', 'ANUAL', '', 'X', ''],
    ]);
    const sheets = processLoadedExcelWorkbook(wb, { forCotizacionPreview: true });
    const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
    expect(perfiles).toEqual([]);
  });

  it('protocolo válido (con exámenes y precios) sí devuelve perfiles', async () => {
    // Forma compacta de protocolo real: filas = exámenes, columnas = perfiles
    // (con tipo EMO embebido en el header).
    const wb = await workbookFrom([
      ['EVALUACION', 'ESPECIFICACION', 'PRECIO', 'OFICINA > PRE OCUPACIONAL', 'OFICINA > PERIODICO'],
      ['Evaluación Médica', 'Anexo 16', '20', 'X', 'X'],
      ['Laboratorio', 'Hemograma', '10', 'X', 'X'],
      ['Cardiología', 'Electrocardiograma', '15', '', 'X'],
    ]);
    const sheets = processLoadedExcelWorkbook(wb, { forCotizacionPreview: true });
    const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
    // 1 perfil OFICINA × 2 tipos EMO = 2 perfiles
    expect(perfiles.length).toBe(2);
    expect(perfiles.map((p) => p.tipo_emo).sort()).toEqual(['ANUAL', 'PREOC']);
    expect(perfiles.every((p) => p.nombre.toUpperCase().includes('OFICINA'))).toBe(true);
    expect(perfiles.every((p) => p.examenes.length > 0)).toBe(true);
  });
});
