/**
 * Constructor del "parseo" que acompaña a un BORRADOR DE COTIZACIÓN.
 *
 * A partir de un `ArchivoProtocoloPreview` (el mismo que produce
 * `useProtocoloImporter`), extrae la lista de perfiles y exámenes, los
 * resuelve contra la base de datos por nombre (SIN sede — usamos el
 * endpoint dedicado `/api/borradores-cotizacion/resolver-nombres`) y
 * empaqueta un JSON pequeño listo para persistir en S3 junto al archivo
 * original.
 *
 * Precios (siguiendo la política del usuario):
 *   - Se PRIORIZA el precio del archivo cuando está presente.
 *   - Si no aparece → 0 (el vendedor lo ajustará al adjuntar a un pedido).
 *
 * Estados de matching:
 *   - `matched: true`  → tiene `perfil_id` o `examen_id` de la BD.
 *   - `matched: false` → se mantiene el ítem con advertencia; NO se puede
 *      adjuntar el borrador a un pedido hasta que TODOS estén matcheados.
 */

import type { ArchivoProtocoloPreview } from '@/hooks/useProtocoloImporter';
import type { PdfPerfilTabla } from '@/services/api';
import { api } from '@/services/api';
import {
  extraerPerfilesProtocoloCotizacion,
  type PerfilProtocoloPropuesto,
} from '@/lib/extraerPerfilesProtocoloCotizacion';
import type { CondicionesItemPerfil } from '@/lib/condicionesPerfil';
import {
  inferirCondicionesDesdePerfil,
  normalizarCondicionesItem,
} from '@/lib/condicionesPerfil';

export type BorradorItemExamen = {
  nombre_archivo: string;
  precio_archivo: number;
  matched: boolean;
  examen_id: number | null;
  nombre_bd: string | null;
  /** Categoría del catálogo (Laboratorio, Audiometría, …) o del archivo. */
  categoria_nombre?: string | null;
  /** Categoría/evaluación tal como vino del Excel (DESCRIPCIÓN GENERAL). */
  evaluacion_origen?: string | null;
};

export type BorradorItemPerfil = {
  tipo_item: 'PERFIL';
  nombre_archivo: string;
  tipo_emo: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null;
  cantidad: number;
  precio_archivo: number;
  matched: boolean;
  perfil_id: number | null;
  nombre_bd: string | null;
  examenes: BorradorItemExamen[];
  /**
   * Condicionales de ESTE ítem de perfil en la propuesta (no del catálogo).
   * Aisladas por ítem: no se comparten entre perfiles con el mismo nombre/id.
   */
  condiciones?: CondicionesItemPerfil;
};

export type BorradorItemExamenSuelto = {
  tipo_item: 'EXAMEN';
  nombre_archivo: string;
  cantidad: number;
  precio_archivo: number;
  matched: boolean;
  examen_id: number | null;
  nombre_bd: string | null;
};

export type BorradorItem = BorradorItemPerfil | BorradorItemExamenSuelto;

export type BorradorParseo = {
  version: 1;
  /** Se completa por el backend al persistir. En cliente puede ir vacío. */
  id?: string;
  nombre_archivo?: string;
  mime_type?: string;
  tamano_bytes?: number;
  s3_key_original?: string;
  subido_at?: string;
  updated_at?: string;
  /**
   * Empresa a la que pertenece esta propuesta. Puede quedar en null hasta
   * que el vendedor la asigne desde el listado o al guardar la plantilla.
   */
  empresa_id?: number | null;
  empresa_nombre?: string | null;
  /** RUC de la empresa vinculada (para export Excel GF, fila 3). */
  empresa_ruc?: string | null;
  items: BorradorItem[];
  resumen: {
    perfiles_total: number;
    perfiles_matched: number;
    perfiles_unmatched_nombres: string[];
    examenes_total: number;
    examenes_matched: number;
    examenes_unmatched_nombres: string[];
    puede_adjuntar: boolean;
  };
};

/* -------------------------------------------------------------------------- */
/* Extracción de perfiles desde el preview                                    */
/* -------------------------------------------------------------------------- */

