import { StyleSheet, View } from 'react-native';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { ClientePagos } from '@/components/cliente/ClientePagos';
import { ThemedText } from '@/components/themed-text';
import { Ionicons } from '@expo/vector-icons';
import { getSafeContentPaddingTop } from '@/constants/layout';

const GREEN = '#16a34a';

export default function ClientePagosScreen() {
  const topPad = getSafeContentPaddingTop();

  const screenHeader = (
    <View style={[styles.header, { backgroundColor: GREEN, paddingTop: topPad + 20 }]}>
      <View style={styles.eyebrow}>
        <Ionicons name="receipt-outline" size={13} color="#fff" />
        <ThemedText style={styles.eyebrowText}>FACTURACIÓN</ThemedText>
      </View>
      <ThemedText style={styles.title}>Pagos</ThemedText>
      <ThemedText style={styles.subtitle}>Facturas pendientes y pagadas</ThemedText>
    </View>
  );

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <ClientePagos screenHeader={screenHeader} />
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
