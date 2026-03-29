import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { ClientePacientes } from '@/components/cliente/ClientePacientes';

export default function ClientePacientesScreen() {
  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <TuSaludTabScreenHeader title="Realizar pedido" subtitle="Añade empleados y asigna exámenes" />
      <View style={styles.content}>
        <ClientePacientes />
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 20 },
});
