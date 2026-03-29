import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { LayoutChangeEvent, StyleSheet, View, TouchableOpacity, ScrollView, TextInput, ActivityIndicator, RefreshControl, Modal, Pressable } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';
import { getLabelEstadoPedido } from '@/utils/estadoPedido';

interface VentasPedidosProps {
  onNavigateToCotizaciones: (pedidoId?: number) => void;
  onNavigateToFacturas: (pedidoId?: number) => void;
}

export function VentasPedidos({ onNavigateToCotizaciones, onNavigateToFacturas }: VentasPedidosProps) {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const {
    pedidoIdParaCotizar,
    pedidoIdParaFacturar,
    setPedidoIdParaCotizar,
    setPedidoIdParaFacturar,
    pedidoIdParaVer,
    setPedidoIdParaVer,
  } = useVentasContext();
  const { listarPedidos, cancelarPedido, loading, error } = usePedidos();

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ScrollView | null>(null);
  const yByPedidoIdRef = useRef<Record<number, number>>({});
  const [highlightPedidoId, setHighlightPedidoId] = useState<number | null>(null);
  const [buscar, setBuscar] = useState('');
  const [pedidoAEliminar, setPedidoAEliminar] = useState<Pedido | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);

  const cargarPedidos = useCallback(async () => {
    try {
      const res = await listarPedidos({ limit: 100 });
      setPedidos(res.pedidos);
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

  useEffect(() => {
    if (pedidoIdParaCotizar) {
      onNavigateToCotizaciones(pedidoIdParaCotizar);
    }
  }, [pedidoIdParaCotizar]);

  useEffect(() => {
    if (pedidoIdParaFacturar) {
      onNavigateToFacturas(pedidoIdParaFacturar);
    }
  }, [pedidoIdParaFacturar]);

  useEffect(() => {
    if (!pedidoIdParaVer) return;
    // Intentar scrollear al pedido (si ya tenemos su y)
    const y = yByPedidoIdRef.current[pedidoIdParaVer];
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
      setHighlightPedidoId(pedidoIdParaVer);
      const t = setTimeout(() => setHighlightPedidoId(null), 1200);
      setPedidoIdParaVer(null);
      return () => clearTimeout(t);
    }
    // Si aún no está medido, lo dejamos para el próximo layout pass.
  }, [pedidoIdParaVer]);

  const onCardLayout = (pedidoId: number) => (e: LayoutChangeEvent) => {
    yByPedidoIdRef.current[pedidoId] = e.nativeEvent.layout.y;
    // Si nos estaban pidiendo ver este pedido, ahora sí scrolleamos
    if (pedidoIdParaVer === pedidoId) {
      scrollRef.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 12), animated: true });
      setHighlightPedidoId(pedidoId);
      setTimeout(() => setHighlightPedidoId(null), 1200);
      setPedidoIdParaVer(null);
    }
  };

  const handlePedidoPress = (pedidoId: number) => {
    router.push({ pathname: '/detalle-pedido', params: { id: String(pedidoId) } });
  };

  const handleCancelar = (p: Pedido) => {
    setErrorEliminar(null);
    setPedidoAEliminar(p);
  };

  const clienteNombre = (p: Pedido) => (p.empresa_nombre ?? (p as { cliente_nombre?: string }).cliente_nombre ?? '—');

  if (loading && pedidos.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={primaryColor} />
        <ThemedText style={styles.loadingText}>Cargando pedidos...</ThemedText>
      </View>
    );
  }

  if (error && pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <Ionicons name="alert-circle-outline" size={48} color={primaryColor} />
        <ThemedText style={styles.emptyText}>{error}</ThemedText>
        <TouchableOpacity style={[styles.retryButton, { borderColor: primaryColor }]} onPress={cargarPedidos}>
          <ThemedText style={[styles.retryButtonText, { color: primaryColor }]}>Reintentar</ThemedText>
        </TouchableOpacity>
      </View>
    );
  }

  if (pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
          <Ionicons name="cube-outline" size={56} color={primaryColor} />
        </View>
        <ThemedText style={styles.emptyTitle}>No hay pedidos</ThemedText>
        <ThemedText style={styles.emptyText}>Los pedidos de tus clientes aparecerán aquí cuando los crees.</ThemedText>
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
        ref={(r) => {
          scrollRef.current = r;
        }}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
      {pedidosFiltrados.map((p) => (
        <View
          key={p.id}
          style={[styles.card, { borderColor: primaryColor + '30' }]}
          onLayout={onCardLayout(p.id)}
        >
          {highlightPedidoId === p.id && (
            <View style={[styles.highlightOverlay, { backgroundColor: primaryColor + '12' }]} />
          )}
          <View style={styles.cardMain}>
            <View style={styles.cardBody}>
              <ThemedText style={[styles.numero, { color: primaryColor }]}>
                {p.numero_pedido}
              </ThemedText>
              <View style={[styles.badgeWrap, { backgroundColor: primaryColor + '20' }]}>
                <ThemedText style={[styles.badgeText, { color: primaryColor }]}>
                  {getLabelEstadoPedido(p)}
                </ThemedText>
              </View>
              <ThemedText style={styles.cliente}>{clienteNombre(p)}</ThemedText>
              <View style={styles.metaRow}>
                <View style={styles.metaItem}>
                  <Ionicons name="people-outline" size={16} color="#64748b" />
                  <ThemedText style={styles.metaLabel} numberOfLines={1}>
                    {p.total_empleados ?? 0} empleados
                  </ThemedText>
                </View>
              </View>
            </View>
            <View style={styles.cardActions}>
              <TouchableOpacity
                style={[styles.cardBtn, { borderColor: primaryColor, backgroundColor: primaryColor + '12' }]}
                onPress={() => handlePedidoPress(p.id)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.7}
              >
                <Ionicons name="open-outline" size={24} color={primaryColor} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.cardBtn, { borderColor: '#e74c3c', backgroundColor: '#e74c3c12' }]}
                onPress={() => handleCancelar(p)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                activeOpacity={0.7}
              >
                <Ionicons name="trash-outline" size={24} color="#e74c3c" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ))}
      </ScrollView>
      {pedidosFiltrados.length === 0 && pedidos.length > 0 && (
        <View style={styles.emptyResult}>
          <ThemedText style={styles.emptyResultText}>Ningún pedido coincide con la búsqueda</ThemedText>
        </View>
      )}
      <Modal visible={!!pedidoAEliminar} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => (!eliminando ? setPedidoAEliminar(null) : undefined)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>Cancelar pedido</ThemedText>
            <ThemedText style={styles.modalMessage}>
              ¿Cancelar el pedido {pedidoAEliminar?.numero_pedido}?{'\n'}
              Se eliminará el pedido y todos sus datos (cotizaciones, facturas e historial). Esta acción no se puede deshacer.
            </ThemedText>
            {errorEliminar && (
              <ThemedText style={styles.modalError}>{errorEliminar}</ThemedText>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                disabled={eliminando}
                onPress={() => setPedidoAEliminar(null)}
              >
                <ThemedText style={styles.modalBtnCancelText}>No</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalBtnDelete}
                disabled={eliminando}
                onPress={async () => {
                  if (!pedidoAEliminar) return;
                  setEliminando(true);
                  setErrorEliminar(null);
                  try {
                    await cancelarPedido(pedidoAEliminar.id);
                    setPedidoAEliminar(null);
                    await cargarPedidos();
                  } catch (err: any) {
                    setErrorEliminar(err?.message ?? 'No se pudo cancelar el pedido');
                  } finally {
                    setEliminando(false);
                  }
                }}
              >
                {eliminando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnDeleteText}>Sí, cancelar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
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
    position: 'relative',
    overflow: 'hidden',
  },
  cardMain: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  cardBody: { flex: 1, minWidth: 0, flexShrink: 1 },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
    minWidth: 104,
  },
  cardBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlightOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  numero: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  badgeWrap: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 8,
  },
  badgeText: { fontSize: 12, fontWeight: '600' },
  cliente: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  metaLabel: { fontSize: 13, opacity: 0.85, fontWeight: '500' },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  loadingText: { fontSize: 15, opacity: 0.8 },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 32,
  },
  emptyIconWrap: {
    width: 96,
    height: 96,
    borderRadius: 48,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  emptyText: { fontSize: 15, opacity: 0.7, textAlign: 'center' },
  retryButton: {
    marginTop: 20,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
    borderWidth: 2,
  },
  retryButtonText: { fontSize: 15, fontWeight: '600' },
  emptyResult: { paddingVertical: 24, alignItems: 'center' },
  emptyResultText: { fontSize: 14, opacity: 0.7 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
    color: '#111827',
  },
  modalMessage: {
    fontSize: 14,
    color: '#374151',
    marginBottom: 10,
  },
  modalError: {
    fontSize: 13,
    color: '#b91c1c',
    marginBottom: 8,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  modalBtnCancel: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#e5e7eb',
  },
  modalBtnCancelText: {
    fontSize: 14,
    color: '#111827',
  },
  modalBtnDelete: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#dc2626',
  },
  modalBtnDeleteText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '600',
  },
});
