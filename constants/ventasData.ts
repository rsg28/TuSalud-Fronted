// Datos dummy para flujo Vendedor-Cliente

export type EstadoPedido =
  | 'PENDIENTE'
  | 'ESPERA_COTIZACION'
  | 'LISTO_PARA_COTIZACION'
  | 'FALTA_APROBAR_COTIZACION'
  | 'COTIZACION_APROBADA'
  | 'FALTA_PAGO_FACTURA'
  | 'COTIZACION_RECHAZADA'
  | 'FACTURADO'
  | 'COMPLETADO'
  | 'CANCELADO';

export interface Pedido {
  id: number;
  numero_pedido: string;
  cliente_id: number;
  cliente_nombre: string;
  cliente_ruc?: string;
  fecha_creacion: string;
  estado: EstadoPedido;
  total_empleados: number;
  examenes: { id: number; nombre: string; cantidad: number; precio_base: number }[];
  cotizacion_id?: number;
  cotizacion_numero?: string;
  factura_id?: number;
  factura_numero?: string;
}

export type CreadorCotizacion = 'VENDEDOR' | 'CLIENTE';

/**
 * Item de cotización (modelo HÍBRIDO):
 *  - tipo_item = 'EXAMEN' → examen_id NOT NULL
 *  - tipo_item = 'PERFIL' → perfil_id + tipo_emo NOT NULL
 *
 * Para retrocompatibilidad, `examen_id` queda como número opcional/nullable.
 */
export interface CotizacionItemView {
  /** id de fila en BD si aplica. */
  id?: number;
  tipo_item?: 'PERFIL' | 'EXAMEN';
  perfil_id?: number | null;
  tipo_emo?: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null;
  examen_id?: number | null;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  variacion_pct: number;
  perfil_nombre?: string | null;
  examen_nombre?: string | null;
  nombre_cliente_protocolo?: string;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null;
}

export interface Cotizacion {
  id: number;
  numero_cotizacion: string;
  pedido_id: number;
  pedido_numero: string;
  cliente_nombre: string;
  fecha: string;
  /** Momento exacto de creación en BD (`cotizaciones.created_at`). */
  created_at?: string | null;
  estado: 'BORRADOR' | 'ENVIADA' | 'ENVIADA_AL_CLIENTE' | 'ENVIADA_AL_MANAGER' | 'APROBADA_POR_MANAGER' | 'APROBADA' | 'RECHAZADA';
  items: CotizacionItemView[];
  total: number;
  solicitud_manager_pendiente?: boolean;
  mensaje_rechazo?: string;
  /** Quién creó la cotización. Por defecto VENDEDOR (retrocompatibilidad). */
  creador_tipo?: CreadorCotizacion;
  /** Si es complementaria (exámenes adicionales), apunta a la cotización base aprobada. */
  cotizacion_base_id?: number;
  es_complementaria?: boolean;
  /** Snapshot wizard v2 (cotización complementaria). */
  wizard_snapshot_json?: unknown;
  /** Notas del manager para el cliente (visible al aprobar/revisar). */
  notas_manager?: string;
}

export interface Factura {
  id: number;
  numero_factura: string;
  pedido_id: number;
  pedido_numero: string;
  cotizacion_numero: string;
  cliente_nombre: string;
  fecha: string;
  /** Momento exacto de creación en BD (`facturas.created_at`). */
  created_at?: string | null;
  estado: 'PENDIENTE' | 'PAGADA';
  total: number;
}

export interface HistorialItem {
  id: number;
  fecha: string;
  tipo: 'CREACION' | 'COTIZACION_ENVIADA' | 'COTIZACION_APROBADA' | 'COTIZACION_RECHAZADA' | 'SOLICITUD_MANAGER' | 'PRECIO_APROBADO' | 'FACTURA_EMITIDA' | 'PAGO_RECIBIDO' | 'COTIZACION_ELIMINADA';
  descripcion: string;
  usuario?: string;
  valor_anterior?: number;
  valor_nuevo?: number;
  atendidos?: number;
  no_atendidos?: number;
}

