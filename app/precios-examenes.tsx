/**
 * precios-examenes.tsx
 * -----------------------------------------------------------------------------
 * Catálogo de precios (sede actual) — vista limpia, alineada con el catálogo v2:
 *   • Cada examen tiene DOS tramos de precio:
 *       precio_hasta_15  → 1 a 15 pacientes  (retail)
 *       precio_desde_16  → 16+ pacientes     (mayorista)
 *   • Categorías = `emo_categorias` (16 actuales).
 *   • Perfiles EMO con sus 4 precios por tipo (PREOC / ANUAL / RETIRO / VISITA).
 *
 * Vista solo lectura para clientes. Managers y vendedores pueden añadir, editar
 * y eliminar exámenes del catálogo, y asignar precios por sede.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useSedes, type Sede } from '@/hooks/useSedes';
import {
  usePrecios,
  type ExamenConPrecio,
  type ExamenEnPerfilPrecio,
  type ExamenesPerfilPorTipo,
  type PerfilConPrecio,
  type TipoEmo,
} from '@/hooks/usePrecios';
import { useUser } from '@/contexts/UserContext';
import { formatFechaCreacion } from '@/lib/formatFechaCreacion';

/* ─────────────────────────────────── types ──────────────────────────────── */

type CategoriaItem = { nombre: string; cantidad: number; sin_precio?: number };
type Tab = 'examenes' | 'perfiles';

type EditExamen = {
  kind: 'examen';
  examenId: number;
  nombre: string;
  precioHasta15: number | null;
  precioDesde16: number | null;
};
type EditPerfil = {
  kind: 'perfil';
  perfilId: number;
  nombre: string;
  tipoEmo: TipoEmo;
  precioActual: number | null;
};
type EditNuevoExamen = {
  kind: 'nuevo-examen';
  categoria: string;
};
type EditTarget = EditExamen | EditPerfil | EditNuevoExamen;

/* ─────────────────────────────────── consts ─────────────────────────────── */

const TIPO_EMO_LIST: TipoEmo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

const TIPO_EMO_LABEL: Record<TipoEmo, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Periódico',
  RETIRO: 'Retiro',
  VISITA: 'Visita',
};

const TIPO_EMO_COLOR: Record<TipoEmo, string> = {
  PREOC: '#2563eb',
  ANUAL: '#059669',
  RETIRO: '#d97706',
  VISITA: '#7c3aed',
};

const PERFILES_POR_PAGINA = 10;

/* ─────────────────────────────────── helpers ────────────────────────────── */

