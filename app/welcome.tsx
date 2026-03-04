import { Image } from 'expo-image';
import { StyleSheet, View, PanResponder, Animated, TouchableOpacity, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRef, useEffect } from 'react';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function WelcomeScreen() {
  const router = useRouter();
  const tintColor = useThemeColor({}, 'tint');
  const accentColor = useThemeColor({}, 'accent');
  const isDesktop = useIsDesktop();
  const pan = useRef(new Animated.ValueXY()).current;
  const swipeAnimation = useRef(new Animated.Value(0)).current;

  // Animación de indicación de deslizar
  useEffect(() => {
    const animateSwipe = () => {
      Animated.sequence([
        Animated.timing(swipeAnimation, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(swipeAnimation, {
          toValue: 0,
          duration: 1000,
          useNativeDriver: true,
        }),
      ]).start(() => animateSwipe());
    };
    animateSwipe();
  }, []);

  const translateX = swipeAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 15],
  });

  const opacity = swipeAnimation.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.5, 1, 0.5],
  });

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !isDesktop,
      onMoveShouldSetPanResponder: () => !isDesktop,
      onPanResponderMove: (_, gestureState) => {
        if (isDesktop) return;
        if (gestureState.dx < 0) {
          pan.setValue({ x: gestureState.dx, y: 0 });
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (isDesktop) return;
        if (gestureState.dx < -100) {
          router.push('/login');
        } else {
          Animated.spring(pan, {
            toValue: { x: 0, y: 0 },
            useNativeDriver: true,
          }).start();
        }
      },
    })
  ).current;

  return (
    <ThemedView style={styles.container}>
      {/* Elementos decorativos de fondo */}
      <View style={styles.decorativeContainer}>
        <View style={[styles.blob1, { backgroundColor: tintColor + '12' }]} />
        <View style={[styles.blob2, { backgroundColor: accentColor + '12' }]} />
        <View style={[styles.blob3, { backgroundColor: tintColor + '08' }]} />
      </View>

      <Animated.View
        style={[
          styles.content,
          {
            transform: [{ translateX: pan.x }],
          },
        ]}
        {...(!isDesktop ? panResponder.panHandlers : undefined)}
      >
        {/* Logo centrado verticalmente */}
        <View style={styles.logoContainer}>
          <Image
            source={require('@/assets/images/logo.png')}
            style={styles.logo}
            contentFit="contain"
          />
        </View>

        {/* Indicación de deslizar / continuar */}
        <View style={styles.swipeIndicator}>
          {!isDesktop && (
            <Animated.View
              style={[
                styles.swipeArrows,
                {
                  transform: [{ translateX }],
                  opacity,
                },
              ]}
            >
              <Ionicons name="chevron-forward" size={20} color={tintColor} style={styles.chevron} />
              <Ionicons name="chevron-forward" size={20} color={tintColor} style={styles.chevron} />
              <Ionicons name="chevron-forward" size={20} color={tintColor} style={styles.chevron} />
            </Animated.View>
          )}
          <ThemedText style={[styles.swipeText, isDesktop && styles.swipeTextDesktop]}>
            {isDesktop ? 'Haz clic para continuar' : 'Desliza para continuar'}
          </ThemedText>
          {isDesktop && (
            <TouchableOpacity
              style={[styles.buttonContinue, { backgroundColor: tintColor }]}
              onPress={() => router.push('/login')}
              activeOpacity={0.85}
            >
              <ThemedText style={styles.buttonContinueText}>Continuar</ThemedText>
              <Ionicons name="arrow-forward" size={18} color="#fff" />
            </TouchableOpacity>
          )}
        </View>
      </Animated.View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  decorativeContainer: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    top: 0,
    left: 0,
    overflow: 'hidden',
  },
  blob1: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    top: 40,
    right: -50,
    opacity: 0.6,
  },
  blob2: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    bottom: 100,
    left: -40,
    opacity: 0.6,
  },
  blob3: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    top: 60,
    left: -30,
    opacity: 0.5,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    zIndex: 1,
  },
  logoContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  logo: {
    width: 300,
    height: 300,
    maxWidth: 350,
    maxHeight: 350,
  },
  swipeIndicator: {
    position: 'absolute',
    bottom: 100,
    alignItems: 'center',
    gap: 8,
  },
  swipeArrows: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    gap: 4,
  },
  chevron: {
    opacity: 0.6,
  },
  swipeText: {
    fontSize: 14,
    opacity: 0.1,
    fontWeight: '500',
  },
  swipeTextDesktop: {
    opacity: 0.7,
  },
  buttonContinue: {
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  buttonContinueText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
});
