import { describe, expect, it } from 'vitest';
import type { EmoTipo } from '@/hooks/useEmoPerfiles';
import { diagnosticosAdicionalesIncluidosEnPerfil } from '@/utils/diagnosticosImportacion';
import type { ResultadoParseoEmpleados } from '@/utils/parseEmpleadosFile';

const PERFILES_BD = [{ id: 10, nombre: 'OPERATIVO' }];

function resultadoMock(): ResultadoParseoEmpleados {
  return {
    empleados: [
      {
        dni: '10000001',
        nombre_completo: 'Flores Sánchez, Juan Pablo',
        perfil_nombre: 'OPERATIVO',
        emo_tipo: 'ANUAL',
        nombres_examenes: ['Audiometría + Otoscopía'],
      },
      {
        dni: '10000002',
        nombre_completo: 'Cruz Mendoza, Henry Martín',
        perfil_nombre: 'OPERATIVO',
        emo_tipo: 'RETIRO',
        nombres_examenes: ['Electrocardiograma', 'Glucosa (basal o postprandial)'],
      },
    ],
    mensajes: [],
  };
}

describe('diagnosticosAdicionalesIncluidosEnPerfil', () => {
  it('emite info por perfil cuando el adicional ya está en el catálogo del perfil', async () => {
    const obtenerExamenesPorTipo = async (perfilId: number, tipo: EmoTipo) => {
      expect(perfilId).toBe(10);
      if (tipo === 'ANUAL') {
        return [
          { examen_id: 1, nombre_examen: 'Audiometría + Otoscopía' },
          { examen_id: 2, nombre_examen: 'Triaje' },
        ];
      }
      if (tipo === 'RETIRO') {
        return [
          { examen_id: 3, nombre_examen: 'Electrocardiograma' },
          { examen_id: 4, nombre_examen: 'Glucosa (basal o postprandial)' },
        ];
      }
      return [];
    };

    const diags = await diagnosticosAdicionalesIncluidosEnPerfil(
      resultadoMock(),
      PERFILES_BD,
      obtenerExamenesPorTipo
    );

    expect(diags).toHaveLength(2);
    expect(diags.every((d) => d.categoria === 'examen_adicional_incluido_en_perfil')).toBe(true);
    expect(diags.every((d) => d.severidad === 'info')).toBe(true);

    const anual = diags.find((d) => d.titulo.includes('ANUAL'));
    expect(anual?.detalle).toMatch(/Audiometría/i);
    expect(anual?.detalle).toMatch(/Juan Pablo/);

    const retiro = diags.find((d) => d.titulo.includes('RETIRO'));
    expect(retiro?.detalle).toMatch(/Electrocardiograma/i);
    expect(retiro?.detalle).toMatch(/Glucosa/i);
    expect(retiro?.detalle).toMatch(/Henry Martín/);
  });

  it('no emite diagnósticos si el adicional no está en el perfil', async () => {
    const diags = await diagnosticosAdicionalesIncluidosEnPerfil(
      resultadoMock(),
      PERFILES_BD,
      async () => [{ examen_id: 99, nombre_examen: 'Triaje' }]
    );
    expect(diags).toHaveLength(0);
  });
});