export const PRECIOS_BASE = [
  { id: 1, nombre: 'Hemograma Completo', precio: 25 },
  { id: 2, nombre: 'Odontograma', precio: 20 },
  { id: 3, nombre: 'Electrocardiograma', precio: 35 },
  { id: 4, nombre: 'Radiografía de Tórax', precio: 45 },
  { id: 5, nombre: 'Audiometría', precio: 30 },
  { id: 6, nombre: 'Evaluación Psicológica', precio: 50 },
  { id: 7, nombre: 'Espirometría', precio: 28 },
  { id: 8, nombre: 'Examen de Orina', precio: 15 },
  { id: 9, nombre: 'Perfil Lipídico', precio: 42 },
  { id: 10, nombre: 'Glucosa en Sangre', precio: 12 },
  { id: 11, nombre: 'Creatinina', precio: 18 },
  { id: 12, nombre: 'Ácido Úrico', precio: 16 },
  { id: 13, nombre: 'Prueba de Esfuerzo', precio: 55 },
  { id: 14, nombre: 'Fondo de Ojo', precio: 38 },
  { id: 15, nombre: 'Test de Ishihara', precio: 22 },
  { id: 16, nombre: 'Radiografía Lumbar', precio: 50 },
  { id: 17, nombre: 'Ecografía Abdominal', precio: 65 },
  { id: 18, nombre: 'Test de Alcohol y Drogas', precio: 35 },
  { id: 19, nombre: 'Examen de Heces', precio: 20 },
  { id: 20, nombre: 'Panel Tiroideo', precio: 48 },
];

export const CLIENTES = [
  { id: 1, nombre: 'Empresa ABC S.A.', ruc: '20100000001' },
  { id: 2, nombre: 'Corporación XYZ', ruc: '20100000002' },
  { id: 3, nombre: 'Minera del Sur S.A.C.', ruc: '20100000003' },
];