function toTitle(str: string): string {
  return String(str || '')
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/** Nombre visible; nunca vacío (evita filas “invisibles” y crashes en filtros). */
function labelNombreExamen(ex: {
  nombre_examen?: string | null;
  examen_id?: number;
  sin_nombre?: number | boolean;
}): string {
  const raw = String(ex.nombre_examen ?? '').trim();
  if (!raw) {
    return ex.examen_id != null ? `Examen #${ex.examen_id}` : 'Sin nombre';
  }
  if (ex.sin_nombre === 1 || ex.sin_nombre === true) {
    return raw.startsWith('Examen #') ? raw : `Sin nombre (${raw})`;
  }
  return toTitle(raw);
}

function nombreExamenKey(ex: { nombre_examen?: string | null; examen_id?: number }): string {
  return String(ex.nombre_examen ?? '').trim().toLowerCase();
}

/** Valor para el modal de edición (vacío si en BD no hay nombre real). */
function nombreEditableExamen(ex: {
  nombre_examen?: string | null;
  sin_nombre?: number | boolean;
}): string {
  if (ex.sin_nombre === 1 || ex.sin_nombre === true) return '';
  const raw = String(ex.nombre_examen ?? '').trim();
  if (!raw || /^examen\s*#\d+$/i.test(raw)) return '';
  return raw;
}

function precioNum(p: number | null | undefined): number {
  const n = Number(p);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function fmtSoles(p: number | null | undefined): string {
  const n = precioNum(p);
  return n > 0 ? `S/ ${n.toFixed(2)}` : '—';
}

function fechaPerfil(createdAt?: string | null): string | null {
  return formatFechaCreacion(createdAt, null);
}

/** Etiqueta corta de visibilidad y alcance del perfil. */
function alcancePerfil(p: PerfilConPrecio): string {
  if (p.visibilidad === 'GLOBAL') return 'Global — disponible para todas las empresas';
  if (!p.empresas.length && !p.grupos.length) return 'Privado — sin empresa ni grupo asignado';
  return 'Privado — asignado a empresas o grupos';
}

function examenEnPerfilTienePrecio(ex: ExamenEnPerfilPrecio): boolean {
  return precioNum(ex.precio_hasta_15) > 0 || precioNum(ex.precio_desde_16) > 0;
}

function sumaExamenesLista(lista: ExamenEnPerfilPrecio[]): {
  completo: boolean;
  hasta15: number;
  desde16: number;
} {
  if (lista.length === 0) return { completo: false, hasta15: 0, desde16: 0 };
  let hasta15 = 0;
  let desde16 = 0;
  for (const ex of lista) {
    if (!examenEnPerfilTienePrecio(ex)) return { completo: false, hasta15: 0, desde16: 0 };
    const h = precioNum(ex.precio_hasta_15);
    const d = precioNum(ex.precio_desde_16);
    hasta15 += h > 0 ? h : d;
    desde16 += d > 0 ? d : h;
  }
  return { completo: true, hasta15, desde16 };
}

/** Devuelve los dos tramos y un flag de cuándo son distintos para mostrarlos. */
function tramosExamen(ex: ExamenConPrecio): {
  hasta15: number;
  desde16: number;
  iguales: boolean;
  hayAlguno: boolean;
} {
  const hasta15 = precioNum(ex.precio_hasta_15);
  const desde16 = precioNum(ex.precio_desde_16 ?? ex.precio);
  const iguales = hasta15 === desde16 || hasta15 === 0 || desde16 === 0;
  const hayAlguno = hasta15 > 0 || desde16 > 0;
  return { hasta15, desde16, iguales, hayAlguno };
}

/* ═══════════════════════════════════════════════════════════════════════════
 * Modal de edición
 * ═══════════════════════════════════════════════════════════════════════════ */

function EditModal({
  visible,
  target,
  onClose,
  onSubmitExamen,
  onSubmitNuevoExamen,
  onSubmitPerfil,
  saving,
  primaryColor,
}: {
  visible: boolean;
  target: EditTarget | null;
  onClose: () => void;
  onSubmitExamen: (nombre: string, h15: number, d16: number) => Promise<void>;
  onSubmitNuevoExamen: (
    nombre: string,
    codigo: string,
    h15: number | null,
    d16: number | null
  ) => Promise<void>;
  onSubmitPerfil: (precio: number) => Promise<void>;
  saving: boolean;
  primaryColor: string;
}) {
  const cs = useColorScheme();
  const cardBg = cs === 'dark' ? '#1e293b' : '#fff';
  const textColor = cs === 'dark' ? '#f1f5f9' : '#0f172a';
  const subText = cs === 'dark' ? '#94a3b8' : '#64748b';
  const isDesktop = useIsDesktop();

  const [precioRetail, setPrecioRetail] = useState('');
  const [precioMayor, setPrecioMayor] = useState('');
  const [mismosPrecios, setMismosPrecios] = useState(true);
  const [precioPerfil, setPrecioPerfil] = useState('');
  const [nombreExamen, setNombreExamen] = useState('');
  const [codigoExamen, setCodigoExamen] = useState('');

  useEffect(() => {
    if (!target) return;
    if (target.kind === 'nuevo-examen') {
      setNombreExamen('');
      setCodigoExamen('');
      setPrecioRetail('');
      setPrecioMayor('');
      setMismosPrecios(true);
      return;
    }
    if (target.kind === 'examen') {
      setNombreExamen(target.nombre);
      setCodigoExamen('');
      const h15 = target.precioHasta15 ?? 0;
      const d16 = target.precioDesde16 ?? 0;
      setPrecioRetail(h15 > 0 ? h15.toFixed(2) : '');
      setPrecioMayor(d16 > 0 ? d16.toFixed(2) : '');
      setMismosPrecios(h15 === d16 || h15 === 0 || d16 === 0);
    } else {
      const v = target.precioActual ?? 0;
      setPrecioPerfil(v > 0 ? v.toFixed(2) : '');
    }
  }, [target]);

  if (!target) return null;

  const parseNum = (raw: string): number => {
    const n = Number(String(raw).replace(',', '.').trim());
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  };

  const handleOk = async () => {
    if (target.kind === 'nuevo-examen') {
      const nom = nombreExamen.trim();
      if (!nom) {
        Alert.alert('Nombre requerido', 'Escribe el nombre del examen.');
        return;
      }
      const h15Raw = precioRetail.trim();
      const d16Raw = mismosPrecios ? h15Raw : precioMayor.trim();
      const h15 = h15Raw === '' ? null : parseNum(h15Raw);
      const d16 = d16Raw === '' ? null : parseNum(d16Raw);
      if ((h15 != null && !Number.isFinite(h15)) || (d16 != null && !Number.isFinite(d16))) {
        Alert.alert('Precio inválido', 'Escribe 0 o un número positivo, o deja vacío.');
        return;
      }
      await onSubmitNuevoExamen(nom, codigoExamen.trim(), h15, d16);
      return;
    }
    if (target.kind === 'examen') {
      const nom = nombreExamen.trim();
      if (!nom) {
        Alert.alert('Nombre requerido', 'El examen debe tener un nombre.');
        return;
      }
      const h15 = parseNum(precioRetail);
      const d16 = mismosPrecios ? h15 : parseNum(precioMayor);
      if (!Number.isFinite(h15) || !Number.isFinite(d16)) {
        Alert.alert('Precio inválido', 'Escribe 0 o un número positivo.');
        return;
      }
      await onSubmitExamen(nom, h15, d16);
    } else {
      const v = parseNum(precioPerfil);
      if (!Number.isFinite(v)) {
        Alert.alert('Precio inválido', 'Escribe 0 o un número positivo.');
        return;
      }
      await onSubmitPerfil(v);
    }
  };

  const color =
    target.kind === 'perfil'
      ? TIPO_EMO_COLOR[target.tipoEmo]
      : primaryColor;
  const esNuevo = target.kind === 'nuevo-examen';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={saving ? undefined : onClose}>
      <Pressable style={mS.backdrop} onPress={saving ? undefined : onClose}>
        <Pressable
          style={[mS.sheet, isDesktop && mS.sheetDesktop, { backgroundColor: cardBg }]}
          onPress={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <View style={[mS.head, { backgroundColor: color + '12' }]}>
            <View style={[mS.headIcon, { backgroundColor: color }]}>
              <Ionicons
                name={target.kind === 'examen' ? 'flask-outline' : 'medkit-outline'}
                size={18}
                color="#fff"
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={[mS.headEyebrow, { color }]} numberOfLines={1}>
                {esNuevo
                  ? 'Nuevo examen'
                  : target.kind === 'examen'
                    ? 'Examen del catálogo'
                    : `Precio ${TIPO_EMO_LABEL[target.tipoEmo]}`}
              </ThemedText>
              <ThemedText style={[mS.headTitle, { color: textColor }]} numberOfLines={2}>
                {esNuevo ? toTitle(target.categoria) : toTitle(target.nombre)}
              </ThemedText>
            </View>
            <TouchableOpacity onPress={saving ? undefined : onClose} hitSlop={8}>
              <Ionicons name="close-circle" size={26} color="#94a3b8" />
            </TouchableOpacity>
          </View>

          {/* Body */}
          <View style={mS.body}>
            {target.kind === 'examen' || esNuevo ? (
              <>
                <NombreField
                  label="Nombre del examen"
                  value={nombreExamen}
                  onChange={setNombreExamen}
                  color={color}
                  textColor={textColor}
                  subText={subText}
                />
                {esNuevo ? (
                  <NombreField
                    label="Código (opcional)"
                    value={codigoExamen}
                    onChange={setCodigoExamen}
                    color={color}
                    textColor={textColor}
                    subText={subText}
                    placeholder="Ej. LAB-001"
                    autoCapitalize="characters"
                  />
                ) : null}

                <View style={mS.switchRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={[mS.switchTitle, { color: textColor }]}>
                      Mismo precio para todo volumen
                    </ThemedText>
                    <ThemedText style={[mS.switchHint, { color: subText }]}>
                      Si está activo, se aplica un precio único.
                    </ThemedText>
                  </View>
                  <Switch
                    value={mismosPrecios}
                    onValueChange={(v) => {
                      setMismosPrecios(v);
                      if (v) setPrecioMayor(precioRetail);
                    }}
                    trackColor={{ false: '#cbd5e1', true: color + '88' }}
                    thumbColor={mismosPrecios ? color : '#f1f5f9'}
                  />
                </View>

                <PrecioField
                  label={mismosPrecios ? 'Precio único' : 'Tarifa 1–15 trabajadores'}
                  value={precioRetail}
                  onChange={(t) => {
                    setPrecioRetail(t);
                    if (mismosPrecios) setPrecioMayor(t);
                  }}
                  color={color}
                  textColor={textColor}
                  subText={subText}
                />

                {!mismosPrecios && (
                  <PrecioField
                    label="Tarifa 16+ trabajadores"
                    value={precioMayor}
                    onChange={setPrecioMayor}
                    color={color}
                    textColor={textColor}
                    subText={subText}
                  />
                )}
                {esNuevo ? (
                  <ThemedText style={[mS.switchHint, { color: subText, marginTop: -4 }]}>
                    Los precios son opcionales al crear; puedes asignarlos después.
                  </ThemedText>
                ) : null}
              </>
            ) : (
              <PrecioField
                label="Precio del perfil"
                value={precioPerfil}
                onChange={setPrecioPerfil}
                color={color}
                textColor={textColor}
                subText={subText}
              />
            )}
          </View>

          {/* Footer */}
          <View style={mS.foot}>
            <TouchableOpacity
              style={[mS.btnGhost, { borderColor: color + '55' }]}
              onPress={saving ? undefined : onClose}
              disabled={saving}
              activeOpacity={0.8}
            >
              <ThemedText style={[mS.btnGhostTxt, { color }]}>Cancelar</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[mS.btnSolid, { backgroundColor: color, opacity: saving ? 0.7 : 1 }]}
              onPress={handleOk}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="checkmark" size={16} color="#fff" />
                  <ThemedText style={mS.btnSolidTxt}>
                    {esNuevo ? 'Crear examen' : 'Guardar'}
                  </ThemedText>
                </>
              )}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function NombreField({
  label,
  value,
  onChange,
  color,
  textColor,
  subText,
  placeholder = 'Nombre del examen',
  autoCapitalize = 'sentences',
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  color: string;
  textColor: string;
  subText: string;
  placeholder?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}) {
  return (
    <View style={{ gap: 6 }}>
      <ThemedText style={[mS.fieldLabel, { color: subText }]}>{label}</ThemedText>
      <View style={[mS.fieldRow, { borderColor: color, backgroundColor: color + '0c' }]}>
        <TextInput
          style={[mS.fieldInput, { color: textColor, fontSize: 16, fontWeight: '600' }]}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor="#94a3b8"
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
        />
        {value.length > 0 && (
          <TouchableOpacity onPress={() => onChange('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color="#94a3b8" />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function PrecioField({
  label,
  value,
  onChange,
  color,
  textColor,
  subText,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  color: string;
  textColor: string;
  subText: string;
}) {
  return (
    <View style={{ gap: 6 }}>
      <ThemedText style={[mS.fieldLabel, { color: subText }]}>{label}</ThemedText>
      <View style={[mS.fieldRow, { borderColor: color, backgroundColor: color + '0c' }]}>
        <ThemedText style={[mS.fieldPrefix, { color }]}>S/</ThemedText>
        <TextInput
          style={[mS.fieldInput, { color: textColor }]}
          value={value}
          onChangeText={onChange}
          keyboardType="decimal-pad"
          placeholder="0.00"
          placeholderTextColor="#94a3b8"
          selectTextOnFocus
        />
        {value.length > 0 && (
          <TouchableOpacity onPress={() => onChange('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color="#94a3b8" />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const mS = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000000bb',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 16,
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
  sheetDesktop: { alignSelf: 'center', marginBottom: 40 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  headIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  headEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  headTitle: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  body: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, gap: 14 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  switchTitle: { fontSize: 13.5, fontWeight: '700' },
  switchHint: { fontSize: 11.5, marginTop: 2, lineHeight: 16 },
  fieldLabel: { fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, borderWidth: 2 },
  fieldPrefix: { fontSize: 17, fontWeight: '800' },
  fieldInput: { flex: 1, fontSize: 19, fontWeight: '700', paddingVertical: 0, minWidth: 0 },
  foot: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18 },
  btnGhost: { flex: 1, height: 46, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  btnGhostTxt: { fontSize: 14, fontWeight: '700' },
  btnSolid: { flex: 2, height: 46, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  btnSolidTxt: { color: '#fff', fontSize: 14, fontWeight: '800' },
});

/* ═══════════════════════════════════════════════════════════════════════════
 * Pantalla principal
 * ═══════════════════════════════════════════════════════════════════════════ */

export default function PreciosExamenesScreen() {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const cs = useColorScheme();
  const isDark = cs === 'dark';
  const { isManager, isVendedor } = useUser();
  const canEditPrecios = isManager || isVendedor;

  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const panelBg = '#ffffff';
  const panelBorder = primaryColor + '22';
  const cardBg = panelBg;
  const borderColor = isDark ? '#334155' : '#e5e7eb';
  const textMuted = isDark ? '#94a3b8' : '#64748b';

  const { listarSedes } = useSedes();
  const {
    listarCategorias,
    listarExamenesPorCategoria,
    listarPerfilesConPrecio,
    obtenerExamenesPerfil,
    setPrecioExamen,
    setPrecioPerfil,
    actualizarExamenCatalogo,
    crearExamenCatalogo,
    eliminarExamenCatalogo,
  } = usePrecios();

  /* state ------------------------------------------------------------------ */
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [sede, setSede] = useState<Sede | null>(null);
  const [tab, setTab] = useState<Tab>('examenes');
  const [busqueda, setBusqueda] = useState('');
  /** Solo exámenes (o categorías) sin precio asignado en la sede. */
  const [filtroSinPrecio, setFiltroSinPrecio] = useState(false);
  /** Lista plana cross-categoría cuando hay búsqueda o filtro sin precio. */
  const [examenesPlano, setExamenesPlano] = useState<(ExamenConPrecio & { categoria: string })[]>([]);
  const [loadingPlano, setLoadingPlano] = useState(false);

  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [categoriaSel, setCategoriaSel] = useState<string | null>(null);
  const [examenes, setExamenes] = useState<ExamenConPrecio[]>([]);
  const [perfiles, setPerfiles] = useState<PerfilConPrecio[]>([]);

  const [loadingCats, setLoadingCats] = useState(false);
  const [loadingExs, setLoadingExs] = useState(false);
  const [loadingPerfs, setLoadingPerfs] = useState(false);

  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const [perfilesLimit, setPerfilesLimit] = useState(PERFILES_POR_PAGINA);
  const [perfilExpandido, setPerfilExpandido] = useState<number | null>(null);
  const [examenesCache, setExamenesCache] = useState<Record<number, ExamenesPerfilPorTipo>>({});
  const [loadingExamenesId, setLoadingExamenesId] = useState<number | null>(null);

  // caché por sede
  type SedeCache = {
    categorias?: CategoriaItem[];
    perfiles?: PerfilConPrecio[];
    examenesPorCat?: Record<string, ExamenConPrecio[]>;
    at?: number;
  };
  const cacheRef = useRef<Map<number, SedeCache>>(new Map());
  const cacheFor = (id: number): SedeCache => {
    const cur = cacheRef.current.get(id);
    if (cur) return cur;
    const fresh: SedeCache = {};
    cacheRef.current.set(id, fresh);
    return fresh;
  };

  /* loads ------------------------------------------------------------------ */
  useEffect(() => {
    let alive = true;
    listarSedes()
      .then((list) => {
        if (!alive) return;
        setSedes(list);
        if (list.length > 0 && !sede) setSede(list[0]);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recargarBase = useCallback(
    async (opts?: { force?: boolean }) => {
      if (!sede) return;
      const force = opts?.force === true;
      const cache = cacheFor(sede.id);
      const fresh = cache.at && Date.now() - cache.at < 30_000;

      if (!force && cache.categorias && cache.perfiles) {
        setCategorias(cache.categorias);
        setPerfiles(cache.perfiles);
        if (fresh) return;
      }

      setLoadingCats(true);
      setLoadingPerfs(true);
      try {
        const [cats, perfs] = await Promise.all([
          listarCategorias(sede.id).catch(() => [] as CategoriaItem[]),
          listarPerfilesConPrecio(sede.id).catch(() => [] as PerfilConPrecio[]),
        ]);
        cache.categorias = cats;
        cache.perfiles = perfs;
        cache.at = Date.now();
        setCategorias(cats);
        setPerfiles(perfs);
      } finally {
        setLoadingCats(false);
        setLoadingPerfs(false);
      }
    },
    [sede, listarCategorias, listarPerfilesConPrecio]
  );

  useEffect(() => {
    setBusqueda('');
    setFiltroSinPrecio(false);
    setCategoriaSel(null);
    setExamenes([]);
    setExamenesPlano([]);
    if (sede) void recargarBase();
    else {
      setCategorias([]);
      setPerfiles([]);
    }
  }, [sede?.id, recargarBase]);

  const cargarExamenes = useCallback(
    async (cat: string, opts?: { force?: boolean }) => {
      if (!sede) return;
      const force = opts?.force === true;
      const cache = cacheFor(sede.id);
      if (!cache.examenesPorCat) cache.examenesPorCat = {};
      const cached = cache.examenesPorCat[cat];
      if (!force && cached) setExamenes(cached);
      setLoadingExs(true);
      try {
        const list = await listarExamenesPorCategoria(sede.id, cat).catch(() => []);
        cache.examenesPorCat[cat] = list;
        setExamenes(list);
      } finally {
        setLoadingExs(false);
      }
    },
    [sede, listarExamenesPorCategoria]
  );

  useEffect(() => {
    if (categoriaSel && sede) void cargarExamenes(categoriaSel);
  }, [categoriaSel, sede?.id, cargarExamenes]);

  const examenSinPrecio = useCallback((ex: ExamenConPrecio) => {
    if (ex.sin_precio === 1 || ex.sin_precio === true) return true;
    return !tramosExamen(ex).hayAlguno;
  }, []);

  /** Alinea el badge de la categoría con lo que realmente hay en la lista cargada. */
  useEffect(() => {
    if (!categoriaSel || loadingExs) return;
    const localSin = examenes.filter((e) => examenSinPrecio(e)).length;
    setCategorias((prev) =>
      prev.map((c) =>
        c.nombre === categoriaSel
          ? { ...c, cantidad: examenes.length, sin_precio: localSin }
          : c
      )
    );
  }, [categoriaSel, examenes, loadingExs, examenSinPrecio]);

  /** Carga (con caché) todos los exámenes de la sede para búsqueda / filtro global. */
  const cargarExamenesPlano = useCallback(async () => {
    if (!sede || categorias.length === 0) {
      setExamenesPlano([]);
      return;
    }
    const cache = cacheFor(sede.id);
    if (!cache.examenesPorCat) cache.examenesPorCat = {};
    setLoadingPlano(true);
    try {
      await Promise.all(
        categorias.map(async (c) => {
          const cat = c.nombre;
          if (cache.examenesPorCat![cat]) return;
          const list = await listarExamenesPorCategoria(sede.id, cat).catch(() => []);
          cache.examenesPorCat![cat] = list;
        })
      );
      const flat = categorias.flatMap((c) =>
        (cache.examenesPorCat![c.nombre] ?? []).map((e) => ({
          ...e,
          categoria: c.nombre,
        }))
      );
      setExamenesPlano(flat);
    } finally {
      setLoadingPlano(false);
    }
  }, [sede, categorias, listarExamenesPorCategoria]);

  const vistaPlanaExamenes =
    tab === 'examenes' && !categoriaSel && (filtroSinPrecio || busqueda.trim().length > 0);

  useEffect(() => {
    if (vistaPlanaExamenes) void cargarExamenesPlano();
  }, [vistaPlanaExamenes, cargarExamenesPlano]);

  /* derived ---------------------------------------------------------------- */
  const q = busqueda.trim().toLowerCase();

  const categoriasFiltradas = useMemo(() => {
    let list = categorias;
    if (filtroSinPrecio) {
      list = list.filter((c) => Number(c.sin_precio || 0) > 0);
    }
    if (!q) return list;
    return list.filter((c) => c.nombre.toLowerCase().includes(q));
  }, [categorias, q, filtroSinPrecio]);

  const examenesFiltrados = useMemo(() => {
    let list = examenes;
    if (filtroSinPrecio) list = list.filter(examenSinPrecio);
    if (q) list = list.filter((e) => nombreExamenKey(e).includes(q));
    return [...list].sort((a, b) => {
      const aSinNom = a.sin_nombre === 1 || a.sin_nombre === true || !String(a.nombre_examen ?? '').trim() ? 0 : 1;
      const bSinNom = b.sin_nombre === 1 || b.sin_nombre === true || !String(b.nombre_examen ?? '').trim() ? 0 : 1;
      if (aSinNom !== bSinNom) return aSinNom - bSinNom;
      const aSin = examenSinPrecio(a) ? 0 : 1;
      const bSin = examenSinPrecio(b) ? 0 : 1;
      if (aSin !== bSin) return aSin - bSin;
      return labelNombreExamen(a).localeCompare(labelNombreExamen(b), 'es');
    });
  }, [examenes, q, filtroSinPrecio, examenSinPrecio]);

  const examenesPlanoFiltrados = useMemo(() => {
    let list = examenesPlano;
    if (filtroSinPrecio) list = list.filter(examenSinPrecio);
    if (q) {
      list = list.filter(
        (e) =>
          nombreExamenKey(e).includes(q) ||
          e.categoria.toLowerCase().includes(q) ||
          labelNombreExamen(e).toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) => {
      const aSinNom = a.sin_nombre === 1 || a.sin_nombre === true || !String(a.nombre_examen ?? '').trim() ? 0 : 1;
      const bSinNom = b.sin_nombre === 1 || b.sin_nombre === true || !String(b.nombre_examen ?? '').trim() ? 0 : 1;
      if (aSinNom !== bSinNom) return aSinNom - bSinNom;
      const aSin = examenSinPrecio(a) ? 0 : 1;
      const bSin = examenSinPrecio(b) ? 0 : 1;
      if (aSin !== bSin) return aSin - bSin;
      return labelNombreExamen(a).localeCompare(labelNombreExamen(b), 'es');
    });
  }, [examenesPlano, q, filtroSinPrecio, examenSinPrecio]);

  const perfilesFiltrados = useMemo(() => {
    if (!q) return perfiles;
    return perfiles.filter((p) => p.nombre.toLowerCase().includes(q));
  }, [perfiles, q]);

  /** Globales primero, luego privados — orden estable para paginación. */
  const perfilesLista = useMemo(() => {
    const globales = perfilesFiltrados.filter((p) => p.visibilidad === 'GLOBAL');
    const privados = perfilesFiltrados.filter((p) => p.visibilidad === 'PRIVADO');
    return [...globales, ...privados];
  }, [perfilesFiltrados]);

  const perfilesVisibles = useMemo(
    () => perfilesLista.slice(0, perfilesLimit),
    [perfilesLista, perfilesLimit]
  );

  const hayMasPerfiles = perfilesLimit < perfilesLista.length;
  const perfilesRestantes = perfilesLista.length - perfilesVisibles.length;

  const perfilesCounts = useMemo(
    () => ({
      globales: perfilesLista.filter((x) => x.visibilidad === 'GLOBAL').length,
      privados: perfilesLista.filter((x) => x.visibilidad === 'PRIVADO').length,
    }),
    [perfilesLista]
  );

  useEffect(() => {
    setPerfilesLimit(PERFILES_POR_PAGINA);
  }, [sede?.id, tab, busqueda]);

  useEffect(() => {
    setPerfilExpandido(null);
    setExamenesCache({});
  }, [sede?.id]);

  const togglePerfilExpandido = useCallback(
    async (perfilId: number) => {
      if (perfilExpandido === perfilId) {
        setPerfilExpandido(null);
        return;
      }
      if (!sede) return;
      setPerfilExpandido(perfilId);
      if (examenesCache[perfilId]) return;
      setLoadingExamenesId(perfilId);
      try {
        const porTipo = await obtenerExamenesPerfil(perfilId, sede.id);
        setExamenesCache((prev) => ({ ...prev, [perfilId]: porTipo }));
      } finally {
        setLoadingExamenesId(null);
      }
    },
    [perfilExpandido, examenesCache, obtenerExamenesPerfil, sede]
  );

  const statsExs = useMemo(() => {
    const total = categorias.reduce((a, c) => a + Number(c.cantidad || 0), 0);
    const sin = categorias.reduce((a, c) => a + Number(c.sin_precio || 0), 0);
    return { total, sin };
  }, [categorias]);

  const statsPerfs = useMemo(() => {
    const total = perfiles.length;
    const sin = perfiles.filter(
      (p) => !p.precios.some((t) => t.precio != null && t.precio > 0)
    ).length;
    return { total, sin };
  }, [perfiles]);

  /* mutations -------------------------------------------------------------- */
  const guardarExamen = useCallback(
    async (nombreNuevo: string, h15: number, d16: number) => {
      if (!editTarget || editTarget.kind !== 'examen' || !sede) return;
      const examenId = editTarget.examenId;
      const nombreTrim = nombreNuevo.trim();
      setSaving(true);
      setExamenes((prev) =>
        prev.map((e) =>
          e.examen_id === examenId
            ? {
                ...e,
                nombre_examen: nombreTrim,
                precio: d16,
                precio_hasta_15: h15,
                precio_desde_16: d16,
              }
            : e
        )
      );
      setEditTarget(null);
      try {
        if (nombreTrim !== editTarget.nombre.trim()) {
          await actualizarExamenCatalogo(examenId, { nombre: nombreTrim });
        }
        await setPrecioExamen(examenId, d16, sede.id, {
          precio_hasta_15: h15,
          precio_desde_16: d16,
        });
        if (categoriaSel) {
          listarExamenesPorCategoria(sede.id, categoriaSel)
            .then((list) => {
              const cache = cacheFor(sede.id);
              if (!cache.examenesPorCat) cache.examenesPorCat = {};
              cache.examenesPorCat[categoriaSel] = list;
              setExamenes(list);
              setExamenesPlano((prev) => {
                if (prev.length === 0) return prev;
                const sinCat = prev.filter((e) => e.categoria !== categoriaSel);
                return [
                  ...sinCat,
                  ...list.map((e) => ({ ...e, categoria: categoriaSel })),
                ];
              });
            })
            .catch(() => {});
        } else {
          // Actualiza fila en la lista plana si está visible
          setExamenesPlano((prev) =>
            prev.map((e) =>
              e.examen_id === examenId
                ? {
                    ...e,
                    nombre_examen: nombreTrim,
                    precio: d16,
                    precio_hasta_15: h15,
                    precio_desde_16: d16,
                  }
                : e
            )
          );
          const cache = cacheFor(sede.id);
          if (cache.examenesPorCat) {
            for (const cat of Object.keys(cache.examenesPorCat)) {
              cache.examenesPorCat[cat] = cache.examenesPorCat[cat].map((e) =>
                e.examen_id === examenId
                  ? {
                      ...e,
                      nombre_examen: nombreTrim,
                      precio: d16,
                      precio_hasta_15: h15,
                      precio_desde_16: d16,
                    }
                  : e
              );
            }
          }
        }
        listarCategorias(sede.id)
          .then((c) => {
            cacheFor(sede.id).categorias = c;
            setCategorias(c);
          })
          .catch(() => {});
      } catch (e: any) {
        Alert.alert('Error', e?.message ?? 'No se pudo actualizar el examen');
      } finally {
        setSaving(false);
      }
    },
    [
      editTarget,
      sede,
      categoriaSel,
      setPrecioExamen,
      actualizarExamenCatalogo,
      listarExamenesPorCategoria,
      listarCategorias,
    ]
  );

  const guardarNuevoExamen = useCallback(
    async (
      nombre: string,
      codigo: string,
      h15: number | null,
      d16: number | null
    ) => {
      if (!editTarget || editTarget.kind !== 'nuevo-examen' || !sede || !categoriaSel) return;
      setSaving(true);
      setEditTarget(null);
      try {
        await crearExamenCatalogo({
          nombre,
          categoria: categoriaSel,
          codigo: codigo || undefined,
          sede_id: sede.id,
          ...(h15 != null && d16 != null ? { precio_hasta_15: h15, precio_desde_16: d16 } : {}),
        });
        const cache = cacheFor(sede.id);
        delete cache.examenesPorCat?.[categoriaSel];
        cache.at = 0;
        await Promise.all([
          cargarExamenes(categoriaSel, { force: true }),
          listarCategorias(sede.id).then((c) => {
            cache.categorias = c;
            setCategorias(c);
          }),
        ]);
      } catch (e: any) {
        Alert.alert('Error', e?.message ?? 'No se pudo crear el examen');
      } finally {
        setSaving(false);
      }
    },
    [editTarget, sede, categoriaSel, crearExamenCatalogo, cargarExamenes, listarCategorias]
  );

  const confirmarEliminarExamen = useCallback(
    (ex: ExamenConPrecio, categoria?: string) => {
      const nombre = labelNombreExamen(ex);
      const msg =
        `Se quitará «${nombre}» del catálogo.\n\n` +
        `• Se retirará de los perfiles EMO que lo usen.\n` +
        `• Las cotizaciones y facturas ya emitidas no cambian.\n` +
        `• En propuestas nuevas ya no estará disponible.`;
      const run = async () => {
        if (!sede) return;
        setSaving(true);
        try {
          const res = await eliminarExamenCatalogo(ex.examen_id);
          const cat = categoria ?? categoriaSel;
          setExamenes((prev) => prev.filter((e) => e.examen_id !== ex.examen_id));
          setExamenesPlano((prev) => prev.filter((e) => e.examen_id !== ex.examen_id));
          const cache = cacheFor(sede.id);
          if (cache.examenesPorCat) {
            for (const key of Object.keys(cache.examenesPorCat)) {
              cache.examenesPorCat[key] = cache.examenesPorCat[key].filter(
                (e) => e.examen_id !== ex.examen_id
              );
            }
          }
          cache.at = 0;
          const cats = await listarCategorias(sede.id).catch(() => null);
          if (cats) {
            cache.categorias = cats;
            setCategorias(cats);
          }
          if (cat) {
            delete cache.examenesPorCat?.[cat];
          }

          const perfiles = res.perfiles_afectados ?? [];
          if (perfiles.length > 0) {
            const lista = perfiles
              .slice(0, 5)
              .map((p) => `• ${p.perfil_nombre}`)
              .join('\n');
            const extra =
              perfiles.length > 5 ? `\n…y ${perfiles.length - 5} más` : '';
            const doneMsg =
              `Examen eliminado.\n\nSe actualizó en ${perfiles.length} perfil${perfiles.length === 1 ? '' : 'es'}:\n${lista}${extra}`;
            if (Platform.OS === 'web') {
              // eslint-disable-next-line no-alert
              window.alert(doneMsg);
            } else {
              Alert.alert('Listo', doneMsg);
            }
          }
        } catch (e: any) {
          Alert.alert('Error', e?.message ?? 'No se pudo eliminar el examen');
        } finally {
          setSaving(false);
        }
      };

      if (Platform.OS === 'web') {
        // eslint-disable-next-line no-alert
        if (window.confirm(`Eliminar examen\n\n${msg}`)) void run();
        return;
      }
      Alert.alert('Eliminar examen', msg, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: () => void run() },
      ]);
    },
    [sede, categoriaSel, eliminarExamenCatalogo, listarCategorias]
  );

  const guardarPerfil = useCallback(
    async (precio: number) => {
      if (!editTarget || editTarget.kind !== 'perfil' || !sede) return;
      const { perfilId, tipoEmo } = editTarget;
      setSaving(true);
      setPerfiles((prev) =>
        prev.map((p) =>
          p.perfil_id !== perfilId
            ? p
            : {
                ...p,
                precios: p.precios.map((t) =>
                  t.tipo_emo === tipoEmo ? { ...t, precio, origen: 'SEDE' as const } : t
                ),
              }
        )
      );
      setEditTarget(null);
      try {
        await setPrecioPerfil(perfilId, tipoEmo, precio, sede.id);
        const refreshed = await listarPerfilesConPrecio(sede.id);
        cacheFor(sede.id).perfiles = refreshed;
        setPerfiles(refreshed);
      } catch (e: any) {
        Alert.alert('Error', e?.message ?? 'No se pudo actualizar el precio');
      } finally {
        setSaving(false);
      }
    },
    [editTarget, sede, setPrecioPerfil, listarPerfilesConPrecio]
  );

  /* render ----------------------------------------------------------------- */
  const { width: winW } = useWindowDimensions();
  const catColBasis = isDesktop ? (winW >= 1024 ? '31%' : '48%') : '100%';
  const stats = tab === 'examenes' ? statsExs : statsPerfs;
  const refreshControl = (
    <RefreshControl
      refreshing={loadingCats || loadingPerfs || loadingExs}
      onRefresh={() => {
        if (tab === 'examenes' && categoriaSel) void cargarExamenes(categoriaSel, { force: true });
        else void recargarBase({ force: true });
      }}
      tintColor={primaryColor}
      colors={[primaryColor]}
    />
  );

  return (
    <>
      <TuSaludScreenShell
        title="Precios de exámenes"
        onBack={() => router.back()}
        maxContentWidth={900}
        contentContainerStyle={styles.shellContent}
        showsVerticalScrollIndicator={false}
        scrollViewProps={{ refreshControl }}
        headerSubtitle={
          sede ? (
            <ThemedText style={styles.headerSub} numberOfLines={2}>
              Tarifario de {sede.nombre} · tramos 1–15 y 16+ trabajadores
            </ThemedText>
          ) : (
            <ThemedText style={styles.headerSub}>Selecciona una sede para ver el catálogo</ThemedText>
          )
        }
      >
        {/* Sede */}
        <View style={[styles.panel, { backgroundColor: panelBg, borderColor: panelBorder }]}>
          <ThemedText style={styles.panelLabel}>Sede</ThemedText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sedeChipsBar}
          >
            {sedes.length === 0 ? (
              <View style={[styles.sedeChip, styles.sedeChipLoading]}>
                <ActivityIndicator size="small" color={primaryColor} />
                <ThemedText style={[styles.sedeChipTxt, { color: textMuted }]}>Cargando…</ThemedText>
              </View>
            ) : (
              sedes.map((s) => {
                const sel = sede?.id === s.id;
                return (
                  <TouchableOpacity
                    key={s.id}
                    onPress={() => setSede(s)}
                    activeOpacity={0.85}
                    style={[
                      styles.sedeChip,
                      sel
                        ? { backgroundColor: primaryColor, borderColor: primaryColor }
                        : { backgroundColor: primaryColor + '0c', borderColor: primaryColor + '35' },
                    ]}
                  >
                    <Ionicons
                      name={sel ? 'business' : 'business-outline'}
                      size={14}
                      color={sel ? '#fff' : primaryColor}
                    />
                    <ThemedText style={[styles.sedeChipTxt, { color: sel ? '#fff' : primaryColor }]}>
                      {s.nombre}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>

        {/* Resumen */}
        {sede ? (
          <View style={styles.statsRow}>
            <StatTile
              icon="layers-outline"
              label={tab === 'examenes' ? 'Exámenes' : 'Perfiles'}
              value={stats.total}
              color={primaryColor}
            />
            <StatTile
              icon="alert-circle-outline"
              label="Sin asignar"
              value={stats.sin}
              color={stats.sin > 0 ? '#b45309' : primaryColor}
              warn={stats.sin > 0}
              active={tab === 'examenes' && filtroSinPrecio}
              onPress={
                tab === 'examenes' && stats.sin > 0
                  ? () => {
                      setFiltroSinPrecio((v) => !v);
                      setCategoriaSel(null);
                    }
                  : undefined
              }
            />
            {tab === 'perfiles' ? (
              <StatTile
                icon="globe-outline"
                label="Globales"
                value={perfilesCounts.globales}
                color={primaryColor}
              />
            ) : null}
          </View>
        ) : null}

        {/* Filtros */}
        <View style={[styles.panel, { backgroundColor: panelBg, borderColor: panelBorder }]}>
          <View style={styles.tabBar}>
            <TabBtn
              label="Exámenes"
              icon="flask-outline"
              active={tab === 'examenes'}
              color={primaryColor}
              onPress={() => setTab('examenes')}
            />
            <TabBtn
              label="Perfiles EMO"
              icon="medkit-outline"
              active={tab === 'perfiles'}
              color={primaryColor}
              onPress={() => setTab('perfiles')}
            />
          </View>

          <View style={[styles.searchWrap, { borderColor: primaryColor + '25', backgroundColor: '#f8fafc' }]}>
            <Ionicons name="search-outline" size={18} color={textMuted} />
            <TextInput
              style={[styles.searchInput, { color: isDark ? '#f1f5f9' : '#0f172a' }]}
              value={busqueda}
              onChangeText={setBusqueda}
              placeholder={
                tab === 'examenes'
                  ? categoriaSel
                    ? `Buscar examen en ${toTitle(categoriaSel)}…`
                    : 'Buscar examen por nombre…'
                  : 'Buscar perfil EMO…'
              }
              placeholderTextColor={textMuted}
            />
            {busqueda.length > 0 && (
              <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={textMuted} />
              </TouchableOpacity>
            )}
          </View>

          {tab === 'examenes' ? (
            <View style={styles.filterRow}>
              <TouchableOpacity
                style={[
                  styles.filterChip,
                  {
                    borderColor: !filtroSinPrecio ? primaryColor : borderColor,
                    backgroundColor: !filtroSinPrecio ? primaryColor + '14' : '#f8fafc',
                  },
                ]}
                onPress={() => setFiltroSinPrecio(false)}
                activeOpacity={0.8}
              >
                <ThemedText
                  style={[
                    styles.filterChipTxt,
                    { color: !filtroSinPrecio ? primaryColor : textMuted },
                  ]}
                >
                  Todos
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.filterChip,
                  {
                    borderColor: filtroSinPrecio ? '#b45309' : borderColor,
                    backgroundColor: filtroSinPrecio ? '#fef3c7' : '#f8fafc',
                  },
                ]}
                onPress={() => setFiltroSinPrecio(true)}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={14}
                  color={filtroSinPrecio ? '#b45309' : textMuted}
                />
                <ThemedText
                  style={[
                    styles.filterChipTxt,
                    { color: filtroSinPrecio ? '#b45309' : textMuted },
                  ]}
                >
                  Sin precio{statsExs.sin > 0 ? ` (${statsExs.sin})` : ''}
                </ThemedText>
              </TouchableOpacity>
            </View>
          ) : null}

          {tab === 'examenes' && categoriaSel ? (
            <>
              <TouchableOpacity
                style={[styles.crumbBtn, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '0c' }]}
                onPress={() => setCategoriaSel(null)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Volver a categorías"
              >
                <Ionicons name="chevron-back" size={20} color={primaryColor} />
                <View style={styles.crumbBtnBody}>
                  <ThemedText style={[styles.crumbBackLabel, { color: primaryColor }]}>
                    Volver a categorías
                  </ThemedText>
                  <ThemedText style={[styles.crumbTxt, { color: '#0f172a' }]} numberOfLines={1}>
                    {toTitle(categoriaSel)}
                  </ThemedText>
                </View>
                <View style={[styles.crumbBadge, { backgroundColor: primaryColor + '18' }]}>
                  <ThemedText style={[styles.crumbBadgeTxt, { color: primaryColor }]}>
                    {examenesFiltrados.length}
                  </ThemedText>
                </View>
              </TouchableOpacity>
              {canEditPrecios ? (
                <TouchableOpacity
                  style={[styles.addExamenBtn, { backgroundColor: primaryColor }]}
                  onPress={() =>
                    setEditTarget({ kind: 'nuevo-examen', categoria: categoriaSel })
                  }
                  activeOpacity={0.85}
                >
                  <Ionicons name="add-circle-outline" size={20} color="#fff" />
                  <ThemedText style={styles.addExamenBtnTxt}>Agregar examen</ThemedText>
                </TouchableOpacity>
              ) : null}
            </>
          ) : null}
        </View>

        {/* Contenido */}
        <View style={styles.list}>
        {!sede ? (
          <EmptyMsg icon="business-outline" title="Elige una sede" color={textMuted} />
        ) : tab === 'examenes' ? (
          vistaPlanaExamenes ? (
            loadingPlano && examenesPlano.length === 0 ? (
              <Loader color={primaryColor} />
            ) : examenesPlanoFiltrados.length === 0 ? (
              <EmptyMsg
                icon={filtroSinPrecio ? 'checkmark-circle-outline' : 'search-outline'}
                title={
                  filtroSinPrecio
                    ? busqueda.trim()
                      ? 'Ningún examen sin precio coincide'
                      : 'No hay exámenes sin precio'
                    : 'Sin resultados'
                }
                color={textMuted}
              />
            ) : (
              <>
                <ThemedText style={[styles.planoHint, { color: textMuted }]}>
                  {examenesPlanoFiltrados.length} examen
                  {examenesPlanoFiltrados.length !== 1 ? 'es' : ''}
                  {filtroSinPrecio ? ' sin precio' : ''}
                  {busqueda.trim() ? ` · “${busqueda.trim()}”` : ''}
                </ThemedText>
                {examenesPlanoFiltrados.map((ex) => (
                  <ExamenRow
                    key={`${ex.categoria}-${ex.examen_id}`}
                    ex={ex}
                    categoria={ex.categoria}
                    cardBg={cardBg}
                    borderColor={borderColor}
                    textMuted={textMuted}
                    primaryColor={primaryColor}
                    canEdit={canEditPrecios}
                    onEdit={() =>
                      setEditTarget({
                        kind: 'examen',
                        examenId: ex.examen_id,
                        nombre: nombreEditableExamen(ex),
                        precioHasta15:
                          ex.precio_hasta_15 == null ? null : Number(ex.precio_hasta_15),
                        precioDesde16:
                          ex.precio_desde_16 == null
                            ? ex.precio == null
                              ? null
                              : Number(ex.precio)
                            : Number(ex.precio_desde_16),
                      })
                    }
                    onDelete={() => confirmarEliminarExamen(ex, ex.categoria)}
                  />
                ))}
              </>
            )
          ) : categoriaSel ? (
            // ─── Lista de exámenes de la categoría ───
            loadingExs && examenes.length === 0 ? (
              <Loader color={primaryColor} />
            ) : examenesFiltrados.length === 0 ? (
              <EmptyMsg
                icon={filtroSinPrecio ? 'checkmark-circle-outline' : 'search-outline'}
                title={
                  filtroSinPrecio
                    ? 'No hay exámenes sin precio en esta categoría'
                    : 'Sin resultados'
                }
                color={textMuted}
              />
            ) : (
              examenesFiltrados.map((ex) => (
                <ExamenRow
                  key={ex.examen_id}
                  ex={ex}
                  cardBg={cardBg}
                  borderColor={borderColor}
                  textMuted={textMuted}
                  primaryColor={primaryColor}
                  canEdit={canEditPrecios}
                  onEdit={() =>
                    setEditTarget({
                      kind: 'examen',
                      examenId: ex.examen_id,
                      nombre: nombreEditableExamen(ex),
                      precioHasta15: ex.precio_hasta_15 == null ? null : Number(ex.precio_hasta_15),
                      precioDesde16:
                        ex.precio_desde_16 == null
                          ? ex.precio == null
                            ? null
                            : Number(ex.precio)
                          : Number(ex.precio_desde_16),
                    })
                  }
                  onDelete={() => confirmarEliminarExamen(ex)}
                />
              ))
            )
          ) : (
            // ─── Grid de categorías ───
            loadingCats && categorias.length === 0 ? (
              <Loader color={primaryColor} />
            ) : categoriasFiltradas.length === 0 ? (
              <EmptyMsg icon="folder-outline" title="No hay categorías" color={textMuted} />
            ) : (
              <View style={styles.catGrid}>
                {categoriasFiltradas.map((c, i) => (
                  <CategoriaCard
                    key={c.nombre}
                    cat={c}
                    onPress={() => {
                      const sin = Number(c.sin_precio || 0);
                      setFiltroSinPrecio(sin > 0);
                      setBusqueda('');
                      if (sede) {
                        const cache = cacheFor(sede.id);
                        if (cache.examenesPorCat) delete cache.examenesPorCat[c.nombre];
                      }
                      setCategoriaSel(c.nombre);
                    }}
                    cardBg={cardBg}
                    borderColor={borderColor}
                    textMuted={textMuted}
                    accentColor={accentColor}
                    primaryColor={primaryColor}
                    colBasis={catColBasis}
                    even={i % 2 === 0}
                  />
                ))}
              </View>
            )
          )
        ) : // ─── Perfiles ───
        loadingPerfs && perfiles.length === 0 ? (
          <Loader color={primaryColor} />
        ) : perfilesFiltrados.length === 0 ? (
          <EmptyMsg icon="medkit-outline" title="Sin perfiles" color={textMuted} />
        ) : (
          <>
            {perfilesVisibles.map((p, i) => {
              const prev = perfilesVisibles[i - 1];
              const showHeadGlobal =
                p.visibilidad === 'GLOBAL' && (!prev || prev.visibilidad !== 'GLOBAL');
              const showHeadPrivado =
                p.visibilidad === 'PRIVADO' && (!prev || prev.visibilidad !== 'PRIVADO');
              return (
                <View key={p.perfil_id} style={styles.perfilBlock}>
                  {showHeadGlobal && (
                    <SectionHead
                      icon="globe-outline"
                      label="Globales"
                      count={perfilesCounts.globales}
                      color={primaryColor}
                    />
                  )}
                  {showHeadPrivado && (
                    <SectionHead
                      icon="lock-closed-outline"
                      label="Privados"
                      count={perfilesCounts.privados}
                      color="#7c3aed"
                    />
                  )}
                  <PerfilCard
                    p={p}
                    cardBg={cardBg}
                    borderColor={borderColor}
                    textMuted={textMuted}
                    primaryColor={primaryColor}
                    expanded={perfilExpandido === p.perfil_id}
                    loadingExamenes={loadingExamenesId === p.perfil_id}
                    examenesPorTipo={examenesCache[p.perfil_id]}
                    onToggleExpand={() => void togglePerfilExpandido(p.perfil_id)}
                  />
                </View>
              );
            })}
            {hayMasPerfiles && (
              <TouchableOpacity
                style={[
                  styles.loadMoreBtn,
                  { borderColor: primaryColor + '55', backgroundColor: primaryColor + '0c' },
                ]}
                onPress={() =>
                  setPerfilesLimit((n) =>
                    Math.min(n + PERFILES_POR_PAGINA, perfilesLista.length)
                  )
                }
                activeOpacity={0.85}
              >
                <Ionicons name="chevron-down-circle-outline" size={20} color={primaryColor} />
                <ThemedText style={[styles.loadMoreTxt, { color: primaryColor }]}>
                  Cargar más ({perfilesRestantes} restantes)
                </ThemedText>
              </TouchableOpacity>
            )}
            {!hayMasPerfiles && perfilesLista.length > PERFILES_POR_PAGINA && (
              <ThemedText style={[styles.loadMoreDone, { color: textMuted }]}>
                Mostrando los {perfilesLista.length} perfiles
              </ThemedText>
            )}
          </>
        )}
        </View>
      </TuSaludScreenShell>

      <EditModal
        visible={!!editTarget}
        target={editTarget}
        onClose={() => setEditTarget(null)}
        onSubmitExamen={guardarExamen}
        onSubmitNuevoExamen={guardarNuevoExamen}
        onSubmitPerfil={guardarPerfil}
        saving={saving}
        primaryColor={primaryColor}
      />
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
 * Componentes auxiliares
 * ═══════════════════════════════════════════════════════════════════════════ */

function StatTile({
  icon,
  label,
  value,
  color,
  warn,
  active,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: number;
  color: string;
  warn?: boolean;
  active?: boolean;
  onPress?: () => void;
}) {
  const content = (
    <>
      <View style={[styles.statIconWrap, { backgroundColor: (warn ? '#b45309' : color) + '18' }]}>
        <Ionicons name={icon} size={16} color={warn ? '#b45309' : color} />
      </View>
      <ThemedText style={[styles.statValue, { color: warn ? '#b45309' : '#0f172a' }]} numberOfLines={1}>
        {value}
      </ThemedText>
      <ThemedText style={styles.statLabel} numberOfLines={1}>
        {label}
      </ThemedText>
    </>
  );
  const tileStyle = [
    styles.statTile,
    {
      borderColor: active ? '#b45309' : warn ? '#fcd34d' : color + '25',
      backgroundColor: active ? '#fffbeb' : '#fff',
    },
  ];
  if (onPress) {
    return (
      <TouchableOpacity style={tileStyle} onPress={onPress} activeOpacity={0.85}>
        {content}
      </TouchableOpacity>
    );
  }
  return <View style={tileStyle}>{content}</View>;
}

function TabBtn({
  label,
  icon,
  active,
  color,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  active: boolean;
  color: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.tabBtn, active && { backgroundColor: color + '14' }]}
      activeOpacity={0.8}
    >
      <Ionicons name={icon} size={16} color={active ? color : '#94a3b8'} />
      <ThemedText
        style={[styles.tabBtnTxt, { color: active ? color : '#94a3b8' }]}
        numberOfLines={1}
      >
        {label}
      </ThemedText>
    </TouchableOpacity>
  );
}

function Loader({ color }: { color: string }) {
  return (
    <View style={styles.loader}>
      <ActivityIndicator color={color} />
    </View>
  );
}

function EmptyMsg({
  icon,
  title,
  color,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  color: string;
}) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={36} color={color} />
      <ThemedText style={[styles.emptyTxt, { color }]}>{title}</ThemedText>
    </View>
  );
}

function SectionHead({
  icon,
  label,
  count,
  color,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  count: number;
  color: string;
}) {
  return (
    <View style={styles.sectionHead}>
      <Ionicons name={icon} size={15} color={color} />
      <ThemedText style={[styles.sectionHeadTxt, { color }]}>{label}</ThemedText>
      <View style={[styles.sectionHeadBadge, { backgroundColor: color + '14' }]}>
        <ThemedText style={[styles.sectionHeadBadgeTxt, { color }]}>{count}</ThemedText>
      </View>
    </View>
  );
}

function CategoriaCard({
  cat,
  onPress,
  cardBg,
  borderColor,
  textMuted,
  accentColor,
  primaryColor,
  colBasis,
  even,
}: {
  cat: CategoriaItem;
  onPress: () => void;
  cardBg: string;
  borderColor: string;
  textMuted: string;
  accentColor: string;
  primaryColor: string;
  colBasis: string;
  even: boolean;
}) {
  const sinPrecio = Number(cat.sin_precio || 0);
  const conPrecio = Number(cat.cantidad || 0) - sinPrecio;
  const stripe = even ? primaryColor : accentColor;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[
        styles.catCard,
        { backgroundColor: cardBg, borderColor, flexBasis: colBasis, maxWidth: '100%' },
      ]}
    >
      <View style={[styles.catStripe, { backgroundColor: stripe }]} />
      <View style={{ flex: 1, gap: 8, minWidth: 0 }}>
        <ThemedText style={styles.catName} numberOfLines={2} adjustsFontSizeToFit>
          {toTitle(cat.nombre)}
        </ThemedText>
        <View style={styles.catMeta}>
          <View style={styles.catMetaPill}>
            <Ionicons name="checkmark-circle" size={12} color="#16a34a" />
            <ThemedText style={[styles.catMetaTxt, { color: '#16a34a' }]}>
              {conPrecio} con precio
            </ThemedText>
          </View>
          {sinPrecio > 0 && (
            <View style={[styles.catMetaPill, { backgroundColor: '#fef3c7' }]}>
              <Ionicons name="alert-circle" size={12} color="#b45309" />
              <ThemedText style={[styles.catMetaTxt, { color: '#b45309' }]}>
                {sinPrecio} sin asignar
              </ThemedText>
            </View>
          )}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={20} color={textMuted} />
    </TouchableOpacity>
  );
}

function ExamenRow({
  ex,
  categoria,
  cardBg,
  borderColor,
  textMuted,
  primaryColor,
  canEdit,
  onEdit,
  onDelete,
}: {
  ex: ExamenConPrecio;
  categoria?: string;
  cardBg: string;
  borderColor: string;
  textMuted: string;
  primaryColor: string;
  canEdit: boolean;
  onEdit: () => void;
  onDelete?: () => void;
}) {
  const t = tramosExamen(ex);
  const sinPrecio = !t.hayAlguno;
  return (
    <View
      style={[
        styles.exRow,
        {
          backgroundColor: sinPrecio ? '#fffbeb' : cardBg,
          borderColor: sinPrecio ? '#fcd34d' : borderColor,
        },
      ]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={styles.exNameRow}>
          <ThemedText style={styles.exName} numberOfLines={2}>
            {labelNombreExamen(ex)}
          </ThemedText>
          {ex.sin_nombre === 1 ||
          ex.sin_nombre === true ||
          !String(ex.nombre_examen ?? '').trim() ||
          /^examen\s*#\d+$/i.test(String(ex.nombre_examen ?? '').trim()) ? (
            <View style={[styles.exSinBadge, { backgroundColor: '#e2e8f0' }]}>
              <ThemedText style={[styles.exSinBadgeTxt, { color: '#475569' }]}>
                Sin nombre
              </ThemedText>
            </View>
          ) : null}
          {sinPrecio ? (
            <View style={styles.exSinBadge}>
              <ThemedText style={styles.exSinBadgeTxt}>Sin precio</ThemedText>
            </View>
          ) : null}
        </View>
        {categoria ? (
          <ThemedText style={[styles.exCatLabel, { color: textMuted }]} numberOfLines={1}>
            {toTitle(categoria)}
          </ThemedText>
        ) : null}
        <View style={styles.priceRow}>
          <PriceTier
            label="1–15"
            value={t.hasta15}
            color={primaryColor}
            sub={t.iguales}
          />
          <View style={[styles.priceSep, { backgroundColor: borderColor }]} />
          <PriceTier
            label="16+"
            value={t.desde16}
            color={primaryColor}
            highlight
          />
        </View>
      </View>
      {canEdit ? (
        <View style={styles.exActions}>
          <TouchableOpacity
            onPress={onEdit}
            style={[
              styles.editBtn,
              {
                borderColor: sinPrecio ? '#b45309' + '66' : primaryColor + '55',
                backgroundColor: sinPrecio ? '#fef3c7' : primaryColor + '0c',
              },
            ]}
            activeOpacity={0.85}
            accessibilityLabel={sinPrecio ? 'Asignar precio' : 'Editar examen'}
          >
            <Ionicons name="create-outline" size={13} color={sinPrecio ? '#b45309' : primaryColor} />
            <ThemedText style={[styles.editBtnTxt, { color: sinPrecio ? '#b45309' : primaryColor }]}>
              {sinPrecio ? 'Asignar' : 'Editar'}
            </ThemedText>
          </TouchableOpacity>
          {onDelete ? (
            <TouchableOpacity
              onPress={onDelete}
              style={styles.deleteBtn}
              activeOpacity={0.85}
              accessibilityLabel="Eliminar examen"
              hitSlop={4}
            >
              <Ionicons name="trash-outline" size={15} color="#dc2626" />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function PriceTier({
  label,
  value,
  color,
  highlight,
  sub,
}: {
  label: string;
  value: number;
  color: string;
  highlight?: boolean;
  sub?: boolean;
}) {
  const vacio = value === 0;
  return (
    <View style={styles.priceTier}>
      <ThemedText style={[styles.priceTierLabel, { color: vacio ? '#94a3b8' : color }]}>
        {label} pac.
      </ThemedText>
      <ThemedText
        style={[
          styles.priceTierValue,
          vacio && styles.priceTierEmpty,
          highlight && !vacio && { color },
          sub && !vacio && { opacity: 0.85 },
        ]}
        numberOfLines={1}
      >
        {fmtSoles(value)}
      </ThemedText>
    </View>
  );
}

function PerfilCard({
  p,
  cardBg,
  borderColor,
  textMuted,
  primaryColor,
  expanded,
  loadingExamenes,
  examenesPorTipo,
  onToggleExpand,
}: {
  p: PerfilConPrecio;
  cardBg: string;
  borderColor: string;
  textMuted: string;
  primaryColor: string;
  expanded: boolean;
  loadingExamenes: boolean;
  examenesPorTipo?: ExamenesPerfilPorTipo;
  onToggleExpand: () => void;
}) {
  const esGlobal = p.visibilidad === 'GLOBAL';
  const visColor = esGlobal ? primaryColor : '#7c3aed';
  const fechaTxt = fechaPerfil(p.created_at);
  const totalExamenesLista = useMemo(() => {
    if (!examenesPorTipo) return 0;
    return TIPO_EMO_LIST.reduce((n, t) => n + (examenesPorTipo[t]?.length ?? 0), 0);
  }, [examenesPorTipo]);

  return (
    <View style={[styles.perfilCard, { backgroundColor: cardBg, borderColor }]}>
      <TouchableOpacity
        style={styles.perfilHeadBtn}
        onPress={onToggleExpand}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={
          expanded
            ? `Ocultar exámenes de ${p.nombre}`
            : `Ver exámenes de ${p.nombre}`
        }
      >
        <View style={[styles.perfilIcon, { backgroundColor: primaryColor + '14' }]}>
          <Ionicons
            name={p.tipo === 'ADICIONAL' ? 'add-circle-outline' : 'medkit-outline'}
            size={18}
            color={primaryColor}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ThemedText style={styles.perfilName} numberOfLines={3}>
            {toTitle(p.nombre)}
          </ThemedText>
          {fechaTxt ? (
            <ThemedText style={[styles.perfilFecha, { color: textMuted }]}>
              Creado: {fechaTxt}
            </ThemedText>
          ) : null}
          <ThemedText style={[styles.perfilAlcance, { color: textMuted }]} numberOfLines={2}>
            {alcancePerfil(p)}
          </ThemedText>
          <View style={styles.perfilMeta}>
            <View
              style={[
                styles.perfilTag,
                { backgroundColor: visColor + '14', borderWidth: 1, borderColor: visColor + '44' },
              ]}
            >
              <Ionicons
                name={esGlobal ? 'earth-outline' : 'lock-closed-outline'}
                size={11}
                color={visColor}
              />
              <ThemedText style={[styles.perfilTagTxt, { color: visColor }]}>
                {esGlobal ? 'Global' : 'Privado'}
              </ThemedText>
            </View>
            <View style={[styles.perfilTag, { backgroundColor: '#0f766e14' }]}>
              <Ionicons name="flask-outline" size={11} color="#0f766e" />
              <ThemedText style={[styles.perfilTagTxt, { color: '#0f766e' }]}>
                {p.total_examenes} examen{p.total_examenes !== 1 ? 'es' : ''}
              </ThemedText>
            </View>
            {p.tipo === 'ADICIONAL' ? (
              <View style={[styles.perfilTag, { backgroundColor: '#f59e0b14' }]}>
                <ThemedText style={[styles.perfilTagTxt, { color: '#b45309' }]}>Adicional</ThemedText>
              </View>
            ) : null}
          </View>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={primaryColor}
        />
      </TouchableOpacity>

      {p.precio_perfil_completo ? (
        <View style={[styles.perfilPrecioBox, { borderColor: primaryColor + '30', backgroundColor: primaryColor + '08' }]}>
          <ThemedText style={[styles.perfilPrecioTitle, { color: primaryColor }]}>
            Precio del perfil (todos los exámenes con tarifa)
          </ThemedText>
          <View style={styles.perfilPrecioTramos}>
            <View style={styles.perfilPrecioTramo}>
              <ThemedText style={[styles.perfilPrecioTramoLbl, { color: textMuted }]}>1–15 pac.</ThemedText>
              <ThemedText style={styles.perfilPrecioTramoVal}>{fmtSoles(p.precio_suma_hasta_15)}</ThemedText>
            </View>
            <View style={[styles.perfilPrecioSep, { backgroundColor: borderColor }]} />
            <View style={styles.perfilPrecioTramo}>
              <ThemedText style={[styles.perfilPrecioTramoLbl, { color: textMuted }]}>16+ pac.</ThemedText>
              <ThemedText style={styles.perfilPrecioTramoVal}>{fmtSoles(p.precio_suma_desde_16)}</ThemedText>
            </View>
          </View>
        </View>
      ) : p.total_examenes > 0 && (p.examenes_sin_precio ?? 0) > 0 ? (
        <ThemedText style={[styles.perfilPrecioIncompleto, { color: '#b45309' }]}>
          {(p.examenes_sin_precio ?? 0)} examen{(p.examenes_sin_precio ?? 0) !== 1 ? 'es' : ''} sin precio en
          esta sede — el total del perfil no se muestra hasta completar el tarifario
        </ThemedText>
      ) : null}

      {!esGlobal && (p.grupos.length > 0 || p.empresas.length > 0) ? (
        <View style={styles.perfilAsigBlock}>
          {p.grupos.length > 0 ? (
            <View style={styles.perfilAsigSection}>
              <ThemedText style={[styles.perfilAsigTitle, { color: '#7c3aed' }]}>Grupos</ThemedText>
              <View style={styles.perfilAsigChips}>
                {p.grupos.map((g) => (
                  <View
                    key={`g-${g.grupo_id}`}
                    style={[styles.asigChip, { borderColor: '#7c3aed44', backgroundColor: '#7c3aed12' }]}
                  >
                    <Ionicons name="people-outline" size={11} color="#7c3aed" />
                    <ThemedText style={[styles.asigChipTxt, { color: '#7c3aed' }]} numberOfLines={2}>
                      {g.nombre}
                    </ThemedText>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          {p.empresas.length > 0 ? (
            <View style={styles.perfilAsigSection}>
              <ThemedText style={[styles.perfilAsigTitle, { color: '#2563eb' }]}>Empresas</ThemedText>
              <View style={styles.perfilAsigChips}>
                {p.empresas.map((e) => (
                  <View
                    key={`e-${e.empresa_id}`}
                    style={[styles.asigChip, { borderColor: '#2563eb44', backgroundColor: '#2563eb12' }]}
                  >
                    <Ionicons name="business-outline" size={11} color="#2563eb" />
                    <ThemedText style={[styles.asigChipTxt, { color: '#2563eb' }]} numberOfLines={2}>
                      {e.nombre}
                    </ThemedText>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {expanded ? (
        <View style={styles.perfilExamenesBlock}>
          <ThemedText style={[styles.perfilExamenesTitle, { color: primaryColor }]}>
            Exámenes del perfil
            {totalExamenesLista > 0 ? ` (${totalExamenesLista})` : ''}
          </ThemedText>
          {loadingExamenes ? (
            <View style={styles.perfilExamenesLoading}>
              <ActivityIndicator size="small" color={primaryColor} />
              <ThemedText style={{ color: textMuted, fontSize: 13 }}>Cargando exámenes…</ThemedText>
            </View>
          ) : totalExamenesLista === 0 ? (
            <ThemedText style={[styles.perfilExamenesEmpty, { color: textMuted }]}>
              Este perfil no tiene exámenes asignados.
            </ThemedText>
          ) : (
            TIPO_EMO_LIST.map((tipo) => {
              const lista = examenesPorTipo?.[tipo] ?? [];
              if (lista.length === 0) return null;
              const color = TIPO_EMO_COLOR[tipo];
              const sumaTipo = sumaExamenesLista(lista);
              return (
                <View key={tipo} style={styles.perfilTipoBlock}>
                  <View style={styles.perfilTipoHeadRow}>
                    <ThemedText style={[styles.perfilTipoHead, { color }]}>
                      {TIPO_EMO_LABEL[tipo]} ({lista.length})
                    </ThemedText>
                    {sumaTipo.completo ? (
                      <ThemedText style={[styles.perfilTipoSuma, { color }]}>
                        {fmtSoles(sumaTipo.hasta15)} / {fmtSoles(sumaTipo.desde16)}
                      </ThemedText>
                    ) : null}
                  </View>
                  <View style={styles.examenesChipsWrap}>
                    {lista.map((ex) => {
                      const conPrecio = examenEnPerfilTienePrecio(ex);
                      const h = precioNum(ex.precio_hasta_15);
                      const d = precioNum(ex.precio_desde_16);
                      return (
                        <View
                          key={`${p.perfil_id}-${tipo}-${ex.examen_id}`}
                          style={[
                            styles.examenChip,
                            {
                              borderColor: conPrecio ? color + '35' : '#fcd34d88',
                              backgroundColor: conPrecio ? '#f8fafc' : '#fffbeb',
                            },
                          ]}
                        >
                          <ThemedText style={styles.examenChipText} numberOfLines={3}>
                            {ex.nombre_examen}
                          </ThemedText>
                          {conPrecio ? (
                            <ThemedText style={[styles.examenChipPrecio, { color: textMuted }]}>
                              {h > 0 ? fmtSoles(h) : '—'} · {d > 0 ? fmtSoles(d) : '—'}
                            </ThemedText>
                          ) : (
                            <ThemedText style={styles.examenChipSinPrecio}>Sin precio</ThemedText>
                          )}
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })
          )}
        </View>
      ) : (
        <ThemedText style={[styles.perfilTapHint, { color: textMuted }]}>
          Toca la tarjeta para ver todos los exámenes
        </ThemedText>
      )}
    </View>
  );
}

/* ─────────────────────────────────── styles ─────────────────────────────── */

const styles = StyleSheet.create({
  shellContent: { gap: 14, paddingBottom: 36 },
  headerSub: { fontSize: 13, opacity: 0.75, lineHeight: 18 },

  panel: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  panelLabel: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4, opacity: 0.55 },

  sedeChipsBar: { gap: 8, paddingVertical: 2 },
  sedeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  sedeChipLoading: { backgroundColor: '#f8fafc', borderColor: '#e2e8f0' },
  sedeChipTxt: { fontSize: 12.5, fontWeight: '700' },

  statsRow: { flexDirection: 'row', gap: 8 },
  statTile: {
    flex: 1,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'flex-start',
    gap: 4,
  },
  statIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { fontSize: 17, fontWeight: '800', lineHeight: 20 },
  statLabel: { fontSize: 10.5, fontWeight: '700', opacity: 0.55, textTransform: 'uppercase', letterSpacing: 0.3 },

  tabBar: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  tabBtn: {
    flex: 1,
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 10,
  },
  tabBtnTxt: { fontSize: 13, fontWeight: '700' },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },

  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipTxt: { fontSize: 12.5, fontWeight: '700' },
  planoHint: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
  },

  crumbBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    minHeight: 52,
  },
  crumbBtnBody: { flex: 1, minWidth: 0, gap: 2 },
  crumbBackLabel: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  crumbTxt: { fontSize: 15, fontWeight: '700' },
  crumbBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, minWidth: 32, alignItems: 'center' },
  crumbBadgeTxt: { fontSize: 12, fontWeight: '800' },
  addExamenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  addExamenBtnTxt: { color: '#fff', fontSize: 14, fontWeight: '800' },

  list: { gap: 10 },

  // Categorías grid
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  catCard: {
    flexGrow: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  catStripe: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: 4,
  },
  catName: { fontSize: 14.5, fontWeight: '700' },
  catMeta: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  catMetaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#dcfce7',
  },
  catMetaTxt: { fontSize: 11, fontWeight: '700' },

  // Examen row
  exRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    flexWrap: 'wrap',
  },
  exNameRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    flexWrap: 'wrap',
  },
  exName: { fontSize: 14, fontWeight: '700', lineHeight: 19, flexShrink: 1 },
  exSinBadge: {
    backgroundColor: '#fef3c7',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  exSinBadgeTxt: { fontSize: 10.5, fontWeight: '800', color: '#b45309' },
  exCatLabel: { fontSize: 11.5, fontWeight: '600' },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  priceSep: { width: 1, height: 22 },
  priceTier: { gap: 1, minWidth: 70 },
  priceTierLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  priceTierValue: { fontSize: 14.5, fontWeight: '800', color: '#0f172a' },
  priceTierEmpty: { color: '#94a3b8' },

  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  editBtnTxt: { fontSize: 11.5, fontWeight: '800' },
  exActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  deleteBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },

  perfilBlock: { gap: 10 },
  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1.5,
    marginTop: 4,
    marginBottom: 8,
  },
  loadMoreTxt: { fontSize: 14, fontWeight: '800' },
  loadMoreDone: {
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
    marginBottom: 12,
  },

  // Section head (perfiles)
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
    marginTop: 6,
  },
  sectionHeadTxt: { fontSize: 12.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  sectionHeadBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  sectionHeadBadgeTxt: { fontSize: 11, fontWeight: '800' },

  // Perfil card
  perfilCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  perfilHeadBtn: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  perfilIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  perfilName: { fontSize: 15, fontWeight: '800', lineHeight: 20 },
  perfilFecha: { fontSize: 12, marginTop: 4, lineHeight: 16 },
  perfilAlcance: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  perfilMeta: { flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  perfilTapHint: { fontSize: 12, fontStyle: 'italic', marginTop: -4 },
  perfilAsigBlock: { gap: 10, paddingTop: 2 },
  perfilAsigSection: { gap: 6 },
  perfilAsigTitle: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  perfilAsigChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  asigChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: '100%',
  },
  asigChipTxt: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  perfilExamenesBlock: {
    gap: 10,
    paddingTop: 4,
    paddingBottom: 4,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  perfilExamenesTitle: { fontSize: 13, fontWeight: '800' },
  perfilExamenesLoading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  perfilExamenesEmpty: { fontSize: 13, lineHeight: 18 },
  perfilPrecioBox: { borderRadius: 12, borderWidth: 1, padding: 12, gap: 8 },
  perfilPrecioTitle: { fontSize: 12, fontWeight: '800' },
  perfilPrecioTramos: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  perfilPrecioTramo: { gap: 2 },
  perfilPrecioTramoLbl: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  perfilPrecioTramoVal: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  perfilPrecioSep: { width: 1, height: 28 },
  perfilPrecioIncompleto: { fontSize: 12, lineHeight: 17, fontWeight: '600' },
  perfilTipoBlock: { gap: 6 },
  perfilTipoHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  perfilTipoHead: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.35 },
  perfilTipoSuma: { fontSize: 12, fontWeight: '800' },
  examenesChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  examenChip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: '100%',
    gap: 4,
  },
  examenChipText: { fontSize: 12.5, fontWeight: '600', lineHeight: 17, color: '#0f172a' },
  examenChipPrecio: { fontSize: 11, fontWeight: '600' },
  examenChipSinPrecio: { fontSize: 11, fontWeight: '700', color: '#b45309' },
  perfilTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  perfilTagTxt: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  // Misc
  loader: { paddingVertical: 60, alignItems: 'center' },
  empty: { paddingVertical: 60, alignItems: 'center', gap: 12 },
  emptyTxt: { fontSize: 14, fontWeight: '700' },
});
