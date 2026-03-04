import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { VentasFacturas } from '@/components/ventas/VentasFacturas';
import { Notification } from '@/components/notification';
import { useVentasContext } from '@/contexts/VentasContext';
import { TouchableOpacity } from 'react-native';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function VentasFacturasScreen() {
  const isDesktop = useIsDesktop();
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
    notificacionFacturaCreada,
    cerrarNotificacionFacturaCreada,
  } = useVentasContext();

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      {notificacionCotizacionAprobada && (
        <TouchableOpacity
          style={styles.notificationWrapper}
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
      <View style={styles.header}>
        <ThemedText type="title" style={styles.title}>Facturas</ThemedText>
        <ThemedText style={styles.subtitle}>Crear y gestionar facturas</ThemedText>
      </View>
      <View style={styles.content}>
        <VentasFacturas />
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
    top: 60,
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  header: { paddingHorizontal: 20, paddingTop: getSafeContentPaddingTop(), paddingBottom: 16 },
  title: { marginBottom: 4 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  content: { flex: 1, paddingHorizontal: 20 },
});