export const PEDIDOS_DUMMY: Pedido[] = [
  {
    id: 1,
    numero_pedido: 'PED-2025-000001',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    cliente_ruc: '20100000001',
    fecha_creacion: '2025-01-28',
    estado: 'FALTA_APROBAR_COTIZACION',
    total_empleados: 15,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 15, precio_base: 25 },
      { id: 2, nombre: 'Odontograma', cantidad: 15, precio_base: 20 },
    ],
    cotizacion_id: 1,
    cotizacion_numero: 'COT-2025-000001',
  },
  {
    id: 2,
    numero_pedido: 'PED-2025-000002',
    cliente_id: 2,
    cliente_nombre: 'Corporación XYZ',
    fecha_creacion: '2025-01-27',
    estado: 'COTIZACION_APROBADA',
    total_empleados: 25,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 25, precio_base: 25 },
      { id: 3, nombre: 'Electrocardiograma', cantidad: 25, precio_base: 35 },
    ],
    cotizacion_id: 2,
    cotizacion_numero: 'COT-2025-000002',
  },
  {
    id: 3,
    numero_pedido: 'PED-2025-000003',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    fecha_creacion: '2025-01-25',
    estado: 'FALTA_PAGO_FACTURA',
    total_empleados: 50,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 50, precio_base: 25 },
      { id: 4, nombre: 'Radiografía de Tórax', cantidad: 50, precio_base: 45 },
    ],
    cotizacion_id: 3,
    cotizacion_numero: 'COT-2025-000003',
    factura_id: 1,
    factura_numero: 'FAC-2025-000003',
  },
  {
    id: 4,
    numero_pedido: 'PED-2025-000004',
    cliente_id: 3,
    cliente_nombre: 'Minera del Sur S.A.C.',
    fecha_creacion: '2025-01-20',
    estado: 'PENDIENTE',
    total_empleados: 80,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 80, precio_base: 25 },
      { id: 2, nombre: 'Odontograma', cantidad: 80, precio_base: 20 },
      { id: 3, nombre: 'Electrocardiograma', cantidad: 80, precio_base: 35 },
      { id: 4, nombre: 'Radiografía de Tórax', cantidad: 80, precio_base: 45 },
      { id: 5, nombre: 'Audiometría', cantidad: 80, precio_base: 30 },
      { id: 6, nombre: 'Evaluación Psicológica', cantidad: 80, precio_base: 50 },
      { id: 7, nombre: 'Espirometría', cantidad: 80, precio_base: 28 },
      { id: 8, nombre: 'Examen de Orina', cantidad: 80, precio_base: 15 },
      { id: 9, nombre: 'Perfil Lipídico', cantidad: 80, precio_base: 42 },
      { id: 10, nombre: 'Glucosa en Sangre', cantidad: 80, precio_base: 12 },
      { id: 11, nombre: 'Creatinina', cantidad: 80, precio_base: 18 },
      { id: 12, nombre: 'Ácido Úrico', cantidad: 80, precio_base: 16 },
      { id: 13, nombre: 'Prueba de Esfuerzo', cantidad: 80, precio_base: 55 },
      { id: 14, nombre: 'Fondo de Ojo', cantidad: 80, precio_base: 38 },
      { id: 15, nombre: 'Test de Ishihara', cantidad: 80, precio_base: 22 },
      { id: 16, nombre: 'Radiografía Lumbar', cantidad: 80, precio_base: 50 },
      { id: 17, nombre: 'Ecografía Abdominal', cantidad: 80, precio_base: 65 },
      { id: 18, nombre: 'Test de Alcohol y Drogas', cantidad: 80, precio_base: 35 },
      { id: 19, nombre: 'Examen de Heces', cantidad: 80, precio_base: 20 },
      { id: 20, nombre: 'Panel Tiroideo', cantidad: 80, precio_base: 48 },
    ],
  },
  {
    id: 5,
    numero_pedido: 'PED-2025-000005',
    cliente_id: 2,
    cliente_nombre: 'Corporación XYZ',
    fecha_creacion: '2025-01-29',
    estado: 'COTIZACION_RECHAZADA',
    total_empleados: 10,
    examenes: [
      { id: 2, nombre: 'Odontograma', cantidad: 10, precio_base: 20 },
      { id: 6, nombre: 'Evaluación Psicológica', cantidad: 10, precio_base: 50 },
    ],
    cotizacion_id: 4,
    cotizacion_numero: 'COT-2025-000004',
  },
  {
    id: 6,
    numero_pedido: 'PED-2025-000006',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    cliente_ruc: '20100000001',
    fecha_creacion: '2025-01-30',
    estado: 'PENDIENTE',
    total_empleados: 12,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 12, precio_base: 25 },
      { id: 2, nombre: 'Odontograma', cantidad: 12, precio_base: 20 },
    ],
  },
  {
    id: 7,
    numero_pedido: 'PED-2025-000007',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    cliente_ruc: '20100000001',
    fecha_creacion: '2025-01-31',
    estado: 'PENDIENTE',
    total_empleados: 8,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 8, precio_base: 25 },
      { id: 3, nombre: 'Electrocardiograma', cantidad: 8, precio_base: 35 },
    ],
  },
  {
    id: 8,
    numero_pedido: 'PED-2025-000008',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    cliente_ruc: '20100000001',
    fecha_creacion: '2025-02-02',
    estado: 'FALTA_PAGO_FACTURA',
    total_empleados: 20,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 20, precio_base: 25 },
      { id: 4, nombre: 'Radiografía de Tórax', cantidad: 20, precio_base: 45 },
    ],
    cotizacion_id: 6,
    cotizacion_numero: 'COT-2025-000006',
    factura_id: 2,
    factura_numero: 'FAC-2025-000008',
  },
  // Pedidos sin cotización para demo del filtro por fecha (distribuidos en semanas/meses)
  {
    id: 9,
    numero_pedido: 'PED-2025-000009',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    fecha_creacion: '2025-02-04',
    estado: 'PENDIENTE',
    total_empleados: 5,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 5, precio_base: 25 },
      { id: 2, nombre: 'Odontograma', cantidad: 5, precio_base: 20 },
      { id: 3, nombre: 'Electrocardiograma', cantidad: 5, precio_base: 35 },
      { id: 4, nombre: 'Radiografía de Tórax', cantidad: 5, precio_base: 45 },
      { id: 5, nombre: 'Audiometría', cantidad: 5, precio_base: 30 },
      { id: 6, nombre: 'Evaluación Psicológica', cantidad: 5, precio_base: 50 },
      { id: 7, nombre: 'Espirometría', cantidad: 5, precio_base: 28 },
      { id: 8, nombre: 'Examen de Orina', cantidad: 5, precio_base: 15 },
      { id: 9, nombre: 'Perfil Lipídico', cantidad: 5, precio_base: 42 },
      { id: 10, nombre: 'Glucosa en Sangre', cantidad: 5, precio_base: 12 },
      { id: 11, nombre: 'Creatinina', cantidad: 5, precio_base: 18 },
      { id: 12, nombre: 'Ácido Úrico', cantidad: 5, precio_base: 16 },
      { id: 13, nombre: 'Prueba de Esfuerzo', cantidad: 5, precio_base: 55 },
      { id: 14, nombre: 'Fondo de Ojo', cantidad: 5, precio_base: 38 },
      { id: 15, nombre: 'Test de Ishihara', cantidad: 5, precio_base: 22 },
      { id: 16, nombre: 'Radiografía Lumbar', cantidad: 5, precio_base: 50 },
      { id: 17, nombre: 'Ecografía Abdominal', cantidad: 5, precio_base: 65 },
      { id: 18, nombre: 'Test de Alcohol y Drogas', cantidad: 5, precio_base: 35 },
      { id: 19, nombre: 'Examen de Heces', cantidad: 5, precio_base: 20 },
      { id: 20, nombre: 'Panel Tiroideo', cantidad: 5, precio_base: 48 },
    ],
  },
  {
    id: 10,
    numero_pedido: 'PED-2025-000010',
    cliente_id: 2,
    cliente_nombre: 'Corporación XYZ',
    fecha_creacion: '2025-02-03',
    estado: 'PENDIENTE',
    total_empleados: 18,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 18, precio_base: 25 },
      { id: 2, nombre: 'Odontograma', cantidad: 18, precio_base: 20 },
    ],
  },
  {
    id: 11,
    numero_pedido: 'PED-2025-000011',
    cliente_id: 3,
    cliente_nombre: 'Minera del Sur S.A.C.',
    fecha_creacion: '2025-02-01',
    estado: 'LISTO_PARA_COTIZACION',
    total_empleados: 42,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 42, precio_base: 25 },
      { id: 5, nombre: 'Audiometría', cantidad: 42, precio_base: 30 },
    ],
  },
  {
    id: 12,
    numero_pedido: 'PED-2025-000012',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    fecha_creacion: '2025-01-28',
    estado: 'PENDIENTE',
    total_empleados: 22,
    examenes: [
      { id: 3, nombre: 'Electrocardiograma', cantidad: 22, precio_base: 35 },
      { id: 6, nombre: 'Evaluación Psicológica', cantidad: 22, precio_base: 50 },
    ],
  },
  {
    id: 13,
    numero_pedido: 'PED-2025-000013',
    cliente_id: 2,
    cliente_nombre: 'Corporación XYZ',
    fecha_creacion: '2025-01-15',
    estado: 'PENDIENTE',
    total_empleados: 35,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 35, precio_base: 25 },
      { id: 4, nombre: 'Radiografía de Tórax', cantidad: 35, precio_base: 45 },
    ],
  },
  // Pedido de prueba con muchos exámenes (20)
  {
    id: 14,
    numero_pedido: 'PED-2025-000014',
    cliente_id: 1,
    cliente_nombre: 'Empresa ABC S.A.',
    fecha_creacion: '2025-02-04',
    estado: 'PENDIENTE',
    total_empleados: 30,
    examenes: [
      { id: 1, nombre: 'Hemograma Completo', cantidad: 30, precio_base: 25 },
      { id: 2, nombre: 'Odontograma', cantidad: 30, precio_base: 20 },
      { id: 3, nombre: 'Electrocardiograma', cantidad: 30, precio_base: 35 },
      { id: 4, nombre: 'Radiografía de Tórax', cantidad: 30, precio_base: 45 },
      { id: 5, nombre: 'Audiometría', cantidad: 30, precio_base: 30 },
      { id: 6, nombre: 'Evaluación Psicológica', cantidad: 30, precio_base: 50 },
      { id: 7, nombre: 'Espirometría', cantidad: 30, precio_base: 28 },
      { id: 8, nombre: 'Examen de Orina', cantidad: 30, precio_base: 15 },
      { id: 9, nombre: 'Perfil Lipídico', cantidad: 30, precio_base: 42 },
      { id: 10, nombre: 'Glucosa en Sangre', cantidad: 30, precio_base: 12 },
      { id: 11, nombre: 'Creatinina', cantidad: 30, precio_base: 18 },
      { id: 12, nombre: 'Ácido Úrico', cantidad: 30, precio_base: 16 },
      { id: 13, nombre: 'Prueba de Esfuerzo', cantidad: 30, precio_base: 55 },
      { id: 14, nombre: 'Fondo de Ojo', cantidad: 30, precio_base: 38 },
      { id: 15, nombre: 'Test de Ishihara', cantidad: 30, precio_base: 22 },
      { id: 16, nombre: 'Radiografía Lumbar', cantidad: 30, precio_base: 50 },
      { id: 17, nombre: 'Ecografía Abdominal', cantidad: 30, precio_base: 65 },
      { id: 18, nombre: 'Test de Alcohol y Drogas', cantidad: 30, precio_base: 35 },
      { id: 19, nombre: 'Examen de Heces', cantidad: 30, precio_base: 20 },
      { id: 20, nombre: 'Panel Tiroideo', cantidad: 30, precio_base: 48 },
    ],
  },
];

