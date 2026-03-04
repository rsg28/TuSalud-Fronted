import { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  TouchableOpacity,
  Modal,
  Pressable,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { usePedidos } from '@/hooks/usePedidos';
import { useFacturas } from '@/hooks/useFacturas';
import type { Factura } from '@/constants/ventasData';

const ESTADO_COLORS: Record<string, { color: string; bgColor: string }> = {
  PENDIENTE: { color: '#cc8800', bgColor: '#ffaa0030' },
  PAGADA: { color: '#269b24', bgColor: '#04e40030' },
};

export function ClientePagos() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { listarMisPedidos } = usePedidos();
  const { facturas, listarFacturas, obtenerFactura, loading, error } = useFacturas();
  const [pedidoIds, setPedidoIds] = useState<Set<number>>(new Set());
  const [modalFactura, setModalFactura] = useState<Factura | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingDetalle, setLoadingDetalle] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [pedidosRes] = await Promise.all([
        listarMisPedidos({ limit: 100 }).then((r) => r.pedidos ?? []),
        listarFacturas(),
      ]);
      setPedidoIds(new Set((pedidosRes ?? []).map((p: { id: number }) => p.id)));
    } catch {
      setPedidoIds(new Set());
    } finally {
      setRefreshing(false);
    }
  }, [listarMisPedidos, listarFacturas]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    cargar();
  }, [cargar]);

  const misFacturas = facturas.filter((f) => pedidoIds.has(f.pedido_id));

  const handleAbrirModal = useCallback(
    async (f: Factura) => {
      setModalFactura(f);
      if (f.cotizacion_numero === '—') {
        setLoadingDetalle(true);
        try {
          const detalle = await obtenerFactura(f.id);
          setModalFactura(detalle);
        } catch {
          // error en hook
        } finally {
          setLoadingDetalle(false);
        }
      }
    },
    [obtenerFactura]
  );

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
        {error && (
          <View style={[styles.errorBox, { borderColor: primaryColor + '40' }]}>
            <ThemedText style={styles.errorText}>{error}</ThemedText>
            <TouchableOpacity style={[styles.retryBtn, { backgroundColor: primaryColor }]} onPress={cargar}>
              <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
            </TouchableOpacity>
          </View>
        )}
        {loading && facturas.length === 0 ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando facturas...</ThemedText>
          </View>
        ) : misFacturas.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="receipt-outline" size={48} color="#ccc" />
            <ThemedText style={styles.emptyText}>No hay facturas</ThemedText>
            <ThemedText style={styles.emptySubtext}>
              Las facturas aparecerán aquí cuando el vendedor las emita
            </ThemedText>
          </View>
        ) : (
          misFacturas.map((f) => {
            const estadoInfo = ESTADO_COLORS[f.estado] || { color: '#6b7280', bgColor: '#6b728018' };
            const estadoLabel = f.estado === 'PAGADA' ? 'Pagada' : 'Pendiente';
            return (
              <View key={f.id} style={[styles.card, { borderLeftColor: estadoInfo.color }]}>
                <View style={styles.cardMain}>
                  <View style={styles.cardLeft}>
                    <ThemedText style={[styles.numero, { color: primaryColor }]}>{f.numero_factura}</ThemedText>
                    <ThemedText style={styles.cardPedido}>Pedido {f.pedido_numero}</ThemedText>
                  </View>
                  <View style={[styles.badge, { backgroundColor: estadoInfo.bgColor }]}>
                    <ThemedText style={[styles.badgeText, { color: estadoInfo.color }]}>{estadoLabel}</ThemedText>
                  </View>
                </View>
                <View style={styles.cardFooter}>
                  <ThemedText style={[styles.cardTotal, { color: primaryColor }]}>S/ {f.total.toFixed(2)}</ThemedText>
                  <TouchableOpacity
                    style={[styles.cardBtnIcon, { backgroundColor: primaryColor + '18' }]}
                    onPress={() => handleAbrirModal(f)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="eye-outline" size={22} color={primaryColor} />
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={!!modalFactura} animationType="fade" transparent statusBarTranslucent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalFactura(null)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            {modalFactura && (
              <>
                <View style={styles.modalHeader}>
                  <ThemedText style={styles.modalTitle}>{modalFactura.numero_factura}</ThemedText>
                  <TouchableOpacity onPress={() => setModalFactura(null)} hitSlop={12}>
                    <Ionicons name="close" size={24} color="#666" />
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setModalFactura(null);
                    router.push({ pathname: '/detalle-pedido', params: { id: String(modalFactura.pedido_id) } });
                  }}
                  style={[styles.modalPedidoLink, { borderColor: primaryColor + '30' }]}
                >
                  <Ionicons name="document-text-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.modalPedido, { color: primaryColor }]}>Pedido {modalFactura.pedido_numero}</ThemedText>
                  <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                </TouchableOpacity>
                <View style={[styles.modalInfo, { borderColor: primaryColor + '20' }]}>
                  <View style={styles.modalInfoRow}>
                    <ThemedText style={styles.modalInfoLabel}>Cotización</ThemedText>
                    <ThemedText style={styles.modalInfoValue}>
                      {loadingDetalle ? 'Cargando...' : modalFactura.cotizacion_numero}
                    </ThemedText>
                  </View>
                  <View style={[styles.modalInfoRow, styles.modalInfoRowBorder]}>
                    <ThemedText style={styles.modalInfoLabel}>Fecha</ThemedText>
                    <ThemedText style={styles.modalInfoValue}>{modalFactura.fecha}</ThemedText>
                  </View>
                  <View style={[styles.modalInfoRow, styles.modalInfoRowBorder]}>
                    <ThemedText style={styles.modalInfoLabel}>Estado</ThemedText>
                    <ThemedText style={[styles.modalInfoValue, { color: ESTADO_COLORS[modalFactura.estado]?.color || primaryColor }]}>
                      {modalFactura.estado === 'PAGADA' ? 'Pagada' : 'Pendiente'}
                    </ThemedText>
                  </View>
                </View>
                <View style={[styles.modalTotal, { borderTopColor: primaryColor + '25' }]}>
                  <ThemedText style={styles.modalTotalLabel}>Total</ThemedText>
                  <ThemedText style={[styles.modalTotalVal, { color: primaryColor }]}>S/ {modalFactura.total.toFixed(2)}</ThemedText>
                </View>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  errorBox: { padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  errorText: { fontSize: 14, marginBottom: 12 },
  retryBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, alignSelf: 'flex-start' },
  retryBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  loadingWrap: { paddingVertical: 48, alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#f0f0f0',
  },
  cardMain: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  cardLeft: { flex: 1 },
  numero: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  cardPedido: { fontSize: 13, opacity: 0.7 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTotal: { fontSize: 17, fontWeight: '700' },
  cardBtnIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalBox: { backgroundColor: '#fff', borderRadius: 24, padding: 24, width: '100%', maxWidth: 380 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  modalPedidoLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 20,
  },
  modalPedido: { fontSize: 15, fontWeight: '600', flex: 1 },
  modalInfo: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 20 },
  modalInfoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  modalInfoRowBorder: { borderTopWidth: 1, borderTopColor: '#f0f0f0' },
  modalInfoLabel: { fontSize: 14, opacity: 0.7 },
  modalInfoValue: { fontSize: 14, fontWeight: '600' },
  modalTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 16, borderTopWidth: 1 },
  modalTotalLabel: { fontSize: 16, fontWeight: '700' },
  modalTotalVal: { fontSize: 20, fontWeight: '700' },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: { fontSize: 16, fontWeight: '600', marginTop: 12 },
  emptySubtext: { fontSize: 14, opacity: 0.6, marginTop: 8, textAlign: 'center' },
});
