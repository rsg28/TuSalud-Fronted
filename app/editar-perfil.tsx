import { useCallback, useState } from 'react';
import { StyleSheet, View, TextInput, TouchableOpacity, ActivityIndicator, Alert, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useUser } from '@/contexts/UserContext';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function EditarPerfilScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const inputSurface = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const { user, setUser } = useUser();

  const [nombreCompleto, setNombreCompleto] = useState(user?.nombre_completo ?? '');
  const [telefono, setTelefono] = useState(user?.telefono ?? '');
  const [guardando, setGuardando] = useState(false);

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

  const sectionSurface = {
    borderColor: primaryColor + '25',
    backgroundColor: cardBackground,
    borderLeftWidth: 4,
    borderLeftColor: primaryColor,
  };

  return (
    <TuSaludScreenShell
      title="Editar perfil"
      onBack={() => router.back()}
      maxContentWidth={960}
      keyboardAvoiding
      keyboardVerticalOffset={Platform.OS === 'ios' ? 80 : 0}
      contentContainerStyle={styles.contentBottom}
    >
      <View style={[styles.section, sectionSurface, styles.sectionElevated]}>
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Datos personales</ThemedText>

        <ThemedText style={styles.label}>Nombre completo</ThemedText>
        <TextInput
          style={[
            styles.input,
            { borderColor: primaryColor + '40', color: '#1a1a1a', backgroundColor: inputSurface },
            styles.inputRaised,
          ]}
          value={nombreCompleto}
          onChangeText={setNombreCompleto}
          placeholder="Ej. Juan Pérez"
          placeholderTextColor="#888"
          autoCapitalize="words"
        />

        <ThemedText style={styles.label}>Correo electrónico</ThemedText>
        <TextInput
          style={[
            styles.input,
            styles.inputDisabled,
            { borderColor: primaryColor + '20', backgroundColor: inputSurface },
            styles.inputRaised,
          ]}
          value={user?.email ?? ''}
          editable={false}
          placeholderTextColor="#888"
        />
        <ThemedText style={styles.hint}>El correo no se puede modificar aquí.</ThemedText>

        <ThemedText style={styles.label}>Teléfono</ThemedText>
        <TextInput
          style={[
            styles.input,
            { borderColor: primaryColor + '40', color: '#1a1a1a', backgroundColor: inputSurface },
            styles.inputRaised,
          ]}
          value={telefono}
          onChangeText={setTelefono}
          placeholder="Ej. 999 888 777"
          placeholderTextColor="#888"
          keyboardType="phone-pad"
        />

        <TouchableOpacity
          style={[
            styles.btnGuardar,
            { backgroundColor: primaryColor },
            !guardando && styles.btnGuardarElevated,
          ]}
          onPress={handleGuardar}
          disabled={guardando}
        >
          {guardando ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={22} color="#fff" />
              <ThemedText style={styles.btnGuardarText}>Guardar cambios</ThemedText>
            </>
          )}
        </TouchableOpacity>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  contentBottom: { paddingBottom: 40 },
  section: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
  },
  sectionElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 16, letterSpacing: 0.2 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 6 },
  input: {
    borderWidth: 1.5,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    marginBottom: 14,
  },
  inputRaised: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  inputDisabled: { opacity: 0.9 },
  hint: { fontSize: 12, opacity: 0.7, marginTop: -8, marginBottom: 14 },
  btnGuardar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 11,
    marginTop: 8,
  },
  btnGuardarElevated: {
    shadowColor: '#0c4a6e',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  btnGuardarText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
