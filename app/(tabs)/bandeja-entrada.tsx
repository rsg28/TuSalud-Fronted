import { useState, useCallback, useMemo } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { Cotizacion } from '@/constants/ventasData';
import { useBandejaManager } from '@/hooks/useBandejaManager';

type EstadoFiltro = 'TODOS' | 'POR_REVISAR' | 'APROBADAS';

function getEstadoVisual(
  estado: Cotizacion['estado']
): { label: string; color: string; bgColor: string; icon: keyof typeof Ionicons.glyphMap } {
  if (estado === 'ENVIADA_AL_MANAGER') {
    return {
      label: 'Por revisar',
      color: '#6366f1',
      bgColor: '#6366f118',
      icon: 'time-outline',
    };
  }
  if (estado === 'APROBADA_POR_MANAGER') {
    return {
      label: 'Aprobada',
      color: '#16a34a',
      bgColor: '#16a34a18',
      icon: 'checkmark-circle',
    };
  }
  return { label: '—', color: '#6b7280', bgColor: '#6b728018', icon: 'help-circle-outline' };
}

function formatFechaCorta(iso: string | undefined | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return String(iso);
  }
}

export default function BandejaEntradaScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const { cotizaciones, loading, error, listar } = useBandejaManager();
  const [buscarTexto, setBuscarTexto] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [filtro, setFiltro] = useState<EstadoFiltro>('TODOS');

  const cargarDatos = useCallback(() => {
    listar();
  }, [listar]);

  useFocusEffect(
    useCallback(() => {
      cargarDatos();
    }, [cargarDatos])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await cargarDatos();
    setRefreshing(false);
  }, [cargarDatos]);

  const counts = useMemo(() => {
    const porRevisar = cotizaciones.filter((c) => c.estado === 'ENVIADA_AL_MANAGER').length;
    const aprobadas = cotizaciones.filter((c) => c.estado === 'APROBADA_POR_MANAGER').length;
    return { total: cotizaciones.length, porRevisar, aprobadas };
  }, [cotizaciones]);

  const listaFiltrada = useMemo(() => {
    let base = cotizaciones;
    if (filtro === 'POR_REVISAR') {
      base = base.filter((c) => c.estado === 'ENVIADA_AL_MANAGER');
    } else if (filtro === 'APROBADAS') {
      base = base.filter((c) => c.estado === 'APROBADA_POR_MANAGER');
    }
    const q = buscarTexto.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        (c.numero_cotizacion || '').toLowerCase().includes(q) ||
        (c.pedido_numero || '').toLowerCase().includes(q) ||
        (c.cliente_nombre || '').toLowerCase().includes(q)
    );
  }, [cotizaciones, buscarTexto, filtro]);

  const irARevisarCotizacion = useCallback(
    (cot: Cotizacion) => {
      router.push({
        pathname: '/editar-cotizacion-manager',
        params: { cotizacionId: String(cot.id) },
      });
    },
    [router]
  );

  const showContent = !error && !(loading && cotizaciones.length === 0);

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <TuSaludTabScreenHeader
        title="Bandeja de entrada"
        subtitle="Cotizaciones que requieren tu revisión de precios y exámenes"
      />

      {error ? (
        <View
          style={[
            styles.errorBox,
            { borderColor: '#dc262640', backgroundColor: '#fee2e2' },
          ]}
        >
          <Ionicons name="alert-circle-outline" size={24} color="#dc2626" />
          <ThemedText style={[styles.errorText, { color: '#991b1b' }]}>{error}</ThemedText>
          <TouchableOpacity
            style={[styles.retryBtn, { backgroundColor: primaryColor }]}
            onPress={cargarDatos}
          >
            <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      ) : null}

      {!error && loading && cotizaciones.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando bandeja…</ThemedText>
        </View>
      ) : null}

      {showContent ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
          }
        >
          {/* Stats row */}
          {cotizaciones.length > 0 ? (
            <View style={styles.statsRow}>
              <View
                style={[
                  styles.statTile,
                  { backgroundColor: cardBackground, borderColor: borderSoft },
                ]}
              >
                <View style={[styles.statIconWrap, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="mail-open-outline" size={18} color={primaryColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.statValue}>{counts.total}</ThemedText>
                  <ThemedText style={[styles.statLabel, { color: textMuted }]}>
                    En bandeja
                  </ThemedText>
                </View>
              </View>
              <View
                style={[
                  styles.statTile,
                  { backgroundColor: cardBackground, borderColor: borderSoft },
                ]}
              >
                <View style={[styles.statIconWrap, { backgroundColor: '#6366f118' }]}>
                  <Ionicons name="time-outline" size={18} color="#6366f1" />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={[styles.statValue, { color: '#6366f1' }]}>
                    {counts.porRevisar}
                  </ThemedText>
                  <ThemedText style={[styles.statLabel, { color: textMuted }]}>
                    Por revisar
                  </ThemedText>
                </View>
              </View>
              <View
                style={[
                  styles.statTile,
                  { backgroundColor: cardBackground, borderColor: borderSoft },
                ]}
              >
                <View style={[styles.statIconWrap, { backgroundColor: '#16a34a18' }]}>
                  <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={[styles.statValue, { color: '#16a34a' }]}>
                    {counts.aprobadas}
                  </ThemedText>
                  <ThemedText style={[styles.statLabel, { color: textMuted }]}>
                    Aprobadas
                  </ThemedText>
                </View>
              </View>
            </View>
          ) : null}

          {/* Toolbar */}
          <View
            style={[
              styles.searchRow,
              { borderColor: borderSoft, backgroundColor: cardBackground },
            ]}
          >
            <Ionicons name="search" size={18} color={textMuted as string} />
            <TextInput
              style={[styles.searchInput, { color: textColor as string }]}
              placeholder="Buscar por número, pedido o cliente…"
              placeholderTextColor={textMuted as string}
              value={buscarTexto}
              onChangeText={setBuscarTexto}
              autoCapitalize="none"
            />
            {buscarTexto.length > 0 ? (
              <TouchableOpacity onPress={() => setBuscarTexto('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={textMuted as string} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Filtros segmentados */}
          {cotizaciones.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipsRow}
            >
              {(
                [
                  { key: 'TODOS' as const, label: 'Todas', count: counts.total },
                  { key: 'POR_REVISAR' as const, label: 'Por revisar', count: counts.porRevisar },
                  { key: 'APROBADAS' as const, label: 'Aprobadas', count: counts.aprobadas },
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

          {/* Lista o empty */}
          {listaFiltrada.length === 0 ? (
            <View
              style={[
                styles.empty,
                { borderColor: borderSoft, backgroundColor: cardBackground },
              ]}
            >
              <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '15' }]}>
                <Ionicons
                  name={
                    cotizaciones.length === 0
                      ? 'checkmark-done-outline'
                      : 'search-outline'
                  }
                  size={36}
                  color={primaryColor}
                />
              </View>
              <ThemedText style={styles.emptyTitle}>
                {cotizaciones.length === 0
                  ? 'Sin cotizaciones'
                  : buscarTexto
                    ? 'Sin resultados'
                    : 'Sin coincidencias para este filtro'}
              </ThemedText>
              <ThemedText style={[styles.emptySubtitle, { color: textMuted }]}>
                {cotizaciones.length === 0
                  ? 'Las cotizaciones que los vendedores envíen para revisión y las que apruebes aparecerán aquí.'
                  : 'Prueba otro término o filtro para encontrar lo que buscas.'}
              </ThemedText>
            </View>
          ) : (
            <View style={styles.cardsList}>
              {listaFiltrada.map((cot) => {
                const v = getEstadoVisual(cot.estado);
                const isPorRevisar = cot.estado === 'ENVIADA_AL_MANAGER';
                return (
                  <TouchableOpacity
                    key={cot.id}
                    style={[
                      styles.card,
                      {
                        backgroundColor: cardBackground,
                        borderColor: borderSoft,
                        borderLeftColor: v.color,
                      },
                    ]}
                    onPress={() => irARevisarCotizacion(cot)}
                    activeOpacity={0.85}
                  >
                    <View style={styles.cardTopRow}>
                      <View style={[styles.cardIcon, { backgroundColor: v.bgColor }]}>
                        <Ionicons name={v.icon} size={20} color={v.color} />
                      </View>
                      <View style={styles.cardInfo}>
                        <ThemedText style={[styles.cardNumero, { color: primaryColor }]} numberOfLines={1}>
                          {cot.numero_cotizacion}
                        </ThemedText>
                        <ThemedText style={[styles.cardSub, { color: textMuted }]} numberOfLines={1}>
                          Pedido {cot.pedido_numero}
                          {cot.fecha ? ` · ${formatFechaCorta(cot.fecha)}` : ''}
                        </ThemedText>
                      </View>
                      <View style={[styles.estadoPill, { backgroundColor: v.bgColor }]}>
                        <ThemedText style={[styles.estadoPillText, { color: v.color }]}>
                          {v.label}
                        </ThemedText>
                      </View>
                    </View>

                    <View style={styles.cardClienteRow}>
                      <Ionicons name="business-outline" size={14} color={textMuted as string} />
                      <ThemedText
                        style={[styles.cardCliente, { color: textColor as string }]}
                        numberOfLines={1}
                      >
                        {cot.cliente_nombre || 'Cliente sin nombre'}
                      </ThemedText>
                    </View>

                    <View style={[styles.cardFooter, { borderTopColor: borderSoft }]}>
                      <View>
                        <ThemedText style={[styles.cardFooterLabel, { color: textMuted }]}>
                          Total
                        </ThemedText>
                        <ThemedText style={[styles.cardTotal, { color: primaryColor }]}>
                          S/ {Number(cot.total ?? 0).toFixed(2)}
                        </ThemedText>
                      </View>
                      <View
                        style={[
                          styles.cardAction,
                          {
                            backgroundColor: isPorRevisar ? primaryColor : surfaceSubtle,
                            borderColor: isPorRevisar ? primaryColor : borderSoft,
                          },
                        ]}
                      >
                        <Ionicons
                          name={isPorRevisar ? 'create-outline' : 'eye-outline'}
                          size={16}
                          color={isPorRevisar ? '#fff' : primaryColor}
                        />
                        <ThemedText
                          style={[
                            styles.cardActionText,
                            { color: isPorRevisar ? '#fff' : primaryColor },
                          ]}
                        >
                          {isPorRevisar ? 'Revisar' : 'Ver'}
                        </ThemedText>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : null}
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  errorBox: {
    marginHorizontal: 20,
    marginTop: 12,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorText: { flex: 1, fontSize: 13 },
  retryBtn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8 },
  retryBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },

  loadingWrap: { paddingVertical: 48, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 12, fontSize: 14, opacity: 0.8 },

  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40, gap: 14 },

  /* Stats */
  statsRow: { flexDirection: 'row', gap: 8 },
  statTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  statIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { fontSize: 18, fontWeight: '800' },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 2,
  },

  /* Search */
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 4 },

  /* Filtros */
  filterChipsRow: { gap: 8, paddingVertical: 2 },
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

  /* Empty */
  empty: {
    alignItems: 'center',
    paddingVertical: 44,
    paddingHorizontal: 24,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
  },
  emptyIcon: {
    width: 70,
    height: 70,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { fontSize: 13, textAlign: 'center', lineHeight: 18 },

  /* Cards */
  cardsList: { gap: 10 },
  card: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    gap: 10,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: { flex: 1, minWidth: 0 },
  cardNumero: { fontSize: 15, fontWeight: '800' },
  cardSub: { fontSize: 12, marginTop: 2 },
  estadoPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  estadoPillText: { fontSize: 11, fontWeight: '800' },
  cardClienteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardCliente: { fontSize: 13, fontWeight: '600', flex: 1 },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
  },
  cardFooterLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  cardTotal: { fontSize: 18, fontWeight: '800', marginTop: 2 },
  cardAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  cardActionText: { fontSize: 13, fontWeight: '700' },
});
