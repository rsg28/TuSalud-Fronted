import { describe, expect, it } from 'vitest';
import {
  inferirCondicionesDesdePerfil,
  inferirCondicionesDesdeTexto,
  labelsCondiciones,
} from './condicionesPerfil';

describe('inferirCondicionesDesdeTexto', () => {
  it('detecta sexo en nombre Hudbay-style', () => {
    expect(inferirCondicionesDesdeTexto('Básico (Mujeres)').codigos).toEqual(['MUJER']);
    expect(inferirCondicionesDesdeTexto('Equipo Liviano (Varones)').codigos).toEqual(['HOMBRE']);
    expect(inferirCondicionesDesdeTexto('Perfil', 'Sexo: Mujeres').codigos).toEqual(['MUJER']);
    expect(inferirCondicionesDesdeTexto('Opcional (damas)').codigos).toEqual(['MUJER']);
  });

  it('detecta edad >= N / mayores de N', () => {
    expect(inferirCondicionesDesdeTexto('Electrocardiograma (Personas >= 45 años)').codigos).toEqual([
      'EDAD_GE_45',
    ]);
    expect(inferirCondicionesDesdeTexto('PERSONAS MAYORES 45 AÑOS').codigos).toEqual(['EDAD_GE_45']);
    expect(
      inferirCondicionesDesdeTexto('Opcional (varones >= 45 años)').codigos.sort()
    ).toEqual(['EDAD_GE_45', 'HOMBRE']);
  });

  it('no confunde umbrales clínicos con edad', () => {
    expect(
      inferirCondicionesDesdeTexto(
        'Score Framingham >=10% o rescatista o alta montaña (4800) o IMC >=35'
      ).codigos.sort()
    ).toEqual(['OBESIDAD']);
  });

  it('detecta clínicos y edad fértil', () => {
    expect(inferirCondicionesDesdeTexto('SOLO DIABETICOS').codigos).toEqual(['DIABETES']);
    expect(inferirCondicionesDesdeTexto('PERSONAL DIABETICO / IMC > 35').codigos.sort()).toEqual([
      'DIABETES',
      'OBESIDAD',
    ]);
    const fert = inferirCondicionesDesdeTexto('MUJERES EN EDAD FERTIL');
    expect(fert.codigos).toContain('MUJER');
    expect(fert.nota).toMatch(/f[eé]rtil/i);
  });

  it('no inventa sexo si menciona ambos', () => {
    expect(
      inferirCondicionesDesdeTexto('Idem Básico Mujeres / Idem Básico Varones').codigos
    ).toEqual([]);
  });

  it('labels legibles', () => {
    expect(labelsCondiciones(['MUJER', 'EDAD_GE_45'])).toEqual([
      'Mayores de 45 años',
      'Solo mujeres',
    ]);
  });
});

describe('inferirCondicionesDesdePerfil', () => {
  it('en cajones condicionales lee los exámenes', () => {
    const r = inferirCondicionesDesdePerfil('EVALUACIONES ADICIONALES', null, [
      'Electrocardiograma en reposo ( Personas >= 45 años)',
    ]);
    expect(r.codigos).toEqual(['EDAD_GE_45']);
  });

  it('en cajones lee sexo/clínico desde examen', () => {
    const r = inferirCondicionesDesdePerfil('EVALUACIÓNES CONDICIONALES', null, [
      'PREGNOSTICÓN — MUJERES EN EDAD FERTIL',
    ]);
    expect(r.codigos).toContain('MUJER');
  });
});
