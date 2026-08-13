/**
 * editar-perfil.tsx
 * Pantalla "Editar mi perfil": nombre completo, correo (solo lectura) y
 * teléfono. Estilo de tarjeta heroica + secciones claras, consistente con el
 * resto de pantallas internas.
 */
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useUser } from '@/contexts/UserContext';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

/* ─────────────────────────────────── helpers ────────────────────────────── */

function obtenerIniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function etiquetaRol(rol: string | undefined | null): string {
  switch ((rol ?? '').toUpperCase()) {
    case 'MANAGER':
      return 'Manager';
    case 'VENDEDOR':
      return 'Vendedor';
    case 'CLIENTE':
      return 'Cliente';
    case 'ADMIN':
      return 'Administrador';
    default:
      return rol ?? 'Usuario';
  }
}

/* ═════════════════════════════════════════════════════════════════════════
 * Pantalla
 * ═════════════════════════════════════════════════════════════════════════ */

export default function EditarPerfilScreen() {
  const router = useRouter();
  const cs = useColorScheme();
  const isDark = cs === 'dark';

  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderSoft = useThemeColor({ light: '#e8edf2', dark: '#2d3748' }, 'border');
  const subText = isDark ? '#94a3b8' : '#64748b';
  const inputBg = isDark ? '#0f172a' : '#fbfdff';
  const inputText = isDark ? '#f1f5f9' : '#0f172a';

  const { user, setUser } = useUser();

  const [nombreCompleto, setNombreCompleto] = useState(user?.nombre_completo ?? '');
  const [telefono, setTelefono] = useState(user?.telefono ?? '');
  const [guardando, setGuardando] = useState(false);

  const iniciales = useMemo(
    () => obtenerIniciales(nombreCompleto || user?.nombre_completo || user?.email || '?'),
    [nombreCompleto, user]
  );
  const rolLabel = useMemo(() => etiquetaRol(user?.rol), [user?.rol]);

  /** Detecta si hay cambios pendientes para habilitar el botón solo cuando aplica. */
  const tieneCambios =
    (nombreCompleto ?? '').trim() !== (user?.nombre_completo ?? '').trim() ||
    (telefono ?? '').trim() !== (user?.telefono ?? '').trim();

  const handleGuardar = useCallback(async () => {
    if (!user) return;
    const nombre = nombreCompleto.trim();
    if (!nombre) {
      Alert.alert('Datos incompletos', 'El nombre completo es obligatorio.');
      return;
    }
    setGuardando(true);
    try {
      setUser({
        ...user,
        nombre_completo: nombre,
        telefono: telefono.trim() || undefined,
      });
      Alert.alert('Listo', 'Tu perfil se actualizó correctamente.');
      router.back();
    } catch {
      Alert.alert('Error', 'No se pudo guardar. Intenta de nuevo.');
    } finally {
      setGuardando(false);
    }
  }, [user, nombreCompleto, telefono, setUser, router]);

  return (
    <TuSaludScreenShell
      title="Editar perfil"
      onBack={() => router.back()}
      maxContentWidth={760}
      keyboardAvoiding
      keyboardVerticalOffset={Platform.OS === 'ios' ? 80 : 0}
      contentContainerStyle={styles.content}
    >
      {/* ── Tarjeta hero: avatar + identidad ──────────────────────────────── */}
      <View
        style={[
          styles.heroCard,
          { backgroundColor: cardBackground, borderColor: primaryColor + '30' },
        ]}
      >
        <LinearGradient
          colors={
            isDark
              ? [primaryColor + '28', primaryColor + '08']
              : [primaryColor + '18', primaryColor + '04']
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroGradient}
        >
          <LinearGradient
            colors={[primaryColor, accentColor]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.avatar}
          >
            <ThemedText style={styles.avatarText}>{iniciales}</ThemedText>
          </LinearGradient>

          <View style={styles.heroBody}>
            <ThemedText style={styles.heroName} numberOfLines={2}>
              {user?.nombre_completo || 'Sin nombre'}
            </ThemedText>
            <ThemedText style={[styles.heroEmail, { color: subText }]} numberOfLines={1}>
              {user?.email ?? ''}
            </ThemedText>
            <View style={[styles.rolPill, { backgroundColor: primaryColor + '15', borderColor: primaryColor + '40' }]}>
              <Ionicons name="shield-checkmark-outline" size={11} color={primaryColor} />
              <ThemedText style={[styles.rolPillText, { color: primaryColor }]}>{rolLabel}</ThemedText>
            </View>
          </View>
        </LinearGradient>
      </View>

      {/* ── Sección: Datos personales ─────────────────────────────────────── */}
      <View style={[styles.section, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIcon, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="person-outline" size={16} color={primaryColor} />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.sectionTitle}>Datos personales</ThemedText>
            <ThemedText style={[styles.sectionDesc, { color: subText }]}>
              Información de contacto que aparecerá en tus pedidos y cotizaciones.
            </ThemedText>
          </View>
        </View>

        {/* Nombre */}
        <View style={styles.field}>
          <View style={styles.fieldLabelRow}>
            <ThemedText style={styles.fieldLabel}>Nombre completo</ThemedText>
            <ThemedText style={[styles.fieldRequired, { color: '#dc2626' }]}>· requerido</ThemedText>
          </View>
          <View
            style={[
              styles.inputWrap,
              {
                borderColor: nombreCompleto.trim() ? primaryColor + '55' : borderSoft,
                backgroundColor: inputBg,
              },
            ]}
          >
            <Ionicons name="person-circle-outline" size={18} color={subText} />
            <TextInput
              style={[styles.input, { color: inputText }]}
              value={nombreCompleto}
              onChangeText={setNombreCompleto}
              placeholder="Ej. Juan Pérez"
              placeholderTextColor={subText}
              autoCapitalize="words"
            />
          </View>
        </View>

        {/* Email (solo lectura) */}
        <View style={styles.field}>
          <ThemedText style={styles.fieldLabel}>Correo electrónico</ThemedText>
          <View
            style={[
              styles.inputWrap,
              styles.inputWrapDisabled,
              { borderColor: borderSoft, backgroundColor: isDark ? '#0b1220' : '#f1f5f9' },
            ]}
          >
            <Ionicons name="mail-outline" size={18} color={subText} />
            <TextInput
              style={[styles.input, { color: subText }]}
              value={user?.email ?? ''}
              editable={false}
              selectTextOnFocus={false}
            />
            <Ionicons name="lock-closed-outline" size={14} color={subText} />
          </View>
          <ThemedText style={[styles.fieldHint, { color: subText }]}>
            El correo no se puede modificar desde aquí.
          </ThemedText>
        </View>

        {/* Teléfono */}
        <View style={styles.field}>
          <ThemedText style={styles.fieldLabel}>Teléfono</ThemedText>
          <View
            style={[
              styles.inputWrap,
              {
                borderColor: telefono.trim() ? primaryColor + '55' : borderSoft,
                backgroundColor: inputBg,
              },
            ]}
          >
            <Ionicons name="call-outline" size={18} color={subText} />
            <TextInput
              style={[styles.input, { color: inputText }]}
              value={telefono}
              onChangeText={setTelefono}
              placeholder="Ej. 999 888 777"
              placeholderTextColor={subText}
              keyboardType="phone-pad"
            />
          </View>
          {/*
            Aviso específico para vendedores que aún no tienen teléfono guardado.
            Si no lo cargan, las solicitudes de aprobación llegan al fallback del
            manager (WHATSAPP_MANAGER_FALLBACK_PHONE) en lugar de a su cel.
          */}
          {(user?.rol === 'vendedor' || user?.rol === 'manager') &&
          !String(user?.telefono ?? '').trim() ? (
            <View
              style={[
                styles.warnBox,
                {
                  borderColor: '#f59e0b80',
                  backgroundColor: isDark ? '#3b2a0c' : '#fffbeb',
                },
              ]}
            >
              <Ionicons name="logo-whatsapp" size={16} color="#25D366" />
              <ThemedText style={[styles.warnText, { color: isDark ? '#fde68a' : '#92400e' }]}>
                Completa tu teléfono para recibir las solicitudes de aprobación de cotización por
                WhatsApp. Sin él, las solicitudes irán a tu manager.
              </ThemedText>
            </View>
          ) : null}
        </View>
      </View>

      {/* ── Acciones ─────────────────────────────────────────────────────── */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.btnGhost, { borderColor: borderSoft }]}
          onPress={() => router.back()}
          disabled={guardando}
          activeOpacity={0.85}
        >
          <ThemedText style={[styles.btnGhostText, { color: subText }]}>Cancelar</ThemedText>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.btnPrimary,
            { backgroundColor: primaryColor },
            (!tieneCambios || guardando) && styles.btnPrimaryDisabled,
          ]}
          onPress={handleGuardar}
          disabled={guardando || !tieneCambios}
          activeOpacity={0.85}
        >
          {guardando ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
              <ThemedText style={styles.btnPrimaryText}>Guardar cambios</ThemedText>
            </>
          )}
        </TouchableOpacity>
      </View>
    </TuSaludScreenShell>
  );
}

