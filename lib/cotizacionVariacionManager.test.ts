import { describe, expect, it } from 'vitest';
import {
  cotizacionItemsRequierenAprobacionManager,
  perfilExpandidoRequiereAprobacionManager,
  precioRequiereAprobacionManager,
} from './cotizacionVariacionManager';

describe('precioRequiereAprobacionManager', () => {
  it('no requiere cuando final igual al base', () => {
    expect(precioRequiereAprobacionManager(50, 50)).toBe(false);
  });

  it('no requiere con variación menor al 20%', () => {
    expect(precioRequiereAprobacionManager(55, 50)).toBe(false);
  });

  it('requiere con variación mayor al 20%', () => {
    expect(precioRequiereAprobacionManager(65, 50)).toBe(true);
  });

  it('ignora base cero', () => {
    expect(precioRequiereAprobacionManager(100, 0)).toBe(false);
  });
});

describe('perfilExpandidoRequiereAprobacionManager', () => {
  it('no requiere cuando todos los exámenes usan precio BD', () => {
    const snap = [
      { examen_id: 1, precio_base: 20 },
      { examen_id: 2, precio_base: 30 },
    ];
    expect(
      perfilExpandidoRequiereAprobacionManager(snap, (id) => (id === 1 ? 20 : 30))
    ).toBe(false);
  });

  it('no requiere aunque la suma difiera del precio paquete del perfil', () => {
    const snap = [
      { examen_id: 1, precio_base: 20 },
      { examen_id: 2, precio_base: 30 },
    ];
    expect(
      perfilExpandidoRequiereAprobacionManager(snap, (id) => (id === 1 ? 20 : 30))
    ).toBe(false);
  });

  it('requiere si algún examen interno supera 20%', () => {
    const snap = [{ examen_id: 1, precio_base: 20 }];
    expect(perfilExpandidoRequiereAprobacionManager(snap, () => 30)).toBe(true);
  });
});

describe('cotizacionItemsRequierenAprobacionManager', () => {
  it('no requiere cuando todos los ítems cotizados usan precio BD', () => {
    const items = [
      { precio_base: 20, precio_final: 20 },
      { precio_base: 30, precio_final: 30 },
      { precio_base: 15, precio_final: 15 },
    ];
    expect(cotizacionItemsRequierenAprobacionManager(items)).toBe(false);
  });

  it('no requiere por exámenes duplicados del pedido que no van en la cotización', () => {
    // Solo las líneas expandidas del perfil (como buildItems); el examen suelto duplicado no cuenta.
    const itemsCotizacion = [
      { precio_base: 25, precio_final: 25 },
      { precio_base: 35, precio_final: 35 },
    ];
    expect(cotizacionItemsRequierenAprobacionManager(itemsCotizacion)).toBe(false);
  });

  it('requiere si alguna línea cotizada supera 20%', () => {
    expect(
      cotizacionItemsRequierenAprobacionManager([
        { precio_base: 50, precio_final: 50 },
        { precio_base: 40, precio_final: 55 },
      ])
    ).toBe(true);
  });

  it('ignora líneas con precio base cero (perfil sin tarifa en catálogo)', () => {
    expect(
      cotizacionItemsRequierenAprobacionManager([{ precio_base: 0, precio_final: 100 }])
    ).toBe(false);
  });
});
