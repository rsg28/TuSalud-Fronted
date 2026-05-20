/**
 * precios-examenes.tsx
 * Catálogo de precios: exámenes individuales + perfiles EMO.
 * - Visibles para todos (solo lectura para no-managers).
 * - Managers pueden editar precios mediante modal inline.
 * - Perfiles muestran visibilidad (GLOBAL / PRIVADO) y sus asignaciones.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useSedes, type Sede } from '@/hooks/useSedes';
import {
  usePrecios,
  type ExamenConPrecio,
  type PerfilConPrecio,
  type TipoEmo,
} from '@/hooks/usePrecios';
import { useUser } from '@/contexts/UserContext';

/* ─────────────────────────────────── types ──────────────────────────────── */

type CategoriaItem = { nombre: string; cantidad: number; sin_precio?: number };
type Tab = 'examenes' | 'perfiles';

type EditTarget =
  | { kind: 'examen'; examenId: number; nombre: string; precioActual: number | null }
  | { kind: 'perfil'; perfilId: number; nombre: string; tipoEmo: TipoEmo; precioActual: number | null };

/* ─────────────────────────────────── consts ─────────────────────────────── */

const TIPO_EMO_LABEL: Record<TipoEmo, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Periódico / Anual',
  RETIRO: 'Retiro',
  VISITA: 'Visita / Evento',
};
const TIPO_EMO_LIST: TipoEmo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

const TIPO_EMO_COLOR: Record<TipoEmo, string> = {
  PREOC: '#2563eb',
  ANUAL: '#059669',
  RETIRO: '#d97706',
  VISITA: '#7c3aed',
};

/* ─────────────────────────────────── helpers ────────────────────────────── */

function toTitle(str: string): string {
  return str
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function fmtPrecio(p: number | null | undefined): string {
  const n = p == null ? 0 : Number(p);
  return Number.isFinite(n) && n > 0 ? `S/ ${n.toFixed(2)}` : 'Sin asignar';
}

function precioAsNum(p: number | null | undefined): number {
  const n = Number(p);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/* ═══════════════════════════════════════════════════════════════════════════
 * Modal de edición de precio
 * ═══════════════════════════════════════════════════════════════════════════ */

function EditPrecioModal({
  visible,
  target,
  onClose,
  onSubmit,
  saving,
  color,
}: {
  visible: boolean;
  target: EditTarget | null;
  onClose: () => void;
  onSubmit: (precio: number) => Promise<void>;
  saving: boolean;
  color: string;
}) {
  const [valor, setValor] = useState('');
  const cs = useColorScheme();
  const cardBg = cs === 'dark' ? '#1e293b' : '#fff';
  const textColor = cs === 'dark' ? '#f1f5f9' : '#0f172a';

  useEffect(() => {
    if (target) {
      const v = target.precioActual;
      setValor(v && v > 0 ? String(Number(v).toFixed(2)) : '');
    }
  }, [target]);

  if (!target) return null;

  const label =
    target.kind === 'examen'
      ? 'Precio de examen'
      : `Precio — ${TIPO_EMO_LABEL[target.tipoEmo]}`;

  const handleOk = async () => {
    const num = Number(valor.replace(',', '.').trim());
    if (!Number.isFinite(num) || num < 0) {
      Alert.alert('Precio inválido', 'Escribe 0 o un número positivo con máximo 2 decimales.');
      return;
    }
    await onSubmit(num);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={mS.backdrop} onPress={saving ? undefined : onClose}>
        <Pressable style={[mS.sheet, { backgroundColor: cardBg }]} onPress={(e) => e.stopPropagation()}>
          {/* Header color */}
          <View style={[mS.sheetTop, { backgroundColor: color + '12' }]}>
            <View style={[mS.sheetTopIcon, { backgroundColor: color }]}>
              <Ionicons
                name={target.kind === 'examen' ? 'flask-outline' : 'medkit-outline'}
                size={18}
                color="#fff"
              />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[mS.sheetTopLabel, { color }]}>{label}</ThemedText>
              <ThemedText style={[mS.sheetTopName, { color: textColor }]} numberOfLines={2}>
                {toTitle(target.nombre)}
              </ThemedText>
            </View>
            <TouchableOpacity onPress={saving ? undefined : onClose} hitSlop={8}>
              <Ionicons name="close-circle" size={24} color="#94a3b8" />
            </TouchableOpacity>
          </View>

          {/* Input */}
          <View style={mS.sheetBody}>
            <ThemedText style={[mS.inputLabel, { color: textColor + 'aa' }]}>Nuevo precio (S/)</ThemedText>
            <View style={[mS.inputRow, { borderColor: color, backgroundColor: color + '0c' }]}>
              <ThemedText style={[mS.inputPrefix, { color }]}>S/</ThemedText>
              <TextInput
                style={[mS.inputField, { color: textColor }]}
                value={valor}
                onChangeText={setValor}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor="#94a3b8"
                autoFocus
                selectTextOnFocus
              />
              {valor.length > 0 && !saving ? (
                <TouchableOpacity onPress={() => setValor('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color="#94a3b8" />
                </TouchableOpacity>
              ) : null}
            </View>
            <ThemedText style={mS.hint}>
              {valor === '' || valor === '0' || valor === '0.00'
                ? 'Se guardará como "Sin asignar".'
                : `Se asignará S/ ${Number(valor.replace(',', '.')).toFixed(2)}.`}
            </ThemedText>
          </View>

          {/* Botones */}
          <View style={mS.sheetFooter}>
            <TouchableOpacity
              style={[mS.footerBtnGhost, { borderColor: color + '55' }]}
              onPress={saving ? undefined : onClose}
              disabled={saving}
            >
              <ThemedText style={[mS.footerBtnGhostTxt, { color }]}>Cancelar</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[mS.footerBtnSolid, { backgroundColor: color, opacity: saving ? 0.7 : 1 }]}
              onPress={handleOk}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="checkmark" size={16} color="#fff" />
                  <ThemedText style={mS.footerBtnSolidTxt}>Guardar</ThemedText>
                </>
              )}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const mS = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000000bb',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 20,
    paddingHorizontal: 12,
  },
  sheet: {
    width: '100%',
    maxWidth: 480,
    borderRadius: 22,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.1, shadowRadius: 20 },
      android: { elevation: 10 },
    }),
  },
  sheetTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  sheetTopIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetTopLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  sheetTopName: { fontSize: 14.5, fontWeight: '700', marginTop: 2 },
  sheetBody: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10, gap: 8 },
  inputLabel: { fontSize: 12, fontWeight: '700' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 2,
  },
  inputPrefix: { fontSize: 18, fontWeight: '800' },
  inputField: { flex: 1, fontSize: 20, fontWeight: '700', paddingVertical: 0 },
  hint: { fontSize: 12, opacity: 0.6, marginTop: 2 },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 22,
  },
  footerBtnGhost: {
    flex: 1,
    height: 46,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtnGhostTxt: { fontSize: 14, fontWeight: '700' },
  footerBtnSolid: {
    flex: 2,
    height: 46,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerBtnSolidTxt: { color: '#fff', fontSize: 14, fontWeight: '800' },
});

/* ═══════════════════════════════════════════════════════════════════════════
 * Pantalla principal
 * ═══════════════════════════════════════════════════════════════════════════ */

