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
});
