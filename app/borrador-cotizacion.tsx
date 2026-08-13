/**
 * Detalle de una PROPUESTA DE COTIZACIÓN (archivo del cliente parseado).
 *
 * Acciones:
 *   - Vincular exámenes no matcheados buscando en BD (por letra).
 *   - Crear en BD perfiles faltantes que ya tengan exámenes válidos.
 *   - Vincular perfil a uno existente en BD.
 *   - Adjuntar a pedido / re-analizar / descargar / eliminar.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import {
  PropuestaCatalogoBuscarModal,
  type CatalogoExamenHit,
  type CatalogoPerfilHit,
} from '@/components/cotizaciones/PropuestaCatalogoBuscarModal';
import { EmpresaPickerModal } from '@/components/cotizaciones/EmpresaPickerModal';
import { PerfilCondicionalesModal } from '@/components/cotizaciones/PerfilCondicionalesModal';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useBorradoresCotizacion } from '@/hooks/useBorradoresCotizacion';
import { usePedidos } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { useEmoPerfiles, type EmoTipo } from '@/hooks/useEmoPerfiles';
import { usePrecios } from '@/hooks/usePrecios';
import { useSedes } from '@/hooks/useSedes';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { ESTADO_PEDIDO_LABEL } from '@/utils/estadoPedido';
import { appAlert } from '@/utils/appAlert';
import {
  recomputarResumenBorrador,
  sincronizarPreciosPerfilDesdeExamenes,
  sumaPreciosExamenesPerfil,
  type BorradorParseo,
  type BorradorItem,
  type BorradorItemPerfil,
  type BorradorItemExamenSuelto,
  type BorradorItemExamen,
} from '@/lib/borradorCotizacionParseo';
import { agregarBorradorAlWorkbookGf } from '@/lib/exportarBorradorGf';
import { getTuSaludLogoBase64ForExcel } from '@/lib/assetLogo';
import {
  labelsCondiciones,
  normalizarCondicionesItem,
  resumenCondiciones,
  type CondicionesItemPerfil,
} from '@/lib/condicionesPerfil';

type PedidoDisponible = {
  id: number;
  numero_pedido: string;
  estado: string;
  empresa_nombre?: string;
};

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

function formatBytes(n: number): string {
  if (!n || n <= 0) return '0 B';
  const kb = n / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(kb / 1024 >= 100 ? 0 : 1)} MB`;
}

function normNombrePrecio(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Claves de nombre con las que se considera “el mismo examen” en la propuesta. */
function clavesNombreExamen(ex: {
  nombre_archivo?: string | null;
  nombre_bd?: string | null;
}): Set<string> {
  const out = new Set<string>();
  const a = normNombrePrecio(ex.nombre_archivo || '');
  const b = normNombrePrecio(ex.nombre_bd || '');
  if (a) out.add(a);
  if (b) out.add(b);
  return out;
}

function examenComparteNombre(
  ex: { nombre_archivo?: string | null; nombre_bd?: string | null },
  claves: Set<string>
): boolean {
  if (claves.size === 0) return false;
  for (const k of clavesNombreExamen(ex)) {
    if (claves.has(k)) return true;
  }
  return false;
}

/**
 * Aplica el mismo precio a todos los exámenes (en perfiles o sueltos) que
 * compartan nombre o examen_id. Recalcula el total de cada perfil afectado.
 */
function aplicarPrecioAExamenesIguales(
  items: BorradorItem[],
  origen: {
    nombre_archivo?: string | null;
    nombre_bd?: string | null;
    examen_id?: number | null;
  },
  precio: number
): BorradorItem[] {
  const claves = clavesNombreExamen(origen);
  const examenId =
    origen.examen_id != null && Number.isFinite(Number(origen.examen_id))
      ? Number(origen.examen_id)
      : null;

  return items.map((it) => {
    if (esPerfil(it)) {
      let cambio = false;
      const examenes = it.examenes.map((ex) => {
        const porId = examenId != null && Number(ex.examen_id) === examenId;
        const porNombre = examenComparteNombre(ex, claves);
        if (!porId && !porNombre) return ex;
        if (Number(ex.precio_archivo) === precio) return ex;
        cambio = true;
        return { ...ex, precio_archivo: precio };
      });
      if (!cambio) return it;
      return {
        ...it,
        examenes,
        precio_archivo: sumaPreciosExamenesPerfil(examenes),
      };
    }
    if (esExamenSuelto(it)) {
      const porId = examenId != null && Number(it.examen_id) === examenId;
      const porNombre = examenComparteNombre(it, claves);
      if (!porId && !porNombre) return it;
      if (Number(it.precio_archivo) === precio) return it;
      return { ...it, precio_archivo: precio };
    }
    return it;
  });
}

/** Limpia drafts de precio de filas que quedaron sincronizadas por nombre. */
function limpiarDraftsPrecioSincronizados(
  draft: Record<string, string>,
  items: BorradorItem[],
  origen: {
    nombre_archivo?: string | null;
    nombre_bd?: string | null;
    examen_id?: number | null;
  }
): Record<string, string> {
  const claves = clavesNombreExamen(origen);
  const examenId =
    origen.examen_id != null && Number.isFinite(Number(origen.examen_id))
      ? Number(origen.examen_id)
      : null;
  const next = { ...draft };
  let changed = false;
  items.forEach((it, i) => {
    if (esPerfil(it)) {
      it.examenes.forEach((ex, k) => {
        const porId = examenId != null && Number(ex.examen_id) === examenId;
        const porNombre = examenComparteNombre(ex, claves);
        if (!porId && !porNombre) return;
        const key = `p:${i}:e:${k}`;
        if (next[key] !== undefined) {
          delete next[key];
          changed = true;
        }
      });
    } else if (esExamenSuelto(it)) {
      const porId = examenId != null && Number(it.examen_id) === examenId;
      const porNombre = examenComparteNombre(it, claves);
      if (!porId && !porNombre) return;
      const key = `x:${i}`;
      if (next[key] !== undefined) {
        delete next[key];
        changed = true;
      }
    }
  });
  return changed ? next : draft;
}

