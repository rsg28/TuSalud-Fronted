import { describe, expect, it } from 'vitest';
import {
  agregarPaciente,
  aplicarPerfilAPaciente,
  cargarDesdeImportacion,
  construirCotizacion,
  ESTADO_INICIAL,
  intentarAgregarExamenIndividual,
  quitarPerfilDePaciente,
} from './nuevoPedidoModel';

describe('nuevoPedidoModel — invariantes', () => {
  it('I1: no duplica un examen al añadirlo dos veces como individual', () => {
    let st = agregarPaciente(ESTADO_INICIAL, { dni: '00000001', nombre_completo: 'X' });
    const pid = st.pacientes[0]!.id;
    const r1 = intentarAgregarExamenIndividual(st, pid, { examen_id: 10, nombre: 'A', precio: 5 });
    expect(r1.ok).toBe(true);
    if (r1.ok) st = r1.state;
    const r2 = intentarAgregarExamenIndividual(st, pid, { examen_id: 10, nombre: 'A', precio: 5 });
    expect(r2.ok).toBe(true);
    if (r2.ok) st = r2.state;
    expect(st.pacientes[0]!.examenes).toHaveLength(1);
  });

  it('I2: bloquea al añadir como individual un examen que ya está en un perfil aplicado', () => {
    let st = agregarPaciente(ESTADO_INICIAL, { dni: '00000002', nombre_completo: 'X' });
    const pid = st.pacientes[0]!.id;
    st = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 1,
      perfil_nombre: 'P',
      emo_tipo: 'PREOC',
      examenes: [{ examen_id: 10, nombre: 'A', precio: 5 }],
    }).state;
    const r = intentarAgregarExamenIndividual(st, pid, { examen_id: 10, nombre: 'A', precio: 5 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.motivo).toBe('ya-en-perfil');
      expect(r.perfil_nombre).toBe('P');
    }
  });

  it('I3: aplicar perfil convierte individuales que coinciden y reporta cuántos convirtió', () => {
    let st = agregarPaciente(ESTADO_INICIAL, { dni: '00000003', nombre_completo: 'X' });
    const pid = st.pacientes[0]!.id;
    const r1 = intentarAgregarExamenIndividual(st, pid, { examen_id: 10, nombre: 'A', precio: 5 });
    if (r1.ok) st = r1.state;
    const aplic = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 1,
      perfil_nombre: 'P',
      emo_tipo: 'PREOC',
      examenes: [
        { examen_id: 10, nombre: 'A', precio: 5 },
        { examen_id: 11, nombre: 'B', precio: 5 },
      ],
    });
    expect(aplic.convertidosDeIndividual).toBe(1);
    expect(aplic.state.pacientes[0]!.examenes).toHaveLength(2);
    expect(aplic.state.pacientes[0]!.examenes.every((e) => e.origen.tipo === 'perfil')).toBe(true);
  });

  it('I4: quitar perfil borra solo los exámenes con origen ese perfil', () => {
    let st = agregarPaciente(ESTADO_INICIAL, { dni: '00000004', nombre_completo: 'X' });
    const pid = st.pacientes[0]!.id;
    st = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 1,
      perfil_nombre: 'P',
      emo_tipo: 'PREOC',
      examenes: [
        { examen_id: 10, nombre: 'A', precio: 5 },
        { examen_id: 11, nombre: 'B', precio: 5 },
      ],
    }).state;
    const r = intentarAgregarExamenIndividual(st, pid, { examen_id: 99, nombre: 'X', precio: 8 });
    if (r.ok) st = r.state;
    st = quitarPerfilDePaciente(st, pid, 1, 'PREOC');
    expect(st.pacientes[0]!.perfiles).toEqual([]);
    expect(st.pacientes[0]!.examenes.map((e) => e.examen_id).sort((a, b) => a - b)).toEqual([99]);
  });

  it('condicionales: Perfil A y Perfil A+EDAD_GE_45 coexisten como variantes distintas', () => {
    let st = agregarPaciente(ESTADO_INICIAL, { dni: '00000009', nombre_completo: 'X' });
    const pid = st.pacientes[0]!.id;
    st = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 1,
      perfil_nombre: 'A',
      emo_tipo: 'PREOC',
      examenes: [{ examen_id: 10, nombre: 'Ex1', precio: 5 }],
    }).state;
    st = aplicarPerfilAPaciente(st, pid, {
      perfil_id: 1,
      perfil_nombre: 'A',
      emo_tipo: 'PREOC',
      condiciones: { codigos: ['EDAD_GE_45'], nota: null },
      examenes: [{ examen_id: 11, nombre: 'Ex2', precio: 8 }],
    }).state;
    expect(st.pacientes[0]!.perfiles).toHaveLength(2);
    st = quitarPerfilDePaciente(st, pid, 1, 'PREOC', []);
    expect(st.pacientes[0]!.perfiles).toHaveLength(1);
    expect(st.pacientes[0]!.perfiles[0]!.condiciones?.codigos).toEqual(['EDAD_GE_45']);
  });

  it('I5: cotización agrupa por perfil + bloque adicionales con cantidades sumadas', () => {
    let st = ESTADO_INICIAL;
    for (let i = 0; i < 2; i++) {
      st = agregarPaciente(st, { dni: `0000000${i}`, nombre_completo: `P${i}` });
      const pid = st.pacientes[i]!.id;
      st = aplicarPerfilAPaciente(st, pid, {
        perfil_id: 1,
        perfil_nombre: 'P',
        emo_tipo: 'PREOC',
        examenes: [{ examen_id: 10, nombre: 'A', precio: 5 }],
      }).state;
    }
    const r = intentarAgregarExamenIndividual(st, st.pacientes[0]!.id, {
      examen_id: 99,
      nombre: 'Extra',
      precio: 12,
    });
    if (r.ok) st = r.state;
    const cot = construirCotizacion(st);
    expect(cot.grupos).toHaveLength(2);
    expect(cot.grupos[0]!.perfil_id).toBe(1);
    expect(cot.grupos[0]!.lineas[0]!.cantidad).toBe(2);
    expect(cot.grupos[1]!.perfil_id).toBeNull();
    expect(cot.total).toBe(22);
  });

  it('cargarDesdeImportacion: adicional que también está en el perfil se ignora y aparece en el resumen', () => {
    const { state, resumen } = cargarDesdeImportacion(ESTADO_INICIAL, [
      {
        dni: '11111111',
        nombre_completo: 'Paciente Uno',
        perfil: {
          perfil_id: 5,
          perfil_nombre: 'P5',
          emo_tipo: 'PREOC',
          examenes: [{ examen_id: 10, nombre: 'Hemograma', precio: 5 }],
        },
        adicionales: [
          { examen_id: 10, nombre: 'Hemograma', precio: 5 },
          { examen_id: 99, nombre: 'Extra', precio: 8 },
        ],
      },
    ]);

    expect(state.pacientes).toHaveLength(1);
    const p = state.pacientes[0]!;
    expect(p.examenes).toHaveLength(2);
    expect(p.examenes.find((e) => e.examen_id === 10)!.origen.tipo).toBe('perfil');
    expect(p.examenes.find((e) => e.examen_id === 99)!.origen.tipo).toBe('individual');
    expect(resumen.adicionales_ignorados_por_perfil).toHaveLength(1);
    expect(resumen.adicionales_ignorados_por_perfil[0]!.examen_nombre).toBe('Hemograma');
    expect(resumen.adicionales_no_resueltos).toEqual([]);
  });
});
