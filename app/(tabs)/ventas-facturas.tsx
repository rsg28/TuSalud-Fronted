import { useCallback, useState } from 'react';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { VentasFacturas } from '@/components/ventas/VentasFacturas';
import { Notification } from '@/components/notification';
import { useVentasContext } from '@/contexts/VentasContext';
import { getSafeContentPaddingTop } from '@/constants/layout';

type Stats = { total: number; pendientes: number; pagadas: number; montoTotal: number };

export default function VentasFacturasScreen() {
  const {
    notificacionCotizacionAprobada,
    cerrarNotificacionAprobacion,
    notificacionFacturaCreada,
    cerrarNotificacionFacturaCreada,
  } = useVentasContext();
  const [stats, setStats] = useState<Stats>({ total: 0, pendientes: 0, pagadas: 0, montoTotal: 0 });
  const handleStats = useCallback((s: Stats) => setStats(s), []);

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
      <TuSaludTabScreenHeader
        title="Facturas"
        subtitle="Crea facturas, registra pagos y descarga comprobantes."
        icon="receipt-outline"
        eyebrow="VENTAS · FACTURAS"
        bannerColor="#0d9488"
        stats={[
          { label: 'Totales', value: stats.total, icon: 'apps-outline' },
          { label: 'Pendientes', value: stats.pendientes, icon: 'time-outline' },
          { label: 'Pagadas', value: stats.pagadas, icon: 'checkmark-circle-outline' },
          {
            label: 'Monto',
            value: `S/ ${stats.montoTotal.toFixed(2)}`,
            icon: 'cash-outline',
          },
        ]}
      />
      <View style={styles.content}>
        <VentasFacturas onStatsChange={handleStats} />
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
