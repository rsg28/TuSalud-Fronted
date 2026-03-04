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
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { Cotizacion } from '@/constants/ventasData';
import { useBandejaManager } from '@/hooks/useBandejaManager';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';

function getBadgeLabel(estado: Cotizacion['estado']): { label: string; color: string; bgColor: string } {
  if (estado === 'ENVIADA_AL_MANAGER') {
    return { label: 'Por revisar', color: '#6366f1', bgColor: '#6366f118' };
  }
  if (estado === 'APROBADA_POR_MANAGER') {
    return { label: 'Aprobada', color: '#16a34a', bgColor: '#16a34a18' };
  }
  return { label: '—', color: '#6b7280', bgColor: '#6b728018' };
}

export default function BandejaEntradaScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const { cotizaciones, loading, error, listar } = useBandejaManager();

  const [buscarTexto, setBuscarTexto] = useState('');
  const [refreshing, setRefreshing] = useState(false);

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

  const listaFiltrada = useMemo(() => {
    const q = buscarTexto.trim().toLowerCase();
    if (!q) return cotizaciones;
    return cotizaciones.filter(
      (c) =>
        (c.numero_cotizacion || '').toLowerCase().includes(q) ||
        (c.pedido_numero || '').toLowerCase().includes(q) ||
        (c.cliente_nombre || '').toLowerCase().includes(q)
    );
  }, [cotizaciones, buscarTexto]);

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
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '15' }]}>
        <ThemedText type="title" style={[styles.title, { color: '#000' }]}>
          Bandeja de entrada
        </ThemedText>
        <ThemedText style={styles.subtitle}>
          Cotizaciones que requieren tu revisión de precios y exámenes
        </ThemedText>
      </View>

      {error && (
        <View style={[styles.errorBox, { borderColor: primaryColor + '40' }]}>
          <ThemedText style={styles.errorText}>{error}</ThemedText>
          <TouchableOpacity style={[styles.retryBtn, { backgroundColor: primaryColor }]} onPress={cargarDatos}>
            <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      )}

      {!error && loading && cotizaciones.length === 0 && (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando bandeja...</ThemedText>
        </View>
      )}

      {showContent && (
        <>
          <View style={styles.toolbar}>
            <TextInput
              style={[styles.searchInput, { borderColor: primaryColor + '50' }]}
              placeholder="Buscar por número, pedido, cliente..."
              placeholderTextColor="#999"
              value={buscarTexto}
              onChangeText={setBuscarTexto}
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
            {listaFiltrada.length === 0 ? (
              <View style={[styles.empty, { borderColor: primaryColor + '25' }]}>
                <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '12' }]}>
                  <Ionicons name="checkmark-done-outline" size={48} color={primaryColor} />
                </View>
                <ThemedText style={styles.emptyTitle}>Sin cotizaciones</ThemedText>
                <ThemedText style={styles.emptySubtitle}>
                  Las cotizaciones que los vendedores envíen para revisión, y las que apruebes, aparecerán aquí
                </ThemedText>
              </View>
            ) : (
              listaFiltrada.map((cot) => {
                const badge = getBadgeLabel(cot.estado);
                return (
                  <View key={cot.id} style={[styles.card, { borderLeftColor: badge.color }]}>
                    <View style={styles.cardMain}>
                      <View style={styles.cardLeft}>
                        <ThemedText style={[styles.cardNumero, { color: primaryColor }]}>
                          {cot.numero_cotizacion}
                        </ThemedText>
                        <ThemedText style={styles.cardPedido}>Pedido {cot.pedido_numero}</ThemedText>
                        <ThemedText style={styles.cardCliente}>{cot.cliente_nombre}</ThemedText>
                      </View>
                      <View style={[styles.badgeCard, { backgroundColor: badge.bgColor }]}>
                        <ThemedText style={[styles.badgeCardText, { color: badge.color }]}>
                          {badge.label}
                        </ThemedText>
                      </View>
                    </View>
                    <View style={styles.cardFooter}>
                      <ThemedText style={[styles.cardTotal, { color: primaryColor }]}>
                        S/ {cot.total.toFixed(2)}
                      </ThemedText>
                      <TouchableOpacity
                        style={[styles.cardBtnIcon, { backgroundColor: primaryColor + '18' }]}
                        onPress={() => irARevisarCotizacion(cot)}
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
        </>
      )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  header: {
    paddingHorizontal: 20,
    paddingTop: getSafeContentPaddingTop(),
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  title: { marginBottom: 6 },
  subtitle: { fontSize: 14, opacity: 0.75 },
  errorBox: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    margin: 20,
  },
  errorText: { fontSize: 14, marginBottom: 12 },
  retryBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, alignSelf: 'flex-start' },
  retryBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  loadingWrap: { paddingVertical: 48, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 12, fontSize: 14, opacity: 0.8 },
  toolbar: { marginHorizontal: 20, marginTop: 16, marginBottom: 12 },
  searchInput: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    fontSize: 14,
    color: '#111',
  },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingVertical: 8, paddingBottom: 40 },
  empty: {
    alignItems: 'center',
    paddingVertical: 56,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
  },
  emptyIcon: {
    width: 88,
    height: 88,
    borderRadius: 44,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  emptySubtitle: { fontSize: 14, opacity: 0.7, textAlign: 'center', lineHeight: 20 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#f0f0f0',
  },
  cardMain: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  cardLeft: { flex: 1 },
  cardNumero: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  cardPedido: { fontSize: 13, opacity: 0.7 },
  cardCliente: { fontSize: 12, opacity: 0.6, marginTop: 2 },
  badgeCard: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  badgeCardText: { fontSize: 12, fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTotal: { fontSize: 17, fontWeight: '700' },
  cardBtnIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
