import { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useVentasContext } from '@/contexts/VentasContext';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function ExamenesNoEncontradosScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const isDesktop = useIsDesktop();
  const { examenesNoEncontrados } = useVentasContext();

  const lista = useMemo(() => {
    const arr = (examenesNoEncontrados ?? []).filter(Boolean).map((s) => String(s).trim()).filter(Boolean);
    return [...new Set(arr)].sort((a, b) => a.localeCompare(b));
  }, [examenesNoEncontrados]);

  return (
    <TuSaludScreenShell
      title="Exámenes no encontrados"
      onBack={() => router.back()}
      maxContentWidth={900}
      showsVerticalScrollIndicator={isDesktop}
    >
      <ThemedText style={styles.subtitle}>
        Estos exámenes venían en el archivo importado, pero no existen en el catálogo actual. Puedes asignar
        alternativas desde “Asignar exámenes”.
      </ThemedText>

      {lista.length === 0 ? (
        <View
          style={[
            styles.empty,
            {
              borderColor: primaryColor + '25',
              backgroundColor: cardBackground,
              borderLeftWidth: 4,
              borderLeftColor: primaryColor,
            },
          ]}
        >
          <Ionicons name="checkmark-circle-outline" size={44} color={primaryColor} />
          <ThemedText style={styles.emptyTitle}>No hay exámenes pendientes</ThemedText>
          <ThemedText style={styles.emptyBody}>Vuelve a “Nuevo pedido” e intenta importar nuevamente.</ThemedText>
        </View>
      ) : (
        <View style={styles.list}>
          {lista.map((name) => (
            <View
              key={name}
              style={[
                styles.item,
                {
                  backgroundColor: cardBackground,
                  borderColor: primaryColor + '20',
                },
                styles.itemElevated,
              ]}
            >
              <View style={[styles.dot, { backgroundColor: '#b91c1c' }]} />
              <ThemedText style={styles.itemText}>{name}</ThemedText>
            </View>
          ))}
        </View>
      )}
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, opacity: 0.75, marginBottom: 16, lineHeight: 20 },
  empty: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
    elevation: 5,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptyBody: { fontSize: 14, opacity: 0.75, textAlign: 'center' },
  list: { gap: 10 },
  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  itemElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  itemText: { fontSize: 14, lineHeight: 20, flex: 1 },
});
