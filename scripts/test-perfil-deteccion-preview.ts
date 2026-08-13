/**
 * Tests de detección/agrupación de perfiles para la previa de cotización.
 *
 * Cubre los dos modos en los que un perfil EMO se aplica a los empleados de un
 * pedido:
 *  - «Perfiles por grupo»  → varios pacientes comparten el mismo perfil aplicado
 *    (perfiles_aplicados[] con el mismo emo_perfil_id+emo_tipo).
 *  - «Perfiles individuales» → un paciente puede tener perfiles distintos a los
 *    de su grupo, ya sea con `perfiles_aplicados[]` (forma nueva) o con los
 *    campos legacy `emo_perfil_id` + `emo_tipo`.
 *
 * Ejecutar: npx tsx scripts/test-perfil-deteccion-preview.ts
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPreviewItemsFromEmpleados,
  agruparPreviewCotizacionItems,
  type EmpleadoCotizacionInput,
  type ObtenerExamenesPerfilFn,
} from '../lib/cotizacionPreview';
import type { TipoEmo } from '../lib/items';

// ───────────────────────────────────────────────────────────────────────────
// Catálogo de exámenes y perfiles usados en los escenarios.
// ───────────────────────────────────────────────────────────────────────────

const CATALOGO_EXAMENES: Record<number, { id: number; nombre: string; precio: number }> = {
  1: { id: 1, nombre: 'Hemograma completo', precio: 25 },
  2: { id: 2, nombre: 'Triaje básico', precio: 10 },
  3: { id: 3, nombre: 'Glucosa en ayunas', precio: 15 },
  4: { id: 4, nombre: 'EKG', precio: 40 },
  5: { id: 5, nombre: 'Audiometría', precio: 35 },
  6: { id: 6, nombre: 'Espirometría', precio: 50 },
  7: { id: 7, nombre: 'Radiografía tórax', precio: 60 },
  99: { id: 99, nombre: 'Examen adicional fuera de perfil', precio: 20 },
};

/** Perfil OPERARIO MINA (PREOC): exámenes 1,2,3,4 */
const PERFIL_MINA_PREOC = { id: 42, nombre: 'Operario Mina', tipo: 'PREOC' as TipoEmo };
/** Perfil OFICINA (PREOC): exámenes 1,2 */
const PERFIL_OFICINA_PREOC = { id: 50, nombre: 'Personal Oficina', tipo: 'PREOC' as TipoEmo };
/** Perfil OPERARIO MINA pero modalidad ANUAL: exámenes 1,2,3,5,7 */
const PERFIL_MINA_ANUAL = { id: 42, nombre: 'Operario Mina', tipo: 'ANUAL' as TipoEmo };

/** Mock del catálogo de perfiles (lo que devolvería el backend). */
function buildObtenerExamenesPorTipo(): ObtenerExamenesPerfilFn {
  const mapa: Record<string, number[]> = {
    [`${PERFIL_MINA_PREOC.id}:${PERFIL_MINA_PREOC.tipo}`]: [1, 2, 3, 4],
    [`${PERFIL_OFICINA_PREOC.id}:${PERFIL_OFICINA_PREOC.tipo}`]: [1, 2],
    [`${PERFIL_MINA_ANUAL.id}:${PERFIL_MINA_ANUAL.tipo}`]: [1, 2, 3, 5, 7],
  };
  return async (perfilId, tipoEmo) => {
    const k = `${perfilId}:${tipoEmo}`;
    return (mapa[k] ?? []).map((examen_id) => ({ examen_id }));
  };
}

// ───────────────────────────────────────────────────────────────────────────
// Casos
// ───────────────────────────────────────────────────────────────────────────

