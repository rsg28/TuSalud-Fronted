import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';

/** Redirige a la pantalla de revisión manager (misma UI de ítems que ver-cotizacion). */
export default function EditarCotizacionManagerScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const primaryColor = useThemeColor({}, 'primary');

  useEffect(() => {
    if (params.cotizacionId) {
      router.replace({
        pathname: '/ver-cotizacion',
        params: { cotizacionId: params.cotizacionId, revisionManager: '1' },
      });
    } else {
      router.replace('/(tabs)/bandeja-entrada');
    }
  }, [params.cotizacionId]);

  return (
    <ThemedView style={styles.container}>
      <ActivityIndicator size="large" color={primaryColor} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
