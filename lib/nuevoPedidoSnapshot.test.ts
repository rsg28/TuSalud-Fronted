import { describe, expect, it } from 'vitest';

import type { NuevoPedidoState } from './nuevoPedidoModel';
import {
  agregarPaciente,
  aplicarPerfilAPaciente,
  ESTADO_INICIAL,
  intentarAgregarExamenIndividual,
} from './nuevoPedidoModel';
import {
  aplicarPreciosPorExamenIdEnSnapshot,
  aplicarPreciosVigentesEnSnapshot,
  buildSnapshotComplementariaDesdeSolicitudLocal,
  buildSnapshotComplementariaNegativaDesdeAjustes,
  combinarSnapshotsEnOrden,
  contarExamenesRetiradosDesdeSnapshots,
  derivarPacientesExamenesSolicitudDesdeSnapshot,
  fusionarSnapshotDeltaEnBase,
  buildCrearPedidoDesdeWizard,
  construirSnapshotDesdePedido,
  derivarPacientesVistaDesdeSnapshot,
  derivarPreviewItemsDesdeSnapshot,
  deserializarSnapshot,
  listaPreciosSnapshotDebug,
  listaPreciosSnapshotSoloNoCero,
  resumenEstructuraSnapshotParaDebug,
  pacienteModelToSnapshot,
  sincronizarPreciosClienteEnSnapshot,
  reconstruirSnapshotDesdePedidoPacientes,
  asignarPerfilEnSnapshot,
  aplicarPreciosClienteAlSnapshot,
  itemsExtraConPreciosCliente,
  restaurarPreciosSuperficialesEnSnapshot,
  serializarSnapshot,
  snapshotTieneExamenes,
} from './nuevoPedidoSnapshot';

