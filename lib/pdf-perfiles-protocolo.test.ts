import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extraerPerfilesProtocoloDesdePdfTablas,
} from './extraerPerfilesProtocoloCotizacion';
import type { PdfPerfilTabla } from '@/services/api';
import { detectarTipoEmoDesdeContextoEncimaApilado } from './protocoloSeccionesNumeradas';

/**
 * Tabla representativa con la misma estructura que produce
 * `extractPerfilPdfTablesV2.js`: dos filas de cabecera (nombre + perfil),
 * una fila con los tipos EMO en columnas, y filas de exámenes con marcas.
 */
const TABLA_LIDERMAN_BASICA: PdfPerfilTabla = {
  id: 1,
  nombre: 'Tabla 1',
  filas: 5,
  columnas: 5,
  celdas: [
    ['', '', 'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años', 'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años', 'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años'],
    ['N°', 'EXAMENES MEDICOS A REALIZAR', 'EXAMEN DE INGRESO', 'EXAMEN PERIODICO', 'EXAMEN RETIRO'],
    ['1', 'Evaluación Médica Clínica', 'X', 'X', 'X'],
    ['2', 'EvaluaciónOftalmológica', 'NO INDICA', 'NO INDICA', 'NO INDICA'],
    ['3', 'GRUPO SANGUINEO Y FACTOR RH', 'X', 'NO INDICA', 'NO INDICA'],
  ],
};

const TABLA_DOBLE_HEADER: PdfPerfilTabla = {
  id: 2,
  nombre: 'RED + EKG',
  filas: 6,
  columnas: 5,
  celdas: [
    ['', '', 'RED + EKG', 'RED + EKG', 'RED + EKG'],
    ['', '', 'OPERATIVO BASICO CON OFTALMO BÁSICO', 'OPERATIVO BASICO CON OFTALMO BÁSICO', 'OPERATIVO BASICO CON OFTALMO BÁSICO'],
    ['N°', 'EXAMENES MEDICOS A REALIZAR', 'EXAMEN DE INGRESO', 'EXAMEN PERIODICO', 'EXAMEN RETIRO'],
    ['1', 'Evaluación Médica Clínica', 'X', 'X', 'X'],
    ['2', 'EvaluaciónOftalmológica', 'X', 'X', 'X'],
    ['7', 'GRUPO SANGUINEO Y FACTOR RH', 'X', 'NO INDICA', 'NO INDICA'],
  ],
};

const TABLA_SIN_PERFILES: PdfPerfilTabla = {
  id: 99,
  nombre: 'Datos del documento',
  filas: 3,
  columnas: 2,
  celdas: [
    ['Código', 'P-EMO-01'],
    ['Revisión', '01'],
    ['Vigencia', '2026'],
  ],
};

