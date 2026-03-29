import { StyleSheet, View, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, BackHandler, Animated, Alert, ActivityIndicator } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useState, useEffect, useRef } from 'react';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/hooks/useAuth';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Notification } from '@/components/notification';

export default function LoginScreen() {
  const params = useLocalSearchParams<{ notif?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPasswordUpdatedNotif, setShowPasswordUpdatedNotif] = useState(false);
  const colorScheme = useColorScheme();
  const backgroundColor = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const router = useRouter();
  const { login, loading, error } = useAuth();
  const isDesktop = useIsDesktop();

  // Animaciones de aparición
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const emailOpacity = useRef(new Animated.Value(0)).current;
  const passwordOpacity = useRef(new Animated.Value(0)).current;
  const buttonOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      // Prevenir retroceso desde login
      return true;
    });

    // Animar elementos secuencialmente de arriba a abajo
    Animated.sequence([
      Animated.timing(titleOpacity, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
      }),
      Animated.timing(emailOpacity, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
      }),
      Animated.timing(passwordOpacity, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
      }),
      Animated.timing(buttonOpacity, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
      }),
    ]).start();

    return () => backHandler.remove();
  }, []);

  useEffect(() => {
    const notif = typeof params.notif === 'string' ? params.notif : (params.notif as string[])?.[0];
    if (notif === 'password_updated') setShowPasswordUpdatedNotif(true);
  }, [params.notif]);

  const handleLogin = async () => {
    // Validación básica
    if (!email.trim() || !password) {
      Alert.alert('Error', 'Por favor completa todos los campos');
      return;
    }

    // Validar formato de email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert('Error', 'Por favor ingresa un email válido');
      return;
    }

    try {
      await login({
        email: email.trim().toLowerCase(),
        password,
      });
      
      // El hook useAuth ya maneja la redirección y el guardado del usuario
      // No necesitamos hacer nada más aquí
    } catch (err: any) {
      // El error ya se maneja en el hook, pero podemos mostrar un mensaje adicional
      const errorMessage = err.message || 'Error al iniciar sesión. Por favor verifica tus credenciales.';
      Alert.alert('Error de inicio de sesión', errorMessage);
    }
  };

  return (
    <ThemedView style={styles.container}>
      {showPasswordUpdatedNotif && (
        <View style={styles.notificationWrapper} pointerEvents="none">
          <Notification
            type="success"
            message="Contraseña actualizada"
            visible
            autoHide
            duration={3000}
            onClose={() => setShowPasswordUpdatedNotif(false)}
          />
        </View>
      )}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'web' ? undefined : Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <View style={[styles.content, isDesktop && styles.contentDesktop]}>
          <View style={isDesktop ? styles.cardDesktop : undefined}>
            <Animated.View style={{ opacity: titleOpacity }}>
              <View style={styles.titleContainer}>
                <Ionicons name="lock-closed" size={40} color={primaryColor} style={styles.lockIcon} />
                <ThemedText type="title" style={styles.title}>
                  Iniciar Sesión
                </ThemedText>
                <ThemedText style={styles.subtitle}>
                  Ingresa tus credenciales para continuar
                </ThemedText>
              </View>
            </Animated.View>

            <View style={styles.form}>
              <Animated.View style={[styles.inputContainer, { opacity: emailOpacity }]}>
                <ThemedText style={styles.label}>Correo electrónico</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
                  placeholder="tu@email.com"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                />
              </Animated.View>

              <Animated.View style={[styles.inputContainer, { opacity: passwordOpacity }]}>
                <ThemedText style={styles.label}>Contraseña</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
                  placeholder="••••••••"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="password"
                />
                <TouchableOpacity
                  style={styles.forgotPasswordLink}
                  onPress={() => router.push('/olvidar-contrasena')}
                  activeOpacity={0.7}
                >
                  <ThemedText style={[styles.forgotPasswordText, { color: primaryColor }]}>
                    ¿Olvidaste tu contraseña?
                  </ThemedText>
                </TouchableOpacity>
              </Animated.View>

              {error && (
                <View style={[styles.errorContainer, { backgroundColor: '#FFEBEE', borderColor: '#F44336' }]}>
                  <Ionicons name="alert-circle" size={20} color="#F44336" />
                  <ThemedText style={[styles.errorText, { color: '#F44336' }]}>
                    {error}
                  </ThemedText>
                </View>
              )}

              <Animated.View style={{ opacity: buttonOpacity }}>
                <TouchableOpacity
                  style={[
                    styles.loginButton, 
                    { backgroundColor: primaryColor },
                    loading && styles.loginButtonDisabled
                  ]}
                  onPress={handleLogin}
                  activeOpacity={0.8}
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <ActivityIndicator size="small" color="#fff" />
                      <ThemedText style={styles.loginButtonText}>Iniciando sesión...</ThemedText>
                    </>
                  ) : (
                    <>
                      <ThemedText style={styles.loginButtonText}>Iniciar Sesión</ThemedText>
                      <Ionicons name="arrow-forward" size={20} color="#fff" style={styles.buttonIcon} />
                    </>
                  )}
                </TouchableOpacity>
                
                <View style={styles.registerContainer}>
                  <ThemedText style={styles.registerText}>¿No tienes una cuenta? </ThemedText>
                  <TouchableOpacity onPress={() => router.push('/registro')} activeOpacity={0.7}>
                    <ThemedText style={[styles.registerLink, { color: primaryColor }]}>
                      Regístrate
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              </Animated.View>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  notificationWrapper: {
    position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as any,
    top: 10,
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  keyboardView: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  contentDesktop: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardDesktop: {
    width: 420,
    maxWidth: '100%',
    borderRadius: 16,
    paddingHorizontal: 32,
    paddingVertical: 36,
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  titleContainer: {
    alignItems: 'center',
    marginBottom: 40,
  },
  lockIcon: {
    marginBottom: 20,
  },
  title: {
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    textAlign: 'center',
    fontSize: 15,
    opacity: 0.7,
    marginTop: 4,
  },
  form: {
    gap: 24,
  },
  inputContainer: {
    gap: 10,
  },
  forgotPasswordLink: {
    alignSelf: 'flex-end',
    marginTop: 6,
  },
  forgotPasswordText: {
    fontSize: 14,
    fontWeight: '500',
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
  },
  input: {
    height: 54,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 18,
    fontSize: 16,
  },
  loginButton: {
    height: 54,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    flexDirection: 'row',
    gap: 8,
  },
  loginButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  buttonIcon: {
    marginLeft: 4,
  },
  loginButtonDisabled: {
    opacity: 0.6,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    gap: 8,
    marginTop: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 14,
  },
  registerContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
  },
  registerText: {
    fontSize: 14,
    opacity: 0.7,
  },
  registerLink: {
    fontSize: 14,
    fontWeight: '600',
  },
});
