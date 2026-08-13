import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Pressable,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { useCotizaciones, type CotizacionItem, type PerfilSnapshot } from '@/hooks/useCotizaciones';
import { usePedidos, type Pedido } from '@/hooks/usePedidos';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useIsDesktop } from '@/hooks/use-is-web';
import {
  agregarItemsListaPorExamenId,
  agruparPreviewCotizacionItems,
  buildPacientesVistaDesdeSolicitud,
  enriquecerPacientesConExamenesAdicionales,
  filtrarIndicesExtrasDesdePreviewPedido,
  buildPreviewItemsFromEmpleados,
  mergeItemsCotizacionConPreviewPedido,
  resumenPerfilesOrigenParaExamen,
  textoResumenListaOrigen,
  type GrupoPerfilCotizacion,
  type ModoVistaCotizacion,
} from '@/lib/cotizacionPreview';
import { CotizacionVistaModoChips } from '@/components/cotizaciones/CotizacionVistaModoChips';
import { CotizacionComplementariaBanner } from '@/components/cotizaciones/CotizacionComplementariaBanner';
import { PersonasPedidoPanel } from '@/components/pedidos/PersonasPedidoPanel';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { getTipoItem, type TipoEmo } from '@/lib/items';
import { WhatsappEstadoCard } from '@/components/whatsapp/WhatsappEstadoCard';
import { debeMostrarWhatsappEnVistaCliente } from '@/lib/whatsappCotizacionVisibilidad';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { useSolicitudesAgregar } from '@/hooks/useSolicitudesAgregar';
import {
  useSolicitudesVerPreciosDetalle,
  type SolicitudVerPreciosDetalle,
} from '@/hooks/useSolicitudesVerPreciosDetalle';
import { useUser } from '@/contexts/UserContext';
import {
  buildSnapshotDesdeSolicitudDetalle,
  derivarPacientesVistaDesdeSnapshot,
  derivarPreviewItemsDesdeSnapshot,
  listaPreciosSnapshotSoloNoCero,
  parseSnapshotCotizacionWizard,
  reconstruirSnapshotDesdePedidoPacientes,
  resumenEstructuraSnapshotParaDebug,
  type NuevoPedidoSnapshot,
} from '@/lib/nuevoPedidoSnapshot';

const ESTADOS_PENDIENTES_CLIENTE = ['ENVIADA_AL_CLIENTE'];

/**
 * Motivos preestablecidos que el cliente puede tocar para rellenar el campo
 * del modal de rechazo. Son sugerencias frecuentes — siempre puede escribir
 * el suyo o ampliar el seleccionado.
 */
const MOTIVOS_RECHAZO_RAPIDO: { id: string; label: string; texto: string }[] = [
  { id: 'precio', label: 'Precio fuera de presupuesto', texto: 'Los precios cotizados superan nuestro presupuesto disponible.' },
  { id: 'alcance', label: 'Alcance distinto', texto: 'El alcance de los exámenes no coincide con lo que necesitamos.' },
  { id: 'fechas', label: 'Fechas no se ajustan', texto: 'Las fechas propuestas no se ajustan a nuestra disponibilidad.' },
  { id: 'comparar', label: 'Necesito comparar', texto: 'Estamos evaluando otras propuestas antes de aprobar.' },
];
const MAX_LARGO_MOTIVO_RECHAZO = 500;

type EstadoConfig = {
  label: string;
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
};

function getEstadoConfig(estado: string | undefined): EstadoConfig {
  switch (estado) {
    case 'BORRADOR':           return { label: 'Borrador',             color: '#64748b', icon: 'create-outline' };
    case 'ENVIADA':            return { label: 'En revisión',          color: '#6366f1', icon: 'time-outline' };
    case 'ENVIADA_AL_CLIENTE': return { label: 'Aprobación pendiente', color: '#ea580c', icon: 'alert-circle' };
    case 'APROBADA':           return { label: 'Aprobada',             color: '#16a34a', icon: 'checkmark-circle' };
    case 'RECHAZADA':          return { label: 'Rechazada',            color: '#dc2626', icon: 'close-circle' };
    default:                   return { label: estado || '—',          color: '#64748b', icon: 'ellipse-outline' };
  }
}

const ETIQUETA_TIPO_EMO: Record<string, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Por visita',
};

function formatFecha(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch { return iso; }
}

