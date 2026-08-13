/**
 * Tests de **independencia del orden de columnas** para `parseEmpleadosFile`
 * y `crearVistaPreviaImportacion`.
 *
 * El parser detecta columnas por nombre (DNI, Nombre, Perfil, EMO, Cargo,
 * Área, Examen, Precio…), por lo que el archivo debe parsearse correctamente
 * sin importar el orden en que vengan las columnas.
 *
 * Cada test:
 *  1. Define un conjunto canónico de filas (data por DNI).
 *  2. Genera N órdenes distintos del mismo conjunto de columnas.
 *  3. Corre el pipeline completo (vista previa → mapeo sugerido → parseo).
 *  4. Verifica que TODAS las permutaciones producen el mismo resultado lógico.
 *
 * No hay nada hardcodeado: los DNIs, nombres y perfiles son fijos en el
 * test, las permutaciones se generan programáticamente y se validan con
 * comparación canónica por DNI.
 */
import { describe, expect, it } from 'vitest';
import {
  crearVistaPreviaImportacion,
  parseEmpleadosFile,
  type CampoMapeo,
  type EmpleadoParseado,
} from '@/utils/parseEmpleadosFile';

/* ─────────────────────────────── utilidades ────────────────────────────── */

type ColumnaSpec = {
  /** Encabezado tal cual aparece en el archivo. */
  header: string;
  /** Función que devuelve el valor de la celda para una fila dada. */
  getValor: (fila: FilaTest) => string;
};

interface FilaTest {
  dni: string;
  nombre: string;
  perfil?: string;
  emoTipo?: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';
  cargo?: string;
  area?: string;
  examenes?: string[];
  precioTotal?: number;
}

/**
 * Construye un TSV con encabezados + filas según `columnas` en el orden dado.
 * No agrega líneas previas: el encabezado es la primera fila.
 */
function construirTsv(columnas: ColumnaSpec[], filas: FilaTest[]): string {
  const lineas: string[] = [];
  lineas.push(columnas.map((c) => c.header).join('\t'));
  for (const fila of filas) {
    lineas.push(columnas.map((c) => c.getValor(fila)).join('\t'));
  }
  return lineas.join('\n');
}

/**
 * Pipeline completo: vista previa → mapeo sugerido → parseo.
 * Igual al que usa la UI cuando el usuario sube un archivo y acepta las
 * sugerencias por defecto.
 */
function correrPipeline(tsv: string): {
  vistaOk: boolean;
  encabezados: string[];
  sugerencias: CampoMapeo[];
  empleados: EmpleadoParseado[];
  mensajeVista: string;
} {
  const vista = crearVistaPreviaImportacion(tsv);
  if (!vista.ok) {
    return {
      vistaOk: false,
      encabezados: [],
      sugerencias: [],
      empleados: [],
      mensajeVista: vista.mensaje,
    };
  }

  const mapeo: Record<number, CampoMapeo> = {};
  vista.encabezados.forEach((_, j) => {
    mapeo[j] = vista.sugerencias[j] ?? 'ignorar';
  });

  const r = parseEmpleadosFile(tsv, {
    mapeoPorColumna: mapeo,
    filaEncabezadoEnLineasNoVacias: vista.filaEncabezadoEnLineasNoVacias,
    fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente,
    encabezadosVistaPrevia: vista.encabezados,
    colIndicesOrdenVistaPrevia: vista.colIndicesOrden ?? null,
  });

  return {
    vistaOk: true,
    encabezados: vista.encabezados,
    sugerencias: vista.sugerencias,
    empleados: r.empleados,
    mensajeVista: '',
  };
}

/** Genera N órdenes deterministas pero diferentes de un array. */
function permutacionesDe<T>(arr: T[], maxPerms = 5): T[][] {
  if (arr.length <= 1) return [arr.slice()];
  const out: T[][] = [];
  out.push(arr.slice()); // identidad
  out.push(arr.slice().reverse());
  // Rotaciones de varias longitudes
  for (let k = 1; k < arr.length && out.length < maxPerms; k++) {
    out.push([...arr.slice(k), ...arr.slice(0, k)]);
  }
  // Intercalado par/impar
  if (out.length < maxPerms) {
    const pares = arr.filter((_, i) => i % 2 === 0);
    const impares = arr.filter((_, i) => i % 2 === 1);
    out.push([...impares, ...pares]);
  }
  return out.slice(0, maxPerms);
}

