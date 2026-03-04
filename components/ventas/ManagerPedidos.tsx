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

export function ManagerPedidos() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { listarPedidos, loading, error } = usePedidos();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [buscar, setBuscar] = useState('');
  const [refreshing, setRefreshing] = useState(false);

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

  const pedidosFiltrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    if (!q) return pedidos;
    return pedidos.filter(
      (p) =>
        (p.numero_pedido || '').toLowerCase().includes(q) ||
        (p.empresa_nombre && p.empresa_nombre.toLowerCase().includes(q))
    );
  }, [pedidos, buscar]);

  const handlePedidoPress = (pedidoId: number) => {
    router.push({ pathname: '/detalle-pedido', params: { id: String(pedidoId) } });
  };

  if (error && pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <ThemedText style={styles.errorText}>{error}</ThemedText>
        <TouchableOpacity style={[styles.retryBtn, { borderColor: primaryColor }]} onPress={cargarPedidos}>
          <ThemedText style={[styles.retryBtnText, { color: primaryColor }]}>Reintentar</ThemedText>
        </TouchableOpacity>
      </View>
    );
  }

  if (loading && pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <ActivityIndicator size="large" color={primaryColor} />
        <ThemedText style={styles.loadingText}>Cargando pedidos...</ThemedText>
      </View>
    );
  }

  if (pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <Ionicons name="cube-outline" size={48} color="#ccc" />
        <ThemedText style={styles.emptyText}>No hay pedidos</ThemedText>
      </View>
    );
  }

  return (
    <>
      <View style={[styles.buscarWrap, { borderColor: primaryColor + '25' }]}>
        <Ionicons name="search" size={20} color={primaryColor} />
        <TextInput
          style={styles.buscarInput}
          placeholder="Buscar por número de pedido o empresa..."
          placeholderTextColor="#999"
          value={buscar}
          onChangeText={setBuscar}
          autoCapitalize="none"
        />
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
        {pedidosFiltrados.map((p) => (
          <TouchableOpacity
            key={p.id}
            style={[styles.card, { borderColor: primaryColor + '30' }]}
            onPress={() => handlePedidoPress(p.id)}
            activeOpacity={0.8}
          >
            <View style={styles.cardHeader}>
              <ThemedText style={[styles.numero, { color: primaryColor }]}>{p.numero_pedido}</ThemedText>
              <View style={[styles.badge, { backgroundColor: primaryColor + '20' }]}>
                <ThemedText style={[styles.badgeText, { color: primaryColor }]}>
                  {getLabelEstadoPedido(p)}
                </ThemedText>
              </View>
            </View>
            <ThemedText style={styles.cliente}>{p.empresa_nombre ?? '—'}</ThemedText>
            <View style={styles.meta}>
              <Ionicons name="people-outline" size={14} color="#666" />
              <ThemedText style={styles.metaText}>{p.total_empleados ?? 0} empleados</ThemedText>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
      {pedidosFiltrados.length === 0 && pedidos.length > 0 && (
        <View style={styles.emptyResult}>
          <ThemedText style={styles.emptyResultText}>Ningún pedido coincide con la búsqueda</ThemedText>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  buscarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  buscarInput: { flex: 1, fontSize: 15, color: '#334155' },
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  numero: { fontSize: 16, fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  cliente: { fontSize: 14, fontWeight: '600', marginBottom: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 12, opacity: 0.7 },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyText: { fontSize: 16, opacity: 0.6, marginTop: 12 },
  errorText: { fontSize: 14, marginBottom: 12, textAlign: 'center' },
  retryBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, borderWidth: 1 },
  retryBtnText: { fontSize: 14, fontWeight: '600' },
  loadingText: { fontSize: 14, opacity: 0.8, marginTop: 12 },
  emptyResult: { paddingVertical: 24, alignItems: 'center' },
  emptyResultText: { fontSize: 14, opacity: 0.7 },
});
