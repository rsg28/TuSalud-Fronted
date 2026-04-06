import { normalizarParaComparacion, type ResultadoParseoEmpleados } from '@/utils/parseEmpleadosFile';
import { perfilNombreResuelveEnCatalogo, type PerfilNombreRow } from '@/utils/emoPerfilMatchLocal';
import { cargoPareceContenerNombrePropio } from '@/utils/nombresPropiosComunesEs';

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

/** Incidencias generadas a partir del resultado del parser (importación). */
export function diagnosticosDesdeResultadoParseo(r: ResultadoParseoEmpleados): DiagnosticoImportacion[] {
  const out: DiagnosticoImportacion[] = [];
  r.empleados.forEach((e) => {
    const dni = String(e.dni ?? '').trim();
    if (!dni) {
      out.push(
        crearDiagnostico({
          severidad: 'error',
          categoria: 'dni_faltante',
          titulo: 'Falta DNI',
          detalle: `La fila de «${e.nombre_completo}» no tiene DNI en la columna mapeada como DNI. El DNI es obligatorio.`,
          nombrePaciente: e.nombre_completo,
          dni: undefined,
        })
      );
    }

    if (e.emo_multiples_tipos_marcados) {
      out.push(
        crearDiagnostico({
          severidad: 'advertencia',
          categoria: 'emo_multiples_tipos',
          titulo: 'Varios tipos EMO en la misma fila',
          detalle:
            'El archivo marcó más de un tipo EMO (PREOC, Anual, Retiro o Visita). Solo puede usarse uno por paciente; se aplicó el de la columna más a la izquierda. Revise en «Ver pacientes».',
          nombrePaciente: e.nombre_completo,
          dni: e.dni,
        })
      );
    }

    // Si hay perfil pero no se asignó tipo EMO desde el archivo, debe mostrarse como error.
    if (e.perfil_nombre && !e.emo_tipo) {
      out.push(
        crearDiagnostico({
          severidad: 'error',
          categoria: 'perfil_sin_emo_tipo',
          titulo: 'Falta tipo EMO para el perfil',
          detalle: `El archivo indica un perfil pero no marcó un tipo EMO para ese paciente. Abra «Ver pacientes» y asigne un tipo EMO al perfil.`,
          nombrePaciente: e.nombre_completo,
          dni: e.dni,
        })
      );
    }

    const cargoCheck = cargoPareceContenerNombrePropio(e.cargo);
    if (cargoCheck.sospechoso) {
      out.push(
        crearDiagnostico({
          severidad: 'advertencia',
          categoria: 'cargo_parece_nombre',
          titulo: 'Cargo con palabras típicas de nombre propio',
          detalle: `Para «${e.nombre_completo}», el cargo/puesto («${e.cargo}») contiene términos muy frecuentes como nombre o apellido (${cargoCheck.coincidencias.join(', ')}). Revise el mapeo de columnas por si hubo datos de persona en la columna equivocada.`,
          nombrePaciente: e.nombre_completo,
          dni: e.dni,
        })
      );
    }

    const sinPerfilCol = !String(e.perfil_nombre ?? '').trim();
    const sinExamenesCol = !(e.nombres_examenes && e.nombres_examenes.length > 0);
    if (sinPerfilCol && sinExamenesCol) {
      out.push(
        crearDiagnostico({
          severidad: 'advertencia',
          categoria: 'sin_perfil_ni_examenes_columna',
          titulo: 'Sin perfil EMO ni exámenes en el archivo',
          detalle: `«${e.nombre_completo}» no tiene valor en la columna de perfil ni en la de exámenes. Se agregará el paciente sin exámenes asignados; puede asignarlos en «Ver pacientes».`,
          nombrePaciente: e.nombre_completo,
          dni: e.dni,
        })
      );
    }
  });
  r.mensajes.forEach((m) => {
    out.push(
      crearDiagnostico({
        severidad: 'info',
        categoria: 'import_parser',
        titulo: 'Aviso del archivo',
        detalle: m,
      })
    );
  });

  r.duplicados_dni_omitidos?.forEach((d) => {
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'dni_duplicado_import',
        titulo: 'DNI duplicado en el archivo',
        detalle: `Se omitió la fila de «${d.nombre_omitido}» porque el mismo documento ya apareció antes (DNI ${d.dni}). Solo se importa la primera fila con ese DNI.`,
        nombrePaciente: d.nombre_omitido,
        dni: d.dni,
      })
    );
  });

  return out;
}

export function diagnosticosDesdeLineasNombrePerfilBd(lineas: string[]): DiagnosticoImportacion[] {
  return lineas.map((linea) =>
    crearDiagnostico({
      severidad: 'advertencia',
      categoria: 'perfil_bd',
      titulo: 'Nombre de perfil distinto al catálogo',
      detalle: linea.replace(/^\u2022\s*/, '').replace(/^•\s*/, '').trim(),
    })
  );
}

export function diagnosticosDesdePerfilesSinExamenes(perfiles: string[]): DiagnosticoImportacion[] {
  return perfiles.map((p) =>
    crearDiagnostico({
      severidad: 'advertencia',
      categoria: 'perfil_sin_examenes',
      titulo: 'Perfil sin exámenes en catálogo',
      detalle: `No hay exámenes activos mapeados para ese tipo EMO: ${p}. Configure en administración (Perfiles EMO) o asigne manualmente en «Ver pacientes».`,
    })
  );
}

