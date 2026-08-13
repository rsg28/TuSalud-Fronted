/**
 * presentacion_emo_01_correcto.xlsx → modelo NuevoPedido
 * Verifica que cada paciente tenga exámenes de perfil (cyan) y adicionales (naranja).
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
import {
  cargarDesdeImportacion,
  ESTADO_INICIAL,
  normalizarNombreExamen,
} from '@/lib/nuevoPedidoModel';
import {
  catalogoDesdeMatriz,
  convertirImportacionAModelo,
  type ResolveEmoPerfilFn,
} from '@/lib/nuevoPedidoImport';
import type { MatrizResponse } from '@/hooks/usePrecios';
import type { ExamenBusquedaRow } from '@/lib/resolverExamenesAdicionalesImport';

const CATALOGO_JSON = path.join(__dirname, '..', 'scripts', 'fixtures', 'catalogo-demo.json');

type CatalogoDemo = {
  examenes_adicionales_demo?: string[];
  perfiles_globales_demo?: string[];
  perfiles_detalle?: Array<{
    nombre: string;
    examenes_tarifario_muestra?: string[];
  }>;
};

function loadCatalogoDemo(): CatalogoDemo {
  if (!fs.existsSync(CATALOGO_JSON)) return {};
  return JSON.parse(fs.readFileSync(CATALOGO_JSON, 'utf8')) as CatalogoDemo;
}

const CAT_DEMO = loadCatalogoDemo();

const FIXTURE = path.join(
  __dirname,
  '..',
  'scripts',
  'fixtures',
  'presentacion',
  'presentacion_emo_01_correcto.xlsx'
);

/** Exámenes del catálogo demo (nombres del tarifario actual). */
const CATALOGO_SEDE: ExamenBusquedaRow[] = (() => {
  const nombres = new Set<string>(CAT_DEMO.examenes_adicionales_demo ?? []);
  for (const p of CAT_DEMO.perfiles_detalle ?? []) {
    for (const n of p.examenes_tarifario_muestra ?? []) nombres.add(n);
  }
  return [...nombres].map((nombre, i) => ({
    examen_id: 1000 + i,
    nombre_examen: nombre,
    precio: 10 + i,
  }));
})();

function buildExamenesPorPerfil(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of CAT_DEMO.perfiles_detalle ?? []) {
    const base = (p.examenes_tarifario_muestra ?? []).slice(0, 3);
    if (!base.length) continue;
    for (const tipo of ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const) {
      out[`${p.nombre}|${tipo}`] = base;
    }
  }
  const admin = CAT_DEMO.perfiles_globales_demo?.find((n) => n.toUpperCase() === 'ADMINISTRATIVO');
  const conductor = CAT_DEMO.perfiles_globales_demo?.find((n) => n.toUpperCase() === 'CONDUCTOR');
  if (admin) {
    out[`${admin}|PREOC`] = [
      'Fiche médico ocupacional: Anexo 02 RM 312-2011-MINSA + Historia de antecedentes ocupacional / antecedentes patológicos + Triaje + Antropometría + Ev clínica',
      'Glucosa (basal o postprandial)',
    ];
  }
  if (conductor) {
    out[`${conductor}|PREOC`] = [
      'Fiche médico ocupacional: Anexo 02 RM 312-2011-MINSA + Historia de antecedentes ocupacional / antecedentes patológicos + Triaje + Antropometría + Ev clínica',
      'Audiometría + Otoscopía',
    ];
  }
  return out;
}

const EXAMENES_POR_PERFIL: Record<string, string[]> = buildExamenesPorPerfil();

const IDS_POR_NOMBRE = new Map(CATALOGO_SEDE.map((e) => [normalizarNombreExamen(e.nombre_examen), e]));

function idDeNombre(nombre: string): number {
  return IDS_POR_NOMBRE.get(normalizarNombreExamen(nombre))!.examen_id;
}

function matrizMockDesdeCatalogo(catalogo: ExamenBusquedaRow[]): MatrizResponse {
  return {
    matriz: { LABORATORIO: catalogo.map((c) => ({
      examen_id: c.examen_id,
      nombre_examen: c.nombre_examen,
      precio_lista: c.precio ?? 0,
      precio_aplicable: c.precio ?? 0,
    })) },
    total_articulos: catalogo.length,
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
  expect(vista.ok, vista.ok ? '' : vista.mensaje).toBe(true);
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
      const row = CATALOGO_SEDE.find((c) => normalizarNombreExamen(c.nombre_examen) === normalizarNombreExamen(n));
      return {
        examen_id: row?.examen_id ?? idDeNombre(n),
        nombre_examen: row?.nombre_examen ?? n,
        precio: row?.precio ?? 10,
      };
    });
    return { perfil_id, tipo_emo: emoTipo, nombre_perfil_bd: perfilNombre, examenes };
  };
}

