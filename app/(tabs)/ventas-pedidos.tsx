import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { VentasPedidos } from '@/components/ventas/VentasPedidos';
import { Notification } from '@/components/notification';
import { useRouter } from 'expo-router';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';

export default function VentasPedidosScreen() {
  const router = useRouter();
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
  } = useVentasContext();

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
      <TuSaludTabScreenHeader title="Pedidos" subtitle="Pedidos de clientes" />
      <View style={styles.content}>
        <VentasPedidos
          onNavigateToCotizaciones={() => router.push('/(tabs)/ventas-cotizaciones')}
          onNavigateToFacturas={() => router.push('/(tabs)/ventas-facturas')}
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
