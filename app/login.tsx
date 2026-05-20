import {
  StyleSheet,
  View,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  Animated,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useState, useEffect, useRef } from 'react';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/hooks/useAuth';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Notification } from '@/components/notification';

export default function LoginScreen() {
  const params = useLocalSearchParams<{ notif?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [showPasswordUpdatedNotif, setShowPasswordUpdatedNotif] = useState(false);

  const colorScheme = useColorScheme();
  const backgroundColor = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');

  const router = useRouter();
  const { login, loading, error } = useAuth();
  const isDesktop = useIsDesktop();

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const formOpacity = useRef(new Animated.Value(0)).current;
  const slideUp = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => true);

    Animated.stagger(120, [
      Animated.parallel([
        Animated.timing(titleOpacity, { toValue: 1, duration: 600, useNativeDriver: true }),
        Animated.timing(slideUp, { toValue: 0, duration: 600, useNativeDriver: true }),
      ]),
      Animated.timing(formOpacity, { toValue: 1, duration: 500, useNativeDriver: true }),
    ]).start();

    return () => backHandler.remove();
  }, []);

  useEffect(() => {
    const notif = typeof params.notif === 'string' ? params.notif : (params.notif as string[])?.[0];
    if (notif === 'password_updated') setShowPasswordUpdatedNotif(true);
  }, [params.notif]);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      Alert.alert('Error', 'Por favor completa todos los campos');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert('Error', 'Por favor ingresa un email válido');
      return;
    }
    try {
      await login({ email: email.trim().toLowerCase(), password });
    } catch (err: any) {
      const errorMessage = err.message || 'Error al iniciar sesión. Por favor verifica tus credenciales.';
      Alert.alert('Error de inicio de sesión', errorMessage);
    }
  };

  const placeholderColor = colorScheme === 'dark' ? '#94a3b8' : '#94a3b8';

  /** Panel del hero con gradiente. En desktop = columna izquierda; en mobile = banner superior. */
  const heroPanel = (
    <Animated.View
      style={[
        { opacity: titleOpacity, transform: [{ translateY: slideUp }] },
        isDesktop && styles.heroSlot,
      ]}
    >
      <LinearGradient
        colors={[primaryColor, primaryColor + 'CC', accentColor + '60']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.hero, isDesktop && styles.heroDesktop]}
      >
        {/* Orbes decorativos */}
        <View style={[styles.orb, styles.orbA]} pointerEvents="none" />
        <View style={[styles.orb, styles.orbB]} pointerEvents="none" />

        <View style={[styles.heroContent, isDesktop && styles.heroContentDesktop]}>
          <View style={[styles.heroIconWrap, isDesktop && styles.heroIconWrapDesktop]}>
            <Ionicons name="lock-closed" size={isDesktop ? 40 : 30} color="#fff" />
          </View>
          <ThemedText
            type="title"
            style={[styles.heroTitle, isDesktop && styles.heroTitleDesktop]}
          >
            Bienvenido de vuelta
          </ThemedText>
          <ThemedText
            style={[styles.heroSubtitle, isDesktop && styles.heroSubtitleDesktop]}
          >
            Ingresa tus credenciales para acceder a TuSalud.
          </ThemedText>

          {isDesktop ? (
            <>
              <View style={styles.heroDivider} />
              <View style={styles.heroFooter}>
                <ThemedText style={styles.heroFooterText}>¿No tienes cuenta?</ThemedText>
                <TouchableOpacity onPress={() => router.push('/registro')} activeOpacity={0.85}>
                  <ThemedText style={styles.heroFooterLink}>Crea una nueva</ThemedText>
                </TouchableOpacity>
              </View>
            </>
          ) : null}
        </View>
      </LinearGradient>
    </Animated.View>
  );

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
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            isDesktop && styles.scrollContentDesktop,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {isDesktop ? (
            <View style={styles.desktopTopBar}>
              <TouchableOpacity
                onPress={() => router.replace('/welcome')}
                style={[styles.backPill, { backgroundColor: cardBackground, borderColor }]}
                activeOpacity={0.85}
              >
                <Ionicons name="chevron-back" size={18} color={primaryColor} />
                <ThemedText style={[styles.backPillText, { color: primaryColor }]}>Volver</ThemedText>
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={[styles.shell, isDesktop && styles.shellDesktop]}>
            {heroPanel}

            <View style={[styles.body, isDesktop && styles.bodyDesktop]}>
              <Animated.View style={[styles.formCard, { backgroundColor: cardBackground, borderColor, opacity: formOpacity }]}>
                <View style={styles.formHeader}>
                  <ThemedText style={styles.formHeaderTitle}>Iniciar sesión</ThemedText>
                  <ThemedText style={styles.formHeaderSubtitle}>
                    Usa tu correo y contraseña.
                  </ThemedText>
                </View>

                {/* Email */}
                <View style={styles.fieldGroup}>
                  <ThemedText style={styles.label}>Correo electrónico</ThemedText>
                  <View
                    style={[
                      styles.inputWrap,
                      {
                        borderColor: emailFocused ? primaryColor : borderColor,
                        backgroundColor,
                      },
                      emailFocused && {
                        shadowColor: primaryColor,
                        shadowOpacity: 0.18,
                        shadowRadius: 8,
                        shadowOffset: { width: 0, height: 0 },
                      },
                    ]}
                  >
                    <Ionicons
                      name="mail-outline"
                      size={18}
                      color={emailFocused ? primaryColor : '#94a3b8'}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      style={[styles.input, { color: textColor }]}
                      placeholder="tu@email.com"
                      placeholderTextColor={placeholderColor}
                      value={email}
                      onChangeText={setEmail}
                      onFocus={() => setEmailFocused(true)}
                      onBlur={() => setEmailFocused(false)}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoComplete="email"
                    />
                  </View>
                </View>

                {/* Password */}
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <ThemedText style={styles.label}>Contraseña</ThemedText>
                    <TouchableOpacity
                      onPress={() => router.push('/olvidar-contrasena')}
                      activeOpacity={0.7}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <ThemedText style={[styles.forgotText, { color: primaryColor }]}>
                        ¿Olvidaste?
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                  <View
                    style={[
                      styles.inputWrap,
                      {
                        borderColor: passwordFocused ? primaryColor : borderColor,
                        backgroundColor,
                      },
                      passwordFocused && {
                        shadowColor: primaryColor,
                        shadowOpacity: 0.18,
                        shadowRadius: 8,
                        shadowOffset: { width: 0, height: 0 },
                      },
                    ]}
                  >
                    <Ionicons
                      name="lock-closed-outline"
                      size={18}
                      color={passwordFocused ? primaryColor : '#94a3b8'}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      style={[styles.input, { color: textColor }]}
                      placeholder="••••••••"
                      placeholderTextColor={placeholderColor}
                      value={password}
                      onChangeText={setPassword}
                      onFocus={() => setPasswordFocused(true)}
                      onBlur={() => setPasswordFocused(false)}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoComplete="password"
                    />
                    <TouchableOpacity
                      onPress={() => setShowPassword((v) => !v)}
                      style={styles.eyeBtn}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color="#94a3b8"
                      />
                    </TouchableOpacity>
                  </View>
                </View>

                {error ? (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle" size={18} color="#dc2626" />
                    <ThemedText style={styles.errorText}>{error}</ThemedText>
                  </View>
                ) : null}

                <TouchableOpacity
                  style={[
                    styles.loginButton,
                    { backgroundColor: primaryColor },
                    loading && styles.loginButtonDisabled,
                  ]}
                  onPress={handleLogin}
                  activeOpacity={0.85}
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <ActivityIndicator size="small" color="#fff" />
                      <ThemedText style={styles.loginButtonText}>Iniciando sesión...</ThemedText>
                    </>
                  ) : (
                    <>
                      <ThemedText style={styles.loginButtonText}>Iniciar sesión</ThemedText>
                      <Ionicons name="arrow-forward" size={20} color="#fff" />
                    </>
                  )}
                </TouchableOpacity>

                {!isDesktop ? (
                  <View style={styles.registerContainer}>
                    <ThemedText style={styles.registerText}>¿No tienes una cuenta? </ThemedText>
                    <TouchableOpacity onPress={() => router.push('/registro')} activeOpacity={0.7}>
                      <ThemedText style={[styles.registerLink, { color: primaryColor }]}>
                        Regístrate
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </Animated.View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  notificationWrapper: {
    position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as any,
    top: 10,
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  keyboardView: { flex: 1 },
  scrollView: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 40,
  },
  scrollContentDesktop: {
    alignItems: 'center',
    paddingTop: 32,
    paddingBottom: 60,
    paddingHorizontal: 24,
  },

  /* Top bar (desktop) */
  desktopTopBar: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    flexDirection: 'row',
    marginBottom: 16,
  },
  backPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  backPillText: { fontSize: 13.5, fontWeight: '600' },

  /* Shell */
  shell: { width: '100%' },
  shellDesktop: {
    width: '100%',
    maxWidth: 1080,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 28,
  },

  /* Hero */
  heroSlot: {
    width: 380,
    flexShrink: 0,
    position: 'sticky' as any,
    top: 32,
  },
  hero: {
    paddingHorizontal: 24,
    paddingTop: Platform.OS === 'ios' ? 60 : 36,
    paddingBottom: 36,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    alignItems: 'center',
    overflow: 'hidden',
  },
  heroDesktop: {
    paddingTop: 36,
    paddingBottom: 32,
    paddingHorizontal: 32,
    borderRadius: 24,
    minHeight: 420,
    alignItems: 'flex-start',
  },
  heroContent: { width: '100%', alignItems: 'center', zIndex: 1 },
  heroContentDesktop: { alignItems: 'flex-start', flex: 1 },

  /* Orbes decorativos */
  orb: {
    position: 'absolute',
    borderRadius: 9999,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  orbA: {
    width: 260,
    height: 260,
    top: -110,
    right: -90,
  },
  orbB: {
    width: 180,
    height: 180,
    bottom: -70,
    left: -60,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },

  /* Badge superior */
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.32)',
    marginBottom: 24,
  },
  heroBadgeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#bbf7d0',
  },
  heroBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },

  heroDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.22)',
    width: '100%',
    marginTop: 'auto' as any,
    marginBottom: 14,
  },

  heroIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  heroIconWrapDesktop: {
    width: 76,
    height: 76,
    borderRadius: 22,
    marginBottom: 18,
  },
  heroTitle: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 26,
    marginBottom: 6,
  },
  heroTitleDesktop: {
    fontSize: 36,
    textAlign: 'left',
    lineHeight: 42,
    fontWeight: '800',
  },
  heroSubtitle: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  heroSubtitleDesktop: {
    fontSize: 15,
    textAlign: 'left',
    lineHeight: 21,
  },

  benefitsList: {
    marginTop: 28,
    gap: 14,
    width: '100%',
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  benefitIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  benefitText: { flex: 1, paddingTop: 2 },
  benefitTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  benefitSubtitle: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12.5,
    lineHeight: 17,
  },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroFooterText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 13,
  },
  heroFooterLink: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },

  /* Body */
  body: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 18,
    width: '100%',
  },
  bodyDesktop: {
    flex: 1,
    minWidth: 0,
    maxWidth: 480,
    paddingHorizontal: 0,
    paddingTop: 0,
  },

  /* Form card */
  formCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
    gap: 16,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  formHeader: {
    marginBottom: 4,
  },
  formHeaderTitle: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 4,
  },
  formHeaderSubtitle: {
    fontSize: 13.5,
    opacity: 0.7,
  },

  fieldGroup: { gap: 8 },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: { fontSize: 14, fontWeight: '600' },
  forgotText: { fontSize: 13, fontWeight: '600' },

  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 50,
  },
  inputIcon: { marginRight: 8 },
  input: {
    flex: 1,
    fontSize: 15.5,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  eyeBtn: { paddingHorizontal: 6, paddingVertical: 4 },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fee2e2',
    borderColor: '#fecaca',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  errorText: { flex: 1, fontSize: 13.5, color: '#991b1b' },

  loginButton: {
    height: 52,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
    marginTop: 4,
  },
  loginButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  loginButtonDisabled: { opacity: 0.6 },

  registerContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
  },
  registerText: { fontSize: 14, opacity: 0.7 },
  registerLink: { fontSize: 14, fontWeight: '700' },
});
