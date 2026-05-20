import { useCallback, useEffect, useState } from 'react';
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
import { useGruposEmpresariales, type GrupoEmpresarial } from '@/hooks/useGruposEmpresariales';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function NuevaEmpresaScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const inputSurface = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const borderColor = useThemeColor({}, 'border');
  const { createEmpresa } = useEmpresas();
  const { listarGrupos, crearGrupo } = useGruposEmpresariales();

  const [razon_social, setRazonSocial] = useState('');
  const [ruc, setRuc] = useState('');
  const [direccion, setDireccion] = useState('');
  const [contacto, setContacto] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [grupos, setGrupos] = useState<GrupoEmpresarial[]>([]);
  const [grupoSeleccionado, setGrupoSeleccionado] = useState<Set<number>>(new Set());
  const [nuevoGrupoNombre, setNuevoGrupoNombre] = useState('');
  const [creandoGrupo, setCreandoGrupo] = useState(false);

  useEffect(() => {
    listarGrupos()
      .then(setGrupos)
      .catch(() => setGrupos([]));
  }, [listarGrupos]);

  const toggleGrupo = useCallback((id: number) => {
    setGrupoSeleccionado((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleCrearGrupoInline = useCallback(async () => {
    const nombre = nuevoGrupoNombre.trim();
    if (!nombre) return;
    setCreandoGrupo(true);
    try {
      const grupo = await crearGrupo({ nombre });
      setGrupos((prev) => [...prev, grupo].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setGrupoSeleccionado((prev) => new Set(prev).add(grupo.id));
      setNuevoGrupoNombre('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo crear el grupo';
      if (typeof Alert !== 'undefined' && Alert.alert) {
        Alert.alert('Error', msg);
      }
    } finally {
      setCreandoGrupo(false);
    }
  }, [nuevoGrupoNombre, crearGrupo]);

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
        // grupo_ids no está en el tipo Partial<Empresa>, pero el backend lo acepta.
        ...(grupoSeleccionado.size > 0
          ? { grupo_ids: Array.from(grupoSeleccionado) }
          : {}),
      } as Record<string, unknown>);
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
  }, [razon_social, ruc, direccion, contacto, grupoSeleccionado, createEmpresa]);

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
          <ThemedText style={styles.label}>Grupos empresariales (opcional)</ThemedText>
          <ThemedText style={styles.fieldHint}>
            Una empresa puede pertenecer a varios grupos. El grupo define qué perfiles tienen acceso sus empresas.
          </ThemedText>
          {grupos.length > 0 ? (
            <View style={styles.chipsRow}>
              {grupos.map((g) => {
                const on = grupoSeleccionado.has(g.id);
                return (
                  <Pressable
                    key={g.id}
                    onPress={() => toggleGrupo(g.id)}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: on ? primaryColor : inputSurface,
                        borderColor: on ? primaryColor : borderColor,
                      },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    {on && <Ionicons name="checkmark" size={13} color="#fff" />}
                    <ThemedText style={[styles.chipText, on && { color: '#fff' }]}>
                      {g.nombre}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <ThemedText style={styles.emptyChips}>Aún no hay grupos. Crea uno abajo.</ThemedText>
          )}

          <View style={[styles.inlineCreateRow, { borderColor }]}>
            <TextInput
              style={[styles.inlineCreateInput, { color: '#000' }]}
              value={nuevoGrupoNombre}
              onChangeText={setNuevoGrupoNombre}
              placeholder="Nombre de grupo nuevo"
              placeholderTextColor="rgba(0,0,0,0.4)"
            />
            <Pressable
              onPress={handleCrearGrupoInline}
              disabled={!nuevoGrupoNombre.trim() || creandoGrupo}
              style={({ pressed }) => [
                styles.inlineCreateBtn,
                {
                  backgroundColor:
                    !nuevoGrupoNombre.trim() || creandoGrupo ? primaryColor + '55' : primaryColor,
                },
                pressed && { opacity: 0.85 },
              ]}
            >
              {creandoGrupo ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="add" size={18} color="#fff" />
              )}
            </Pressable>
          </View>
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
  fieldHint: { fontSize: 12, opacity: 0.6, marginBottom: 10, lineHeight: 17 },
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
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  emptyChips: { fontSize: 12, opacity: 0.55, marginBottom: 10, fontStyle: 'italic' },
  inlineCreateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 4,
  },
  inlineCreateInput: { flex: 1, fontSize: 14, paddingVertical: 4 },
  inlineCreateBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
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
