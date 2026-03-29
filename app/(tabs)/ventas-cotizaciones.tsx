import { useEffect } from 'react';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { Notification } from '@/components/notification';
import { useRouter } from 'expo-router';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';
export default function VentasCotizacionesScreen() {
  const router = useRouter();
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
    pedidoIdParaCotizar,
  } = useVentasContext();

  useEffect(() => {
    if (pedidoIdParaCotizar) {
      router.replace('/nueva-cotizacion');
    }
  }, [pedidoIdParaCotizar, router]);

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
      <TuSaludTabScreenHeader title="Cotizaciones" subtitle="Recibe, crea y gestiona cotizaciones" />
      <View style={styles.content}>
        <CotizacionesView rol="vendedor" />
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