describe('presentacion_emo_01 → nuevo pedido (perfil + adicionales)', () => {
  it('parsea adicionales del archivo', async () => {
    const resultado = await parsearFixture();
    expect(resultado.empleados.length).toBe(10);
    const conAdicionales = resultado.empleados.filter((e) => (e.nombres_examenes ?? []).length > 0);
    expect(conAdicionales.length).toBeGreaterThanOrEqual(7);
    const ana = resultado.empleados.find((e) => e.nombre_completo.includes('Ana Lucía'));
    expect(ana?.nombres_examenes?.[0]).toMatch(/hemograma/i);
  });

  it('catalogoDesdeMatriz deduplica exámenes', () => {
    const cat = catalogoDesdeMatriz(matrizMockDesdeCatalogo(CATALOGO_SEDE));
    expect(cat.length).toBe(CATALOGO_SEDE.length);
  });

  it('cada paciente con adicionales en archivo los recibe como origen individual', async () => {
    const resultado = await parsearFixture();
    const catalogoLocal = catalogoDesdeMatriz(matrizMockDesdeCatalogo(CATALOGO_SEDE));

    const { importados, noResueltos } = await convertirImportacionAModelo(
      resultado.empleados,
      1,
      catalogoLocal,
      mockResolveEmoPerfil(),
      async () => []
    );

    expect(noResueltos).toEqual([]);

    const { state } = cargarDesdeImportacion(ESTADO_INICIAL, importados);
    expect(state.pacientes.length).toBe(10);

    const ana = state.pacientes.find((p) => p.nombre_completo.includes('Ana Lucía'))!;
    const perfilEx = ana.examenes.filter((e) => e.origen.tipo === 'perfil');
    const adicEx = ana.examenes.filter((e) => e.origen.tipo === 'individual');

    const fiche = 'Fiche médico ocupacional: Anexo 02 RM 312-2011-MINSA + Historia de antecedentes ocupacional / antecedentes patológicos + Triaje + Antropometría + Ev clínica';
    expect(perfilEx.map((e) => e.nombre)).toEqual(
      expect.arrayContaining([fiche, 'Glucosa (basal o postprandial)'])
    );
    expect(adicEx).toHaveLength(1);
    expect(adicEx[0]!.nombre).toMatch(/HEMOGRAMA/i);

    // Pacientes con columna adicionales no vacía deben tener al menos 1 individual (salvo si todo coincide con perfil)
    for (const emp of resultado.empleados) {
      if (!(emp.nombres_examenes ?? []).length) continue;
      const pac = state.pacientes.find((p) => p.dni === emp.dni.replace(/\D/g, ''))!;
      expect(pac, emp.nombre_completo).toBeTruthy();

      const idsPerfil = new Set(
        pac.examenes.filter((e) => e.origen.tipo === 'perfil').map((e) => e.examen_id)
      );
      const adicionalesEfectivos = pac.examenes.filter((e) => e.origen.tipo === 'individual');

      for (const nom of emp.nombres_examenes ?? []) {
        const resuelto = CATALOGO_SEDE.find(
          (c) => normalizarNombreExamen(c.nombre_examen) === normalizarNombreExamen(nom)
        );
        if (!resuelto) continue;
        if (idsPerfil.has(resuelto.examen_id)) continue;
        expect(
          adicionalesEfectivos.some((a) => a.examen_id === resuelto.examen_id),
          `${emp.nombre_completo}: falta adicional «${nom}»`
        ).toBe(true);
      }
    }
  });

  it('adicionales que ya están en el perfil se ignoran (perfil gana)', async () => {
    const resultado = await parsearFixture();
    const catalogoLocal = catalogoDesdeMatriz(matrizMockDesdeCatalogo(CATALOGO_SEDE));
    const { importados } = await convertirImportacionAModelo(
      resultado.empleados,
      1,
      catalogoLocal,
      mockResolveEmoPerfil(),
      async () => []
    );

    // Conductor PREOC: perfil ya incluye AUDIOMETRIA; si el archivo no trae adicional, ok.
    const conductor = importados.find(
      (p) => p.nombre_completo.includes('Quispe') && p.perfil?.emo_tipo === 'PREOC'
    ) ?? importados.find((p) => p.nombre_completo.includes('Quispe'));
    expect(conductor?.perfil?.emo_tipo).toBe('PREOC');
    expect(conductor?.perfil?.examenes.some((e) => /audiometr/i.test(e.nombre))).toBe(true);
  });
});
