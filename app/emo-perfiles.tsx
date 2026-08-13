import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  Alert,
  ActivityIndicator,
  InteractionManager,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useUser } from '@/contexts/UserContext';
import { useVentasContext } from '@/contexts/VentasContext';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useEmoPerfiles, type EmoPerfilConExamenes, type EmoTipo } from '@/hooks/useEmoPerfiles';
import { useProtocoloImporter } from '@/hooks/useProtocoloImporter';
import { EmoVisibilidadModal } from '@/components/emo/EmoVisibilidadModal';
import { getMem, hydrateFromDisk, setEntry, isFresh, invalidate, invalidateByPrefix } from '@/lib/dataCache';

/** Clave de caché de la lista completa de perfiles EMO (sin filtro). */
const CACHE_KEY_PERFILES = 'emo:perfiles:all';
const FRESHNESS_MS = 60_000;

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

/** Pestañas de tipo en listado (incluye perfiles sin tipo EMO estándar). */
type TipoEmoFiltro = EmoTipo | 'OTROS';

const TIPOS_EMO_FILTRO: TipoEmoFiltro[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA', 'OTROS'];

function tipoEmoParaCrearPerfil(tipo: TipoEmoFiltro): EmoTipo {
  return tipo === 'OTROS' ? 'PREOC' : tipo;
}

type VisibilidadFiltro = 'TODOS' | 'GLOBAL' | 'PRIVADO';

const VISIBILIDAD_FILTROS: { id: VisibilidadFiltro; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'TODOS', label: 'Todos', icon: 'layers-outline' },
  { id: 'GLOBAL', label: 'Globales', icon: 'earth-outline' },
  { id: 'PRIVADO', label: 'Privados', icon: 'lock-closed-outline' },
];

