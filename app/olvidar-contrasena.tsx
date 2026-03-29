import { useState } from 'react';
import {
  StyleSheet,
  View,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/services/api';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function OlvidarContrasenaScreen() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [codigo, setCodigo] = useState('');
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const backgroundColor = useThemeColor({}, 'background');
  const colorScheme = useColorScheme();
  const isDesktop = useIsDesktop();

  const handleEnviar = async () => {
    const emailTrim = email.trim().toLowerCase();
    if (!emailTrim) {
      Alert.alert('Campo requerido', 'Ingresa tu correo electrónico.');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailTrim)) {
      Alert.alert('Email inválido', 'Por favor ingresa un correo válido.');
      return;
    }

    setLoading(true);
    try {
      await api.request<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: emailTrim },
      });
      setEnviado(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo enviar el correo. Intenta más tarde.';
      Alert.alert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleContinuarConCodigo = () => {
    const emailTrim = email.trim().toLowerCase();
    const codigoTrim = codigo.trim();
    if (!emailTrim) {
      Alert.alert('Campo requerido', 'Ingresa tu correo electrónico.');
      return;
    }
    if (!codigoTrim || codigoTrim.length < 4) {
      Alert.alert('Código requerido', 'Ingresa el código que llegó a tu correo.');
      return;
    }
    router.push({
      pathname: '/resetear-contrasena',
      params: { email: emailTrim, codigo: codigoTrim },
    });
  };

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'web' ? undefined : Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboard}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, isDesktop && styles.contentDesktop]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[isDesktop ? styles.cardDesktop : undefined, styles.cardInner]}>
            <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={24} color={primaryColor} />
            </TouchableOpacity>

            <View style={styles.titleContainer}>
              <Ionicons name="mail-open-outline" size={40} color={primaryColor} style={styles.icon} />
              <ThemedText type="title" style={styles.title}>
                Restablecer contraseña
              </ThemedText>
              <ThemedText style={styles.subtitle}>
                {enviado
                  ? 'Te enviamos un código a tu correo (revisa spam). Ingresa el código y crea tu nueva contraseña.'
                  : 'Ingresa tu correo y te enviaremos un código para crear una nueva contraseña.'}
              </ThemedText>
            </View>

            {!enviado && (
              <View style={styles.form}>
                <ThemedText style={styles.label}>Correo electrónico</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor, color: textColor }]}
                  placeholder="tu@email.com"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  editable={!loading}
                />
                <TouchableOpacity
                  style={[styles.button, { backgroundColor: primaryColor }, loading && styles.buttonDisabled]}
                  onPress={handleEnviar}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="send-outline" size={20} color="#fff" />
                      <ThemedText style={styles.buttonText}>Enviar código</ThemedText>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {enviado && (
              <View style={styles.form}>
                <ThemedText style={styles.label}>Código</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor, color: textColor }]}
                  placeholder="123456"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={codigo}
                  onChangeText={setCodigo}
                  keyboardType="number-pad"
                  autoCapitalize="none"
                  editable={!loading}
                />

                <TouchableOpacity
                  style={[styles.button, { backgroundColor: primaryColor }, loading && styles.buttonDisabled]}
                  onPress={handleContinuarConCodigo}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="arrow-forward-circle-outline" size={20} color="#fff" />
                      <ThemedText style={styles.buttonText}>Continuar</ThemedText>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.button, { backgroundColor: primaryColor + '22' }]}
                  onPress={handleEnviar}
                  disabled={loading}
                >
                  <Ionicons name="refresh-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.buttonText, { color: primaryColor }]}>Reenviar código</ThemedText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.button, { backgroundColor: primaryColor + '22' }]}
                  onPress={() => router.replace('/login')}
                  disabled={loading}
                >
                  <Ionicons name="arrow-back" size={20} color={primaryColor} />
                  <ThemedText style={[styles.buttonText, { color: primaryColor }]}>Volver a iniciar sesión</ThemedText>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  notificationWrapper: {
    position: Platform.select({ web: 'fixed', default: 'absolute' }) as any,
    top: 10,
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  keyboard: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 48,
  },
  contentDesktop: {
    alignItems: 'center',
  },
  cardInner: {},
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
  backBtn: { marginBottom: 20, padding: 4 },
  titleContainer: { alignItems: 'center', marginBottom: 32 },
  icon: { marginBottom: 16 },
  title: { textAlign: 'center', marginBottom: 8 },
  subtitle: { textAlign: 'center', fontSize: 15, opacity: 0.8, lineHeight: 22 },
  form: { gap: 20 },
  label: { fontSize: 15, fontWeight: '600' },
  input: {
    height: 54,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 18,
    fontSize: 16,
  },
  button: {
    height: 54,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 18, fontWeight: '600' },
});
