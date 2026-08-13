/**
 * Smoke test parametrizado: valida que el pipeline de importación de pedido del cliente
 * (Excel → vista previa → mapeo → parseo → diagnósticos contra catálogo) maneja bien
 * los 4 escenarios diseñados:
 *
 *   1. test_pedido_perfiles_globales.xlsx
 *   2. test_pedido_perfiles_empresa.xlsx
 *   3. test_pedido_perfil_grupo.xlsx
 *   4. test_pedido_mixto_y_no_existentes.xlsx
 *
 * El catálogo de perfiles visibles para la empresa del cliente (TRANSPORTES) está
 * "mockeado" con los perfiles que sabemos están en la BD de producción (GLOBAL + PRIVADO
 * asignados a TRANSPORTES + PRIVADO asignado al grupo prueba2). Esto permite ejecutar el
 * test sin necesidad de conexión a la BD.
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
import { normalizePdfTextoEmbebidoParaImportacion } from '@/utils/pdfTextoEmbebido';
import {
  diagnosticosPerfilesEmoNoEnCatalogo,
  diagnosticosDesdeResultadoParseo,
} from '@/utils/diagnosticosImportacion';

/** Dir de los archivos generados por scripts/generate-pedido-cliente-tests.cjs */
const TESTS_DIR =
  process.env.PEDIDO_CLIENTE_TESTS_DIR ??
  'C:/Users/rgome/OneDrive/Desktop/testeo/excel/pruebas_pedidos_cliente';

/**
 * Catálogo simulado de perfiles visibles para Empresa TRANSPORTES (id 339).
 * - GLOBAL: catálogo abierto.
 * - PRIVADO (TRANSPORTES): asignación directa a la empresa del cliente.
 * - PRIVADO (grupo prueba2): el cliente pertenece a ese grupo.
 *
 * Los perfiles PRIVADO asignados a OTRA empresa (p. ej. "PRUEBA EMPRESA TEST")
 * NO están en este catálogo → deben generar diagnóstico "no en catálogo".
 */
const CATALOGO_TRANSPORTES: Array<{ id: number; nombre: string; visibilidad: 'GLOBAL' | 'PRIVADO' }> = [
  // Globales
  { id: 452, nombre: '1.- ADMINISTRATIVO', visibilidad: 'GLOBAL' },
  { id: 453, nombre: '2. MANIPULADOR DE ALIMENTOS', visibilidad: 'GLOBAL' },
  { id: 454, nombre: '3.- MERCADERISTA', visibilidad: 'GLOBAL' },
  { id: 455, nombre: '4. CONDUCTOR', visibilidad: 'GLOBAL' },
  { id: 456, nombre: '5.- JARDINERO', visibilidad: 'GLOBAL' },
  { id: 457, nombre: '6.- LIMPIEZA', visibilidad: 'GLOBAL' },
  { id: 458, nombre: '7. MANTENIMIENTO Y SERVICIOS GENERALES', visibilidad: 'GLOBAL' },
  // Privados de TRANSPORTES
  { id: 1544, nombre: 'BÁSICO SEDES', visibilidad: 'PRIVADO' },
  { id: 1545, nombre: 'GES 1 (Altura)', visibilidad: 'PRIVADO' },
  { id: 1546, nombre: 'GES 2 (E.C.)', visibilidad: 'PRIVADO' },
  { id: 1551, nombre: 'GES 7 (Conductor)', visibilidad: 'PRIVADO' },
  { id: 1555, nombre: 'BÁSICO OFICINA', visibilidad: 'PRIVADO' },
  { id: 1559, nombre: 'PREOCUPACIONAL', visibilidad: 'PRIVADO' },
  { id: 1561, nombre: 'RETIRO', visibilidad: 'PRIVADO' },
  // Privado del grupo prueba2 (TRANSPORTES es miembro)
  { id: 1564, nombre: 'PRUEBA GRUPO TEST', visibilidad: 'PRIVADO' },
];

interface EscenarioTest {
  archivo: string;
  descripcion: string;
  perfilesEsperadosNoEnCatalogo: string[];
  filasMinimas: number;
  /**
   * Al menos uno de los empleados parseados debe traer alguno de estos nombres
   * (provenientes de la columna "EVALUACIONES ADICIONALES / CONDICIONALES")
   * en su campo `nombres_examenes`. Si la lista está vacía, no se valida.
   */
  examenesAdicionalesEsperados: string[];
}