test('perfiles por grupo: 3 pacientes mismo perfil OPERARIO MINA (PREOC)', async () => {
  /** Caso típico: el cliente sube empleados en bloque y aplica un perfil a un
   *  grupo (todos los mineros). Los 3 pacientes comparten exámenes 1..4. */
  const empleados: EmpleadoCotizacionInput[] = Array.from({ length: 3 }, () => ({
    examenes_asignados: [1, 2, 3, 4],
    perfiles_aplicados: [
      {
        emo_perfil_id: PERFIL_MINA_PREOC.id,
        perfil_nombre: PERFIL_MINA_PREOC.nombre,
        emo_tipo: PERFIL_MINA_PREOC.tipo,
      },
    ],
  }));

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );

  // Debe haber 4 líneas EXAMEN, todas marcadas con perfil_origen Operario Mina.
  assert.equal(items.length, 4, 'una fila por examen único del perfil');
  for (const it of items) {
    assert.equal(it.tipo_item, 'EXAMEN');
    assert.equal(it.perfil_origen_id, PERFIL_MINA_PREOC.id);
    assert.equal(it.perfil_origen_nombre, PERFIL_MINA_PREOC.nombre);
    assert.equal(it.perfil_origen_tipo_emo, PERFIL_MINA_PREOC.tipo);
    assert.equal(it.cantidad, 3, '3 pacientes → cantidad 3 por examen');
  }

  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  assert.equal(extras.length, 0, 'sin adicionales: todo cae en el perfil');
  assert.equal(perfiles.length, 1);
  assert.equal(perfiles[0].nombre, 'Operario Mina');
  assert.equal(perfiles[0].indices.length, 4);
});

test('perfil individual: un único paciente con perfil OPERARIO MINA', async () => {
  const empleados: EmpleadoCotizacionInput[] = [
    {
      examenes_asignados: [1, 2, 3, 4],
      // Forma legacy (sin `perfiles_aplicados[]`): solo emo_perfil_id + emo_tipo.
      emo_perfil_id: PERFIL_MINA_PREOC.id,
      emo_tipo: PERFIL_MINA_PREOC.tipo,
      perfil_nombre: PERFIL_MINA_PREOC.nombre,
    },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );

  assert.equal(items.length, 4);
  for (const it of items) {
    assert.equal(it.perfil_origen_id, PERFIL_MINA_PREOC.id);
    assert.equal(it.cantidad, 1);
  }

  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  assert.equal(extras.length, 0);
  assert.equal(perfiles.length, 1);
  assert.equal(perfiles[0].indices.length, 4);
});

test('perfil + adicionales: examen fuera del perfil va a extras', async () => {
  const empleados: EmpleadoCotizacionInput[] = [
    {
      // Operario Mina PREOC = exámenes 1..4. El examen 99 NO está en el perfil.
      examenes_asignados: [1, 2, 3, 4, 99],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_PREOC.id,
          perfil_nombre: PERFIL_MINA_PREOC.nombre,
          emo_tipo: PERFIL_MINA_PREOC.tipo,
        },
      ],
    },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );

  // 4 dentro del perfil + 1 adicional = 5 filas.
  assert.equal(items.length, 5);
  const adicional = items.find((i) => i.examen_id === 99);
  assert.ok(adicional, 'examen 99 debe existir como fila independiente');
  assert.equal(adicional!.perfil_origen_id ?? null, null, 'no tiene perfil de origen');

  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  assert.equal(perfiles.length, 1);
  assert.equal(perfiles[0].indices.length, 4);
  assert.equal(extras.length, 1);
});

test('múltiples perfiles distintos → un grupo por perfil', async () => {
  /** 2 mineros (PERFIL_MINA_PREOC) + 1 oficinista (PERFIL_OFICINA_PREOC). */
  const empleados: EmpleadoCotizacionInput[] = [
    {
      examenes_asignados: [1, 2, 3, 4],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_PREOC.id,
          perfil_nombre: PERFIL_MINA_PREOC.nombre,
          emo_tipo: PERFIL_MINA_PREOC.tipo,
        },
      ],
    },
    {
      examenes_asignados: [1, 2, 3, 4],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_PREOC.id,
          perfil_nombre: PERFIL_MINA_PREOC.nombre,
          emo_tipo: PERFIL_MINA_PREOC.tipo,
        },
      ],
    },
    {
      examenes_asignados: [1, 2],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_OFICINA_PREOC.id,
          perfil_nombre: PERFIL_OFICINA_PREOC.nombre,
          emo_tipo: PERFIL_OFICINA_PREOC.tipo,
        },
      ],
    },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );

  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  assert.equal(extras.length, 0);
  assert.equal(perfiles.length, 2);

  /** Orden alfabético por nombre del perfil. */
  const nombres = perfiles.map((p) => p.nombre);
  assert.deepEqual(nombres, ['Operario Mina', 'Personal Oficina']);

  const mina = perfiles.find((p) => p.nombre === 'Operario Mina')!;
  assert.equal(mina.indices.length, 4);
  // Examen 1 viene de los 2 mineros + 1 oficinista → cantidad total 3.
  const filaEx1Mina = items[mina.indices[0]];
  // Por orden de IDs, el primer examen del perfil mineros es 1.
  assert.equal(filaEx1Mina.examen_id, 1);
  // Los 2 mineros lo tienen → cantidad 2 (el oficinista lo cuenta en su grupo).
  assert.equal(filaEx1Mina.cantidad, 2);
});

