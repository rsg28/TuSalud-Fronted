import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { Notification } from '@/components/notification';
import { useRouter } from 'expo-router';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';

type CotStats = { total: number; pendientes: number; aprobadas: number; rechazadas: number; borrador: number };

export default function VentasCotizacionesScreen() {
  const router = useRouter();
  const [stats, setStats] = useState<CotStats>({ total: 0, pendientes: 0, aprobadas: 0, rechazadas: 0, borrador: 0 });
  const handleStats = useCallback((s: CotStats) => setStats(s), []);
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
      <TuSaludTabScreenHeader
        title="Cotizaciones"
        subtitle="Recibe, crea, aprueba o rechaza cotizaciones de pedidos."
        icon="document-text-outline"
        eyebrow="VENTAS · COTIZACIONES"
        bannerColor="#7c3aed"
        stats={[
          { label: 'Totales', value: stats.total, icon: 'apps-outline' },
          { label: 'Por revisar', value: stats.pendientes, icon: 'time-outline' },
          { label: 'Aprobadas', value: stats.aprobadas, icon: 'checkmark-circle-outline' },
          { label: 'Rechazadas', value: stats.rechazadas, icon: 'close-circle-outline' },
        ]}
      />
      <View style={styles.content}>
        <CotizacionesView rol="vendedor" onStatsChange={handleStats} />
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
  content: { flex: 1, paddingHorizontal: 20, paddingBottom: 8 },
});
