import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { excelToCsv } from '@/utils/excelToCsv';
import {
  coincidenNombreExamenImport,
  crearVistaPreviaImportacion,
  normalizarTextoExamenImport,
  parseEmpleadosFile,
  splitListaExamenesDesdeTextoCelda,
  type CampoMapeo,
} from '@/utils/parseEmpleadosFile';
import { normalizePdfTextoEmbebidoParaImportacion } from '@/utils/pdfTextoEmbebido';

const FIXTURE = path.join(__dirname, '__fixtures__', 'datos_prueba_catalogo_bd.xlsx');

describe('splitListaExamenesDesdeTextoCelda', () => {
  it('no parte por separadores dentro de paréntesis', () => {
    const s = 'CODE_A, LONG_LABEL (SUB1, SUB2, SUB3), CODE_B';
    expect(splitListaExamenesDesdeTextoCelda(s)).toEqual([
      'CODE_A',
      'LONG_LABEL (SUB1, SUB2, SUB3)',
      'CODE_B',
    ]);
  });
});

describe('coincidenNombreExamenImport', () => {
  it('reconoce mismo examen: plantilla larga (Triaje) vs catálogo corto', () => {
    const archivo = 'TRIAJE (PESO, TALLA, IMC, PULSO, PPAA)';
    const bd = 'Triaje';
    expect(coincidenNombreExamenImport(archivo, bd)).toBe(true);
    expect(coincidenNombreExamenImport(archivo.toLowerCase(), bd.toUpperCase())).toBe(true);
  });

  it('deduplica lógicamente mayúsculas/variante del mismo texto', () => {
    const a = 'TRIAJE (PESO, TALLA, IMC, PULSO, PPAA)';
    const b = 'triaje (peso, talla, imc, pulso, ppaa)';
    expect(normalizarTextoExamenImport(a)).toBe(normalizarTextoExamenImport(b));
  });

  it('relaciona oftalmologico / oftalmologica / oftalmologia', () => {
    expect(coincidenNombreExamenImport('EXAMEN OFTALMOLOGICO', 'EXAMEN OFTALMOLOGICA')).toBe(true);
    expect(coincidenNombreExamenImport('examen de oftalmologia', 'EXAMEN OFTALMOLOGICA')).toBe(true);
    expect(coincidenNombreExamenImport('examen de oftalmologia', 'EXAMEN FISICO OFTALMOLOGIA')).toBe(true);
    expect(coincidenNombreExamenImport('EXAMEN OFTALMOLOGICO', 'ANTECEDENTES OFTALMOLOGICOS')).toBe(
      false
    );
  });
});

describe('Import pedido — Excel (fixture regenerable)', () => {
  it('excelToCsv → vista previa + mapeo sugerido → 7 empleados EMO', async () => {
    expect(fs.existsSync(FIXTURE)).toBe(true);

    const buf = fs.readFileSync(FIXTURE);
    const ab =
      buf.buffer instanceof ArrayBuffer
        ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
        : new Uint8Array(buf).buffer;

    const tsv = await excelToCsv(ab);
    expect(tsv.length).toBeGreaterThan(100);

    const norm = normalizePdfTextoEmbebidoParaImportacion(tsv.replace(/^\uFEFF/, '').trim());

    const vista = crearVistaPreviaImportacion(norm, { contenidoPdfYaNormalizado: true });
    expect(vista.ok, vista.ok ? '' : JSON.stringify(vista)).toBe(true);
    if (!vista.ok) return;

    const mapeo: Record<number, CampoMapeo> = {};
    vista.encabezados.forEach((_, j) => {
      mapeo[j] = vista.sugerencias[j] ?? 'ignorar';
    });

    const resultado = parseEmpleadosFile(norm, {
      contenidoPdfYaNormalizado: true,
      mapeoPorColumna: mapeo,
      filaEncabezadoEnLineasNoVacias: vista.filaEncabezadoEnLineasNoVacias,
      fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente,
      encabezadosVistaPrevia: vista.encabezados,
      colIndicesOrdenVistaPrevia: vista.colIndicesOrden ?? null,
    });
    expect(resultado.empleados.length).toBe(7);

    const porDni = Object.fromEntries(resultado.empleados.map((e) => [e.dni, e]));

    expect(porDni['40001001']?.emo_tipo).toBe('PREOC');
    expect((porDni['40001001']?.perfil_nombre ?? '').trim().length).toBeGreaterThan(0);
    expect((porDni['40001001']?.nombres_examenes ?? []).length).toBeGreaterThanOrEqual(1);

    expect(porDni['40001002']?.emo_tipo).toBe('PREOC');
    expect(porDni['40001003']?.emo_tipo).toBe('ANUAL');

    expect((porDni['40001004']?.perfil_nombre ?? '').trim().length).toBeGreaterThan(0);
    expect(porDni['40001004']?.emo_tipo).toBe('PREOC');

    expect(porDni['40001006']?.emo_tipo).toBe('RETIRO');
    expect(porDni['40001007']?.emo_tipo).toBe('VISITA');

    expect((porDni['40001005']?.nombres_examenes ?? []).length).toBeGreaterThanOrEqual(2);
  });
});