export type FalloResolucionPerfilItem = {
  perfilNombre: string;
  emoTipo: string;
  /** Mensaje del servidor o de red al resolver con la sede. */
  errorMsg?: string;
  /** Pacientes cuya fila usa este perfil + tipo EMO. */
  pacientes: string[];
};

/** Fallos al resolver perfil+tipo con la sede del pedido (uno o más avisos por paciente). */
export function diagnosticosDesdeFallosResolucionPerfil(
  fallos: FalloResolucionPerfilItem[]
): DiagnosticoImportacion[] {
  const out: DiagnosticoImportacion[] = [];
  for (const f of fallos) {
    const nombres = f.pacientes.length > 0 ? f.pacientes : ['(fila sin nombre)'];
    for (const nombrePaciente of nombres) {
      const errPart = f.errorMsg ? ` (${f.errorMsg})` : '';
      out.push(
        crearDiagnostico({
          severidad: 'advertencia',
          categoria: 'perfil_no_en_catalogo',
          titulo: `Perfil «${f.perfilNombre}» no encontrado (EMO ${f.emoTipo})`,
          detalle: `Paciente «${nombrePaciente}»: el nombre de perfil «${f.perfilNombre}» con tipo EMO «${f.emoTipo}» no existe en la base de datos${errPart}. Revise el catálogo o asigne exámenes en «Ver pacientes».`,
          nombrePaciente,
        })
      );
    }
  }
  return out;
}

/** Avisos cuando el archivo trae perfil+tipo EMO pero el nombre no coincide con ningún perfil en BD (revisión previa, sin sede). Un aviso por fila/paciente. */
export function diagnosticosPerfilesEmoNoEnCatalogo(
  r: ResultadoParseoEmpleados,
  perfiles: PerfilNombreRow[]
): DiagnosticoImportacion[] {
  const out: DiagnosticoImportacion[] = [];
  for (const e of r.empleados) {
    if (!e.perfil_nombre || !e.emo_tipo) continue;
    const perfil = String(e.perfil_nombre).trim();
    const tipo = String(e.emo_tipo).trim().toUpperCase();
    if (!perfil || !tipo) continue;
    if (perfilNombreResuelveEnCatalogo(perfiles, perfil)) continue;
    out.push(
      crearDiagnostico({
        severidad: 'advertencia',
        categoria: 'perfil_no_en_catalogo',
        titulo: `Perfil «${perfil}» no encontrado (EMO ${tipo})`,
        detalle: `Paciente «${e.nombre_completo}»: el nombre de perfil «${perfil}» con tipo EMO «${tipo}» no existe en la base de datos. Cree el perfil en administración o corrija el archivo; en el pedido podrá asignar exámenes manualmente en «Ver pacientes».`,
        nombrePaciente: e.nombre_completo,
        dni: e.dni,
      })
    );
  }
  return out;
}

export function diagnosticoPerfilModalNombreDistinto(
  res: {
    nombre_perfil_bd?: string;
    coincidencia_laxa?: boolean;
    texto_distinto_de_bd?: boolean;
  },
  solicitado: string
): DiagnosticoImportacion | null {
  if (!res.coincidencia_laxa && !res.texto_distinto_de_bd) return null;
  const bd = res.nombre_perfil_bd ?? '—';
  const detalle =
    res.coincidencia_laxa && res.texto_distinto_de_bd
      ? `Lo indicado («${solicitado}») se resolvió al perfil «${bd}». Coincidió por comparación sin espacios y el texto dista del nombre en la base de datos.`
      : res.coincidencia_laxa
        ? `Lo indicado («${solicitado}») se resolvió al perfil «${bd}». Coincidió solo al ignorar espacios entre caracteres.`
        : `Lo indicado («${solicitado}») se resolvió al perfil «${bd}». El texto no coincide exactamente con el nombre en la base de datos.`;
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
  return items.map((it) => {
    const codigo = it.codigoVerificacion ? ` (código verificación: ${it.codigoVerificacion})` : '';
    return crearDiagnostico({
      severidad: 'error',
      categoria: 'reniec_dni_no_coincide',
      titulo: 'RENIEC: DNI no coincide con nombre',
      detalle:
        it.motivo === 'formato_dni'
          ? `DNI ${it.dni}: El DNI no tiene 8 dígitos. Revise el DNI del paciente en el archivo.`
          : it.okReniec
            ? `DNI ${it.dni}: Archivo («${it.nombreArchivo}») vs RENIEC («${it.nombreReniec}»)${codigo}. Revise el DNI del paciente en el archivo.`
            : `DNI ${it.dni}: No se pudo obtener una respuesta legible de RENIEC con ese DNI. Revise el DNI del paciente en el archivo.`,
      nombrePaciente: it.nombreArchivo,
      dni: it.dni,
    });
  });
}

export function diagnosticosDesdeExamenesAdicionalesNoEncontrados(nombres: string[]): DiagnosticoImportacion[] {
  return nombres.map((nom) =>
    crearDiagnostico({
      severidad: 'error',
      categoria: 'examen_adicional_no_encontrado',
      titulo: 'Examen adicional no encontrado en catálogo',
      detalle: `El examen adicional «${nom}» no coincide con ningún examen activo en la base de datos (se compara ignorando mayúsculas/minúsculas y espacios). Revise «Ver pacientes» y asigne manualmente.`,
    })
  );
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
