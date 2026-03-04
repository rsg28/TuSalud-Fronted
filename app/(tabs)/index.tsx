import { StyleSheet, View, ScrollView, Animated, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useUser } from '@/contexts/UserContext';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { usePedidos } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { useFacturas } from '@/hooks/useFacturas';
import { getSafeContentPaddingTop, getSafeContentPaddingBottom } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';

function isNetworkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /network request failed|failed to fetch|network error/i.test(msg);
}

export default function DashboardScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const isDesktop = useIsDesktop();
  const { isVendedor, isCliente, isManager, userType, user } = useUser();
  const { pedidos: pedidosVentas, getPacientesPorPedido } = useVentasContext();
  const { listarMisPedidos, listarPedidos } = usePedidos();
  const { listarCotizaciones } = useCotizaciones();
  const { listarFacturas } = useFacturas();

  // Stats del dashboard vendedor (backend real + offline)
  const [countPedidos, setCountPedidos] = useState<number | null>(null);
  const [countCotizacionesAprobadas, setCountCotizacionesAprobadas] = useState<number | null>(null);
  const [countFacturasPendientes, setCountFacturasPendientes] = useState<number | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  // Pedidos del cliente: GET /api/pedidos/mios
  const [pedidosCliente, setPedidosCliente] = useState<Array<{ id: number; numero_pedido: string; total_empleados?: number; estado?: string }>>([]);
  useEffect(() => {
    if (!isCliente) return;
    listarMisPedidos({ limit: 100 })
      .then((r) => setPedidosCliente(r.pedidos ?? []))
      .catch(() => setPedidosCliente([]));
  }, [isCliente, listarMisPedidos]);

  // Dashboard vendedor: cargar conteos reales (pedidos, cotizaciones aprobadas, facturas pendientes)
  useFocusEffect(
    useCallback(() => {
      if (!isVendedor) return;
      let cancelled = false;
      setLoadingStats(true);
      setIsOffline(false);
      Promise.all([
        listarPedidos({ limit: 9999 }).then((r) => r.pedidos?.length ?? 0),
        listarCotizaciones({ estado: 'APROBADA' }).then((r) => (r.cotizaciones ?? []).length),
        listarFacturas({ estado: 'PENDIENTE' }).then((r) => (r.facturas ?? []).length),
      ])
        .then(([p, c, f]) => {
          if (!cancelled) {
            setCountPedidos(p);
            setCountCotizacionesAprobadas(c);
            setCountFacturasPendientes(f);
            setIsOffline(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            if (isNetworkError(err)) setIsOffline(true);
            else {
              setCountPedidos(0);
              setCountCotizacionesAprobadas(0);
              setCountFacturasPendientes(0);
            }
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingStats(false);
        });
      return () => {
        cancelled = true;
      };
    }, [isVendedor, listarPedidos, listarCotizaciones, listarFacturas])
  );

  // Pedidos hechos este mes (para manager)
  const now = __DEV__ ? new Date(2025, 1, 4) : new Date();
  const añoMes = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const pedidosEsteMes = pedidosVentas.filter((p: { fecha_creacion?: string }) => (p.fecha_creacion ?? '').startsWith(añoMes)).length;
  
  // Animaciones de aparición
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const cardsOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        titleOpacity.setValue(0);
        cardsOpacity.setValue(0);

        Animated.sequence([
          Animated.timing(titleOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(cardsOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
        ]).start(() => {
          setHasAnimated(true);
        });
      } else {
        titleOpacity.setValue(1);
        cardsOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity, cardsOpacity])
  );

  // Obtener nombre del usuario según tipo
  const getUserName = () => {
    if (user?.nombre_completo) return user.nombre_completo.split(' ')[0] || user.nombre_completo;
    if (isManager) return 'Juan';
    if (isVendedor) return 'María';
    if (isCliente) return 'Carlos';
    return 'Usuario';
  };

  // Dashboard para Vendedor (números desde backend; sin conexión → "Sin conexión")
  const statValue = (count: number | null, offline: boolean, loading: boolean) => {
    if (offline) return 'Sin conexión';
    if (loading && count === null) return '—';
    return count !== null ? String(count) : '—';
  };

  const renderVendedorDashboard = () => (
    <>
      <Animated.View style={{ opacity: cardsOpacity }}>
        <View style={styles.statsGrid}>
          <TouchableOpacity
            style={[styles.statCard, { borderColor: primaryColor + '30' }]}
            onPress={() => router.push('/(tabs)/ventas-pedidos')}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="cube-outline" size={24} color={primaryColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: primaryColor }]} numberOfLines={1}>
              {statValue(countPedidos, isOffline, loadingStats)}
            </ThemedText>
            <ThemedText style={styles.statLabel}>Pedidos</ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCard, { borderColor: primaryColor + '30' }]}
            onPress={() => router.push('/(tabs)/ventas-cotizaciones')}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="document-text-outline" size={24} color={primaryColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: primaryColor }]} numberOfLines={1}>
              {statValue(countCotizacionesAprobadas, isOffline, loadingStats)}
            </ThemedText>
            <ThemedText style={styles.statLabel} numberOfLines={2}>Cotizaciones aprobadas por el cliente</ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCard, { borderColor: accentColor + '30' }]}
            onPress={() => router.push('/(tabs)/ventas-facturas')}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: accentColor + '20' }]}>
              <Ionicons name="receipt-outline" size={24} color={accentColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: accentColor }]} numberOfLines={1}>
              {statValue(countFacturasPendientes, isOffline, loadingStats)}
            </ThemedText>
            <ThemedText style={styles.statLabel} numberOfLines={2}>Facturas pendientes</ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCard, { borderColor: accentColor + '30' }]}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: accentColor + '20' }]}>
              <Ionicons name="cash-outline" size={24} color={accentColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: accentColor }]} numberOfLines={1}>
              Próximamente
            </ThemedText>
            <ThemedText style={styles.statLabel}>Ventas del mes</ThemedText>
          </TouchableOpacity>
        </View>
      </Animated.View>

      <Animated.View style={{ opacity: cardsOpacity }}>
        <TouchableOpacity
          style={[styles.preciosLink, { borderColor: primaryColor + '40' }]}
          onPress={() => router.push('/precios-examenes')}
          activeOpacity={0.7}
        >
          <Ionicons name="pricetag-outline" size={22} color={primaryColor} />
          <ThemedText style={[styles.preciosLinkText, { color: primaryColor }]}>
            Ver precios de exámenes
          </ThemedText>
          <Ionicons name="chevron-forward" size={20} color={primaryColor} />
        </TouchableOpacity>
      </Animated.View>
    </>
  );

  const renderClienteDashboard = () => (
    <>
      <Animated.View style={{ opacity: cardsOpacity, flex: 1 }}>
        {/* Sección: Estado de exámenes */}
        <View style={styles.clienteSectionBlock}>
          <View style={styles.clienteSectionHeader}>
            <View style={[styles.clienteSectionIcon, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="heart-outline" size={22} color={primaryColor} />
            </View>
            <ThemedText style={styles.clienteSectionTitle}>Tus exámenes en curso</ThemedText>
          </View>
          {pedidosCliente.length === 0 ? (
            <View style={styles.clienteEmptyState}>
              <ThemedText style={styles.clienteEmptyTitle}>¡Todo tranquilo por ahora!</ThemedText>
              <ThemedText style={styles.clienteEmptyDesc}>
                Cuando tengas pedidos activos, aquí verás el avance de los exámenes de tus empleados.
              </ThemedText>
              <TouchableOpacity
                style={[styles.clienteEmptyButton, { backgroundColor: primaryColor }]}
                onPress={() => router.push('/(tabs)/cliente-pacientes')}
                activeOpacity={0.8}
              >
                <ThemedText style={styles.clienteEmptyButtonText}>Crear mi primer pedido</ThemedText>
                <Ionicons name="arrow-forward" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          ) : (
            pedidosCliente.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={[styles.clientePedidoCard, { borderColor: primaryColor + '25', shadowColor: primaryColor }]}
                onPress={() => router.push({ pathname: '/pacientes-examenes-pedido', params: { id: String(p.id) } })}
                activeOpacity={0.8}
              >
                <View style={styles.clientePedidoHeader}>
                  <View>
                    <ThemedText style={[styles.clientePedidoNum, { color: primaryColor }]}>{p.numero_pedido}</ThemedText>
                    <ThemedText style={styles.clientePedidoProgress}>
                      {(p.total_empleados ?? 0)} empleados • Toca para ver detalle
                    </ThemedText>
                  </View>
                  <Ionicons name="chevron-forward" size={22} color={primaryColor} />
                </View>
              </TouchableOpacity>
            ))
          )}
        </View>

        <View style={[styles.clienteSeparator, { backgroundColor: primaryColor + '55' }]} />

        {/* Sección: Recursos */}
        <View style={styles.clienteSectionBlock}>
          <View style={styles.clienteSectionHeader}>
            <View style={[styles.clienteSectionIcon, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="library-outline" size={22} color={primaryColor} />
            </View>
            <ThemedText style={styles.clienteSectionTitle}>Recursos útiles</ThemedText>
          </View>
        <TouchableOpacity
          style={[styles.sugerenciasBlock, { backgroundColor: primaryColor + '12', borderColor: primaryColor + '30' }]}
          onPress={() => router.push('/sugerencias-examenes')}
          activeOpacity={0.8}
        >
          <View style={[styles.sugerenciasBlockIcon, { backgroundColor: primaryColor + '25' }]}>
            <Ionicons name="medical-outline" size={28} color={primaryColor} />
          </View>
          <View style={styles.sugerenciasBlockContent}>
            <ThemedText style={[styles.sugerenciasBlockTitle, { color: primaryColor }]}>
              Explora las sugerencias de exámenes
            </ThemedText>
            <ThemedText style={styles.sugerenciasBlockDesc}>
              Consulta qué exámenes debe realizar tu personal según su puesto de trabajo
            </ThemedText>
          </View>
          <Ionicons name="chevron-forward" size={24} color={primaryColor} />
        </TouchableOpacity>
        </View>

        <View style={[styles.clienteSeparator, { backgroundColor: accentColor + '55' }]} />

        {/* Sección: Guía */}
        <View style={styles.clienteSectionBlock}>
          <View style={styles.clienteSectionHeader}>
            <View style={[styles.clienteSectionIcon, { backgroundColor: accentColor + '20' }]}>
              <Ionicons name="help-buoy-outline" size={22} color={accentColor} />
            </View>
            <ThemedText style={styles.clienteSectionTitle}>Cómo usar la aplicación</ThemedText>
          </View>
          <TouchableOpacity
            style={[styles.sugerenciasBlock, { backgroundColor: accentColor + '12', borderColor: accentColor + '30' }]}
            onPress={() => router.push('/como-usar')}
            activeOpacity={0.8}
          >
            <View style={[styles.sugerenciasBlockIcon, { backgroundColor: accentColor + '25' }]}>
              <Ionicons name="list-outline" size={28} color={accentColor} />
            </View>
            <View style={styles.sugerenciasBlockContent}>
              <ThemedText style={[styles.sugerenciasBlockTitle, { color: accentColor }]}>
                Ver guía paso a paso
              </ThemedText>
              <ThemedText style={styles.sugerenciasBlockDesc}>
                Conoce el proceso para gestionar los exámenes de tu empresa
              </ThemedText>
            </View>
            <Ionicons name="chevron-forward" size={24} color={accentColor} />
          </TouchableOpacity>
        </View>
      </Animated.View>
    </>
  );

  // Dashboard para Manager
  const renderManagerDashboard = () => (
    <>
      <Animated.View style={{ opacity: cardsOpacity }}>
        <View style={styles.statsGrid}>
          <TouchableOpacity
            style={[styles.statCard, { borderColor: primaryColor + '30' }]}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="people-outline" size={24} color={primaryColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: primaryColor }]}>24</ThemedText>
            <ThemedText style={styles.statLabel}>Empleados</ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCard, { borderColor: accentColor + '30' }]}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: accentColor + '20' }]}>
              <Ionicons name="business-outline" size={24} color={accentColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: accentColor }]}>18</ThemedText>
            <ThemedText style={styles.statLabel}>Empresas</ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCard, { borderColor: primaryColor + '30' }]}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="cube-outline" size={24} color={primaryColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: primaryColor }]}>{pedidosEsteMes}</ThemedText>
            <ThemedText style={styles.statLabel}>Pedidos este mes</ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCard, { borderColor: accentColor + '30' }]}
            activeOpacity={0.7}
          >
            <View style={[styles.statIconContainer, { backgroundColor: accentColor + '20' }]}>
              <Ionicons name="cash-outline" size={24} color={accentColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: accentColor }]} numberOfLines={1} adjustsFontSizeToFit>
              S/ 125,400
            </ThemedText>
            <ThemedText style={styles.statLabel}>Ingresos del Mes</ThemedText>
          </TouchableOpacity>
        </View>
      </Animated.View>

      <Animated.View style={{ opacity: cardsOpacity }}>
        <TouchableOpacity
          style={[styles.preciosLink, { borderColor: primaryColor + '40' }]}
          onPress={() => router.push('/precios-examenes')}
          activeOpacity={0.7}
        >
          <Ionicons name="pricetag-outline" size={22} color={primaryColor} />
          <ThemedText style={[styles.preciosLinkText, { color: primaryColor }]}>
            Ver precios de exámenes
          </ThemedText>
          <Ionicons name="chevron-forward" size={20} color={primaryColor} />
        </TouchableOpacity>
      </Animated.View>
    </>
  );

  const paddingTop = getSafeContentPaddingTop();
  const paddingBottom = getSafeContentPaddingBottom();

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.content,
          isCliente && styles.contentCliente,
          { paddingTop, paddingBottom },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={{ opacity: titleOpacity }}>
          {isCliente ? (
            <View style={styles.clienteWelcome}>
              <ThemedText
                type="title"
                style={styles.clienteTitle}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                ¡Hola, {getUserName()}!
              </ThemedText>
            </View>
          ) : (
            <>
              <ThemedText type="title" style={styles.title}>
                Bienvenido
              </ThemedText>
              <ThemedText style={styles.greeting}>
                ¡Hola, {getUserName()}!
              </ThemedText>
            </>
          )}
        </Animated.View>

        {isVendedor && renderVendedorDashboard()}
        {isCliente && renderClienteDashboard()}
        {isManager && renderManagerDashboard()}
      </ScrollView>
      </View>
      </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: 20,
    gap: 24,
  },
  title: {
    marginTop: 0,
    marginBottom: 8,
  },
  greeting: {
    fontSize: 16,
    opacity: 0.7,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  statCard: {
    width: '47%',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    alignItems: 'center',
  },
  statIconContainer: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    opacity: 0.7,
    textAlign: 'center',
  },
  quickActionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  quickActionCard: {
    width: '47%',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
    gap: 12,
  },
  quickActionText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  welcomeCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  welcomeIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  welcomeContent: {
    flex: 1,
  },
  welcomeTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 6,
  },
  welcomeText: {
    fontSize: 14,
    opacity: 0.7,
    lineHeight: 20,
  },
  listContainer: {
    gap: 12,
  },
  listItem: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  listItemIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  listItemContent: {
    flex: 1,
  },
  listItemTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  listItemSubtitle: {
    fontSize: 14,
    opacity: 0.7,
    marginBottom: 6,
  },
  listItemMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  listItemDate: {
    fontSize: 12,
    opacity: 0.6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  preciosLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
  },
  preciosLinkText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  revisionSectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 16 },
  revisionEmpty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
  revisionEmptyText: { fontSize: 16, opacity: 0.6, marginTop: 12 },
  revisionCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, borderWidth: 1, marginBottom: 12 },
  revisionCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  revisionNumero: { fontSize: 16, fontWeight: '700' },
  revisionProgress: { fontSize: 13, opacity: 0.7, marginTop: 4 },
  revisionBar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  revisionBarFill: { height: '100%', borderRadius: 3 },

  // Cliente - diseño con líneas separadoras
  contentCliente: { paddingBottom: 48 },
  clienteSectionBlock: {
    paddingVertical: 20,
  },
  clienteSeparator: {
    height: 2,
    marginVertical: 8,
  },
  clienteSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 16,
    opacity: 0.9,
  },
  clienteWelcome: { marginBottom: 8, alignItems: 'center' },
  clienteWelcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'nowrap',
  },
  clienteWelcomeIcon: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
  },
  clienteTitle: { marginBottom: 0, fontSize: 24, fontWeight: '700' },
  clienteSection: { marginBottom: 0 },
  clienteSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  clienteSectionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  clienteSectionTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  clienteEmptyState: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e8e8e8',
  },
  clienteEmptyIcon: {
    width: 100,
    height: 100,
    borderRadius: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  clienteEmptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  clienteEmptyDesc: {
    fontSize: 15,
    opacity: 0.7,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  clienteEmptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 14,
  },
  clienteEmptyButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  clientePedidoCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    marginBottom: 14,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 4,
  },
  clientePedidoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  clientePedidoNum: { fontSize: 17, fontWeight: '700' },
  clientePedidoProgress: { fontSize: 14, opacity: 0.7, marginTop: 4 },
  clientePedidoBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  clientePedidoPct: { fontSize: 14, fontWeight: '700' },
  clienteProgressBar: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 14,
  },
  clienteProgressFill: { height: '100%', borderRadius: 4 },
  clientePedidoFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  clientePedidoLink: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1b9cd9',
  },

  // Bloque sugerencias de exámenes
  sugerenciasBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    gap: 16,
    marginTop: 4,
  },
  sugerenciasBlockIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sugerenciasBlockContent: { flex: 1 },
  sugerenciasBlockTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 4,
  },
  sugerenciasBlockDesc: {
    fontSize: 13,
    opacity: 0.75,
    lineHeight: 18,
  },
});
