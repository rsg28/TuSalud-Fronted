/**
 * Smoke tests: importación de pedidos con formatos de archivo variados.
 *
 * Cubre dos plantillas muy distintas que el sistema debe aceptar sin edición manual del mapeo:
 *   1. Formato con logo + tablas de programación (FOR-ADM-001, xlsx exportado desde plantilla oficial).
 *   2. Formato «libre»: encabezado directo con DNI + APELLIDOS Y NOMBRES + TIPO EMO en texto + PERFIL + ADICIONAL.
 *      Incluye typo intencional ("ADICIOONAL") y tipo EMO escrito con guion ("PRE-OCUPACIONAL"): el parser debe
 *      tolerar ambos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { excelToCsv } from '@/utils/excelToCsv';
import {
  crearVistaPreviaImportacion,
  parseEmpleadosFile,
  type CampoMapeo,
} from '@/utils/parseEmpleadosFile';

const FIXTURE_LIBRE = path.join(
  __dirname,
  '..',
  'scripts',
  'fixtures',
  'importar-pedido-formatos',
  'pedido_libre_dni_nombres.xlsx',
);
const FIXTURE_LOGO = path.join(
  __dirname,
  '..',
  'scripts',
  'fixtures',
  'presentacion',
  'presentacion_emo_01_correcto.xlsx',
);

async function correrPipeline(rutaArchivo: string) {
  const buf = fs.readFileSync(rutaArchivo);
  const ab =
    buf.buffer instanceof ArrayBuffer
      ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      : new Uint8Array(buf).buffer;
  const tsv = await excelToCsv(ab);
  const vista = crearVistaPreviaImportacion(tsv.replace(/^\uFEFF/, '').trim());
  if (!vista.ok) throw new Error(vista.mensaje);
  const mapeo: Record<number, CampoMapeo> = {};
  vista.encabezados.forEach((_, j) => {
    mapeo[j] = vista.sugerencias[j] ?? 'ignorar';
  });
  const resultado = parseEmpleadosFile(tsv.replace(/^\uFEFF/, '').trim(), {
    mapeoPorColumna: mapeo,
    filaEncabezadoEnLineasNoVacias: vista.filaEncabezadoEnLineasNoVacias,
    fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente,
    encabezadosVistaPrevia: vista.encabezados,
    colIndicesOrdenVistaPrevia: vista.colIndicesOrden ?? null,
  });
  return { vista, resultado };
}

describe('Importación de pedidos — formatos flexibles', () => {
  it('formato con logo + tablas ignorables (FOR-ADM-001)', async () => {
    expect(fs.existsSync(FIXTURE_LOGO), `Falta fixture: ${FIXTURE_LOGO}`).toBe(true);
    const { vista, resultado } = await correrPipeline(FIXTURE_LOGO);
    expect(vista.ok).toBe(true);
    if (!vista.ok) return;

    // Debe saltarse el bloque «SISTEMA INTEGRADO / DATOS GENERALES / CONTACTOS» y aterrizar en la tabla real.
    expect(vista.filaEncabezadoEnLineasNoVacias).toBeGreaterThanOrEqual(12);

    expect(resultado.empleados.length).toBe(10);
    for (const e of resultado.empleados) {
      expect((e.dni ?? '').replace(/\D/g, '').length).toBeGreaterThanOrEqual(8);
      expect((e.nombre_completo ?? '').trim().length).toBeGreaterThan(0);
      expect((e.perfil_nombre ?? '').trim().length).toBeGreaterThan(0);
      expect((e.emo_tipo ?? '').trim().length).toBeGreaterThan(0);
    }

    const primero = resultado.empleados[0]!;
    expect(primero.nombre_completo).toContain('Mendoza');
    expect(primero.emo_tipo).toBe('PREOC');
    expect(primero.perfil_nombre).toContain('ADMINISTRATIVO');
  });

  it('formato libre: DNI + APELLIDOS Y NOMBRES + TIPO EMO literal + PERFIL + ADICIOONAL (typo)', async () => {
    expect(fs.existsSync(FIXTURE_LIBRE), `Falta fixture: ${FIXTURE_LIBRE}`).toBe(true);
    const { vista, resultado } = await correrPipeline(FIXTURE_LIBRE);
    expect(vista.ok).toBe(true);
    if (!vista.ok) return;

    // La cabecera es la primera línea (no hay filas pre-tabla).
    expect(vista.filaEncabezadoEnLineasNoVacias).toBe(0);
    expect(vista.fusionarEncabezadoConSiguiente).toBeFalsy();

    // Encabezados clave detectados por nombre (independientes del orden).
    const sugerencias = vista.sugerencias;
    expect(sugerencias).toContain('dni');
    expect(sugerencias).toContain('nombre_completo');
    expect(sugerencias).toContain('perfil');
    // El typo "ADICIOONAL" debe mapear a evaluaciones adicionales.
    expect(sugerencias).toContain('evaluaciones_adicionales');
    // "TIPO DE EXAMEN MEDICO" con valores literales (PRE-OCUPACIONAL/RETIRO) debe mapearse como EMO tipo literal.
    expect(sugerencias).toContain('emo_tipo_literal');

    // 3 empleados en el archivo de referencia.
    expect(resultado.empleados.length).toBe(3);

    const porDni = Object.fromEntries(resultado.empleados.map((e) => [e.dni, e]));

    expect(porDni['71132568']?.nombre_completo).toContain('VALLE PALACIOS');
    expect(porDni['71132568']?.emo_tipo).toBe('RETIRO');
    expect(porDni['71132568']?.perfil_nombre).toContain('MANIPULADOR');
    expect(porDni['71132568']?.nombres_examenes?.[0]?.toLowerCase()).toContain('audiometr');

    // "PRE-OCUPACIONAL" (con guion) también debe detectarse como PREOC.
    expect(porDni['76698304']?.emo_tipo).toBe('PREOC');
    expect(porDni['78023706']?.emo_tipo).toBe('PREOC');
  });
});
