import { describe, expect, it } from 'vitest';
import { esColumnaIndiceNumeracion } from './columnaIndiceNumeracion';

describe('esColumnaIndiceNumeracion', () => {
  it('detecta variantes de columna N°', () => {
    expect(esColumnaIndiceNumeracion('N°')).toBe(true);
    expect(esColumnaIndiceNumeracion('N')).toBe(true);
    expect(esColumnaIndiceNumeracion('Nº')).toBe(true);
    expect(esColumnaIndiceNumeracion('Nro.')).toBe(true);
    expect(esColumnaIndiceNumeracion('#')).toBe(true);
  });

  it('no confunde perfiles reales', () => {
    expect(esColumnaIndiceNumeracion('OPERATIVO')).toBe(false);
    expect(esColumnaIndiceNumeracion('EXAMEN DE INGRESO')).toBe(false);
  });
});
