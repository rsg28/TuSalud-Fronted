import { useMemo, useState, useCallback, useEffect } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';
import { getLabelEstadoPedido } from '@/utils/estadoPedido';

type EstadoFiltro = 'TODOS' | 'EN_PROCESO' | 'FACTURADOS' | 'PROBLEMA';

/**
 * Mapeo de estado del pedido a colores e ícono para la UI.
 * Verde = completado, azul = facturado, ámbar = espera/proceso, naranja = pago
 * pendiente, rojo = problema, gris = cancelado.
 *
 * `PENDIENTE` y `LISTO_PARA_COTIZACION` están en el enum por compatibilidad
 * pero no se asignan en el flujo real (default es `ESPERA_COTIZACION`).
 */
function getEstadoVisual(estado: string): {
  color: string;
  bg: string;
  dot: string;
  icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap;
} {
  if (estado === 'CANCELADO') {
    return { color: '#475569', bg: '#e5e7eb', dot: '#94a3b8', icon: 'close-circle-outline' };
  }
  if (estado === 'COTIZACION_RECHAZADA') {
    return { color: '#dc2626', bg: '#fee2e2', dot: '#dc2626', icon: 'alert-circle-outline' };
  }
  if (estado === 'COMPLETADO') {
    return { color: '#16a34a', bg: '#dcfce7', dot: '#16a34a', icon: 'checkmark-done-circle' };
  }
  if (estado === 'FACTURADO') {
    return { color: '#1d4ed8', bg: '#dbeafe', dot: '#3b82f6', icon: 'checkmark-circle' };
  }
  if (estado === 'COTIZACION_APROBADA') {
    return { color: '#1d4ed8', bg: '#dbeafe', dot: '#3b82f6', icon: 'thumbs-up-outline' };
  }
  if (estado === 'FALTA_PAGO_FACTURA') {
    return { color: '#9a3412', bg: '#ffedd5', dot: '#ea580c', icon: 'card-outline' };
  }
  if (
    estado === 'PENDIENTE' ||
    estado === 'ESPERA_COTIZACION' ||
    estado === 'LISTO_PARA_COTIZACION'
  ) {
    return { color: '#b45309', bg: '#fef3c7', dot: '#f59e0b', icon: 'time-outline' };
  }
  return { color: '#6366f1', bg: '#6366f118', dot: '#6366f1', icon: 'ellipse-outline' };
}

const ESTADOS_EN_PROCESO = new Set([
  'PENDIENTE',
  'ESPERA_COTIZACION',
  'LISTO_PARA_COTIZACION',
  'FALTA_APROBAR_COTIZACION',
  'COTIZACION_APROBADA',
  'FALTA_PAGO_FACTURA',
]);
/** Pedidos cuyo ciclo terminó (facturados o completados). */
const ESTADOS_FACTURADOS = new Set(['FACTURADO', 'COMPLETADO']);
const ESTADOS_PROBLEMA = new Set(['COTIZACION_RECHAZADA', 'CANCELADO']);

