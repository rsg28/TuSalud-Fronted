import { useState, useEffect } from 'react';
import { StyleSheet, View, TouchableOpacity, ScrollView } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { VentasPedidos } from '@/components/ventas/VentasPedidos';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { VentasFacturas } from '@/components/ventas/VentasFacturas';
import { Notification } from '@/components/notification';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';
type TabVentas = 'pedidos' | 'cotizaciones' | 'facturas';

export default function VentasScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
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
    <TuSaludTabScaffold maxContentWidth={960}>
      {notificacionCotizacionAprobada && (
        <TouchableOpacity
          style={[styles.notificationWrapper, { top: getSafeContentPaddingTop() }]}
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
      <TuSaludTabScreenHeader
        title="Ventas"
        subtitle="Centraliza pedidos, cotizaciones y facturas de tus clientes."
        icon="briefcase-outline"
        eyebrow="PANEL DEL VENDEDOR"
        bannerColor="#1d4ed8"
      />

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
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  notificationWrapper: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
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
