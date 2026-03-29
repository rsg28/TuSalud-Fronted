import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function AcercaDeScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');

  const version = Constants.expoConfig?.version ?? Constants.manifest?.version ?? '1.0.0';

  return (
    <TuSaludScreenShell title="Acerca de" onBack={() => router.back()} maxContentWidth={960}>
      <View style={styles.logoBlock}>
        <View style={[styles.logoCircle, { backgroundColor: primaryColor + '25' }]}>
          <Ionicons name="medkit" size={48} color={primaryColor} />
        </View>
        <ThemedText style={styles.appName}>TuSalud</ThemedText>
        <ThemedText style={styles.appTagline}>Gestión de exámenes ocupacionales</ThemedText>
        <ThemedText style={styles.version}>Versión {version}</ThemedText>
      </View>

      <View
        style={[
          styles.section,
          {
            borderColor: primaryColor + '25',
            backgroundColor: cardBackground,
            borderLeftWidth: 4,
            borderLeftColor: primaryColor,
          },
        ]}
      >
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Qué es TuSalud</ThemedText>
        <ThemedText style={styles.paragraph}>
          TuSalud es la aplicación que permite a las empresas gestionar pedidos de exámenes ocupacionales para sus
          colaboradores: cotizaciones, seguimiento de pedidos y resultados desde un solo lugar.
        </ThemedText>
      </View>

      <View
        style={[
          styles.section,
          {
            borderColor: primaryColor + '25',
            backgroundColor: cardBackground,
            borderLeftWidth: 4,
            borderLeftColor: primaryColor,
          },
        ]}
      >
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Legal</ThemedText>
        <ThemedText style={styles.paragraph}>
          Al usar la aplicación aceptas los términos de uso y la política de privacidad de TuSalud. Para más
          información, contacta a soporte.
        </ThemedText>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  logoBlock: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  appName: { fontSize: 24, fontWeight: '700', marginBottom: 4 },
  appTagline: { fontSize: 14, opacity: 0.8, marginBottom: 8 },
  version: { fontSize: 12, opacity: 0.6 },
  section: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 12, letterSpacing: 0.2 },
  paragraph: { fontSize: 14, opacity: 0.9, lineHeight: 22 },
});