const ESCENARIOS: EscenarioTest[] = [
  {
    archivo: 'test_pedido_perfiles_globales.xlsx',
    descripcion: 'Solo perfiles GLOBAL',
    perfilesEsperadosNoEnCatalogo: [],
    filasMinimas: 8,
    examenesAdicionalesEsperados: ['HEMOGRAMA COMPLETO', 'AUDIOMETRIA', 'ELECTROCARDIOGRAMA'],
  },
  {
    archivo: 'test_pedido_perfiles_empresa.xlsx',
    descripcion: 'Perfiles PRIVADO asignados a la empresa del cliente',
    perfilesEsperadosNoEnCatalogo: [],
    filasMinimas: 8,
    examenesAdicionalesEsperados: ['HEMOGRAMA COMPLETO', 'AUDIOMETRIA'],
  },
  {
    archivo: 'test_pedido_perfil_grupo.xlsx',
    descripcion: 'Perfil PRIVADO asignado al grupo del cliente',
    perfilesEsperadosNoEnCatalogo: [],
    filasMinimas: 6,
    examenesAdicionalesEsperados: ['HEMOGRAMA COMPLETO'],
  },
  {
    archivo: 'test_pedido_mixto_y_no_existentes.xlsx',
    descripcion: 'Mezcla con perfiles inventados y perfil de OTRA empresa',
    perfilesEsperadosNoEnCatalogo: [
      'PRUEBA EMPRESA TEST',
      'PERFIL QUE NO EXISTE EN BD',
      'ULTRA MEGA PERFIL OCUPACIONAL XYZ',
      'OPERARIO INTERGALÁCTICO',
    ],
    filasMinimas: 10,
    examenesAdicionalesEsperados: ['HEMOGRAMA COMPLETO', 'AUDIOMETRIA', 'GLUCOSA'],
  },
];

/** Helper: corre el pipeline completo y devuelve el resultado + diagnósticos */
async function correrPipeline(rutaArchivo: string) {
  const buf = fs.readFileSync(rutaArchivo);
  const ab =
    buf.buffer instanceof ArrayBuffer
      ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
      : new Uint8Array(buf).buffer;

  const tsv = await excelToCsv(ab);
  const norm = normalizePdfTextoEmbebidoParaImportacion(tsv.replace(/^\uFEFF/, '').trim());

  const vista = crearVistaPreviaImportacion(norm, { contenidoPdfYaNormalizado: true });
  if (!vista.ok) {
    return { vistaOk: false as const, vistaMsg: vista.mensaje, empleados: [], diags: [] };
  }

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

  const baseDiags = diagnosticosDesdeResultadoParseo(resultado);
  const catalogoDiags = diagnosticosPerfilesEmoNoEnCatalogo(resultado, CATALOGO_TRANSPORTES);

  return {
    vistaOk: true as const,
    vistaMsg: '',
    empleados: resultado.empleados,
    diags: [...baseDiags, ...catalogoDiags],
    encabezados: vista.encabezados,
    sugerencias: vista.sugerencias,
  };
}

