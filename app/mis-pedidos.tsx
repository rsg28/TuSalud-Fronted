import { useCallback, useEffect, useState } from 'react';
import { useRouter, useFocusEffect } from 'expo-router';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
  Modal,
  Pressable,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { getLabelEstadoPedido } from '@/utils/estadoPedido';

export default function MisPedidosScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { listarMisPedidos } = usePedidos();
  const { listarCotizaciones, cotizaciones, actualizarEstado } = useCotizaciones();

  const [misPedidos, setMisPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalRechazar, setModalRechazar] = useState<{ cotId: number } | null>(null);
  const [mensajeRechazo, setMensajeRechazo] = useState('');
  const [savingRechazo, setSavingRechazo] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const { pedidos } = await listarMisPedidos({ limit: 100 });
      setMisPedidos(pedidos ?? []);
    } catch {
      setMisPedidos([]);
    }
  }, [listarMisPedidos]);

  const cargarCotizaciones = useCallback(async () => {
    try {
      await listarCotizaciones();
    } catch {
      // ignore
    }
  }, [listarCotizaciones]);

  const recargar = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([cargar(), cargarCotizaciones()]);
    setRefreshing(false);
  }, [cargar, cargarCotizaciones]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      Promise.all([cargar(), cargarCotizaciones()]).finally(() => setLoading(false));
    }, [cargar, cargarCotizaciones])
  );

  // Cotizaciones enviadas al cliente (pendientes de aprobar) que pertenecen a mis pedidos
  const cotizacionesPendientes = cotizaciones.filter(
    (c) =>
      c.estado === 'ENVIADA_AL_CLIENTE' &&
      misPedidos.some((p) => p.id === c.pedido_id)
  );

  const handleAprobar = useCallback(
    async (cotId: number) => {
      try {
        await actualizarEstado(cotId, 'APROBADA');
        await recargar();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'Error al aprobar';
        Alert.alert('Error', msg);
      }
    },
    [actualizarEstado, recargar]
  );

  const handleRechazarConfirm = useCallback(async () => {
    if (!modalRechazar) return;
    const { cotId } = modalRechazar;
    setSavingRechazo(true);
    try {
      await actualizarEstado(cotId, 'RECHAZADA', {
        mensaje_rechazo: mensajeRechazo.trim() || undefined,
      });
      setModalRechazar(null);
      setMensajeRechazo('');
      await recargar();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al rechazar';
      Alert.alert('Error', msg);
    } finally {
      setSavingRechazo(false);
    }
  }, [modalRechazar, mensajeRechazo, actualizarEstado, recargar]);

  return (
    <ThemedView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          Mis Pedidos
        </ThemedText>
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={recargar} colors={[primaryColor]} />
          }
        >
          {cotizacionesPendientes.length > 0 && (
            <View style={[styles.section, { borderColor: primaryColor + '30' }]}>
              <ThemedText style={styles.sectionTitle}>Cotizaciones pendientes de aprobar</ThemedText>
              {cotizacionesPendientes.map((cot) => (
                <View key={cot.id} style={[styles.card, { borderColor: primaryColor + '40' }]}>
                  <ThemedText style={[styles.numero, { color: primaryColor }]}>
                    {cot.numero_cotizacion}
                  </ThemedText>
                  <ThemedText style={styles.pedido}>Pedido: {cot.pedido_numero}</ThemedText>
                  {Array.isArray(cot.items) && cot.items.length > 0 && (
                    <View style={styles.items}>
                      {cot.items.map((i) => (
                        <ThemedText key={i.examen_id} style={styles.itemRow}>
                          {i.nombre} x{i.cantidad} — S/ {i.precio_final.toFixed(2)} c/u
                        </ThemedText>
                      ))}
                    </View>
                  )}
                  <ThemedText style={styles.total}>Total: S/ {cot.total.toFixed(2)}</ThemedText>
                  <View style={styles.actions}>
                    <TouchableOpacity
                      style={[styles.btnRechazar, { borderColor: '#cc0000' }]}
                      onPress={() => setModalRechazar({ cotId: cot.id })}
                    >
                      <Ionicons name="close-circle-outline" size={20} color="#cc0000" />
                      <ThemedText style={styles.btnRechazarText}>Rechazar</ThemedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btnAprobar, { backgroundColor: primaryColor }]}
                      onPress={() => handleAprobar(cot.id)}
                    >
                      <Ionicons name="checkmark-circle-outline" size={20} color="#fff" />
                      <ThemedText style={styles.btnAprobarText}>Aprobar</ThemedText>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

          <ThemedText style={styles.sectionTitle}>Todos mis pedidos</ThemedText>
          {misPedidos.length === 0 ? (
            <ThemedText style={styles.empty}>No tienes pedidos</ThemedText>
          ) : (
            misPedidos.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={[styles.card, { borderColor: primaryColor + '30' }]}
                onPress={() => router.push({ pathname: '/detalle-pedido', params: { id: String(p.id) } })}
              >
                <View style={styles.cardHeader}>
                  <ThemedText style={[styles.numero, { color: primaryColor }]}>
                    {p.numero_pedido}
                  </ThemedText>
                  <View style={[styles.badge, { backgroundColor: primaryColor + '20' }]}>
                    <ThemedText style={[styles.badgeText, { color: primaryColor }]}>
                      {getLabelEstadoPedido(p)}
                    </ThemedText>
                  </View>
                </View>
                <ThemedText style={styles.meta}>
                  {p.total_empleados ?? 0} empleados
                </ThemedText>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}

      {/* Modal rechazar con motivo */}
      <Modal
        visible={modalRechazar !== null}
        transparent
        animationType="fade"
        onRequestClose={() => !savingRechazo && setModalRechazar(null)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !savingRechazo && setModalRechazar(null)}
        >
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>Rechazar cotización</ThemedText>
            <ThemedText style={styles.modalSubtitle}>Indica el motivo (opcional)</ThemedText>
            <TextInput
              style={styles.modalInput}
              value={mensajeRechazo}
              onChangeText={setMensajeRechazo}
              placeholder="Motivo del rechazo..."
              placeholderTextColor="#999"
              multiline
              numberOfLines={3}
              editable={!savingRechazo}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => !savingRechazo && setModalRechazar(null)}
                disabled={savingRechazo}
              >
                <ThemedText style={styles.modalBtnCancelText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: '#cc0000' }]}
                onPress={handleRechazarConfirm}
                disabled={savingRechazo}
              >
                {savingRechazo ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.btnAprobarText}>Rechazar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 16,
    gap: 12,
  },
  backBtn: { padding: 4 },
  title: { flex: 1 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  section: {
    marginHorizontal: 20,
    marginBottom: 20,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    marginBottom: 12,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  numero: { fontSize: 16, fontWeight: '700' },
  pedido: { fontSize: 13, opacity: 0.7, marginBottom: 4 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  meta: { fontSize: 13, opacity: 0.7 },
  items: { marginVertical: 12 },
  itemRow: { fontSize: 13, marginBottom: 4 },
  total: { fontSize: 15, fontWeight: '600', marginBottom: 12 },
  actions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  btnRechazar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnRechazarText: { color: '#cc0000', fontWeight: '600' },
  btnAprobar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  btnAprobarText: { color: '#fff', fontWeight: '600' },
  empty: { fontSize: 14, opacity: 0.6, textAlign: 'center', padding: 40 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    width: '100%',
    maxWidth: 360,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  modalSubtitle: { fontSize: 13, opacity: 0.7, marginBottom: 12 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  modalActions: { flexDirection: 'row', gap: 12, marginTop: 16, justifyContent: 'flex-end' },
  modalBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, minWidth: 100, alignItems: 'center' },
  modalBtnCancel: { backgroundColor: '#eee' },
  modalBtnCancelText: { color: '#333' },
});
