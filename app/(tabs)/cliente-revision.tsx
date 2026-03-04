import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ClienteRevision } from '@/components/cliente/ClienteRevision';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function ClienteRevisionScreen() {
  const isDesktop = useIsDesktop();
  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={styles.header}>
        <ThemedText type="title" style={styles.title}>Revisión</ThemedText>
        <ThemedText style={styles.subtitle}>Estado de exámenes por empleado</ThemedText>
      </View>
      <View style={styles.content}>
        <ClienteRevision />
      </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  header: { paddingHorizontal: 20, paddingTop: getSafeContentPaddingTop(), paddingBottom: 16 },
  title: { marginBottom: 4 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  content: { flex: 1, paddingHorizontal: 20 },
});
