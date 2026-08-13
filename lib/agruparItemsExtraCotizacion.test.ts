import { describe, expect, it } from 'vitest';
import { agruparItemsExtraCotizacion } from '@/lib/agruparItemsExtraCotizacion';

describe('agruparItemsExtraCotizacion', () => {
  it('PERFIL con local_perfil_key → perfil-uni (nunca sueltos)', () => {
    const { gruposPerfiles, grupoSueltos } = agruparItemsExtraCotizacion([
      {
        tipo_item: 'PERFIL',
        perfil_id: null,
        tipo_emo: 'EMO',
        examen_id: null,
        nombre: 'ada',
        local_perfil_key: 'nuevo-123-abc',
        condiciones: { codigos: [] },
      },
    ]);

    // tipo_emo invalid still groups as profile
    expect(grupoSueltos).toBeUndefined();
    expect(gruposPerfiles).toHaveLength(1);
    expect(gruposPerfiles[0].tipo).toBe('perfil-uni');
    expect(gruposPerfiles[0].nombre).toBe('ada');
    expect(gruposPerfiles[0].key.startsWith('perfil-lk-nuevo-123-abc')).toBe(true);
  });

  it('PERFIL creado desde cero (PREOC) → perfil-uni no sueltos', () => {
    const { gruposPerfiles, grupoSueltos, mapa } = agruparItemsExtraCotizacion([
      {
        tipo_item: 'PERFIL',
        perfil_id: null,
        tipo_emo: 'PREOC',
        examen_id: null,
        nombre: 'Seguridad',
        local_perfil_key: 'nuevo-999-xyz',
        condiciones: { codigos: [] },
      },
    ]);

    expect(mapa.has('sueltos')).toBe(false);
    expect(grupoSueltos).toBeUndefined();
    expect(gruposPerfiles).toHaveLength(1);
    expect(gruposPerfiles[0]).toMatchObject({
      tipo: 'perfil-uni',
      nombre: 'Seguridad',
      perfilId: null,
      tipoEmo: 'PREOC',
      indices: [0],
    });
  });

  it('PERFIL sin local_perfil_key ni perfil_id → perfil-uni', () => {
    const { gruposPerfiles, grupoSueltos } = agruparItemsExtraCotizacion([
      {
        tipo_item: 'PERFIL',
        perfil_id: null,
        tipo_emo: 'ANUAL',
        examen_id: null,
        nombre: 'Operativo',
      },
    ]);

    expect(grupoSueltos).toBeUndefined();
    expect(gruposPerfiles).toHaveLength(1);
    expect(gruposPerfiles[0].tipo).toBe('perfil-uni');
    expect(gruposPerfiles[0].key.startsWith('perfil-uni-')).toBe(true);
  });

  it('en plantilla, EXAMEN suelto no va a sueltos sino a perfil-uni', () => {
    const { gruposPerfiles, grupoSueltos } = agruparItemsExtraCotizacion(
      [
        {
          tipo_item: 'EXAMEN',
          examen_id: 42,
          nombre: 'Hemograma',
          precio_final: 10,
        } as never,
      ],
      { forzarPerfilPlantilla: true }
    );

    expect(grupoSueltos).toBeUndefined();
    expect(gruposPerfiles).toHaveLength(1);
    expect(gruposPerfiles[0].tipo).toBe('perfil-uni');
    expect(gruposPerfiles[0].nombre).toBe('Hemograma');
  });

  it('sin plantilla, EXAMEN suelto sí va a sueltos', () => {
    const { gruposPerfiles, grupoSueltos } = agruparItemsExtraCotizacion([
      {
        tipo_item: 'EXAMEN',
        examen_id: 42,
        nombre: 'Hemograma',
      },
    ]);

    expect(gruposPerfiles).toHaveLength(0);
    expect(grupoSueltos?.tipo).toBe('sueltos');
    expect(grupoSueltos?.nombre).toBe('Exámenes adicionales');
    expect(grupoSueltos?.indices).toEqual([0]);
  });

  it('examen con perfil_origen_local_key se agrupa con el shell PERFIL', () => {
    const localKey = 'nuevo-abc';
    const { gruposPerfiles, grupoSueltos } = agruparItemsExtraCotizacion([
      {
        tipo_item: 'PERFIL',
        perfil_id: null,
        tipo_emo: 'PREOC',
        examen_id: null,
        nombre: 'Mi perfil',
        local_perfil_key: localKey,
        condiciones: { codigos: [] },
      },
      {
        tipo_item: 'EXAMEN',
        examen_id: 7,
        nombre: 'Hemograma',
        perfil_origen_local_key: localKey,
        perfil_origen_nombre: 'Mi perfil',
        perfil_origen_tipo_emo: 'PREOC',
      },
    ]);

    expect(grupoSueltos).toBeUndefined();
    expect(gruposPerfiles).toHaveLength(1);
    expect(gruposPerfiles[0].indices).toEqual([0, 1]);
    expect(gruposPerfiles[0].tipo).toBe('perfil-uni');
  });
});
