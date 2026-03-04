import { StyleSheet, View, ScrollView, Animated } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

export default function EnDesarrolloScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const serviceName = params.serviceName as string || 'este servicio';
  
  // Animaciones de aparición
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        // Resetear opacidades
        titleOpacity.setValue(0);
        contentOpacity.setValue(0);

        // Animar elementos secuencialmente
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
        // Si ya se animó, mostrar inmediatamente
        titleOpacity.setValue(1);
        contentOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity, contentOpacity])
  );

  return (
    <ThemedView style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: titleOpacity }}>
          <ThemedText type="title" style={styles.title}>
            {serviceName}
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
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: 20,
    paddingTop: 80,
    gap: 20,
    paddingBottom: 40,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100%',
  },
  title: {
    marginTop: 0,
    marginBottom: 8,
    textAlign: 'center',
  },
  contentContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: 40,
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
    paddingHorizontal: 20,
  },
});
