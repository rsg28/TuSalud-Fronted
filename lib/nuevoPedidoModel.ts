/**
 * Modelo del nuevo pedido. Una sola fuente de verdad por paciente.
 *
 * Cada examen guarda su «etiqueta de origen»:
 *   - `individual`: lo añadió el usuario a mano.
 *   - `perfil`:     vino con un perfil EMO aplicado al paciente.
 *
 * Invariantes:
 *   I1. Un mismo `examen_id` aparece UNA sola vez por paciente.
 *   I2. Si un examen está en un perfil aplicado, NO se permite añadirlo como individual
 *       (la función de añadir lo rechaza con motivo `'ya-en-perfil'`).
 *   I3. Al aplicar un perfil, los exámenes individuales que coinciden cambian su origen
 *       a `perfil` (perfil gana).
 *   I4. Quitar un perfil borra solo los exámenes con origen de ese perfil; lo individual queda.
 *   I5. La cotización agrupa por `perfil_id+emo_tipo+condiciones` + bloque «Adicionales».
 */

import type { CondicionesItemPerfil } from '@/lib/condicionesPerfil';
import { normalizarCondicionesItem, perfilCondKey } from '@/lib/condicionesPerfil';

export type EmoTipo = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

export type OrigenExamen =
  | { tipo: 'individual' }
  | {
      tipo: 'perfil';
      perfil_id: number;
      perfil_nombre: string;
      emo_tipo: EmoTipo;
      /** Firma de condicionales de la variante de perfil (vacío = base). */
      condiciones_firma?: string;
    };

export type ExamenAsignado = {
  examen_id: number;
  nombre: string;
  precio: number;
  origen: OrigenExamen;
};

export type PerfilAplicado = {
  perfil_id: number;
  perfil_nombre: string;
  emo_tipo: EmoTipo;
  condiciones?: CondicionesItemPerfil;
};

export type SexoPaciente = 'HOMBRE' | 'MUJER';

export type Paciente = {
  /** id local. */
  id: string;
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  /** Opcional: ayuda a avisar si un perfil «solo mujeres/hombres» no aplica. */
  sexo?: SexoPaciente | null;
  /** Opcional, ISO `YYYY-MM-DD`. */
  fecha_nacimiento?: string | null;
  perfiles: PerfilAplicado[];
  examenes: ExamenAsignado[];
};

export type NuevoPedidoState = {
  empresa_id: number | null;
  sede_id: number | null;
  pacientes: Paciente[];
};

export const ESTADO_INICIAL: NuevoPedidoState = {
  empresa_id: null,
  sede_id: null,
  pacientes: [],
};

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function clavePerfil(
  perfil_id: number,
  emo_tipo: EmoTipo,
  codigos?: string[] | null
): string {
  return perfilCondKey(perfil_id, emo_tipo, codigos);
}

