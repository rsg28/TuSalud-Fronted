import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { router } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { usePedidos } from '@/hooks/usePedidos';
import { useFacturas } from '@/hooks/useFacturas';
import type { Pedido } from '@/hooks/usePedidos';

export default function NuevaFacturaScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const { listarPedidosConCotizacionAprobada } = usePedidos();
  const { crearFactura } = useFacturas();

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [creandoId, setCreandoId] = useState<number | null>(null);
  const [buscarPedido, setBuscarPedido] = useState('');

  const cargarPedidos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listarPedidosConCotizacionAprobada({ limit: 200 });
      setPedidos(res.pedidos ?? []);
    } catch {
      setPedidos([]);
    } finally {
      setLoading(false);
    }
  }, [listarPedidosConCotizacionAprobada]);

  useEffect(() => {
    cargarPedidos();
  }, [cargarPedidos]);

  const pedidosParaFacturar = useMemo(
    () => pedidos.filter((p) => !p.factura_id),
    [pedidos]
  );

  const pedidosFiltrados = useMemo(() => {
    if (!buscarPedido.trim()) return pedidosParaFacturar;
    const q = buscarPedido.trim().toLowerCase();
    const nombre = (p: Pedido) => (p.empresa_nombre ?? '').toLowerCase();
    return pedidosParaFacturar.filter(
      (p) =>
        (p.numero_pedido ?? '').toLowerCase().includes(q) ||
        nombre(p).includes(q)
    );
  }, [pedidosParaFacturar, buscarPedido]);

  const handleSeleccionarPedido = async (p: Pedido) => {
    if (creandoId) return;
    setCreandoId(p.id);
    try {
      const factura = await crearFactura(p.id);
      router.replace({ pathname: '/ver-factura', params: { facturaId: String(factura.id) } });
    } catch {
      setCreandoId(null);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          Nueva factura
        </ThemedText>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <ThemedText style={styles.sectionTitle}>Buscar y seleccionar pedido</ThemedText>
        <ThemedText style={styles.sectionSubtitle}>
          Pedidos con cotización aprobada (sin factura). Al elegir uno se crea la factura y se abre la vista para verla.
        </ThemedText>

        <View style={[styles.buscarWrap, { borderColor: primaryColor + '25' }]}>
          <Ionicons name="search" size={18} color={primaryColor} />
          <TextInput
            style={styles.buscarInput}
            placeholder="Buscar por número o cliente..."
            placeholderTextColor="#999"
            value={buscarPedido}
            onChangeText={setBuscarPedido}
            autoCapitalize="none"
          />
        </View>

        {loading ? (
          <View style={[styles.emptyCard, { borderColor: primaryColor + '30' }]}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.emptySubtitle}>Cargando pedidos...</ThemedText>
          </View>
        ) : pedidosParaFacturar.length === 0 ? (
          <View style={[styles.emptyCard, { borderColor: primaryColor + '30' }]}>
            <Ionicons name="receipt-outline" size={48} color={primaryColor} />
            <ThemedText style={styles.emptyTitle}>No hay pedidos para facturar</ThemedText>
            <ThemedText style={styles.emptySubtitle}>
              Todos los pedidos con cotización aprobada ya tienen factura
            </ThemedText>
          </View>
        ) : pedidosFiltrados.length === 0 ? (
          <View style={[styles.emptyCard, { borderColor: primaryColor + '30' }]}>
            <ThemedText style={styles.emptyTitle}>Sin resultados</ThemedText>
            <ThemedText style={styles.emptySubtitle}>
              No hay pedidos que coincidan con "{buscarPedido}"
            </ThemedText>
          </View>
        ) : (
          <View style={styles.pedidosList}>
            {pedidosFiltrados.map((p) => {
              const creando = creandoId === p.id;
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.pedidoCard, { borderColor: primaryColor + '40' }]}
                  onPress={() => handleSeleccionarPedido(p)}
                  activeOpacity={0.8}
                  disabled={!!creandoId}
                >
                  <View style={[styles.pedidoCardIcon, { backgroundColor: primaryColor + '18' }]}>
                    <Ionicons name="document-text-outline" size={24} color={primaryColor} />
                  </View>
                  <View style={styles.pedidoCardContent}>
                    <ThemedText style={[styles.pedidoNumero, { color: primaryColor }]}>
                      {p.numero_pedido}
                    </ThemedText>
                    <ThemedText style={styles.pedidoCliente}>{p.empresa_nombre ?? '—'}</ThemedText>
                    <ThemedText style={styles.pedidoCotizacion}>Cotización aprobada</ThemedText>
                  </View>
                  {creando ? (
                    <ActivityIndicator size="small" color={primaryColor} />
                  ) : (
                    <Ionicons name="chevron-forward" size={22} color={primaryColor} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 1000, alignSelf: 'center', width: '100%' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 8, marginRight: 8 },
  title: { fontSize: 22, flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24, paddingTop: 20 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  sectionSubtitle: { fontSize: 14, opacity: 0.7, marginBottom: 16 },
  buscarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fff',
    marginBottom: 16,
  },
  buscarInput: { flex: 1, fontSize: 16, paddingVertical: 4 },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    gap: 12,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySubtitle: { fontSize: 14, opacity: 0.7, textAlign: 'center' },
  pedidosList: { gap: 12 },
  pedidoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
  },
  pedidoCardIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  pedidoCardContent: { flex: 1 },
  pedidoNumero: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  pedidoCliente: { fontSize: 14, opacity: 0.7, marginBottom: 2 },
  pedidoCotizacion: { fontSize: 12, opacity: 0.6 },
});
