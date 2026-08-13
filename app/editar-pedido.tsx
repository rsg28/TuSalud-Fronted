/**
 * Placeholder temporal: el flujo de «Nuevo pedido» y «Ver pacientes» fue eliminado
 * para reescribirse desde cero.
 */
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useThemeColor } from '@/hooks/use-theme-color';

export default function EditarPedidoScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const mutedText = useThemeColor({}, 'icon');

  return (
    <TuSaludScreenShell title="Pedido" onBack={() => router.back()}>
      <View style={styles.box}>
        <Ionicons name="construct-outline" size={52} color={primaryColor} />
        <ThemedText style={styles.title}>En reconstrucción</ThemedText>
        <ThemedText style={[styles.body, { color: mutedText }]}>
          El flujo de nuevo pedido y ver trabajadores se eliminó para reescribirse desde cero.
        </ThemedText>
        <Pressable
          onPress={() => router.back()}
          style={[styles.btn, { backgroundColor: primaryColor }]}
        >
          <ThemedText style={styles.btnText}>Volver</ThemedText>
        </Pressable>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  box: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 320 },
  btn: {
    marginTop: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
