/**
 * Diagnóstico: qué exámenes parsea presentacion_emo_01_correcto.xlsx
 * Ejecutar: npx tsx scripts/debug-presentacion-emo-01.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { excelToCsv } from '../utils/excelToCsv';
import {
  crearVistaPreviaImportacion,
  obtenerFilasVistaPreviaImportacion,
  parseEmpleadosFile,
  type CampoMapeo,
} from '../utils/parseEmpleadosFile';

const FIXTURE = path.join(__dirname, 'fixtures', 'presentacion', 'presentacion_emo_01_correcto.xlsx');

async function main() {
  const buf = fs.readFileSync(FIXTURE);
  const ab =
    buf.buffer instanceof ArrayBuffer
      ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      : new Uint8Array(buf).buffer;
  const tsv = (await excelToCsv(ab)).replace(/^\uFEFF/, '').trim();
  const vista = crearVistaPreviaImportacion(tsv);
  if (!vista.ok) {
    console.error('Vista previa falló:', vista.mensaje);
    process.exit(1);
  }

  console.log('Encabezados detectados:');
  vista.encabezados.forEach((h, i) => {
    const sug = vista.sugerencias[i] ?? 'ignorar';
    console.log(`  [${i}] ${JSON.stringify(h)} → ${sug}`);
  });

  const mapeo: Record<number, CampoMapeo> = {};
  vista.encabezados.forEach((_, j) => {
    mapeo[j] = vista.sugerencias[j] ?? 'ignorar';
  });

  const resultado = parseEmpleadosFile(tsv, {
    mapeoPorColumna: mapeo,
    filaEncabezadoEnLineasNoVacias: vista.filaEncabezadoEnLineasNoVacias,
    fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente,
    encabezadosVistaPrevia: vista.encabezados,
    colIndicesOrdenVistaPrevia: vista.colIndicesOrden ?? null,
  });

  const filas = obtenerFilasVistaPreviaImportacion(tsv, vista);
  console.log(`\nPacientes parseados: ${resultado.empleados.length}`);
  console.log(`Filas vista previa: ${filas.length}\n`);

  for (const e of resultado.empleados) {
    const adicionales = e.nombres_examenes ?? [];
    const tieneOrina = adicionales.some((n) => /orina/i.test(n));
    console.log(`--- ${e.dni} ${e.nombre_completo}`);
    console.log(`  Perfil: ${e.perfil_nombre ?? '—'} | EMO: ${e.emo_tipo ?? '—'}`);
    console.log(
      `  Adicionales (${adicionales.length}): ${adicionales.length ? adicionales.join(' | ') : '(ninguno)'}`
    );
    if (tieneOrina) console.log('  ⚠ ORINA en adicionales del parseo');
  }

  const todosAdicionales = new Set<string>();
  for (const e of resultado.empleados) {  
    for (const n of e.nombres_examenes ?? []) todosAdicionales.add(n);
  }
  console.log('\nÚnicos en columna adicionales (archivo):');
  for (const n of [...todosAdicionales].sort()) {
    console.log(`  - ${n}${/orina/i.test(n) ? ' ⚠ ORINA' : ''}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
