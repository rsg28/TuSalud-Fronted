import { StyleSheet, View, ActivityIndicator } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useEffect } from 'react';
import { useRouter } from 'expo-router';

export default function LoadingScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const router = useRouter();

  useEffect(() => {
    // Simular recuperación de datos del usuario
    // TODO: Reemplazar con llamada real al backend
    const loadUserData = async () => {
      // Simular delay de carga (1.5 segundos)
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      // Navegar al dashboard después de cargar los datos
      router.replace('/(tabs)');
    };

    loadUserData();
  }, [router]);

  return (
    <ThemedView style={styles.container}>
      <View style={styles.content}>
        <ActivityIndicator size="large" color={primaryColor} />
        <ThemedText style={styles.text}>
          Cargando...
        </ThemedText>
        <ThemedText style={styles.subtext}>
          Recuperando tus datos
        </ThemedText>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  text: {
    fontSize: 20,
    fontWeight: '600',
    marginTop: 20,
  },
  subtext: {
    fontSize: 16,
    opacity: 0.7,
  },
});
