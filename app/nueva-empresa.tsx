import { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  Platform,
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
} from 'react-native';
import { router } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useEmpresas } from '@/hooks/useEmpresas';

export default function NuevaEmpresaScreen() {
  const primaryColor = useThemeColor({}, 'primary');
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

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.btnBack}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          Añadir empresa
        </ThemedText>
      </View>

      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 80 : 0}
      >
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ThemedText style={styles.hint}>
            Registra una empresa para asociarla a tu cuenta y usarla en tus pedidos. Puedes tener varias.
          </ThemedText>

          <View style={[styles.field, { borderColor: primaryColor + '40' }]}>
            <ThemedText style={styles.label}>Razón social *</ThemedText>
            <TextInput
              style={[styles.input, { borderColor: primaryColor + '50' }]}
              value={razon_social}
              onChangeText={setRazonSocial}
              placeholder="Ej: Mi Empresa SAC"
              placeholderTextColor="rgba(0,0,0,0.4)"
              autoCapitalize="words"
            />
          </View>

          <View style={[styles.field, { borderColor: primaryColor + '40' }]}>
            <ThemedText style={styles.label}>RUC (11 dígitos, opcional)</ThemedText>
            <TextInput
              style={[styles.input, { borderColor: primaryColor + '50' }]}
              value={ruc}
              onChangeText={setRuc}
              placeholder="20123456789"
              placeholderTextColor="rgba(0,0,0,0.4)"
              keyboardType="number-pad"
              maxLength={11}
            />
          </View>

          <View style={[styles.field, { borderColor: primaryColor + '40' }]}>
            <ThemedText style={styles.label}>Dirección (opcional)</ThemedText>
            <TextInput
              style={[styles.input, { borderColor: primaryColor + '50' }]}
              value={direccion}
              onChangeText={setDireccion}
              placeholder="Av. Ejemplo 123"
              placeholderTextColor="rgba(0,0,0,0.4)"
            />
          </View>

          <View style={[styles.field, { borderColor: primaryColor + '40' }]}>
            <ThemedText style={styles.label}>Contacto (opcional)</ThemedText>
            <TextInput
              style={[styles.input, { borderColor: primaryColor + '50' }]}
              value={contacto}
              onChangeText={setContacto}
              placeholder="Nombre de contacto"
              placeholderTextColor="rgba(0,0,0,0.4)"
            />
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
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  btnBack: { padding: 8, marginRight: 8 },
  title: { fontSize: 22, flex: 1 },
  keyboard: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, paddingBottom: 40 },
  hint: {
    fontSize: 14,
    opacity: 0.85,
    marginBottom: 24,
    lineHeight: 20,
  },
  field: { marginBottom: 18 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  input: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 8,
    marginBottom: 8,
  },
  errorText: { flex: 1, fontSize: 14, color: '#b91c1c' },
  btnCrear: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 12,
    marginTop: 16,
    minHeight: 52,
  },
  btnCrearText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