/** Convierte una tabla de PDF a una lista de perfiles. Muy conservador. */
function extraerPerfilesDesdePdfTablas(_tables: PdfPerfilTabla[]): PerfilProtocoloPropuesto[] {
  // Los PDFs de cotización actualmente NO tienen un extractor de perfiles
  // estructurado. Devolvemos vacío para que el usuario reciba una advertencia
  // clara ("no se detectaron perfiles"). En un iterativo futuro se podría
  // reutilizar `extraerPerfilesProtocoloPdf` cuando exista.
  return [];
}

function perfilesDesdePreview(preview: ArchivoProtocoloPreview): PerfilProtocoloPropuesto[] {
  if (preview.kind === 'excel') {
    // Si el importer hizo fallback a OCR, esos perfiles tienen prioridad.
    if (preview.perfilesOcr && preview.perfilesOcr.length > 0) return preview.perfilesOcr;
    return extraerPerfilesProtocoloCotizacion(preview.sheets);
  }
  return extraerPerfilesDesdePdfTablas(preview.tables);
}

/* -------------------------------------------------------------------------- */
/* Resolución contra BD                                                       */
/* -------------------------------------------------------------------------- */

type ResolveResponse = {
  perfiles: Array<
    | { matched: true; perfil_id: number; nombre_bd: string; tipo_emo: string; coincidencia_laxa?: boolean }
    | { matched: false; reason: string; perfil_id?: number; nombre_bd?: string; tipo_emo?: string }
  >;
  examenes: Array<
    | {
        matched: true;
        examen_id: number;
        nombre_bd: string;
        categoria_nombre?: string | null;
        coincidencia_laxa?: boolean;
      }
    | { matched: false; reason: string }
  >;
};

async function resolverNombresContraBd(
  perfiles: Array<{ nombre: string; tipo_emo: string | null }>,
  examenes: string[],
  token: string
): Promise<ResolveResponse> {
  return api.request<ResolveResponse>('/api/borradores-cotizacion/resolver-nombres', {
    method: 'POST',
    body: { perfiles, examenes },
    token,
  });
}

/* -------------------------------------------------------------------------- */
/* Construcción del parseo                                                    */
/* -------------------------------------------------------------------------- */

