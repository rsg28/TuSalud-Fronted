import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function ClienteCotizacionesScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '15' }]}>
        <View style={styles.headerTop}>
          <ThemedText type="title" style={styles.title}>Cotizaciones</ThemedText>
        </View>
        <ThemedText style={styles.subtitle}>
          Gestiona las cotizaciones de tus pedidos
        </ThemedText>
      </View>
      <View style={styles.content}>
        <CotizacionesView rol="cliente" />
      </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  header: {
    paddingHorizontal: 20,
    paddingTop: getSafeContentPaddingTop(),
    paddingBottom: 20,
    borderBottomWidth: 1,
  },
  headerTop: { marginBottom: 4 },
  title: { marginBottom: 0 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  content: { flex: 1, paddingHorizontal: 20 },
});
