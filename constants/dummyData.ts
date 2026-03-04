// Datos dummy para desarrollo sin API

import type { Pedido, PedidoArticulo, PedidoEmpleado, HistorialItem, ArticuloMatriz, Sede } from '@/hooks/usePedidos';

export const DUMMY_SEDES: Sede[] = [
  { id: 1, nombre: 'Sede Arequipa', activa: true },
  { id: 2, nombre: 'Sede de Ilo', activa: true },
];

export const DUMMY_EMPRESAS = [
  { id: 1, razon_social: 'Empresa ABC S.A.', ruc: '20100000001' },
  { id: 2, razon_social: 'Corporación XYZ', ruc: '20100000002' },
  { id: 3, razon_social: 'Minera del Sur S.A.C.', ruc: '20100000003' },
];

export const DUMMY_ARTICULOS_MATRIZ: ArticuloMatriz[] = [
  { examen_id: 1, nombre_examen: 'Hemograma Completo', examen_principal: 'LABORATORIO', precio_lista: 25, precio_aplicable: 25 },
  { examen_id: 2, nombre_examen: 'Odontograma', examen_principal: 'EVALUACIÓN ODONTOLÓGICA', precio_lista: 20, precio_aplicable: 20 },
  { examen_id: 3, nombre_examen: 'Electrocardiograma', examen_principal: 'EVALUACIÓN CARDIOVASCULAR', precio_lista: 35, precio_aplicable: 35 },
  { examen_id: 4, nombre_examen: 'Radiografía de Tórax', examen_principal: 'RAYOS X', precio_lista: 45, precio_aplicable: 45 },
  { examen_id: 5, nombre_examen: 'Audiometría', examen_principal: 'EVALUACIÓN AUDIOMÉTRICA', precio_lista: 30, precio_aplicable: 30 },
  { examen_id: 6, nombre_examen: 'Espirometría', examen_principal: 'ESPIROMETRIA', precio_lista: 40, precio_aplicable: 40 },
  { examen_id: 7, nombre_examen: 'Evaluación Psicológica', examen_principal: 'EVALUACIÓN PSICOLÓGICA', precio_lista: 50, precio_aplicable: 50 },
  { examen_id: 8, nombre_examen: 'Examen de Orina', examen_principal: 'LABORATORIO', precio_lista: 15, precio_aplicable: 15 },
];

export const DUMMY_MATRIZ: Record<string, ArticuloMatriz[]> = Object.fromEntries(
  Array.from(new Set(DUMMY_ARTICULOS_MATRIZ.map((a) => a.examen_principal))).map((cat) => [
    cat,
    DUMMY_ARTICULOS_MATRIZ.filter((a) => a.examen_principal === cat),
  ])
);

