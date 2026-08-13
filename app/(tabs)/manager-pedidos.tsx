import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { ManagerPedidos } from '@/components/ventas/ManagerPedidos';

type Stats = {
  total: number;
  enCotizacion: number;
  porFacturar: number;
  cerrados: number;
  cancelados: number;
};

export default function ManagerPedidosScreen() {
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
      <TuSaludTabScreenHeader
        title="Pedidos"
        subtitle="Todos los pedidos de la empresa. En cancelados puedes eliminarlos de la BD."
        icon="cube-outline"
        eyebrow="MANAGER · PEDIDOS"
        bannerColor="#ea580c"
        stats={[
          { label: 'Activos', value: stats.total, icon: 'apps-outline' },
          { label: 'En cotización', value: stats.enCotizacion, icon: 'document-text-outline' },
          { label: 'Por facturar', value: stats.porFacturar, icon: 'receipt-outline' },
          { label: 'Cerrados', value: stats.cerrados, icon: 'checkmark-done-outline' },
        ]}
      />
      <View style={styles.content}>
        <ManagerPedidos onStatsChange={handleStats} />
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 20 },
});
