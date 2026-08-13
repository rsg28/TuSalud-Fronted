/** Opciones del selector de centro de costos (paso 1 del nuevo pedido). */
export const CENTROS_COSTO_OPCIONES = [
  'Ventas',
  'Marketing',
  'Operaciones',
  'Recursos Humanos',
  'Otro',
] as const;

export type CentroCostoOpcion = (typeof CENTROS_COSTO_OPCIONES)[number];

export const CENTRO_COSTO_OTRO: CentroCostoOpcion = 'Otro';

const PREDEFINIDOS = new Set<string>(
  CENTROS_COSTO_OPCIONES.filter((o) => o !== CENTRO_COSTO_OTRO)
);

/** Valor que se persiste en API/BD a partir del selector + texto «Otro». */
export function centroCostoFinalDesdeUi(
  seleccion: string,
  otroTexto: string
): string | null {
  const sel = seleccion.trim();
  if (!sel) return null;
  if (sel === CENTRO_COSTO_OTRO) {
    const custom = otroTexto.trim();
    return custom || null;
  }
  return sel;
}

/** Texto del botón desplegable según la selección actual. */
export function etiquetaCentroCostoUi(seleccion: string, otroTexto: string): string {
  const sel = seleccion.trim();
  if (!sel) return 'Seleccionar centro de costos (opcional)';
  if (sel === CENTRO_COSTO_OTRO) {
    const custom = otroTexto.trim();
    return custom || 'Otro (especificar abajo)';
  }
  return sel;
}

/** Precarga el selector al editar un pedido con centro_costo guardado. */
export function uiDesdeCentroCostoGuardado(guardado?: string | null): {
  seleccion: string;
  otroTexto: string;
} {
  const v = guardado?.trim();
  if (!v) return { seleccion: '', otroTexto: '' };
  if (PREDEFINIDOS.has(v)) return { seleccion: v, otroTexto: '' };
  return { seleccion: CENTRO_COSTO_OTRO, otroTexto: v };
}
