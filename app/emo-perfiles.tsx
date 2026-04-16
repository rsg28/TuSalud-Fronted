import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  Alert,
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useUser } from '@/contexts/UserContext';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useEmoPerfiles, type EmoPerfilConExamenes, type EmoTipo } from '@/hooks/useEmoPerfiles';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { readExcelAllSheetsForConsole } from '@/components/ventas/VentasPedidos';
import { logTablaCeldasEnConsola } from '@/utils/pdfTablasConsole';

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

function normalizeInput(s: string) {
  return (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export default function EmoPerfilesScreen() {
  const isDesktop = useIsDesktop();
  const primaryColor = useThemeColor({}, 'primary');

  const { isManager, isVendedor } = useUser();
  const puedeEmoPerfiles = isManager || isVendedor;
  const { listarPerfilesFiltrados, crearPerfil, eliminarPerfil } = useEmoPerfiles();

  const [loading, setLoading] = useState(false);
  const [perfiles, setPerfiles] = useState<EmoPerfilConExamenes[]>([]);

  const [tipoFiltro, setTipoFiltro] = useState<EmoTipo>('PREOC');

  // Search: NO consulta mientras escribes, solo al click en el icono.
  const [searchInput, setSearchInput] = useState('');
  const [searchActive, setSearchActive] = useState('');

  const [tipoDropdownOpen, setTipoDropdownOpen] = useState(false);
  const [filterBtnLayout, setFilterBtnLayout] = useState<null | { x: number; y: number; width: number; height: number }>(null);
  const filterBtnMeasureRef = useRef<any>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [tipoNuevo, setTipoNuevo] = useState<EmoTipo>('PREOC');
  const [loadingCreate, setLoadingCreate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<null | { id: number; nombre: string }>(null);
  const [loadingDelete, setLoadingDelete] = useState(false);
  const [cargandoArchivo, setCargandoArchivo] = useState(false);

  const fetchPerfiles = async (opts?: { search?: string; tipo?: EmoTipo }) => {
    setLoading(true);
    try {
      const q = typeof opts?.search === 'string' && opts.search.trim().length > 0 ? opts.search : '';
      // Mostrar todos los perfiles creados (aunque no tengan exámenes en el tipo seleccionado).
      const list = await listarPerfilesFiltrados({ q });
      setPerfiles(list);
    } finally {
      setLoading(false);
    }
  };

  // Primer fetch (y cuando cambia el tipo). Sin consultar mientras se escribe.
  useEffect(() => {
    if (!puedeEmoPerfiles) return;
    fetchPerfiles({ search: searchActive });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puedeEmoPerfiles, tipoFiltro]);

  const handleSubirArchivoPerfil = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
        base64: false,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      const nombre = (asset.name || '').toLowerCase();
      const mime = (asset.mimeType || '').toLowerCase();
      const esPdf = mime === 'application/pdf' || /\.pdf$/i.test(nombre);
      const esExcel =
        mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        mime === 'application/vnd.ms-excel' ||
        /\.(xlsx|xls)$/i.test(nombre);

      if (!esPdf && !esExcel) {
        console.log('[EmoPerfiles] Formato no soportado:', { nombre: asset.name, mime: asset.mimeType });
        return;
      }

      setCargandoArchivo(true);

      if (esPdf) {
        const token = await storage.getToken();
        if (!token) {
          console.log('[EmoPerfiles] No hay token de sesión para leer PDF en servidor.');
          return;
        }

        const res = await api.importPdfPerfilTablas(
          {
            uri: asset.uri,
            name: asset.name,
            file: Platform.OS === 'web' ? (asset.file ?? null) : null,
            mimeType: asset.mimeType ?? 'application/pdf',
          },
          token
        );

        console.group(`[EmoPerfiles] PDF (tablas): ${asset.name ?? '(sin nombre)'}`);
        console.log('Meta:', { numpages: res.numpages, tablas: res.tables?.length ?? 0 });
        (res.tables || []).forEach((t) => {
          console.group(`Tabla ${t.id}: ${t.nombre} (${t.filas}×${t.columnas})`);
          logTablaCeldasEnConsola(t.celdas, 'Vista en rejilla (columnas = col 1, col 2, …):');
          console.groupEnd();
        });
        console.groupEnd();
        return;
      }

      const sheets = await readExcelAllSheetsForConsole(asset);
      console.group(`[EmoPerfiles] Excel leído: ${asset.name ?? '(sin nombre)'}`);
      console.log('Resumen:', {
        totalSheets: sheets.length,
        sheetNames: sheets.map((s) => s.sheetName),
      });
      for (const sheet of sheets) {
        console.group(`Hoja: ${sheet.sheetName}`);
        console.log('Encabezados:', sheet.headers);
        console.log('Secciones tabla:', sheet.tableSections);
        if (sheet.parsedSubTables?.length) {
          sheet.parsedSubTables.forEach((t, idx) => {
            console.log(`Subtabla ${idx + 1}:`, t.label, t.columnNames, t.dataRows);
          });
        }
        console.groupEnd();
      }
      console.groupEnd();
    } catch (e: any) {
      console.error('[EmoPerfiles] Error al leer archivo:', e?.message ?? e);
    } finally {
      setCargandoArchivo(false);
    }
  }, []);

  if (!puedeEmoPerfiles) {
    return (
      <TuSaludScreenShell title="Perfiles EMO" onBack={() => router.back()} maxContentWidth={900}>
        <View style={[styles.card, { borderColor: '#e5e7eb' }]}>
          <ThemedText style={styles.cardTitle}>Acceso restringido</ThemedText>
          <ThemedText style={{ opacity: 0.8, marginTop: 6 }}>
            Solo personal interno (manager o vendedor) puede administrar perfiles EMO.
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const handleSearch = async () => {
    const active = normalizeInput(searchInput);
    setSearchActive(active);
    setTipoDropdownOpen(false);
    await fetchPerfiles({ search: active });
  };

  const limpiarBusquedaYRecargar = async () => {
    setSearchInput('');
    setSearchActive('');
    setTipoDropdownOpen(false);
    await fetchPerfiles({ search: '' });
  };

  const handleChangeTipo = (t: EmoTipo) => {
    setTipoFiltro(t);
    setTipoDropdownOpen(false);
  };

  const actualizarPosicionFiltroDropdown = () => {
    try {
      const r = filterBtnMeasureRef.current;
      if (r && typeof r.measureInWindow === 'function') {
        r.measureInWindow((x: number, y: number, width: number, height: number) => {
          setFilterBtnLayout({ x, y, width, height });
        });
        return;
      }
    } catch {
      // fallback: ignorar y usar layout previo
    }
  };

  const handleEliminar = async (perfilId: number, nombre: string) => {
    setDeleteTarget({ id: perfilId, nombre });
  };

  const confirmarEliminar = async () => {
    if (!deleteTarget) return;
    setLoadingDelete(true);
    try {
      await eliminarPerfil(deleteTarget.id);
      setDeleteTarget(null);
      await fetchPerfiles({ search: searchActive });
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'No se pudo eliminar el perfil.');
    } finally {
      setLoadingDelete(false);
    }
  };

  const handleCrear = async () => {
    const nombre = nombreNuevo.trim();
    setCreateError(null);
    if (!nombre) {
      setCreateError('Ingresa un nombre para el perfil.');
      return;
    }
    const nombreNorm = normalizeInput(nombre);
    const existeLocal = perfiles.some((p) => normalizeInput(p.nombre) === nombreNorm);
    if (existeLocal) {
      setCreateError('Ya existe un perfil con ese nombre. Usa otro nombre.');
      return;
    }
    setLoadingCreate(true);
    try {
      const perfil = await crearPerfil(nombre);
      setNombreNuevo('');
      setTipoNuevo(tipoFiltro);
      setCreateModalOpen(false);
      // Refrescar en background; no bloquear navegación por posibles errores/filtros.
      void fetchPerfiles({ search: searchActive }).catch(() => {});
      router.push({
        pathname: '/emo-perfiles/[perfilId]',
        params: { perfilId: String(perfil.id), tipo: tipoNuevo },
      });
    } catch (err: any) {
      const msg = String(err?.message ?? '');
      if (msg.toLowerCase().includes('ya existe')) {
        setCreateError('Ya existe un perfil con ese nombre. Usa otro nombre.');
      } else {
        setCreateError(msg || 'No se pudo crear el perfil.');
      }
    } finally {
      setLoadingCreate(false);
    }
  };

  const addButton = (
    <TouchableOpacity
      style={[styles.primaryBtn, { backgroundColor: primaryColor }]}
      onPress={() => {
        setTipoNuevo(tipoFiltro);
        setCreateError(null);
        setNombreNuevo('');
        setCreateModalOpen(true);
      }}
      activeOpacity={0.85}
    >
      <Ionicons name="add" size={18} color="#fff" />
      <ThemedText style={styles.primaryBtnText}>Añadir</ThemedText>
    </TouchableOpacity>
  );

  const uploadButton = (
    <TouchableOpacity
      style={[styles.secondaryHeaderBtn, { borderColor: primaryColor + '40' }]}
      onPress={handleSubirArchivoPerfil}
      disabled={cargandoArchivo}
      activeOpacity={0.85}
    >
      {cargandoArchivo ? (
        <ActivityIndicator size="small" color={primaryColor} />
      ) : (
        <Ionicons name="cloud-upload-outline" size={18} color={primaryColor} />
      )}
      <ThemedText style={[styles.secondaryHeaderBtnText, { color: primaryColor }]}>Archivo</ThemedText>
    </TouchableOpacity>
  );

  const headerRight = (
    <View style={styles.headerRightRow}>
      {uploadButton}
      {addButton}
    </View>
  );

  return (
    <>
      <TuSaludScreenShell
        title="Perfiles EMO"
        onBack={() => router.back()}
        maxContentWidth={900}
        headerRight={headerRight}
        contentContainerStyle={styles.shellContent}
        showsVerticalScrollIndicator={false}
      >
          <View style={[styles.card, { borderColor: primaryColor + '25' }]}>
            <ThemedText style={styles.cardTitle}>Buscar y filtrar</ThemedText>

            <View style={styles.searchRow}>
              <View style={[styles.searchInputWrap, { borderColor: primaryColor + '30' }]}>
                <Ionicons name="search" size={18} color={primaryColor} style={{ marginRight: 10 }} />
                <TextInput
                  placeholder="Buscar por nombre de perfil"
                  value={searchInput}
                  onChangeText={setSearchInput}
                  style={styles.searchInput}
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              <View
                style={[styles.filterAnchor, !isDesktop && { width: '100%' }]}
                ref={filterBtnMeasureRef}
                onLayout={(e) => setFilterBtnLayout(e.nativeEvent.layout as any)}
              >
                <TouchableOpacity
                  style={[styles.filterBtn, { borderColor: primaryColor + '30' }]}
                  onPress={() => {
                    const next = !tipoDropdownOpen;
                    setTipoDropdownOpen(next);
                    if (next) {
                      // Espera 1 tick para que RN renderice y el measureInWindow sea consistente
                      setTimeout(actualizarPosicionFiltroDropdown, 0);
                    }
                  }}
                  activeOpacity={0.85}
                >
                  <Ionicons name="filter" size={18} color={primaryColor} />
                  <ThemedText style={styles.filterLabel}>{tipoFiltro}</ThemedText>
                  <Ionicons name={tipoDropdownOpen ? 'chevron-up' : 'chevron-down'} size={18} color={primaryColor} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.searchActionRow}>
              <TouchableOpacity
                style={[styles.searchGoBtn, { backgroundColor: primaryColor }]}
                onPress={handleSearch}
                disabled={loading}
                activeOpacity={0.85}
              >
                <Ionicons name="search" size={18} color="#fff" />
                <ThemedText style={styles.searchGoBtnText}>Buscar</ThemedText>
              </TouchableOpacity>
            </View>
          </View>

          {loading ? (
            <View style={{ paddingVertical: 20 }}>
              <ActivityIndicator size="large" color={primaryColor} />
            </View>
          ) : perfiles.length === 0 ? (
            <View
              style={[
                styles.emptyStateCard,
                { borderColor: primaryColor + '22', backgroundColor: primaryColor + '06' },
              ]}
            >
              <Ionicons
                name={searchActive.length > 0 ? 'search-outline' : 'folder-open-outline'}
                size={40}
                color={primaryColor}
                style={{ marginBottom: 12, opacity: 0.85 }}
              />
              {searchActive.length > 0 ? (
                <>
                  <ThemedText style={styles.emptyStateTitle}>No se encontraron perfiles</ThemedText>
                  <ThemedText style={styles.emptyStateBody}>
                    No hay ningún perfil que coincida con «{searchInput.trim() || searchActive}». Pruebe con otro
                    nombre o limpie la búsqueda para ver todos los perfiles.
                  </ThemedText>
                  <TouchableOpacity
                    style={[styles.emptyStateBtn, { borderColor: primaryColor + '40' }]}
                    onPress={limpiarBusquedaYRecargar}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="close-circle-outline" size={20} color={primaryColor} />
                    <ThemedText style={[styles.emptyStateBtnText, { color: primaryColor }]}>
                      Limpiar búsqueda
                    </ThemedText>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <ThemedText style={styles.emptyStateTitle}>No hay perfiles EMO</ThemedText>
                  <ThemedText style={styles.emptyStateBody}>
                    Cree el primero con el botón «Añadir». Luego podrá asignar exámenes por tipo (PREOC, ANUAL,
                    etc.).
                  </ThemedText>
                </>
              )}
            </View>
          ) : (
            <View style={styles.list}>
              {perfiles.map((p) => {
                const examenesTipo = p.examenes_por_tipo?.[tipoFiltro] ?? [];
                const count = examenesTipo.length;
                const maxVisibles = 10;
                const visibles = examenesTipo.slice(0, maxVisibles);
                const restantes = Math.max(0, count - visibles.length);
                return (
                  <View key={p.id} style={[styles.profileCard, { borderColor: primaryColor + '25' }]}>
                    <View style={styles.profileCardHeader}>
                      <View style={styles.profileMain}>
                        <ThemedText style={styles.profileName} numberOfLines={2}>
                          {p.nombre}
                        </ThemedText>
                        <ThemedText style={styles.profileMeta}>
                          Tipo {tipoFiltro} · {count} examen{count !== 1 ? 'es' : ''}
                        </ThemedText>
                      </View>

                      <View style={styles.actions}>
                        <TouchableOpacity
                          style={[styles.iconBtn, styles.iconBtnDelete, { borderColor: '#fecaca' }]}
                          onPress={() => handleEliminar(p.id, p.nombre)}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel={`Eliminar perfil ${p.nombre}`}
                        >
                          <Ionicons name="trash-outline" size={20} color="#e74c3c" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.iconBtn, { borderColor: primaryColor + '35' }]}
                          onPress={() =>
                            router.push({
                              pathname: '/emo-perfiles/[perfilId]',
                              params: { perfilId: String(p.id), tipo: tipoFiltro },
                            })
                          }
                          activeOpacity={0.85}
                          accessibilityLabel={`Editar perfil ${p.nombre}`}
                        >
                          <Ionicons name="create-outline" size={20} color={primaryColor} />
                        </TouchableOpacity>
                      </View>
                    </View>

                    <ThemedText style={[styles.examenesListLabel, { color: primaryColor }]}>
                      Exámenes en este perfil ({tipoFiltro})
                    </ThemedText>
                    {count === 0 ? (
                      <ThemedText style={styles.examenesListEmpty}>
                        Ningún examen asignado para {tipoFiltro}. Pulse el lápiz para añadirlos.
                      </ThemedText>
                    ) : (
                      <View style={styles.examenesChipsWrap}>
                        {visibles.map((ex) => (
                          <View
                            key={`${p.id}-${ex.examen_id}`}
                            style={[styles.examenChip, { borderColor: primaryColor + '28' }]}
                          >
                            <ThemedText style={styles.examenChipText} numberOfLines={2}>
                              {ex.nombre_examen}
                            </ThemedText>
                          </View>
                        ))}
                        {restantes > 0 ? (
                          <View style={[styles.examenChip, styles.examenChipMore, { borderColor: primaryColor + '35' }]}>
                            <ThemedText style={[styles.examenChipText, { fontWeight: '800' }]}>
                              +{restantes} más
                            </ThemedText>
                          </View>
                        ) : null}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
      </TuSaludScreenShell>

      {/* Dropdown del filtro (render en Modal para que no quede tapado). */}
      <Modal
        visible={tipoDropdownOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTipoDropdownOpen(false)}
      >
        <Pressable style={{ flex: 1 }} onPress={() => setTipoDropdownOpen(false)}>
          <View
            style={{
              position: 'absolute',
              left: filterBtnLayout ? filterBtnLayout.x : 0,
              top: filterBtnLayout ? filterBtnLayout.y + filterBtnLayout.height + 6 : 60,
              width: filterBtnLayout ? filterBtnLayout.width : 180,
              borderWidth: 1,
              borderRadius: 14,
              overflow: 'hidden',
              backgroundColor: '#fff',
              zIndex: 1000000,
              elevation: 50,
              borderColor: primaryColor + '25',
            }}
          >
            {TIPOS_EMO.map((t) => {
              const selected = t === tipoFiltro;
              return (
                <TouchableOpacity
                  key={t}
                  style={[
                    {
                      paddingHorizontal: 14,
                      paddingVertical: 12,
                      borderBottomWidth: 1,
                      borderBottomColor: '#e5e7eb',
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    },
                    selected && { backgroundColor: primaryColor + '10', borderColor: primaryColor + '50' },
                  ]}
                  onPress={() => handleChangeTipo(t)}
                  activeOpacity={0.85}
                >
                  <ThemedText
                    style={{
                      fontWeight: selected ? '800' : '700',
                      color: selected ? primaryColor : '#111827',
                      fontSize: 14,
                      lineHeight: 20,
                    }}
                  >
                    {t}
                  </ThemedText>
                  {selected && <Ionicons name="checkmark-circle" size={18} color={primaryColor} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>

      {/* Modal: crear perfil */}
      <Modal visible={createModalOpen} transparent animationType="fade" onRequestClose={() => setCreateModalOpen(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setCreateModalOpen(false)}>
          <Pressable
            style={[styles.modalCard, { borderColor: primaryColor + '25' }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeaderRow}>
              <View style={[styles.modalIconWrap, { backgroundColor: primaryColor + '12' }]}>
                <Ionicons name="flask-outline" size={20} color={primaryColor} />
              </View>
              <ThemedText style={[styles.modalTitle, { color: primaryColor }]}>Nuevo perfil EMO</ThemedText>
            </View>
            <ThemedText style={styles.modalSubtitle}>
              Escribe el nombre del perfil. Luego asignas exámenes desde la edición.
            </ThemedText>

            <View style={styles.modalBody}>
              <TextInput
                placeholder="Nombre del perfil"
                value={nombreNuevo}
                onChangeText={(v) => {
                  setNombreNuevo(v);
                  if (createError) setCreateError(null);
                }}
                style={[styles.input, { borderColor: primaryColor + '40' }]}
              />
              {createError ? <ThemedText style={styles.createErrorText}>{createError}</ThemedText> : null}
              <View>
                <ThemedText style={styles.tipoLabel}>Tipo EMO inicial</ThemedText>
                <View style={styles.tiposRow}>
                  {TIPOS_EMO.map((t) => {
                    const selected = t === tipoNuevo;
                    return (
                      <TouchableOpacity
                        key={t}
                        style={[
                          styles.tipoChip,
                          {
                            borderColor: selected ? primaryColor + '50' : '#e5e7eb',
                            backgroundColor: selected ? primaryColor + '12' : '#fff',
                          },
                        ]}
                        onPress={() => setTipoNuevo(t)}
                        activeOpacity={0.85}
                      >
                        <ThemedText
                          style={{
                            fontWeight: selected ? '800' : '700',
                            color: selected ? primaryColor : '#334155',
                          }}
                        >
                          {t}
                        </ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: '#e5e7eb' }]}
                  onPress={() => {
                    setCreateModalOpen(false);
                    setTipoNuevo(tipoFiltro);
                    setCreateError(null);
                  }}
                >
                  <ThemedText style={styles.secondaryBtnText}>Cancelar</ThemedText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryBtnWide, { backgroundColor: primaryColor }]}
                  onPress={handleCrear}
                  disabled={loadingCreate}
                >
                  {loadingCreate ? <ActivityIndicator color="#fff" /> : <Ionicons name="add" size={18} color="#fff" />}
                  <ThemedText style={styles.primaryBtnText}>
                    {loadingCreate ? 'Creando...' : 'Crear'}
                  </ThemedText>
                </TouchableOpacity>
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: confirmar eliminación */}
      <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={() => !loadingDelete && setDeleteTarget(null)}>
        <Pressable style={styles.modalOverlay} onPress={() => !loadingDelete && setDeleteTarget(null)}>
          <Pressable
            style={[styles.modalCard, { borderColor: '#fecaca' }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeaderRow}>
              <View style={[styles.modalIconWrap, { backgroundColor: '#fee2e2' }]}>
                <Ionicons name="trash-outline" size={20} color="#dc2626" />
              </View>
              <ThemedText style={[styles.modalTitle, { color: '#dc2626' }]}>Eliminar perfil</ThemedText>
            </View>
            <ThemedText style={styles.modalSubtitle}>
              Se eliminará el perfil {deleteTarget ? `"${deleteTarget.nombre}"` : ''} y sus exámenes asociados.
            </ThemedText>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { borderColor: '#e5e7eb' }]}
                onPress={() => setDeleteTarget(null)}
                disabled={loadingDelete}
              >
                <ThemedText style={styles.secondaryBtnText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtnWide, { backgroundColor: '#dc2626' }]}
                onPress={confirmarEliminar}
                disabled={loadingDelete}
              >
                {loadingDelete ? <ActivityIndicator color="#fff" /> : <Ionicons name="trash-outline" size={18} color="#fff" />}
                <ThemedText style={styles.primaryBtnText}>
                  {loadingDelete ? 'Eliminando...' : 'Eliminar'}
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  shellContent: { gap: 14, paddingBottom: 36 },

  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },

  searchRow: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  searchInputWrap: { flex: 1, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff' },
  filterAnchor: { position: 'relative', alignSelf: 'flex-start', width: 180, zIndex: 10000, elevation: 20 },
  searchInput: {
    flex: 1,
    padding: 0,
    margin: 0,
    minHeight: 22,
    fontSize: 15,
    color: '#334155',
  },
  searchActionRow: { marginTop: 12 },
  searchGoBtn: { borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'center' },
  searchGoBtnText: { color: '#fff', fontWeight: '700' },

  filterBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    justifyContent: 'space-between',
    minWidth: 180,
  },
  filterLabel: { fontWeight: '700', flex: 1, fontSize: 14, lineHeight: 20, color: '#334155' },
  dropdown: {
    position: 'absolute',
    top: '100%',
    marginTop: 8,
    left: 0,
    right: 0,
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#fff',
    zIndex: 100000,
    elevation: 30,
  },
  dropdownItem: { paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#e5e7eb', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },

  list: { gap: 12, marginTop: 4 },
  emptyStateCard: {
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    marginTop: 4,
  },
  emptyStateTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center', marginBottom: 8 },
  emptyStateBody: {
    fontSize: 14,
    lineHeight: 21,
    opacity: 0.82,
    textAlign: 'center',
    maxWidth: 400,
    marginBottom: 16,
  },
  emptyStateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1.5,
    backgroundColor: '#fff',
  },
  emptyStateBtnText: { fontSize: 15, fontWeight: '700' },
  profileCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    backgroundColor: '#fff',
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 0,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  profileCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 4,
  },
  profileMain: { flex: 1, minWidth: 0 },
  profileName: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
  profileMeta: { marginTop: 6, opacity: 0.72, fontWeight: '600', fontSize: 13 },
  examenesListLabel: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.2,
    marginTop: 12,
    marginBottom: 8,
  },
  examenesListEmpty: { fontSize: 13, opacity: 0.68, lineHeight: 19 },
  examenesChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  examenChip: {
    maxWidth: '100%',
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: '#f8fafc',
  },
  examenChipMore: { backgroundColor: '#fff' },
  examenChipText: { fontSize: 12, fontWeight: '600', color: '#334155', lineHeight: 16 },
  actions: { flexDirection: 'row', gap: 10, flexShrink: 0 },
  iconBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.02,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  iconBtnDelete: {
    backgroundColor: '#fff5f5',
  },

  headerRightRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondaryHeaderBtn: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    backgroundColor: '#fff',
  },
  secondaryHeaderBtnText: { fontWeight: '700', fontSize: 13 },

  primaryBtn: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', gap: 8, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '700', marginLeft: 6 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 18 },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    backgroundColor: '#fff',
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  modalIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 18, fontWeight: '700', flexShrink: 1 },
  modalSubtitle: { opacity: 0.8, lineHeight: 20 },
  modalBody: { marginTop: 14, gap: 12 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  tipoLabel: { fontSize: 13, fontWeight: '700', color: '#334155', marginBottom: 8 },
  tiposRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tipoChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },

  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: '#fff' },
  createErrorText: { color: '#dc2626', fontSize: 13, fontWeight: '600', marginTop: -4 },
  secondaryBtn: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center', minHeight: 46, minWidth: 110 },
  secondaryBtnText: { fontWeight: '700', color: '#334155' },
  primaryBtnWide: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, justifyContent: 'center', alignItems: 'center', flex: 1, flexDirection: 'row', gap: 10, minHeight: 46 },
});

