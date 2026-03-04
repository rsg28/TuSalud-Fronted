// Exámenes recomendados según la actividad laboral del trabajador
// Basado en normativa de salud ocupacional y riesgos por oficio

export interface RecomendacionExamen {
  nombre: string;
  motivo?: string;
}

export interface ActividadLaboral {
  id: string;
  titulo: string;
  icon: string;
  descripcion: string;
  examenes: RecomendacionExamen[];
}

export const EXAMENES_POR_ACTIVIDAD: ActividadLaboral[] = [
  {
    id: 'altura',
    titulo: 'Trabajadores de altura',
    icon: 'trending-up-outline',
    descripcion: 'Trabajo en andamios, torres, postes o altura geográfica > 2500 msnm',
    examenes: [
      { nombre: 'Evaluación Psicológica', motivo: 'Aptitud para trabajo en altura y manejo del estrés' },
      { nombre: 'Test de somnolencia (Epworth)', motivo: 'Detectar somnolencia que pueda afectar la seguridad' },
      { nombre: 'Altura geográfica / Altura estructural', motivo: 'Evaluación médica específica para trabajo en altura' },
      { nombre: 'Electrocardiograma', motivo: 'Descartar alteraciones cardíacas' },
    ],
  },
  {
    id: 'electrico',
    titulo: 'Trabajadores eléctricos',
    icon: 'flash-outline',
    descripcion: 'Instalación, mantenimiento o manipulación de sistemas eléctricos',
    examenes: [
      { nombre: 'Electrocardiograma', motivo: 'Evaluar condición cardiovascular ante riesgo eléctrico' },
      { nombre: 'Evaluación Psicológica', motivo: 'Concentración y estado mental para trabajo de riesgo' },
      { nombre: 'Hemograma Completo', motivo: 'Estado general de salud' },
    ],
  },
  {
    id: 'maquinaria',
    titulo: 'Operadores de maquinaria pesada',
    icon: 'construct-outline',
    descripcion: 'Conductores de grúas, excavadoras, camiones o equipos pesados',
    examenes: [
      { nombre: 'Evaluación Psicológica', motivo: 'Aptitud para operar maquinaria de riesgo' },
      { nombre: 'Test de somnolencia (Epworth)', motivo: 'Prevenir accidentes por fatiga o somnolencia' },
      { nombre: 'Audiometría', motivo: 'Exposición a ruido en cabina' },
      { nombre: 'Evaluación oftalmológica', motivo: 'Agudeza visual y campo visual' },
    ],
  },
  {
    id: 'ruido',
    titulo: 'Exposición a ruido',
    icon: 'volume-high-outline',
    descripcion: 'Trabajo en ambientes con ruido industrial o maquinaria',
    examenes: [
      { nombre: 'Audiometría', motivo: 'Evaluar capacidad auditiva y detectar hipoacusia' },
      { nombre: 'Otoscopia', motivo: 'Revisión del canal auditivo' },
    ],
  },
  {
    id: 'mineria',
    titulo: 'Minería y construcción',
    icon: 'earth-outline',
    descripcion: 'Trabajo subterráneo, canteras o exposición a polvo/sílice',
    examenes: [
      { nombre: 'Radiografía de Tórax', motivo: 'Detectar neumoconiosis y alteraciones pulmonares' },
      { nombre: 'Espirometría', motivo: 'Función respiratoria' },
      { nombre: 'BK Seriado (esputo)', motivo: 'Detección de tuberculosis' },
      { nombre: 'Hemograma Completo', motivo: 'Estado general' },
    ],
  },
  {
    id: 'minas',
    titulo: 'Trabajo en minas',
    icon: 'hammer-outline',
    descripcion: 'Operaciones mineras subterráneas o a cielo abierto',
    examenes: [
      { nombre: 'Radiografía de Tórax', motivo: 'Detectar neumoconiosis por exposición a polvo mineral' },
      { nombre: 'Espirometría', motivo: 'Función respiratoria y capacidad pulmonar' },
      { nombre: 'BK Seriado (esputo)', motivo: 'Detección de tuberculosis en ambientes cerrados' },
      { nombre: 'Audiometría', motivo: 'Exposición a ruido de maquinaria y explosiones' },
      { nombre: 'Evaluación Psicológica', motivo: 'Aptitud para trabajo en condiciones de estrés y confinamiento' },
      { nombre: 'Hemograma Completo', motivo: 'Estado general y detección de anemia' },
    ],
  },
  {
    id: 'alimentos',
    titulo: 'Manipuladores de alimentos',
    icon: 'restaurant-outline',
    descripcion: 'Cocina, almacén de alimentos o industria alimentaria',
    examenes: [
      { nombre: 'Hemograma Completo', motivo: 'Estado de salud general' },
      { nombre: 'Odontograma', motivo: 'Higiene bucal y caries' },
      { nombre: 'Examen coproparasitológico', motivo: 'Parasitosis intestinal' },
    ],
  },
  {
    id: 'oficina',
    titulo: 'Trabajo con pantallas (VDT)',
    icon: 'desktop-outline',
    descripcion: 'Uso prolongado de computadoras o dispositivos electrónicos',
    examenes: [
      { nombre: 'Evaluación oftalmológica', motivo: 'Fatiga visual y corrección de visión' },
      { nombre: 'Evaluación ergonómica', motivo: 'Postura y prevención de trastornos musculoesqueléticos' },
    ],
  },
  {
    id: 'conductor',
    titulo: 'Conductores de vehículos',
    icon: 'car-outline',
    descripcion: 'Choferes, conductores de transporte público o carga',
    examenes: [
      { nombre: 'Evaluación Psicológica', motivo: 'Aptitud para conducción segura' },
      { nombre: 'Test de somnolencia (Epworth)', motivo: 'Detectar riesgo de somnolencia al volante' },
      { nombre: 'Evaluación oftalmológica', motivo: 'Agudeza visual y campo visual' },
      { nombre: 'Audiometría', motivo: 'Capacidad auditiva' },
    ],
  },
];
