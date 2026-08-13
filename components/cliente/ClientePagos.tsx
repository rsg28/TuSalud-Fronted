import { useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  TouchableOpacity,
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
import { formatFechaCreacion, compararPorRegistroReciente } from '@/lib/formatFechaCreacion';

const ESTADO_COLORS: Record<string, { color: string; bgColor: string }> = {
  PENDIENTE: { color: '#d97706', bgColor: '#f59e0b20' },
  PAGADA: { color: '#16a34a', bgColor: '#16a34a20' },
};

type FiltroEstado = 'TODAS' | 'PENDIENTE' | 'PAGADA';

export type ClientePagosProps = {
  /** Cabecera de pantalla; dentro del scroll para que baje con el contenido */
  screenHeader?: ReactNode;
  /** Dentro de pestaña Mi empresa: el contenedor ya aplica padding horizontal */
  embedded?: boolean;
};

export function ClientePagos({ screenHeader, embedded }: ClientePagosProps) {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { listarMisPedidos } = usePedidos();
  const { facturas, listarFacturas, loading, error } = useFacturas();
  const [pedidoIds, setPedidoIds] = useState<Set<number>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('TODAS');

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
  const facturasFiltradas = useMemo(() => {
    const base =
      filtroEstado === 'TODAS'
        ? misFacturas
        : misFacturas.filter((f) => f.estado === filtroEstado);
    return [...base].sort(compararPorRegistroReciente);
  }, [misFacturas, filtroEstado]);

  const totalPendiente = misFacturas
    .filter((f) => f.estado === 'PENDIENTE')
    .reduce((s, f) => s + f.total, 0);
  const totalPagado = misFacturas
    .filter((f) => f.estado === 'PAGADA')
    .reduce((s, f) => s + f.total, 0);
  const countPendiente = misFacturas.filter((f) => f.estado === 'PENDIENTE').length;
  const countPagada = misFacturas.filter((f) => f.estado === 'PAGADA').length;

  /** Navega a la pantalla completa de factura (misma que el vendedor, sin acciones). */
  const verDetalle = useCallback(
    (f: Factura) => {
      router.push({ pathname: '/ver-factura', params: { facturaId: String(f.id) } });
    },
    [router]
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
        {screenHeader}
        <View
          style={[
            styles.scrollPad,
            embedded && styles.scrollPadEmbedded,
            screenHeader && styles.scrollPadBelowScreenHeader,
          ]}
        >
        {/* Summary card */}
        {misFacturas.length > 0 && (
          <View style={styles.summaryRow}>
            <View style={[styles.summaryCard, styles.summaryCardAmber, { borderColor: '#d9770640' }]}>
              <View style={[styles.summaryCardIcon, { backgroundColor: '#d9770620' }]}>
                <Ionicons name="time-outline" size={20} color="#d97706" />
              </View>
              <View>
                <ThemedText style={[styles.summaryCardNum, { color: '#d97706' }]}>
                  S/ {totalPendiente.toFixed(2)}
                </ThemedText>
                <ThemedText style={styles.summaryCardLabel}>
                  {countPendiente} pendiente{countPendiente !== 1 ? 's' : ''}
                </ThemedText>
              </View>
            </View>
            <View style={[styles.summaryCard, { borderColor: '#16a34a30', backgroundColor: '#16a34a08' }]}>
              <View style={[styles.summaryCardIcon, { backgroundColor: '#16a34a20' }]}>
                <Ionicons name="checkmark-circle-outline" size={20} color="#16a34a" />
              </View>
              <View>
                <ThemedText style={[styles.summaryCardNum, { color: '#16a34a' }]}>
                  S/ {totalPagado.toFixed(2)}
                </ThemedText>
                <ThemedText style={styles.summaryCardLabel}>
                  {countPagada} pagada{countPagada !== 1 ? 's' : ''}
                </ThemedText>
              </View>
            </View>
          </View>
        )}

        {/* Filter chips */}
        <View style={styles.filtroRow}>
          {([
            { key: 'TODAS', label: 'Todas', count: misFacturas.length },
            { key: 'PENDIENTE', label: 'Pendientes', count: countPendiente },
            { key: 'PAGADA', label: 'Pagadas', count: countPagada },
          ] as const).map((tab) => {
            const active = filtroEstado === tab.key;
            const activeColor =
              tab.key === 'PENDIENTE' ? '#d97706' : tab.key === 'PAGADA' ? '#16a34a' : primaryColor;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[
                  styles.filtroChip,
                  { borderColor: active ? activeColor : activeColor + '40' },
                  active && { backgroundColor: activeColor },
                ]}
                onPress={() => setFiltroEstado(tab.key)}
                activeOpacity={0.8}
              >
                <ThemedText style={[styles.filtroChipText, { color: active ? '#fff' : activeColor }]}>
                  {tab.label}
                </ThemedText>
                {tab.count > 0 && (
                  <View style={[styles.chipBadge, { backgroundColor: active ? '#ffffff33' : activeColor + '18' }]}>
                    <ThemedText style={[styles.chipBadgeText, { color: active ? '#fff' : activeColor }]}>
                      {tab.count}
                    </ThemedText>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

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
          <View style={[styles.empty, { borderColor: primaryColor + '20' }]}>
            <View style={[styles.emptyIconCircle, { backgroundColor: primaryColor + '12' }]}>
              <Ionicons name="receipt-outline" size={40} color={primaryColor} />
            </View>
            <ThemedText style={styles.emptyText}>Sin facturas aún</ThemedText>
            <ThemedText style={styles.emptySubtext}>
              Las facturas aparecerán aquí cuando el vendedor las emita para tus pedidos.
            </ThemedText>
          </View>
        ) : facturasFiltradas.length === 0 ? (
          <View style={[styles.empty, { borderColor: '#e0e0e0' }]}>
            <Ionicons name="filter-outline" size={32} color="#ccc" />
            <ThemedText style={styles.emptyText}>Sin resultados</ThemedText>
            <ThemedText style={styles.emptySubtext}>No hay facturas con el filtro seleccionado.</ThemedText>
          </View>
        ) : (
          facturasFiltradas.map((f) => {
            const estadoInfo = ESTADO_COLORS[f.estado] || { color: '#6b7280', bgColor: '#6b728018' };
            const estadoLabel = f.estado === 'PAGADA' ? 'Pagada' : 'Pendiente';
            const isPendiente = f.estado === 'PENDIENTE';
            const fechaCreacionTxt = formatFechaCreacion(f.created_at, f.fecha);
            return (
              <View
                key={f.id}
                style={[
                  styles.card,
                  { borderLeftColor: estadoInfo.color },
                  isPendiente && styles.cardPendiente,
                ]}
              >
                <View style={[styles.cardHeader, { backgroundColor: estadoInfo.color + '08' }]}>
                  <View style={styles.cardHeaderLeft}>
                    {isPendiente ? (
                      <Ionicons name="alert-circle-outline" size={16} color={estadoInfo.color} />
                    ) : (
                      <Ionicons name="checkmark-circle-outline" size={16} color={estadoInfo.color} />
                    )}
                    <ThemedText style={[styles.numero, { color: primaryColor }]}>{f.numero_factura}</ThemedText>
                  </View>
                  <View style={[styles.badge, { backgroundColor: estadoInfo.bgColor }]}>
                    <ThemedText style={[styles.badgeText, { color: estadoInfo.color }]}>{estadoLabel}</ThemedText>
                  </View>
                </View>
                <View style={styles.cardBody}>
                  <View style={styles.cardMetaRow}>
                    <Ionicons name="cube-outline" size={13} color="#888" />
                    <ThemedText style={styles.cardPedido}>Pedido {f.pedido_numero}</ThemedText>
                  </View>
                  {fechaCreacionTxt ? (
                    <View style={styles.cardMetaRow}>
                      <Ionicons name="time-outline" size={13} color="#888" />
                      <ThemedText style={styles.cardPedido}>Creada {fechaCreacionTxt}</ThemedText>
                    </View>
                  ) : null}
                </View>
                <View style={styles.cardFooter}>
                  <ThemedText style={[
                    styles.cardTotal,
                    { color: isPendiente ? estadoInfo.color : estadoInfo.color },
                  ]}>
                    S/ {f.total.toFixed(2)}
                  </ThemedText>
                  <TouchableOpacity
                    style={[styles.cardBtnIcon, { backgroundColor: primaryColor + '15', borderColor: primaryColor + '30' }]}
                    onPress={() => verDetalle(f)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="eye-outline" size={20} color={primaryColor} />
                    <ThemedText style={[styles.cardBtnText, { color: primaryColor }]}>Ver detalle</ThemedText>
                  </TouchableOpacity>
                </View>
              </View>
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
  /* Summary row */
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
    marginBottom: 4,
  },
  summaryCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  summaryCardAmber: {
    backgroundColor: '#f59e0b0a',
  },
  summaryCardIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCardNum: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  summaryCardLabel: {
    fontSize: 11,
    opacity: 0.65,
    marginTop: 1,
  },
  /* Filter chips */
  filtroRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  filtroChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 11,
    borderWidth: 1.5,
  },
  filtroChipText: { fontSize: 12, fontWeight: '700' },
  chipBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  chipBadgeText: { fontSize: 10, fontWeight: '700' },
  /* Error / loading */
  errorBox: { padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  errorText: { fontSize: 14, marginBottom: 12 },
  retryBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, alignSelf: 'flex-start' },
  retryBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  loadingWrap: { paddingVertical: 48, alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  scroll: { flex: 1 },
  content: { paddingBottom: 24 },
  scrollPad: {
    paddingHorizontal: 20,
    gap: 10,
  },
  scrollPadEmbedded: {
    paddingHorizontal: 0,
  },
  /** Aire entre el bloque de título (screenHeader) y chips / resumen */
  scrollPadBelowScreenHeader: {
    paddingTop: 22,
  },
  /* Cards */
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#f0f0f0',
    overflow: 'hidden',
  },
  cardPendiente: {
    shadowColor: '#d97706',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 10,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  cardBody: {
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  numero: { fontSize: 16, fontWeight: '700' },
  cardPedido: { fontSize: 13, opacity: 0.65 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 13,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f5f5f5',
  },
  cardTotal: { fontSize: 20, fontWeight: '800' },
  cardBtnIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  cardBtnText: { fontSize: 13, fontWeight: '600' },
  /* Empty */
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 52,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 8,
    gap: 10,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyText: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptySubtext: { fontSize: 14, opacity: 0.6, textAlign: 'center', lineHeight: 20 },
  /* Modal */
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
});
