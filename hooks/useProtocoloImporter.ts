/**
 * useProtocoloImporter
 *
 * Hook compartido para subir un archivo (PDF o Excel) y devolver una
 * `ArchivoPreviewState` (idéntica a la usada en cotizaciones y perfiles EMO),
 * de modo que ambas pantallas tengan exactamente el mismo pipeline de lectura.
 *
 * - PDF  → subida por lotes + procesamiento async en servidor (Fortinet-friendly).
 * - Excel → `readExcelAllSheetsForConsole` (parsing en cliente con `exceljs`).
 *
 * Mantiene retro-compatibilidad con los flujos existentes de
 * `setCotizacionArchivoPreview` y `setEmoPerfilArchivoPreview`.
 */
import { useCallback, useState } from 'react';
import { Alert, Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { storage } from '@/services/storage';
import {
  logParsedSubTableToConsole,
  readExcelAllSheetsForConsole,
} from '@/components/ventas/VentasPedidos';
import { logTablaCeldasEnConsola } from '@/utils/pdfTablasConsole';
import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
import { api, type PdfPerfilTabla } from '@/services/api';
import {
  extraerPerfilesProtocoloCotizacion,
  splitPdfTablasEnSubtablas,
  type PerfilProtocoloPropuesto,
} from '@/lib/extraerPerfilesProtocoloCotizacion';
import {
  importPdfPerfilTablasChunked,
  ChunkedUploadError,
  type ChunkedUploadProgress,
} from '@/lib/chunkedPdfUpload';
import { classifyError } from '@/lib/uploadLogger';
import {
  failureMessageWithSafety,
  stageLabelPdf,
} from '@/lib/uploadSafety';
import { parsearOcrAPerfiles } from '@/lib/parsearOcrPerfiles';

/** Forma neutral del preview, idéntica a la usada en VentasContext. */
export type ArchivoProtocoloPreview =
  | {
      kind: 'excel';
      fileName: string;
      sheets: ExcelSheetLog[];
      /**
       * Cuando el Excel no tenía datos legibles pero contenía imágenes con la
       * tabla (típicas capturas de PDF pegadas), aquí quedan los perfiles
       * detectados por OCR. La pantalla de preview los usa como override del
       * extractor normal.
       */
      perfilesOcr?: PerfilProtocoloPropuesto[];
    }
  | { kind: 'pdf'; fileName: string; numpages: number; tables: PdfPerfilTabla[] };

export type ImporterContext = 'cotizacion' | 'emo-perfil';

/** Asset seleccionado por el usuario (idempotente entre plataformas). */
export type ImporterAsset = {
  uri?: string;
  name?: string | null;
  file?: File | null;
  mimeType?: string | null;
};

export interface ImporterOptions {
  /** Para etiquetar logs en consola y modular el parser de Excel. */
  context: ImporterContext;
  /** Callback cuando el preview está listo (parseo terminado). */
  onReady?: (preview: ArchivoProtocoloPreview) => void;
  /**
   * Callback opcional que recibe el asset original elegido por el usuario,
   * antes de empezar a parsear. Útil cuando el consumidor necesita subir
   * el mismo archivo en paralelo (ej. flujo de borradores de cotización)
   * y no queremos volver a abrir el DocumentPicker.
   */
  onAsset?: (asset: ImporterAsset) => void;
  /** Callback para errores controlados (opcional, además del Alert). */
  onError?: (err: Error) => void;
}

export function useProtocoloImporter() {
  const [cargando, setCargando] = useState(false);
  const [progresoSubida, setProgresoSubida] = useState<ChunkedUploadProgress | null>(null);

  const elegirYParsear = useCallback(
    async (opts: ImporterOptions): Promise<ArchivoProtocoloPreview | null> => {
      const tag = opts.context === 'cotizacion' ? '[Cotizaciones]' : '[EmoPerfiles]';
      try {
        const result = await DocumentPicker.getDocumentAsync({
          type: [
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          ],
          copyToCacheDirectory: true,
          base64: false,
        });
        if (result.canceled) return null;

        const asset = result.assets[0];
        const nombre = (asset.name || '').toLowerCase();
        const mime = (asset.mimeType || '').toLowerCase();
        const esPdf = mime === 'application/pdf' || /\.pdf$/i.test(nombre);
        // .docx se procesa por el mismo camino que .xlsx (convertimos las
        // tablas del Word a un workbook virtual en `readExcelAllSheetsForConsole`).
        const esExcel =
          mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
          mime === 'application/vnd.ms-excel' ||
          mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
          /\.(xlsx|xls|docx)$/i.test(nombre);

        if (!esPdf && !esExcel) {
          Alert.alert('Formato no admitido', 'Use un archivo PDF, Excel (.xlsx) o Word (.docx).');
          return null;
        }

        opts.onAsset?.({
          uri: asset.uri,
          name: asset.name,
          file: Platform.OS === 'web' ? (asset.file ?? null) : null,
          mimeType: asset.mimeType ?? (esPdf ? 'application/pdf' : undefined),
        });

        setCargando(true);
        setProgresoSubida(null);

        if (esPdf) {
          const token = await storage.getToken();
          if (!token) {
            Alert.alert('Sesión', 'Inicie sesión para leer el PDF en el servidor.');
            return null;
          }

          const res = await importPdfPerfilTablasChunked(
            {
              uri: asset.uri,
              name: asset.name,
              file: Platform.OS === 'web' ? (asset.file ?? null) : null,
              mimeType: asset.mimeType ?? 'application/pdf',
            },
            token,
            (p) => setProgresoSubida(p)
          );

          const tablasDivididas = splitPdfTablasEnSubtablas(res.tables ?? []);

          console.group(`${tag} PDF (tablas): ${asset.name ?? '(sin nombre)'}`);
          console.log('Meta:', {
            numpages: res.numpages,
            tablasOriginales: res.tables?.length ?? 0,
            tablasDespuesDeSplit: tablasDivididas.length,
          });
          tablasDivididas.forEach((t) => {
            console.group(`Tabla ${t.id}: ${t.nombre} (${t.filas}×${t.columnas})`);
            logTablaCeldasEnConsola(t.celdas, 'Vista en rejilla (columnas = col 1, col 2, …):');
            console.groupEnd();
          });
          console.groupEnd();

          const preview: ArchivoProtocoloPreview = {
            kind: 'pdf',
            fileName: asset.name ?? 'documento.pdf',
            numpages: res.numpages,
            tables: tablasDivididas,
          };
          opts.onReady?.(preview);
          return preview;
        }

        setProgresoSubida({ phase: 'reading', message: 'Leyendo Excel…' });

        const sheets = await readExcelAllSheetsForConsole(asset, {
          forCotizacionPreview: true,
        });

        console.group(`${tag} Excel leído: ${asset.name ?? '(sin nombre)'}`);
        console.log('Resumen:', {
          totalSheets: sheets.length,
          sheetNames: sheets.map((s) => s.sheetName),
          sheetKinds: sheets.map((s) => ({
            sheet: s.sheetName,
            kind: s.sheetKind,
            score: s.relevanceScore,
          })),
        });
        for (const sheet of sheets) {
          console.group(`Hoja: ${sheet.sheetName} [${sheet.sheetKind}]`);
          const headersPreview =
            (sheet.headers?.length || 0) > 80
              ? [...sheet.headers.slice(0, 40), `… (+${sheet.headers.length - 40} cols)`]
              : sheet.headers;
          console.log('Encabezados (con categoría):', headersPreview);
          console.log('Bloques y subcategorías:', sheet.groupedHeaders);
          console.log('Fila de cabecera detectada:', sheet.headerRowNumber);
          console.log('Filas de datos detectadas:', sheet.dataRowCount);
          console.log('Secciones de tabla:', sheet.tableSections);
          if (sheet.parsedSubTables && sheet.parsedSubTables.length > 0) {
            sheet.parsedSubTables.forEach((t, idx) => {
              console.group(`  Tabla ${idx + 1}: ${t.label} (${t.startRow}-${t.endRow})`);
              logParsedSubTableToConsole(t, `${tag} Tabla ${idx + 1}`);
              console.groupEnd();
            });
          }
          console.groupEnd();
        }
        console.groupEnd();

        // Fallback OCR: cuando `extraerPerfilesProtocoloCotizacion` no encuentra
        // NINGÚN perfil, es probable que el xlsx contenga una tabla como imagen
        // (captura de PDF pegada). Intentamos leerla con OCR en el servidor.
        // Solo se hace si hay contenido plausible (0 perfiles + poca data + no
        // demasiado grande) para no gastar CPU innecesariamente.
        let perfilesOcr: PerfilProtocoloPropuesto[] | undefined;
        try {
          const perfilesDetectados = extraerPerfilesProtocoloCotizacion(sheets);
          const totalDataRows = sheets.reduce((acc, s) => acc + (s.dataRowCount || 0), 0);
          const debeIntentarOcr =
            perfilesDetectados.length === 0 &&
            totalDataRows <= 5 &&
            sheets.length <= 4;
          if (debeIntentarOcr) {
            const token = await storage.getToken();
            if (token) {
              setProgresoSubida({
                phase: 'processing',
                message: 'El archivo parece contener la tabla como imagen. Leyendo con OCR…',
              });
              try {
                const ocrRes = await api.ocrXlsxImagenes(
                  {
                    uri: asset.uri,
                    name: asset.name,
                    file: Platform.OS === 'web' ? (asset.file ?? null) : null,
                    mimeType: asset.mimeType ?? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  },
                  token
                );
                if (ocrRes.texto_combinado && ocrRes.texto_combinado.trim().length > 0) {
                  const firstSheet = sheets[0]?.sheetName || 'OCR';
                  perfilesOcr = parsearOcrAPerfiles(ocrRes.texto_combinado, {
                    sheetName: firstSheet,
                    sheetIndex: 0,
                    tipoEmo: null,
                  });
                  console.log(
                    `${tag} OCR aplicado a xlsx con imagen. perfilesOcr=${perfilesOcr.length} texto_chars=${ocrRes.texto_combinado.length} imgs=${ocrRes.procesadas}/${ocrRes.total_imagenes}`
                  );
                  if (perfilesOcr.length === 0) perfilesOcr = undefined;
                }
              } catch (ocrErr) {
                // No es fatal: seguimos mostrando 0 perfiles con el mensaje habitual.
                console.warn(`${tag} OCR de imágenes falló:`, (ocrErr as Error)?.message || ocrErr);
              }
            }
          }
        } catch (extractErr) {
          console.warn(`${tag} No se pudo verificar si aplicar OCR:`, (extractErr as Error)?.message || extractErr);
        }

        const preview: ArchivoProtocoloPreview = {
          kind: 'excel',
          fileName: asset.name ?? 'archivo.xlsx',
          sheets,
          ...(perfilesOcr && perfilesOcr.length > 0 ? { perfilesOcr } : {}),
        };
        opts.onReady?.(preview);
        return preview;
      } catch (e: unknown) {
        const err = e instanceof Error ? e : new Error('Error al leer archivo');
        console.error(`[ProtocoloImporter] Error en ${opts.context}:`, err.message);

        // Los errores de subida por chunks vienen ya clasificados: usamos su
        // `kind` + garantía de que no se guardó nada a medias.
        let titulo: string;
        let cuerpo: string;
        if (err instanceof ChunkedUploadError) {
          titulo =
            err.kind === 'firewall'
              ? 'La red bloquea la subida'
              : err.kind === 'network'
                ? 'Sin conexión estable'
                : err.kind === 'timeout'
                  ? 'La subida tardó demasiado'
                  : 'No se pudo subir el archivo';
          cuerpo = failureMessageWithSafety(
            err.kind,
            err.message,
            stageLabelPdf(err.stage, err.chunkIndex)
          );
        } else {
          const cls = classifyError(err);
          if (cls.kind === 'firewall' || cls.kind === 'network' || cls.kind === 'timeout') {
            titulo =
              cls.kind === 'firewall'
                ? 'La red bloquea la subida'
                : cls.kind === 'network'
                  ? 'Sin conexión estable'
                  : 'La subida tardó demasiado';
            cuerpo = failureMessageWithSafety(cls.kind, err.message);
          } else {
            titulo = 'No se pudo leer el archivo';
            cuerpo =
              'Compruebe que sea un PDF o .xlsx válido e inténtelo de nuevo.\n\nNo se guardó nada a medias en el servidor.';
          }
        }
        Alert.alert(titulo, cuerpo);
        opts.onError?.(err);
        return null;
      } finally {
        setCargando(false);
        setProgresoSubida(null);
      }
    },
    []
  );

  return { cargando, progresoSubida, elegirYParsear };
}
