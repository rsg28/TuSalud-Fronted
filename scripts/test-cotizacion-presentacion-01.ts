/**
 * Diagnóstico: simula el flujo "archivo → empleados → cotización preview"
 * con presentacion_emo_01_correcto.xlsx para validar que los exámenes
 * adicionales aparezcan en el bloque correcto y con la etiqueta naranja
 * en la vista «Personas».
 *
 * Ejecutar:
 *   npx tsx scripts/test-cotizacion-presentacion-01.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { excelToCsv } from '../utils/excelToCsv';
import {
  crearVistaPreviaImportacion,
  parseEmpleadosFile,
  type CampoMapeo,
} from '../utils/parseEmpleadosFile';
import {
  agregarItemsListaPorExamenId,
  agruparPreviewCotizacionItems,
  buildPacientesVistaDesdeEmpleados,
  buildPreviewItemsFromEmpleados,
  type EmpleadoCotizacionInput,
} from '../lib/cotizacionPreview';

const FIXTURE = path.join(
  __dirname,
  'fixtures',
  'presentacion',
  'presentacion_emo_01_correcto.xlsx'
);

/**
 * Catálogo fake de exámenes por perfil. Devuelve sólo los exámenes que se
 * espera estén en el catálogo del perfil para este escenario: el resto se
 * tratará como adicional (oftalmológico, hemograma de algunos perfiles, etc.).
 */
const CATALOGO_POR_PERFIL: Record<string, string[]> = {
  '1.- ADMINISTRATIVO|PREOC': ['TRIAJE', 'GLUCOSA'],
  '1.- ADMINISTRATIVO|ANUAL': ['TRIAJE'],
  '2. MANIPULADOR DE ALIMENTOS|ANUAL': ['TRIAJE', 'GLUCOSA', 'HEMOGRAMA COMPLETO'],
  '2. MANIPULADOR DE ALIMENTOS|RETIRO': ['TRIAJE', 'HEMOGRAMA COMPLETO'],
  '3.- MERCADERISTA|RETIRO': ['TRIAJE'],
  '3.- MERCADERISTA|PREOC': ['TRIAJE', 'GLUCOSA'],
  '4. CONDUCTOR|PREOC': ['TRIAJE', 'GLUCOSA', 'AUDIOMETRIA'],
  '5.- JARDINERO|ANUAL': ['TRIAJE', 'GLUCOSA'],
  '6.- LIMPIEZA|RETIRO': ['TRIAJE'],
  '7. MANTENIMIENTO Y SERVICIOS GENERALES|PREOC': ['TRIAJE', 'GLUCOSA'],
};

