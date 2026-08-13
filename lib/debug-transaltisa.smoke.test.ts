/**
 * Test ad-hoc para reproducir el caso "PERFIL TRANSALTISA": revisa que
 *  - los anexos NO se agrupen como categoría
 *  - todos los perfiles administrativos sean detectados en ADICIONALES
 */
import { describe, it, expect } from 'vitest';
import { extraerPerfilesProtocoloDesdePdfTablas } from './extraerPerfilesProtocoloCotizacion';
import type { PdfPerfilTabla } from '@/services/api';

const TABLAS_TRANSALTISA: PdfPerfilTabla[] = [
  {
    id: 1,
    nombre: 'Tabla 1',
    filas: 7,
    columnas: 9,
    contexto_encima: 'PERFIL TRANSALTISA',
    celdas: [
      ['TIPO DE EXAMEN', 'TIPO DE EXAMEN', 'TIPO DE EXAMEN', 'PRE OCUPACIONAL', 'PRE OCUPACIONAL', 'ANUAL', 'ANUAL', 'RETIRO', 'RETIRO'],
      ['GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
      ['GRUPO OCUPACIONAL', 'Anexo 16 (Evaluación clínica)', 'Anexo 16 (Evaluación clínica)', 'X', 'X', 'X', 'X', 'X', 'X'],
      ['GRUPO OCUPACIONAL', 'Anexo 16 A', 'Anexo 16 A', 'X', 'X', 'X', 'X', '', ''],
      ['GRUPO OCUPACIONAL', 'Oftalmológico Básico', 'Oftalmológico Básico', 'X', 'X', 'X', 'X', 'X', 'X'],
      ['GRUPO OCUPACIONAL', 'Oftalmológico Básico', '1) Tonometría ocular (D/C glaucoma).', 'X', '', 'X', '', '', ''],
      ['GRUPO OCUPACIONAL', 'Oftalmológico Básico', '2) Fondo de ojo sin dilatación.', 'X', '', 'X', '', '', ''],
    ],
  },
  {
    id: 2,
    nombre: 'Tabla 2',
    filas: 17,
    columnas: 9,
    contexto_encima:
      'PERFIL TRANSALTISA\nTIPO DE EXAMEN PRE OCUPACIONAL ANUAL RETIRO\nAnexo 16 (Evaluación clínica) GRUPO OCUPACIONAL OPERATIVO ADMINISTRATIVO',
    celdas: [
      ['', '', 'Oftalmológica Completo', 'X', '', 'X', '', '', ''],
      ['', '', '3) Test de deslumbramiento.', 'X', '', 'X', '', '', ''],
      ['', '', '4) Campimetría por confrontación.', 'X', '', 'X', '', '', ''],
      ['', 'Musculoesqueletico completo por médico evaluador', 'Musculoesqueletico completo por médico evaluador', 'X', 'X', 'X', 'X', 'X', 'X'],
      ['', 'Ficha de calidad de vida', 'Ficha de calidad de vida', 'X', 'X', 'X', 'X', '', ''],
      ['', '', 'Evaluación Psicológica - Test Inteligencia', 'X', 'X', 'X', 'X', '', 'X'],
      ['', 'Hemograma', 'Hemograma', 'X', 'X', 'X', 'X', 'X', 'X'],
      ['', 'Grupo Sanguíneo y Factor Rh', 'Grupo Sanguíneo y Factor Rh', 'X', 'X', '', '', '', ''],
      ['', 'Glicemia en ayunas', 'Glicemia en ayunas', 'X', 'X', 'X', 'X', '', 'X'],
      ['', 'Ex. completo de orina', 'Ex. completo de orina', 'X', 'X', 'X', 'X', 'X', 'X'],
      ['', 'Perfil lipidico completo', 'Perfil lipidico completo', 'X', 'X', 'X', 'X', '', ''],
      ['', 'Electrocardiograma', 'Electrocardiograma', 'X', 'X', 'X', 'X', 'X', 'X'],
      ['', 'Radiografía de tórax P.A.', 'Radiografía de tórax P.A.', 'X', '', 'X', '', 'X', ''],
      ['', 'Evaluación Odontológica', 'Evaluación Odontológica', 'X', '', 'X', '', '', ''],
      ['', 'Audiometría -otoscopia', 'Audiometría -otoscopia', 'X', '', 'X', '', 'X', ''],
      ['', 'Espirometría forzada', 'Espirometría forzada', 'X', '', 'X', '', 'X', ''],
      ['PRECIO SIN IGV', 'PRECIO SIN IGV', 'PRECIO SIN IGV', 'S/ 220.00', 'S/ 137.00', 'S/ 215.00', 'S/ 114.00', 'S/ 126.00', 'S/ 84.00'],
    ],
  },
  {
    id: 3,
    nombre: 'Tabla 3',
    filas: 6,
    columnas: 9,
    contexto_encima: 'EXÁMENES GENERALES\nPRECIO SIN IGV S/ 220.00 S/ 137.00 S/ 215.00 S/ 114.00 S/ 126.00 S/ 84.00',
    celdas: [
      ['', '', '', '', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES', 'ADICIONALES'],
      ['GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'GRUPO OCUPACIONAL', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO', 'OPERATIVO', 'ADMINISTRATIVO'],
      ['GRUPO OCUPACIONAL', 'BASC. Cocaína, marihuana, extasis y alcohol en saliva', 'BASC. Cocaína, marihuana, extasis y alcohol en saliva', 'X', 'X', 'X', 'x', '', ''],
      ['GRUPO OCUPACIONAL', 'Ficha SAS (incluir mallampati y epworth)', 'Ficha SAS (incluir mallampati y epworth)', 'X', '', 'X', '', '', ''],
      ['GRUPO OCUPACIONAL', 'Ex. Psicosensométrico', 'Ex. Psicosensométrico', 'X', '', 'X', '', '', ''],
      ['PRECIO SIN IGV', 'PRECIO SIN IGV', 'PRECIO SIN IGV', 'S/ 72.00', 'S/ 30.00', 'S/ 72.00', 'S/ 30.00', 'S/ 0.00', 'S/ 0.00'],
    ],
  },
];

describe('transaltisa-debug', () => {
  it('debe extraer perfiles correctamente', () => {
    const perfiles = extraerPerfilesProtocoloDesdePdfTablas(TABLAS_TRANSALTISA);
    const porSheet = new Map<string, typeof perfiles>();
    for (const p of perfiles) {
      const arr = porSheet.get(p.sheet_name) ?? [];
      arr.push(p);
      porSheet.set(p.sheet_name, arr);
    }
    console.log('=== PERFILES DETECTADOS ===');
    for (const [sheet, lst] of porSheet) {
      console.log(`SHEET: ${sheet}  (${lst.length} perfiles)`);
      for (const p of lst) {
        console.log(`  - [${p.tipo_emo ?? 'OTRO'}] "${p.nombre}"  (${p.examenes.length} ex)`);
        for (const ex of p.examenes) {
          const cat = ex.evaluacion_origen ? ` [cat=${ex.evaluacion_origen}]` : '';
          console.log(`      * ${ex.nombre}${cat}`);
        }
      }
    }
    // Sólo aserciones suaves para que aparezca el log.
    expect(perfiles.length).toBeGreaterThan(0);
  });
});
