import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extraerPerfilesProtocoloDesdePdfTablas,
  pdfTituloSeccionDesdeTabla,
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

  it('no trata la columna N° como perfil ocupacional', () => {
    const tabla: PdfPerfilTabla = {
      id: 10,
      nombre: 'RED + EKG',
      filas: 5,
      columnas: 5,
      celdas: [
        ['', '', 'RED + EKG', 'RED + EKG', 'RED + EKG'],
        ['N°', 'EXAMENES MEDICOS A REALIZAR', 'EXAMEN DE INGRESO', 'EXAMEN PERIODICO', 'EXAMEN RETIRO'],
        ['1', 'Evaluación Médica Clínica', 'X', 'X', 'X'],
        ['2', 'Evaluación Musculo - Esquelética', 'X', '', ''],
        ['3', 'Hemograma', 'X', 'X', ''],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([tabla]);
    expect(perfiles.some((p) => /^n\s*[°º]?$/i.test(p.nombre.trim()))).toBe(false);
    expect(perfiles.some((p) => p.nombre === 'N°')).toBe(false);
    expect(perfiles.length).toBeGreaterThan(0);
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

  it('pdfTituloSeccionDesdeTabla ignora empresas/RUC en contexto_encima y usa el banner de la tabla', () => {
    const tabla: PdfPerfilTabla = {
      ...TABLA_DOBLE_HEADER,
      nombre: 'Tabla 1',
      contexto_encima:
        'J&V Resguardo SAC RUC 20100901481\nJ&V Resguardo Selva RUC 20493762789\nLiderman Servicios RUC 20601355761',
    };
    expect(pdfTituloSeccionDesdeTabla(tabla)).toBe('RED + EKG');
  });

  it('pdfTituloSeccionDesdeTabla usa la banda superior de la rejilla y no cabeceras EMO del contexto', () => {
    const tablaPrimeraLiderman: PdfPerfilTabla = {
      id: 1,
      nombre: 'RED + EKG - EXAMEN DE INGRESO EXAMEN PERIODICO EXAMEN RETIRO',
      filas: 6,
      columnas: 4,
      contexto_encima:
        'EXAMEN DE INGRESO\nEXAMEN PERIODICO\nEXAMEN RETIRO\nJ&V Resguardo SAC RUC 20100901481',
      celdas: [
        ['RED + EKG', 'RED + EKG', 'RED + EKG', 'RED + EKG'],
        [
          'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
          'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
          'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
          'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
        ],
        ['EXAMEN DE INGRESO', 'EXAMEN PERIODICO', 'EXAMEN RETIRO', ''],
        ['Evaluación Médica Clínica', 'X', 'X', 'X'],
        ['EvaluaciónOftalmológica', 'NO INDICA', 'NO INDICA', 'NO INDICA'],
        ['GRUPO SANGUINEO Y FACTOR RH', 'X', 'NO INDICA', 'NO INDICA'],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tablaPrimeraLiderman)).toBe('RED + EKG');
  });

  it('Liderman real: si hay banda corta en la rejilla (RED + EKG), gana sobre contexto largo arrastrado', () => {
    const tablaLidermanRealLike: PdfPerfilTabla = {
      id: 2,
      nombre: 'OPERATIVO BASICO CON OFTALMO BÁSICO + EKG mayor igual a 45 años',
      filas: 7,
      columnas: 5,
      contexto_encima:
        'Evaluación Médica Clínica (Antecedentes Ocupacionales)\n' +
        'EXAMEN PSICOLÓGICO (SEGÚN - RM-312) NO INDICA\n' +
        'TOXICOLOGICO (COCAINA Y MARIHUANA) NO INDICA NO INDICA',
      celdas: [
        ['', '', 'RED + EKG', 'RED + EKG', 'RED + EKG'],
        [
          '',
          '',
          'OPERATIVO BASICO CON OFTALMO BÁSICO + EKG mayor igual a 45 años',
          'OPERATIVO BASICO CON OFTALMO BÁSICO + EKG mayor igual a 45 años',
          'OPERATIVO BASICO CON OFTALMO BÁSICO + EKG mayor igual a 45 años',
        ],
        ['N°', 'EXAMENES MEDICOS A REALIZAR', 'EXAMEN DE INGRESO', 'EXAMEN PERIODICO', 'EXAMEN RETIRO'],
        ['1', 'Evaluación Médica Clínica', 'X', 'X', 'X'],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tablaLidermanRealLike)).toBe('RED + EKG');
  });

  it('Liderman real: si no hay banda corta interna, usa banner corto inmediato del contexto (RED + EKG)', () => {
    const tablaLidermanPrimeraLike: PdfPerfilTabla = {
      id: 1,
      nombre: 'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
      filas: 6,
      columnas: 5,
      contexto_encima: 'RED + EKG\nEXAMEN DE INGRESO EXAMEN PERIODICO EXAMEN RETIRO',
      celdas: [
        [
          '',
          '',
          'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
          'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
          'OPERATIVO BASICO SIN OFTALMO + EKG mayor igual a 45 años',
        ],
        ['N°', 'EXAMENES MEDICOS A REALIZAR', 'EXAMEN DE INGRESO', 'EXAMEN PERIODICO', 'EXAMEN RETIRO'],
        ['1', 'Evaluación Médica Clínica', 'X', 'X', 'X'],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tablaLidermanPrimeraLike)).toBe('RED + EKG');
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
    // "ANEXO N" fuera de la rejilla se omite: el título usa sólo la línea
    // descriptiva (p. ej. "EXAMEN MÉDICO PREOCUPACIONAL O INGRESO").
    expect(
      perfiles.every(
        (p) =>
          !/\bANEXO\b/i.test(p.sheet_name) &&
          (p.sheet_name.includes('PREOCUPACIONAL') || p.sheet_name.includes('INGRESO'))
      )
    ).toBe(true);
  });

  it('omite "ANEXO N" del título cuando está fuera de la rejilla (SODEXO tabla 1 vs tabla 2)', () => {
    const tabla1Sodexo: PdfPerfilTabla = {
      id: 70,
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
    const tabla2Sodexo: PdfPerfilTabla = {
      id: 71,
      nombre: 'Facilities Management',
      filas: 4,
      columnas: 4,
      contexto_encima: 'EXAMEN MÉDICO ANUAL O PERIODICO',
      celdas: [
        ['', 'Perfil A', 'Perfil B', 'Perfil C'],
        ['', 'Service Desk', 'Arquitectura', 'Limpieza'],
        ['Hemograma', 'X', 'X', 'X'],
        ['Audiometría', 'X', 'X', 'X'],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tabla1Sodexo)).toBe(
      'EXAMEN MÉDICO PREOCUPACIONAL O INGRESO'
    );
    expect(pdfTituloSeccionDesdeTabla(tabla2Sodexo)).toBe(
      'EXAMEN MÉDICO ANUAL O PERIODICO'
    );
  });

  it('SODEXO: ignora "NOTA N:" y nombre de empresa, usa la línea de protocolo', () => {
    const tablaNestleNota: PdfPerfilTabla = {
      id: 80,
      nombre: 'Tabla',
      filas: 5,
      columnas: 2,
      contexto_encima:
        'NOTA 4:\nEXAMENES ADICIONALES PARA TRABAJOS EN ESPACIOS CONFINADOS\nNESTLE',
      celdas: [
        ['Test psicológico de fobias + espacios confinados + altura (ACROFOBIA)', 'x'],
        ['Perfil lipídico (hdl, ldl, vrlrl, triglicéridos, colesterol)', 'x'],
        ['Concentracion plasmatica de carboxi hemoglobina', 'x'],
        ['Electrocardiograma.', 'x'],
      ],
    };
    const titulo = pdfTituloSeccionDesdeTabla(tablaNestleNota);
    expect(titulo).toBe('EXAMENES ADICIONALES PARA TRABAJOS EN ESPACIOS CONFINADOS');
    expect(titulo).not.toMatch(/NOTA/i);
    expect(titulo).not.toMatch(/NESTLE/i);
  });

  it('SODEXO: tabla sin tipo EMO → 1 perfil "Otros" con el título como nombre', () => {
    const tablaConfinados: PdfPerfilTabla = {
      id: 81,
      nombre: 'Tabla',
      filas: 5,
      columnas: 2,
      contexto_encima:
        'NOTA 4:\nEXAMENES ADICIONALES PARA TRABAJOS EN ESPACIOS CONFINADOS\nNESTLE',
      celdas: [
        ['Test psicológico de fobias + espacios confinados + altura (ACROFOBIA)', 'x'],
        ['Perfil lipídico (hdl, ldl, vrlrl, triglicéridos, colesterol)', 'x'],
        ['Concentracion plasmatica de carboxi hemoglobina', 'x'],
        ['Electrocardiograma.', 'x'],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([tablaConfinados]);
    expect(perfiles.length).toBe(1);
    const p = perfiles[0]!;
    expect(p.tipo_emo).toBeNull();
    expect(p.nombre).toMatch(/ESPACIOS CONFINADOS/i);
    const nombresEx = p.examenes.map((e) => e.nombre);
    expect(nombresEx.some((n) => /ACROFOBIA/i.test(n))).toBe(true);
    expect(nombresEx.some((n) => /Perfil lip/i.test(n))).toBe(true);
    expect(nombresEx.some((n) => /carboxi hemoglobina/i.test(n))).toBe(true);
    expect(nombresEx.some((n) => /Electrocardiograma/i.test(n))).toBe(true);
  });

  it('SODEXO: no usa banderas cortas dentro de la rejilla ("FOOD") cuando hay título fuerte arriba', () => {
    const tablaDrogasChoferes: PdfPerfilTabla = {
      id: 90,
      nombre: 'Tabla',
      filas: 4,
      columnas: 2,
      contexto_encima:
        'CONTROL TRIMESTRAL ALEATOREO DE DROGAS PARA CHOFERES Y CONDUCTORES',
      celdas: [
        ['', 'FOOD'],
        ['Marihuana (THC)', 'x'],
        ['Cocaína', 'x'],
        ['Alcohol etílico', 'x'],
      ],
    };
    const titulo = pdfTituloSeccionDesdeTabla(tablaDrogasChoferes);
    expect(titulo).toBe(
      'CONTROL TRIMESTRAL ALEATOREO DE DROGAS PARA CHOFERES Y CONDUCTORES'
    );
    expect(titulo).not.toMatch(/^FOOD$/i);
  });

  it('SODEXO: ANEXO 02 + CONTROL ANUAL → título sin ANEXO y tipo ANUAL', () => {
    const tablaManipulador: PdfPerfilTabla = {
      id: 82,
      nombre: 'Tabla',
      filas: 6,
      columnas: 2,
      contexto_encima: 'ANEXO 02\nCONTROL ANUAL EXAMEN MANIPULADOR DE ALIMENTOS',
      celdas: [
        ['', 'FOOD'],
        ['', 'Almacenero, Ayudante de cocina'],
        ['Parasitológico seriado (x3)', 'x'],
        ['Coprocultivo', 'x'],
        ['Hisopado Nasofaríngeo', 'x'],
        ['IgM hepatitis A', 'x'],
      ],
    };
    const titulo = pdfTituloSeccionDesdeTabla(tablaManipulador);
    expect(titulo).toBe('CONTROL ANUAL EXAMEN MANIPULADOR DE ALIMENTOS');
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([tablaManipulador]);
    expect(perfiles.length).toBeGreaterThanOrEqual(1);
    expect(perfiles.every((p) => p.tipo_emo === 'ANUAL')).toBe(true);
  });

  it('SODEXO: tabla con dos títulos concatenados a la misma altura → toma el último (CHOFERES Y CONDUCTORES)', () => {
    const tabla4: PdfPerfilTabla = {
      id: 4,
      nombre: 'TODAS LAS AREAS',
      filas: 4,
      columnas: 3,
      contexto_encima:
        'CONTROL ANUAL EXAMEN MANIPULADOR DE ALIMENTOS CONTROL TRIMESTRAL ALEATOREO DE DROGAS PARA CHOFERES Y CONDUCTORES',
      celdas: [
        ['', 'TODAS LAS AREAS', 'TODAS LAS AREAS'],
        ['EXÁMENES PERSONAL', 'CHOFERES Y CONDUCTORES', 'CHOFERES Y CONDUCTORES'],
        ['Toxiscreen (cocaína)', 'x', ''],
        ['Toxiscreen (marihuana)', 'x', ''],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tabla4)).toBe(
      'CONTROL TRIMESTRAL ALEATOREO DE DROGAS PARA CHOFERES Y CONDUCTORES'
    );
  });

  it('SODEXO: PERSONAL DE BASF → solo "EXÁMENES ADICIONALES PARA PERSONAL DE BASF", ignora ruido superior', () => {
    const tablaBasf: PdfPerfilTabla = {
      id: 7,
      nombre: 'Trabajos en altura (encima de 1.8 MT)',
      filas: 3,
      columnas: 3,
      contexto_encima:
        'EXAMEN MÉDICO POST OCUPACIONAL O DE RETIRO EXAMENES CONDICIONALES EXAMENES ESPECIALES POR OPERACIONES\nEXÁMENES ADICIONALES PARA PERSONAL DE BASF',
      contexto_encima_tipo: 'EXÁMENES ADICIONALES PARA PERSONAL DE BASF',
      celdas: [
        ['Trabajos en altura (encima de 1.8 MT)', 'Trabajos en altura (encima de 1.8 MT)', 'Trabajos en altura (encima de 1.8 MT)'],
        ['Electrocardiograma', 'x', ''],
        ['Electroencefalograma', 'x', ''],
      ],
    } as PdfPerfilTabla;
    expect(pdfTituloSeccionDesdeTabla(tablaBasf)).toBe(
      'EXÁMENES ADICIONALES PARA PERSONAL DE BASF'
    );
  });

  it('SODEXO: PERSONAL DE TALMA → toma la línea en MAYÚSCULAS, ignora "Examen toxicológico"', () => {
    const tablaTalma: PdfPerfilTabla = {
      id: 8,
      nombre: 'Tabla 8',
      filas: 3,
      columnas: 3,
      contexto_encima:
        'EXAMENES CONDICIONALES EXAMENES ESPECIALES POR OPERACIONES NOTA 2:\nEXÁMENES ADICIONALES PARA PERSONAL DE TALMA\nExamen toxicológico',
      contexto_encima_tipo:
        'EXÁMENES ADICIONALES PARA PERSONAL DE TALMA\nExamen toxicológico',
      celdas: [
        ['Toxiscreen (Cocaina)', 'x', ''],
        ['Toxiscreen (Marihuana)', 'x', ''],
      ],
    } as PdfPerfilTabla;
    expect(pdfTituloSeccionDesdeTabla(tablaTalma)).toBe(
      'EXÁMENES ADICIONALES PARA PERSONAL DE TALMA'
    );
  });

  it('Transaltisa: TABLA 1 usa "PERFIL TRANSALTISA" del contexto encima limpio', () => {
    const tabla1: PdfPerfilTabla = {
      id: 1,
      nombre: 'Tabla 1',
      filas: 7,
      columnas: 9,
      contexto_encima: 'PERFIL TRANSALTISA',
      celdas: [
        ['TIPO DE EXAMEN', 'TIPO DE EXAMEN', 'TIPO DE EXAMEN', 'PRE OCUPACIONAL', 'PRE OCUPACIONAL', 'ANUAL', 'ANUAL', 'RETIRO', 'RETIRO'],
        ['GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['GRUPO OCUPACIONAL', 'Anexo 16 (Evaluación clínica)', 'Anexo 16 (Evaluación clínica)', 'X', 'X', 'X', 'X', 'X', 'X'],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tabla1)).toBe('PERFIL TRANSALTISA');
  });

  it('Transaltisa: TABLA 3 (ADICIONALES) usa la banda interna aunque el contexto venga contaminado', () => {
    const tabla3: PdfPerfilTabla = {
      id: 3,
      nombre: 'Tabla 3',
      filas: 5,
      columnas: 9,
      contexto_encima:
        'EXÁMENES GENERALES y afectividad- Percepción de riesgo\n' +
        'Hemograma Grupo Sanguíneo y Factor Rh\n' +
        'Perfil lipidico completo: CT, trigliceridos, LDL, VLDL y HDL Electrocardiograma\n' +
        'PRECIO SIN IGV S/ 220.00 S/ 137.00 S/ 215.00 S/ 114.00 S/ 126.00 S/ 84.00',
      celdas: [
        ['', '', '', '', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES'],
        ['GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['GRUPO OCUPACIONAL', 'BASC. Cocaína...', 'BASC. Cocaína...', 'X', 'X', 'X', 'x', '', ''],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tabla3)).toBe('ADICIONALES');
  });

  it('Transaltisa: TABLA 4 (CONDICIONAL) usa la banda interna aunque el contexto venga contaminado', () => {
    const tabla4: PdfPerfilTabla = {
      id: 4,
      nombre: 'Tabla 4',
      filas: 5,
      columnas: 9,
      contexto_encima:
        'Espirometría forzada\n' +
        'PRECIO SIN IGV S/ 220.00 S/ 137.00 S/ 215.00 S/ 114.00 S/ 126.00 S/ 84.00\n' +
        'BASC. Cocaína, marihuana, extasis y alcohol en saliva GRUPO OCUPACIONAL OPERATIVO ADMINISTRATIVO ADICIONALES OPERATIVO ADMINISTRATIVO OPERATIVO ADMINISTRATIVO\n' +
        'Ex. Psicosensométrico\n' +
        'PRECIO SIN IGV S/ 72.00 S/ 30.00 S/ 72.00 S/ 30.00 S/ 0.00 S/ 0.00',
      celdas: [
        ['', '', '', '', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL'],
        ['GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['GRUPO OCUPACIONAL', 'Beta HCG...', 'Beta HCG...', 'X', 'X', 'X', 'X', '', ''],
      ],
    };
    expect(pdfTituloSeccionDesdeTabla(tabla4)).toBe('CONDICIONAL');
  });

  it('mantiene "Anexo 16" como nombre de examen cuando aparece dentro de la rejilla (Transaltisa)', () => {
    const tablaTransaltisa: PdfPerfilTabla = {
      id: 72,
      nombre: 'Personal Operativo',
      filas: 5,
      columnas: 3,
      contexto_encima: 'EXAMEN MÉDICO OCUPACIONAL',
      celdas: [
        ['EXÁMENES', 'INGRESO', 'PERIÓDICO'],
        ['Anexo 16 (Evaluación clínica)', 'X', 'X'],
        ['Anexo 16 A', 'X', 'X'],
        ['Hemograma', 'X', 'X'],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([tablaTransaltisa]);
    expect(perfiles.length).toBeGreaterThan(0);
    const todosLosExamenes = perfiles.flatMap((p) => p.examenes.map((e) => e.nombre));
    expect(todosLosExamenes.some((n) => /anexo\s*16/i.test(n))).toBe(true);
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

  it('Transaltisa: ADICIONALES/CONDICIONAL no heredan PREOC/ANUAL/RETIRO → tipo_emo=null (Otros)', () => {
    const tablaPrincipal: PdfPerfilTabla = {
      id: 10,
      nombre: 'Tabla 1',
      filas: 5,
      columnas: 9,
      contexto_encima: 'PERFIL TRANSALTISA',
      celdas: [
        ['', '', '', 'PRE OCUPACIONAL', 'PRE OCUPACIONAL', 'ANUAL', 'ANUAL', 'RETIRO', 'RETIRO'],
        ['', '', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['', '', 'Hemograma', 'X', 'X', 'X', 'X', 'X', 'X'],
        ['', '', 'Electrocardiograma', 'X', 'X', 'X', 'X', '', ''],
      ],
    };
    const tablaAdicionales: PdfPerfilTabla = {
      id: 11,
      nombre: 'Tabla 3',
      filas: 5,
      columnas: 9,
      contexto_encima: 'ADICIONALES',
      celdas: [
        ['', '', '', '', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES'],
        ['', '', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['', '', 'BASC. Cocaína...', 'X', 'X', 'X', 'X', '', ''],
        ['', '', 'Ficha SAS', 'X', '', 'X', '', '', ''],
      ],
    };
    const tablaCondicional: PdfPerfilTabla = {
      id: 12,
      nombre: 'Tabla 4',
      filas: 5,
      columnas: 9,
      contexto_encima: 'CONDICIONAL',
      celdas: [
        ['', '', '', '', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL'],
        ['', '', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['', '', 'Beta HCG', 'X', 'X', 'X', 'X', '', ''],
        ['', '', 'PSA mayores 45', 'X', 'X', 'X', 'X', '', ''],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([
      tablaPrincipal,
      tablaAdicionales,
      tablaCondicional,
    ]);
    const perfilesAdic = perfiles.filter((p) => p.sheet_name === 'ADICIONALES');
    const perfilesCond = perfiles.filter((p) => p.sheet_name === 'CONDICIONAL');
    expect(perfilesAdic.length).toBeGreaterThan(0);
    expect(perfilesCond.length).toBeGreaterThan(0);
    expect(perfilesAdic.every((p) => p.tipo_emo === null)).toBe(true);
    expect(perfilesCond.every((p) => p.tipo_emo === null)).toBe(true);
    // La tabla principal sí debe traer tipos explícitos.
    const perfilesPrincipal = perfiles.filter((p) => p.sheet_name === 'PERFIL TRANSALTISA');
    expect(perfilesPrincipal.some((p) => p.tipo_emo === 'PREOC')).toBe(true);
    expect(perfilesPrincipal.some((p) => p.tipo_emo === 'ANUAL')).toBe(true);
  });

  it('Transaltisa: cada columna activa de ADICIONALES/CONDICIONAL genera un perfil distinto (key con col idx)', () => {
    const tablaPrincipal: PdfPerfilTabla = {
      id: 20,
      nombre: 'Tabla 1',
      filas: 5,
      columnas: 9,
      contexto_encima: 'PERFIL TRANSALTISA',
      celdas: [
        ['', '', '', 'PRE OCUPACIONAL', 'PRE OCUPACIONAL', 'ANUAL', 'ANUAL', 'RETIRO', 'RETIRO'],
        ['', '', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['', '', 'Hemograma', 'X', 'X', 'X', 'X', 'X', 'X'],
        ['', '', 'Electrocardiograma', 'X', 'X', 'X', 'X', '', ''],
      ],
    };
    const tablaAdicionales: PdfPerfilTabla = {
      id: 21,
      nombre: 'Tabla 3',
      filas: 6,
      columnas: 9,
      contexto_encima: 'ADICIONALES',
      celdas: [
        ['', '', '', '', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES'],
        ['', '', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['', '', 'BASC. Cocaina', 'X', 'X', 'X', 'X', '', ''],
        ['', '', 'Ficha SAS', 'X', '', '', 'X', '', ''],
        ['', '', 'Ex. Psicosensometrico', 'X', '', '', 'X', '', ''],
      ],
    };
    const tablaCondicional: PdfPerfilTabla = {
      id: 22,
      nombre: 'Tabla 4',
      filas: 6,
      columnas: 9,
      contexto_encima: 'CONDICIONAL',
      celdas: [
        ['', '', '', '', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL', 'CONDICIONAL'],
        ['', '', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
        ['', '', 'Beta HCG', 'X', 'X', 'X', 'X', '', ''],
        ['', '', 'Prueba esfuerzo', 'X', 'X', 'X', 'X', '', ''],
        ['', '', 'PSA mayores 45', 'X', 'X', 'X', 'X', '', ''],
      ],
    };
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas([
      tablaPrincipal,
      tablaAdicionales,
      tablaCondicional,
    ]);
    const otrosAdic = perfiles.filter((p) => p.sheet_name === 'ADICIONALES' && p.tipo_emo === null);
    const otrosCond = perfiles.filter((p) => p.sheet_name === 'CONDICIONAL' && p.tipo_emo === null);
    // 4 cols activas en cada tabla (PREOC-OP, PREOC-ADM, ANUAL-OP, ANUAL-ADM);
    // las cols RETIRO no traen marcas → se descartan.
    expect(otrosAdic.length).toBe(4);
    expect(otrosCond.length).toBe(4);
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