function normalizePrecioArchivo(v: number | null | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Precio del perfil = suma de precios de sus exámenes (no se edita aparte). */
export function sumaPreciosExamenesPerfil(
  examenes: Array<{ precio_archivo?: number | null }>
): number {
  const sum = (examenes || []).reduce(
    (acc, ex) => acc + normalizePrecioArchivo(ex.precio_archivo),
    0
  );
  return Math.round(sum * 100) / 100;
}

/** Recalcula `precio_archivo` de cada PERFIL como suma de sus exámenes. */
export function sincronizarPreciosPerfilDesdeExamenes(items: BorradorItem[]): BorradorItem[] {
  return items.map((it) => {
    if (it.tipo_item !== 'PERFIL') return it;
    const perfil = it as BorradorItemPerfil;
    return {
      ...perfil,
      precio_archivo: sumaPreciosExamenesPerfil(perfil.examenes),
    };
  });
}

/**
 * Punto de entrada: recibe el preview del importer y devuelve un
 * `BorradorParseo` listo para subir junto al archivo original.
 *
 * `nombreArchivo` y `mimeType` son metadatos para copiar tal cual.
 */
export async function construirBorradorParseo(opts: {
  preview: ArchivoProtocoloPreview;
  token: string;
  nombreArchivo: string;
  mimeType?: string | null;
  tamanoBytes?: number;
}): Promise<BorradorParseo> {
  const { preview, token, nombreArchivo, mimeType, tamanoBytes } = opts;

  const perfilesLocales = perfilesDesdePreview(preview);

  // Recolectar entradas para el endpoint /resolver-nombres. Usamos dos arrays
  // paralelos por índice para mantener el mapeo simple.
  const perfilesReq = perfilesLocales.map((p) => ({
    nombre: p.nombre,
    tipo_emo: p.tipo_emo ?? null,
  }));

  // Exámenes internos de todos los perfiles + posibles sueltos (por ahora
  // solo consideramos los internos: los "sueltos" no existen en el extractor
  // actual de cotización; si en el futuro los hay, se agregan aquí).
  const nombresExamenesUnicos: string[] = [];
  const indiceExamenPorPerfil: number[][] = [];
  const setNombres = new Map<string, number>(); // nombre normalizado → índice global
  const norm = (s: string) =>
    (s || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  for (const perfil of perfilesLocales) {
    const idxs: number[] = [];
    for (const ex of perfil.examenes) {
      const nombre = (ex.nombre || ex.texto_origen || '').trim();
      if (!nombre) {
        idxs.push(-1);
        continue;
      }
      const key = norm(nombre);
      let idx = setNombres.get(key);
      if (idx == null) {
        idx = nombresExamenesUnicos.length;
        nombresExamenesUnicos.push(nombre);
        setNombres.set(key, idx);
      }
      idxs.push(idx);
    }
    indiceExamenPorPerfil.push(idxs);
  }

  let resolve: ResolveResponse;
  try {
    resolve = await resolverNombresContraBd(perfilesReq, nombresExamenesUnicos, token);
  } catch (err) {
    // Si el endpoint falla, seguimos armando el parseo pero todo queda como
    // "no matched" (el usuario podrá corregirlo desde el detalle).
    console.warn('[borradorCotizacionParseo] resolver-nombres falló:', (err as Error)?.message);
    resolve = {
      perfiles: perfilesReq.map(() => ({ matched: false, reason: 'error_backend' })),
      examenes: nombresExamenesUnicos.map(() => ({ matched: false, reason: 'error_backend' })),
    };
  }

  // Construir items del parseo.
  const items: BorradorItem[] = perfilesLocales.map((perfil, i) => {
    const resP = resolve.perfiles[i];
    const idxsExamenes = indiceExamenPorPerfil[i] ?? [];
    const examenesRaw: BorradorItemExamen[] = perfil.examenes.map((ex, k) => {
      const nombre = (ex.nombre || ex.texto_origen || '').trim();
      const globalIdx = idxsExamenes[k] ?? -1;
      const resE = globalIdx >= 0 ? resolve.examenes[globalIdx] : null;
      const matched = resE?.matched === true;
      const categoriaBd =
        matched && resE.matched ? resE.categoria_nombre || null : null;
      const evaluacionOrigen = (ex.evaluacion_origen || '').trim() || null;
      return {
        nombre_archivo: nombre,
        precio_archivo: normalizePrecioArchivo(ex.precio_archivo ?? ex.precio_base ?? 0),
        matched,
        examen_id: matched && resE.matched ? resE.examen_id : null,
        nombre_bd: matched && resE.matched ? resE.nombre_bd : null,
        categoria_nombre: categoriaBd || evaluacionOrigen,
        evaluacion_origen: evaluacionOrigen,
      };
    });
    // Evitar duplicados de examen dentro del mismo perfil (mismo id o mismo nombre).
    const vistos = new Set<string>();
    const examenes: BorradorItemExamen[] = [];
    for (const ex of examenesRaw) {
      const key =
        ex.examen_id != null && ex.examen_id > 0
          ? `id:${ex.examen_id}`
          : `n:${(ex.nombre_archivo || '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
      if (!key || key === 'n:' || vistos.has(key)) continue;
      vistos.add(key);
      examenes.push(ex);
    }
    const matched = resP?.matched === true;
    const condicionesInferidas = inferirCondicionesDesdePerfil(
      perfil.nombre,
      perfil.notas ?? null,
      perfil.examenes.map((ex) => ex.nombre || ex.texto_origen || '')
    );
    return {
      tipo_item: 'PERFIL',
      nombre_archivo: perfil.nombre,
      tipo_emo: (perfil.tipo_emo as BorradorItemPerfil['tipo_emo']) ?? null,
      // Los perfiles del extractor no traen cantidad explícita: default 1.
      cantidad: 1,
      // Precio del perfil = suma de precios de sus exámenes (no un total aparte).
      precio_archivo: sumaPreciosExamenesPerfil(examenes),
      matched,
      perfil_id: matched && resP.matched ? resP.perfil_id : null,
      nombre_bd: matched && resP.matched ? resP.nombre_bd : null,
      examenes,
      ...(condicionesInferidas.codigos.length > 0 || condicionesInferidas.nota
        ? { condiciones: condicionesInferidas }
        : {}),
    };
  });

  return {
    version: 1,
    nombre_archivo: nombreArchivo,
    mime_type: mimeType || 'application/octet-stream',
    tamano_bytes: Number(tamanoBytes || 0) || 0,
    subido_at: new Date().toISOString(),
    items,
    resumen: recomputarResumenBorrador(items),
  };
}

/** True si todos los exámenes internos de perfiles están vinculados a BD. */
export function examenesInternosCompletos(items: BorradorItem[]): boolean {
  for (const it of items) {
    if (it.tipo_item !== 'PERFIL') continue;
    for (const ex of (it as BorradorItemPerfil).examenes || []) {
      if (!ex.matched || ex.examen_id == null) return false;
    }
  }
  return true;
}

/** Recomputa el resumen a partir de los items actuales (para vincular / crear en BD). */
export function recomputarResumenBorrador(items: BorradorItem[]): BorradorParseo['resumen'] {
  const perfilesTotal = items.filter((x) => x.tipo_item === 'PERFIL').length;
  const perfilesMatched = items.filter(
    (x) => x.tipo_item === 'PERFIL' && x.matched && (x as BorradorItemPerfil).perfil_id
  ).length;
  const perfilesUnmatchedNombres = items
    .filter(
      (x) =>
        x.tipo_item === 'PERFIL' && (!x.matched || !(x as BorradorItemPerfil).perfil_id)
    )
    .map((x) => x.nombre_archivo);
  const examenesTotal = items.filter((x) => x.tipo_item === 'EXAMEN').length;
  const examenesMatched = items.filter(
    (x) => x.tipo_item === 'EXAMEN' && x.matched && (x as BorradorItemExamenSuelto).examen_id
  ).length;
  const examenesUnmatchedNombres = items
    .filter(
      (x) =>
        x.tipo_item === 'EXAMEN' && (!x.matched || !(x as BorradorItemExamenSuelto).examen_id)
    )
    .map((x) => x.nombre_archivo);
  const hayItems = perfilesTotal + examenesTotal > 0;
  return {
    perfiles_total: perfilesTotal,
    perfiles_matched: perfilesMatched,
    perfiles_unmatched_nombres: perfilesUnmatchedNombres,
    examenes_total: examenesTotal,
    examenes_matched: examenesMatched,
    examenes_unmatched_nombres: examenesUnmatchedNombres,
    puede_adjuntar:
      hayItems &&
      perfilesUnmatchedNombres.length === 0 &&
      examenesUnmatchedNombres.length === 0 &&
      examenesInternosCompletos(items),
  };
}

/**
 * Arma un `BorradorParseo` desde ítems construidos a mano en nueva-cotización
 * (sin archivo). Los agrupa por perfil de origen cuando aplica.
 */
export function construirParseoPlantillaManual(opts: {
  items: Array<{
    tipo_item: 'PERFIL' | 'EXAMEN';
    perfil_id?: number | null;
    tipo_emo?: string | null;
    examen_id?: number | null;
    nombre: string;
    cantidad?: number;
    precio_base?: number;
    precio_final?: number;
    perfil_origen_id?: number | null;
    perfil_origen_nombre?: string | null;
    perfil_origen_tipo_emo?: string | null;
    perfil_origen_condiciones?: CondicionesItemPerfil | null;
    condiciones?: CondicionesItemPerfil | null;
  }>;
  nombreArchivo?: string;
  empresaId?: number | null;
  empresaNombre?: string | null;
  empresaRuc?: string | null;
}): BorradorParseo {
  const perfiles = new Map<string, BorradorItemPerfil>();
  const sueltos: BorradorItemExamenSuelto[] = [];

  for (const it of opts.items) {
    const cantidad = Math.max(1, Math.trunc(Number(it.cantidad) || 1));
    const precio = Number.isFinite(Number(it.precio_final))
      ? Math.max(0, Number(it.precio_final))
      : Number.isFinite(Number(it.precio_base))
        ? Math.max(0, Number(it.precio_base))
        : 0;

    if (it.tipo_item === 'PERFIL') {
      const tipoEmo = String(it.tipo_emo || 'PREOC').toUpperCase();
      const te: BorradorItemPerfil['tipo_emo'] = (
        ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const
      ).includes(tipoEmo as BorradorItemPerfil['tipo_emo'])
        ? (tipoEmo as BorradorItemPerfil['tipo_emo'])
        : 'PREOC';
      const perfilId =
        it.perfil_id != null && Number(it.perfil_id) > 0 ? Number(it.perfil_id) : null;
      const cond = normalizarCondicionesItem(it.condiciones);
      const condKey = cond.codigos.join(',');
      const key =
        perfilId != null
          ? `p:${perfilId}|${te}|${condKey}`
          : `nuevo:${String(it.nombre || '').trim().toLowerCase()}|${te}|${condKey}`;
      if (!perfiles.has(key)) {
        perfiles.set(key, {
          tipo_item: 'PERFIL',
          nombre_archivo: it.nombre || (perfilId != null ? `Perfil ${perfilId}` : 'Perfil'),
          tipo_emo: te,
          cantidad,
          precio_archivo: precio,
          matched: perfilId != null,
          perfil_id: perfilId,
          nombre_bd: perfilId != null ? it.nombre || null : null,
          examenes: [],
          ...(cond.codigos.length > 0 || cond.nota ? { condiciones: cond } : {}),
        });
      }
      continue;
    }

    const examenId = it.examen_id != null ? Number(it.examen_id) : null;
    if (examenId == null || !Number.isFinite(examenId)) continue;

    const origenId = it.perfil_origen_id != null ? Number(it.perfil_origen_id) : null;
    if (origenId != null && origenId > 0) {
      const tipoEmo = String(it.perfil_origen_tipo_emo || 'PREOC').toUpperCase();
      const te: BorradorItemPerfil['tipo_emo'] = (
        ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const
      ).includes(tipoEmo as BorradorItemPerfil['tipo_emo'])
        ? (tipoEmo as BorradorItemPerfil['tipo_emo'])
        : 'PREOC';
      const cond = normalizarCondicionesItem(it.perfil_origen_condiciones);
      const condKey = cond.codigos.join(',');
      const key = `p:${origenId}|${te}|${condKey}`;
      let perfil = perfiles.get(key);
      if (!perfil) {
        perfil = {
          tipo_item: 'PERFIL',
          nombre_archivo: it.perfil_origen_nombre || `Perfil ${origenId}`,
          tipo_emo: te,
          cantidad: 1,
          precio_archivo: 0,
          matched: true,
          perfil_id: origenId,
          nombre_bd: it.perfil_origen_nombre || null,
          examenes: [],
          ...(cond.codigos.length > 0 || cond.nota ? { condiciones: cond } : {}),
        };
        perfiles.set(key, perfil);
      } else if (it.perfil_origen_nombre) {
        perfil.nombre_archivo = it.perfil_origen_nombre;
        perfil.nombre_bd = it.perfil_origen_nombre;
      }
      if (!perfil.examenes.some((e) => e.examen_id === examenId)) {
        perfil.examenes.push({
          nombre_archivo: it.nombre,
          precio_archivo: precio,
          matched: true,
          examen_id: examenId,
          nombre_bd: it.nombre,
        });
        perfil.precio_archivo =
          Math.round(((Number(perfil.precio_archivo) || 0) + precio * cantidad) * 100) / 100;
      }
      continue;
    }

    sueltos.push({
      tipo_item: 'EXAMEN',
      nombre_archivo: it.nombre,
      cantidad,
      precio_archivo: precio,
      matched: true,
      examen_id: examenId,
      nombre_bd: it.nombre,
    });
  }

  const items: BorradorItem[] = [...perfiles.values(), ...sueltos];
  const empresaId = Number.isFinite(Number(opts.empresaId)) && Number(opts.empresaId) > 0
    ? Number(opts.empresaId)
    : null;
  const empresaNombre =
    typeof opts.empresaNombre === 'string' && opts.empresaNombre.trim()
      ? opts.empresaNombre.trim()
      : null;
  const empresaRuc =
    typeof opts.empresaRuc === 'string' && opts.empresaRuc.trim()
      ? opts.empresaRuc.trim().slice(0, 20)
      : null;
  return {
    version: 1,
    nombre_archivo: opts.nombreArchivo || 'Plantilla manual',
    mime_type: 'application/json',
    tamano_bytes: 0,
    empresa_id: empresaId,
    empresa_nombre: empresaNombre,
    empresa_ruc: empresaRuc,
    items,
    resumen: recomputarResumenBorrador(items),
  };
}
