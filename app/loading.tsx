import { StyleSheet, View, ActivityIndicator } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function LoadingScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const router = useRouter();

  useEffect(() => {
    const loadUserData = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      router.replace('/(tabs)');
    };

    loadUserData();
  }, [router]);

  return (
    <TuSaludScreenShell title="Cargando" scroll={false}>
      <View style={styles.fillCenter}>
        <ActivityIndicator size="large" color={primaryColor} />
        <ThemedText style={styles.text}>Cargando...</ThemedText>
        <ThemedText style={styles.subtext}>Recuperando tus datos</ThemedText>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  fillCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 20,
    paddingBottom: 32,
    paddingTop: 16,
    minHeight: 280,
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
