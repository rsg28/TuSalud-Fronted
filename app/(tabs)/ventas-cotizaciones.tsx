import { useEffect } from 'react';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { Notification } from '@/components/notification';
import { useRouter } from 'expo-router';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function VentasCotizacionesScreen() {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
    pedidoIdParaCotizar,
  } = useVentasContext();

  useEffect(() => {
    if (pedidoIdParaCotizar) {
      router.replace('/nueva-cotizacion');
    }
  }, [pedidoIdParaCotizar]);

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      {notificacionCotizacionAprobada && (
        <TouchableOpacity
          style={styles.notificationWrapper}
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
      <View style={[styles.header, styles.headerBorder]}>
        <ThemedText type="title" style={styles.title}>Cotizaciones</ThemedText>
        <ThemedText style={styles.subtitle}>Recibe, crea y gestiona cotizaciones</ThemedText>
      </View>
      <View style={styles.content}>
        <CotizacionesView rol="vendedor" />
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
  header: { paddingHorizontal: 20, paddingTop: getSafeContentPaddingTop(), paddingBottom: 20 },
  headerBorder: { borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.08)' },
  title: { marginBottom: 4 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  content: { flex: 1, paddingHorizontal: 20 },
});