export function ManagerPedidos() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const { listarPedidos, loading, error } = usePedidos();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [buscar, setBuscar] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [filtro, setFiltro] = useState<EstadoFiltro>('TODOS');

  const cargarPedidos = useCallback(async () => {
    try {
      const res = await listarPedidos({ limit: 100 });
      setPedidos(res.pedidos ?? []);
    } catch {
      // error en hook
    }
  }, [listarPedidos]);

  useEffect(() => {
    cargarPedidos();
  }, [cargarPedidos]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await cargarPedidos();
    setRefreshing(false);
  }, [cargarPedidos]);

  const counts = useMemo(() => {
    let enProceso = 0;
    let facturados = 0;
    let problema = 0;
    pedidos.forEach((p) => {
      const e = String(p.estado ?? '');
      if (ESTADOS_EN_PROCESO.has(e)) enProceso += 1;
      else if (ESTADOS_FACTURADOS.has(e)) facturados += 1;
      else if (ESTADOS_PROBLEMA.has(e)) problema += 1;
    });
    return { total: pedidos.length, enProceso, facturados, problema };
  }, [pedidos]);

  const pedidosFiltrados = useMemo(() => {
    let base = pedidos;
    if (filtro === 'EN_PROCESO') base = base.filter((p) => ESTADOS_EN_PROCESO.has(String(p.estado ?? '')));
    else if (filtro === 'FACTURADOS') base = base.filter((p) => ESTADOS_FACTURADOS.has(String(p.estado ?? '')));
    else if (filtro === 'PROBLEMA') base = base.filter((p) => ESTADOS_PROBLEMA.has(String(p.estado ?? '')));
    const q = buscar.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (p) =>
        (p.numero_pedido || '').toLowerCase().includes(q) ||
        (p.empresa_nombre && p.empresa_nombre.toLowerCase().includes(q))
    );
  }, [pedidos, buscar, filtro]);

  const handlePedidoPress = (pedidoId: number) => {
    router.push({ pathname: '/detalle-pedido', params: { id: String(pedidoId) } });
  };

  if (error && pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <Ionicons name="cloud-offline-outline" size={48} color="#dc2626" />
        <ThemedText style={styles.errorText}>{error}</ThemedText>
        <TouchableOpacity
          style={[styles.retryBtn, { backgroundColor: primaryColor }]}
          onPress={cargarPedidos}
        >
          <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
        </TouchableOpacity>
      </View>
    );
  }

  if (loading && pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <ActivityIndicator size="large" color={primaryColor} />
        <ThemedText style={styles.loadingText}>Cargando pedidos…</ThemedText>
      </View>
    );
  }

  return (
    <>
      {/* Stats row */}
      {pedidos.length > 0 ? (
        <View style={styles.statsRow}>
          <View
            style={[
              styles.statTile,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
          >
            <View style={[styles.statIconWrap, { backgroundColor: primaryColor + '18' }]}>
              <Ionicons name="cube-outline" size={16} color={primaryColor} />
            </View>
            <ThemedText style={styles.statValue}>{counts.total}</ThemedText>
            <ThemedText style={[styles.statLabel, { color: textMuted }]}>Total</ThemedText>
          </View>
          <View
            style={[
              styles.statTile,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
          >
            <View style={[styles.statIconWrap, { backgroundColor: '#fef3c7' }]}>
              <Ionicons name="time-outline" size={16} color="#b45309" />
            </View>
            <ThemedText style={[styles.statValue, { color: '#b45309' }]}>
              {counts.enProceso}
            </ThemedText>
            <ThemedText style={[styles.statLabel, { color: textMuted }]}>En proceso</ThemedText>
          </View>
          <View
            style={[
              styles.statTile,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
          >
            <View style={[styles.statIconWrap, { backgroundColor: '#dcfce7' }]}>
              <Ionicons name="checkmark-circle" size={16} color="#16a34a" />
            </View>
            <ThemedText style={[styles.statValue, { color: '#16a34a' }]}>
              {counts.facturados}
            </ThemedText>
            <ThemedText style={[styles.statLabel, { color: textMuted }]}>Facturados</ThemedText>
          </View>
          <View
            style={[
              styles.statTile,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
          >
            <View style={[styles.statIconWrap, { backgroundColor: '#fee2e2' }]}>
              <Ionicons name="alert-circle-outline" size={16} color="#dc2626" />
            </View>
            <ThemedText style={[styles.statValue, { color: '#dc2626' }]}>
              {counts.problema}
            </ThemedText>
            <ThemedText style={[styles.statLabel, { color: textMuted }]}>Problemas</ThemedText>
          </View>
        </View>
      ) : null}

      {/* Search */}
      <View
        style={[
          styles.buscarWrap,
          { borderColor: borderSoft, backgroundColor: cardBackground },
        ]}
      >
        <Ionicons name="search" size={18} color={textMuted as string} />
        <TextInput
          style={[styles.buscarInput, { color: textColor as string }]}
          placeholder="Buscar por número de pedido o empresa…"
          placeholderTextColor={textMuted as string}
          value={buscar}
          onChangeText={setBuscar}
          autoCapitalize="none"
        />
        {buscar.length > 0 ? (
          <TouchableOpacity onPress={() => setBuscar('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={textMuted as string} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Filtros segmentados */}
      {pedidos.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
        >
          {(
            [
              { key: 'TODOS' as const, label: 'Todos', count: counts.total },
              { key: 'EN_PROCESO' as const, label: 'En proceso', count: counts.enProceso },
              { key: 'FACTURADOS' as const, label: 'Facturados', count: counts.facturados },
              { key: 'PROBLEMA' as const, label: 'Con problema', count: counts.problema },
            ]
          ).map((opt) => {
            const isActive = filtro === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[
                  styles.filterChip,
                  {
                    borderColor: isActive ? primaryColor : borderSoft,
                    backgroundColor: isActive ? primaryColor : cardBackground,
                  },
                ]}
                onPress={() => setFiltro(opt.key)}
                activeOpacity={0.8}
              >
                <ThemedText
                  style={[
                    styles.filterChipText,
                    { color: isActive ? '#fff' : (textColor as string) },
                  ]}
                >
                  {opt.label}
                </ThemedText>
                <View
                  style={[
                    styles.filterChipBadge,
                    {
                      backgroundColor: isActive
                        ? 'rgba(255,255,255,0.25)'
                        : primaryColor + '15',
                    },
                  ]}
                >
                  <ThemedText
                    style={[
                      styles.filterChipBadgeText,
                      { color: isActive ? '#fff' : primaryColor },
                    ]}
                  >
                    {opt.count}
                  </ThemedText>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Lista */}
      {pedidos.length === 0 ? (
        <View
          style={[
            styles.emptyState,
            { borderColor: borderSoft, backgroundColor: cardBackground },
          ]}
        >
          <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
            <Ionicons name="cube-outline" size={32} color={primaryColor} />
          </View>
          <ThemedText style={styles.emptyTitle}>Sin pedidos</ThemedText>
          <ThemedText style={[styles.emptyDesc, { color: textMuted }]}>
            Aún no hay pedidos registrados en la empresa.
          </ThemedText>
        </View>
      ) : pedidosFiltrados.length === 0 ? (
        <View
          style={[
            styles.emptyState,
            { borderColor: borderSoft, backgroundColor: cardBackground },
          ]}
        >
          <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
            <Ionicons name="search-outline" size={32} color={primaryColor} />
          </View>
          <ThemedText style={styles.emptyTitle}>Sin resultados</ThemedText>
          <ThemedText style={[styles.emptyDesc, { color: textMuted }]}>
            Prueba otro término o filtro.
          </ThemedText>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
          }
        >
          {pedidosFiltrados.map((p) => {
            const v = getEstadoVisual(String(p.estado ?? ''));
            const empleados = p.total_empleados ?? 0;
            return (
              <TouchableOpacity
                key={p.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: cardBackground,
                    borderColor: borderSoft,
                    borderLeftColor: v.dot,
                  },
                ]}
                onPress={() => handlePedidoPress(p.id)}
                activeOpacity={0.85}
              >
                <View style={styles.cardTopRow}>
                  <View style={[styles.cardIcon, { backgroundColor: v.bg }]}>
                    <Ionicons name={v.icon} size={20} color={v.color} />
                  </View>
                  <View style={styles.cardInfo}>
                    <ThemedText style={[styles.numero, { color: primaryColor }]} numberOfLines={1}>
                      {p.numero_pedido}
                    </ThemedText>
                    <ThemedText
                      style={[styles.cliente, { color: textColor as string }]}
                      numberOfLines={1}
                    >
                      {p.empresa_nombre ?? '—'}
                    </ThemedText>
                  </View>
                  <View style={[styles.estadoPill, { backgroundColor: v.bg }]}>
                    <ThemedText style={[styles.estadoPillText, { color: v.color }]}>
                      {getLabelEstadoPedido(p)}
                    </ThemedText>
                  </View>
                </View>
                <View style={[styles.cardMeta, { borderTopColor: borderSoft }]}>
                  <View style={styles.metaItem}>
                    <Ionicons name="people-outline" size={14} color={textMuted as string} />
                    <ThemedText style={[styles.metaText, { color: textMuted }]}>
                      {empleados} empleado{empleados === 1 ? '' : 's'}
                    </ThemedText>
                  </View>
                  <View
                    style={[
                      styles.iconBtn,
                      {
                        backgroundColor: surfaceSubtle,
                        borderColor: borderSoft,
                      },
                    ]}
                  >
                    <Ionicons name="chevron-forward" size={16} color={primaryColor} />
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  /* Stats */
  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  statTile: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'flex-start',
    gap: 4,
  },
  statIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  statValue: { fontSize: 17, fontWeight: '800' },
  statLabel: {
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },

  /* Search */
  buscarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  buscarInput: { flex: 1, fontSize: 14, paddingVertical: 4 },

  /* Filtros */
  filterChipsRow: { gap: 8, paddingVertical: 2, marginBottom: 12 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: { fontSize: 13, fontWeight: '700' },
  filterChipBadge: {
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 999,
    minWidth: 22,
    alignItems: 'center',
  },
  filterChipBadgeText: { fontSize: 11, fontWeight: '800' },

  /* List */
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 10 },

  /* Card */
  card: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    gap: 10,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: { flex: 1, minWidth: 0 },
  numero: { fontSize: 15, fontWeight: '800' },
  cliente: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  estadoPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 140,
  },
  estadoPillText: { fontSize: 11, fontWeight: '800' },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 12, fontWeight: '600' },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },

  /* Empty / errors */
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    gap: 12,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 24,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  emptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  errorText: { fontSize: 14, textAlign: 'center', paddingHorizontal: 24 },
  retryBtn: { paddingVertical: 10, paddingHorizontal: 22, borderRadius: 10 },
  retryBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  loadingText: { fontSize: 14, opacity: 0.8 },
});
