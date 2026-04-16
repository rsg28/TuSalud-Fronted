import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useUser } from '@/contexts/UserContext';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useSedes } from '@/hooks/useSedes';
import { usePrecios } from '@/hooks/usePrecios';
import { useEmoPerfiles, type EmoTipo, type EmoPerfilExamen } from '@/hooks/useEmoPerfiles';

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

function parseEmoTipo(raw: unknown): EmoTipo {
  const t = String(raw ?? '').trim().toUpperCase();
  return (TIPOS_EMO.includes(t as EmoTipo) ? (t as EmoTipo) : 'PREOC') as EmoTipo;
}

type ExamenDraft = EmoPerfilExamen;

export default function EmoPerfilEditarScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const { isManager, isVendedor } = useUser();
  const puedeEmoPerfiles = isManager || isVendedor;

  const params = useLocalSearchParams<{ perfilId?: string; tipo?: string }>();
  const perfilId = params.perfilId ? parseInt(String(params.perfilId), 10) : NaN;
  const tipoSeleccionado = parseEmoTipo(params.tipo);

  const { listarSedes } = useSedes();
  const { buscarExamenes } = usePrecios();
  const { obtenerExamenesPorTipo, guardarExamenesPorTipoReal, eliminarPerfil } = useEmoPerfiles();

  const [sedeId, setSedeId] = useState<number | null>(null);
  const [sedes, setSedes] = useState<Array<{ id: number; nombre: string }>>([]);
  const [loadingSedes, setLoadingSedes] = useState(false);
  const [modalSedeOpen, setModalSedeOpen] = useState(false);

  const [loadingMapeo, setLoadingMapeo] = useState(false);
  const [examenesActuales, setExamenesActuales] = useState<ExamenDraft[]>([]);
  const [draftExamenes, setDraftExamenes] = useState<ExamenDraft[]>([]);

  const [qInput, setQInput] = useState('');
  const [qActive, setQActive] = useState('');
  const [loadingBuscar, setLoadingBuscar] = useState(false);
  const [resultados, setResultados] = useState<Array<{ examen_id: number; nombre_examen: string; precio: number }>>([]);

  const sedeDeshabilitadaPorExamenes = draftExamenes.length > 0;

  const sedeLabel = useMemo(() => {
    if (!sedeId) return 'Selecciona sede';
    return sedes.find((s) => s.id === sedeId)?.nombre ?? `Sede ${sedeId}`;
  }, [sedeId, sedes]);

  useEffect(() => {
    if (!puedeEmoPerfiles) return;
    (async () => {
      setLoadingSedes(true);
      try {
        const list = await listarSedes();
        setSedes(list.map((s) => ({ id: s.id, nombre: s.nombre })));
        if (list.length > 0) setSedeId(list[0].id);
      } catch (err: any) {
        Alert.alert('Error', err?.message ?? 'No se pudieron cargar sedes');
      } finally {
        setLoadingSedes(false);
      }
    })();
  }, [puedeEmoPerfiles, listarSedes]);

  useEffect(() => {
    if (!puedeEmoPerfiles) return;
    if (!Number.isInteger(perfilId) || perfilId <= 0) return;

    (async () => {
      setLoadingMapeo(true);
      try {
        const ex = await obtenerExamenesPorTipo(perfilId, tipoSeleccionado);
        setExamenesActuales(ex);
        setDraftExamenes(ex);
      } catch (err: any) {
        Alert.alert('Error', err?.message ?? 'No se pudo cargar el mapeo del perfil.');
      } finally {
        setLoadingMapeo(false);
      }
    })();
  }, [puedeEmoPerfiles, perfilId, tipoSeleccionado, obtenerExamenesPorTipo]);

  const addExamenDraft = (ex: ExamenDraft) => {
    setDraftExamenes((prev) => {
      if (prev.some((p) => p.examen_id === ex.examen_id)) return prev;
      return [...prev, ex];
    });
  };

  const removeExamenDraft = (examen_id: number) => {
    setDraftExamenes((prev) => prev.filter((x) => x.examen_id !== examen_id));
  };

  const handleBuscarExamenes = async () => {
    const q = qInput.trim();
    if (q.length < 2) {
      Alert.alert('Búsqueda', 'Ingresa al menos 2 caracteres.');
      return;
    }
    if (!sedeId) {
      Alert.alert('Falta sede', 'Selecciona una sede para buscar exámenes.');
      return;
    }

    setLoadingBuscar(true);
    setQActive(q);
    try {
      const res = await buscarExamenes(sedeId, q);
      setResultados(res);
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'No se pudo buscar exámenes');
    } finally {
      setLoadingBuscar(false);
    }
  };

  const handleGuardar = async () => {
    if (!Number.isInteger(perfilId) || perfilId <= 0) {
      Alert.alert('Perfil inválido');
      return;
    }
    try {
      await guardarExamenesPorTipoReal(perfilId, tipoSeleccionado, draftExamenes.map((x) => x.examen_id));
      Alert.alert('Guardado', 'Mapeo del perfil actualizado correctamente.');
      router.back();
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'No se pudo guardar el mapeo.');
    }
  };

  const handleEliminarPerfil = async () => {
    if (!Number.isInteger(perfilId) || perfilId <= 0) {
      Alert.alert('Perfil inválido');
      return;
    }
    Alert.alert(
      'Eliminar perfil',
      'Se eliminará el perfil EMO y sus exámenes asociados. ¿Deseas continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              await eliminarPerfil(perfilId);
              Alert.alert('Eliminado', 'Perfil eliminado correctamente.');
              router.replace('/emo-perfiles');
            } catch (err: any) {
              Alert.alert('Error', err?.message ?? 'No se pudo eliminar el perfil.');
            }
          },
        },
      ]
    );
  };

  const tipoBadge = (
    <View style={[styles.badge, { backgroundColor: primaryColor + '10', borderColor: primaryColor + '35' }]}>
      <ThemedText style={{ color: primaryColor }}>{tipoSeleccionado}</ThemedText>
    </View>
  );

  const deleteHeaderBtn = (
    <TouchableOpacity
      style={[styles.deleteBtn, { borderColor: '#fecaca', backgroundColor: '#fff5f5' }]}
      onPress={handleEliminarPerfil}
      activeOpacity={0.85}
    >
      <Ionicons name="trash-outline" size={18} color="#dc2626" />
    </TouchableOpacity>
  );

  if (!puedeEmoPerfiles) {
    return (
      <TuSaludScreenShell title="Editar perfil EMO" onBack={() => router.back()} maxContentWidth={980}>
        <View style={{ marginBottom: 6 }}>
          <ThemedText style={{ marginBottom: 6 }}>Acceso restringido</ThemedText>
          <ThemedText style={{ opacity: 0.8 }}>
            Solo personal interno (manager o vendedor) puede editar perfiles EMO.
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  return (
    <>
      <TuSaludScreenShell
        title="Editar perfil EMO"
        onBack={() => router.back()}
        maxContentWidth={980}
        headerSubtitle={tipoBadge}
        headerRight={deleteHeaderBtn}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
          <View style={[styles.card, { borderColor: primaryColor + '25' }]}>
            <ThemedText style={styles.sectionTitle}>Sede para buscar exámenes</ThemedText>
            <View style={styles.sedeRow}>
              <TouchableOpacity
                style={[
                  styles.selectBtn,
                  { borderColor: primaryColor + '40' },
                  sedeDeshabilitadaPorExamenes && { opacity: 0.6 },
                ]}
                onPress={() => setModalSedeOpen(true)}
                activeOpacity={0.85}
                disabled={loadingSedes || sedeDeshabilitadaPorExamenes}
              >
                <Ionicons name="business-outline" size={18} color={primaryColor} />
                <ThemedText style={{ flex: 1, marginLeft: 10, color: '#334155' }} numberOfLines={1}>
                  {loadingSedes ? 'Cargando...' : sedeLabel}
                </ThemedText>
                <Ionicons name="chevron-down" size={18} color={primaryColor} />
              </TouchableOpacity>

              {sedeDeshabilitadaPorExamenes && (
                <ThemedText style={styles.sedeDisableMsg} numberOfLines={2}>
                  Sede fijada mientras tengas exámenes asignados.
                </ThemedText>
              )}
            </View>
          </View>

          <View style={[styles.card, { borderColor: primaryColor + '25' }]}>
          <View style={styles.rowBetween}>
            <ThemedText style={styles.sectionTitle}>Agregar exámenes</ThemedText>
            {loadingBuscar ? <ActivityIndicator color={primaryColor} /> : null}
          </View>

          <View style={styles.searchRow}>
            <View style={[styles.searchInputWrap, { borderColor: primaryColor + '40' }]}>
              <TextInput
                placeholder="Buscar por nombre (min 2)"
                value={qInput}
                onChangeText={setQInput}
                style={styles.searchInput}
                placeholderTextColor="#94a3b8"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <TouchableOpacity
              style={[styles.searchBtn, { backgroundColor: primaryColor }]}
              onPress={handleBuscarExamenes}
              disabled={loadingBuscar}
              activeOpacity={0.85}
            >
              <Ionicons name="search" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          <View style={{ marginTop: 12 }}>
            {resultados.length === 0 && qActive ? (
              <ThemedText style={{ opacity: 0.75 }}>Sin resultados para "{qActive}".</ThemedText>
            ) : null}
            {resultados.map((r) => {
              const already = draftExamenes.some((d) => d.examen_id === r.examen_id);
              return (
                <View key={r.examen_id} style={styles.resultItem}>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={{ color: '#111827' }} numberOfLines={1}>
                      {r.nombre_examen}
                    </ThemedText>
                    <ThemedText style={{ opacity: 0.7 }}>ID: {r.examen_id}</ThemedText>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.addBtn,
                      { backgroundColor: already ? '#e5e7eb' : primaryColor, borderColor: already ? '#e5e7eb' : primaryColor + '20' },
                    ]}
                    onPress={() => {
                      if (already) return;
                      addExamenDraft({ examen_id: r.examen_id, nombre_examen: r.nombre_examen, precio: r.precio });
                      // Cerrar lista de búsqueda y limpiar barra
                      setResultados([]);
                      setQInput('');
                      setQActive('');
                    }}
                    disabled={already}
                    activeOpacity={0.85}
                  >
                    <Ionicons name={already ? 'checkmark' : 'add'} size={18} color={already ? '#666' : '#fff'} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        </View>

          <View style={[styles.card, { borderColor: primaryColor + '25' }]}>
          <View style={styles.rowBetween}>
            <ThemedText style={styles.sectionTitle}>Exámenes del mapeo</ThemedText>
            {loadingMapeo ? <ActivityIndicator color={primaryColor} /> : null}
          </View>

          {draftExamenes.length === 0 ? (
            <ThemedText style={{ opacity: 0.75, marginTop: 10 }}>
              No hay exámenes asignados para este perfil y tipo. Puedes buscarlos y agregarlos.
            </ThemedText>
          ) : (
            <View style={{ marginTop: 12, gap: 10 }}>
              {draftExamenes.map((ex) => (
                <View key={ex.examen_id} style={styles.mappedItem}>
                  <View style={{ flex: 1 }}>
              <ThemedText style={{ color: '#111827' }} numberOfLines={1}>
                      {ex.nombre_examen}
                    </ThemedText>
                    <ThemedText style={{ opacity: 0.7 }}>ID: {ex.examen_id}</ThemedText>
                  </View>
                  <TouchableOpacity style={styles.removeBtn} onPress={() => removeExamenDraft(ex.examen_id)} activeOpacity={0.85}>
                    <Ionicons name="close" size={18} color="#e74c3c" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          <View style={{ flexDirection: isDesktop ? 'row' : 'column', gap: 10, marginTop: 18 }}>
            <TouchableOpacity
              style={[styles.secondaryBtn, { borderColor: primaryColor + '45' }]}
              onPress={() => setDraftExamenes([])}
              activeOpacity={0.85}
            >
              <Ionicons name="trash-bin-outline" size={18} color={primaryColor} />
              <ThemedText style={{ color: primaryColor, marginLeft: 8 }}>Limpiar</ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: primaryColor }]}
              onPress={handleGuardar}
              disabled={loadingMapeo}
              activeOpacity={0.85}
            >
              <Ionicons name="save-outline" size={18} color="#fff" />
              <ThemedText style={{ color: '#fff', marginLeft: 8 }}>Guardar</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      </TuSaludScreenShell>

      {/* Modal sede */}
      <Modal visible={modalSedeOpen} transparent animationType="fade" onRequestClose={() => setModalSedeOpen(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setModalSedeOpen(false)}>
          <Pressable style={[styles.modalCard, { borderColor: primaryColor + '25' }]} onPress={() => {}}>
            <ThemedText style={[styles.modalTitle, { color: primaryColor }]}>Selecciona sede</ThemedText>
            <ScrollView style={{ marginTop: 10, maxHeight: 360 }}>
              {sedes.map((s) => {
                const selected = s.id === sedeId;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.modalItem, selected && { backgroundColor: primaryColor + '10', borderColor: primaryColor + '45' }]}
                    onPress={() => {
                      setSedeId(s.id);
                      setModalSedeOpen(false);
                      setResultados([]);
                      setQInput('');
                      setQActive('');
                    }}
                    activeOpacity={0.85}
                  >
                    <ThemedText style={{ flex: 1, color: selected ? primaryColor : '#111827' }} numberOfLines={1}>
                      {s.nombre}
                    </ThemedText>
                    {selected ? <Ionicons name="checkmark-circle" size={18} color={primaryColor} /> : null}
                  </TouchableOpacity>
                );
              })}
              {sedes.length === 0 ? <ThemedText style={{ opacity: 0.7 }}>No hay sedes.</ThemedText> : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, alignSelf: 'flex-start' },
  content: { gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(15, 23, 42, 0.08)',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 },
    elevation: 2,
  },
  sectionTitle: { fontSize: 16, fontWeight: '400', marginBottom: 8, color: '#334155' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  searchRow: { flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  searchInputWrap: { flex: 1, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff' },
  searchInput: { padding: 0, margin: 0, minHeight: 22, fontSize: 15, color: '#334155' },
  searchBtn: { borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center' },
  resultItem: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  addBtn: {
    borderWidth: 1,
    borderRadius: 12,
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mappedItem: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#f1f5f9',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#fff',
  },
  removeBtn: { padding: 8, borderRadius: 10, borderWidth: 1, borderColor: '#fee2e2', backgroundColor: '#fff' },
  selectBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#fff' },
  sedeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, flex: 1 },
  sedeDisableMsg: { color: '#dc2626', fontSize: 12, lineHeight: 14, maxWidth: 220, marginTop: 6, flexShrink: 1 },
  primaryBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 12, minHeight: 48 },
  secondaryBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, paddingVertical: 12, borderWidth: 1, paddingHorizontal: 12, minHeight: 48 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 18 },
  modalCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, padding: 16 },
  modalTitle: { fontSize: 16, fontWeight: '400', marginBottom: 10 },
  modalItem: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginBottom: 10,
  },
  secondaryBtnText: { color: '#fff', fontWeight: '400' },
  deleteBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

