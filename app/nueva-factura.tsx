import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  StyleSheet,
  View,
  TextInput,
  Platform,
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { usePedidos } from '@/hooks/usePedidos';
import { useVentasContext } from '@/contexts/VentasContext';
import type { Pedido } from '@/hooks/usePedidos';
import { useFacturas } from '@/hooks/useFacturas';

type FiltroEmpresa = 'TODAS' | string;

function formatFecha(value?: string | null): string {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value).split('T')[0] ?? '—';
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '—';
  }
}

export default function NuevaFacturaScreen() {
  const params = useLocalSearchParams<{ pedidoId?: string }>();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const inputBg = useThemeColor({ light: '#ffffff', dark: '#0f1820' }, 'cardBackground');

  const { listarPedidosConCotizacionAprobada } = usePedidos();
  const { crearFactura } = useFacturas();
  const { pedidoIdParaFacturar, setPedidoIdParaFacturar } = useVentasContext();

  const focoPedidoId = useMemo(() => {
    const fromParam = params.pedidoId ? Number(params.pedidoId) : null;
    return fromParam ?? pedidoIdParaFacturar ?? null;
  }, [params.pedidoId, pedidoIdParaFacturar]);

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [filtroEmpresa, setFiltroEmpresa] = useState<FiltroEmpresa>('TODAS');

  const [creandoId, setCreandoId] = useState<number | null>(null);
  const [errorPorPedido, setErrorPorPedido] = useState<Record<number, string | null>>({});
  const autoCreateLanzado = useRef(false);

  const cargarPedidos = useCallback(
    async (opts?: { silencioso?: boolean }) => {
      if (!opts?.silencioso) setLoading(true);
      try {
        const res = await listarPedidosConCotizacionAprobada({ limit: 200 });
        setPedidos(res.pedidos ?? []);
      } catch {
        setPedidos([]);
      } finally {
        setLoading(false);
        setRefrescando(false);
      }
    },
    [listarPedidosConCotizacionAprobada]
  );

  useEffect(() => {
    cargarPedidos();
  }, [cargarPedidos]);

  const handleSeleccionarPedido = useCallback(
    async (pedidoId: number) => {
      if (creandoId != null) return;
      setCreandoId(pedidoId);
      setErrorPorPedido((prev) => ({ ...prev, [pedidoId]: null }));
      try {
        const factura = await crearFactura(pedidoId);
        setPedidoIdParaFacturar(null);
        router.replace({ pathname: '/ver-factura', params: { facturaId: String(factura.id) } });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No pudimos generar la factura. Intenta nuevamente.';
        setErrorPorPedido((prev) => ({ ...prev, [pedidoId]: msg }));
        setCreandoId(null);
      }
    },
    [crearFactura, creandoId, setPedidoIdParaFacturar]
  );

  /** Si la pantalla recibió un pedido específico, crear la factura directo apenas esté listo. */
  useEffect(() => {
    if (!focoPedidoId) return;
    if (loading) return;
    if (autoCreateLanzado.current) return;
    const existe = pedidos.find((p) => p.id === focoPedidoId);
    if (!existe) {
      setPedidoIdParaFacturar(null);
      return;
    }
    if (existe.factura_id) {
      setPedidoIdParaFacturar(null);
      router.replace({ pathname: '/ver-factura', params: { facturaId: String(existe.factura_id) } });
      return;
    }
    autoCreateLanzado.current = true;
    handleSeleccionarPedido(focoPedidoId);
  }, [focoPedidoId, loading, pedidos, handleSeleccionarPedido, setPedidoIdParaFacturar]);

  const empresasDisponibles = useMemo(() => {
    const set = new Map<string, string>();
    for (const p of pedidos) {
      if (!p.factura_id && p.empresa_nombre) set.set(String(p.empresa_nombre), String(p.empresa_nombre));
    }
    return Array.from(set.values()).sort((a, b) => a.localeCompare(b));
  }, [pedidos]);

  const pedidosParaFacturar = useMemo(
    () => pedidos.filter((p) => !p.factura_id),
    [pedidos]
  );

  const pedidosFiltrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return pedidosParaFacturar.filter((p) => {
      if (filtroEmpresa !== 'TODAS' && p.empresa_nombre !== filtroEmpresa) return false;
      if (!q) return true;
      const nombre = String(p.empresa_nombre ?? '').toLowerCase();
      const numero = String(p.numero_pedido ?? '').toLowerCase();
      const ruc = String(p.empresa_ruc ?? '').toLowerCase();
      return numero.includes(q) || nombre.includes(q) || ruc.includes(q);
    });
  }, [pedidosParaFacturar, buscar, filtroEmpresa]);

  const handleRefresh = useCallback(() => {
    setRefrescando(true);
    cargarPedidos({ silencioso: true });
  }, [cargarPedidos]);

  /** Overlay de carga cuando entramos con un pedido pre-seleccionado y aún no se ha creado la factura. */
  const mostrarOverlayAutoCreate = creandoId != null && focoPedidoId === creandoId;

  return (
    <TuSaludScreenShell
      title="Nueva factura"
      onBack={() => router.back()}
      scrollViewProps={{
        refreshControl: (
          <RefreshControl refreshing={refrescando} onRefresh={handleRefresh} colors={[primaryColor]} tintColor={primaryColor} />
        ),
      }}
    >
      {mostrarOverlayAutoCreate ? (
        <View style={[styles.overlayCreating, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={[styles.overlayTitle, { color: textColor }]}>
            Generando factura...
          </ThemedText>
          <ThemedText style={[styles.overlaySub, { color: textMuted }]}>
            En unos segundos verás la factura emitida.
          </ThemedText>
        </View>
      ) : (
        <>
          {/* Stat pill */}
          <View style={styles.statsRow}>
            <View style={[styles.statPill, { backgroundColor: primaryColor + '14', borderColor: primaryColor + '30' }]}>
              <Ionicons name="receipt-outline" size={16} color={primaryColor} />
              <ThemedText style={[styles.statPillText, { color: primaryColor }]}>
                {pedidosParaFacturar.length} {pedidosParaFacturar.length === 1 ? 'pedido' : 'pedidos'} por facturar
              </ThemedText>
            </View>
          </View>

          {/* Buscador */}
          <View
            style={[
              styles.searchWrap,
              { backgroundColor: inputBg, borderColor: borderSoft },
            ]}
          >
            <Ionicons name="search" size={18} color={textMuted as string} />
            <TextInput
              style={[styles.searchInput, { color: textColor }]}
              placeholder="Buscar por pedido, empresa o RUC..."
              placeholderTextColor={textMuted as string}
              value={buscar}
              onChangeText={setBuscar}
              autoCapitalize="none"
            />
            {buscar.length > 0 ? (
              <Pressable onPress={() => setBuscar('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={textMuted as string} />
              </Pressable>
            ) : null}
          </View>

          {/* Filtro por empresa */}
          {empresasDisponibles.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsScroll}
              style={styles.chipsScrollWrap}
            >
              <Pressable
                onPress={() => setFiltroEmpresa('TODAS')}
                style={[
                  styles.chip,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                  filtroEmpresa === 'TODAS' && { borderColor: primaryColor, backgroundColor: primaryColor + '15' },
                ]}
              >
                <ThemedText
                  style={[
                    styles.chipText,
                    { color: textMuted },
                    filtroEmpresa === 'TODAS' && { color: primaryColor },
                  ]}
                >
                  Todas
                </ThemedText>
              </Pressable>
              {empresasDisponibles.map((emp) => (
                <Pressable
                  key={emp}
                  onPress={() => setFiltroEmpresa(emp)}
                  style={[
                    styles.chip,
                    { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                    filtroEmpresa === emp && { borderColor: primaryColor, backgroundColor: primaryColor + '15' },
                  ]}
                >
                  <ThemedText
                    style={[
                      styles.chipText,
                      { color: textMuted },
                      filtroEmpresa === emp && { color: primaryColor },
                    ]}
                    numberOfLines={1}
                  >
                    {emp}
                  </ThemedText>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

          {/* Lista de pedidos */}
          {loading ? (
            <View style={[styles.emptyCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
              <ActivityIndicator size="large" color={primaryColor} />
              <ThemedText style={[styles.emptySubtitle, { color: textMuted }]}>
                Cargando pedidos...
              </ThemedText>
            </View>
          ) : pedidosParaFacturar.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
              <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="checkmark-done-outline" size={32} color={primaryColor} />
              </View>
              <ThemedText style={[styles.emptyTitle, { color: textColor }]}>
                No hay pedidos por facturar
              </ThemedText>
              <ThemedText style={[styles.emptySubtitle, { color: textMuted }]}>
                Todos los pedidos con cotización aprobada ya tienen factura emitida.
              </ThemedText>
            </View>
          ) : pedidosFiltrados.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
              <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="search-outline" size={28} color={primaryColor} />
              </View>
              <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Sin resultados</ThemedText>
              <ThemedText style={[styles.emptySubtitle, { color: textMuted }]}>
                No hay pedidos que coincidan con la búsqueda.
              </ThemedText>
            </View>
          ) : (
            <View style={styles.pedidosList}>
              {pedidosFiltrados.map((p) => {
                const creando = creandoId === p.id;
                const error = errorPorPedido[p.id];
                const disabled = creandoId != null && creandoId !== p.id;
                return (
                  <View key={p.id} style={{ marginBottom: 12 }}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.pedidoCard,
                        {
                          backgroundColor: cardBackground,
                          borderColor: borderSoft,
                          borderLeftColor: primaryColor,
                        },
                        pressed && { opacity: 0.85 },
                        disabled && { opacity: 0.5 },
                      ]}
                      onPress={() => handleSeleccionarPedido(p.id)}
                      disabled={disabled || creando}
                    >
                      <View style={styles.pedidoCardTop}>
                        <View style={styles.pedidoCardTopLeft}>
                          <ThemedText style={[styles.pedidoNumero, { color: primaryColor }]} numberOfLines={1}>
                            {p.numero_pedido}
                          </ThemedText>
                          <ThemedText style={[styles.pedidoEmpresa, { color: textColor }]} numberOfLines={1}>
                            {p.empresa_nombre ?? 'Empresa no especificada'}
                          </ThemedText>
                        </View>
                        <View style={[styles.statusPill, { backgroundColor: '#16a34a18' }]}>
                          <View style={[styles.statusDot, { backgroundColor: '#16a34a' }]} />
                          <ThemedText style={[styles.statusText, { color: '#16a34a' }]}>Aprobado</ThemedText>
                        </View>
                      </View>

                      <View style={styles.pedidoMetaGrid}>
                        {p.empresa_ruc ? (
                          <View style={styles.metaItem}>
                            <Ionicons name="card-outline" size={13} color={textMuted as string} />
                            <ThemedText style={[styles.metaText, { color: textMuted }]} numberOfLines={1}>
                              RUC {p.empresa_ruc}
                            </ThemedText>
                          </View>
                        ) : null}
                        {p.sede_nombre ? (
                          <View style={styles.metaItem}>
                            <Ionicons name="location-outline" size={13} color={textMuted as string} />
                            <ThemedText style={[styles.metaText, { color: textMuted }]} numberOfLines={1}>
                              {p.sede_nombre}
                            </ThemedText>
                          </View>
                        ) : null}
                        {p.fecha_creacion ? (
                          <View style={styles.metaItem}>
                            <Ionicons name="calendar-outline" size={13} color={textMuted as string} />
                            <ThemedText style={[styles.metaText, { color: textMuted }]} numberOfLines={1}>
                              {formatFecha(p.fecha_creacion as string)}
                            </ThemedText>
                          </View>
                        ) : null}
                      </View>

                      <View style={[styles.pedidoCardFooter, { borderTopColor: borderSoft }]}>
                        <ThemedText style={[styles.pedidoCardFooterText, { color: textMuted }]}>
                          {creando ? 'Generando factura...' : 'Toca para facturar'}
                        </ThemedText>
                        <View style={[styles.iconBtn, { backgroundColor: primaryColor + '18' }]}>
                          {creando ? (
                            <ActivityIndicator size="small" color={primaryColor} />
                          ) : (
                            <Ionicons name="arrow-forward" size={18} color={primaryColor} />
                          )}
                        </View>
                      </View>
                    </Pressable>
                    {error ? (
                      <View style={styles.errorBox}>
                        <Ionicons name="alert-circle" size={14} color="#dc2626" />
                        <ThemedText style={styles.errorText}>{error}</ThemedText>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </>
      )}
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  /* Overlay creando */
  overlayCreating: {
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 24,
    gap: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 8,
  },
  overlayTitle: { fontSize: 17, fontWeight: '700' },
  overlaySub: { fontSize: 13.5, textAlign: 'center', lineHeight: 19 },

  /* Stats */
  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  statPillText: { fontSize: 13, fontWeight: '700' },

  /* Buscador */
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'web' ? 10 : 11,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 2 },

  /* Chips empresa */
  chipsScrollWrap: { marginBottom: 14 },
  chipsScroll: { gap: 8, paddingRight: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 200,
  },
  chipText: { fontSize: 13, fontWeight: '600' },

  /* Empty / loading */
  emptyCard: {
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    gap: 12,
  },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { fontSize: 13.5, opacity: 0.85, textAlign: 'center', lineHeight: 19 },

  /* Cards de pedido */
  pedidosList: { gap: 0 },
  pedidoCard: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 6,
      },
      android: { elevation: 1 },
      default: {},
    }),
  },
  pedidoCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 10,
  },
  pedidoCardTopLeft: { flex: 1, minWidth: 0, gap: 3 },
  pedidoNumero: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  pedidoEmpresa: { fontSize: 14, fontWeight: '600' },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 140,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, fontWeight: '700' },
  pedidoMetaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginBottom: 12,
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 12.5, fontWeight: '600' },
  pedidoCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pedidoCardFooterText: { fontSize: 12.5, fontWeight: '600' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    marginTop: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#fee2e2',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorText: { color: '#991b1b', fontSize: 12.5, fontWeight: '600', flex: 1 },
});
