import { useCallback, useState } from 'react';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { VentasPedidos } from '@/components/ventas/VentasPedidos';
import { Notification } from '@/components/notification';
import { useRouter } from 'expo-router';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';

type Stats = {
  total: number;
  enCotizacion: number;
  porFacturar: number;
  cerrados: number;
  cancelados: number;
};

export default function VentasPedidosScreen() {
  const router = useRouter();
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
  } = useVentasContext();
  const [stats, setStats] = useState<Stats>({
    total: 0,
    enCotizacion: 0,
    porFacturar: 0,
    cerrados: 0,
    cancelados: 0,
  });
  const handleStats = useCallback((s: Stats) => setStats(s), []);

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      {notificacionCotizacionAprobada && (
        <TouchableOpacity
          style={[styles.notificationWrapper, { top: getSafeContentPaddingTop() }]}
          onPress={() => {
            router.push('/(tabs)/ventas-facturas');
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
        title="Pedidos"
        subtitle="Gestiona los pedidos de tus clientes en cada etapa del proceso."
        icon="cube-outline"
        eyebrow="VENTAS · PEDIDOS"
        bannerColor="#2563eb"
        stats={[
          { label: 'Totales', value: stats.total, icon: 'apps-outline' },
          { label: 'En cotización', value: stats.enCotizacion, icon: 'document-text-outline' },
          { label: 'Por facturar', value: stats.porFacturar, icon: 'receipt-outline' },
          { label: 'Cerrados', value: stats.cerrados, icon: 'checkmark-done-outline' },
        ]}
      />
      <View style={styles.content}>
        <VentasPedidos
          onNavigateToCotizaciones={() => router.push('/(tabs)/ventas-cotizaciones')}
          onNavigateToFacturas={() => router.push('/(tabs)/ventas-facturas')}
          onStatsChange={handleStats}
        />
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
  content: { flex: 1, paddingHorizontal: 20 },
});
