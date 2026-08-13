import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { ThemedText } from '@/components/themed-text';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '@/hooks/use-theme-color';
import { getSafeContentPaddingTop } from '@/constants/layout';

export default function ClienteCotizacionesScreen() {
  const accentColor = useThemeColor({}, 'accent');
  const topPad = getSafeContentPaddingTop();

  const listHeader = (
    <View style={[styles.header, { backgroundColor: accentColor, paddingTop: topPad + 20 }]}>
      <View style={styles.eyebrow}>
        <Ionicons name="document-text-outline" size={13} color="#fff" />
        <ThemedText style={styles.eyebrowText}>COTIZACIONES</ThemedText>
      </View>
      <ThemedText style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
        Mis cotizaciones
      </ThemedText>
      <ThemedText style={styles.subtitle} numberOfLines={2}>
        Revisa y aprueba las ofertas de tu equipo
      </ThemedText>
    </View>
  );

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <CotizacionesView rol="cliente" listHeader={listHeader} />
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 24,
    paddingBottom: 32,
    marginBottom: 8,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  eyebrowText: {
    color: '#ffffffbb',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  title: {
    color: '#fff',
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 38,
    marginBottom: 6,
  },
  subtitle: {
    color: '#ffffffcc',
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
});
