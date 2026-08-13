import { describe, expect, it } from 'vitest';
import { computeAplicarPreciosBd } from './aplicarPreciosBdCotizacion';
import { cotizacionItemsRequierenAprobacionManager } from './cotizacionVariacionManager';

const noEnBase = () => false;

describe('computeAplicarPreciosBd', () => {
  it('asigna precio_base a exámenes sueltos', () => {
    const r = computeAplicarPreciosBd({
      examenes: [
        { id: 10, tipo_item: 'EXAMEN', examen_id: 101, precio_base: 25.5 },
        { id: 11, tipo_item: 'EXAMEN', examen_id: 102, precio_base: 40 },
      ],
      examenesPorPerfilPedido: {},
      itemsExtra: [],
      pedidoItemEstaEnBase: noEnBase,
    });
    expect(r.preciosEditados[10]).toBe(25.5);
    expect(r.preciosEditados[11]).toBe(40);
    expect(Object.keys(r.preciosExamenesPerfilPedido)).toHaveLength(0);
  });

  it('asigna precios a cada examen dentro de un perfil', () => {
    const r = computeAplicarPreciosBd({
      examenes: [
        { id: 20, tipo_item: 'PERFIL', perfil_id: 1, tipo_emo: 'PREOC', precio_base: 0 },
      ],
      examenesPorPerfilPedido: {
        '1|PREOC': [
          { examen_id: 201, precio_base: 15 },
          { examen_id: 202, precio_base: 22.5 },
        ],
      },
      itemsExtra: [],
      pedidoItemEstaEnBase: noEnBase,
    });
    expect(r.preciosExamenesPerfilPedido[20]).toEqual({ 201: 15, 202: 22.5 });
    expect(r.preciosEditados[20]).toBeUndefined();
  });

  it('propaga el mismo precio BD a todos los perfiles que comparten un examen', () => {
    const r = computeAplicarPreciosBd({
      examenes: [
        { id: 30, tipo_item: 'PERFIL', perfil_id: 1, tipo_emo: 'ANUAL', precio_base: 0 },
        { id: 31, tipo_item: 'PERFIL', perfil_id: 2, tipo_emo: 'PREOC', precio_base: 0 },
      ],
      examenesPorPerfilPedido: {
        '1|ANUAL': [{ examen_id: 301, precio_base: 50 }],
        '2|PREOC': [{ examen_id: 301, precio_base: 50 }],
      },
      itemsExtra: [],
      pedidoItemEstaEnBase: noEnBase,
    });
    expect(r.preciosExamenesPerfilPedido[30][301]).toBe(50);
    expect(r.preciosExamenesPerfilPedido[31][301]).toBe(50);
  });

  it('omite exámenes cubiertos por perfil y usa resolver para extras', () => {
    const cubiertos = new Set([101]);
    const r = computeAplicarPreciosBd({
      examenes: [
        { id: 40, tipo_item: 'EXAMEN', examen_id: 101, precio_base: 99 },
        { id: 41, tipo_item: 'EXAMEN', examen_id: 102, precio_base: 10 },
      ],
      examenesPorPerfilPedido: {},
      itemsExtra: [{ examen_id: 103, precio_base: 0 }],
      pedidoItemEstaEnBase: noEnBase,
      examenesCubiertosPorPerfil: cubiertos,
      resolverPrecioBdExamen: (id) => (id === 103 ? 77 : 0),
    });
    expect(r.preciosEditados[40]).toBeUndefined();
    expect(r.preciosEditados[41]).toBe(10);
    expect(r.itemsExtra[0].precio_final).toBe(77);
  });

  it('tras aplicar BD, las líneas cotizables no requieren manager', () => {
    const examenesPorPerfilPedido = {
      '1|PREOC': [
        { examen_id: 201, precio_base: 20 },
        { examen_id: 202, precio_base: 30 },
      ],
    };
    const examenes = [
      { id: 20, tipo_item: 'PERFIL', perfil_id: 1, tipo_emo: 'PREOC', precio_base: 120 },
      { id: 21, tipo_item: 'EXAMEN', examen_id: 201, precio_base: 99 },
      { id: 22, tipo_item: 'EXAMEN', examen_id: 303, precio_base: 15 },
    ];
    const cubiertos = new Set([201, 202]);
    const result = computeAplicarPreciosBd({
      examenes,
      examenesPorPerfilPedido,
      itemsExtra: [],
      pedidoItemEstaEnBase: () => false,
      examenesCubiertosPorPerfil: cubiertos,
    });
    const itemsCotizacion = [
      { precio_base: 20, precio_final: result.preciosExamenesPerfilPedido[20][201] },
      { precio_base: 30, precio_final: result.preciosExamenesPerfilPedido[20][202] },
      { precio_base: 15, precio_final: result.preciosEditados[22] },
    ];
    expect(cotizacionItemsRequierenAprobacionManager(itemsCotizacion)).toBe(false);
  });

  it('no modifica ítems que ya están en la cotización base (complementaria)', () => {
    const enBase = (e: { id: number }) => e.id === 50;
    const r = computeAplicarPreciosBd({
      examenes: [
        { id: 50, tipo_item: 'EXAMEN', examen_id: 501, precio_base: 100 },
        { id: 51, tipo_item: 'EXAMEN', examen_id: 502, precio_base: 20 },
      ],
      examenesPorPerfilPedido: {},
      itemsExtra: [],
      pedidoItemEstaEnBase: enBase,
    });
    expect(r.preciosEditados[50]).toBeUndefined();
    expect(r.preciosEditados[51]).toBe(20);
  });
});
