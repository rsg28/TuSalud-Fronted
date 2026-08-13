/**
 * Modal de búsqueda por letra en catálogo (exámenes o perfiles)
 * para vincular ítems de una propuesta de cotización.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useThemeColor } from '@/hooks/use-theme-color';

export type CatalogoExamenHit = { examen_id: number; nombre_examen: string };
export type CatalogoPerfilHit = {
  perfil_id: number;
  nombre: string;
  /** Tipos EMO con exámenes en BD (si el API los envía). */
  tipos_emo?: string[];
  /** true si el perfil ya tiene el tipo del filtro activo. */
  tiene_tipo_filtro?: boolean;
  /** PUBLICO (= GLOBAL en BD) o PRIVADO. */
  visibilidad?: 'PUBLICO' | 'PRIVADO' | string;
  /** Tipo elegido al seleccionar (filtro activo o chip del resultado). */
  tipo_emo?: string | null;
};

const TIPOS_EMO_FILTRO = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const;

type ModeExamen = {
  mode: 'examen';
  titulo?: string;
  hintNombre?: string;
  onSelect: (hit: CatalogoExamenHit) => void | Promise<void>;
  buscar: (q: string) => Promise<CatalogoExamenHit[]>;
};

type ModePerfil = {
  mode: 'perfil';
  titulo?: string;
  hintNombre?: string;
  /** Muestra filtro por tipo EMO (recomendado al agregar desde catálogo). */
  mostrarFiltroTipoEmo?: boolean;
  /** Nombre de la empresa de la propuesta (para la sección de privados). */
  empresaNombre?: string | null;
  /** Id de empresa: si hay, se muestran privados de esa empresa. */
  empresaId?: number | null;
  /** Si el perfil (y tipo activo) ya está en la propuesta. */
  perfilYaEnPropuesta?: (hit: CatalogoPerfilHit, tipoEmo: string | null) => boolean;
  onSelect: (hit: CatalogoPerfilHit) => void | Promise<void>;
  buscar: (q: string, tipoEmo?: string | null) => Promise<CatalogoPerfilHit[]>;
};

type Props = {
  visible: boolean;
  onClose: () => void;
} & (ModeExamen | ModePerfil);

type PerfilListRow =
  | { kind: 'SECTION'; key: string; label: string; count: number; tone: 'privado' | 'publico' }
  | { kind: 'PERFIL'; perfil: CatalogoPerfilHit };

