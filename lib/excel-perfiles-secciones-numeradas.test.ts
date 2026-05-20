/**
 * Tests para el parser de “secciones numeradas verticales” (formato típico
 * de protocolos como LIMTECK), incluyendo notas, sub-grupos y headers
 * combinados (“TIPO + TIPO - NOMBRE”).
 *
 * Los tests construyen `ExcelSheetLog` sintéticos (sin Excel real) para no
 * acoplar las verificaciones a un archivo concreto: probamos los patrones
 * estructurales, no los datos del cliente.
 */
import { describe, expect, it } from 'vitest';
import { extraerPerfilesProtocoloCotizacion } from './extraerPerfilesProtocoloCotizacion';
import type { ExcelSheetLog } from './excelSheetLogsCore';

function fakeSheet(rows: string[][]): ExcelSheetLog {
  return {
    sheetName: 'PROTOCOLO',
    sheetIndex: 0,
    headers: [],
    rows,
    rowBlocks: [],
    tableRows: [],
    sheetKind: 'protocolo',
    nombreCotizacion: null,
    archivoEsCotizacion: false,
  } as unknown as ExcelSheetLog;
}

describe('Secciones numeradas verticales (formato compacto)', () => {
  it('reconoce un título global puro y crea un perfil por cada sub-bloque (con notas)', () => {
    const sheet = fakeSheet([
      ['1', 'TÍTULO GLOBAL', 'TÍTULO GLOBAL'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', 'TRABAJADOR REGULAR (OPERATIVO)', 'TRABAJADOR REGULAR (OPERATIVO)'],
      ['', '* Examen A', 'X'],
      ['', '* Examen B', 'X'],
      ['', '', ''],
      ['', 'OCUPACIONAL ANUAL', 'OCUPACIONAL ANUAL'],
      ['', 'TRABAJADOR REGULAR (ADMINISTRATIVO)', 'TRABAJADOR REGULAR (ADMINISTRATIVO)'],
      ['', '* Examen A', 'X'],
      ['', '* Examen C', 'X'],
      ['', '', ''],
      ['2', 'OTRO TÍTULO', 'OTRO TÍTULO'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen A', 'X'],
    ]);
    const perfiles = extraerPerfilesProtocoloCotizacion([sheet]);
    const nombres = perfiles.map((p) => `${p.tipo_emo}|${p.nombre}|${p.notas ?? ''}`);
    expect(nombres).toEqual(
      expect.arrayContaining([
        'PREOC|TÍTULO GLOBAL|TRABAJADOR REGULAR (OPERATIVO)',
        'ANUAL|TÍTULO GLOBAL|TRABAJADOR REGULAR (ADMINISTRATIVO)',
        'PREOC|OTRO TÍTULO|',
      ])
    );
  });

  it('a partir del separador “TIPO - TÍTULO”, usa el texto post-guión como nombre', () => {
    const sheet = fakeSheet([
      ['1', 'PROTOCOLO A', 'PROTOCOLO A'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
      ['', '', ''],
      ['2', 'PRE OCUPACIONAL INICIO - ESPACIOS CONFINADOS', 'PRE OCUPACIONAL INICIO - ESPACIOS CONFINADOS'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
      ['', '', ''],
      ['', 'OCUPACIONAL PERIODICO ANUAL - ESPACIOS CONFINADOS', 'OCUPACIONAL PERIODICO ANUAL - ESPACIOS CONFINADOS'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 3', 'X'],
    ]);
    const perfiles = extraerPerfilesProtocoloCotizacion([sheet]);
    const espacios = perfiles.filter((p) => p.nombre === 'ESPACIOS CONFINADOS');
    expect(espacios.length).toBe(2);
    expect(espacios.map((p) => p.tipo_emo).sort()).toEqual(['ANUAL', 'PREOC']);
    expect(espacios.every((p) => p.examenes.length >= 2)).toBe(true);
  });

  it('“TIPO + TIPO - NOMBRE” crea un perfil por cada tipo con el mismo nombre', () => {
    const sheet = fakeSheet([
      ['1', 'PROTOCOLO BASE', 'PROTOCOLO BASE'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
      ['', '', ''],
      ['2', 'PRE OCUPACIONAL INICIO + OCUPACIONAL ANUAL - PROTOCOLO HITACHI', 'PRE OCUPACIONAL INICIO + OCUPACIONAL ANUAL - PROTOCOLO HITACHI'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
      ['', '* Examen 3', 'X'],
    ]);
    const perfiles = extraerPerfilesProtocoloCotizacion([sheet]);
    const hitachi = perfiles.filter((p) => p.nombre === 'PROTOCOLO HITACHI');
    expect(hitachi.length).toBe(2);
    expect(hitachi.map((p) => p.tipo_emo).sort()).toEqual(['ANUAL', 'PREOC']);
    expect(hitachi.every((p) => p.examenes.length === 3)).toBe(true);
  });

  it('detecta secciones extra sin número al final de la hoja', () => {
    const sheet = fakeSheet([
      ['1', 'PROTOCOLO X', 'PROTOCOLO X'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
      ['', '', ''],
      ['2', 'PROTOCOLO Y', 'PROTOCOLO Y'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
      ['', '', ''],
      ['', 'EXAMENES PSICOLOGICOS', 'EXAMENES PSICOLOGICOS'],
      ['', '* Test Psico 1', 'X'],
      ['', '* Test Psico 2', 'X'],
      ['', '', ''],
      ['', 'EXAMEN CONDICIONAL', 'EXAMEN CONDICIONAL'],
      ['', '* Electrocardiograma', 'X'],
    ]);
    const perfiles = extraerPerfilesProtocoloCotizacion([sheet]);
    const nombres = perfiles.map((p) => p.nombre);
    expect(nombres).toEqual(expect.arrayContaining(['EXAMENES PSICOLOGICOS', 'EXAMEN CONDICIONAL']));
  });

  it('trata filas “spanned” con bullet como exámenes (no como sub-headers)', () => {
    const sheet = fakeSheet([
      ['1', 'PROTOCOLO Z', 'PROTOCOLO Z'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen Clínico', 'X'],
      ['', '* Examen Oftalmológico:', '* Examen Oftalmológico:'],
      ['', 'Agudeza visual', 'X'],
      ['', 'Test de colores', 'X'],
      ['', '', ''],
      ['2', 'OTRO PROTOCOLO', 'OTRO PROTOCOLO'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
    ]);
    const perfiles = extraerPerfilesProtocoloCotizacion([sheet]);
    const z = perfiles.find((p) => p.nombre === 'PROTOCOLO Z');
    expect(z, 'debe existir un perfil PROTOCOLO Z').toBeTruthy();
    // El “sub-bloque” oftalmológico NO debe formar un perfil separado.
    const oftalmo = perfiles.find((p) => /Oftalmológico/.test(p.nombre));
    expect(oftalmo).toBeUndefined();
    // Y el examen oftalmológico spanned debe estar dentro del perfil principal.
    expect(z!.examenes.some((e) => /Oftalmológico/.test(e.nombre))).toBe(true);
  });

  it('ignora filas de “TOTAL SIN IGV / PRECIO SIN IGV”', () => {
    const sheet = fakeSheet([
      ['1', 'PROTOCOLO Z', 'PROTOCOLO Z'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen 1', 'X'],
      ['', '* Examen 2', 'X'],
      ['', 'TOTAL SIN IGV', '147'],
      ['', '', ''],
      ['2', 'PROTOCOLO Y', 'PROTOCOLO Y'],
      ['', 'PRE OCUPACIONAL INICIO', 'PRE OCUPACIONAL INICIO'],
      ['', '* Examen 1', 'X'],
    ]);
    const perfiles = extraerPerfilesProtocoloCotizacion([sheet]);
    const z = perfiles.find((p) => p.nombre === 'PROTOCOLO Z');
    expect(z, 'debe existir un perfil PROTOCOLO Z').toBeTruthy();
    expect(z!.examenes.some((e) => /TOTAL/i.test(e.nombre))).toBe(false);
  });
});
