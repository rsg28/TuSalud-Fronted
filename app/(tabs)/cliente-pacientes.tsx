import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ClientePacientes } from '@/components/cliente/ClientePacientes';
import { useIsDesktop } from '@/hooks/use-is-web';
import { getSafeContentPaddingTop } from '@/constants/layout';

export default function ClientePacientesScreen() {
  const isDesktop = useIsDesktop();

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
        <View style={styles.header}>
          <ThemedText type="title" style={styles.title}>Realizar pedido</ThemedText>
          <ThemedText style={styles.subtitle}>Añade empleados y asigna exámenes</ThemedText>
        </View>
        <View style={styles.content}>
          <ClientePacientes />
        </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: {
    flex: 1,
  },
  innerDesktop: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  header: { paddingHorizontal: 20, paddingTop: getSafeContentPaddingTop(), paddingBottom: 16 },
  title: { marginBottom: 4 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  content: { flex: 1, paddingHorizontal: 20 },
});
