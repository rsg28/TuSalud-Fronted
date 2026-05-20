import { useState, useCallback, useEffect, type ReactNode } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  Platform,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { ThemedText } from '@/components/themed-text';
import { Notification } from '@/components/notification';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';
import { getLabelEstadoPedido } from '@/utils/estadoPedido';
import { excelToCsv } from '@/utils/excelToCsv';
import { pdfTextoEmbebidoEsProbablementeVacio } from '@/utils/pdfTextoEmbebido';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { setImportacionHandoffContenido } from '@/utils/importacionHandoff';

type ClientePacientesProps = {
  onImportError?: (message: string) => void;
  /** Cabecera de pantalla (ej. bloque de título); va dentro del scroll para que no quede fija */
  screenHeader?: ReactNode;
  /** true dentro del tab «Mi empresa»: el padre ya aplica padding horizontal */
  embedded?: boolean;
};

function showImportError(
  setLocal: (msg: string | null) => void,
  onImportError?: (message: string) => void,
  msg?: string
) {
  const message = msg ?? 'Error al importar archivo';
  onImportError?.(message);
  setTimeout(() => setLocal(message), 0);
}

export function ClientePacientes({ onImportError, screenHeader, embedded }: ClientePacientesProps) {
  const primaryColor = useThemeColor({}, 'primary');
  const { setDatosImportadosPendientes, pedidosClienteListaVersion } = useVentasContext();
  const { listarMisPedidos } = usePedidos();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  /** PDF (texto embebido) o imagen (OCR en servidor). */
  const [docServidorSubiendo, setDocServidorSubiendo] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const res = await listarMisPedidos({ limit: 100 });
      const lista = res.pedidos ?? [];
      setPedidos(lista);
      setNotification(null);
    } catch (e) {
      setPedidos([]);
      const msg = e instanceof Error ? e.message : 'No se pudieron cargar los pedidos';
      setNotification(msg);
      console.warn('[TuSalud:pedidos] LISTAR ← ERROR', { mensaje: msg, error: e });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [listarMisPedidos]);

  /** Al volver desde «Nuevo pedido» el tab puede seguir montado sin remount: recargar al enfocar (sin spinner si ya había datos). */
  useFocusEffect(
    useCallback(() => {
      void cargar();
    }, [cargar])
  );

  /** Tras POST crear pedido, editar-pedido incrementa la versión aunque el foco no cambie (stack + tabs + web). */
  useEffect(() => {
    if (pedidosClienteListaVersion === 0) return;
    void cargar();
  }, [pedidosClienteListaVersion, cargar]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    cargar();
  }, [cargar]);

  // Pedidos donde el cliente puede seguir trabajando (no completados)
  const misPedidos = pedidos.filter(
    (p) => p.estado !== 'COMPLETADO'
  );

  const handleNuevoPedido = () => {
    router.push('/editar-pedido');
  };

  const handleImportarYAbrir = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'text/plain',
          'text/csv',
          'application/csv',
          'application/pdf',
          'image/jpeg',
          'image/png',
          'image/webp',
          'image/gif',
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
      const esImagenOcr =
        /^image\/(jpeg|jpg|png|webp|gif)$/i.test(mime) ||
        /\.(jpe?g|png|webp|gif)$/i.test(nombre);

      if (esPdf || esImagenOcr) {
        setDocServidorSubiendo(true);
        try {
          const token = await storage.getToken();
          if (!token) {
            showImportError(setNotification, onImportError, 'Inicie sesión');
            Alert.alert(
              'Sesión requerida',
              'Inicie sesión para leer PDF o imagen en el servidor (texto embebido u OCR).'
            );
            return;
          }
          const mimeEnv =
            asset.mimeType ||
            (esPdf ? 'application/pdf' : esImagenOcr ? 'image/jpeg' : 'application/octet-stream');
          const res = await api.importPdfTextoEmbebido(
            {
              uri: asset.uri,
              name: asset.name,
              file: Platform.OS === 'web' ? asset.file ?? null : null,
              mimeType: mimeEnv,
            },
            token
          );
          if (pdfTextoEmbebidoEsProbablementeVacio(res.text)) {
            if (__DEV__) {
              console.log('[Import · sin texto útil tras leer en servidor]', {
                archivo: asset.name ?? null,
                numpages: res.numpages,
                modo: res.mode,
                longitudTexto: (res.text || '').length,
              });
            }
            if (res.mode === 'image-ocr') {
              Alert.alert(
                'Imagen sin texto reconocible',
                'El OCR no obtuvo texto suficiente. Use una foto más nítida, buena luz y que el documento ocupe buena parte del encuadre. También puede usar PDF con texto, Excel o CSV.'
              );
            } else {
              Alert.alert(
                'PDF sin texto seleccionable',
                'No se obtuvo texto útil del PDF (suele pasar con PDF escaneado). Use una imagen nítida del mismo documento (se aplicará OCR), Excel o un PDF con texto embebido.'
              );
            }
            return;
          }
          setImportacionHandoffContenido(res.text);
          setDatosImportadosPendientes(res.text);
          queueMicrotask(() => {
            router.push('/importar-empleados-pedido');
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'No se pudo leer el archivo';
          console.error('[Import PDF/imagen] fallo:', err);
          showImportError(setNotification, onImportError, msg.slice(0, 80));
          Alert.alert(
            'No se pudo leer el archivo',
            `${msg}\n\nDespliegue el backend con /api/import/pdf-texto-embebido y dependencia tesseract.js. En local, EXPO_PUBLIC_API_URL a su servidor.`
          );
        } finally {
          setDocServidorSubiendo(false);
        }
        return;
      }

      const extensionPermitida = /\.(txt|csv|xlsx|xls)$/i.test(nombre);
      const formatoNoPermitido =
        /\.(zip|rar|exe|doc|docx|ppt|pptx|json|xml|html|htm|bmp|svg|heic)$/i.test(nombre) ||
        (!extensionPermitida && !mime.includes('csv') && !mime.includes('spreadsheet') && !mime.includes('excel') && mime !== 'text/plain');

      if (formatoNoPermitido) {
        const msgToast = 'Formato de archivo no permitido';
        const msg =
          'Solo se aceptan texto, CSV, Excel, PDF o imagen (.txt, .csv, .xlsx, .pdf, .jpg, .png, .webp, .gif). El .xls antiguo no está soportado; guárdelo como .xlsx.';
        showImportError(setNotification, onImportError, msgToast);
        Alert.alert('Formato no permitido', msg);
        return;
      }

      const esExcel =
        mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        mime === 'application/vnd.ms-excel' ||
        /\.(xlsx|xls)$/i.test(nombre);

      let content: string;

      if (esExcel) {
        const esXlsLegacy = /\.xls$/i.test(nombre) && !/\.xlsx$/i.test(nombre);
        if (esXlsLegacy) {
          const msgToast = 'Formato Excel antiguo';
          const msg =
            'El formato .xls (Excel 97–2003) no está soportado. Guarde el archivo como .xlsx e inténtelo de nuevo.';
          showImportError(setNotification, onImportError, msgToast);
          Alert.alert('Formato no soportado', msg);
          return;
        }
        if (Platform.OS === 'web' && asset.file) {
          const ab = await asset.file.arrayBuffer();
          content = await excelToCsv(ab, false);
        } else {
          const base64 = await FileSystem.readAsStringAsync(asset.uri, {
            encoding: 'base64',
          });
          content = await excelToCsv(base64, true);
        }
        if (!content || !content.trim()) {
          const msgToast = 'Archivo vacío';
          const msg = 'La hoja de Excel no tiene datos.';
          showImportError(setNotification, onImportError, msgToast);
          Alert.alert('Archivo vacío', msg);
          return;
        }
      } else {
        if (Platform.OS === 'web' && asset.file) {
          content = await asset.file.text();
        } else {
          content = await FileSystem.readAsStringAsync(asset.uri, {
            encoding: 'utf8',
          });
        }
        if (!content || !content.trim()) {
          const msgToast = 'Archivo vacío';
          const msg = 'El archivo no contiene texto. Use un archivo CSV o de texto con datos de empleados.';
          showImportError(setNotification, onImportError, msgToast);
          Alert.alert('Archivo vacío', msg);
          return;
        }
        const caracteresImprimibles = content.replace(/[\s\r\n]/g, '').length;
        const total = content.length;
        if (total > 100 && caracteresImprimibles < total * 0.5) {
          const msgToast = 'Archivo no válido';
          const msg =
            'El contenido no parece ser un archivo de texto o CSV válido. Use un archivo con columnas (por ejemplo DNI, Nombre, Cargo, Área).';
          showImportError(setNotification, onImportError, msgToast);
          Alert.alert('Archivo no válido', msg);
          return;
        }
      }

      if (!content || content.trim().length === 0) {
        const msgToast = 'Archivo vacío';
        const msg =
          'El archivo no tiene contenido. Use un archivo con datos de empleados (columnas como DNI, Nombre, Cargo, Área).';
        onImportError?.(msgToast);
        Alert.alert('Archivo vacío', msg);
        return;
      }
      setImportacionHandoffContenido(content);
      setDatosImportadosPendientes(content);
      queueMicrotask(() => {
        router.push('/importar-empleados-pedido');
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo leer el archivo';
      showImportError(setNotification, onImportError, 'Error al importar archivo');
      Alert.alert('Error al importar', msg);
    }
  };

  const handleVerPedido = (id: number) => {
    router.push({ pathname: '/detalle-pedido', params: { id: String(id) } });
  };

  return (
    <View style={styles.container}>
      {notification && (
        <View style={styles.notificationWrapper} pointerEvents="box-none">
          <Notification
            type="error"
            message={notification}
            visible
            autoHide
            duration={5000}
            onClose={() => setNotification(null)}
          />
        </View>
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
        {screenHeader}
        <View
          style={[
            styles.scrollInner,
            !embedded && styles.scrollInnerPadH,
            !!screenHeader && styles.scrollInnerBelowHeader,
          ]}
        >
          {/* Acciones principales */}
          <View style={styles.actionsBar}>
            <TouchableOpacity
              style={[styles.heroBtnPrimary, { backgroundColor: primaryColor }]}
              onPress={handleNuevoPedido}
              activeOpacity={0.85}
            >
              <Ionicons name="add-circle-outline" size={20} color="#fff" />
              <ThemedText style={styles.heroBtnPrimaryText}>Nuevo pedido</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.heroBtnSecondary, { borderColor: primaryColor + '60', backgroundColor: primaryColor + '0c' }]}
              onPress={handleImportarYAbrir}
              disabled={docServidorSubiendo}
              activeOpacity={0.85}
            >
              {docServidorSubiendo ? (
                <ActivityIndicator size="small" color={primaryColor} />
              ) : (
                <Ionicons name="document-attach-outline" size={20} color={primaryColor} />
              )}
              <ThemedText style={[styles.heroBtnSecondaryText, { color: primaryColor }]} numberOfLines={1}>
                {docServidorSubiendo ? 'Leyendo…' : 'Subir archivo'}
              </ThemedText>
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator size="large" color={primaryColor} />
              <ThemedText style={styles.loadingText}>Cargando pedidos...</ThemedText>
            </View>
          ) : misPedidos.length === 0 ? (
            <View style={[styles.emptyCard, { borderColor: primaryColor + '22' }]}>
              <View style={[styles.emptyIconCircle, { backgroundColor: primaryColor + '15' }]}>
                <Ionicons name="document-text-outline" size={40} color={primaryColor} />
              </View>
              <ThemedText style={styles.emptyTitle}>No hay pedidos activos</ThemedText>
              <ThemedText style={styles.emptySubtitle}>
                Crea un nuevo pedido o importa empleados desde un archivo para comenzar.
              </ThemedText>
              <TouchableOpacity
                style={[styles.emptyBtn, { backgroundColor: primaryColor }]}
                onPress={handleNuevoPedido}
                activeOpacity={0.85}
              >
                <Ionicons name="add" size={18} color="#fff" />
                <ThemedText style={styles.emptyBtnText}>Crear primer pedido</ThemedText>
              </TouchableOpacity>
            </View>
          ) : (
            misPedidos.map((p) => {
              const estadoLabel = getLabelEstadoPedido(p);
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.card, { borderColor: primaryColor + '28', borderLeftColor: primaryColor }]}
                  onPress={() => handleVerPedido(p.id)}
                  activeOpacity={0.8}
                >
                  <View style={styles.cardMain}>
                    <View style={styles.cardBody}>
                      <ThemedText style={[styles.numero, { color: primaryColor }]}>{p.numero_pedido}</ThemedText>
                      <View style={styles.cardMeta}>
                        <Ionicons name="people-outline" size={14} color="#888" />
                        <ThemedText style={styles.meta}>
                          {(p.total_empleados ?? 0)} empleados
                        </ThemedText>
                      </View>
                    </View>
                    <View style={styles.cardRight}>
                      <View style={[styles.estadoBadge, { backgroundColor: primaryColor + '18' }]}>
                        <ThemedText style={[styles.estadoBadgeText, { color: primaryColor }]} numberOfLines={1}>
                          {estadoLabel}
                        </ThemedText>
                      </View>
                      <View style={[styles.cardBtn, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '10' }]}>
                        <Ionicons name="chevron-forward" size={20} color={primaryColor} />
                      </View>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  notificationWrapper: {
    position: Platform.select({ web: 'fixed', default: 'absolute' }) as 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  /* Acciones */
  actionsBar: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 4,
  },
  heroBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: 12,
  },
  heroBtnPrimaryText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  heroBtnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  heroBtnSecondaryText: {
    fontWeight: '700',
    fontSize: 14,
  },
  /* List */
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 0 },
  scrollInner: {
    gap: 12,
  },
  scrollInnerPadH: {
    paddingHorizontal: 20,
  },
  scrollInnerBelowHeader: {
    paddingTop: 16,
  },
  loadingWrap: { paddingVertical: 48, alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  emptyCard: {
    padding: 32,
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    gap: 14,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { fontSize: 14, opacity: 0.65, textAlign: 'center', lineHeight: 20 },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 12,
    marginTop: 4,
  },
  emptyBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  cardMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardBody: { flex: 1, minWidth: 0 },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
  },
  cardRight: {
    alignItems: 'flex-end',
    gap: 8,
    flexShrink: 0,
  },
  estadoBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    maxWidth: 160,
  },
  estadoBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  cardBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numero: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 13, opacity: 0.65 },
});
