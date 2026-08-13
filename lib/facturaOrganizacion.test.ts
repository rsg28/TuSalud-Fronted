import { describe, expect, it } from 'vitest';
import {
  agruparFacturaPorPerfil,
  detallesFacturaDesdeSnapshotWizard,
  enriquecerDetallesFactura,
  filtrarAdicionalesFacturaDesdePreview,
  fusionarPreviewFacturaLista,
  lineaFacturaEsAdicional,
  previewItemsDesdeDetalleFactura,
  buildIndicePerfilOrigenPorCotizacion,
  reconstruirDetallesFacturaConPerfiles,
} from './facturaOrganizacion';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { buildExamenDePerfilSnapshot } from './cotizacionPreview';
import { buildSnapshotComplementariaNegativaDesdeAjustes } from './nuevoPedidoSnapshot';

describe('facturaOrganizacion — perfiles', () => {
  const perfilSnapshot = {
    perfil_id: 10,
    perfil_nombre: 'Manipulador de alimentos',
    tipo_emo: 'ANUAL',
    categorias: [
      {
        id: 'lab',
        examenes: [
          { examen_id: 42, nombre: 'Hemograma', precio: 25 },
          { examen_id: 7, nombre: 'Glucosa', precio: 12 },
        ],
      },
    ],
  };

  it('asocia exámenes sueltos al perfil vía línea PERFIL en ítems de cotización', () => {
    const itemsMap = new Map([
      [
        1,
        [
          {
            tipo_item: 'PERFIL',
            perfil_id: 10,
            tipo_emo: 'ANUAL',
            perfil_nombre: 'Manipulador de alimentos',
            examenes_snapshot_json: perfilSnapshot,
          },
        ],
      ],
    ]);

    const detalles = [
      {
        cotizacion_id: 1,
        tipo_item: 'EXAMEN' as const,
        examen_id: 42,
        examen_nombre: 'Hemograma',
        cantidad: 5,
        precio_unitario: 25,
        subtotal: 125,
      },
      {
        cotizacion_id: 1,
        tipo_item: 'EXAMEN' as const,
        examen_id: 7,
        examen_nombre: 'Glucosa',
        cantidad: 5,
        precio_unitario: 12,
        subtotal: 60,
      },
    ];

    const enriched = enriquecerDetallesFactura(detalles, itemsMap);
    expect(enriched.every((d) => !lineaFacturaEsAdicional(d))).toBe(true);
    expect(enriched[0].perfil_origen_id).toBe(10);
    expect(enriched[0].perfil_origen_tipo_emo).toBe('ANUAL');

    const { grupos, examenesAdicionales } = agruparFacturaPorPerfil(enriched);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].lineasExamenes).toHaveLength(2);
    expect(examenesAdicionales).toHaveLength(0);
  });

  it('reconoce snapshot examen_de_perfil en línea EXAMEN', () => {
    const snap = buildExamenDePerfilSnapshot({
      perfil_origen_id: 453,
      perfil_origen_nombre: 'Operario',
      perfil_origen_tipo_emo: 'PREOC',
      examen_id: 99,
      nombre: 'Audiometría',
    });

    const itemsMap = new Map([
      [
        2,
        [
          {
            tipo_item: 'EXAMEN',
            examen_id: 99,
            examenes_snapshot_json: snap,
          },
        ],
      ],
    ]);

    const detalles = [
      {
        cotizacion_id: 2,
        tipo_item: 'EXAMEN' as const,
        examen_id: 99,
        examen_nombre: 'Audiometría',
        cantidad: 3,
        precio_unitario: 40,
        subtotal: 120,
      },
    ];

    const enriched = enriquecerDetallesFactura(detalles, itemsMap);
    const { grupos, examenesAdicionales } = agruparFacturaPorPerfil(enriched);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].perfilId).toBe(453);
    expect(examenesAdicionales).toHaveLength(0);
  });

  it('deja como adicional el examen sin perfil de origen', () => {
    const detalles = [
      {
        cotizacion_id: 1,
        tipo_item: 'EXAMEN' as const,
        examen_id: 500,
        examen_nombre: 'Tóxico extra',
        cantidad: 1,
        precio_unitario: 80,
        subtotal: 80,
      },
    ];
    const enriched = enriquecerDetallesFactura(detalles, new Map());
    expect(lineaFacturaEsAdicional(enriched[0])).toBe(true);
    const { grupos, examenesAdicionales } = agruparFacturaPorPerfil(enriched);
    expect(grupos).toHaveLength(0);
    expect(examenesAdicionales).toHaveLength(1);
  });

  it('vista lista no marca todos como adicionales si hay perfil_origen', () => {
    const itemsMap = new Map([
      [
        1,
        [
          {
            tipo_item: 'PERFIL',
            perfil_id: 10,
            tipo_emo: 'ANUAL',
            perfil_nombre: 'Admin',
            examenes_snapshot_json: perfilSnapshot,
          },
        ],
      ],
    ]);
    const detalles = enriquecerDetallesFactura(
      [
        {
          cotizacion_id: 1,
          tipo_item: 'EXAMEN' as const,
          examen_id: 42,
          examen_nombre: 'Hemograma',
          cantidad: 2,
          precio_unitario: 25,
          subtotal: 50,
        },
      ],
      itemsMap
    );
    const preview = previewItemsDesdeDetalleFactura(detalles);
    expect(preview[0].perfil_origen_id).toBe(10);
    expect(preview[0].perfil_origen_nombre).toBeTruthy();
  });

  it('reconstruirDetallesFacturaConPerfiles agrupa líneas planas desde preview del pedido', () => {
    const detallesPlanos = [
      { tipo_item: 'EXAMEN' as const, examen_id: 42, examen_nombre: 'HEMOGRAMA', cantidad: 9, precio_unitario: 10, subtotal: 90 },
      { tipo_item: 'EXAMEN' as const, examen_id: 7, examen_nombre: 'GLUCOSA', cantidad: 8, precio_unitario: 0, subtotal: 0 },
      { tipo_item: 'EXAMEN' as const, examen_id: 500, examen_nombre: 'ADA (LCR)', cantidad: 1, precio_unitario: 20, subtotal: 20, cotizacion_es_complementaria: true },
    ];

    const previewPedido: PreviewCotizacionItem[] = [
      {
        examen_id: 500,
        nombre: 'ADA (LCR)',
        cantidad: 1,
        precio_base: 0,
        precio_final: 0,
        perfil_origen_id: null,
        perfil_origen_nombre: null,
        perfil_origen_tipo_emo: null,
      },
      {
        examen_id: 42,
        nombre: 'HEMOGRAMA',
        cantidad: 5,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 1,
        perfil_origen_nombre: 'ADMINISTRATIVO',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 42,
        nombre: 'HEMOGRAMA',
        cantidad: 4,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 3,
        perfil_origen_nombre: 'MERCADERISTA',
        perfil_origen_tipo_emo: 'RETIRO',
      },
      {
        examen_id: 7,
        nombre: 'GLUCOSA',
        cantidad: 8,
        precio_base: 0,
        precio_final: 0,
        perfil_origen_id: 2,
        perfil_origen_nombre: 'MANIPULADOR',
        perfil_origen_tipo_emo: 'ANUAL',
      },
    ];

    const rebuilt = reconstruirDetallesFacturaConPerfiles(detallesPlanos, previewPedido);
    const { grupos, examenesAdicionales } = agruparFacturaPorPerfil(rebuilt);

    expect(grupos.length).toBeGreaterThanOrEqual(3);
    expect(examenesAdicionales.filter((d) => !d.cotizacion_es_complementaria)).toHaveLength(0);
    const adaLineas = rebuilt.filter((d) => d.examen_id === 500);
    expect(adaLineas).toHaveLength(1);
    expect(adaLineas[0].cotizacion_es_complementaria).toBe(true);
    expect(adaLineas[0].precio_unitario).toBe(20);
    expect(rebuilt.filter((d) => d.perfil_origen_id === 1 && d.examen_id === 42)).toHaveLength(1);
    expect(rebuilt.filter((d) => d.examen_id === 500 && !d.cotizacion_es_complementaria)).toHaveLength(
      0
    );
  });

  it('detallesFacturaDesdeSnapshotWizard conserva perfiles y adicionales del preview', () => {
    const detallesPlanos = [
      { tipo_item: 'EXAMEN' as const, examen_id: 42, examen_nombre: 'HEMOGRAMA', cantidad: 9, precio_unitario: 10, subtotal: 90 },
      { tipo_item: 'EXAMEN' as const, examen_id: 99, examen_nombre: 'ADA', cantidad: 2, precio_unitario: 15, subtotal: 30 },
    ];
    const previewSnapshot: PreviewCotizacionItem[] = [
      {
        examen_id: 42,
        nombre: 'HEMOGRAMA',
        cantidad: 5,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 1,
        perfil_origen_nombre: 'ADMIN',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 42,
        nombre: 'HEMOGRAMA',
        cantidad: 4,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 3,
        perfil_origen_nombre: 'MERCADERISTA',
        perfil_origen_tipo_emo: 'RETIRO',
      },
      {
        examen_id: 99,
        nombre: 'ADA',
        cantidad: 2,
        precio_base: 15,
        precio_final: 15,
        perfil_origen_id: null,
        perfil_origen_nombre: null,
        perfil_origen_tipo_emo: null,
      },
    ];
    const rebuilt = detallesFacturaDesdeSnapshotWizard(detallesPlanos, previewSnapshot);
    const { grupos, examenesAdicionales } = agruparFacturaPorPerfil(rebuilt);
    const adicionales = filtrarAdicionalesFacturaDesdePreview(examenesAdicionales, previewSnapshot);
    expect(grupos).toHaveLength(2);
    expect(adicionales).toHaveLength(1);
    expect(adicionales[0]?.examen_id).toBe(99);
    expect(rebuilt.filter((d) => d.perfil_origen_id === 1 && d.examen_id === 42)[0]?.cantidad).toBe(5);
  });

  it('buildIndicePerfilOrigenPorCotizacion indexa por cotización y examen', () => {
    const idx = buildIndicePerfilOrigenPorCotizacion(
      new Map([
        [
          5,
          [
            {
              tipo_item: 'PERFIL',
              perfil_id: 10,
              tipo_emo: 'RETIRO',
              perfil_nombre: 'Retiro',
              examenes_snapshot_json: perfilSnapshot,
            },
          ],
        ],
      ])
    );
    expect(idx.get('5|42')?.perfil_origen_id).toBe(10);
    expect(idx.get('5|42')?.perfil_origen_tipo_emo).toBe('RETIRO');
  });

  it('fusionarPreviewFacturaLista marca retirado sin confundir precio 0 legítimo', () => {
    const snapNeg = buildSnapshotComplementariaNegativaDesdeAjustes({
      pedido_id: 1,
      empresa_id: 1,
      sede_id: 1,
      items: [
        {
          paciente_id: 1,
          paciente_dni: '1',
          paciente_nombre: 'Ana',
          examen_id: 42,
          examen_nombre: 'Hemograma',
          precio_unitario: 25,
          estado: 'AUSENTE',
        },
      ],
    });
    const previewPrincipal: PreviewCotizacionItem[] = [
      {
        examen_id: 42,
        nombre: 'Hemograma',
        cantidad: 5,
        precio_base: 25,
        precio_final: 25,
        tipo_item: 'EXAMEN',
        perfil_origen_id: 10,
        perfil_origen_nombre: 'Admin',
        perfil_origen_tipo_emo: 'PREOC',
      },
      {
        examen_id: 7,
        nombre: 'Glucosa',
        cantidad: 5,
        precio_base: 0,
        precio_final: 0,
        tipo_item: 'EXAMEN',
        perfil_origen_id: 10,
        perfil_origen_nombre: 'Admin',
        perfil_origen_tipo_emo: 'PREOC',
      },
    ];
    const detalles = [
      {
        tipo_item: 'EXAMEN' as const,
        examen_id: 42,
        examen_nombre: 'Hemograma',
        cantidad: 4,
        precio_unitario: 25,
        subtotal: 100,
      },
      {
        tipo_item: 'EXAMEN' as const,
        examen_id: 42,
        examen_nombre: 'Hemograma',
        cantidad: 1,
        precio_unitario: -25,
        subtotal: -25,
        cotizacion_es_complementaria: true,
      },
      {
        tipo_item: 'EXAMEN' as const,
        examen_id: 7,
        examen_nombre: 'Glucosa',
        cantidad: 5,
        precio_unitario: 0,
        subtotal: 0,
      },
    ];
    const merged = fusionarPreviewFacturaLista(previewPrincipal, detalles, [snapNeg!]);
    const hemograma = merged.find((i) => i.examen_id === 42);
    const glucosa = merged.find((i) => i.examen_id === 7);
    expect(hemograma?.retirado_de_cotizacion).toBe(true);
    expect(glucosa?.retirado_de_cotizacion).toBeFalsy();
    expect(glucosa?.precio_final).toBe(0);
  });
});
