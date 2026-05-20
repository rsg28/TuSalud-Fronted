import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
import {
  candidatosBusquedaExamenDesdeTexto,
  elegirExamenCatalogoParaImport,
  type ExamenBusquedaRow,
} from '@/lib/resolverExamenesAdicionalesImport';
import { normalizarTextoExamenImport } from '@/utils/parseEmpleadosFile';
import { nombreExamenLegible } from '@/lib/items';
import {
  extraerPerfilesProtocoloCotizacion,
  fragmentarCeldaCompuesta,
} from '@/lib/extraerPerfilesProtocoloCotizacion';

export type ItemPreviewCotizacion = {
  examen_id: number;
  nombre: string;
  /** Texto exacto del protocolo (celda/fila) que se usó para vincular al catálogo. */
  nombre_cliente_protocolo?: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
};

/**
 * Recorre filas con marcas (X) en hojas de protocolo (rowBlocks) y devuelve textos
 * candidatos a buscar en catálogo (únicos).
 */
export function extraerTextosExamenDesdeSheetsProtocolo(sheets: ExcelSheetLog[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const add = (raw: string) => {
    const t = (raw || '').replace(/\s+/g, ' ').trim();
    if (t.length < 2) return;
    const key = normalizarTextoExamenImport(t);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(t);
  };

  for (const sheet of sheets) {
    if (sheet.sheetKind === 'vigencia' || sheet.sheetKind === 'criterios' || sheet.sheetKind === 'parametros') {
      continue;
    }
    for (const block of sheet.rowBlocks ?? []) {
      for (const row of block.rows) {
        if (!row.activos?.length) continue;
        const partEval = (row.evaluacion ?? '').trim();
        const partDesc = (row.descripcion ?? '').trim();
        if (partDesc.length >= 4) {
          add(partDesc);
        } else if (partEval && partDesc) {
          add(`${partEval} — ${partDesc}`);
        } else {
          add(partEval || partDesc);
        }
      }
    }
  }

  // Fallback: si el formato vertical compacto (secciones numeradas, p. ej.
  // LIMTECK) no produjo `rowBlocks`, intentamos sacar los textos a partir
  // de los perfiles propuestos por el parser estructurado. Estos perfiles
  // ya contienen los exámenes listos en `examenes[].nombre`.
  if (out.length === 0) {
    const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
    for (const p of perfiles) {
      for (const ex of p.examenes) {
        const texto = (ex.nombre || ex.texto_origen || '').trim();
        if (texto) add(texto);
      }
    }
  }

  return out;
}

type BuscarExamenesFn = (sedeId: number, query: string) => Promise<ExamenBusquedaRow[]>;

/**
 * Resuelve textos de protocolo contra el catálogo (precio por sede) usando la misma
 * lógica que importaciones de exámenes adicionales.
 */
export async function resolverItemsCotizacionDesdeProtocolo(
  sedeId: number,
  textos: string[],
  buscarExamenes: BuscarExamenesFn
): Promise<{
  items: ItemPreviewCotizacion[];
  noEncontrados: string[];
}> {
  const items: ItemPreviewCotizacion[] = [];
  const noEncontrados: string[] = [];
  const idsVistos = new Set<number>();

  const resolverUnTextoParcial = async (textoParaScore: string): Promise<ExamenBusquedaRow | null> => {
    const cands = candidatosBusquedaExamenDesdeTexto(textoParaScore);
    for (const q of cands) {
      const res = await buscarExamenes(sedeId, q);
      if (res.length === 0) continue;
      const elegido = elegirExamenCatalogoParaImport(textoParaScore, res);
      if (elegido && !idsVistos.has(elegido.examen_id)) return elegido;
    }
    return null;
  };

  for (const texto of textos) {
    const parejas: Array<{ row: ExamenBusquedaRow; textoCliente: string }> = [];

    let primero = await resolverUnTextoParcial(texto);
    if (primero) parejas.push({ row: primero, textoCliente: texto });

    // Misma táctica que `resolverPerfilesProtocoloCotizacion`: celdas con varios exámenes.
    if (parejas.length === 0) {
      for (const frag of fragmentarCeldaCompuesta(texto)) {
        if (frag === texto) continue;
        const c = await resolverUnTextoParcial(frag);
        if (!c) continue;
        if (parejas.some((x) => x.row.examen_id === c.examen_id)) continue;
        parejas.push({ row: c, textoCliente: frag });
      }
    }

    if (parejas.length > 0) {
      for (const { row, textoCliente } of parejas) {
        if (idsVistos.has(row.examen_id)) continue;
        idsVistos.add(row.examen_id);
        const precio = Number(row.precio) || 0;
        const nombreEx = nombreExamenLegible({ examen_nombre: row.nombre_examen }, row.examen_id);
        items.push({
          examen_id: row.examen_id,
          nombre: nombreEx,
          nombre_cliente_protocolo: textoCliente.trim(),
          cantidad: 1,
          precio_base: precio,
          precio_final: precio,
        });
      }
    } else {
      noEncontrados.push(texto);
    }
  }

  return { items, noEncontrados };
}
