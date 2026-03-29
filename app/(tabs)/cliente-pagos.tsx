import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { ClientePagos } from '@/components/cliente/ClientePagos';

export default function ClientePagosScreen() {
  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <TuSaludTabScreenHeader title="Pagos" subtitle="Facturas pendientes y pagadas" />
      <View style={styles.content}>
        <ClientePagos />
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 20 },
});
