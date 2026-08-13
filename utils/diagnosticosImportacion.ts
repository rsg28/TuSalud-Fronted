import type { EmoTipo } from '@/hooks/useEmoPerfiles';
import {
  coincidenNombreExamenImport,
  normalizarParaComparacion,
  type ResultadoParseoEmpleados,
} from '@/utils/parseEmpleadosFile';
import {
  perfilNombreResuelveEnCatalogo,
  perfilResueltoDesdeCatalogo,
  type PerfilNombreRow,
} from '@/utils/emoPerfilMatchLocal';
import { cargoPareceContenerNombrePropio } from '@/utils/nombresPropiosComunesEs';
import type { ExamenNoEncontradoImport } from '@/utils/examenesNoEncontradosImport';

export type SeveridadDiagnostico = 'error' | 'advertencia' | 'info';

export type CategoriaDiagnostico =
  | 'import_parser'
  | 'emo_multiples_tipos'
  | 'perfil_bd'
  | 'perfil_no_en_catalogo'
  | 'perfil_sin_examenes'
  /** Sin valor en columna perfil ni en columna de exámenes; el paciente se importa sin exámenes. */
  | 'sin_perfil_ni_examenes_columna'
  | 'dni_faltante'
  | 'dni_duplicado_import'
  | 'reniec_dni_no_coincide'
  | 'perfil_sin_emo_tipo'
  | 'examen_adicional_no_encontrado'
  /** El archivo trae el examen como adicional pero ya está en el perfil EMO asignado (no se duplica). */
  | 'examen_adicional_incluido_en_perfil'
  | 'cargo_parece_nombre'
  | 'otro';

export interface DiagnosticoImportacion {
  id: string;
  severidad: SeveridadDiagnostico;
  categoria: CategoriaDiagnostico;
  titulo: string;
  detalle: string;
  nombrePaciente?: string;
  dni?: string;
  /** Mismo tipo de aviso/error en varias filas: permite un solo bloque y matching por paciente. */
  afectados?: Array<{ dni?: string; nombrePaciente?: string }>;
}

/** Agrupación temática en la pantalla «Importación y validación». */
export type GrupoDiagnosticoImportacion = 'todos' | 'dni_reniec' | 'perfil_emo' | 'examenes_archivo' | 'otro';

const GRUPO_DIAGNOSTICO_ORDER: Array<Exclude<GrupoDiagnosticoImportacion, 'todos'>> = [
  'dni_reniec',
  'perfil_emo',
  'examenes_archivo',
  'otro',
];

export function grupoDeCategoriaDiagnostico(
  c: CategoriaDiagnostico
): Exclude<GrupoDiagnosticoImportacion, 'todos'> {
  switch (c) {
    case 'dni_faltante':
    case 'dni_duplicado_import':
    case 'reniec_dni_no_coincide':
      return 'dni_reniec';
    case 'emo_multiples_tipos':
    case 'perfil_bd':
    case 'perfil_no_en_catalogo':
    case 'perfil_sin_examenes':
    case 'perfil_sin_emo_tipo':
    case 'sin_perfil_ni_examenes_columna':
    case 'examen_adicional_incluido_en_perfil':
      return 'perfil_emo';
    case 'import_parser':
    case 'examen_adicional_no_encontrado':
    case 'cargo_parece_nombre':
      return 'examenes_archivo';
    default:
      return 'otro';
  }
}

export function etiquetaGrupoDiagnosticoImportacion(
  g: Exclude<GrupoDiagnosticoImportacion, 'todos'>
): string {
  const m: Record<Exclude<GrupoDiagnosticoImportacion, 'todos'>, string> = {
    dni_reniec: 'DNI y RENIEC',
    perfil_emo: 'Perfil EMO',
    examenes_archivo: 'Exámenes y columnas',
    otro: 'Otros',
  };
  return m[g];
}

/** Etiqueta corta de la categoría técnica (para chips y tarjetas). */
export function etiquetaCategoriaDiagnostico(c: CategoriaDiagnostico): string {
  const m: Record<CategoriaDiagnostico, string> = {
    import_parser: 'Aviso del archivo',
    emo_multiples_tipos: 'Varios tipos EMO',
    perfil_bd: 'Nombre de perfil (BD)',
    perfil_no_en_catalogo: 'Perfil no en catálogo',
    perfil_sin_examenes: 'Perfil sin exámenes',
    sin_perfil_ni_examenes_columna: 'Sin perfil ni exámenes',
    dni_faltante: 'DNI faltante',
    dni_duplicado_import: 'DNI duplicado',
    reniec_dni_no_coincide: 'RENIEC',
    perfil_sin_emo_tipo: 'Tipo EMO faltante',
    examen_adicional_no_encontrado: 'Examen adicional',
    examen_adicional_incluido_en_perfil: 'Adicional en perfil',
    cargo_parece_nombre: 'Cargo / columnas',
    otro: 'Otro',
  };
  return m[c];
}

export function gruposDiagnosticoOrdenados(): Array<Exclude<GrupoDiagnosticoImportacion, 'todos'>> {
  return [...GRUPO_DIAGNOSTICO_ORDER];
}

let idSeq = 0;
function nextId() {
  idSeq += 1;
  return `diag-${Date.now()}-${idSeq}`;
}

export function crearDiagnostico(
  partial: Omit<DiagnosticoImportacion, 'id'>
): DiagnosticoImportacion {
  return { ...partial, id: nextId() };
}

