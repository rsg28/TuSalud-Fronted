import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { VentasFacturas } from '@/components/ventas/VentasFacturas';
import { Notification } from '@/components/notification';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';

export default function VentasFacturasScreen() {
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
    notificacionFacturaCreada,
    cerrarNotificacionFacturaCreada,
  } = useVentasContext();

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      {notificacionCotizacionAprobada && (
        <TouchableOpacity
          style={[styles.notificationWrapper, { top: getSafeContentPaddingTop() }]}
          onPress={cerrarNotificacionAprobacion}
          activeOpacity={1}
        >
          <Notification
            type="success"
            message="Cotización aprobada"
            subText={`Pedido ${notificacionCotizacionAprobada.pedidoNumero}`}
            visible
            autoHide
            duration={5000}
            onClose={cerrarNotificacionAprobacion}
          />
        </TouchableOpacity>
      )}
      {notificacionFacturaCreada && (
        <TouchableOpacity
          style={styles.notificationWrapper}
          onPress={cerrarNotificacionFacturaCreada}
          activeOpacity={1}
        >
          <Notification
            type="success"
            message="Factura creada correctamente"
            visible
            autoHide
            duration={5000}
            onClose={cerrarNotificacionFacturaCreada}
          />
        </TouchableOpacity>
      )}
      <TuSaludTabScreenHeader title="Facturas" subtitle="Crear y gestionar facturas" />
      <View style={styles.content}>
        <VentasFacturas />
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
