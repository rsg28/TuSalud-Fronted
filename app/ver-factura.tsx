import { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useFacturas } from '@/hooks/useFacturas';

const TAB_FACTURAS = '/(tabs)/ventas-facturas';

export default function VerFacturaScreen() {
  const params = useLocalSearchParams<{ facturaId: string }>();
  const facturaId = params.facturaId ? parseInt(params.facturaId, 10) : null;
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const { obtenerFacturaDetalle, eliminarFactura, enviarFacturaAlCliente } = useFacturas();

  const [detalle, setDetalle] = useState<Awaited<ReturnType<typeof obtenerFacturaDetalle>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!facturaId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    obtenerFacturaDetalle(facturaId)
      .then((data) => {
        if (!cancelled) setDetalle(data);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Error al cargar factura');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [facturaId, obtenerFacturaDetalle]);

  const irATabFacturas = useCallback(() => {
    router.replace(TAB_FACTURAS);
  }, []);

  const handleCancelar = useCallback(async () => {
    if (!facturaId) return;
    setCancelando(true);
    try {
      await eliminarFactura(facturaId);
      irATabFacturas();
    } catch {
      setCancelando(false);
    }
  }, [facturaId, eliminarFactura, irATabFacturas]);

  const handleEnviarAlCliente = useCallback(async () => {
    if (!facturaId) return;
    setEnviando(true);
    try {
      await enviarFacturaAlCliente(facturaId);
      irATabFacturas();
    } catch {
      setEnviando(false);
    }
  }, [facturaId, enviarFacturaAlCliente, irATabFacturas]);

  if (!facturaId) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText style={styles.error}>Factura no especificada</ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (loading && !detalle) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando factura...</ThemedText>
          </View>
        </View>
      </ThemedView>
    );
  }

  if (error || !detalle) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText style={styles.error}>{error || 'Factura no encontrada'}</ThemedText>
        </View>
      </ThemedView>
    );
  }

  const { factura, cotizaciones = [], detalles = [] } = detalle;
  const total = Number(factura.total ?? 0);
  const subtotal = Number(factura.subtotal ?? 0);
  const igv = Number(factura.igv ?? 0);

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="subtitle" style={[styles.title, { color: '#000' }]}>
          Ver factura
        </ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.card, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.label, { color: primaryColor }]}>Número</ThemedText>
          <ThemedText style={styles.value}>{factura.numero_factura}</ThemedText>
          <ThemedText style={[styles.label, { color: primaryColor }]}>Pedido</ThemedText>
          <ThemedText style={styles.value}>{factura.numero_pedido ?? `PED-${factura.pedido_id}`}</ThemedText>
          <ThemedText style={[styles.label, { color: primaryColor }]}>Cliente</ThemedText>
          <ThemedText style={styles.value}>{(factura as any).empresa_nombre ?? '—'}</ThemedText>
          <ThemedText style={[styles.label, { color: primaryColor }]}>Fecha de emisión</ThemedText>
          <ThemedText style={styles.value}>
            {typeof factura.fecha_emision === 'string'
              ? factura.fecha_emision.split('T')[0]
              : String(factura.fecha_emision ?? '—')}
          </ThemedText>
        </View>

        {cotizaciones.length > 0 && (
          <>
            <ThemedText style={styles.sectionTitle}>Cotizaciones incluidas</ThemedText>
            <View style={[styles.card, { borderColor: primaryColor + '20' }]}>
              {cotizaciones.map((c: any, idx: number) => (
                <View key={idx} style={styles.row}>
                  <ThemedText style={styles.value}>{c.numero_cotizacion ?? '—'}</ThemedText>
                  <ThemedText style={[styles.value, { color: primaryColor }]}>
                    S/ {Number(c.monto ?? 0).toFixed(2)}
                  </ThemedText>
                </View>
              ))}
            </View>
          </>
        )}

        <ThemedText style={styles.sectionTitle}>Detalle</ThemedText>
        <View style={[styles.tabla, { borderColor: primaryColor + '20' }]}>
          <View style={[styles.tablaHeader, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '30' }]}>
            <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Descripción</ThemedText>
            <ThemedText style={[styles.tablaHeaderText, styles.tablaRight, { color: primaryColor }]}>Cant.</ThemedText>
            <ThemedText style={[styles.tablaHeaderText, styles.tablaRight, { color: primaryColor }]}>Subtotal</ThemedText>
          </View>
          {detalles.map((d: any, idx: number) => (
            <View key={idx} style={[styles.tablaRow, { borderBottomColor: primaryColor + '12' }]}>
              <ThemedText style={styles.tablaDesc} numberOfLines={2}>{d.descripcion ?? d.examen_nombre ?? '—'}</ThemedText>
              <ThemedText style={[styles.tablaNum, styles.tablaRight]}>{d.cantidad ?? 0}</ThemedText>
              <ThemedText style={[styles.tablaNum, styles.tablaRight, { color: primaryColor }]}>
                S/ {Number(d.subtotal ?? 0).toFixed(2)}
              </ThemedText>
            </View>
          ))}
        </View>

        <View style={[styles.totales, { borderTopColor: primaryColor + '30' }]}>
          <View style={styles.totalRow}>
            <ThemedText style={styles.totalLabel}>Subtotal</ThemedText>
            <ThemedText style={styles.totalValue}>S/ {subtotal.toFixed(2)}</ThemedText>
          </View>
          <View style={styles.totalRow}>
            <ThemedText style={styles.totalLabel}>IGV</ThemedText>
            <ThemedText style={styles.totalValue}>S/ {igv.toFixed(2)}</ThemedText>
          </View>
          <View style={[styles.totalRow, styles.totalRowFinal]}>
            <ThemedText style={styles.totalLabel}>Total</ThemedText>
            <ThemedText style={[styles.totalValue, { color: primaryColor, fontSize: 20 }]}>S/ {total.toFixed(2)}</ThemedText>
          </View>
        </View>

        <View style={styles.spacer} />
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: primaryColor + '15' }]}>
        <TouchableOpacity
          style={[styles.btnFooter, styles.btnCancelar]}
          onPress={handleCancelar}
          disabled={cancelando || enviando}
        >
          {cancelando ? (
            <ActivityIndicator size="small" color="#dc2626" />
          ) : (
            <>
              <Ionicons name="close-circle-outline" size={22} color="#dc2626" />
              <ThemedText style={[styles.btnFooterText, { color: '#dc2626' }]}>Cancelar</ThemedText>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btnFooter, styles.btnEnviar, { backgroundColor: primaryColor }]}
          onPress={handleEnviarAlCliente}
          disabled={cancelando || enviando}
        >
          {enviando ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="send" size={22} color="#fff" />
              <ThemedText style={[styles.btnFooterText, styles.btnEnviarText]}>Enviar al cliente</ThemedText>
            </>
          )}
        </TouchableOpacity>
      </View>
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
  title: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 24 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  error: { fontSize: 16, padding: 20 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    marginBottom: 20,
  },
  label: { fontSize: 12, fontWeight: '600', opacity: 0.8, marginBottom: 4 },
  value: { fontSize: 15, fontWeight: '600', marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  tabla: { borderRadius: 14, borderWidth: 1, overflow: 'hidden', marginBottom: 20 },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1.5,
  },
  tablaHeaderText: { fontSize: 12, fontWeight: '700' },
  tablaRight: { textAlign: 'right', width: 70 },
  tablaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  tablaDesc: { flex: 1, fontSize: 13, marginRight: 8 },
  tablaNum: { fontSize: 13, fontWeight: '600', width: 70 },
  totales: { paddingTop: 16, marginTop: 8, borderTopWidth: 1 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  totalRowFinal: { marginTop: 8, marginBottom: 0 },
  totalLabel: { fontSize: 14, fontWeight: '600', opacity: 0.9 },
  totalValue: { fontSize: 16, fontWeight: '700' },
  spacer: { height: 20 },
  footer: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopWidth: 1,
  },
  btnFooter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  btnCancelar: { borderWidth: 1.5, borderColor: '#dc2626' },
  btnEnviar: {},
  btnFooterText: { fontWeight: '600', fontSize: 14 },
  btnEnviarText: { color: '#fff' },
});
