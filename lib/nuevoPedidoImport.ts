/**
 * Conversión de empleados parseados (archivo) → modelo NuevoPedido.
 * Resuelve perfiles vía API y adicionales contra el catálogo de la sede (matriz + búsqueda).
 */

import type { EmoTipo as EmoTipoApi } from '@/hooks/useEmoPerfiles';
import type { MatrizResponse } from '@/hooks/usePrecios';
import { normalizarTextoExamenImport } from '@/utils/parseEmpleadosFile';
import type { EmoTipo, PacienteImportado, ResumenImportacion } from './nuevoPedidoModel';
import {
  candidatosBusquedaExamenDesdeTexto,
  elegirExamenCatalogoParaImport,
  type ExamenBusquedaRow,
} from './resolverExamenesAdicionalesImport';

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

export type EmpleadoImportInput = {
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  perfil_nombre?: string;
  emo_tipo?: string;
  nombres_examenes?: string[];
};

/** Aplana la matriz de precios de la sede a filas únicas por examen_id. */
export function catalogoDesdeMatriz(matriz: MatrizResponse): ExamenBusquedaRow[] {
  const byId = new Map<number, ExamenBusquedaRow>();
  for (const lista of Object.values(matriz.matriz ?? {})) {
    for (const a of lista) {
      if (!byId.has(a.examen_id)) {
        byId.set(a.examen_id, {
          examen_id: a.examen_id,
          nombre_examen: a.nombre_examen,
          precio: Number(a.precio_aplicable ?? a.precio_lista ?? 0),
        });
      }
    }
  }
  return [...byId.values()];
}

function filtrarCatalogoPorConsulta(catalogo: ExamenBusquedaRow[], query: string): ExamenBusquedaRow[] {
  const tokens = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return [];
  return catalogo.filter((r) => {
    const n = r.nombre_examen
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '');
    return tokens.every((t) => n.includes(t));
  });
}

/** Resuelve un nombre de examen del archivo contra un catálogo en memoria. */
export function resolverTextoExamenEnCatalogoLocal(
  texto: string,
  catalogo: ExamenBusquedaRow[]
): ExamenBusquedaRow | null {
  const t = (texto ?? '').trim();
  if (!t || catalogo.length === 0) return null;

  let elegido = elegirExamenCatalogoParaImport(t, catalogo);
  if (elegido) return elegido;

  for (const q of candidatosBusquedaExamenDesdeTexto(t)) {
    const filtrados = filtrarCatalogoPorConsulta(catalogo, q);
    if (filtrados.length === 0) continue;
    elegido = elegirExamenCatalogoParaImport(t, filtrados);
    if (elegido) return elegido;
  }
  return null;
}

export async function resolverTextoExamenEnCatalogo(
  texto: string,
  sedeId: number,
  numPacientes: number,
  catalogoLocal: ExamenBusquedaRow[],
  buscarExamenes: (
    sedeId: number,
    query: string,
    numPacientes?: number
  ) => Promise<Array<{ examen_id: number; nombre_examen: string; precio?: number }>>,
  cache: Map<string, ExamenBusquedaRow | null>
): Promise<ExamenBusquedaRow | null> {
  const key = normalizarTextoExamenImport(texto);
  if (!texto.trim()) return null;
  if (cache.has(key)) return cache.get(key) ?? null;

  let elegido = resolverTextoExamenEnCatalogoLocal(texto, catalogoLocal);

  if (!elegido) {
    for (const q of candidatosBusquedaExamenDesdeTexto(texto)) {
      const res = await buscarExamenes(sedeId, q, numPacientes);
      const filas: ExamenBusquedaRow[] = res.map((r) => ({
        examen_id: r.examen_id,
        nombre_examen: r.nombre_examen,
        precio: Number(r.precio ?? 0),
      }));
      if (filas.length === 0) continue;
      elegido = elegirExamenCatalogoParaImport(texto, filas);
      if (elegido) break;
    }
  }

  cache.set(key, elegido);
  return elegido;
}

