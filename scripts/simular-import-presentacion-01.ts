/**
 * Simula importación completa: Excel → convertirImportacionAModelo → cargarDesdeImportacion
 * Ejecutar: npx tsx scripts/simular-import-presentacion-01.ts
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
  cargarDesdeImportacion,
  ESTADO_INICIAL,
  normalizarNombreExamen,
} from '../lib/nuevoPedidoModel';
import {
  catalogoDesdeMatriz,
  convertirImportacionAModelo,
  type ResolveEmoPerfilFn,
} from '../lib/nuevoPedidoImport';
import type { MatrizResponse } from '../hooks/usePrecios';
import type { ExamenBusquedaRow } from '../lib/resolverExamenesAdicionalesImport';

const FIXTURE = path.join(__dirname, 'fixtures', 'presentacion', 'presentacion_emo_01_correcto.xlsx');
const CATALOGO_JSON = path.join(__dirname, 'fixtures', 'catalogo-demo.json');

type CatalogoDemo = {
  examenes_adicionales_demo?: string[];
  perfiles_globales_demo?: string[];
  perfiles_detalle?: Array<{
    nombre: string;
    tipos_emo?: string[];
    examenes_tarifario_muestra?: string[];
  }>;
};

function loadCatalogoDemo(): CatalogoDemo {
  return JSON.parse(fs.readFileSync(CATALOGO_JSON, 'utf8')) as CatalogoDemo;
}

const CAT = loadCatalogoDemo();

function buildCatalogoSede(): ExamenBusquedaRow[] {
  const nombres = new Set<string>(CAT.examenes_adicionales_demo ?? []);
  for (const p of CAT.perfiles_detalle ?? []) {
    for (const n of p.examenes_tarifario_muestra ?? []) nombres.add(n);
  }
  return [...nombres].map((nombre, i) => ({
    examen_id: 1000 + i,
    nombre_examen: nombre,
    precio: 10 + i,
  }));
}

function buildExamenesPorPerfil(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of CAT.perfiles_detalle ?? []) {
    const examenes = p.examenes_tarifario_muestra ?? [];
    const tipos = (p.tipos_emo?.length ? p.tipos_emo : ['PREOC', 'ANUAL', 'RETIRO', 'VISITA']) as const;
    for (const tipo of tipos) {
      out[`${p.nombre}|${tipo}`] = examenes;
    }
  }
  return out;
}

const CATALOGO_SEDE = buildCatalogoSede();
const EXAMENES_POR_PERFIL = buildExamenesPorPerfil();
const IDS = new Map(CATALOGO_SEDE.map((e) => [normalizarNombreExamen(e.nombre_examen), e]));

function matrizMock(): MatrizResponse {
  return {
    matriz: {
      LABORATORIO: CATALOGO_SEDE.map((c) => ({
        examen_id: c.examen_id,
        nombre_examen: c.nombre_examen,
        precio_lista: c.precio ?? 0,
        precio_aplicable: c.precio ?? 0,
      })),
    },
    total_articulos: CATALOGO_SEDE.length,
    sede_id: 1,
    empresa_id: null,
  };
}

async function parsearFixture() {
  const buf = fs.readFileSync(FIXTURE);
  const ab =
    buf.buffer instanceof ArrayBuffer
      ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      : new Uint8Array(buf).buffer;
  const tsv = (await excelToCsv(ab)).replace(/^\uFEFF/, '').trim();
  const vista = crearVistaPreviaImportacion(tsv);
  if (!vista.ok) throw new Error(vista.mensaje);

  const mapeo: Record<number, CampoMapeo> = {};
  vista.encabezados.forEach((_, j) => {
    mapeo[j] = vista.sugerencias[j] ?? 'ignorar';
  });

  return parseEmpleadosFile(tsv, {
    mapeoPorColumna: mapeo,
    filaEncabezadoEnLineasNoVacias: vista.filaEncabezadoEnLineasNoVacias,
    fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente,
    encabezadosVistaPrevia: vista.encabezados,
    colIndicesOrdenVistaPrevia: vista.colIndicesOrden ?? null,
  });
}

function mockResolveEmoPerfil(): ResolveEmoPerfilFn {
  let perfilAutoId = 452;
  const ids = new Map<string, number>();

  return async ({ perfilNombre, emoTipo }) => {
    const key = `${perfilNombre}|${emoTipo}`;
    if (!ids.has(key)) ids.set(key, perfilAutoId++);
    const perfil_id = ids.get(key)!;
    const nombres = EXAMENES_POR_PERFIL[key] ?? ['TRIAJE'];
    const examenes = nombres.map((n) => {
      const row = IDS.get(normalizarNombreExamen(n));
      return {
        examen_id: row?.examen_id ?? 9999,
        nombre_examen: row?.nombre_examen ?? n,
        precio: row?.precio ?? 10,
      };
    });
    return { perfil_id, tipo_emo: emoTipo, nombre_perfil_bd: perfilNombre, examenes };
  };
}

async function main() {
  const parsed = await parsearFixture();
  const catalogoLocal = catalogoDesdeMatriz(matrizMock());

  const { importados, noResueltos } = await convertirImportacionAModelo(
    parsed.empleados,
    1,
    catalogoLocal,
    mockResolveEmoPerfil(),
    async () => []
  );

  const { state, resumen } = cargarDesdeImportacion(ESTADO_INICIAL, importados);

  console.log('=== SIMULACIÓN presentacion_emo_01_correcto.xlsx ===\n');
  console.log(`Pacientes: ${state.pacientes.length}`);
  console.log(`Adicionales no resueltos: ${noResueltos.length}`);
  if (noResueltos.length) {
    for (const n of noResueltos) console.log(`  ✗ ${n.paciente_nombre}: «${n.nombre_archivo}»`);
  }
  console.log(`Adicionales ignorados (ya en perfil): ${resumen.adicionales_ignorados_por_perfil.length}\n`);

  for (let i = 0; i < parsed.empleados.length; i++) {
    const emp = parsed.empleados[i]!;
    const pac = state.pacientes[i]!;
    const adicArchivo = emp.nombres_examenes ?? [];
    const perfilEx = pac.examenes.filter((e) => e.origen.tipo === 'perfil');
    const adicFinal = pac.examenes.filter((e) => e.origen.tipo === 'individual');
    const ignorados = resumen.adicionales_ignorados_por_perfil.filter(
      (x) => x.paciente_nombre === emp.nombre_completo
    );

    console.log(`--- ${String(i + 1).padStart(2, '0')} ${emp.nombre_completo} (DNI ${emp.dni})`);
    console.log(
      `  Archivo → Perfil: ${emp.perfil_nombre ?? '—'} | EMO: ${emp.emo_tipo ?? '—'}`
    );
    console.log(
      `  Archivo → Adicionales (${adicArchivo.length}): ${
        adicArchivo.length ? adicArchivo.join(' | ') : '(ninguno)'
      }`
    );
    if (!pac.perfil_aplicado && emp.perfil_nombre) {
      console.log('  ⚠ Perfil del archivo NO se aplicó al modelo');
    } else if (pac.perfil_aplicado) {
      console.log(
        `  Perfil aplicado: ${pac.perfil_aplicado.perfil_nombre} (${pac.perfil_aplicado.emo_tipo}) — ${perfilEx.length} exámenes internos (ocultos para cliente)`
      );
    }
    console.log(
      `  Paso 2 UI → Adicionales visibles (${adicFinal.length}): ${
        adicFinal.length ? adicFinal.map((e) => e.nombre).join(' | ') : '(ninguno)'
      }`
    );
    if (ignorados.length) {
      console.log('  Ignorados (duplicados del perfil):');
      for (const ig of ignorados) {
        console.log(`    · «${ig.examen_nombre}» ya está en ${ig.perfil_nombre} (${ig.emo_tipo})`);
      }
    }
    console.log('');
  }

  console.log('=== RESUMEN ===');
  const totalArchivo = parsed.empleados.reduce((s, e) => s + (e.nombres_examenes?.length ?? 0), 0);
  const totalVisibles = state.pacientes.reduce(
    (s, p) => s + p.examenes.filter((e) => e.origen.tipo === 'individual').length,
    0
  );
  console.log(`Adicionales en archivo (columna Excel): ${totalArchivo}`);
  console.log(`Adicionales visibles en paso 2 (cliente): ${totalVisibles}`);
  console.log(`Filtrados por regla «perfil gana»: ${resumen.adicionales_ignorados_por_perfil.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
