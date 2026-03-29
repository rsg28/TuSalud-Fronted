import { useState } from 'react';
import { StyleSheet, View, Switch } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function ConfiguracionScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');

  const [idiomaEspañol] = useState(true);
  const [modoOscuro, setModoOscuro] = useState(false);

  const sectionSurface = {
    borderColor: primaryColor + '25',
    backgroundColor: cardBackground,
    borderLeftWidth: 4,
    borderLeftColor: primaryColor,
  };

  return (
    <TuSaludScreenShell title="Configuración" onBack={() => router.back()} maxContentWidth={960}>
      <View style={[styles.section, sectionSurface]}>
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>General</ThemedText>

        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <Ionicons name="language-outline" size={22} color={primaryColor} />
            <ThemedText style={styles.rowLabel}>Idioma</ThemedText>
          </View>
          <ThemedText style={styles.rowValue}>{idiomaEspañol ? 'Español' : 'Otro'}</ThemedText>
        </View>
        <ThemedText style={styles.hint}>Español es el idioma disponible por ahora.</ThemedText>

        <View style={[styles.row, styles.rowSwitch]}>
          <View style={styles.rowLeft}>
            <Ionicons name="moon-outline" size={22} color={primaryColor} />
            <ThemedText style={styles.rowLabel}>Modo oscuro</ThemedText>
          </View>
          <Switch
            value={modoOscuro}
            onValueChange={setModoOscuro}
            trackColor={{ false: '#e2e8f0', true: primaryColor + '80' }}
            thumbColor={modoOscuro ? primaryColor : '#f8fafc'}
          />
        </View>
        <ThemedText style={styles.hint}>Próximamente se aplicará el tema oscuro.</ThemedText>
      </View>

      <View style={[styles.section, sectionSurface]}>
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Privacidad y datos</ThemedText>
        <ThemedText style={styles.paragraph}>
          Los datos de tu cuenta se usan solo para gestionar pedidos y contacto dentro de TuSalud. No compartimos tu
          información con terceros.
        </ThemedText>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  rowSwitch: { marginBottom: 4 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  rowLabel: { fontSize: 16 },
  rowValue: { fontSize: 14, opacity: 0.8 },
  hint: { fontSize: 12, opacity: 0.7, marginBottom: 12 },
  paragraph: { fontSize: 14, opacity: 0.9, lineHeight: 22 },
});
