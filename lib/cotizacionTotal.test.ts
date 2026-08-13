import { describe, expect, it } from 'vitest';
import { sumarTotalCotizacionItems } from './cotizacionTotal';

describe('sumarTotalCotizacionItems', () => {
  it('suma subtotal cuando viene en la línea', () => {
    expect(
      sumarTotalCotizacionItems([
        { precio_final: 100, cantidad: 1, subtotal: 100 },
        { precio_final: 50, cantidad: 2, subtotal: 100 },
      ])
    ).toBe(200);
  });

  it('calcula precio_final × cantidad si no hay subtotal', () => {
    expect(
      sumarTotalCotizacionItems([
        { precio_final: 100, cantidad: 4 },
        { precio_final: 0, cantidad: 10 },
      ])
    ).toBe(400);
  });
});
