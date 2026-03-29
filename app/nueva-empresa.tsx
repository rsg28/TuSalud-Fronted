import { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TextInput,
  Alert,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { router } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useEmpresas } from '@/hooks/useEmpresas';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function NuevaEmpresaScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const inputSurface = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const { createEmpresa } = useEmpresas();

  const [razon_social, setRazonSocial] = useState('');
  const [ruc, setRuc] = useState('');
  const [direccion, setDireccion] = useState('');
  const [contacto, setContacto] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCrear = useCallback(async () => {
    setErrorMsg(null);
    const razon = razon_social.trim();
    if (!razon) {
      setErrorMsg('Ingresa la razón social de la empresa.');
      if (typeof Alert !== 'undefined' && Alert.alert) {
        Alert.alert('Campo requerido', 'Ingresa la razón social de la empresa.');
      }
      return;
    }
    if (ruc.trim() && ruc.trim().length !== 11) {
      setErrorMsg('El RUC debe tener 11 dígitos.');
      if (typeof Alert !== 'undefined' && Alert.alert) {
        Alert.alert('RUC inválido', 'El RUC debe tener 11 dígitos.');
      }
      return;
    }
    setLoading(true);
    try {
      await createEmpresa({
        razon_social: razon,
        ruc: ruc.trim() || undefined,
        direccion: direccion.trim() || undefined,
        contacto: contacto.trim() || undefined,
      });
      if (typeof Alert !== 'undefined' && Alert.alert) {
        Alert.alert('Listo', 'Empresa registrada. Ya puedes usarla en tus pedidos.');
      }
      router.back();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al crear la empresa';
      setErrorMsg(msg);
      if (typeof Alert !== 'undefined' && Alert.alert) {
        Alert.alert('Error', msg);
      }
    } finally {
      setLoading(false);
    }
  }, [razon_social, ruc, direccion, contacto, createEmpresa]);

  const sectionSurface = {
    borderColor: primaryColor + '25',
    backgroundColor: cardBackground,
    borderLeftWidth: 4,
    borderLeftColor: primaryColor,
  };

  return (
    <TuSaludScreenShell
      title="Añadir empresa"
      onBack={() => router.back()}
      keyboardAvoiding
      contentContainerStyle={styles.scrollContent}
    >
      <ThemedText style={styles.hint}>
        Registra una empresa para asociarla a tu cuenta y usarla en tus pedidos. Puedes tener varias.
      </ThemedText>

      <View style={[styles.fieldCard, sectionSurface, styles.cardElevated]}>
        <View style={styles.field}>
          <ThemedText style={styles.label}>Razón social *</ThemedText>
          <TextInput
            style={[
              styles.input,
              { borderColor: primaryColor + '50', backgroundColor: inputSurface },
              styles.inputRaised,
            ]}
            value={razon_social}
            onChangeText={setRazonSocial}
            placeholder="Ej: Mi Empresa SAC"
            placeholderTextColor="rgba(0,0,0,0.4)"
            autoCapitalize="words"
          />
        </View>

        <View style={styles.field}>
          <ThemedText style={styles.label}>RUC (11 dígitos, opcional)</ThemedText>
          <TextInput
            style={[
              styles.input,
              { borderColor: primaryColor + '50', backgroundColor: inputSurface },
              styles.inputRaised,
            ]}
            value={ruc}
            onChangeText={setRuc}
            placeholder="20123456789"
            placeholderTextColor="rgba(0,0,0,0.4)"
            keyboardType="number-pad"
            maxLength={11}
          />
        </View>

        <View style={styles.field}>
          <ThemedText style={styles.label}>Dirección (opcional)</ThemedText>
          <TextInput
            style={[
              styles.input,
              { borderColor: primaryColor + '50', backgroundColor: inputSurface },
              styles.inputRaised,
            ]}
            value={direccion}
            onChangeText={setDireccion}
            placeholder="Av. Ejemplo 123"
            placeholderTextColor="rgba(0,0,0,0.4)"
          />
        </View>

        <View style={styles.field}>
          <ThemedText style={styles.label}>Contacto (opcional)</ThemedText>
          <TextInput
            style={[
              styles.input,
              { borderColor: primaryColor + '50', backgroundColor: inputSurface },
              styles.inputRaised,
            ]}
            value={contacto}
            onChangeText={setContacto}
            placeholder="Nombre de contacto"
            placeholderTextColor="rgba(0,0,0,0.4)"
          />
        </View>
      </View>

      {errorMsg ? (
        <View style={[styles.errorBox, { borderColor: '#b91c1c', backgroundColor: '#fef2f2' }]}>
          <Ionicons name="alert-circle-outline" size={20} color="#b91c1c" />
          <ThemedText style={styles.errorText}>{errorMsg}</ThemedText>
        </View>
      ) : null}

      <Pressable
        style={({ pressed }) => [
          styles.btnCrear,
          { backgroundColor: primaryColor },
          !loading && styles.btnCrearElevated,
          pressed && { opacity: 0.85 },
        ]}
        onPress={handleCrear}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <>
            <Ionicons name="add-circle-outline" size={22} color="#fff" />
            <ThemedText style={styles.btnCrearText}>Crear empresa</ThemedText>
          </>
        )}
      </Pressable>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  scrollContent: { paddingBottom: 40 },
  hint: {
    fontSize: 14,
    opacity: 0.85,
    marginBottom: 20,
    lineHeight: 20,
  },
  fieldCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    marginBottom: 16,
  },
  cardElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  field: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  input: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  inputRaised: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  errorText: { flex: 1, fontSize: 14, color: '#b91c1c' },
  btnCrear: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 12,
    marginTop: 8,
    minHeight: 52,
  },
  btnCrearElevated: {
    shadowColor: '#0c4a6e',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  btnCrearText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