describe('Importación de pedido (cliente) — formato real con merges y header verde', () => {
  for (const esc of ESCENARIOS) {
    describe(`${esc.archivo}  (${esc.descripcion})`, () => {
      const ruta = path.join(TESTS_DIR, esc.archivo);

      it('existe el archivo', () => {
        expect(fs.existsSync(ruta)).toBe(true);
      });

      it('parsea vista previa + filas correctamente', async () => {
        const r = await correrPipeline(ruta);
        expect(r.vistaOk, r.vistaMsg).toBe(true);
        if (!r.vistaOk) return;
        expect(r.empleados.length).toBeGreaterThanOrEqual(esc.filasMinimas);

        // todas las filas deben traer perfil + tipo EMO + dni + nombre detectados
        for (const e of r.empleados) {
          expect((e.perfil_nombre ?? '').trim().length, `Fila sin perfil: ${e.nombre_completo}`).toBeGreaterThan(0);
          expect((e.emo_tipo ?? '').trim().length, `Fila sin tipo EMO: ${e.nombre_completo}`).toBeGreaterThan(0);
          expect((e.dni ?? '').trim().length, `Fila sin DNI: ${e.nombre_completo}`).toBeGreaterThanOrEqual(7);
          expect((e.nombre_completo ?? '').trim().length).toBeGreaterThan(0);
        }
      });

      it('extrae exámenes adicionales / condicionales como nombres_examenes', async () => {
        const r = await correrPipeline(ruta);
        if (!r.vistaOk) return;

        // Colecta todos los nombres de exámenes adicionales detectados en cualquier empleado.
        const detectados = new Set<string>();
        for (const emp of r.empleados) {
          const nombres = (emp as { nombres_examenes?: unknown }).nombres_examenes;
          if (Array.isArray(nombres)) {
            for (const n of nombres) {
              if (typeof n === 'string' && n.trim()) {
                detectados.add(n.trim().toUpperCase());
              }
            }
          }
        }

        if (esc.examenesAdicionalesEsperados.length === 0) {
          return; // escenario sin adicionales esperados → nada que validar
        }

        // Al menos uno de los esperados debe aparecer en los detectados.
        const hayAlMenosUno = esc.examenesAdicionalesEsperados.some((esp) =>
          Array.from(detectados).some((d) => d.includes(esp.trim().toUpperCase()))
        );
        expect(
          hayAlMenosUno,
          `Ningún examen adicional esperado [${esc.examenesAdicionalesEsperados.join(
            ', '
          )}] fue detectado en los empleados. Detectados: ${Array.from(detectados).join(' | ') || '(ninguno)'}`
        ).toBe(true);

        // Al menos un empleado debe tener nombres_examenes no vacío (cobertura de la columna).
        const empleadosConAdicionales = r.empleados.filter((e) => {
          const n = (e as { nombres_examenes?: unknown }).nombres_examenes;
          return Array.isArray(n) && n.length > 0;
        }).length;
        expect(empleadosConAdicionales, 'Ningún empleado trajo nombres_examenes').toBeGreaterThan(0);
      });

      it('detecta correctamente los perfiles no en catálogo', async () => {
        const r = await correrPipeline(ruta);
        if (!r.vistaOk) return;

        const noEnCatalogo = r.diags
          .filter((d) => d.categoria === 'perfil_no_en_catalogo')
          .map((d) => (d.titulo.match(/«([^»]+)»/)?.[1] ?? ''));

        // todos los esperados están reportados
        for (const esperado of esc.perfilesEsperadosNoEnCatalogo) {
          expect(
            noEnCatalogo.some((x) => x.trim().toUpperCase() === esperado.trim().toUpperCase()),
            `Falta diagnóstico de perfil no en catálogo: «${esperado}». Detectados: ${noEnCatalogo.join(' | ')}`
          ).toBe(true);
        }

        // ningún perfil válido del escenario debería estar en la lista de no-encontrados
        if (esc.perfilesEsperadosNoEnCatalogo.length === 0) {
          // Todos los perfiles del archivo deberían estar en el catálogo
          expect(noEnCatalogo.length, `Diagnósticos inesperados: ${noEnCatalogo.join(' | ')}`).toBe(0);
        }
      });

      it('reporta resumen en consola para inspección humana', async () => {
        const r = await correrPipeline(ruta);
        if (!r.vistaOk) {
          console.log(`  ✗ Vista previa falló: ${r.vistaMsg}`);
          return;
        }

        const grupos = new Map<string, { tipo: string; count: number }>();
        for (const e of r.empleados) {
          const k = (e.perfil_nombre ?? '').trim();
          const cur = grupos.get(k);
          if (cur) cur.count++;
          else grupos.set(k, { tipo: e.emo_tipo ?? '?', count: 1 });
        }

        console.log(`\n┌──── ${esc.archivo} ────`);
        console.log(`│  Empleados parseados: ${r.empleados.length}`);
        console.log(`│  Perfiles distintos detectados: ${grupos.size}`);
        for (const [p, info] of grupos) {
          const enCat = CATALOGO_TRANSPORTES.some(
            (c) => c.nombre.toUpperCase().trim() === p.toUpperCase().trim()
          );
          console.log(`│   · "${p}"  (×${info.count})  ${enCat ? '✓ catálogo' : '✗ NO en catálogo'}`);
        }
        // Resumen de exámenes adicionales / condicionales detectados (columna EVALUACIONES ADICIONALES)
        const adicionalesDetectados = new Map<string, number>();
        for (const emp of r.empleados) {
          const n = (emp as { nombres_examenes?: unknown }).nombres_examenes;
          if (Array.isArray(n)) {
            for (const x of n) {
              if (typeof x === 'string' && x.trim()) {
                const k = x.trim();
                adicionalesDetectados.set(k, (adicionalesDetectados.get(k) ?? 0) + 1);
              }
            }
          }
        }
        if (adicionalesDetectados.size > 0) {
          console.log('│  Exámenes adicionales detectados:');
          for (const [nom, n] of adicionalesDetectados) console.log(`│   · "${nom}" (×${n})`);
        } else {
          console.log('│  Sin exámenes adicionales (columna vacía).');
        }
        const diagsByCat = new Map<string, number>();
        r.diags.forEach((d) => diagsByCat.set(d.categoria, (diagsByCat.get(d.categoria) ?? 0) + 1));
        if (diagsByCat.size > 0) {
          console.log('│  Diagnósticos:');
          for (const [cat, n] of diagsByCat) console.log(`│   · ${cat}: ${n}`);
        } else {
          console.log('│  Sin diagnósticos.');
        }
        console.log('└────────────────────────────────────');
      });
    });
  }
});
