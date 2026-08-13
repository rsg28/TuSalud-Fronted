/**
 * useBorradoresCotizacion
 *
 * Hook para gestionar los borradores de cotización del vendedor:
 *   - listar / recargar
 *   - subir un nuevo borrador (elige archivo → parsea → resuelve BD → sube)
 *   - eliminar
 *   - obtener detalle
 *   - actualizar parseo (re-resolver contra BD)
 *   - adjuntar a un pedido (crea cotización real)
 *
 * Reutiliza `useProtocoloImporter` para la lectura del archivo, para tener
 * exactamente el mismo pipeline que "nueva cotización" y "perfiles EMO".
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { storage } from '@/services/storage';
import {
  api,
  type BorradorCotizacionResumen,
  type BorradorUploadProgress,
  type BorradorUploadResult,
} from '@/services/api';
import type { BorradorParseo } from '@/lib/borradorCotizacionParseo';
import { construirBorradorParseo } from '@/lib/borradorCotizacionParseo';
import type { ArchivoProtocoloPreview } from '@/hooks/useProtocoloImporter';

export type ProgresoBorrador =
  | { fase: 'inicial' }
  | { fase: 'leyendo'; mensaje: string }
  | { fase: 'analizando'; mensaje: string }
  | { fase: 'subiendo'; mensaje: string; fraccion?: number; warning?: string | null; retrying?: boolean }
  | { fase: 'finalizando'; mensaje: string }
  | { fase: 'listo'; mensaje: string };

export function useBorradoresCotizacion() {
  const [borradores, setBorradores] = useState<BorradorCotizacionResumen[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progreso, setProgreso] = useState<ProgresoBorrador>({ fase: 'inicial' });
  const [subiendo, setSubiendo] = useState(false);
  const cancelado = useRef(false);

  useEffect(() => () => {
    cancelado.current = true;
  }, []);

  const getToken = useCallback(async (): Promise<string> => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const recargar = useCallback(async (): Promise<BorradorCotizacionResumen[]> => {
    setCargando(true);
    setError(null);
    try {
      const token = await getToken();
      const { borradores: list } = await api.listarBorradoresCotizacion(token);
      if (!cancelado.current) setBorradores(list);
      return list;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudieron cargar los borradores';
      setError(msg);
      return [];
    } finally {
      if (!cancelado.current) setCargando(false);
    }
  }, [getToken]);

  const obtenerDetalle = useCallback(
    async (brdId: string): Promise<BorradorParseo> => {
      const token = await getToken();
      const { borrador } = await api.obtenerBorradorCotizacion(brdId, token);
      return borrador;
    },
    [getToken]
  );

  const eliminar = useCallback(
    async (brdId: string): Promise<void> => {
      const token = await getToken();
      await api.eliminarBorradorCotizacion(brdId, token);
      setBorradores((prev) => prev.filter((b) => b.id !== brdId));
    },
    [getToken]
  );

  const actualizarParseo = useCallback(
    async (brdId: string, parseo: BorradorParseo): Promise<BorradorParseo> => {
      const token = await getToken();
      const { parseo: nuevo } = await api.actualizarParseoBorrador(brdId, parseo, token);
      // Reflejar el resumen en el listado local si estaba presente.
      setBorradores((prev) =>
        prev.map((b) => (b.id === brdId ? { ...b, resumen: nuevo.resumen, updated_at: nuevo.updated_at! } : b))
      );
      return nuevo;
    },
    [getToken]
  );

  const adjuntarAPedido = useCallback(
    async (brdId: string, pedidoId: number) => {
      const token = await getToken();
      const out = await api.adjuntarBorradorAPedido(brdId, pedidoId, token);
      // Refrescar el listado (marca el borrador con la cotización asociada).
      recargar().catch(() => {});
      return out;
    },
    [getToken, recargar]
  );

  const urlDescarga = useCallback(
    async (brdId: string): Promise<string> => {
      const token = await getToken();
      const { url } = await api.urlDescargaBorrador(brdId, token);
      return url;
    },
    [getToken]
  );

  /**
   * (Re)asigna la empresa de un borrador. Pasar `empresa_id: null`
   * desvincula la empresa. Refresca la fila en el listado local con el
   * `empresa_nombre` que devuelve el backend (canónico según BD).
   */
  const asignarEmpresa = useCallback(
    async (
      brdId: string,
      empresa: {
        empresa_id: number | null;
        empresa_nombre?: string | null;
        empresa_ruc?: string | null;
      }
    ): Promise<{
      empresa_id: number | null;
      empresa_nombre: string | null;
      empresa_ruc: string | null;
    }> => {
      const token = await getToken();
      const out = await api.asignarEmpresaBorrador(brdId, empresa, token);
      setBorradores((prev) =>
        prev.map((b) =>
          b.id === brdId
            ? {
                ...b,
                empresa_id: out.empresa_id,
                empresa_nombre: out.empresa_nombre,
                empresa_ruc: out.empresa_ruc ?? null,
              }
            : b
        )
      );
      return {
        empresa_id: out.empresa_id,
        empresa_nombre: out.empresa_nombre,
        empresa_ruc: out.empresa_ruc ?? null,
      };
    },
    [getToken]
  );

  /**
   * Sube un borrador a partir de un `preview` ya generado por
   * `useProtocoloImporter` + el asset del `DocumentPicker`.
   *
   * Devuelve el resultado del backend (incluye el `brd_id` y el parseo).
   */
  const subirBorradorDesdePreview = useCallback(
    async (opts: {
      preview: ArchivoProtocoloPreview;
      asset: {
        uri?: string;
        name?: string | null;
        file?: File | null;
        mimeType?: string | null;
      };
      /** Nombre visible de la propuesta (si no se pasa, usa el del archivo). */
      nombreCotizacion?: string | null;
    }): Promise<BorradorUploadResult> => {
      const token = await getToken();
      setSubiendo(true);
      setError(null);
      try {
        setProgreso({ fase: 'analizando', mensaje: 'Comparando con la base de datos…' });
        const nombreArchivo =
          String(opts.nombreCotizacion || '').trim() ||
          opts.asset.name ||
          opts.preview.fileName ||
          'archivo';
        const parseo = await construirBorradorParseo({
          preview: opts.preview,
          token,
          nombreArchivo,
          mimeType: opts.asset.mimeType || undefined,
        });
        // Asegura el nombre elegido aunque el parseo traiga otro default.
        parseo.nombre_archivo = nombreArchivo;

        const onProgress = (p: BorradorUploadProgress) => {
          if (p.phase === 'reading') {
            setProgreso({ fase: 'leyendo', mensaje: p.message || 'Leyendo…' });
          } else if (p.phase === 'uploading') {
            setProgreso({
              fase: 'subiendo',
              mensaje: p.message || 'Enviando…',
              fraccion: p.fraction,
              warning: p.warning ?? null,
              retrying: p.retrying,
            });
          } else if (p.phase === 'finalizing') {
            setProgreso({ fase: 'finalizando', mensaje: p.message || 'Guardando…' });
          } else if (p.phase === 'done') {
            setProgreso({ fase: 'listo', mensaje: p.message || 'Listo' });
          }
        };

        const result = await api.subirBorradorCotizacion(opts.asset, parseo, token, onProgress);
        await recargar();
        return result;
      } finally {
        if (!cancelado.current) setSubiendo(false);
      }
    },
    [getToken, recargar]
  );

  const resetProgreso = useCallback(() => setProgreso({ fase: 'inicial' }), []);

  return {
    borradores,
    cargando,
    error,
    subiendo,
    progreso,
    recargar,
    obtenerDetalle,
    eliminar,
    actualizarParseo,
    adjuntarAPedido,
    urlDescarga,
    asignarEmpresa,
    subirBorradorDesdePreview,
    resetProgreso,
  };
}
