import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View, TouchableOpacity } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { Notification } from '@/components/notification';
import { ThemedText } from '@/components/themed-text';
import { useRouter } from 'expo-router';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { readExcelAllSheetsForConsole } from '@/components/ventas/VentasPedidos';
import { logTablaCeldasEnConsola } from '@/utils/pdfTablasConsole';
export default function VentasCotizacionesScreen() {
  const router = useRouter();
  const [cargandoArchivo, setCargandoArchivo] = useState(false);
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
    pedidoIdParaCotizar,
  } = useVentasContext();

  useEffect(() => {
    if (pedidoIdParaCotizar) {
      router.replace('/nueva-cotizacion');
    }
  }, [pedidoIdParaCotizar, router]);

  const handleSubirArchivoVendedor = useCallback(async () => {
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
      if (result.canceled) return;

      const asset = result.assets[0];
      const nombre = (asset.name || '').toLowerCase();
      const mime = (asset.mimeType || '').toLowerCase();
      const esPdf = mime === 'application/pdf' || /\.pdf$/i.test(nombre);
      const esExcel =
        mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        mime === 'application/vnd.ms-excel' ||
        /\.(xlsx|xls)$/i.test(nombre);

      if (!esPdf && !esExcel) {
        console.log('[VentasCotizaciones] Formato no soportado:', {
          nombre: asset.name,
          mime: asset.mimeType,
        });
        return;
      }

      setCargandoArchivo(true);

      if (esPdf) {
        const token = await storage.getToken();
        if (!token) {
          console.log('[VentasCotizaciones] No hay token de sesión para leer PDF en servidor.');
          return;
        }

        // Misma lectura de PDF que Perfiles EMO (extractPerfilPdfTablesV2 en backend).
        const res = await api.importPdfPerfilTablas(
          {
            uri: asset.uri,
            name: asset.name,
            file: Platform.OS === 'web' ? (asset.file ?? null) : null,
            mimeType: asset.mimeType ?? 'application/pdf',
          },
          token
        );

        console.group(`[VentasCotizaciones] PDF (tablas, mismo extractor que Perfiles): ${asset.name ?? '(sin nombre)'}`);
        console.log('Meta:', { numpages: res.numpages, tablas: res.tables?.length ?? 0 });
        (res.tables || []).forEach((t) => {
          console.group(`Tabla ${t.id}: ${t.nombre} (${t.filas}×${t.columnas})`);
          logTablaCeldasEnConsola(t.celdas, 'Vista en rejilla (columnas = col 1, col 2, …):');
          console.groupEnd();
        });
        console.groupEnd();

        // Cotización: aquí irá la lógica propia (mapear tablas → ítems de cotización, etc.).
        // La extracción de celdas ya viene en `res.tables`.

        return;
      }

      const sheets = await readExcelAllSheetsForConsole(asset);
      console.group(`[VentasCotizaciones] Excel leído: ${asset.name ?? '(sin nombre)'}`);
      console.log('Resumen:', {
        totalSheets: sheets.length,
        sheetNames: sheets.map((s) => s.sheetName),
        sheetKinds: sheets.map((s) => ({ sheet: s.sheetName, kind: s.sheetKind, score: s.relevanceScore })),
      });
      for (const sheet of sheets) {
        console.group(`Hoja: ${sheet.sheetName} [${sheet.sheetKind}]`);
        console.log('Encabezados (con categoría):', sheet.headers);
        console.log('Bloques y subcategorías:', sheet.groupedHeaders);
        console.log('Fila de cabecera detectada:', sheet.headerRowNumber);
        console.log('Filas de datos detectadas:', sheet.dataRowCount);
        console.log('Secciones de tabla (bloques contiguos; fila vacía = nueva tabla):', sheet.tableSections);
        if (sheet.parsedSubTables && sheet.parsedSubTables.length > 0) {
          console.log(
            'Tablas parseadas (cabeceras multinivel + datos):',
            sheet.parsedSubTables.map((t) => ({
              label: t.label,
              filasCabecera: t.headerRowCount,
              columnas: t.columnNames,
              dataStartRow: t.dataStartRow,
              filasDatos: t.dataRows.length,
              rango: `${t.startRow}-${t.endRow}`,
            }))
          );
          sheet.parsedSubTables.forEach((t, idx) => {
            console.group(`  Tabla ${idx + 1}: ${t.label} (${t.startRow}-${t.endRow})`);
            const headerAsTable = t.headerRowsRaw.map((row, rowIdx) => {
              const out: Record<string, string | number> = { filaCabecera: rowIdx + 1 };
              for (let i = 0; i < t.columnNames.length; i++) {
                const key = t.columnNames[i] || `col_${i + 1}`;
                out[key] = row[i] ?? '';
              }
              return out;
            });
            if (headerAsTable.length > 0) {
              console.log('Cabecera (vista tabular):');
              console.table(headerAsTable);
            }

            const dataAsTable = t.dataRows.map((dr) => ({ fila: dr.sheetRowNumber, ...dr.record }));
            if (dataAsTable.length > 0) {
              console.log('Datos (vista tabular):');
              console.table(dataAsTable);
            } else {
              // Evita que la consola muestre solo arrays ambiguos cuando el bloque no tiene filas de datos detectadas.
              console.table([{ aviso: 'Sin filas de datos detectadas en este bloque', rango: `${t.startRow}-${t.endRow}` }]);
            }
            console.groupEnd();
          });
        }
        console.log('Filas (desde cabecera):', sheet.rows);
        console.table(sheet.tableRows);
        console.groupEnd();
      }
      console.groupEnd();
    } catch (error) {
      console.error('[VentasCotizaciones] Error al leer archivo de vendedor:', error);
    } finally {
      setCargandoArchivo(false);
    }
  }, []);

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      {notificacionCotizacionAprobada && (
        <TouchableOpacity
          style={[styles.notificationWrapper, { top: getSafeContentPaddingTop() }]}
          onPress={() => {
            router.push('/(tabs)/ventas-facturas');
            cerrarNotificacionAprobacion();
          }}
          activeOpacity={1}
        >
          <Notification
            type="success"
            message="Cotización aprobada"
            subText={`Pedido ${notificacionCotizacionAprobada.pedidoNumero} - Toca para ir a Facturas`}
            visible
            autoHide
            duration={5000}
            onClose={cerrarNotificacionAprobacion}
          />
        </TouchableOpacity>
      )}
      <TuSaludTabScreenHeader title="Cotizaciones" subtitle="Recibe, crea y gestiona cotizaciones" />
      <View style={styles.content}>
        <TouchableOpacity
          style={styles.uploadBtn}
          onPress={handleSubirArchivoVendedor}
          activeOpacity={0.75}
          disabled={cargandoArchivo}
        >
          {cargandoArchivo ? (
            <ActivityIndicator size="small" color="#1f6aa5" />
          ) : (
            <Ionicons name="cloud-upload-outline" size={18} color="#1f6aa5" />
          )}
          <ThemedText style={styles.uploadBtnText}>
            {cargandoArchivo ? 'Leyendo archivo...' : 'Subir archivo (PDF/Excel)'}
          </ThemedText>
        </TouchableOpacity>
        <CotizacionesView rol="vendedor" />
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  notificationWrapper: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  content: { flex: 1, paddingHorizontal: 20 },
  uploadBtn: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#1f6aa5',
    backgroundColor: '#1f6aa512',
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  uploadBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f6aa5',
  },
});
