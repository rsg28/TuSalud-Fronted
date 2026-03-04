// Precios de exámenes por sede - Tu Salud (solo exámenes, no evaluaciones)

export interface ExamenPrecio {
  id: number;
  nombre: string;
  categoria: string;
  precio: number;
}

export interface SedeExamenes {
  id: string;
  nombre: string;
  examenes: ExamenPrecio[];
}

export const PRECIOS_EXAMENES_POR_SEDE: SedeExamenes[] = [
  {
    id: 'examenes-tusalud',
    nombre: 'Lista de Exámenes Tu Salud',
    examenes: [
      { id: 45, nombre: 'ANEXO 16 A - ALTURA GEOGRÁFICA > 2500 MSNM', categoria: 'EVALUACION MEDICA OCUPACIONAL', precio: 8 },
      { id: 172, nombre: 'ALTURA ESTRUCTURAL MAYOR 1.8 M DE ALTURA', categoria: 'EVALUACION MEDICA OCUPACIONAL', precio: 8 },
      { id: 362, nombre: 'Test de somnolencia de EPTWORTH', categoria: 'EVALUACIÓN PSICOLÓGICA', precio: 8 },
    ],
  },
  {
    id: 'lab-tusalud',
    nombre: 'Lista de Laboratorio Tu Salud',
    examenes: [
      { id: 138, nombre: 'Calcio en orina', categoria: 'LABORATORIO', precio: 9 },
      { id: 142, nombre: 'Ganmaglutamil transpeptidasa (GGTP)', categoria: 'LABORATORIO', precio: 9 },
      { id: 152, nombre: 'Fibrinógeno', categoria: 'LABORATORIO', precio: 9 },
    ],
  },
  {
    id: 'lab-munoz',
    nombre: 'Lista de Laboratorio Muñoz',
    examenes: [
      { id: 318, nombre: 'BK SERIADO (ESPUTO)', categoria: 'LABORATORIO', precio: 9 },
      { id: 432, nombre: 'MOLECULAR PCR - SARS COV-2 (COVID-19)', categoria: 'LABORATORIO', precio: 80 },
      { id: 446, nombre: 'Carboxihemoglobina', categoria: 'LABORATORIO', precio: 80 },
    ],
  },
];

export const TODOS_LOS_EXAMENES: ExamenPrecio[] = PRECIOS_EXAMENES_POR_SEDE.flatMap((s) => s.examenes);
