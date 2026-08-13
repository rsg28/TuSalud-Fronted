/**
 * Tests: export GF no debe dejar exámenes bajo "SIN CATEGORÍA" cuando
 * hay categoría en el ítem, en el mapa de enriquecimiento, o en el snapshot.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/services/api', () => ({
  api: { request: vi.fn(), baseUrl: '' },
}));
vi.mock('@/services/storage', () => ({
  storage: { getToken: vi.fn(async () => null) },
}));

import {
  aplicarMapaCategoriasAParseo,
  borradorParseoAItemsGf,
} from './exportarBorradorGf';
import {
  buildCotizacionWorkbook,
  categoriaDesdeItem,
  type CotizacionExportItem,
} from './exportarCotizacionExcel';
import type { BorradorParseo } from './borradorCotizacionParseo';

function parseoSinCategorias(): BorradorParseo {
  return {
    version: 1,
    nombre_archivo: 'propuesta-test.xlsx',
    items: [
      {
        tipo_item: 'PERFIL',
        nombre_archivo: 'Operativo',
        tipo_emo: 'PREOC',
        cantidad: 1,
        precio_archivo: 50,
        matched: true,
        perfil_id: 10,
        nombre_bd: 'Operativo',
        examenes: [
          {
            nombre_archivo: 'Hemograma completo',
            precio_archivo: 25,
            matched: true,
            examen_id: 101,
            nombre_bd: 'Hemograma completo',
            categoria_nombre: null,
            evaluacion_origen: null,
          },
          {
            nombre_archivo: 'Audiometría tonal',
            precio_archivo: 25,
            matched: true,
            examen_id: 102,
            nombre_bd: 'Audiometría tonal',
            // sin categoria_nombre (propuesta antigua)
          },
        ],
      },
      {
        tipo_item: 'PERFIL',
        nombre_archivo: 'Operativo',
        tipo_emo: 'ANUAL',
        cantidad: 1,
        precio_archivo: 30,
        matched: true,
        perfil_id: 10,
        nombre_bd: 'Operativo',
        examenes: [
          {
            nombre_archivo: 'Hemograma completo',
            precio_archivo: 30,
            matched: true,
            examen_id: 101,
            nombre_bd: 'Hemograma completo',
          },
        ],
      },
    ],
    resumen: {
      perfiles_total: 2,
      perfiles_matched: 2,
      perfiles_unmatched_nombres: [],
      examenes_total: 0,
      examenes_matched: 0,
      examenes_unmatched_nombres: [],
      puede_adjuntar: true,
    },
  };
}

async function categoriasEnHoja(items: CotizacionExportItem[]): Promise<string[]> {
  const wb = await buildCotizacionWorkbook(
    {
      id: 1,
      numero_cotizacion: 'TEST-001',
      empresa_nombre: 'Empresa Test',
      empresa_ruc: '20123456789',
      total: 100,
    },
    items
  );
  const sheet = wb.worksheets[0]!;
  const cats: string[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber < 6) return;
    const v = String(row.getCell(2).value ?? '').trim();
    if (v) cats.push(v.toUpperCase());
  });
  return cats;
}

describe('categoriaDesdeItem', () => {
  it('lee categoria_nombre del ítem', () => {
    const it: CotizacionExportItem = {
      tipo_item: 'EXAMEN',
      nombre: 'Hemograma',
      cantidad: 1,
      precio_final: 10,
      categoria_nombre: 'Laboratorio',
    };
    expect(categoriaDesdeItem(it, null, 'Hemograma')).toBe('LABORATORIO');
  });

  it('lee categorías[].id del snapshot histórico (nombre en id)', () => {
    const it: CotizacionExportItem = {
      tipo_item: 'EXAMEN',
      examen_id: 5,
      nombre: 'Audiometría',
      cantidad: 1,
      precio_final: 20,
    };
    const snap = {
      categorias: [
        {
          id: 'Audiometría',
          examenes: [{ examen_id: 5, nombre: 'Audiometría' }],
        },
      ],
    };
    expect(categoriaDesdeItem(it, snap, 'Audiometría')).toBe('AUDIOMETRÍA');
  });

  it('lee categorías[].nombre del snapshot nuevo', () => {
    const it: CotizacionExportItem = {
      tipo_item: 'EXAMEN',
      examen_id: 7,
      nombre: 'Rayos X',
      cantidad: 1,
      precio_final: 40,
    };
    const snap = {
      categorias: [
        {
          nombre: 'Radiología',
          examenes: [{ examen_id: 7, nombre: 'Rayos X tórax' }],
        },
      ],
    };
    expect(categoriaDesdeItem(it, snap, 'Rayos X tórax')).toBe('RADIOLOGÍA');
  });
});

describe('aplicarMapaCategoriasAParseo + GF', () => {
  it('enriquece propuestas antiguas sin categoría y el Excel no tiene SIN CATEGORÍA', async () => {
    const raw = parseoSinCategorias();
    const porId = new Map<number, string>([
      [101, 'LABORATORIO'],
      [102, 'AUDIOMETRÍA'],
    ]);
    const enriched = aplicarMapaCategoriasAParseo(raw, porId);
    for (const it of enriched.items) {
      if (it.tipo_item !== 'PERFIL') continue;
      for (const ex of it.examenes) {
        expect(ex.categoria_nombre).toBeTruthy();
        expect(String(ex.categoria_nombre).toUpperCase()).not.toBe('SIN CATEGORÍA');
      }
    }

    const items = borradorParseoAItemsGf(enriched);
    expect(items.every((i) => i.categoria_nombre)).toBe(true);

    const cats = await categoriasEnHoja(items);
    expect(cats.length).toBeGreaterThan(0);
    expect(cats.some((c) => c.includes('SIN CATEGORÍA'))).toBe(false);
    expect(cats.some((c) => c.includes('LABORATORIO'))).toBe(true);
    expect(cats.some((c) => c.includes('AUDIOMETRÍA') || c.includes('AUDIOMETRIA'))).toBe(
      true
    );
  });

  it('borradorParseoAItemsGf sin mapa deja SIN CATEGORÍA (regresión a detectar)', async () => {
    const items = borradorParseoAItemsGf(parseoSinCategorias());
    const cats = await categoriasEnHoja(items);
    // Sin enriquecer, el bug original aparece — este test documenta el fallo.
    expect(cats.some((c) => c.includes('SIN CATEGORÍA'))).toBe(true);
  });
});

describe('buildCotizacionWorkbook con categoría en item', () => {
  it('agrupa bajo LABORATORIO / AUDIOMETRÍA, no SIN CATEGORÍA', async () => {
    const items: CotizacionExportItem[] = [
      {
        tipo_item: 'EXAMEN',
        nombre: 'Hemograma',
        cantidad: 1,
        precio_final: 25,
        categoria_nombre: 'Laboratorio',
        examenes_snapshot_json: {
          origen: 'examen_de_perfil',
          perfil_nombre: 'Básico',
          tipo_emo: 'PREOC',
          categoria_nombre: 'Laboratorio',
        },
      },
      {
        tipo_item: 'EXAMEN',
        nombre: 'Audiometría',
        cantidad: 1,
        precio_final: 30,
        categoria_nombre: 'Audiometría',
        examenes_snapshot_json: {
          origen: 'examen_de_perfil',
          perfil_nombre: 'Básico',
          tipo_emo: 'PREOC',
          categoria_nombre: 'Audiometría',
        },
      },
    ];
    const cats = await categoriasEnHoja(items);
    expect(cats.some((c) => c.includes('SIN CATEGORÍA'))).toBe(false);
    expect(cats).toEqual(
      expect.arrayContaining([expect.stringMatching(/LABORATORIO/), expect.stringMatching(/AUDIOMETR/)])
    );
  });

  it('resuelve categoría desde snapshot con id=nombre (legacy)', async () => {
    const items: CotizacionExportItem[] = [
      {
        tipo_item: 'EXAMEN',
        examen_id: 55,
        nombre: 'Electrocardiograma',
        cantidad: 1,
        precio_final: 45,
        examenes_snapshot_json: {
          origen: 'examen_de_perfil',
          perfil_nombre: 'Administrativo',
          tipo_emo: 'ANUAL',
          categorias: [
            {
              id: 'Cardiología',
              examenes: [{ examen_id: 55, nombre: 'Electrocardiograma' }],
            },
          ],
        },
      },
    ];
    const cats = await categoriasEnHoja(items);
    expect(cats.some((c) => c.includes('SIN CATEGORÍA'))).toBe(false);
    expect(cats.some((c) => c.includes('CARDIOLOG'))).toBe(true);
  });
});
