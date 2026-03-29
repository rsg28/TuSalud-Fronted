import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { ClienteRevision } from '@/components/cliente/ClienteRevision';

export default function ClienteRevisionScreen() {
  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <TuSaludTabScreenHeader title="Revisión" subtitle="Estado de exámenes por empleado" />
      <View style={styles.content}>
        <ClienteRevision />
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 20 },
});