export const DUMMY_PEDIDOS: Pedido[] = [
  {
    id: 1,
    numero_pedido: 'PED-2025-000001',
    empresa_id: 1,
    empresa_nombre: 'Empresa ABC S.A.',
    empresa_ruc: '20100000001',
    sede_id: 1,
    sede_nombre: 'Sede Arequipa',
    vendedor_id: 1,
    vendedor_nombre: 'Juan Pérez',
    estado: 'BORRADOR',
    subtotal: 500,
    descuento_total: 0,
    total_cotizado: 500,
    total_empleados_esperados: 10,
    fecha_creacion: '2025-01-28',
    articulos: [
      { id: 1, examen_id: 1, nombre_examen: 'Hemograma Completo', precio_lista: 25, tipo_ajuste: 'NINGUNO', valor_ajuste: 0, ajuste_aplicado: 0, precio_final: 25, precio_aprobado: true, cantidad_esperada: 10, subtotal: 250 },
      { id: 2, examen_id: 2, nombre_examen: 'Odontograma', precio_lista: 20, tipo_ajuste: 'PORCENTAJE_DESCUENTO', valor_ajuste: 10, ajuste_aplicado: 2, precio_final: 18, precio_aprobado: false, cantidad_esperada: 10, subtotal: 180 },
    ],
    empleados: [],
    resumen: { total_articulos: 2, articulos_aprobados: 1, total_empleados: 0, empleados_atendidos: 0, empleados_pendientes: 0 },
  },
  {
    id: 2,
    numero_pedido: 'PED-2025-000002',
    empresa_id: 2,
    empresa_nombre: 'Corporación XYZ',
    sede_id: 1,
    sede_nombre: 'Sede Arequipa',
    vendedor_id: 1,
    vendedor_nombre: 'Juan Pérez',
    estado: 'EN_PROCESO',
    subtotal: 1200,
    descuento_total: 120,
    total_cotizado: 1080,
    total_empleados_esperados: 20,
    total_empleados_atendidos: 15,
    fecha_creacion: '2025-01-25',
    articulos: [
      { id: 3, examen_id: 1, nombre_examen: 'Hemograma Completo', precio_lista: 25, tipo_ajuste: 'NINGUNO', valor_ajuste: 0, ajuste_aplicado: 0, precio_final: 25, precio_aprobado: true, cantidad_esperada: 20, subtotal: 500 },
      { id: 4, examen_id: 3, nombre_examen: 'Electrocardiograma', precio_lista: 35, tipo_ajuste: 'NINGUNO', valor_ajuste: 0, ajuste_aplicado: 0, precio_final: 35, precio_aprobado: true, cantidad_esperada: 20, subtotal: 700 },
    ],
    empleados: [
      { id: 1, dni: '12345678', nombre_completo: 'Carlos López', cargo: 'Operario', area: 'Producción', estado: 'ATENDIDO', total_examenes: 2, examenes_completados: 2 },
      { id: 2, dni: '87654321', nombre_completo: 'María García', cargo: 'Supervisora', area: 'Calidad', estado: 'PENDIENTE', total_examenes: 2, examenes_completados: 0 },
    ],
    resumen: { total_articulos: 2, articulos_aprobados: 2, total_empleados: 20, empleados_atendidos: 15, empleados_pendientes: 5 },
  },
  {
    id: 3,
    numero_pedido: 'PED-2025-000003',
    empresa_id: 3,
    empresa_nombre: 'Minera del Sur S.A.C.',
    sede_id: 2,
    sede_nombre: 'Sede de Ilo',
    vendedor_id: 1,
    vendedor_nombre: 'Juan Pérez',
    estado: 'FACTURADO',
    subtotal: 2500,
    descuento_total: 250,
    total_cotizado: 2250,
    total_empleados_atendidos: 50,
    fecha_creacion: '2025-01-20',
    fecha_facturacion: '2025-01-27',
    articulos: [],
    empleados: [],
    resumen: { total_articulos: 3, articulos_aprobados: 3, total_empleados: 50, empleados_atendidos: 50, empleados_pendientes: 0 },
  },
];

export const DUMMY_HISTORIAL: Record<number, HistorialItem[]> = {
  1: [
    { id: 1, tipo_evento: 'CREACION', descripcion: 'Pedido PED-2025-000001 creado', usuario_nombre: 'Juan Pérez', usuario_rol: 'vendedor', created_at: '2025-01-28T10:00:00' },
    { id: 2, tipo_evento: 'MODIFICACION_ARTICULOS', descripcion: 'Artículo agregado al pedido', usuario_nombre: 'Juan Pérez', usuario_rol: 'vendedor', created_at: '2025-01-28T10:15:00' },
  ],
  2: [
    { id: 1, tipo_evento: 'CREACION', descripcion: 'Pedido PED-2025-000002 creado', usuario_nombre: 'Juan Pérez', usuario_rol: 'vendedor', created_at: '2025-01-25T09:00:00' },
    { id: 2, tipo_evento: 'APROBACION_PEDIDO', descripcion: 'Pedido aprobado - todos los precios revisados', usuario_nombre: 'Ana Manager', usuario_rol: 'manager', created_at: '2025-01-25T14:00:00' },
    { id: 3, tipo_evento: 'CARGA_EMPLEADOS', descripcion: '20 empleados cargados', usuario_nombre: 'Juan Pérez', usuario_rol: 'vendedor', created_at: '2025-01-26T11:00:00' },
  ],
  3: [
    { id: 1, tipo_evento: 'CREACION', descripcion: 'Pedido PED-2025-000003 creado', usuario_nombre: 'Juan Pérez', usuario_rol: 'vendedor', created_at: '2025-01-20T08:00:00' },
    { id: 2, tipo_evento: 'CIERRE_PEDIDO', descripcion: 'Pedido cerrado. Atendidos: 50, No asistieron: 0', usuario_nombre: 'Juan Pérez', usuario_rol: 'vendedor', created_at: '2025-01-27T16:00:00' },
    { id: 3, tipo_evento: 'GENERACION_FACTURA', descripcion: 'Factura FAC-2025-000003 generada por 2250.00', usuario_nombre: 'Juan Pérez', usuario_rol: 'vendedor', created_at: '2025-01-27T16:30:00' },
  ],
};

export const DUMMY_ARTICULOS_PENDIENTES = [
  { id: 2, pedido_id: 1, numero_pedido: 'PED-2025-000001', empresa_nombre: 'Empresa ABC S.A.', nombre_examen: 'Odontograma', precio_lista: 20, precio_final: 18, tipo_ajuste: 'PORCENTAJE_DESCUENTO', valor_ajuste: 10, vendedor_nombre: 'Juan Pérez' },
];