export default function PreciosExamenesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isDesktop = useIsDesktop();
  const cs = useColorScheme();
  const isDark = cs === 'dark';
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBg = useThemeColor({}, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e8edf2', dark: '#2d3748' }, 'border');
  const subText = isDark ? '#94a3b8' : '#64748b';
  const { isManager } = useUser();

  const { listarSedes, loading: loadingSedes } = useSedes();
  const {
    listarCategorias,
    listarExamenesPorCategoria,
    listarPerfilesConPrecio,
    setPrecioExamen,
    setPrecioPerfil,
  } = usePrecios();

  /* state ------------------------------------------------------------------ */
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [sede, setSede] = useState<Sede | null>(null);
  const [tab, setTab] = useState<Tab>('examenes');

  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [categoria, setCategoria] = useState<string | null>(null);
  const [examenes, setExamenes] = useState<ExamenConPrecio[]>([]);
  const [busqExamen, setBusqExamen] = useState('');

  const [perfiles, setPerfiles] = useState<PerfilConPrecio[]>([]);
  const [busqPerfil, setBusqPerfil] = useState('');
  const [perfilOpen, setPerfilOpen] = useState<number | null>(null);
  const [filtroVis, setFiltroVis] = useState<'todos' | 'GLOBAL' | 'PRIVADO'>('todos');
  // Agrupar perfiles por empresa o grupo asignado.
  const [agruparPor, setAgruparPor] = useState<'visibilidad' | 'empresa' | 'grupo'>('visibilidad');
  const [perfilSyncing, setPerfilSyncing] = useState(false);
  const [perfilSyncingId, setPerfilSyncingId] = useState<number | null>(null);

  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [saving, setSaving] = useState(false);

  // Loaders independientes (más finos que el `loadingPrecios` global del hook).
  const [loadingCategorias, setLoadingCategorias] = useState(false);
  const [loadingPerfiles, setLoadingPerfiles] = useState(false);
  const [loadingExamenes, setLoadingExamenes] = useState(false);

  // Caché por sede para no re-pedir lo mismo cuando se vuelve atrás.
  type CachePorSede = {
    categorias?: CategoriaItem[];
    perfiles?: PerfilConPrecio[];
    examenesPorCategoria?: Record<string, ExamenConPrecio[]>;
    fetchedAt?: number;
  };
  const cacheRef = useRef<Map<number, CachePorSede>>(new Map());
  const getCache = (sedeId: number): CachePorSede => {
    const cur = cacheRef.current.get(sedeId);
    if (cur) return cur;
    const fresh: CachePorSede = {};
    cacheRef.current.set(sedeId, fresh);
    return fresh;
  };

  /* loads ------------------------------------------------------------------ */
  const cargarSedes = useCallback(async () => {
    const list = await listarSedes().catch(() => []);
    setSedes(list);
  }, [listarSedes]);

  useEffect(() => { cargarSedes(); }, [cargarSedes]);

  /**
   * Recarga categorías y perfiles. Usa caché por sede para mostrar datos al
   * instante mientras la red responde, y refresca en segundo plano.
   */
  const recargarTodo = useCallback(async (opts?: { force?: boolean }) => {
    if (!sede) return;
    const force = opts?.force === true;
    const cache = getCache(sede.id);
    const stale = !cache.fetchedAt || Date.now() - cache.fetchedAt > 30_000;

    if (!force && cache.categorias && cache.perfiles) {
      setCategorias(cache.categorias);
      setPerfiles(cache.perfiles);
    }

    if (!force && !stale && cache.categorias && cache.perfiles) return;

    setLoadingCategorias(true);
    setLoadingPerfiles(true);
    try {
      const [cats, perfs] = await Promise.all([
        listarCategorias(sede.id).catch(() => [] as CategoriaItem[]),
        listarPerfilesConPrecio(sede.id).catch(() => [] as PerfilConPrecio[]),
      ]);
      cache.categorias = cats;
      cache.perfiles = perfs;
      cache.fetchedAt = Date.now();
      setCategorias(cats);
      setPerfiles(perfs);
    } finally {
      setLoadingCategorias(false);
      setLoadingPerfiles(false);
    }
  }, [sede, listarCategorias, listarPerfilesConPrecio]);

  useEffect(() => {
    if (!sede) {
      setCategorias([]); setPerfiles([]); setCategoria(null);
      return;
    }
    recargarTodo();
  }, [sede?.id, recargarTodo]);

  const cargarExamenes = useCallback(async (opts?: { force?: boolean }) => {
    if (!sede || !categoria) return;
    const force = opts?.force === true;
    const cache = getCache(sede.id);
    if (!cache.examenesPorCategoria) cache.examenesPorCategoria = {};
    const cached = cache.examenesPorCategoria[categoria];
    if (!force && cached) {
      setExamenes(cached);
    }
    setLoadingExamenes(true);
    try {
      const list = await listarExamenesPorCategoria(sede.id, categoria).catch(() => []);
      cache.examenesPorCategoria[categoria] = list;
      setExamenes(list);
    } finally {
      setLoadingExamenes(false);
    }
  }, [sede?.id, categoria, listarExamenesPorCategoria]);

  useEffect(() => {
    if (!sede || !categoria) { setExamenes([]); return; }
    cargarExamenes();
  }, [sede?.id, categoria, cargarExamenes]);

  /* derived ---------------------------------------------------------------- */
  const exsFiltrados = useMemo(() => {
    const q = busqExamen.trim().toLowerCase();
    return q ? examenes.filter((e) => e.nombre_examen.toLowerCase().includes(q)) : examenes;
  }, [examenes, busqExamen]);

  const perfsFiltrados = useMemo(() => {
    let list = perfiles;
    if (filtroVis !== 'todos') list = list.filter((p) => p.visibilidad === filtroVis);
    const q = busqPerfil.trim().toLowerCase();
    return q ? list.filter((p) => p.nombre.toLowerCase().includes(q)) : list;
  }, [perfiles, filtroVis, busqPerfil]);

  const perfsGlobales = useMemo(
    () => perfsFiltrados.filter((p) => p.visibilidad === 'GLOBAL'),
    [perfsFiltrados]
  );
  const perfsPrivados = useMemo(
    () => perfsFiltrados.filter((p) => p.visibilidad === 'PRIVADO'),
    [perfsFiltrados]
  );

  const statsExamenes = useMemo(() => {
    const total = categorias.reduce((a, c) => a + Number(c.cantidad ?? 0), 0);
    const sinPrecio = categorias.reduce((a, c) => a + Number(c.sin_precio ?? 0), 0);
    return { total, sinPrecio };
  }, [categorias]);

  const statsPerfiles = useMemo(() => {
    const total = perfiles.length;
    const globales = perfiles.filter((p) => p.visibilidad === 'GLOBAL').length;
    const privados = perfiles.filter((p) => p.visibilidad === 'PRIVADO').length;
    const sinPrecio = perfiles.filter((p) => !p.precios.some((t) => t.precio != null && t.precio > 0)).length;
    return { total, globales, privados, sinPrecio };
  }, [perfiles]);

  /* mutations -------------------------------------------------------------- */
  const guardar = useCallback(async (precio: number) => {
    if (!editTarget || !sede) return;
    setSaving(true);
    const cache = getCache(sede.id);
    try {
      if (editTarget.kind === 'examen') {
        // Optimistic update sobre la lista de exámenes.
        const examenId = editTarget.examenId;
        setExamenes((prev) =>
          prev.map((ex) =>
            ex.examen_id === examenId ? { ...ex, precio } : ex
          )
        );
        // Cierro el modal de inmediato para que la edición sea instantánea.
        setEditTarget(null);
        await setPrecioExamen(examenId, precio, sede.id);
        // Recarga en segundo plano para refrescar caché y conteos.
        Promise.all([
          listarExamenesPorCategoria(sede.id, categoria!),
          listarCategorias(sede.id),
        ])
          .then(([listEx, cats]) => {
            if (cache.examenesPorCategoria && categoria) {
              cache.examenesPorCategoria[categoria] = listEx;
            }
            cache.categorias = cats;
            setExamenes(listEx);
            setCategorias(cats);
          })
          .catch(() => {});
      } else {
        // Optimistic update inmediato del perfil.
        const perfilId = editTarget.perfilId;
        const tipoEmo = editTarget.tipoEmo;
        setPerfiles((prev) =>
          prev.map((p) =>
            p.perfil_id !== perfilId
              ? p
              : {
                  ...p,
                  precios: p.precios.map((t) =>
                    t.tipo_emo === tipoEmo
                      ? { ...t, precio, origen: 'SEDE' as const }
                      : t
                  ),
                }
          )
        );
        setPerfilSyncing(true);
        setPerfilSyncingId(perfilId);
        setEditTarget(null);
        await setPrecioPerfil(perfilId, tipoEmo, precio, sede.id);
        const perfilesDb = await listarPerfilesConPrecio(sede.id);
        cache.perfiles = perfilesDb;
        cache.fetchedAt = Date.now();
        setPerfiles(perfilesDb);
      }
    } catch (e: any) {
      if (sede) {
        // Si falla, recupera estado real desde DB para evitar UI inconsistente.
        listarPerfilesConPrecio(sede.id)
          .then((d) => { cache.perfiles = d; setPerfiles(d); })
          .catch(() => {});
      }
      Alert.alert('Error', e?.message ?? 'No se pudo actualizar el precio');
    } finally {
      setPerfilSyncing(false);
      setPerfilSyncingId(null);
      setSaving(false);
    }
  }, [
    editTarget,
    sede,
    categoria,
    setPrecioExamen,
    setPrecioPerfil,
    listarExamenesPorCategoria,
    listarCategorias,
    listarPerfilesConPrecio,
  ]);

  /* ── helpers de render ─────────────────────────────────────────────────── */
  const topPad = Platform.OS === 'ios' ? insets.top + 4 : 44;
  const contentMaxWidth = isDesktop ? 1120 : 9999;
  const centeredContentStyle = {
    width: '100%' as const,
    maxWidth: contentMaxWidth,
    alignSelf: 'center' as const,
  };

  const PrecioTag = ({
    precio,
    color,
    small,
  }: {
    precio: number | null | undefined;
    color: string;
    small?: boolean;
  }) => {
    const vacio = precioAsNum(precio) === 0;
    return (
      <View
        style={[
          tagS.pill,
          { backgroundColor: vacio ? '#fef3c720' : color + '14', borderColor: vacio ? '#fcd34d' : color + '44' },
          small && tagS.pillSmall,
        ]}
      >
        <ThemedText
          style={[
            tagS.text,
            { color: vacio ? '#b45309' : color },
            small && tagS.textSmall,
          ]}
        >
          {fmtPrecio(precio)}
        </ThemedText>
      </View>
    );
  };

  /* ════════════════════════════════════════════════════════════════════════
   * VISTA 1 — selección de sede
   * ════════════════════════════════════════════════════════════════════════ */
  if (!sede) {
    return (
      <ThemedView style={s.root}>
        {/* Hero compacto: barra de título consistente con otras pantallas internas. */}
        <LinearGradient
          colors={[primaryColor, accentColor]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.heroGradient, { paddingTop: topPad, paddingBottom: 18 }]}
        >
          <View style={[s.heroInner, centeredContentStyle]}>
            <TouchableOpacity onPress={() => router.back()} style={s.heroBack} hitSlop={8}>
              <Ionicons name="arrow-back" size={20} color="#fff" />
            </TouchableOpacity>
            <View style={s.heroTextCol}>
              <ThemedText style={s.heroEyebrow}>Catálogo de precios</ThemedText>
              <ThemedText style={s.heroTitle}>Tarifas por sede</ThemedText>
            </View>
            <View style={s.heroChip}>
              <Ionicons
                name={isManager ? 'shield-checkmark' : 'eye-outline'}
                size={12}
                color="#fff"
              />
              <ThemedText style={s.heroChipText}>{isManager ? 'Editor' : 'Solo lectura'}</ThemedText>
            </View>
          </View>
          <ThemedText style={[s.heroSubtitle, centeredContentStyle]}>
            Selecciona una sede para revisar y administrar los precios de exámenes y perfiles.
          </ThemedText>
        </LinearGradient>

        <ThemedText style={[s.sectionLabel, centeredContentStyle, { color: subText, paddingTop: 16 }]}>
          {sedes.length > 0 ? `${sedes.length} sede${sedes.length !== 1 ? 's' : ''} disponibles` : 'Sedes'}
        </ThemedText>

        {loadingSedes ? (
          <Loader color={primaryColor} />
        ) : (
          <ScrollView
            contentContainerStyle={[s.sedeListWrap, centeredContentStyle]}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={loadingSedes} onRefresh={cargarSedes} tintColor={primaryColor} colors={[primaryColor]} />}
          >
            {sedes.map((sd, idx) => (
              <TouchableOpacity
                key={sd.id}
                style={[s.sedeRow, isDesktop && s.desktopCard, { backgroundColor: cardBg, borderColor }]}
                onPress={() => setSede(sd)}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={[primaryColor + '22', primaryColor + '08']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={s.sedeRowIcon}
                >
                  <Ionicons name="business-outline" size={22} color={primaryColor} />
                </LinearGradient>
                <View style={{ flex: 1 }}>
                  <View style={s.sedeRowTitleRow}>
                    <ThemedText style={s.sedeRowName} numberOfLines={1}>{toTitle(sd.nombre)}</ThemedText>
                    {idx === 0 ? (
                      <View style={[s.sedeBadge, { backgroundColor: accentColor + '18', borderColor: accentColor + '40' }]}>
                        <ThemedText style={[s.sedeBadgeTxt, { color: accentColor }]}>Principal</ThemedText>
                      </View>
                    ) : null}
                  </View>
                  {sd.direccion ? (
                    <ThemedText style={[s.sedeRowAddr, { color: subText }]} numberOfLines={1}>{sd.direccion}</ThemedText>
                  ) : null}
                </View>
                <View style={[s.sedeArrow, { backgroundColor: primaryColor + '14' }]}>
                  <Ionicons name="chevron-forward" size={16} color={primaryColor} />
                </View>
              </TouchableOpacity>
            ))}
            {sedes.length === 0 && (
              <EmptyState icon="business-outline" color={primaryColor} title="Sin sedes" desc="No hay sedes registradas." />
            )}
          </ScrollView>
        )}
      </ThemedView>
    );
  }

  /* ════════════════════════════════════════════════════════════════════════
   * VISTA 2a — detalle de exámenes de una categoría
   * ════════════════════════════════════════════════════════════════════════ */
  if (categoria) {
    const exSinPrecio = exsFiltrados.filter((e) => precioAsNum(e.precio) === 0).length;
    return (
      <ThemedView style={s.root}>
      <PageHeader
        eyebrow={toTitle(sede.nombre)}
        title={toTitle(categoria)}
        color={primaryColor}
        accentCol={accentColor}
        topPad={topPad}
        onBack={() => { setCategoria(null); setExamenes([]); setBusqExamen(''); }}
        isManager={isManager}
      />

        {/* Búsqueda + chips */}
        <View style={[s.searchWrap, centeredContentStyle]}>
          <SearchBar value={busqExamen} onChange={setBusqExamen} color={primaryColor} placeholder="Buscar examen…" />
          <View style={s.chipsRow}>
            <Chip
              label={`${examenes.length} exámenes`}
              icon="flask-outline"
              color={primaryColor}
            />
            {exSinPrecio > 0 && (
              <Chip label={`${exSinPrecio} sin asignar`} icon="warning-outline" color="#b45309" warn />
            )}
            {loadingExamenes ? (
              <View style={s.inlineLoader}>
                <ActivityIndicator size="small" color={primaryColor} />
                <ThemedText style={[s.inlineLoaderTxt, { color: primaryColor }]}>
                  Sincronizando…
                </ThemedText>
              </View>
            ) : null}
          </View>
        </View>

        {loadingExamenes && examenes.length === 0 ? (
          <SkeletonList count={6} kind="exam" />
        ) : (
          <ScrollView
            contentContainerStyle={[s.listPad, centeredContentStyle]}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={loadingExamenes} onRefresh={() => cargarExamenes({ force: true })} tintColor={primaryColor} colors={[primaryColor]} />}
          >
            {exsFiltrados.length === 0 ? (
              <EmptyState icon="search-outline" color={primaryColor} title="Sin resultados" />
            ) : (
              <View style={[s.card, isDesktop && s.desktopCard, { backgroundColor: cardBg, borderColor }]}>
                {exsFiltrados.map((ex, i) => {
                  const sinPrecio = precioAsNum(ex.precio) === 0;
                  return (
                    <View
                      key={ex.examen_id}
                      style={[
                        s.exRow,
                        { borderBottomColor: borderColor },
                        i === exsFiltrados.length - 1 && s.exRowLast,
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <ThemedText style={s.exNombre} numberOfLines={2}>
                          {toTitle(ex.nombre_examen)}
                        </ThemedText>
                        {ex.codigo ? (
                          <ThemedText style={[s.exCodigo, { color: subText }]}>{ex.codigo}</ThemedText>
                        ) : null}
                      </View>
                      <View style={s.exRight}>
                        <PrecioTag precio={ex.precio} color={primaryColor} />
                        {isManager && (
                          <TouchableOpacity
                            onPress={() =>
                              setEditTarget({
                                kind: 'examen',
                                examenId: ex.examen_id,
                                nombre: ex.nombre_examen,
                                precioActual: ex.precio == null ? null : Number(ex.precio),
                              })
                            }
                            style={[s.editBtn, { borderColor: primaryColor + '44' }]}
                            activeOpacity={0.8}
                          >
                            <Ionicons name="pencil-outline" size={13} color={primaryColor} />
                            <ThemedText style={[s.editBtnTxt, { color: primaryColor }]}>
                              {sinPrecio ? 'Asignar' : 'Editar'}
                            </ThemedText>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>
        )}

        <EditPrecioModal
          visible={editTarget?.kind === 'examen'}
          target={editTarget}
          onClose={() => !saving && setEditTarget(null)}
          onSubmit={guardar}
          saving={saving}
          color={primaryColor}
        />
      </ThemedView>
    );
  }

  /* ════════════════════════════════════════════════════════════════════════
   * VISTA 2b — tabs de la sede (Exámenes / Perfiles)
   * ════════════════════════════════════════════════════════════════════════ */
  return (
    <ThemedView style={s.root}>
      <PageHeader
        eyebrow="Catálogo"
        title={toTitle(sede.nombre)}
        color={primaryColor}
        accentCol={accentColor}
        topPad={topPad}
        onBack={() => setSede(null)}
        isManager={isManager}
      />

      {/* Tabs */}
      <View
        style={[
          s.tabBar,
          centeredContentStyle,
          { backgroundColor: isDark ? '#1e293b' : '#f1f5f9', borderColor },
        ]}
      >
        {([
          { id: 'examenes' as Tab, label: 'Exámenes', icon: 'flask-outline' as const, color: primaryColor },
          { id: 'perfiles' as Tab, label: 'Perfiles EMO', icon: 'medkit-outline' as const, color: accentColor },
        ] as const).map((t) => {
          const on = tab === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              style={[
                s.tabBtn,
                on && { backgroundColor: '#fff', ...Platform.select({ ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4 }, android: { elevation: 2 } }) },
              ]}
              activeOpacity={0.85}
              onPress={() => setTab(t.id)}
            >
              <Ionicons name={t.icon} size={15} color={on ? t.color : subText} />
              <ThemedText style={[s.tabBtnTxt, { color: on ? t.color : subText }]}>
                {t.label}
              </ThemedText>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Stats strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={centeredContentStyle}
        contentContainerStyle={s.statsStrip}
      >
        {tab === 'examenes' ? (
          <>
            <Chip label={`${categorias.length} categorías`} icon="folder-open-outline" color={primaryColor} />
            <Chip label={`${statsExamenes.total} exámenes`} icon="flask-outline" color={primaryColor} />
            {statsExamenes.sinPrecio > 0 && (
              <Chip label={`${statsExamenes.sinPrecio} sin precio`} icon="warning-outline" color="#b45309" warn />
            )}
            {loadingCategorias && categorias.length > 0 ? (
              <View style={s.inlineLoader}>
                <ActivityIndicator size="small" color={primaryColor} />
                <ThemedText style={[s.inlineLoaderTxt, { color: primaryColor }]}>Sincronizando…</ThemedText>
              </View>
            ) : null}
          </>
        ) : (
          <>
            <Chip label={`${statsPerfiles.total} perfiles`} icon="medkit-outline" color={accentColor} />
            <Chip label={`${statsPerfiles.globales} globales`} icon="earth-outline" color={primaryColor} />
            <Chip label={`${statsPerfiles.privados} privados`} icon="lock-closed-outline" color="#7c3aed" />
            {statsPerfiles.sinPrecio > 0 && (
              <Chip label={`${statsPerfiles.sinPrecio} sin precio`} icon="warning-outline" color="#b45309" warn />
            )}
          </>
        )}
      </ScrollView>

      {/* ── Tab: EXÁMENES ──────────────────────────────────────────────── */}
      {tab === 'examenes' && (
        loadingCategorias && categorias.length === 0 ? (
          <SkeletonList count={6} kind="cat" />
        ) : (
          <ScrollView
            contentContainerStyle={[s.listPad, centeredContentStyle]}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={loadingCategorias} onRefresh={() => recargarTodo({ force: true })} tintColor={primaryColor} colors={[primaryColor]} />}
          >
            {categorias.length === 0 ? (
              <EmptyState icon="folder-open-outline" color={primaryColor} title="Sin categorías" desc="No hay exámenes activos para esta sede." />
            ) : (
              categorias.map((cat) => {
                const total = Number(cat.cantidad ?? 0);
                const sin = Number(cat.sin_precio ?? 0);
                const pct = total > 0 ? ((total - sin) / total) * 100 : 100;
                const completo = sin === 0;
                return (
                  <TouchableOpacity
                    key={cat.nombre}
                    style={[s.catCard, isDesktop && s.desktopCard, { backgroundColor: cardBg, borderColor }]}
                    onPress={() => setCategoria(cat.nombre)}
                    activeOpacity={0.85}
                  >
                    <View style={[s.catIcon, { backgroundColor: primaryColor + '14' }]}>
                      <Ionicons name="folder-open-outline" size={20} color={primaryColor} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <ThemedText style={s.catName} numberOfLines={1}>{toTitle(cat.nombre)}</ThemedText>
                      <View style={s.catMeta}>
                        <ThemedText style={[s.catMetaTxt, { color: subText }]}>{total} exámenes</ThemedText>
                        {!completo && (
                          <ThemedText style={[s.catMetaTxt, s.catMetaWarn]}>· {sin} sin precio</ThemedText>
                        )}
                      </View>
                      <View style={[s.progress, { backgroundColor: primaryColor + '14' }]}>
                        <View
                          style={[
                            s.progressFill,
                            { width: `${pct}%` as any, backgroundColor: completo ? '#16a34a' : primaryColor },
                          ]}
                        />
                      </View>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={primaryColor + 'aa'} />
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        )
      )}

      {/* ── Tab: PERFILES ──────────────────────────────────────────────── */}
      {tab === 'perfiles' && (
        <>
          {/* Búsqueda + filtros (tarjeta única) */}
          <View style={[s.searchWrap, centeredContentStyle]}>
            <SearchBar value={busqPerfil} onChange={setBusqPerfil} color={accentColor} placeholder="Buscar perfil…" />

            {perfilSyncing ? (
              <View style={[s.syncBanner, { borderColor: accentColor + '35', backgroundColor: accentColor + '10' }]}>
                <ActivityIndicator size="small" color={accentColor} />
                <ThemedText style={[s.syncBannerText, { color: accentColor }]}>
                  Actualizando precios… esperando confirmación de la base de datos.
                </ThemedText>
              </View>
            ) : null}

            <View
              style={[
                s.filtersCard,
                { backgroundColor: cardBg, borderColor },
              ]}
            >
              {/* Fila 1: Visibilidad */}
              <View style={s.filterRow}>
                <View style={s.filterLabelRow}>
                  <Ionicons name="eye-outline" size={12} color={subText} />
                  <ThemedText style={[s.filterLabel, { color: subText }]}>VISIBILIDAD</ThemedText>
                </View>
                <View style={s.chipsRow}>
                  {(['todos', 'GLOBAL', 'PRIVADO'] as const).map((f) => {
                    const on = filtroVis === f;
                    const label = f === 'todos' ? 'Todos' : f === 'GLOBAL' ? 'Global' : 'Privado';
                    const col = f === 'PRIVADO' ? '#7c3aed' : f === 'GLOBAL' ? primaryColor : accentColor;
                    return (
                      <TouchableOpacity
                        key={f}
                        style={[
                          s.filterChip,
                          {
                            backgroundColor: on ? col : 'transparent',
                            borderColor: col + (on ? 'ff' : '55'),
                          },
                        ]}
                        onPress={() => setFiltroVis(f)}
                        activeOpacity={0.8}
                      >
                        <ThemedText style={[s.filterChipTxt, { color: on ? '#fff' : col }]}>{label}</ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={[s.filtersDivider, { backgroundColor: borderColor }]} />

              {/* Fila 2: Agrupador */}
              <View style={s.filterRow}>
                <View style={s.filterLabelRow}>
                  <Ionicons name="layers-outline" size={12} color={subText} />
                  <ThemedText style={[s.filterLabel, { color: subText }]}>AGRUPAR POR</ThemedText>
                </View>
                <View style={s.chipsRow}>
                  {([
                    { id: 'visibilidad', label: 'Visibilidad', icon: 'layers-outline' as const },
                    { id: 'empresa', label: 'Empresa', icon: 'business-outline' as const },
                    { id: 'grupo', label: 'Grupo', icon: 'people-outline' as const },
                  ] as const).map((g) => {
                    const on = agruparPor === g.id;
                    return (
                      <TouchableOpacity
                        key={g.id}
                        style={[
                          s.filterChip,
                          {
                            backgroundColor: on ? accentColor : 'transparent',
                            borderColor: accentColor + (on ? 'ff' : '55'),
                            flexDirection: 'row',
                            gap: 4,
                          },
                        ]}
                        onPress={() => setAgruparPor(g.id)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name={g.icon} size={11} color={on ? '#fff' : accentColor} />
                        <ThemedText style={[s.filterChipTxt, { color: on ? '#fff' : accentColor }]}>
                          {g.label}
                        </ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </View>

            {loadingPerfiles && perfiles.length > 0 ? (
              <View style={s.inlineLoader}>
                <ActivityIndicator size="small" color={accentColor} />
                <ThemedText style={[s.inlineLoaderTxt, { color: accentColor }]}>
                  Sincronizando perfiles…
                </ThemedText>
              </View>
            ) : null}
          </View>

          {loadingPerfiles && perfiles.length === 0 ? (
            <SkeletonList count={5} kind="perfil" />
          ) : (
            <ScrollView
              contentContainerStyle={[s.listPad, centeredContentStyle]}
              showsVerticalScrollIndicator={false}
              refreshControl={<RefreshControl refreshing={loadingPerfiles} onRefresh={() => recargarTodo({ force: true })} tintColor={accentColor} colors={[accentColor]} />}
            >
              {perfsFiltrados.length === 0 ? (
                <EmptyState icon="medkit-outline" color={accentColor} title="Sin perfiles" />
              ) : agruparPor !== 'visibilidad' ? (
                /* Agrupado por empresa o grupo */
                Object.entries(
                  perfsFiltrados.reduce<Record<string, { color: string; icon: keyof typeof Ionicons.glyphMap; perfiles: PerfilConPrecio[] }>>((acc, p) => {
                    const isEmp = agruparPor === 'empresa';
                    const fuentes = isEmp
                      ? p.empresas.map((e) => ({ id: `e-${e.empresa_id}`, name: e.nombre }))
                      : p.grupos.map((g) => ({ id: `g-${g.grupo_id}`, name: g.nombre }));
                    if (fuentes.length === 0) {
                      const key = p.visibilidad === 'GLOBAL' ? '__global__' : '__sin_asig__';
                      if (!acc[key]) {
                        acc[key] = {
                          color: p.visibilidad === 'GLOBAL' ? primaryColor : '#94a3b8',
                          icon: p.visibilidad === 'GLOBAL' ? 'earth-outline' : 'help-circle-outline',
                          perfiles: [],
                        };
                      }
                      acc[key].perfiles.push(p);
                    } else {
                      for (const f of fuentes) {
                        if (!acc[f.name]) {
                          acc[f.name] = {
                            color: isEmp ? '#2563eb' : '#7c3aed',
                            icon: isEmp ? 'business-outline' : 'people-outline',
                            perfiles: [],
                          };
                        }
                        acc[f.name].perfiles.push(p);
                      }
                    }
                    return acc;
                  }, {})
                )
                  .sort(([a], [b]) => {
                    if (a === '__global__') return 1;
                    if (b === '__global__') return -1;
                    if (a === '__sin_asig__') return 1;
                    if (b === '__sin_asig__') return -1;
                    return a.localeCompare(b);
                  })
                  .map(([groupName, info]) => {
                    const titulo =
                      groupName === '__global__'
                        ? 'Disponibles para todas las empresas'
                        : groupName === '__sin_asig__'
                          ? 'Privados sin asignación'
                          : groupName;
                    return (
                      <View key={`grp-${groupName}`} style={{ marginBottom: 10 }}>
                        <View style={[s.groupHeader, { borderColor: info.color + '35', backgroundColor: info.color + '10' }]}>
                          <Ionicons name={info.icon} size={13} color={info.color} />
                          <ThemedText style={[s.groupHeaderText, { color: info.color }]}>
                            {titulo}
                          </ThemedText>
                          <View style={[s.groupBadge, { backgroundColor: info.color + '22' }]}>
                            <ThemedText style={[s.groupBadgeTxt, { color: info.color }]}>
                              {info.perfiles.length}
                            </ThemedText>
                          </View>
                        </View>
                        {info.perfiles.map((p) => (
                          <PerfilCard
                            key={`${groupName}-${p.perfil_id}`}
                            p={p}
                            isDesktop={isDesktop}
                            cardBg={cardBg}
                            borderColor={borderColor}
                            accentColor={accentColor}
                            primaryColor={primaryColor}
                            subText={subText}
                            open={perfilOpen === p.perfil_id}
                            onToggle={() => setPerfilOpen(perfilOpen === p.perfil_id ? null : p.perfil_id)}
                            isManager={isManager}
                            syncing={perfilSyncing && perfilSyncingId === p.perfil_id}
                            onEdit={(t, pr) => setEditTarget({
                              kind: 'perfil',
                              perfilId: p.perfil_id,
                              nombre: p.nombre,
                              tipoEmo: t,
                              precioActual: pr,
                            })}
                          />
                        ))}
                      </View>
                    );
                  })
              ) : (
                /* Agrupado por visibilidad (privados primero) */
                [...perfsPrivados, ...perfsGlobales].map((p, idx, arr) => {
                  const esPrivado = p.visibilidad === 'PRIVADO';
                  const prev = idx > 0 ? arr[idx - 1] : null;
                  const cambiaGrupo = !prev || prev.visibilidad !== p.visibilidad;
                  const visColor = esPrivado ? '#7c3aed' : primaryColor;
                  const cuenta = esPrivado ? perfsPrivados.length : perfsGlobales.length;
                  return (
                    <View key={p.perfil_id}>
                      {cambiaGrupo ? (
                        <View style={[s.groupHeader, { borderColor: visColor + '35', backgroundColor: visColor + '10' }]}>
                          <Ionicons
                            name={esPrivado ? 'lock-closed-outline' : 'earth-outline'}
                            size={13}
                            color={visColor}
                          />
                          <ThemedText style={[s.groupHeaderText, { color: visColor }]}>
                            {esPrivado ? 'Perfiles privados' : 'Perfiles globales'}
                          </ThemedText>
                          <View style={[s.groupBadge, { backgroundColor: visColor + '22' }]}>
                            <ThemedText style={[s.groupBadgeTxt, { color: visColor }]}>
                              {cuenta}
                            </ThemedText>
                          </View>
                        </View>
                      ) : null}
                      <PerfilCard
                        p={p}
                        isDesktop={isDesktop}
                        cardBg={cardBg}
                        borderColor={borderColor}
                        accentColor={accentColor}
                        primaryColor={primaryColor}
                        subText={subText}
                        open={perfilOpen === p.perfil_id}
                        onToggle={() => setPerfilOpen(perfilOpen === p.perfil_id ? null : p.perfil_id)}
                        isManager={isManager}
                        syncing={perfilSyncing && perfilSyncingId === p.perfil_id}
                        onEdit={(t, pr) => setEditTarget({
                          kind: 'perfil',
                          perfilId: p.perfil_id,
                          nombre: p.nombre,
                          tipoEmo: t,
                          precioActual: pr,
                        })}
                      />
                    </View>
                  );
                })
              )}
            </ScrollView>
          )}
        </>
      )}

      <EditPrecioModal
        visible={!!editTarget}
        target={editTarget}
        onClose={() => !saving && setEditTarget(null)}
        onSubmit={guardar}
        saving={saving}
        color={editTarget?.kind === 'perfil' ? TIPO_EMO_COLOR[editTarget.tipoEmo] : primaryColor}
      />
    </ThemedView>
  );
}

/* ─────────────────────────────── sub-components ─────────────────────────── */

function Loader({ color }: { color: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <ActivityIndicator size="large" color={color} />
      <ThemedText style={{ fontSize: 14, opacity: 0.7 }}>Cargando…</ThemedText>
    </View>
  );
}

function EmptyState({
  icon,
  color,
  title,
  desc,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  title: string;
  desc?: string;
}) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, gap: 10 }}>
      <View style={[{ width: 68, height: 68, borderRadius: 999, backgroundColor: color + '12', alignItems: 'center', justifyContent: 'center' }]}>
        <Ionicons name={icon} size={34} color={color} />
      </View>
      <ThemedText style={{ fontSize: 16, fontWeight: '700', textAlign: 'center' }}>{title}</ThemedText>
      {desc ? (
        <ThemedText style={{ fontSize: 13, opacity: 0.65, textAlign: 'center', paddingHorizontal: 28 }}>{desc}</ThemedText>
      ) : null}
    </View>
  );
}

/**
 * Tarjeta de perfil reutilizable. Se usa tanto en agrupación por visibilidad
 * como por empresa/grupo, evitando duplicar el bloque inline.
 */
function PerfilCard({
  p,
  isDesktop,
  cardBg,
  borderColor,
  accentColor,
  primaryColor,
  subText,
  open,
  onToggle,
  isManager,
  syncing,
  onEdit,
}: {
  p: PerfilConPrecio;
  isDesktop: boolean;
  cardBg: string;
  borderColor: string;
  accentColor: string;
  primaryColor: string;
  subText: string;
  open: boolean;
  onToggle: () => void;
  isManager: boolean;
  syncing: boolean;
  onEdit: (tipoEmo: TipoEmo, precioActual: number | null) => void;
}) {
  const esPrivado = p.visibilidad === 'PRIVADO';
  const visColor = esPrivado ? '#7c3aed' : primaryColor;
  const precsConValor = p.precios.filter((t) => precioAsNum(t.precio) > 0);
  const sinPrecioTipos = TIPO_EMO_LIST.length - precsConValor.length;
  const montos = precsConValor.map((t) => precioAsNum(t.precio));
  const minP = montos.length ? Math.min(...montos) : 0;
  const maxP = montos.length ? Math.max(...montos) : 0;
  const rangoTxt =
    montos.length === 0
      ? 'Sin precios'
      : minP === maxP
        ? `S/ ${minP.toFixed(2)}`
        : `S/ ${minP.toFixed(2)} – S/ ${maxP.toFixed(2)}`;

  return (
    <View
      style={[
        s.perfilCard,
        isDesktop && s.desktopCard,
        { backgroundColor: cardBg, borderColor: open ? accentColor + '44' : borderColor },
      ]}
    >
      <TouchableOpacity style={s.perfilHead} onPress={onToggle} activeOpacity={0.85}>
        <View style={[s.perfilIconWrap, { backgroundColor: accentColor + '14' }]}>
          <Ionicons name="medkit-outline" size={20} color={accentColor} />
        </View>

        <View style={{ flex: 1 }}>
          <View style={s.perfilTitleRow}>
            <ThemedText style={s.perfilNombre} numberOfLines={2}>{toTitle(p.nombre)}</ThemedText>
            <View style={[s.visBadge, { backgroundColor: visColor + '16', borderColor: visColor + '44' }]}>
              <Ionicons
                name={esPrivado ? 'lock-closed-outline' : 'earth-outline'}
                size={10}
                color={visColor}
              />
              <ThemedText style={[s.visBadgeTxt, { color: visColor }]}>
                {esPrivado ? 'Privado' : 'Global'}
              </ThemedText>
            </View>
          </View>

          <View style={s.perfilMetaRow}>
            <ThemedText style={[s.perfilMeta, { color: subText }]}>
              {p.total_examenes} exámenes
            </ThemedText>
            <View style={s.metaDot} />
            <ThemedText
              style={[
                s.perfilMeta,
                montos.length === 0 ? s.perfilMetaWarn : { color: accentColor, fontWeight: '700' },
              ]}
            >
              {rangoTxt}
            </ThemedText>
            {sinPrecioTipos > 0 && montos.length > 0 && (
              <>
                <View style={s.metaDot} />
                <ThemedText style={[s.perfilMeta, s.perfilMetaWarn]}>
                  {sinPrecioTipos} sin asignar
                </ThemedText>
              </>
            )}
          </View>

          {esPrivado && (p.empresas.length > 0 || p.grupos.length > 0) ? (
            <View style={s.asigRow}>
              {p.empresas.slice(0, 2).map((e) => (
                <AsigTag key={`e-${e.empresa_id}`} label={e.nombre} color="#2563eb" icon="business-outline" />
              ))}
              {p.grupos.slice(0, 2).map((g) => (
                <AsigTag key={`g-${g.grupo_id}`} label={g.nombre} color="#7c3aed" icon="people-outline" />
              ))}
              {p.empresas.length + p.grupos.length > 4 && (
                <View style={[s.asigTag, { backgroundColor: '#94a3b820', borderColor: '#94a3b840' }]}>
                  <ThemedText style={[s.asigTagTxt, { color: subText }]}>
                    +{p.empresas.length + p.grupos.length - 4}
                  </ThemedText>
                </View>
              )}
            </View>
          ) : null}
        </View>

        <View style={s.perfilHeadRight}>
          {syncing ? <ActivityIndicator size="small" color={accentColor} /> : null}
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={accentColor + 'aa'}
          />
        </View>
      </TouchableOpacity>

      {open && (
        <View style={[s.perfilBody, { borderTopColor: borderColor }]}>
          {esPrivado && (p.empresas.length > 0 || p.grupos.length > 0) ? (
            <View style={s.asigSection}>
              <ThemedText style={[s.asigSectionLabel, { color: subText }]}>ASIGNADO A</ThemedText>
              <View style={s.asigFullRow}>
                {p.grupos.map((g) => (
                  <AsigTag key={`gf-${g.grupo_id}`} label={g.nombre} color="#7c3aed" icon="people-outline" />
                ))}
                {p.empresas.map((e) => (
                  <AsigTag key={`ef-${e.empresa_id}`} label={e.nombre} color="#2563eb" icon="business-outline" />
                ))}
              </View>
            </View>
          ) : null}

          <ThemedText style={[s.asigSectionLabel, { color: subText, marginBottom: 8 }]}>
            PRECIOS POR TIPO
          </ThemedText>
          {TIPO_EMO_LIST.map((t) => {
            const slot = p.precios.find((x) => x.tipo_emo === t);
            const pr = slot?.precio ?? null;
            const sinP = precioAsNum(pr) === 0;
            const tipoColor = TIPO_EMO_COLOR[t];
            return (
              <View key={t} style={[s.tipoRow, { borderBottomColor: borderColor }]}>
                <View style={[s.tipoDot, { backgroundColor: tipoColor + '30' }]}>
                  <View style={[s.tipoDotInner, { backgroundColor: tipoColor }]} />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={s.tipoLabel}>{TIPO_EMO_LABEL[t]}</ThemedText>
                  {slot?.origen === 'GLOBAL' && !sinP ? (
                    <ThemedText style={[s.tipoOrigen, { color: subText }]}>Base global</ThemedText>
                  ) : null}
                </View>
                <View style={s.exRight}>
                  <PrecioTag precio={pr} color={tipoColor} small />
                  {isManager && (
                    <TouchableOpacity
                      onPress={() => onEdit(t, pr)}
                      style={[s.editBtn, { borderColor: tipoColor + '44' }]}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="pencil-outline" size={12} color={tipoColor} />
                      <ThemedText style={[s.editBtnTxt, { color: tipoColor }]}>
                        {sinP ? 'Asignar' : 'Editar'}
                      </ThemedText>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

/**
 * Skeleton de carga: tarjetas grises animadas para sustituir spinners cuando
 * no hay aún datos. Da sensación de "página llena" mientras llega la red.
 */
function SkeletonList({ count, kind }: { count: number; kind: 'cat' | 'exam' | 'perfil' }) {
  const cs = useColorScheme();
  const base = cs === 'dark' ? '#1e293b' : '#eef2f7';
  const accent = cs === 'dark' ? '#334155' : '#dbe2ec';
  const items = Array.from({ length: count });
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 4, gap: 10 }}>
      {items.map((_, i) => (
        <View
          key={i}
          style={{
            backgroundColor: base,
            borderRadius: 14,
            padding: 14,
            flexDirection: 'row',
            gap: 12,
            alignItems: 'center',
            opacity: 0.85,
          }}
        >
          <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: accent }} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ height: 12, borderRadius: 6, backgroundColor: accent, width: kind === 'cat' ? '70%' : '85%' }} />
            <View style={{ height: 9, borderRadius: 5, backgroundColor: accent, width: kind === 'perfil' ? '55%' : '40%' }} />
            {kind === 'perfil' ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <View style={{ height: 16, borderRadius: 8, backgroundColor: accent, width: 70 }} />
                <View style={{ height: 16, borderRadius: 8, backgroundColor: accent, width: 90 }} />
              </View>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function Chip({
  label,
  icon,
  color,
  warn,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  warn?: boolean;
}) {
  return (
    <View
      style={[
        tagS.chip,
        {
          backgroundColor: warn ? '#fef3c7' : color + '12',
          borderColor: warn ? '#fcd34d' : color + '30',
        },
      ]}
    >
      <Ionicons name={icon} size={13} color={warn ? '#b45309' : color} />
      <ThemedText style={[tagS.chipTxt, { color: warn ? '#b45309' : color }]}>{label}</ThemedText>
    </View>
  );
}

function SearchBar({
  value,
  onChange,
  color,
  placeholder,
}: {
  value: string;
  onChange: (t: string) => void;
  color: string;
  placeholder: string;
}) {
  const cs = useColorScheme();
  const cardBg = cs === 'dark' ? '#1e293b' : '#fff';
  const border = color + '30';
  return (
    <View style={[tagS.search, { backgroundColor: cardBg, borderColor: border }]}>
      <Ionicons name="search" size={18} color={color} />
      <TextInput
        style={[tagS.searchInput, { color: cs === 'dark' ? '#f1f5f9' : '#0f172a' }]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        returnKeyType="search"
      />
      {value.length > 0 && (
        <TouchableOpacity onPress={() => onChange('')} hitSlop={8}>
          <Ionicons name="close-circle" size={17} color="#94a3b8" />
        </TouchableOpacity>
      )}
    </View>
  );
}

function AsigTag({
  label,
  color,
  icon,
}: {
  label: string;
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={[s.asigTag, { backgroundColor: color + '10', borderColor: color + '35' }]}>
      <Ionicons name={icon} size={10} color={color} />
      <ThemedText style={[s.asigTagTxt, { color }]} numberOfLines={1}>{toTitle(label)}</ThemedText>
    </View>
  );
}

function PageHeader({
  eyebrow,
  title,
  color,
  accentCol,
  topPad,
  onBack,
  isManager,
}: {
  eyebrow: string;
  title: string;
  color: string;
  accentCol: string;
  topPad: number;
  onBack: () => void;
  isManager: boolean;
}) {
  /** Mismo criterio que el hero de sedes: texto centrado en pantalla; atrás y chip en laterales simétricos. */
  const lateralW = 112;
  return (
    <LinearGradient
      colors={[color, accentCol]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[s.pageHeader, { paddingTop: topPad }]}
    >
      <View style={[s.pageHeaderLateral, s.pageHeaderLateralStart, { width: lateralW }]}>
        <TouchableOpacity onPress={onBack} style={s.pageHeaderBack} hitSlop={8} activeOpacity={0.75}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      <View style={s.pageHeaderCenter}>
        <ThemedText style={s.pageHeaderEyebrow}>{eyebrow}</ThemedText>
        <ThemedText style={s.pageHeaderTitle} numberOfLines={2}>
          {title}
        </ThemedText>
      </View>
      <View style={[s.pageHeaderLateral, s.pageHeaderLateralEnd, { width: lateralW }]}>
        {!isManager ? (
          <View style={s.lockBadge}>
            <Ionicons name="eye-outline" size={11} color="#fff" />
            <ThemedText style={s.lockBadgeText}>Solo lectura</ThemedText>
          </View>
        ) : (
          <View style={s.pageHeaderLateralSpacer} />
        )}
      </View>
    </LinearGradient>
  );
}

/* ─────────────────────────────────── styles ─────────────────────────────── */

const tagS = StyleSheet.create({
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillSmall: { paddingHorizontal: 8, paddingVertical: 4 },
  text: { fontSize: 13, fontWeight: '800' },
  textSmall: { fontSize: 12 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipTxt: { fontSize: 12, fontWeight: '700' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  searchInput: { flex: 1, fontSize: 14.5, paddingVertical: 0 },
});

const s = StyleSheet.create({
  root: { flex: 1 },

  /* Hero (sede selection) */
  heroGradient: {
    paddingHorizontal: 16,
    paddingBottom: 18,
  },
  heroInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
  },
  heroTextCol: {
    flex: 1,
    minWidth: 0,
  },
  heroBack: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#ffffff22',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#ffffff22',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#ffffff35',
  },
  heroChipText: { fontSize: 11, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
  heroEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: '#ffffffcc',
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#fff',
    letterSpacing: -0.4,
    lineHeight: 28,
    marginTop: 2,
  },
  heroSubtitle: {
    fontSize: 13,
    color: '#ffffffd0',
    marginTop: 10,
    lineHeight: 18,
    maxWidth: 540,
    paddingHorizontal: 4,
  },

  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.4,
    paddingHorizontal: 18,
    paddingBottom: 10,
    opacity: 0.8,
  },

  /* Page header (interna) — gradiente + tres columnas (como hero sedes) */
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 16,
  },
  pageHeaderLateral: {
    justifyContent: 'center',
    minHeight: 44,
  },
  pageHeaderLateralStart: {
    alignItems: 'flex-start',
  },
  pageHeaderLateralEnd: {
    alignItems: 'flex-end',
  },
  pageHeaderLateralSpacer: {
    width: 1,
    height: 44,
    opacity: 0,
  },
  pageHeaderCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  pageHeaderBack: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffffff22',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageHeaderEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: '#ffffffcc',
    marginBottom: 2,
    textAlign: 'center',
    width: '100%',
  },
  pageHeaderTitle: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: '#fff',
    textAlign: 'center',
    width: '100%',
  },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#ffffff22',
    borderWidth: 1,
    borderColor: '#ffffff35',
  },
  lockBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#fff',
    letterSpacing: 0.2,
  },

  /* Tabs */
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 14,
    marginTop: 14,
    marginBottom: 0,
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  tabBtnTxt: { fontSize: 13.5, fontWeight: '700' },

  /* Stats strip */
  statsStrip: {
    paddingHorizontal: 14,
    paddingTop: 30,
    paddingBottom: 62,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },

  /* Search + chips area */
  searchWrap: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 8,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pcNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  pcNoticeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  syncBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  filterChipTxt: { fontSize: 12, fontWeight: '700' },

  listPad: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 48, gap: 6 },
  sedeListWrap: { paddingHorizontal: 16, paddingBottom: 40, gap: 10 },
  desktopCard: { maxWidth: 1040, width: '100%' },

  /* Sede row */
  sedeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.05, shadowRadius: 8 },
      android: { elevation: 1 },
      default: {},
    }),
  },
  sedeRowIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sedeRowTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  sedeRowName: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  sedeRowAddr: { fontSize: 12.5, marginTop: 3, opacity: 0.75 },
  sedeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  sedeBadgeTxt: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4 },
  sedeArrow: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Categoría card */
  catCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 6 },
      android: { elevation: 1 },
      default: {},
    }),
  },
  catIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catName: { fontSize: 14, fontWeight: '700' },
  catMeta: { flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 2 },
  catMetaTxt: { fontSize: 12 },
  catMetaWarn: { color: '#b45309', fontWeight: '700' },
  progress: { height: 3, borderRadius: 2, overflow: 'hidden', marginTop: 6 },
  progressFill: { height: 3, borderRadius: 2 },

  /* Detalle examen */
  card: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  exRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  exRowLast: { borderBottomWidth: 0 },
  exNombre: { fontSize: 13.5, fontWeight: '600' },
  exCodigo: { fontSize: 11, marginTop: 2, opacity: 0.6 },
  exRight: { alignItems: 'flex-end', gap: 5, minWidth: 80 },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  editBtnTxt: { fontSize: 11, fontWeight: '700' },

  /* Perfil card */
  perfilCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 10,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8 },
      android: { elevation: 1 },
      default: {},
    }),
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 8,
    marginTop: 2,
  },
  groupHeaderText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  groupBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    minWidth: 22,
    alignItems: 'center',
  },
  groupBadgeTxt: {
    fontSize: 11,
    fontWeight: '800',
  },
  filtersCard: {
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 4,
    paddingHorizontal: 12,
    gap: 0,
  },
  filtersDivider: {
    height: StyleSheet.hairlineWidth,
    opacity: 0.7,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 10,
  },
  filterLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  filterLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  inlineLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  inlineLoaderTxt: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  perfilHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  perfilIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    flexWrap: 'wrap',
  },
  perfilNombre: { fontSize: 14.5, fontWeight: '700', flexGrow: 1, flexShrink: 1, minWidth: 180 },
  visBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 2,
    alignSelf: 'flex-start',
  },
  visBadgeTxt: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  perfilMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5,
    flexWrap: 'wrap',
  },
  perfilMeta: { fontSize: 12 },
  perfilMetaWarn: { color: '#b45309', fontWeight: '700' },
  metaDot: { width: 3, height: 3, borderRadius: 999, backgroundColor: '#94a3b8', opacity: 0.6 },
  asigRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 },
  asigTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 140,
  },
  asigTagTxt: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
  perfilHeadRight: {
    minWidth: 22,
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 4,
  },

  /* Cuerpo expandido del perfil */
  perfilBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 2,
  },
  asigSection: { marginBottom: 12 },
  asigSectionLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  asigFullRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tipoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tipoDot: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipoDotInner: { width: 10, height: 10, borderRadius: 999 },
  tipoLabel: { fontSize: 13.5, fontWeight: '600' },
  tipoOrigen: { fontSize: 11, marginTop: 1, opacity: 0.65 },
});