export type ResolveEmoPerfilFn = (params: {
  perfilNombre: string;
  emoTipo: EmoTipoApi;
  sedeId: number;
}) => Promise<{
  perfil_id: number;
  tipo_emo: EmoTipoApi;
  examenes: Array<{ examen_id: number; nombre_examen: string; precio?: number }>;
  nombre_perfil_bd?: string;
}>;

export type BuscarExamenesFn = (
  sedeId: number,
  query: string,
  numPacientes?: number
) => Promise<Array<{ examen_id: number; nombre_examen: string; precio?: number }>>;

/**
 * Convierte empleados parseados del archivo al modelo de nuevo pedido.
 *
 * Algoritmo:
 *   1) Resolver perfil → exámenes con origen `perfil`.
 *   2) Resolver cada nombre en `nombres_examenes` contra catálogo (matriz local + API).
 *   3) `cargarDesdeImportacion` ignora adicionales que ya estén en el perfil.
 */
export async function convertirImportacionAModelo(
  empleados: EmpleadoImportInput[],
  sedeId: number,
  catalogoLocal: ExamenBusquedaRow[],
  resolveEmoPerfil: ResolveEmoPerfilFn,
  buscarExamenes: BuscarExamenesFn
): Promise<{
  importados: PacienteImportado[];
  noResueltos: ResumenImportacion['adicionales_no_resueltos'];
}> {
  const cachePerfil = new Map<
    string,
    {
      perfil_id: number;
      perfil_nombre: string;
      emo_tipo: EmoTipo;
      examenes: Array<{ examen_id: number; nombre: string; precio: number }>;
    }
  >();

  const resolverPerfil = async (perfilNombre: string, emoTipoStr: string) => {
    const emoTipo = String(emoTipoStr || '').trim().toUpperCase() as EmoTipo;
    if (!perfilNombre.trim() || !TIPOS_EMO.includes(emoTipo)) return null;
    const k = `${perfilNombre.trim().toLowerCase()}|${emoTipo}`;
    if (cachePerfil.has(k)) return cachePerfil.get(k)!;
    try {
      const res = await resolveEmoPerfil({
        perfilNombre: perfilNombre.trim(),
        emoTipo,
        sedeId,
      });
      const payload = {
        perfil_id: res.perfil_id,
        perfil_nombre: res.nombre_perfil_bd?.trim() || perfilNombre.trim(),
        emo_tipo: emoTipo,
        examenes: (res.examenes ?? []).map((ex) => ({
          examen_id: ex.examen_id,
          nombre: ex.nombre_examen,
          precio: Number(ex.precio ?? 0),
        })),
      };
      cachePerfil.set(k, payload);
      return payload;
    } catch {
      return null;
    }
  };

  const out: PacienteImportado[] = [];
  const noResueltos: ResumenImportacion['adicionales_no_resueltos'] = [];
  const cacheExamenes = new Map<string, ExamenBusquedaRow | null>();
  const numPacientes = empleados.length;

  for (const e of empleados) {
    const perfil =
      e.perfil_nombre && e.emo_tipo ? await resolverPerfil(e.perfil_nombre, e.emo_tipo) : null;

    const adicionales: Array<{ examen_id: number; nombre: string; precio: number }> = [];
    const nombresAdicionalesArchivo = e.nombres_examenes ?? [];

    for (const nom of nombresAdicionalesArchivo) {
      const resolved = await resolverTextoExamenEnCatalogo(
        nom,
        sedeId,
        numPacientes,
        catalogoLocal,
        buscarExamenes,
        cacheExamenes
      );
      if (resolved) {
        adicionales.push({
          examen_id: resolved.examen_id,
          nombre: resolved.nombre_examen,
          precio: Number(resolved.precio ?? 0),
        });
      } else {
        noResueltos.push({ paciente_nombre: e.nombre_completo, nombre_archivo: nom });
      }
    }

    out.push({
      dni: e.dni,
      nombre_completo: e.nombre_completo,
      cargo: e.cargo,
      area: e.area,
      perfil: perfil ?? undefined,
      adicionales,
    });
  }

  return { importados: out, noResueltos };
}
