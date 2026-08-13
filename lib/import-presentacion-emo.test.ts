/**
 * Smoke tests: archivos FOR-ADM-001 (programación EMO 2026) con logo/imagen y celdas multilínea.
 * Fixtures en scripts/fixtures/presentacion/
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { excelToCsv } from '@/utils/excelToCsv';
import {
  crearVistaPreviaImportacion,
  obtenerFilasVistaPreviaImportacion,
  parseEmpleadosFile,
  type CampoMapeo,
} from '@/utils/parseEmpleadosFile';

const FIXTURES_DIR = path.join(__dirname, '..', 'scripts', 'fixtures', 'presentacion');

// Los fixtures se generan con `scripts/generate-presentacion-emo-programacion.py`.
// El escenario 01 tiene 10 pacientes; 02 y 03 tienen 420 pacientes (FILAS_PEDIDO)
// con DNIs correlativos empezando en 10_000_000.
const ESCENARIOS = [
  { archivo: 'presentacion_emo_01_correcto.xlsx', pacientes: 10, primerDni: '10000000' },
  { archivo: 'presentacion_emo_02_ampliado_complementaria.xlsx', pacientes: 420, primerDni: '10000000' },
  { archivo: 'presentacion_emo_03_variedad_emo.xlsx', pacientes: 420, primerDni: '10000000' },
];

async function importarArchivo(ruta: string) {
  const buf = fs.readFileSync(ruta);
  const ab =
    buf.buffer instanceof ArrayBuffer
      ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      : new Uint8Array(buf).buffer;

  const tsv = await excelToCsv(ab);
  expect(tsv.length).toBeGreaterThan(200);

  const vista = crearVistaPreviaImportacion(tsv.replace(/^\uFEFF/, '').trim());
  expect(vista.ok, vista.ok ? '' : vista.mensaje).toBe(true);
  if (!vista.ok) return null;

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

  return { resultado, vista, tsv: tsv.replace(/^\uFEFF/, '').trim() };
}

describe('Importación presentación EMO (FOR-ADM-001)', () => {
  for (const esc of ESCENARIOS) {
    it(`${esc.archivo} → ${esc.pacientes} pacientes con DNI y perfil`, async () => {
      const ruta = path.join(FIXTURES_DIR, esc.archivo);
      expect(fs.existsSync(ruta), `Falta fixture: ${ruta}`).toBe(true);

      const pack = await importarArchivo(ruta);
      expect(pack).not.toBeNull();
      if (!pack) return;
      const { resultado, vista, tsv } = pack;

      expect(resultado.empleados.length).toBe(esc.pacientes);

      const filasPreview = obtenerFilasVistaPreviaImportacion(tsv, vista);
      expect(filasPreview.length, 'vista previa no debe incluir filas vacías de Excel').toBe(esc.pacientes);

      const primero = resultado.empleados.find((e) => e.dni === esc.primerDni);
      expect(primero?.nombre_completo).toContain('Mendoza');
      expect((primero?.perfil_nombre ?? '').trim().length).toBeGreaterThan(0);
      expect((primero?.emo_tipo ?? '').trim().length).toBeGreaterThan(0);

      for (const e of resultado.empleados) {
        expect((e.dni ?? '').replace(/\D/g, '').length, e.nombre_completo).toBeGreaterThanOrEqual(8);
        expect((e.nombre_completo ?? '').trim().length).toBeGreaterThan(0);
        expect((e.perfil_nombre ?? '').trim().length).toBeGreaterThan(0);
        expect((e.emo_tipo ?? '').trim().length).toBeGreaterThan(0);
      }

      const todosAdicionales = resultado.empleados.flatMap((e) => e.nombres_examenes ?? []);
      const tieneOrinaEnArchivo = todosAdicionales.some((n) => /orina/i.test(n));
      expect(tieneOrinaEnArchivo, 'el fixture no debe traer orina en adicionales').toBe(false);
    });
  }
});
