/**
 * TuSalud — Helper para exportar propuestas (borradores de cotización) al
 * formato Excel "GF" reutilizando `buildCotizacionWorkbook`.
 *
 * Este módulo es puro (sin dependencias de React) para poder llamarse tanto
 * desde el detalle de una propuesta como desde el listado (para descargar en
 * lote todas las propuestas de una empresa).
 *
 * `agregarBorradorAlWorkbookGf` convierte un `BorradorParseo` en la forma que
 * espera `buildCotizacionWorkbook` y agrega una hoja al workbook indicado.
 * El caller es responsable de crear/serializar el workbook.
 */

import ExcelJS from 'exceljs';
import type {
  BorradorItem,
  BorradorItemExamen,
  BorradorItemPerfil,
  BorradorParseo,
} from '@/lib/borradorCotizacionParseo';
import {
  buildCotizacionWorkbook,
  sanitizarNombreHojaExcel,
  type CotizacionExportItem,
} from '@/lib/exportarCotizacionExcel';
import { api } from '@/services/api';

function esPerfil(item: BorradorItem): item is Extract<BorradorItem, { tipo_item: 'PERFIL' }> {
  return item.tipo_item === 'PERFIL';
}

function normNombre(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function categoriaExamenBorrador(ex: {
  categoria_nombre?: string | null;
  evaluacion_origen?: string | null;
}): string | null {
  const cat = String(ex.categoria_nombre || ex.evaluacion_origen || '')
    .trim()
    .toUpperCase();
  return cat || null;
}

/**
 * Aplica un mapa id→categoría y/o nombre→categoría sobre el parseo (propuestas
 * antiguas suelen no traer `categoria_nombre` persistido).
 */
export function aplicarMapaCategoriasAParseo(
  parseo: BorradorParseo,
  porExamenId: Map<number, string>,
  porNombreNorm?: Map<string, string>
): BorradorParseo {
  const items = (parseo.items ?? []).map((it) => {
    if (!esPerfil(it)) {
      const cat =
        categoriaExamenBorrador(it as { categoria_nombre?: string | null }) ||
        (it.examen_id != null && it.examen_id > 0
          ? porExamenId.get(Number(it.examen_id))
          : undefined) ||
        porNombreNorm?.get(normNombre(it.nombre_bd || it.nombre_archivo || ''));
      if (!cat) return it;
      return { ...it, categoria_nombre: String(cat).toUpperCase() };
    }
    const examenes: BorradorItemExamen[] = (it.examenes ?? []).map((ex) => {
      const ya = categoriaExamenBorrador(ex);
      if (ya) return { ...ex, categoria_nombre: ya };
      const porId =
        ex.examen_id != null && ex.examen_id > 0
          ? porExamenId.get(Number(ex.examen_id))
          : undefined;
      const porNom = porNombreNorm?.get(
        normNombre(ex.nombre_bd || ex.nombre_archivo || '')
      );
      const cat = porId || porNom;
      if (!cat) return ex;
      return {
        ...ex,
        categoria_nombre: String(cat).toUpperCase(),
      };
    });
    return { ...it, examenes } as BorradorItemPerfil;
  });
  return { ...parseo, items };
}

/**
 * Consulta la BD (categorías por id + fallback por nombre) y rellena
 * `categoria_nombre` en el parseo antes de generar el Excel GF.
 */
export async function enriquecerCategoriasBorradorParaGf(
  parseo: BorradorParseo,
  token: string
): Promise<BorradorParseo> {
  const ids = new Set<number>();
  const nombres: string[] = [];
  const nombresSeen = new Set<string>();

  for (const it of parseo.items ?? []) {
    if (esPerfil(it)) {
      for (const ex of it.examenes ?? []) {
        if (categoriaExamenBorrador(ex)) continue;
        if (ex.examen_id != null && Number(ex.examen_id) > 0) {
          ids.add(Number(ex.examen_id));
        }
        const n = (ex.nombre_bd || ex.nombre_archivo || '').trim();
        const key = normNombre(n);
        if (n && key && !nombresSeen.has(key)) {
          nombresSeen.add(key);
          nombres.push(n);
        }
      }
    } else if (!categoriaExamenBorrador(it as { categoria_nombre?: string | null })) {
      if (it.examen_id != null && Number(it.examen_id) > 0) {
        ids.add(Number(it.examen_id));
      }
      const n = (it.nombre_bd || it.nombre_archivo || '').trim();
      const key = normNombre(n);
      if (n && key && !nombresSeen.has(key)) {
        nombresSeen.add(key);
        nombres.push(n);
      }
    }
  }

  const porId = new Map<number, string>();
  const porNombre = new Map<string, string>();

  if (ids.size > 0) {
    try {
      const res = await api.request<{
        categorias?: Array<{
          examen_id: number;
          categoria_nombre?: string | null;
          nombre_examen?: string | null;
        }>;
      }>('/api/borradores-cotizacion/categorias-examenes', {
        method: 'POST',
        token,
        body: { examen_ids: Array.from(ids) },
      });
      for (const row of res.categorias ?? []) {
        const cat = String(row.categoria_nombre || '').trim();
        if (!cat) continue;
        const id = Number(row.examen_id);
        if (id > 0) porId.set(id, cat.toUpperCase());
        const nn = normNombre(String(row.nombre_examen || ''));
        if (nn) porNombre.set(nn, cat.toUpperCase());
      }
    } catch (err) {
      console.warn(
        '[exportarBorradorGf] categorias-examenes falló:',
        (err as Error)?.message
      );
    }
  }

  // Fallback: resolver por nombre (cubre sin examen_id o API de ids no desplegada).
  const faltanNombres = nombres.filter((n) => {
    const key = normNombre(n);
    return key && !porNombre.has(key);
  });
  if (faltanNombres.length > 0) {
    try {
      const resolve = await api.request<{
        examenes: Array<
          | {
              matched: true;
              examen_id: number;
              nombre_bd: string;
              categoria_nombre?: string | null;
            }
          | { matched: false; reason: string }
        >;
      }>('/api/borradores-cotizacion/resolver-nombres', {
        method: 'POST',
        token,
        body: { perfiles: [], examenes: faltanNombres },
      });
      faltanNombres.forEach((n, i) => {
        const r = resolve.examenes?.[i];
        if (!r || !r.matched) return;
        const cat = String(r.categoria_nombre || '').trim();
        if (!cat) return;
        const upper = cat.toUpperCase();
        if (r.examen_id > 0) porId.set(r.examen_id, upper);
        porNombre.set(normNombre(n), upper);
        porNombre.set(normNombre(r.nombre_bd), upper);
      });
    } catch (err) {
      console.warn(
        '[exportarBorradorGf] resolver-nombres (categorías) falló:',
        (err as Error)?.message
      );
    }
  }

  if (porId.size === 0 && porNombre.size === 0) return parseo;
  return aplicarMapaCategoriasAParseo(parseo, porId, porNombre);
}

/** Transforma un `BorradorParseo` en la lista de items del exportador GF. */
export function borradorParseoAItemsGf(parseo: BorradorParseo): CotizacionExportItem[] {
  const items: CotizacionExportItem[] = [];
  for (const it of parseo.items ?? []) {
    if (esPerfil(it)) {
      const tipo = it.tipo_emo ?? 'OTRO';
      const vistos = new Set<string>();
      for (const ex of it.examenes ?? []) {
        const nombre = ex.nombre_archivo || ex.nombre_bd || 'Examen';
        const dedupeKey =
          ex.examen_id != null && ex.examen_id > 0
            ? `id:${ex.examen_id}`
            : `n:${nombre.trim().toLowerCase().replace(/\s+/g, ' ')}`;
        if (vistos.has(dedupeKey)) continue;
        vistos.add(dedupeKey);

        const categoria = categoriaExamenBorrador(ex);
        items.push({
          tipo_item: 'EXAMEN',
          examen_id: ex.examen_id,
          nombre,
          cantidad: 1,
          precio_final: Number(ex.precio_archivo) || 0,
          categoria_nombre: categoria,
          examenes_snapshot_json: {
            origen: 'examen_de_perfil',
            perfil_nombre: it.nombre_archivo,
            tipo_emo: tipo,
            nombre_catalogo: ex.nombre_bd || ex.nombre_archivo,
            categoria_nombre: categoria,
            evaluacion_origen: ex.evaluacion_origen || categoria,
          },
        });
      }
      continue;
    }
    const categoria = categoriaExamenBorrador(it as { categoria_nombre?: string | null });
    items.push({
      tipo_item: 'EXAMEN',
      examen_id: it.examen_id,
      nombre: it.nombre_archivo || it.nombre_bd || 'Examen',
      cantidad: Math.max(1, Number(it.cantidad) || 1),
      precio_final: Number(it.precio_archivo) || 0,
      categoria_nombre: categoria,
      examenes_snapshot_json: categoria
        ? { categoria_nombre: categoria, evaluacion_origen: categoria }
        : null,
    });
  }
  return items;
}

/** Total (sumando cantidad × precio) para el encabezado del formato GF. */
export function totalDesdeItemsGf(items: CotizacionExportItem[]): number {
  return items.reduce(
    (acc, it) => acc + (Number(it.precio_final) || 0) * Math.max(1, Number(it.cantidad) || 1),
    0
  );
}

export type AgregarBorradorAlWorkbookOptions = {
  logoBase64?: string | null;
  /**
   * Nombre para la hoja Excel. Se sanitiza y trunca a 31 caracteres.
   * Por defecto se usa el `nombre_archivo` del parseo (o el brdId).
   */
  sheetName?: string;
  /** RUC de la empresa (si no viene en el parseo). */
  empresaRuc?: string | null;
  /**
   * Token JWT: si se pasa, se enriquecen categorías desde BD antes de exportar
   * (necesario para propuestas antiguas sin `categoria_nombre` en el JSON).
   */
  token?: string | null;
};

/**
 * Añade una hoja al workbook con la propuesta en formato GF. Si `wb` es
 * omitido crea uno nuevo. Devuelve el workbook para poder encadenar.
 */
export async function agregarBorradorAlWorkbookGf(
  wb: ExcelJS.Workbook | null,
  parseo: BorradorParseo,
  options?: AgregarBorradorAlWorkbookOptions
): Promise<ExcelJS.Workbook> {
  let parseoListo = parseo;
  if (options?.token) {
    try {
      parseoListo = await enriquecerCategoriasBorradorParaGf(parseo, options.token);
    } catch (err) {
      console.warn(
        '[exportarBorradorGf] No se pudieron enriquecer categorías:',
        (err as Error)?.message
      );
    }
  }
  const items = borradorParseoAItemsGf(parseoListo);
  const nombreHoja = sanitizarNombreHojaExcel(
    options?.sheetName || parseo.nombre_archivo || parseo.id || 'Propuesta'
  );
  const workbook = wb ?? new ExcelJS.Workbook();
  if (!wb) {
    workbook.creator = 'TuSalud';
    workbook.created = new Date();
  }
  const empresaRuc = String(
    options?.empresaRuc || parseo.empresa_ruc || ''
  ).trim();
  await buildCotizacionWorkbook(
    {
      id: 0,
      numero_cotizacion: `PROPUESTA-${String(parseo.id || 'MANUAL').slice(0, 8).toUpperCase()}`,
      fecha: parseo.updated_at || parseo.subido_at || new Date().toISOString(),
      cliente_nombre: '',
      empresa_nombre: parseo.empresa_nombre || '',
      empresa_ruc: empresaRuc,
      total: totalDesdeItemsGf(items),
    },
    items,
    { logoBase64: options?.logoBase64 ?? null, wb: workbook, sheetName: nombreHoja }
  );
  return workbook;
}