export const COTIZACIONES_DUMMY: Cotizacion[] = [
  {
    id: 1,
    numero_cotizacion: 'COT-2025-000001',
    pedido_id: 1,
    pedido_numero: 'PED-2025-000001',
    cliente_nombre: 'Empresa ABC S.A.',
    fecha: '2025-01-28',
    estado: 'ENVIADA',
    items: [
      { examen_id: 1, nombre: 'Hemograma Completo', cantidad: 15, precio_base: 25, precio_final: 25, variacion_pct: 0 },
      { examen_id: 2, nombre: 'Odontograma', cantidad: 15, precio_base: 20, precio_final: 20, variacion_pct: 0 },
    ],
    total: 675,
  },
  {
    id: 2,
    numero_cotizacion: 'COT-2025-000002',
    pedido_id: 2,
    pedido_numero: 'PED-2025-000002',
    cliente_nombre: 'Corporación XYZ',
    fecha: '2025-01-27',
    estado: 'APROBADA',
    items: [
      { examen_id: 1, nombre: 'Hemograma Completo', cantidad: 25, precio_base: 25, precio_final: 25, variacion_pct: 0 },
      { examen_id: 3, nombre: 'Electrocardiograma', cantidad: 25, precio_base: 35, precio_final: 35, variacion_pct: 0 },
    ],
    total: 1500,
  },
  {
    id: 3,
    numero_cotizacion: 'COT-2025-000003',
    pedido_id: 3,
    pedido_numero: 'PED-2025-000003',
    cliente_nombre: 'Empresa ABC S.A.',
    fecha: '2025-01-26',
    estado: 'APROBADA',
    items: [
      { examen_id: 1, nombre: 'Hemograma Completo', cantidad: 50, precio_base: 25, precio_final: 25, variacion_pct: 0 },
      { examen_id: 4, nombre: 'Radiografía de Tórax', cantidad: 50, precio_base: 45, precio_final: 45, variacion_pct: 0 },
    ],
    total: 3500,
  },
  {
    id: 4,
    numero_cotizacion: 'COT-2025-000004',
    pedido_id: 5,
    pedido_numero: 'PED-2025-000005',
    cliente_nombre: 'Corporación XYZ',
    fecha: '2025-01-29',
    estado: 'RECHAZADA',
    items: [
      { examen_id: 2, nombre: 'Odontograma', cantidad: 10, precio_base: 20, precio_final: 20, variacion_pct: 0 },
      { examen_id: 6, nombre: 'Evaluación Psicológica', cantidad: 10, precio_base: 50, precio_final: 50, variacion_pct: 0 },
    ],
    total: 700,
    mensaje_rechazo: 'Requerimos descuento por volumen',
  },
  {
    id: 5,
    numero_cotizacion: 'COT-2025-000001-A',
    pedido_id: 1,
    pedido_numero: 'PED-2025-000001',
    cliente_nombre: 'Empresa ABC S.A.',
    fecha: '2025-01-28',
    estado: 'RECHAZADA',
    items: [
      { examen_id: 1, nombre: 'Hemograma Completo', cantidad: 15, precio_base: 25, precio_final: 28, variacion_pct: 12 },
      { examen_id: 2, nombre: 'Odontograma', cantidad: 15, precio_base: 20, precio_final: 22, variacion_pct: 10 },
    ],
    total: 750,
    mensaje_rechazo: 'Los precios superan nuestro presupuesto. Solicitamos cotización con descuento.',
  },
  {
    id: 6,
    numero_cotizacion: 'COT-2025-000006',
    pedido_id: 8,
    pedido_numero: 'PED-2025-000008',
    cliente_nombre: 'Empresa ABC S.A.',
    fecha: '2025-02-02',
    estado: 'APROBADA',
    items: [
      { examen_id: 1, nombre: 'Hemograma Completo', cantidad: 20, precio_base: 25, precio_final: 25, variacion_pct: 0 },
      { examen_id: 4, nombre: 'Radiografía de Tórax', cantidad: 20, precio_base: 45, precio_final: 45, variacion_pct: 0 },
    ],
    total: 1400,
  },
  // Cotización enviada por el cliente (pedido 6 - Empresa ABC)
  {
    id: 7,
    numero_cotizacion: 'COT-2025-000007',
    pedido_id: 6,
    pedido_numero: 'PED-2025-000006',
    cliente_nombre: 'Empresa ABC S.A.',
    fecha: '2025-02-03',
    estado: 'ENVIADA',
    items: [
      { examen_id: 1, nombre: 'Hemograma Completo', cantidad: 12, precio_base: 25, precio_final: 23, variacion_pct: -8 },
      { examen_id: 2, nombre: 'Odontograma', cantidad: 12, precio_base: 20, precio_final: 18, variacion_pct: -10 },
    ],
    total: 492,
    creador_tipo: 'CLIENTE',
    solicitud_manager_pendiente: true,
  },
];