describe('nuevoPedidoSnapshot', () => {
  function estadoConPacienteYAdicional() {
    let st = agregarPaciente(ESTADO_INICIAL, { dni: '1', nombre_completo: 'Ana' });
    const pid = st.pacientes[0]!.id;
    st = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 452,
      perfil_nombre: 'Administrativo',
      emo_tipo: 'PREOC',
      examenes: [
        { examen_id: 1, nombre: 'Triaje', precio: 0 },
        { examen_id: 8, nombre: 'Glucosa', precio: 0 },
      ],
    }).state;
    const r = intentarAgregarExamenIndividual(st, pid, {
      examen_id: 20,
      nombre: 'Hemograma',
      precio: 0,
    });
    if (r.ok) st = r.state;
    return st;
  }

  it('snapshot v2 solo guarda pacientes con perfiles y adicionales', () => {
    const st = estadoConPacienteYAdicional();
    const snap = construirSnapshotDesdePedido(st);
    expect(snap.version).toBe(2);
    expect(snap.pacientes).toHaveLength(1);
    expect(snap.pacientes[0]?.perfiles[0]?.examenes).toHaveLength(2);
    expect(snap.pacientes[0]?.adicionales).toEqual([
      { examen_id: 20, nombre: 'Hemograma', precio: 0 },
    ]);
    expect(snap.pacientes[0]?.perfiles[0]?.examenes[0]?.precio).toBe(0);
    expect(snap.pacientes[0]?.adicionales[0]?.precio).toBe(0);
    expect('preview_items' in snap).toBe(false);
  });

  it('resumenEstructuraSnapshotParaDebug expone paciente → perfiles → exámenes + adicionales', () => {
    const snap = aplicarPreciosPorExamenIdEnSnapshot(construirSnapshotDesdePedido(estadoConPacienteYAdicional()), {
      8: 5,
      20: 10,
    });
    const resumen = resumenEstructuraSnapshotParaDebug(snap);
    expect(resumen).toHaveLength(1);
    expect(resumen[0]?.dni).toBe('1');
    expect(resumen[0]?.perfiles[0]?.perfil).toBe('Administrativo');
    expect(resumen[0]?.perfiles[0]?.examenes).toContain('Glucosa:5');
    expect(resumen[0]?.perfiles[0]?.examenes).toContain('Triaje');
    expect(resumen[0]?.adicionales).toEqual(['Hemograma:10']);
  });

  it('derivarPreviewItems usa precios del snapshot al agrupar', () => {
    let st = ESTADO_INICIAL;
    st = agregarPaciente(st, { dni: '1', nombre_completo: 'Ana' });
    const pid = st.pacientes[0]!.id;
    st = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 1,
      perfil_nombre: 'Admin',
      emo_tipo: 'PREOC',
      examenes: [{ examen_id: 10, nombre: 'Triaje', precio: 15 }],
    }).state;
    const snap = construirSnapshotDesdePedido(st);
    const conPrecio = aplicarPreciosPorExamenIdEnSnapshot(snap, { 10: 25 });
    const items = derivarPreviewItemsDesdeSnapshot(conPrecio);
    expect(items.find((i) => i.examen_id === 10)?.precio_final).toBe(25);
  });

  it('aplicarPreciosPorExamenIdEnSnapshot actualiza perfil y adicionales por paciente', () => {
    const snap = construirSnapshotDesdePedido(estadoConPacienteYAdicional());
    const actualizado = aplicarPreciosPorExamenIdEnSnapshot(snap, { 1: 12, 20: 30 });
    expect(actualizado.pacientes[0]?.perfiles[0]?.examenes.find((e) => e.examen_id === 1)?.precio).toBe(
      12
    );
    expect(actualizado.pacientes[0]?.adicionales[0]?.precio).toBe(30);
  });

  it('derivarPreviewItems agrupa perfiles y adicionales; conserva precios del perfil escrito', () => {
    let st = ESTADO_INICIAL;
    for (let i = 0; i < 2; i++) {
      st = agregarPaciente(st, { dni: `0000000${i}`, nombre_completo: `P${i}` });
      const pid = st.pacientes[i]!.id;
      st = aplicarPerfilAPaciente(st, pid, {
        perfil_id: 1,
        perfil_nombre: 'Admin',
        emo_tipo: 'PREOC',
        examenes: [{ examen_id: 10, nombre: 'Triaje', precio: 5 }],
      }).state;
    }
    const r = intentarAgregarExamenIndividual(st, st.pacientes[0]!.id, {
      examen_id: 99,
      nombre: 'Hemograma',
      precio: 12,
    });
    if (r.ok) st = r.state;

    const items = derivarPreviewItemsDesdeSnapshot(construirSnapshotDesdePedido(st));
    expect(items).toHaveLength(2);
    const perfil = items.find((it) => it.examen_id === 10);
    const adicional = items.find((it) => it.examen_id === 99);
    expect(perfil?.cantidad).toBe(2);
    expect(perfil?.perfil_origen_nombre).toBe('Admin');
    expect(perfil?.precio_base).toBe(5);
    expect(perfil?.precio_final).toBe(5);
    expect(adicional?.cantidad).toBe(1);
    expect(adicional?.precio_final).toBe(12);
    expect(adicional?.perfil_origen_id).toBeUndefined();
  });

  it('derivarPacientesVista marca adicionales y perfiles por paciente', () => {
    const snap = construirSnapshotDesdePedido(estadoConPacienteYAdicional());
    const vista = derivarPacientesVistaDesdeSnapshot(snap)[0]!;
    expect(vista.perfiles_aplicados).toHaveLength(1);
    expect(vista.examenes_adicionales_ids).toEqual([20]);
    expect(vista.examenes?.find((e) => e.examen_id === 20)?.es_adicional).toBe(true);
    expect(vista.examenes?.find((e) => e.examen_id === 1)?.es_adicional).toBe(false);
    expect(vista.examenes_por_perfil?.['452:PREOC']).toEqual([1, 8]);
  });

  it('pacienteModelToSnapshot separa perfil y adicional', () => {
    const st = estadoConPacienteYAdicional();
    const pac = st.pacientes[0]!;
    const row = pacienteModelToSnapshot(pac);
    expect(row.perfiles[0]?.examenes.map((e) => e.examen_id)).toEqual([1, 8]);
    expect(row.adicionales.map((e) => e.examen_id)).toEqual([20]);
    expect(row.perfiles[0]?.perfil_nombre).toBe('Administrativo');
    expect(row.perfiles[0]?.examenes.every((e) => typeof e.nombre === 'string' && e.nombre.length > 0)).toBe(
      true
    );
  });

  it('buildCrearPedidoDesdeWizard arma payload con pacientes snapshot', () => {
    let st: NuevoPedidoState = { ...ESTADO_INICIAL, empresa_id: 10, sede_id: 2 };
    st = agregarPaciente(st, { dni: '99', nombre_completo: 'Luis' });
    const pid = st.pacientes[0]!.id;
    st = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 1,
      perfil_nombre: 'Admin',
      emo_tipo: 'PREOC',
      examenes: [{ examen_id: 5, nombre: 'Triaje', precio: 12 }],
    }).state;

    const body = buildCrearPedidoDesdeWizard(st);
    expect(body?.empresa_id).toBe(10);
    expect(body?.pacientes).toHaveLength(1);
    expect(body?.pacientes[0]?.perfiles[0]?.perfil_nombre).toBe('Admin');
    expect(body?.pacientes[0]?.perfiles[0]?.examenes[0]?.nombre).toBe('Triaje');
    expect(body?.pacientes[0]?.perfiles[0]?.examenes[0]?.precio).toBe(12);
    expect(body?.pacientes[0]?.dni).toBe('99');
    expect(body?.examenes).toBeUndefined();
  });

  it('snapshotTieneExamenes detecta pacientes con exámenes', () => {
    const vacio = construirSnapshotDesdePedido(ESTADO_INICIAL);
    expect(snapshotTieneExamenes(vacio)).toBe(false);
    const con = construirSnapshotDesdePedido(estadoConPacienteYAdicional());
    expect(snapshotTieneExamenes(con)).toBe(true);
  });

  it('serializa y deserializa snapshot v2', () => {
    const snap = construirSnapshotDesdePedido(ESTADO_INICIAL);
    const round = deserializarSnapshot(serializarSnapshot(snap));
    expect(round?.version).toBe(2);
    expect(round?.pacientes).toEqual([]);
  });

  it('migra snapshot v1 con pacientes_detalle', () => {
    const v1 = {
      version: 1 as const,
      generado_en: '2025-01-01',
      sede_id: 1,
      empresa_id: 2,
      pacientes_detalle: [
        {
          dni: '1',
          nombre_completo: 'Ana',
          perfiles: [{ perfil_id: 1, perfil_nombre: 'Admin', emo_tipo: 'PREOC' as const }],
          examenes: [
            {
              examen_id: 5,
              nombre: 'Triaje',
              origen: 'perfil' as const,
              perfil_id: 1,
              perfil_nombre: 'Admin',
              emo_tipo: 'PREOC' as const,
            },
            { examen_id: 9, nombre: 'Extra', origen: 'individual' as const },
          ],
        },
      ],
    };
    const migrated = deserializarSnapshot(JSON.stringify(v1));
    expect(migrated?.version).toBe(2);
    expect(migrated?.pacientes[0]?.adicionales).toEqual([
      { examen_id: 9, nombre: 'Extra', precio: 0 },
    ]);
    expect(migrated?.pacientes[0]?.perfiles[0]?.examenes).toEqual([
      { examen_id: 5, nombre: 'Triaje', precio: 0 },
    ]);
  });

  it('asignarPerfilEnSnapshot mueve exámenes de adicionales al perfil', () => {
    const base = reconstruirSnapshotDesdePedidoPacientes(
      { empresa_id: 1, sede_id: 1 },
      [
        {
          dni: '72880344',
          nombre_completo: 'Raul',
          examenes_snapshot_json: {
            origen: 'nuevo_pedido_wizard',
            perfiles: [],
            adicionales: [
              { examen_id: 10, nombre: 'Hemograma', precio: 20 },
              { examen_id: 11, nombre: 'Extra', precio: 5 },
            ],
          },
        },
      ]
    );
    expect(base).toBeTruthy();
    const out = asignarPerfilEnSnapshot(base!, {
      perfil_id: 99,
      perfil_nombre: 'seguridad',
      emo_tipo: 'VISITA',
      examenes: [{ examen_id: 10, nombre: 'Hemograma', precio: 20 }],
    });
    expect(out.pacientes[0]!.perfiles).toHaveLength(1);
    expect(out.pacientes[0]!.perfiles[0]!.examenes.map((e) => e.examen_id)).toEqual([10]);
    expect(out.pacientes[0]!.adicionales.map((e) => e.examen_id)).toEqual([11]);
    const preview = derivarPreviewItemsDesdeSnapshot(out);
    expect(preview.some((i) => i.perfil_origen_id === 99 && i.examen_id === 10)).toBe(true);
    expect(preview.some((i) => !i.perfil_origen_id && i.examen_id === 11)).toBe(true);
  });

  it('reconstruirSnapshotDesdePedidoPacientes arma snapshot v2 desde examenes_snapshot_json wizard', () => {
    const wizardJson = {
      origen: 'nuevo_pedido_wizard',
      perfiles: [
        {
          perfil_id: 452,
          perfil_nombre: 'Administrativo',
          emo_tipo: 'PREOC',
          examenes: [{ examen_id: 1, nombre: 'Triaje', precio: 8 }],
        },
      ],
      adicionales: [{ examen_id: 20, nombre: 'Hemograma', precio: 0 }],
    };
    const snap = reconstruirSnapshotDesdePedidoPacientes(
      { empresa_id: 10, sede_id: 2 },
      [
        {
          dni: '123',
          nombre_completo: 'Ana',
          examenes_snapshot_json: wizardJson,
        },
      ]
    );
    expect(snap?.empresa_id).toBe(10);
    expect(snap?.pacientes[0]?.perfiles[0]?.examenes[0]?.precio).toBe(8);
    expect(snap?.pacientes[0]?.adicionales[0]?.examen_id).toBe(20);
    const items = derivarPreviewItemsDesdeSnapshot(snap!);
    expect(items.some((i) => i.perfil_origen_id === 452)).toBe(true);
    expect(items.some((i) => !i.perfil_origen_id && i.examen_id === 20)).toBe(true);
    expect(listaPreciosSnapshotDebug(snap!)).toEqual(['Triaje:8', 'Hemograma:0']);
    expect(listaPreciosSnapshotSoloNoCero(snap!)).toEqual(['Triaje:8']);
  });

  it('pacienteModelToSnapshot conserva nombre y precio escritos en el modelo', () => {
    const st = estadoConPacienteYAdicional();
    const pac = st.pacientes[0]!;
    const snapPac = pacienteModelToSnapshot(pac);
    expect(snapPac.perfiles[0]?.perfil_nombre).toBe('Administrativo');
    for (const pr of snapPac.perfiles) {
      for (const ex of pr.examenes) {
        expect(ex.nombre.length).toBeGreaterThan(0);
        expect(ex.precio).toBe(0); // este fixture arranca en 0
      }
    }
    for (const ex of snapPac.adicionales) {
      expect(ex.nombre.length).toBeGreaterThan(0);
      expect(ex.precio).toBe(0);
    }
  });

  it('sincronizarPreciosClienteEnSnapshot aplica solo precios del cliente', () => {
    const wizardJson = {
      origen: 'nuevo_pedido_wizard',
      perfiles: [
        {
          perfil_id: 452,
          perfil_nombre: 'Administrativo',
          emo_tipo: 'PREOC',
          examenes: [
            { examen_id: 1, nombre: 'Triaje', precio: 99 },
            { examen_id: 8, nombre: 'Glucosa', precio: 88 },
          ],
        },
      ],
      adicionales: [{ examen_id: 20, nombre: 'Hemograma', precio: 77 }],
    };
    const base = reconstruirSnapshotDesdePedidoPacientes(
      { empresa_id: 10, sede_id: 2 },
      [{ dni: '123', nombre_completo: 'Ana', examenes_snapshot_json: wizardJson }]
    )!;
    const sync = sincronizarPreciosClienteEnSnapshot(base, [
      { examen_id: 1, precio_final: 12 },
      { examen_id: 8, precio_final: 0 },
      { examen_id: 20, precio_final: 0 },
    ]);
    expect(listaPreciosSnapshotSoloNoCero(sync)).toEqual(['Triaje:12']);
    expect(listaPreciosSnapshotDebug(sync)).toEqual(['Triaje:12', 'Glucosa:0', 'Hemograma:0']);
  });

  it('aplicarPreciosClienteAlSnapshot usa preciosEditados sobre itemsExtra', () => {
    const base = reconstruirSnapshotDesdePedidoPacientes(
      { empresa_id: 10, sede_id: 2 },
      [
        {
          dni: '1',
          nombre_completo: 'Ana',
          examenes_snapshot_json: {
            origen: 'nuevo_pedido_wizard',
            perfiles: [
              {
                perfil_id: 1,
                perfil_nombre: 'Admin',
                emo_tipo: 'PREOC',
                examenes: [{ examen_id: 10, nombre: 'Triaje', precio: 0 }],
              },
            ],
            adicionales: [{ examen_id: 20, nombre: 'Oftalmo', precio: 0 }],
          },
        },
      ]
    )!;
    const items = [
      { examen_id: 10, precio_final: 0 },
      { examen_id: 20, precio_final: 0 },
    ];
    expect(itemsExtraConPreciosCliente(items, { 10: 200, 20: 7 })).toEqual([
      { examen_id: 10, precio_final: 200 },
      { examen_id: 20, precio_final: 7 },
    ]);
    const sync = aplicarPreciosClienteAlSnapshot(base, items, { 10: 200, 20: 7 });
    expect(listaPreciosSnapshotSoloNoCero(sync)).toEqual(['Triaje:200', 'Oftalmo:7']);
  });

  it('restaurarPreciosSuperficialesEnSnapshot conserva precios al refrescar estructura', () => {
    const conPrecios = reconstruirSnapshotDesdePedidoPacientes(
      { empresa_id: 10, sede_id: 2 },
      [
        {
          dni: '1',
          nombre_completo: 'Ana',
          examenes_snapshot_json: {
            origen: 'nuevo_pedido_wizard',
            perfiles: [
              {
                perfil_id: 1,
                perfil_nombre: 'Admin',
                emo_tipo: 'PREOC',
                examenes: [{ examen_id: 10, nombre: 'Triaje', precio: 200 }],
              },
            ],
            adicionales: [{ examen_id: 20, nombre: 'Oftalmo', precio: 7 }],
          },
        },
      ]
    )!;
    const estructuraCero = reconstruirSnapshotDesdePedidoPacientes(
      { empresa_id: 10, sede_id: 2 },
      [
        {
          dni: '1',
          nombre_completo: 'Ana',
          examenes_snapshot_json: {
            origen: 'nuevo_pedido_wizard',
            perfiles: [
              {
                perfil_id: 1,
                perfil_nombre: 'Admin',
                emo_tipo: 'PREOC',
                examenes: [{ examen_id: 10, nombre: 'Triaje', precio: 0 }],
              },
            ],
            adicionales: [{ examen_id: 20, nombre: 'Oftalmo', precio: 0 }],
          },
        },
      ]
    )!;
    const restaurado = restaurarPreciosSuperficialesEnSnapshot(estructuraCero!, conPrecios);
    expect(listaPreciosSnapshotSoloNoCero(restaurado)).toEqual(['Triaje:200', 'Oftalmo:7']);
  });

  it('aplicarPreciosVigentesEnSnapshot propaga precios del resolver a todo el snapshot', () => {
    const snap = construirSnapshotDesdePedido(estadoConPacienteYAdicional());
    const precios = { 1: 11, 8: 22, 20: 33 };
    const out = aplicarPreciosVigentesEnSnapshot(snap, (id) => precios[id as keyof typeof precios] ?? 0);
    expect(listaPreciosSnapshotSoloNoCero(out)).toEqual(['Triaje:11', 'Glucosa:22', 'Hemograma:33']);
  });

  it('buildSnapshotComplementariaDesdeSolicitudLocal agrupa perfiles y adicionales por paciente', () => {
    const snap = buildSnapshotComplementariaDesdeSolicitudLocal({
      pedido_id: 9,
      empresa_id: 1,
      sede_id: 2,
      pacientes: [
        { type: 'existing', id: 1, dni: '111', nombre_completo: 'Ana' },
        { type: 'existing', id: 2, dni: '222', nombre_completo: 'Luis' },
      ],
      examenesParaTodos: [
        {
          examen_id: 10,
          nombre: 'Triaje',
          cantidad: 1,
          perfil_origen_id: 5,
          perfil_origen_nombre: 'Admin',
          perfil_origen_tipo_emo: 'PREOC',
        },
      ],
      examenesPorPaciente: {
        0: [{ examen_id: 20, nombre: 'Oftalmo', cantidad: 1 }],
      },
    });
    expect(snap?.pacientes).toHaveLength(2);
    const ana = snap!.pacientes.find((p) => p.dni === '111')!;
    const luis = snap!.pacientes.find((p) => p.dni === '222')!;
    expect(ana.perfiles[0]?.examenes.map((e) => e.examen_id)).toEqual([10]);
    expect(ana.adicionales.map((e) => e.examen_id)).toEqual([20]);
    expect(luis.adicionales).toHaveLength(0);
    expect(derivarPreviewItemsDesdeSnapshot(snap!).map((i) => i.nombre)).toContain('Oftalmo');
  });

  it('buildSnapshotComplementariaNegativaDesdeAjustes marca retirado y precios negativos', () => {
    const snap = buildSnapshotComplementariaNegativaDesdeAjustes({
      pedido_id: 3,
      empresa_id: 1,
      sede_id: 2,
      items: [
        {
          paciente_id: 10,
          paciente_dni: '12345678',
          paciente_nombre: 'Ana',
          examen_id: 42,
          examen_nombre: 'Hemograma',
          precio_unitario: 25,
          estado: 'AUSENTE',
        },
        {
          paciente_id: 11,
          paciente_dni: '87654321',
          paciente_nombre: 'Luis',
          examen_id: 7,
          examen_nombre: 'Glucosa',
          precio_unitario: null,
          estado: 'NO_REALIZADO',
        },
      ],
    });
    expect(snap?.pacientes).toHaveLength(2);
    const hemograma = snap!.pacientes[0]!.adicionales[0]!;
    expect(hemograma.retirado).toBe(true);
    expect(hemograma.precio).toBe(-25);
    const glucosa = snap!.pacientes[1]!.adicionales[0]!;
    expect(glucosa.retirado).toBe(true);
    expect(glucosa.precio).toBe(0);
    const preview = derivarPreviewItemsDesdeSnapshot(snap!);
    expect(preview.find((i) => i.examen_id === 42)?.retirado_de_cotizacion).toBe(true);
    expect(preview.find((i) => i.examen_id === 7)?.retirado_de_cotizacion).toBe(true);
    expect(preview.find((i) => i.examen_id === 7)?.precio_final).toBe(0);
  });

  it('contarExamenesRetiradosDesdeSnapshots agrupa por examen_id', () => {
    const snap = buildSnapshotComplementariaNegativaDesdeAjustes({
      pedido_id: 1,
      empresa_id: null,
      sede_id: null,
      items: [
        {
          paciente_id: 1,
          paciente_dni: '1',
          paciente_nombre: 'A',
          examen_id: 5,
          examen_nombre: 'X',
          precio_unitario: 10,
          estado: 'AUSENTE',
        },
        {
          paciente_id: 2,
          paciente_dni: '2',
          paciente_nombre: 'B',
          examen_id: 5,
          examen_nombre: 'X',
          precio_unitario: 10,
          estado: 'AUSENTE',
        },
      ],
    });
    const map = contarExamenesRetiradosDesdeSnapshots([snap!]);
    expect(map.get(5)?.cantidad).toBe(2);
  });

  it('fusionarSnapshotDeltaEnBase agrega exámenes complementarios sin duplicar estructura', () => {
    const base = construirSnapshotDesdePedido(estadoConPacienteYAdicional());
    const comp = buildSnapshotComplementariaDesdeSolicitudLocal({
      pedido_id: 1,
      empresa_id: null,
      sede_id: null,
      pacientes: [{ type: 'existing', id: 1, dni: '1', nombre_completo: 'Ana' }],
      examenesParaTodos: [],
      examenesPorPaciente: {
        0: [
          {
            examen_id: 99,
            nombre: 'Audiometría',
            cantidad: 1,
          },
        ],
      },
    });
    const merged = fusionarSnapshotDeltaEnBase(base, comp!);
    const ana = merged.pacientes.find((p) => p.dni === '1')!;
    const ids = [
      ...ana.perfiles.flatMap((pr) => pr.examenes.map((e) => e.examen_id)),
      ...ana.adicionales.map((e) => e.examen_id),
    ];
    expect(ids).toContain(20);
    expect(ids).toContain(99);
  });

  it('combinarSnapshotsEnOrden retira exámenes con snapshot negativo', () => {
    const base = construirSnapshotDesdePedido(estadoConPacienteYAdicional());
    const neg = buildSnapshotComplementariaNegativaDesdeAjustes({
      pedido_id: 1,
      empresa_id: null,
      sede_id: null,
      items: [
        {
          paciente_id: 1,
          paciente_dni: '1',
          paciente_nombre: 'Ana',
          examen_id: 20,
          examen_nombre: 'Hemograma',
          precio_unitario: 10,
          estado: 'AUSENTE',
        },
      ],
    });
    const merged = combinarSnapshotsEnOrden([base, neg!], {
      pedido_id: 1,
      empresa_id: null,
      sede_id: null,
    })!;
    const vista = derivarPacientesExamenesSolicitudDesdeSnapshot(merged, [
      { id: 10, dni: '1', nombre_completo: 'Ana' },
    ]);
    expect(vista[0]?.examenes.some((e) => e.examen_id === 20)).toBe(false);
    expect(vista[0]?.examenes.some((e) => e.examen_id === 8)).toBe(true);
  });
});
