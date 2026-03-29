import { StyleSheet, View, Animated } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function EnDesarrolloScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const serviceName = (params.serviceName as string) || 'este servicio';

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);
  const primaryColor = useThemeColor({}, 'primary');

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        titleOpacity.setValue(0);
        contentOpacity.setValue(0);

        Animated.sequence([
          Animated.timing(titleOpacity, {
            toValue: 1,
            duration: 400,
            useNativeDriver: true,
          }),
          Animated.timing(contentOpacity, {
            toValue: 1,
            duration: 400,
            useNativeDriver: true,
          }),
        ]).start(() => {
          setHasAnimated(true);
        });
      } else {
        titleOpacity.setValue(1);
        contentOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity, contentOpacity])
  );

  return (
    <TuSaludScreenShell
      title={serviceName}
      onBack={() => router.back()}
      contentContainerStyle={styles.scrollContent}
    >
      <Animated.View style={{ opacity: titleOpacity, alignItems: 'center' }}>
        <ThemedText type="subtitle" style={styles.kicker}>
          Próximamente
        </ThemedText>
      </Animated.View>

      <Animated.View style={[styles.contentContainer, { opacity: contentOpacity }]}>
        <View style={[styles.iconContainer, { backgroundColor: primaryColor + '20' }]}>
          <Ionicons name="construct-outline" size={80} color={primaryColor} />
        </View>

        <ThemedText type="subtitle" style={styles.subtitle}>
          Trabajando en ello
        </ThemedText>

        <ThemedText style={styles.description}>
          Estamos trabajando para ofrecerte {serviceName.toLowerCase()} muy pronto.
          {'\n\n'}
          Mientras tanto, puedes explorar nuestros otros servicios disponibles.
        </ThemedText>
      </Animated.View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    alignItems: 'center',
    paddingTop: 8,
    gap: 20,
    minHeight: 400,
  },
  kicker: {
    textAlign: 'center',
    opacity: 0.75,
    marginBottom: 4,
  },
  contentContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: 24,
  },
  iconContainer: {
    width: 160,
    height: 160,
    borderRadius: 80,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 32,
  },
  subtitle: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 16,
    textAlign: 'center',
  },
  description: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    opacity: 0.7,
    paddingHorizontal: 8,
  },
});