test('mismo perfil + dos tipo_emo distintos → grupos separados', async () => {
  /** Un paciente PREOC y otro ANUAL aunque sea el mismo perfil de catálogo. */
  const empleados: EmpleadoCotizacionInput[] = [
    {
      examenes_asignados: [1, 2, 3, 4],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_PREOC.id,
          perfil_nombre: PERFIL_MINA_PREOC.nombre,
          emo_tipo: PERFIL_MINA_PREOC.tipo,
        },
      ],
    },
    {
      examenes_asignados: [1, 2, 3, 5, 7],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_ANUAL.id,
          perfil_nombre: PERFIL_MINA_ANUAL.nombre,
          emo_tipo: PERFIL_MINA_ANUAL.tipo,
        },
      ],
    },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );

  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  assert.equal(extras.length, 0);
  assert.equal(perfiles.length, 2, 'mismo perfil_id pero distinto tipo_emo → 2 grupos');

  const setTipos = new Set(perfiles.map((p) => p.tipoEmo));
  assert.deepEqual([...setTipos].sort(), ['ANUAL', 'PREOC']);
});

test('perfil aplicado a grupo + un paciente individual con perfil distinto', async () => {
  /** Escenario híbrido: 2 mineros (por grupo) + 1 oficinista (individual sin
   *  grupo, registrado con campos legacy emo_perfil_id/emo_tipo). */
  const empleados: EmpleadoCotizacionInput[] = [
    {
      examenes_asignados: [1, 2, 3, 4],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_PREOC.id,
          perfil_nombre: PERFIL_MINA_PREOC.nombre,
          emo_tipo: PERFIL_MINA_PREOC.tipo,
        },
      ],
    },
    {
      examenes_asignados: [1, 2, 3, 4],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_PREOC.id,
          perfil_nombre: PERFIL_MINA_PREOC.nombre,
          emo_tipo: PERFIL_MINA_PREOC.tipo,
        },
      ],
    },
    {
      examenes_asignados: [1, 2],
      emo_perfil_id: PERFIL_OFICINA_PREOC.id,
      emo_tipo: PERFIL_OFICINA_PREOC.tipo,
      perfil_nombre: PERFIL_OFICINA_PREOC.nombre,
    },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );

  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  assert.equal(extras.length, 0);
  assert.equal(perfiles.length, 2);
  const mina = perfiles.find((p) => p.nombre === 'Operario Mina')!;
  const oficina = perfiles.find((p) => p.nombre === 'Personal Oficina')!;
  assert.ok(mina && oficina, 'ambos grupos detectados');
  assert.equal(mina.indices.length, 4);
  assert.equal(oficina.indices.length, 2);
});

test('paciente sin perfil ni perfiles_aplicados → todo va a extras', async () => {
  const empleados: EmpleadoCotizacionInput[] = [
    { examenes_asignados: [1, 2, 99] },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );
  const { perfiles, extras } = agruparPreviewCotizacionItems(items);
  assert.equal(perfiles.length, 0);
  assert.equal(extras.length, 3, '3 exámenes sin perfil → 3 extras');
  for (const idx of extras) {
    assert.equal(items[idx].perfil_origen_id ?? null, null);
  }
});

