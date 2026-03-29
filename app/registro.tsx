import { StyleSheet, View, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, BackHandler, Animated, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/hooks/useAuth';

export default function RegistroScreen() {
  const [nombre, setNombre] = useState('');
  const [apellidos, setApellidos] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [telefono, setTelefono] = useState('');
  const colorScheme = useColorScheme();
  const backgroundColor = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const isDesktop = useIsDesktop();
  const router = useRouter();
  const { register, loading, error } = useAuth();

  // Animaciones de aparición
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const formOpacity = useRef(new Animated.Value(0)).current;
  const buttonOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      router.back();
      return true;
    });

    // Animar elementos secuencialmente
    Animated.sequence([
      Animated.timing(titleOpacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
      Animated.timing(formOpacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
      Animated.timing(buttonOpacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
    ]).start();

    return () => backHandler.remove();
  }, []);

  const handleRegistro = async () => {
    // Validación básica
    if (!nombre.trim() || !apellidos.trim() || !email.trim() || !password || !confirmPassword) {
      Alert.alert('Error', 'Por favor completa todos los campos obligatorios');
      return;
    }

    // Validar formato de email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert('Error', 'Por favor ingresa un email válido');
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert('Error', 'Las contraseñas no coinciden');
      return;
    }

    // Reglas de contraseña segura: mínimo 8 caracteres, al menos un número y un símbolo
    const passwordRegex = /^(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;
    if (!passwordRegex.test(password)) {
      Alert.alert(
        'Contraseña insegura',
        'La contraseña debe tener al menos 8 caracteres, incluir al menos un número y un símbolo.'
      );
      return;
    }

    // Generar nombre_usuario desde el email (parte antes del @)
    const nombre_usuario = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
    
    // Preparar datos para el registro
    const nombre_completo = `${nombre.trim()} ${apellidos.trim()}`;
    
    try {
      await register({
        nombre_usuario,
        email: email.trim().toLowerCase(),
        password,
        nombre_completo,
        telefono: telefono.trim() || undefined,
      });
      
      // El hook useAuth ya maneja la redirección y el guardado del usuario
      // No necesitamos hacer nada más aquí
    } catch (err: any) {
      // El error ya se maneja en el hook, pero podemos mostrar un mensaje adicional
      const errorMessage = err.message || 'Error al registrar usuario. Por favor intenta nuevamente.';
      Alert.alert('Error de registro', errorMessage);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView 
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>
            <Animated.View style={{ opacity: titleOpacity }}>
              <TouchableOpacity 
                onPress={() => router.back()} 
                style={styles.backButton}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-back" size={24} color={primaryColor} />
              </TouchableOpacity>
              <View style={styles.titleContainer}>
                <Ionicons name="person-add" size={40} color={primaryColor} style={styles.icon} />
                <ThemedText type="title" style={styles.title}>
                  Crear Cuenta
                </ThemedText>
                <ThemedText style={styles.subtitle}>
                  Completa tus datos para registrarte
                </ThemedText>
              </View>
            </Animated.View>

            <Animated.View style={[styles.form, { opacity: formOpacity }]}>
              <View style={styles.inputContainer}>
                <ThemedText style={styles.label}>Nombres</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
                  placeholder="Ingresa tus nombres"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={nombre}
                  onChangeText={setNombre}
                  autoCapitalize="words"
                />
              </View>

              <View style={styles.inputContainer}>
                <ThemedText style={styles.label}>Apellidos</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
                  placeholder="Ingresa tus apellidos"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={apellidos}
                  onChangeText={setApellidos}
                  autoCapitalize="words"
                />
              </View>

              <View style={styles.inputContainer}>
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
              </View>

              <View style={styles.inputContainer}>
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
              </View>

              <View style={styles.inputContainer}>
                <ThemedText style={styles.label}>Confirmar Contraseña</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
                  placeholder="••••••••"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="password"
                />
              </View>

              <View style={styles.inputContainer}>
                <ThemedText style={styles.label}>Teléfono (Opcional)</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
                  placeholder="987654321"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={telefono}
                  onChangeText={setTelefono}
                  keyboardType="phone-pad"
                  autoCapitalize="none"
                />
              </View>

              {error && (
                <View style={[styles.errorContainer, { backgroundColor: '#FFEBEE', borderColor: '#F44336' }]}>
                  <Ionicons name="alert-circle" size={20} color="#F44336" />
                  <ThemedText style={[styles.errorText, { color: '#F44336' }]}>
                    {error}
                  </ThemedText>
                </View>
              )}
            </Animated.View>

            <Animated.View style={{ opacity: buttonOpacity }}>
              <TouchableOpacity
                style={[
                  styles.registerButton, 
                  { backgroundColor: primaryColor },
                  loading && styles.registerButtonDisabled
                ]}
                onPress={handleRegistro}
                activeOpacity={0.8}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <ActivityIndicator size="small" color="#fff" />
                    <ThemedText style={styles.registerButtonText}>Creando cuenta...</ThemedText>
                  </>
                ) : (
                  <>
                    <ThemedText style={styles.registerButtonText}>Crear Cuenta</ThemedText>
                    <Ionicons name="checkmark-circle" size={20} color="#fff" style={styles.buttonIcon} />
                  </>
                )}
              </TouchableOpacity>

              <View style={styles.loginContainer}>
                <ThemedText style={styles.loginText}>¿Ya tienes una cuenta? </ThemedText>
                <TouchableOpacity onPress={() => router.back()} activeOpacity={0.7}>
                  <ThemedText style={[styles.loginLink, { color: primaryColor }]}>
                    Inicia Sesión
                  </ThemedText>
                </TouchableOpacity>
              </View>
            </Animated.View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  inner: { flex: 1 },
  innerDesktop: {
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  keyboardView: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 40,
  },
  backButton: {
    alignSelf: 'flex-start',
    marginBottom: 20,
    padding: 4,
  },
  titleContainer: {
    alignItems: 'center',
    marginBottom: 32,
  },
  icon: {
    marginBottom: 16,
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
    gap: 20,
  },
  inputContainer: {
    gap: 10,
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
  registerButton: {
    height: 54,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    flexDirection: 'row',
    gap: 8,
  },
  registerButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  buttonIcon: {
    marginLeft: 4,
  },
  loginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
  },
  loginText: {
    fontSize: 14,
    opacity: 0.7,
  },
  loginLink: {
    fontSize: 14,
    fontWeight: '600',
  },
  registerButtonDisabled: {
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
});
