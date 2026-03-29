import { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  ActivityIndicator,
  Modal,
  Pressable,
  Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';

/** Estados en los que el cliente puede aprobar o rechazar (cotización enviada por vendedor). */
const ESTADOS_PENDIENTES_CLIENTE = ['ENVIADA', 'ENVIADA_AL_CLIENTE'];

export default function VerCotizacionClienteScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;

  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const { obtenerCotizacion, obtenerItemsCotizacion, actualizarEstado } = useCotizaciones();
  const { obtenerPedido } = usePedidos();

  const [cotizacion, setCotizacion] = useState<Awaited<ReturnType<typeof obtenerCotizacion>> | null>(null);
  const [items, setItems] = useState<Array<{ nombre: string; cantidad: number; precio_final: number }>>([]);
  const [pedidoNumero, setPedidoNumero] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [aprobando, setAprobando] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [modalRechazo, setModalRechazo] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState('');

  useEffect(() => {
    if (!cotizacionId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const [cot, itemsApi] = await Promise.all([
          obtenerCotizacion(cotizacionId),
          obtenerItemsCotizacion(cotizacionId),
        ]);
        if (cancelled) return;
        setCotizacion(cot);
        setItems(
          itemsApi.map((i) => ({
            nombre: i.nombre,
            cantidad: i.cantidad,
            precio_final: i.precio_final,
          }))
        );
        if (cot.pedido_id) {
          const ped = await obtenerPedido(cot.pedido_id);
          if (!cancelled) setPedidoNumero(ped?.numero_pedido ?? null);
        }
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Error al cargar');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cotizacionId, obtenerCotizacion, obtenerItemsCotizacion, obtenerPedido]);

  const esPendienteCliente =
    !!cotizacion?.estado && ESTADOS_PENDIENTES_CLIENTE.includes(cotizacion.estado);
  // Caso especial: si el propio cliente creó y envió la cotización (ENVIADA, creador_tipo=CLIENTE),
  // no debe poder "aprobarse a sí mismo".
  const esAutoEnviadaPorCliente =
    cotizacion?.creador_tipo === 'CLIENTE' && cotizacion?.estado === 'ENVIADA';

  const puedeAprobarRechazar = esPendienteCliente && !esAutoEnviadaPorCliente;

  const total = items.reduce((s, i) => s + i.precio_final * i.cantidad, 0);

  const handleAprobar = useCallback(async () => {
    if (!cotizacionId) return;
    setAprobando(true);
    try {
      await actualizarEstado(cotizacionId, 'APROBADA');
      setCotizacion((prev) => (prev ? { ...prev, estado: 'APROBADA' } : null));
      router.back();
    } catch {
      // error en hook
    } finally {
      setAprobando(false);
    }
  }, [cotizacionId, actualizarEstado]);

  const handleRechazar = useCallback(async () => {
    if (!cotizacionId || !motivoRechazo.trim()) return;
    setRechazando(true);
    try {
      await actualizarEstado(cotizacionId, 'RECHAZADA', { mensaje_rechazo: motivoRechazo.trim() });
      setCotizacion((prev) => (prev ? { ...prev, estado: 'RECHAZADA', mensaje_rechazo: motivoRechazo.trim() } : null));
      setModalRechazo(false);
      setMotivoRechazo('');
      router.back();
    } catch {
      // error en hook
    } finally {
      setRechazando(false);
    }
  }, [cotizacionId, motivoRechazo, actualizarEstado]);

  if (!cotizacionId) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText style={styles.error}>Cotización no especificada</ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (loading) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando cotización...</ThemedText>
          </View>
        </View>
      </ThemedView>
    );
  }

  if (loadError || !cotizacion) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText style={styles.error}>{loadError || 'Cotización no encontrada'}</ThemedText>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="subtitle" style={[styles.title, { color: '#000' }]}>
            Cotización
          </ThemedText>
        </View>
        <ThemedText style={styles.subtitle}>{cotizacion.numero_cotizacion}</ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.infoCard, { borderColor: primaryColor + '25' }]}>
          <View style={styles.infoRow}>
            <View style={styles.infoBlock}>
              <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Cotización</ThemedText>
              <ThemedText style={styles.infoValue} numberOfLines={1}>{cotizacion.numero_cotizacion}</ThemedText>
            </View>
            {pedidoNumero && (
              <View style={styles.infoBlock}>
                <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Pedido</ThemedText>
                <ThemedText style={styles.infoValue} numberOfLines={1}>{pedidoNumero}</ThemedText>
              </View>
            )}
          </View>
        </View>

        <ThemedText style={styles.sectionTitle}>Ítems</ThemedText>
        {items.length === 0 ? (
          <View style={[styles.tablaVacia, { borderColor: primaryColor + '25' }]}>
            <ThemedText style={styles.tablaVaciaText}>Sin ítems</ThemedText>
          </View>
        ) : (
          <View style={[styles.tabla, { borderColor: primaryColor + '20' }]}>
            <View style={[styles.tablaHeader, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '30' }]}>
              <View style={styles.tablaColNombre}>
                <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Examen</ThemedText>
              </View>
              <View style={styles.tablaColCant}>
                <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Cant.</ThemedText>
              </View>
              <View style={styles.tablaColPrecio}>
                <ThemedText style={[styles.tablaHeaderText, styles.tablaHeaderRight, { color: primaryColor }]}>Precio</ThemedText>
              </View>
            </View>
            {items.map((item, idx) => (
              <View key={idx} style={[styles.tablaRow, { borderBottomColor: primaryColor + '12' }]}>
                <View style={styles.tablaColNombre}>
                  <ThemedText style={styles.tablaNombre} numberOfLines={2}>{item.nombre}</ThemedText>
                </View>
                <View style={styles.tablaColCant}>
                  <ThemedText style={styles.tablaNombre}>{item.cantidad}</ThemedText>
                </View>
                <View style={styles.tablaColPrecio}>
                  <ThemedText style={[styles.tablaNombre, { color: primaryColor }]}>
                    S/ {(item.precio_final * item.cantidad).toFixed(2)}
                  </ThemedText>
                </View>
              </View>
            ))}
          </View>
        )}

        {items.length > 0 && (
          <View style={[styles.totalRow, { borderTopColor: primaryColor + '30' }]}>
            <ThemedText style={styles.totalLabel}>Total</ThemedText>
            <ThemedText style={[styles.totalValue, { color: primaryColor }]}>S/ {total.toFixed(2)}</ThemedText>
          </View>
        )}

        {cotizacion.estado === 'RECHAZADA' && cotizacion.mensaje_rechazo && (
          <View style={[styles.rechazoBox, { borderColor: '#dc262620', backgroundColor: '#dc262608' }]}>
            <ThemedText style={[styles.rechazoLabel, { color: '#dc2626' }]}>Motivo del rechazo</ThemedText>
            <ThemedText style={styles.rechazoText}>{cotizacion.mensaje_rechazo}</ThemedText>
          </View>
        )}

        {cotizacion.notas_manager && (
          <View style={[styles.rechazoBox, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '08' }]}>
            <ThemedText style={[styles.rechazoLabel, { color: primaryColor }]}>Notas del manager</ThemedText>
            <ThemedText style={styles.rechazoText}>{cotizacion.notas_manager}</ThemedText>
          </View>
        )}

        <View style={styles.spacer} />
      </ScrollView>

      {puedeAprobarRechazar && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '15' }]}>
          <TouchableOpacity
            style={[styles.btnFooter, styles.btnRechazar]}
            onPress={() => setModalRechazo(true)}
            disabled={aprobando || rechazando}
          >
            <Ionicons name="close-circle-outline" size={22} color="#dc2626" />
            <ThemedText style={[styles.btnFooterText, { color: '#dc2626' }]}>Rechazar</ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btnFooter, styles.btnAprobar, { backgroundColor: primaryColor }]}
            onPress={handleAprobar}
            disabled={aprobando || rechazando}
          >
            {aprobando ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={22} color="#fff" />
                <ThemedText style={[styles.btnFooterText, styles.btnAprobarText]}>Aprobar</ThemedText>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      </View>

      <Modal visible={modalRechazo} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => !rechazando && setModalRechazo(false)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>Rechazar cotización</ThemedText>
            <ThemedText style={styles.modalSubtitle}>Indique el motivo del rechazo (obligatorio):</ThemedText>
            <TextInput
              style={[styles.textArea, { borderColor: primaryColor + '40' }]}
              multiline
              numberOfLines={4}
              value={motivoRechazo}
              onChangeText={setMotivoRechazo}
              placeholder="Ej: Los precios superan nuestro presupuesto..."
              placeholderTextColor="#999"
              editable={!rechazando}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => { setModalRechazo(false); setMotivoRechazo(''); }}
                disabled={rechazando}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnRechazar]}
                onPress={handleRechazar}
                disabled={rechazando || !motivoRechazo.trim()}
              >
                {rechazando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnRechazarText}>Rechazar</ThemedText>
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
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 1000, alignSelf: 'center', width: '100%' },
  header: {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  backBtn: { padding: 4 },
  title: { flex: 1, marginBottom: 0 },
  subtitle: { fontSize: 14, opacity: 0.75, marginTop: 0 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 24 },
  error: { fontSize: 16, padding: 20 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  infoCard: { borderRadius: 14, padding: 18, borderWidth: 1, marginBottom: 24 },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  infoBlock: { minWidth: 120, flex: 1 },
  infoLabel: { fontSize: 12, fontWeight: '600', opacity: 0.7, marginBottom: 4 },
  infoValue: { fontSize: 15, fontWeight: '600' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  tablaVacia: { padding: 24, borderRadius: 14, borderWidth: 1, alignItems: 'center' },
  tablaVaciaText: { fontSize: 14, opacity: 0.7 },
  tabla: { borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1.5,
  },
  tablaHeaderText: { fontSize: 12, fontWeight: '700' },
  tablaHeaderRight: { textAlign: 'right' },
  tablaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  tablaColNombre: { flex: 1, minWidth: 0, paddingRight: 8 },
  tablaColCant: { width: 48, alignItems: 'center' },
  tablaColPrecio: { width: 100, alignItems: 'flex-end' },
  tablaNombre: { fontSize: 13, fontWeight: '600' },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 20,
    marginTop: 20,
    borderTopWidth: 1,
  },
  totalLabel: { fontSize: 18, fontWeight: '700' },
  totalValue: { fontSize: 22, fontWeight: '700' },
  rechazoBox: { marginTop: 20, padding: 16, borderRadius: 12, borderWidth: 1 },
  rechazoLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  rechazoText: { fontSize: 14, opacity: 0.9 },
  spacer: { height: 20 },
  footer: {
    padding: 16,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 12,
  },
  btnFooter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  btnRechazar: { borderWidth: 1.5, borderColor: '#dc2626' },
  btnAprobar: {},
  btnFooterText: { fontWeight: '600', fontSize: 14 },
  btnAprobarText: { color: '#fff' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalBox: { backgroundColor: '#fff', borderRadius: 24, padding: 24, width: '100%', maxWidth: 380 },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  modalSubtitle: { fontSize: 14, opacity: 0.8, marginBottom: 12 },
  textArea: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: 20,
  },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 12, paddingHorizontal: 20 },
  modalBtn: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
  modalBtnRechazar: { backgroundColor: '#dc2626' },
  modalBtnRechazarText: { color: '#fff', fontWeight: '600' },
});
