import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';

export default function ClienteCotizacionesScreen() {
  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <TuSaludTabScreenHeader title="Cotizaciones" subtitle="Gestiona las cotizaciones de tus pedidos" />
      <View style={styles.content}>
        <CotizacionesView rol="cliente" />
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 20 },
});