/* ═══════════════════════════════════════════════════════════════════════════
 *  Caso A — Formato EMO con 4 columnas PREOC/ANUAL/RETIRO/VISITA
 * ═══════════════════════════════════════════════════════════════════════════ */

describe('parseEmpleadosFile · independencia de orden — EMO con 4 columnas tipo', () => {
  const filas: FilaTest[] = [
    { dni: '40000001', nombre: 'JUAN PÉREZ',        perfil: 'ADMINISTRATIVO', emoTipo: 'PREOC',  cargo: 'Asistente', area: 'Logística' },
    { dni: '40000002', nombre: 'MARÍA QUISPE',      perfil: 'CONDUCTOR',      emoTipo: 'ANUAL',  cargo: 'Chofer',    area: 'Operaciones' },
    { dni: '40000003', nombre: 'CARLOS RAMÍREZ',    perfil: 'OPERARIO',       emoTipo: 'RETIRO', cargo: 'Operario',  area: 'Planta' },
    { dni: '40000004', nombre: 'LUCÍA MENDOZA',     perfil: 'ADMINISTRATIVO', emoTipo: 'VISITA', cargo: 'Gerente',   area: 'Gerencia' },
    { dni: '40000005', nombre: 'PEDRO TORRES',      perfil: 'CONDUCTOR',      emoTipo: 'PREOC',  cargo: 'Chofer',    area: 'Operaciones' },
  ];

  const todasLasColumnas: ColumnaSpec[] = [
    { header: 'DNI',                getValor: (f) => f.dni },
    { header: 'Nombres Completos',  getValor: (f) => f.nombre },
    { header: 'Perfil',             getValor: (f) => f.perfil ?? '' },
    { header: 'PREOC',              getValor: (f) => (f.emoTipo === 'PREOC'  ? 'x' : '') },
    { header: 'ANUAL',              getValor: (f) => (f.emoTipo === 'ANUAL'  ? 'x' : '') },
    { header: 'RETIRO',             getValor: (f) => (f.emoTipo === 'RETIRO' ? 'x' : '') },
    { header: 'VISITA',             getValor: (f) => (f.emoTipo === 'VISITA' ? 'x' : '') },
    { header: 'Puesto de trabajo',  getValor: (f) => f.cargo ?? '' },
    { header: 'Área',               getValor: (f) => f.area ?? '' },
  ];

  const ordenes = permutacionesDe(todasLasColumnas, 5);

  for (let idx = 0; idx < ordenes.length; idx++) {
    const cols = ordenes[idx];
    const etiqueta = cols.map((c) => c.header).join(' · ');

    it(`orden #${idx + 1} → parsea todas las filas correctamente`, () => {
      const tsv = construirTsv(cols, filas);
      const r = correrPipeline(tsv);

      expect(r.vistaOk, `vista previa falló: ${r.mensajeVista}\norden: ${etiqueta}`).toBe(true);
      expect(r.empleados.length, `cantidad de empleados (orden: ${etiqueta})`).toBe(filas.length);

      const porDni = new Map(r.empleados.map((e) => [e.dni, e]));
      for (const fila of filas) {
        const e = porDni.get(fila.dni);
        expect(e, `falta empleado DNI ${fila.dni} (orden: ${etiqueta})`).toBeDefined();
        if (!e) continue;
        expect(e.nombre_completo.toUpperCase(), `nombre incorrecto (orden: ${etiqueta})`).toBe(
          fila.nombre.toUpperCase()
        );
        expect(e.perfil_nombre?.toUpperCase(), `perfil incorrecto (orden: ${etiqueta})`).toBe(
          fila.perfil!.toUpperCase()
        );
        expect(e.emo_tipo, `tipo EMO incorrecto para ${fila.dni} (orden: ${etiqueta})`).toBe(
          fila.emoTipo
        );
        // cargo y area son opcionales en el resultado, pero si vienen deben coincidir
        if (e.cargo) expect(e.cargo.toUpperCase()).toBe(fila.cargo!.toUpperCase());
        if (e.area) expect(e.area.toUpperCase()).toBe(fila.area!.toUpperCase());
      }
    });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════
 *  Caso B — Formato EMO con UNA columna "Tipo EMO" en texto
 * ═══════════════════════════════════════════════════════════════════════════ */

describe('parseEmpleadosFile · independencia de orden — EMO con columna "Tipo EMO" en texto', () => {
  const filas: FilaTest[] = [
    { dni: '40000010', nombre: 'ANA TORRES',  perfil: 'ADMINISTRATIVO', emoTipo: 'PREOC',  cargo: 'Recepcionista' },
    { dni: '40000011', nombre: 'LUIS GARCÍA', perfil: 'CONDUCTOR',      emoTipo: 'ANUAL',  cargo: 'Conductor' },
    { dni: '40000012', nombre: 'SOFÍA RUIZ',  perfil: 'OPERARIO',       emoTipo: 'RETIRO', cargo: 'Operario' },
    { dni: '40000013', nombre: 'MARCO DÍAZ',  perfil: 'ADMINISTRATIVO', emoTipo: 'VISITA', cargo: 'Asistente' },
  ];

  const columnas: ColumnaSpec[] = [
    { header: 'DNI',           getValor: (f) => f.dni },
    { header: 'Nombre',        getValor: (f) => f.nombre },
    { header: 'Perfil',        getValor: (f) => f.perfil ?? '' },
    { header: 'Tipo EMO',      getValor: (f) => f.emoTipo ?? '' },
    { header: 'Cargo',         getValor: (f) => f.cargo ?? '' },
  ];

  const ordenes = permutacionesDe(columnas, 5);

  for (let idx = 0; idx < ordenes.length; idx++) {
    const cols = ordenes[idx];
    const etiqueta = cols.map((c) => c.header).join(' · ');

    it(`orden #${idx + 1} → reconoce Tipo EMO en cualquier posición`, () => {
      const tsv = construirTsv(cols, filas);
      const r = correrPipeline(tsv);

      expect(r.vistaOk, `vista previa falló: ${r.mensajeVista}\norden: ${etiqueta}`).toBe(true);
      expect(r.empleados.length, `cantidad de empleados (orden: ${etiqueta})`).toBe(filas.length);

      const porDni = new Map(r.empleados.map((e) => [e.dni, e]));
      for (const fila of filas) {
        const e = porDni.get(fila.dni);
        expect(e, `falta DNI ${fila.dni} (orden: ${etiqueta})`).toBeDefined();
        if (!e) continue;
        expect(e.nombre_completo.toUpperCase()).toBe(fila.nombre.toUpperCase());
        expect(e.perfil_nombre?.toUpperCase()).toBe(fila.perfil!.toUpperCase());
        expect(e.emo_tipo).toBe(fila.emoTipo);
      }
    });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════
 *  Caso C — Formato simple (sin EMO): DNI, Nombre, Cargo, Área
 * ═══════════════════════════════════════════════════════════════════════════ */

describe('parseEmpleadosFile · independencia de orden — formato simple sin EMO', () => {
  const filas: FilaTest[] = [
    { dni: '40000020', nombre: 'CARMEN AGUILAR', cargo: 'Gerente',   area: 'Administración' },
    { dni: '40000021', nombre: 'JORGE MENDOZA',  cargo: 'Asistente', area: 'Logística' },
    { dni: '40000022', nombre: 'PATRICIA VEGA',  cargo: 'Operaria',  area: 'Planta' },
    { dni: '40000023', nombre: 'RICARDO FLORES', cargo: 'Supervisor',area: 'Producción' },
  ];

  const columnas: ColumnaSpec[] = [
    { header: 'Documento', getValor: (f) => f.dni },
    { header: 'Nombres y Apellidos', getValor: (f) => f.nombre },
    { header: 'Cargo', getValor: (f) => f.cargo ?? '' },
    { header: 'Área', getValor: (f) => f.area ?? '' },
  ];

  const ordenes = permutacionesDe(columnas, 5);

  for (let idx = 0; idx < ordenes.length; idx++) {
    const cols = ordenes[idx];
    const etiqueta = cols.map((c) => c.header).join(' · ');

    it(`orden #${idx + 1} → reconoce DNI/Nombre/Cargo/Área en cualquier posición`, () => {
      const tsv = construirTsv(cols, filas);
      const r = correrPipeline(tsv);

      expect(r.vistaOk, `vista previa falló: ${r.mensajeVista}\norden: ${etiqueta}`).toBe(true);
      expect(r.empleados.length, `cantidad (orden: ${etiqueta})`).toBe(filas.length);

      const porDni = new Map(r.empleados.map((e) => [e.dni, e]));
      for (const fila of filas) {
        const e = porDni.get(fila.dni);
        expect(e, `falta DNI ${fila.dni} (orden: ${etiqueta})`).toBeDefined();
        if (!e) continue;
        expect(e.nombre_completo.toUpperCase()).toBe(fila.nombre.toUpperCase());
        expect(e.cargo?.toUpperCase()).toBe(fila.cargo!.toUpperCase());
        expect(e.area?.toUpperCase()).toBe(fila.area!.toUpperCase());
      }
    });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════
 *  Caso D — Sugerencias automáticas (vista previa) por columna
 * ═══════════════════════════════════════════════════════════════════════════ */

describe('crearVistaPreviaImportacion · sugiere el mapeo correcto independientemente del orden', () => {
  const filas: FilaTest[] = [
    { dni: '40000030', nombre: 'JUAN PÉREZ',   perfil: 'ADMINISTRATIVO', emoTipo: 'PREOC',  cargo: 'Asistente', area: 'Logística' },
    { dni: '40000031', nombre: 'MARÍA QUISPE', perfil: 'CONDUCTOR',      emoTipo: 'ANUAL',  cargo: 'Chofer',    area: 'Operaciones' },
    { dni: '40000032', nombre: 'CARLOS LÓPEZ', perfil: 'OPERARIO',       emoTipo: 'RETIRO', cargo: 'Operario',  area: 'Planta' },
  ];

  const columnasYCampoEsperado: { header: string; getValor: (f: FilaTest) => string; campoEsperado: CampoMapeo }[] = [
    { header: 'DNI',              getValor: (f) => f.dni,                                campoEsperado: 'dni' },
    { header: 'Nombre Completo',  getValor: (f) => f.nombre,                              campoEsperado: 'nombre_completo' },
    { header: 'Perfil',           getValor: (f) => f.perfil ?? '',                        campoEsperado: 'perfil' },
    { header: 'PREOC',            getValor: (f) => (f.emoTipo === 'PREOC' ? 'x' : ''),   campoEsperado: 'emo_preoc' },
    { header: 'ANUAL',            getValor: (f) => (f.emoTipo === 'ANUAL' ? 'x' : ''),   campoEsperado: 'emo_anual' },
    { header: 'RETIRO',           getValor: (f) => (f.emoTipo === 'RETIRO' ? 'x' : ''),  campoEsperado: 'emo_retiro' },
    { header: 'VISITA',           getValor: (f) => (f.emoTipo === 'VISITA' ? 'x' : ''),  campoEsperado: 'emo_visita' },
    { header: 'Cargo',            getValor: (f) => f.cargo ?? '',                         campoEsperado: 'cargo' },
    { header: 'Área',             getValor: (f) => f.area ?? '',                          campoEsperado: 'area' },
  ];

  const ordenes = permutacionesDe(columnasYCampoEsperado, 4);

  for (let idx = 0; idx < ordenes.length; idx++) {
    const cols = ordenes[idx];
    const etiqueta = cols.map((c) => c.header).join(' · ');

    it(`orden #${idx + 1} → cada columna recibe su sugerencia correcta`, () => {
      const tsv = construirTsv(cols, filas);
      const vista = crearVistaPreviaImportacion(tsv);
      expect(vista.ok, `vista previa falló (orden: ${etiqueta}): ${vista.ok ? '' : vista.mensaje}`).toBe(true);
      if (!vista.ok) return;

      // Para cada columna, su sugerencia debe coincidir con el campo esperado por su header.
      for (let j = 0; j < vista.encabezados.length; j++) {
        const headerActual = vista.encabezados[j];
        // Buscar la spec correspondiente al header (la vista podría colapsar duplicados).
        const spec = cols.find((c) => c.header.toUpperCase() === headerActual.toUpperCase());
        if (!spec) continue;
        const sugerida = vista.sugerencias[j];
        expect(
          sugerida,
          `columna «${headerActual}» (orden: ${etiqueta}) esperaba ${spec.campoEsperado}, recibió ${sugerida}`
        ).toBe(spec.campoEsperado);
      }
    });
  }
});

/* ═══════════════════════════════════════════════════════════════════════════
 *  Caso E — Consistencia: misma data, distintos órdenes → misma salida lógica
 * ═══════════════════════════════════════════════════════════════════════════ */

describe('parseEmpleadosFile · permutar columnas no cambia la salida lógica', () => {
  const filas: FilaTest[] = [
    { dni: '40000040', nombre: 'EMPLEADO UNO',    perfil: 'PERFIL A', emoTipo: 'PREOC',  cargo: 'Cargo 1', area: 'Área 1' },
    { dni: '40000041', nombre: 'EMPLEADO DOS',    perfil: 'PERFIL B', emoTipo: 'ANUAL',  cargo: 'Cargo 2', area: 'Área 2' },
    { dni: '40000042', nombre: 'EMPLEADO TRES',   perfil: 'PERFIL C', emoTipo: 'RETIRO', cargo: 'Cargo 3', area: 'Área 3' },
    { dni: '40000043', nombre: 'EMPLEADO CUATRO', perfil: 'PERFIL A', emoTipo: 'VISITA', cargo: 'Cargo 4', area: 'Área 4' },
  ];

  const columnas: ColumnaSpec[] = [
    { header: 'DNI', getValor: (f) => f.dni },
    { header: 'Nombre', getValor: (f) => f.nombre },
    { header: 'Perfil', getValor: (f) => f.perfil ?? '' },
    { header: 'PREOC',  getValor: (f) => (f.emoTipo === 'PREOC'  ? 'x' : '') },
    { header: 'ANUAL',  getValor: (f) => (f.emoTipo === 'ANUAL'  ? 'x' : '') },
    { header: 'RETIRO', getValor: (f) => (f.emoTipo === 'RETIRO' ? 'x' : '') },
    { header: 'VISITA', getValor: (f) => (f.emoTipo === 'VISITA' ? 'x' : '') },
    { header: 'Cargo',  getValor: (f) => f.cargo ?? '' },
    { header: 'Área',   getValor: (f) => f.area ?? '' },
  ];

  it('todas las permutaciones producen el mismo conjunto canónico por DNI', () => {
    const ordenes = permutacionesDe(columnas, 5);

    const canonicos: Array<Record<string, { perfil: string; emo: string; nombre: string; cargo: string; area: string }>> = [];

    for (const cols of ordenes) {
      const tsv = construirTsv(cols, filas);
      const r = correrPipeline(tsv);
      expect(r.vistaOk, `vista previa falló para orden: ${cols.map((c) => c.header).join(' · ')}`).toBe(true);
      expect(r.empleados.length).toBe(filas.length);

      const canon: Record<string, { perfil: string; emo: string; nombre: string; cargo: string; area: string }> = {};
      for (const e of r.empleados) {
        canon[e.dni] = {
          perfil: (e.perfil_nombre ?? '').toUpperCase().trim(),
          emo: (e.emo_tipo ?? '').toUpperCase().trim(),
          nombre: (e.nombre_completo ?? '').toUpperCase().trim(),
          cargo: (e.cargo ?? '').toUpperCase().trim(),
          area: (e.area ?? '').toUpperCase().trim(),
        };
      }
      canonicos.push(canon);
    }

    // Todas las canonizaciones deben ser idénticas a la primera.
    const referencia = canonicos[0];
    for (let i = 1; i < canonicos.length; i++) {
      expect(canonicos[i], `permutación #${i + 1} difiere de la #1`).toEqual(referencia);
    }
  });
});