// Solo pedidos con cotización APROBADA pueden tener facturas
export const FACTURAS_DUMMY: Factura[] = [
  {
    id: 1,
    numero_factura: 'FAC-2025-000003',
    pedido_id: 3,
    pedido_numero: 'PED-2025-000003',
    cotizacion_numero: 'COT-2025-000003',
    cliente_nombre: 'Empresa ABC S.A.',
    fecha: '2025-01-27',
    estado: 'PENDIENTE',
    total: 3500,
  },
  {
    id: 2,
    numero_factura: 'FAC-2025-000008',
    pedido_id: 8,
    pedido_numero: 'PED-2025-000008',
    cotizacion_numero: 'COT-2025-000006',
    cliente_nombre: 'Empresa ABC S.A.',
    fecha: '2025-02-02',
    estado: 'PENDIENTE',
    total: 1400,
  },
];

export interface PacienteEmpresa {
  id: number;
  pedido_id: number;
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  examenes_asignados: number[];
  examenes_completados: number[];
}

export const PACIENTES_EMPRESA_DUMMY: PacienteEmpresa[] = [
  { id: 1, pedido_id: 1, dni: '12345678', nombre_completo: 'Juan Pérez', cargo: 'Operario', area: 'Producción', examenes_asignados: [1, 2], examenes_completados: [] },
  { id: 2, pedido_id: 1, dni: '87654321', nombre_completo: 'María García', cargo: 'Supervisora', area: 'Calidad', examenes_asignados: [1, 2], examenes_completados: [1] },
  { id: 3, pedido_id: 1, dni: '11223344', nombre_completo: 'Carlos López', cargo: 'Técnico', area: 'Mantenimiento', examenes_asignados: [1, 2], examenes_completados: [1, 2] },
  { id: 4, pedido_id: 1, dni: '22334455', nombre_completo: 'Ana Martínez', cargo: 'Analista', area: 'Logística', examenes_asignados: [1, 2], examenes_completados: [1] },
  { id: 5, pedido_id: 1, dni: '33445566', nombre_completo: 'Roberto Sánchez', cargo: 'Operario', area: 'Producción', examenes_asignados: [1, 2], examenes_completados: [] },
  { id: 6, pedido_id: 1, dni: '44556677', nombre_completo: 'Laura Fernández', cargo: 'Supervisora', area: 'Calidad', examenes_asignados: [1, 2], examenes_completados: [1, 2] },
  { id: 7, pedido_id: 3, dni: '55667788', nombre_completo: 'Pedro Gómez', cargo: 'Operario', area: 'Producción', examenes_asignados: [1, 4], examenes_completados: [1] },
  { id: 8, pedido_id: 3, dni: '66778899', nombre_completo: 'Sandra Ruiz', cargo: 'Técnico', area: 'Mantenimiento', examenes_asignados: [1, 4], examenes_completados: [1, 4] },
  { id: 9, pedido_id: 3, dni: '77889900', nombre_completo: 'Miguel Torres', cargo: 'Analista', area: 'Logística', examenes_asignados: [1, 4], examenes_completados: [] },
  { id: 10, pedido_id: 6, dni: '99887766', nombre_completo: 'Luis Fernández', cargo: 'Operario', area: 'Producción', examenes_asignados: [1, 2], examenes_completados: [] },
  { id: 11, pedido_id: 6, dni: '88776655', nombre_completo: 'Carmen Díaz', cargo: 'Supervisora', area: 'Calidad', examenes_asignados: [1, 2], examenes_completados: [] },
];