/* ─────────────────────────────────── styles ─────────────────────────────── */

const styles = StyleSheet.create({
  content: { paddingBottom: 40, gap: 14 },

  /* Hero */
  heroCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 12 },
      android: { elevation: 2 },
      default: {},
    }),
  },
  heroGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.16, shadowRadius: 8 },
      android: { elevation: 3 },
      default: {},
    }),
  },
  avatarText: { fontSize: 22, fontWeight: '800', color: '#fff', letterSpacing: 0.5 },
  heroBody: { flex: 1, minWidth: 0, gap: 4 },
  heroName: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  heroEmail: { fontSize: 13, opacity: 0.8 },
  rolPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 6,
  },
  rolPillText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },

  /* Sections */
  section: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 14,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.04, shadowRadius: 10 },
      android: { elevation: 1 },
      default: {},
    }),
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
  sectionIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.2 },
  sectionDesc: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },

  /* Field */
  field: { gap: 6 },
  fieldLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fieldLabel: { fontSize: 13, fontWeight: '700', letterSpacing: 0.1 },
  fieldRequired: { fontSize: 11, fontWeight: '700' },
  fieldHint: { fontSize: 12, marginTop: -2 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1.5,
  },
  inputWrapDisabled: { opacity: 0.85 },
  input: { flex: 1, fontSize: 15, paddingVertical: 2 },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 4,
  },
  warnText: { fontSize: 12, lineHeight: 16, flex: 1 },

  /* Actions */
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  btnGhost: {
    flex: 1,
    height: 48,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnGhostText: { fontSize: 14, fontWeight: '700' },
  btnPrimary: {
    flex: 2,
    height: 48,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    ...Platform.select({
      ios: { shadowColor: '#0c4a6e', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 6 },
      android: { elevation: 3 },
      default: {},
    }),
  },
  btnPrimaryDisabled: { opacity: 0.5 },
  btnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
