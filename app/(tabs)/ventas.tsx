import { useState, useEffect } from 'react';
import { StyleSheet, View, TouchableOpacity, ScrollView } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { VentasPedidos } from '@/components/ventas/VentasPedidos';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { VentasFacturas } from '@/components/ventas/VentasFacturas';
import { Notification } from '@/components/notification';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';

type TabVentas = 'pedidos' | 'cotizaciones' | 'facturas';

export default function VentasScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const [activeTab, setActiveTab] = useState<TabVentas>('pedidos');
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
    setPedidoIdParaFacturar,
  } = useVentasContext();

  // Cambiar a tab correcta cuando hay pedidoId para cotizar/facturar
  useEffect(() => {
    if (notificacionCotizacionAprobada) {
      setActiveTab('pedidos');
    }
  }, [notificacionCotizacionAprobada]);

  const tabs: { key: TabVentas; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'pedidos', label: 'Pedidos', icon: 'cube-outline' },
    { key: 'cotizaciones', label: 'Cotizaciones', icon: 'document-text-outline' },
    { key: 'facturas', label: 'Facturas', icon: 'receipt-outline' },
  ];

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      {notificacionCotizacionAprobada && (
        <TouchableOpacity
          style={styles.notificationWrapper}
          onPress={() => {
            setActiveTab('facturas');
            cerrarNotificacionAprobacion();
          }}
          activeOpacity={1}
        >
          <Notification
            type="success"
            message="Cotización aprobada"
            subText={`Pedido ${notificacionCotizacionAprobada.pedidoNumero} - Toca para ir a Facturas`}
            visible
            autoHide
            duration={5000}
            onClose={cerrarNotificacionAprobacion}
          />
        </TouchableOpacity>
      )}
      <View style={styles.header}>
        <ThemedText type="title" style={styles.title}>Ventas</ThemedText>
        <ThemedText style={styles.subtitle}>Gestiona pedidos, cotizaciones y facturas</ThemedText>
      </View>

      <View style={[styles.tabsRow, { borderColor: primaryColor + '30' }]}>
        {tabs.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[
              styles.tab,
              activeTab === tab.key && { backgroundColor: primaryColor, borderColor: primaryColor },
            ]}
            onPress={() => setActiveTab(tab.key)}
            activeOpacity={0.8}
          >
            <Ionicons
              name={tab.icon}
              size={20}
              color={activeTab === tab.key ? '#fff' : primaryColor}
            />
            <ThemedText
              style={[
                styles.tabText,
                activeTab === tab.key && styles.tabTextActive,
                activeTab === tab.key && { color: '#fff' },
                activeTab !== tab.key && { color: primaryColor },
              ]}
            >
              {tab.label}
            </ThemedText>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.content}>
        {activeTab === 'pedidos' && <VentasPedidos onNavigateToCotizaciones={() => setActiveTab('cotizaciones')} onNavigateToFacturas={() => setActiveTab('facturas')} />}
        {activeTab === 'cotizaciones' && <CotizacionesView rol="vendedor" />}
        {activeTab === 'facturas' && <VentasFacturas />}
      </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  notificationWrapper: {
    position: 'absolute',
    top: getSafeContentPaddingTop(),
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  header: { paddingHorizontal: 20, paddingTop: getSafeContentPaddingTop(), paddingBottom: 16 },
  title: { marginBottom: 4 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  tabsRow: {
    flexDirection: 'row',
    marginHorizontal: 20,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    backgroundColor: '#f8f8f8',
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabText: { fontSize: 13, fontWeight: '600' },
  tabTextActive: { color: '#fff' },
  content: { flex: 1, paddingHorizontal: 20, paddingTop: 0 },
});