export function PropuestaCatalogoBuscarModal(props: Props) {
  const { visible, onClose, mode, titulo, hintNombre, buscar, onSelect } = props;
  const mostrarFiltroTipoEmo =
    mode === 'perfil' && (props as ModePerfil).mostrarFiltroTipoEmo === true;
  const perfilYaEnPropuesta =
    mode === 'perfil' ? (props as ModePerfil).perfilYaEnPropuesta : undefined;
  const empresaNombre =
    mode === 'perfil' ? (props as ModePerfil).empresaNombre ?? null : null;
  const empresaIdRaw = mode === 'perfil' ? (props as ModePerfil).empresaId : null;
  const hayEmpresa =
    (empresaIdRaw != null && Number(empresaIdRaw) > 0) ||
    Boolean(empresaNombre && String(empresaNombre).trim());

  const colorScheme = useColorScheme();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const [q, setQ] = useState('');
  const [filtroTipo, setFiltroTipo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [examenes, setExamenes] = useState<CatalogoExamenHit[]>([]);
  const [perfiles, setPerfiles] = useState<CatalogoPerfilHit[]>([]);
  /** Cuando no hay filtro de tipo y el perfil tiene varios: pedir tipo aquí. */
  const [pendienteTipo, setPendienteTipo] = useState<CatalogoPerfilHit | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    if (!visible) {
      setQ('');
      setFiltroTipo(null);
      setExamenes([]);
      setPerfiles([]);
      setPendienteTipo(null);
      setLoading(false);
      setSaving(false);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    } else if (hintNombre) {
      setQ(hintNombre);
    }
  }, [visible, hintNombre]);

  const runSearch = useCallback(
    async (term: string, tipo: string | null) => {
      const trimmed = term.trim();
      if (trimmed.length < 1) {
        setExamenes([]);
        setPerfiles([]);
        setLoading(false);
        return;
      }
      const id = ++reqId.current;
      setLoading(true);
      // No mostrar resultados viejos mientras cambia el filtro / la búsqueda.
      setExamenes([]);
      setPerfiles([]);
      try {
        if (mode === 'examen') {
          const hits = await (buscar as ModeExamen['buscar'])(trimmed);
          if (id !== reqId.current) return;
          setExamenes(hits);
        } else {
          const hits = await (buscar as ModePerfil['buscar'])(trimmed, tipo);
          if (id !== reqId.current) return;
          setPerfiles(hits);
        }
      } catch {
        if (id !== reqId.current) return;
        setExamenes([]);
        setPerfiles([]);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [buscar, mode]
  );

  useEffect(() => {
    if (!visible) return;
    setPendienteTipo(null);
    // Feedback inmediato al cambiar filtros (antes del debounce).
    if (q.trim().length >= 1) {
      setLoading(true);
      setExamenes([]);
      setPerfiles([]);
    } else {
      setLoading(false);
      setExamenes([]);
      setPerfiles([]);
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      runSearch(q, filtroTipo);
    }, 220);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [q, filtroTipo, visible, runSearch]);

  const title =
    titulo ||
    (mode === 'examen' ? 'Buscar examen en la base de datos' : 'Buscar perfil en la base de datos');

  const handlePickExamen = async (hit: CatalogoExamenHit) => {
    if (saving) return;
    setSaving(true);
    try {
      await (onSelect as ModeExamen['onSelect'])(hit);
      onClose();
    } catch {
      // El caller ya mostró el error; mantener el modal abierto.
    } finally {
      setSaving(false);
    }
  };

  const confirmarPerfil = async (hit: CatalogoPerfilHit, tipo: string | null) => {
    if (saving) return;
    if (perfilYaEnPropuesta?.(hit, tipo)) return;
    setSaving(true);
    try {
      await (onSelect as ModePerfil['onSelect'])({
        ...hit,
        tipo_emo: tipo,
      });
      setPendienteTipo(null);
      onClose();
    } catch {
      // El caller ya mostró el error; mantener el modal abierto.
    } finally {
      setSaving(false);
    }
  };

  const handlePickPerfil = async (hit: CatalogoPerfilHit) => {
    if (saving) return;
    const tipoCtx = filtroTipo ?? (hit.tipos_emo?.length === 1 ? hit.tipos_emo[0] : null);
    if (perfilYaEnPropuesta?.(hit, tipoCtx ?? null)) return;
    // Vincular a un ítem existente: el tipo EMO ya viene del perfil de la propuesta.
    if (!mostrarFiltroTipoEmo) {
      await confirmarPerfil(hit, hit.tipo_emo ?? null);
      return;
    }
    const tipos = (hit.tipos_emo || []).map((t) => String(t).toUpperCase());
    if (filtroTipo) {
      await confirmarPerfil(hit, filtroTipo);
      return;
    }
    if (tipos.length === 1) {
      await confirmarPerfil(hit, tipos[0]);
      return;
    }
    if (tipos.length > 1) {
      setPendienteTipo(hit);
      return;
    }
    // Sin tipos conocidos: pedir cualquiera de los 4.
    setPendienteTipo({ ...hit, tipos_emo: [...TIPOS_EMO_FILTRO] });
  };

  const tiposParaPendiente =
    pendienteTipo?.tipos_emo && pendienteTipo.tipos_emo.length > 0
      ? pendienteTipo.tipos_emo
      : [...TIPOS_EMO_FILTRO];

  const esPrivado = (p: CatalogoPerfilHit) =>
    String(p.visibilidad || 'PUBLICO').toUpperCase() === 'PRIVADO';

  /**
   * Misma estructura que PerfilExamenPicker:
   * 1) De esta empresa (privados)
   * 2) Catálogo público
   * Con filtro de tipo EMO: solo perfiles que ya tienen ese tipo.
   */
  const filasPerfil = useMemo<PerfilListRow[]>(() => {
    const list = filtroTipo
      ? perfiles.filter((p) => {
          if (p.tiene_tipo_filtro === false) return false;
          const tipos = (p.tipos_emo || []).map((t) => String(t).toUpperCase());
          // Si el API no mandó tipos, no inventamos compatibilidad.
          if (tipos.length === 0 && p.tiene_tipo_filtro == null) return false;
          return tipos.length === 0 ? p.tiene_tipo_filtro !== false : tipos.includes(filtroTipo);
        })
      : perfiles;
    const privados = list.filter(esPrivado);
    const publicos = list.filter((p) => !esPrivado(p));
    const rows: PerfilListRow[] = [];
    if (privados.length > 0) {
      rows.push({
        kind: 'SECTION',
        key: 'sec-empresa',
        label: hayEmpresa ? 'De esta empresa' : 'Privados',
        count: privados.length,
        tone: 'privado',
      });
      privados.forEach((p) => rows.push({ kind: 'PERFIL', perfil: p }));
    }
    if (publicos.length > 0) {
      rows.push({
        kind: 'SECTION',
        key: 'sec-publico',
        label: 'Catálogo público',
        count: publicos.length,
        tone: 'publico',
      });
      publicos.forEach((p) => rows.push({ kind: 'PERFIL', perfil: p }));
    }
    return rows;
  }, [perfiles, hayEmpresa, filtroTipo]);

  const renderPerfilRow = (item: CatalogoPerfilHit) => {
    const tipos = (item.tipos_emo || []).map((t) => String(t).toUpperCase());
    const tipoCtx = filtroTipo ?? (tipos.length === 1 ? tipos[0] : null);
    const yaAgregado = Boolean(perfilYaEnPropuesta?.(item, tipoCtx ?? null));
    const privado = esPrivado(item);
    return (
      <TouchableOpacity
        style={[
          styles.row,
          styles.rowPerfil,
          {
            borderColor: yaAgregado ? `${primaryColor}35` : borderSoft,
            backgroundColor: surfaceSubtle,
            opacity: yaAgregado ? 0.82 : 1,
          },
        ]}
        onPress={() => void handlePickPerfil(item)}
        disabled={saving || pendienteTipo != null || yaAgregado}
        activeOpacity={0.7}
      >
        <View style={[styles.rowIcon, { backgroundColor: `${primaryColor}14` }]}>
          <Ionicons
            name={privado ? 'lock-closed-outline' : 'globe-outline'}
            size={15}
            color={primaryColor}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <View style={styles.rowTitleRow}>
            <ThemedText
              style={[styles.rowTxt, { color: textColor, flex: 1 }]}
              numberOfLines={2}
            >
              {item.nombre}
            </ThemedText>
            {yaAgregado ? (
              <View
                style={[
                  styles.yaAgregadoBadge,
                  {
                    borderColor: `${primaryColor}40`,
                    backgroundColor: `${primaryColor}12`,
                  },
                ]}
              >
                <ThemedText style={[styles.yaAgregadoBadgeTxt, { color: primaryColor }]}>
                  Ya agregado
                </ThemedText>
              </View>
            ) : null}
          </View>
          {tipos.length > 0 ? (
            <View style={styles.tiposRow}>
              {tipos.map((t) => (
                <View
                  key={t}
                  style={[
                    styles.tipoBadge,
                    {
                      borderColor: filtroTipo === t ? primaryColor : `${primaryColor}35`,
                      backgroundColor:
                        filtroTipo === t ? `${primaryColor}18` : `${primaryColor}0A`,
                    },
                  ]}
                >
                  <ThemedText style={[styles.tipoBadgeTxt, { color: primaryColor }]}>
                    {t}
                  </ThemedText>
                </View>
              ))}
            </View>
          ) : (
            <ThemedText style={[styles.tipoBadgeTxt, { color: textMuted }]}>
              Sin tipos EMO asignados aún
            </ThemedText>
          )}
        </View>
        {yaAgregado ? (
          <Ionicons name="checkmark-circle" size={18} color={primaryColor} />
        ) : (
          <Ionicons name="chevron-forward" size={18} color={textMuted as string} />
        )}
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFillObject} onPress={onClose} accessibilityLabel="Cerrar" />
        <View
          style={[
            styles.card,
            {
              backgroundColor: cardBackground,
              borderColor: borderSoft,
              shadowColor: '#0f172a',
            },
          ]}
        >
          <View style={styles.header}>
            <View style={[styles.heroIcon, { backgroundColor: `${primaryColor}14` }]}>
              <Ionicons
                name={mode === 'examen' ? 'flask-outline' : 'albums-outline'}
                size={20}
                color={primaryColor}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={[styles.title, { color: textColor }]} numberOfLines={2}>
                {title}
              </ThemedText>
              {hintNombre ? (
                <ThemedText style={[styles.hint, { color: textMuted }]} numberOfLines={1}>
                  Archivo: {hintNombre}
                </ThemedText>
              ) : (
                <ThemedText style={[styles.hint, { color: textMuted }]}>
                  {mode === 'perfil'
                    ? 'Privados de la empresa primero, luego catálogo público'
                    : 'Escribe para buscar en el catálogo'}
                </ThemedText>
              )}
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={8}
              disabled={saving}
              style={[styles.closeBtn, { backgroundColor: surfaceSubtle }]}
            >
              <Ionicons name="close" size={18} color={textMuted as string} />
            </TouchableOpacity>
          </View>

          <View
            style={[
              styles.searchRow,
              { backgroundColor: surfaceSubtle, borderColor: borderSoft },
            ]}
          >
            <Ionicons name="search-outline" size={16} color={textMuted as string} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Escribe para buscar…"
              placeholderTextColor={(textMuted as string) + '99'}
              style={[styles.input, { color: textColor }]}
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
            />
            {loading ? <ActivityIndicator size="small" color={primaryColor} /> : null}
          </View>

          {mostrarFiltroTipoEmo ? (
            <View style={styles.filtroBlock}>
              <ThemedText style={[styles.filtroLabel, { color: textMuted }]}>Tipo EMO</ThemedText>
              <View style={styles.filtroChips}>
                <TouchableOpacity
                  onPress={() => setFiltroTipo(null)}
                  style={[
                    styles.filtroChip,
                    {
                      borderColor: filtroTipo == null ? primaryColor : borderSoft,
                      backgroundColor:
                        filtroTipo == null ? `${primaryColor}14` : surfaceSubtle,
                    },
                  ]}
                >
                  <ThemedText
                    style={[
                      styles.filtroChipTxt,
                      { color: filtroTipo == null ? primaryColor : textMuted },
                    ]}
                  >
                    Todos
                  </ThemedText>
                </TouchableOpacity>
                {TIPOS_EMO_FILTRO.map((t) => {
                  const selected = filtroTipo === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      onPress={() => setFiltroTipo(selected ? null : t)}
                      style={[
                        styles.filtroChip,
                        {
                          borderColor: selected ? primaryColor : borderSoft,
                          backgroundColor: selected ? `${primaryColor}14` : surfaceSubtle,
                        },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.filtroChipTxt,
                          { color: selected ? primaryColor : textMuted },
                        ]}
                      >
                        {t}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

          {(loading && q.trim().length >= 1) || (mostrarFiltroTipoEmo && loading) ? (
            <View style={[styles.loadingBarTrack, { backgroundColor: `${primaryColor}18` }]}>
              <View style={[styles.loadingBarFill, { backgroundColor: primaryColor }]} />
            </View>
          ) : null}

          {pendienteTipo ? (
            <View
              style={[
                styles.tipoPickBox,
                { borderColor: `${primaryColor}40`, backgroundColor: `${primaryColor}08` },
              ]}
            >
              <ThemedText style={[styles.tipoPickTitle, { color: textColor }]} numberOfLines={2}>
                Tipo para «{pendienteTipo.nombre}»
              </ThemedText>
              <ThemedText style={[styles.tipoPickHelp, { color: textMuted }]}>
                Este perfil tiene varios tipos. Elige uno.
              </ThemedText>
              <View style={styles.filtroChips}>
                {tiposParaPendiente.map((t) => {
                  const yaTipo = Boolean(
                    pendienteTipo && perfilYaEnPropuesta?.(pendienteTipo, t)
                  );
                  return (
                    <TouchableOpacity
                      key={t}
                      disabled={saving || yaTipo}
                      onPress={() => void confirmarPerfil(pendienteTipo, t)}
                      style={[
                        styles.filtroChip,
                        {
                          borderColor: yaTipo ? borderSoft : primaryColor,
                          backgroundColor: yaTipo ? surfaceSubtle : `${primaryColor}14`,
                          opacity: yaTipo ? 0.55 : 1,
                        },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.filtroChipTxt,
                          { color: yaTipo ? textMuted : primaryColor },
                        ]}
                      >
                        {yaTipo ? `${t} · agregado` : t}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TouchableOpacity
                onPress={() => setPendienteTipo(null)}
                disabled={saving}
                style={{ alignSelf: 'flex-start', marginTop: 4 }}
              >
                <ThemedText style={{ color: textMuted, fontSize: 12, fontWeight: '600' }}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
            </View>
          ) : null}

          {loading && q.trim().length >= 1 ? (
            <View style={styles.loadingPanel}>
              <ActivityIndicator size="large" color={primaryColor} />
              <ThemedText style={[styles.loadingPanelTxt, { color: textMuted }]}>
                Buscando{filtroTipo ? ` · ${filtroTipo}` : ''}…
              </ThemedText>
            </View>
          ) : mode === 'examen' ? (
            <FlatList
              data={examenes}
              keyExtractor={(item) => String(item.examen_id)}
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <View style={styles.emptyWrap}>
                  <Ionicons name="search-outline" size={22} color={textMuted as string} />
                  <ThemedText style={[styles.empty, { color: textMuted }]}>
                    {q.trim().length < 1 ? 'Escribe al menos una letra.' : 'Sin resultados.'}
                  </ThemedText>
                </View>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.row, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}
                  onPress={() => handlePickExamen(item)}
                  disabled={saving}
                  activeOpacity={0.7}
                >
                  <View style={[styles.rowIcon, { backgroundColor: `${primaryColor}14` }]}>
                    <Ionicons name="flask-outline" size={15} color={primaryColor} />
                  </View>
                  <ThemedText style={[styles.rowTxt, { color: textColor }]} numberOfLines={2}>
                    {item.nombre_examen}
                  </ThemedText>
                  <Ionicons name="add-circle-outline" size={18} color={primaryColor} />
                </TouchableOpacity>
              )}
            />
          ) : (
            <FlatList
              data={filasPerfil}
              keyExtractor={(item) =>
                item.kind === 'SECTION' ? item.key : `p-${item.perfil.perfil_id}`
              }
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <View style={styles.emptyWrap}>
                  <Ionicons name="albums-outline" size={22} color={textMuted as string} />
                  <ThemedText style={[styles.empty, { color: textMuted }]}>
                    {q.trim().length < 1
                      ? 'Escribe al menos una letra.'
                      : !hayEmpresa
                        ? 'Sin resultados. Asigna una empresa para ver también perfiles privados.'
                        : 'Sin resultados en el catálogo.'}
                  </ThemedText>
                </View>
              }
              renderItem={({ item: row }) => {
                if (row.kind === 'SECTION') {
                  const isPrivado = row.tone === 'privado';
                  const fg = isPrivado ? primaryColor : textMuted;
                  const bg = isPrivado
                    ? `${primaryColor}12`
                    : colorScheme === 'dark'
                      ? '#1e293b'
                      : '#f1f5f9';
                  return (
                    <View style={[styles.sectionHeader, { backgroundColor: bg }]}>
                      <Ionicons
                        name={isPrivado ? 'lock-closed' : 'earth-outline'}
                        size={13}
                        color={fg as string}
                      />
                      <ThemedText style={[styles.sectionHeaderLabel, { color: fg }]}>
                        {row.label}
                      </ThemedText>
                      <View
                        style={[
                          styles.sectionHeaderCount,
                          {
                            backgroundColor: isPrivado
                              ? `${primaryColor}22`
                              : colorScheme === 'dark'
                                ? '#334155'
                                : '#e2e8f0',
                          },
                        ]}
                      >
                        <ThemedText style={[styles.sectionHeaderCountTxt, { color: fg }]}>
                          {row.count}
                        </ThemedText>
                      </View>
                    </View>
                  );
                }
                return renderPerfilRow(row.perfil);
              }}
            />
          )}

          {saving ? (
            <View style={styles.saving}>
              <ActivityIndicator color={primaryColor} />
              <ThemedText style={[styles.savingTxt, { color: textMuted }]}>Guardando…</ThemedText>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 12,
    maxHeight: Platform.OS === 'web' ? 580 : '85%',
    zIndex: 2,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 8,
    ...Platform.select({
      web: { maxWidth: 520, width: '100%' },
      default: { width: '100%' },
    }),
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  heroIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  hint: { fontSize: 12, lineHeight: 16, marginTop: 2 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 11 : 9,
  },
  input: { flex: 1, fontSize: 14, padding: 0, outlineStyle: 'none' as any },
  filtroBlock: { gap: 6 },
  filtroLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  filtroChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filtroChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filtroChipTxt: { fontSize: 11, fontWeight: '700' },
  loadingBarTrack: {
    height: 3,
    borderRadius: 999,
    overflow: 'hidden',
    width: '100%',
  },
  loadingBarFill: {
    height: '100%',
    width: '100%',
    borderRadius: 999,
    opacity: 0.85,
  },
  loadingPanel: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 28,
  },
  loadingPanelTxt: { fontSize: 13, fontWeight: '600' },
  tipoPickBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  tipoPickTitle: { fontSize: 14, fontWeight: '700' },
  tipoPickHelp: { fontSize: 12, lineHeight: 16 },
  list: { flexGrow: 0, maxHeight: Platform.OS === 'web' ? 320 : 360 },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 28,
    paddingHorizontal: 16,
  },
  empty: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    marginBottom: 8,
    marginTop: 4,
  },
  sectionHeaderLabel: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  sectionHeaderCount: {
    minWidth: 22,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    alignItems: 'center',
  },
  sectionHeaderCountTxt: { fontSize: 11, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  rowPerfil: { alignItems: 'flex-start' },
  rowTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    flexWrap: 'wrap',
  },
  yaAgregadoBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
  },
  yaAgregadoBadgeTxt: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.15,
  },
  rowIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  rowTxt: { flex: 1, fontSize: 13.5, fontWeight: '600', lineHeight: 18 },
  tiposRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  tipoBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  tipoBadgeTxt: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  saving: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 4,
  },
  savingTxt: { fontSize: 12, fontWeight: '600' },
});
