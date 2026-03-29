import { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useUser } from '@/contexts/UserContext';
import { useEmpresaUsuario } from '@/hooks/useEmpresaUsuario';
import { useEmpresas } from '@/hooks/useEmpresas';
import type { Empresa } from '@/hooks/useEmpresas';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function ModificarEmpresaScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { user, isCliente } = useUser();
  const { getEmpresaUsuario, deleteEmpresaUsuario, setEmpresaUsuario } = useEmpresaUsuario();
  const { getAllEmpresas } = useEmpresas();
  const isDesktop = useIsDesktop();

  const [empresaActual, setEmpresaActual] = useState<Empresa | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quitando, setQuitando] = useState(false);
  const [asignandoId, setAsignandoId] = useState<number | null>(null);

  const [todasEmpresas, setTodasEmpresas] = useState<Empresa[]>([]);
  const [loadingEmpresas, setLoadingEmpresas] = useState(false);
  const [mostrarLista, setMostrarLista] = useState(false);
  const [crearNueva, setCrearNueva] = useState(false);
  const [razon_social, setRazonSocial] = useState('');
  const [ruc, setRuc] = useState('');
  const [direccion, setDireccion] = useState('');
  const [contacto, setContacto] = useState('');
  const [creando, setCreando] = useState(false);
  const [modalQuitarVisible, setModalQuitarVisible] = useState(false);

  const userId = user?.id;
  const cargarActual = useCallback(async () => {
    if (!userId) return;
    try {
      const emp = await getEmpresaUsuario();
      setEmpresaActual(emp);
    } catch {
      setEmpresaActual(null);
    }
  }, [userId, getEmpresaUsuario]);

  const recargar = useCallback(async () => {
    if (!userId) return;
    setRefreshing(true);
    await cargarActual();
    setRefreshing(false);
  }, [userId, cargarActual]);

  useEffect(() => {
    if (!userId || !isCliente) {
      if (!isCliente) {
        const t = setTimeout(() => router.replace('/(tabs)/perfil'), 0);
        return () => clearTimeout(t);
      }
      return;
    }
    setLoading(true);
    getEmpresaUsuario()
      .then(setEmpresaActual)
      .catch(() => setEmpresaActual(null))
      .finally(() => setLoading(false));
  }, [userId, isCliente, getEmpresaUsuario]);

  const abrirModalQuitar = useCallback(() => {
    setErrorMsg(null);
    setModalQuitarVisible(true);
  }, []);

  const confirmarQuitar = useCallback(async () => {
    if (!userId) return;
    setQuitando(true);
    setErrorMsg(null);
    try {
      await deleteEmpresaUsuario();
      setEmpresaActual(null);
      setModalQuitarVisible(false);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'No se pudo quitar';
      setErrorMsg(msg);
    } finally {
      setQuitando(false);
    }
  }, [userId, deleteEmpresaUsuario]);

  const handleSeleccionarEmpresa = useCallback(
    async (emp: Empresa) => {
      if (!userId) return;
      setAsignandoId(emp.id);
      setErrorMsg(null);
      try {
        const updated = await setEmpresaUsuario({ empresa_id: emp.id });
        setEmpresaActual(updated);
        setMostrarLista(false);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'No se pudo asignar';
        setErrorMsg(msg);
      } finally {
        setAsignandoId(null);
      }
    },
    [userId, setEmpresaUsuario]
  );

  const cargarTodasEmpresas = useCallback(async () => {
    setLoadingEmpresas(true);
    setErrorMsg(null);
    try {
      const list = await getAllEmpresas();
      setTodasEmpresas(Array.isArray(list) ? list : []);
      setMostrarLista(true);
      setCrearNueva(false);
    } catch (e: unknown) {
      setTodasEmpresas([]);
      setMostrarLista(true);
      const msg = e instanceof Error ? e.message : 'No se pudo cargar la lista de empresas';
      setErrorMsg(msg);
    } finally {
      setLoadingEmpresas(false);
    }
  }, [getAllEmpresas]);

  const handleCrearYAsignar = useCallback(async () => {
    if (!userId) return;
    const razon = razon_social.trim();
    if (!razon) {
      setErrorMsg('Ingresa la razón social.');
      return;
    }
    if (ruc.trim() && ruc.trim().length !== 11) {
      setErrorMsg('El RUC debe tener 11 dígitos.');
      return;
    }
    setCreando(true);
    setErrorMsg(null);
    try {
      const updated = await setEmpresaUsuario({
        razon_social: razon,
        ruc: ruc.trim() || undefined,
        direccion: direccion.trim() || undefined,
        contacto: contacto.trim() || undefined,
      });
      setEmpresaActual(updated);
      setCrearNueva(false);
      setRazonSocial('');
      setRuc('');
      setDireccion('');
      setContacto('');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'No se pudo crear';
      setErrorMsg(msg);
    } finally {
      setCreando(false);
    }
  }, [userId, razon_social, ruc, direccion, contacto, setEmpresaUsuario]);

  if (!userId || !isCliente) {
    return null;
  }

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
        <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.btnBack}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="title" style={styles.title}>
            Modificar empresa
          </ThemedText>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={recargar} colors={[primaryColor]} />}
        >
        {errorMsg ? (
          <View style={[styles.errorBox, { borderColor: '#b91c1c', backgroundColor: '#fef2f2' }]}>
            <Ionicons name="alert-circle-outline" size={20} color="#b91c1c" />
            <ThemedText style={styles.errorText}>{errorMsg}</ThemedText>
          </View>
        ) : null}

        {/* Mi empresa actual */}
        <View style={[styles.section, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Mi empresa actual</ThemedText>
          {loading ? (
            <ActivityIndicator size="small" color={primaryColor} />
          ) : empresaActual === null || empresaActual === undefined ? (
            <ThemedText style={styles.emptyText}>No tienes empresa asignada.</ThemedText>
          ) : (
            <View style={[styles.card, { borderColor: primaryColor + '30' }]}>
              <ThemedText style={styles.cardNombre}>{empresaActual.razon_social ?? `Empresa ${empresaActual.id}`}</ThemedText>
              {empresaActual.ruc ? <ThemedText style={styles.cardRuc}>RUC: {empresaActual.ruc}</ThemedText> : null}
              {empresaActual.direccion ? <ThemedText style={styles.cardMeta}>{empresaActual.direccion}</ThemedText> : null}
              <TouchableOpacity
                style={[styles.btnQuitar, { borderColor: '#b91c1c' }]}
                onPress={abrirModalQuitar}
                disabled={quitando}
              >
                {quitando ? (
                  <ActivityIndicator size="small" color="#b91c1c" />
                ) : (
                  <>
                    <Ionicons name="trash-outline" size={20} color="#b91c1c" />
                    <ThemedText style={styles.btnQuitarText}>Quitar empresa</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Asignar empresa (solo si no tiene una asignada) */}
        <View style={[styles.section, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Asignar empresa</ThemedText>
          {empresaActual != null && empresaActual !== undefined ? (
            <ThemedText style={styles.hint}>Ya tienes una empresa asignada. Quítala primero si quieres cambiar.</ThemedText>
          ) : (
            <>
              <ThemedText style={styles.hint}>Elige una empresa existente o crea una nueva.</ThemedText>

              <TouchableOpacity
                style={[styles.btnSec, { borderColor: primaryColor }]}
                onPress={cargarTodasEmpresas}
                disabled={loadingEmpresas}
              >
                {loadingEmpresas ? (
                  <ActivityIndicator size="small" color={primaryColor} />
                ) : (
                  <>
                    <Ionicons name="list-outline" size={20} color={primaryColor} />
                    <ThemedText style={[styles.btnSecText, { color: primaryColor }]}>Seleccionar de la lista</ThemedText>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnSec, { borderColor: primaryColor }]}
                onPress={() => { setMostrarLista(false); setCrearNueva(true); setErrorMsg(null); }}
              >
                <Ionicons name="add-circle-outline" size={20} color={primaryColor} />
                <ThemedText style={[styles.btnSecText, { color: primaryColor }]}>Crear nueva empresa</ThemedText>
              </TouchableOpacity>

              {mostrarLista && todasEmpresas.length > 0 && (
            <View style={styles.listWrap}>
              {todasEmpresas.map((emp) => (
                <TouchableOpacity
                  key={emp.id}
                  style={[styles.listItem, { borderColor: primaryColor + '20' }]}
                  onPress={() => handleSeleccionarEmpresa(emp)}
                  disabled={asignandoId !== null}
                >
                  <ThemedText style={styles.listItemNombre}>{emp.razon_social ?? `Empresa ${emp.id}`}</ThemedText>
                  {emp.ruc ? <ThemedText style={styles.listItemRuc}>RUC: {emp.ruc}</ThemedText> : null}
                  {asignandoId === emp.id ? (
                    <ActivityIndicator size="small" color={primaryColor} />
                  ) : (
                    <Ionicons name="checkmark-circle-outline" size={22} color={primaryColor} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}

          {mostrarLista && !loadingEmpresas && todasEmpresas.length === 0 && (
            <ThemedText style={styles.emptyText}>No hay empresas en la base de datos.</ThemedText>
          )}

              {crearNueva && (
                <View style={[styles.formWrap, { borderColor: primaryColor + '25', backgroundColor: primaryColor + '08' }]}>
                  <ThemedText style={[styles.formTitle, { color: primaryColor }]}>Nueva empresa</ThemedText>
                  <View style={styles.formFields}>
                    <ThemedText style={styles.label}>Razón social *</ThemedText>
                    <TextInput
                      style={[styles.input, { borderColor: primaryColor + '40' }]}
                      value={razon_social}
                      onChangeText={setRazonSocial}
                      placeholder="Ej: Mi Empresa SAC"
                      placeholderTextColor="#999"
                    />
                    <ThemedText style={styles.label}>RUC (11 dígitos, opcional)</ThemedText>
                    <TextInput
                      style={[styles.input, { borderColor: primaryColor + '40' }]}
                      value={ruc}
                      onChangeText={setRuc}
                      placeholder="20123456789"
                      placeholderTextColor="#999"
                      keyboardType="number-pad"
                      maxLength={11}
                    />
                    <ThemedText style={styles.label}>Dirección (opcional)</ThemedText>
                    <TextInput
                      style={[styles.input, { borderColor: primaryColor + '40' }]}
                      value={direccion}
                      onChangeText={setDireccion}
                      placeholder="Av. Ejemplo 123"
                      placeholderTextColor="#999"
                    />
                    <ThemedText style={styles.label}>Contacto (opcional)</ThemedText>
                    <TextInput
                      style={[styles.input, { borderColor: primaryColor + '40' }]}
                      value={contacto}
                      onChangeText={setContacto}
                      placeholder="Nombre de contacto"
                      placeholderTextColor="#999"
                    />
                  </View>
                  <View style={styles.formActions}>
                    <TouchableOpacity
                      style={[styles.formBtn, styles.formBtnCancel]}
                      onPress={() => setCrearNueva(false)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="close-circle-outline" size={28} color="#64748b" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.formBtn, styles.formBtnConfirm, { backgroundColor: primaryColor }]}
                      onPress={handleCrearYAsignar}
                      disabled={creando}
                      activeOpacity={0.8}
                    >
                      {creando ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Ionicons name="checkmark-circle" size={28} color="#fff" />
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </>
          )}
        </View>
        </ScrollView>

      {/* Modal confirmar quitar empresa */}
      <Modal
        visible={modalQuitarVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !quitando && setModalQuitarVisible(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !quitando && setModalQuitarVisible(false)}
        >
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>Quitar empresa</ThemedText>
            <ThemedText style={styles.modalMessage}>
              ¿Quitar la empresa asignada? Podrás asignar otra después.
            </ThemedText>
            {errorMsg ? <ThemedText style={styles.modalError}>{errorMsg}</ThemedText> : null}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => !quitando && setModalQuitarVisible(false)}
                disabled={quitando}
              >
                <ThemedText style={styles.modalBtnCancelText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnQuitar]}
                onPress={confirmarQuitar}
                disabled={quitando}
              >
                {quitando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnQuitarText}>Quitar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: {
    flex: 1,
  },
  innerDesktop: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  btnBack: { padding: 8, marginRight: 8 },
  title: { fontSize: 22, flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, paddingBottom: 40 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 16,
  },
  errorText: { flex: 1, fontSize: 14, color: '#b91c1c' },
  section: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 8 },
  hint: { fontSize: 14, opacity: 0.8, marginBottom: 12 },
  emptyText: { fontSize: 14, opacity: 0.8, marginVertical: 8 },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
  },
  cardNombre: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  cardRuc: { fontSize: 14, opacity: 0.8, marginBottom: 4 },
  cardMeta: { fontSize: 13, opacity: 0.7 },
  btnQuitar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 10,
    marginTop: 12,
  },
  btnQuitarText: { fontSize: 14, fontWeight: '600', color: '#b91c1c' },
  btnSec: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderWidth: 2,
    borderRadius: 10,
    marginBottom: 10,
  },
  btnSecText: { fontSize: 16, fontWeight: '600' },
  listWrap: { marginTop: 12 },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
  },
  listItemNombre: { flex: 1, fontSize: 15, fontWeight: '600' },
  listItemRuc: { fontSize: 13, opacity: 0.7, marginRight: 8 },
  formWrap: {
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 20,
    marginTop: 16,
  },
  formTitle: { fontSize: 16, fontWeight: '700', marginBottom: 16 },
  formFields: { marginBottom: 20 },
  form: { borderWidth: 1, borderRadius: 12, padding: 16, marginTop: 12 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 6 },
  input: {
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    marginBottom: 14,
  },
  formActions: {
    flexDirection: 'row',
    gap: 16,
    width: '100%',
    alignItems: 'stretch',
  },
  formBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 12,
    minHeight: 52,
  },
  formBtnCancel: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  formBtnConfirm: {},
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    width: '100%',
    maxWidth: 360,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  modalMessage: { fontSize: 15, opacity: 0.9, marginBottom: 16 },
  modalError: { fontSize: 14, color: '#b91c1c', marginBottom: 12 },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalBtn: { paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, minWidth: 100, alignItems: 'center' },
  modalBtnCancel: { backgroundColor: '#e5e7eb' },
  modalBtnQuitar: { backgroundColor: '#b91c1c' },
  modalBtnCancelText: { color: '#374151', fontWeight: '600' },
  modalBtnQuitarText: { color: '#fff', fontWeight: '600' },
});
