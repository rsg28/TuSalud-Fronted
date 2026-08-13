import {
  StyleSheet,
  View,
  TouchableOpacity,
  Pressable,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
  FlatList,
  Modal,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useState, useCallback, useMemo, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { useUser } from '@/contexts/UserContext';

type UserRole = 'manager' | 'vendedor' | 'cliente' | 'paciente';

type UsuarioApi = {
  id: number;
  nombre_usuario: string;
  email: string;
  nombre_completo: string;
  telefono?: string | null;
  rol: UserRole;
  activo: boolean | number;
  created_at: string;
};

const DROPDOWN_WIDTH = 210;

type MenuAnchor = { x: number; y: number; width: number; height: number };

export default function GestionUsuariosScreen() {
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();
  const { user: currentUser } = useUser();
  const primaryColor = useThemeColor({}, 'primary');
  const backgroundColor = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const colorScheme = useColorScheme();

  const [filtroEmail, setFiltroEmail] = useState('');
  const [filtroNombre, setFiltroNombre] = useState('');
  const [filtroFechaReciente, setFiltroFechaReciente] = useState(false);
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);

  const [usuarios, setUsuarios] = useState<UsuarioApi[]>([]);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuAbierto, setMenuAbierto] = useState<number | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UsuarioApi | null>(null);
  const [accionId, setAccionId] = useState<number | null>(null);
  const menuBtnRefs = useRef<Record<number, View | null>>({});

  const miId = currentUser?.id != null ? Number(currentUser.id) : null;

  const filtrosActivos = useMemo(() => {
    let n = 0;
    if (filtroEmail.trim()) n += 1;
    if (filtroNombre.trim()) n += 1;
    if (filtroFechaReciente) n += 1;
    return n;
  }, [filtroEmail, filtroNombre, filtroFechaReciente]);

  const cargarUsuarios = useCallback(async (silent = false) => {
    if (!silent) setCargando(true);
    setError(null);
    try {
      const token = await storage.getToken();
      const params = new URLSearchParams();
      const busqueda = [filtroNombre.trim(), filtroEmail.trim()].filter(Boolean).join(' ').trim();
      if (busqueda) params.set('search', busqueda);
      if (filtroFechaReciente) params.set('fecha_creacion', 'today');

      const qs = params.toString();
      const data = await api.request<{ usuarios: UsuarioApi[] }>(
        `/api/usuarios${qs ? `?${qs}` : ''}`,
        { token },
      );
      setUsuarios(data.usuarios ?? []);
    } catch (err: any) {
      setError(err?.message || 'No se pudieron cargar los usuarios');
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  }, [filtroEmail, filtroNombre, filtroFechaReciente]);

  useFocusEffect(
    useCallback(() => {
      cargarUsuarios();
    }, [cargarUsuarios]),
  );

  const usuariosOrdenados = useMemo(() => {
    if (miId == null) return usuarios;
    return [...usuarios].sort((a, b) => {
      if (a.id === miId) return -1;
      if (b.id === miId) return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [usuarios, miId]);

  const usuarioMenu = useMemo(
    () => (menuAbierto != null ? usuarios.find((u) => u.id === menuAbierto) ?? null : null),
    [menuAbierto, usuarios],
  );

  const cambiarRol = async (usuarioId: number, nuevoRol: 'manager' | 'vendedor' | 'cliente') => {
    setAccionId(usuarioId);
    cerrarMenu();
    try {
      const token = await storage.getToken();
      await api.request(`/api/usuarios/${usuarioId}/rol`, {
        method: 'PUT',
        body: JSON.stringify({ rol: nuevoRol }),
        token,
      });
      setUsuarios((prev) =>
        prev.map((u) => (u.id === usuarioId ? { ...u, rol: nuevoRol } : u)),
      );
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo cambiar el rol');
    } finally {
      setAccionId(null);
    }
  };

  const cerrarMenu = () => {
    setMenuAbierto(null);
    setMenuAnchor(null);
  };

  const abrirMenu = (usuarioId: number) => {
    const node = menuBtnRefs.current[usuarioId];
    if (node && typeof (node as View).measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        setMenuAnchor({ x, y, width, height });
        setMenuAbierto(usuarioId);
      });
      return;
    }
    setMenuAbierto(usuarioId);
  };

  const solicitarEliminar = (usuario: UsuarioApi) => {
    cerrarMenu();
    if (miId != null && usuario.id === miId) {
      Alert.alert('Acción no permitida', 'No puedes eliminar tu propia cuenta desde aquí.');
      return;
    }
    setDeleteTarget(usuario);
  };

  const confirmarEliminar = async () => {
    if (!deleteTarget) return;
    const usuarioId = deleteTarget.id;
    setDeleteTarget(null);
    await eliminarUsuario(usuarioId);
  };

  const eliminarUsuario = async (usuarioId: number) => {
    setAccionId(usuarioId);
    try {
      const token = await storage.getToken();
      await api.request(`/api/usuarios/${usuarioId}`, { method: 'DELETE', token });
      setUsuarios((prev) => prev.filter((u) => u.id !== usuarioId));
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo eliminar el usuario');
    } finally {
      setAccionId(null);
    }
  };

  const getRolInfo = (rol: UserRole) => {
    switch (rol) {
      case 'manager':
        return { icon: 'briefcase', color: '#FF6B6B', label: 'Manager' };
      case 'vendedor':
        return { icon: 'person', color: '#4ECDC4', label: 'Vendedor' };
      case 'cliente':
        return { icon: 'business', color: '#96CEB4', label: 'Cliente' };
      case 'paciente':
        return { icon: 'medkit', color: '#a78bfa', label: 'Trabajador' };
      default:
        return { icon: 'person', color: '#999', label: 'Usuario' };
    }
  };

  const esActivo = (activo: boolean | number) => activo === true || activo === 1;

  const renderFiltros = () => (
    <View style={[styles.filtersPanel, { backgroundColor: cardBackground, borderColor }]}>
      <TouchableOpacity
        style={styles.filtersHeader}
        onPress={() => setFiltrosAbiertos((v) => !v)}
        activeOpacity={0.85}
      >
        <View style={styles.filtersHeaderLeft}>
          <View style={[styles.filtersIconWrap, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="options-outline" size={18} color={primaryColor} />
          </View>
          <ThemedText style={styles.filtersHeaderTitle}>Filtros</ThemedText>
          {filtrosActivos > 0 ? (
            <View style={[styles.filtersBadge, { backgroundColor: primaryColor }]}>
              <ThemedText style={styles.filtersBadgeText}>{filtrosActivos}</ThemedText>
            </View>
          ) : null}
        </View>
        <Ionicons
          name={filtrosAbiertos ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={primaryColor}
        />
      </TouchableOpacity>

      {filtrosAbiertos ? (
        <View style={styles.filtersBody}>
          <View style={styles.inputContainer}>
            <ThemedText style={styles.label}>Email</ThemedText>
            <TextInput
              style={[styles.input, { borderColor, backgroundColor, color: textColor }]}
              placeholder="Buscar por email..."
              placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
              value={filtroEmail}
              onChangeText={setFiltroEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>

          <View style={styles.inputContainer}>
            <ThemedText style={styles.label}>Nombre</ThemedText>
            <TextInput
              style={[styles.input, { borderColor, backgroundColor, color: textColor }]}
              placeholder="Buscar por nombre..."
              placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
              value={filtroNombre}
              onChangeText={setFiltroNombre}
              autoCapitalize="words"
            />
          </View>

          <TouchableOpacity
            style={[
              styles.checkboxContainer,
              { borderColor },
              filtroFechaReciente && { backgroundColor: primaryColor + '20', borderColor: primaryColor },
            ]}
            onPress={() => setFiltroFechaReciente(!filtroFechaReciente)}
            activeOpacity={0.7}
          >
            <View
              style={[
                styles.checkbox,
                filtroFechaReciente && { backgroundColor: primaryColor, borderColor: primaryColor },
              ]}
            >
              {filtroFechaReciente ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}
            </View>
            <ThemedText style={styles.checkboxLabel}>Creados hoy</ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.searchButton, { backgroundColor: primaryColor }]}
            onPress={() => cargarUsuarios()}
            activeOpacity={0.85}
          >
            <Ionicons name="search" size={18} color="#fff" />
            <ThemedText style={styles.searchButtonText}>Buscar</ThemedText>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );

  const renderUsuario = ({ item: usuario }: { item: UsuarioApi }) => {
    const rolInfo = getRolInfo(usuario.rol);
    const esYo = miId != null && usuario.id === miId;
    const activo = esActivo(usuario.activo);

    return (
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor },
          esYo && { borderColor: primaryColor + '55', backgroundColor: primaryColor + '08' },
        ]}
      >
        <View style={styles.cardContent}>
          <View style={[styles.avatar, { backgroundColor: rolInfo.color + '20' }]}>
            <Ionicons name={rolInfo.icon as any} size={24} color={rolInfo.color} />
          </View>
          <View style={styles.cardInfo}>
            <View style={styles.nameRow}>
              <ThemedText style={styles.cardName} numberOfLines={1}>
                {usuario.nombre_completo || usuario.nombre_usuario}
              </ThemedText>
              {esYo ? (
                <View style={[styles.yoBadge, { backgroundColor: primaryColor }]}>
                  <ThemedText style={styles.yoBadgeText}>Yo</ThemedText>
                </View>
              ) : null}
            </View>
            <ThemedText style={styles.cardEmail} numberOfLines={1}>
              {usuario.email}
            </ThemedText>
            <View style={styles.cardMeta}>
              <View style={[styles.rolBadge, { backgroundColor: rolInfo.color + '20' }]}>
                <Ionicons name={rolInfo.icon as any} size={14} color={rolInfo.color} />
                <ThemedText style={[styles.rolText, { color: rolInfo.color }]}>
                  {rolInfo.label}
                </ThemedText>
              </View>
              {!activo ? (
                <View style={styles.inactivoBadge}>
                  <ThemedText style={styles.inactivoText}>Inactivo</ThemedText>
                </View>
              ) : null}
              <ThemedText style={styles.fechaText}>
                {new Date(usuario.created_at).toLocaleDateString('es-PE')}
              </ThemedText>
            </View>
          </View>
        </View>

        {!esYo ? (
          <View
            ref={(node) => {
              menuBtnRefs.current[usuario.id] = node;
            }}
            style={styles.menuContainer}
            collapsable={false}
          >
            {accionId === usuario.id ? (
              <ActivityIndicator size="small" color={primaryColor} />
            ) : (
              <TouchableOpacity
                style={styles.menuButton}
                onPress={() => abrirMenu(usuario.id)}
                activeOpacity={0.7}
              >
                <Ionicons name="ellipsis-vertical" size={20} color={primaryColor} />
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      </View>
    );
  };

  const dropdownLeft = useMemo(() => {
    if (!menuAnchor) return 8;
    const aligned = menuAnchor.x + menuAnchor.width - DROPDOWN_WIDTH;
    return Math.max(8, Math.min(aligned, screenWidth - DROPDOWN_WIDTH - 8));
  }, [menuAnchor, screenWidth]);

  const dropdownTop = menuAnchor ? menuAnchor.y + menuAnchor.height + 4 : 0;

  const renderMenuDropdown = () => {
    if (!usuarioMenu || menuAbierto == null) return null;

    return (
      <Modal
        visible={menuAbierto != null}
        transparent
        animationType="fade"
        onRequestClose={cerrarMenu}
      >
        <Pressable style={styles.menuOverlay} onPress={cerrarMenu}>
          <Pressable
            style={[
              styles.dropdown,
              {
                top: dropdownTop,
                left: dropdownLeft,
                width: DROPDOWN_WIDTH,
                backgroundColor: cardBackground,
                borderColor,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={styles.dropdownTitle}>Asignar rol</ThemedText>
            {(['manager', 'vendedor', 'cliente'] as const).map((rol) => {
              const info = getRolInfo(rol);
              const isCurrentRol = usuarioMenu.rol === rol;

              return (
                <TouchableOpacity
                  key={rol}
                  style={[
                    styles.dropdownItem,
                    isCurrentRol && { backgroundColor: primaryColor + '10' },
                  ]}
                  onPress={() => cambiarRol(usuarioMenu.id, rol)}
                  disabled={isCurrentRol}
                  activeOpacity={0.7}
                >
                  <Ionicons name={info.icon as any} size={18} color={info.color} />
                  <ThemedText
                    style={[
                      styles.dropdownItemText,
                      isCurrentRol && { color: primaryColor, fontWeight: '600' },
                    ]}
                  >
                    {info.label}
                  </ThemedText>
                  {isCurrentRol ? <Ionicons name="checkmark" size={18} color={primaryColor} /> : null}
                </TouchableOpacity>
              );
            })}

            <View style={[styles.dropdownDivider, { backgroundColor: borderColor }]} />

            <TouchableOpacity
              style={styles.dropdownDelete}
              onPress={() => solicitarEliminar(usuarioMenu)}
              activeOpacity={0.7}
            >
              <Ionicons name="trash-outline" size={18} color="#dc2626" />
              <ThemedText style={styles.dropdownDeleteText}>Eliminar perfil</ThemedText>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    );
  };

  const renderDeleteModal = () => {
    if (!deleteTarget) return null;

    return (
      <Modal
        visible={deleteTarget != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteTarget(null)}
      >
        <Pressable style={styles.confirmOverlay} onPress={() => setDeleteTarget(null)}>
          <Pressable
            style={[styles.confirmCard, { backgroundColor: cardBackground, borderColor }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.confirmIconWrap}>
              <Ionicons name="warning-outline" size={28} color="#dc2626" />
            </View>
            <ThemedText style={styles.confirmTitle}>Eliminar perfil</ThemedText>
            <ThemedText style={styles.confirmMessage}>
              ¿Eliminar permanentemente a{' '}
              <ThemedText style={styles.confirmName}>
                {deleteTarget.nombre_completo || deleteTarget.email}
              </ThemedText>
              ? Esta acción no se puede deshacer.
            </ThemedText>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                style={[styles.confirmBtn, styles.confirmBtnCancel, { borderColor }]}
                onPress={() => setDeleteTarget(null)}
                activeOpacity={0.85}
              >
                <ThemedText style={styles.confirmBtnCancelText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmBtn, styles.confirmBtnDelete]}
                onPress={confirmarEliminar}
                activeOpacity={0.85}
                disabled={accionId === deleteTarget.id}
              >
                {accionId === deleteTarget.id ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.confirmBtnDeleteText}>Eliminar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    );
  };

  return (
    <>
      <TuSaludScreenShell
        title="Gestión de usuarios"
        onBack={() => router.back()}
        scroll={false}
        contentContainerStyle={styles.shellContent}
      >
        <View style={styles.page}>
          {renderFiltros()}

          <ThemedText style={styles.resultsTitle}>Resultados ({usuariosOrdenados.length})</ThemedText>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={20} color="#dc2626" />
              <ThemedText style={styles.errorText}>{error}</ThemedText>
            </View>
          ) : null}

          {cargando ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={primaryColor} />
            </View>
          ) : (
            <FlatList
              data={usuariosOrdenados}
              keyExtractor={(item) => String(item.id)}
              renderItem={renderUsuario}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refrescando}
                  onRefresh={() => {
                    setRefrescando(true);
                    cargarUsuarios(true);
                  }}
                  tintColor={primaryColor}
                />
              }
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Ionicons name="search-outline" size={48} color="#999" />
                  <ThemedText style={styles.emptyText}>
                    No se encontraron usuarios con los filtros aplicados
                  </ThemedText>
                </View>
              }
            />
          )}
        </View>
      </TuSaludScreenShell>

      {renderMenuDropdown()}
      {renderDeleteModal()}
    </>
  );
}

const styles = StyleSheet.create({
  shellContent: {
    flex: 1,
    paddingBottom: 0,
  },
  page: {
    flex: 1,
    minHeight: 0,
    gap: 12,
    paddingHorizontal: 14,
    paddingTop: 16,
  },
  filtersPanel: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
    zIndex: 20,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 6,
      },
      android: { elevation: 3 },
      default: {},
    }),
  },
  filtersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  filtersHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  filtersIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtersHeaderTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  filtersBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtersBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  filtersBody: {
    gap: 14,
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
  },
  inputContainer: {
    gap: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
  },
  input: {
    height: 48,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 15,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    gap: 12,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#999',
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxLabel: {
    fontSize: 14,
    flex: 1,
  },
  searchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 12,
  },
  searchButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  resultsTitle: {
    fontSize: 16,
    fontWeight: '700',
    zIndex: 1,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: {
    flex: 1,
    color: '#dc2626',
    fontSize: 13,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  listContent: {
    gap: 12,
    paddingBottom: 28,
    flexGrow: 1,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 60,
    gap: 16,
  },
  emptyText: {
    fontSize: 14,
    opacity: 0.7,
    textAlign: 'center',
  },
  card: {
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cardContent: {
    flexDirection: 'row',
    flex: 1,
    gap: 12,
    minWidth: 0,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardInfo: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  cardName: {
    fontSize: 16,
    fontWeight: '600',
    flexShrink: 1,
  },
  yoBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  yoBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  cardEmail: {
    fontSize: 14,
    opacity: 0.7,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  rolBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  rolText: {
    fontSize: 12,
    fontWeight: '600',
  },
  inactivoBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#fef3c7',
  },
  inactivoText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#b45309',
  },
  fechaText: {
    fontSize: 12,
    opacity: 0.6,
  },
  menuContainer: {
    minWidth: 36,
    alignItems: 'flex-end',
  },
  menuButton: {
    padding: 8,
  },
  menuOverlay: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  dropdown: {
    position: 'absolute',
    borderRadius: 12,
    borderWidth: 1,
    padding: 8,
    zIndex: 100000,
    elevation: 50,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.18,
        shadowRadius: 12,
      },
      android: { elevation: 12 },
      default: {
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.18)',
      },
    }),
  },
  dropdownTitle: {
    fontSize: 12,
    fontWeight: '600',
    opacity: 0.7,
    marginBottom: 8,
    paddingHorizontal: 8,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 8,
    marginBottom: 4,
  },
  dropdownItemText: {
    fontSize: 14,
    flex: 1,
  },
  dropdownDivider: {
    height: 1,
    marginVertical: 6,
  },
  dropdownDelete: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 8,
  },
  dropdownDeleteText: {
    fontSize: 14,
    flex: 1,
    color: '#dc2626',
    fontWeight: '600',
  },
  confirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  confirmIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#fef2f2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  confirmTitle: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  confirmMessage: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    opacity: 0.85,
  },
  confirmName: {
    fontWeight: '700',
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
    width: '100%',
  },
  confirmBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnCancel: {
    borderWidth: 1,
  },
  confirmBtnCancelText: {
    fontSize: 15,
    fontWeight: '600',
  },
  confirmBtnDelete: {
    backgroundColor: '#dc2626',
  },
  confirmBtnDeleteText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});