describe('extraerPerfilesProtocoloDesdePdfTablas (PDF)', () => {
  it('detectarTipoEmoDesdeContextoEncimaApilado prioriza la línea inferior con tipo explícito', () => {
    const d = detectarTipoEmoDesdeContextoEncimaApilado(
      'EXAMEN DE RETIRO\nPREOCUPACIONAL INGRESO'
    );
    expect(d.tipo).toBe('PREOC');
  });

  it('usa `contexto_encima_tipo` para inferir EMO sin arrastrar RETIRO del ancla concatenada', () => {
    const t: PdfPerfilTabla = {
      id: 82,
      nombre: 'X',
      contexto_encima: 'EXAMEN DE RETIRO\nNOTA 1 EXAMENES ADICIONALES',
      contexto_encima_tipo: 'NOTA 1 EXAMENES ADICIONALES OCUPACIONALES',
      filas: 4,
      columnas: 3,
      celdas: [
        ['', 'A', 'B'],
        ['', 'P1', 'P2'],
        ['Hemograma', 'X', 'X'],
        ['Audiometría', 'X', ''],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([t]);
    expect(perfiles.length).toBeGreaterThan(0);
    expect(perfiles.every((p) => p.tipo_emo !== 'RETIRO')).toBe(true);
  });

  it('detecta los 3 tipos EMO (ingreso/periódico/retiro) en una tabla básica', () => {
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([TABLA_LIDERMAN_BASICA]);
    // El RETIRO de la fila 2 está en NO INDICA pero la fila 1 está en X y la 3 también:
    // hay marcas activas, así que el perfil RETIRO debe existir.
    const tipos = perfiles.map((p) => p.tipo_emo).sort();
    expect(tipos).toContain('PREOC');
    expect(tipos).toContain('ANUAL');
    expect(tipos).toContain('RETIRO');
    // Cada perfil debe tener al menos un examen marcado.
    expect(perfiles.every((p) => p.examenes.length > 0)).toBe(true);
    // El nombre del perfil reusa la cabecera superior.
    expect(perfiles.every((p) => p.nombre.includes('OPERATIVO BASICO SIN OFTALMO'))).toBe(true);
  });

  it('combina varias filas de cabecera superior para el nombre del perfil', () => {
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([TABLA_DOBLE_HEADER]);
    expect(perfiles.length).toBeGreaterThan(0);
    expect(
      perfiles.every((p) => p.nombre.includes('RED + EKG') && p.nombre.includes('OPERATIVO BASICO'))
    ).toBe(true);
  });

  it('descarta perfiles sin marcas activas (todas las celdas vacías o NO INDICA)', () => {
    const sinMarcasRetiro: PdfPerfilTabla = {
      id: 3,
      nombre: 'Solo ingreso',
      filas: 4,
      columnas: 4,
      celdas: [
        ['N°', 'EXAMENES MEDICOS A REALIZAR', 'EXAMEN DE INGRESO', 'EXAMEN RETIRO'],
        ['1', 'Hemograma', 'X', 'NO INDICA'],
        ['2', 'Glucosa', 'X', 'NO INDICA'],
        ['3', 'Orina', 'X', ''],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([sinMarcasRetiro]);
    const tipos = perfiles.map((p) => p.tipo_emo);
    expect(tipos).toContain('PREOC');
    expect(tipos).not.toContain('RETIRO');
  });

  it('omite tablas que no tengan columnas tipo EMO (metadatos del documento)', () => {
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([TABLA_SIN_PERFILES]);
    expect(perfiles).toEqual([]);
  });

  it('aplica tipo EMO desde `contexto_encima` cuando va fuera de la rejilla (p. ej. SODEXO)', () => {
    const tablaSodexoLike: PdfPerfilTabla = {
      id: 50,
      nombre: 'Facilities Management',
      filas: 4,
      columnas: 4,
      contexto_encima: 'ANEXO 1\nEXAMEN MÉDICO PREOCUPACIONAL O INGRESO',
      celdas: [
        ['', 'Perfil A', 'Perfil B', 'Perfil C'],
        ['', 'Service Desk', 'Arquitectura', 'Limpieza'],
        ['Hemograma', 'X', 'X', 'X'],
        ['Audiometría', 'X', 'X', 'X'],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([tablaSodexoLike]);
    expect(perfiles.length).toBeGreaterThanOrEqual(2);
    expect(perfiles.every((p) => p.tipo_emo === 'PREOC')).toBe(true);
    expect(
      perfiles.every(
        (p) =>
          p.sheet_name.includes('ANEXO') &&
          (p.sheet_name.includes('PREOCUPACIONAL') || p.sheet_name.includes('INGRESO'))
      )
    ).toBe(true);
  });

  it('usa `contexto_encima` como `sheet_name` y quita #¡REF! del nombre de columna', () => {
    const tablaRefEnHeader: PdfPerfilTabla = {
      id: 60,
      nombre: 'Facilities Mgmt',
      filas: 4,
      columnas: 3,
      contexto_encima: 'EXAMEN MÉDICO ANUAL O PERIODICO',
      celdas: [
        ['', 'Col A', 'Col B'],
        ['', 'Perfil Uno', '#¡REF! · Almacenero'],
        ['Hemograma', 'X', 'X'],
        ['Audiometría', 'X', ''],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([tablaRefEnHeader]);
    expect(perfiles.some((p) => p.sheet_name.includes('ANUAL'))).toBe(true);
    const pColB = perfiles.find((p) => p.nombre.includes('Almacenero'));
    expect(pColB).toBeDefined();
    expect(pColB!.nombre).not.toMatch(/REF/i);
    expect(pColB!.nombre).not.toContain('#¡');
  });

  it('procesa varias tablas y mantiene `sheet_index` consistente', () => {
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([
      TABLA_LIDERMAN_BASICA,
      TABLA_DOBLE_HEADER,
      TABLA_SIN_PERFILES,
    ]);
    expect(perfiles.length).toBeGreaterThan(0);
    const indicesUnicos = new Set(perfiles.map((p) => p.sheet_index));
    expect(indicesUnicos.size).toBeGreaterThanOrEqual(2);
    expect(perfiles.every((p) => p.examenes.length > 0)).toBe(true);
  });
});

/**
 * Integración opcional: si se exporta `PDF_PERFIL_TABLES_JSON_PATH` apuntando
 * a un JSON con la respuesta de `api.importPdfPerfilTablas` (tal como la guarda
 * `scripts/dump-pdf-tables.js`), corre el extractor sobre ese dump real.
 *
 * Ejemplo de dump JSON:
 *   { "numpages": 1, "tables": [ { "id": 1, ..., "celdas": [...] }, ... ] }
 */
const dumpPathRaw = (process.env.PDF_PERFIL_TABLES_JSON_PATH ?? '').trim();
const dumpPath = dumpPathRaw ? path.resolve(dumpPathRaw) : '';
const hasDump =
  dumpPath.length > 0 && fs.existsSync(dumpPath) && fs.statSync(dumpPath).isFile();

describe('extraerPerfilesProtocoloDesdePdfTablas (dump real)', () => {
  it.skipIf(!hasDump)('genera al menos un perfil con exámenes desde un dump real', () => {
    const raw = fs.readFileSync(dumpPath, 'utf8');
    const parsed = JSON.parse(raw) as { tables?: PdfPerfilTabla[] };
    const tablas: PdfPerfilTabla[] = parsed.tables ?? [];
    expect(tablas.length).toBeGreaterThan(0);
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas(tablas);
    expect(perfiles.length).toBeGreaterThan(0);
    expect(perfiles.every((p) => p.examenes.length > 0)).toBe(true);
    expect(perfiles.every((p) => p.nombre.trim().length > 0)).toBe(true);
  });
});
