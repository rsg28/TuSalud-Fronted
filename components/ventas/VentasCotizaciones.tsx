import { useEffect, useState } from 'react';
import { StyleSheet, View, TouchableOpacity, ScrollView } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useRouter } from 'expo-router';

type FiltroEstado = 'TODAS' | 'ENVIADA' | 'APROBADA' | 'RECHAZADA';

const FILTROS: { key: FiltroEstado; label: string }[] = [
  { key: 'TODAS', label: 'Todas' },
  { key: 'ENVIADA', label: 'Enviada' },
  { key: 'APROBADA', label: 'Aprobada' },
  { key: 'RECHAZADA', label: 'Rechazada' },
];

export function VentasCotizaciones() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { cotizaciones, pedidoIdParaCotizar } = useVentasContext();
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('TODAS');

  const cotizacionesFiltradas =
    filtroEstado === 'TODAS'
      ? cotizaciones
      : cotizaciones.filter((c) => c.estado === filtroEstado);

  useEffect(() => {
    if (pedidoIdParaCotizar) {
      router.replace('/nueva-cotizacion');
    }
  }, [pedidoIdParaCotizar]);

  return (
    <View style={styles.container}>
      <View style={styles.topSection}>
        <TouchableOpacity
          style={[styles.btnNueva, { backgroundColor: primaryColor }]}
          onPress={() => router.push('/nueva-cotizacion')}
        >
          <Ionicons name="add" size={22} color="#fff" />
          <ThemedText style={styles.btnNuevaText}>Nueva cotización</ThemedText>
        </TouchableOpacity>
        <View style={styles.filtroRow}>
        {FILTROS.map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[
              styles.filtroChip,
              { borderColor: primaryColor },
              filtroEstado === f.key && { backgroundColor: primaryColor },
            ]}
            onPress={() => setFiltroEstado(f.key)}
          >
            <ThemedText
              style={[
                styles.filtroChipText,
                { color: filtroEstado === f.key ? '#fff' : primaryColor },
              ]}
            >
              {f.label}
            </ThemedText>
          </TouchableOpacity>
        ))}
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {cotizacionesFiltradas.map((c) => (
          <View key={c.id} style={[styles.card, { borderColor: primaryColor + '30' }]}>
            <View style={styles.cardHeader}>
              <ThemedText style={[styles.numero, { color: primaryColor }]}>{c.numero_cotizacion}</ThemedText>
              <View
                style={[
                  styles.badge,
                  c.estado === 'RECHAZADA' && { backgroundColor: '#cc000020' },
                  c.estado === 'APROBADA' && { backgroundColor: '#269b2420' },
                  c.estado !== 'RECHAZADA' && c.estado !== 'APROBADA' && { backgroundColor: primaryColor + '20' },
                ]}
              >
                <ThemedText
                  style={[
                    styles.badgeText,
                    c.estado === 'RECHAZADA' && { color: '#cc0000' },
                    c.estado === 'APROBADA' && { color: '#269b24' },
                    c.estado !== 'RECHAZADA' && c.estado !== 'APROBADA' && { color: primaryColor },
                  ]}
                >
                  {c.estado}
                </ThemedText>
              </View>
            </View>
            <ThemedText style={styles.cliente}>{c.cliente_nombre}</ThemedText>
            <TouchableOpacity
              onPress={() => {
                router.push({ pathname: '/detalle-pedido', params: { id: String(c.pedido_id) } });
              }}
              activeOpacity={0.8}
            >
              <ThemedText style={[styles.pedido, { color: primaryColor }]}>Pedido: {c.pedido_numero}</ThemedText>
            </TouchableOpacity>
            <ThemedText style={styles.total}>Total: S/ {c.total.toFixed(2)}</ThemedText>
            {c.estado === 'RECHAZADA' && c.mensaje_rechazo && (
              <View style={styles.rechazoBox}>
                <ThemedText style={styles.rechazoLabel}>Motivo: {c.mensaje_rechazo}</ThemedText>
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topSection: { marginBottom: 4 },
  btnNueva: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
  },
  btnNuevaText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  filtroRow: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    marginVertical: 4,
    gap: 6,
  },
  filtroChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtroChipText: { fontSize: 11, fontWeight: '600' },
  scroll: { flex: 1 },
  content: { paddingBottom: 24, paddingTop: 0, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  numero: { fontSize: 16, fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  cliente: { fontSize: 14, fontWeight: '600', marginBottom: 4 },
  pedido: { fontSize: 12, opacity: 0.7, marginBottom: 4 },
  total: { fontSize: 14, fontWeight: '600' },
  rechazoBox: { marginTop: 8, padding: 10, backgroundColor: '#fff5f5', borderRadius: 8 },
  rechazoLabel: { fontSize: 12, color: '#cc0000', fontStyle: 'italic' },
});