type ItemAfectadoNombreDni = { nombrePaciente: string; dni?: string };

function listaAfectadosEnDetalle(items: ItemAfectadoNombreDni[], maxBullets = 35): string {
  const n = items.length;
  const slice = items.slice(0, maxBullets);
  const lines = slice.map((a) => {
    const dn = a.dni != null && String(a.dni).trim() ? ` · DNI ${String(a.dni).trim()}` : '';
    return `• «${a.nombrePaciente}»${dn}`;
  });
  const more = n > maxBullets ? `\n… y ${n - maxBullets} filas más.` : '';
  return `${lines.join('\n')}${more}`;
}

function afectadosDiagFrom(items: ItemAfectadoNombreDni[]) {
  return items.map((a) => ({
    nombrePaciente: a.nombrePaciente,
    dni: a.dni != null && String(a.dni).trim() ? String(a.dni).trim() : undefined,
  }));
}

/** Incidencias generadas a partir del resultado del parser (importación). */
export type OpcionesDiagnosticosParseo = {
  /** En la subida del archivo no bloqueamos por DNI; se revisa después en el pedido. */
  omitirRevisionDni?: boolean;
};

export function diagnosticosDesdeResultadoParseo(
  r: ResultadoParseoEmpleados,
  opciones?: OpcionesDiagnosticosParseo
): DiagnosticoImportacion[] {
  const omitirRevisionDni = opciones?.omitirRevisionDni === true;
  const out: DiagnosticoImportacion[] = [];

  const dniFaltante: ItemAfectadoNombreDni[] = [];
  const emoMultiples: ItemAfectadoNombreDni[] = [];
  const perfilSinEmo: ItemAfectadoNombreDni[] = [];
  const sinPerfilNiExam: ItemAfectadoNombreDni[] = [];
  type CargoSospechosoRow = ItemAfectadoNombreDni & { cargo: string; coincidencias: string[] };
  const cargoSospechoso: CargoSospechosoRow[] = [];

  for (const e of r.empleados) {
    const nombrePaciente = String(e.nombre_completo ?? '').trim() || '(fila sin nombre)';
    const cargoStr = String(e.cargo ?? '');
    const dni = String(e.dni ?? '').trim();
    if (!dni) {
      dniFaltante.push({ nombrePaciente, dni: e.dni });
    }

    if (e.emo_multiples_tipos_marcados) {
      emoMultiples.push({ nombrePaciente, dni: e.dni });
    }

    if (e.perfil_nombre && !e.emo_tipo) {
      perfilSinEmo.push({ nombrePaciente, dni: e.dni });
    }

    const cargoCheck = cargoPareceContenerNombrePropio(cargoStr);
    if (cargoCheck.sospechoso) {
      cargoSospechoso.push({
        nombrePaciente,
        dni: e.dni,
        cargo: cargoStr,
        coincidencias: cargoCheck.coincidencias,
      });
    }

    const sinPerfilCol = !String(e.perfil_nombre ?? '').trim();
    const sinExamenesCol = !(e.nombres_examenes && e.nombres_examenes.length > 0);
    if (sinPerfilCol && sinExamenesCol) {
      sinPerfilNiExam.push({ nombrePaciente, dni: e.dni });
    }
  }

  if (!omitirRevisionDni) {
    if (dniFaltante.length === 1) {
      const e = dniFaltante[0];
      out.push(
        crearDiagnostico({
          severidad: 'error',
          categoria: 'dni_faltante',
          titulo: 'Falta DNI',
          detalle: `La fila de «${e.nombrePaciente}» no tiene DNI en la columna mapeada como DNI. El DNI es obligatorio.`,
          nombrePaciente: e.nombrePaciente,
          dni: e.dni,
          afectados: afectadosDiagFrom(dniFaltante),
        })
      );
    } else if (dniFaltante.length > 1) {
      const n = dniFaltante.length;
      out.push(
        crearDiagnostico({
          severidad: 'error',
          categoria: 'dni_faltante',
          titulo: `Falta DNI (${n} filas)`,
          detalle: `En ${n} filas no hay DNI en la columna mapeada como DNI. El DNI es obligatorio.\n\n${listaAfectadosEnDetalle(dniFaltante)}`,
          nombrePaciente: dniFaltante[0].nombrePaciente,
          dni: dniFaltante[0].dni,
          afectados: afectadosDiagFrom(dniFaltante),
        })
      );
    }
  }

  const emoDetalleBase =
    'El archivo marcó más de un tipo EMO (PREOC, Anual, Retiro o Visita). Solo puede usarse uno por trabajador; se aplicó el de la columna más a la izquierda. Revise en «Trabajadores y exámenes».';
  if (emoMultiples.length === 1) {
    const e = emoMultiples[0];
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'emo_multiples_tipos',
        titulo: 'Varios tipos EMO en la misma fila',
        detalle: emoDetalleBase,
        nombrePaciente: e.nombrePaciente,
        dni: e.dni,
        afectados: afectadosDiagFrom(emoMultiples),
      })
    );
  } else if (emoMultiples.length > 1) {
    const n = emoMultiples.length;
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'emo_multiples_tipos',
        titulo: `Varios tipos EMO en la misma fila (${n} trabajadores)`,
        detalle: `${emoDetalleBase}\n\n${listaAfectadosEnDetalle(emoMultiples)}`,
        nombrePaciente: emoMultiples[0].nombrePaciente,
        dni: emoMultiples[0].dni,
        afectados: afectadosDiagFrom(emoMultiples),
      })
    );
  }

  const perfilEmoDetalleVarios =
    'El archivo indica un perfil pero no marcó un tipo EMO para estos trabajadores. Abra «Trabajadores y exámenes» y asigne un tipo EMO al perfil.';
  if (perfilSinEmo.length === 1) {
    const e = perfilSinEmo[0];
    out.push(
      crearDiagnostico({
        severidad: 'error',
        categoria: 'perfil_sin_emo_tipo',
        titulo: 'Falta tipo EMO para el perfil',
        detalle:
          'El archivo indica un perfil pero no marcó un tipo EMO para ese trabajador. Abra «Trabajadores y exámenes» y asigne un tipo EMO al perfil.',
        nombrePaciente: e.nombrePaciente,
        dni: e.dni,
        afectados: afectadosDiagFrom(perfilSinEmo),
      })
    );
  } else if (perfilSinEmo.length > 1) {
    const n = perfilSinEmo.length;
    out.push(
      crearDiagnostico({
        severidad: 'error',
        categoria: 'perfil_sin_emo_tipo',
        titulo: `Falta tipo EMO para el perfil (${n} trabajadores)`,
        detalle: `${perfilEmoDetalleVarios}\n\n${listaAfectadosEnDetalle(perfilSinEmo)}`,
        nombrePaciente: perfilSinEmo[0].nombrePaciente,
        dni: perfilSinEmo[0].dni,
        afectados: afectadosDiagFrom(perfilSinEmo),
      })
    );
  }

  if (sinPerfilNiExam.length === 1) {
    const e = sinPerfilNiExam[0];
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'sin_perfil_ni_examenes_columna',
        titulo: 'Sin perfil EMO ni exámenes en el archivo',
        detalle: `«${e.nombrePaciente}» no tiene valor en la columna de perfil ni en la de exámenes. Se agregará el trabajador sin exámenes asignados; puede asignarlos en «Trabajadores y exámenes».`,
        nombrePaciente: e.nombrePaciente,
        dni: e.dni,
        afectados: afectadosDiagFrom(sinPerfilNiExam),
      })
    );
  } else if (sinPerfilNiExam.length > 1) {
    const n = sinPerfilNiExam.length;
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'sin_perfil_ni_examenes_columna',
        titulo: `Sin perfil EMO ni exámenes en el archivo (${n} trabajadores)`,
        detalle: `${n} trabajadores no tienen valor en la columna de perfil ni en la de exámenes. Se agregarán sin exámenes asignados; puede asignarlos en «Trabajadores y exámenes».\n\n${listaAfectadosEnDetalle(sinPerfilNiExam)}`,
        nombrePaciente: sinPerfilNiExam[0].nombrePaciente,
        dni: sinPerfilNiExam[0].dni,
        afectados: afectadosDiagFrom(sinPerfilNiExam),
      })
    );
  }

  const cargoPorCoincidencias = new Map<string, CargoSospechosoRow[]>();
  for (const row of cargoSospechoso) {
    const k = [...row.coincidencias].sort().join(', ');
    const prev = cargoPorCoincidencias.get(k);
    if (prev) prev.push(row);
    else cargoPorCoincidencias.set(k, [row]);
  }
  for (const rows of cargoPorCoincidencias.values()) {
    const coins = [...rows[0].coincidencias].sort().join(', ');
    if (rows.length === 1) {
      const e = rows[0];
      out.push(
        crearDiagnostico({
          severidad: 'advertencia',
          categoria: 'cargo_parece_nombre',
          titulo: 'Cargo con palabras típicas de nombre propio',
          detalle: `Para «${e.nombrePaciente}», el cargo/puesto («${e.cargo}») contiene términos muy frecuentes como nombre o apellido (${coins}). Revise el mapeo de columnas por si hubo datos de persona en la columna equivocada.`,
          nombrePaciente: e.nombrePaciente,
          dni: e.dni,
          afectados: afectadosDiagFrom(rows),
        })
      );
    } else {
      const n = rows.length;
      const base = rows.map((r) => ({ nombrePaciente: r.nombrePaciente, dni: r.dni }));
      out.push(
        crearDiagnostico({
          severidad: 'advertencia',
          categoria: 'cargo_parece_nombre',
          titulo: `Cargo con palabras típicas de nombre propio (${n} filas · ${coins})`,
          detalle: `En ${n} filas el cargo/puesto contiene términos muy frecuentes como nombre o apellido (${coins}). Revise el mapeo de columnas por si hubo datos de persona en la columna equivocada.\n\n${listaAfectadosEnDetalle(base)}`,
          nombrePaciente: rows[0].nombrePaciente,
          dni: rows[0].dni,
          afectados: afectadosDiagFrom(base),
        })
      );
    }
  }

  const mensajesVistos = new Map<string, number>();
  for (const m of r.mensajes) {
    mensajesVistos.set(m, (mensajesVistos.get(m) ?? 0) + 1);
  }
  for (const [m] of mensajesVistos) {
    out.push(
      crearDiagnostico({
        severidad: 'info',
        categoria: 'import_parser',
        titulo: 'Aviso del archivo',
        detalle: m,
      })
    );
  }

  if (!omitirRevisionDni && r.duplicados_dni_omitidos && r.duplicados_dni_omitidos.length > 0) {
    const dup = r.duplicados_dni_omitidos;
    const lines = dup.map(
      (d) =>
        `• DNI ${d.dni}: fila omitida «${d.nombre_omitido}» (el mismo documento ya apareció antes).`
    );
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'dni_duplicado_import',
        titulo:
          dup.length === 1 ? 'DNI duplicado en el archivo' : `DNI duplicado en el archivo (${dup.length} filas omitidas)`,
        detalle: `${lines.join('\n')}\n\nSolo se importa la primera fila con ese DNI.`,
        nombrePaciente: dup[0].nombre_omitido,
        dni: dup[0].dni,
        afectados: dup.map((d) => ({ dni: d.dni, nombrePaciente: d.nombre_omitido })),
      })
    );
  }

  return out;
}

