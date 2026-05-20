import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { ClientePacientes } from '@/components/cliente/ClientePacientes';
import { ThemedText } from '@/components/themed-text';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '@/hooks/use-theme-color';
import { getSafeContentPaddingTop } from '@/constants/layout';

export default function ClientePacientesScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const topPad = getSafeContentPaddingTop();

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <ClientePacientes
        screenHeader={
          <View style={[styles.header, { backgroundColor: primaryColor, paddingTop: topPad + 20 }]}>
            <View style={styles.eyebrow}>
              <Ionicons name="briefcase-outline" size={13} color="#fff" />
              <ThemedText style={styles.eyebrowText}>PEDIDOS</ThemedText>
            </View>
            <ThemedText style={styles.title}>Realizar pedido</ThemedText>
            <ThemedText style={styles.subtitle}>Añade empleados y asigna exámenes</ThemedText>
          </View>
        }
      />
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 24,
    paddingBottom: 32,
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