function formatMoney(n: number): string {
  return n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const POLL_PEDIDO_MS = 400;
const POLL_PEDIDO_MAX_INTENTOS = 12;

/** Espera a que el pedido refleje el estado en BD tras aprobar/rechazar cotización. */
async function esperarEstadoPedido(
  obtenerPedido: (id: number) => Promise<{ estado?: string }>,
  pedidoId: number,
  estadoEsperado: string
): Promise<void> {
  for (let i = 0; i < POLL_PEDIDO_MAX_INTENTOS; i++) {
    const ped = await obtenerPedido(pedidoId);
    if (ped.estado === estadoEsperado) return;
    if (i < POLL_PEDIDO_MAX_INTENTOS - 1) {
      await new Promise((r) => setTimeout(r, POLL_PEDIDO_MS));
    }
  }
}

function flattenExamenesSnapshot(
  snap: PerfilSnapshot | null | undefined
): Array<{ id: number; nombre: string; categoria: string | null; precio: number }> {
  if (!snap?.categorias?.length) return [];
  const out: Array<{ id: number; nombre: string; categoria: string | null; precio: number }> = [];
  for (const cat of snap.categorias) {
    for (const ex of cat.examenes ?? []) {
      const precio = Number(ex.precio);
      out.push({
        id: ex.examen_id,
        nombre: ex.nombre_cliente?.trim() || ex.nombre,
        categoria: (cat.id as string | null) ?? null,
        precio: Number.isFinite(precio) ? precio : 0,
      });
    }
  }
  return out;
}

type PacienteSnapshotRaw = {
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  examenes_snapshot_json?: unknown;
};

async function cargarSnapshotPedidoWizard(
  pedidoId: number,
  meta: { empresa_id: number | null; sede_id: number | null }
): Promise<NuevoPedidoSnapshot | null> {
  const token = await storage.getToken();
  if (!token) return null;
  try {
    const data = await api.request<{ pacientes?: PacienteSnapshotRaw[] }>(
      `/api/pedidos/${pedidoId}/pacientes-examenes`,
      { token }
    );
    return reconstruirSnapshotDesdePedidoPacientes(meta, data.pacientes ?? []);
  } catch {
    return null;
  }
}

function previewToCotizacionItems(preview: PreviewCotizacionItem[]): CotizacionItem[] {
  return preview.map((p) => ({
    tipo_item: 'EXAMEN' as const,
    examen_id: p.examen_id,
    nombre: p.nombre,
    cantidad: p.cantidad,
    precio_base: p.precio_base,
    precio_final: p.precio_final,
    perfil_id: null,
    tipo_emo: null,
    perfil_origen_id: p.perfil_origen_id ?? null,
    perfil_origen_nombre: p.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: p.perfil_origen_tipo_emo ?? null,
  }));
}

export default function VerCotizacionClienteScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string; solicitudId?: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;
  const solicitudIdHint = params.solicitudId ? parseInt(String(params.solicitudId), 10) : null;
  const colorScheme = useColorScheme() ?? 'light';
  const isDark = colorScheme === 'dark';
  const compact = !useIsDesktop();

  const primary = useThemeColor({}, 'primary') as string;
  const card = useThemeColor({ light: '#ffffff', dark: '#1e293b' }, 'cardBackground') as string;
  const text = useThemeColor({}, 'text') as string;
  const muted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text') as string;
  const subtle = useThemeColor({ light: '#94a3b8', dark: '#64748b' }, 'text') as string;
  const border = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border') as string;
  const borderStrong = useThemeColor({ light: '#cbd5e1', dark: '#475569' }, 'border') as string;
  const surface = useThemeColor({ light: '#f8fafc', dark: '#0f172a' }, 'background') as string;
  const surfaceTint = useThemeColor({ light: '#f1f5f9', dark: '#1e293b' }, 'background') as string;

  const { obtenerCotizacion, obtenerItemsCotizacion, actualizarEstado } = useCotizaciones();
  const { obtenerPedido } = usePedidos();
  const { obtenerExamenesPorTipo } = useEmoPerfiles();
  const { obtenerDetalle, obtenerDetallePorComplementaria } = useSolicitudesAgregar();
  const {
    listar: listarSolicitudesPrecios,
    crear: crearSolicitudPrecios,
    loading: enviandoSolicitudPrecios,
  } = useSolicitudesVerPreciosDetalle();
  const { isCliente } = useUser();

  const [cotizacion, setCotizacion] = useState<Awaited<ReturnType<typeof obtenerCotizacion>> | null>(null);
  const [items, setItems] = useState<CotizacionItem[]>([]);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [pedidoNumero, setPedidoNumero] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [aprobando, setAprobando] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [modalAprobacion, setModalAprobacion] = useState(false);
  const [errorAprobacion, setErrorAprobacion] = useState<string | null>(null);
  const [modalRechazo, setModalRechazo] = useState(false);
  const [errorRechazo, setErrorRechazo] = useState<string | null>(null);
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [perfilesExpandidos, setPerfilesExpandidos] = useState<Set<number>>(new Set([0]));
  const [modoVista, setModoVista] = useState<ModoVistaCotizacion>('PERFILES');
  const [pacientes, setPacientes] = useState<PacienteFacturaVista[]>([]);
  const [loadingPacientes, setLoadingPacientes] = useState(false);
  const [personasExpandidas, setPersonasExpandidas] = useState<Set<number>>(() => new Set());
  const [cotizacionBaseMeta, setCotizacionBaseMeta] = useState<{
    id: number;
    numero: string;
  } | null>(null);
  const initialLoadDone = useRef(false);
  /** Evita re-ejecutar el enriquecimiento desde el pedido en cada render. */
  const enriquecimientoIntentadoRef = useRef<number | null>(null);
  const [buscarExamenTabla, setBuscarExamenTabla] = useState('');
  const [estadoGrupos, setEstadoGrupos] = useState<'idle' | 'cargando' | 'listo'>('idle');
  const [previewPedido, setPreviewPedido] = useState<PreviewCotizacionItem[]>([]);
  /** Pedido wizard: fuente única para Personas / Perfiles / Lista (precios incluidos). */
  const [snapshotPedidoWizard, setSnapshotPedidoWizard] = useState<NuevoPedidoSnapshot | null>(null);
  /**
   * Estado del flujo «cliente pide ver detalle de precios individuales».
   * `solicitudPrecios` es la última solicitud registrada (pendiente/aprobada/
   * rechazada) para este pedido; permite al cliente ver el estado y al
   * vendedor no ofrecer un botón duplicado.
   */
  const [solicitudPrecios, setSolicitudPrecios] = useState<SolicitudVerPreciosDetalle | null>(null);
  const [modalSolicitudPrecios, setModalSolicitudPrecios] = useState(false);
  const [mensajeSolicitudPrecios, setMensajeSolicitudPrecios] = useState('');
  const [errorSolicitudPrecios, setErrorSolicitudPrecios] = useState<string | null>(null);

  const cargarTodo = useCallback(async () => {
    if (!cotizacionId) { setLoading(false); return; }
    setLoading(true);
    setLoadError(null);
    enriquecimientoIntentadoRef.current = null;
    setEstadoGrupos('idle');
    setPreviewPedido([]);
    setSnapshotPedidoWizard(null);
    try {
      const [cot, itemsApi] = await Promise.all([
        obtenerCotizacion(cotizacionId),
        obtenerItemsCotizacion(cotizacionId),
      ]);
      setCotizacion(cot);
      if (cot.es_complementaria && cot.cotizacion_base_id) {
        try {
          const base = await obtenerCotizacion(cot.cotizacion_base_id);
          setCotizacionBaseMeta({
            id: base.id,
            numero: base.numero_cotizacion || `#${base.id}`,
          });
        } catch {
          setCotizacionBaseMeta(null);
        }
      } else {
        setCotizacionBaseMeta(null);
      }
      if (cot.pedido_id) {
        const ped = await obtenerPedido(cot.pedido_id);
        setPedido(ped);
        setPedidoNumero(ped?.numero_pedido ?? null);

        let snap: NuevoPedidoSnapshot | null = null;
        if (cot.es_complementaria) {
          snap = parseSnapshotCotizacionWizard(cot.wizard_snapshot_json);
          if (!snap) {
            try {
              let detalle = null;
              if (solicitudIdHint != null && Number.isFinite(solicitudIdHint)) {
                detalle = await obtenerDetalle(solicitudIdHint);
              } else if (cotizacionId) {
                detalle = await obtenerDetallePorComplementaria(cotizacionId, cot.pedido_id);
              }
              if (detalle) {
                const tokenFb = await storage.getToken();
                let pedidoPacientes: PacienteFacturaVista[] | undefined;
                if (tokenFb) {
                  const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
                    `/api/pedidos/${cot.pedido_id}/pacientes-examenes`,
                    { token: tokenFb }
                  );
                  pedidoPacientes = Array.isArray(data.pacientes) ? data.pacientes : [];
                }
                snap = buildSnapshotDesdeSolicitudDetalle(
                  detalle,
                  {
                    pedido_id: cot.pedido_id,
                    empresa_id: ped?.empresa_id ?? null,
                    sede_id: ped?.sede_id ?? null,
                  },
                  { pedidoPacientes }
                );
              }
            } catch {
              snap = null;
            }
          }
        } else {
          snap = await cargarSnapshotPedidoWizard(cot.pedido_id, {
            empresa_id: ped?.empresa_id ?? null,
            sede_id: ped?.sede_id ?? null,
          });
        }

        if (snap) {
          setSnapshotPedidoWizard(snap);
          const preview = derivarPreviewItemsDesdeSnapshot(snap);
          setItems(previewToCotizacionItems(preview));
          setPreviewPedido(preview);
          setPacientes(derivarPacientesVistaDesdeSnapshot(snap));
          setEstadoGrupos('listo');
          enriquecimientoIntentadoRef.current = cotizacionId;
          console.log('[ver-cotizacion-cliente] carga snapshot', {
            cotizacionId,
            pedidoId: cot.pedido_id,
            estado: cot.estado,
            esComplementaria: !!cot.es_complementaria,
            snapshotOk: true,
            preciosUnicos: listaPreciosSnapshotSoloNoCero(snap),
            estructura: resumenEstructuraSnapshotParaDebug(snap),
            itemsAgregados: preview.length,
            itemsCotizacionApi: itemsApi.length,
          });
        } else {
          setItems(itemsApi);
          console.log('[ver-cotizacion-cliente] carga snapshot', {
            cotizacionId,
            pedidoId: cot.pedido_id,
            estado: cot.estado,
            snapshotOk: false,
            esComplementaria: !!cot.es_complementaria,
            itemsCotizacionApi: itemsApi.map(
              (it) =>
                `${it.nombre ?? it.examen_id}×${it.cantidad}:S/${Number(it.precio_final).toFixed(2)}`
            ),
          });
        }
      } else {
        setItems(itemsApi);
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Error al cargar');
    } finally {
      setLoading(false);
    }
  }, [cotizacionId, solicitudIdHint, obtenerCotizacion, obtenerItemsCotizacion, obtenerPedido, obtenerDetalle, obtenerDetallePorComplementaria]);

  useEffect(() => {
    initialLoadDone.current = false;
    cargarTodo().then(() => { initialLoadDone.current = true; });
  }, [cargarTodo]);

  useFocusEffect(useCallback(() => {
    if (!cotizacionId || !initialLoadDone.current) return;
    obtenerCotizacion(cotizacionId).then(setCotizacion).catch(() => {});
  }, [cotizacionId, obtenerCotizacion]));

  /**
   * Completa ítems faltantes y `perfil_origen_*` desde pacientes del pedido
   * (misma lógica que `ver-cotizacion.tsx` para el vendedor).
   */
  useEffect(() => {
    if (snapshotPedidoWizard) {
      setEstadoGrupos('listo');
      return;
    }
    if (!cotizacionId || !pedido?.id || items.length === 0) return;
    if (!cotizacion) return;
    if (cotizacion.es_complementaria) {
      setEstadoGrupos('listo');
      return;
    }
    if (enriquecimientoIntentadoRef.current === cotizacionId) {
      setEstadoGrupos('listo');
      return;
    }

    let cancelled = false;
    setEstadoGrupos('cargando');

    type PacienteExamenesResp = {
      pacientes?: Array<{
        id: number;
        examenes?: Array<{ examen_id: number }>;
        perfiles_aplicados?: Array<{
          emo_perfil_id: number;
          perfil_nombre: string;
          emo_tipo?: string | null;
        }>;
        emo_perfil_id?: number | null;
        emo_tipo?: string | null;
      }>;
    };

    (async () => {
      try {
        const token = await storage.getToken();
        if (!token) return;
        const data = await api.request<PacienteExamenesResp>(
          `/api/pedidos/${pedido.id}/pacientes-examenes`,
          { token }
        );
        const listaPacientes = data.pacientes ?? [];
        if (listaPacientes.length === 0) return;

        const empleados = listaPacientes.map((pp) => ({
          examenes_asignados: (pp.examenes ?? [])
            .map((e) => Number(e.examen_id))
            .filter((n) => Number.isFinite(n) && n > 0),
          perfiles_aplicados: (pp.perfiles_aplicados ?? [])
            .map((p) => ({
              emo_perfil_id: Number(p.emo_perfil_id),
              perfil_nombre: String(p.perfil_nombre ?? ''),
              emo_tipo: (p.emo_tipo as TipoEmo) ?? 'PREOC',
            }))
            .filter((p) => Number.isFinite(p.emo_perfil_id) && p.emo_perfil_id > 0),
          emo_perfil_id: pp.emo_perfil_id ?? null,
          emo_tipo: (pp.emo_tipo as TipoEmo | null) ?? undefined,
        }));

        if (empleados.every((e) => e.examenes_asignados.length === 0)) return;

        const previewItems = await buildPreviewItemsFromEmpleados(
          empleados,
          {},
          obtenerExamenesPorTipo
        );
        if (previewItems.length === 0) return;

        if (!cancelled) setPreviewPedido(previewItems);

        setItems((prev) => {
          const merged = mergeItemsCotizacionConPreviewPedido(
            prev.map((it) => ({
              ...it,
              examen_id: it.examen_id ?? 0,
              perfil_id: it.perfil_id ?? null,
              tipo_emo: it.tipo_emo ?? null,
              perfil_origen_id: it.perfil_origen_id ?? null,
              perfil_origen_nombre: it.perfil_origen_nombre ?? null,
              perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
            })),
            previewItems
          );
          return merged as CotizacionItem[];
        });
        if (!cancelled) enriquecimientoIntentadoRef.current = cotizacionId;
      } catch {
        // Si falla, se muestra la cotización tal cual está en BD (se puede reintentar al recargar).
      } finally {
        if (!cancelled) setEstadoGrupos('listo');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cotizacionId, pedido?.id, items.length, cotizacion, obtenerExamenesPorTipo, snapshotPedidoWizard]);

  const puedeAprobarRechazar =
    !!cotizacion?.estado &&
    ESTADOS_PENDIENTES_CLIENTE.includes(cotizacion.estado) &&
    !(cotizacion.creador_tipo === 'CLIENTE' && cotizacion.estado === 'ENVIADA');

  /**
   * Agrupa los ítems usando la misma lógica que «Revisar cotización»:
   * cada perfil EMO (por `perfil_id` en línea PERFIL o `perfil_origen_id` en
   * líneas EXAMEN) es un grupo; lo demás cae en `indicesExtras`.
   */
  const { gruposPerfil, indicesExtras } = useMemo(() => {
    const previewItems: PreviewCotizacionItem[] = items.map((it) => ({
      examen_id: it.examen_id ?? 0,
      nombre: it.nombre,
      cantidad: it.cantidad,
      precio_base: it.precio_base,
      precio_final: it.precio_final,
      tipo_item: getTipoItem(it),
      perfil_id: it.perfil_id ?? null,
      tipo_emo: it.tipo_emo ?? null,
      perfil_nombre: it.perfil_nombre ?? null,
      perfil_origen_id: it.perfil_origen_id ?? null,
      perfil_origen_nombre: it.perfil_origen_nombre ?? null,
      perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
    }));
    const r = agruparPreviewCotizacionItems(previewItems);
    const extrasFiltrados = filtrarIndicesExtrasDesdePreviewPedido(
      previewItems,
      r.extras,
      previewPedido
    );
    return { gruposPerfil: r.perfiles, indicesExtras: extrasFiltrados };
  }, [items, previewPedido]);

  /** Modo grupos sólo si al menos un grupo tiene 2+ ítems o hay extras también. */
  const usarVistaPorGrupos = gruposPerfil.length > 0;
  /**
   * Ítems extras = aquellos que no caen en ningún grupo de perfil.
   * Mapeamos índices → CotizacionItem para reusar la sección «adicionales».
   */
  const examenesAdicionales: CotizacionItem[] = useMemo(
    () => indicesExtras.map((idx) => items[idx]).filter(Boolean),
    [indicesExtras, items]
  );

  const itemsParaAgrupar = useMemo(
    (): PreviewCotizacionItem[] =>
      items.map((it) => ({
        examen_id: it.examen_id ?? 0,
        nombre: it.nombre,
        cantidad: it.cantidad,
        precio_base: it.precio_base,
        precio_final: it.precio_final,
        tipo_item: getTipoItem(it),
        perfil_id: it.perfil_id ?? null,
        tipo_emo: it.tipo_emo ?? null,
        perfil_origen_id: it.perfil_origen_id ?? null,
        perfil_origen_nombre: it.perfil_origen_nombre ?? null,
        perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
      })),
    [items]
  );

  const itemsListaFiltrados = useMemo(() => {
    const agregados = agregarItemsListaPorExamenId(itemsParaAgrupar);
    const q = buscarExamenTabla.trim().toLowerCase();
    return agregados
      .filter((item) => !q || item.nombre.toLowerCase().includes(q))
      .map((item) => {
        const exId = Number(item.examen_id);
        const origIdx = items.findIndex((i) => Number(i.examen_id) === exId);
        const listaOrigenResumen = resumenPerfilesOrigenParaExamen(itemsParaAgrupar, exId);
        return {
          item,
          orig: origIdx >= 0 ? items[origIdx] : null,
          listaOrigenResumen,
        };
      });
  }, [itemsParaAgrupar, items, buscarExamenTabla]);

  const busquedaActiva = buscarExamenTabla.trim().length > 0;

  const gruposPerfilFiltrados = useMemo(() => {
    const q = buscarExamenTabla.trim().toLowerCase();
    if (!q) return gruposPerfil;
    return gruposPerfil.filter((grupo) => {
      if (grupo.nombre.toLowerCase().includes(q)) return true;
      return grupo.indices.some((idx) => items[idx]?.nombre.toLowerCase().includes(q));
    });
  }, [gruposPerfil, items, buscarExamenTabla]);

  const examenesAdicionalesFiltrados = useMemo(() => {
    const q = buscarExamenTabla.trim().toLowerCase();
    if (!q) return examenesAdicionales;
    return examenesAdicionales.filter((ex) => ex.nombre.toLowerCase().includes(q));
  }, [examenesAdicionales, buscarExamenTabla]);

  const total = useMemo(() => items.reduce((s, i) => s + i.precio_final * i.cantidad, 0), [items]);

  /**
   * Regla: cliente NO ve precios individuales de exámenes (ni dentro de
   * perfil ni de adicionales sueltos) a menos que:
   *   - No sea cliente (vendedor/manager siempre ven todo), o
   *   - El pedido tenga `cliente_ve_precios_individuales = 1` (aprobado por
   *     el vendedor tras una solicitud del cliente).
   */
  const puedeVerPreciosIndividuales = useMemo(() => {
    if (!isCliente) return true;
    return Number(pedido?.cliente_ve_precios_individuales) === 1;
  }, [isCliente, pedido?.cliente_ve_precios_individuales]);

  // Si el cliente no puede ver precios individuales y estaba en modo PLANA,
  // caemos a PERFILES (que muestra precio agregado por perfil).
  useEffect(() => {
    if (!puedeVerPreciosIndividuales && modoVista === 'PLANA') {
      setModoVista('PERFILES');
    }
  }, [puedeVerPreciosIndividuales, modoVista]);

  // Carga la última solicitud de ver-precios-detalle para este pedido (si
  // el usuario es cliente). Sirve para saber si hay una pendiente/rechazada
  // y para mostrar el estado en el banner.
  useEffect(() => {
    if (!isCliente || !pedido?.id) {
      setSolicitudPrecios(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { solicitudes } = await listarSolicitudesPrecios({ pedidoId: pedido.id });
        if (cancelled) return;
        setSolicitudPrecios(solicitudes?.[0] ?? null);
      } catch {
        if (!cancelled) setSolicitudPrecios(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isCliente, pedido?.id, listarSolicitudesPrecios]);

  const abrirModalSolicitudPrecios = useCallback(() => {
    setMensajeSolicitudPrecios('');
    setErrorSolicitudPrecios(null);
    setModalSolicitudPrecios(true);
  }, []);

  const enviarSolicitudPrecios = useCallback(async () => {
    if (!pedido?.id) return;
    setErrorSolicitudPrecios(null);
    try {
      const nueva = await crearSolicitudPrecios(
        pedido.id,
        mensajeSolicitudPrecios.trim() || undefined
      );
      setSolicitudPrecios(nueva);
      setModalSolicitudPrecios(false);
      setMensajeSolicitudPrecios('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo enviar la solicitud';
      setErrorSolicitudPrecios(msg);
    }
  }, [pedido?.id, mensajeSolicitudPrecios, crearSolicitudPrecios]);

  const getPrecioPorExamenId = useCallback(
    (examenId: number): number => {
      const it = items.find((i) => Number(i.examen_id) === examenId);
      return it ? Number(it.precio_final) || 0 : 0;
    },
    [items]
  );

  /**
   * Pacientes únicos por grupo: si hay una línea PERFIL, se usa su `cantidad`;
   * si solo hay líneas EXAMEN del perfil, tomamos el máximo de `cantidad`
   * (porque cada paciente del grupo añade +1 a cada examen del perfil).
   */
  const pacientesPorGrupo = useCallback(
    (grupo: GrupoPerfilCotizacion): number => {
      if (grupo.indicesPerfil.length > 0) {
        return grupo.indicesPerfil.reduce(
          (max, idx) => Math.max(max, items[idx]?.cantidad ?? 0),
          0
        );
      }
      return grupo.indicesExamenes.reduce(
        (max, idx) => Math.max(max, items[idx]?.cantidad ?? 0),
        0
      );
    },
    [items]
  );

  const totalPacientes = useMemo(
    () => gruposPerfil.reduce((s, g) => s + pacientesPorGrupo(g), 0),
    [gruposPerfil, pacientesPorGrupo]
  );

  const togglePerfil = useCallback((idx: number) => {
    setPerfilesExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }, []);

  const togglePersonaExpand = useCallback((id: number) => {
    setPersonasExpandidas((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const pedidoId = pedido?.id ?? cotizacion?.pedido_id;
    if (!pedidoId) {
      setPacientes([]);
      return;
    }
    if (snapshotPedidoWizard) {
      setPacientes(derivarPacientesVistaDesdeSnapshot(snapshotPedidoWizard));
      setLoadingPacientes(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingPacientes(true);
      try {
        if (cotizacion?.es_complementaria && cotizacionId) {
          let detalle = null;
          if (solicitudIdHint != null && Number.isFinite(solicitudIdHint)) {
            detalle = await obtenerDetalle(solicitudIdHint);
          } else {
            detalle = await obtenerDetallePorComplementaria(cotizacionId, pedidoId);
          }
          if (cancelled) return;
          if (detalle) {
            let pedidoPacientes: PacienteFacturaVista[] | undefined;
            if (detalle.pacientes.length === 0 && detalle.examenes.some((e) => e.solicitud_agregar_paciente_id == null)) {
              const token = await storage.getToken();
              if (token) {
                const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
                  `/api/pedidos/${pedidoId}/pacientes-examenes`,
                  { token }
                );
                pedidoPacientes = Array.isArray(data.pacientes) ? data.pacientes : [];
              }
            }
            let vista = buildPacientesVistaDesdeSolicitud(detalle, { pedidoPacientes });
            vista = await enriquecerPacientesConExamenesAdicionales(vista, obtenerExamenesPorTipo);
            setPacientes(vista);
            return;
          }
        }

        const token = await storage.getToken();
        if (!token) return;
        const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
          `/api/pedidos/${pedidoId}/pacientes-examenes`,
          { token }
        );
        const raw = Array.isArray(data.pacientes) ? data.pacientes : [];
        const enriched = await enriquecerPacientesConExamenesAdicionales(raw, obtenerExamenesPorTipo);
        if (!cancelled) setPacientes(enriched);
      } catch {
        if (!cancelled) setPacientes([]);
      } finally {
        if (!cancelled) setLoadingPacientes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    pedido?.id,
    cotizacion?.pedido_id,
    cotizacion?.es_complementaria,
    cotizacionId,
    solicitudIdHint,
    obtenerDetalle,
    obtenerDetallePorComplementaria,
    obtenerExamenesPorTipo,
    snapshotPedidoWizard,
  ]);

  const abrirModalAprobacion = useCallback(() => {
    setErrorAprobacion(null);
    setModalAprobacion(true);
  }, []);

  const cerrarModalAprobacion = useCallback(() => {
    if (aprobando) return;
    setModalAprobacion(false);
    setErrorAprobacion(null);
  }, [aprobando]);

  const irADetallePedido = useCallback(
    (pedidoId: number) => {
      router.replace({ pathname: '/detalle-pedido', params: { id: String(pedidoId) } });
    },
    []
  );

  const confirmarAprobacion = useCallback(async () => {
    if (!cotizacionId || !cotizacion?.pedido_id) return;
    const pedidoId = cotizacion.pedido_id;
    const esComplementaria = !!cotizacion.es_complementaria;
    setAprobando(true);
    setErrorAprobacion(null);
    try {
      await actualizarEstado(cotizacionId, 'APROBADA');
      if (!esComplementaria) {
        await esperarEstadoPedido(obtenerPedido, pedidoId, 'COTIZACION_APROBADA');
      }
      setModalAprobacion(false);
      irADetallePedido(pedidoId);
    } catch (err) {
      setErrorAprobacion(err instanceof Error ? err.message : 'Intente de nuevo.');
    } finally {
      setAprobando(false);
    }
  }, [cotizacionId, cotizacion?.pedido_id, cotizacion?.es_complementaria, actualizarEstado, obtenerPedido, irADetallePedido]);

  const handleRechazar = useCallback(async () => {
    if (!cotizacionId || !motivoRechazo.trim() || !cotizacion?.pedido_id) return;
    const pedidoId = cotizacion.pedido_id;
    const esComplementaria = !!cotizacion.es_complementaria;
    setRechazando(true);
    setErrorRechazo(null);
    try {
      await actualizarEstado(cotizacionId, 'RECHAZADA', { mensaje_rechazo: motivoRechazo.trim() });
      if (!esComplementaria) {
        await esperarEstadoPedido(obtenerPedido, pedidoId, 'COTIZACION_RECHAZADA');
      }
      setModalRechazo(false);
      setMotivoRechazo('');
      irADetallePedido(pedidoId);
    } catch (err) {
      setErrorRechazo(err instanceof Error ? err.message : 'Intente de nuevo.');
    } finally {
      setRechazando(false);
    }
  }, [cotizacionId, cotizacion?.pedido_id, cotizacion?.es_complementaria, motivoRechazo, actualizarEstado, obtenerPedido, irADetallePedido]);

  const shellBack = () => router.back();

  if (!cotizacionId) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={shellBack}>
        <View style={st.centered}>
          <ThemedText style={{ color: muted, fontSize: 15 }}>Cotización no válida</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loading) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={shellBack}>
        <View style={st.centered}>
          <ActivityIndicator size="large" color={primary} />
          <ThemedText style={[st.centeredText, { color: muted }]}>Cargando…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loadError || !cotizacion) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={shellBack}>
        <View style={st.centered}>
          <Ionicons name="cloud-offline-outline" size={42} color={muted} style={{ opacity: 0.6 }} />
          <ThemedText style={[st.centeredTitle, { color: text }]}>No se pudo cargar</ThemedText>
          <ThemedText style={[st.centeredText, { color: muted }]}>{loadError || 'No encontrada'}</ThemedText>
          <TouchableOpacity style={[st.retryBtn, { backgroundColor: primary }]} onPress={cargarTodo}>
            <Ionicons name="refresh" size={16} color="#fff" />
            <ThemedText style={st.retryBtnText}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      </TuSaludScreenShell>
    );
  }

  const estado = getEstadoConfig(cotizacion.estado);

  const mostrarWhatsapp = debeMostrarWhatsappEnVistaCliente(cotizacion);

  const footerNode = puedeAprobarRechazar ? (
    <View style={[st.footer, { backgroundColor: card, borderTopColor: border }]}>
      <View style={st.footerBar}>
        <TouchableOpacity
          style={[
            st.footerBtn,
            st.footerBtnReject,
            { backgroundColor: isDark ? '#7f1d1d20' : '#fff', borderColor: '#fca5a5' },
            (aprobando || rechazando) && st.disabled,
          ]}
          onPress={() => {
            setErrorRechazo(null);
            setModalRechazo(true);
          }}
          disabled={aprobando || rechazando}
          activeOpacity={0.75}
          accessibilityLabel="Rechazar"
        >
          <ThemedText style={st.footerBtnRejectText}>Rechazar</ThemedText>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            st.footerBtn,
            st.footerBtnApprove,
            (aprobando || rechazando) && st.disabled,
          ]}
          onPress={abrirModalAprobacion}
          disabled={aprobando || rechazando}
          activeOpacity={0.88}
          accessibilityLabel="Aprobar"
        >
          {aprobando ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <ThemedText style={st.footerBtnApproveText}>Aprobar</ThemedText>
          )}
        </TouchableOpacity>
      </View>
    </View>
  ) : null;

  return (
    <>
      <TuSaludScreenShell
        title="Cotización"
        onBack={shellBack}
        footer={footerNode}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: 16 }}
      >
        {/* ═══════ DOCUMENTO PRINCIPAL ═══════ */}
        <View style={[st.docCard, { backgroundColor: card, borderColor: border }]}>
          {/* franja superior con gradiente sutil */}
          <LinearGradient
            colors={isDark ? [primary + '20', primary + '08'] : [primary + '12', primary + '02']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={st.docHero}
          >
            <View style={st.docHeroTop}>
              <View style={[st.docCorner, { backgroundColor: primary }]}>
                <Ionicons name="document-text" size={20} color="#fff" />
              </View>
              <View style={st.estadoChip}>
                <View style={[st.estadoDot, { backgroundColor: estado.color }]} />
                <ThemedText style={[st.estadoChipText, { color: estado.color }]}>
                  {estado.label}
                </ThemedText>
              </View>
            </View>

            <ThemedText style={[st.docLabel, { color: muted }]}>COTIZACIÓN</ThemedText>
            <ThemedText
              style={[st.docNumero, { color: text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {cotizacion.numero_cotizacion}
            </ThemedText>

            <View style={st.docMetaInline}>
              <ThemedText style={[st.docMetaInlineText, { color: muted }]}>
                Emitida el {formatFecha((cotizacion as any).fecha)}
              </ThemedText>
              {pedidoNumero ? (
                <>
                  <View style={[st.dotSep, { backgroundColor: subtle }]} />
                  {cotizacion?.pedido_id ? (
                    <TouchableOpacity
                      onPress={() =>
                        router.push({ pathname: '/detalle-pedido', params: { id: String(cotizacion.pedido_id) } })
                      }
                      activeOpacity={0.7}
                      hitSlop={6}
                      style={st.docPedidoLink}
                      accessibilityLabel="Ver detalle del pedido"
                    >
                      <ThemedText style={[st.docMetaInlineText, { color: muted }]}>
                        Pedido{' '}
                        <ThemedText
                          style={{ color: primary, fontWeight: '700', textDecorationLine: 'underline' }}
                        >
                          {pedidoNumero}
                        </ThemedText>
                      </ThemedText>
                      <Ionicons name="open-outline" size={11} color={primary} />
                    </TouchableOpacity>
                  ) : (
                    <ThemedText style={[st.docMetaInlineText, { color: muted }]}>
                      Pedido <ThemedText style={{ color: text, fontWeight: '700' }}>{pedidoNumero}</ThemedText>
                    </ThemedText>
                  )}
                </>
              ) : null}
            </View>
          </LinearGradient>

          {/* total destacado */}
          {items.length > 0 ? (
            <View style={[st.totalBlock, compact && st.totalBlockCompact, { borderTopColor: border }]}>
              <View style={{ flex: 1 }}>
                <ThemedText style={[st.totalLabel, { color: muted }]}>
                  Importe total
                </ThemedText>
                <View style={st.totalLineRow}>
                  <ThemedText style={[st.totalMoneda, { color: muted }]}>S/</ThemedText>
                  <ThemedText
                    style={[
                      st.totalValor,
                      {
                        color:
                          cotizacion.es_complementaria && total < 0 ? '#dc2626' : text,
                      },
                    ]}
                  >
                    {formatMoney(total)}
                  </ThemedText>
                </View>
              </View>
              {!compact ? (
                <View style={[st.totalDivider, { backgroundColor: border }]} />
              ) : null}
              <View style={st.totalRight}>
                {gruposPerfil.length > 0 ? (
                  <View style={st.totalStat}>
                    <ThemedText style={[st.totalStatNum, { color: text }]}>{gruposPerfil.length}</ThemedText>
                    <ThemedText style={[st.totalStatLabel, { color: muted }]}>
                      {gruposPerfil.length === 1 ? 'perfil' : 'perfiles'}
                    </ThemedText>
                  </View>
                ) : null}
                {totalPacientes > 0 ? (
                  <View style={st.totalStat}>
                    <ThemedText style={[st.totalStatNum, { color: text }]}>{totalPacientes}</ThemedText>
                    <ThemedText style={[st.totalStatLabel, { color: muted }]}>
                      {totalPacientes === 1 ? 'trabajador' : 'trabajadores'}
                    </ThemedText>
                  </View>
                ) : null}
                {examenesAdicionales.length > 0 ? (
                  <View style={st.totalStat}>
                    <ThemedText style={[st.totalStatNum, { color: text }]}>{examenesAdicionales.length}</ThemedText>
                    <ThemedText style={[st.totalStatLabel, { color: muted }]}>
                      extras
                    </ThemedText>
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>

        {cotizacion.es_complementaria ? (
          <CotizacionComplementariaBanner
            numeroCotizacion={cotizacion.numero_cotizacion}
            numeroBase={cotizacionBaseMeta?.numero}
            total={total}
            onVerBase={
              cotizacionBaseMeta
                ? () =>
                    router.push({
                      pathname: '/ver-cotizacion-cliente',
                      params: { cotizacionId: String(cotizacionBaseMeta.id) },
                    })
                : undefined
            }
          />
        ) : null}

        {/* Panel único de avisos (aprobación, precios, mensajes) */}
        {(() => {
          const mostrarAprobacion = Boolean(puedeAprobarRechazar);
          const mostrarPrecios = Boolean(isCliente && !puedeVerPreciosIndividuales);
          const mostrarNotas = Boolean(cotizacion.notas_manager);
          const mostrarRechazo = Boolean(
            cotizacion.estado === 'RECHAZADA' && (cotizacion as any).mensaje_rechazo
          );
          if (!mostrarAprobacion && !mostrarPrecios && !mostrarNotas && !mostrarRechazo) {
            return null;
          }
          return (
            <View style={[st.avisosPanel, { backgroundColor: card, borderColor: border }]}>
              <View style={st.avisosPanelHead}>
                <Ionicons name="information-circle-outline" size={16} color={muted} />
                <ThemedText style={[st.avisosPanelTitle, { color: muted }]}>
                  Avisos
                </ThemedText>
              </View>

              {mostrarAprobacion ? (
                <View style={[st.avisoRow, { borderColor: border }]}>
                  <View style={[st.avisoAccent, { backgroundColor: isDark ? '#fdba74' : '#ea580c' }]} />
                  <View style={[st.avisoIcon, { backgroundColor: isDark ? '#7c2d1230' : '#ffedd5' }]}>
                    <Ionicons name="checkmark-circle-outline" size={18} color={isDark ? '#fdba74' : '#c2410c'} />
                  </View>
                  <View style={st.avisoBody}>
                    <ThemedText style={[st.avisoTitle, { color: text }]}>
                      Pendiente de tu aprobación
                    </ThemedText>
                    <ThemedText style={[st.avisoSub, { color: muted }]}>
                      Revisa los ítems abajo y aprueba cuando estés conforme.
                    </ThemedText>
                  </View>
                </View>
              ) : null}

              {mostrarPrecios ? (
                <View style={[st.avisoRow, { borderColor: border }]}>
                  <View style={[st.avisoAccent, { backgroundColor: isDark ? '#93c5fd' : '#2563eb' }]} />
                  <View style={[st.avisoIcon, { backgroundColor: isDark ? '#1e3a8a30' : '#eff6ff' }]}>
                    <Ionicons
                      name={
                        solicitudPrecios?.estado === 'PENDIENTE'
                          ? 'time-outline'
                          : solicitudPrecios?.estado === 'RECHAZADA'
                            ? 'close-circle-outline'
                            : 'lock-closed-outline'
                      }
                      size={18}
                      color={isDark ? '#93c5fd' : '#1d4ed8'}
                    />
                  </View>
                  <View style={st.avisoBody}>
                    <ThemedText style={[st.avisoTitle, { color: text }]}>
                      {solicitudPrecios?.estado === 'PENDIENTE'
                        ? 'Desglose de precios en revisión'
                        : solicitudPrecios?.estado === 'RECHAZADA'
                          ? 'Solicitud de desglose rechazada'
                          : 'Precios solo por perfil'}
                    </ThemedText>
                    <ThemedText style={[st.avisoSub, { color: muted }]}>
                      {solicitudPrecios?.estado === 'PENDIENTE'
                        ? 'El vendedor debe aprobar tu pedido para ver el precio de cada examen.'
                        : solicitudPrecios?.estado === 'RECHAZADA'
                          ? solicitudPrecios.mensaje_rechazo ||
                            'Puedes volver a solicitar el desglose si lo necesitas.'
                          : 'No ves el precio individual de cada examen. Puedes pedirle al vendedor que lo habilite.'}
                    </ThemedText>
                    {solicitudPrecios?.estado !== 'PENDIENTE' ? (
                      <TouchableOpacity
                        style={[st.avisoActionBtn, { borderColor: border, backgroundColor: surface }]}
                        onPress={abrirModalSolicitudPrecios}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="paper-plane-outline" size={14} color={primary} />
                        <ThemedText style={[st.avisoActionText, { color: primary }]}>
                          {solicitudPrecios?.estado === 'RECHAZADA'
                            ? 'Volver a solicitar'
                            : 'Solicitar desglose'}
                        </ThemedText>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ) : null}

              {mostrarNotas ? (
                <View style={[st.avisoRow, { borderColor: border }]}>
                  <View style={[st.avisoAccent, { backgroundColor: primary }]} />
                  <View style={[st.avisoIcon, { backgroundColor: primary + '18' }]}>
                    <Ionicons name="chatbubble-ellipses-outline" size={18} color={primary} />
                  </View>
                  <View style={st.avisoBody}>
                    <ThemedText style={[st.avisoTitle, { color: text }]}>
                      Mensaje del vendedor
                    </ThemedText>
                    <ThemedText style={[st.avisoSub, { color: muted }]}>
                      {cotizacion.notas_manager}
                    </ThemedText>
                  </View>
                </View>
              ) : null}

              {mostrarRechazo ? (
                <View style={[st.avisoRow, { borderColor: border }]}>
                  <View style={[st.avisoAccent, { backgroundColor: '#dc2626' }]} />
                  <View style={[st.avisoIcon, { backgroundColor: isDark ? '#7f1d1d30' : '#fee2e2' }]}>
                    <Ionicons name="alert-circle-outline" size={18} color="#dc2626" />
                  </View>
                  <View style={st.avisoBody}>
                    <ThemedText style={[st.avisoTitle, { color: text }]}>
                      Motivo de rechazo
                    </ThemedText>
                    <ThemedText style={[st.avisoSub, { color: muted }]}>
                      {(cotizacion as any).mensaje_rechazo}
                    </ThemedText>
                  </View>
                </View>
              ) : null}
            </View>
          );
        })()}

        {/* ═══════ ÍTEMS DE LA COTIZACIÓN ═══════ */}
        <View style={[st.itemsSectionCard, { backgroundColor: card, borderColor: border }]}>
          <View style={st.seccionHeader}>
            <ThemedText style={[st.seccionTitulo, { color: text }]}>
              Ítems de la cotización
            </ThemedText>
          </View>

          {mostrarWhatsapp && cotizacionId ? (
            <WhatsappEstadoCard
              cotizacionId={cotizacionId}
              variant="inline"
              ocultarSiVacio
              containerStyle={{ marginBottom: 12 }}
            />
          ) : null}

          {items.length > 0 ? (
            <View style={st.filtrosRow}>
              <View style={[st.buscarWrap, { borderColor: border, backgroundColor: surface }]}>
                <Ionicons name="search" size={17} color={muted} />
                <TextInput
                  style={[st.buscarInput, { color: text }]}
                  placeholder="Buscar ítem…"
                  placeholderTextColor={muted}
                  value={buscarExamenTabla}
                  onChangeText={setBuscarExamenTabla}
                  autoCapitalize="none"
                />
                {buscarExamenTabla.length > 0 ? (
                  <TouchableOpacity onPress={() => setBuscarExamenTabla('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={17} color={muted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          ) : null}

          {items.length > 0 ? (
            <CotizacionVistaModoChips
              value={modoVista}
              onChange={setModoVista}
              excludeModes={puedeVerPreciosIndividuales ? undefined : ['PLANA']}
            />
          ) : null}

          {items.length === 0 ? (
            <View style={[st.tablaVacia, { borderColor: border, backgroundColor: surface }]}>
              <Ionicons name="list-outline" size={36} color={primary} style={{ opacity: 0.4 }} />
              <ThemedText style={[st.tablaVaciaText, { color: muted }]}>
                Esta cotización no tiene ítems.
              </ThemedText>
            </View>
          ) : modoVista === 'PERSONAS' ? (
            <PersonasPedidoPanel
              pacientes={pacientes}
              loading={loadingPacientes}
              expandidas={personasExpandidas}
              onToggle={togglePersonaExpand}
              verPreciosCotizacion
              getPrecioExamen={getPrecioPorExamenId}
              primaryColor={primary}
              mostrarPreciosIndividuales={puedeVerPreciosIndividuales}
            />
          ) : modoVista === 'PLANA' ? (
            <View style={[st.extrasList, { backgroundColor: card, borderColor: border }]}>
              {itemsListaFiltrados.length === 0 ? (
                <View style={st.tablaFilaVacia}>
                  <ThemedText style={[st.tablaVaciaText, { color: muted }]}>
                    Ningún ítem coincide con la búsqueda
                  </ThemedText>
                </View>
              ) : (
                itemsListaFiltrados.map(({ item, orig, listaOrigenResumen }, idx) => {
                  const precio = orig?.precio_final ?? item.precio_final;
                  const sub = precio * item.cantidad;
                  const last = idx === itemsListaFiltrados.length - 1;
                  return (
                    <View
                      key={`plana-${item.examen_id}-${idx}`}
                      style={[
                        st.extraLine,
                        !last && { borderBottomColor: border, borderBottomWidth: StyleSheet.hairlineWidth },
                      ]}
                    >
                      <View style={st.extraLeft}>
                        <ThemedText style={[st.extraName, { color: text }]} numberOfLines={2}>
                          {item.nombre}
                        </ThemedText>
                        {listaOrigenResumen.length > 0 ? (
                          <ThemedText style={[st.listaOrigenMeta, { color: muted }]} numberOfLines={3}>
                            {textoResumenListaOrigen(listaOrigenResumen)}
                          </ThemedText>
                        ) : null}
                        <ThemedText style={[st.extraUnit, { color: muted }]}>
                          {item.cantidad} × S/ {formatMoney(precio)}
                        </ThemedText>
                      </View>
                      <ThemedText style={[st.extraSubtotal, { color: text }]}>
                        S/ {formatMoney(sub)}
                      </ThemedText>
                    </View>
                  );
                })
              )}
            </View>
          ) : modoVista === 'PERFILES' && estadoGrupos === 'cargando' ? (
            <View style={[st.tablaVacia, { borderColor: border, backgroundColor: surface }]}>
              <ActivityIndicator size="small" color={primary} />
              <ThemedText style={[st.tablaVaciaText, { color: muted }]}>
                Organizando ítems por perfil…
              </ThemedText>
            </View>
          ) : (
              <>
            {/* Perfiles */}
            {usarVistaPorGrupos ? (
              <View style={st.groupSection}>
                <View style={st.groupTitleRow}>
                  <View style={[st.groupIcon, { backgroundColor: primary + '14' }]}>
                    <Ionicons name="layers" size={16} color={primary} />
                  </View>
                  <ThemedText style={[st.groupTitle, { color: text }]}>
                    Perfiles cotizados
                  </ThemedText>
                  <View style={[st.countPill, { backgroundColor: surfaceTint }]}>
                    <ThemedText style={[st.countPillText, { color: muted }]}>{gruposPerfilFiltrados.length}</ThemedText>
                  </View>
                </View>

                {gruposPerfilFiltrados.length === 0 && busquedaActiva ? (
                  <View style={st.tablaFilaVacia}>
                    <ThemedText style={[st.tablaVaciaText, { color: muted }]}>
                      Ningún ítem coincide con la búsqueda
                    </ThemedText>
                  </View>
                ) : null}

                {gruposPerfilFiltrados.map((grupo, idx) => {
                  const expandido = perfilesExpandidos.has(idx);
                  const tipoEmo = grupo.tipoEmo ? (ETIQUETA_TIPO_EMO[grupo.tipoEmo] ?? grupo.tipoEmo) : null;
                  const pacientes = pacientesPorGrupo(grupo);

                  /** Línea PERFIL (si existe) → muestra precio paquete; en ese caso los
                   *  exámenes se sacan de su `examenes_snapshot_json`. */
                  const lineaPerfil = grupo.indicesPerfil.length > 0
                    ? items[grupo.indicesPerfil[0]]
                    : null;

                  /** Subtotal: suma de todos los ítems del grupo (perfil + exámenes). */
                  const subtotal = grupo.indices.reduce(
                    (s, i) => s + (items[i]?.precio_final ?? 0) * (items[i]?.cantidad ?? 0),
                    0
                  );

                  /**
                   * Lista de exámenes a mostrar:
                   *  - Si hay línea PERFIL → usar `examenes_snapshot_json` (legacy/cliente).
                   *  - Si solo hay líneas EXAMEN con perfil_origen_* → mostrar esas líneas
                   *    con su precio cotizado.
                   */
                  let examenesParaMostrar: Array<{
                    id: number;
                    nombre: string;
                    categoria: string | null;
                    precio: number;
                    cantidad?: number;
                  }> = [];
                  if (grupo.indicesExamenes.length > 0) {
                    examenesParaMostrar = grupo.indicesExamenes
                      .map((i) => items[i])
                      .filter(Boolean)
                      .map((it) => ({
                        id: it.examen_id ?? 0,
                        nombre: it.nombre,
                        categoria: null,
                        precio: it.precio_final,
                        cantidad: it.cantidad,
                      }));
                  } else if (lineaPerfil) {
                    examenesParaMostrar = flattenExamenesSnapshot(lineaPerfil.examenes_snapshot);
                  }
                  const tieneExamenes = examenesParaMostrar.length > 0;

                  /** Para el header: precio "por paciente" (si hay línea PERFIL) o
                   *  cuántos exámenes incluye el paquete. */
                  const precioUnitarioPerfil = lineaPerfil ? lineaPerfil.precio_final : null;

                  return (
                    <View key={grupo.key} style={[st.perfilCard, { backgroundColor: card, borderColor: border }]}>
                      <Pressable
                        onPress={() => tieneExamenes && togglePerfil(idx)}
                        style={({ pressed }) => [
                          st.perfilHead,
                          pressed && tieneExamenes && { backgroundColor: surfaceTint },
                        ]}
                      >
                        <View style={st.perfilHeadLeft}>
                          <View style={st.perfilNumRow}>
                            <View style={[st.perfilNum, { backgroundColor: primary }]}>
                              <ThemedText style={st.perfilNumText}>{idx + 1}</ThemedText>
                            </View>
                            {tipoEmo ? (
                              <ThemedText style={[st.perfilTipoEmo, { color: primary }]}>
                                {tipoEmo}
                              </ThemedText>
                            ) : null}
                          </View>
                          <ThemedText style={[st.perfilNombre, { color: text }]} numberOfLines={2}>
                            {grupo.nombre}
                          </ThemedText>
                          <View style={st.perfilSubRow}>
                            <Ionicons name="people-outline" size={13} color={muted} />
                            <ThemedText style={[st.perfilSubText, { color: muted }]}>
                              {pacientes} {pacientes === 1 ? 'trabajador' : 'trabajadores'}
                              {precioUnitarioPerfil != null
                                ? ` × S/ ${formatMoney(precioUnitarioPerfil)}`
                                : tieneExamenes
                                  ? ` · ${examenesParaMostrar.length} exámenes`
                                  : ''}
                            </ThemedText>
                          </View>
                        </View>
                        <View style={st.perfilHeadRight}>
                          <ThemedText style={[st.perfilSubtotal, { color: text }]}>
                            S/ {formatMoney(subtotal)}
                          </ThemedText>
                          {tieneExamenes ? (
                            <View style={st.perfilChev}>
                              <Ionicons
                                name={expandido ? 'chevron-up' : 'chevron-down'}
                                size={18}
                                color={primary}
                              />
                              <ThemedText style={[st.perfilChevText, { color: primary }]}>
                                {examenesParaMostrar.length} exámenes
                              </ThemedText>
                            </View>
                          ) : null}
                        </View>
                      </Pressable>

                      {expandido && tieneExamenes ? (
                        <View style={[st.examPanel, { backgroundColor: surfaceTint, borderTopColor: border }]}>
                          <ThemedText style={[st.examPanelHint, { color: muted }]}>
                            {puedeVerPreciosIndividuales
                              ? (lineaPerfil
                                  ? 'Exámenes incluidos en este perfil · precio referencial por examen'
                                  : 'Exámenes del perfil · precio cotizado por examen')
                              : 'Exámenes incluidos en este perfil'}
                          </ThemedText>

                          {(() => {
                            const cats = new Map<string, typeof examenesParaMostrar>();
                            for (const ex of examenesParaMostrar) {
                              const c = ex.categoria || (lineaPerfil ? 'Otros' : 'Exámenes');
                              if (!cats.has(c)) cats.set(c, []);
                              cats.get(c)!.push(ex);
                            }
                            return Array.from(cats.entries()).map(([cat, exs]) => (
                              <View key={cat} style={st.examCat}>
                                <ThemedText style={[st.examCatLabel, { color: subtle }]}>
                                  {cat}
                                </ThemedText>
                                {exs.map((ex, i) => (
                                  <View
                                    key={`${ex.id}-${i}`}
                                    style={[
                                      st.examLine,
                                      i < exs.length - 1 && { borderBottomColor: border, borderBottomWidth: StyleSheet.hairlineWidth },
                                    ]}
                                  >
                                    <View style={[st.examDot, { backgroundColor: primary + '40' }]} />
                                    <ThemedText style={[st.examName, { color: text }]} numberOfLines={2}>
                                      {ex.nombre}
                                    </ThemedText>
                                    {puedeVerPreciosIndividuales ? (
                                      <ThemedText style={[st.examMoney, { color: ex.precio > 0 ? text : subtle }]}>
                                        S/ {formatMoney(ex.precio)}
                                      </ThemedText>
                                    ) : null}
                                  </View>
                                ))}
                              </View>
                            ));
                          })()}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Exámenes adicionales */}
            {examenesAdicionalesFiltrados.length > 0 ? (
              <View style={st.groupSection}>
                <View style={st.groupTitleRow}>
                  <View style={[st.groupIcon, { backgroundColor: primary + '14' }]}>
                    <Ionicons name="flask" size={16} color={primary} />
                  </View>
                  <ThemedText style={[st.groupTitle, { color: text }]}>
                    {gruposPerfil.length > 0 ? 'Exámenes adicionales' : 'Exámenes'}
                  </ThemedText>
                  <View style={[st.countPill, { backgroundColor: surfaceTint }]}>
                    <ThemedText style={[st.countPillText, { color: muted }]}>{examenesAdicionalesFiltrados.length}</ThemedText>
                  </View>
                </View>

                {puedeVerPreciosIndividuales ? (
                  <View style={[st.extrasList, { backgroundColor: card, borderColor: border }]}>
                    {examenesAdicionalesFiltrados.map((ex, idx) => {
                      const sub = ex.precio_final * ex.cantidad;
                      const last = idx === examenesAdicionalesFiltrados.length - 1;
                      return (
                        <View
                          key={`ex-${idx}`}
                          style={[
                            st.extraLine,
                            !last && { borderBottomColor: border, borderBottomWidth: StyleSheet.hairlineWidth },
                          ]}
                        >
                          <View style={st.extraLeft}>
                            <ThemedText style={[st.extraName, { color: text }]} numberOfLines={2}>
                              {ex.nombre}
                            </ThemedText>
                            <ThemedText style={[st.extraUnit, { color: muted }]}>
                              {ex.cantidad} × S/ {formatMoney(ex.precio_final)}
                            </ThemedText>
                          </View>
                          <ThemedText style={[st.extraSubtotal, { color: text }]}>
                            S/ {formatMoney(sub)}
                          </ThemedText>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View style={st.adicionalesChipList}>
                    {examenesAdicionalesFiltrados.map((ex, idx) => (
                      <View
                        key={`adic-chip-${idx}`}
                        style={[st.adicionalChip, { borderColor: '#fdba74', backgroundColor: '#fff7ed' }]}
                      >
                        <Ionicons name="flask-outline" size={13} color="#c2410c" />
                        <ThemedText
                          style={[st.adicionalChipText, { color: '#9a3412' }]}
                          numberOfLines={2}
                        >
                          {ex.nombre}
                        </ThemedText>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            ) : null}
              </>
            )}
        </View>

        {puedeAprobarRechazar ? (
          <View style={[st.hint, { backgroundColor: isDark ? '#42200625' : '#fffbeb', borderColor: '#fde68a' }]}>
            <Ionicons name="bulb-outline" size={16} color="#b45309" />
            <ThemedText style={st.hintText}>
              Revise el detalle antes de aprobar. La aprobación es definitiva.
            </ThemedText>
          </View>
        ) : null}
      </TuSaludScreenShell>

      {/* Popup confirmar aprobación */}
      <Modal visible={modalAprobacion} animationType="fade" transparent statusBarTranslucent>
        <Pressable style={st.popupOverlay} onPress={cerrarModalAprobacion}>
          <Pressable
            style={[st.popupCard, { backgroundColor: card, borderColor: border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[st.popupIconCircle, { backgroundColor: isDark ? '#14532d40' : '#dcfce7' }]}>
              <Ionicons name="checkmark-circle" size={36} color="#16a34a" />
            </View>
            <ThemedText style={[st.popupTitle, { color: text }]}>¿Aprobar cotización?</ThemedText>
            <ThemedText style={[st.popupSub, { color: muted }]}>
              Esta acción es definitiva. El vendedor será notificado y podrá continuar con el pedido.
            </ThemedText>

            <View style={[st.popupResumen, { backgroundColor: surfaceTint, borderColor: border }]}>
              <View style={st.popupResumenRow}>
                <ThemedText style={[st.popupResumenLabel, { color: muted }]}>Cotización</ThemedText>
                <ThemedText style={[st.popupResumenVal, { color: text }]} numberOfLines={1}>
                  {cotizacion.numero_cotizacion}
                </ThemedText>
              </View>
              {pedidoNumero ? (
                <View style={st.popupResumenRow}>
                  <ThemedText style={[st.popupResumenLabel, { color: muted }]}>Pedido</ThemedText>
                  <ThemedText style={[st.popupResumenVal, { color: text }]}>{pedidoNumero}</ThemedText>
                </View>
              ) : null}
              <View style={[st.popupResumenDivider, { backgroundColor: border }]} />
              <View style={st.popupResumenRow}>
                <ThemedText style={[st.popupResumenLabel, { color: muted }]}>Importe total</ThemedText>
                <ThemedText style={[st.popupTotal, { color: text }]}>S/ {formatMoney(total)}</ThemedText>
              </View>
            </View>

            {errorAprobacion ? (
              <View style={[st.popupError, { backgroundColor: isDark ? '#7f1d1d30' : '#fef2f2', borderColor: '#fecaca' }]}>
                <Ionicons name="alert-circle" size={18} color="#dc2626" />
                <ThemedText style={st.popupErrorText}>{errorAprobacion}</ThemedText>
              </View>
            ) : null}

            <View style={[st.popupActions, compact && st.popupActionsCompact]}>
              <TouchableOpacity
                style={[st.popupBtnSecondary, compact && st.popupBtnFull, { borderColor: border, backgroundColor: surface }]}
                onPress={cerrarModalAprobacion}
                disabled={aprobando}
                activeOpacity={0.8}
              >
                <ThemedText style={[st.popupBtnSecondaryText, { color: muted }]}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[st.popupBtnPrimary, st.popupBtnApprove, compact && st.popupBtnFull, aprobando && st.disabled]}
                onPress={confirmarAprobacion}
                disabled={aprobando}
                activeOpacity={0.88}
              >
                {aprobando ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <ThemedText style={st.popupBtnPrimaryText}>Aprobar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
            {aprobando ? (
              <ThemedText style={[st.popupSyncHint, { color: muted }]}>
                Actualizando estado del pedido…
              </ThemedText>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Popup rechazar (centrado) */}
      <Modal visible={modalRechazo} animationType="fade" transparent statusBarTranslucent>
        <Pressable
          style={st.popupOverlay}
          onPress={() => {
            if (!rechazando) {
              setModalRechazo(false);
              setMotivoRechazo('');
              setErrorRechazo(null);
            }
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={st.popupKeyboardWrap}
            pointerEvents="box-none"
          >
            <Pressable
              style={[st.popupCard, st.rejectPopupCard, { backgroundColor: card, borderColor: border }]}
              onPress={(e) => e.stopPropagation()}
            >
              <View style={[st.popupIconCircle, { backgroundColor: isDark ? '#7f1d1d40' : '#fee2e2' }]}>
                <Ionicons name="close-circle" size={32} color="#dc2626" />
              </View>
              <ThemedText style={[st.popupTitle, { color: text }]}>Rechazar cotización</ThemedText>
              <ThemedText style={[st.popupSub, st.rejectPopupSub, { color: muted }]}>
                Indica el motivo. Se enviará al vendedor.
              </ThemedText>

              <View style={st.motivosRow}>
                {MOTIVOS_RECHAZO_RAPIDO.map((m) => {
                  const activo = motivoRechazo.trim() === m.texto.trim() && m.texto !== '';
                  return (
                    <TouchableOpacity
                      key={m.id}
                      style={[
                        st.motivoChip,
                        {
                          borderColor: activo ? '#dc2626' : border,
                          backgroundColor: activo
                            ? isDark
                              ? '#7f1d1d30'
                              : '#fee2e2'
                            : surface,
                        },
                      ]}
                      onPress={() => {
                        if (rechazando) return;
                        setErrorRechazo(null);
                        setMotivoRechazo(m.texto);
                      }}
                      activeOpacity={0.85}
                    >
                      <ThemedText
                        style={[st.motivoChipText, { color: activo ? '#dc2626' : text }]}
                        numberOfLines={1}
                      >
                        {m.label}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={st.sheetFieldHead}>
                <ThemedText style={[st.sheetSectionLabel, { color: subtle }]}>Motivo</ThemedText>
                <ThemedText
                  style={[
                    st.motivoContador,
                    {
                      color:
                        motivoRechazo.length > MAX_LARGO_MOTIVO_RECHAZO - 30 ? '#dc2626' : subtle,
                    },
                  ]}
                >
                  {motivoRechazo.length}/{MAX_LARGO_MOTIVO_RECHAZO}
                </ThemedText>
              </View>
              <TextInput
                style={[
                  st.textArea,
                  st.rejectTextArea,
                  {
                    borderColor: motivoRechazo.trim() ? '#fca5a5' : border,
                    color: text,
                    backgroundColor: surface,
                  },
                ]}
                multiline
                value={motivoRechazo}
                onChangeText={(t) => {
                  setMotivoRechazo(t.slice(0, MAX_LARGO_MOTIVO_RECHAZO));
                  if (errorRechazo) setErrorRechazo(null);
                }}
                placeholder="Escribe el motivo…"
                placeholderTextColor={(muted as string) + '99'}
                editable={!rechazando}
                textAlignVertical="top"
              />

              {errorRechazo ? (
                <View
                  style={[
                    st.popupError,
                    { backgroundColor: isDark ? '#7f1d1d30' : '#fef2f2', borderColor: '#fecaca' },
                  ]}
                >
                  <Ionicons name="alert-circle" size={18} color="#dc2626" />
                  <ThemedText style={st.popupErrorText}>{errorRechazo}</ThemedText>
                </View>
              ) : null}

              <View style={[st.popupActions, compact && st.popupActionsCompact]}>
                <TouchableOpacity
                  style={[
                    st.popupBtnSecondary,
                    compact && st.popupBtnFull,
                    { borderColor: border, backgroundColor: surface },
                  ]}
                  onPress={() => {
                    setModalRechazo(false);
                    setMotivoRechazo('');
                    setErrorRechazo(null);
                  }}
                  disabled={rechazando}
                  activeOpacity={0.8}
                >
                  <ThemedText style={[st.popupBtnSecondaryText, { color: muted }]}>Cancelar</ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    st.popupBtnPrimary,
                    st.popupBtnReject,
                    compact && st.popupBtnFull,
                    (!motivoRechazo.trim() || rechazando) && st.disabled,
                  ]}
                  onPress={handleRechazar}
                  disabled={rechazando || !motivoRechazo.trim()}
                  activeOpacity={0.88}
                >
                  {rechazando ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <ThemedText style={st.popupBtnPrimaryText}>Rechazar</ThemedText>
                  )}
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      {/* Popup: solicitar ver detalle de precios */}
      <Modal visible={modalSolicitudPrecios} animationType="fade" transparent statusBarTranslucent>
        <Pressable
          style={st.popupOverlay}
          onPress={() => (enviandoSolicitudPrecios ? undefined : setModalSolicitudPrecios(false))}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={{ width: '100%', maxWidth: 460 }}
          >
            <Pressable
              style={[st.popupCard, { backgroundColor: card, borderColor: border }]}
              onPress={(e) => e.stopPropagation()}
            >
              <View style={[st.popupIconCircle, { backgroundColor: isDark ? '#1d4ed830' : '#dbeafe' }]}>
                <Ionicons name="lock-open-outline" size={30} color={isDark ? '#93c5fd' : '#1d4ed8'} />
              </View>
              <ThemedText style={[st.popupTitle, { color: text }]}>
                Solicitar ver desglose de precios
              </ThemedText>
              <ThemedText style={[st.popupSub, { color: muted }]}>
                Envía al vendedor un pedido para ver el precio individual de cada examen. Cuando lo apruebe, los precios se desbloquearán en esta cotización y en la factura del pedido.
              </ThemedText>

              <View style={{ width: '100%', gap: 6 }}>
                <ThemedText style={[st.popupResumenLabel, { color: muted }]}>
                  Mensaje al vendedor (opcional)
                </ThemedText>
                <TextInput
                  style={[
                    st.motivoInput,
                    { color: text, borderColor: border, backgroundColor: surface },
                  ]}
                  placeholder="Ej. Necesito revisar el desglose para nuestro presupuesto interno."
                  placeholderTextColor={muted}
                  value={mensajeSolicitudPrecios}
                  onChangeText={setMensajeSolicitudPrecios}
                  multiline
                  numberOfLines={4}
                  maxLength={MAX_LARGO_MOTIVO_RECHAZO}
                />
              </View>

              {errorSolicitudPrecios ? (
                <View
                  style={[
                    st.popupError,
                    {
                      backgroundColor: isDark ? '#7f1d1d30' : '#fef2f2',
                      borderColor: '#fecaca',
                    },
                  ]}
                >
                  <Ionicons name="alert-circle" size={18} color="#dc2626" />
                  <ThemedText style={st.popupErrorText}>{errorSolicitudPrecios}</ThemedText>
                </View>
              ) : null}

              <View style={[st.popupActions, compact && st.popupActionsCompact]}>
                <TouchableOpacity
                  style={[
                    st.popupBtnSecondary,
                    compact && st.popupBtnFull,
                    { borderColor: border, backgroundColor: surface },
                  ]}
                  onPress={() => setModalSolicitudPrecios(false)}
                  disabled={enviandoSolicitudPrecios}
                  activeOpacity={0.8}
                >
                  <ThemedText style={[st.popupBtnSecondaryText, { color: muted }]}>
                    Cancelar
                  </ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    st.popupBtnPrimary,
                    compact && st.popupBtnFull,
                    enviandoSolicitudPrecios && st.disabled,
                    { backgroundColor: '#1d4ed8' },
                  ]}
                  onPress={enviarSolicitudPrecios}
                  disabled={enviandoSolicitudPrecios}
                  activeOpacity={0.88}
                >
                  {enviandoSolicitudPrecios ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <ThemedText style={st.popupBtnPrimaryText}>Enviar solicitud</ThemedText>
                  )}
                </TouchableOpacity>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </>
  );
}

const st = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  centeredTitle: { fontSize: 17, fontWeight: '700' },
  centeredText: { fontSize: 14 },
  retryBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 10,
  },
  retryBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },

  /* ═══════ DOCUMENTO ═══════ */
  docCard: {
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 14,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 14 },
      android: { elevation: 3 },
      default: {},
    }),
  },
  docHero: { padding: 20, paddingBottom: 18 },
  docHeroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  docCorner: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: { shadowColor: '#1b9cd9', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8 },
      android: { elevation: 4 },
      default: {},
    }),
  },
  estadoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  estadoDot: { width: 7, height: 7, borderRadius: 4 },
  estadoChipText: { fontSize: 12, fontWeight: '700' },
  docLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
    marginBottom: 4,
  },
  docNumero: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  docMetaInline: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  docMetaInlineText: { fontSize: 13 },
  docPedidoLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dotSep: { width: 3, height: 3, borderRadius: 2 },

  totalBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderTopWidth: 1,
    gap: 16,
  },
  totalBlockCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    gap: 12,
  },
  totalLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  totalLineRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  totalMoneda: { fontSize: 15, fontWeight: '700' },
  totalValor: {
    fontSize: 30,
    fontWeight: '900',
    letterSpacing: -1,
    lineHeight: 34,
  },
  totalDivider: { width: 1, alignSelf: 'stretch' },
  totalRight: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  totalStat: { alignItems: 'center', minWidth: 48 },
  totalStatNum: { fontSize: 18, fontWeight: '800' },
  totalStatLabel: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.4,
    marginTop: 1,
    textTransform: 'uppercase',
  },

  /* Panel unificado de avisos (aprobación / precios / mensajes) */
  avisosPanel: {
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
    overflow: 'hidden',
  },
  avisosPanelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
  },
  avisosPanelTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  avisoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  avisoAccent: {
    width: 3,
    alignSelf: 'stretch',
    borderRadius: 2,
    marginTop: 2,
    marginBottom: 2,
  },
  avisoIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  avisoBody: { flex: 1, minWidth: 0, gap: 4 },
  avisoTitle: { fontSize: 13.5, fontWeight: '700' },
  avisoSub: { fontSize: 12.5, lineHeight: 17 },
  avisoActionBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  avisoActionText: { fontSize: 12.5, fontWeight: '700' },

  /* Banner CTA "Tu aprobación es necesaria" (legacy; panel unificado lo reemplaza) */
  ctaBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  ctaBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaBannerTitle: { fontSize: 14, fontWeight: '800', marginBottom: 2 },
  ctaBannerSub: { fontSize: 12.5, lineHeight: 17 },

  /* Banner precios (legacy) */
  verPreciosBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  verPreciosIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verPreciosTitle: { fontSize: 14, fontWeight: '800', marginBottom: 4 },
  verPreciosSub: { fontSize: 12.5, lineHeight: 17, marginBottom: 8 },
  verPreciosBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  verPreciosBtnText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },

  /* Lista de chips para adicionales cuando el cliente no ve precios individuales */
  adicionalesChipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingVertical: 4,
  },
  adicionalChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: '100%',
  },
  adicionalChipText: { fontSize: 12, fontWeight: '700', maxWidth: 220 },

  /* Notas */
  noteCard: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
    overflow: 'hidden',
  },
  noteAccent: { width: 4 },
  noteContent: { flex: 1, padding: 14 },
  noteHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  noteLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  noteBody: { fontSize: 14, lineHeight: 20 },

  /* Contenido */
  itemsSectionCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginTop: 12,
    marginBottom: 8,
  },
  seccionHeader: { marginBottom: 10 },
  seccionTitulo: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  filtrosRow: { marginBottom: 10 },
  buscarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 8 : 6,
  },
  buscarInput: { flex: 1, fontSize: 14, paddingVertical: 4 },
  tablaVacia: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  tablaVaciaText: { fontSize: 14, textAlign: 'center' },
  tablaFilaVacia: { paddingVertical: 20, alignItems: 'center' },
  contenidoWrap: { marginBottom: 8 },
  contenidoHeader: { marginBottom: 14 },
  contenidoLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  contenidoUnderline: { height: 1, opacity: 0.5 },

  groupSection: { marginBottom: 18 },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  groupIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupTitle: { flex: 1, fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  countPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  countPillText: { fontSize: 12, fontWeight: '700' },

  /* Perfil card */
  perfilCard: {
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 4 },
      android: { elevation: 1 },
      default: {},
    }),
  },
  perfilHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, flexWrap: 'wrap' },
  perfilHeadLeft: { flex: 1, minWidth: 0 },
  perfilNumRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  perfilNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilNumText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  perfilTipoEmo: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  perfilNombre: { fontSize: 15, fontWeight: '700', lineHeight: 20, marginBottom: 6 },
  perfilSubRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  perfilSubText: { fontSize: 12 },
  perfilHeadRight: { alignItems: 'flex-end', minWidth: 90 },
  perfilSubtotal: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  perfilChev: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  perfilChevText: { fontSize: 12, fontWeight: '700' },

  examPanel: { padding: 14, paddingTop: 12, borderTopWidth: 1 },
  examPanelHint: {
    fontSize: 11,
    fontStyle: 'italic',
    marginBottom: 10,
    lineHeight: 16,
  },
  examCat: { marginBottom: 8 },
  examCatLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  examLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 2,
  },
  examDot: { width: 5, height: 5, borderRadius: 3 },
  examName: { flex: 1, fontSize: 13, lineHeight: 18 },
  examMoney: { fontSize: 13, fontWeight: '700', minWidth: 70, textAlign: 'right' },

  /* Extras */
  extrasList: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 4 },
      android: { elevation: 1 },
      default: {},
    }),
  },
  extraLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  extraLeft: { flex: 1, minWidth: 0 },
  extraName: { fontSize: 14, fontWeight: '700' },
  listaOrigenMeta: { fontSize: 11, lineHeight: 15, opacity: 0.72, marginTop: 4 },
  extraUnit: { fontSize: 12, marginTop: 3 },
  extraSubtotal: { fontSize: 15, fontWeight: '800', minWidth: 80, textAlign: 'right' },

  empty: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 28,
    alignItems: 'center',
  },

  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  hintText: { flex: 1, fontSize: 12, color: '#92400e', lineHeight: 17 },

  /* Footer */
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: 1,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  footerBtn: {
    flex: 1,
    height: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtnReject: {
    borderWidth: 1.5,
  },
  footerBtnRejectText: {
    color: '#dc2626',
    fontWeight: '700',
    fontSize: 15,
  },
  footerBtnApprove: {
    backgroundColor: '#16a34a',
    ...Platform.select({
      ios: { shadowColor: '#16a34a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8 },
      android: { elevation: 4 },
      default: {},
    }),
  },
  footerBtnApproveText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  disabled: { opacity: 0.45 },

  /* Popup centrado (aprobar) */
  popupOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  popupCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.18,
        shadowRadius: 24,
      },
      android: { elevation: 12 },
      default: {},
    }),
  },
  popupIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  popupTitle: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  popupSub: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 18,
  },
  popupResumen: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
    gap: 8,
  },
  popupResumenRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  popupResumenLabel: { fontSize: 13, fontWeight: '600' },
  popupResumenVal: { fontSize: 14, fontWeight: '700', flex: 1, textAlign: 'right' },
  popupResumenDivider: { height: 1, marginVertical: 4 },
  popupTotal: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  popupError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
  },
  popupErrorText: { flex: 1, fontSize: 13, color: '#dc2626', lineHeight: 18 },
  popupActions: { flexDirection: 'row', gap: 10 },
  popupActionsCompact: { flexDirection: 'column' },
  popupBtnFull: { width: '100%', flex: undefined },
  popupBtnSecondary: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupBtnSecondaryText: { fontSize: 15, fontWeight: '700' },
  popupBtnPrimary: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  popupBtnApprove: {
    backgroundColor: '#16a34a',
    ...Platform.select({
      ios: { shadowColor: '#16a34a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 8 },
      android: { elevation: 4 },
      default: {},
    }),
  },
  popupBtnReject: { backgroundColor: '#dc2626' },
  popupBtnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  popupSyncHint: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 12,
    fontStyle: 'italic',
  },

  /* Popup rechazar (centrado, compacto) */
  popupKeyboardWrap: { width: '100%', maxWidth: 400, alignItems: 'center' },
  rejectPopupCard: { paddingVertical: 20, paddingHorizontal: 20 },
  rejectPopupSub: { marginBottom: 12 },
  sheetSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  motivosRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
    justifyContent: 'center',
  },
  motivoChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  motivoChipText: { fontSize: 11.5, fontWeight: '700' },
  sheetFieldHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  motivoContador: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  textArea: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  rejectTextArea: { minHeight: 72, maxHeight: 100, marginBottom: 14 },
});
