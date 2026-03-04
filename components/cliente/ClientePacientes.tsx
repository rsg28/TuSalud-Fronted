import { useState, useEffect, useCallback } from 'react';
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
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';

export function ClientePacientes() {
  const primaryColor = useThemeColor({}, 'primary');
  const { setDatosImportadosPendientes } = useVentasContext();
  const { listarMisPedidos } = usePedidos();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const res = await listarMisPedidos({ limit: 100 });
      setPedidos(res.pedidos ?? []);
    } catch {
      setPedidos([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [listarMisPedidos]);

  useEffect(() => {
    setLoading(true);
    cargar();
  }, [cargar]);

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
        type: Platform.OS === 'web' ? '*/*' : ['text/plain', 'text/csv', 'application/csv'],
        copyToCacheDirectory: true,
        base64: false,
      });

      if (result.canceled) return;

      const asset = result.assets[0];
      let content: string;

      if (Platform.OS === 'web' && asset.file) {
        content = await asset.file.text();
      } else {
        content = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: 'utf8',
        });
      }
      setDatosImportadosPendientes(content);
      router.push('/editar-pedido');
      Alert.alert('Archivo importado', `Se cargaron los datos de "${asset.name}". Complete el pedido.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo leer el archivo';
      Alert.alert('Error al importar', msg);
    }
  };

  const handleVerPedido = (id: number) => {
    router.push({ pathname: '/detalle-pedido', params: { id: String(id) } });
  };

  return (
    <View style={styles.container}>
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
      >
        <Ionicons name="document-attach-outline" size={22} color={primaryColor} />
        <ThemedText style={[styles.btnImportarText, { color: primaryColor }]}>
          Importar desde archivo (.txt, .csv)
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
  btnImportarMain: { marginBottom: 16 },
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  modalIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  modalMessage: {
    fontSize: 15,
    opacity: 0.85,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 22,
  },
  modalError: {
    fontSize: 13,
    color: '#e74c3c',
    marginBottom: 12,
    textAlign: 'center',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
    justifyContent: 'center',
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  modalBtnSecondary: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
  },
  modalBtnDanger: {},
  modalBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  modalBtnTextSecondary: { fontWeight: '600', fontSize: 15 },
});
