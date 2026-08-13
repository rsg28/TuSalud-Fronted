import { describe, expect, it } from 'vitest';
import {
  agregarItemsListaPorExamenId,
  agruparPreviewCotizacionItems,
  alinearPacientesConItemsCotizacion,
  buildPacientesVistaDesdeSolicitud,
  buildPreviewItemsFromEmpleados,
  estadisticasListaCotizacion,
  enriquecerPacientesConExamenesAdicionales,
  esExamenAdicionalEfectivo,
  examenesAdicionalesEfectivosDeEmpleado,
  sanitizarExamenesAdicionalesIds,
  filtrarIndicesExtrasDesdePreviewPedido,
  mergeItemsCotizacionConPreviewPedido,
  pacientesAlineadosConPreviewItems,
  perfilesCatalogoDeEmpleado,
  resumenPerfilesOrigenParaExamen,
  totalesCantidadPorExamenId,
} from './cotizacionPreview';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';

describe('agregarItemsListaPorExamenId', () => {
  it('suma cantidades del mismo examen_id en un solo renglón', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 42,
        nombre: 'Agudeza visual',
        cantidad: 1,
        precio_base: 15,
        precio_final: 15,
        perfil_origen_id: 1,
        perfil_origen_nombre: 'Admin',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 42,
        nombre: 'Agudeza visual',
        cantidad: 1,
        precio_base: 15,
        precio_final: 15,
        perfil_origen_id: 2,
        perfil_origen_nombre: 'Operario',
        perfil_origen_tipo_emo: 'PREOC',
      },
      {
        examen_id: 7,
        nombre: 'Glucosa',
        cantidad: 3,
        precio_base: 8,
        precio_final: 8,
      },
    ];

    const lista = agregarItemsListaPorExamenId(items);
    expect(lista).toHaveLength(2);
    expect(lista.find((i) => i.examen_id === 42)?.cantidad).toBe(2);
    expect(lista.find((i) => i.examen_id === 7)?.cantidad).toBe(3);
    expect(lista.map((i) => i.nombre)).toEqual(['Agudeza visual', 'Glucosa']);
    const stats = estadisticasListaCotizacion(items);
    expect(stats).toEqual({ examenesUnicos: 2, lineasInternas: 3, unidades: 5 });
    const totales = totalesCantidadPorExamenId(items);
    for (const row of lista) {
      expect(row.cantidad).toBe(totales.get(Number(row.examen_id)));
      expect(row.perfil_origen_id).toBeNull();
    }
  });

  it('resumenPerfilesOrigenParaExamen lista todos los perfiles que aportan cantidad', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 42,
        nombre: 'Hemograma',
        cantidad: 2,
        precio_base: 15,
        precio_final: 15,
        perfil_origen_id: 453,
        perfil_origen_nombre: 'MANIPULADOR DE ALIMENTOS',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 42,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 15,
        precio_final: 15,
        perfil_origen_id: 453,
        perfil_origen_nombre: 'MANIPULADOR DE ALIMENTOS',
        perfil_origen_tipo_emo: 'RETIRO',
      },
    ];
    const resumen = resumenPerfilesOrigenParaExamen(items, 42);
    expect(resumen).toHaveLength(2);
    expect(resumen.find((r) => r.tipoEmo === 'ANUAL')?.cantidad).toBe(2);
    expect(resumen.find((r) => r.tipoEmo === 'RETIRO')?.cantidad).toBe(1);
  });
});

