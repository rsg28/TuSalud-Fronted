import { useEffect, useState } from 'react';
import { StyleSheet, View, TouchableOpacity, ScrollView, Platform, TextInput } from 'react-native';
import { router } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function VerCotizacionPreviewScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const isDesktop = useIsDesktop();
  const { previewCotizacionItems, setPreviewCotizacionItems, setIncluirCotizacionDelArchivo } =
    useVentasContext();

  const [items, setItems] = useState(previewCotizacionItems ?? []);

  useEffect(() => {
    setItems(previewCotizacionItems ?? []);
  }, [previewCotizacionItems]);

  const total = items.reduce(
    (s, i) => s + (Number(i.precio_final) || 0) * (Number(i.cantidad) || 0),
    0
  );

  const sectionSurface = {
    borderColor: primaryColor + '25',
    backgroundColor: cardBackground,
    borderLeftWidth: 4,
    borderLeftColor: primaryColor,
  };

  return (
    <TuSaludScreenShell
      title="Revisar cotización"
      onBack={() => router.back()}
      headerSubtitle={
        <ThemedText style={styles.subtitle}>
          Vista previa de la cotización que se adjuntará al pedido.
        </ThemedText>
      }
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{ showsVerticalScrollIndicator: false }}
      footer={
        <View style={[styles.footer, { borderTopColor: primaryColor + '15', backgroundColor: cardBackground }]}>
          <TouchableOpacity
            style={[
              styles.btnVolver,
              { backgroundColor: items.length === 0 ? '#9ca3af' : primaryColor },
              items.length > 0 && styles.btnVolverElevated,
            ]}
            disabled={items.length === 0}
            onPress={() => {
              if (items.length === 0) return;
              setPreviewCotizacionItems(items);
              setIncluirCotizacionDelArchivo(true);
              router.back();
            }}
          >
            <Ionicons name="arrow-back" size={20} color="#fff" />
            <ThemedText style={styles.btnVolverText}>Adjuntar al pedido</ThemedText>
          </TouchableOpacity>
        </View>
      }
    >
      <View style={[styles.infoCard, sectionSurface, styles.cardElevated]}>
        <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Origen</ThemedText>
        <ThemedText style={styles.infoValue}>
          Esta cotización se generará a partir de los exámenes del pedido y se enviará al vendedor para revisión
          cuando crees el pedido.
        </ThemedText>
      </View>

      <ThemedText style={styles.sectionTitle}>Ítems</ThemedText>
      {items.length === 0 ? (
        <View style={[styles.tablaVacia, sectionSurface, styles.cardElevated]}>
          <ThemedText style={styles.tablaVaciaText}>No hay ítems. Volvé al pedido y asigne exámenes.</ThemedText>
        </View>
      ) : (
        <ScrollView
          horizontal={!isDesktop}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={!isDesktop ? { paddingBottom: 4 } : undefined}
        >
          <View
            style={[
              styles.tabla,
              { borderColor: primaryColor + '20', backgroundColor: cardBackground },
              !isDesktop && { minWidth: 340 },
              styles.cardElevated,
            ]}
          >
            <View
              style={[
                styles.tablaHeader,
                { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '30' },
              ]}
            >
              <View style={styles.tablaColNombre}>
                <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Examen / Cant.</ThemedText>
              </View>
              <View style={styles.tablaColPrecio}>
                <ThemedText style={[styles.tablaHeaderText, styles.tablaHeaderRight, { color: primaryColor }]}>
                  Precio unitario
                </ThemedText>
              </View>
            </View>
            {items.map((item, idx) => (
              <View key={`${item.examen_id}-${idx}`} style={[styles.tablaRow, { borderBottomColor: primaryColor + '12' }]}>
                <View style={styles.tablaColNombre}>
                  <ThemedText style={styles.tablaNombre} numberOfLines={2}>
                    {item.nombre}
                  </ThemedText>
                  <ThemedText style={styles.tablaCantidad}>Cant.: {Number(item.cantidad) || 0}</ThemedText>
                </View>
                <View style={styles.tablaColPrecio}>
                  <View style={styles.precioInputWrap}>
                    <ThemedText style={styles.precioPrefix}>S/</ThemedText>
                    <TextInput
                      style={[styles.precioInput, { borderColor: primaryColor + '40', backgroundColor: cardBackground }]}
                      keyboardType="decimal-pad"
                      value={(Number(item.precio_final) || 0).toFixed(2)}
                      onChangeText={(t) => {
                        const cleaned = t.replace(',', '.').replace(/[^\d.]/g, '');
                        const match = cleaned.match(/^\d*\.?\d{0,2}/);
                        const valid = match ? match[0] : '';
                        const num = parseFloat(valid || '0') || 0;
                        setItems((prev) => {
                          const next = [...prev];
                          next[idx] = { ...next[idx], precio_final: num };
                          setPreviewCotizacionItems(next);
                          return next;
                        });
                      }}
                    />
                  </View>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}

      {items.length > 0 && (
        <View style={[styles.totalRow, { borderTopColor: primaryColor + '30' }]}>
          <ThemedText style={styles.totalLabel}>Total</ThemedText>
          <ThemedText style={[styles.totalValue, { color: primaryColor }]}>S/ {total.toFixed(2)}</ThemedText>
        </View>
      )}

      <View style={styles.spacer} />
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, opacity: 0.75, marginTop: 0 },
  scrollContent: { paddingTop: 12, paddingBottom: 24 },
  infoCard: { borderRadius: 14, padding: 18, borderWidth: 1, marginBottom: 24 },
  cardElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  infoLabel: { fontSize: 12, fontWeight: '600', opacity: 0.7, marginBottom: 4 },
  infoValue: { fontSize: 14, opacity: 0.9, lineHeight: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  tablaVacia: { padding: 24, borderRadius: 14, borderWidth: 1, alignItems: 'center' },
  tablaVaciaText: { fontSize: 14, opacity: 0.7 },
  tabla: { borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1.5,
  },
  tablaHeaderText: { fontSize: 12, fontWeight: '700' },
  tablaHeaderRight: { textAlign: 'right' },
  tablaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  tablaColNombre: { flex: 1, minWidth: 0, paddingRight: 8 },
  tablaColPrecio: { width: 120, alignItems: 'flex-end' },
  tablaNombre: { fontSize: 13, fontWeight: '600' },
  tablaCantidad: { fontSize: 12, opacity: 0.75, marginTop: 2 },
  precioInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  precioPrefix: { fontSize: 13, fontWeight: '600', opacity: 0.7 },
  precioInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: Platform.OS === 'ios' ? 4 : 2,
    fontSize: 13,
    minWidth: 68,
    textAlign: 'right',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 20,
    marginTop: 20,
    borderTopWidth: 1,
  },
  totalLabel: { fontSize: 18, fontWeight: '700' },
  totalValue: { fontSize: 22, fontWeight: '700' },
  spacer: { height: 20 },
  footer: {
    padding: 16,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopWidth: 1,
  },
  btnVolver: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  btnVolverElevated: {
    shadowColor: '#0c4a6e',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 5,
  },
  btnVolverText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
