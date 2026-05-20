import { StyleSheet, View, ScrollView, Animated, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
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
import { useNotificaciones, type Notificacion } from '@/hooks/useNotificaciones';
import { useBandejaManager } from '@/hooks/useBandejaManager';
import { getSafeContentPaddingBottom } from '@/constants/layout';

function isNetworkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /network request failed|failed to fetch|network error/i.test(msg);
}

export default function DashboardScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const { isVendedor, isCliente, isManager, userType, user } = useUser();
  const { pedidos: pedidosVentas, getPacientesPorPedido } = useVentasContext();
  const { listarMisPedidos, listarPedidos } = usePedidos();
  const { listarCotizaciones } = useCotizaciones();
  const { listarFacturas } = useFacturas();
  const { listarMias: listarMisNotifs } = useNotificaciones();
  const { listar: listarBandejaManager } = useBandejaManager();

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

  // Avisos recientes para el cliente (últimas notificaciones no leídas).
  const [notifsCliente, setNotifsCliente] = useState<Notificacion[]>([]);
  const cargarNotifsCliente = useCallback(() => {
    if (!isCliente) return;
    listarMisNotifs({ limit: 20 })
      .then((data) => {
        if (!user) {
          setNotifsCliente([]);
          return;
        }
        const recibidas = data.filter((n) => n.remitente_usuario_id !== user.id);
        setNotifsCliente(recibidas.slice(0, 3));
      })
      .catch(() => setNotifsCliente([]));
  }, [isCliente, listarMisNotifs, user]);

  useEffect(() => {
    cargarNotifsCliente();
  }, [cargarNotifsCliente]);

  useFocusEffect(
    useCallback(() => {
      cargarNotifsCliente();
    }, [cargarNotifsCliente])
  );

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

  /**
   * Stats del manager (números reales del backend):
   *   - `managerPorRevisar`: cotizaciones en bandeja con estado ENVIADA_AL_MANAGER.
   *   - `managerAprobadas`: cotizaciones APROBADA_POR_MANAGER (esperando al cliente).
   *   - `managerTotalPedidos`: total general de pedidos visibles para el manager.
   */
  const [managerPorRevisar, setManagerPorRevisar] = useState<number | null>(null);
  const [managerAprobadas, setManagerAprobadas] = useState<number | null>(null);
  const [managerTotalPedidos, setManagerTotalPedidos] = useState<number | null>(null);
  const [managerLoading, setManagerLoading] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!isManager) return;
      let cancelled = false;
      setManagerLoading(true);
      Promise.all([
        listarBandejaManager().catch(() => ({ cotizaciones: [] as { estado?: string }[] })),
        listarPedidos({ limit: 9999 }).catch(() => ({ pedidos: [] })),
      ])
        .then(([bandeja, pedidos]) => {
          if (cancelled) return;
          const lista = (bandeja.cotizaciones ?? []) as { estado?: string }[];
          setManagerPorRevisar(lista.filter((c) => c.estado === 'ENVIADA_AL_MANAGER').length);
          setManagerAprobadas(lista.filter((c) => c.estado === 'APROBADA_POR_MANAGER').length);
          setManagerTotalPedidos(pedidos.pedidos?.length ?? 0);
        })
        .finally(() => {
          if (!cancelled) setManagerLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [isManager, listarBandejaManager, listarPedidos])
  );
  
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

  const renderClienteDashboard = () => {
    const horaActual = new Date().getHours();
    const saludo =
      horaActual < 6 ? 'Buenas noches' :
      horaActual < 12 ? 'Buenos días' :
      horaActual < 19 ? 'Buenas tardes' : 'Buenas noches';
    const nombrePila = getUserName();

    const formatFechaCorta = (iso: string) => {
      try {
        const d = new Date(iso);
        return d.toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      } catch {
        return '';
      }
    };

    const accionesRapidas: Array<{ label: string; icon: keyof typeof Ionicons.glyphMap; route: string; color: string }> = [
      { label: 'Crear pedido', icon: 'add-circle-outline', route: '/(tabs)/cliente-pacientes', color: primaryColor },
      { label: 'Sugerencias', icon: 'medical-outline', route: '/sugerencias-examenes', color: accentColor },
      { label: 'Guía paso a paso', icon: 'list-outline', route: '/como-usar', color: '#7c3aed' },
    ];

    return (
      <Animated.View style={{ opacity: cardsOpacity, flex: 1 }}>
        {/* Hero saludo + acciones rápidas */}
        <View style={[styles.heroCard, { backgroundColor: primaryColor }]}>
          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.heroSaludo}>{saludo},</ThemedText>
              <ThemedText style={styles.heroNombre} numberOfLines={1}>{nombrePila}</ThemedText>
              <ThemedText style={styles.heroSub}>
                {pedidosCliente.length > 0
                  ? `Tienes ${pedidosCliente.length} pedido${pedidosCliente.length !== 1 ? 's' : ''} activo${pedidosCliente.length !== 1 ? 's' : ''}.`
                  : 'Listo para gestionar los exámenes ocupacionales de tu equipo.'}
              </ThemedText>
            </View>
            <TouchableOpacity
              onPress={() => router.push('/notificaciones')}
              style={styles.heroBell}
              activeOpacity={0.8}
              accessibilityLabel="Ver notificaciones"
            >
              <Ionicons name="notifications-outline" size={22} color="#fff" />
              {notifsCliente.length > 0 ? (
                <View style={styles.heroBellDot} />
              ) : null}
            </TouchableOpacity>
          </View>

          <View style={styles.heroQuickRow}>
            {accionesRapidas.map((a) => (
              <TouchableOpacity
                key={a.label}
                style={styles.heroQuickBtn}
                onPress={() => router.push(a.route as any)}
                activeOpacity={0.8}
              >
                <View style={styles.heroQuickIcon}>
                  <Ionicons name={a.icon} size={20} color="#fff" />
                </View>
                <ThemedText style={styles.heroQuickLabel} numberOfLines={2}>{a.label}</ThemedText>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Avisos recientes */}
        {notifsCliente.length > 0 ? (
          <View style={[styles.cardBlock, { borderColor: primaryColor + '22' }]}>
            <View style={styles.cardHead}>
              <View style={styles.cardHeadLeft}>
                <View style={[styles.cardHeadIcon, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="megaphone-outline" size={18} color={primaryColor} />
                </View>
                <ThemedText style={styles.cardHeadTitle}>Avisos recientes</ThemedText>
              </View>
              <TouchableOpacity onPress={() => router.push('/notificaciones')} activeOpacity={0.7}>
                <ThemedText style={[styles.cardHeadAction, { color: primaryColor }]}>Ver todos</ThemedText>
              </TouchableOpacity>
            </View>
            <View style={{ gap: 8 }}>
              {notifsCliente.map((n) => {
                const noLeida = !n.leida;
                return (
                  <TouchableOpacity
                    key={n.id}
                    onPress={() => router.push('/notificaciones')}
                    activeOpacity={0.85}
                    style={[
                      styles.notifRow,
                      {
                        borderLeftColor: noLeida ? primaryColor : 'transparent',
                        backgroundColor: noLeida ? primaryColor + '0c' : '#ffffff',
                        borderColor: primaryColor + '20',
                      },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={styles.notifRowTop}>
                        <ThemedText style={styles.notifRowTitle} numberOfLines={1}>{n.titulo}</ThemedText>
                        {noLeida ? (
                          <View style={[styles.notifNuevoDot, { backgroundColor: primaryColor }]} />
                        ) : null}
                      </View>
                      {n.mensaje ? (
                        <ThemedText style={styles.notifRowMsg} numberOfLines={2}>{n.mensaje}</ThemedText>
                      ) : null}
                      <ThemedText style={styles.notifRowMeta}>
                        {n.remitente_nombre ? `${n.remitente_nombre} · ` : ''}{formatFechaCorta(n.created_at)}
                      </ThemedText>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Pedidos en curso */}
        <View style={[styles.cardBlock, { borderColor: primaryColor + '22' }]}>
          <View style={styles.cardHead}>
            <View style={styles.cardHeadLeft}>
              <View style={[styles.cardHeadIcon, { backgroundColor: primaryColor + '18' }]}>
                <Ionicons name="cube-outline" size={18} color={primaryColor} />
              </View>
              <ThemedText style={styles.cardHeadTitle}>Pedidos en curso</ThemedText>
            </View>
            {pedidosCliente.length > 0 ? (
              <ThemedText style={[styles.cardHeadCount, { color: primaryColor }]}>{pedidosCliente.length}</ThemedText>
            ) : null}
          </View>

          {pedidosCliente.length === 0 ? (
            <View style={styles.emptyMini}>
              <Ionicons name="leaf-outline" size={28} color={primaryColor + 'aa'} />
              <ThemedText style={styles.emptyMiniTitle}>¡Todo tranquilo por ahora!</ThemedText>
              <ThemedText style={styles.emptyMiniDesc}>
                Cuando tengas pedidos activos, aquí verás el avance de los exámenes de tus empleados.
              </ThemedText>
              <TouchableOpacity
                style={[styles.emptyMiniBtn, { backgroundColor: primaryColor }]}
                onPress={() => router.push('/(tabs)/cliente-pacientes')}
                activeOpacity={0.85}
              >
                <ThemedText style={styles.emptyMiniBtnText}>Crear mi primer pedido</ThemedText>
                <Ionicons name="arrow-forward" size={16} color="#fff" />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {pedidosCliente.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.pedidoRow, { borderColor: primaryColor + '22' }]}
                  onPress={() => router.push({ pathname: '/pacientes-examenes-pedido', params: { id: String(p.id) } })}
                  activeOpacity={0.85}
                >
                  <View style={[styles.pedidoIcon, { backgroundColor: primaryColor + '15' }]}>
                    <Ionicons name="folder-open-outline" size={20} color={primaryColor} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={[styles.pedidoNum, { color: primaryColor }]} numberOfLines={1}>
                      {p.numero_pedido}
                    </ThemedText>
                    <ThemedText style={styles.pedidoSub} numberOfLines={1}>
                      {(p.total_empleados ?? 0)} empleados{p.estado ? ` · ${String(p.estado).replace(/_/g, ' ').toLowerCase()}` : ''}
                    </ThemedText>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={primaryColor} />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {/* Recursos: sugerencias y guía */}
        <View style={[styles.cardBlock, { borderColor: accentColor + '22' }]}>
          <View style={styles.cardHead}>
            <View style={styles.cardHeadLeft}>
              <View style={[styles.cardHeadIcon, { backgroundColor: accentColor + '18' }]}>
                <Ionicons name="sparkles-outline" size={18} color={accentColor} />
              </View>
              <ThemedText style={styles.cardHeadTitle}>Recursos útiles</ThemedText>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.recursoRow, { borderColor: primaryColor + '22', backgroundColor: primaryColor + '0c' }]}
            onPress={() => router.push('/sugerencias-examenes')}
            activeOpacity={0.85}
          >
            <View style={[styles.recursoIcon, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="medical-outline" size={22} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[styles.recursoTitle, { color: primaryColor }]}>
                Sugerencias de exámenes
              </ThemedText>
              <ThemedText style={styles.recursoDesc} numberOfLines={2}>
                Consulta qué exámenes corresponden según el puesto de trabajo.
              </ThemedText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={primaryColor} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.recursoRow, { borderColor: accentColor + '22', backgroundColor: accentColor + '0c' }]}
            onPress={() => router.push('/como-usar')}
            activeOpacity={0.85}
          >
            <View style={[styles.recursoIcon, { backgroundColor: accentColor + '20' }]}>
              <Ionicons name="help-buoy-outline" size={22} color={accentColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[styles.recursoTitle, { color: accentColor }]}>
                Guía paso a paso
              </ThemedText>
              <ThemedText style={styles.recursoDesc} numberOfLines={2}>
                Conoce el proceso para gestionar los exámenes de tu empresa.
              </ThemedText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={accentColor} />
          </TouchableOpacity>
        </View>
      </Animated.View>
    );
  };

  // Dashboard para Manager
  const renderManagerDashboard = () => {
    const fmtCount = (n: number | null) => {
      if (n === null) return managerLoading ? '—' : '0';
      return String(n);
    };
    const accesosManager: Array<{
      label: string;
      sub: string;
      icon: keyof typeof Ionicons.glyphMap;
      route: string;
      color: string;
    }> = [
      { label: 'Bandeja', sub: 'Revisar cotizaciones', icon: 'mail-open-outline', route: '/(tabs)/bandeja-entrada', color: primaryColor },
      { label: 'Pedidos', sub: 'Todos los pedidos', icon: 'cube-outline', route: '/(tabs)/manager-pedidos', color: accentColor },
      { label: 'Perfiles EMO', sub: 'Catálogo de perfiles', icon: 'library-outline', route: '/emo-perfiles', color: '#7c3aed' },
      { label: 'Precios', sub: 'Tarifas por sede', icon: 'pricetag-outline', route: '/precios-examenes', color: '#0891b2' },
    ];

    return (
      <Animated.View style={{ opacity: cardsOpacity, flex: 1 }}>
        {/* Hero saludo del manager */}
        <View style={[styles.managerHero, { backgroundColor: primaryColor }]}>
          <View style={styles.managerHeroTop}>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.managerHeroEyebrow}>Panel del manager</ThemedText>
              <ThemedText style={styles.managerHeroTitle} numberOfLines={1}>
                Hola, {getUserName()}
              </ThemedText>
              <ThemedText style={styles.managerHeroSub}>
                {managerPorRevisar && managerPorRevisar > 0
                  ? `${managerPorRevisar} cotización${managerPorRevisar === 1 ? '' : 'es'} esperando tu revisión.`
                  : 'Sin pendientes urgentes. Excelente trabajo.'}
              </ThemedText>
            </View>
            <TouchableOpacity
              style={styles.managerHeroAction}
              onPress={() => router.push('/(tabs)/bandeja-entrada')}
              activeOpacity={0.85}
            >
              <Ionicons name="mail-open-outline" size={22} color="#fff" />
              {managerPorRevisar && managerPorRevisar > 0 ? (
                <View style={styles.managerHeroBadge}>
                  <ThemedText style={styles.managerHeroBadgeText}>
                    {managerPorRevisar > 9 ? '9+' : managerPorRevisar}
                  </ThemedText>
                </View>
              ) : null}
            </TouchableOpacity>
          </View>

          {/* Tiles de métricas dentro del hero */}
          <View style={styles.managerHeroStatsRow}>
            <View style={styles.managerHeroStat}>
              <ThemedText style={styles.managerHeroStatValue}>{fmtCount(managerPorRevisar)}</ThemedText>
              <ThemedText style={styles.managerHeroStatLabel}>Por revisar</ThemedText>
            </View>
            <View style={styles.managerHeroStatDivider} />
            <View style={styles.managerHeroStat}>
              <ThemedText style={styles.managerHeroStatValue}>{fmtCount(managerAprobadas)}</ThemedText>
              <ThemedText style={styles.managerHeroStatLabel}>Aprobadas</ThemedText>
            </View>
            <View style={styles.managerHeroStatDivider} />
            <View style={styles.managerHeroStat}>
              <ThemedText style={styles.managerHeroStatValue}>{String(pedidosEsteMes)}</ThemedText>
              <ThemedText style={styles.managerHeroStatLabel}>Pedidos del mes</ThemedText>
            </View>
            <View style={styles.managerHeroStatDivider} />
            <View style={styles.managerHeroStat}>
              <ThemedText style={styles.managerHeroStatValue}>
                {fmtCount(managerTotalPedidos)}
              </ThemedText>
              <ThemedText style={styles.managerHeroStatLabel}>Total pedidos</ThemedText>
            </View>
          </View>
        </View>

        {/* Accesos rápidos */}
        <ThemedText style={[styles.sectionTitle, { marginTop: 18 }]}>Accesos rápidos</ThemedText>
        <View style={styles.managerActionsGrid}>
          {accesosManager.map((a) => (
            <TouchableOpacity
              key={a.label}
              style={[
                styles.managerActionCard,
                { borderColor: a.color + '35', backgroundColor: '#fff' },
              ]}
              onPress={() => router.push(a.route as never)}
              activeOpacity={0.85}
            >
              <View style={[styles.managerActionIcon, { backgroundColor: a.color + '18' }]}>
                <Ionicons name={a.icon} size={22} color={a.color} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={styles.managerActionLabel} numberOfLines={1}>
                  {a.label}
                </ThemedText>
                <ThemedText style={styles.managerActionSub} numberOfLines={1}>
                  {a.sub}
                </ThemedText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={a.color} />
            </TouchableOpacity>
          ))}
        </View>
      </Animated.View>
    );
  };

  const paddingBottom = getSafeContentPaddingBottom();

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.content,
          isCliente && styles.contentCliente,
          { paddingTop: 0, paddingBottom },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={{ opacity: titleOpacity }}>
          {isCliente ? (
            // En cliente, el saludo personalizado vive dentro del hero card.
            <View style={{ paddingTop: 12 }} />
          ) : (
            <TuSaludTabScreenHeader title="Bienvenido" subtitle="Resumen y accesos rápidos" />
          )}
        </Animated.View>

        <View style={styles.scrollBody}>
          {isVendedor && renderVendedorDashboard()}
          {isCliente && renderClienteDashboard()}
          {isManager && renderManagerDashboard()}
        </View>
      </ScrollView>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    paddingTop: 0,
  },
  scrollBody: {
    paddingHorizontal: 20,
    gap: 24,
    paddingTop: 8,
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
  /* ----- Manager Dashboard ----- */
  managerHero: {
    borderRadius: 20,
    padding: 20,
    gap: 16,
  },
  managerHeroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  managerHeroEyebrow: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  managerHeroTitle: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '800',
  },
  managerHeroSub: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    marginTop: 4,
    lineHeight: 18,
  },
  managerHeroAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.18)',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  managerHeroBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: '#fff',
  },
  managerHeroBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  managerHeroStatsRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  managerHeroStat: { flex: 1, alignItems: 'center' },
  managerHeroStatValue: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '800',
  },
  managerHeroStatLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginTop: 2,
    textAlign: 'center',
  },
  managerHeroStatDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  managerActionsGrid: {
    gap: 10,
  },
  managerActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  managerActionIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  managerActionLabel: { fontSize: 15, fontWeight: '700' },
  managerActionSub: { fontSize: 12, opacity: 0.7, marginTop: 2 },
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

  // Hero del cliente
  heroCard: {
    borderRadius: 22,
    padding: 20,
    marginBottom: 18,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 6,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  heroSaludo: {
    color: '#ffffffCC',
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 2,
  },
  heroNombre: {
    color: '#fff',
    fontSize: 26,
    fontWeight: '800',
    lineHeight: 32,
    marginBottom: 6,
    letterSpacing: -0.5,
  },
  heroSub: {
    color: '#ffffffD6',
    fontSize: 13.5,
    lineHeight: 19,
    maxWidth: 320,
  },
  heroBell: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#ffffff22',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#ffffff35',
  },
  heroBellDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#ef4444',
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  heroQuickRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  heroQuickBtn: {
    flex: 1,
    backgroundColor: '#ffffff1A',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ffffff30',
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 6,
  },
  heroQuickIcon: {
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: '#ffffff25',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroQuickLabel: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 15,
  },

  // Bloque tipo card consistente para secciones del cliente
  cardBlock: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    gap: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardHeadLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  cardHeadIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeadTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardHeadAction: {
    fontSize: 13,
    fontWeight: '700',
  },
  cardHeadCount: {
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#1d4ed805',
  },

  // Filas de notificaciones (avisos)
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
  },
  notifRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  notifRowTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  notifNuevoDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  notifRowMsg: {
    fontSize: 12.5,
    opacity: 0.75,
    lineHeight: 17,
    marginTop: 2,
  },
  notifRowMeta: {
    fontSize: 11,
    opacity: 0.55,
    marginTop: 4,
  },

  // Filas de pedido en la página de inicio
  pedidoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: '#fff',
  },
  pedidoIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pedidoNum: { fontSize: 15, fontWeight: '700' },
  pedidoSub: { fontSize: 12, opacity: 0.7, marginTop: 2 },

  // Empty state compacto dentro de cardBlock
  emptyMini: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 8,
  },
  emptyMiniTitle: { fontSize: 15, fontWeight: '700' },
  emptyMiniDesc: {
    fontSize: 13,
    opacity: 0.7,
    textAlign: 'center',
    paddingHorizontal: 12,
    lineHeight: 18,
  },
  emptyMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginTop: 4,
  },
  emptyMiniBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },

  // Filas de recursos
  recursoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  recursoIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recursoTitle: { fontSize: 14.5, fontWeight: '700', marginBottom: 2 },
  recursoDesc: { fontSize: 12.5, opacity: 0.72, lineHeight: 17 },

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
