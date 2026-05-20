import {
  StyleSheet,
  View,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  Animated,
  ScrollView,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/hooks/useAuth';

type RolPublico = 'cliente' | 'paciente';
type Sexo = 'HOMBRE' | 'MUJER';
type TipoRuc = 'NINGUNO' | 'RUC10' | 'RUC20';

/** Convierte una fecha DD/MM/AAAA al formato ISO YYYY-MM-DD. Devuelve null si no es válida. */
function fechaInputAIso(dmy: string): string | null {
  const t = dmy.trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (!m) return null;
  const d = parseInt(m[1], 10);
  const mes = parseInt(m[2], 10);
  const a = parseInt(m[3], 10);
  if (mes < 1 || mes > 12) return null;
  if (d < 1 || d > 31) return null;
  if (a < 1900 || a > new Date().getFullYear()) return null;
  const date = new Date(a, mes - 1, d);
  if (date.getFullYear() !== a || date.getMonth() !== mes - 1 || date.getDate() !== d) return null;
  return `${a.toString().padStart(4, '0')}-${mes.toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
}

/** Auto-formatea entradas de fecha mientras se escribe: "12/05/1990". */
function formatearFechaInput(raw: string): string {
  const soloNum = raw.replace(/\D/g, '').slice(0, 8);
  const partes: string[] = [];
  if (soloNum.length > 0) partes.push(soloNum.slice(0, 2));
  if (soloNum.length > 2) partes.push(soloNum.slice(2, 4));
  if (soloNum.length > 4) partes.push(soloNum.slice(4, 8));
  return partes.join('/');
}

/**
 * Campo con label, ícono interno y validación opcional.
 * Devuelve un grupo consistente con el resto de la pantalla.
 */
function CampoTexto({
  label,
  optional,
  required,
  hint,
  error,
  icon,
  primaryColor,
  borderColor,
  backgroundColor,
  textColor,
  placeholderColor,
  ...inputProps
}: {
  label: string;
  optional?: boolean;
  required?: boolean;
  hint?: string;
  error?: string | null;
  icon?: keyof typeof Ionicons.glyphMap;
  primaryColor: string;
  borderColor: string;
  backgroundColor: string;
  textColor: string;
  placeholderColor: string;
} & React.ComponentProps<typeof TextInput>) {
  const [focused, setFocused] = useState(false);
  const borderActive = error ? '#ef4444' : focused ? primaryColor : borderColor;
  return (
    <View style={styles.inputContainer}>
      <View style={styles.labelRow}>
        <ThemedText style={styles.label}>{label}</ThemedText>
        {required ? <ThemedText style={[styles.required, { color: primaryColor }]}> *</ThemedText> : null}
        {optional ? <ThemedText style={styles.optHint}>  opcional</ThemedText> : null}
      </View>
      <View
        style={[
          styles.inputWrap,
          {
            borderColor: borderActive,
            backgroundColor,
          },
          focused && {
            shadowColor: primaryColor,
            shadowOpacity: Platform.OS === 'ios' ? 0.18 : 0.12,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 2 },
          },
        ]}
      >
        {icon ? (
          <Ionicons name={icon} size={18} color={focused ? primaryColor : '#94a3b8'} style={styles.inputIcon} />
        ) : null}
        <TextInput
          {...inputProps}
          style={[styles.inputField, { color: textColor }, inputProps.style]}
          placeholderTextColor={placeholderColor}
          onFocus={(e) => {
            setFocused(true);
            inputProps.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            inputProps.onBlur?.(e);
          }}
        />
      </View>
      {hint && !error ? <ThemedText style={styles.fieldHint}>{hint}</ThemedText> : null}
      {error ? <ThemedText style={[styles.fieldHint, { color: '#ef4444' }]}>{error}</ThemedText> : null}
    </View>
  );
}

export default function RegistroScreen() {
  const [rol, setRol] = useState<RolPublico>('cliente');
  const [nombre, setNombre] = useState('');
  const [apellidos, setApellidos] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [verPassword, setVerPassword] = useState(false);
  const [verConfirm, setVerConfirm] = useState(false);
  const [telefono, setTelefono] = useState('');
  const [dni, setDni] = useState('');
  const [fechaNac, setFechaNac] = useState('');
  const [sexo, setSexo] = useState<Sexo | null>(null);
  const [direccion, setDireccion] = useState('');
  const [ruc, setRuc] = useState('');
  const [tipoRuc, setTipoRuc] = useState<TipoRuc>('RUC20');
  const [mostrarOpcionales, setMostrarOpcionales] = useState(false);

  const colorScheme = useColorScheme();
  const backgroundColor = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const surfaceAlt = useThemeColor({}, 'surfaceAlt');
  const placeholderColor = colorScheme === 'dark' ? '#94a3b8' : '#94a3b8';
  const isDesktop = useIsDesktop();
  const { width } = useWindowDimensions();
  /** En móviles anchos / tablets verticales, ya podemos usar 2 columnas. */
  const usaDosColumnas = width >= 520;
  const router = useRouter();
  const { register, loading, error } = useAuth();

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const formOpacity = useRef(new Animated.Value(0)).current;
  const buttonOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      router.back();
      return true;
    });

    Animated.sequence([
      Animated.timing(titleOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      Animated.timing(formOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      Animated.timing(buttonOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
    ]).start();

    return () => backHandler.remove();
  }, []);

  const fechaNacIso = useMemo(() => fechaInputAIso(fechaNac), [fechaNac]);

  /** Fuerza de la contraseña (0..3) para barra visual. */
  const passwordStrength = useMemo(() => {
    if (!password) return 0;
    let score = 0;
    if (password.length >= 8) score += 1;
    if (/\d/.test(password)) score += 1;
    if (/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) score += 1;
    return score;
  }, [password]);
  const passwordStrengthLabel = ['Muy débil', 'Débil', 'Buena', 'Fuerte'][passwordStrength];
  const passwordStrengthColor = ['#ef4444', '#f59e0b', '#eab308', '#16a34a'][passwordStrength];

  const handleRegistro = async () => {
    if (!nombre.trim() || !apellidos.trim() || !email.trim() || !password || !confirmPassword) {
      Alert.alert('Datos incompletos', 'Por favor completa todos los campos obligatorios.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert('Email inválido', 'Por favor ingresa un email válido.');
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert('Contraseñas distintas', 'Las contraseñas no coinciden.');
      return;
    }

    const passwordRegex = /^(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;
    if (!passwordRegex.test(password)) {
      Alert.alert(
        'Contraseña insegura',
        'La contraseña debe tener al menos 8 caracteres, incluir un número y un símbolo.'
      );
      return;
    }

    const dniTrim = dni.trim();
    if (rol === 'paciente' && !dniTrim) {
      Alert.alert('DNI requerido', 'Como paciente, debes ingresar tu DNI para enlazar tus exámenes.');
      return;
    }
    if (dniTrim && !/^\d{6,12}$/.test(dniTrim)) {
      Alert.alert('DNI inválido', 'El DNI debe contener solo números (6 a 12 dígitos).');
      return;
    }

    if (fechaNac.trim() && !fechaNacIso) {
      Alert.alert('Fecha inválida', 'Ingresa la fecha de nacimiento en formato DD/MM/AAAA.');
      return;
    }

    if (rol === 'cliente' && ruc.trim() && !/^\d{8,15}$/.test(ruc.trim())) {
      Alert.alert('RUC inválido', 'El RUC debe contener solo números (8 a 15 dígitos).');
      return;
    }

    const nombre_usuario = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
    const nombre_completo = `${nombre.trim()} ${apellidos.trim()}`;

    try {
      await register({
        nombre_usuario,
        email: email.trim().toLowerCase(),
        password,
        nombre_completo,
        telefono: telefono.trim() || undefined,
        dni: dniTrim || undefined,
        fecha_nacimiento: fechaNacIso || undefined,
        sexo: sexo || undefined,
        direccion: direccion.trim() || undefined,
        rol,
        ...(rol === 'cliente' && ruc.trim()
          ? { ruc: ruc.trim(), tipo_ruc: tipoRuc }
          : {}),
      });
    } catch (err: any) {
      const errorMessage = err.message || 'Error al registrar usuario. Por favor intenta nuevamente.';
      Alert.alert('Error de registro', errorMessage);
    }
  };

  const errorFecha = fechaNac.length >= 10 && !fechaNacIso ? 'Fecha inválida' : null;
  const errorPassword = confirmPassword && password !== confirmPassword ? 'No coincide con la contraseña' : null;

  const renderRolCard = (
    value: RolPublico,
    icon: keyof typeof Ionicons.glyphMap,
    titulo: string,
    descripcion: string,
  ) => {
    const seleccionado = rol === value;
    return (
      <TouchableOpacity
        key={value}
        style={[
          styles.rolCard,
          {
            borderColor: seleccionado ? primaryColor : borderColor,
            backgroundColor: seleccionado ? primaryColor + '10' : cardBackground,
          },
          seleccionado && styles.rolCardSelected,
        ]}
        onPress={() => setRol(value)}
        activeOpacity={0.85}
      >
        <View
          style={[
            styles.rolCardIcon,
            { backgroundColor: seleccionado ? primaryColor : primaryColor + '15' },
          ]}
        >
          <Ionicons name={icon} size={22} color={seleccionado ? '#fff' : primaryColor} />
        </View>
        <View style={styles.rolCardBody}>
          <ThemedText style={[styles.rolCardTitle, seleccionado && { color: primaryColor }]}>{titulo}</ThemedText>
          <ThemedText style={styles.rolCardDesc}>{descripcion}</ThemedText>
        </View>
        <View
          style={[
            styles.rolCardCheck,
            { borderColor: seleccionado ? primaryColor : borderColor, backgroundColor: seleccionado ? primaryColor : 'transparent' },
          ]}
        >
          {seleccionado ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
        </View>
      </TouchableOpacity>
    );
  };

  const renderSegmentedChip = (
    sel: boolean,
    onPress: () => void,
    label: string,
    icon?: keyof typeof Ionicons.glyphMap,
  ) => (
    <TouchableOpacity
      style={[
        styles.segChip,
        {
          borderColor: sel ? primaryColor : borderColor,
          backgroundColor: sel ? primaryColor + '14' : 'transparent',
        },
      ]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      {icon ? <Ionicons name={icon} size={15} color={sel ? primaryColor : '#64748b'} /> : null}
      <ThemedText style={[styles.segChipText, sel && { color: primaryColor, fontWeight: '700' }]}>{label}</ThemedText>
    </TouchableOpacity>
  );

  /** Card visual para una sección del formulario. */
  const renderSection = (
    icono: keyof typeof Ionicons.glyphMap,
    titulo: string,
    subtitulo: string,
    children: React.ReactNode,
  ) => (
    <View style={[styles.section, { backgroundColor: cardBackground, borderColor: borderColor }]}>
      <View style={styles.sectionHeader}>
        <View style={[styles.sectionHeaderIcon, { backgroundColor: primaryColor + '14' }]}>
          <Ionicons name={icono} size={18} color={primaryColor} />
        </View>
        <View style={styles.sectionHeaderText}>
          <ThemedText style={styles.sectionTitle}>{titulo}</ThemedText>
          <ThemedText style={styles.sectionSubtitle}>{subtitulo}</ThemedText>
        </View>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );

  /** Hero (gradiente). En mobile va arriba; en desktop como panel lateral. */
  const heroPanel = (
    <Animated.View style={[{ opacity: titleOpacity }, isDesktop && styles.heroSlot]}>
      <LinearGradient
        colors={[primaryColor, primaryColor + 'CC', accentColor + '60']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.hero, isDesktop && styles.heroDesktop]}
      >
        {/* Orbes decorativos */}
        <View style={[styles.orb, styles.orbA]} pointerEvents="none" />
        <View style={[styles.orb, styles.orbB]} pointerEvents="none" />

        {!isDesktop ? (
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backButton}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
        ) : null}
        <View style={[styles.heroContent, isDesktop && styles.heroContentDesktop]}>
          <View style={[styles.heroIconWrap, isDesktop && styles.heroIconWrapDesktop]}>
            <Ionicons name="person-add" size={isDesktop ? 40 : 30} color="#fff" />
          </View>
          <ThemedText type="title" style={[styles.heroTitle, isDesktop && styles.heroTitleDesktop]}>
            Crear cuenta
          </ThemedText>
          <ThemedText style={[styles.heroSubtitle, isDesktop && styles.heroSubtitleDesktop]}>
            Únete a TuSalud en unos segundos
          </ThemedText>

          {isDesktop ? (
            <>
              <View style={styles.heroDivider} />
              <View style={styles.heroFooter}>
                <ThemedText style={styles.heroFooterText}>¿Ya tienes cuenta?</ThemedText>
                <TouchableOpacity onPress={() => router.back()} activeOpacity={0.85}>
                  <ThemedText style={styles.heroFooterLink}>Inicia sesión</ThemedText>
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
                onPress={() => router.back()}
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
            <Animated.View style={[styles.formStack, { opacity: formOpacity }]}>
              {/* Selector de rol */}
              <View style={[styles.rolWrap, { backgroundColor: cardBackground, borderColor }]}>
                <View style={styles.rolHeader}>
                  <ThemedText style={styles.rolHeaderTitle}>¿Cómo te identificas?</ThemedText>
                  <ThemedText style={styles.rolHeaderHint}>Puedes cambiar luego desde tu perfil</ThemedText>
                </View>
                <View style={[styles.rolRow, !usaDosColumnas && styles.rolRowStacked]}>
                  {renderRolCard('cliente', 'business', 'Cliente / Empresa', 'Solicito EMOs para mi personal.')}
                  {renderRolCard('paciente', 'medkit', 'Paciente', 'Me realizo exámenes ocupacionales.')}
                </View>
              </View>

              {/* Datos de cuenta */}
              {renderSection(
                'mail-outline',
                'Datos de cuenta',
                'Lo que usarás para iniciar sesión',
                <>
                  <View style={[styles.gridRow, !usaDosColumnas && styles.gridRowStacked]}>
                    <View style={styles.gridCol}>
                      <CampoTexto
                        label="Nombres"
                        required
                        icon="person-outline"
                        placeholder="Ej. Juan"
                        value={nombre}
                        onChangeText={setNombre}
                        autoCapitalize="words"
                        primaryColor={primaryColor}
                        borderColor={borderColor}
                        backgroundColor={backgroundColor}
                        textColor={textColor}
                        placeholderColor={placeholderColor}
                      />
                    </View>
                    <View style={styles.gridCol}>
                      <CampoTexto
                        label="Apellidos"
                        required
                        icon="people-outline"
                        placeholder="Ej. Pérez García"
                        value={apellidos}
                        onChangeText={setApellidos}
                        autoCapitalize="words"
                        primaryColor={primaryColor}
                        borderColor={borderColor}
                        backgroundColor={backgroundColor}
                        textColor={textColor}
                        placeholderColor={placeholderColor}
                      />
                    </View>
                  </View>

                  <CampoTexto
                    label="Correo electrónico"
                    required
                    icon="mail-outline"
                    placeholder="tu@email.com"
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    primaryColor={primaryColor}
                    borderColor={borderColor}
                    backgroundColor={backgroundColor}
                    textColor={textColor}
                    placeholderColor={placeholderColor}
                  />

                  <View style={[styles.gridRow, !usaDosColumnas && styles.gridRowStacked]}>
                    <View style={styles.gridCol}>
                      <View style={styles.inputContainer}>
                        <View style={styles.labelRow}>
                          <ThemedText style={styles.label}>Contraseña</ThemedText>
                          <ThemedText style={[styles.required, { color: primaryColor }]}> *</ThemedText>
                        </View>
                        <View
                          style={[
                            styles.inputWrap,
                            { borderColor, backgroundColor },
                          ]}
                        >
                          <Ionicons name="lock-closed-outline" size={18} color="#94a3b8" style={styles.inputIcon} />
                          <TextInput
                            style={[styles.inputField, { color: textColor }]}
                            placeholder="Mínimo 8 caracteres"
                            placeholderTextColor={placeholderColor}
                            value={password}
                            onChangeText={setPassword}
                            secureTextEntry={!verPassword}
                            autoCapitalize="none"
                            autoComplete="password-new"
                          />
                          <TouchableOpacity
                            onPress={() => setVerPassword((v) => !v)}
                            style={styles.inputTrailingBtn}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          >
                            <Ionicons name={verPassword ? 'eye-off-outline' : 'eye-outline'} size={18} color="#64748b" />
                          </TouchableOpacity>
                        </View>
                        {password ? (
                          <View style={styles.strengthRow}>
                            <View style={styles.strengthBar}>
                              {[0, 1, 2].map((i) => (
                                <View
                                  key={i}
                                  style={[
                                    styles.strengthSeg,
                                    {
                                      backgroundColor: i < passwordStrength ? passwordStrengthColor : borderColor + '60',
                                    },
                                  ]}
                                />
                              ))}
                            </View>
                            <ThemedText style={[styles.strengthLabel, { color: passwordStrengthColor }]}>
                              {passwordStrengthLabel}
                            </ThemedText>
                          </View>
                        ) : (
                          <ThemedText style={styles.fieldHint}>Mín. 8 caracteres, un número y un símbolo.</ThemedText>
                        )}
                      </View>
                    </View>
                    <View style={styles.gridCol}>
                      <View style={styles.inputContainer}>
                        <View style={styles.labelRow}>
                          <ThemedText style={styles.label}>Confirmar contraseña</ThemedText>
                          <ThemedText style={[styles.required, { color: primaryColor }]}> *</ThemedText>
                        </View>
                        <View
                          style={[
                            styles.inputWrap,
                            { borderColor: errorPassword ? '#ef4444' : borderColor, backgroundColor },
                          ]}
                        >
                          <Ionicons name="lock-closed-outline" size={18} color="#94a3b8" style={styles.inputIcon} />
                          <TextInput
                            style={[styles.inputField, { color: textColor }]}
                            placeholder="Repite la contraseña"
                            placeholderTextColor={placeholderColor}
                            value={confirmPassword}
                            onChangeText={setConfirmPassword}
                            secureTextEntry={!verConfirm}
                            autoCapitalize="none"
                            autoComplete="password-new"
                          />
                          <TouchableOpacity
                            onPress={() => setVerConfirm((v) => !v)}
                            style={styles.inputTrailingBtn}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          >
                            <Ionicons name={verConfirm ? 'eye-off-outline' : 'eye-outline'} size={18} color="#64748b" />
                          </TouchableOpacity>
                        </View>
                        {errorPassword ? (
                          <ThemedText style={[styles.fieldHint, { color: '#ef4444' }]}>{errorPassword}</ThemedText>
                        ) : null}
                      </View>
                    </View>
                  </View>
                </>,
              )}

              {/* Datos personales */}
              {renderSection(
                'id-card-outline',
                'Datos personales',
                rol === 'paciente'
                  ? 'El DNI es obligatorio para enlazar tus exámenes'
                  : 'Útil para emisión de comprobantes y contacto',
                <>
                  <View style={[styles.gridRow, !usaDosColumnas && styles.gridRowStacked]}>
                    <View style={styles.gridCol}>
                      <CampoTexto
                        label="DNI"
                        required={rol === 'paciente'}
                        optional={rol !== 'paciente'}
                        icon="id-card-outline"
                        placeholder="12345678"
                        value={dni}
                        onChangeText={(t) => setDni(t.replace(/\D/g, '').slice(0, 12))}
                        keyboardType="number-pad"
                        autoCapitalize="none"
                        hint={rol === 'paciente' ? 'Lo usaremos para vincularte a tu pedido.' : undefined}
                        primaryColor={primaryColor}
                        borderColor={borderColor}
                        backgroundColor={backgroundColor}
                        textColor={textColor}
                        placeholderColor={placeholderColor}
                      />
                    </View>
                    <View style={styles.gridCol}>
                      <CampoTexto
                        label="Teléfono"
                        optional
                        icon="call-outline"
                        placeholder="987 654 321"
                        value={telefono}
                        onChangeText={setTelefono}
                        keyboardType="phone-pad"
                        autoCapitalize="none"
                        primaryColor={primaryColor}
                        borderColor={borderColor}
                        backgroundColor={backgroundColor}
                        textColor={textColor}
                        placeholderColor={placeholderColor}
                      />
                    </View>
                  </View>

                  <TouchableOpacity
                    style={[styles.toggleOpcionales, { borderColor: primaryColor + '40', backgroundColor: surfaceAlt + '30' }]}
                    onPress={() => setMostrarOpcionales((v) => !v)}
                    activeOpacity={0.85}
                  >
                    <Ionicons
                      name={mostrarOpcionales ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={primaryColor}
                    />
                    <ThemedText style={[styles.toggleOpcionalesText, { color: primaryColor }]}>
                      {mostrarOpcionales ? 'Ocultar datos adicionales' : 'Agregar más datos (opcional)'}
                    </ThemedText>
                  </TouchableOpacity>

                  {mostrarOpcionales ? (
                    <View style={styles.opcionalesGroup}>
                      <View style={[styles.gridRow, !usaDosColumnas && styles.gridRowStacked]}>
                        <View style={styles.gridCol}>
                          <CampoTexto
                            label="Fecha de nacimiento"
                            optional
                            icon="calendar-outline"
                            placeholder="DD/MM/AAAA"
                            value={fechaNac}
                            onChangeText={(t) => setFechaNac(formatearFechaInput(t))}
                            keyboardType="number-pad"
                            autoCapitalize="none"
                            maxLength={10}
                            error={errorFecha}
                            primaryColor={primaryColor}
                            borderColor={borderColor}
                            backgroundColor={backgroundColor}
                            textColor={textColor}
                            placeholderColor={placeholderColor}
                          />
                        </View>
                        <View style={styles.gridCol}>
                          <View style={styles.inputContainer}>
                            <View style={styles.labelRow}>
                              <ThemedText style={styles.label}>Sexo</ThemedText>
                              <ThemedText style={styles.optHint}>  opcional</ThemedText>
                            </View>
                            <View style={styles.segRow}>
                              {renderSegmentedChip(
                                sexo === 'HOMBRE',
                                () => setSexo((p) => (p === 'HOMBRE' ? null : 'HOMBRE')),
                                'Hombre',
                                'male',
                              )}
                              {renderSegmentedChip(
                                sexo === 'MUJER',
                                () => setSexo((p) => (p === 'MUJER' ? null : 'MUJER')),
                                'Mujer',
                                'female',
                              )}
                            </View>
                          </View>
                        </View>
                      </View>

                      <CampoTexto
                        label="Dirección"
                        optional
                        icon="location-outline"
                        placeholder="Av. Principal 123, distrito"
                        value={direccion}
                        onChangeText={setDireccion}
                        multiline
                        numberOfLines={2}
                        style={styles.inputMultilineExtra}
                        primaryColor={primaryColor}
                        borderColor={borderColor}
                        backgroundColor={backgroundColor}
                        textColor={textColor}
                        placeholderColor={placeholderColor}
                      />
                    </View>
                  ) : null}
                </>,
              )}

              {/* Datos de empresa (solo cliente) */}
              {rol === 'cliente'
                ? renderSection(
                    'briefcase-outline',
                    'Datos de empresa',
                    'Si la empresa ya está registrada, te enlazaremos automáticamente',
                    <>
                      <CampoTexto
                        label="RUC"
                        optional
                        icon="business-outline"
                        placeholder="20123456789"
                        value={ruc}
                        onChangeText={(t) => setRuc(t.replace(/\D/g, '').slice(0, 15))}
                        keyboardType="number-pad"
                        autoCapitalize="none"
                        primaryColor={primaryColor}
                        borderColor={borderColor}
                        backgroundColor={backgroundColor}
                        textColor={textColor}
                        placeholderColor={placeholderColor}
                      />

                      {ruc.trim().length > 0 ? (
                        <View style={styles.inputContainer}>
                          <View style={styles.labelRow}>
                            <ThemedText style={styles.label}>Tipo de RUC</ThemedText>
                          </View>
                          <View style={styles.segRow}>
                            {renderSegmentedChip(tipoRuc === 'RUC20', () => setTipoRuc('RUC20'), 'RUC 20')}
                            {renderSegmentedChip(tipoRuc === 'RUC10', () => setTipoRuc('RUC10'), 'RUC 10')}
                            {renderSegmentedChip(tipoRuc === 'NINGUNO', () => setTipoRuc('NINGUNO'), 'Otro')}
                          </View>
                        </View>
                      ) : null}
                    </>,
                  )
                : null}

              {error && (
                <View style={styles.errorContainer}>
                  <Ionicons name="alert-circle" size={20} color="#dc2626" />
                  <ThemedText style={styles.errorText}>{error}</ThemedText>
                </View>
              )}
            </Animated.View>

            <Animated.View style={{ opacity: buttonOpacity }}>
              <TouchableOpacity
                style={[
                  styles.registerButton,
                  { backgroundColor: primaryColor },
                  loading && styles.registerButtonDisabled,
                ]}
                onPress={handleRegistro}
                activeOpacity={0.85}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <ActivityIndicator size="small" color="#fff" />
                    <ThemedText style={styles.registerButtonText}>Creando cuenta...</ThemedText>
                  </>
                ) : (
                  <>
                    <ThemedText style={styles.registerButtonText}>Crear cuenta</ThemedText>
                    <Ionicons name="arrow-forward" size={20} color="#fff" />
                  </>
                )}
              </TouchableOpacity>

              {!isDesktop ? (
                <View style={styles.loginContainer}>
                  <ThemedText style={styles.loginText}>¿Ya tienes una cuenta? </ThemedText>
                  <TouchableOpacity onPress={() => router.back()} activeOpacity={0.7}>
                    <ThemedText style={[styles.loginLink, { color: primaryColor }]}>Inicia sesión</ThemedText>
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

  /* Shell (mobile = stacked, desktop = 2 columnas) */
  shell: {
    width: '100%',
  },
  shellDesktop: {
    width: '100%',
    maxWidth: 1080,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 28,
  },

  /* Hero slot (columna izquierda en desktop) */
  heroSlot: {
    width: 380,
    flexShrink: 0,
    position: 'sticky' as any,
    top: 32,
  },

  /* Hero */
  headerWrapDesktop: {
    width: '100%',
    maxWidth: 720,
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
    marginBottom: 0,
    alignItems: 'flex-start',
    minHeight: 420,
  },
  heroContent: {
    width: '100%',
    alignItems: 'center',
    zIndex: 1,
  },
  heroContentDesktop: {
    alignItems: 'flex-start',
    flex: 1,
  },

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

  /* Badge superior (desktop) */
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
  backButton: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 24,
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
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
  backPillText: {
    fontSize: 13.5,
    fontWeight: '600',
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
    marginBottom: 4,
  },
  heroTitleDesktop: {
    fontSize: 36,
    textAlign: 'left',
    lineHeight: 42,
    fontWeight: '800',
  },
  heroSubtitleDesktop: {
    fontSize: 15,
    textAlign: 'left',
    lineHeight: 21,
  },

  /* Benefits (desktop) */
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
  benefitText: {
    flex: 1,
    paddingTop: 2,
  },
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

  heroSubtitle: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 14,
    textAlign: 'center',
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
    maxWidth: 640,
    paddingHorizontal: 0,
    paddingTop: 0,
  },
  formStack: {
    gap: 16,
  },

  /* Rol selector */
  rolWrap: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 14,
    shadowColor: '#0f172a',
    shadowOpacity: Platform.OS === 'ios' ? 0.06 : 0.04,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  rolHeader: { gap: 4 },
  rolHeaderTitle: { fontSize: 15, fontWeight: '700' },
  rolHeaderHint: { fontSize: 12, opacity: 0.6 },
  rolRow: {
    flexDirection: 'row',
    gap: 10,
  },
  rolRowStacked: {
    flexDirection: 'column',
  },
  rolCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    minHeight: 76,
  },
  rolCardSelected: {
    shadowColor: '#0f172a',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  rolCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rolCardBody: { flex: 1, gap: 2 },
  rolCardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  rolCardDesc: {
    fontSize: 12,
    opacity: 0.7,
    lineHeight: 16,
  },
  rolCardCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Sections */
  section: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 14,
    shadowColor: '#0f172a',
    shadowOpacity: Platform.OS === 'ios' ? 0.06 : 0.04,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sectionHeaderIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeaderText: { flex: 1, gap: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  sectionSubtitle: { fontSize: 12, opacity: 0.65, lineHeight: 16 },
  sectionBody: { gap: 14 },

  /* Inputs */
  inputContainer: { gap: 8 },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  required: {
    fontSize: 13,
    fontWeight: '700',
  },
  optHint: {
    fontSize: 11,
    opacity: 0.5,
    fontWeight: '500',
  },
  fieldHint: {
    fontSize: 12,
    opacity: 0.7,
    lineHeight: 16,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 50,
  },
  inputIcon: {
    marginRight: 8,
  },
  inputField: {
    flex: 1,
    fontSize: 15,
    paddingVertical: Platform.OS === 'ios' ? 14 : 10,
    // Quitar outline en web
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  inputMultilineExtra: {
    minHeight: 64,
    paddingTop: 10,
    paddingBottom: 10,
    textAlignVertical: 'top',
  },
  inputTrailingBtn: {
    paddingHorizontal: 4,
    paddingVertical: 4,
    marginLeft: 4,
  },
  /* Password strength */
  strengthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  strengthBar: {
    flex: 1,
    flexDirection: 'row',
    gap: 4,
  },
  strengthSeg: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  strengthLabel: {
    fontSize: 11,
    fontWeight: '700',
    minWidth: 60,
    textAlign: 'right',
  },

  /* Grid */
  gridRow: {
    flexDirection: 'row',
    gap: 14,
  },
  gridRowStacked: {
    flexDirection: 'column',
    gap: 14,
  },
  gridCol: { flex: 1 },

  /* Toggle opcionales */
  toggleOpcionales: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.2,
    borderStyle: 'dashed',
  },
  toggleOpcionalesText: {
    fontSize: 13,
    fontWeight: '600',
  },
  opcionalesGroup: {
    gap: 14,
  },

  /* Segmented */
  segRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  segChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderRadius: 999,
  },
  segChipText: {
    fontSize: 13,
    fontWeight: '600',
  },

  /* Submit */
  registerButton: {
    height: 54,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    flexDirection: 'row',
    gap: 10,
    shadowColor: '#0f172a',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  registerButtonText: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  registerButtonDisabled: { opacity: 0.6 },

  loginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
    paddingBottom: 8,
  },
  loginText: {
    fontSize: 14,
    opacity: 0.7,
  },
  loginLink: {
    fontSize: 14,
    fontWeight: '700',
  },

  /* Error */
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#dc2626',
  },
});