/** Una línea de aviso «archivo → BD» (EMO) y, si aplica, pacientes del archivo con esa clave perfil+EMO. */
export type AlertaNombrePerfilBdItem = {
  linea: string;
  afectados?: { nombrePaciente: string; dni?: string }[];
};

function detalleNombrePerfilBdDesdeLinea(
  linea: string,
  afectados: { nombrePaciente: string; dni?: string }[]
): string {
  const detalleBase = linea.replace(/^\u2022\s*/, '').replace(/^•\s*/, '').trim();
  if (afectados.length === 0) return detalleBase;
  return `${detalleBase}\n\nTrabajadores del archivo con ese texto de perfil y tipo EMO:\n${listaAfectadosEnDetalle(afectados)}`;
}

export function diagnosticosDesdeLineasNombrePerfilBd(
  lineas: Array<string | AlertaNombrePerfilBdItem>
): DiagnosticoImportacion[] {
  return lineas.map((raw) => {
    const item: AlertaNombrePerfilBdItem =
      typeof raw === 'string' ? { linea: raw } : raw;
    const afectados = item.afectados ?? [];
    const detalle = detalleNombrePerfilBdDesdeLinea(item.linea, afectados);
    const first = afectados[0];
    return crearDiagnostico({
      severidad: 'advertencia',
      categoria: 'perfil_bd',
      titulo: 'Nombre de perfil distinto al catálogo',
      detalle,
      nombrePaciente: first?.nombrePaciente,
      dni: first?.dni != null && String(first.dni).trim() ? String(first.dni).trim() : undefined,
      afectados: afectados.length > 0 ? afectadosDiagFrom(afectados) : undefined,
    });
  });
}

