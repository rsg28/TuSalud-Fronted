/**
 * Datos de ejemplo para la pantalla de sugerencias por perfil EMO.
 * TODO: sustituir por perfiles y exámenes desde API (emo-perfiles / sede).
 */
import type { RecomendacionExamen } from '@/constants/examenesPorActividad';

/** Mismos valores que en pedidos / backend. */
export type EmoTipo = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

export const EMO_TIPOS: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

export const EMO_TIPO_LABELS: Record<EmoTipo, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Visita',
};

export interface PerfilSugerenciaDummy {
  id: string;
  nombre: string;
  descripcion: string;
  icon: string;
  /** Exámenes sugeridos según tipo EMO (dummy; luego vendrá de BD por perfil + tipo). */
  examenesPorTipo: Record<EmoTipo, RecomendacionExamen[]>;
}

export const PERFILES_SUGERENCIAS_DUMMY: PerfilSugerenciaDummy[] = [
  {
    id: 'administrativo',
    nombre: 'Administrativo',
    descripcion: 'Personal de oficina, gestión y atención (ejemplo)',
    icon: 'briefcase-outline',
    examenesPorTipo: {
      PREOC: [
        { nombre: 'Examen médico ocupacional', motivo: 'Línea base al ingreso' },
        { nombre: 'Evaluación oftalmológica', motivo: 'Trabajo con pantallas (VDT)' },
        { nombre: 'Audiometría', motivo: 'Descartar hipoacusia' },
      ],
      ANUAL: [
        { nombre: 'Examen médico ocupacional', motivo: 'Control periódico anual' },
        { nombre: 'Evaluación oftalmológica', motivo: 'Seguimiento visual' },
      ],
      RETIRO: [
        { nombre: 'Examen médico ocupacional', motivo: 'Evaluación de retiro' },
        { nombre: 'Evaluación psicológica', motivo: 'Cierre del vínculo laboral' },
      ],
      VISITA: [
        { nombre: 'Examen médico ocupacional', motivo: 'Visita por cambio de puesto o reubicación' },
      ],
    },
  },
  {
    id: 'operario',
    nombre: 'Operario de planta',
    descripcion: 'Línea de producción y almacén (ejemplo)',
    icon: 'cog-outline',
    examenesPorTipo: {
      PREOC: [
        { nombre: 'Examen médico ocupacional', motivo: 'Aptitud para puesto' },
        { nombre: 'Audiometría', motivo: 'Exposición a ruido industrial' },
        { nombre: 'Espirometría', motivo: 'Agentes respiratorios en ambiente laboral' },
        { nombre: 'Radiografía de tórax', motivo: 'Línea base pulmonar' },
      ],
      ANUAL: [
        { nombre: 'Examen médico ocupacional', motivo: 'Control anual' },
        { nombre: 'Audiometría', motivo: 'Seguimiento auditivo' },
        { nombre: 'Espirometría', motivo: 'Función respiratoria' },
      ],
      RETIRO: [
        { nombre: 'Examen médico ocupacional', motivo: 'Retiro' },
        { nombre: 'Audiometría', motivo: 'Evaluación final de audición' },
        { nombre: 'Espirometría', motivo: 'Evaluación respiratoria' },
      ],
      VISITA: [
        { nombre: 'Examen médico ocupacional', motivo: 'Reubicación o cambio de área' },
        { nombre: 'Audiometría', motivo: 'Control puntual' },
      ],
    },
  },
  {
    id: 'electricista',
    nombre: 'Electricista / alto riesgo',
    descripcion: 'Mantenimiento eléctrico y trabajo energizado (ejemplo)',
    icon: 'flash-outline',
    examenesPorTipo: {
      PREOC: [
        { nombre: 'Examen médico ocupacional', motivo: 'Aptitud para riesgo eléctrico' },
        { nombre: 'Electrocardiograma', motivo: 'Evaluación cardiovascular' },
        { nombre: 'Evaluación psicológica', motivo: 'Concentración y estrés' },
      ],
      ANUAL: [
        { nombre: 'Examen médico ocupacional', motivo: 'Control anual de alto riesgo' },
        { nombre: 'Electrocardiograma', motivo: 'Seguimiento cardíaco' },
      ],
      RETIRO: [
        { nombre: 'Examen médico ocupacional', motivo: 'Retiro de puesto de riesgo' },
        { nombre: 'Electrocardiograma', motivo: 'Evaluación final' },
      ],
      VISITA: [
        { nombre: 'Examen médico ocupacional', motivo: 'Visita por reasignación' },
      ],
    },
  },
];
