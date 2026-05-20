import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { excelToCsv } from '@/utils/excelToCsv';
import {
  crearVistaPreviaImportacion,
  parseEmpleadosFile,
  type CampoMapeo,
} from '@/utils/parseEmpleadosFile';
import { normalizePdfTextoEmbebidoParaImportacion } from '@/utils/pdfTextoEmbebido';

/** Bajado desde EC2 (scp): mismo flujo que «importar archivo» */
const DOWNLOAD =
  process.env.TUSALUD_IMPORT_XLSX?.trim() ||
  path.join(os.homedir(), 'Desktop', 'datos_import_prueba.xlsx');

describe('Simulación import datos_import_prueba.xlsx (EC2)', () => {
  it.skipIf(!fs.existsSync(DOWNLOAD))('excelToCsv → vista previa → parse (como la app)', async () => {
    const buf = fs.readFileSync(DOWNLOAD);
    const ab =
      buf.buffer instanceof ArrayBuffer
        ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
        : new Uint8Array(buf).buffer;

    const tsv = await excelToCsv(ab);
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
    expect(porDni['40001001']?.perfil_nombre?.length ?? 0).toBeGreaterThan(3);
    expect(porDni['40001001']?.nombres_examenes?.length ?? 0).toBeGreaterThanOrEqual(1);

    expect(porDni['40001002']?.emo_tipo).toBe('PREOC');
    expect(porDni['40001003']?.emo_tipo).toBe('ANUAL');
    expect(porDni['40001004']?.perfil_nombre).toBeDefined();
    expect(porDni['40001004']?.emo_tipo).toBe('PREOC');
    expect(porDni['40001006']?.emo_tipo).toBe('PREOC');
    expect(porDni['40001007']?.emo_tipo).toBe('ANUAL');

    const echo = porDni['40001005'];
    expect(echo?.nombres_examenes?.length ?? 0).toBeGreaterThanOrEqual(1);
  });
});
