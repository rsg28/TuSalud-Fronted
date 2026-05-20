/**
 * EmoVisibilidadModal
 *
 * Modal compartido para editar la visibilidad de un perfil EMO:
 * - GLOBAL: disponible para todas las empresas (sin asignaciones).
 * - PRIVADO: requiere al menos una empresa o grupo asignado.
 *
 * Soporta búsqueda con debounce para no enlistar centenares de empresas a la vez.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useEmpresas, type Empresa } from '@/hooks/useEmpresas';
import { useGruposEmpresariales, type GrupoEmpresarial } from '@/hooks/useGruposEmpresariales';
import { useEmoPerfiles, type EmoVisibilidad } from '@/hooks/useEmoPerfiles';

const MAX_VISIBLES = 8;

export interface EmoVisibilidadModalTarget {
  perfilId: number;
  nombre: string;
  visibilidad: EmoVisibilidad;
  empresas: { empresa_id: number; nombre: string; ruc?: string | null }[];
  grupos: { grupo_id: number; nombre: string; empresas_count?: number }[];
}

interface Props {
  target: EmoVisibilidadModalTarget | null;
  onClose: () => void;
  onSaved?: () => void;
}

export function EmoVisibilidadModal({ target, onClose, onSaved }: Props) {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBg = useThemeColor({}, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textColor = useThemeColor({}, 'text');
  const subText = '#64748b';

  const { getAllEmpresas } = useEmpresas();
  const { listarGrupos } = useGruposEmpresariales();
  const { actualizarVisibilidad } = useEmoPerfiles();

  const [vis, setVis] = useState<EmoVisibilidad>('GLOBAL');
  const [empresaIds, setEmpresaIds] = useState<number[]>([]);
  const [grupoIds, setGrupoIds] = useState<number[]>([]);
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [grupos, setGrupos] = useState<GrupoEmpresarial[]>([]);
  const [busqEmpresa, setBusqEmpresa] = useState('');
  const [busqGrupo, setBusqGrupo] = useState('');
  const [tab, setTab] = useState<'empresas' | 'grupos'>('empresas');
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);

  /** Sincroniza el estado del modal cada vez que se abre con un nuevo target. */
  useEffect(() => {
    if (!target) return;
    setVis(target.visibilidad);
    setEmpresaIds(target.empresas.map((e) => e.empresa_id));
    setGrupoIds(target.grupos.map((g) => g.grupo_id));
    setBusqEmpresa('');
    setBusqGrupo('');
    setTab(target.empresas.length > 0 || target.grupos.length === 0 ? 'empresas' : 'grupos');
  }, [target]);

  /** Carga empresas y grupos al abrir el modal. */
  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    (async () => {
      setCargando(true);
      try {
        const [em, gr] = await Promise.all([
          getAllEmpresas().catch(() => [] as Empresa[]),
          listarGrupos({ with_empresas: true }).catch(() => [] as GrupoEmpresarial[]),
        ]);
        if (cancelled) return;
        setEmpresas(Array.isArray(em) ? em : []);
        setGrupos(Array.isArray(gr) ? gr : []);
      } finally {
        if (!cancelled) setCargando(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target, getAllEmpresas, listarGrupos]);

  const empresasFiltradas = useMemo(() => {
    const q = busqEmpresa.trim().toLowerCase();
    const base = q
      ? empresas.filter((e) => {
          const nombre = (e.razon_social ?? e.nombres_completos ?? '').toLowerCase();
          const ruc = (e.ruc ?? '').toLowerCase();
          return nombre.includes(q) || ruc.includes(q);
        })
      : empresas;
    return base.slice(0, MAX_VISIBLES);
  }, [busqEmpresa, empresas]);

  const gruposFiltrados = useMemo(() => {
    const q = busqGrupo.trim().toLowerCase();
    const base = q
      ? grupos.filter((g) => g.nombre.toLowerCase().includes(q))
      : grupos;
    return base.slice(0, MAX_VISIBLES);
  }, [busqGrupo, grupos]);

  const totalAsig = empresaIds.length + grupoIds.length;
  /** PRIVADO sin selección no es válido — el backend tampoco lo acepta. */
  const errorValidacion = vis === 'PRIVADO' && totalAsig === 0
    ? 'Selecciona al menos una empresa o grupo, o pasa la visibilidad a Global.'
    : null;

  const handleGuardar = useCallback(async () => {
    if (!target || errorValidacion) return;
    setGuardando(true);
    try {
      await actualizarVisibilidad(target.perfilId, {
        visibilidad: vis,
        empresa_ids: vis === 'PRIVADO' ? empresaIds : [],
        grupo_ids: vis === 'PRIVADO' ? grupoIds : [],
      });
      onSaved?.();
      onClose();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'No se pudo actualizar la visibilidad';
      Alert.alert('Error', msg);
    } finally {
      setGuardando(false);
    }
  }, [target, vis, empresaIds, grupoIds, actualizarVisibilidad, errorValidacion, onSaved, onClose]);

  if (!target) return null;

  const togglerEmpresa = (id: number) => {
    setEmpresaIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    if (vis === 'GLOBAL') setVis('PRIVADO');
  };
  const togglerGrupo = (id: number) => {
    setGrupoIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    if (vis === 'GLOBAL') setVis('PRIVADO');
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        <Pressable style={[s.card, { backgroundColor: cardBg, borderColor }]} onPress={(e) => e.stopPropagation()}>
          <View style={s.header}>
            <View style={[s.iconWrap, { backgroundColor: primaryColor + '14' }]}>
              <Ionicons name="lock-closed-outline" size={20} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={s.title}>Visibilidad del perfil</ThemedText>
              <ThemedText style={s.subtitle} numberOfLines={1}>{target.nombre}</ThemedText>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={textColor} />
            </TouchableOpacity>
          </View>

          {/* Toggle Global / Privado */}
          <View style={[s.visToggle, { borderColor }]}>
            <TouchableOpacity
              style={[
                s.visBtn,
                vis === 'GLOBAL' && { backgroundColor: primaryColor + '12', borderColor: primaryColor },
              ]}
              onPress={() => {
                setVis('GLOBAL');
                setEmpresaIds([]);
                setGrupoIds([]);
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="earth-outline" size={16} color={primaryColor} />
              <View style={{ flex: 1 }}>
                <ThemedText style={[s.visTitle, { color: primaryColor }]}>Global</ThemedText>
                <ThemedText style={[s.visHint, { color: subText }]}>Disponible para todas las empresas</ThemedText>
              </View>
              {vis === 'GLOBAL' ? <Ionicons name="checkmark-circle" size={18} color={primaryColor} /> : null}
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                s.visBtn,
                vis === 'PRIVADO' && { backgroundColor: '#7c3aed12', borderColor: '#7c3aed' },
              ]}
              onPress={() => setVis('PRIVADO')}
              activeOpacity={0.85}
            >
              <Ionicons name="lock-closed-outline" size={16} color="#7c3aed" />
              <View style={{ flex: 1 }}>
                <ThemedText style={[s.visTitle, { color: '#7c3aed' }]}>Privado</ThemedText>
                <ThemedText style={[s.visHint, { color: subText }]}>Solo empresas o grupos seleccionados</ThemedText>
              </View>
              {vis === 'PRIVADO' ? <Ionicons name="checkmark-circle" size={18} color="#7c3aed" /> : null}
            </TouchableOpacity>
          </View>

          {/* Solo si privado, mostrar selección */}
          {vis === 'PRIVADO' ? (
            <View style={{ marginTop: 12, gap: 8 }}>
              <View style={[s.tabRow, { borderColor }]}>
                {(['empresas', 'grupos'] as const).map((t) => {
                  const on = tab === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      style={[s.tabBtn, on && { backgroundColor: primaryColor }]}
                      onPress={() => setTab(t)}
                      activeOpacity={0.85}
                    >
                      <Ionicons
                        name={t === 'empresas' ? 'business-outline' : 'people-outline'}
                        size={14}
                        color={on ? '#fff' : primaryColor}
                      />
                      <ThemedText style={[s.tabBtnTxt, { color: on ? '#fff' : primaryColor }]}>
                        {t === 'empresas' ? `Empresas (${empresaIds.length})` : `Grupos (${grupoIds.length})`}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {tab === 'empresas' ? (
                <>
                  <View style={[s.searchWrap, { borderColor }]}>
                    <Ionicons name="search" size={15} color={subText} />
                    <TextInput
                      value={busqEmpresa}
                      onChangeText={setBusqEmpresa}
                      placeholder="Buscar empresa por nombre o RUC…"
                      placeholderTextColor={subText}
                      style={[s.searchInput, { color: textColor }]}
                    />
                  </View>
                  <ScrollView style={{ maxHeight: 280 }} keyboardShouldPersistTaps="handled">
                    {cargando ? (
                      <View style={s.loaderBox}>
                        <ActivityIndicator size="small" color={primaryColor} />
                      </View>
                    ) : empresasFiltradas.length === 0 ? (
                      <ThemedText style={s.empty}>Sin empresas que coincidan.</ThemedText>
                    ) : (
                      empresasFiltradas.map((e) => {
                        const on = empresaIds.includes(e.id);
                        const nombre = e.razon_social ?? e.nombres_completos ?? `Empresa #${e.id}`;
                        return (
                          <TouchableOpacity
                            key={e.id}
                            style={[
                              s.row,
                              { borderColor: on ? primaryColor : borderColor, backgroundColor: on ? primaryColor + '10' : 'transparent' },
                            ]}
                            onPress={() => togglerEmpresa(e.id)}
                            activeOpacity={0.85}
                          >
                            <View
                              style={[
                                s.checkbox,
                                { borderColor: on ? primaryColor : borderColor, backgroundColor: on ? primaryColor : 'transparent' },
                              ]}
                            >
                              {on ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
                            </View>
                            <View style={{ flex: 1 }}>
                              <ThemedText style={s.rowName} numberOfLines={1}>{nombre}</ThemedText>
                              {e.ruc ? (
                                <ThemedText style={[s.rowMeta, { color: subText }]}>RUC {e.ruc}</ThemedText>
                              ) : null}
                            </View>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                </>
              ) : (
                <>
                  <View style={[s.searchWrap, { borderColor }]}>
                    <Ionicons name="search" size={15} color={subText} />
                    <TextInput
                      value={busqGrupo}
                      onChangeText={setBusqGrupo}
                      placeholder="Buscar grupo…"
                      placeholderTextColor={subText}
                      style={[s.searchInput, { color: textColor }]}
                    />
                  </View>
                  <ScrollView style={{ maxHeight: 280 }} keyboardShouldPersistTaps="handled">
                    {cargando ? (
                      <View style={s.loaderBox}>
                        <ActivityIndicator size="small" color={primaryColor} />
                      </View>
                    ) : gruposFiltrados.length === 0 ? (
                      <ThemedText style={s.empty}>Sin grupos que coincidan.</ThemedText>
                    ) : (
                      gruposFiltrados.map((g) => {
                        const on = grupoIds.includes(g.id);
                        const n = g.empresas?.length ?? g.empresas_count ?? 0;
                        return (
                          <TouchableOpacity
                            key={g.id}
                            style={[
                              s.row,
                              { borderColor: on ? '#7c3aed' : borderColor, backgroundColor: on ? '#7c3aed10' : 'transparent' },
                            ]}
                            onPress={() => togglerGrupo(g.id)}
                            activeOpacity={0.85}
                          >
                            <View
                              style={[
                                s.checkbox,
                                { borderColor: on ? '#7c3aed' : borderColor, backgroundColor: on ? '#7c3aed' : 'transparent' },
                              ]}
                            >
                              {on ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
                            </View>
                            <View style={{ flex: 1 }}>
                              <ThemedText style={s.rowName} numberOfLines={1}>{g.nombre}</ThemedText>
                              <ThemedText style={[s.rowMeta, { color: subText }]}>{n} empresa{n !== 1 ? 's' : ''}</ThemedText>
                            </View>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                </>
              )}
            </View>
          ) : null}

          {errorValidacion ? (
            <View style={[s.errBox, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
              <Ionicons name="alert-circle-outline" size={14} color="#b91c1c" />
              <ThemedText style={[s.errTxt, { color: '#b91c1c' }]}>{errorValidacion}</ThemedText>
            </View>
          ) : null}

          <View style={s.actions}>
            <TouchableOpacity style={[s.btnGhost, { borderColor }]} onPress={onClose} disabled={guardando}>
              <ThemedText style={s.btnGhostTxt}>Cancelar</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                s.btnPrimary,
                {
                  backgroundColor: errorValidacion || guardando ? primaryColor + '60' : primaryColor,
                },
              ]}
              onPress={handleGuardar}
              disabled={!!errorValidacion || guardando}
              activeOpacity={0.85}
            >
              {guardando ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="save-outline" size={15} color="#fff" />
                  <ThemedText style={s.btnPrimaryTxt}>Guardar</ThemedText>
                </>
              )}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  card: { width: '100%', maxWidth: 480, borderRadius: 18, borderWidth: 1, padding: 18, gap: 4 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  iconWrap: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '800' },
  subtitle: { fontSize: 12.5, opacity: 0.7, marginTop: 1 },
  visToggle: { flexDirection: 'column', borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  visBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 2, borderColor: 'transparent' },
  visTitle: { fontSize: 14, fontWeight: '800' },
  visHint: { fontSize: 12, marginTop: 1 },
  tabRow: { flexDirection: 'row', borderRadius: 12, borderWidth: 1, padding: 3, gap: 3 },
  tabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 9 },
  tabBtnTxt: { fontSize: 12.5, fontWeight: '700' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  searchInput: { flex: 1, fontSize: 13.5, padding: 0 },
  loaderBox: { paddingVertical: 18, alignItems: 'center' },
  empty: { fontSize: 13, opacity: 0.7, textAlign: 'center', paddingVertical: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 6 },
  checkbox: { width: 18, height: 18, borderRadius: 999, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  rowName: { fontSize: 13.5, fontWeight: '700' },
  rowMeta: { fontSize: 11.5, marginTop: 1 },
  errBox: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 10, padding: 8, marginTop: 8 },
  errTxt: { fontSize: 12, fontWeight: '600', flex: 1 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  btnGhost: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  btnGhostTxt: { fontSize: 14, fontWeight: '700' },
  btnPrimary: { flex: 2, height: 44, borderRadius: 12, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  btnPrimaryTxt: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
