import { useState, useCallback, useEffect } from 'react';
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
import { useUser } from '@/contexts/UserContext';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';
import { excelToCsv } from '@/utils/excelToCsv';
import { pdfTextoEmbebidoEsProbablementeVacio } from '@/utils/pdfTextoEmbebido';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { setImportacionHandoffContenido } from '@/utils/importacionHandoff';

type ClientePacientesProps = {
  onImportError?: (message: string) => void;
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

export function ClientePacientes({ onImportError }: ClientePacientesProps) {
  const primaryColor = useThemeColor({}, 'primary');
  const { setDatosImportadosPendientes, pedidosClienteListaVersion } = useVentasContext();
  const { user, isCliente, userType } = useUser();
  const { listarMisPedidos } = usePedidos();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  /** PDF (texto embebido) o imagen (OCR en servidor). */
  const [docServidorSubiendo, setDocServidorSubiendo] = useState(false);

  const cargar = useCallback(async () => {
    console.log('[TuSalud:pedidos] LISTAR → GET /api/pedidos/mios', {
      userIdSesion: user?.id ?? null,
      userRol: user?.rol ?? userType ?? null,
      isCliente,
      limite: 100,
    });
    try {
      const res = await listarMisPedidos({ limit: 100 });
      const lista = res.pedidos ?? [];
      setPedidos(lista);
      setNotification(null);
      const resumen = lista.map((p) => ({
        id: p.id,
        numero_pedido: p.numero_pedido,
        estado: p.estado,
        cliente_usuario_id: p.cliente_usuario_id ?? null,
        empresa_id: p.empresa_id,
        sede_id: p.sede_id,
      }));
      console.log('[TuSalud:pedidos] LISTAR ← OK', {
        total: lista.length,
        page: res.page,
        limit: res.limit,
        pedidos: resumen,
      });
    } catch (e) {
      setPedidos([]);
      const msg = e instanceof Error ? e.message : 'No se pudieron cargar los pedidos';
      setNotification(msg);
      console.warn('[TuSalud:pedidos] LISTAR ← ERROR', { mensaje: msg, error: e });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [listarMisPedidos, user?.id, user?.rol, userType, isCliente]);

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
            console.log('[Import · sin texto útil tras leer en servidor]', {
              archivo: asset.name ?? null,
              numpages: res.numpages,
              modo: res.mode,
              longitudTexto: (res.text || '').length,
            });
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
      <TouchableOpacity
        style={[styles.btnNuevo, { backgroundColor: primaryColor }]}
        onPress={handleNuevoPedido}
      >
        <Ionicons name="add" size={22} color="#fff" />
        <ThemedText style={styles.btnNuevoText}>Nuevo pedido</ThemedText>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.btnImportar, styles.btnImportarMain, { borderColor: primaryColor }]}
        onPress={handleImportarYAbrir}
        disabled={docServidorSubiendo}
      >
        {docServidorSubiendo ? (
          <ActivityIndicator size="small" color={primaryColor} />
        ) : (
          <Ionicons name="document-attach-outline" size={22} color={primaryColor} />
        )}
        <ThemedText style={[styles.btnImportarText, { color: primaryColor }]}>
          {docServidorSubiendo
            ? 'Leyendo en servidor…'
            : 'Subir archivo (.csv, .txt, .xlsx, .pdf, .jpg, …)'}
        </ThemedText>
      </TouchableOpacity>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando pedidos...</ThemedText>
          </View>
        ) : misPedidos.length === 0 ? (
          <View style={[styles.emptyCard, { borderColor: primaryColor + '30' }]}>
            <Ionicons name="document-text-outline" size={48} color={primaryColor} />
            <ThemedText style={styles.emptyTitle}>No hay pedidos activos</ThemedText>
            <ThemedText style={styles.emptySubtitle}>
              Crea un nuevo pedido o importa empleados desde un archivo
            </ThemedText>
          </View>
        ) : (
          misPedidos.map((p) => (
            <View key={p.id} style={[styles.card, { borderColor: primaryColor + '30' }]}>
              <View style={styles.cardMain}>
                <View style={styles.cardBody}>
                  <ThemedText style={[styles.numero, { color: primaryColor }]}>{p.numero_pedido}</ThemedText>
                  <ThemedText style={styles.meta}>
                    {(p.total_empleados ?? 0)} empleados
                  </ThemedText>
                </View>
                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={[styles.cardBtn, { borderColor: primaryColor, backgroundColor: primaryColor + '12' }]}
                    onPress={() => handleVerPedido(p.id)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="open-outline" size={24} color={primaryColor} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ))
        )}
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
  btnNuevo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 16,
  },
  btnNuevoText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  btnImportar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 2,
    borderStyle: 'dashed',
    marginBottom: 12,
  },
  btnImportarMain: { marginBottom: 8 },
  btnImportarText: { fontWeight: '600', fontSize: 14 },
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 12 },
  loadingWrap: { paddingVertical: 48, alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  emptyCard: {
    padding: 32,
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySubtitle: { fontSize: 14, opacity: 0.7, textAlign: 'center' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
  },
  cardMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardBody: { flex: 1, minWidth: 0 },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  cardBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numero: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  meta: { fontSize: 13, opacity: 0.7 },
});