describe('mergeItemsCotizacionConPreviewPedido', () => {
  it('añade líneas de perfiles faltantes y conserva precios cotizados', () => {
    const itemsCot: PreviewCotizacionItem[] = [
      {
        examen_id: 10,
        nombre: 'Hemograma',
        cantidad: 2,
        precio_base: 12,
        precio_final: 15,
      },
    ];
    const preview: PreviewCotizacionItem[] = [
      {
        examen_id: 10,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 12,
        precio_final: 0,
        perfil_origen_id: 1,
        perfil_origen_nombre: 'Admin',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 10,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 12,
        precio_final: 0,
        perfil_origen_id: 2,
        perfil_origen_nombre: 'Operario',
        perfil_origen_tipo_emo: 'PREOC',
      },
    ];

    const merged = mergeItemsCotizacionConPreviewPedido(itemsCot, preview);
    expect(merged).toHaveLength(2);
    expect(merged.every((i) => i.precio_final === 15)).toBe(true);
    expect(merged.map((i) => i.perfil_origen_id).sort()).toEqual([1, 2]);
  });

  it('no reincorpora línea adicional legacy si el pedido ya cubre el examen por perfil', () => {
    const itemsCot: PreviewCotizacionItem[] = [
      {
        examen_id: 42,
        nombre: 'Hemograma',
        cantidad: 4,
        precio_base: 10,
        precio_final: 10,
        tipo_item: 'EXAMEN',
      },
    ];
    const previewPedido: PreviewCotizacionItem[] = [
      {
        examen_id: 42,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 10,
        precio_final: 10,
        tipo_item: 'EXAMEN',
        perfil_origen_id: 10,
        perfil_origen_nombre: 'Admin',
        perfil_origen_tipo_emo: 'ANUAL',
      },
    ];
    const merged = mergeItemsCotizacionConPreviewPedido(itemsCot, previewPedido);
    expect(merged).toHaveLength(1);
    expect(merged[0].perfil_origen_id).toBe(10);
    expect(merged[0].cantidad).toBe(1);
  });

  it('descarta líneas huérfanas que no están en el pedido actual', () => {
    const itemsCot: PreviewCotizacionItem[] = [
      {
        examen_id: 99,
        nombre: 'Antecedentes',
        cantidad: 1,
        precio_base: 0,
        precio_final: 0,
        tipo_item: 'EXAMEN',
      },
      {
        examen_id: 42,
        nombre: 'Hemograma adicional',
        cantidad: 2,
        precio_base: 10,
        precio_final: 10,
        tipo_item: 'EXAMEN',
      },
    ];
    const previewPedido: PreviewCotizacionItem[] = [
      {
        examen_id: 42,
        nombre: 'Hemograma adicional',
        cantidad: 2,
        precio_base: 10,
        precio_final: 10,
        tipo_item: 'EXAMEN',
      },
    ];
    const merged = mergeItemsCotizacionConPreviewPedido(itemsCot, previewPedido);
    expect(merged).toHaveLength(1);
    expect(merged[0].examen_id).toBe(42);
  });

  it('conserva ANUAL y RETIRO del mismo perfil cuando comparten examen_id', () => {
    const preview: PreviewCotizacionItem[] = [
      {
        examen_id: 10,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 12,
        precio_final: 0,
        perfil_origen_id: 453,
        perfil_origen_nombre: 'MANIPULADOR DE ALIMENTOS',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 10,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 12,
        precio_final: 0,
        perfil_origen_id: 453,
        perfil_origen_nombre: 'MANIPULADOR DE ALIMENTOS',
        perfil_origen_tipo_emo: 'RETIRO',
      },
    ];

    const merged = mergeItemsCotizacionConPreviewPedido([], preview);
    expect(merged).toHaveLength(2);
    expect(merged.map((i) => i.perfil_origen_tipo_emo).sort()).toEqual(['ANUAL', 'RETIRO']);
  });
});

