import { describe, expect, it } from 'vitest';
import {
  CENTRO_COSTO_OTRO,
  centroCostoFinalDesdeUi,
  etiquetaCentroCostoUi,
  uiDesdeCentroCostoGuardado,
} from './centroCosto';

describe('centroCosto', () => {
  it('usa la opción predefinida tal cual', () => {
    expect(centroCostoFinalDesdeUi('Ventas', '')).toBe('Ventas');
  });

  it('usa texto custom cuando es Otro', () => {
    expect(centroCostoFinalDesdeUi(CENTRO_COSTO_OTRO, '  Logística  ')).toBe('Logística');
  });

  it('precarga Otro si el valor guardado no está en la lista', () => {
    expect(uiDesdeCentroCostoGuardado('TI Corporativo')).toEqual({
      seleccion: CENTRO_COSTO_OTRO,
      otroTexto: 'TI Corporativo',
    });
  });

  it('precarga opción predefinida si coincide', () => {
    expect(uiDesdeCentroCostoGuardado('Marketing')).toEqual({
      seleccion: 'Marketing',
      otroTexto: '',
    });
  });

  it('etiqueta del desplegable sin selección', () => {
    expect(etiquetaCentroCostoUi('', '')).toContain('Seleccionar');
  });
});
