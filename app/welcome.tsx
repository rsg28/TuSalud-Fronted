import { Image } from 'expo-image';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '@/hooks/use-theme-color';

export default function WelcomeScreen() {
  const router = useRouter();
  const tintColor = useThemeColor({}, 'tint');
  const accentColor = useThemeColor({}, 'accent');

  return (
    <ThemedView style={styles.container}>
      <View style={styles.decorativeContainer}>
        <View style={[styles.blob1, { backgroundColor: tintColor + '12' }]} />
        <View style={[styles.blob2, { backgroundColor: accentColor + '12' }]} />
        <View style={[styles.blob3, { backgroundColor: tintColor + '08' }]} />
      </View>

      <View style={styles.content}>
        <View style={styles.logoContainer}>
          <Image
            source={require('@/assets/images/logo.png')}
            style={styles.logo}
            contentFit="contain"
          />
        </View>

        <View style={styles.buttonSection}>
          <TouchableOpacity
            style={[styles.buttonContinue, { backgroundColor: tintColor }]}
            onPress={() => router.push('/login')}
            activeOpacity={0.85}
          >
            <ThemedText style={styles.buttonContinueText}>Continuar</ThemedText>
            <Ionicons name="arrow-forward" size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>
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
  buttonSection: {
    position: 'absolute',
    bottom: 100,
    alignItems: 'center',
  },
  buttonContinue: {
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