function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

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

  /** Catálogo plano de exámenes (id por nombre). */
  const examenesUnicos = new Map<string, number>();
  let autoId = 100;
  for (const e of resultado.empleados) {
    for (const n of e.nombres_examenes ?? []) {
      const key = normalizar(n);
      if (!examenesUnicos.has(key)) examenesUnicos.set(key, autoId++);
    }
    for (const lista of Object.values(CATALOGO_POR_PERFIL)) {
      for (const n of lista) {
        const key = normalizar(n);
        if (!examenesUnicos.has(key)) examenesUnicos.set(key, autoId++);
      }
    }
  }

  const idsPorNombre = new Map(examenesUnicos);
  const nombrePorId = new Map<number, string>();
  for (const [n, id] of idsPorNombre) nombrePorId.set(id, n);

  /**
   * Construye los empleados como llegarían a buildPreviewItemsFromEmpleados:
   * - examenes_asignados: catálogo del perfil + adicionales (todos juntos).
   * - examenes_adicionales_ids: sólo los provenientes de la columna «evaluaciones
   *   adicionales/condicionales» del archivo (clave del fix).
   */
  const empleadosCotizacion: (EmpleadoCotizacionInput & {
    dni: string;
    nombre_completo: string;
  })[] = [];

  const perfilIdPorNombre = new Map<string, number>();
  let perfilAutoId = 1;
  for (const e of resultado.empleados) {
    const perfilKey = `${e.perfil_nombre}|${e.emo_tipo}`;
    if (e.perfil_nombre && !perfilIdPorNombre.has(perfilKey)) {
      perfilIdPorNombre.set(perfilKey, perfilAutoId++);
    }
  }

  for (const e of resultado.empleados) {
    if (!e.perfil_nombre || !e.emo_tipo) continue;
    const perfilKey = `${e.perfil_nombre}|${e.emo_tipo}`;
    const perfilId = perfilIdPorNombre.get(perfilKey)!;
    const catalogo = (CATALOGO_POR_PERFIL[perfilKey] ?? []).map(
      (n) => idsPorNombre.get(normalizar(n))!
    );
    const adicionales = (e.nombres_examenes ?? []).map(
      (n) => idsPorNombre.get(normalizar(n))!
    );
    const todos = Array.from(new Set([...catalogo, ...adicionales]));
    const adicionalesReales = adicionales.filter((id) => !catalogo.includes(id));
    empleadosCotizacion.push({
      dni: e.dni,
      nombre_completo: e.nombre_completo,
      examenes_asignados: todos,
      examenes_adicionales_ids: adicionalesReales,
      examenes_por_perfil: {
        [`${perfilId}:${e.emo_tipo}`]: catalogo,
      },
      perfiles_aplicados: [
        {
          emo_perfil_id: perfilId,
          perfil_nombre: e.perfil_nombre,
          emo_tipo: e.emo_tipo,
        },
      ],
      emo_perfil_id: perfilId,
      emo_tipo: e.emo_tipo,
      perfil_nombre: e.perfil_nombre,
    });
  }

  const examenesConocidos: Record<number, { id: number; nombre: string; precio: number }> = {};
  for (const [id, n] of nombrePorId) {
    examenesConocidos[id] = { id, nombre: n.toUpperCase(), precio: 10 };
  }

  const items = await buildPreviewItemsFromEmpleados(
    empleadosCotizacion,
    examenesConocidos
  );

  console.log(`\n== Cotización preview ==`);
  console.log(`Total items internos: ${items.length}`);
  const lista = agregarItemsListaPorExamenId(items);
  console.log(`Lista plana (unidades por examen):`);
  for (const row of lista) {
    console.log(`  - ${row.nombre}: ${row.cantidad}`);
  }

  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  console.log(`\nPerfiles agrupados: ${perfiles.length}`);
  for (const g of perfiles) {
    const unidades = g.indices.reduce((a, i) => a + Number(items[i].cantidad), 0);
    console.log(`  · ${g.nombre} (${g.tipoEmo}) — ${unidades} unidades`);
    for (const i of g.indices) {
      const it = items[i];
      console.log(`      - ${it.nombre} ×${it.cantidad}`);
    }
  }
  console.log(`\nBloque «Exámenes adicionales» (${extras.length} entradas):`);
  const unidadesAdic = extras.reduce((a, i) => a + Number(items[i].cantidad), 0);
  console.log(`  Total unidades adicionales: ${unidadesAdic}`);
  for (const i of extras) {
    const it = items[i];
    console.log(`    - ${it.nombre} ×${it.cantidad}`);
  }

  console.log(`\n== Vista «Personas» (es_adicional por examen) ==`);
  const pacientes = await buildPacientesVistaDesdeEmpleados(
    empleadosCotizacion,
    examenesConocidos
  );
  for (const p of pacientes) {
    console.log(`\n- ${p.dni} ${p.nombre_completo}`);
    const adic = (p.examenes ?? []).filter((x) => x.es_adicional);
    const norm = (p.examenes ?? []).filter((x) => !x.es_adicional);
    console.log(
      `  Del perfil (${norm.length}): ${norm.map((x) => x.nombre).join(', ') || '(ninguno)'}`
    );
    console.log(
      `  Adicionales 🟠 (${adic.length}): ${adic.map((x) => x.nombre).join(', ') || '(ninguno)'}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