test('cantidades se acumulan correctamente al haber duplicados entre pacientes', async () => {
  /** 5 pacientes mineros (mismo grupo) → cantidad=5 por examen. */
  const empleados: EmpleadoCotizacionInput[] = Array.from({ length: 5 }, () => ({
    examenes_asignados: [1, 2, 3, 4],
    perfiles_aplicados: [
      {
        emo_perfil_id: PERFIL_MINA_PREOC.id,
        perfil_nombre: PERFIL_MINA_PREOC.nombre,
        emo_tipo: PERFIL_MINA_PREOC.tipo,
      },
    ],
  }));

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );
  assert.equal(items.length, 4);
  for (const it of items) {
    assert.equal(it.cantidad, 5);
  }
});

test('precios_por_examen del empleado sobrescriben el precio base', async () => {
  const empleados: EmpleadoCotizacionInput[] = [
    {
      examenes_asignados: [1, 2],
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_OFICINA_PREOC.id,
          perfil_nombre: PERFIL_OFICINA_PREOC.nombre,
          emo_tipo: PERFIL_OFICINA_PREOC.tipo,
        },
      ],
      precios_por_examen: [
        { nombre: 'Hemograma completo', precio: 99 },
        { nombre: 'Triaje básico', precio: 0 },
      ],
    },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    empleados,
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );
  const hema = items.find((i) => i.examen_id === 1)!;
  const triaje = items.find((i) => i.examen_id === 2)!;
  assert.equal(hema.precio_base, 25);
  assert.equal(hema.precio_final, 99, 'precio del archivo del cliente prevalece');
  assert.equal(triaje.precio_final, 0, 'incluso precio 0 se respeta');
});

test('vista Personas: perfiles de cotización solo al paciente que corresponde', async () => {
  const { complementarPacientesVistaConItemsCotizacion } = await import(
    '../lib/cotizacionPreview'
  );

  const pacientes = [
    {
      id: 1,
      dni: '111',
      nombre_completo: 'Minero A',
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_MINA_PREOC.id,
          perfil_nombre: PERFIL_MINA_PREOC.nombre,
          emo_tipo: PERFIL_MINA_PREOC.tipo,
        },
      ],
      examenes: [
        { examen_id: 1, nombre: 'Hemograma', estado: 'PENDIENTE', completado: false },
        { examen_id: 2, nombre: 'Triaje', estado: 'PENDIENTE', completado: false },
      ],
    },
    {
      id: 2,
      dni: '222',
      nombre_completo: 'Oficina B',
      perfiles_aplicados: [
        {
          emo_perfil_id: PERFIL_OFICINA_PREOC.id,
          perfil_nombre: PERFIL_OFICINA_PREOC.nombre,
          emo_tipo: PERFIL_OFICINA_PREOC.tipo,
        },
      ],
      examenes: [
        { examen_id: 1, nombre: 'Hemograma', estado: 'PENDIENTE', completado: false },
        { examen_id: 2, nombre: 'Triaje', estado: 'PENDIENTE', completado: false },
      ],
    },
  ];

  const items = await buildPreviewItemsFromEmpleados(
    [
      {
        examenes_asignados: [1, 2, 3, 4],
        perfiles_aplicados: [
          {
            emo_perfil_id: PERFIL_MINA_PREOC.id,
            perfil_nombre: PERFIL_MINA_PREOC.nombre,
            emo_tipo: PERFIL_MINA_PREOC.tipo,
          },
        ],
      },
      {
        examenes_asignados: [1, 2],
        perfiles_aplicados: [
          {
            emo_perfil_id: PERFIL_OFICINA_PREOC.id,
            perfil_nombre: PERFIL_OFICINA_PREOC.nombre,
            emo_tipo: PERFIL_OFICINA_PREOC.tipo,
          },
        ],
      },
    ],
    CATALOGO_EXAMENES,
    buildObtenerExamenesPorTipo()
  );

  const vista = complementarPacientesVistaConItemsCotizacion(pacientes, items);

  assert.equal(vista[0].perfiles_aplicados?.length, 1);
  assert.equal(vista[0].perfiles_aplicados?.[0]?.emo_perfil_id, PERFIL_MINA_PREOC.id);
  assert.equal(vista[1].perfiles_aplicados?.length, 1);
  assert.equal(vista[1].perfiles_aplicados?.[0]?.emo_perfil_id, PERFIL_OFICINA_PREOC.id);
});
