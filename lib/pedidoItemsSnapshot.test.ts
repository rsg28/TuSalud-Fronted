import { describe, expect, it } from 'vitest';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import {
  pedidoExamenSnapshotToCotizacionInput,
  pedidoTieneLineasPerfilResumen,
  precioClienteDesdeSnapshotPedido,
  previewItemsToPedidoSnapshotApi,
} from './pedidoItemsSnapshot';

describe('previewItemsToPedidoSnapshotApi', () => {
  it('genera líneas EXAMEN con snapshot de perfil origen', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 10,
        nombre: 'GLUCOSA',
        cantidad: 2,
        precio_base: 0,
        precio_final: 0,
        tipo_item: 'EXAMEN',
        perfil_origen_id: 1,
        perfil_origen_nombre: 'ADMINISTRATIVO',
        perfil_origen_tipo_emo: 'PREOC',
      },
      {
        examen_id: 99,
        nombre: 'ELECTROCARDIOGRAMA',
        cantidad: 1,
        precio_base: 0,
        precio_final: 0,
        tipo_item: 'EXAMEN',
      },
    ];
    const out = previewItemsToPedidoSnapshotApi(items);
    expect(out).toHaveLength(2);
    expect(out[0].tipo_item).toBe('EXAMEN');
    expect(out[0].perfil_origen_id).toBe(1);
    expect(out[0].examenes_snapshot_json).toMatchObject({
      origen: 'examen_de_perfil',
      perfil_id: 1,
      precio_catalogo: 0,
    });
    expect(out[1].perfil_origen_id).toBeNull();
    expect(out[1].examenes_snapshot_json).toMatchObject({ precio_catalogo: 0 });
  });

  it('congela precio_cliente cuando el cliente editó la cotización', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 10,
        nombre: 'GLUCOSA',
        cantidad: 1,
        precio_base: 25,
        precio_final: 18.5,
        tipo_item: 'EXAMEN',
        perfil_origen_id: 1,
        perfil_origen_nombre: 'ADMIN',
        perfil_origen_tipo_emo: 'PREOC',
      },
    ];
    const out = previewItemsToPedidoSnapshotApi(items);
    expect(out[0].precio_base).toBe(25);
    expect(out[0].examenes_snapshot_json).toMatchObject({
      precio_catalogo: 25,
      precio_cliente: 18.5,
    });
    expect(precioClienteDesdeSnapshotPedido(out[0].examenes_snapshot_json, 0)).toEqual({
      precio_catalogo: 25,
      precio_cliente: 18.5,
    });
  });
});

describe('pedidoTieneLineasPerfilResumen', () => {
  it('detecta pedidos legacy con PERFIL', () => {
    expect(
      pedidoTieneLineasPerfilResumen([{ tipo_item: 'PERFIL', perfil_id: 1, examen_id: null }])
    ).toBe(true);
    expect(
      pedidoTieneLineasPerfilResumen([{ tipo_item: 'EXAMEN', examen_id: 5, perfil_origen_id: 1 }])
    ).toBe(false);
  });
});

describe('pedidoExamenSnapshotToCotizacionInput', () => {
  it('reconstruye perfil origen desde columnas del pedido', () => {
    const input = pedidoExamenSnapshotToCotizacionInput(
      {
        id: 7,
        tipo_item: 'EXAMEN',
        examen_id: 10,
        nombre: 'TRIAJE',
        cantidad: 3,
        precio_base: 5,
        perfil_origen_id: 2,
        perfil_origen_nombre: 'CONDUCTOR',
        perfil_origen_tipo_emo: 'PREOC',
      },
      12
    );
    expect(input.precio_final).toBe(12);
    expect(input.examenes_snapshot_json).toMatchObject({ perfil_id: 2, tipo_emo: 'PREOC' });
  });

  it('usa precio_cliente del snapshot si el vendedor aún no editó', () => {
    const input = pedidoExamenSnapshotToCotizacionInput(
      {
        id: 1,
        tipo_item: 'EXAMEN',
        examen_id: 10,
        nombre: 'GLUCOSA',
        cantidad: 1,
        precio_base: 25,
        examenes_snapshot_json: {
          origen: 'examen_de_perfil',
          perfil_id: 1,
          precio_catalogo: 25,
          precio_cliente: 19,
        },
      },
      0
    );
    expect(input.precio_base).toBe(25);
    expect(input.precio_final).toBe(19);
  });

  it('respetarCero mantiene 0 aunque el snapshot tenga precio_cliente', () => {
    const input = pedidoExamenSnapshotToCotizacionInput(
      {
        id: 1,
        tipo_item: 'EXAMEN',
        examen_id: 10,
        nombre: 'GLUCOSA',
        cantidad: 1,
        precio_base: 25,
        examenes_snapshot_json: {
          origen: 'examen_de_perfil',
          precio_catalogo: 25,
          precio_cliente: 19,
        },
      },
      0,
      { respetarCero: true }
    );
    expect(input.precio_final).toBe(0);
  });
});