/** Normaliza nombre de examen para comparar archivo vs catálogo. */
export function normalizarNombreExamen(s: string): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function nuevoIdPaciente(): string {
  return `pac_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/* -------------------------------------------------------------------------- */
/* Acciones                                                                   */
/* -------------------------------------------------------------------------- */

export function agregarPaciente(
  state: NuevoPedidoState,
  datos: {
    id?: string;
    dni: string;
    nombre_completo: string;
    cargo?: string;
    area?: string;
    sexo?: SexoPaciente | null;
    fecha_nacimiento?: string | null;
  }
): NuevoPedidoState {
  const sexo =
    datos.sexo === 'HOMBRE' || datos.sexo === 'MUJER' ? datos.sexo : null;
  const fecha =
    datos.fecha_nacimiento && /^\d{4}-\d{2}-\d{2}$/.test(datos.fecha_nacimiento.trim())
      ? datos.fecha_nacimiento.trim()
      : null;
  const nuevo: Paciente = {
    id: datos.id?.trim() || nuevoIdPaciente(),
    dni: datos.dni.trim(),
    nombre_completo: datos.nombre_completo.trim(),
    cargo: datos.cargo?.trim() || undefined,
    area: datos.area?.trim() || undefined,
    sexo,
    fecha_nacimiento: fecha,
    perfiles: [],
    examenes: [],
  };
  return { ...state, pacientes: [...state.pacientes, nuevo] };
}

/** Actualiza datos del paciente (identidad y demográficos). */
export function actualizarDatosPaciente(
  state: NuevoPedidoState,
  pacienteId: string,
  patch: {
    dni?: string;
    nombre_completo?: string;
    cargo?: string;
    area?: string;
    sexo?: SexoPaciente | null;
    fecha_nacimiento?: string | null;
  }
): NuevoPedidoState {
  return {
    ...state,
    pacientes: state.pacientes.map((p) => {
      if (p.id !== pacienteId) return p;
      const next: Paciente = { ...p };
      if ('dni' in patch && patch.dni != null) {
        next.dni = String(patch.dni).replace(/\D/g, '').slice(0, 8);
      }
      if ('nombre_completo' in patch && patch.nombre_completo != null) {
        next.nombre_completo = String(patch.nombre_completo).trim();
      }
      if ('sexo' in patch) {
        next.sexo =
          patch.sexo === 'HOMBRE' || patch.sexo === 'MUJER' ? patch.sexo : null;
      }
      if ('fecha_nacimiento' in patch) {
        const f = patch.fecha_nacimiento?.trim() || null;
        next.fecha_nacimiento = f && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : null;
      }
      if ('cargo' in patch) next.cargo = patch.cargo?.trim() || undefined;
      if ('area' in patch) next.area = patch.area?.trim() || undefined;
      return next;
    }),
  };
}

export function eliminarPaciente(state: NuevoPedidoState, pacienteId: string): NuevoPedidoState {
  return { ...state, pacientes: state.pacientes.filter((p) => p.id !== pacienteId) };
}

/**
 * Resultado de intentar agregar un examen.
 *   - ok=true: se agregó (o ya estaba)
 *   - ok=false motivo='ya-en-perfil': el examen ya pertenece a un perfil aplicado al paciente.
 */
export type ResultadoAgregar =
  | { ok: true; state: NuevoPedidoState }
  | {
      ok: false;
      motivo: 'ya-en-perfil';
      perfil_nombre: string;
      emo_tipo: EmoTipo;
      examen_nombre: string;
    };

export function intentarAgregarExamenIndividual(
  state: NuevoPedidoState,
  pacienteId: string,
  examen: { examen_id: number; nombre: string; precio: number }
): ResultadoAgregar {
  const pac = state.pacientes.find((p) => p.id === pacienteId);
  if (!pac) return { ok: true, state };
  const existente = pac.examenes.find((e) => e.examen_id === examen.examen_id);
  if (existente?.origen.tipo === 'perfil') {
    return {
      ok: false,
      motivo: 'ya-en-perfil',
      perfil_nombre: existente.origen.perfil_nombre,
      emo_tipo: existente.origen.emo_tipo,
      examen_nombre: existente.nombre,
    };
  }
  if (existente) return { ok: true, state };
  return {
    ok: true,
    state: {
      ...state,
      pacientes: state.pacientes.map((p) =>
        p.id === pacienteId
          ? { ...p, examenes: [...p.examenes, { ...examen, origen: { tipo: 'individual' } }] }
          : p
      ),
    },
  };
}

export function aplicarPerfilAPaciente(
  state: NuevoPedidoState,
  pacienteId: string,
  perfil: PerfilAplicado & {
    examenes: Array<{ examen_id: number; nombre: string; precio: number }>;
  }
): { state: NuevoPedidoState; convertidosDeIndividual: number } {
  const condiciones = normalizarCondicionesItem(perfil.condiciones);
  const firma = condiciones.codigos.join(',');
  const origen: OrigenExamen = {
    tipo: 'perfil',
    perfil_id: perfil.perfil_id,
    perfil_nombre: perfil.perfil_nombre,
    emo_tipo: perfil.emo_tipo,
    condiciones_firma: firma,
  };
  const clave = clavePerfil(perfil.perfil_id, perfil.emo_tipo, condiciones.codigos);
  let convertidos = 0;
  const nextState = {
    ...state,
    pacientes: state.pacientes.map((p) => {
      if (p.id !== pacienteId) return p;
      const examenesIndex = new Map(p.examenes.map((e) => [e.examen_id, e]));
      for (const ex of perfil.examenes) {
        const prev = examenesIndex.get(ex.examen_id);
        if (!prev) {
          examenesIndex.set(ex.examen_id, { ...ex, origen });
          continue;
        }
        if (prev.origen.tipo === 'individual') {
          convertidos += 1;
          examenesIndex.set(ex.examen_id, { ...prev, origen });
        }
        /** Si ya estaba con origen perfil, no se duplica ni se reemplaza. */
      }
      const yaTienePerfil = p.perfiles.some(
        (x) =>
          clavePerfil(x.perfil_id, x.emo_tipo, x.condiciones?.codigos) === clave
      );
      return {
        ...p,
        perfiles: yaTienePerfil
          ? p.perfiles
          : [
              ...p.perfiles,
              {
                perfil_id: perfil.perfil_id,
                perfil_nombre: perfil.perfil_nombre,
                emo_tipo: perfil.emo_tipo,
                condiciones,
              },
            ],
        examenes: Array.from(examenesIndex.values()),
      };
    }),
  };
  return { state: nextState, convertidosDeIndividual: convertidos };
}

export function quitarPerfilDePaciente(
  state: NuevoPedidoState,
  pacienteId: string,
  perfil_id: number,
  emo_tipo: EmoTipo,
  codigos?: string[] | null
): NuevoPedidoState {
  const clave = clavePerfil(perfil_id, emo_tipo, codigos);
  return {
    ...state,
    pacientes: state.pacientes.map((p) => {
      if (p.id !== pacienteId) return p;
      return {
        ...p,
        perfiles: p.perfiles.filter(
          (x) => clavePerfil(x.perfil_id, x.emo_tipo, x.condiciones?.codigos) !== clave
        ),
        examenes: p.examenes.filter((e) => {
          if (e.origen.tipo !== 'perfil') return true;
          const firma =
            e.origen.condiciones_firma ??
            '';
          const cods = firma ? firma.split(',').filter(Boolean) : [];
          return clavePerfil(e.origen.perfil_id, e.origen.emo_tipo, cods) !== clave;
        }),
      };
    }),
  };
}

/** Actualiza condicionales de una variante de perfil en un paciente (por identidad previa). */
export function actualizarCondicionesPerfilPaciente(
  state: NuevoPedidoState,
  pacienteId: string,
  perfil_id: number,
  emo_tipo: EmoTipo,
  codigosPrevios: string[] | null | undefined,
  condiciones: CondicionesItemPerfil
): NuevoPedidoState {
  const keyPrev = clavePerfil(perfil_id, emo_tipo, codigosPrevios);
  const next = normalizarCondicionesItem(condiciones);
  const firmaNext = next.codigos.join(',');
  return {
    ...state,
    pacientes: state.pacientes.map((p) => {
      if (p.id !== pacienteId) return p;
      return {
        ...p,
        perfiles: p.perfiles.map((pr) => {
          if (clavePerfil(pr.perfil_id, pr.emo_tipo, pr.condiciones?.codigos) !== keyPrev) {
            return pr;
          }
          return { ...pr, condiciones: next };
        }),
        examenes: p.examenes.map((ex) => {
          if (ex.origen.tipo !== 'perfil') return ex;
          const firma = ex.origen.condiciones_firma ?? '';
          const cods = firma ? firma.split(',').filter(Boolean) : [];
          if (clavePerfil(ex.origen.perfil_id, ex.origen.emo_tipo, cods) !== keyPrev) {
            return ex;
          }
          return {
            ...ex,
            origen: { ...ex.origen, condiciones_firma: firmaNext },
          };
        }),
      };
    }),
  };
}

export function quitarExamenDePaciente(
  state: NuevoPedidoState,
  pacienteId: string,
  examen_id: number
): NuevoPedidoState {
  return {
    ...state,
    pacientes: state.pacientes.map((p) =>
      p.id === pacienteId ? { ...p, examenes: p.examenes.filter((e) => e.examen_id !== examen_id) } : p
    ),
  };
}

/* -------------------------------------------------------------------------- */
/* Carga desde importación (archivo)                                          */
/* -------------------------------------------------------------------------- */

export type PacienteImportado = {
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  perfil?: PerfilAplicado & {
    examenes: Array<{ examen_id: number; nombre: string; precio: number }>;
  };
  adicionales?: Array<{ examen_id: number; nombre: string; precio: number }>;
};

export type ResumenImportacion = {
  pacientes_creados: number;
  adicionales_ignorados_por_perfil: Array<{
    paciente_nombre: string;
    examen_nombre: string;
    perfil_nombre: string;
    emo_tipo: EmoTipo;
  }>;
  /** Nombres del archivo que no se pudieron enlazar al catálogo de la sede. */
  adicionales_no_resueltos: Array<{
    paciente_nombre: string;
    nombre_archivo: string;
  }>;
};

/**
 * Carga pacientes desde un archivo aplicando las reglas:
 *  - Si un adicional ya está en el perfil del paciente, se ignora y se registra en el resumen.
 *  - Si el archivo no trae el catálogo del perfil, se aplica el perfil sin exámenes (el usuario lo resolverá luego).
 */
export function cargarDesdeImportacion(
  state: NuevoPedidoState,
  pacientes: PacienteImportado[]
): { state: NuevoPedidoState; resumen: ResumenImportacion } {
  let next = state;
  const ignorados: ResumenImportacion['adicionales_ignorados_por_perfil'] = [];
  const noResueltos: ResumenImportacion['adicionales_no_resueltos'] = [];

  for (const p of pacientes) {
    const r = agregarPaciente(next, {
      dni: p.dni,
      nombre_completo: p.nombre_completo,
      cargo: p.cargo,
      area: p.area,
    });
    next = r;
    const pacId = next.pacientes[next.pacientes.length - 1]!.id;

    if (p.perfil) {
      const aplic = aplicarPerfilAPaciente(next, pacId, p.perfil);
      next = aplic.state;
    }

    const pac = next.pacientes.find((x) => x.id === pacId)!;
    const idsPerfil = new Set<number>(
      pac.examenes.filter((e) => e.origen.tipo === 'perfil').map((e) => e.examen_id)
    );
    const nombresPerfil = new Set<string>(
      pac.examenes
        .filter((e) => e.origen.tipo === 'perfil')
        .map((e) => normalizarNombreExamen(e.nombre))
    );

    for (const ad of p.adicionales ?? []) {
      if (ad.examen_id <= 0) {
        noResueltos.push({ paciente_nombre: p.nombre_completo, nombre_archivo: ad.nombre });
        continue;
      }
      const yaEnPerfil =
        idsPerfil.has(ad.examen_id) || nombresPerfil.has(normalizarNombreExamen(ad.nombre));
      if (yaEnPerfil && p.perfil) {
        ignorados.push({
          paciente_nombre: p.nombre_completo,
          examen_nombre: ad.nombre,
          perfil_nombre: p.perfil!.perfil_nombre,
          emo_tipo: p.perfil!.emo_tipo,
        });
        continue;
      }
      const intento = intentarAgregarExamenIndividual(next, pacId, ad);
      if (intento.ok) next = intento.state;
      /** Si fallara por estar en perfil ya aplicado, también lo registramos. */
      else
        ignorados.push({
          paciente_nombre: p.nombre_completo,
          examen_nombre: intento.examen_nombre,
          perfil_nombre: intento.perfil_nombre,
          emo_tipo: intento.emo_tipo,
        });
    }
  }

  return {
    state: next,
    resumen: {
      pacientes_creados: pacientes.length,
      adicionales_ignorados_por_perfil: ignorados,
      adicionales_no_resueltos: noResueltos,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Cotización                                                                 */
/* -------------------------------------------------------------------------- */

export type LineaCotizacion = {
  examen_id: number;
  nombre: string;
  precio_unitario: number;
  cantidad: number;
};

export type GrupoCotizacion = {
  /** null = bloque «Adicionales». */
  perfil_id: number | null;
  perfil_nombre: string;
  emo_tipo: EmoTipo | null;
  lineas: LineaCotizacion[];
  subtotal: number;
};

export type CotizacionPreview = {
  grupos: GrupoCotizacion[];
  total: number;
};

const KEY_ADIC = '__adic__';

export function construirCotizacion(state: NuevoPedidoState): CotizacionPreview {
  type Bucket = {
    perfil_id: number | null;
    perfil_nombre: string;
    emo_tipo: EmoTipo | null;
    examenes: Map<number, { nombre: string; precio: number; cantidad: number }>;
  };

  const grupos = new Map<string, Bucket>();

  for (const pac of state.pacientes) {
    for (const ex of pac.examenes) {
      const key =
        ex.origen.tipo === 'perfil'
          ? (() => {
              const firma = ex.origen.condiciones_firma ?? '';
              const cods = firma ? firma.split(',').filter(Boolean) : [];
              return clavePerfil(ex.origen.perfil_id, ex.origen.emo_tipo, cods);
            })()
          : KEY_ADIC;
      let g = grupos.get(key);
      if (!g) {
        g =
          ex.origen.tipo === 'perfil'
            ? {
                perfil_id: ex.origen.perfil_id,
                perfil_nombre: ex.origen.perfil_nombre,
                emo_tipo: ex.origen.emo_tipo,
                examenes: new Map(),
              }
            : {
                perfil_id: null,
                perfil_nombre: 'Exámenes adicionales',
                emo_tipo: null,
                examenes: new Map(),
              };
        grupos.set(key, g);
      }
      const prev = g.examenes.get(ex.examen_id);
      g.examenes.set(ex.examen_id, {
        nombre: ex.nombre,
        precio: ex.precio,
        cantidad: (prev?.cantidad ?? 0) + 1,
      });
    }
  }

  const out: GrupoCotizacion[] = [];
  for (const [, g] of grupos) {
    const lineas: LineaCotizacion[] = [];
    for (const [examen_id, info] of g.examenes) {
      lineas.push({
        examen_id,
        nombre: info.nombre,
        precio_unitario: info.precio,
        cantidad: info.cantidad,
      });
    }
    lineas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    out.push({
      perfil_id: g.perfil_id,
      perfil_nombre: g.perfil_nombre,
      emo_tipo: g.emo_tipo,
      lineas,
      subtotal: lineas.reduce((acc, l) => acc + l.precio_unitario * l.cantidad, 0),
    });
  }

  /** Perfiles primero (alfabético), bloque «Adicionales» al final. */
  out.sort((a, b) => {
    if (a.perfil_id == null && b.perfil_id != null) return 1;
    if (a.perfil_id != null && b.perfil_id == null) return -1;
    return a.perfil_nombre.localeCompare(b.perfil_nombre, 'es');
  });

  const total = out.reduce((acc, g) => acc + g.subtotal, 0);
  return { grupos: out, total };
}

/* -------------------------------------------------------------------------- */
/* Persistencia                                                               */
/* -------------------------------------------------------------------------- */

export const STORAGE_KEY_NUEVO_PEDIDO = 'tusalud:nuevo-pedido:v1';

export function serializar(state: NuevoPedidoState): string {
  return JSON.stringify(state);
}

export function deserializar(raw: string | null | undefined): NuevoPedidoState {
  if (!raw) return ESTADO_INICIAL;
  try {
    const parsed = JSON.parse(raw) as NuevoPedidoState;
    if (!parsed || !Array.isArray(parsed.pacientes)) return ESTADO_INICIAL;
    return {
      ...ESTADO_INICIAL,
      ...parsed,
      pacientes: parsed.pacientes,
    };
  } catch {
    return ESTADO_INICIAL;
  }
}
