import { useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  TextInput,
  ScrollView,
  FlatList,
  Alert,
  Modal,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { PerfilesOcultosInfoBubble } from '@/components/import/PerfilesOcultosInfoBubble';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useVentasContext } from '@/contexts/VentasContext';
import { useSedes } from '@/hooks/useSedes';
import { usePrecios, type ExamenBusqueda } from '@/hooks/usePrecios';
import type { TipoEmo } from '@/lib/items';
import {
  extraerPerfilesProtocoloCotizacion,
  extraerPerfilesProtocoloDesdePdfTablas,
  resolverPerfilesProtocoloCotizacion,
  type PerfilProtocoloPropuesto,
} from '@/lib/extraerPerfilesProtocoloCotizacion';

type PerfilEstado = PerfilProtocoloPropuesto;

const TIPO_EMO_OPCIONES: Array<{ tipo: TipoEmo | null; label: string; corto: string }> = [
  { tipo: 'PREOC', label: 'Pre-Ocupacional', corto: 'PRE' },
  { tipo: 'ANUAL', label: 'Periódico / Anual', corto: 'ANUAL' },
  { tipo: 'RETIRO', label: 'Retiro', corto: 'RETIRO' },
  { tipo: 'VISITA', label: 'Visita', corto: 'VISITA' },
  { tipo: null, label: 'Otro', corto: 'OTRO' },
];

const SCREEN_MAX_WIDTH = 880;
const TIPO_ORDEN = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA', 'OTRO'] as const;

function tipoGrupoKey(p: PerfilEstado): string {
  const raw = (p.tipo_emo || p.tipo_emo_label || 'OTRO').toString().trim().toUpperCase();
  if (!raw) return 'OTRO';
  if (raw.includes('PRE')) return 'PREOC';
  if (raw.includes('ANUAL') || raw.includes('PERI')) return 'ANUAL';
  if (raw.includes('RETIRO') || raw.includes('EGRESO') || raw.includes('SALIDA')) return 'RETIRO';
  if (raw.includes('VISITA') || raw.includes('EVENTO')) return 'VISITA';
  return 'OTRO';
}

function tipoGrupoTitulo(k: string): string {
  if (k === 'PREOC') return 'Preocupacional';
  if (k === 'ANUAL') return 'Periódico / Anual';
  if (k === 'RETIRO') return 'Retiro';
  if (k === 'VISITA') return 'Visita';
  return 'Otros';
}

function tipoGrupoTheme(k: string): { tone: string; icon: keyof typeof Ionicons.glyphMap } {
  if (k === 'PREOC') return { tone: '#0ea5e9', icon: 'medical-outline' };
  if (k === 'ANUAL') return { tone: '#2563eb', icon: 'calendar-outline' };
  if (k === 'RETIRO') return { tone: '#f59e0b', icon: 'log-out-outline' };
  if (k === 'VISITA') return { tone: '#8b5cf6', icon: 'walk-outline' };
  return { tone: '#64748b', icon: 'ellipsis-horizontal-circle-outline' };
}

type RevisarPerfilesFlow = 'cotizacion' | 'emo';

