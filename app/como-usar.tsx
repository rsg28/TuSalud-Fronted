import { useRouter } from 'expo-router';
import { StyleSheet, View, ScrollView, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';

const HOW_TO_STEPS = [
  { step: 1, icon: 'people-outline' as const, title: 'Realiza tu pedido', desc: 'En "Realizar pedido" agrega los empleados de tu empresa y asigna los exámenes. Puedes crear un nuevo pedido o importar datos desde un archivo (.txt o .csv).' },
  { step: 2, icon: 'document-text-outline' as const, title: 'Cotizaciones', desc: 'En la pestaña Cotizaciones puedes recibir propuestas del equipo de ventas o enviar tu propia cotización con los precios que propones. Aprueba o rechaza según corresponda.' },
  { step: 3, icon: 'receipt-outline' as const, title: 'Pagos', desc: 'Una vez aprobada la cotización, genera la factura. En la pestaña Pagos verás las facturas pendientes y podrás gestionar el pago.' },
  { step: 4, icon: 'clipboard-outline' as const, title: 'Revisión', desc: 'En la sección Revisión sigue el avance de los exámenes de tus empleados: cuántos están completados y cuántos pendientes por pedido.' },
];

export default function ComoUsarScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');

  return (
    <ThemedView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
      </View>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <View style={[styles.introIcon, { backgroundColor: accentColor + '25' }]}>
            <Ionicons name="help-buoy-outline" size={36} color={accentColor} />
          </View>
          <ThemedText style={styles.introTitle}>¿Cómo usar esta aplicación?</ThemedText>
          <ThemedText style={styles.introSubtitle}>
            Sigue estos pasos para gestionar los exámenes de tu empresa
          </ThemedText>
        </View>

        {HOW_TO_STEPS.map((item, idx) => (
          <View key={item.step} style={[styles.stepCard, idx < HOW_TO_STEPS.length - 1 && styles.stepCardBorder]}>
            <View style={[styles.stepNum, { backgroundColor: primaryColor }]}>
              <ThemedText style={styles.stepNumText}>{item.step}</ThemedText>
            </View>
            <View style={styles.stepContent}>
              <View style={[styles.stepIcon, { backgroundColor: primaryColor + '15' }]}>
                <Ionicons name={item.icon} size={24} color={primaryColor} />
              </View>
              <View style={styles.stepText}>
                <ThemedText style={styles.stepTitle}>{item.title}</ThemedText>
                <ThemedText style={styles.stepDesc}>{item.desc}</ThemedText>
              </View>
            </View>
          </View>
        ))}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollView: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: 20, paddingBottom: 40 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 12,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerTitle: { flex: 1 },
  intro: {
    alignItems: 'center',
    marginBottom: 32,
  },
  introIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },
  introTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  introSubtitle: {
    fontSize: 15,
    opacity: 0.75,
    textAlign: 'center',
    lineHeight: 22,
  },
  stepCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 18,
    paddingVertical: 20,
  },
  stepCardBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  stepNum: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepNumText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  stepContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  stepIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepText: { flex: 1 },
  stepTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 6,
  },
  stepDesc: {
    fontSize: 14,
    opacity: 0.75,
    lineHeight: 20,
  },
});