function normalizeInput(s: string) {
  return (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isPerfilNoEncontradoError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const m = err.message.toLowerCase();
  return m.includes('no encontrado') || m.includes('not found') || m.includes('error 404');
}

/** Sufijo numérico de colisión al persistir: «… (OTROS) (2)». */
const SUFIJO_NUMERICO_COLISION_RE = /\s*\(\d+\)\s*$/;

/** Tipo EMO estándar al final del nombre (puede ir antes de «(2)»). */
const SUFIJO_TIPO_EMO_STD_RE = /\((PREOC|ANUAL|RETIRO|VISITA)\)\s*$/i;

/** `true` si el nombre trae explícitamente el marcador `(OTROS)` (en cualquier posición). */
function nombreEsOtrosExplicito(nombre: string): boolean {
  return /\(OTROS\)/i.test(String(nombre || ''));
}

/** Quita sufijos de persistencia (tipo, OTROS, colisión numérica). */
function nombreSinSufijosPersistencia(nombre: string): string {
  let s = String(nombre || '').trim();
  s = s.replace(SUFIJO_NUMERICO_COLISION_RE, '').trim();
  s = s.replace(/\s*\(OTROS\)\s*/i, ' ').trim();
  s = s.replace(SUFIJO_TIPO_EMO_STD_RE, '').trim();
  return s;
}

/** Tipo EMO codificado en el nombre del perfil (flujo importación). */
function tipoDesdeNombrePerfil(nombre: string): EmoTipo | null {
  if (nombreEsOtrosExplicito(nombre)) return null;
  const raw = String(nombre || '').trim().replace(SUFIJO_NUMERICO_COLISION_RE, '');
  const m = raw.match(SUFIJO_TIPO_EMO_STD_RE);
  if (!m) return null;
  const t = m[1].toUpperCase() as EmoTipo;
  return (TIPOS_EMO as readonly string[]).includes(t) ? t : null;
}

/** Nombre base sin sufijos de tipo/colisión, para mostrar en UI. */
function nombreBasePerfil(nombre: string): string {
  return nombreSinSufijosPersistencia(nombre);
}

/**
 * Tipo “dueño” del perfil: primero el sufijo del nombre; si no hay, el tipo con
 * más exámenes guardados (perfiles legacy).
 */
function tipoPrincipalPerfil(p: EmoPerfilConExamenes): EmoTipo | null {
  // Si el nombre dice `(OTROS)` no inferimos tipo desde los exámenes guardados:
  // la BD solo acepta PREOC/ANUAL/RETIRO/VISITA, así que los exámenes de un perfil
  // "Otros" se guardan bajo un tipo de respaldo y eso NO los hace de ese tipo.
  if (nombreEsOtrosExplicito(p.nombre)) return null;
  const desdeNombre = tipoDesdeNombrePerfil(p.nombre);
  if (desdeNombre) return desdeNombre;
  let mejor: EmoTipo | null = null;
  let max = 0;
  for (const t of TIPOS_EMO) {
    const n = p.examenes_por_tipo?.[t]?.length ?? 0;
    if (n > max) {
      max = n;
      mejor = t;
    }
  }
  return max > 0 ? mejor : null;
}

/** Perfil sin tipo EMO estándar reconocible (legacy, importación con `(OTROS)` o sin datos). */
function perfilEsOtros(p: EmoPerfilConExamenes): boolean {
  if (nombreEsOtrosExplicito(p.nombre)) return true;
  if (tipoDesdeNombrePerfil(p.nombre)) return false;
  if (tipoPrincipalPerfil(p)) return false;
  return true;
}

/** Solo listar perfiles que corresponden a la pestaña de tipo EMO activa. */
function perfilPerteneceATipo(p: EmoPerfilConExamenes, tipo: TipoEmoFiltro): boolean {
  // Perfiles importados como «(OTROS)» viven solo en esa pestaña aunque los
  // exámenes se guarden bajo PREOC en BD (limitación del modelo).
  if (nombreEsOtrosExplicito(p.nombre)) return tipo === 'OTROS';
  if (tipo === 'OTROS') return perfilEsOtros(p);
  const tNombre = tipoDesdeNombrePerfil(p.nombre);
  if (tNombre) return tNombre === tipo;
  return (p.examenes_por_tipo?.[tipo]?.length ?? 0) > 0;
}

/** Exámenes a mostrar según pestaña; en Otros agrega todos los tipos si no hay uno claro. */
function examenesParaFiltro(
  p: EmoPerfilConExamenes,
  tipoFiltro: TipoEmoFiltro,
  tipoPerfil: EmoTipo | null
): Array<{ examen_id: number; nombre_examen: string }> {
  if (tipoFiltro !== 'OTROS') {
    return p.examenes_por_tipo?.[tipoFiltro] ?? [];
  }
  if (tipoPerfil) {
    return p.examenes_por_tipo?.[tipoPerfil] ?? [];
  }
  const vistos = new Set<number>();
  const acum: Array<{ examen_id: number; nombre_examen: string }> = [];
  for (const t of TIPOS_EMO) {
    for (const ex of p.examenes_por_tipo?.[t] ?? []) {
      if (vistos.has(ex.examen_id)) continue;
      vistos.add(ex.examen_id);
      acum.push(ex);
    }
  }
  return acum;
}

export default function EmoPerfilesScreen() {
  const isDesktop = useIsDesktop();
  const primaryColor = useThemeColor({}, 'primary');

  const { isManager, isVendedor } = useUser();
  const { setEmoPerfilArchivoPreview } = useVentasContext();
  const puedeEmoPerfiles = isManager || isVendedor;
  const { listarPerfilesFiltrados, crearPerfil, eliminarPerfil } = useEmoPerfiles();

  const [loading, setLoading] = useState(false);
  /** Refresco silencioso: cuando ya hay datos visibles pero estamos revalidando. */
  const [refreshing, setRefreshing] = useState(false);
  const [perfiles, setPerfiles] = useState<EmoPerfilConExamenes[]>([]);

  const [tipoFiltro, setTipoFiltro] = useState<TipoEmoFiltro>('PREOC');
  /**
   * `pendingTipo` permite separar el chip visualmente activo (feedback
   * inmediato al tap) del filtro real aplicado al listado (re-render pesado).
   * Así el usuario ve que el chip cambió al instante mientras la lista se
   * actualiza en el siguiente frame.
   */
  const [pendingTipo, setPendingTipo] = useState<TipoEmoFiltro | null>(null);
  const [cambiandoTipo, setCambiandoTipo] = useState(false);

  /**
   * Búsqueda: ahora client-side. Filtra contra:
   *   - Nombre del perfil
   *   - Nombre de cualquier empresa asignada al perfil
   *   - Nombre de cualquier grupo empresarial asignado al perfil
   * Como filtramos en memoria, podemos hacerlo en cada tecla sin pegarle al
   * backend, así la UX se siente instantánea (algo que el usuario pidió).
   */
  const [searchInput, setSearchInput] = useState('');
  /** Filtro por visibilidad del perfil (global / privado). */
  const [visibilidadFiltro, setVisibilidadFiltro] = useState<VisibilidadFiltro>('TODOS');

  /**
   * Paginación cliente: renderizamos solo los primeros N perfiles para que
   * la lista no se cuelgue cuando hay 50+ tarjetas (cada una con sus chips
   * de exámenes). El usuario va abriendo más con el botón "Cargar más".
   */
  const PAGE_SIZE = 10;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);

  const [tipoDropdownOpen, setTipoDropdownOpen] = useState(false);
  const [filterBtnLayout, setFilterBtnLayout] = useState<null | { x: number; y: number; width: number; height: number }>(null);
  const filterBtnMeasureRef = useRef<any>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [tipoNuevo, setTipoNuevo] = useState<EmoTipo>('PREOC');
  const [loadingCreate, setLoadingCreate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<null | { id: number; nombre: string }>(null);
  const [visibilidadTarget, setVisibilidadTarget] = useState<null | {
    perfilId: number;
    nombre: string;
    visibilidad: 'GLOBAL' | 'PRIVADO';
    empresas: { empresa_id: number; nombre: string; ruc?: string | null }[];
    grupos: { grupo_id: number; nombre: string; empresas_count?: number }[];
  }>(null);
  const { cargando: cargandoArchivo, progresoSubida, elegirYParsear } = useProtocoloImporter();

  /**
   * Lista de perfiles. Marcamos el primer fetch con `mountedFirstFetchRef`
   * para evitar volver a pedir todo al re-enfocar la pantalla cuando aún
   * tenemos datos recientes (esto era una de las causas del back lento:
   * al volver desde "Revisar archivo" se relanzaba el fetch en cascada).
   *
   * Estrategia: stale-while-revalidate. Mostramos los datos cacheados
   * (memoria → disco) y refrescamos en segundo plano si están viejos.
   */
  const mountedFirstFetchRef = useRef(false);
  /**
   * Carga la lista COMPLETA de perfiles (sin filtro `q`) una sola vez y luego
   * la filtramos client-side por nombre / empresa / grupo. Esto evita el
   * re-fetch en cada tecla y permite filtros multi-campo sin tocar el
   * backend.
   */
  const fetchPerfiles = useCallback(
    async (opts?: { silent?: boolean; force?: boolean }) => {
      const silent = Boolean(opts?.silent);
      const force = Boolean(opts?.force);
      const cacheKey = CACHE_KEY_PERFILES;

      let mem = getMem<EmoPerfilConExamenes[]>(cacheKey);
      if (!mem) {
        const disk = await hydrateFromDisk<EmoPerfilConExamenes[]>(cacheKey);
        if (disk) mem = disk;
      }
      if (mem) setPerfiles(mem.data);

      const fresh = mem && isFresh(mem, FRESHNESS_MS);
      const skipBlockingFetch = !force && fresh;

      const loadFromServer = async () => {
        try {
          const list = await listarPerfilesFiltrados({ q: '', silent: true });
          setPerfiles(list);
          setEntry(cacheKey, list);
        } catch {
          /* Mantener datos en pantalla si falla la red */
        }
      };

      if (skipBlockingFetch) {
        if (!silent) setRefreshing(true);
        await loadFromServer();
        if (!silent) setRefreshing(false);
        return;
      }

      if (mem) {
        if (!silent) setRefreshing(true);
      } else {
        if (!silent) setLoading(true);
      }
      try {
        await loadFromServer();
      } finally {
        if (!silent) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [listarPerfilesFiltrados]
  );

  useEffect(() => {
    if (!puedeEmoPerfiles) return;
    if (mountedFirstFetchRef.current) return;
    mountedFirstFetchRef.current = true;
    fetchPerfiles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puedeEmoPerfiles]);

  useFocusEffect(
    useCallback(() => {
      if (!puedeEmoPerfiles) return;
      if (!mountedFirstFetchRef.current) return;
      const task = InteractionManager.runAfterInteractions(() => {
        void fetchPerfiles({ silent: true }).catch(() => {});
      });
      return () => task.cancel?.();
    }, [puedeEmoPerfiles, fetchPerfiles])
  );

  /**
   * Cambio de tipo EMO con doble setState para que el chip se actualice
   * inmediatamente (feedback visual) y el re-render pesado del listado se
   * haga en el siguiente frame. Mientras tanto un mini-spinner indica al
   * usuario que algo está pasando.
   */
  const handleChangeTipoFluido = useCallback((t: TipoEmoFiltro) => {
    setPendingTipo(t);
    setCambiandoTipo(true);
    setTipoDropdownOpen(false);
    // Diferir el setTipoFiltro pesado al siguiente paint.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        setTipoFiltro(t);
        setPendingTipo(null);
        // Pequeño grace para que el indicador no parpadee si el render es muy rápido.
        setTimeout(() => setCambiandoTipo(false), 30);
      });
    } else {
      setTimeout(() => {
        setTipoFiltro(t);
        setPendingTipo(null);
        setCambiandoTipo(false);
      }, 0);
    }
  }, []);

  const handleSubirArchivoPerfil = useCallback(async () => {
    const preview = await elegirYParsear({
      context: 'emo-perfil',
      onReady: (p) => setEmoPerfilArchivoPreview(p),
    });
    if (preview) {
      router.push('/previsualizar-importacion-emo-perfil');
    }
  }, [elegirYParsear, setEmoPerfilArchivoPreview]);

  /** Back fijo: siempre vuelve al perfil del vendedor. */
  const handleBack = useCallback(() => {
    router.replace('/(tabs)/perfil');
  }, []);

  const limpiarBusquedaYRecargar = () => {
    setSearchInput('');
    setVisibilidadFiltro('TODOS');
    setTipoDropdownOpen(false);
  };

  const handleChangeTipo = (t: TipoEmoFiltro) => {
    handleChangeTipoFluido(t);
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

  const confirmarEliminar = useCallback(async () => {
    if (!deleteTarget) return;
    const targetId = Number(deleteTarget.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      Alert.alert('Error', 'No se pudo identificar el perfil a eliminar.');
      setDeleteTarget(null);
      return;
    }

    let removedSnapshot: EmoPerfilConExamenes | undefined;

    setPerfiles((prev) => {
      removedSnapshot = prev.find((p) => p.id === targetId);
      const next = prev.filter((p) => p.id !== targetId);
      if (next.length !== prev.length) {
        setEntry(CACHE_KEY_PERFILES, next);
      }
      return next;
    });
    setDeleteTarget(null);

    try {
      await eliminarPerfil(targetId);
    } catch (err: unknown) {
      if (!isPerfilNoEncontradoError(err)) {
        if (removedSnapshot) {
          setPerfiles((prev) => {
            if (prev.some((p) => p.id === targetId)) return prev;
            const next = [...prev, removedSnapshot!].sort((a, b) => a.id - b.id);
            setEntry(CACHE_KEY_PERFILES, next);
            return next;
          });
        }
        const msg = err instanceof Error ? err.message : 'No se pudo eliminar el perfil.';
        Alert.alert('Error', msg);
        return;
      }
    }

    invalidate(CACHE_KEY_PERFILES);
    invalidateByPrefix('emo:perfiles:');
    void fetchPerfiles({ silent: true, force: true });
  }, [deleteTarget, eliminarPerfil, fetchPerfiles]);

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
      setTipoNuevo(tipoEmoParaCrearPerfil(tipoFiltro));
      setCreateModalOpen(false);
      // Invalida caché y refresca en background (no bloquea la navegación).
      invalidateByPrefix('emo:perfiles:');
      void fetchPerfiles({ force: true, silent: true }).catch(() => {});
      router.push({
        pathname: '/emo-perfiles/[perfilId]',
        params: {
          perfilId: String(perfil.id),
          tipo: tipoNuevo,
          nombre: perfil.nombre,
          flash: 'creado',
        },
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
      style={[
        styles.primaryBtn,
        { backgroundColor: primaryColor },
        !isDesktop && styles.headerBtnCompact,
      ]}
      onPress={() => {
        setTipoNuevo(tipoEmoParaCrearPerfil(tipoFiltro));
        setCreateError(null);
        setNombreNuevo('');
        setCreateModalOpen(true);
      }}
      activeOpacity={0.85}
      accessibilityLabel="Añadir perfil"
    >
      <Ionicons name="add" size={18} color="#fff" />
      {isDesktop ? (
        <ThemedText style={styles.primaryBtnText}>Añadir</ThemedText>
      ) : null}
    </TouchableOpacity>
  );

  const uploadButton = (
    <TouchableOpacity
      style={[
        styles.secondaryHeaderBtn,
        { borderColor: primaryColor + '40' },
        !isDesktop && styles.headerBtnCompact,
      ]}
      onPress={handleSubirArchivoPerfil}
      disabled={cargandoArchivo}
      activeOpacity={0.85}
      accessibilityLabel="Subir archivo de perfil"
    >
      {cargandoArchivo ? (
        <ActivityIndicator size="small" color={primaryColor} />
      ) : (
        <Ionicons name="cloud-upload-outline" size={18} color={primaryColor} />
      )}
      {isDesktop ? (
        <ThemedText style={[styles.secondaryHeaderBtnText, { color: primaryColor }]}>Archivo</ThemedText>
      ) : null}
    </TouchableOpacity>
  );

  const headerRight = (
    <View style={styles.headerRightRow}>
      {uploadButton}
      {addButton}
    </View>
  );

  const perfilesDelTipo = useMemo(
    () => perfiles.filter((p) => perfilPerteneceATipo(p, tipoFiltro)),
    [perfiles, tipoFiltro]
  );

  /** Métricas agregadas para el resumen superior (solo perfiles de la pestaña activa). */
  const totalPerfiles = perfilesDelTipo.length;
  const globalesCount = perfilesDelTipo.filter((p) => (p.visibilidad ?? 'GLOBAL') === 'GLOBAL').length;
  const privadosCount = totalPerfiles - globalesCount;
  const examenesEnTipo = perfilesDelTipo.reduce(
    (sum, p) => sum + examenesParaFiltro(p, tipoFiltro, tipoPrincipalPerfil(p)).length,
    0
  );

  /**
   * Lista de perfiles ordenada para la UI:
   *   1) Globales primero, privados después.
   *   2) Dentro de cada grupo, alfabético en español (insensible a acentos).
   * Esto evita que dependamos del orden con el que el backend los devuelva.
   */
  const collatorEs = useMemo(
    () => new Intl.Collator('es', { sensitivity: 'base', numeric: true }),
    []
  );

  /**
   * `searchActive` se deriva del input en cada render (sin debounce). El filtro
   * se aplica en memoria sobre los `perfiles` ya cargados; con cientos de
   * perfiles esto es instantáneo y permite multi-criterio (perfil / empresa /
   * grupo) sin pegarle al backend.
   */
  const searchActive = useMemo(() => normalizeInput(searchInput), [searchInput]);

  const perfilesOrdenados = useMemo(() => {
    const cmp = collatorEs.compare;
    const q = searchActive;
    let filtered = perfiles.filter((p) => perfilPerteneceATipo(p, tipoFiltro));
    if (q) {
      filtered = filtered.filter((p) => {
        const nombreMostrar = nombreBasePerfil(p.nombre);
        if (normalizeInput(nombreMostrar).includes(q) || normalizeInput(p.nombre).includes(q)) {
          return true;
        }
        const empresas = p.empresas ?? [];
        for (const e of empresas) {
          if (normalizeInput(e.nombre || '').includes(q)) return true;
        }
        const grupos = p.grupos ?? [];
        for (const g of grupos) {
          if (normalizeInput(g.nombre || '').includes(q)) return true;
        }
        return false;
      });
    }
    if (visibilidadFiltro === 'GLOBAL') {
      filtered = filtered.filter((p) => (p.visibilidad ?? 'GLOBAL') === 'GLOBAL');
    } else if (visibilidadFiltro === 'PRIVADO') {
      filtered = filtered.filter((p) => (p.visibilidad ?? 'GLOBAL') === 'PRIVADO');
    }
    return [...filtered].sort((a, b) => {
      const aGlobal = (a.visibilidad ?? 'GLOBAL') === 'GLOBAL' ? 0 : 1;
      const bGlobal = (b.visibilidad ?? 'GLOBAL') === 'GLOBAL' ? 0 : 1;
      if (aGlobal !== bGlobal) return aGlobal - bGlobal;
      return cmp(a.nombre, b.nombre);
    });
  }, [perfiles, collatorEs, searchActive, visibilidadFiltro, tipoFiltro]);

  const filtrosActivos =
    searchActive.length > 0 || visibilidadFiltro !== 'TODOS';

  /**
   * Volvemos al tope al cambiar de búsqueda o de tipo EMO. Si el usuario ya
   * había hecho "Cargar más" 3 veces y ahora cambia de PREOC a ANUAL, no
   * tiene sentido seguir mostrando 30 perfiles del filtro nuevo de una.
   */
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchActive, tipoFiltro, visibilidadFiltro]);

  /** Rebanada visible para el render. */
  const perfilesVisibles = useMemo(
    () => perfilesOrdenados.slice(0, visibleCount),
    [perfilesOrdenados, visibleCount]
  );
  const restantesPaginacion = Math.max(0, perfilesOrdenados.length - visibleCount);

  const handleCargarMas = useCallback(() => {
    setLoadingMore(true);
    // Diferimos el incremento al siguiente frame para que el spinner se vea
    // mientras React procesa el render de las nuevas tarjetas (cada una con
    // sus chips). Sin esto, el render bloquea el thread y el botón se siente
    // pegado.
    const aplicar = () => {
      setVisibleCount((v) => v + PAGE_SIZE);
      // Pequeño grace para que el indicador no parpadee.
      setTimeout(() => setLoadingMore(false), 60);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(aplicar);
    } else {
      setTimeout(aplicar, 0);
    }
  }, []);

  if (!puedeEmoPerfiles) {
    return (
      <TuSaludScreenShell title="Perfiles EMO" onBack={handleBack} maxContentWidth={900}>
        <View style={[styles.card, { borderColor: '#e5e7eb' }]}>
          <ThemedText style={styles.cardTitle}>Acceso restringido</ThemedText>
          <ThemedText style={{ opacity: 0.8, marginTop: 6 }}>
            Solo personal interno (manager o vendedor) puede administrar perfiles EMO.
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  return (
    <>
      <TuSaludScreenShell
        title="Perfiles EMO"
        onBack={handleBack}
        maxContentWidth={900}
        headerRight={headerRight}
        contentContainerStyle={styles.shellContent}
        showsVerticalScrollIndicator={false}
      >
          {cargandoArchivo && progresoSubida ? (
            <View
              style={[
                styles.uploadProgressBanner,
                progresoSubida.warning || progresoSubida.retrying
                  ? { borderColor: '#d9770655', backgroundColor: '#fffbeb' }
                  : { borderColor: primaryColor + '35', backgroundColor: primaryColor + '10' },
              ]}
            >
              <ActivityIndicator
                size="small"
                color={progresoSubida.warning || progresoSubida.retrying ? '#d97706' : primaryColor}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText
                  style={[
                    styles.uploadProgressText,
                    {
                      color:
                        progresoSubida.warning || progresoSubida.retrying
                          ? '#b45309'
                          : primaryColor,
                    },
                  ]}
                >
                  {progresoSubida.message ?? 'Subiendo archivo…'}
                </ThemedText>
                {progresoSubida.warning ? (
                  <ThemedText style={styles.uploadProgressWarn}>
                    {progresoSubida.warning}
                  </ThemedText>
                ) : null}
                {progresoSubida.phase === 'uploading' &&
                progresoSubida.fraction != null &&
                progresoSubida.totalChunks ? (
                  <View
                    style={[
                      styles.uploadProgressTrack,
                      {
                        backgroundColor:
                          progresoSubida.warning || progresoSubida.retrying
                            ? '#d9770622'
                            : primaryColor + '18',
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.uploadProgressFill,
                        {
                          backgroundColor:
                            progresoSubida.warning || progresoSubida.retrying
                              ? '#d97706'
                              : primaryColor,
                          width: `${Math.round(progresoSubida.fraction * 100)}%`,
                        },
                      ]}
                    />
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Tiles de resumen */}
          {!loading && perfiles.length > 0 ? (
            <View style={styles.statsRow}>
              <View style={[styles.statTile, { borderColor: primaryColor + '25' }]}>
                <View style={[styles.statIconWrap, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="layers-outline" size={16} color={primaryColor} />
                </View>
                <ThemedText style={styles.statValue}>{totalPerfiles}</ThemedText>
                <ThemedText style={styles.statLabel}>Perfiles</ThemedText>
              </View>
              <View style={[styles.statTile, { borderColor: primaryColor + '25' }]}>
                <View style={[styles.statIconWrap, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="earth-outline" size={16} color={primaryColor} />
                </View>
                <ThemedText style={[styles.statValue, { color: primaryColor }]}>{globalesCount}</ThemedText>
                <ThemedText style={styles.statLabel}>Globales</ThemedText>
              </View>
              <TouchableOpacity
                style={[styles.statTile, { borderColor: '#7c3aed30' }]}
                onPress={() => setVisibilidadFiltro((v) => (v === 'PRIVADO' ? 'TODOS' : 'PRIVADO'))}
                activeOpacity={0.85}
              >
                <View style={[styles.statIconWrap, { backgroundColor: '#7c3aed18' }]}>
                  <Ionicons name="lock-closed-outline" size={16} color="#7c3aed" />
                </View>
                <ThemedText style={[styles.statValue, { color: '#7c3aed' }]}>{privadosCount}</ThemedText>
                <ThemedText style={styles.statLabel}>
                  {visibilidadFiltro === 'PRIVADO' ? 'Privados ✓' : 'Privados'}
                </ThemedText>
              </TouchableOpacity>
              <View style={[styles.statTile, { borderColor: primaryColor + '25' }]}>
                <View style={[styles.statIconWrap, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="flask-outline" size={16} color={primaryColor} />
                </View>
                <ThemedText style={styles.statValue}>{examenesEnTipo}</ThemedText>
                <ThemedText style={styles.statLabel}>
                  Exámenes {tipoFiltro === 'OTROS' ? 'otros' : tipoFiltro}
                </ThemedText>
              </View>
            </View>
          ) : null}

          {/*
            Tipo EMO en chips horizontales. El chip refleja `pendingTipo`
            (estado optimista) para responder inmediatamente al tap mientras
            se aplica el re-render real con `tipoFiltro`. El feedback de
            carga va en cada tarjeta de perfil, no acá.
          */}
          <View style={styles.tipoChipsRow}>
            {TIPOS_EMO_FILTRO.map((t) => {
              const tipoVisual = pendingTipo ?? tipoFiltro;
              const active = tipoVisual === t;
              const chipColor = t === 'OTROS' ? '#64748b' : primaryColor;
              const chipLabel = t === 'OTROS' ? 'Otros' : t;
              return (
                <TouchableOpacity
                  key={t}
                  style={[
                    styles.tipoEmoChip,
                    {
                      borderColor: active ? chipColor : chipColor + '30',
                      backgroundColor: active ? chipColor : 'transparent',
                    },
                  ]}
                  onPress={() => handleChangeTipoFluido(t)}
                  activeOpacity={0.85}
                >
                  <ThemedText
                    style={[
                      styles.tipoEmoChipText,
                      { color: active ? '#fff' : chipColor },
                    ]}
                  >
                    {chipLabel}
                  </ThemedText>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.card, { borderColor: primaryColor + '25' }]}>
            <ThemedText style={styles.cardTitle}>Buscar perfil</ThemedText>

            <View style={styles.searchRow}>
              <View style={[styles.searchInputWrap, { borderColor: primaryColor + '30' }]}>
                <Ionicons name="search" size={18} color={primaryColor} style={{ marginRight: 10 }} />
                <TextInput
                  placeholder="Nombre de perfil, empresa o grupo"
                  value={searchInput}
                  onChangeText={setSearchInput}
                  style={styles.searchInput}
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {searchInput.length > 0 ? (
                  <TouchableOpacity onPress={() => setSearchInput('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={18} color="#94a3b8" />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            <View style={styles.visibilidadChipsRow}>
              {VISIBILIDAD_FILTROS.map((opt) => {
                const active = visibilidadFiltro === opt.id;
                const chipColor = opt.id === 'PRIVADO' ? '#7c3aed' : primaryColor;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[
                      styles.visibilidadChip,
                      {
                        borderColor: active ? chipColor : chipColor + '35',
                        backgroundColor: active ? chipColor : 'transparent',
                      },
                    ]}
                    onPress={() => setVisibilidadFiltro(opt.id)}
                    activeOpacity={0.85}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={14}
                      color={active ? '#fff' : chipColor}
                    />
                    <ThemedText
                      style={[
                        styles.visibilidadChipText,
                        { color: active ? '#fff' : chipColor },
                      ]}
                    >
                      {opt.label}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>

            {filtrosActivos ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 8,
                }}
              >
                <Ionicons name="filter" size={12} color={primaryColor} />
                <ThemedText style={{ fontSize: 12, color: primaryColor, fontWeight: '600' }}>
                  {visibilidadFiltro === 'PRIVADO'
                    ? 'Solo perfiles privados'
                    : visibilidadFiltro === 'GLOBAL'
                      ? 'Solo perfiles globales'
                      : 'Filtrando por perfil, empresa o grupo'}
                </ThemedText>
              </View>
            ) : null}
          </View>

          {loading && perfiles.length === 0 ? (
            <View style={{ paddingVertical: 20, alignItems: 'center', gap: 10 }}>
              <ActivityIndicator size="large" color={primaryColor} />
              <ThemedText style={{ opacity: 0.7, fontSize: 13 }}>Cargando perfiles…</ThemedText>
            </View>
          ) : perfiles.length === 0 ? (
            <View
              style={[
                styles.emptyStateCard,
                { borderColor: primaryColor + '22', backgroundColor: primaryColor + '06' },
              ]}
            >
              <Ionicons
                name={
                  filtrosActivos
                    ? visibilidadFiltro === 'PRIVADO'
                      ? 'lock-closed-outline'
                      : 'search-outline'
                    : 'folder-open-outline'
                }
                size={40}
                color={visibilidadFiltro === 'PRIVADO' ? '#7c3aed' : primaryColor}
                style={{ marginBottom: 12, opacity: 0.85 }}
              />
              {filtrosActivos ? (
                <>
                  <ThemedText style={styles.emptyStateTitle}>No se encontraron perfiles</ThemedText>
                  <ThemedText style={styles.emptyStateBody}>
                    {visibilidadFiltro === 'PRIVADO' && searchActive.length === 0
                      ? 'No hay perfiles privados. Los perfiles privados solo son visibles para las empresas o grupos asignados.'
                      : visibilidadFiltro === 'GLOBAL' && searchActive.length === 0
                        ? 'No hay perfiles globales con los filtros actuales.'
                        : `No hay ningún perfil que coincida con los filtros aplicados${
                            searchActive.length > 0
                              ? ` (búsqueda: «${searchInput.trim() || searchActive}»)`
                              : ''
                          }.`}
                  </ThemedText>
                  <TouchableOpacity
                    style={[styles.emptyStateBtn, { borderColor: primaryColor + '40' }]}
                    onPress={limpiarBusquedaYRecargar}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="close-circle-outline" size={20} color={primaryColor} />
                    <ThemedText style={[styles.emptyStateBtnText, { color: primaryColor }]}>
                      Limpiar filtros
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
          ) : perfilesOrdenados.length === 0 ? (
            <View
              style={[
                styles.emptyStateCard,
                {
                  borderColor:
                    visibilidadFiltro === 'PRIVADO' ? '#7c3aed33' : primaryColor + '22',
                  backgroundColor:
                    visibilidadFiltro === 'PRIVADO' ? '#7c3aed08' : primaryColor + '06',
                },
              ]}
            >
              <Ionicons
                name={visibilidadFiltro === 'PRIVADO' ? 'lock-closed-outline' : 'search-outline'}
                size={40}
                color={visibilidadFiltro === 'PRIVADO' ? '#7c3aed' : primaryColor}
                style={{ marginBottom: 12, opacity: 0.85 }}
              />
              <ThemedText style={styles.emptyStateTitle}>No se encontraron perfiles</ThemedText>
              <ThemedText style={styles.emptyStateBody}>
                {visibilidadFiltro === 'PRIVADO'
                  ? 'No hay perfiles privados que coincidan con la búsqueda.'
                  : visibilidadFiltro === 'GLOBAL'
                    ? 'No hay perfiles globales que coincidan con la búsqueda.'
                    : 'Ningún perfil coincide con la búsqueda actual.'}
              </ThemedText>
              <TouchableOpacity
                style={[styles.emptyStateBtn, { borderColor: primaryColor + '40' }]}
                onPress={limpiarBusquedaYRecargar}
                activeOpacity={0.85}
              >
                <Ionicons name="close-circle-outline" size={20} color={primaryColor} />
                <ThemedText style={[styles.emptyStateBtnText, { color: primaryColor }]}>
                  Limpiar filtros
                </ThemedText>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.list}>
              {refreshing ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingVertical: 6,
                    paddingHorizontal: 12,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: primaryColor + '35',
                    backgroundColor: primaryColor + '0d',
                    alignSelf: 'flex-start',
                  }}
                >
                  <ActivityIndicator size="small" color={primaryColor} />
                  <ThemedText style={{ color: primaryColor, fontSize: 12, fontWeight: '700' }}>
                    Actualizando perfiles…
                  </ThemedText>
                </View>
              ) : null}
              {perfilesVisibles.map((p) => {
                const esOtrosNombre = nombreEsOtrosExplicito(p.nombre);
                const tipoDetectado = tipoPrincipalPerfil(p);
                const esTabOtros = tipoFiltro === 'OTROS';
                const etiquetaTipo =
                  esTabOtros || esOtrosNombre
                    ? 'Otros'
                    : (tipoDetectado ?? tipoFiltro);
                const tipoParaEditar: EmoTipo =
                  tipoDetectado ?? (esTabOtros ? 'PREOC' : (tipoFiltro as EmoTipo));
                const examenesTipo = examenesParaFiltro(p, tipoFiltro, tipoDetectado);
                const count = examenesTipo.length;
                const nombreMostrar = nombreBasePerfil(p.nombre) || p.nombre;
                const maxVisibles = 10;
                const visibles = examenesTipo.slice(0, maxVisibles);
                const restantes = Math.max(0, count - visibles.length);
                const esGlobal = p.visibilidad === 'GLOBAL';
                const empresasAsig = p.empresas ?? [];
                const gruposAsig = p.grupos ?? [];
                const visColor = esGlobal ? primaryColor : '#7c3aed';
                return (
                  <View key={p.id} style={[styles.profileCard, { borderColor: primaryColor + '25' }]}>
                    <View style={styles.profileCardHeader}>
                      <View style={styles.profileMain}>
                        {/* Nombre + visibilidad badge */}
                        <View style={styles.profileTitleRow}>
                          <ThemedText style={styles.profileName} numberOfLines={2}>
                            {nombreMostrar}
                          </ThemedText>
                          <View
                            style={[
                              styles.visBadge,
                              { backgroundColor: visColor + '14', borderColor: visColor + '44' },
                            ]}
                          >
                            <Ionicons
                              name={esGlobal ? 'earth-outline' : 'lock-closed-outline'}
                              size={11}
                              color={visColor}
                            />
                            <ThemedText style={[styles.visBadgeTxt, { color: visColor }]}>
                              {esGlobal ? 'Global' : 'Privado'}
                            </ThemedText>
                          </View>
                        </View>
                        <ThemedText style={styles.profileMeta}>
                          Tipo {etiquetaTipo} · {count} examen{count !== 1 ? 'es' : ''}
                        </ThemedText>
                        {/* Asignaciones */}
                        {!esGlobal && (gruposAsig.length > 0 || empresasAsig.length > 0) ? (
                          <View style={styles.asigRow}>
                            {gruposAsig.slice(0, 3).map((g) => (
                              <View
                                key={`g-${g.grupo_id}`}
                                style={[styles.asigTag, { borderColor: '#7c3aed44', backgroundColor: '#7c3aed12' }]}
                              >
                                <Ionicons name="people-outline" size={10} color="#7c3aed" />
                                <ThemedText style={[styles.asigTagTxt, { color: '#7c3aed' }]} numberOfLines={1}>
                                  {g.nombre}
                                </ThemedText>
                              </View>
                            ))}
                            {empresasAsig.slice(0, 3).map((e) => (
                              <View
                                key={`e-${e.empresa_id}`}
                                style={[styles.asigTag, { borderColor: '#2563eb44', backgroundColor: '#2563eb12' }]}
                              >
                                <Ionicons name="business-outline" size={10} color="#2563eb" />
                                <ThemedText style={[styles.asigTagTxt, { color: '#2563eb' }]} numberOfLines={1}>
                                  {e.nombre}
                                </ThemedText>
                              </View>
                            ))}
                            {empresasAsig.length + gruposAsig.length > 6 ? (
                              <View style={[styles.asigTag, { borderColor: '#94a3b855', backgroundColor: '#94a3b818' }]}>
                                <ThemedText style={[styles.asigTagTxt, { color: '#64748b' }]}>
                                  +{empresasAsig.length + gruposAsig.length - 6}
                                </ThemedText>
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.actions}>
                        <TouchableOpacity
                          style={[styles.iconBtn, { borderColor: visColor + '40' }]}
                          onPress={() =>
                            setVisibilidadTarget({
                              perfilId: p.id,
                              nombre: p.nombre,
                              visibilidad: p.visibilidad ?? 'GLOBAL',
                              empresas: empresasAsig,
                              grupos: gruposAsig,
                            })
                          }
                          activeOpacity={0.85}
                          accessibilityLabel={`Visibilidad de ${p.nombre}`}
                        >
                          <Ionicons
                            name={esGlobal ? 'earth-outline' : 'lock-closed-outline'}
                            size={18}
                            color={visColor}
                          />
                        </TouchableOpacity>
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
                              params: {
                                perfilId: String(p.id),
                                tipo: tipoParaEditar,
                                nombre: p.nombre,
                              },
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
                      Exámenes en este perfil ({pendingTipo ?? etiquetaTipo})
                    </ThemedText>
                    {cambiandoTipo ? (
                      /*
                        Mientras cambia el tipo EMO, mostramos un placeholder
                        skeleton (chips fantasma) en lugar del contenido real.
                        Esto da feedback visual de que algo está pasando con
                        los exámenes, sin tener que recargar nada del backend.
                      */
                      <View style={styles.examenesChipsWrap}>
                        {[1, 2, 3, 4, 5].map((i) => (
                          <View
                            key={`skel-${p.id}-${i}`}
                            style={[
                              styles.examenChip,
                              styles.examenChipSkeleton,
                              { borderColor: primaryColor + '15', backgroundColor: primaryColor + '08' },
                            ]}
                          >
                            <ActivityIndicator size="small" color={primaryColor} />
                          </View>
                        ))}
                      </View>
                    ) : count === 0 ? (
                      <ThemedText style={styles.examenesListEmpty}>
                        Ningún examen asignado
                        {esTabOtros && !tipoDetectado
                          ? '. Asigne un tipo EMO (PREOC, ANUAL, etc.) desde el lápiz.'
                          : ` para ${etiquetaTipo}. Pulse el lápiz para añadirlos.`}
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

              {/*
                Botón "Cargar más" — solo aparece cuando hay perfiles
                fuera de la rebanada visible. Carga en bloques de PAGE_SIZE
                con un pequeño grace para que el spinner se vea mientras
                React procesa el render pesado.
              */}
              {restantesPaginacion > 0 ? (
                <TouchableOpacity
                  style={[
                    styles.cargarMasBtn,
                    {
                      borderColor: primaryColor + '40',
                      backgroundColor: primaryColor + '0d',
                    },
                    loadingMore && { opacity: 0.7 },
                  ]}
                  onPress={handleCargarMas}
                  disabled={loadingMore}
                  activeOpacity={0.85}
                >
                  {loadingMore ? (
                    <ActivityIndicator size="small" color={primaryColor} />
                  ) : (
                    <Ionicons name="chevron-down" size={18} color={primaryColor} />
                  )}
                  <ThemedText style={[styles.cargarMasText, { color: primaryColor }]}>
                    {loadingMore
                      ? 'Cargando…'
                      : `Cargar ${Math.min(PAGE_SIZE, restantesPaginacion)} más (${restantesPaginacion} restante${restantesPaginacion === 1 ? '' : 's'})`}
                  </ThemedText>
                </TouchableOpacity>
              ) : perfilesOrdenados.length > PAGE_SIZE ? (
                <View style={styles.cargarMasFinRow}>
                  <Ionicons name="checkmark-circle" size={14} color="#16a34a" />
                  <ThemedText style={styles.cargarMasFinText}>
                    Has visto los {perfilesOrdenados.length} perfiles
                  </ThemedText>
                </View>
              ) : null}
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
                    setTipoNuevo(tipoEmoParaCrearPerfil(tipoFiltro));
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

      {/* Modal: editar visibilidad */}
      <EmoVisibilidadModal
        target={visibilidadTarget}
        onClose={() => setVisibilidadTarget(null)}
        onSaved={() => {
          setVisibilidadTarget(null);
          invalidateByPrefix('emo:perfiles:');
          void fetchPerfiles({ search: searchActive, force: true });
        }}
      />

      {/* Modal: confirmar eliminación */}
      <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}>
        <Pressable style={styles.modalOverlay} onPress={() => setDeleteTarget(null)}>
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
              >
                <ThemedText style={styles.secondaryBtnText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtnWide, { backgroundColor: '#dc2626' }]}
                onPress={() => void confirmarEliminar()}
              >
                <Ionicons name="trash-outline" size={18} color="#fff" />
                <ThemedText style={styles.primaryBtnText}>Eliminar</ThemedText>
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
  uploadProgressBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 4,
  },
  uploadProgressText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  uploadProgressWarn: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
    color: '#92400e',
    marginTop: 4,
  },
  uploadProgressTrack: {
    height: 4,
    borderRadius: 2,
    marginTop: 8,
    overflow: 'hidden',
  },
  uploadProgressFill: {
    height: '100%',
    borderRadius: 2,
  },

  /* Stats row */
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
    marginBottom: 2,
  },
  statValue: { fontSize: 17, fontWeight: '800' },
  statLabel: {
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    opacity: 0.7,
  },

  /* Tipo EMO chips */
  tipoChipsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  tipoEmoChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    flex: 1,
    alignItems: 'center',
    minWidth: 64,
  },
  tipoEmoChipText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.4 },

  visibilidadChipsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 },
  visibilidadChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  visibilidadChipText: { fontSize: 12, fontWeight: '700' },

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
    flexWrap: 'wrap',
  },
  profileMain: { flex: 1, minWidth: 0 },
  profileTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  profileName: { fontSize: 16, fontWeight: '700', lineHeight: 22, flexShrink: 1 },
  visBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  visBadgeTxt: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  profileMeta: { marginTop: 6, opacity: 0.72, fontWeight: '600', fontSize: 13 },
  asigRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  asigTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 160,
  },
  asigTagTxt: { fontSize: 11, fontWeight: '700' },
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
  examenChipSkeleton: {
    minWidth: 90,
    minHeight: 32,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cargarMasBtn: {
    marginTop: 14,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  cargarMasText: { fontSize: 14, fontWeight: '700' },
  cargarMasFinRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
  },
  cargarMasFinText: { fontSize: 12, color: '#64748b', fontWeight: '600' },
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
  /** Compacto para móvil: solo icono, padding cuadrado, sin texto. */
  headerBtnCompact: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    minWidth: 38,
    justifyContent: 'center',
  },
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