export default function RevisarPerfilesCotizacionScreen({
  flow = 'cotizacion',
}: {
  flow?: RevisarPerfilesFlow;
}) {
  const flowEmo = flow === 'emo';
  const router = useRouter();
  const colorScheme = useColorScheme();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const inputSurfaceColor = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textColor = useThemeColor({}, 'text');
  const footerBg = useThemeColor({}, 'cardBackground');
  const footerBorder = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');

  const {
    cotizacionArchivoPreview,
    cotizacionPerfilesPropuestos,
    setCotizacionPerfilesPropuestos,
    emoPerfilArchivoPreview,
    emoPerfilPerfilesPropuestos,
    setEmoPerfilPerfilesPropuestos,
  } = useVentasContext();

  const archivoPreview = flowEmo ? emoPerfilArchivoPreview : cotizacionArchivoPreview;
  const perfilesPropuestosGuardados = flowEmo
    ? emoPerfilPerfilesPropuestos
    : cotizacionPerfilesPropuestos;
  const setPerfilesPropuestosGuardados = flowEmo
    ? setEmoPerfilPerfilesPropuestos
    : setCotizacionPerfilesPropuestos;

  const { listarSedes } = useSedes();
  const { buscarExamenes } = usePrecios();

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [perfiles, setPerfiles] = useState<PerfilEstado[]>([]);
  const [precioRaw, setPrecioRaw] = useState<Record<string, string>>({});
  const [expandidos, setExpandidos] = useState<Record<string, boolean>>({});
  const [sheetActivoIdx, setSheetActivoIdx] = useState(0);
  const sheetToolbarRef = useRef<FlatList<any>>(null);
  const [editandoKey, setEditandoKey] = useState<string | null>(null);
  const [nombreEditadoPorKey, setNombreEditadoPorKey] = useState<Record<string, string>>({});
  const [busquedaPorKey, setBusquedaPorKey] = useState<Record<string, string>>({});
  const [resultadosBusquedaPorKey, setResultadosBusquedaPorKey] = useState<
    Record<string, ExamenBusqueda[]>
  >({});
  const [sedeActivaId, setSedeActivaId] = useState<number | null>(null);
  const [modalAnadirPerfil, setModalAnadirPerfil] = useState<{
    sheetIndex: number;
    sheetName: string;
  } | null>(null);
  const [modalNuevoPerfilNombre, setModalNuevoPerfilNombre] = useState('');
  const [modalTipoSeleccionado, setModalTipoSeleccionado] = useState<
    (typeof TIPO_EMO_OPCIONES)[number] | null
  >(null);
  // Identificamos cada `archivoPreview` por referencia para detectar
  // cambios reales de archivo (subida de uno nuevo) y reprocesar perfiles.
  // Un boolean global no basta: dejaría perfiles del archivo anterior.
  const archivoProcesadoRef = useRef<typeof archivoPreview | null>(null);
  const busquedaTimerRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});

  const examenKey = (ex: PerfilEstado['examenes'][number]) =>
    ex.examen_id != null
      ? `id:${ex.examen_id}`
      : `txt:${(ex.texto_origen || ex.nombre).trim().toLowerCase()}`;

  // Aseguramos siempre tener la sede activa cargada (la usamos al añadir
  // exámenes manualmente en modo edición). Es independiente del flujo
  // de carga inicial de perfiles para que también esté disponible cuando
  // el usuario reabre la pantalla con perfiles ya guardados.
  useEffect(() => {
    if (sedeActivaId != null) return;
    let cancelled = false;
    (async () => {
      try {
        const sedes = await listarSedes();
        if (cancelled) return;
        const activa = sedes.find((s) => s.activa) ?? sedes[0];
        if (activa) setSedeActivaId(activa.id);
      } catch {
        /* ignorar — el efecto principal mostrará el error si no hay sede */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [listarSedes, sedeActivaId]);

  useEffect(() => {
    // Si ya procesamos exactamente este `archivoPreview` (misma referencia),
    // no reprocesar. Pero si llega uno distinto, sí: el guard anterior
    // (boolean global) provocaba mostrar perfiles del archivo previo.
    if (archivoProcesadoRef.current === archivoPreview) return;
    if (!archivoPreview) {
      archivoProcesadoRef.current = null;
      setCargando(false);
      return;
    }
    if (perfilesPropuestosGuardados && perfilesPropuestosGuardados.length > 0) {
      archivoProcesadoRef.current = archivoPreview;
      setPerfiles(perfilesPropuestosGuardados);
      setCargando(false);
      return;
    }
    archivoProcesadoRef.current = archivoPreview;
    // Limpiar UI residual de un archivo previo (p.ej. mensaje "no se detectaron").
    setPerfiles([]);
    setError(null);
    let cancelled = false;
    (async () => {
      try {
        setCargando(true);
        setError(null);
        let baseSet: PerfilProtocoloPropuesto[];
        if (
          archivoPreview.kind === 'excel' &&
          Array.isArray(archivoPreview.perfilesOcr) &&
          archivoPreview.perfilesOcr.length > 0
        ) {
          // Override: la tabla estaba como imagen y se leyó con OCR en el
          // servidor. Usamos esos perfiles directamente en vez de re-extraer.
          baseSet = archivoPreview.perfilesOcr;
        } else if (archivoPreview.kind === 'excel') {
          baseSet = extraerPerfilesProtocoloCotizacion(archivoPreview.sheets);
        } else {
          baseSet = extraerPerfilesProtocoloDesdePdfTablas(archivoPreview.tables);
        }
        if (baseSet.length === 0) {
          if (!cancelled) {
            setPerfiles([]);
            setCargando(false);
          }
          return;
        }
        const sedes = await listarSedes();
        if (cancelled) return;
        const sedeActiva = sedes.find((s) => s.activa) ?? sedes[0];
        if (!sedeActiva) {
          setError('No hay sede configurada. Asigne una sede activa en el sistema antes de continuar.');
          setCargando(false);
          return;
        }
        setSedeActivaId(sedeActiva.id);
        const { perfiles: resueltos } = await resolverPerfilesProtocoloCotizacion(
          baseSet,
          sedeActiva.id,
          buscarExamenes
        );
        if (cancelled) return;

        const conPrecio: PerfilEstado[] = resueltos;
        setPerfiles(conPrecio);
        setCargando(false);
      } catch (e: unknown) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Error al procesar el protocolo');
          setCargando(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [archivoPreview, perfilesPropuestosGuardados, listarSedes, buscarExamenes]);

  const toggleExpand = (key: string) => {
    setExpandidos((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setPrecioExamen = (key: string, raw: string) => {
    setPrecioRaw((prev) => ({ ...prev, [key]: raw }));
    const limpio = raw.replace(',', '.');
    const num = Number.parseFloat(limpio);
    const valor = Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
    setPerfiles((prev) =>
      prev.map((p) => ({
        ...p,
        examenes: p.examenes.map((ex) =>
          examenKey(ex) === key ? { ...ex, precio_propuesto: valor } : ex
        ),
      }))
    );
  };

  /* ============================================================
   *  Edición manual de perfiles (nombre, tipo EMO, exámenes…)
   *
   *  Un documento puede llegar con errores u omisiones. El usuario
   *  puede ajustar cada perfil, agregar exámenes que faltaban o
   *  cambiar el tipo EMO antes de pasar a “Asignar destino”.
   * ============================================================ */

  const iniciarEdicion = (p: PerfilEstado) => {
    setEditandoKey(p.key);
    setNombreEditadoPorKey((prev) => ({ ...prev, [p.key]: p.nombre || '' }));
    if (!expandidos[p.key]) setExpandidos((prev) => ({ ...prev, [p.key]: true }));
  };

  const salirEdicion = () => {
    setEditandoKey(null);
  };

  const setNombreEditado = (key: string, valor: string) => {
    setNombreEditadoPorKey((prev) => ({ ...prev, [key]: valor }));
  };

  const guardarNombrePerfil = (key: string) => {
    const nuevo = (nombreEditadoPorKey[key] ?? '').trim();
    if (!nuevo) {
      Alert.alert('Nombre requerido', 'El nombre del perfil no puede estar vacío.');
      return;
    }
    setPerfiles((prev) => prev.map((p) => (p.key === key ? { ...p, nombre: nuevo } : p)));
  };

  const cambiarTipoEmoPerfil = (key: string, opcion: (typeof TIPO_EMO_OPCIONES)[number]) => {
    setPerfiles((prev) =>
      prev.map((p) =>
        p.key === key
          ? {
              ...p,
              tipo_emo: opcion.tipo,
              tipo_emo_label: opcion.label,
            }
          : p
      )
    );
  };

  const eliminarPerfil = (p: PerfilEstado) => {
    const onConfirm = () => {
      setPerfiles((prev) => prev.filter((x) => x.key !== p.key));
      setEditandoKey((current) => (current === p.key ? null : current));
    };
    if (Platform.OS === 'web') {
      // En web, Alert.alert no muestra botones; usamos confirm nativo.
      // eslint-disable-next-line no-alert
      if (typeof window !== 'undefined' && window.confirm(`¿Eliminar el perfil "${p.nombre}"?`)) {
        onConfirm();
      }
      return;
    }
    Alert.alert(
      'Eliminar perfil',
      `¿Seguro que quieres eliminar el perfil "${p.nombre}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: onConfirm },
      ]
    );
  };

  const eliminarExamenDePerfil = (perfilKey: string, exKeyTarget: string) => {
    setPerfiles((prev) =>
      prev.map((p) =>
        p.key === perfilKey
          ? { ...p, examenes: p.examenes.filter((ex) => examenKey(ex) !== exKeyTarget) }
          : p
      )
    );
  };

  const setBusquedaPerfil = (key: string, valor: string) => {
    setBusquedaPorKey((prev) => ({ ...prev, [key]: valor }));
    if (busquedaTimerRef.current[key]) {
      clearTimeout(busquedaTimerRef.current[key]!);
      busquedaTimerRef.current[key] = null;
    }
    if (!sedeActivaId) return;
    const q = (valor || '').trim();
    if (q.length < 2) {
      setResultadosBusquedaPorKey((prev) => ({ ...prev, [key]: [] }));
      return;
    }
    busquedaTimerRef.current[key] = setTimeout(async () => {
      try {
        const res = await buscarExamenes(sedeActivaId, q);
        setResultadosBusquedaPorKey((prev) => ({ ...prev, [key]: res }));
      } catch {
        setResultadosBusquedaPorKey((prev) => ({ ...prev, [key]: [] }));
      }
    }, 250);
  };

  const agregarExamenAPerfil = (perfilKey: string, ex: ExamenBusqueda) => {
    setPerfiles((prev) =>
      prev.map((p) => {
        if (p.key !== perfilKey) return p;
        const yaPresente = p.examenes.some((e) => e.examen_id === ex.examen_id);
        if (yaPresente) return p;
        const precio = Number(ex.precio) || 0;
        return {
          ...p,
          examenes: [
            ...p.examenes,
            {
              texto_origen: ex.nombre_examen,
              examen_id: ex.examen_id,
              nombre: ex.nombre_examen,
              precio_base: precio,
              precio_propuesto: precio,
            },
          ],
        };
      })
    );
    setBusquedaPorKey((prev) => ({ ...prev, [perfilKey]: '' }));
    setResultadosBusquedaPorKey((prev) => ({ ...prev, [perfilKey]: [] }));
  };

  const abrirModalAnadirPerfil = (grupo: { sheetIndex: number; sheetName: string }) => {
    setModalAnadirPerfil({ sheetIndex: grupo.sheetIndex, sheetName: grupo.sheetName });
    setModalNuevoPerfilNombre('');
    setModalTipoSeleccionado(null);
  };

  const cerrarModalAnadirPerfil = () => {
    setModalAnadirPerfil(null);
    setModalNuevoPerfilNombre('');
    setModalTipoSeleccionado(null);
  };

  const confirmarNuevoPerfilManual = () => {
    if (!modalAnadirPerfil || !modalTipoSeleccionado) return;
    const nombreLimpio = modalNuevoPerfilNombre.trim() || 'Perfil manual';
    const stamp = Date.now();
    const tipoOpcion = modalTipoSeleccionado;
    const nuevo: PerfilEstado = {
      key: `manual|${modalAnadirPerfil.sheetIndex}|${tipoOpcion.tipo ?? 'OTRO'}|${stamp}`,
      sheet_name: modalAnadirPerfil.sheetName,
      sheet_index: modalAnadirPerfil.sheetIndex,
      tipo_emo: tipoOpcion.tipo,
      tipo_emo_label: tipoOpcion.label,
      nombre: nombreLimpio,
      examenes: [],
      examenes_sin_match: 0,
      total_precio_base: 0,
      total_precio_archivo: null,
    };
    setPerfiles((prev) => [...prev, nuevo]);
    setNombreEditadoPorKey((prev) => ({ ...prev, [nuevo.key]: nombreLimpio }));
    setExpandidos((prev) => ({ ...prev, [nuevo.key]: true }));
    cerrarModalAnadirPerfil();
  };

  const totales = useMemo(() => {
    const totalPerfiles = perfiles.length;
    const totalExamenes = perfiles.reduce((s, p) => s + p.examenes.length, 0);
    const unicos = new Map<string, number>();
    perfiles.forEach((p) =>
      p.examenes.forEach((ex) => unicos.set(examenKey(ex), Number(ex.precio_propuesto) || 0))
    );
    const sumaPropuesta = [...unicos.values()].reduce((s, n) => s + n, 0);
    return { totalPerfiles, totalExamenes, sumaPropuesta };
  }, [perfiles]);

  const perfilesPorPestana = useMemo(() => {
    const out: Array<{ sheetName: string; sheetIndex: number; perfiles: PerfilEstado[] }> = [];
    const bySheet = new Map<string, { sheetName: string; sheetIndex: number; perfiles: PerfilEstado[] }>();
    perfiles.forEach((p) => {
      const k = `${p.sheet_index}|${p.sheet_name}`;
      let g = bySheet.get(k);
      if (!g) {
        g = { sheetName: p.sheet_name, sheetIndex: p.sheet_index, perfiles: [] };
        bySheet.set(k, g);
        out.push(g);
      }
      g.perfiles.push(p);
    });
    return out.sort((a, b) => a.sheetIndex - b.sheetIndex);
  }, [perfiles]);

  useEffect(() => {
    if (perfilesPorPestana.length === 0) {
      setSheetActivoIdx(0);
      return;
    }
    setSheetActivoIdx((prev) => {
      if (prev < 0) return 0;
      if (prev >= perfilesPorPestana.length) return perfilesPorPestana.length - 1;
      return prev;
    });
  }, [perfilesPorPestana]);

  const irSheet = (delta: -1 | 1) => {
    if (perfilesPorPestana.length === 0) return;
    setSheetActivoIdx((prev) => {
      const n = perfilesPorPestana.length;
      return (prev + delta + n) % n;
    });
  };

  const grupoActivo = perfilesPorPestana[sheetActivoIdx] ?? null;

  // Mantener el chip activo del toolbar visible al avanzar/retroceder.
  useEffect(() => {
    const list = sheetToolbarRef.current;
    if (!list) return;
    if (perfilesPorPestana.length <= 1) return;
    const idx = Math.max(0, Math.min(perfilesPorPestana.length - 1, sheetActivoIdx));
    const handle = requestAnimationFrame(() => {
      try {
        list.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
      } catch {
        /* fallback en onScrollToIndexFailed */
      }
    });
    return () => cancelAnimationFrame(handle);
  }, [sheetActivoIdx, perfilesPorPestana.length]);

  const renderBtnAnadirPerfil = (grupo: { sheetIndex: number; sheetName: string }) => (
    <TouchableOpacity
      style={[
        styles.agregarPerfilBtnCompact,
        { borderColor: primaryColor + '88', backgroundColor: primaryColor + '0c' },
      ]}
      onPress={() => abrirModalAnadirPerfil(grupo)}
      activeOpacity={0.85}
    >
      <Ionicons name="add" size={16} color={primaryColor} />
      <ThemedText style={[styles.agregarPerfilBtnCompactText, { color: primaryColor }]}>
        Añadir perfil
      </ThemedText>
    </TouchableOpacity>
  );

  const continuar = () => {
    // Excluimos los perfiles "fantasma" (sin ningún examen) al pasar al
    // siguiente paso: aparecen como aviso visual en esta pantalla pero no
    // deben llegar a la base de datos. El usuario ya los vio y puede
    // editarlos si quería conservarlos.
    const perfilesGuardables = perfiles.filter((p) => p.examenes.length > 0);
    setPerfilesPropuestosGuardados(perfilesGuardables);
    router.push(flowEmo ? '/asignar-perfiles-emo' : '/asignar-cotizacion-destino');
  };

  const perfilesVacios = useMemo(
    () => perfiles.filter((p) => p.examenes.length === 0),
    [perfiles]
  );

  const volver = () => {
    router.back();
  };

  const esPdf = archivoPreview?.kind === 'pdf';
  const headerSubtitle = (
    <View style={styles.headerSubtitleRow}>
      <ThemedText style={[styles.headerSubtitle, { flex: 1 }]}>
        {flowEmo
          ? `Paso 2 de 3 · Edite nombres, tipo EMO y exámenes. No se usan precios.`
          : `Paso 2 de 3 · Asigne precios por examen y continúe a "Asignar destino".`}
      </ThemedText>
      <PerfilesOcultosInfoBubble color={primaryColor} />
    </View>
  );

  if (!archivoPreview) {
    return (
      <TuSaludScreenShell
        title="Revisar perfiles"
        onBack={volver}
        maxContentWidth={SCREEN_MAX_WIDTH}
        headerSubtitle={<ThemedText>No hay archivo importado.</ThemedText>}
      >
        <ThemedText style={styles.empty}>
          {flowEmo
            ? 'Vuelva a Perfiles EMO y suba un archivo de protocolo.'
            : 'Vuelva a la pantalla de cotizaciones y suba un archivo de protocolo.'}
        </ThemedText>
      </TuSaludScreenShell>
    );
  }

  return (
    <TuSaludScreenShell
      title="Revisar perfiles"
      onBack={volver}
      maxContentWidth={SCREEN_MAX_WIDTH}
      headerSubtitle={headerSubtitle}
      footer={
        <View
          style={[
            styles.footer,
            {
              borderTopColor: footerBorder,
              backgroundColor: footerBg,
              ...Platform.select({
                ios: {
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: -3 },
                  shadowOpacity: 0.06,
                  shadowRadius: 8,
                },
                android: { elevation: 8 },
                default: {},
              }),
            },
          ]}
        >
          <View style={styles.footerInline}>
            <TouchableOpacity
              style={[styles.footerBtnSecondary, { borderColor: primaryColor + '55' }]}
              onPress={volver}
              activeOpacity={0.85}
            >
              <Ionicons name="arrow-back" size={18} color={primaryColor} />
              <ThemedText style={{ color: primaryColor, fontSize: 15, fontWeight: '700', marginLeft: 6 }}>
                Atrás
              </ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.footerBtn,
                {
                  backgroundColor:
                    cargando || perfiles.length === 0 || !!error ? '#94a3b8' : primaryColor,
                },
              ]}
              onPress={continuar}
              activeOpacity={0.85}
              disabled={cargando || perfiles.length === 0 || !!error}
            >
              <ThemedText lightColor="#fff" darkColor="#fff" style={styles.footerBtnText}>
                {flowEmo ? 'Asignar a empresa o grupo' : 'Asignar empresa o pedido'}
              </ThemedText>
              <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 6 }} />
            </TouchableOpacity>
          </View>
        </View>
      }
    >
      {cargando ? (
        <View
          style={[
            styles.summary,
            {
              borderColor: borderColor + 'cc',
              backgroundColor: colorScheme === 'light' ? primaryColor + '06' : cardBackground,
            },
          ]}
        >
          <View style={styles.rowCenter}>
            <ActivityIndicator size="small" color={primaryColor} />
            <ThemedText style={styles.summaryBody}>Detectando perfiles…</ThemedText>
          </View>
        </View>
      ) : error ? (
        <View
          style={[
            styles.summary,
            {
              borderColor: '#b91c1c55',
              backgroundColor: '#fee2e2',
            },
          ]}
        >
          <ThemedText style={[styles.summaryBody, { color: '#b91c1c' }]}>{error}</ThemedText>
        </View>
      ) : perfiles.length === 0 ? (
        <View
          style={[
            styles.summary,
            {
              borderColor: '#f59e0b55',
              backgroundColor: '#fffbeb',
            },
          ]}
        >
          <View style={styles.rowCenter}>
            <Ionicons name="warning-outline" size={18} color="#b45309" />
            <ThemedText style={[styles.summaryBody, { color: '#92400e' }]}>
              No se detectaron perfiles con marcas (X) en este {esPdf ? 'PDF' : 'Excel'}. Puede continuar y armar
              {flowEmo ? ' los perfiles' : ' la cotización'} a mano.
            </ThemedText>
          </View>
        </View>
      ) : (
        <View style={styles.statsHeroRow}>
          <View
            style={[
              styles.statHeroTile,
              { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: primaryColor },
            ]}
          >
            <View style={[styles.statHeroIcon, { backgroundColor: primaryColor + '14' }]}>
              <Ionicons name="layers-outline" size={18} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.statHeroLabel}>Perfiles</ThemedText>
              <ThemedText style={[styles.statHeroValue, { color: primaryColor }]}>{totales.totalPerfiles}</ThemedText>
            </View>
          </View>
          <View
            style={[
              styles.statHeroTile,
              { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: '#16a34a' },
            ]}
          >
            <View style={[styles.statHeroIcon, { backgroundColor: '#16a34a14' }]}>
              <Ionicons name="flask-outline" size={18} color="#16a34a" />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.statHeroLabel}>Exámenes</ThemedText>
              <ThemedText style={[styles.statHeroValue, { color: '#16a34a' }]}>{totales.totalExamenes}</ThemedText>
            </View>
          </View>
          {!flowEmo ? (
            <View
              style={[
                styles.statHeroTile,
                { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: '#8b5cf6' },
              ]}
            >
              <View style={[styles.statHeroIcon, { backgroundColor: '#8b5cf614' }]}>
                <Ionicons name="cash-outline" size={18} color="#8b5cf6" />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.statHeroLabel}>Total propuesto</ThemedText>
                <ThemedText style={[styles.statHeroValue, { color: '#8b5cf6' }]}>
                  S/ {totales.sumaPropuesta.toFixed(2)}
                </ThemedText>
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.statHeroTile,
                { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: '#0ea5e9' },
              ]}
            >
              <View style={[styles.statHeroIcon, { backgroundColor: '#0ea5e914' }]}>
                <Ionicons name={esPdf ? 'document-text-outline' : 'grid-outline'} size={18} color="#0ea5e9" />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.statHeroLabel}>{esPdf ? 'Tablas' : 'Hojas'}</ThemedText>
                <ThemedText style={[styles.statHeroValue, { color: '#0ea5e9' }]}>
                  {perfilesPorPestana.length}
                </ThemedText>
              </View>
            </View>
          )}
        </View>
      )}

      {!cargando && !error && perfilesVacios.length > 0 && (
        <View
          style={[
            styles.summary,
            {
              borderColor: '#f59e0b55',
              backgroundColor: '#fffbeb',
              marginTop: 12,
            },
          ]}
        >
          <View style={styles.rowCenter}>
            <Ionicons name="alert-circle-outline" size={18} color="#b45309" />
            <View style={{ flex: 1, marginLeft: 8 }}>
              <ThemedText style={[styles.summaryBody, { color: '#92400e', fontWeight: '700' }]}>
                {perfilesVacios.length === 1
                  ? '1 perfil sin exámenes detectado'
                  : `${perfilesVacios.length} perfiles sin exámenes detectados`}
              </ThemedText>
              <ThemedText style={[styles.summaryHint, { color: '#92400e' }]}>
                {perfilesVacios
                  .slice(0, 6)
                  .map((p) => `${p.tipo_emo_label || 'OTRO'} · ${p.nombre}`)
                  .join(' • ')}
                {perfilesVacios.length > 6 ? ` … (+${perfilesVacios.length - 6})` : ''}
              </ThemedText>
              <ThemedText style={[styles.summaryHint, { color: '#92400e' }]}>
                Estos aparecen en el archivo pero no tienen ningún examen marcado.
                No se guardarán en la base de datos al continuar.
              </ThemedText>
            </View>
          </View>
        </View>
      )}

      {!cargando && !error && perfiles.length > 0 && (
        <View style={styles.perfilesWrap}>
          {perfilesPorPestana.length > 1 ? (
            <View
              style={[
                styles.toolbarWrap,
                {
                  backgroundColor: cardBackground,
                  borderColor: borderColor + 'cc',
                },
              ]}
            >
              <View style={styles.toolbarHeader}>
                <Ionicons name={esPdf ? 'document-text-outline' : 'grid-outline'} size={14} color={primaryColor} />
                <ThemedText style={[styles.toolbarHeaderText, { color: primaryColor }]}>
                  {esPdf ? 'Tablas detectadas' : 'Hojas del archivo'}
                </ThemedText>
                <PerfilesOcultosInfoBubble color={primaryColor} />
                <View style={styles.toolbarHeaderActions}>
                  {grupoActivo ? renderBtnAnadirPerfil(grupoActivo) : null}
                  <ThemedText style={[styles.toolbarHeaderCount, { color: primaryColor + 'cc' }]}>
                    {sheetActivoIdx + 1} / {perfilesPorPestana.length}
                  </ThemedText>
                </View>
              </View>
              <View style={styles.toolbarRow}>
                <TouchableOpacity
                  style={[styles.toolbarArrow, { borderColor, backgroundColor: cardBackground }]}
                  onPress={() => irSheet(-1)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="chevron-back" size={18} color={primaryColor} />
                </TouchableOpacity>

                <FlatList
                  ref={sheetToolbarRef}
                  horizontal
                  data={perfilesPorPestana}
                  keyExtractor={(item) => `${item.sheetIndex}-${item.sheetName}`}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.toolbarList}
                  extraData={sheetActivoIdx}
                  onScrollToIndexFailed={(info) => {
                    const list = sheetToolbarRef.current;
                    if (!list) return;
                    const offset = Math.max(0, info.averageItemLength * info.index - 24);
                    list.scrollToOffset({ offset, animated: true });
                    setTimeout(() => {
                      try {
                        list.scrollToIndex({
                          index: info.index,
                          animated: true,
                          viewPosition: 0.5,
                        });
                      } catch {
                        /* noop */
                      }
                    }, 80);
                  }}
                  renderItem={({ item, index }) => {
                    const on = index === sheetActivoIdx;
                    return (
                      <TouchableOpacity
                        style={[
                          styles.toolbarChip,
                          {
                            backgroundColor: on ? primaryColor : 'transparent',
                            borderColor: on ? primaryColor : borderColor,
                          },
                        ]}
                        onPress={() => setSheetActivoIdx(index)}
                        activeOpacity={0.82}
                      >
                        <ThemedText
                          style={[
                            styles.toolbarChipText,
                            { color: on ? '#fff' : primaryColor },
                          ]}
                        >
                          {item.sheetName}
                        </ThemedText>
                        <View
                          style={[
                            styles.toolbarChipBadge,
                            {
                              backgroundColor: on ? '#ffffff22' : primaryColor + '14',
                              borderColor: on ? '#ffffff44' : primaryColor + '44',
                            },
                          ]}
                        >
                          <ThemedText
                            style={[
                              styles.toolbarChipBadgeText,
                              { color: on ? '#fff' : primaryColor },
                            ]}
                          >
                            {item.perfiles.length}
                          </ThemedText>
                        </View>
                      </TouchableOpacity>
                    );
                  }}
                />

                <TouchableOpacity
                  style={[styles.toolbarArrow, { borderColor, backgroundColor: cardBackground }]}
                  onPress={() => irSheet(1)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {perfilesPorPestana
            .filter((_, idx) => idx === sheetActivoIdx)
            .map((grupo) => (
            <View key={`${grupo.sheetIndex}-${grupo.sheetName}`} style={styles.sheetBlock}>
              {perfilesPorPestana.length === 1 ? (
                <>
                  <View style={styles.singleSheetHeader}>
                    <Ionicons
                      name={esPdf ? 'document-text-outline' : 'grid-outline'}
                      size={14}
                      color={primaryColor}
                    />
                    <ThemedText style={[styles.singleSheetHeaderText, { color: primaryColor }]} numberOfLines={1}>
                      {grupo.sheetName}
                    </ThemedText>
                    <View
                      style={[
                        styles.singleSheetCount,
                        { borderColor: primaryColor + '44', backgroundColor: primaryColor + '12' },
                      ]}
                    >
                      <ThemedText style={[styles.singleSheetCountText, { color: primaryColor }]}>
                        {grupo.perfiles.length} perfiles
                      </ThemedText>
                    </View>
                    <PerfilesOcultosInfoBubble color={primaryColor} />
                    {renderBtnAnadirPerfil(grupo)}
                  </View>
                </>
              ) : null}
              {(() => {
                const byTipo = new Map<string, PerfilEstado[]>();
                grupo.perfiles.forEach((p) => {
                  const k = tipoGrupoKey(p);
                  const arr = byTipo.get(k) ?? [];
                  arr.push(p);
                  byTipo.set(k, arr);
                });
                const orden = [...byTipo.keys()].sort((a, b) => {
                  const ia = TIPO_ORDEN.indexOf(a as (typeof TIPO_ORDEN)[number]);
                  const ib = TIPO_ORDEN.indexOf(b as (typeof TIPO_ORDEN)[number]);
                  return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
                });

                return orden.map((tipoKey) => (
                  <View
                    key={`${grupo.sheetIndex}-${tipoKey}`}
                    style={[
                      styles.tipoSection,
                      {
                        borderColor: borderColor + 'cc',
                        backgroundColor: cardBackground,
                      },
                    ]}
                  >
                    {(() => {
                      const theme = tipoGrupoTheme(tipoKey);
                      return (
                        <View
                          style={[
                            styles.tipoSectionHead,
                            {
                              borderColor: theme.tone + '55',
                              backgroundColor: theme.tone + '12',
                            },
                          ]}
                        >
                          <View style={styles.tipoSectionHeadLeft}>
                            <View
                              style={[
                                styles.tipoSectionIconWrap,
                                { backgroundColor: theme.tone + '20', borderColor: theme.tone + '55' },
                              ]}
                            >
                              <Ionicons name={theme.icon} size={14} color={theme.tone} />
                            </View>
                            <ThemedText style={[styles.tipoSectionTitle, { color: theme.tone }]}>
                              {tipoGrupoTitulo(tipoKey)}
                            </ThemedText>
                          </View>
                          <View
                            style={[
                              styles.tipoSectionMetaPill,
                              { backgroundColor: theme.tone + '18', borderColor: theme.tone + '55' },
                            ]}
                          >
                            <ThemedText style={[styles.tipoSectionMetaText, { color: theme.tone }]}>
                              {byTipo.get(tipoKey)?.length ?? 0} perfiles
                            </ThemedText>
                          </View>
                        </View>
                      );
                    })()}

                    {(byTipo.get(tipoKey) ?? []).map((p) => {
                      const expandido = !!expandidos[p.key];
                      const tipoLabel = p.tipo_emo_label || p.tipo_emo || 'Otro';
                      const tipoInterno = p.tipo_emo ? String(p.tipo_emo).trim() : '';
                      const tipoNorm = tipoLabel.toString().trim().toUpperCase();
                      const mostrarTipoInterno =
                        !!tipoInterno &&
                        tipoNorm !== tipoInterno &&
                        !tipoNorm.includes(tipoInterno);
                      const tipoBadgeTexto = mostrarTipoInterno
                        ? `${tipoLabel} (${tipoInterno})`
                        : String(tipoLabel);
                      const sinMatch = p.examenes_sin_match;
                      const totalPerfil = p.examenes.reduce(
                        (acc, ex) => acc + Math.max(0, Number(ex.precio_propuesto) || 0),
                        0
                      );
                      const totalPerfilBase = p.examenes.reduce(
                        (acc, ex) => acc + Math.max(0, Number(ex.precio_base) || 0),
                        0
                      );
                      const totalArchivo =
                        p.total_precio_archivo != null && Number.isFinite(p.total_precio_archivo)
                          ? Number(p.total_precio_archivo)
                          : null;
                      const diferenciaArchivo =
                        totalArchivo != null ? Math.round((totalPerfil - totalArchivo) * 100) / 100 : null;
                      const hayDiscrepanciaArchivo =
                        diferenciaArchivo != null && Math.abs(diferenciaArchivo) >= 0.01;
                      return (
                        <View
                          key={p.key}
                          style={[
                            styles.perfilCard,
                            {
                              backgroundColor: cardBackground,
                              borderColor: borderColor,
                              borderLeftColor: primaryColor,
                            },
                          ]}
                        >
                          <View style={styles.perfilHead}>
                            <View style={styles.perfilHeadLeft}>
                              <View style={[styles.tipoBadge, { backgroundColor: primaryColor + '15', borderColor: primaryColor + '55' }]}>
                                <ThemedText style={[styles.tipoBadgeText, { color: primaryColor }]} numberOfLines={1}>
                                  {tipoBadgeTexto}
                                </ThemedText>
                              </View>
                              {editandoKey === p.key ? (
                                <View
                                  style={[
                                    styles.editNombreWrap,
                                    { backgroundColor: inputSurfaceColor, borderColor: primaryColor + '88' },
                                  ]}
                                >
                                  <TextInput
                                    value={nombreEditadoPorKey[p.key] ?? p.nombre ?? ''}
                                    onChangeText={(v) => setNombreEditado(p.key, v)}
                                    onBlur={() => guardarNombrePerfil(p.key)}
                                    placeholder="Nombre del perfil"
                                    placeholderTextColor={textColor + '88'}
                                    style={[styles.editNombreInput, { color: textColor }]}
                                  />
                                </View>
                              ) : (
                                <ThemedText style={styles.perfilNombre} numberOfLines={2}>
                                  {p.nombre}
                                </ThemedText>
                              )}
                              {p.notas ? (
                                <ThemedText style={styles.perfilNotas} numberOfLines={3}>
                                  {p.notas}
                                </ThemedText>
                              ) : null}
                            </View>
                            <View style={styles.perfilHeadActions}>
                              {editandoKey === p.key ? (
                                <>
                                  <TouchableOpacity
                                    style={[
                                      styles.editActionBtn,
                                      { borderColor: '#dc262655', backgroundColor: '#dc262612' },
                                    ]}
                                    onPress={() => eliminarPerfil(p)}
                                    activeOpacity={0.8}
                                    accessibilityLabel={`Eliminar perfil ${p.nombre}`}
                                  >
                                    <Ionicons name="trash-outline" size={15} color="#dc2626" />
                                    <ThemedText style={[styles.editActionBtnText, { color: '#dc2626' }]}>
                                      Eliminar
                                    </ThemedText>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={[
                                      styles.editActionBtn,
                                      { borderColor: primaryColor + '55', backgroundColor: primaryColor + '12' },
                                    ]}
                                    onPress={() => {
                                      guardarNombrePerfil(p.key);
                                      salirEdicion();
                                    }}
                                    activeOpacity={0.8}
                                    accessibilityLabel={`Guardar cambios en ${p.nombre}`}
                                  >
                                    <Ionicons name="checkmark-outline" size={16} color={primaryColor} />
                                    <ThemedText style={[styles.editActionBtnText, { color: primaryColor }]}>
                                      Listo
                                    </ThemedText>
                                  </TouchableOpacity>
                                </>
                              ) : (
                                <TouchableOpacity
                                  style={[
                                    styles.editActionBtn,
                                    { borderColor: primaryColor + '55', backgroundColor: primaryColor + '12' },
                                  ]}
                                  onPress={() => iniciarEdicion(p)}
                                  activeOpacity={0.8}
                                  accessibilityLabel={`Editar perfil ${p.nombre}`}
                                >
                                  <Ionicons name="create-outline" size={15} color={primaryColor} />
                                  <ThemedText style={[styles.editActionBtnText, { color: primaryColor }]}>
                                    Editar
                                  </ThemedText>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>

                          {editandoKey === p.key ? (
                            <View
                              style={[
                                styles.editModeHint,
                                {
                                  backgroundColor: primaryColor + '0c',
                                  borderColor: primaryColor + '33',
                                },
                              ]}
                            >
                              <Ionicons name="create-outline" size={13} color={primaryColor} />
                              <ThemedText style={[styles.editModeHintText, { color: primaryColor }]}>
                                Modo edición: cambiá nombre, tipo EMO, usá la × para quitar exámenes o buscá uno nuevo
                                abajo del listado.
                              </ThemedText>
                            </View>
                          ) : null}

                          {editandoKey === p.key ? (
                            <View style={styles.editTipoEmoRow}>
                              <ThemedText style={styles.editTipoEmoLabel}>Tipo EMO:</ThemedText>
                              <View style={styles.editTipoEmoChips}>
                                {TIPO_EMO_OPCIONES.map((opt) => {
                                  const seleccionado =
                                    (opt.tipo ?? 'OTRO') === (p.tipo_emo ?? 'OTRO');
                                  return (
                                    <TouchableOpacity
                                      key={opt.corto}
                                      onPress={() => cambiarTipoEmoPerfil(p.key, opt)}
                                      activeOpacity={0.85}
                                      style={[
                                        styles.editTipoEmoChip,
                                        {
                                          backgroundColor: seleccionado
                                            ? primaryColor
                                            : cardBackground,
                                          borderColor: seleccionado ? primaryColor : borderColor,
                                        },
                                      ]}
                                    >
                                      <ThemedText
                                        style={[
                                          styles.editTipoEmoChipText,
                                          { color: seleccionado ? '#ffffff' : primaryColor },
                                        ]}
                                      >
                                        {opt.corto}
                                      </ThemedText>
                                    </TouchableOpacity>
                                  );
                                })}
                              </View>
                            </View>
                          ) : null}

                          <View style={styles.perfilMetaRow}>
                            <ThemedText style={styles.perfilMeta}>
                              {p.examenes.length} {p.examenes.length === 1 ? 'examen' : 'exámenes'}
                              {sinMatch > 0 ? `  ·  ${sinMatch} sin coincidencia` : ''}
                            </ThemedText>
                            {!flowEmo ? (
                              <View
                                style={[
                                  styles.perfilTotalPill,
                                  { borderColor: primaryColor + '55', backgroundColor: primaryColor + '12' },
                                ]}
                              >
                                <ThemedText style={[styles.perfilTotalPillText, { color: primaryColor }]}>
                                  Total perfil: S/ {totalPerfil.toFixed(2)}
                                </ThemedText>
                                {totalArchivo != null ? (
                                  <ThemedText style={[styles.perfilTotalPillSub, { color: primaryColor + 'cc' }]}>
                                    Archivo (SIN IGV): S/ {totalArchivo.toFixed(2)}
                                  </ThemedText>
                                ) : null}
                                {Math.abs(totalPerfilBase - totalPerfil) > 0.0001 ? (
                                  <ThemedText style={[styles.perfilTotalPillSub, { color: primaryColor + 'cc' }]}>
                                    Base: S/ {totalPerfilBase.toFixed(2)}
                                  </ThemedText>
                                ) : null}
                              </View>
                            ) : null}
                          </View>
                          {!flowEmo && hayDiscrepanciaArchivo ? (
                            <View style={styles.perfilDiffAlert}>
                              <Ionicons
                                name="warning-outline"
                                size={14}
                                color="#b45309"
                                style={{ marginTop: 1 }}
                              />
                              <ThemedText style={styles.perfilDiffAlertText}>
                                El total del archivo (S/ {totalArchivo!.toFixed(2)}) no coincide con la suma real de
                                exámenes marcados (S/ {totalPerfil.toFixed(2)}). Diferencia:{' '}
                                {diferenciaArchivo! > 0 ? '+' : ''}
                                S/ {diferenciaArchivo!.toFixed(2)}.
                              </ThemedText>
                            </View>
                          ) : null}

                          <TouchableOpacity
                            style={styles.expandRow}
                            onPress={() => toggleExpand(p.key)}
                            activeOpacity={0.75}
                          >
                            <ThemedText style={[styles.expandText, { color: primaryColor }]}>
                              {expandido ? 'Ocultar exámenes' : 'Ver exámenes'}
                            </ThemedText>
                            <Ionicons
                              name={expandido ? 'chevron-up' : 'chevron-down'}
                              size={16}
                              color={primaryColor}
                            />
                          </TouchableOpacity>

                          {expandido && (
                            <ScrollView
                              style={[styles.examenesScroll, { borderTopColor: borderColor }]}
                              nestedScrollEnabled
                            >
                              {(() => {
                                // Agrupamos los exámenes por su "evaluación" original cuando el archivo
                                // la trae (p. ej. Laboratorio Clínico, Evaluación Médica Ocupacional...).
                                // Cada grupo se renderiza como una mini-tarjeta con título y dentro las
                                // especificaciones individuales con su precio editable.
                                const grupos = new Map<string, typeof p.examenes>();
                                const orden: string[] = [];
                                p.examenes.forEach((ex) => {
                                  const g = (ex.evaluacion_origen ?? '').trim();
                                  const k = g || '__sin_grupo__';
                                  if (!grupos.has(k)) {
                                    grupos.set(k, []);
                                    orden.push(k);
                                  }
                                  grupos.get(k)!.push(ex);
                                });
                                return orden.map((gk) => {
                                  const items = grupos.get(gk)!;
                                  const tieneTitulo = gk !== '__sin_grupo__';
                                  return (
                                    <View
                                      key={`${p.key}-grp-${gk}`}
                                      style={[
                                        styles.examenGroup,
                                        { borderColor: borderColor + 'aa', backgroundColor: cardBackground },
                                      ]}
                                    >
                                      {tieneTitulo ? (
                                        <View
                                          style={[
                                            styles.examenGroupHead,
                                            { borderBottomColor: borderColor + '88' },
                                          ]}
                                        >
                                          <Ionicons
                                            name="folder-open-outline"
                                            size={13}
                                            color={primaryColor}
                                          />
                                          <ThemedText
                                            style={[styles.examenGroupTitle, { color: primaryColor }]}
                                            numberOfLines={2}
                                          >
                                            {gk}
                                          </ThemedText>
                                          <View
                                            style={[
                                              styles.examenGroupCount,
                                              {
                                                backgroundColor: primaryColor + '14',
                                                borderColor: primaryColor + '40',
                                              },
                                            ]}
                                          >
                                            <ThemedText
                                              style={[styles.examenGroupCountText, { color: primaryColor }]}
                                            >
                                              {items.length}
                                            </ThemedText>
                                          </View>
                                        </View>
                                      ) : null}
                                      {items.map((ex, idx) => {
                                        const key = examenKey(ex);
                                        const desc = (ex.especificacion_origen ?? '').trim();
                                        const titulo = desc || ex.nombre;
                                        const desdeArchivo =
                                          ex.precio_archivo != null && ex.precio_archivo > 0;
                                        const noEnCatalogo = ex.examen_id == null;
                                        return (
                                          <View
                                            key={`${p.key}-${gk}-${idx}-${ex.examen_id ?? 'nf'}`}
                                            style={[
                                              styles.examenLine,
                                              { borderBottomColor: borderColor + '66' },
                                            ]}
                                          >
                                            <View style={styles.examenLineLeft}>
                                              <Ionicons
                                                name={
                                                  noEnCatalogo
                                                    ? 'help-circle-outline'
                                                    : 'checkmark-circle'
                                                }
                                                size={14}
                                                color={noEnCatalogo ? '#b45309' : primaryColor}
                                                style={{ marginTop: 2 }}
                                              />
                                              <View style={{ flex: 1 }}>
                                                <ThemedText
                                                  style={styles.examenLineText}
                                                  numberOfLines={3}
                                                >
                                                  {titulo}
                                                </ThemedText>
                                                <View style={styles.examenLineMetaRow}>
                                                  {!flowEmo && desdeArchivo ? (
                                                    <View
                                                      style={[
                                                        styles.examenChip,
                                                        {
                                                          backgroundColor: '#16a34a18',
                                                          borderColor: '#16a34a55',
                                                        },
                                                      ]}
                                                    >
                                                      <Ionicons
                                                        name="document-text-outline"
                                                        size={10}
                                                        color="#16a34a"
                                                      />
                                                      <ThemedText
                                                        style={[
                                                          styles.examenChipText,
                                                          { color: '#16a34a' },
                                                        ]}
                                                      >
                                                        Precio del archivo: S/ {ex.precio_archivo!.toFixed(2)}
                                                      </ThemedText>
                                                    </View>
                                                  ) : !flowEmo && ex.precio_base > 0 ? (
                                                    <ThemedText style={styles.examenLineBase}>
                                                      Catálogo: S/ {ex.precio_base.toFixed(2)}
                                                    </ThemedText>
                                                  ) : null}
                                                  {noEnCatalogo ? (
                                                    <View
                                                      style={[
                                                        styles.examenChip,
                                                        {
                                                          backgroundColor: '#b4530918',
                                                          borderColor: '#b4530955',
                                                        },
                                                      ]}
                                                    >
                                                      <Ionicons
                                                        name="alert-circle-outline"
                                                        size={10}
                                                        color="#b45309"
                                                      />
                                                      <ThemedText
                                                        style={[
                                                          styles.examenChipText,
                                                          { color: '#b45309' },
                                                        ]}
                                                      >
                                                        sin catálogo
                                                      </ThemedText>
                                                    </View>
                                                  ) : null}
                                                </View>
                                              </View>
                                            </View>
                                            {!flowEmo ? (
                                              <View
                                                style={[
                                                  styles.examenPriceInputWrap,
                                                  { backgroundColor: inputSurfaceColor, borderColor },
                                                ]}
                                              >
                                                <ThemedText
                                                  style={[styles.precioPrefix, { color: primaryColor }]}
                                                >
                                                  S/
                                                </ThemedText>
                                                <TextInput
                                                  value={
                                                    precioRaw[key] ??
                                                    (Number(ex.precio_propuesto) || 0).toFixed(2)
                                                  }
                                                  onChangeText={(v) => setPrecioExamen(key, v)}
                                                  keyboardType="decimal-pad"
                                                  placeholder="0.00"
                                                  placeholderTextColor={textColor + '88'}
                                                  selectTextOnFocus
                                                  style={[styles.examenPriceInput, { color: textColor }]}
                                                />
                                              </View>
                                            ) : null}
                                            {editandoKey === p.key ? (
                                              <TouchableOpacity
                                                style={[
                                                  styles.examenRemoveBtn,
                                                  { borderColor: '#dc262655', backgroundColor: '#dc262612' },
                                                ]}
                                                onPress={() => eliminarExamenDePerfil(p.key, key)}
                                                activeOpacity={0.8}
                                              >
                                                <Ionicons name="close-outline" size={14} color="#dc2626" />
                                              </TouchableOpacity>
                                            ) : null}
                                          </View>
                                        );
                                      })}
                                    </View>
                                  );
                                });
                              })()}

                              {editandoKey === p.key ? (
                                <View
                                  style={[
                                    styles.agregarExamenWrap,
                                    { borderColor: primaryColor + '44', backgroundColor: primaryColor + '08' },
                                  ]}
                                >
                                  <View style={styles.agregarExamenSearchRow}>
                                    <Ionicons name="search-outline" size={14} color={primaryColor} />
                                    <TextInput
                                      placeholder="Buscar examen del catálogo para agregar…"
                                      placeholderTextColor={textColor + '88'}
                                      value={busquedaPorKey[p.key] ?? ''}
                                      onChangeText={(v) => setBusquedaPerfil(p.key, v)}
                                      style={[styles.agregarExamenSearchInput, { color: textColor }]}
                                    />
                                  </View>
                                  {(resultadosBusquedaPorKey[p.key] ?? []).length > 0 ? (
                                    <View style={styles.agregarExamenResults}>
                                      {(resultadosBusquedaPorKey[p.key] ?? [])
                                        .slice(0, 8)
                                        .map((res) => {
                                          const yaPresente = p.examenes.some(
                                            (e) => e.examen_id === res.examen_id
                                          );
                                          return (
                                            <TouchableOpacity
                                              key={`add-${p.key}-${res.examen_id}`}
                                              style={[
                                                styles.agregarExamenResult,
                                                {
                                                  borderColor: yaPresente
                                                    ? '#94a3b855'
                                                    : primaryColor + '55',
                                                  backgroundColor: yaPresente
                                                    ? '#94a3b818'
                                                    : cardBackground,
                                                  opacity: yaPresente ? 0.55 : 1,
                                                },
                                              ]}
                                              activeOpacity={yaPresente ? 1 : 0.8}
                                              disabled={yaPresente}
                                              onPress={() => agregarExamenAPerfil(p.key, res)}
                                            >
                                              <View style={{ flex: 1 }}>
                                                <ThemedText
                                                  style={[styles.agregarExamenResultText, { color: textColor }]}
                                                  numberOfLines={2}
                                                >
                                                  {res.nombre_examen}
                                                </ThemedText>
                                                <ThemedText style={styles.agregarExamenResultSub}>
                                                  {Number(res.precio) > 0
                                                    ? `Catálogo: S/ ${Number(res.precio).toFixed(2)}`
                                                    : 'Sin precio en catálogo'}
                                                  {yaPresente ? ' · ya agregado' : ''}
                                                </ThemedText>
                                              </View>
                                              {!yaPresente ? (
                                                <Ionicons
                                                  name="add-circle"
                                                  size={20}
                                                  color={primaryColor}
                                                />
                                              ) : (
                                                <Ionicons
                                                  name="checkmark-circle"
                                                  size={18}
                                                  color="#94a3b8"
                                                />
                                              )}
                                            </TouchableOpacity>
                                          );
                                        })}
                                    </View>
                                  ) : (busquedaPorKey[p.key] ?? '').trim().length >= 2 ? (
                                    <ThemedText style={styles.agregarExamenSinRes}>
                                      Sin coincidencias en el catálogo.
                                    </ThemedText>
                                  ) : (
                                    <ThemedText style={styles.agregarExamenHint}>
                                      Escriba al menos 2 letras para buscar exámenes.
                                    </ThemedText>
                                  )}
                                </View>
                              ) : null}
                            </ScrollView>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ));
              })()}

            </View>
          ))}
        </View>
      )}

      {!flowEmo ? (
        <ThemedText style={styles.note}>
          El precio se guarda por examen y se replica en todos los perfiles donde aparezca ese examen.
        </ThemedText>
      ) : null}

      <Modal
        visible={!!modalAnadirPerfil}
        transparent
        animationType="fade"
        onRequestClose={cerrarModalAnadirPerfil}
      >
        <Pressable style={styles.modalBackdrop} onPress={cerrarModalAnadirPerfil}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderLeft}>
                <View style={[styles.modalIconBubble, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="person-add-outline" size={22} color={primaryColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.modalTitle}>Nuevo perfil</ThemedText>
                  {modalAnadirPerfil ? (
                    <ThemedText style={[styles.modalSubtitle, { color: textColor, opacity: 0.7 }]} numberOfLines={2}>
                      {modalAnadirPerfil.sheetName}
                    </ThemedText>
                  ) : null}
                </View>
              </View>
              <TouchableOpacity onPress={cerrarModalAnadirPerfil} hitSlop={8} activeOpacity={0.7}>
                <Ionicons name="close" size={22} color={textColor} style={{ opacity: 0.55 }} />
              </TouchableOpacity>
            </View>

            <ThemedText style={[styles.modalSectionLabel, { color: textColor, opacity: 0.65 }]}>
              Nombre del perfil
            </ThemedText>
            <TextInput
              value={modalNuevoPerfilNombre}
              onChangeText={setModalNuevoPerfilNombre}
              placeholder="Ej. Operativo administrativo"
              placeholderTextColor={textColor + '55'}
              style={[
                styles.modalNombreInput,
                {
                  color: textColor,
                  borderColor,
                  backgroundColor: inputSurfaceColor,
                },
              ]}
              autoCapitalize="words"
              returnKeyType="done"
            />

            <ThemedText style={[styles.modalSectionLabel, { color: textColor, opacity: 0.65, marginTop: 14 }]}>
              Tipo EMO
            </ThemedText>
            <View style={styles.modalTipoGrid}>
              {TIPO_EMO_OPCIONES.map((opt) => {
                const themeKey =
                  opt.tipo === 'PREOC'
                    ? 'PREOC'
                    : opt.tipo === 'ANUAL'
                      ? 'ANUAL'
                      : opt.tipo === 'RETIRO'
                        ? 'RETIRO'
                        : opt.tipo === 'VISITA'
                          ? 'VISITA'
                          : 'OTRO';
                const theme = tipoGrupoTheme(themeKey);
                const selected = modalTipoSeleccionado?.corto === opt.corto;
                return (
                  <TouchableOpacity
                    key={`modal-tipo-${opt.corto}`}
                    style={[
                      styles.modalTipoCard,
                      {
                        borderColor: selected ? theme.tone : theme.tone + '55',
                        backgroundColor: selected ? theme.tone + '22' : theme.tone + '10',
                        borderWidth: selected ? 2 : 1,
                      },
                    ]}
                    onPress={() => setModalTipoSeleccionado(opt)}
                    activeOpacity={0.85}
                  >
                    {selected ? (
                      <View style={styles.modalTipoSelectedMark}>
                        <Ionicons name="checkmark-circle" size={16} color={theme.tone} />
                      </View>
                    ) : null}
                    <View style={[styles.modalTipoIcon, { backgroundColor: theme.tone + '22' }]}>
                      <Ionicons name={theme.icon} size={18} color={theme.tone} />
                    </View>
                    <ThemedText style={[styles.modalTipoLabel, { color: theme.tone }]} numberOfLines={2}>
                      {opt.label}
                    </ThemedText>
                    <ThemedText style={[styles.modalTipoCorto, { color: theme.tone, opacity: 0.85 }]}>
                      {opt.corto}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={[styles.modalBtnGhost, { borderColor, flex: 1 }]}
                onPress={cerrarModalAnadirPerfil}
                activeOpacity={0.85}
              >
                <ThemedText style={[styles.modalBtnGhostText, { color: textColor, opacity: 0.75 }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtnPrimary,
                  {
                    flex: 1.4,
                    backgroundColor: modalTipoSeleccionado ? primaryColor : primaryColor + '55',
                  },
                ]}
                onPress={confirmarNuevoPerfilManual}
                disabled={!modalTipoSeleccionado}
                activeOpacity={0.85}
              >
                <Ionicons name="checkmark" size={18} color="#fff" />
                <ThemedText style={styles.modalBtnPrimaryText}>Crear perfil</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  headerSubtitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    overflow: 'visible',
    zIndex: 50,
  },
  headerSubtitle: { fontSize: 13, opacity: 0.85, lineHeight: 19 },
  empty: { fontSize: 15, lineHeight: 22, padding: 16 },

  /* Stats hero */
  statsHeroRow: { flexDirection: 'row', gap: 10, marginBottom: 16, flexWrap: 'wrap' },
  statHeroTile: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderTopWidth: 4,
    minHeight: 64,
  },
  statHeroIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statHeroLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    opacity: 0.7,
  },
  statHeroValue: { fontSize: 18, fontWeight: '800', marginTop: 2 },

  summary: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    marginBottom: 16,
  },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  summaryBody: { fontSize: 14, lineHeight: 21, opacity: 0.92, flex: 1 },
  kpiLine: { fontSize: 16, lineHeight: 22 },
  kpiRest: { fontSize: 14, opacity: 0.85 },
  summaryHint: { fontSize: 13, opacity: 0.75, marginTop: 6 },
  perfilesWrap: { gap: 12, marginBottom: 16 },

  /* Toolbar de pestañas */
  toolbarWrap: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    overflow: 'visible',
    zIndex: 20,
  },
  toolbarHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, zIndex: 30 },
  toolbarHeaderText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  toolbarHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 'auto' as never,
  },
  toolbarHeaderCount: { fontSize: 11, fontWeight: '700' },
  toolbarRow: { flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'visible' },
  toolbarArrow: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarList: { gap: 8, paddingHorizontal: 2 },
  toolbarChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    flexShrink: 0,
    minHeight: 36,
  },
  toolbarChipText: { fontSize: 12, fontWeight: '700', flexShrink: 0 },
  toolbarChipBadge: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarChipBadgeText: { fontSize: 10, fontWeight: '800' },

  /* Single-sheet header */
  singleSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 4,
    zIndex: 30,
  },
  singleSheetHeaderText: { flex: 1, fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  singleSheetCount: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  singleSheetCountText: { fontSize: 11, fontWeight: '800' },

  sheetBlock: { gap: 10 },
  sheetMetaInline: { fontSize: 12, opacity: 0.65, textAlign: 'left', marginBottom: 2 },
  tipoSection: {
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
  },
  tipoSectionHead: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tipoSectionHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tipoSectionIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipoSectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.2 },
  tipoSectionMetaPill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 8,
  },
  tipoSectionMetaText: { fontSize: 11, fontWeight: '700' },
  perfilCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 8,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  perfilHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  perfilHeadLeft: { flex: 1, flexDirection: 'column', gap: 6 },
  perfilHeadActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 32,
  },
  editActionBtnText: { fontSize: 12, fontWeight: '700' },
  editModeHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 8,
  },
  editModeHintText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  editNombreWrap: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  editNombreInput: { fontSize: 15, fontWeight: '700', paddingVertical: 0 },
  editTipoEmoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  editTipoEmoLabel: { fontSize: 12, fontWeight: '600', opacity: 0.75 },
  editTipoEmoChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  editTipoEmoChip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  editTipoEmoChipText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  examenRemoveBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  agregarExamenWrap: {
    marginTop: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 8,
  },
  agregarExamenSearchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  agregarExamenSearchInput: { flex: 1, fontSize: 13, paddingVertical: 4 },
  agregarExamenResults: { gap: 6 },
  agregarExamenResult: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  agregarExamenResultText: { fontSize: 12, fontWeight: '600' },
  agregarExamenResultSub: { fontSize: 10, opacity: 0.7, marginTop: 2 },
  agregarExamenSinRes: { fontSize: 11, opacity: 0.7, fontStyle: 'italic' },
  agregarExamenHint: { fontSize: 11, opacity: 0.55 },
  agregarPerfilBtnCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  agregarPerfilBtnCompactText: { fontSize: 12, fontWeight: '700' },
  agregarPerfilTiposBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  agregarPerfilTiposLabel: { fontSize: 12, fontWeight: '600', opacity: 0.8 },
  agregarPerfilTiposChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tipoBadge: {
    alignSelf: 'flex-start',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tipoBadgeText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  perfilNombre: { fontSize: 16, fontWeight: '700', lineHeight: 21 },
  perfilNotas: { fontSize: 12, lineHeight: 16, opacity: 0.7, marginTop: 2, fontStyle: 'italic' },
  perfilMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 },
  perfilMeta: { fontSize: 13, opacity: 0.85 },
  perfilMetaSec: { fontSize: 12, opacity: 0.65 },
  perfilTotalPill: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'flex-end',
  },
  perfilTotalPillText: { fontSize: 12, fontWeight: '700' },
  perfilTotalPillSub: { fontSize: 10, opacity: 0.9, marginTop: 1 },
  perfilDiffAlert: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#b4530944',
    backgroundColor: '#b4530912',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  perfilDiffAlertText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    color: '#b45309',
  },
  precioPrefix: { fontSize: 13, fontWeight: '700', marginRight: 6 },
  expandRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  expandText: { fontSize: 13, fontWeight: '600' },
  examenesScroll: {
    maxHeight: 240,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 6,
    paddingTop: 4,
  },
  examenLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 6,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  examenLineLeft: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  examenLineText: { flex: 1, fontSize: 13, lineHeight: 18 },
  examenLineBase: { fontSize: 11, opacity: 0.6 },
  examenLineMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  examenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  examenChipText: { fontSize: 10, fontWeight: '600' },
  examenGroup: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    marginTop: 8,
    marginBottom: 4,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  examenGroupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  examenGroupTitle: { flex: 1, fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  examenGroupCount: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  examenGroupCountText: { fontSize: 11, fontWeight: '700' },
  examenPriceInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 118,
    marginLeft: 8,
  },
  examenPriceInput: { flex: 1, fontSize: 14, paddingVertical: 0, fontWeight: '600' },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    borderRadius: 18,
    padding: 22,
    ...Platform.select({
      web: { boxShadow: '0 12px 40px rgba(15, 23, 42, 0.22)' } as object,
      default: {},
    }),
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 10,
  },
  modalHeaderLeft: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, flex: 1 },
  modalIconBubble: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  modalSubtitle: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  modalSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  modalTipoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  modalNombreInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 10 : 12,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
  },
  modalTipoCard: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 140,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
    position: 'relative',
  },
  modalTipoSelectedMark: { position: 'absolute', top: 8, right: 8 },
  modalTipoIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTipoLabel: { fontSize: 13, fontWeight: '700', lineHeight: 18 },
  modalTipoCorto: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  modalActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBtnGhost: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnGhostText: { fontSize: 14, fontWeight: '700' },
  modalBtnPrimary: {
    height: 44,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  modalBtnPrimaryText: { color: '#fff', fontSize: 14, fontWeight: '800' },

  note: { fontSize: 12, opacity: 0.6, textAlign: 'center', marginBottom: 24 },
  footer: {
    width: '100%',
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerInline: { flexDirection: 'row', gap: 10, width: '100%', paddingHorizontal: 16 },
  footerBtnSecondary: {
    flex: 0.55,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
  },
  footerBtn: {
    flex: 1.2,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    minHeight: 50,
  },
  footerBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
});