export const HISTORIAL_DUMMY: Record<number, HistorialItem[]> = {
  1: [
    { id: 1, fecha: '2025-01-28 09:00', tipo: 'CREACION', descripcion: 'Pedido creado por el cliente', usuario: 'Carlos Rodríguez' },
    { id: 2, fecha: '2025-01-28 10:30', tipo: 'COTIZACION_ENVIADA', descripcion: 'Cotización COT-2025-000001 enviada al cliente', usuario: 'María González' },
    { id: 3, fecha: '2025-01-28 11:15', tipo: 'COTIZACION_RECHAZADA', descripcion: 'Cotización rechazada. Motivo: "Los precios superan nuestro presupuesto"', usuario: 'Carlos Rodríguez' },
    { id: 4, fecha: '2025-01-28 14:00', tipo: 'COTIZACION_ENVIADA', descripcion: 'Nueva cotización COT-2025-000001-B enviada con precios ajustados', usuario: 'María González' },
  ],
  2: [
    { id: 1, fecha: '2025-01-27 08:00', tipo: 'CREACION', descripcion: 'Pedido creado por el cliente', usuario: 'María Fernández' },
    { id: 2, fecha: '2025-01-27 11:00', tipo: 'COTIZACION_ENVIADA', descripcion: 'Cotización COT-2025-000002 enviada', usuario: 'María González' },
    { id: 3, fecha: '2025-01-27 15:30', tipo: 'COTIZACION_APROBADA', descripcion: 'Cotización aprobada por el cliente', usuario: 'María Fernández' },
    { id: 4, fecha: '2025-01-27 16:45', tipo: 'FACTURA_EMITIDA', descripcion: 'Factura FAC-2025-000002 emitida', usuario: 'María González', valor_anterior: 0, valor_nuevo: 1500 },
  ],
  3: [
    { id: 1, fecha: '2025-01-25 09:00', tipo: 'CREACION', descripcion: 'Pedido creado', usuario: 'Carlos Rodríguez' },
    { id: 2, fecha: '2025-01-26 10:00', tipo: 'COTIZACION_ENVIADA', descripcion: 'Cotización enviada', usuario: 'María González' },
    { id: 3, fecha: '2025-01-26 14:00', tipo: 'COTIZACION_APROBADA', descripcion: 'Cotización aprobada', usuario: 'Carlos Rodríguez' },
    { id: 4, fecha: '2025-01-27 16:00', tipo: 'FACTURA_EMITIDA', descripcion: 'Factura FAC-2025-000003 emitida', usuario: 'María González', valor_anterior: 0, valor_nuevo: 3500 },
    { id: 5, fecha: '2025-01-27 16:00', tipo: 'FACTURA_EMITIDA', descripcion: 'Atendidos: 48, No atendidos: 2', usuario: 'Sistema', atendidos: 48, no_atendidos: 2 },
  ],
  4: [
    { id: 1, fecha: '2025-01-20 08:00', tipo: 'CREACION', descripcion: 'Pedido creado por el cliente', usuario: 'Pedro Martínez' },
    { id: 2, fecha: '2025-01-21 09:30', tipo: 'COTIZACION_ENVIADA', descripcion: 'Cotización enviada pendiente de aprobación', usuario: 'María González' },
  ],
  5: [
    { id: 1, fecha: '2025-01-29 08:30', tipo: 'CREACION', descripcion: 'Pedido creado por el cliente', usuario: 'María Fernández' },
    { id: 2, fecha: '2025-01-29 10:00', tipo: 'COTIZACION_ENVIADA', descripcion: 'Cotización COT-2025-000004 enviada', usuario: 'María González' },
    { id: 3, fecha: '2025-01-29 14:20', tipo: 'COTIZACION_RECHAZADA', descripcion: 'Cotización rechazada. Motivo: "Requerimos descuento por volumen"', usuario: 'María Fernández' },
  ],
  6: [
    { id: 1, fecha: '2025-01-30 09:00', tipo: 'CREACION', descripcion: 'Pedido creado por el cliente', usuario: 'Carlos Rodríguez' },
  ],
  7: [
    { id: 1, fecha: '2025-01-31 10:30', tipo: 'CREACION', descripcion: 'Pedido creado por el cliente', usuario: 'Carlos Rodríguez' },
  ],
  8: [
    { id: 1, fecha: '2025-02-02 09:00', tipo: 'CREACION', descripcion: 'Pedido creado por el cliente', usuario: 'Carlos Rodríguez' },
    { id: 2, fecha: '2025-02-02 10:30', tipo: 'COTIZACION_ENVIADA', descripcion: 'Cotización COT-2025-000006 enviada al cliente', usuario: 'María González' },
    { id: 3, fecha: '2025-02-02 14:15', tipo: 'COTIZACION_APROBADA', descripcion: 'Cotización aprobada por el cliente', usuario: 'Carlos Rodríguez' },
    { id: 4, fecha: '2025-02-02 16:00', tipo: 'FACTURA_EMITIDA', descripcion: 'Factura FAC-2025-000008 emitida', usuario: 'María González', valor_anterior: 0, valor_nuevo: 1400 },
  ],
};