describe('agruparPreviewCotizacionItems', () => {
  it('agrupa exámenes por perfil_origen y deja extras al final', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 1,
        nombre: 'Hemograma',
        cantidad: 2,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 5,
        perfil_origen_nombre: 'Básico',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 2,
        nombre: 'Glucosa',
        cantidad: 1,
        precio_base: 8,
        precio_final: 8,
        perfil_origen_id: 5,
        perfil_origen_nombre: 'Básico',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 99,
        nombre: 'Extra RX',
        cantidad: 1,
        precio_base: 20,
        precio_final: 20,
      },
    ];

    const { perfiles, extras } = agruparPreviewCotizacionItems(items);
    expect(perfiles).toHaveLength(1);
    expect(perfiles[0].nombre).toBe('Básico');
    expect(perfiles[0].indicesExamenes).toEqual([0, 1]);
    expect(perfiles[0].indicesPerfil).toEqual([]);
    expect(extras).toEqual([2]);
  });

  it('PERFIL sin perfil_id (creado desde cero) va a perfiles, no a extras', () => {
    const items: PreviewCotizacionItem[] = [
      {
        tipo_item: 'PERFIL',
        examen_id: 0,
        nombre: 'ada',
        cantidad: 1,
        precio_base: 0,
        precio_final: 0,
        perfil_id: null,
        tipo_emo: 'PREOC',
      },
    ];

    const { perfiles, extras } = agruparPreviewCotizacionItems(items);
    expect(extras).toEqual([]);
    expect(perfiles).toHaveLength(1);
    expect(perfiles[0].nombre).toBe('ada');
    expect(perfiles[0].perfilId).toBeNull();
    expect(perfiles[0].indicesPerfil).toEqual([0]);
  });

  it('agrupa exámenes con perfil_origen bajo el mismo perfil', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 1,
        nombre: 'Hemograma',
        cantidad: 3,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 5,
        perfil_origen_nombre: 'Básico Sedes',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 2,
        nombre: 'Glucosa',
        cantidad: 3,
        precio_base: 8,
        precio_final: 8,
        perfil_origen_id: 5,
        perfil_origen_nombre: 'Básico Sedes',
        perfil_origen_tipo_emo: 'ANUAL',
      },
    ];
    const { perfiles } = agruparPreviewCotizacionItems(items);
    expect(perfiles).toHaveLength(1);
    expect(perfiles[0].indicesExamenes).toEqual([0, 1]);
    expect(perfiles[0].indicesPerfil).toEqual([]);
  });

  it('une el mismo nombre de perfil con distintos tipos EMO en un solo bloque', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 1,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 5,
        perfil_origen_nombre: 'Operativo',
        perfil_origen_tipo_emo: 'PREOC',
      },
      {
        examen_id: 2,
        nombre: 'Audiometría',
        cantidad: 1,
        precio_base: 20,
        precio_final: 20,
        perfil_origen_id: 5,
        perfil_origen_nombre: 'Operativo',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      {
        examen_id: 1,
        nombre: 'Hemograma',
        cantidad: 1,
        precio_base: 10,
        precio_final: 10,
        perfil_origen_id: 8,
        perfil_origen_nombre: 'operativo',
        perfil_origen_tipo_emo: 'RETIRO',
      },
    ];
    const { perfiles } = agruparPreviewCotizacionItems(items);
    expect(perfiles).toHaveLength(1);
    expect(perfiles[0].nombre).toMatch(/Operativo/i);
    expect(perfiles[0].tiposEmo).toEqual(['PREOC', 'ANUAL', 'RETIRO']);
    expect(perfiles[0].variantes).toHaveLength(3);
    expect(perfiles[0].tipoEmo).toBeNull();
  });
});

describe('perfilesCatalogoDeEmpleado', () => {
  it('combina perfiles_aplicados con campos legacy sin duplicar', () => {
    const list = perfilesCatalogoDeEmpleado({
      examenes_asignados: [1, 2],
      perfiles_aplicados: [
        { emo_perfil_id: 10, perfil_nombre: 'Operario', emo_tipo: 'PREOC' },
        { emo_perfil_id: 11, perfil_nombre: 'Anual mina', emo_tipo: 'ANUAL' },
      ],
      emo_perfil_id: 10,
      emo_tipo: 'PREOC',
      perfil_nombre: 'Operario',
    });
    expect(list).toHaveLength(2);
  });
});