/** Un aviso por combinación perfil + tipo EMO; `pacientes` lista todos los nombres afectados. */
export type PerfilSinExamenesGrupo = {
  perfilNombre: string;
  emoTipo: string;
  pacientes: string[];
};

export function diagnosticosDesdePerfilesSinExamenes(grupos: PerfilSinExamenesGrupo[]): DiagnosticoImportacion[] {
  return grupos.map((g) => {
    const label = `${g.perfilNombre} (${g.emoTipo})`;
    const pacientesTexto =
      g.pacientes.length > 0
        ? g.pacientes.map((n) => `«${String(n).trim()}»`).join(', ')
        : '(sin nombre de trabajador)';
    return crearDiagnostico({
      severidad: 'advertencia',
      categoria: 'perfil_sin_examenes',
      titulo: `Perfil sin exámenes en catálogo — ${label}`,
      detalle: `Trabajadores: ${pacientesTexto}. El perfil «${g.perfilNombre}» está reconocido; no hay exámenes activos asociados en la base para el tipo EMO ${g.emoTipo}. Configúrelo en administración (Perfiles EMO) o asigne manualmente en «Trabajadores y exámenes».`,
      nombrePaciente: g.pacientes[0],
    });
  });
}

export type FalloResolucionPerfilItem = {
  perfilNombre: string;
  emoTipo: string;
  /** Mensaje del servidor o de red al resolver con la sede. */
  errorMsg?: string;
  /** Pacientes cuya fila usa este perfil + tipo EMO. */
  pacientes: string[];
};

/** Fallos al resolver perfil+tipo con la sede del pedido: un aviso agrupado por perfil + tipo EMO (+ mensaje de error). */
export function diagnosticosDesdeFallosResolucionPerfil(
  fallos: FalloResolucionPerfilItem[]
): DiagnosticoImportacion[] {
  const map = new Map<
    string,
    { perfilNombre: string; emoTipo: string; errorMsg?: string; pacientes: string[] }
  >();

  for (const f of fallos) {
    const errKey = (f.errorMsg ?? '').trim();
    const k = `${f.perfilNombre}|||${f.emoTipo}|||${errKey}`;
    const nombres = f.pacientes.length > 0 ? f.pacientes : ['(fila sin nombre)'];
    const prev = map.get(k);
    if (prev) {
      for (const n of nombres) {
        const t = String(n).trim();
        if (!prev.pacientes.some((p) => p === t)) prev.pacientes.push(t);
      }
    } else {
      map.set(k, {
        perfilNombre: f.perfilNombre,
        emoTipo: f.emoTipo,
        errorMsg: f.errorMsg,
        pacientes: nombres.map((n) => String(n).trim()),
      });
    }
  }

  const out: DiagnosticoImportacion[] = [];
  for (const g of map.values()) {
    const errPart = g.errorMsg ? ` (${g.errorMsg})` : '';
    const pacientesTexto =
      g.pacientes.length > 0
        ? g.pacientes.map((n) => `«${n}»`).join(', ')
        : '(sin nombre de trabajador)';
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'perfil_no_en_catalogo',
        titulo: `Perfil «${g.perfilNombre}» no encontrado (EMO ${g.emoTipo})`,
        detalle: `Trabajadores: ${pacientesTexto}. El nombre de perfil «${g.perfilNombre}» con tipo EMO «${g.emoTipo}» no existe en la base de datos${errPart}. Revise el catálogo o asigne exámenes en «Trabajadores y exámenes».`,
        nombrePaciente: g.pacientes[0],
        afectados: g.pacientes.map((nombrePaciente) => ({ nombrePaciente })),
      })
    );
  }
  return out;
}

