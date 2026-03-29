import { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/services/api';
import { useIsDesktop } from '@/hooks/use-is-web';

function getParam(params: Record<string, string | string[] | undefined>, key: string): string {
  const v = params[key];
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && v[0]) return v[0];
  return '';
}

export default function ResetearContrasenaScreen() {
  const params = useLocalSearchParams<{ token?: string; email?: string; codigo?: string }>();
  const tokenFromUrl = getParam(params, 'token');
  const emailParam = getParam(params, 'email');
  const codigoParam = getParam(params, 'codigo');
  const flujoPorCodigo = Boolean(emailParam && codigoParam);

  const [token, setToken] = useState(tokenFromUrl);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [listo, setListo] = useState(false);

  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const backgroundColor = useThemeColor({}, 'background');
  const colorScheme = useColorScheme();
  const isDesktop = useIsDesktop();

  useEffect(() => {
    if (tokenFromUrl) setToken(tokenFromUrl);
  }, [tokenFromUrl]);

  const handleRestablecer = async () => {
    // Reglas de contraseña segura: mínimo 8 caracteres, al menos un número y un símbolo
    const passwordRegex = /^(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;
    if (!passwordRegex.test(newPassword)) {
      Alert.alert(
        'Contraseña insegura',
        'La contraseña debe tener al menos 8 caracteres, incluir al menos un número y un símbolo.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('No coinciden', 'La contraseña y la confirmación no coinciden.');
      return;
    }

    if (flujoPorCodigo) {
      if (!emailParam || !codigoParam) {
        Alert.alert('Error', 'Faltan datos. Vuelve a solicitar el código.');
        return;
      }
      setLoading(true);
      try {
        await api.request<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: { email: emailParam, codigo: codigoParam, newPassword },
        });
        setListo(true);
        router.replace({ pathname: '/login', params: { notif: 'password_updated' } });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo restablecer. El código pudo haber expirado.';
        Alert.alert('Error', msg);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!token.trim()) {
      Alert.alert('Enlace inválido', 'Falta el token. Solicita un nuevo enlace desde "¿Olvidaste tu contraseña?"');
      return;
    }
    setLoading(true);
    try {
      await api.request<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: { token: token.trim(), newPassword },
      });
      setListo(true);
      router.replace({ pathname: '/login', params: { notif: 'password_updated' } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo restablecer. El enlace pudo haber expirado.';
      Alert.alert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  if (!flujoPorCodigo && !token && !tokenFromUrl) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.content, isDesktop && styles.contentDesktop]}>
          <View style={isDesktop ? styles.cardDesktop : undefined}>
            <ThemedText type="title" style={styles.title}>
              Enlace inválido
            </ThemedText>
            <ThemedText style={styles.subtitle}>
              Abre el enlace que te enviamos por correo o solicita uno nuevo desde la pantalla de inicio de sesión.
            </ThemedText>
            <TouchableOpacity style={[styles.button, { backgroundColor: primaryColor }]} onPress={() => router.replace('/login')}>
              <ThemedText style={styles.buttonText}>Ir a iniciar sesión</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'web' ? undefined : Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboard}
      >
        <View style={[styles.content, isDesktop && styles.contentDesktop]}>
          <View style={isDesktop ? styles.cardDesktop : undefined}>
            <TouchableOpacity style={styles.backBtn} onPress={() => (flujoPorCodigo ? router.back() : router.replace('/login'))}>
              <Ionicons name="arrow-back" size={24} color={primaryColor} />
            </TouchableOpacity>

            <View style={styles.titleContainer}>
              <Ionicons name="key-outline" size={40} color={primaryColor} style={styles.icon} />
              <ThemedText type="title" style={styles.title}>
                Nueva contraseña
              </ThemedText>
              <ThemedText style={styles.subtitle}>
                Elige una contraseña segura (mínimo 6 caracteres).
              </ThemedText>
            </View>

            {!listo && (
              <View style={styles.form}>
                <ThemedText style={styles.label}>Nueva contraseña</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor, color: textColor }]}
                  placeholder="••••••••"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  editable={!loading}
                />
                <ThemedText style={styles.label}>Confirmar contraseña</ThemedText>
                <TextInput
                  style={[styles.input, { borderColor, backgroundColor, color: textColor }]}
                  placeholder="••••••••"
                  placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  editable={!loading}
                />
                <TouchableOpacity
                  style={[styles.button, { backgroundColor: primaryColor }, loading && styles.buttonDisabled]}
                  onPress={handleRestablecer}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle-outline" size={20} color="#fff" />
                      <ThemedText style={styles.buttonText}>Restablecer contraseña</ThemedText>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboard: { flex: 1 },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  contentDesktop: {
    alignItems: 'center',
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
  backBtn: { marginBottom: 20, padding: 4 },
  titleContainer: { alignItems: 'center', marginBottom: 32 },
  icon: { marginBottom: 16 },
  title: { textAlign: 'center', marginBottom: 8 },
  subtitle: { textAlign: 'center', fontSize: 15, opacity: 0.8, lineHeight: 22, marginBottom: 8 },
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
