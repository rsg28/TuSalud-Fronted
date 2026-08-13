import { StyleSheet, View, TouchableOpacity, Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function AyudaSoporteScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');

  const abrirEnlace = (url: string) => {
    Linking.canOpenURL(url).then((supported) => {
      if (supported) Linking.openURL(url);
    });
  };

  const sectionSurface = {
    borderColor: primaryColor + '25',
    backgroundColor: cardBackground,
    borderLeftWidth: 4,
    borderLeftColor: primaryColor,
  };

  return (
    <TuSaludScreenShell title="Ayuda y soporte" onBack={() => router.back()} maxContentWidth={960}>
      <View style={[styles.section, sectionSurface]}>
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Preguntas frecuentes</ThemedText>
        <ThemedText style={styles.paragraph}>
          • Cómo realizar un pedido: desde la pestaña principal, elige &quot;Realizar pedido&quot; y completa empresa,
          sede y empleados. Puedes importar datos desde un archivo CSV o Excel.
        </ThemedText>
        <ThemedText style={styles.paragraph}>
          • Cómo ver el estado de mi pedido: en la lista de pedidos verás el estado (Pendiente, Cotizado, Aprobado,
          etc.). Entra al detalle para más información.
        </ThemedText>
        <ThemedText style={styles.paragraph}>
          • Mi empresa: en Perfil → Mi empresa puedes consultar los datos de la empresa que representas.
          Para cambios o vinculación, contacta a tu ejecutivo de ventas.
        </ThemedText>
      </View>

      <View style={[styles.section, sectionSurface]}>
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Contacto</ThemedText>

        <TouchableOpacity
          style={[styles.linkRow, { borderColor: primaryColor + '30', backgroundColor: cardBackground }]}
          onPress={() => abrirEnlace('mailto:soporte@tusalud.com')}
        >
          <Ionicons name="mail-outline" size={22} color={primaryColor} />
          <ThemedText style={[styles.linkText, { color: primaryColor }]}>soporte@tusalud.com</ThemedText>
          <Ionicons name="open-outline" size={18} color={primaryColor} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.linkRow, { borderColor: primaryColor + '30', backgroundColor: cardBackground }]}
          onPress={() => abrirEnlace('tel:+51999999999')}
        >
          <Ionicons name="call-outline" size={22} color={primaryColor} />
          <ThemedText style={[styles.linkText, { color: primaryColor }]}>Llamar a soporte</ThemedText>
          <Ionicons name="open-outline" size={18} color={primaryColor} />
        </TouchableOpacity>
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
  paragraph: { fontSize: 14, opacity: 0.9, lineHeight: 22, marginBottom: 10 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  linkText: { fontSize: 16, fontWeight: '600', flex: 1 },
});