/** Avisos cuando el archivo trae perfil+tipo EMO pero el nombre no coincide con ningún perfil en BD (revisión previa, sin sede). Un aviso por combinación perfil + tipo. */
export function diagnosticosPerfilesEmoNoEnCatalogo(
  r: ResultadoParseoEmpleados,
  perfiles: PerfilNombreRow[]
): DiagnosticoImportacion[] {
  const grupos = new Map<
    string,
    { perfil: string; tipo: string; filas: Array<{ nombre: string; dni?: string }> }
  >();

  for (const e of r.empleados) {
    if (!e.perfil_nombre || !e.emo_tipo) continue;
    const perfil = String(e.perfil_nombre).trim();
    const tipo = String(e.emo_tipo).trim().toUpperCase();
    if (!perfil || !tipo) continue;
    if (perfilNombreResuelveEnCatalogo(perfiles, perfil)) continue;
    const k = `${perfil}|||${tipo}`;
    if (!grupos.has(k)) grupos.set(k, { perfil, tipo, filas: [] });
    grupos.get(k)!.filas.push({ nombre: e.nombre_completo, dni: e.dni });
  }

  const out: DiagnosticoImportacion[] = [];
  for (const g of grupos.values()) {
    const seen = new Set<string>();
    const filas: Array<{ nombre: string; dni?: string }> = [];
    for (const row of g.filas) {
      const key = `${String(row.dni ?? '').trim()}|${String(row.nombre).trim()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      filas.push(row);
    }
    const pacientesTexto =
      filas.length > 0
        ? filas.map((r) => `«${String(r.nombre).trim()}»`).join(', ')
        : '(sin nombre de trabajador)';
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'perfil_no_en_catalogo',
        titulo: `Perfil «${g.perfil}» no encontrado (EMO ${g.tipo})`,
        detalle: `Trabajadores: ${pacientesTexto}. El nombre de perfil «${g.perfil}» con tipo EMO «${g.tipo}» no existe en la base de datos. Cree el perfil en administración o corrija el archivo; en el pedido podrá asignar exámenes manualmente en «Trabajadores y exámenes».`,
        nombrePaciente: filas[0]?.nombre,
        dni: filas[0]?.dni,
        afectados: filas.map((row) => ({ dni: row.dni, nombrePaciente: row.nombre })),
      })
    );
  }
  return out;
}

/**
 * Comprueba (sin sede) si el perfil resuelto tiene al menos un examen mapeado para el tipo EMO
 * (`GET /emo-perfiles` con filtro `tipo_emo`, misma regla que en BD).
 * Así las advertencias por «perfil sin exámenes para ese tipo» pueden mostrarse ya en Revisar importación,
 * no solo tras elegir sede en Nuevo pedido (donde además se aplican precios por sede).
 */
export async function diagnosticosPerfilSinExamenesParaTipoEmoEnImportacion(
  r: ResultadoParseoEmpleados,
  perfiles: PerfilNombreRow[],
  listarPerfilesFiltrados: (params: {
    q?: string;
    tipo?: EmoTipo;
    silent?: boolean;
  }) => Promise<Array<{ id: number; nombre: string }>>
): Promise<DiagnosticoImportacion[]> {
  const porClave = new Map<
    string,
    { resolved: PerfilNombreRow; tipo: string; pacientes: string[] }
  >();

  for (const e of r.empleados) {
    if (!e.perfil_nombre || !e.emo_tipo) continue;
    const perfilRaw = String(e.perfil_nombre).trim();
    const tipo = String(e.emo_tipo).trim().toUpperCase();
    if (!perfilRaw || !tipo) continue;
    const resolved = perfilResueltoDesdeCatalogo(perfiles, perfilRaw);
    if (!resolved) continue;
    const k = `${resolved.id}|||${tipo}`;
    if (!porClave.has(k)) {
      porClave.set(k, { resolved, tipo, pacientes: [] });
    }
    porClave.get(k)!.pacientes.push(e.nombre_completo);
  }

  const grupos: PerfilSinExamenesGrupo[] = [];
  for (const { resolved, tipo, pacientes } of porClave.values()) {
    const rows = await listarPerfilesFiltrados({
      q: resolved.nombre,
      tipo: tipo as EmoTipo,
      silent: true,
    });
    const tieneMapa = rows.some((row) => row.id === resolved.id);
    if (tieneMapa) continue;
    grupos.push({ perfilNombre: resolved.nombre, emoTipo: tipo, pacientes });
  }

  if (grupos.length === 0) return [];

  return grupos.map((g) => {
    const label = `${g.perfilNombre} (${g.emoTipo})`;
    const pacientesTexto =
      g.pacientes.length > 0
        ? g.pacientes.map((n) => `«${String(n).trim()}»`).join(', ')
        : '(sin nombre de trabajador)';
    return crearDiagnostico({
      severidad: 'advertencia',
      categoria: 'perfil_sin_examenes',
      titulo: `Perfil sin exámenes en catálogo — ${label}`,
      detalle: `Trabajadores: ${pacientesTexto}. El perfil «${g.perfilNombre}» está reconocido en catálogo; no hay exámenes activos mapeados para el tipo EMO ${g.emoTipo}. Configúrelo en administración (Perfiles EMO).`,
      nombrePaciente: g.pacientes[0],
    });
  });
}

export function diagnosticoPerfilModalNombreDistinto(
  res: {
    nombre_perfil_bd?: string;
    coincidencia_laxa?: boolean;
    coincidencia_parcial?: boolean;
    texto_distinto_de_bd?: boolean;
  },
  solicitado: string
): DiagnosticoImportacion | null {
  const laxa = Boolean(res.coincidencia_laxa);
  const parcial = Boolean(res.coincidencia_parcial);
  const textoDistinto = Boolean(res.texto_distinto_de_bd);
  /** Misma cadena que en BD ignorando espacios entre caracteres: no es un fallo de detección. */
  if (laxa && !parcial) return null;
  if (!parcial && !textoDistinto) return null;

  const bd = res.nombre_perfil_bd ?? '—';
  const detalle = parcial
    ? `Lo indicado («${solicitado}») se enlazó al perfil «${bd}» por coincidencia parcial; confirme que sea el correcto.`
    : `Lo indicado («${solicitado}») se enlazó al perfil «${bd}». El texto no coincide exactamente con el nombre en la base de datos.`;
  return crearDiagnostico({
    severidad: 'advertencia',
    categoria: 'perfil_bd',
    titulo: 'Nombre de perfil distinto al catálogo',
    detalle,
  });
}

export function diagnosticosDesdeLineasModalMasivo(lineas: string[]): DiagnosticoImportacion[] {
  return lineas.map((linea) =>
    crearDiagnostico({
      severidad: 'advertencia',
      categoria: 'perfil_bd',
      titulo: 'Nombre de perfil distinto al catálogo (aplicación masiva)',
      detalle: linea.replace(/^\u2022\s*/, '').replace(/^•\s*/, '').trim(),
    })
  );
}

export function diagnosticosDesdeReniecDniNoCoincide(items: Array<{
  dni: string;
  nombreArchivo: string;
  nombreReniec: string;
  codigoVerificacion?: string | null;
  okReniec: boolean;
  motivo?: 'formato_dni' | 'reniec_sin_respuesta' | 'nombre_no_coincide';
}>): DiagnosticoImportacion[] {
  if (items.length === 0) return [];

  type Item = (typeof items)[number];
  const porMotivo = (m: NonNullable<Item['motivo']>) => items.filter((it) => it.motivo === m);

  const fmt = porMotivo('formato_dni');
  const sinResp = porMotivo('reniec_sin_respuesta');
  const nomMal = porMotivo('nombre_no_coincide');

  const out: DiagnosticoImportacion[] = [];

  const afectadosDe = (arr: Item[]) =>
    arr.map((it) => ({ dni: it.dni, nombrePaciente: it.nombreArchivo }));

  // Los desajustes con RENIEC se emiten como ADVERTENCIA (no error): no bloquean la importación
  // porque suelen deberse a nombres formateados distinto o DNI corregibles en el paso 2 del pedido.
  // El resumen unificado aparece en el paso 2 de «Nuevo pedido» como cuadro de advertencias.
  if (fmt.length > 0) {
    const lines = fmt.map(
      (it) => `• «${it.nombreArchivo}» — DNI ${it.dni}: no tiene 8 dígitos.`
    );
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'reniec_dni_no_coincide',
        titulo:
          fmt.length === 1
            ? 'RENIEC: formato de DNI inválido'
            : `RENIEC: formato de DNI inválido (${fmt.length} filas)`,
        detalle: `${lines.join('\n')}\n\nRevise el DNI del trabajador en el archivo.`,
        nombrePaciente: fmt[0].nombreArchivo,
        dni: fmt[0].dni,
        afectados: afectadosDe(fmt),
      })
    );
  }

  if (sinResp.length > 0) {
    const lines = sinResp.map((it) => `• «${it.nombreArchivo}» — DNI ${it.dni}`);
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'reniec_dni_no_coincide',
        titulo:
          sinResp.length === 1
            ? 'RENIEC: sin respuesta legible del servicio'
            : `RENIEC: sin respuesta legible del servicio (${sinResp.length} filas)`,
        detalle: `No se pudo obtener una respuesta legible de RENIEC para:\n${lines.join('\n')}\n\nRevise el DNI del trabajador en el archivo.`,
        nombrePaciente: sinResp[0].nombreArchivo,
        dni: sinResp[0].dni,
        afectados: afectadosDe(sinResp),
      })
    );
  }

  if (nomMal.length > 0) {
    const lines = nomMal.map((it) => {
      const codigo = it.codigoVerificacion ? ` (código verificación: ${it.codigoVerificacion})` : '';
      return `• «${it.nombreArchivo}» — DNI ${it.dni}: archivo vs RENIEC («${it.nombreReniec}»)${codigo}`;
    });
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'reniec_dni_no_coincide',
        titulo:
          nomMal.length === 1
            ? 'RENIEC: DNI no coincide con nombre'
            : `RENIEC: DNI no coincide con nombre (${nomMal.length} filas)`,
        detalle: `${lines.join('\n')}\n\nRevise el DNI del trabajador en el archivo.`,
        nombrePaciente: nomMal[0].nombreArchivo,
        dni: nomMal[0].dni,
        afectados: afectadosDe(nomMal),
      })
    );
  }

  const cubiertos = new Set([...fmt, ...sinResp, ...nomMal]);
  const resto = items.filter((it) => !cubiertos.has(it));
  for (const it of resto) {
    const codigo = it.codigoVerificacion ? ` (código verificación: ${it.codigoVerificacion})` : '';
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'reniec_dni_no_coincide',
        titulo: 'RENIEC: DNI no coincide con nombre',
        detalle:
          it.motivo === 'formato_dni'
            ? `DNI ${it.dni}: El DNI no tiene 8 dígitos. Revise el DNI del trabajador en el archivo.`
            : it.okReniec
              ? `DNI ${it.dni}: Archivo («${it.nombreArchivo}») vs RENIEC («${it.nombreReniec}»)${codigo}. Revise el DNI del trabajador en el archivo.`
              : `DNI ${it.dni}: No se pudo obtener una respuesta legible de RENIEC con ese DNI. Revise el DNI del trabajador en el archivo.`,
        nombrePaciente: it.nombreArchivo,
        dni: it.dni,
        afectados: [{ dni: it.dni, nombrePaciente: it.nombreArchivo }],
      })
    );
  }

  return out;
}

/** Sustituye diagnósticos RENIEC previos por los generados a partir de `mismatches`. */
export function reemplazarDiagnosticosReniec(
  prev: DiagnosticoImportacion[],
  mismatches: Parameters<typeof diagnosticosDesdeReniecDniNoCoincide>[0]
): DiagnosticoImportacion[] {
  const sinReniec = prev.filter((d) => d.categoria !== 'reniec_dni_no_coincide');
  if (mismatches.length === 0) return sinReniec;
  return [...sinReniec, ...diagnosticosDesdeReniecDniNoCoincide(mismatches)];
}

function examenAdicionalCoincideConPerfil(
  nombreArchivo: string,
  examenesPerfil: Array<{ nombre_examen: string }>
): boolean {
  const t = String(nombreArchivo ?? '').trim();
  if (!t) return false;
  return examenesPerfil.some((ex) => coincidenNombreExamenImport(t, ex.nombre_examen));
}

/**
 * Avisos informativos: exámenes de la columna adicionales que ya forman parte del perfil EMO
 * asignado en el archivo (regla «perfil gana» al crear el pedido).
 */
export async function diagnosticosAdicionalesIncluidosEnPerfil(
  r: ResultadoParseoEmpleados,
  perfiles: PerfilNombreRow[],
  obtenerExamenesPorTipo: (
    perfilId: number,
    tipo: EmoTipo
  ) => Promise<Array<{ examen_id: number; nombre_examen: string }>>
): Promise<DiagnosticoImportacion[]> {
  const cacheExamenes = new Map<string, Array<{ examen_id: number; nombre_examen: string }>>();

  type FilaIncluida = { examenArchivo: string; nombrePaciente: string; dni?: string };
  const porPerfil = new Map<
    string,
    { perfilNombre: string; emoTipo: string; filas: FilaIncluida[] }
  >();

  for (const e of r.empleados) {
    const nombresAdicionales = e.nombres_examenes ?? [];
    if (!e.perfil_nombre || !e.emo_tipo || nombresAdicionales.length === 0) continue;

    const perfilRaw = String(e.perfil_nombre).trim();
    const emoTipo = String(e.emo_tipo).trim().toUpperCase() as EmoTipo;
    if (!perfilRaw || !emoTipo) continue;

    const resolved = perfilResueltoDesdeCatalogo(perfiles, perfilRaw);
    if (!resolved) continue;

    const cacheKey = `${resolved.id}|||${emoTipo}`;
    let examenesPerfil = cacheExamenes.get(cacheKey);
    if (!examenesPerfil) {
      try {
        examenesPerfil = await obtenerExamenesPorTipo(resolved.id, emoTipo);
      } catch {
        examenesPerfil = [];
      }
      cacheExamenes.set(cacheKey, examenesPerfil);
    }
    if (examenesPerfil.length === 0) continue;

    for (const nom of nombresAdicionales) {
      if (!examenAdicionalCoincideConPerfil(nom, examenesPerfil)) continue;
      if (!porPerfil.has(cacheKey)) {
        porPerfil.set(cacheKey, {
          perfilNombre: resolved.nombre,
          emoTipo,
          filas: [],
        });
      }
      porPerfil.get(cacheKey)!.filas.push({
        examenArchivo: nom,
        nombrePaciente: e.nombre_completo,
        dni: e.dni,
      });
    }
  }

  const out: DiagnosticoImportacion[] = [];
  for (const g of porPerfil.values()) {
    const porExamen = new Map<string, FilaIncluida[]>();
    for (const f of g.filas) {
      const k = f.examenArchivo.trim().toLowerCase();
      if (!porExamen.has(k)) porExamen.set(k, []);
      porExamen.get(k)!.push(f);
    }

    const lineas: string[] = [];
    const afectados: Array<{ dni?: string; nombrePaciente?: string }> = [];
    const seenAfectados = new Set<string>();

    for (const filas of porExamen.values()) {
      const examenLabel = filas[0]!.examenArchivo;
      const pacientesUnicos: string[] = [];
      const seenPac = new Set<string>();
      for (const f of filas) {
        const pk = `${f.dni ?? ''}|${f.nombrePaciente}`;
        if (!seenPac.has(pk)) {
          seenPac.add(pk);
          pacientesUnicos.push(f.nombrePaciente);
        }
        const ak = pk;
        if (!seenAfectados.has(ak)) {
          seenAfectados.add(ak);
          afectados.push({ dni: f.dni, nombrePaciente: f.nombrePaciente });
        }
      }
      lineas.push(
        `• «${examenLabel}» — ${pacientesUnicos.map((n) => `«${n}»`).join(', ')}`
      );
    }

    const label = `${g.perfilNombre} (${g.emoTipo})`;
    out.push(
      crearDiagnostico({
        severidad: 'info',
        categoria: 'examen_adicional_incluido_en_perfil',
        titulo: `Perfil ${label}: adicionales ya incluidos`,
        detalle: `Los siguientes exámenes figuran en la columna «Evaluaciones adicionales» del archivo pero ya están incluidos en el perfil «${g.perfilNombre}» (${g.emoTipo}). No se duplicarán al armar el pedido:\n\n${lineas.join('\n')}`,
        nombrePaciente: g.filas[0]?.nombrePaciente,
        dni: g.filas[0]?.dni,
        afectados: afectados.length > 0 ? afectados : undefined,
      })
    );
  }

  return out;
}

export function diagnosticosDesdeExamenesAdicionalesNoEncontrados(
  items: ExamenNoEncontradoImport[]
): DiagnosticoImportacion[] {
  if (items.length === 0) return [];
  return items.map((item) => {
    const pacientesTxt =
      item.pacientes.length > 0
        ? ` Trabajadores: ${item.pacientes
            .map((p) => `${p.nombrePaciente}${p.dni ? ` (DNI ${p.dni})` : ''}`)
            .join('; ')}.`
        : '';
    return crearDiagnostico({
      severidad: 'error',
      categoria: 'examen_adicional_no_encontrado',
      titulo: `Examen adicional no encontrado: ${item.nombre}`,
      detalle: `«${item.nombre}» no coincide con ningún examen activo en el catálogo.${pacientesTxt} Asigne manualmente desde «Trabajadores y exámenes».`,
      afectados: item.pacientes.length > 0 ? afectadosDiagFrom(item.pacientes) : undefined,
    });
  });
}

/** Errores de importación que invalidan la fila del paciente (no advertencias ni info). */
const CATEGORIAS_ERROR_FUERTE_POR_PACIENTE: readonly CategoriaDiagnostico[] = [
  'dni_faltante',
  'reniec_dni_no_coincide',
  'perfil_sin_emo_tipo',
];

function digitOnly(s: string): string {
  return String(s ?? '').replace(/[^\d]/g, '');
}

function clavesDniNormalizadas(dig: string): string[] {
  if (!dig) return [];
  const out = [dig];
  if (dig.length >= 8) out.push(dig.slice(0, 8));
  return out;
}

function nombreNormalizado(s: string): string {
  return normalizarParaComparacion(String(s ?? '').trim());
}

/** Indica si algún diagnóstico de error fuerte aplica a este paciente (DNI y/o nombre). */
export function empleadoTieneErrorFuerteImportacion(
  emp: { dni?: string; nombre_completo: string },
  diags: DiagnosticoImportacion[]
): boolean {
  const digE = digitOnly(String(emp.dni ?? ''));
  const nomE = nombreNormalizado(emp.nombre_completo);

  for (const d of diags) {
    if (d.severidad !== 'error') continue;
    if (!CATEGORIAS_ERROR_FUERTE_POR_PACIENTE.includes(d.categoria)) continue;

    const digD = digitOnly(String(d.dni ?? ''));
    const nomD = d.nombrePaciente ? nombreNormalizado(d.nombrePaciente) : '';

    if (d.categoria === 'dni_faltante') {
      if (digE) continue;
      if (nomD && nomE && nomE === nomD) return true;
      continue;
    }

    if (d.categoria === 'reniec_dni_no_coincide' && d.afectados && d.afectados.length > 0) {
      for (const a of d.afectados) {
        const digA = digitOnly(String(a.dni ?? ''));
        const nomA = a.nombrePaciente ? nombreNormalizado(a.nombrePaciente) : '';
        if (digA) {
          const setA = new Set(clavesDniNormalizadas(digA));
          if (clavesDniNormalizadas(digE).some((k) => setA.has(k))) return true;
        }
        if (nomA && nomE && nomE === nomA) return true;
      }
      continue;
    }

    if (digD) {
      const setD = new Set(clavesDniNormalizadas(digD));
      if (clavesDniNormalizadas(digE).some((k) => setD.has(k))) return true;
    }
    if (nomD && nomE && nomE === nomD) return true;
  }
  return false;
}

/** Cuántos pacientes de la lista no tienen ningún error fuerte entre los diagnósticos dados. */
export function contarPacientesSinErrorFuerteImport(
  empleados: Array<{ dni?: string; nombre_completo: string }>,
  diags: DiagnosticoImportacion[]
): number {
  return empleados.filter((e) => !empleadoTieneErrorFuerteImportacion(e, diags)).length;
}