/** Parsea el texto del input de precio (acepta coma o punto decimal). */
function parsePrecioInput(raw: string): number {
  const cleaned = String(raw || '')
    .trim()
    .replace(/,/g, '.');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function esPerfil(item: BorradorItem): item is BorradorItemPerfil {
  return item.tipo_item === 'PERFIL';
}

function esExamenSuelto(item: BorradorItem): item is BorradorItemExamenSuelto {
  return item.tipo_item === 'EXAMEN';
}

/** Clave estable para deduplicar exámenes al migrar sueltos → perfil. */
function claveExamenBorrador(ex: {
  examen_id?: number | null;
  nombre_archivo?: string | null;
}): string {
  if (ex.examen_id != null && Number(ex.examen_id) > 0) return `id:${Number(ex.examen_id)}`;
  return `n:${String(ex.nombre_archivo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()}`;
}

/**
 * Convierte ítems EXAMEN sueltos (propuestas viejas) en un perfil.
 * - 1 perfil ya existe → se agregan ahí.
 * - Si no, se crea «Perfil» (o se fusiona si ya hay uno con ese nombre).
 * Devuelve null si no había nada que migrar.
 */
function migrarExamenesSueltosAPerfil(items: BorradorItem[]): BorradorItem[] | null {
  const sueltos = items.filter(esExamenSuelto);
  if (sueltos.length === 0) return null;

  const examenesNuevos: BorradorItemExamen[] = sueltos.map((s) => ({
    nombre_archivo: s.nombre_archivo,
    precio_archivo: Number(s.precio_archivo) || 0,
    matched: Boolean(s.matched && s.examen_id),
    examen_id: s.examen_id != null ? Number(s.examen_id) : null,
    nombre_bd: s.nombre_bd ?? null,
  }));

  const sinSueltos = items.filter((it) => !esExamenSuelto(it));
  const perfiles = sinSueltos
    .map((it, idx) => ({ it, idx }))
    .filter((x): x is { it: BorradorItemPerfil; idx: number } => esPerfil(x.it));

  const mergeEn = (idx: number): BorradorItem[] => {
    const p = sinSueltos[idx];
    if (!esPerfil(p)) return sinSueltos;
    const vistos = new Set(p.examenes.map((e) => claveExamenBorrador(e)));
    const extra = examenesNuevos.filter((e) => !vistos.has(claveExamenBorrador(e)));
    const examenes = [...p.examenes, ...extra];
    const next = [...sinSueltos];
    next[idx] = {
      ...p,
      examenes,
      precio_archivo: sumaPreciosExamenesPerfil(examenes),
    };
    return next;
  };

  if (perfiles.length === 1) {
    return mergeEn(perfiles[0].idx);
  }

  const idxPerfil = perfiles.find(
    (p) => String(p.it.nombre_archivo || '').trim().toLowerCase() === 'perfil'
  )?.idx;
  if (idxPerfil != null) {
    return mergeEn(idxPerfil);
  }

  const tipoHeredado = perfiles.find((p) => p.it.tipo_emo)?.it.tipo_emo ?? null;
  const nuevo: BorradorItemPerfil = {
    tipo_item: 'PERFIL',
    nombre_archivo: 'Perfil',
    tipo_emo: tipoHeredado,
    cantidad: 1,
    precio_archivo: sumaPreciosExamenesPerfil(examenesNuevos),
    matched: false,
    perfil_id: null,
    nombre_bd: null,
    examenes: examenesNuevos,
  };
  return [...sinSueltos, nuevo];
}

type ExamenTarget =
  | { kind: 'suelto'; itemIndex: number }
  | { kind: 'en_perfil'; itemIndex: number; examenIndex: number };

type PerfilTarget = { itemIndex: number };
type EliminarTarget = {
  kind: 'item' | 'examen_en_perfil';
  idx: number;
  nombre: string;
  tipo: 'perfil' | 'examen';
  /** El ítem está vinculado a BD: se puede elegir borrar también allá. */
  puedeBorrarBd: boolean;
  /** Preferencia del usuario: true = BD + propuesta; false = solo propuesta. */
  tambienBd: boolean;
  perfilIdBd?: number | null;
  tipoEmoBd?: EmoTipo | null;
  /** Solo para kind === 'examen_en_perfil'. */
  examenIndex?: number;
};
type CrearPerfilConfirm = {
  idx: number;
  tipo: EmoTipo;
  nombre: string;
  examenIds: number[];
  totalExamenes: number;
  /** Modo elegido en el modal — se guarda como opción radio antes de confirmar. */
  modo: 'PUBLICO' | 'PRIVADO';
  /**
   * Empresa a la que se asigna el perfil si `modo === 'PRIVADO'`. Cuando la
   * propuesta ya tiene empresa vinculada, se pre-llena y se bloquea el
   * selector. Si no, el usuario debe elegir una (y esa empresa quedará
   * también asignada a la propuesta al confirmar).
   */
  empresaId: number | null;
  empresaNombre: string | null;
  /**
   * Aviso suave: ya existe un perfil con el mismo nombre pero en OTRO tipo EMO
   * (p. ej. PREOC vs ANUAL). No bloquea la creación.
   */
  avisoNombreOtroEmo?: string | null;
};

/** Normaliza nombre de perfil para comparar duplicados (sin tildes / case). */
function normNombrePerfil(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function claveExamenesSet(ids: number[]): string {
  return [...new Set(ids.map((n) => Number(n)).filter((n) => n > 0))]
    .sort((a, b) => a - b)
    .join(',');
}

type PerfilCatalogoLite = {
  id: number;
  nombre: string;
  visibilidad?: 'GLOBAL' | 'PRIVADO';
  empresas?: Array<{ empresa_id: number }>;
  examenes_por_tipo?: Partial<
    Record<EmoTipo, Array<{ examen_id: number; nombre_examen: string }>>
  >;
};

type AnalisisDuplicadoPerfil = {
  /** Mismo nombre + mismo tipo EMO (bloqueante / ofrecer vincular). */
  mismoNombreYTipo: PerfilCatalogoLite | null;
  /** Mismos exámenes + mismo tipo EMO (bloqueante / ofrecer vincular). */
  mismosExamenesYTipo: PerfilCatalogoLite | null;
  /** Mismo nombre en otro tipo EMO (aviso suave). */
  mismoNombreOtroEmo: { perfil: PerfilCatalogoLite; tipos: EmoTipo[] } | null;
};

function analizarDuplicadosPerfil(opts: {
  nombre: string;
  tipo: EmoTipo;
  examenIds: number[];
  modo: 'PUBLICO' | 'PRIVADO';
  empresaId: number | null;
  catalogo: PerfilCatalogoLite[];
}): AnalisisDuplicadoPerfil {
  const nombreNorm = normNombrePerfil(opts.nombre);
  const setKey = claveExamenesSet(opts.examenIds);
  const enAlcance = (p: PerfilCatalogoLite): boolean => {
    const vis = String(p.visibilidad || 'GLOBAL').toUpperCase();
    if (vis === 'GLOBAL') return true;
    if (opts.modo === 'PRIVADO' && opts.empresaId != null) {
      return (p.empresas ?? []).some((e) => Number(e.empresa_id) === Number(opts.empresaId));
    }
    // Al crear público también miramos privados con el mismo nombre/exámenes
    // para avisar (el usuario puede no querer repetir).
    return true;
  };

  let mismoNombreYTipo: PerfilCatalogoLite | null = null;
  let mismosExamenesYTipo: PerfilCatalogoLite | null = null;
  let mismoNombreOtroEmo: AnalisisDuplicadoPerfil['mismoNombreOtroEmo'] = null;

  for (const p of opts.catalogo) {
    if (!enAlcance(p)) continue;
    const nombreIgual = normNombrePerfil(p.nombre) === nombreNorm;
    const examenesTipo = p.examenes_por_tipo?.[opts.tipo] ?? [];
    const examenesKey = claveExamenesSet(examenesTipo.map((e) => Number(e.examen_id)));
    const mismosExams = setKey.length > 0 && examenesKey === setKey && examenesTipo.length > 0;

    if (nombreIgual && examenesTipo.length > 0) {
      if (!mismoNombreYTipo) mismoNombreYTipo = p;
    } else if (nombreIgual && !examenesTipo.length) {
      // Perfil con ese nombre pero sin exámenes en este tipo → cuenta como
      // mismo nombre/tipo vacío: todavía es candidato a vincular y completar.
      if (!mismoNombreYTipo) mismoNombreYTipo = p;
    }

    if (mismosExams && !mismosExamenesYTipo) {
      mismosExamenesYTipo = p;
    }

    if (nombreIgual) {
      const otrosTipos = (['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as EmoTipo[]).filter(
        (t) => t !== opts.tipo && (p.examenes_por_tipo?.[t]?.length ?? 0) > 0
      );
      if (otrosTipos.length > 0 && !mismoNombreOtroEmo) {
        mismoNombreOtroEmo = { perfil: p, tipos: otrosTipos };
      }
    }
  }

  // Si el "mismo nombre y tipo" solo existía porque el perfil tiene el nombre
  // pero los exámenes están en otro tipo, y no hay exámenes en este tipo,
  // no lo tratamos como conflicto duro de tipo (sí como aviso de otro EMO).
  if (
    mismoNombreYTipo &&
    (mismoNombreYTipo.examenes_por_tipo?.[opts.tipo]?.length ?? 0) === 0 &&
    mismoNombreOtroEmo?.perfil.id === mismoNombreYTipo.id
  ) {
    // Hay perfil con ese nombre solo en otros EMO → no bloquear por nombre+tipo.
    mismoNombreYTipo = null;
  }

  return { mismoNombreYTipo, mismosExamenesYTipo, mismoNombreOtroEmo };
}

export default function BorradorCotizacionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const brdId = String(params.id ?? '').trim();

  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const success = '#15803d';
  const warn = '#b45309';
  const danger = '#dc2626';

  const {
    obtenerDetalle,
    actualizarParseo,
    adjuntarAPedido,
    urlDescarga,
    asignarEmpresa,
  } = useBorradoresCotizacion();
  const { crearPerfil, guardarExamenesPorTipoReal, listarPerfilesFiltrados, eliminarPerfil } =
    useEmoPerfiles();
  const { crearExamenCatalogo, listarCategorias } = usePrecios();
  const { listarSedes } = useSedes();
  const { listarPedidos } = usePedidos();
  const { cotizaciones, listarCotizaciones } = useCotizaciones();

  const [detalle, setDetalle] = useState<BorradorParseo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [guardandoPropuesta, setGuardandoPropuesta] = useState(false);
  const [propuestaGuardadaFlash, setPropuestaGuardadaFlash] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pedidos, setPedidos] = useState<PedidoDisponible[]>([]);
  const [pedidosLoading, setPedidosLoading] = useState(false);
  const [modalPedido, setModalPedido] = useState(false);
  const [filtroPedidoModal, setFiltroPedidoModal] = useState('');
  const [pedidoAdjuntandoId, setPedidoAdjuntandoId] = useState<number | null>(null);
  /** Pedido elegido: confirmación dentro del modal (sin Alert del navegador). */
  const [pedidoPendienteConfirm, setPedidoPendienteConfirm] = useState<PedidoDisponible | null>(
    null
  );
  /** Índices de perfiles desplegados. */
  const [expandedPerfiles, setExpandedPerfiles] = useState<Record<number, boolean>>({});
  /** Borradores locales de precio mientras se edita (clave → texto). */
  const [precioDraft, setPrecioDraft] = useState<Record<string, string>>({});
  const syncedBdRef = useRef<string | null>(null);
  /** Evita re-migrar sueltos en bucle tras persistir. */
  const migratedSueltosRef = useRef<string | null>(null);

  const [examenModal, setExamenModal] = useState<ExamenTarget | null>(null);
  const [perfilModal, setPerfilModal] = useState<PerfilTarget | null>(null);
  /** Perfil que se está renombrando (índice + valor en el input). */
  const [renombrarModal, setRenombrarModal] = useState<{ idx: number; nombre: string } | null>(null);
  /** Chooser: crear perfil nuevo vs insertar desde catálogo BD. */
  const [agregarChooserOpen, setAgregarChooserOpen] = useState(false);
  /** Modal para agregar un perfil nuevo (nombre + tipo EMO). */
  const [agregarModal, setAgregarModal] = useState<{ nombre: string; tipo: EmoTipo | null } | null>(null);
  /** Modal: copiar exámenes a otra variante de tipo EMO (+ visibilidad al guardar en BD). */
  const [duplicarVarianteModal, setDuplicarVarianteModal] = useState<{
    idx: number;
    tipo: EmoTipo | null;
    modo: 'PUBLICO' | 'PRIVADO';
    empresaId: number | null;
    empresaNombre: string | null;
  } | null>(null);
  /** Buscador de catálogo para insertar un perfil ya existente. */
  const [agregarDesdeCatalogoOpen, setAgregarDesdeCatalogoOpen] = useState(false);
  /** Chooser: agregar examen desde catálogo vs crear desde cero. */
  /** Índice del perfil al que se editan condicionales (aisladas a ese ítem). */
  const [condicionesModalIdx, setCondicionesModalIdx] = useState<number | null>(null);
  const [agregarExamenChooserIdx, setAgregarExamenChooserIdx] = useState<number | null>(null);
  /** Índice del perfil al que se agregará un examen desde el catálogo. */
  const [agregarExamenAPerfilIdx, setAgregarExamenAPerfilIdx] = useState<number | null>(null);
  /** Crear examen nuevo en BD y añadirlo a un perfil de la propuesta. */
  const [crearExamenEnPerfil, setCrearExamenEnPerfil] = useState<{
    perfilIdx: number;
    nombre: string;
    categoria: string;
    precio: string;
  } | null>(null);
  const [categoriaDropdownOpen, setCategoriaDropdownOpen] = useState(false);
  const [categoriasCatalogo, setCategoriasCatalogo] = useState<string[]>([]);
  const [cargandoCategorias, setCargandoCategorias] = useState(false);
  /** Confirmación visual para eliminar (evita usar Alert/confirm del navegador). */
  const [eliminarModal, setEliminarModal] = useState<EliminarTarget | null>(null);
  const [eliminandoConfirm, setEliminandoConfirm] = useState(false);
  const [crearPerfilModal, setCrearPerfilModal] = useState<CrearPerfilConfirm | null>(null);
  /** Modal para asignar / cambiar la empresa vinculada a la propuesta. */
  const [empresaModalOpen, setEmpresaModalOpen] = useState(false);
  /**
   * Cuando el usuario está en el modal "Crear perfil" con visibilidad PRIVADO
   * y aún no hay empresa asignada, reutilizamos el `EmpresaPickerModal` para
   * elegirla. En ese flujo, la empresa se guarda solo en `crearPerfilModal`
   * (no en la propuesta) hasta que se confirme la creación del perfil.
   */
  const [empresaPickerTarget, setEmpresaPickerTarget] = useState<
    'propuesta' | 'crear-perfil' | 'duplicar-variante'
  >('propuesta');

  const cargar = useCallback(async () => {
    if (!brdId) return;
    setLoading(true);
    setError(null);
    syncedBdRef.current = null;
    migratedSueltosRef.current = null;
    try {
      const d = await obtenerDetalle(brdId);
      setDetalle(d);
      // Al abrir la propuesta, todos los perfiles empiezan colapsados.
      setExpandedPerfiles({});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar la propuesta');
    } finally {
      setLoading(false);
    }
  }, [brdId, obtenerDetalle]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    listarCotizaciones().catch(() => {});
  }, [listarCotizaciones]);

  /**
   * Al sincronizar/vincular un perfil, trae la lista de exámenes de la BD pero
   * conserva los precios ya leídos del archivo (o editados) cuando hay match
   * por examen_id o por nombre. Nunca usa precios hardcodeados ni del catálogo.
   */
  const mapExamenesDesdeBd = useCallback(
    (
      examenesBd: Array<{ examen_id: number; nombre_examen: string; precio?: number | null }>,
      previos: BorradorItemExamen[] = []
    ): BorradorItemExamen[] => {
      const byId = new Map<number, BorradorItemExamen>();
      const byName = new Map<string, BorradorItemExamen>();
      for (const p of previos) {
        if (p.examen_id != null) byId.set(Number(p.examen_id), p);
        const kArchivo = normNombrePrecio(p.nombre_archivo);
        const kBd = normNombrePrecio(p.nombre_bd || '');
        if (kArchivo) byName.set(kArchivo, p);
        if (kBd) byName.set(kBd, p);
      }
      return examenesBd.map((e) => {
        const nombreBd = String(e.nombre_examen || '').trim();
        const prev =
          byId.get(Number(e.examen_id)) || byName.get(normNombrePrecio(nombreBd)) || null;
        return {
          nombre_archivo: prev?.nombre_archivo || nombreBd,
          precio_archivo: prev?.precio_archivo ?? 0,
          matched: true,
          examen_id: Number(e.examen_id),
          nombre_bd: nombreBd,
        };
      });
    },
    []
  );

  const persistItems = useCallback(
    async (items: BorradorItem[]) => {
      if (!detalle) return null;
      const itemsSync = sincronizarPreciosPerfilDesdeExamenes(items);
      const snapshotAnterior = detalle;
      const optimistic: BorradorParseo = {
        ...detalle,
        items: itemsSync,
        resumen: recomputarResumenBorrador(itemsSync),
      };
      // Actualizar la UI al instante para no “saltar” al precio anterior
      // mientras llega la respuesta de la API.
      setDetalle(optimistic);
      try {
        const actualizado = await actualizarParseo(brdId, optimistic);
        setDetalle(actualizado);
        return actualizado;
      } catch (err) {
        setDetalle(snapshotAnterior);
        throw err;
      }
    },
    [actualizarParseo, brdId, detalle]
  );

  /** Guarda explícitamente toda la propuesta (ítems + condicionales + precios). */
  const handleGuardarPropuesta = useCallback(async () => {
    if (!detalle || guardandoPropuesta) return;
    setGuardandoPropuesta(true);
    setPropuestaGuardadaFlash(false);
    try {
      await persistItems(detalle.items);
      setPropuestaGuardadaFlash(true);
    } catch (e) {
      Alert.alert(
        'Error al guardar',
        e instanceof Error ? e.message : 'No se pudo guardar la propuesta'
      );
    } finally {
      setGuardandoPropuesta(false);
    }
  }, [detalle, guardandoPropuesta, persistItems]);

  useEffect(() => {
    if (!propuestaGuardadaFlash) return;
    const t = setTimeout(() => setPropuestaGuardadaFlash(false), 2500);
    return () => clearTimeout(t);
  }, [propuestaGuardadaFlash]);

  /** Normaliza propuestas con EXAMEN sueltos → un perfil (sin UI legacy). */
  useEffect(() => {
    if (!detalle || loading || !brdId) return;
    if (migratedSueltosRef.current === brdId) return;
    if (!detalle.items.some(esExamenSuelto)) {
      migratedSueltosRef.current = brdId;
      return;
    }
    const next = migrarExamenesSueltosAPerfil(detalle.items);
    migratedSueltosRef.current = brdId;
    if (!next) return;
    const destIdx = (() => {
      const perfiles = next
        .map((it, idx) => ({ it, idx }))
        .filter((x): x is { it: BorradorItemPerfil; idx: number } => esPerfil(x.it));
      if (perfiles.length === 1) return perfiles[0].idx;
      const named = perfiles.find(
        (p) => String(p.it.nombre_archivo || '').trim().toLowerCase() === 'perfil'
      );
      if (named) return named.idx;
      return perfiles[perfiles.length - 1]?.idx ?? -1;
    })();
    void persistItems(next)
      .then(() => {
        if (destIdx >= 0) {
          setExpandedPerfiles((prev) => ({ ...prev, [destIdx]: true }));
        }
      })
      .catch((e) => {
        migratedSueltosRef.current = null;
        Alert.alert(
          'Error',
          e instanceof Error ? e.message : 'No se pudieron agrupar los exámenes en un perfil.'
        );
      });
  }, [brdId, detalle, loading, persistItems]);

  /** Guarda condicionales SOLO en el ítem `idx` (nunca por perfil_id global). */
  const handleGuardarCondicionesPerfil = useCallback(
    async (idx: number, condiciones: CondicionesItemPerfil) => {
      if (!detalle) return;
      const it = detalle.items[idx];
      if (!it || !esPerfil(it)) return;
      const next = normalizarCondicionesItem(condiciones);
      const nombreNorm = normNombrePerfil(it.nombre_archivo || it.nombre_bd || '');
      const mismoNombre = detalle.items.find((row, i) => {
        if (i === idx || !esPerfil(row)) return false;
        return normNombrePerfil(row.nombre_archivo || row.nombre_bd || '') === nombreNorm;
      });
      const aplicar = async () => {
        const items = detalle.items.map((row, i) => {
          if (i !== idx || !esPerfil(row)) return row;
          return {
            ...row,
            condiciones:
              next.codigos.length > 0 || next.nota ? next : { codigos: [], nota: null },
          };
        });
        try {
          await persistItems(items);
        } catch (e) {
          Alert.alert(
            'Error',
            e instanceof Error ? e.message : 'No se pudieron guardar las condicionales'
          );
        }
      };
      if (mismoNombre && esPerfil(mismoNombre)) {
        const otrasCond = resumenCondiciones(mismoNombre.condiciones);
        Alert.alert(
          'Ya hay un perfil con ese nombre',
          `«${it.nombre_archivo}» ya aparece en esta propuesta` +
            (otrasCond && otrasCond !== 'Sin condicional'
              ? ` (${otrasCond})`
              : ' sin condicional') +
            '. Puedes guardar esta línea como otra variante (mismas exámenes, distintas condicionales), o cancelar.',
          [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Guardar igual', onPress: () => void aplicar() },
          ]
        );
        return;
      }
      await aplicar();
    },
    [detalle, persistItems]
  );

  /** Si el perfil está vinculado pero aún sin exámenes, completa desde el catálogo. */
  useEffect(() => {
    if (!detalle || loading) return;
    const syncKey = `${brdId}:${detalle.updated_at || detalle.subido_at || 'init'}`;
    if (syncedBdRef.current === syncKey) return;

    let cancelled = false;
    (async () => {
      const pendientes: Array<{ idx: number; perfilId: number; tipo: EmoTipo }> = [];
      detalle.items.forEach((it, idx) => {
        if (!esPerfil(it) || !it.matched || !it.perfil_id || !it.tipo_emo) return;
        // No pisar ediciones locales: solo rellenar perfiles vacíos.
        if (it.examenes.length > 0) return;
        pendientes.push({ idx, perfilId: it.perfil_id, tipo: it.tipo_emo });
      });
      if (pendientes.length === 0) {
        syncedBdRef.current = syncKey;
        return;
      }

      try {
        const token = await storage.getToken();
        if (!token) throw new Error('Sesión inválida');
        const fetched = await Promise.all(
          pendientes.map(async (p) => {
            const res = await api.request<{
              examenes: Array<{ examen_id: number; nombre_examen: string; precio?: number | null }>;
            }>(`/api/emo-perfiles/${p.perfilId}/examenes`, {
              token,
              query: { tipo_emo: p.tipo },
            });
            return { ...p, examenes: res.examenes ?? [] };
          })
        );
        if (cancelled) return;

        let changed = false;
        const items = detalle.items.map((it, idx) => {
          if (!esPerfil(it) || it.examenes.length > 0) return it;
          const hit = fetched.find((f) => f.idx === idx);
          if (!hit || hit.examenes.length === 0) return it;
          changed = true;
          return { ...it, examenes: mapExamenesDesdeBd(hit.examenes, []) };
        });

        syncedBdRef.current = syncKey;
        if (changed && !cancelled) await persistItems(items);
      } catch {
        syncedBdRef.current = syncKey;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [brdId, detalle, loading, mapExamenesDesdeBd, persistItems]);

  const cargarPedidos = useCallback(async () => {
    setPedidosLoading(true);
    try {
      const r = await listarPedidos({ limit: 200 });
      const list = (r.pedidos ?? []).map((p: any) => ({
        id: p.id,
        numero_pedido: p.numero_pedido,
        estado: p.estado,
        empresa_nombre: p.empresa_nombre,
      })) as PedidoDisponible[];
      setPedidos(list);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudieron cargar los pedidos');
    } finally {
      setPedidosLoading(false);
    }
  }, [listarPedidos]);

  const pedidosDisponibles = useMemo(() => {
    // Estados en los que aún tiene sentido crear/adjuntar una cotización.
    // ESPERA_COTIZACION es el estado real más común (antes faltaba y la lista
    // quedaba vacía).
    const estadosOk = new Set([
      'PENDIENTE',
      'ESPERA_COTIZACION',
      'LISTO_PARA_COTIZACION',
      'FALTA_APROBAR_COTIZACION',
      'COTIZACION_RECHAZADA',
    ]);
    const q = filtroPedidoModal.trim().toLowerCase();
    return pedidos
      .filter((p) => {
        if (!estadosOk.has(String(p.estado || '').toUpperCase())) return false;
        // Ya tiene cotización del vendedor (no rechazada) → no listar para adjuntar base.
        const tieneCotizacionVendedor = cotizaciones.some((c) => {
          if (Number(c.pedido_id) !== Number(p.id)) return false;
          if (c.estado === 'RECHAZADA') return false;
          const tipo = String(c.creador_tipo || 'VENDEDOR').toUpperCase();
          return tipo !== 'CLIENTE';
        });
        if (tieneCotizacionVendedor) return false;
        if (!q) return true;
        const num = String(p.numero_pedido || '').toLowerCase();
        const emp = String(p.empresa_nombre || '').toLowerCase();
        return num.includes(q) || emp.includes(q);
      })
      .slice(0, 80);
  }, [pedidos, cotizaciones, filtroPedidoModal]);

  const abrirModalPedido = () => {
    setFiltroPedidoModal('');
    setPedidoAdjuntandoId(null);
    setPedidoPendienteConfirm(null);
    setModalPedido(true);
    void cargarPedidos();
  };

  const cerrarModalPedido = () => {
    if (attaching) return;
    setModalPedido(false);
    setPedidoAdjuntandoId(null);
    setPedidoPendienteConfirm(null);
  };

  const buscarExamenes = useCallback(async (q: string) => {
    const token = await storage.getToken();
    if (!token) throw new Error('Sesión inválida');
    const res = await api.buscarExamenesBorradorCatalogo(q, token);
    return res.examenes ?? [];
  }, []);

  const buscarPerfiles = useCallback(async (q: string, tipoEmo?: string | null) => {
    const token = await storage.getToken();
    if (!token) throw new Error('Sesión inválida');
    const res = await api.buscarPerfilesBorradorCatalogo(q, token, {
      tipo_emo: tipoEmo || null,
      empresa_id: detalle?.empresa_id ?? null,
    });
    return res.perfiles ?? [];
  }, [detalle?.empresa_id]);

  /** Perfil + tipo EMO ya presente en esta propuesta (para etiqueta en catálogo). */
  const perfilYaEnPropuesta = useCallback(
    (hit: CatalogoPerfilHit, tipoEmo: string | null) => {
      const tipoFiltro = tipoEmo ? String(tipoEmo).toUpperCase() : null;
      const nombreNorm = normNombrePerfil(hit.nombre);
      for (const it of detalle?.items ?? []) {
        if (!esPerfil(it) || !it.tipo_emo) continue;
        const t = String(it.tipo_emo).toUpperCase();
        if (tipoFiltro && t !== tipoFiltro) continue;
        const idMatch = it.perfil_id != null && Number(it.perfil_id) === Number(hit.perfil_id);
        const nameMatch = normNombrePerfil(it.nombre_archivo) === nombreNorm;
        if (idMatch || nameMatch) return true;
      }
      return false;
    },
    [detalle?.items]
  );

  const vincularExamen = useCallback(
    async (hit: CatalogoExamenHit) => {
      if (!detalle || !examenModal) return;
      const items = detalle.items.map((it, idx) => {
        if (examenModal.kind === 'suelto' && idx === examenModal.itemIndex && esExamenSuelto(it)) {
          return {
            ...it,
            matched: true,
            examen_id: hit.examen_id,
            nombre_bd: hit.nombre_examen,
          };
        }
        if (
          examenModal.kind === 'en_perfil' &&
          idx === examenModal.itemIndex &&
          esPerfil(it)
        ) {
          const examenes = it.examenes.map((ex, k) =>
            k === examenModal.examenIndex
              ? {
                  ...ex,
                  matched: true,
                  examen_id: hit.examen_id,
                  nombre_bd: hit.nombre_examen,
                }
              : ex
          );
          return { ...it, examenes };
        }
        return it;
      });
      await persistItems(items);
    },
    [detalle, examenModal, persistItems]
  );

  const vincularPerfilExistente = useCallback(
    async (hit: CatalogoPerfilHit) => {
      if (!detalle || !perfilModal) return;
      const idx = perfilModal.itemIndex;
      const it = detalle.items[idx];
      if (!esPerfil(it)) return;

      const tipo = resolverTipoEmo(it, idx);
      if (!tipo) {
        Alert.alert(
          'Tipo EMO requerido',
          'Elige PREOC, ANUAL, RETIRO o VISITA antes de vincular el perfil. Así cargamos los exámenes correctos de la base de datos.'
        );
        throw new Error('tipo_emo_requerido');
      }

      const token = await storage.getToken();
      if (!token) throw new Error('Sesión inválida');
      const res = await api.request<{
        examenes: Array<{ examen_id: number; nombre_examen: string; precio?: number | null }>;
      }>(`/api/emo-perfiles/${hit.perfil_id}/examenes`, {
        token,
        query: { tipo_emo: tipo },
      });
      const examenesBd = res.examenes ?? [];
      if (examenesBd.length === 0) {
        Alert.alert(
          'Sin exámenes',
          `El perfil «${hit.nombre}» no tiene exámenes asignados para ${tipo}. Asigna exámenes en Perfiles EMO o elige otro tipo.`
        );
        throw new Error('perfil_sin_examenes');
      }

      const examenes = mapExamenesDesdeBd(examenesBd, it.examenes);
      const items = detalle.items.map((row, i) => {
        if (i !== idx || !esPerfil(row)) return row;
        return {
          ...row,
          tipo_emo: tipo,
          matched: true,
          perfil_id: hit.perfil_id,
          nombre_bd: hit.nombre,
          examenes,
        };
      });
      await persistItems(items);
      setExpandedPerfiles((prev) => ({ ...prev, [idx]: true }));
    },
    [detalle, mapExamenesDesdeBd, perfilModal, persistItems]
  );

  const resolverTipoEmo = (it: BorradorItemPerfil, _idx: number): EmoTipo | null =>
    it.tipo_emo || null;

  const examenesValidos = (examenes: BorradorItemExamen[]) =>
    examenes.filter((e) => e.matched && e.examen_id != null);

  /** Cambia el nombre de un perfil en el borrador (nombre_archivo). */
  const handleRenombrarPerfil = useCallback(
    async (idx: number, nuevoNombre: string) => {
      if (!detalle) return;
      const limpio = nuevoNombre.trim();
      if (!limpio) {
        Alert.alert('Nombre requerido', 'El nombre del perfil no puede estar vacío.');
        return;
      }
      const it = detalle.items[idx];
      if (!it || !esPerfil(it)) return;
      if (it.nombre_archivo === limpio) return;
      const items = detalle.items.map((row, i) => {
        if (i !== idx || !esPerfil(row)) return row;
        return {
          ...row,
          nombre_archivo: limpio,
        };
      });
      await persistItems(items);
    },
    [detalle, persistItems]
  );

  const ejecutarEliminarItem = useCallback(
    async (idx: number, opts?: { tambienBd?: boolean }) => {
      if (!detalle) return;
      const it = detalle.items[idx];
      if (!it) return;
      const tambienBd = opts?.tambienBd === true;

      if (tambienBd && esPerfil(it) && it.matched && it.perfil_id) {
        const perfilId = Number(it.perfil_id);
        const tipo = (it.tipo_emo || null) as EmoTipo | null;
        const otrosConMismoId = detalle.items.some(
          (row, i) =>
            i !== idx && esPerfil(row) && row.matched && Number(row.perfil_id) === perfilId
        );
        if (otrosConMismoId && tipo) {
          await guardarExamenesPorTipoReal(perfilId, tipo, []);
        } else {
          try {
            await eliminarPerfil(perfilId);
          } catch (e) {
            if (tipo) {
              try {
                await guardarExamenesPorTipoReal(perfilId, tipo, []);
              } catch {
                throw e instanceof Error ? e : new Error('No se pudo eliminar el perfil de la BD');
              }
              Alert.alert(
                'Parcialmente eliminado',
                'El perfil está en uso en otros pedidos/cotizaciones, así que no se borró del todo. Se quitaron los exámenes de este tipo EMO en el catálogo.'
              );
            } else {
              throw e instanceof Error ? e : new Error('No se pudo eliminar el perfil de la BD');
            }
          }
        }
      }

      const items = detalle.items.filter((_, i) => i !== idx);
      setExpandedPerfiles((prev) => {
        const next: Record<number, boolean> = {};
        for (const [kStr, v] of Object.entries(prev)) {
          const k = Number(kStr);
          if (k === idx) continue;
          next[k < idx ? k : k - 1] = v;
        }
        return next;
      });
      await persistItems(items);
    },
    [detalle, eliminarPerfil, guardarExamenesPorTipoReal, persistItems]
  );

  /** Elimina un perfil (o examen suelto) del borrador. */
  const handleEliminarItem = useCallback(
    (idx: number) => {
      if (!detalle) return;
      const it = detalle.items[idx];
      if (!it) return;
      const esP = esPerfil(it);
      const puedeBorrarBd = Boolean(esP && it.matched && it.perfil_id);
      setEliminarModal({
        kind: 'item',
        idx,
        nombre: it.nombre_archivo,
        tipo: esP ? 'perfil' : 'examen',
        puedeBorrarBd,
        tambienBd: false,
        perfilIdBd: esP && it.matched ? it.perfil_id : null,
        tipoEmoBd: esP ? it.tipo_emo : null,
      });
    },
    [detalle]
  );

  /**
   * Elimina un examen individual dentro de un perfil de la propuesta.
   * Siempre pregunta: solo aquí, o también del perfil en la base de datos.
   */
  const handleEliminarExamenDePerfil = useCallback(
    (itemIndex: number, examenIndex: number) => {
      if (!detalle) return;
      const it = detalle.items[itemIndex];
      if (!it || !esPerfil(it)) return;
      const ex = it.examenes[examenIndex];
      if (!ex) return;
      const tipo = it.tipo_emo || resolverTipoEmo(it, itemIndex);
      // Solo se puede actualizar el catálogo si el perfil y el examen están vinculados.
      const puedeBorrarBd = Boolean(
        it.matched &&
          it.perfil_id &&
          tipo &&
          ex.matched &&
          ex.examen_id != null &&
          Number(ex.examen_id) > 0
      );
      setEliminarModal({
        kind: 'examen_en_perfil',
        idx: itemIndex,
        examenIndex,
        nombre: ex.nombre_archivo || ex.nombre_bd || 'Examen',
        tipo: 'examen',
        puedeBorrarBd,
        tambienBd: false,
        perfilIdBd: it.matched ? it.perfil_id : null,
        tipoEmoBd: tipo,
      });
    },
    [detalle]
  );

  const ejecutarEliminarExamenEnPerfil = useCallback(
    async (itemIndex: number, examenIndex: number, tambienBd: boolean) => {
      if (!detalle) return;
      const it = detalle.items[itemIndex];
      if (!it || !esPerfil(it)) return;
      const eliminado = it.examenes[examenIndex];
      const examenesRestantes = it.examenes.filter((_, k) => k !== examenIndex);
      const tipo = it.tipo_emo || resolverTipoEmo(it, itemIndex);

      if (tambienBd) {
        if (
          !it.matched ||
          !it.perfil_id ||
          !tipo ||
          !eliminado?.matched ||
          eliminado.examen_id == null
        ) {
          throw new Error(
            'Este examen no está vinculado al catálogo. Solo se puede quitar de la propuesta.'
          );
        }
        const ids = examenesRestantes
          .map((ex) => Number(ex.examen_id))
          .filter((n) => Number.isFinite(n) && n > 0);
        await guardarExamenesPorTipoReal(Number(it.perfil_id), tipo, ids);
      }

      const items = detalle.items.map((row, i) => {
        if (i !== itemIndex || !esPerfil(row)) return row;
        return { ...row, examenes: examenesRestantes };
      });
      await persistItems(items);
      setPrecioDraft((prev) => {
        const key = `p:${itemIndex}:e:${examenIndex}`;
        const tienePost = Object.keys(prev).some((k) => {
          const m = k.match(/^p:(\d+):e:(\d+)$/);
          return !!m && Number(m[1]) === itemIndex && Number(m[2]) > examenIndex;
        });
        if (!(key in prev) && !tienePost) return prev;
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (k === key) continue;
          const m = k.match(/^p:(\d+):e:(\d+)$/);
          if (m && Number(m[1]) === itemIndex && Number(m[2]) > examenIndex) {
            next[`p:${itemIndex}:e:${Number(m[2]) - 1}`] = v;
          } else {
            next[k] = v;
          }
        }
        return next;
      });
    },
    [detalle, guardarExamenesPorTipoReal, persistItems]
  );

  /** Agrega un perfil vacío nuevo al borrador (sin exámenes, sin match). */
  const handleAgregarPerfil = useCallback(
    async (nombre: string, tipo: EmoTipo | null): Promise<boolean> => {
      if (!detalle) return false;
      const limpio = nombre.trim();
      if (!limpio) {
        Alert.alert('Nombre requerido', 'Escribe un nombre para el nuevo perfil.');
        return false;
      }
      if (!tipo) {
        Alert.alert(
          'Tipo EMO requerido',
          'Elige PREOC, ANUAL, RETIRO o VISITA para poder guardar el perfil en la base de datos.'
        );
        return false;
      }
      const nuevo: BorradorItemPerfil = {
        tipo_item: 'PERFIL',
        nombre_archivo: limpio,
        tipo_emo: tipo,
        cantidad: 1,
        precio_archivo: 0,
        matched: false,
        perfil_id: null,
        nombre_bd: null,
        examenes: [],
      };
      const items = [...detalle.items, nuevo];
      await persistItems(items);
      const nuevoIdx = items.length - 1;
      setExpandedPerfiles((prev) => ({ ...prev, [nuevoIdx]: true }));
      return true;
    },
    [detalle, persistItems]
  );

  /** Inserta un perfil del catálogo BD como ítem nuevo (matched + exámenes). */
  const agregarPerfilDesdeCatalogo = useCallback(
    async (hit: CatalogoPerfilHit, tipo: EmoTipo) => {
      if (!detalle) return;
      const token = await storage.getToken();
      if (!token) throw new Error('Sesión inválida');
      const res = await api.request<{
        examenes: Array<{ examen_id: number; nombre_examen: string; precio?: number | null }>;
      }>(`/api/emo-perfiles/${hit.perfil_id}/examenes`, {
        token,
        query: { tipo_emo: tipo },
      });
      const examenesBd = res.examenes ?? [];
      if (examenesBd.length === 0) {
        Alert.alert(
          'Sin exámenes',
          `El perfil «${hit.nombre}» no tiene exámenes asignados para ${tipo}. Elige otro tipo o asígnalos en Perfiles EMO.`
        );
        throw new Error('perfil_sin_examenes');
      }
      const examenes = mapExamenesDesdeBd(examenesBd, []);
      const nuevo: BorradorItemPerfil = {
        tipo_item: 'PERFIL',
        nombre_archivo: hit.nombre,
        tipo_emo: tipo,
        cantidad: 1,
        precio_archivo: 0,
        matched: true,
        perfil_id: hit.perfil_id,
        nombre_bd: hit.nombre,
        examenes,
      };
      const items = [...detalle.items, nuevo];
      await persistItems(items);
      const nuevoIdx = items.length - 1;
      setExpandedPerfiles((prev) => ({ ...prev, [nuevoIdx]: true }));
    },
    [detalle, mapExamenesDesdeBd, persistItems]
  );

  /** Agrega un examen del catálogo a un perfil de la propuesta. */
  const handleAgregarExamenAPerfilDesdeCatalogo = useCallback(
    async (hit: CatalogoExamenHit) => {
      if (!detalle || agregarExamenAPerfilIdx == null) return;
      const idx = agregarExamenAPerfilIdx;
      const it = detalle.items[idx];
      if (!it || !esPerfil(it)) return;
      const ya = it.examenes.some(
        (ex) =>
          (ex.matched && ex.examen_id === hit.examen_id) ||
          ex.nombre_archivo.trim().toLowerCase() === hit.nombre_examen.trim().toLowerCase()
      );
      if (ya) {
        Alert.alert('Ya está en el perfil', 'Ese examen ya forma parte de este perfil.');
        throw new Error('duplicado');
      }
      const nuevo: BorradorItemExamen = {
        nombre_archivo: hit.nombre_examen,
        precio_archivo: 0,
        matched: true,
        examen_id: hit.examen_id,
        nombre_bd: hit.nombre_examen,
        categoria_nombre: null,
      };
      const items = detalle.items.map((row, i) => {
        if (i !== idx || !esPerfil(row)) return row;
        return { ...row, examenes: [...row.examenes, nuevo] };
      });
      await persistItems(items);
      setAgregarExamenAPerfilIdx(null);
    },
    [agregarExamenAPerfilIdx, detalle, persistItems]
  );

  const abrirCrearExamenEnPerfil = useCallback(
    async (perfilIdx: number) => {
      setCategoriaDropdownOpen(false);
      setCrearExamenEnPerfil({
        perfilIdx,
        nombre: '',
        categoria: '',
        precio: '',
      });
      setCargandoCategorias(true);
      try {
        const sedes = await listarSedes();
        const sedeId = sedes[0]?.id;
        if (sedeId) {
          const cats = await listarCategorias(sedeId);
          setCategoriasCatalogo(
            cats.map((c) => c.nombre).filter((n) => n && n.toLowerCase() !== 'otros')
          );
        } else {
          setCategoriasCatalogo([]);
        }
      } catch {
        setCategoriasCatalogo([]);
      } finally {
        setCargandoCategorias(false);
      }
    },
    [listarCategorias, listarSedes]
  );

  /** Crea un examen en el catálogo (con categoría) y lo añade al perfil. */
  const handleCrearExamenNuevoEnPerfil = useCallback(async () => {
    if (!detalle || !crearExamenEnPerfil) return;
    const { perfilIdx, nombre, categoria, precio } = crearExamenEnPerfil;
    const limpio = nombre.trim();
    const cat = categoria.trim();
    if (!limpio) {
      Alert.alert('Nombre requerido', 'Escribe el nombre del examen.');
      return;
    }
    if (!cat) {
      Alert.alert(
        'Categoría requerida',
        'Elige la categoría del examen (Laboratorio, Audiometría, etc.).'
      );
      return;
    }
    const it = detalle.items[perfilIdx];
    if (!it || !esPerfil(it)) return;
    const key = `crear-ex-${perfilIdx}`;
    setBusyKey(key);
    try {
      const precioNum = parsePrecioInput(precio);
      const creado = await crearExamenCatalogo({
        nombre: limpio,
        categoria: cat,
        ...(precioNum > 0
          ? { precio_hasta_15: precioNum, precio_desde_16: precioNum }
          : {}),
      });
      const nuevo: BorradorItemExamen = {
        nombre_archivo: creado.nombre || limpio,
        precio_archivo: precioNum,
        matched: true,
        examen_id: creado.examen_id,
        nombre_bd: creado.nombre || limpio,
        categoria_nombre: (creado.categoria || cat).toUpperCase(),
      };
      const items = detalle.items.map((row, i) => {
        if (i !== perfilIdx || !esPerfil(row)) return row;
        return { ...row, examenes: [...row.examenes, nuevo] };
      });
      await persistItems(items);
      setCrearExamenEnPerfil(null);
      setCategoriaDropdownOpen(false);
    } catch (e) {
      Alert.alert(
        'Error',
        e instanceof Error ? e.message : 'No se pudo crear el examen en la base de datos'
      );
    } finally {
      setBusyKey(null);
    }
  }, [crearExamenCatalogo, crearExamenEnPerfil, detalle, persistItems]);

  const confirmarCrearPerfil = useCallback(async (
    override?: CrearPerfilConfirm | null,
    detalleOverride?: BorradorParseo | null
  ) => {
    const modal = override ?? crearPerfilModal;
    const baseDetalle = detalleOverride ?? detalle;
    if (!baseDetalle || !modal) return;
    const { idx, tipo, examenIds, modo, empresaId, empresaNombre, nombre } = modal;
    const it = baseDetalle.items[idx];
    if (!it || !esPerfil(it)) return;

    if (modo === 'PRIVADO' && !empresaId) {
      appAlert(
        'Falta la empresa',
        'Elige la empresa a la que pertenecerá este perfil privado.'
      );
      return;
    }

    const key = `crear-${idx}`;
    setBusyKey(key);
    try {
      // Seguro anti-duplicados: nombre y/o mismos exámenes en el mismo tipo EMO
      // (público y privado). Los precios de cotización no entran en la comparación.
      let catalogo: PerfilCatalogoLite[] = [];
      try {
        catalogo = await listarPerfilesFiltrados({ silent: true });
      } catch {
        catalogo = [];
      }
      const analisis = analizarDuplicadosPerfil({
        nombre,
        tipo,
        examenIds,
        modo,
        empresaId,
        catalogo,
      });

      const conflicto = analisis.mismoNombreYTipo || analisis.mismosExamenesYTipo;
      if (conflicto) {
        const porNombre = analisis.mismoNombreYTipo?.id === conflicto.id;
        const porExamenes = analisis.mismosExamenesYTipo?.id === conflicto.id;
        const motivo =
          porNombre && porExamenes
            ? 'mismo nombre y mismos exámenes'
            : porNombre
              ? 'el mismo nombre'
              : 'los mismos exámenes';
        const vis =
          String(conflicto.visibilidad || 'GLOBAL').toUpperCase() === 'PRIVADO'
            ? 'privado'
            : 'público';
        const vincularExistente = async () => {
          setCrearPerfilModal(null);
          const hit = { perfil_id: conflicto.id, nombre: conflicto.nombre };
          const tipoOk = tipo;
          const token = await storage.getToken();
          if (!token) throw new Error('Sesión inválida');
          const res = await api.request<{
            examenes: Array<{ examen_id: number; nombre_examen: string; precio?: number | null }>;
          }>(`/api/emo-perfiles/${hit.perfil_id}/examenes`, {
            token,
            query: { tipo_emo: tipoOk },
          });
          const examenesBd = res.examenes ?? [];
          const examenes =
            examenesBd.length > 0
              ? mapExamenesDesdeBd(examenesBd, it.examenes)
              : it.examenes;
          const items = baseDetalle.items.map((row, i) => {
            if (i !== idx || !esPerfil(row)) return row;
            return {
              ...row,
              tipo_emo: tipoOk,
              matched: true,
              perfil_id: hit.perfil_id,
              nombre_bd: hit.nombre,
              examenes,
            };
          });
          await persistItems(items);
          setExpandedPerfiles((prev) => ({ ...prev, [idx]: true }));
          appAlert(
            'Perfil vinculado',
            `Se vinculó con «${hit.nombre}» (${tipoOk}) que ya existía en el catálogo ${vis}.`
          );
        };

        const msg =
          `Ya existe el perfil «${conflicto.nombre}» (${vis}) con ${motivo} para ${tipo}.\n\n` +
          `En cotización los precios pueden variar; aquí solo comparamos nombre/exámenes y tipo EMO.\n\n` +
          `¿Vincular el existente en lugar de crear uno nuevo?`;

        if (Platform.OS === 'web') {
          const ok =
            typeof window !== 'undefined' && typeof window.confirm === 'function'
              ? window.confirm(msg)
              : true;
          if (ok) {
            await vincularExistente();
            return;
          }
          // Usuario cancela → no crear duplicado.
          return;
        }

        await new Promise<void>((resolve) => {
          Alert.alert('Perfil ya existe', msg, [
            {
              text: 'Cancelar',
              style: 'cancel',
              onPress: () => resolve(),
            },
            {
              text: 'Vincular existente',
              onPress: () => {
                void vincularExistente().finally(() => resolve());
              },
            },
          ]);
        });
        return;
      }

      const nombreLimpio = it.nombre_archivo.trim();
      const perfil = await crearPerfil(
        modo === 'PRIVADO' && empresaId
          ? { nombre: nombreLimpio, visibilidad: 'PRIVADO', empresa_ids: [empresaId] }
          : { nombre: nombreLimpio, visibilidad: 'GLOBAL' }
      );
      await guardarExamenesPorTipoReal(perfil.id, tipo, examenIds);

      let detalleBase: BorradorParseo = baseDetalle;
      if (modo === 'PRIVADO' && empresaId && !baseDetalle.empresa_id) {
        try {
          const out = await asignarEmpresa(brdId, {
            empresa_id: empresaId,
            empresa_nombre: empresaNombre ?? null,
          });
          detalleBase = {
            ...baseDetalle,
            empresa_id: out.empresa_id,
            empresa_nombre: out.empresa_nombre,
            empresa_ruc: out.empresa_ruc,
          };
          setDetalle(detalleBase);
        } catch (err) {
          console.warn('[borrador] no se pudo vincular empresa a la propuesta', err);
        }
      }

      const items = detalleBase.items.map((row, i) => {
        if (i !== idx || !esPerfil(row)) return row;
        return {
          ...row,
          tipo_emo: tipo,
          matched: true,
          perfil_id: perfil.id,
          nombre_bd: perfil.nombre || row.nombre_archivo,
        };
      });
      await persistItems(items);
      setCrearPerfilModal(null);
      appAlert(
        'Perfil creado',
        modo === 'PRIVADO'
          ? `El perfil quedó como PRIVADO de ${empresaNombre ?? 'la empresa asignada'} y vinculado a esta propuesta.`
          : 'El perfil quedó como PÚBLICO (disponible para cualquier empresa) y vinculado a esta propuesta.'
      );
    } catch (e) {
      appAlert('Error', e instanceof Error ? e.message : 'No se pudo crear el perfil');
    } finally {
      setBusyKey(null);
    }
  }, [
    asignarEmpresa,
    brdId,
    crearPerfil,
    crearPerfilModal,
    detalle,
    guardarExamenesPorTipoReal,
    listarPerfilesFiltrados,
    mapExamenesDesdeBd,
    persistItems,
  ]);

  /**
   * Copia los exámenes del perfil a una nueva variante con otro tipo EMO.
   * La copia nace sin vínculo a BD; si los exámenes están listos, pide crear
   * en BD con la visibilidad elegida (público / privado).
   */
  const handleDuplicarVarianteEmo = useCallback(
    async (
      idx: number,
      nuevoTipo: EmoTipo,
      opts: {
        modo: 'PUBLICO' | 'PRIVADO';
        empresaId: number | null;
        empresaNombre: string | null;
      }
    ) => {
      if (!detalle) return;
      const it = detalle.items[idx];
      if (!it || !esPerfil(it)) return;
      if (it.tipo_emo === nuevoTipo) {
        appAlert('Mismo tipo', `Este perfil ya es ${nuevoTipo}.`);
        return;
      }
      if (opts.modo === 'PRIVADO' && !opts.empresaId) {
        appAlert(
          'Falta la empresa',
          'Elige la empresa a la que pertenecerá este perfil privado.'
        );
        return;
      }
      const nombreKey = normNombrePerfil(it.nombre_archivo);
      const duplicado = detalle.items.some(
        (row) =>
          esPerfil(row) &&
          normNombrePerfil(row.nombre_archivo) === nombreKey &&
          row.tipo_emo === nuevoTipo
      );
      if (duplicado) {
        appAlert(
          'Ya existe',
          `Ya hay una variante «${it.nombre_archivo}» (${nuevoTipo}) en esta propuesta.`
        );
        return;
      }
      const examenes: BorradorItemExamen[] = it.examenes.map((ex) => ({
        ...ex,
        nombre_archivo: ex.nombre_archivo,
        precio_archivo: ex.precio_archivo,
        matched: ex.matched,
        examen_id: ex.examen_id,
        nombre_bd: ex.nombre_bd,
        categoria_nombre: ex.categoria_nombre ?? null,
      }));
      const validos = examenesValidos(examenes);
      const examenIds = validos.map((e) => Number(e.examen_id));

      const nuevo: BorradorItemPerfil = {
        tipo_item: 'PERFIL',
        nombre_archivo: it.nombre_archivo,
        tipo_emo: nuevoTipo,
        cantidad: it.cantidad || 1,
        precio_archivo: it.precio_archivo || 0,
        matched: false,
        perfil_id: null,
        nombre_bd: null,
        examenes,
        // Variante nueva: sin condicionales (no heredar del origen).
        condiciones: { codigos: [], nota: null },
      };
      const items = [...detalle.items, nuevo];
      const actualizado = await persistItems(items);
      const nuevoIdx = items.length - 1;
      setExpandedPerfiles((prev) => ({ ...prev, [nuevoIdx]: true }));

      if (validos.length === 0 || validos.length < examenes.length) {
        appAlert(
          'Variante creada',
          `Se copió «${it.nombre_archivo}» (${nuevoTipo}). Completa los exámenes y luego usa «Crear en BD» (${
            opts.modo === 'PRIVADO' ? 'privado' : 'público'
          }).`
        );
        return;
      }

      const payload: CrearPerfilConfirm = {
        idx: nuevoIdx,
        tipo: nuevoTipo,
        nombre: it.nombre_archivo,
        examenIds,
        totalExamenes: validos.length,
        modo: opts.modo,
        empresaId: opts.empresaId,
        empresaNombre: opts.empresaNombre,
      };
      await confirmarCrearPerfil(
        payload,
        actualizado ?? {
          ...detalle,
          items,
        }
      );
    },
    [confirmarCrearPerfil, detalle, persistItems]
  );

  const handleCrearPerfil = async (idx: number) => {
    if (!detalle) return;
    const it = detalle.items[idx];
    if (!it || !esPerfil(it) || (it.matched && it.perfil_id)) return;

    const tipo = resolverTipoEmo(it, idx);
    const validos = examenesValidos(it.examenes);
    if (!tipo) {
      Alert.alert('Tipo EMO requerido', 'Elige PREOC, ANUAL, RETIRO o VISITA antes de crear el perfil.');
      return;
    }
    if (validos.length === 0) {
      Alert.alert(
        'Sin exámenes válidos',
        'Vincula todos los exámenes del perfil con la base de datos antes de crearlo.'
      );
      return;
    }
    if (validos.length < it.examenes.length) {
      Alert.alert(
        'Exámenes pendientes',
        `Aún faltan ${it.examenes.length - validos.length} examen(es) por vincular. Relaciónalos todos antes de crear el perfil.`
      );
      return;
    }

    const empresaVinculada = detalle.empresa_id
      ? { id: detalle.empresa_id, nombre: detalle.empresa_nombre ?? null }
      : null;
    const modoInicial: 'PUBLICO' | 'PRIVADO' = empresaVinculada ? 'PRIVADO' : 'PUBLICO';
    const examenIds = validos.map((e) => Number(e.examen_id));

    let avisoNombreOtroEmo: string | null = null;
    try {
      const catalogo = await listarPerfilesFiltrados({ silent: true });
      const analisis = analizarDuplicadosPerfil({
        nombre: it.nombre_archivo,
        tipo,
        examenIds,
        modo: modoInicial,
        empresaId: empresaVinculada?.id ?? null,
        catalogo,
      });
      if (analisis.mismoNombreOtroEmo) {
        const tipos = analisis.mismoNombreOtroEmo.tipos.join(', ');
        avisoNombreOtroEmo = `Ya existe «${analisis.mismoNombreOtroEmo.perfil.nombre}» en ${tipos}. Se creará aparte para ${tipo}.`;
      }
      // Si ya hay conflicto duro al abrir, avisamos temprano pero dejamos el modal
      // para que elijan público/privado; el bloqueo fuerte está en confirmar.
      if (analisis.mismoNombreYTipo || analisis.mismosExamenesYTipo) {
        const c = analisis.mismoNombreYTipo || analisis.mismosExamenesYTipo;
        if (c) {
          avisoNombreOtroEmo =
            (avisoNombreOtroEmo ? `${avisoNombreOtroEmo} ` : '') +
            `Ojo: «${c.nombre}» ya cubre este tipo ${tipo} (nombre o exámenes). Al confirmar podrás vincularlo.`;
        }
      }
    } catch {
      // Si falla el catálogo, igual abrimos el modal; se revalida al confirmar.
    }

    setCrearPerfilModal({
      idx,
      tipo,
      nombre: it.nombre_archivo,
      examenIds,
      totalExamenes: validos.length,
      modo: modoInicial,
      empresaId: empresaVinculada?.id ?? null,
      empresaNombre: empresaVinculada?.nombre ?? null,
      avisoNombreOtroEmo,
    });
  };

  const handleAdjuntar = async (pedidoId: number) => {
    if (!detalle || attaching) return;

    setPedidoAdjuntandoId(pedidoId);
    setAttaching(true);
    try {
      const out = await adjuntarAPedido(brdId, pedidoId);
      setPedidoPendienteConfirm(null);
      setModalPedido(false);
      router.replace({
        pathname: '/nueva-cotizacion',
        params: { pedidoId: String(pedidoId), cotizacionId: String(out.cotizacion_id) },
      });
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo usar la propuesta en el pedido');
    } finally {
      setAttaching(false);
      setPedidoAdjuntandoId(null);
    }
  };

  const pedirConfirmacionPedido = (pedido: PedidoDisponible) => {
    if (attaching) return;
    setPedidoPendienteConfirm(pedido);
  };

  const handleDescargarOriginal = async () => {
    try {
      const url = await urlDescarga(brdId);
      if (Platform.OS === 'web') window.open(url, '_blank');
      else await Linking.openURL(url);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo descargar el archivo');
    }
  };

  const handleDescargarFormatoGf = async () => {
    if (!detalle) return;
    if (Platform.OS !== 'web') {
      Alert.alert(
        'Disponible en web',
        'La descarga en formato GF Consultor por ahora está disponible solo en la versión web.'
      );
      return;
    }
    try {
      const logoBase64 = getTuSaludLogoBase64ForExcel();
      let empresaRuc = String(detalle.empresa_ruc || '').trim();
      const token = await storage.getToken();
      if (!empresaRuc && detalle.empresa_id) {
        try {
          if (token) {
            const res = await api.request<{ empresa?: { ruc?: string | null } }>(
              `/api/empresas/${detalle.empresa_id}`,
              { token }
            );
            empresaRuc = String(res?.empresa?.ruc || '').trim();
            if (empresaRuc) {
              setDetalle((prev) => (prev ? { ...prev, empresa_ruc: empresaRuc } : prev));
            }
          }
        } catch {
          /* sin RUC en BD: la celda queda con el nombre si hay */
        }
      }
      const wb = await agregarBorradorAlWorkbookGf(null, detalle, {
        logoBase64,
        empresaRuc: empresaRuc || null,
        sheetName: detalle.empresa_nombre || detalle.nombre_archivo || 'Propuesta',
        token: token || null,
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const safeBase = (detalle.nombre_archivo || `propuesta-${brdId}`)
        .replace(/\.(xlsx|xls|docx|doc|pdf)$/i, '')
        .replace(/[^a-zA-Z0-9_-]/g, '_');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeBase}_formato_gf.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo exportar el formato GF.');
    }
  };

  const confirmarEliminar = useCallback(async () => {
    if (!eliminarModal || eliminandoConfirm) return;
    setEliminandoConfirm(true);
    try {
      if (eliminarModal.kind === 'examen_en_perfil') {
        await ejecutarEliminarExamenEnPerfil(
          eliminarModal.idx,
          eliminarModal.examenIndex ?? 0,
          eliminarModal.tambienBd
        );
      } else {
        await ejecutarEliminarItem(eliminarModal.idx, {
          tambienBd: eliminarModal.tambienBd,
        });
      }
      setEliminarModal(null);
    } catch (e) {
      Alert.alert(
        'No se pudo eliminar',
        e instanceof Error ? e.message : `No se pudo eliminar el ${eliminarModal.tipo}.`
      );
    } finally {
      setEliminandoConfirm(false);
    }
  }, [
    eliminandoConfirm,
    eliminarModal,
    ejecutarEliminarExamenEnPerfil,
    ejecutarEliminarItem,
  ]);

  const puedeAdjuntar = detalle?.resumen?.puede_adjuntar === true;
  const hayItems =
    (detalle?.resumen?.perfiles_total || 0) + (detalle?.resumen?.examenes_total || 0) > 0;
  /** Solo propuestas subidas desde archivo tienen copia original en S3. */
  const tieneArchivoOriginal =
    Boolean(String(detalle?.s3_key_original || '').trim()) || (detalle?.tamano_bytes ?? 0) > 0;
  const perfiles = useMemo(() => (detalle?.items ?? []).map((it, idx) => ({ it, idx })).filter((x) => esPerfil(x.it)), [detalle]);
  /** Mismo nombre + distintos tipos EMO → un bloque visual. */
  const perfilesAgrupadosPorNombre = useMemo(() => {
    const map = new Map<
      string,
      { nombre: string; filas: Array<{ it: BorradorItemPerfil; idx: number }> }
    >();
    for (const row of perfiles) {
      const it = row.it as BorradorItemPerfil;
      const nombre = String(it.nombre_archivo || '').trim() || `Perfil #${row.idx}`;
      const key = nombre
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      let g = map.get(key);
      if (!g) {
        g = { nombre, filas: [] };
        map.set(key, g);
      }
      g.filas.push({ it, idx: row.idx });
    }
    const TIPO_ORDEN = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];
    for (const g of map.values()) {
      g.filas.sort((a, b) => {
        const ta = String(a.it.tipo_emo || '').toUpperCase();
        const tb = String(b.it.tipo_emo || '').toUpperCase();
        const ia = TIPO_ORDEN.indexOf(ta);
        const ib = TIPO_ORDEN.indexOf(tb);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    }
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [perfiles]);

  const examenHintNombre = (() => {
    if (!detalle || !examenModal) return undefined;
    if (examenModal.kind === 'suelto') {
      const it = detalle.items[examenModal.itemIndex];
      return esExamenSuelto(it) ? it.nombre_archivo : undefined;
    }
    const it = detalle.items[examenModal.itemIndex];
    if (!esPerfil(it)) return undefined;
    return it.examenes[examenModal.examenIndex]?.nombre_archivo;
  })();

  const perfilHintNombre = (() => {
    if (!detalle || !perfilModal) return undefined;
    const it = detalle.items[perfilModal.itemIndex];
    return esPerfil(it) ? it.nombre_archivo : undefined;
  })();

  const precioRaw = (key: string, valor: number) =>
    precioDraft[key] !== undefined ? precioDraft[key] : String(Number(valor) || 0);

  const onChangePrecioDraft = (key: string, raw: string) => {
    const cleaned = raw.replace(/[^\d.,]/g, '');
    setPrecioDraft((prev) => ({ ...prev, [key]: cleaned }));
  };

  const commitPrecioExamenPerfil = async (itemIndex: number, examenIndex: number) => {
    const key = `p:${itemIndex}:e:${examenIndex}`;
    if (!detalle || precioDraft[key] === undefined) return;
    const num = parsePrecioInput(precioDraft[key]);
    const perfil = detalle.items[itemIndex];
    if (!esPerfil(perfil)) return;
    const origen = perfil.examenes[examenIndex];
    if (!origen) return;
    const items = aplicarPrecioAExamenesIguales(detalle.items, origen, num);
    try {
      await persistItems(items);
      setPrecioDraft((prev) => limpiarDraftsPrecioSincronizados(prev, items, origen));
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo guardar el precio.');
    }
  };

  const renderPrecioInput = (key: string, valor: number, onBlur: () => void) => (
    <View style={[styles.precioBox, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
      <ThemedText style={[styles.precioPrefix, { color: textMuted }]}>S/</ThemedText>
      <TextInput
        value={precioRaw(key, valor)}
        onChangeText={(t) => onChangePrecioDraft(key, t)}
        onBlur={onBlur}
        keyboardType={Platform.OS === 'ios' ? 'decimal-pad' : 'numeric'}
        selectTextOnFocus
        style={[styles.precioInput, { color: textColor }]}
        placeholder="0"
        placeholderTextColor={textMuted as string}
      />
    </View>
  );

  const renderExamenLinea = (
    ex: BorradorItemExamen,
    itemIndex: number,
    examenIndex: number,
    editableMatch: boolean
  ) => {
    const ok = Boolean(ex.matched && ex.examen_id);
    const precioKey = `p:${itemIndex}:e:${examenIndex}`;
    // Se puede editar la lista de la propuesta en cualquier momento
    // (no modifica el catálogo EMO hasta que el usuario cree/guarde ahí).
    const puedeBorrar = editableMatch;
    const rowKey = `del:${itemIndex}:e:${examenIndex}`;
    const borrando = busyKey === rowKey;
    return (
      <View key={`e-${itemIndex}-${examenIndex}`} style={styles.examenRow}>
        <Ionicons
          name={ok ? 'checkmark-circle' : 'alert-circle'}
          size={15}
          color={ok ? success : warn}
          style={styles.examenRowIcon}
        />
        <View style={styles.examenRowMain}>
          <ThemedText style={styles.examenTxt} numberOfLines={2}>
            {ex.nombre_archivo}
          </ThemedText>
          {ok && ex.nombre_bd && ex.nombre_bd !== ex.nombre_archivo ? (
            <ThemedText style={[styles.examenSub, { color: textMuted }]} numberOfLines={1}>
              BD: {ex.nombre_bd}
            </ThemedText>
          ) : null}
        </View>
        <View style={styles.examenRowTrailing}>
          <View style={styles.examenBuscarCol}>
            {editableMatch && !ok ? (
              <TouchableOpacity
                onPress={() => setExamenModal({ kind: 'en_perfil', itemIndex, examenIndex })}
                style={[styles.linkChip, { borderColor: primaryColor }]}
                hitSlop={6}
              >
                <Ionicons name="search-outline" size={13} color={primaryColor} />
                <ThemedText style={[styles.linkChipTxt, { color: primaryColor }]}>Buscar</ThemedText>
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={styles.examenPrecioCol}>
            {renderPrecioInput(precioKey, ex.precio_archivo, () =>
              commitPrecioExamenPerfil(itemIndex, examenIndex)
            )}
          </View>
          {puedeBorrar ? (
            <TouchableOpacity
              onPress={() => void handleEliminarExamenDePerfil(itemIndex, examenIndex)}
              disabled={borrando}
              hitSlop={6}
              accessibilityLabel="Eliminar examen del perfil"
              style={[styles.examenTrashBtn, { opacity: borrando ? 0.5 : 1 }]}
            >
              {borrando ? (
                <ActivityIndicator size="small" color={danger} />
              ) : (
                <Ionicons name="trash-outline" size={15} color={danger} />
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  };

  const togglePerfil = (idx: number) => {
    setExpandedPerfiles((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const renderPerfil = (it: BorradorItemPerfil, idx: number) => {
    const ok = Boolean(it.matched && it.perfil_id);
    const validos = examenesValidos(it.examenes);
    const tipo = resolverTipoEmo(it, idx);
    const canCreate = !ok && validos.length === it.examenes.length && it.examenes.length > 0;
    const creating = busyKey === `crear-${idx}`;
    const expanded = expandedPerfiles[idx] === true;
    const examenesOkCount = validos.length;
    const precioPerfil = sumaPreciosExamenesPerfil(it.examenes);
    const estadoColor = ok ? success : warn;

    return (
      <View
        key={`p-${idx}`}
        style={[
          styles.perfilCard,
          { backgroundColor: cardBackground, borderColor: borderSoft },
        ]}
      >
        <TouchableOpacity
          onPress={() => togglePerfil(idx)}
          style={styles.perfilCardHeader}
          activeOpacity={0.7}
        >
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <View style={styles.perfilCardTitleRow}>
              <ThemedText style={[styles.perfilCardTitle, { color: textColor }]} numberOfLines={2}>
                {it.nombre_archivo}
              </ThemedText>
              <View
                style={[
                  styles.tipoEmoBadge,
                  {
                    backgroundColor: `${primaryColor}12`,
                    borderColor: `${primaryColor}35`,
                  },
                ]}
              >
                <ThemedText style={[styles.tipoEmoBadgeText, { color: primaryColor }]}>
                  {tipo ?? '—'}
                </ThemedText>
              </View>
            </View>
            <View style={styles.perfilCardMetaRow}>
              <View style={[styles.badge, { backgroundColor: `${estadoColor}14` }]}>
                <ThemedText style={[styles.badgeText, { color: estadoColor }]}>
                  {ok ? 'Vinculado' : 'Pendiente'}
                </ThemedText>
              </View>
              <ThemedText style={[styles.itemMeta, { color: textMuted }]}>
                {it.examenes.length} exám.
                {ok
                  ? ''
                  : it.examenes.length > 0
                    ? ` · ${examenesOkCount}/${it.examenes.length} OK`
                    : ''}
              </ThemedText>
            </View>
          </View>
          <View style={styles.perfilCardActions}>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setRenombrarModal({ idx, nombre: it.nombre_archivo });
              }}
              hitSlop={8}
              style={[styles.iconBtnQuiet, { backgroundColor: surfaceSubtle }]}
              accessibilityLabel="Renombrar perfil"
            >
              <Ionicons name="create-outline" size={15} color={textMuted as string} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                handleEliminarItem(idx);
              }}
              hitSlop={8}
              style={[styles.iconBtnQuiet, { backgroundColor: surfaceSubtle }]}
              accessibilityLabel="Eliminar perfil"
            >
              <Ionicons name="trash-outline" size={15} color={danger} />
            </TouchableOpacity>
          </View>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={textMuted as string}
            style={{ marginTop: 2 }}
          />
        </TouchableOpacity>

        {expanded ? (
          <View style={styles.perfilExpanded}>
            {/* Subheader: info + acciones del perfil */}
            <View style={[styles.perfilSubheader, { borderTopColor: borderSoft }]}>
              <View style={styles.perfilSubheaderInfo}>
                <View style={styles.perfilSubheaderRow}>
                  <ThemedText style={[styles.perfilSubLabel, { color: textMuted }]}>
                    Precio del perfil
                  </ThemedText>
                  <View
                    style={[
                      styles.precioBox,
                      styles.precioBoxReadonly,
                      { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                    ]}
                  >
                    <ThemedText style={[styles.precioPrefix, { color: textMuted }]}>S/</ThemedText>
                    <ThemedText style={[styles.precioReadonlyVal, { color: textColor }]}>
                      {precioPerfil.toFixed(2)}
                    </ThemedText>
                  </View>
                </View>
                <View style={styles.perfilSubheaderRow}>
                  <ThemedText style={[styles.perfilSubLabel, { color: textMuted }]}>
                    Tipo EMO
                  </ThemedText>
                  <View
                    style={[
                      styles.tipoEmoBadge,
                      {
                        backgroundColor: `${primaryColor}12`,
                        borderColor: `${primaryColor}35`,
                      },
                    ]}
                  >
                    <ThemedText style={[styles.tipoEmoBadgeText, { color: primaryColor }]}>
                      {tipo ?? 'Sin tipo'}
                    </ThemedText>
                  </View>
                </View>
                <View style={styles.perfilSubheaderRow}>
                  <ThemedText style={[styles.perfilSubLabel, { color: textMuted }]}>
                    Condicionales
                  </ThemedText>
                  <TouchableOpacity
                    onPress={() => setCondicionesModalIdx(idx)}
                    style={[
                      styles.condicionesTrigger,
                      {
                        borderColor: (it.condiciones?.codigos?.length ?? 0) > 0
                          ? `${primaryColor}50`
                          : borderSoft,
                        backgroundColor: surfaceSubtle,
                      },
                    ]}
                    activeOpacity={0.75}
                  >
                    <View style={styles.condicionesChipsInline}>
                      {(it.condiciones?.codigos?.length ?? 0) > 0 ? (
                        labelsCondiciones(it.condiciones?.codigos).slice(0, 3).map((lb) => (
                          <View
                            key={lb}
                            style={[
                              styles.condicionMiniChip,
                              {
                                borderColor: `${primaryColor}35`,
                                backgroundColor: `${primaryColor}10`,
                              },
                            ]}
                          >
                            <ThemedText
                              style={[styles.condicionMiniChipTxt, { color: primaryColor }]}
                            >
                              {lb}
                            </ThemedText>
                          </View>
                        ))
                      ) : (
                        <ThemedText style={[styles.condicionesEmptyTxt, { color: textMuted }]}>
                          Sin condicional
                        </ThemedText>
                      )}
                      {(it.condiciones?.codigos?.length ?? 0) > 3 ? (
                        <ThemedText style={[styles.condicionesEmptyTxt, { color: textMuted }]}>
                          +{(it.condiciones?.codigos?.length ?? 0) - 3}
                        </ThemedText>
                      ) : null}
                    </View>
                    <Ionicons name="create-outline" size={14} color={primaryColor} />
                  </TouchableOpacity>
                </View>
              </View>

              {ok && it.nombre_bd && it.nombre_bd !== it.nombre_archivo ? (
                <ThemedText style={[styles.itemHint, { color: textMuted }]}>
                  Catálogo: <ThemedText style={{ fontWeight: '700' }}>{it.nombre_bd}</ThemedText>
                </ThemedText>
              ) : null}

              {!tipo ? (
                <ThemedText style={[styles.itemHint, { color: warn }]}>
                  Este perfil no tiene tipo EMO. Elimínalo y créalo de nuevo con tipo definido.
                </ThemedText>
              ) : null}

              <View style={styles.perfilSubheaderActions}>
                {tipo ? (
                  <TouchableOpacity
                    onPress={() =>
                      setDuplicarVarianteModal({
                        idx,
                        tipo: null,
                        modo: detalle?.empresa_id ? 'PRIVADO' : 'PUBLICO',
                        empresaId: detalle?.empresa_id ?? null,
                        empresaNombre: detalle?.empresa_nombre ?? null,
                      })
                    }
                    style={[styles.perfilActionChip, { borderColor: borderSoft }]}
                  >
                    <Ionicons name="copy-outline" size={14} color={primaryColor} />
                    <ThemedText style={[styles.perfilActionChipTxt, { color: primaryColor }]}>
                      Copiar tipo
                    </ThemedText>
                  </TouchableOpacity>
                ) : null}

                {!ok ? (
                  <>
                    <TouchableOpacity
                      onPress={() => handleCrearPerfil(idx)}
                      disabled={!canCreate || !tipo || creating}
                      style={[
                        styles.perfilActionChip,
                        styles.perfilActionChipPrimary,
                        {
                          backgroundColor: canCreate && tipo ? primaryColor : '#94a3b8',
                          borderColor: canCreate && tipo ? primaryColor : '#94a3b8',
                          opacity: creating ? 0.7 : 1,
                        },
                      ]}
                    >
                      {creating ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Ionicons name="cloud-upload-outline" size={14} color="#fff" />
                      )}
                      <ThemedText style={[styles.perfilActionChipTxt, { color: '#fff' }]}>
                        Crear en BD ({validos.length}/{it.examenes.length})
                      </ThemedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        if (!resolverTipoEmo(it, idx)) {
                          Alert.alert(
                            'Tipo EMO requerido',
                            'Elige PREOC, ANUAL, RETIRO o VISITA antes de vincular.'
                          );
                          return;
                        }
                        setPerfilModal({ itemIndex: idx });
                      }}
                      style={[styles.perfilActionChip, { borderColor: primaryColor }]}
                    >
                      <Ionicons name="link-outline" size={14} color={primaryColor} />
                      <ThemedText style={[styles.perfilActionChipTxt, { color: primaryColor }]}>
                        Vincular
                      </ThemedText>
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>

              {!ok && validos.length < it.examenes.length && it.examenes.length > 0 ? (
                <ThemedText style={[styles.itemHint, { color: warn }]}>
                  Vincula todos los exámenes para crear el perfil, o vincula a uno existente.
                </ThemedText>
              ) : null}
            </View>

            {/* Cuerpo: exámenes */}
            <View style={[styles.perfilCuerpo, { borderTopColor: borderSoft }]}>
              <View style={styles.perfilCuerpoHeader}>
                <ThemedText style={[styles.perfilSubLabel, { color: textMuted }]}>
                  Exámenes
                </ThemedText>
                <TouchableOpacity
                  onPress={() => setAgregarExamenChooserIdx(idx)}
                  style={[styles.addExamenFab, { backgroundColor: primaryColor }]}
                  activeOpacity={0.85}
                  accessibilityLabel="Agregar examen"
                  hitSlop={6}
                >
                  <Ionicons name="add" size={18} color="#fff" />
                </TouchableOpacity>
              </View>

              {it.examenes.length > 0 ? (
                <View style={styles.examenesList}>
                  {it.examenes.map((ex, k) => renderExamenLinea(ex, idx, k, true))}
                </View>
              ) : (
                <ThemedText style={[styles.itemHint, { color: textMuted }]}>
                  Sin exámenes aún.
                </ThemedText>
              )}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <TuSaludScreenShell
      title="Propuesta de cotización"
      onBack={() => router.back()}
      scroll={!loading}
      contentContainerStyle={styles.scroll}
      keyboardAvoiding
      footer={
        detalle && !loading ? (
          <View
            style={[
              styles.propuestaFooter,
              { borderTopColor: borderSoft, backgroundColor: cardBackground },
            ]}
          >
            {propuestaGuardadaFlash ? (
              <ThemedText style={[styles.propuestaFooterHint, { color: success }]}>
                Propuesta guardada
              </ThemedText>
            ) : (
              <ThemedText style={[styles.propuestaFooterHint, { color: textMuted }]} numberOfLines={1}>
                Guarda perfiles, precios y condicionales
              </ThemedText>
            )}
            <TouchableOpacity
              onPress={() => void handleGuardarPropuesta()}
              disabled={guardandoPropuesta || attaching}
              style={[
                styles.propuestaFooterBtn,
                {
                  backgroundColor: primaryColor,
                  opacity: guardandoPropuesta || attaching ? 0.65 : 1,
                },
              ]}
              accessibilityLabel="Guardar propuesta"
              activeOpacity={0.9}
            >
              {guardandoPropuesta ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="save-outline" size={18} color="#fff" />
              )}
              <ThemedText style={styles.propuestaFooterBtnTxt}>
                {guardandoPropuesta ? 'Guardando…' : 'Guardar'}
              </ThemedText>
            </TouchableOpacity>
          </View>
        ) : null
      }
    >
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={primaryColor} />
        </View>
      ) : null}

      {error && !loading ? (
        <View style={[styles.errorBox, { borderColor: '#dc262640', backgroundColor: cardBackground }]}>
          <Ionicons name="alert-circle" size={18} color={danger} />
          <ThemedText style={styles.errorText}>{error}</ThemedText>
          <TouchableOpacity onPress={cargar} style={[styles.retryBtn, { backgroundColor: primaryColor }]}>
            <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      ) : null}

      {detalle && !loading ? (
        <>
          <View style={[styles.headerCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
            <View style={styles.headerRow}>
              <View style={[styles.fileIcon, { backgroundColor: `${primaryColor}12` }]}>
                <Ionicons
                  name={detalle.mime_type?.includes('pdf') ? 'document-outline' : 'grid-outline'}
                  size={22}
                  color={primaryColor}
                />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <ThemedText style={styles.headerNombre} numberOfLines={2}>
                  {detalle.nombre_archivo}
                </ThemedText>
                <ThemedText style={[styles.headerMeta, { color: textMuted }]}>
                  {formatBytes(detalle.tamano_bytes || 0)}
                  {detalle.subido_at
                    ? ` · ${new Date(detalle.subido_at).toLocaleString()}`
                    : ''}
                </ThemedText>
              </View>
            </View>

            <TouchableOpacity
              onPress={() => setEmpresaModalOpen(true)}
              activeOpacity={0.8}
              style={{
                alignSelf: 'flex-start',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: detalle.empresa_nombre ? '#0ea5e955' : borderSoft,
                backgroundColor: detalle.empresa_nombre ? '#0ea5e912' : (surfaceSubtle as string),
                maxWidth: '100%',
              }}
            >
              <Ionicons
                name={detalle.empresa_nombre ? 'business' : 'business-outline'}
                size={14}
                color={detalle.empresa_nombre ? '#0369a1' : (textMuted as string)}
              />
              <ThemedText
                style={{
                  fontSize: 12.5,
                  fontWeight: '600',
                  color: detalle.empresa_nombre ? '#0369a1' : (textMuted as string),
                  maxWidth: 320,
                }}
                numberOfLines={1}
              >
                {detalle.empresa_nombre || 'Asignar empresa'}
              </ThemedText>
              <Ionicons
                name="chevron-forward"
                size={12}
                color={detalle.empresa_nombre ? '#0369a1' : (textMuted as string)}
              />
            </TouchableOpacity>

            <View
              style={[
                styles.estadoGlobal,
                {
                  backgroundColor: puedeAdjuntar
                    ? '#16a34a12'
                    : !hayItems
                      ? '#94a3b812'
                      : '#f59e0b12',
                  borderColor: puedeAdjuntar
                    ? '#16a34a40'
                    : !hayItems
                      ? '#94a3b840'
                      : '#f59e0b40',
                },
              ]}
            >
              <Ionicons
                name={puedeAdjuntar ? 'checkmark-circle' : 'alert-circle'}
                size={18}
                color={puedeAdjuntar ? success : !hayItems ? '#64748b' : warn}
              />
              <ThemedText
                style={[
                  styles.estadoGlobalTxt,
                  { color: puedeAdjuntar ? success : !hayItems ? '#334155' : warn },
                ]}
              >
                {puedeAdjuntar
                  ? 'Plantilla lista. Puedes usarla en uno o más pedidos.'
                  : !hayItems
                    ? tieneArchivoOriginal
                      ? 'No se detectaron perfiles ni exámenes. Puedes descargar el archivo original; para usarla en un pedido, completa los ítems.'
                      : 'No hay ítems todavía. Agrega perfiles o exámenes para poder usar esta plantilla en un pedido.'
                    : 'Hay perfiles o exámenes sin vincular. Completa todas las relaciones antes de usarla en un pedido.'}
              </ThemedText>
            </View>

            <View style={styles.contadoresRow}>
              <View style={[styles.contadorBox, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
                <ThemedText style={[styles.contadorTitulo, { color: textMuted }]}>
                  Perfiles listos
                </ThemedText>
                <ThemedText style={styles.contadorValor}>
                  {detalle.resumen?.perfiles_matched ?? 0}
                </ThemedText>
              </View>
              <View style={[styles.contadorBox, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
                <ThemedText style={[styles.contadorTitulo, { color: textMuted }]}>
                  Exámenes adicionales listos
                </ThemedText>
                <ThemedText style={styles.contadorValor}>
                  {detalle.resumen?.examenes_matched ?? 0}
                </ThemedText>
              </View>
            </View>

            <ThemedText style={[styles.adjuntarHint, { color: textMuted }]}>
              Esta es una plantilla: puedes usarla en varios pedidos. Cada vez que la asignas se
              crea una cotización nueva en ese pedido y te llevan a editarla. La plantilla sigue
              disponible en Propuestas.
            </ThemedText>

            <View style={styles.headerAccionesRow}>
              <TouchableOpacity
                onPress={abrirModalPedido}
                disabled={!puedeAdjuntar || !hayItems || attaching}
                style={[
                  styles.btnPrimary,
                  {
                    backgroundColor: puedeAdjuntar && hayItems ? primaryColor : '#94a3b8',
                    opacity: attaching ? 0.6 : 1,
                  },
                ]}
              >
                {attaching ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="arrow-forward-circle-outline" size={16} color="#fff" />
                )}
                <ThemedText style={styles.btnPrimaryText}>Usar en un pedido</ThemedText>
              </TouchableOpacity>
              {tieneArchivoOriginal ? (
                <TouchableOpacity
                  onPress={handleDescargarOriginal}
                  style={[styles.btnSecondary, { borderColor: borderSoft }]}
                >
                  <Ionicons name="download-outline" size={16} color={textMuted as string} />
                  <ThemedText style={[styles.btnSecondaryText, { color: textMuted }]}>
                    Descargar copia
                  </ThemedText>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={handleDescargarFormatoGf}
                style={[styles.btnSecondary, { borderColor: primaryColor + '60' }]}
              >
                <Ionicons name="grid-outline" size={16} color={primaryColor} />
                <ThemedText style={[styles.btnSecondaryText, { color: primaryColor }]}>
                  Descargar formato GF Consultor
                </ThemedText>
              </TouchableOpacity>
            </View>
          </View>

          {!hayItems ? (
            <View style={[styles.emptyBox, { borderColor: borderSoft }]}>
              <Ionicons name="document-outline" size={26} color={textMuted as string} />
              <ThemedText style={[styles.emptyText, { color: textMuted }]}>
                No se detectaron perfiles ni exámenes en el archivo.
              </ThemedText>
            </View>
          ) : null}

          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={styles.sectionTitleRow}>
                  <ThemedText style={[styles.sectionTitleMain, { color: textColor }]}>
                    Perfiles
                  </ThemedText>
                  <View
                    style={[
                      styles.sectionCountPill,
                      { backgroundColor: `${primaryColor}14` },
                    ]}
                  >
                    <ThemedText style={[styles.sectionCountTxt, { color: primaryColor }]}>
                      {perfiles.length}
                    </ThemedText>
                  </View>
                </View>
                <ThemedText style={[styles.sectionHelp, { color: textMuted }]} numberOfLines={2}>
                  Crea uno nuevo o agrégalo desde el catálogo.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setAgregarChooserOpen(true)}
                style={[styles.addPerfilFab, { backgroundColor: primaryColor }]}
                activeOpacity={0.85}
                accessibilityLabel="Agregar perfil"
                hitSlop={6}
              >
                <Ionicons name="add" size={22} color="#fff" />
              </TouchableOpacity>
            </View>

            {perfilesAgrupadosPorNombre.length > 0 ? (
              <View style={styles.sectionList}>
                {perfilesAgrupadosPorNombre.map((grupo) => {
                  const tipos = [
                    ...new Set(
                      grupo.filas
                        .map((f) => String(f.it.tipo_emo || '').toUpperCase())
                        .filter(Boolean)
                    ),
                  ];
                  const multi = grupo.filas.length > 1;
                  return (
                    <View
                      key={`g-${grupo.nombre}`}
                      style={
                        multi
                          ? [
                              styles.perfilNombreGrupo,
                              {
                                borderColor: borderSoft,
                                backgroundColor: surfaceSubtle,
                              },
                            ]
                          : undefined
                      }
                    >
                      {multi ? (
                        <View style={styles.perfilNombreGrupoHeader}>
                          <ThemedText style={styles.perfilNombreGrupoTitulo} numberOfLines={2}>
                            {grupo.nombre}
                          </ThemedText>
                          <View style={styles.perfilNombreGrupoChips}>
                            {tipos.map((t) => (
                              <View
                                key={t}
                                style={[
                                  styles.tipoEmoBadge,
                                  {
                                    backgroundColor: `${primaryColor}12`,
                                    borderColor: `${primaryColor}35`,
                                  },
                                ]}
                              >
                                <ThemedText
                                  style={[styles.tipoEmoBadgeText, { color: primaryColor }]}
                                >
                                  {t}
                                </ThemedText>
                              </View>
                            ))}
                          </View>
                        </View>
                      ) : null}
                      {grupo.filas.map(({ it, idx }) => renderPerfil(it, idx))}
                    </View>
                  );
                })}
              </View>
            ) : (
              <View
                style={[
                  styles.emptyPerfilesBox,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                ]}
              >
                <Ionicons name="albums-outline" size={22} color={textMuted as string} />
                <ThemedText style={[styles.emptyPerfilesTxt, { color: textMuted }]}>
                  Aún no hay perfiles. Pulsa + para crear uno o traerlo del catálogo.
                </ThemedText>
              </View>
            )}
          </View>
        </>
      ) : null}

      <Modal
        visible={eliminarModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => (eliminandoConfirm ? null : setEliminarModal(null))}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => (eliminandoConfirm ? null : setEliminarModal(null))}
        >
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: danger + '18' }]}>
                <Ionicons name="trash-outline" size={22} color={danger} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  {eliminarModal?.kind === 'examen_en_perfil'
                    ? 'Quitar examen'
                    : `Eliminar ${eliminarModal?.tipo === 'perfil' ? 'perfil' : 'examen'}`}
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  {eliminarModal?.kind === 'examen_en_perfil'
                    ? `¿Qué quieres hacer con «${eliminarModal?.nombre ?? ''}»?`
                    : `¿Qué quieres hacer con «${eliminarModal?.nombre ?? ''}»${
                        eliminarModal?.tipoEmoBd ? ` (${eliminarModal.tipoEmoBd})` : ''
                      }?`}
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setEliminarModal(null)}
                disabled={eliminandoConfirm}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>

            {eliminarModal?.kind === 'examen_en_perfil' || eliminarModal?.puedeBorrarBd ? (
              <View style={{ gap: 8, marginTop: 4 }}>
                <TouchableOpacity
                  onPress={() =>
                    setEliminarModal((prev) => (prev ? { ...prev, tambienBd: false } : prev))
                  }
                  style={[
                    styles.visibilidadOption,
                    {
                      borderColor: !eliminarModal.tambienBd ? primaryColor : borderSoft,
                      backgroundColor: !eliminarModal.tambienBd
                        ? `${primaryColor}10`
                        : surfaceSubtle,
                    },
                  ]}
                  activeOpacity={0.75}
                >
                  <View
                    style={[
                      styles.visibilidadRadio,
                      {
                        borderColor: !eliminarModal.tambienBd ? primaryColor : borderSoft,
                      },
                    ]}
                  >
                    {!eliminarModal.tambienBd ? (
                      <View
                        style={[styles.visibilidadRadioDot, { backgroundColor: primaryColor }]}
                      />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={styles.visibilidadTitle}>Solo de aquí</ThemedText>
                    <ThemedText style={[styles.visibilidadHelp, { color: textMuted }]}>
                      {eliminarModal.kind === 'examen_en_perfil'
                        ? 'Se quita de este perfil en la propuesta. El catálogo no cambia.'
                        : 'Se quita de esta propuesta. El catálogo EMO no cambia.'}
                    </ThemedText>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    if (!eliminarModal.puedeBorrarBd) {
                      Alert.alert(
                        'No vinculado',
                        eliminarModal.kind === 'examen_en_perfil'
                          ? 'Este examen o su perfil todavía no está vinculado al catálogo. Primero vincúlalo si quieres quitarlo también de la base de datos.'
                          : 'Este perfil no está vinculado al catálogo, así que solo se puede quitar de la propuesta.'
                      );
                      return;
                    }
                    setEliminarModal((prev) => (prev ? { ...prev, tambienBd: true } : prev));
                  }}
                  style={[
                    styles.visibilidadOption,
                    {
                      borderColor: eliminarModal.tambienBd ? danger : borderSoft,
                      backgroundColor: eliminarModal.tambienBd ? `${danger}12` : surfaceSubtle,
                      opacity: eliminarModal.puedeBorrarBd ? 1 : 0.55,
                    },
                  ]}
                  activeOpacity={0.75}
                >
                  <View
                    style={[
                      styles.visibilidadRadio,
                      {
                        borderColor: eliminarModal.tambienBd ? danger : borderSoft,
                      },
                    ]}
                  >
                    {eliminarModal.tambienBd ? (
                      <View style={[styles.visibilidadRadioDot, { backgroundColor: danger }]} />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={styles.visibilidadTitle}>
                      También de la base de datos
                    </ThemedText>
                    <ThemedText style={[styles.visibilidadHelp, { color: textMuted }]}>
                      {eliminarModal.kind === 'examen_en_perfil'
                        ? eliminarModal.puedeBorrarBd
                          ? `Lo saca del perfil${
                              eliminarModal.tipoEmoBd ? ` ${eliminarModal.tipoEmoBd}` : ''
                            } en el catálogo EMO, no solo de esta propuesta.`
                          : 'Disponible cuando el examen y el perfil estén vinculados.'
                        : 'Borra el perfil (o este tipo EMO) del catálogo.'}
                    </ThemedText>
                  </View>
                </TouchableOpacity>
              </View>
            ) : (
              <ThemedText style={[styles.itemHint, { color: textMuted, marginTop: 4 }]}>
                Solo se quitará de esta propuesta.
              </ThemedText>
            )}

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={[styles.btnSecondary, { borderColor: borderSoft }]}
                onPress={() => setEliminarModal(null)}
                disabled={eliminandoConfirm}
              >
                <ThemedText style={[styles.btnSecondaryText, { color: textMuted }]}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.btnPrimary,
                  {
                    backgroundColor: eliminarModal?.tambienBd ? danger : primaryColor,
                    opacity: eliminandoConfirm ? 0.65 : 1,
                  },
                ]}
                onPress={() => void confirmarEliminar()}
                disabled={eliminandoConfirm}
              >
                {eliminandoConfirm ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="trash-outline" size={15} color="#fff" />
                )}
                <ThemedText style={styles.btnPrimaryText}>
                  {eliminarModal?.tambienBd
                    ? 'Quitar también de la BD'
                    : eliminarModal?.kind === 'examen_en_perfil'
                      ? 'Quitar solo de aquí'
                      : 'Quitar de aquí'}
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={crearPerfilModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => (busyKey?.startsWith('crear-') ? null : setCrearPerfilModal(null))}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => (busyKey?.startsWith('crear-') ? null : setCrearPerfilModal(null))}
        >
          <Pressable
            style={[
              styles.modalCard,
              styles.crearPerfilCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="albums-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Crear perfil en BD
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  Se registrará como un perfil nuevo del catálogo TuSalud.
                </ThemedText>
                {crearPerfilModal?.avisoNombreOtroEmo ? (
                  <ThemedText
                    style={[styles.crearPerfilAvisoSuave, { color: '#b45309' }]}
                    numberOfLines={3}
                  >
                    {crearPerfilModal.avisoNombreOtroEmo}
                  </ThemedText>
                ) : null}
              </View>
              <TouchableOpacity
                onPress={() => setCrearPerfilModal(null)}
                disabled={busyKey?.startsWith('crear-')}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>

            <View
              style={[
                styles.crearPerfilResumen,
                { backgroundColor: surfaceSubtle, borderColor: borderSoft },
              ]}
            >
              <View style={styles.crearPerfilResumenRow}>
                <ThemedText style={[styles.crearPerfilLabel, { color: textMuted }]}>
                  Nombre
                </ThemedText>
                <ThemedText style={styles.crearPerfilValue} numberOfLines={2}>
                  {crearPerfilModal?.nombre}
                </ThemedText>
              </View>
              <View style={styles.crearPerfilResumenRow}>
                <ThemedText style={[styles.crearPerfilLabel, { color: textMuted }]}>
                  Tipo EMO
                </ThemedText>
                <View
                  style={[
                    styles.crearPerfilBadge,
                    { backgroundColor: primaryColor + '18', borderColor: primaryColor + '55' },
                  ]}
                >
                  <ThemedText style={[styles.crearPerfilBadgeTxt, { color: primaryColor }]}>
                    {crearPerfilModal?.tipo}
                  </ThemedText>
                </View>
              </View>
              <View style={styles.crearPerfilResumenRow}>
                <ThemedText style={[styles.crearPerfilLabel, { color: textMuted }]}>
                  Exámenes
                </ThemedText>
                <ThemedText style={styles.crearPerfilValue}>
                  {crearPerfilModal?.totalExamenes ?? 0}
                </ThemedText>
              </View>
            </View>

            <ThemedText style={[styles.crearPerfilSectionTitle, { color: textColor }]}>
              ¿Quién podrá usar este perfil?
            </ThemedText>

            {/* Opción PRIVADO */}
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={busyKey?.startsWith('crear-')}
              onPress={() =>
                setCrearPerfilModal((prev) =>
                  prev ? { ...prev, modo: 'PRIVADO' } : prev
                )
              }
              style={[
                styles.visibilidadOption,
                {
                  borderColor:
                    crearPerfilModal?.modo === 'PRIVADO' ? primaryColor : borderSoft,
                  backgroundColor:
                    crearPerfilModal?.modo === 'PRIVADO'
                      ? primaryColor + '0d'
                      : (cardBackground as string),
                },
              ]}
            >
              <View
                style={[
                  styles.visibilidadRadio,
                  {
                    borderColor:
                      crearPerfilModal?.modo === 'PRIVADO' ? primaryColor : borderSoft,
                  },
                ]}
              >
                {crearPerfilModal?.modo === 'PRIVADO' ? (
                  <View style={[styles.visibilidadRadioDot, { backgroundColor: primaryColor }]} />
                ) : null}
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <View style={styles.visibilidadTitleRow}>
                  <Ionicons name="lock-closed-outline" size={15} color={primaryColor} />
                  <ThemedText style={styles.visibilidadTitle}>
                    Privado para una empresa
                  </ThemedText>
                </View>
                <ThemedText style={[styles.visibilidadHelp, { color: textMuted }]}>
                  Solo esa empresa lo verá al cotizar. Recomendado si el perfil es
                  específico del cliente.
                </ThemedText>
                {crearPerfilModal?.modo === 'PRIVADO' ? (
                  detalle?.empresa_id ? (
                    <View
                      style={[
                        styles.visibilidadEmpresaChip,
                        {
                          backgroundColor: primaryColor + '14',
                          borderColor: primaryColor + '55',
                        },
                      ]}
                    >
                      <Ionicons name="business" size={13} color={primaryColor} />
                      <ThemedText
                        style={[styles.visibilidadEmpresaChipTxt, { color: primaryColor }]}
                        numberOfLines={1}
                      >
                        {crearPerfilModal.empresaNombre ||
                          detalle.empresa_nombre ||
                          'Empresa vinculada'}
                      </ThemedText>
                      <ThemedText
                        style={[styles.visibilidadEmpresaChipHint, { color: textMuted }]}
                      >
                        (empresa de esta propuesta)
                      </ThemedText>
                    </View>
                  ) : (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={(e) => {
                        e?.stopPropagation?.();
                        setEmpresaPickerTarget('crear-perfil');
                        setEmpresaModalOpen(true);
                      }}
                      style={[
                        styles.visibilidadPickEmpresa,
                        {
                          borderColor: crearPerfilModal.empresaId
                            ? primaryColor + '55'
                            : '#f59e0b',
                          backgroundColor: crearPerfilModal.empresaId
                            ? primaryColor + '10'
                            : '#fef3c7',
                        },
                      ]}
                    >
                      <Ionicons
                        name={crearPerfilModal.empresaId ? 'business' : 'alert-circle'}
                        size={14}
                        color={crearPerfilModal.empresaId ? primaryColor : '#b45309'}
                      />
                      <ThemedText
                        style={[
                          styles.visibilidadPickEmpresaTxt,
                          {
                            color: crearPerfilModal.empresaId ? primaryColor : '#b45309',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {crearPerfilModal.empresaId
                          ? crearPerfilModal.empresaNombre || 'Empresa seleccionada'
                          : 'Elegir empresa…'}
                      </ThemedText>
                      <Ionicons
                        name="chevron-forward"
                        size={12}
                        color={crearPerfilModal.empresaId ? primaryColor : '#b45309'}
                      />
                    </TouchableOpacity>
                  )
                ) : null}
              </View>
            </TouchableOpacity>

            {/* Opción PÚBLICO */}
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={busyKey?.startsWith('crear-')}
              onPress={() =>
                setCrearPerfilModal((prev) =>
                  prev ? { ...prev, modo: 'PUBLICO' } : prev
                )
              }
              style={[
                styles.visibilidadOption,
                {
                  borderColor:
                    crearPerfilModal?.modo === 'PUBLICO' ? primaryColor : borderSoft,
                  backgroundColor:
                    crearPerfilModal?.modo === 'PUBLICO'
                      ? primaryColor + '0d'
                      : (cardBackground as string),
                },
              ]}
            >
              <View
                style={[
                  styles.visibilidadRadio,
                  {
                    borderColor:
                      crearPerfilModal?.modo === 'PUBLICO' ? primaryColor : borderSoft,
                  },
                ]}
              >
                {crearPerfilModal?.modo === 'PUBLICO' ? (
                  <View style={[styles.visibilidadRadioDot, { backgroundColor: primaryColor }]} />
                ) : null}
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={styles.visibilidadTitleRow}>
                  <Ionicons name="earth-outline" size={15} color={textColor} />
                  <ThemedText style={styles.visibilidadTitle}>
                    Público (todas las empresas)
                  </ThemedText>
                </View>
                <ThemedText style={[styles.visibilidadHelp, { color: textMuted }]}>
                  Cualquier vendedor podrá usarlo en el catálogo general.
                </ThemedText>
              </View>
            </TouchableOpacity>

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={[styles.btnSecondary, { borderColor: borderSoft }]}
                onPress={() => setCrearPerfilModal(null)}
                disabled={busyKey?.startsWith('crear-')}
              >
                <ThemedText style={[styles.btnSecondaryText, { color: textMuted }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.btnPrimary,
                  {
                    backgroundColor: primaryColor,
                    opacity:
                      busyKey?.startsWith('crear-') ||
                      (crearPerfilModal?.modo === 'PRIVADO' && !crearPerfilModal.empresaId)
                        ? 0.5
                        : 1,
                  },
                ]}
                onPress={() => void confirmarCrearPerfil()}
                disabled={
                  busyKey?.startsWith('crear-') ||
                  (crearPerfilModal?.modo === 'PRIVADO' && !crearPerfilModal.empresaId)
                }
              >
                {busyKey?.startsWith('crear-') ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="checkmark-circle-outline" size={15} color="#fff" />
                )}
                <ThemedText style={styles.btnPrimaryText}>Crear perfil</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={modalPedido}
        transparent
        animationType="fade"
        onRequestClose={cerrarModalPedido}
      >
        <Pressable style={styles.modalBackdrop} onPress={cerrarModalPedido}>
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons
                  name={pedidoPendienteConfirm ? 'arrow-forward-circle-outline' : 'link-outline'}
                  size={22}
                  color={primaryColor}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  {pedidoPendienteConfirm ? 'Confirmar pedido' : 'Usar en un pedido'}
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  {pedidoPendienteConfirm
                    ? `Vas a crear una cotización en ${pedidoPendienteConfirm.numero_pedido} y te llevaremos a editarla.`
                    : 'Elige el pedido. Se crea una cotización nueva y te llevan a editarla. La plantilla queda disponible para otros pedidos.'}
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={cerrarModalPedido}
                disabled={attaching}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>

            {pedidoPendienteConfirm ? (
              <View style={styles.pedidoConfirmBox}>
                <View
                  style={[
                    styles.pedidoConfirmCard,
                    { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                  ]}
                >
                  <View style={[styles.pedidoIcon, { backgroundColor: primaryColor + '12' }]}>
                    <Ionicons name="cube-outline" size={18} color={primaryColor} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <ThemedText style={[styles.pedidoNum, { color: textColor }]} numberOfLines={1}>
                      {pedidoPendienteConfirm.numero_pedido}
                    </ThemedText>
                    <ThemedText
                      style={[styles.pedidoMeta, { color: textMuted }]}
                      numberOfLines={1}
                    >
                      {pedidoPendienteConfirm.empresa_nombre || 'Sin empresa'}
                    </ThemedText>
                  </View>
                </View>
                <View style={styles.pedidoConfirmBullets}>
                  <ThemedText style={[styles.pedidoConfirmBullet, { color: textMuted }]}>
                    • Se crea una cotización nueva en ese pedido
                  </ThemedText>
                  <ThemedText style={[styles.pedidoConfirmBullet, { color: textMuted }]}>
                    • Sales de Propuestas para editarla y enviarla
                  </ThemedText>
                  <ThemedText style={[styles.pedidoConfirmBullet, { color: textMuted }]}>
                    • La plantilla sigue disponible para otros pedidos
                  </ThemedText>
                </View>
                <View style={styles.pedidoConfirmActions}>
                  <TouchableOpacity
                    onPress={() => setPedidoPendienteConfirm(null)}
                    disabled={attaching}
                    style={[styles.btnSecondary, { borderColor: borderSoft, flex: 1 }]}
                  >
                    <ThemedText style={[styles.btnSecondaryText, { color: textMuted }]}>
                      Volver
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void handleAdjuntar(pedidoPendienteConfirm.id)}
                    disabled={attaching}
                    style={[styles.btnPrimary, { backgroundColor: primaryColor, flex: 1 }]}
                  >
                    {attaching ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
                    )}
                    <ThemedText style={styles.btnPrimaryText}>
                      {attaching ? 'Creando…' : 'Continuar'}
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <>
            <View
              style={[
                styles.pedidoSearchRow,
                { borderColor: borderSoft, backgroundColor: surfaceSubtle },
              ]}
            >
              <Ionicons name="search" size={17} color={textMuted as string} />
              <TextInput
                style={[styles.pedidoSearchInput, { color: textColor }]}
                placeholder="Buscar nº de pedido o empresa…"
                placeholderTextColor={(textMuted as string) + '99'}
                value={filtroPedidoModal}
                onChangeText={setFiltroPedidoModal}
                editable={!attaching}
              />
              {filtroPedidoModal ? (
                <TouchableOpacity onPress={() => setFiltroPedidoModal('')} hitSlop={6}>
                  <Ionicons name="close-circle" size={17} color={textMuted as string} />
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={() => void cargarPedidos()}
                  disabled={pedidosLoading || attaching}
                  hitSlop={6}
                >
                  {pedidosLoading ? (
                    <ActivityIndicator size="small" color={primaryColor} />
                  ) : (
                    <Ionicons name="refresh-outline" size={17} color={primaryColor} />
                  )}
                </TouchableOpacity>
              )}
            </View>

            {pedidosLoading && pedidos.length === 0 ? (
              <View style={styles.pedidoListEmpty}>
                <ActivityIndicator color={primaryColor} />
                <ThemedText style={[styles.pedidoEmptyTxt, { color: textMuted }]}>
                  Cargando pedidos…
                </ThemedText>
              </View>
            ) : pedidosDisponibles.length === 0 ? (
              <View style={styles.pedidoListEmpty}>
                <View style={[styles.pedidoEmptyIconWrap, { backgroundColor: surfaceSubtle }]}>
                  <Ionicons name="briefcase-outline" size={26} color={textMuted as string} />
                </View>
                <ThemedText style={[styles.pedidoEmptyTitle, { color: textColor }]}>
                  No hay pedidos disponibles
                </ThemedText>
                <ThemedText style={[styles.pedidoEmptyTxt, { color: textMuted }]}>
                  {filtroPedidoModal
                    ? 'Ningún pedido coincide con la búsqueda.'
                    : 'No hay pedidos en espera de cotización, o ya tienen cotización del vendedor.'}
                </ThemedText>
              </View>
            ) : (
              <ScrollView
                style={styles.pedidoScroll}
                contentContainerStyle={styles.pedidoScrollContent}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
              >
                {pedidosDisponibles.map((item) => {
                  const busy = attaching && pedidoAdjuntandoId === item.id;
                  const estadoLabel =
                    ESTADO_PEDIDO_LABEL[String(item.estado).toUpperCase()] || item.estado;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => pedirConfirmacionPedido(item)}
                      disabled={attaching}
                      style={[
                        styles.pedidoRow,
                        {
                          borderColor: busy ? primaryColor : borderSoft,
                          backgroundColor: busy ? primaryColor + '0c' : 'transparent',
                          opacity: attaching && !busy ? 0.45 : 1,
                        },
                      ]}
                      activeOpacity={0.72}
                    >
                      <View style={[styles.pedidoIcon, { backgroundColor: primaryColor + '12' }]}>
                        {busy ? (
                          <ActivityIndicator size="small" color={primaryColor} />
                        ) : (
                          <Ionicons name="cube-outline" size={18} color={primaryColor} />
                        )}
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <ThemedText style={[styles.pedidoNum, { color: textColor }]} numberOfLines={1}>
                          {item.numero_pedido}
                        </ThemedText>
                        <ThemedText
                          style={[styles.pedidoMeta, { color: textMuted }]}
                          numberOfLines={1}
                        >
                          {item.empresa_nombre || 'Sin empresa'}
                        </ThemedText>
                        <View
                          style={[
                            styles.pedidoEstadoChip,
                            { backgroundColor: primaryColor + '12' },
                          ]}
                        >
                          <ThemedText style={[styles.pedidoEstadoTxt, { color: primaryColor }]}>
                            {estadoLabel}
                          </ThemedText>
                        </View>
                      </View>
                      {busy ? (
                        <ThemedText style={[styles.pedidoAdjuntando, { color: primaryColor }]}>
                          Creando…
                        </ThemedText>
                      ) : (
                        <Ionicons name="chevron-forward" size={18} color={textMuted as string} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <PropuestaCatalogoBuscarModal
        visible={examenModal != null}
        onClose={() => setExamenModal(null)}
        mode="examen"
        hintNombre={examenHintNombre}
        buscar={buscarExamenes}
        onSelect={vincularExamen}
      />

      <PropuestaCatalogoBuscarModal
        visible={agregarExamenAPerfilIdx != null}
        onClose={() => setAgregarExamenAPerfilIdx(null)}
        mode="examen"
        titulo="Agregar examen al perfil"
        buscar={buscarExamenes}
        onSelect={handleAgregarExamenAPerfilDesdeCatalogo}
      />

      <PropuestaCatalogoBuscarModal
        visible={perfilModal != null}
        onClose={() => setPerfilModal(null)}
        mode="perfil"
        hintNombre={perfilHintNombre}
        titulo="Vincular a perfil existente"
        empresaId={detalle?.empresa_id ?? null}
        empresaNombre={detalle?.empresa_nombre ?? null}
        buscar={buscarPerfiles}
        onSelect={vincularPerfilExistente}
      />

      {/* Modal para renombrar un perfil ya existente */}
      <Modal
        visible={renombrarModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => setRenombrarModal(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setRenombrarModal(null)}>
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
                maxWidth: 520,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="create-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Renombrar perfil
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  Cambia el nombre con el que aparecerá en la cotización.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setRenombrarModal(null)}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.modalInput,
                { borderColor: borderSoft, color: textColor, backgroundColor: surfaceSubtle },
              ]}
              value={renombrarModal?.nombre ?? ''}
              onChangeText={(t) =>
                setRenombrarModal((prev) => (prev ? { ...prev, nombre: t } : prev))
              }
              placeholder="Nombre del perfil"
              placeholderTextColor={(textMuted as string) + '99'}
              autoFocus
              onSubmitEditing={() => {
                if (!renombrarModal) return;
                void handleRenombrarPerfil(renombrarModal.idx, renombrarModal.nombre);
                setRenombrarModal(null);
              }}
            />
            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                onPress={() => setRenombrarModal(null)}
                style={[styles.btnActionOutline, { borderColor: borderSoft }]}
              >
                <ThemedText style={[styles.btnActionOutlineTxt, { color: textMuted }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  if (!renombrarModal) return;
                  void handleRenombrarPerfil(renombrarModal.idx, renombrarModal.nombre);
                  setRenombrarModal(null);
                }}
                style={[styles.btnAction, { backgroundColor: primaryColor }]}
              >
                <Ionicons name="checkmark-outline" size={15} color="#fff" />
                <ThemedText style={styles.btnActionTxt}>Guardar</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: copiar perfil a otra variante EMO */}
      <Modal
        visible={duplicarVarianteModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDuplicarVarianteModal(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setDuplicarVarianteModal(null)}>
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
                maxWidth: 480,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {(() => {
              const src =
                duplicarVarianteModal != null
                  ? detalle?.items[duplicarVarianteModal.idx]
                  : null;
              const srcPerfil = src && esPerfil(src) ? src : null;
              const nombreKey = srcPerfil ? normNombrePerfil(srcPerfil.nombre_archivo) : '';
              const tiposUsados = new Set(
                (detalle?.items ?? [])
                  .filter(
                    (row): row is BorradorItemPerfil =>
                      esPerfil(row) && normNombrePerfil(row.nombre_archivo) === nombreKey
                  )
                  .map((row) => row.tipo_emo)
                  .filter(Boolean) as EmoTipo[]
              );
              const disponibles = TIPOS_EMO.filter((t) => !tiposUsados.has(t));
              return (
                <>
                  <View style={styles.modalHeader}>
                    <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                      <Ionicons name="copy-outline" size={22} color={primaryColor} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                        Copiar a otro tipo
                      </ThemedText>
                      <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                        {srcPerfil
                          ? `Copia los ${srcPerfil.examenes.length} exámenes de «${srcPerfil.nombre_archivo}» (${srcPerfil.tipo_emo || '—'}) y elige cómo guardarlo en la BD.`
                          : 'Elige tipo EMO y visibilidad al guardar.'}
                      </ThemedText>
                    </View>
                    <TouchableOpacity
                      onPress={() => setDuplicarVarianteModal(null)}
                      hitSlop={8}
                      style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
                    >
                      <Ionicons name="close" size={18} color={textMuted as string} />
                    </TouchableOpacity>
                  </View>
                  {disponibles.length === 0 ? (
                    <ThemedText style={[styles.itemHint, { color: textMuted, marginTop: 12 }]}>
                      Ya tienes todas las variantes EMO de este perfil en la propuesta.
                    </ThemedText>
                  ) : (
                    <View style={[styles.tipoRow, { marginTop: 12 }]}>
                      <ThemedText style={[styles.tipoLabel, { color: textMuted }]}>
                        Nuevo tipo EMO
                      </ThemedText>
                      <View style={styles.tipoChips}>
                        {disponibles.map((t) => {
                          const selected = duplicarVarianteModal?.tipo === t;
                          return (
                            <TouchableOpacity
                              key={t}
                              onPress={() =>
                                setDuplicarVarianteModal((prev) =>
                                  prev ? { ...prev, tipo: t } : prev
                                )
                              }
                              style={[
                                styles.tipoChip,
                                {
                                  borderColor: selected ? primaryColor : borderSoft,
                                  backgroundColor: selected
                                    ? `${primaryColor}14`
                                    : surfaceSubtle,
                                },
                              ]}
                            >
                              <ThemedText
                                style={[
                                  styles.tipoChipTxt,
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
                  )}

                  <ThemedText
                    style={[styles.tipoLabel, { color: textMuted, marginTop: 14 }]}
                  >
                    Al guardar en la base de datos
                  </ThemedText>
                  <TouchableOpacity
                    onPress={() =>
                      setDuplicarVarianteModal((prev) =>
                        prev ? { ...prev, modo: 'PRIVADO' } : prev
                      )
                    }
                    style={[
                      styles.visibilidadOption,
                      {
                        borderColor:
                          duplicarVarianteModal?.modo === 'PRIVADO' ? primaryColor : borderSoft,
                        backgroundColor:
                          duplicarVarianteModal?.modo === 'PRIVADO'
                            ? `${primaryColor}10`
                            : surfaceSubtle,
                        marginTop: 8,
                      },
                    ]}
                    activeOpacity={0.75}
                  >
                    <View
                      style={[
                        styles.visibilidadRadio,
                        {
                          borderColor:
                            duplicarVarianteModal?.modo === 'PRIVADO' ? primaryColor : borderSoft,
                        },
                      ]}
                    >
                      {duplicarVarianteModal?.modo === 'PRIVADO' ? (
                        <View style={[styles.visibilidadRadioDot, { backgroundColor: primaryColor }]} />
                      ) : null}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={styles.visibilidadTitleRow}>
                        <Ionicons name="lock-closed-outline" size={14} color={primaryColor} />
                        <ThemedText style={styles.visibilidadTitle}>Privado</ThemedText>
                      </View>
                      <ThemedText style={[styles.visibilidadHelp, { color: textMuted }]}>
                        Solo para esta empresa.
                      </ThemedText>
                      {duplicarVarianteModal?.modo === 'PRIVADO' ? (
                        detalle?.empresa_id ? (
                          <View
                            style={[
                              styles.visibilidadEmpresaChip,
                              { borderColor: `${primaryColor}40`, backgroundColor: `${primaryColor}0A` },
                            ]}
                          >
                            <ThemedText
                              style={[styles.visibilidadEmpresaChipTxt, { color: primaryColor }]}
                              numberOfLines={1}
                            >
                              {duplicarVarianteModal.empresaNombre ||
                                detalle.empresa_nombre ||
                                'Empresa de la propuesta'}
                            </ThemedText>
                          </View>
                        ) : (
                          <TouchableOpacity
                            onPress={(e) => {
                              // Evita que el press active solo el radio «Privado».
                              e?.stopPropagation?.();
                              setEmpresaPickerTarget('duplicar-variante');
                              setEmpresaModalOpen(true);
                            }}
                            style={[
                              styles.visibilidadPickEmpresa,
                              {
                                borderColor: duplicarVarianteModal.empresaId
                                  ? primaryColor
                                  : '#f59e0b',
                                backgroundColor: duplicarVarianteModal.empresaId
                                  ? `${primaryColor}10`
                                  : '#fffbeb',
                              },
                            ]}
                          >
                            <Ionicons
                              name={duplicarVarianteModal.empresaId ? 'business' : 'alert-circle'}
                              size={14}
                              color={duplicarVarianteModal.empresaId ? primaryColor : '#b45309'}
                            />
                            <ThemedText
                              style={[
                                styles.visibilidadPickEmpresaTxt,
                                {
                                  color: duplicarVarianteModal.empresaId
                                    ? primaryColor
                                    : '#b45309',
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {duplicarVarianteModal.empresaId
                                ? duplicarVarianteModal.empresaNombre || 'Empresa seleccionada'
                                : 'Elegir empresa'}
                            </ThemedText>
                          </TouchableOpacity>
                        )
                      ) : null}
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      setDuplicarVarianteModal((prev) =>
                        prev ? { ...prev, modo: 'PUBLICO' } : prev
                      )
                    }
                    style={[
                      styles.visibilidadOption,
                      {
                        borderColor:
                          duplicarVarianteModal?.modo === 'PUBLICO' ? primaryColor : borderSoft,
                        backgroundColor:
                          duplicarVarianteModal?.modo === 'PUBLICO'
                            ? `${primaryColor}10`
                            : surfaceSubtle,
                        marginTop: 8,
                      },
                    ]}
                    activeOpacity={0.75}
                  >
                    <View
                      style={[
                        styles.visibilidadRadio,
                        {
                          borderColor:
                            duplicarVarianteModal?.modo === 'PUBLICO' ? primaryColor : borderSoft,
                        },
                      ]}
                    >
                      {duplicarVarianteModal?.modo === 'PUBLICO' ? (
                        <View style={[styles.visibilidadRadioDot, { backgroundColor: primaryColor }]} />
                      ) : null}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={styles.visibilidadTitleRow}>
                        <Ionicons name="globe-outline" size={14} color={primaryColor} />
                        <ThemedText style={styles.visibilidadTitle}>Público</ThemedText>
                      </View>
                      <ThemedText style={[styles.visibilidadHelp, { color: textMuted }]}>
                        Disponible para todas las empresas.
                      </ThemedText>
                    </View>
                  </TouchableOpacity>

                  <View style={styles.modalActionsRow}>
                    {(() => {
                      const canSubmit =
                        disponibles.length > 0 &&
                        !!duplicarVarianteModal?.tipo &&
                        !(
                          duplicarVarianteModal.modo === 'PRIVADO' &&
                          !duplicarVarianteModal.empresaId
                        );
                      const duplicando =
                        busyKey === 'duplicar-variante' || !!busyKey?.startsWith('crear-');
                      return (
                        <>
                          <TouchableOpacity
                            onPress={() => setDuplicarVarianteModal(null)}
                            disabled={duplicando}
                            style={[styles.btnActionOutline, { borderColor: borderSoft }]}
                          >
                            <ThemedText style={[styles.btnActionOutlineTxt, { color: textMuted }]}>
                              Cancelar
                            </ThemedText>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => {
                              if (!duplicarVarianteModal?.tipo) {
                                appAlert('Tipo requerido', 'Elige el tipo EMO de la nueva variante.');
                                return;
                              }
                              if (
                                duplicarVarianteModal.modo === 'PRIVADO' &&
                                !duplicarVarianteModal.empresaId
                              ) {
                                appAlert(
                                  'Falta la empresa',
                                  'Elige la empresa para el perfil privado.'
                                );
                                return;
                              }
                              const { idx, tipo, modo, empresaId, empresaNombre } =
                                duplicarVarianteModal;
                              void (async () => {
                                setBusyKey('duplicar-variante');
                                try {
                                  await handleDuplicarVarianteEmo(idx, tipo!, {
                                    modo,
                                    empresaId,
                                    empresaNombre,
                                  });
                                  setDuplicarVarianteModal(null);
                                } catch (e) {
                                  appAlert(
                                    'Error',
                                    e instanceof Error ? e.message : 'No se pudo copiar el perfil'
                                  );
                                } finally {
                                  setBusyKey(null);
                                }
                              })();
                            }}
                            disabled={!canSubmit || duplicando}
                            style={[
                              styles.btnAction,
                              {
                                backgroundColor: canSubmit && !duplicando ? primaryColor : '#94a3b8',
                                opacity: duplicando ? 0.85 : 1,
                              },
                            ]}
                          >
                            {duplicando ? (
                              <ActivityIndicator size="small" color="#fff" />
                            ) : (
                              <Ionicons name="copy-outline" size={15} color="#fff" />
                            )}
                            <ThemedText style={styles.btnActionTxt}>
                              {duplicando ? 'Guardando…' : 'Crear y guardar'}
                            </ThemedText>
                          </TouchableOpacity>
                        </>
                      );
                    })()}
                  </View>
                </>
              );
            })()}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Chooser: agregar examen desde catálogo vs desde cero */}
      <Modal
        visible={agregarExamenChooserIdx != null}
        transparent
        animationType="fade"
        onRequestClose={() => setAgregarExamenChooserIdx(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setAgregarExamenChooserIdx(null)}
        >
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
                maxWidth: 420,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="flask-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Agregar examen
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  Elige cómo quieres añadirlo a este perfil.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setAgregarExamenChooserIdx(null)}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>
            <View style={styles.chooserOptions}>
              <TouchableOpacity
                onPress={() => {
                  const idx = agregarExamenChooserIdx;
                  setAgregarExamenChooserIdx(null);
                  if (idx != null) setAgregarExamenAPerfilIdx(idx);
                }}
                style={[
                  styles.chooserOption,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                ]}
                activeOpacity={0.75}
              >
                <View style={[styles.chooserOptionIcon, { backgroundColor: `${primaryColor}14` }]}>
                  <Ionicons name="library-outline" size={20} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.chooserOptionTitle, { color: textColor }]}>
                    Desde catálogo
                  </ThemedText>
                  <ThemedText style={[styles.chooserOptionHelp, { color: textMuted }]}>
                    Buscar un examen ya existente en la BD.
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={textMuted as string} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const idx = agregarExamenChooserIdx;
                  setAgregarExamenChooserIdx(null);
                  if (idx != null) void abrirCrearExamenEnPerfil(idx);
                }}
                style={[
                  styles.chooserOption,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                ]}
                activeOpacity={0.75}
              >
                <View style={[styles.chooserOptionIcon, { backgroundColor: `${primaryColor}14` }]}>
                  <Ionicons name="create-outline" size={20} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.chooserOptionTitle, { color: textColor }]}>
                    Desde cero
                  </ThemedText>
                  <ThemedText style={[styles.chooserOptionHelp, { color: textMuted }]}>
                    Crear un examen nuevo en la base de datos.
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Chooser: crear nuevo vs desde catálogo */}
      <Modal
        visible={agregarChooserOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAgregarChooserOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setAgregarChooserOpen(false)}>
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
                maxWidth: 420,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="albums-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Agregar perfil
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  Elige cómo quieres añadirlo a esta propuesta.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setAgregarChooserOpen(false)}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>
            <View style={styles.chooserOptions}>
              <TouchableOpacity
                onPress={() => {
                  setAgregarChooserOpen(false);
                  setAgregarModal({ nombre: '', tipo: null });
                }}
                style={[
                  styles.chooserOption,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                ]}
                activeOpacity={0.75}
              >
                <View style={[styles.chooserOptionIcon, { backgroundColor: `${primaryColor}14` }]}>
                  <Ionicons name="create-outline" size={20} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.chooserOptionTitle, { color: textColor }]}>
                    Crear nuevo
                  </ThemedText>
                  <ThemedText style={[styles.chooserOptionHelp, { color: textMuted }]}>
                    Nombre y tipo EMO; luego agregas exámenes.
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={textMuted as string} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setAgregarChooserOpen(false);
                  setAgregarDesdeCatalogoOpen(true);
                }}
                style={[
                  styles.chooserOption,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                ]}
                activeOpacity={0.75}
              >
                <View style={[styles.chooserOptionIcon, { backgroundColor: `${primaryColor}14` }]}>
                  <Ionicons name="library-outline" size={20} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.chooserOptionTitle, { color: textColor }]}>
                    Desde catálogo
                  </ThemedText>
                  <ThemedText style={[styles.chooserOptionHelp, { color: textMuted }]}>
                    Perfil ya existente en la base de datos.
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <PropuestaCatalogoBuscarModal
        visible={agregarDesdeCatalogoOpen}
        onClose={() => setAgregarDesdeCatalogoOpen(false)}
        mode="perfil"
        titulo="Agregar perfil del catálogo"
        mostrarFiltroTipoEmo
        empresaId={detalle?.empresa_id ?? null}
        empresaNombre={detalle?.empresa_nombre ?? null}
        perfilYaEnPropuesta={perfilYaEnPropuesta}
        buscar={buscarPerfiles}
        onSelect={async (hit) => {
          const tipoRaw = String(hit.tipo_emo || '').toUpperCase();
          const tipo = (TIPOS_EMO as readonly string[]).includes(tipoRaw)
            ? (tipoRaw as EmoTipo)
            : null;
          if (!tipo) {
            Alert.alert(
              'Tipo EMO requerido',
              'Filtra por un tipo EMO o elige el tipo del perfil antes de agregarlo.'
            );
            throw new Error('tipo_emo_requerido');
          }
          setBusyKey('add-cat');
          try {
            await agregarPerfilDesdeCatalogo(hit, tipo);
          } catch (e) {
            if (e instanceof Error && e.message === 'perfil_sin_examenes') throw e;
            Alert.alert(
              'Error',
              e instanceof Error ? e.message : 'No se pudo agregar el perfil'
            );
            throw e instanceof Error ? e : new Error('No se pudo agregar el perfil');
          } finally {
            setBusyKey(null);
          }
        }}
      />

      {/* Modal para agregar un perfil nuevo */}
      <Modal
        visible={agregarModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => setAgregarModal(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setAgregarModal(null)}>
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
                maxWidth: 520,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Crear perfil nuevo
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  Empieza con nombre y tipo EMO. Después agrega exámenes del catálogo o créalos
                  nuevos (con categoría) y, cuando esté listo, guárdalo en la BD.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setAgregarModal(null)}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.modalInput,
                { borderColor: borderSoft, color: textColor, backgroundColor: surfaceSubtle },
              ]}
              value={agregarModal?.nombre ?? ''}
              onChangeText={(t) =>
                setAgregarModal((prev) => (prev ? { ...prev, nombre: t } : prev))
              }
              placeholder="Nombre del perfil (p. ej. PERFIL ADMINISTRATIVO)"
              placeholderTextColor={(textMuted as string) + '99'}
              autoFocus
            />
            <View style={styles.tipoRow}>
              <ThemedText style={[styles.tipoLabel, { color: textMuted }]}>Tipo EMO</ThemedText>
              <View style={styles.tipoChips}>
                {TIPOS_EMO.map((t) => {
                  const selected = agregarModal?.tipo === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      onPress={() =>
                        setAgregarModal((prev) =>
                          prev ? { ...prev, tipo: prev.tipo === t ? null : t } : prev
                        )
                      }
                      style={[
                        styles.tipoChip,
                        {
                          borderColor: selected ? primaryColor : borderSoft,
                          backgroundColor: selected ? `${primaryColor}14` : surfaceSubtle,
                        },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.tipoChipTxt,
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
            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                onPress={() => setAgregarModal(null)}
                style={[styles.btnActionOutline, { borderColor: borderSoft }]}
              >
                <ThemedText style={[styles.btnActionOutlineTxt, { color: textMuted }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  if (!agregarModal) return;
                  void (async () => {
                    const ok = await handleAgregarPerfil(agregarModal.nombre, agregarModal.tipo);
                    if (ok) setAgregarModal(null);
                  })();
                }}
                style={[styles.btnAction, { backgroundColor: primaryColor }]}
              >
                <Ionicons name="add-outline" size={15} color="#fff" />
                <ThemedText style={styles.btnActionTxt}>Crear</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={crearExamenEnPerfil != null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (busyKey?.startsWith('crear-ex-')) return;
          setCategoriaDropdownOpen(false);
          setCrearExamenEnPerfil(null);
        }}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            if (busyKey?.startsWith('crear-ex-')) return;
            if (categoriaDropdownOpen) {
              setCategoriaDropdownOpen(false);
              return;
            }
            setCrearExamenEnPerfil(null);
          }}
        >
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
                maxWidth: 520,
                overflow: 'visible',
              },
            ]}
            onPress={(e) => {
              e.stopPropagation();
              if (categoriaDropdownOpen) setCategoriaDropdownOpen(false);
            }}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="flask-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Crear examen nuevo
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  Se guarda en el catálogo con su categoría y se agrega a este perfil.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setCategoriaDropdownOpen(false);
                  setCrearExamenEnPerfil(null);
                }}
                hitSlop={8}
                disabled={Boolean(busyKey?.startsWith('crear-ex-'))}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={18} color={textMuted as string} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.modalInput,
                { borderColor: borderSoft, color: textColor, backgroundColor: surfaceSubtle },
              ]}
              value={crearExamenEnPerfil?.nombre ?? ''}
              onChangeText={(t) =>
                setCrearExamenEnPerfil((prev) => (prev ? { ...prev, nombre: t } : prev))
              }
              placeholder="Nombre del examen (p. ej. Hemoglobina glicosilada)"
              placeholderTextColor={(textMuted as string) + '99'}
              autoFocus
            />
            <View style={styles.catDropdownWrap}>
              <ThemedText style={[styles.tipoLabel, { color: textMuted }]}>Categoría</ThemedText>
              {cargandoCategorias ? (
                <ActivityIndicator size="small" color={primaryColor} style={{ alignSelf: 'flex-start' }} />
              ) : categoriasCatalogo.length > 0 ? (
                <View style={styles.catDropdownAnchor}>
                  <TouchableOpacity
                    onPress={(e) => {
                      e.stopPropagation();
                      setCategoriaDropdownOpen((o) => !o);
                    }}
                    style={[
                      styles.catDropdownTrigger,
                      {
                        borderColor: categoriaDropdownOpen ? primaryColor : borderSoft,
                        backgroundColor: surfaceSubtle,
                      },
                    ]}
                    activeOpacity={0.75}
                  >
                    <ThemedText
                      style={[
                        styles.catDropdownTriggerTxt,
                        {
                          color: (crearExamenEnPerfil?.categoria ?? '').trim()
                            ? textColor
                            : textMuted,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {(crearExamenEnPerfil?.categoria ?? '').trim() || 'Elegir categoría'}
                    </ThemedText>
                    <Ionicons
                      name={categoriaDropdownOpen ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={textMuted as string}
                    />
                  </TouchableOpacity>
                  {categoriaDropdownOpen ? (
                    <View
                      style={[
                        styles.catDropdownMenu,
                        {
                          borderColor: borderSoft,
                          backgroundColor: cardBackground,
                          shadowColor: '#0f172a',
                        },
                      ]}
                    >
                      <ScrollView
                        style={styles.catDropdownScroll}
                        nestedScrollEnabled
                        keyboardShouldPersistTaps="handled"
                      >
                        {categoriasCatalogo.map((cat) => {
                          const selected =
                            (crearExamenEnPerfil?.categoria ?? '').trim().toLowerCase() ===
                            cat.trim().toLowerCase();
                          return (
                            <TouchableOpacity
                              key={cat}
                              onPress={(e) => {
                                e.stopPropagation();
                                setCrearExamenEnPerfil((prev) =>
                                  prev ? { ...prev, categoria: cat } : prev
                                );
                                setCategoriaDropdownOpen(false);
                              }}
                              style={[
                                styles.catDropdownItem,
                                selected
                                  ? { backgroundColor: `${primaryColor}12` }
                                  : null,
                              ]}
                            >
                              <ThemedText
                                style={[
                                  styles.catDropdownItemTxt,
                                  { color: selected ? primaryColor : textColor },
                                ]}
                                numberOfLines={1}
                              >
                                {cat}
                              </ThemedText>
                              {selected ? (
                                <Ionicons name="checkmark" size={16} color={primaryColor} />
                              ) : null}
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  ) : null}
                </View>
              ) : (
                <TextInput
                  style={[
                    styles.modalInput,
                    { borderColor: borderSoft, color: textColor, backgroundColor: surfaceSubtle },
                  ]}
                  value={crearExamenEnPerfil?.categoria ?? ''}
                  onChangeText={(t) =>
                    setCrearExamenEnPerfil((prev) => (prev ? { ...prev, categoria: t } : prev))
                  }
                  placeholder="Escribe la categoría (p. ej. Laboratorio)"
                  placeholderTextColor={(textMuted as string) + '99'}
                />
              )}
            </View>
            <TextInput
              style={[
                styles.modalInput,
                { borderColor: borderSoft, color: textColor, backgroundColor: surfaceSubtle },
              ]}
              value={crearExamenEnPerfil?.precio ?? ''}
              onChangeText={(t) =>
                setCrearExamenEnPerfil((prev) =>
                  prev ? { ...prev, precio: t.replace(/[^\d.,]/g, '') } : prev
                )
              }
              placeholder="Precio (opcional)"
              placeholderTextColor={(textMuted as string) + '99'}
              keyboardType={Platform.OS === 'ios' ? 'decimal-pad' : 'numeric'}
            />
            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                onPress={() => {
                  setCategoriaDropdownOpen(false);
                  setCrearExamenEnPerfil(null);
                }}
                disabled={Boolean(busyKey?.startsWith('crear-ex-'))}
                style={[styles.btnActionOutline, { borderColor: borderSoft }]}
              >
                <ThemedText style={[styles.btnActionOutlineTxt, { color: textMuted }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleCrearExamenNuevoEnPerfil()}
                disabled={Boolean(busyKey?.startsWith('crear-ex-'))}
                style={[
                  styles.btnAction,
                  {
                    backgroundColor: primaryColor,
                    opacity: busyKey?.startsWith('crear-ex-') ? 0.7 : 1,
                  },
                ]}
              >
                {busyKey?.startsWith('crear-ex-') ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="checkmark-outline" size={15} color="#fff" />
                )}
                <ThemedText style={styles.btnActionTxt}>Crear y agregar</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <PerfilCondicionalesModal
        visible={condicionesModalIdx != null}
        onClose={() => setCondicionesModalIdx(null)}
        perfilNombre={
          condicionesModalIdx != null &&
          detalle?.items[condicionesModalIdx] &&
          esPerfil(detalle.items[condicionesModalIdx])
            ? (detalle.items[condicionesModalIdx] as BorradorItemPerfil).nombre_archivo
            : 'Perfil'
        }
        tipoEmo={
          condicionesModalIdx != null &&
          detalle?.items[condicionesModalIdx] &&
          esPerfil(detalle.items[condicionesModalIdx])
            ? (detalle.items[condicionesModalIdx] as BorradorItemPerfil).tipo_emo
            : null
        }
        value={
          condicionesModalIdx != null &&
          detalle?.items[condicionesModalIdx] &&
          esPerfil(detalle.items[condicionesModalIdx])
            ? (detalle.items[condicionesModalIdx] as BorradorItemPerfil).condiciones
            : null
        }
        contexto="esta propuesta"
        onSave={(next) => {
          if (condicionesModalIdx == null) return;
          void handleGuardarCondicionesPerfil(condicionesModalIdx, next);
        }}
      />

      {/* Debe ir al final: si se abre desde otro Modal (p. ej. «Copiar a otro tipo»),
          en web el último Modal del árbol queda encima. */}
      <EmpresaPickerModal
        visible={empresaModalOpen}
        currentEmpresaId={
          empresaPickerTarget === 'crear-perfil'
            ? crearPerfilModal?.empresaId ?? null
            : empresaPickerTarget === 'duplicar-variante'
              ? duplicarVarianteModal?.empresaId ?? null
              : detalle?.empresa_id ?? null
        }
        subtitulo={
          empresaPickerTarget === 'crear-perfil'
            ? `Perfil «${crearPerfilModal?.nombre ?? ''}»`
            : empresaPickerTarget === 'duplicar-variante'
              ? 'Copia de perfil'
              : detalle?.nombre_archivo
        }
        title={
          empresaPickerTarget === 'crear-perfil' || empresaPickerTarget === 'duplicar-variante'
            ? 'Empresa dueña del perfil'
            : 'Asignar empresa'
        }
        onClose={() => {
          setEmpresaModalOpen(false);
          setEmpresaPickerTarget('propuesta');
        }}
        onSelect={async (empresa) => {
          if (empresaPickerTarget === 'crear-perfil') {
            setCrearPerfilModal((prev) =>
              prev
                ? {
                    ...prev,
                    empresaId: empresa?.id ?? null,
                    empresaNombre: empresa?.razon_social ?? null,
                  }
                : prev
            );
            setEmpresaModalOpen(false);
            setEmpresaPickerTarget('propuesta');
            return;
          }
          if (empresaPickerTarget === 'duplicar-variante') {
            setDuplicarVarianteModal((prev) =>
              prev
                ? {
                    ...prev,
                    empresaId: empresa?.id ?? null,
                    empresaNombre: empresa?.razon_social ?? null,
                  }
                : prev
            );
            setEmpresaModalOpen(false);
            setEmpresaPickerTarget('propuesta');
            return;
          }
          if (!brdId) return;
          try {
            await asignarEmpresa(brdId, {
              empresa_id: empresa?.id ?? null,
              empresa_nombre: empresa?.razon_social ?? null,
              empresa_ruc: empresa?.ruc ?? null,
            });
            setDetalle((prev) =>
              prev
                ? {
                    ...prev,
                    empresa_id: empresa?.id ?? null,
                    empresa_nombre: empresa?.razon_social ?? null,
                    empresa_ruc: empresa?.ruc ?? null,
                  }
                : prev
            );
            setEmpresaModalOpen(false);
          } catch (e) {
            Alert.alert(
              'Error',
              e instanceof Error ? e.message : 'No se pudo asignar la empresa.'
            );
          }
        }}
      />
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingBottom: 40, gap: 14 },
  center: { padding: 28, alignItems: 'center' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorText: { flex: 1, color: '#dc2626', fontSize: 13 },
  retryBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  retryBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  headerCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fileIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerNombre: { fontSize: 16, fontWeight: '700', lineHeight: 21 },
  headerMeta: { fontSize: 12 },
  estadoGlobal: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  estadoGlobalTxt: { flex: 1, fontSize: 12.5, lineHeight: 17 },
  contadoresRow: { flexDirection: 'row', gap: 10 },
  contadorBox: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  contadorTitulo: { fontSize: 11, fontWeight: '600' },
  contadorValor: { fontSize: 22, fontWeight: '800', marginTop: 2 },
  contadorDen: { fontSize: 14, fontWeight: '600' },
  adjuntarHint: { fontSize: 11.5, lineHeight: 15 },
  headerAccionesRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  btnPrimaryText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  btnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnSecondaryText: { fontSize: 12, fontWeight: '600' },
  section: { gap: 12 },
  sectionTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2, opacity: 0.85 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitleMain: { fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
  sectionCountPill: {
    minWidth: 24,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    alignItems: 'center',
  },
  sectionCountTxt: { fontSize: 12, fontWeight: '800' },
  sectionHelp: { fontSize: 12, lineHeight: 16 },
  sectionList: { gap: 10 },
  addPerfilFab: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emptyPerfilesBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  emptyPerfilesTxt: { fontSize: 13, lineHeight: 18, textAlign: 'center', maxWidth: 280 },
  perfilCard: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  perfilCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  perfilCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  perfilCardTitle: { fontSize: 14.5, fontWeight: '700', lineHeight: 19, flexShrink: 1 },
  perfilCardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  perfilCardActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  perfilExpanded: {
    gap: 0,
  },
  perfilSubheader: {
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  perfilSubheaderInfo: {
    gap: 8,
  },
  perfilSubheaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  perfilSubLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
    flexShrink: 0,
  },
  condicionesTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    maxWidth: '72%',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  condicionesChipsInline: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 4,
  },
  condicionMiniChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  condicionMiniChipTxt: { fontSize: 10, fontWeight: '800' },
  condicionesEmptyTxt: { fontSize: 12, fontWeight: '600' },
  perfilSubheaderActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  perfilActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  perfilActionChipPrimary: {
    borderWidth: 1,
  },
  perfilActionChipTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  perfilCuerpo: {
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  perfilCuerpoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  iconBtnQuiet: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  examenesList: { gap: 8, paddingTop: 2 },
  catDropdownWrap: {
    gap: 6,
    zIndex: 20,
    ...Platform.select({
      web: { position: 'relative' as const },
      default: {},
    }),
  },
  catDropdownAnchor: {
    position: 'relative',
    zIndex: 21,
  },
  catDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  catDropdownTriggerTxt: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  catDropdownMenu: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '100%',
    marginTop: 4,
    borderRadius: 12,
    borderWidth: 1,
    zIndex: 40,
    elevation: 12,
    ...Platform.select({
      web: {
        boxShadow: '0 12px 28px rgba(15, 23, 42, 0.18)',
      } as object,
      default: {
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.18,
        shadowRadius: 16,
      },
    }),
  },
  catDropdownScroll: {
    maxHeight: 200,
  },
  catDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  catDropdownItemTxt: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
  },
  chooserOptions: { marginTop: 12, gap: 8 },
  chooserOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  chooserOptionIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chooserOptionTitle: { fontSize: 14, fontWeight: '700' },
  chooserOptionHelp: { fontSize: 12, lineHeight: 16, marginTop: 2 },
  perfilNombreGrupo: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 8,
    gap: 8,
  },
  perfilNombreGrupoHeader: {
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 2,
    gap: 6,
  },
  perfilNombreGrupoTitulo: { fontSize: 15, fontWeight: '800' },
  perfilNombreGrupoChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  emptyAdicionalesBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  emptyAdicionalesTxt: { flex: 1, fontSize: 12, lineHeight: 17 },
  addExamenFab: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalInput: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  modalActionsRow: {
    marginTop: 14,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  crearPerfilCard: {
    maxWidth: 520,
    gap: 12,
  },
  crearPerfilAvisoSuave: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 6,
    fontWeight: '600',
  },
  crearPerfilResumen: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  crearPerfilResumenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    justifyContent: 'space-between',
  },
  crearPerfilLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  crearPerfilValue: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
  crearPerfilBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  crearPerfilBadgeTxt: {
    fontSize: 11,
    fontWeight: '700',
  },
  crearPerfilSectionTitle: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '800',
  },
  visibilidadOption: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  visibilidadRadio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  visibilidadRadioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  visibilidadTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  visibilidadTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  visibilidadHelp: {
    fontSize: 12,
    lineHeight: 16,
  },
  visibilidadEmpresaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  visibilidadEmpresaChipTxt: {
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 200,
  },
  visibilidadEmpresaChipHint: {
    fontSize: 10.5,
    fontStyle: 'italic',
  },
  visibilidadPickEmpresa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  visibilidadPickEmpresaTxt: {
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 220,
  },
  emptyBox: {
    padding: 16,
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  emptyText: { fontSize: 12, textAlign: 'center' },
  itemCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  itemHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  iconBubble: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  itemTitle: { fontSize: 14, fontWeight: '700', lineHeight: 18, flexShrink: 1 },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  tipoEmoBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  tipoEmoBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 10, fontWeight: '700' },
  itemMeta: { fontSize: 11.5 },
  itemHint: { fontSize: 11.5, lineHeight: 15 },
  tipoRow: { gap: 6 },
  tipoLabel: { fontSize: 11, fontWeight: '600' },
  tipoChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tipoChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  tipoChipTxt: { fontSize: 11, fontWeight: '700' },
  accionesPerfil: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btnAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
  },
  btnActionTxt: { color: '#fff', fontSize: 12, fontWeight: '700' },
  btnActionOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnActionOutlineTxt: { fontSize: 12, fontWeight: '700' },
  examenesBox: { padding: 8, borderRadius: 10, gap: 8 },
  examenRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  examenRowIcon: { flexShrink: 0 },
  examenRowMain: { flex: 1, gap: 2, minWidth: 0 },
  examenRowTrailing: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  examenBuscarCol: { width: 78, alignItems: 'flex-end', justifyContent: 'center' },
  examenPrecioCol: { width: 108, flexShrink: 0 },
  examenTrashBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  examenTxt: { fontSize: 12.5, lineHeight: 16 },
  examenSub: { fontSize: 10.5 },
  precioPerfilRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  precioBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: Platform.OS === 'web' ? 6 : 4,
    width: 108,
    flexShrink: 0,
  },
  precioBoxReadonly: {
    opacity: 0.95,
  },
  precioPrefix: { fontSize: 12, fontWeight: '600', marginRight: 4 },
  precioReadonlyVal: { fontSize: 13, fontWeight: '800' },
  precioInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    padding: 0,
    minWidth: 48,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  linkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  linkChipTxt: { fontSize: 11, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 14,
    maxHeight: '82%',
    ...Platform.select({
      web: {
        boxShadow: '0 24px 48px rgba(15, 23, 42, 0.18)',
      } as object,
      default: {
        elevation: 10,
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.2,
        shadowRadius: 24,
      },
    }),
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  modalHeroIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  modalHelp: { fontSize: 12.5, lineHeight: 17, marginTop: 3 },
  modalCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pedidoSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 10 : 8,
  },
  pedidoSearchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  pedidoScroll: { flexGrow: 0, maxHeight: 340 },
  pedidoScrollContent: { gap: 8, paddingBottom: 2 },
  pedidoListEmpty: {
    alignItems: 'center',
    paddingVertical: 32,
    gap: 8,
  },
  pedidoEmptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  pedidoEmptyTitle: { fontSize: 14.5, fontWeight: '700' },
  pedidoEmptyTxt: { fontSize: 12.5, textAlign: 'center', lineHeight: 17, maxWidth: 280 },
  pedidoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  pedidoIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pedidoNum: { fontSize: 14.5, fontWeight: '800', letterSpacing: -0.2 },
  pedidoMeta: { fontSize: 12, lineHeight: 15 },
  pedidoEstadoChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 1,
  },
  pedidoEstadoTxt: { fontSize: 10.5, fontWeight: '700' },
  pedidoAdjuntando: { fontSize: 11, fontWeight: '700' },
  pedidoConfirmBox: { gap: 14, paddingTop: 4 },
  pedidoConfirmCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pedidoConfirmBullets: { gap: 6, paddingHorizontal: 4 },
  pedidoConfirmBullet: { fontSize: 12.5, lineHeight: 17 },
  pedidoConfirmActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  propuestaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  propuestaFooterHint: { flex: 1, fontSize: 12, fontWeight: '600' },
  propuestaFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
    minWidth: 130,
  },
  propuestaFooterBtnTxt: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
