import { useCallback, useEffect, useMemo, useState } from 'react';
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
  Platform,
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

type AsignarTab = 'buscar' | 'crear';

export default function ModificarEmpresaScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const surfaceAlt = useThemeColor({}, 'surfaceAlt');
  const borderColor = useThemeColor({}, 'border');
  const textColor = useThemeColor({}, 'text');
  const backgroundColor = useThemeColor({}, 'background');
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
  const [busqueda, setBusqueda] = useState('');
  const [tab, setTab] = useState<AsignarTab>('buscar');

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

  const cargarTodasEmpresas = useCallback(async () => {
    setLoadingEmpresas(true);
    setErrorMsg(null);
    try {
      const list = await getAllEmpresas();
      setTodasEmpresas(Array.isArray(list) ? list : []);
    } catch (e: unknown) {
      setTodasEmpresas([]);
      const msg = e instanceof Error ? e.message : 'No se pudo cargar la lista de empresas';
      setErrorMsg(msg);
    } finally {
      setLoadingEmpresas(false);
    }
  }, [getAllEmpresas]);

  const recargar = useCallback(async () => {
    if (!userId) return;
    setRefreshing(true);
    await cargarActual();
    if (tab === 'buscar' && empresaActual == null) {
      await cargarTodasEmpresas();
    }
    setRefreshing(false);
  }, [userId, cargarActual, cargarTodasEmpresas, tab, empresaActual]);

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

  // Auto-cargar la lista cuando se pasa al tab Buscar y no hay empresa
  useEffect(() => {
    if (tab === 'buscar' && empresaActual == null && todasEmpresas.length === 0 && !loadingEmpresas) {
      cargarTodasEmpresas();
    }
  }, [tab, empresaActual, todasEmpresas.length, loadingEmpresas, cargarTodasEmpresas]);

  const empresasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return todasEmpresas;
    return todasEmpresas.filter((e) => {
      const nombre = (e.razon_social ?? '').toLowerCase();
      const r = (e.ruc ?? '').toLowerCase();
      return nombre.includes(q) || r.includes(q);
    });
  }, [busqueda, todasEmpresas]);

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
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'No se pudo asignar';
        setErrorMsg(msg);
      } finally {
        setAsignandoId(null);
      }
    },
    [userId, setEmpresaUsuario]
  );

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

  if (!userId || !isCliente) return null;

  const placeholderColor = '#94a3b8';

  /** Input con icono leading. */
  const renderInput = (
    icon: keyof typeof Ionicons.glyphMap,
    label: string,
    value: string,
    setValue: (v: string) => void,
    placeholder: string,
    opts?: { required?: boolean; keyboardType?: 'default' | 'number-pad'; maxLength?: number }
  ) => (
    <View style={styles.fieldGroup}>
      <ThemedText style={styles.label}>
        {label}
        {opts?.required ? <ThemedText style={[styles.required, { color: primaryColor }]}> *</ThemedText> : null}
      </ThemedText>
      <View style={[styles.inputWrap, { borderColor, backgroundColor }]}>
        <Ionicons name={icon} size={18} color="#94a3b8" style={styles.inputIcon} />
        <TextInput
          style={[styles.input, { color: textColor }]}
          value={value}
          onChangeText={setValue}
          placeholder={placeholder}
          placeholderTextColor={placeholderColor}
          keyboardType={opts?.keyboardType ?? 'default'}
          maxLength={opts?.maxLength}
        />
      </View>
    </View>
  );

  const tieneEmpresa = empresaActual != null;

  return (
    <ThemedView style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: borderColor, backgroundColor: cardBackground }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.btnBack} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={22} color={primaryColor} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <ThemedText type="title" style={styles.title}>Modificar empresa</ThemedText>
          <ThemedText style={styles.subtitle}>
            Vincula tu cuenta a una empresa existente o crea una nueva.
          </ThemedText>
        </View>
        <View style={[styles.headerIcon, { backgroundColor: primaryColor + '14' }]}>
          <Ionicons name="business" size={22} color={primaryColor} />
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, isDesktop && styles.contentDesktop]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={recargar} colors={[primaryColor]} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.shell, isDesktop && styles.shellDesktop]}>
          {errorMsg ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color="#b91c1c" />
              <ThemedText style={styles.errorText}>{errorMsg}</ThemedText>
              <TouchableOpacity onPress={() => setErrorMsg(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close" size={18} color="#b91c1c" />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* === Mi empresa actual === */}
          <View style={[styles.section, { backgroundColor: cardBackground, borderColor }]}>
            <View style={styles.sectionHeader}>
              <View style={[styles.sectionIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="briefcase-outline" size={18} color={primaryColor} />
              </View>
              <View style={styles.sectionTitleWrap}>
                <ThemedText style={styles.sectionTitle}>Mi empresa actual</ThemedText>
                <ThemedText style={styles.sectionSubtitle}>
                  La empresa vinculada a tu cuenta de cliente.
                </ThemedText>
              </View>
            </View>

            {loading ? (
              <View style={styles.loadingBlock}>
                <ActivityIndicator size="small" color={primaryColor} />
              </View>
            ) : !tieneEmpresa ? (
              <View style={[styles.emptyBlock, { backgroundColor: surfaceAlt, borderColor }]}>
                <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '14' }]}>
                  <Ionicons name="business-outline" size={26} color={primaryColor} />
                </View>
                <ThemedText style={styles.emptyTitle}>Sin empresa asignada</ThemedText>
                <ThemedText style={styles.emptySubtitle}>
                  Asigna una empresa para poder crear pedidos a su nombre.
                </ThemedText>
              </View>
            ) : (
              <View style={[styles.empresaCard, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '08' }]}>
                <View style={styles.empresaHeader}>
                  <View style={[styles.empresaAvatar, { backgroundColor: primaryColor }]}>
                    <ThemedText style={styles.empresaAvatarText}>
                      {(empresaActual?.razon_social ?? 'E').slice(0, 1).toUpperCase()}
                    </ThemedText>
                  </View>
                  <View style={styles.empresaInfo}>
                    <ThemedText style={styles.empresaNombre} numberOfLines={2}>
                      {empresaActual?.razon_social ?? `Empresa ${empresaActual?.id}`}
                    </ThemedText>
                    {empresaActual?.ruc ? (
                      <View style={[styles.rucChip, { backgroundColor: primaryColor + '18', borderColor: primaryColor + '40' }]}>
                        <Ionicons name="card-outline" size={12} color={primaryColor} />
                        <ThemedText style={[styles.rucChipText, { color: primaryColor }]}>RUC {empresaActual.ruc}</ThemedText>
                      </View>
                    ) : null}
                  </View>
                </View>

                {(empresaActual?.direccion || empresaActual?.contacto || empresaActual?.email) ? (
                  <View style={[styles.empresaMeta, { borderTopColor: borderColor }]}>
                    {empresaActual?.direccion ? (
                      <View style={styles.metaRow}>
                        <Ionicons name="location-outline" size={14} color="#64748b" />
                        <ThemedText style={styles.metaText} numberOfLines={2}>{empresaActual.direccion}</ThemedText>
                      </View>
                    ) : null}
                    {empresaActual?.contacto ? (
                      <View style={styles.metaRow}>
                        <Ionicons name="person-outline" size={14} color="#64748b" />
                        <ThemedText style={styles.metaText} numberOfLines={1}>{empresaActual.contacto}</ThemedText>
                      </View>
                    ) : null}
                    {empresaActual?.email ? (
                      <View style={styles.metaRow}>
                        <Ionicons name="mail-outline" size={14} color="#64748b" />
                        <ThemedText style={styles.metaText} numberOfLines={1}>{empresaActual.email}</ThemedText>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                <TouchableOpacity
                  style={styles.btnQuitar}
                  onPress={abrirModalQuitar}
                  disabled={quitando}
                  activeOpacity={0.85}
                >
                  {quitando ? (
                    <ActivityIndicator size="small" color="#b91c1c" />
                  ) : (
                    <>
                      <Ionicons name="unlink-outline" size={18} color="#b91c1c" />
                      <ThemedText style={styles.btnQuitarText}>Desvincular empresa</ThemedText>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* === Asignar empresa === */}
          {!tieneEmpresa ? (
            <View style={[styles.section, { backgroundColor: cardBackground, borderColor }]}>
              <View style={styles.sectionHeader}>
                <View style={[styles.sectionIcon, { backgroundColor: accentColor + '20' }]}>
                  <Ionicons name="link-outline" size={18} color={accentColor} />
                </View>
                <View style={styles.sectionTitleWrap}>
                  <ThemedText style={styles.sectionTitle}>Asignar empresa</ThemedText>
                  <ThemedText style={styles.sectionSubtitle}>
                    Busca una empresa existente o crea una nueva.
                  </ThemedText>
                </View>
              </View>

              {/* Tabs */}
              <View style={[styles.tabs, { backgroundColor: surfaceAlt, borderColor }]}>
                <TouchableOpacity
                  style={[styles.tabBtn, tab === 'buscar' && { backgroundColor: cardBackground, borderColor: primaryColor + '40' }]}
                  onPress={() => setTab('buscar')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="search-outline" size={16} color={tab === 'buscar' ? primaryColor : '#64748b'} />
                  <ThemedText style={[styles.tabBtnText, tab === 'buscar' && { color: primaryColor, fontWeight: '700' }]}>
                    Buscar existente
                  </ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tabBtn, tab === 'crear' && { backgroundColor: cardBackground, borderColor: primaryColor + '40' }]}
                  onPress={() => setTab('crear')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="add-circle-outline" size={16} color={tab === 'crear' ? primaryColor : '#64748b'} />
                  <ThemedText style={[styles.tabBtnText, tab === 'crear' && { color: primaryColor, fontWeight: '700' }]}>
                    Crear nueva
                  </ThemedText>
                </TouchableOpacity>
              </View>

              {/* === Tab buscar === */}
              {tab === 'buscar' ? (
                <View style={styles.tabContent}>
                  <View style={[styles.searchWrap, { borderColor, backgroundColor }]}>
                    <Ionicons name="search" size={18} color="#94a3b8" style={styles.inputIcon} />
                    <TextInput
                      style={[styles.input, { color: textColor }]}
                      value={busqueda}
                      onChangeText={setBusqueda}
                      placeholder="Buscar por razón social o RUC..."
                      placeholderTextColor={placeholderColor}
                    />
                    {busqueda ? (
                      <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Ionicons name="close-circle" size={18} color="#94a3b8" />
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {loadingEmpresas ? (
                    <View style={styles.loadingBlock}>
                      <ActivityIndicator size="small" color={primaryColor} />
                      <ThemedText style={styles.loadingText}>Cargando empresas...</ThemedText>
                    </View>
                  ) : empresasFiltradas.length === 0 ? (
                    <View style={[styles.emptyBlock, { backgroundColor: surfaceAlt, borderColor }]}>
                      <Ionicons name="file-tray-outline" size={26} color="#94a3b8" />
                      <ThemedText style={styles.emptyTitle}>
                        {busqueda ? 'Sin resultados' : 'No hay empresas registradas'}
                      </ThemedText>
                      <ThemedText style={styles.emptySubtitle}>
                        {busqueda ? 'Prueba con otro término o crea una nueva.' : 'Crea una en la pestaña "Crear nueva".'}
                      </ThemedText>
                    </View>
                  ) : (
                    <View style={styles.listWrap}>
                      <ThemedText style={styles.listCount}>
                        {empresasFiltradas.length} {empresasFiltradas.length === 1 ? 'empresa' : 'empresas'}
                      </ThemedText>
                      {empresasFiltradas.slice(0, 10).map((emp) => {
                        const isAssigning = asignandoId === emp.id;
                        return (
                          <TouchableOpacity
                            key={emp.id}
                            style={[styles.listItem, { borderColor, backgroundColor: cardBackground }]}
                            onPress={() => handleSeleccionarEmpresa(emp)}
                            disabled={asignandoId !== null}
                            activeOpacity={0.85}
                          >
                            <View style={[styles.listAvatar, { backgroundColor: primaryColor + '14' }]}>
                              <ThemedText style={[styles.listAvatarText, { color: primaryColor }]}>
                                {(emp.razon_social ?? 'E').slice(0, 1).toUpperCase()}
                              </ThemedText>
                            </View>
                            <View style={styles.listInfo}>
                              <ThemedText style={styles.listNombre} numberOfLines={1}>
                                {emp.razon_social ?? `Empresa ${emp.id}`}
                              </ThemedText>
                              {emp.ruc ? (
                                <ThemedText style={styles.listRuc}>RUC {emp.ruc}</ThemedText>
                              ) : (
                                <ThemedText style={styles.listRucMuted}>Sin RUC</ThemedText>
                              )}
                            </View>
                            {isAssigning ? (
                              <ActivityIndicator size="small" color={primaryColor} />
                            ) : (
                              <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
                            )}
                          </TouchableOpacity>
                        );
                      })}
                      {empresasFiltradas.length > 10 ? (
                        <ThemedText style={styles.listMore}>
                          Mostrando 10 de {empresasFiltradas.length}. Refina la búsqueda para encontrar otra.
                        </ThemedText>
                      ) : null}
                    </View>
                  )}
                </View>
              ) : null}

              {/* === Tab crear === */}
              {tab === 'crear' ? (
                <View style={styles.tabContent}>
                  {renderInput('business-outline', 'Razón social', razon_social, setRazonSocial, 'Ej: Mi Empresa SAC', { required: true })}
                  {renderInput('card-outline', 'RUC', ruc, setRuc, '20123456789', { keyboardType: 'number-pad', maxLength: 11 })}
                  {renderInput('location-outline', 'Dirección', direccion, setDireccion, 'Av. Ejemplo 123')}
                  {renderInput('person-outline', 'Contacto', contacto, setContacto, 'Nombre de contacto')}

                  <View style={styles.formActions}>
                    <TouchableOpacity
                      style={[styles.btnSecondary, { borderColor }]}
                      onPress={() => {
                        setRazonSocial('');
                        setRuc('');
                        setDireccion('');
                        setContacto('');
                        setErrorMsg(null);
                      }}
                      activeOpacity={0.8}
                    >
                      <ThemedText style={styles.btnSecondaryText}>Limpiar</ThemedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btnPrimary, { backgroundColor: primaryColor }, creando && styles.btnDisabled]}
                      onPress={handleCrearYAsignar}
                      disabled={creando}
                      activeOpacity={0.85}
                    >
                      {creando ? (
                        <>
                          <ActivityIndicator size="small" color="#fff" />
                          <ThemedText style={styles.btnPrimaryText}>Creando...</ThemedText>
                        </>
                      ) : (
                        <>
                          <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
                          <ThemedText style={styles.btnPrimaryText}>Crear y asignar</ThemedText>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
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
          <Pressable style={[styles.modalBox, { backgroundColor: cardBackground, borderColor }]} onPress={(e) => e.stopPropagation()}>
            <View style={[styles.modalIcon, { backgroundColor: '#fee2e2' }]}>
              <Ionicons name="unlink-outline" size={26} color="#b91c1c" />
            </View>
            <ThemedText style={styles.modalTitle}>Desvincular empresa</ThemedText>
            <ThemedText style={styles.modalMessage}>
              ¿Estás seguro de quitar la empresa de tu cuenta? Podrás asignar otra después.
            </ThemedText>
            {errorMsg ? (
              <View style={styles.modalErrorBox}>
                <Ionicons name="alert-circle" size={16} color="#b91c1c" />
                <ThemedText style={styles.modalError}>{errorMsg}</ThemedText>
              </View>
            ) : null}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel, { borderColor }]}
                onPress={() => !quitando && setModalQuitarVisible(false)}
                disabled={quitando}
                activeOpacity={0.85}
              >
                <ThemedText style={styles.modalBtnCancelText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnQuitar]}
                onPress={confirmarQuitar}
                disabled={quitando}
                activeOpacity={0.85}
              >
                {quitando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnQuitarText}>Sí, desvincular</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  /* Header */
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 56 : 24,
    paddingBottom: 16,
    borderBottomWidth: 1,
    gap: 12,
  },
  btnBack: { padding: 6 },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 20, marginBottom: 2 },
  subtitle: { fontSize: 13, opacity: 0.7 },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Scroll */
  scroll: { flex: 1 },
  content: { padding: 20, paddingBottom: 60 },
  contentDesktop: { alignItems: 'center' },
  shell: { width: '100%', maxWidth: 760, gap: 16 },
  shellDesktop: {},

  /* Error */
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  errorText: { flex: 1, fontSize: 13.5, color: '#991b1b' },

  /* Section */
  section: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 18,
    gap: 14,
    shadowColor: '#0f172a',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  sectionHeader: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  sectionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitleWrap: { flex: 1, minWidth: 0 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 1 },
  sectionSubtitle: { fontSize: 12.5, opacity: 0.7, lineHeight: 17 },

  /* Loading & empty */
  loadingBlock: { alignItems: 'center', paddingVertical: 24, gap: 8 },
  loadingText: { fontSize: 13, opacity: 0.7 },
  emptyBlock: {
    alignItems: 'center',
    padding: 24,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    gap: 8,
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptySubtitle: { fontSize: 13, opacity: 0.7, textAlign: 'center', lineHeight: 18 },

  /* Empresa actual card */
  empresaCard: {
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 16,
    gap: 14,
  },
  empresaHeader: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  empresaAvatar: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empresaAvatarText: { color: '#fff', fontSize: 22, fontWeight: '800' },
  empresaInfo: { flex: 1, minWidth: 0, gap: 6 },
  empresaNombre: { fontSize: 16, fontWeight: '800', lineHeight: 21 },
  rucChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  rucChipText: { fontSize: 11.5, fontWeight: '700' },
  empresaMeta: {
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 6,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { flex: 1, fontSize: 13, opacity: 0.85 },
  btnQuitar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
  },
  btnQuitarText: { fontSize: 14, fontWeight: '700', color: '#b91c1c' },

  /* Tabs */
  tabs: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabBtnText: { fontSize: 13.5, color: '#64748b' },
  tabContent: { gap: 14 },

  /* Search */
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 48,
    gap: 4,
  },
  inputIcon: { marginRight: 4 },
  input: {
    flex: 1,
    fontSize: 14.5,
    paddingVertical: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },

  /* List */
  listWrap: { gap: 8 },
  listCount: { fontSize: 12, opacity: 0.6, fontWeight: '600', marginBottom: 2 },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  listAvatar: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listAvatarText: { fontSize: 16, fontWeight: '800' },
  listInfo: { flex: 1, minWidth: 0, gap: 2 },
  listNombre: { fontSize: 14.5, fontWeight: '700' },
  listRuc: { fontSize: 12, opacity: 0.7 },
  listRucMuted: { fontSize: 12, opacity: 0.4, fontStyle: 'italic' },
  listMore: { fontSize: 12, opacity: 0.6, textAlign: 'center', marginTop: 4 },

  /* Form fields */
  fieldGroup: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600' },
  required: { fontWeight: '800' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 46,
  },

  formActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  btnSecondary: {
    paddingHorizontal: 16,
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  btnSecondaryText: { fontSize: 14, fontWeight: '600', color: '#64748b' },
  btnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  btnPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  btnDisabled: { opacity: 0.6 },

  /* Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    borderRadius: 18,
    padding: 22,
    width: '100%',
    maxWidth: 380,
    borderWidth: 1,
    alignItems: 'center',
    shadowColor: '#0f172a',
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  modalIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6, textAlign: 'center' },
  modalMessage: { fontSize: 14, opacity: 0.85, marginBottom: 14, textAlign: 'center', lineHeight: 20 },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    marginBottom: 12,
    width: '100%',
  },
  modalError: { flex: 1, fontSize: 13, color: '#991b1b' },
  modalActions: { flexDirection: 'row', gap: 10, width: '100%' },
  modalBtn: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnCancel: { borderWidth: 1.5, backgroundColor: 'transparent' },
  modalBtnQuitar: { backgroundColor: '#b91c1c' },
  modalBtnCancelText: { color: '#64748b', fontWeight: '700', fontSize: 14 },
  modalBtnQuitarText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
