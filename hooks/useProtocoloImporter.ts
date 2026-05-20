/**
 * useProtocoloImporter
 *
 * Hook compartido para subir un archivo (PDF o Excel) y devolver una
 * `ArchivoPreviewState` (idéntica a la usada en cotizaciones y perfiles EMO),
 * de modo que ambas pantallas tengan exactamente el mismo pipeline de lectura.
 *
 * - PDF  → `api.importPdfPerfilTablas` (servidor extrae tablas).
 * - Excel → `readExcelAllSheetsForConsole` (parsing en cliente con `exceljs`).
 *
 * Mantiene retro-compatibilidad con los flujos existentes de
 * `setCotizacionArchivoPreview` y `setEmoPerfilArchivoPreview`.
 */
import { useCallback, useState } from 'react';
import { Alert, Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import {
  logParsedSubTableToConsole,
  readExcelAllSheetsForConsole,
} from '@/components/ventas/VentasPedidos';
import { logTablaCeldasEnConsola } from '@/utils/pdfTablasConsole';
import type { ExcelSheetLog } from '@/lib/excelSheetLogsCore';
import type { PdfPerfilTabla } from '@/services/api';
import { splitPdfTablasEnSubtablas } from '@/lib/extraerPerfilesProtocoloCotizacion';

/** Forma neutral del preview, idéntica a la usada en VentasContext. */
export type ArchivoProtocoloPreview =
  | { kind: 'excel'; fileName: string; sheets: ExcelSheetLog[] }
  | { kind: 'pdf'; fileName: string; numpages: number; tables: PdfPerfilTabla[] };

export type ImporterContext = 'cotizacion' | 'emo-perfil';

export interface ImporterOptions {
  /** Para etiquetar logs en consola y modular el parser de Excel. */
  context: ImporterContext;
  /** Callback cuando el preview está listo (parseo terminado). */
  onReady?: (preview: ArchivoProtocoloPreview) => void;
  /** Callback para errores controlados (opcional, además del Alert). */
  onError?: (err: Error) => void;
}

export function useProtocoloImporter() {
  const [cargando, setCargando] = useState(false);

  const elegirYParsear = useCallback(
    async (opts: ImporterOptions): Promise<ArchivoProtocoloPreview | null> => {
      const tag = opts.context === 'cotizacion' ? '[Cotizaciones]' : '[EmoPerfiles]';
      try {
        const result = await DocumentPicker.getDocumentAsync({
          type: [
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-excel',
          ],
          copyToCacheDirectory: true,
          base64: false,
        });
        if (result.canceled) return null;

        const asset = result.assets[0];
        const nombre = (asset.name || '').toLowerCase();
        const mime = (asset.mimeType || '').toLowerCase();
        const esPdf = mime === 'application/pdf' || /\.pdf$/i.test(nombre);
        const esExcel =
          mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
          mime === 'application/vnd.ms-excel' ||
          /\.(xlsx|xls)$/i.test(nombre);

        if (!esPdf && !esExcel) {
          Alert.alert('Formato no admitido', 'Use un archivo PDF o Excel (.xlsx).');
          return null;
        }

        setCargando(true);

        if (esPdf) {
          const token = await storage.getToken();
          if (!token) {
            Alert.alert('Sesión', 'Inicie sesión para leer el PDF en el servidor.');
            return null;
          }
          const res = await api.importPdfPerfilTablas(
            {
              uri: asset.uri,
              name: asset.name,
              file: Platform.OS === 'web' ? (asset.file ?? null) : null,
              mimeType: asset.mimeType ?? 'application/pdf',
            },
            token
          );

          // Algunos PDFs traen visualmente varias tablas separadas
          // (PERFIL X, ADICIONALES, CONDICIONAL …) pero el extractor las
          // entrega fusionadas en una sola rejilla. Las separamos aquí en
          // sub-tablas con título propio para que tanto la vista previa
          // como la extracción de perfiles las traten como bloques
          // independientes. La función es genérica (sin patrones de
          // cliente) y deja la lista intacta cuando no hay nada que
          // partir.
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

        // Excel — el parser admite la opción `forCotizacionPreview` que activa
        // detección de bloques agrupados. Para perfiles EMO también nos sirve
        // tener esa información, así que la activamos en ambos contextos.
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
          console.log('Encabezados (con categoría):', sheet.headers);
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

        const preview: ArchivoProtocoloPreview = {
          kind: 'excel',
          fileName: asset.name ?? 'archivo.xlsx',
          sheets,
        };
        opts.onReady?.(preview);
        return preview;
      } catch (e: unknown) {
        const err = e instanceof Error ? e : new Error('Error al leer archivo');
        console.error(`[ProtocoloImporter] Error en ${opts.context}:`, err.message);
        Alert.alert(
          'No se pudo leer el archivo',
          'Compruebe que sea un PDF o .xlsx válido e inténtelo de nuevo.'
        );
        opts.onError?.(err);
        return null;
      } finally {
        setCargando(false);
      }
    },
    []
  );

  return { cargando, elegirYParsear };
}
