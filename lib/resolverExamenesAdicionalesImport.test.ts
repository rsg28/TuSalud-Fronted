import { describe, expect, it } from 'vitest';
import { candidatosBusquedaExamenDesdeTexto, elegirExamenCatalogoParaImport } from '@/lib/resolverExamenesAdicionalesImport';

/**
 * Pruebas sin cadenas de producto: solo forma del texto (longitud, paréntesis, tokens).
 * La API real se mockearía o se prueba en e2e; aquí: candidatos y elección con filas de catálogo.
 */

describe('candidatosBusquedaExamenDesdeTexto', () => {
  it('emite el texto completo primero (más selectivo con AND de tokens) y luego el núcleo y la primera palabra', () => {
    const archivo = 'ROTULO_L (detalle, mas, items)';
    const c = candidatosBusquedaExamenDesdeTexto(archivo);
    // El texto completo va primero porque el backend hace AND de tokens
    // significativos y obtiene resultados más precisos.
    expect(c[0]).toBe(archivo);
    // El núcleo (sin paréntesis) y la primera palabra siempre están
    // disponibles como candidatos de fallback.
    expect(c).toContain('ROTULO_L');
  });

  it('no duplica si la fila entera es una sola palabra', () => {
    const c = candidatosBusquedaExamenDesdeTexto('Hemato');
    expect(c).toEqual(['Hemato']);
  });

  it('no propone «COMPLETO» como candidato cuando el texto incluye otra palabra distintiva', () => {
    const c = candidatosBusquedaExamenDesdeTexto('HEMOGRAMA COMPLETO');
    expect(c).toContain('HEMOGRAMA COMPLETO');
    expect(c).toContain('HEMOGRAMA');
    expect(c).not.toContain('COMPLETO');
  });
});

describe('elegirExamenCatalogoParaImport', () => {
  it('elige el nombre más corto entre varias coincidencias lógicas', () => {
    const archivo = 'MISMO (LISTA, LARGA, DE, COSAS)';
    const r = elegirExamenCatalogoParaImport(archivo, [
      { examen_id: 1, nombre_examen: 'MISMO (LISTA, LARGA, DE, COSAS)', precio: 0 },
      { examen_id: 2, nombre_examen: 'MISMO', precio: 0 },
    ]);
    expect(r?.examen_id).toBe(2);
  });

  it('con catálogo vacío devuelve null', () => {
    expect(elegirExamenCatalogoParaImport('Cualquiera (x)', [])).toBeNull();
  });

  it('HEMOGRAMA COMPLETO no debe mapearse a examen de orina por la palabra «completo»', () => {
    const catalogo = [
      { examen_id: 1, nombre_examen: 'HEMOGRAMA COMPLETO', precio: 25 },
      { examen_id: 8, nombre_examen: 'Examen completo de orina', precio: 15 },
    ];
    const r = elegirExamenCatalogoParaImport('HEMOGRAMA COMPLETO', catalogo);
    expect(r?.examen_id).toBe(1);
  });

  it('si solo aparece orina en resultados, HEMOGRAMA COMPLETO queda sin match', () => {
    const r = elegirExamenCatalogoParaImport('HEMOGRAMA COMPLETO', [
      { examen_id: 8, nombre_examen: 'Examen completo de orina', precio: 15 },
    ]);
    expect(r).toBeNull();
  });

  it('EXAMEN OFTALMOLOGICO coincide con EXAMEN OFTALMOLOGICA activo (variante -O/-A)', () => {
    const activos = [
      { examen_id: 552, nombre_examen: 'EXAMEN OFTALMOLOGICA', precio: 10 },
      { examen_id: 819, nombre_examen: 'EXAMEN FISICO OFTALMOLOGIA', precio: 10 },
      { examen_id: 180, nombre_examen: 'ANTECEDENTES OFTALMOLOGICOS', precio: 10 },
    ];
    const r = elegirExamenCatalogoParaImport('EXAMEN OFTALMOLOGICO', activos);
    expect(r?.examen_id).toBe(552);
  });

  it('examen de oftalmologia encuentra EXAMEN OFTALMOLOGICA', () => {
    const activos = [
      { examen_id: 552, nombre_examen: 'EXAMEN OFTALMOLOGICA', precio: 10 },
      { examen_id: 819, nombre_examen: 'EXAMEN FISICO OFTALMOLOGIA', precio: 10 },
    ];
    const r = elegirExamenCatalogoParaImport('examen de oftalmologia', activos);
    expect(r?.examen_id).toBe(552);
  });

  it('AUDIOMETRIA encuentra una audiometría activa del catálogo', () => {
    const activos = [
      { examen_id: 2110, nombre_examen: 'AUDIOMETRIA CON ENMASCARAMIENTO', precio: 10 },
      { examen_id: 822, nombre_examen: 'ANTECEDENTES AUDIOMETRICOS', precio: 10 },
    ];
    const r = elegirExamenCatalogoParaImport('AUDIOMETRIA', activos);
    expect(r?.examen_id).toBe(2110);
  });
});
