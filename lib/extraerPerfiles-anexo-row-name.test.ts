import { describe, it, expect } from 'vitest';
import { extraerPerfilesProtocoloDesdePdfTablas } from './extraerPerfilesProtocoloCotizacion';
import type { PdfPerfilTabla } from '@/services/api';

/**
 * Regresión: protocolos peruanos (DS-024) donde el NOMBRE del examen
 * comienza con "Anexo 16 ..." (p. ej. "Anexo 16 (Evaluación clínica)",
 * "Anexo 16 A"). Antes, el extractor descartaba esas filas porque la
 * heurística de anclas semánticas confundía "ANEXO 16" con un TÍTULO de
 * sección y partía la tabla, perdiendo las filas. El fix requiere:
 *
 *  1) Que `detectSemanticAnchors` (backend) IGNORE como ancla cualquier
 *     línea que tenga marcas X u otros indicadores de datos en la misma Y.
 *  2) Que `detectarColumnasDescripcionPdf` DESCARTE columnas no-perfil
 *     cuyo valor se repite en todas las filas (header propagado), porque
 *     si no, esas columnas pisan los nombres reales del examen.
 *  3) Que la herencia de plantilla en `extraerPerfilesProtocoloDesdePdfTablas`
 *     conserve los perfiles cuando el `contexto_encima` es continuación
 *     visual de la tabla anterior (no introduce un tipo EMO nuevo).
 */
describe('extraerPerfilesProtocoloDesdePdfTablas — filas que arrancan con "Anexo N"', () => {
  it('mantiene "Anexo 16 ..." como NOMBRE de examen, no como ancla de sección', () => {
    const tablas: PdfPerfilTabla[] = [
      {
        id: 1,
        nombre: 'Tabla 1',
        filas: 5,
        columnas: 5,
        celdas: [
          // Header EMO (R1, R2)
          ['', 'TIPO DE EXAMEN', 'PRE OCUPACIONAL', 'ANUAL', 'RETIRO'],
          ['', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'OPERATIVO', 'OPERATIVO'],
          // Filas de datos cuyo nombre comienza con "Anexo 16"
          ['', 'Anexo 16 (Evaluación clínica)', 'X', 'X', 'X'],
          ['', 'Anexo 16 A', 'X', 'X', ''],
          ['', 'Hemograma', 'X', 'X', 'X'],
        ],
      },
    ];

    const perfiles = extraerPerfilesProtocoloDesdePdfTablas(tablas);
    expect(perfiles.length).toBeGreaterThanOrEqual(3);
    const preocOp = perfiles.find((p) => p.tipo_emo === 'PREOC' && /operativo/i.test(p.nombre));
    const anualOp = perfiles.find((p) => p.tipo_emo === 'ANUAL' && /operativo/i.test(p.nombre));
    const retiroOp = perfiles.find((p) => p.tipo_emo === 'RETIRO' && /operativo/i.test(p.nombre));
    expect(preocOp).toBeTruthy();
    expect(anualOp).toBeTruthy();
    expect(retiroOp).toBeTruthy();
    const nombresPreoc = preocOp!.examenes.map((e) => e.texto_origen);
    const nombresAnual = anualOp!.examenes.map((e) => e.texto_origen);
    const nombresRetiro = retiroOp!.examenes.map((e) => e.texto_origen);
    // PRE OCUPACIONAL y ANUAL operativo: deben incluir ambos Anexo 16.
    expect(nombresPreoc).toContain('Anexo 16 (Evaluación clínica)');
    expect(nombresPreoc).toContain('Anexo 16 A');
    expect(nombresAnual).toContain('Anexo 16 (Evaluación clínica)');
    expect(nombresAnual).toContain('Anexo 16 A');
    // RETIRO sólo tiene Anexo 16 (Evaluación clínica) según las marcas.
    expect(nombresRetiro).toContain('Anexo 16 (Evaluación clínica)');
    expect(nombresRetiro).not.toContain('Anexo 16 A');
    // Y la columna 1 ("GRUPO OCUPACIONAL" propagado) NO debe filtrarse como
    // descripción del examen: ningún examen debe tener texto "GRUPO OCUPACIONAL".
    for (const p of perfiles) {
      for (const ex of p.examenes) {
        expect(ex.texto_origen.toLowerCase()).not.toBe('grupo ocupacional');
      }
    }
  });

  it('no descarta plantilla por continuación visual de la tabla anterior', () => {
    // Cuando el extractor del backend fragmenta una tabla lógica en dos
    // tablas geométricas, la segunda suele venir con `contexto_encima`
    // que arrastra texto del cuerpo de la primera. Antes esto reseteaba
    // la plantilla y producía perfiles duplicados con nombres genéricos
    // ("Perfil PREOC"). Ahora la plantilla se conserva.
    const tablas: PdfPerfilTabla[] = [
      {
        id: 1,
        nombre: 'Tabla 1',
        filas: 3,
        columnas: 4,
        contexto_encima: 'PERFIL TRANSALTISA',
        celdas: [
          ['', 'TIPO DE EXAMEN', 'PRE OCUPACIONAL', 'ANUAL'],
          ['', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'OPERATIVO'],
          ['', 'Hemograma', 'X', 'X'],
        ],
      },
      {
        id: 2,
        nombre: 'Tabla 2',
        filas: 2,
        columnas: 4,
        // Contexto que arrastra texto de la tabla anterior pero NO introduce
        // un tipo EMO nuevo.
        contexto_encima: 'PERFIL TRANSALTISA\nHemograma OPERATIVO OPERATIVO',
        celdas: [
          ['', 'Electrocardiograma', 'X', 'X'],
          ['', 'Glicemia en ayunas', 'X', 'X'],
        ],
      },
    ];
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas(tablas);
    // Sólo deben existir 2 perfiles (PREOC OPERATIVO + ANUAL OPERATIVO), no 4.
    const operativos = perfiles.filter((p) => /operativo/i.test(p.nombre));
    expect(operativos.length).toBe(2);
    const preocOp = perfiles.find((p) => p.tipo_emo === 'PREOC' && /operativo/i.test(p.nombre));
    expect(preocOp).toBeTruthy();
    const nombres = preocOp!.examenes.map((e) => e.texto_origen);
    expect(nombres).toContain('Hemograma');
    expect(nombres).toContain('Electrocardiograma');
    expect(nombres).toContain('Glicemia en ayunas');
  });
});
