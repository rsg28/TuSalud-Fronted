import * as fs from 'fs';
import { normalizePdfTextoEmbebidoParaImportacion } from '../utils/pdfTextoEmbebido';
import {
  crearVistaPreviaImportacion,
  parseEmpleadosFile,
  validarMapeoParaImportacion,
  type CampoMapeo,
} from '../utils/parseEmpleadosFile';

const rawPath = process.argv[2] ?? 'C:/Users/LENOVO/Desktop/TuSalud/_pdf_extract.txt';
const raw = fs.readFileSync(rawPath, 'utf8');
const norm = normalizePdfTextoEmbebidoParaImportacion(raw);
const preview = crearVistaPreviaImportacion(norm, { contenidoPdfYaNormalizado: true });
if (!preview.ok) {
  console.error('preview error', preview.mensaje);
  process.exit(1);
}
const mapeo: Record<number, CampoMapeo> = {};
preview.encabezados.forEach((_, j) => {
  mapeo[j] = preview.sugerencias[j] ?? 'ignorar';
});
const err = validarMapeoParaImportacion(mapeo, preview.encabezados.length);
if (err) {
  console.error('mapeo', err);
  process.exit(1);
}
const r = parseEmpleadosFile(norm, {
  mapeoPorColumna: mapeo,
  filaEncabezadoEnLineasNoVacias: preview.filaEncabezadoEnLineasNoVacias,
  fusionarEncabezadoConSiguiente: preview.fusionarEncabezadoConSiguiente,
  encabezadosVistaPrevia: preview.encabezados,
  colIndicesOrdenVistaPrevia: preview.colIndicesOrden,
  contenidoPdfYaNormalizado: true,
});
const unicos = [...new Set(r.empleados.map((e) => e.perfil_nombre).filter(Boolean))];
console.log('primer_empleado', JSON.stringify(r.empleados[0]));
console.log('perfiles_unicos', JSON.stringify(unicos));
const conteos = new Map<string, number>();
for (const e of r.empleados) {
  const p = (e.perfil_nombre ?? '').trim();
  if (!p) continue;
  conteos.set(p, (conteos.get(p) ?? 0) + 1);
}
console.log(
  'conteos_por_perfil',
  JSON.stringify(Object.fromEntries([...conteos.entries()].sort((a, b) => b[1] - a[1])))
);