describe('filtrarIndicesExtrasDesdePreviewPedido', () => {
  it('solo deja extras que son adicionales reales en el pedido', () => {
    const items: PreviewCotizacionItem[] = [
      {
        examen_id: 1,
        nombre: 'Triaje',
        cantidad: 1,
        precio_base: 5,
        precio_final: 5,
        perfil_origen_id: 10,
        perfil_origen_nombre: 'Admin',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      { examen_id: 99, nombre: 'Oftalmológico', cantidad: 1, precio_base: 8, precio_final: 8 },
      { examen_id: 77, nombre: 'Huérfano', cantidad: 1, precio_base: 0, precio_final: 0 },
    ];
    const preview: PreviewCotizacionItem[] = [
      {
        examen_id: 1,
        nombre: 'Triaje',
        cantidad: 1,
        precio_base: 5,
        precio_final: 5,
        perfil_origen_id: 10,
        perfil_origen_nombre: 'Admin',
        perfil_origen_tipo_emo: 'ANUAL',
      },
      { examen_id: 99, nombre: 'Oftalmológico', cantidad: 1, precio_base: 8, precio_final: 8 },
    ];
    const { extras } = agruparPreviewCotizacionItems(items);
    const filtrados = filtrarIndicesExtrasDesdePreviewPedido(items, extras, preview);
    expect(filtrados).toEqual([1]);
    expect(items[filtrados[0]]?.examen_id).toBe(99);
  });
});

describe('buildPreviewItemsFromEmpleados', () => {
  it('un paciente con dos perfiles genera dos grupos de origen', async () => {
    const items = await buildPreviewItemsFromEmpleados(
      [
        {
          examenes_asignados: [1, 2, 3, 4],
          examenes_por_perfil: {
            '10:PREOC': [1, 2],
            '11:ANUAL': [3, 4],
          },
          perfiles_aplicados: [
            { emo_perfil_id: 10, perfil_nombre: 'Preocupacional', emo_tipo: 'PREOC' },
            { emo_perfil_id: 11, perfil_nombre: 'Anual', emo_tipo: 'ANUAL' },
          ],
        },
      ],
      {
        1: { id: 1, nombre: 'Ex A', precio: 10 },
        2: { id: 2, nombre: 'Ex B', precio: 10 },
        3: { id: 3, nombre: 'Ex C', precio: 10 },
        4: { id: 4, nombre: 'Ex D', precio: 10 },
      }
    );

    const { perfiles, extras } = agruparPreviewCotizacionItems(items);
    expect(extras).toHaveLength(0);
    expect(perfiles).toHaveLength(2);
    expect(items.filter((i) => i.perfil_origen_id === 10)).toHaveLength(2);
    expect(items.filter((i) => i.perfil_origen_id === 11)).toHaveLength(2);
  });

  it('mismo examen en dos perfiles del paciente cuenta en ambos buckets', async () => {
    const items = await buildPreviewItemsFromEmpleados(
      [
        {
          examenes_asignados: [10, 11],
          examenes_por_perfil: {
            '453:ANUAL': [10, 11],
            '453:RETIRO': [10],
          },
          perfiles_aplicados: [
            { emo_perfil_id: 453, perfil_nombre: 'MANIPULADOR DE ALIMENTOS', emo_tipo: 'ANUAL' },
            { emo_perfil_id: 453, perfil_nombre: 'MANIPULADOR DE ALIMENTOS', emo_tipo: 'RETIRO' },
          ],
        },
      ],
      {
        10: { id: 10, nombre: 'Hemograma', precio: 12 },
        11: { id: 11, nombre: 'Glucosa', precio: 8 },
      }
    );

    const anual = items.filter((i) => i.perfil_origen_tipo_emo === 'ANUAL');
    const retiro = items.filter((i) => i.perfil_origen_tipo_emo === 'RETIRO');
    expect(anual.map((i) => i.examen_id).sort()).toEqual([10, 11]);
    expect(retiro.map((i) => i.examen_id)).toEqual([10]);

    const lista = agregarItemsListaPorExamenId(items);
    expect(lista.find((i) => i.examen_id === 10)?.cantidad).toBe(2);
    expect(lista.find((i) => i.examen_id === 11)?.cantidad).toBe(1);
  });
});

describe('enriquecerPacientesConExamenesAdicionales', () => {
  it('marca como adicional sólo los exámenes que no están en el catálogo del perfil', async () => {
    const pacientes = await enriquecerPacientesConExamenesAdicionales(
      [
        {
          id: 1,
          dni: '111',
          nombre_completo: 'Juan Pérez',
          perfiles_aplicados: [{ emo_perfil_id: 10, perfil_nombre: 'Admin', emo_tipo: 'ANUAL' }],
          examenes_por_perfil: { '10:ANUAL': [1, 2] },
          examenes_adicionales_ids: [99],
          examenes: [
            { examen_id: 1, nombre: 'Triaje' },
            { examen_id: 2, nombre: 'Hemograma' },
            { examen_id: 99, nombre: 'Oftalmológico' },
          ],
        },
      ]
    );

    expect(pacientes[0].examenes?.find((e) => e.examen_id === 1)?.es_adicional).toBe(false);
    expect(pacientes[0].examenes?.find((e) => e.examen_id === 2)?.es_adicional).toBe(false);
    expect(pacientes[0].examenes?.find((e) => e.examen_id === 99)?.es_adicional).toBe(true);
  });

  it('examen del catálogo del perfil no se marca adicional aunque esté en la lista del paciente', async () => {
    const pacientes = await enriquecerPacientesConExamenesAdicionales(
      [
        {
          id: 1,
          dni: '111',
          nombre_completo: 'Ana',
          perfiles_aplicados: [{ emo_perfil_id: 10, perfil_nombre: 'Admin', emo_tipo: 'ANUAL' }],
          examenes_por_perfil: { '10:ANUAL': [42] },
          examenes: [{ examen_id: 42, nombre: 'Hemograma' }],
        },
      ]
    );
    expect(pacientes[0].examenes?.[0]?.es_adicional).toBe(false);
  });

  it('hemograma en catálogo del perfil no se marca adicional aunque venga de adicionales del archivo', async () => {
    const pacientes = await enriquecerPacientesConExamenesAdicionales(
      [
        {
          id: 1,
          dni: '111',
          nombre_completo: 'Ana',
          perfiles_aplicados: [{ emo_perfil_id: 10, perfil_nombre: 'Admin', emo_tipo: 'ANUAL' }],
          examenes_por_perfil: { '10:ANUAL': [42] },
          examenes: [{ examen_id: 42, nombre: 'Hemograma' }],
          examenes_adicionales_ids: [42],
        },
      ]
    );
    expect(pacientes[0].examenes?.[0]?.es_adicional).toBe(false);
  });
});

describe('buildPreviewItemsFromEmpleados separación perfil vs adicional', () => {
  it('hemograma en catálogo del perfil va al perfil; oftalmológico fuera del catálogo va a adicionales', async () => {
    const items = await buildPreviewItemsFromEmpleados(
      [
        {
          examenes_asignados: [42, 99],
          examenes_adicionales_ids: [99],
          examenes_por_perfil: { '10:ANUAL': [42, 43] },
          perfiles_aplicados: [
            { emo_perfil_id: 10, perfil_nombre: 'Administrativo', emo_tipo: 'ANUAL' },
          ],
        },
      ],
      {
        42: { id: 42, nombre: 'Hemograma completo', precio: 10 },
        43: { id: 43, nombre: 'Triaje', precio: 5 },
        99: { id: 99, nombre: 'Oftalmológico', precio: 8 },
      }
    );

    const hemograma = items.filter((i) => i.examen_id === 42);
    expect(hemograma).toHaveLength(1);
    expect(hemograma[0].perfil_origen_id).toBe(10);
    expect(hemograma[0].cantidad).toBe(1);

    /** Oftalmológico no figura en el catálogo del perfil del paciente → va al bloque de adicionales. */
    const oftal = items.find((i) => i.examen_id === 99);
    expect(oftal?.perfil_origen_id ?? null).toBeNull();
    expect(oftal?.cantidad).toBe(1);
  });

  it('hemograma en catálogo del perfil cuenta como perfil aunque venga de adicionales del archivo', async () => {
    const items = await buildPreviewItemsFromEmpleados(
      [
        {
          examenes_asignados: [42, 43],
          examenes_adicionales_ids: [42],
          examenes_por_perfil: { '10:ANUAL': [42, 43] },
          perfiles_aplicados: [
            { emo_perfil_id: 10, perfil_nombre: 'Administrativo', emo_tipo: 'ANUAL' },
          ],
        },
      ],
      {
        42: { id: 42, nombre: 'Hemograma completo', precio: 10 },
        43: { id: 43, nombre: 'Triaje', precio: 5 },
      }
    );

    const hemograma = items.find((i) => i.examen_id === 42);
    expect(hemograma?.perfil_origen_id).toBe(10);

    const { perfiles, extras } = agruparPreviewCotizacionItems(items);
    expect(perfiles).toHaveLength(1);
    expect(extras).toHaveLength(0);
  });

  it('adicional explícito fuera del catálogo del perfil va al bloque de adicionales', async () => {
    const items = await buildPreviewItemsFromEmpleados(
      [
        {
          examenes_asignados: [1, 88],
          examenes_adicionales_ids: [88],
          examenes_por_perfil: { '3:RETIRO': [1] },
          emo_perfil_id: 3,
          emo_tipo: 'RETIRO',
          perfiles_aplicados: [
            { emo_perfil_id: 3, perfil_nombre: 'MERCADERISTA', emo_tipo: 'RETIRO' },
          ],
        },
      ],
      {
        1: { id: 1, nombre: 'Triaje', precio: 5 },
        88: { id: 88, nombre: 'Electrocardiograma', precio: 20 },
      }
    );

    const triaje = items.find((i) => i.examen_id === 1);
    expect(triaje?.perfil_origen_id).toBe(3);
    const ecg = items.find((i) => i.examen_id === 88);
    expect(ecg?.perfil_origen_id ?? null).toBeNull();
  });
});

describe('alinearPacientesConItemsCotizacion', () => {
  it('marca adicional y agrega examen que está en cotización pero no en el paciente', () => {
    const pacientes = alinearPacientesConItemsCotizacion(
      [
        {
          id: 1,
          dni: '111',
          nombre_completo: 'Juan',
          perfiles_aplicados: [{ emo_perfil_id: 10, perfil_nombre: 'Admin', emo_tipo: 'ANUAL' }],
          examenes: [{ examen_id: 1, nombre: 'Triaje', es_adicional: false }],
        },
      ],
      [
        {
          examen_id: 1,
          nombre: 'Triaje',
          cantidad: 1,
          precio_base: 5,
          precio_final: 5,
          tipo_item: 'EXAMEN',
          perfil_origen_id: 10,
          perfil_origen_nombre: 'Admin',
          perfil_origen_tipo_emo: 'ANUAL',
        },
        {
          examen_id: 99,
          nombre: 'Oftalmológico',
          cantidad: 1,
          precio_base: 8,
          precio_final: 8,
          tipo_item: 'EXAMEN',
        },
      ]
    );

    expect(pacientes[0].examenes?.map((e) => e.examen_id).sort()).toEqual([1, 99]);
    expect(pacientes[0].examenes?.find((e) => e.examen_id === 99)?.es_adicional).toBe(true);
    expect(pacientes[0].examenes?.find((e) => e.examen_id === 1)?.es_adicional).toBe(false);
  });

  it('no marca adicional si el examen pertenece al perfil del paciente aunque existan líneas globales sin perfil', () => {
    const pacientes = pacientesAlineadosConPreviewItems(
      [
        {
          id: 8,
          dni: '10000008',
          nombre_completo: 'Pedro',
          perfiles_aplicados: [
            { emo_perfil_id: 2, perfil_nombre: 'MANIPULADOR DE ALIMENTOS', emo_tipo: 'RETIRO' },
          ],
          examenes: [{ examen_id: 42, nombre: 'HEMOGRAMA COMPLETO', es_adicional: false }],
          examenes_adicionales_ids: [42],
        },
      ],
      [
        {
          examen_id: 42,
          nombre: 'HEMOGRAMA COMPLETO',
          cantidad: 1,
          precio_base: 10,
          precio_final: 0,
          tipo_item: 'EXAMEN',
          perfil_origen_id: 2,
          perfil_origen_nombre: 'MANIPULADOR DE ALIMENTOS',
          perfil_origen_tipo_emo: 'RETIRO',
        },
        {
          examen_id: 42,
          nombre: 'HEMOGRAMA COMPLETO',
          cantidad: 2,
          precio_base: 10,
          precio_final: 0,
          tipo_item: 'EXAMEN',
        },
      ]
    );

    expect(pacientes[0].examenes?.find((e) => e.examen_id === 42)?.es_adicional).toBe(false);
  });

  it('conserva adicional por paciente aunque el mismo examen esté en perfil de otros (snapshot wizard)', () => {
    const pacientes = pacientesAlineadosConPreviewItems(
      [
        {
          id: 1,
          dni: '10000000',
          nombre_completo: 'Mendoza',
          perfiles_aplicados: [
            { emo_perfil_id: 452, perfil_nombre: 'ADMINISTRATIVO', emo_tipo: 'PREOC' },
          ],
          examenes: [
            { examen_id: 8, nombre: 'GLUCOSA', es_adicional: false },
            { examen_id: 1, nombre: 'TRIAJE', es_adicional: false },
            { examen_id: 42, nombre: 'HEMOGRAMA COMPLETO', es_adicional: true },
          ],
          examenes_adicionales_ids: [42],
          examenes_por_perfil: { '452:PREOC': [8, 1] },
        },
        {
          id: 2,
          dni: '10000001',
          nombre_completo: 'Flores',
          perfiles_aplicados: [
            { emo_perfil_id: 453, perfil_nombre: 'MANIPULADOR DE ALIMENTOS', emo_tipo: 'ANUAL' },
          ],
          examenes: [
            { examen_id: 42, nombre: 'HEMOGRAMA COMPLETO', es_adicional: false },
            { examen_id: 1, nombre: 'TRIAJE', es_adicional: false },
          ],
          examenes_adicionales_ids: [],
          examenes_por_perfil: { '453:ANUAL': [42, 1] },
        },
      ],
      [
        {
          examen_id: 8,
          nombre: 'GLUCOSA',
          cantidad: 1,
          precio_base: 0,
          precio_final: 0,
          tipo_item: 'EXAMEN',
          perfil_origen_id: 452,
          perfil_origen_nombre: 'ADMINISTRATIVO',
          perfil_origen_tipo_emo: 'PREOC',
        },
        {
          examen_id: 1,
          nombre: 'TRIAJE',
          cantidad: 2,
          precio_base: 0,
          precio_final: 0,
          tipo_item: 'EXAMEN',
          perfil_origen_id: 452,
          perfil_origen_nombre: 'ADMINISTRATIVO',
          perfil_origen_tipo_emo: 'PREOC',
        },
        {
          examen_id: 42,
          nombre: 'HEMOGRAMA COMPLETO',
          cantidad: 1,
          precio_base: 0,
          precio_final: 0,
          tipo_item: 'EXAMEN',
          perfil_origen_id: 453,
          perfil_origen_nombre: 'MANIPULADOR DE ALIMENTOS',
          perfil_origen_tipo_emo: 'ANUAL',
        },
        {
          examen_id: 42,
          nombre: 'HEMOGRAMA COMPLETO',
          cantidad: 1,
          precio_base: 0,
          precio_final: 0,
          tipo_item: 'EXAMEN',
        },
      ]
    );

    expect(pacientes[0].examenes?.find((e) => e.examen_id === 42)?.es_adicional).toBe(true);
    expect(pacientes[1].examenes?.find((e) => e.examen_id === 42)?.es_adicional).toBe(false);
  });

  it('buildPreview no duplica en adicionales exámenes que ya están en el catálogo del perfil', async () => {
    const items = await buildPreviewItemsFromEmpleados(
      [
        {
          examenes_asignados: [1, 42],
          examenes_adicionales_ids: [42],
          examenes_por_perfil: { '2:RETIRO': [1, 42] },
          perfiles_aplicados: [
            { emo_perfil_id: 2, perfil_nombre: 'MANIPULADOR DE ALIMENTOS', emo_tipo: 'RETIRO' },
          ],
        },
      ],
      {
        1: { id: 1, nombre: 'TRIAJE', precio: 5 },
        42: { id: 42, nombre: 'HEMOGRAMA COMPLETO', precio: 10 },
      }
    );

    const { perfiles, extras } = agruparPreviewCotizacionItems(items);
    expect(perfiles).toHaveLength(1);
    expect(perfiles[0].indicesExamenes).toHaveLength(2);
    expect(extras).toHaveLength(0);
  });
});

describe('buildPacientesVistaDesdeSolicitud', () => {
  it('arma pacientes solo con exámenes de la solicitud', () => {
    const vista = buildPacientesVistaDesdeSolicitud({
      pacientes: [
        {
          id: 1,
          pedido_paciente_id: 50,
          dni: '12345678',
          nombre_completo: 'Juan Pérez',
        },
      ],
      examenes: [
        {
          solicitud_agregar_paciente_id: 1,
          examen_id: 10,
          examen_nombre: 'Audiometría',
        },
        {
          solicitud_agregar_paciente_id: null,
          examen_id: 20,
          examen_nombre: 'Rayos X',
        },
      ],
    });

    expect(vista).toHaveLength(1);
    expect(vista[0].nombre_completo).toBe('Juan Pérez');
    expect(vista[0].examenes?.map((e) => e.examen_id).sort()).toEqual([10, 20]);
    expect(vista[0].examenes?.find((e) => e.examen_id === 10)?.es_adicional).toBe(true);
  });
});

describe('regla perfil vs adicional', () => {
  it('adicional en perfil se ignora: no es adicional efectivo', () => {
    const emp = {
      examenes_asignados: [1, 42],
      examenes_adicionales_ids: [42],
      examenes_por_perfil: { '2:RETIRO': [1, 42] },
      perfiles_aplicados: [
        { emo_perfil_id: 2, perfil_nombre: 'MANIPULADOR', emo_tipo: 'RETIRO' as const },
      ],
    };
    expect(esExamenAdicionalEfectivo(emp, 42)).toBe(false);
    expect(esExamenAdicionalEfectivo(emp, 1)).toBe(false);
    expect(examenesAdicionalesEfectivosDeEmpleado(emp)).toEqual([]);
  });

  it('adicional con mismo nombre que examen del perfil se ignora aunque el ID difiera', () => {
    const emp = {
      examenes_asignados: [1, 42],
      examenes_adicionales_ids: [42],
      examenes_por_perfil: { '2:RETIRO': [1, 99] },
      perfiles_aplicados: [
        { emo_perfil_id: 2, perfil_nombre: 'MANIPULADOR', emo_tipo: 'RETIRO' as const },
      ],
    };
    const catalog = {
      1: { nombre: 'TRIAJE' },
      42: { nombre: 'HEMOGRAMA COMPLETO' },
      99: { nombre: 'HEMOGRAMA COMPLETO' },
    };
    expect(esExamenAdicionalEfectivo(emp, 42, catalog)).toBe(false);
    expect(sanitizarExamenesAdicionalesIds(emp, catalog)).toEqual([]);
  });

  it('solo los marcados adicional y fuera del perfil van al bloque adicionales', async () => {
    const items = await buildPreviewItemsFromEmpleados(
      [
        {
          examenes_asignados: [1, 88],
          examenes_adicionales_ids: [88],
          examenes_por_perfil: { '3:RETIRO': [1] },
          perfiles_aplicados: [
            { emo_perfil_id: 3, perfil_nombre: 'MERCADERISTA', emo_tipo: 'RETIRO' },
          ],
        },
      ],
      {
        1: { id: 1, nombre: 'Triaje', precio: 5 },
        88: { id: 88, nombre: 'Electrocardiograma', precio: 20 },
      }
    );
    const { extras } = agruparPreviewCotizacionItems(items);
    expect(extras).toHaveLength(1);
    expect(items[extras[0]!]?.examen_id).toBe(88);
  });
});
