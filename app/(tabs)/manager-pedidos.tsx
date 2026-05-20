import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { ManagerPedidos } from '@/components/ventas/ManagerPedidos';

export default function ManagerPedidosScreen() {
  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <TuSaludTabScreenHeader
        title="Pedidos"
        subtitle="Todos los pedidos de la empresa, con estado y trazabilidad."
        icon="cube-outline"
        eyebrow="PANEL DEL MANAGER"
        bannerColor="#ea580c"
      />
      <View style={styles.content}>
        <ManagerPedidos />
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 20 },
});
