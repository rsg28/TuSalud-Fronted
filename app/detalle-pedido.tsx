import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Pressable,
  TextInput,
  Alert,
  Platform,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useUser } from '@/contexts/UserContext';
import { usePedidos } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { useFacturas } from '@/hooks/useFacturas';
import { useSolicitudesAgregar, type SolicitudAgregar } from '@/hooks/useSolicitudesAgregar';
import {
  useSolicitudesVerPreciosDetalle,
  type SolicitudVerPreciosDetalle,
} from '@/hooks/useSolicitudesVerPreciosDetalle';
import {
  resolverCotizacionComplementariaSolicitud,
  type CotizacionPedidoRef,
} from '@/lib/resolverCotizacionComplementariaSolicitud';
import {
  useSolicitudesCancelacion,
  type SolicitudCancelacion,
} from '@/hooks/useSolicitudesCancelacion';
import type { PedidoDetail, HistorialItem } from '@/hooks/usePedidos';
import { getEstadoVisualPedido, getLabelEstadoPedido } from '@/utils/estadoPedido';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useIsDesktop } from '@/hooks/use-is-web';
import { WhatsappEstadoCard } from '@/components/whatsapp/WhatsappEstadoCard';
import { debeMostrarWhatsappEnRevisionVendedor } from '@/lib/whatsappCotizacionVisibilidad';
import {
  tieneCotizacionPrincipalAprobada,
  todasCotizacionesActivasAprobadas,
  MSG_SIN_PRINCIPAL_APROBADA,
} from '@/lib/cotizacionPrincipal';

function formatFecha(iso?: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

/** Texto corto por `tipo_evento` de `historial_pedido` (API). */
const ETIQUETAS_TIPO_HISTORIAL: Record<string, string> = {
  CREACION: 'Pedido creado',
  COTIZACION_ENVIADA: 'Cotización enviada',
  COTIZACION_APROBADA: 'Cotización aprobada',
  COTIZACION_RECHAZADA: 'Cotización rechazada',
  SOLICITUD_MANAGER: 'Gestión del pedido',
  PRECIO_APROBADO: 'Precio aprobado',
  FACTURA_EMITIDA: 'Factura emitida',
  FACTURA_ANULADA: 'Factura anulada',
  FACTURA_ENVIADA_CLIENTE: 'Factura al cliente',
  PAGO_RECIBIDO: 'Pago recibido',
  COTIZACION_ELIMINADA: 'Cotización eliminada',
  PEDIDO_COMPLETADO: 'Pedido completado',
  WHATSAPP_COTIZACION_ENVIADA: 'WhatsApp enviado',
  COTIZACION_COMPLEMENTARIA: 'Cotización complementaria',
};

type HistorialVista = {
  reactKey: string;
  tipo_evento?: string;
  etiquetaTipo: string;
  descripcion: string;
  usuario?: string | null;
  lineaValor: string | null;
  atendidos?: number | null;
  no_atendidos?: number | null;
  fecha: string;
  sortAt: number;
  esComplementariaAusente?: boolean;
};

function descripcionComplementariaDesdeCot(cot: {
  numero_cotizacion?: string | null;
  total?: number | string | null;
  estado?: string | null;
}): { descripcion: string; porAusencia: boolean } {
  const numero = String(cot.numero_cotizacion ?? '').trim() || 'complementaria';
  const total = Number(cot.total);
  const porAusencia = Number.isFinite(total) && total < 0;
  if (porAusencia) {
    return {
      porAusencia: true,
      descripcion: `Se generó la cotización ${numero} para descontar exámenes de trabajador(es) ausente(s) o no realizados (monto sugerido S/ ${Math.abs(total).toFixed(2)}).`,
    };
  }
  return {
    porAusencia: false,
    descripcion: `Se creó la cotización complementaria ${numero}${cot.estado ? ` (${String(cot.estado).replace(/_/g, ' ').toLowerCase()})` : ''}.`,
  };
}

function historialYaMencionaComplementaria(
  items: HistorialItem[],
  numeroCotizacion: string
): boolean {
  const needle = numeroCotizacion.trim().toLowerCase();
  if (!needle) return false;
  return items.some((h) => String(h.descripcion ?? '').toLowerCase().includes(needle));
}

function etiquetaTipoHistorial(tipo: string | undefined): string {
  if (!tipo) return 'Evento';
  return ETIQUETAS_TIPO_HISTORIAL[tipo] ?? tipo.replace(/_/g, ' ');
}

/** Muestra montos sólo cuando ambos valores son numéricos; si no, texto genérico. */
function formatoCambioValorHistorial(a: unknown, b: unknown): string | null {
  const na = typeof a === 'number' ? a : a != null && String(a).trim() !== '' ? Number(a) : NaN;
  const nb = typeof b === 'number' ? b : b != null && String(b).trim() !== '' ? Number(b) : NaN;
  if (Number.isFinite(na) && Number.isFinite(nb)) {
    return `Antes S/ ${na.toFixed(2)} · Después S/ ${nb.toFixed(2)}`;
  }
  if (a != null || b != null) {
    return `Cambio: ${String(a ?? '—')} → ${String(b ?? '—')}`;
  }
  return null;
}

/**
 * Calcula los colores del pill de estado según el estado del pedido.
 * Verde = éxito (facturado/completado); ámbar = pendiente; rojo = rechazo/cancelación.
 */
function getEstadoColors(
  estado: string,
  primary: string,
  scheme: 'light' | 'dark'
): { bg: string; fg: string; dot: string } {
  const isDark = scheme === 'dark';
  if (estado === 'CANCELADO') {
    return { bg: isDark ? '#1f2937' : '#e5e7eb', fg: isDark ? '#cbd5e1' : '#475569', dot: '#94a3b8' };
  }
  if (estado === 'COTIZACION_RECHAZADA') {
    return { bg: isDark ? '#3b0f12' : '#fee2e2', fg: '#dc2626', dot: '#dc2626' };
  }
  if (estado === 'COMPLETADO') {
    return { bg: isDark ? '#0b3320' : '#dcfce7', fg: '#16a34a', dot: '#16a34a' };
  }
  if (estado === 'FACTURADO') {
    return { bg: isDark ? '#0d2538' : '#dbeafe', fg: '#1d4ed8', dot: '#3b82f6' };
  }
  if (estado === 'FALTA_PAGO_FACTURA') {
    return { bg: isDark ? '#3a1e07' : '#ffedd5', fg: '#9a3412', dot: '#ea580c' };
  }
  if (
    estado === 'PENDIENTE' ||
    estado === 'ESPERA_COTIZACION' ||
    estado === 'LISTO_PARA_COTIZACION'
  ) {
    return { bg: isDark ? '#3b2a0c' : '#fef3c7', fg: '#b45309', dot: '#f59e0b' };
  }
  if (estado === 'COTIZACION_APROBADA') {
    return { bg: isDark ? '#0d2538' : '#dbeafe', fg: '#1d4ed8', dot: '#3b82f6' };
  }
  return { bg: primary + (isDark ? '33' : '18'), fg: primary, dot: primary };
}

export default function DetallePedidoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colorScheme = useColorScheme() ?? 'light';
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const compact = !useIsDesktop();
  const { obtenerPedido, marcarCompletado } = usePedidos();
  const { eliminarCotizacion } = useCotizaciones();
  const { sincronizarFacturaCotizaciones } = useFacturas();
  const { setPedidoIdParaFacturar, setCotizacionesFiltroDesdePedido } = useVentasContext();
  const { isCliente, isManager, isVendedor } = useUser();
  const [completandoPedido, setCompletandoPedido] = useState(false);
  const [sincronizandoFactura, setSincronizandoFactura] = useState(false);

  const pedidoId = id ? parseInt(id, 10) : null;
  const [pedidoDetail, setPedidoDetail] = useState<PedidoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { listarPorPedido } = useSolicitudesAgregar();
  const {
    listar: listarCancelaciones,
    crear: crearCancelacion,
    responder: responderCancelacion,
  } = useSolicitudesCancelacion();
  const {
    listar: listarVerPrecios,
    responder: responderVerPrecios,
  } = useSolicitudesVerPreciosDetalle();
  const [solicitudes, setSolicitudes] = useState<SolicitudAgregar[]>([]);
  const [cancelaciones, setCancelaciones] = useState<SolicitudCancelacion[]>([]);
  const [solicitudesVerPrecios, setSolicitudesVerPrecios] = useState<SolicitudVerPreciosDetalle[]>(
    []
  );
  const [rechazarVerPreciosState, setRechazarVerPreciosState] =
    useState<SolicitudVerPreciosDetalle | null>(null);
  const [mensajeRechazoVerPrecios, setMensajeRechazoVerPrecios] = useState('');
  const [procesandoVerPrecios, setProcesandoVerPrecios] = useState(false);
  const [cotizacionAEliminar, setCotizacionAEliminar] = useState<{
    id: number;
    numero_cotizacion?: string;
    es_complementaria?: boolean;
  } | null>(null);
  const [eliminandoCotizacion, setEliminandoCotizacion] = useState(false);
  const [errorEliminarCotizacion, setErrorEliminarCotizacion] = useState<string | null>(null);
  const [mostrarModalCancelar, setMostrarModalCancelar] = useState(false);
  const [mensajeCancelar, setMensajeCancelar] = useState('');
  const [procesandoCancelacion, setProcesandoCancelacion] = useState(false);
  const [rechazarCancelacion, setRechazarCancelacionState] = useState<SolicitudCancelacion | null>(
    null
  );
  const [mensajeRechazoCancel, setMensajeRechazoCancel] = useState('');

  const recargarSolicitudes = useCallback(() => {
    if (pedidoId) {
      listarPorPedido(pedidoId)
        .then((r) => setSolicitudes(r.solicitudes ?? []))
        .catch(() => setSolicitudes([]));
    }
  }, [pedidoId, listarPorPedido]);

  const recargarCancelaciones = useCallback(() => {
    if (pedidoId) {
      listarCancelaciones({ pedidoId })
        .then((r) => setCancelaciones(r.solicitudes ?? []))
        .catch(() => setCancelaciones([]));
    }
  }, [pedidoId, listarCancelaciones]);

  const recargarSolicitudesVerPrecios = useCallback(() => {
    if (pedidoId) {
      listarVerPrecios({ pedidoId })
        .then((r) => setSolicitudesVerPrecios(r.solicitudes ?? []))
        .catch(() => setSolicitudesVerPrecios([]));
    }
  }, [pedidoId, listarVerPrecios]);

  const recargarPedido = useCallback(() => {
    if (!pedidoId) return;
    obtenerPedido(pedidoId)
      .then(setPedidoDetail)
      .catch(() => {});
  }, [pedidoId, obtenerPedido]);

  const confirmarEliminarCotizacion = useCallback(async () => {
    if (!cotizacionAEliminar) return;
    setEliminandoCotizacion(true);
    setErrorEliminarCotizacion(null);
    try {
      await eliminarCotizacion(cotizacionAEliminar.id);
      setCotizacionAEliminar(null);
      recargarPedido();
    } catch (err) {
      setErrorEliminarCotizacion(
        err instanceof Error ? err.message : 'No se pudo eliminar la cotización'
      );
    } finally {
      setEliminandoCotizacion(false);
    }
  }, [cotizacionAEliminar, eliminarCotizacion, recargarPedido]);

  useEffect(() => {
    if (!pedidoId) {
      setLoading(false);
      setPedidoDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    obtenerPedido(pedidoId)
      .then((data) => {
        if (!cancelled) setPedidoDetail(data);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message ?? 'Error al cargar el pedido');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pedidoId, obtenerPedido]);

  useEffect(() => {
    if (pedidoId && pedidoDetail) {
      recargarSolicitudes();
      recargarCancelaciones();
      recargarSolicitudesVerPrecios();
    }
  }, [
    pedidoId,
    pedidoDetail,
    recargarSolicitudes,
    recargarCancelaciones,
    recargarSolicitudesVerPrecios,
  ]);

  useFocusEffect(
    useCallback(() => {
      if (pedidoId) {
        recargarPedido();
        recargarSolicitudes();
        recargarCancelaciones();
        recargarSolicitudesVerPrecios();
      }
    }, [
      pedidoId,
      recargarPedido,
      recargarSolicitudes,
      recargarCancelaciones,
      recargarSolicitudesVerPrecios,
    ])
  );

  const pedido = useMemo(() => {
    if (!pedidoDetail) return null;
    const examenes = (pedidoDetail.examenes ?? []).map((e: any) => {
      const tipo_item: 'PERFIL' | 'EXAMEN' =
        (typeof e.tipo_item === 'string' ? e.tipo_item.toUpperCase() : null) === 'PERFIL'
          ? 'PERFIL'
          : e.perfil_id
            ? 'PERFIL'
            : 'EXAMEN';
      const nombre =
        tipo_item === 'PERFIL'
          ? (e.perfil_nombre ?? e.nombre ?? `Perfil ${e.perfil_id ?? ''}`)
          : (e.examen_nombre ?? e.nombre_examen ?? e.nombre ?? `Examen ${e.examen_id ?? ''}`);
      return {
        id: e.id ?? e.examen_id ?? e.perfil_id,
        tipo_item,
        perfil_id: e.perfil_id ?? null,
        tipo_emo: e.tipo_emo ?? null,
        examen_id: e.examen_id ?? null,
        perfil_nombre: e.perfil_nombre ?? null,
        examen_nombre: e.examen_nombre ?? e.nombre_examen ?? null,
        nombre,
        cantidad: Number(e.cantidad) || 0,
        precio_base: Number(e.precio_base) || 0,
      };
    });
    return {
      ...pedidoDetail,
      cotizacion_id: pedidoDetail.cotizacion_principal_id ?? (pedidoDetail as any).cotizacion_id,
      examenes,
    };
  }, [pedidoDetail]);

  const historial = useMemo((): HistorialVista[] => {
    const raw = (pedidoDetail?.historial ?? []) as HistorialItem[];
    const cots = Array.isArray((pedidoDetail as any)?.cotizaciones)
      ? ((pedidoDetail as any).cotizaciones as Array<Record<string, unknown>>)
      : [];

    const sinteticos: HistorialVista[] = [];
    for (const cot of cots) {
      if (!cot.es_complementaria) continue;
      const numero = String(cot.numero_cotizacion ?? '').trim();
      if (numero && historialYaMencionaComplementaria(raw, numero)) continue;
      const { descripcion, porAusencia } = descripcionComplementariaDesdeCot({
        numero_cotizacion: numero,
        total: cot.total as number | string | null | undefined,
        estado: cot.estado as string | null | undefined,
      });
      const createdAt = String(cot.fecha ?? cot.created_at ?? '');
      const sortAt = new Date(createdAt || 0).getTime();
      sinteticos.push({
        reactKey: `hist-comp-${cot.id ?? numero}`,
        tipo_evento: 'COTIZACION_COMPLEMENTARIA',
        etiquetaTipo: porAusencia
          ? 'Complementaria · trabajador ausente'
          : 'Cotización complementaria',
        descripcion,
        usuario: null,
        lineaValor: null,
        fecha: formatFecha(createdAt || undefined),
        sortAt: Number.isFinite(sortAt) ? sortAt : 0,
        esComplementariaAusente: porAusencia,
      });
    }

    const merged: HistorialVista[] = [
      ...raw.map((h, idx) => {
        const tipo = h.tipo_evento;
        const desc = String(h.descripcion ?? '');
        const porAusenciaComp =
          tipo === 'COTIZACION_COMPLEMENTARIA' ||
          (/complementaria/i.test(desc) &&
            /(ausente|no realizad|no se present|descontar)/i.test(desc));
        const sortAt = new Date(h.created_at ?? 0).getTime();
        return {
          reactKey:
            h.id != null ? `historial-${h.id}` : `historial-i${idx}-${h.created_at ?? 'na'}`,
          tipo_evento: tipo,
          etiquetaTipo: etiquetaTipoHistorial(tipo),
          descripcion: desc,
          usuario: h.usuario_nombre ?? (h as any).usuario,
          lineaValor: formatoCambioValorHistorial(h.valor_anterior, h.valor_nuevo),
          atendidos: h.atendidos,
          no_atendidos: h.no_atendidos,
          fecha: formatFecha(h.created_at),
          sortAt: Number.isFinite(sortAt) ? sortAt : idx,
          esComplementariaAusente: porAusenciaComp,
        };
      }),
      ...sinteticos,
    ];

    return merged.sort((a, b) => {
      if (a.sortAt !== b.sortAt) return a.sortAt - b.sortAt;
      return a.reactKey.localeCompare(b.reactKey);
    });
  }, [pedidoDetail?.historial, pedidoDetail]);

  const cotizacionesDelPedido = useMemo(() => {
    const cots = (pedidoDetail as any)?.cotizaciones ?? [];
    return Array.isArray(cots) ? cots : [];
  }, [pedidoDetail]);

  const solicitudesOrdenadas = useMemo(
    () =>
      [...solicitudes].sort((a, b) => {
        const da = a.fecha_solicitud ? new Date(a.fecha_solicitud).getTime() : 0;
        const db = b.fecha_solicitud ? new Date(b.fecha_solicitud).getTime() : 0;
        if (da !== db) return da - db;
        return a.id - b.id;
      }),
    [solicitudes]
  );

  const solicitudesResumen = useMemo(() => {
    let pendientes = 0;
    let aprobadas = 0;
    let rechazadas = 0;
    for (const s of solicitudes) {
      if (s.estado === 'PENDIENTE') pendientes += 1;
      else if (s.estado === 'APROBADA') aprobadas += 1;
      else if (s.estado === 'RECHAZADA') rechazadas += 1;
    }
    return { pendientes, aprobadas, rechazadas };
  }, [solicitudes]);

  const cotizacionesPedidoRefs = useMemo(
    () => (cotizacionesDelPedido as CotizacionPedidoRef[]) ?? [],
    [cotizacionesDelPedido]
  );

  // -------------------------------------------------------------------------
  // Hooks de cancelación (deben declararse ANTES de cualquier early-return
  // para no violar las reglas de hooks de React).
  // -------------------------------------------------------------------------
  const cancelacionPendiente = useMemo(
    () => cancelaciones.find((c) => c.estado === 'PENDIENTE') ?? null,
    [cancelaciones]
  );
  const ultimaCancelacionRechazada = useMemo(() => {
    const rechazadas = cancelaciones.filter((c) => c.estado === 'RECHAZADA');
    if (rechazadas.length === 0) return null;
    return rechazadas.reduce((a, b) =>
      new Date(a.fecha_solicitud).getTime() > new Date(b.fecha_solicitud).getTime() ? a : b
    );
  }, [cancelaciones]);

  /**
   * Estados de pedido en los que el cliente todavía puede pedir la cancelación.
   * Debe mantenerse alineado con ESTADOS_CANCELABLES del backend
   * (controllers/solicitudesCancelacionController.js).
   */
  const pedidoEsCancelable = useMemo(() => {
    const estado = (pedidoDetail as any)?.estado;
    if (!estado) return false;
    const cancelables = new Set([
      'PENDIENTE',
      'ESPERA_COTIZACION',
      'COTIZACION_ENVIADA',
      'COTIZACION_RECHAZADA',
      'COTIZACION_APROBADA',
      'LISTO_PARA_COTIZACION',
    ]);
    return cancelables.has(estado);
  }, [pedidoDetail]);

  const handleEnviarSolicitudCancelacion = useCallback(async () => {
    if (!pedidoId) return;
    setProcesandoCancelacion(true);
    try {
      await crearCancelacion(pedidoId, mensajeCancelar.trim() || undefined);
      setMostrarModalCancelar(false);
      setMensajeCancelar('');
      recargarCancelaciones();
    } catch (err: any) {
      Alert.alert('No se pudo enviar', err?.message ?? 'Error desconocido');
    } finally {
      setProcesandoCancelacion(false);
    }
  }, [pedidoId, mensajeCancelar, crearCancelacion, recargarCancelaciones]);

  const handleAprobarCancelacion = useCallback(
    (solicitud: SolicitudCancelacion) => {
      const ejecutar = async () => {
        setProcesandoCancelacion(true);
        try {
          await responderCancelacion(solicitud.id, 'APROBADA');
          if (Platform.OS === 'web') {
            // eslint-disable-next-line no-alert
            if (typeof window !== 'undefined') window.alert('Pedido cancelado: el pedido fue cancelado y eliminado.');
            router.back();
          } else {
            Alert.alert('Pedido cancelado', 'El pedido fue cancelado y eliminado.', [
              { text: 'OK', onPress: () => router.back() },
            ]);
          }
        } catch (err: any) {
          const msg = err?.message ?? 'Error desconocido';
          if (Platform.OS === 'web') {
            // eslint-disable-next-line no-alert
            if (typeof window !== 'undefined') window.alert(`No se pudo aprobar: ${msg}`);
          } else {
            Alert.alert('No se pudo aprobar', msg);
          }
          setProcesandoCancelacion(false);
        }
      };
      const titulo = 'Aprobar cancelación';
      const mensaje =
        'Esto cancelará y ELIMINARÁ el pedido junto con sus cotizaciones, facturas e historial. ¿Confirmar?';
      if (Platform.OS === 'web') {
        // eslint-disable-next-line no-alert
        const ok = typeof window !== 'undefined' && window.confirm(`${titulo}\n\n${mensaje}`);
        if (ok) {
          void ejecutar();
        }
        return;
      }
      Alert.alert(titulo, mensaje, [
        { text: 'No', style: 'cancel' },
        { text: 'Sí, cancelar pedido', style: 'destructive', onPress: ejecutar },
      ]);
    },
    [responderCancelacion, router]
  );

  const handleRechazarCancelacion = useCallback(async () => {
    if (!rechazarCancelacion || !mensajeRechazoCancel.trim()) return;
    setProcesandoCancelacion(true);
    try {
      await responderCancelacion(
        rechazarCancelacion.id,
        'RECHAZADA',
        mensajeRechazoCancel.trim()
      );
      setRechazarCancelacionState(null);
      setMensajeRechazoCancel('');
      recargarCancelaciones();
    } catch (err: any) {
      Alert.alert('No se pudo rechazar', err?.message ?? 'Error desconocido');
    } finally {
      setProcesandoCancelacion(false);
    }
  }, [rechazarCancelacion, mensajeRechazoCancel, responderCancelacion, recargarCancelaciones]);

  // ---------------------------------------------------------------------------
  // Solicitudes «ver detalle de precios» (regla nueva: cliente NO ve precios
  // individuales de exámenes; puede pedir que el vendedor los desbloquee).
  // ---------------------------------------------------------------------------
  const verPreciosPendiente = useMemo(
    () => solicitudesVerPrecios.find((s) => s.estado === 'PENDIENTE') ?? null,
    [solicitudesVerPrecios]
  );
  const ultimaVerPreciosRechazada = useMemo(() => {
    const rechazadas = solicitudesVerPrecios.filter((s) => s.estado === 'RECHAZADA');
    if (rechazadas.length === 0) return null;
    return rechazadas.reduce((a, b) =>
      new Date(a.fecha_solicitud).getTime() > new Date(b.fecha_solicitud).getTime() ? a : b
    );
  }, [solicitudesVerPrecios]);
  const clienteVeDetallePrecios = Boolean(
    (pedidoDetail as any)?.cliente_ve_precios_individuales
  );

  const handleAprobarVerPrecios = useCallback(
    (solicitud: SolicitudVerPreciosDetalle) => {
      const ejecutar = async () => {
        setProcesandoVerPrecios(true);
        try {
          await responderVerPrecios(solicitud.id, 'APROBADA');
          recargarSolicitudesVerPrecios();
          recargarPedido();
          if (Platform.OS === 'web') {
            if (typeof window !== 'undefined')
              window.alert('Solicitud aprobada: el cliente ya puede ver el detalle de precios.');
          } else {
            Alert.alert(
              'Solicitud aprobada',
              'El cliente ya puede ver el detalle de precios en cotización y factura.'
            );
          }
        } catch (err: any) {
          const msg = err?.message ?? 'Error desconocido';
          if (Platform.OS === 'web') {
            if (typeof window !== 'undefined') window.alert(`No se pudo aprobar: ${msg}`);
          } else {
            Alert.alert('No se pudo aprobar', msg);
          }
        } finally {
          setProcesandoVerPrecios(false);
        }
      };
      const titulo = 'Aprobar ver detalle de precios';
      const mensaje =
        'Al aprobar, el cliente verá el precio individual de cada examen en cotizaciones y factura del pedido. ¿Confirmar?';
      if (Platform.OS === 'web') {
        const ok = typeof window !== 'undefined' && window.confirm(`${titulo}\n\n${mensaje}`);
        if (ok) void ejecutar();
        return;
      }
      Alert.alert(titulo, mensaje, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Aprobar', onPress: ejecutar },
      ]);
    },
    [responderVerPrecios, recargarSolicitudesVerPrecios, recargarPedido]
  );

  const handleRechazarVerPrecios = useCallback(async () => {
    if (!rechazarVerPreciosState || !mensajeRechazoVerPrecios.trim()) return;
    setProcesandoVerPrecios(true);
    try {
      await responderVerPrecios(
        rechazarVerPreciosState.id,
        'RECHAZADA',
        mensajeRechazoVerPrecios.trim()
      );
      setRechazarVerPreciosState(null);
      setMensajeRechazoVerPrecios('');
      recargarSolicitudesVerPrecios();
    } catch (err: any) {
      Alert.alert('No se pudo rechazar', err?.message ?? 'Error desconocido');
    } finally {
      setProcesandoVerPrecios(false);
    }
  }, [
    rechazarVerPreciosState,
    mensajeRechazoVerPrecios,
    responderVerPrecios,
    recargarSolicitudesVerPrecios,
  ]);

  const handleMarcarCompletado = useCallback(() => {
    if (!pedidoId) return;
    const ejecutar = async () => {
      setCompletandoPedido(true);
      try {
        await marcarCompletado(pedidoId);
        const fresh = await obtenerPedido(pedidoId);
        setPedidoDetail(fresh);
      } catch (err: any) {
        Alert.alert('No se pudo completar', err?.message ?? 'Error desconocido');
      } finally {
        setCompletandoPedido(false);
      }
    };
    Alert.alert(
      'Marcar como completado',
      'El pedido se cerrará y ya no admitirá cambios. ¿Confirmas?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Completar', style: 'default', onPress: ejecutar },
      ]
    );
  }, [pedidoId, marcarCompletado, obtenerPedido]);

  const abrirSolicitud = useCallback(
    (sol: SolicitudAgregar) => {
      if (!pedidoId) return;
      const cotizacionIdLocal = resolverCotizacionComplementariaSolicitud(
        sol,
        cotizacionesPedidoRefs
      );
      if (cotizacionIdLocal) {
        router.push({
          pathname: isCliente ? '/ver-cotizacion-cliente' : '/ver-cotizacion',
          params: {
            cotizacionId: String(cotizacionIdLocal),
            solicitudId: String(sol.id),
          },
        });
        return;
      }
      router.push({
        pathname: '/revisar-solicitud-complementaria',
        params: { solicitudId: String(sol.id), pedidoId: String(pedidoId) },
      });
    },
    [pedidoId, isCliente, router, cotizacionesPedidoRefs]
  );

  const handleVerCotizacionesEnListado = useCallback(() => {
    if (!pedido?.numero_pedido) return;
    setCotizacionesFiltroDesdePedido({ buscar: pedido.numero_pedido });
    router.push(isCliente ? '/(tabs)/cliente-cotizaciones' : '/(tabs)/ventas-cotizaciones');
  }, [pedido?.numero_pedido, isCliente, setCotizacionesFiltroDesdePedido]);

  const volverDesdeDetalle = useCallback(() => {
    if (isCliente) {
      router.replace('/(tabs)/cliente-pacientes' as Href);
      return;
    }
    router.back();
  }, [isCliente, router]);

  const handleRegistrarPagoFactura = useCallback(async () => {
    const facturaId = pedido?.factura_id ?? (pedidoDetail as { factura_id?: number } | null)?.factura_id;
    if (facturaId == null || sincronizandoFactura) return;
    setSincronizandoFactura(true);
    try {
      await sincronizarFacturaCotizaciones(facturaId);
    } catch {
      /* Si falla la sync, igual abrimos la factura existente */
    } finally {
      setSincronizandoFactura(false);
      router.push({ pathname: '/ver-factura', params: { facturaId: String(facturaId) } });
    }
  }, [
    pedido?.factura_id,
    pedidoDetail,
    sincronizandoFactura,
    sincronizarFacturaCotizaciones,
    router,
  ]);

  if (loading && !pedidoDetail) {
    return (
      <TuSaludScreenShell title="Cargando pedido" onBack={volverDesdeDetalle}>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando información del pedido…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (error && !pedidoDetail) {
    return (
      <TuSaludScreenShell title="Pedido" onBack={volverDesdeDetalle}>
        <View style={styles.loadingWrap}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.errorText}>{error}</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (!pedido) {
    return (
      <TuSaludScreenShell title="Pedido" onBack={volverDesdeDetalle}>
        <View style={styles.loadingWrap}>
          <Ionicons name="document-text-outline" size={48} color={textMuted} />
          <ThemedText style={styles.errorText}>Pedido no encontrado</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const estadoVisual = getEstadoVisualPedido(pedido as any);
  const estadoColors = getEstadoColors(estadoVisual, primaryColor, colorScheme);
  const estadoLabel = getLabelEstadoPedido(pedido as any, { paraCliente: isCliente });

  const necesitaCotizacion =
    !pedido.cotizacion_id ||
    pedido.estado === 'PENDIENTE' ||
    pedido.estado === 'ESPERA_COTIZACION' ||
    pedido.estado === 'COTIZACION_RECHAZADA';
  /**
   * Necesita facturar solo cuando aún no existe factura (`!pedido.factura_id`)
   * y el pedido está aprobado. Si ya existe factura (`FALTA_PAGO_FACTURA`),
   * la acción es cobrarla, no generarla.
   */
  const necesitaFactura =
    pedido.estado === 'COTIZACION_APROBADA' && !pedido.factura_id;
  /** Pedido ya facturado pero esperando pago. */
  const facturaPendientePago = pedido.estado === 'FALTA_PAGO_FACTURA';
  /** Pedido pagado, listo para que el manager lo cierre como COMPLETADO. */
  const puedeCompletar = pedido.estado === 'FACTURADO' && (isManager || isVendedor);
  const handleGenerarCotizacion = () => {
    router.push({ pathname: '/nueva-cotizacion', params: { pedidoId: String(pedido.id) } });
  };
  const handleIrAFacturas = () => {
    setPedidoIdParaFacturar(pedido.id);
    router.push('/nueva-factura');
  };
  const totalEmpleados = pedido.total_empleados ?? (pedido as any).pacientes?.length ?? 0;
  const totalExamenes = (pedido.examenes ?? []).reduce(
    (sum: number, e: any) => sum + (Number(e.cantidad) || 0),
    0
  );

  const showAccionCotizacion =
    necesitaCotizacion &&
    (cotizacionesDelPedido.length === 0 || pedido.estado === 'COTIZACION_RECHAZADA');
  const showAccionFactura = necesitaFactura;
  const todasCotsAprobadas = todasCotizacionesActivasAprobadas(cotizacionesDelPedido);
  const showAccionPago = facturaPendientePago && isVendedor && todasCotsAprobadas;
  const showAccionCompletar = puedeCompletar;
  // Acciones del vendedor/manager en el detalle del pedido
  const showActionCard =
    pedido.estado !== 'CANCELADO' &&
    !isCliente &&
    (showAccionCotizacion || showAccionFactura || showAccionPago || showAccionCompletar);

  return (
    <TuSaludScreenShell
      title={pedido.numero_pedido}
      onBack={volverDesdeDetalle}
      headerRight={
        <View style={[styles.estadoPill, { backgroundColor: estadoColors.bg }]}>
          <View style={[styles.estadoDot, { backgroundColor: estadoColors.dot }]} />
          <ThemedText style={[styles.estadoText, { color: estadoColors.fg }]} numberOfLines={1}>
            {estadoLabel}
          </ThemedText>
        </View>
      }
    >
      {/* HERO: metadatos del pedido en grid */}
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor: borderSoft },
        ]}
      >
        <View style={styles.metaGrid}>
          <MetaCell
            label="Empresa"
            value={(pedido as any).empresa_nombre ?? '—'}
            icon="business-outline"
            color={primaryColor}
            mutedColor={textMuted}
          />
          <MetaCell
            label="Sede"
            value={(pedido as any).sede_nombre ?? '—'}
            icon="location-outline"
            color={primaryColor}
            mutedColor={textMuted}
          />
          {(pedido as any).vendedor_nombre ? (
            <MetaCell
              label="Vendedor"
              value={(pedido as any).vendedor_nombre}
              icon="person-outline"
              color={primaryColor}
              mutedColor={textMuted}
            />
          ) : null}
          <MetaCell
            label="Fecha de creación"
            value={formatFecha((pedido as any).fecha_creacion ?? (pedido as any).created_at)}
            icon="calendar-outline"
            color={primaryColor}
            mutedColor={textMuted}
          />
        </View>
      </View>

      {/* COMPOSICIÓN: stats + botón ver pacientes */}
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor: borderSoft },
        ]}
      >
        <SectionTitle icon="layers-outline" color={primaryColor} text="Composición" />
        <View style={[styles.statsRow, compact && styles.statsRowCompact]}>
          <StatTile
            value={String(totalEmpleados)}
            label="Trabajadores"
            icon="people-outline"
            color={primaryColor}
            surface={surfaceSubtle}
            border={borderSoft}
            muted={textMuted}
          />
          <StatTile
            value={String(totalExamenes)}
            label="Exámenes"
            icon="document-text-outline"
            color={primaryColor}
            surface={surfaceSubtle}
            border={borderSoft}
            muted={textMuted}
          />
        </View>
        <TouchableOpacity
          style={[styles.btnLink, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '0d' }]}
          onPress={() =>
            router.push({
              pathname: '/pacientes-examenes-pedido',
              params: { id: String(pedido.id) },
            })
          }
          activeOpacity={0.8}
        >
          <Ionicons name="people" size={18} color={primaryColor} />
          <ThemedText style={[styles.btnLinkText, { color: primaryColor }]}>
            Ver trabajadores y exámenes
          </ThemedText>
          <Ionicons name="chevron-forward" size={18} color={primaryColor} />
        </TouchableOpacity>
      </View>

      {/* ACCIONES PENDIENTES */}
      {showActionCard ? (
        <View
          style={[
            styles.card,
            styles.cardAccent,
            { backgroundColor: cardBackground, borderColor: primaryColor + '40' },
          ]}
        >
          <SectionTitle icon="flash-outline" color={primaryColor} text="Acción pendiente" />
          <View style={styles.actionsCol}>
            {showAccionCotizacion && (
              <TouchableOpacity
                style={[styles.btnPrimary, { backgroundColor: primaryColor }]}
                onPress={handleGenerarCotizacion}
                activeOpacity={0.85}
              >
                <Ionicons name="document-text-outline" size={20} color="#fff" />
                <ThemedText style={styles.btnPrimaryText}>
                  {pedido.estado === 'COTIZACION_RECHAZADA'
                    ? 'Crear nueva cotización'
                    : 'Generar cotización'}
                </ThemedText>
              </TouchableOpacity>
            )}
            {showAccionFactura && (
              <TouchableOpacity
                style={[styles.btnPrimary, { backgroundColor: primaryColor }]}
                onPress={handleIrAFacturas}
                activeOpacity={0.85}
              >
                <Ionicons name="receipt-outline" size={20} color="#fff" />
                <ThemedText style={styles.btnPrimaryText}>Generar factura</ThemedText>
              </TouchableOpacity>
            )}
            {showAccionPago && (
              <TouchableOpacity
                style={[
                  styles.btnPrimary,
                  { backgroundColor: '#b45309' },
                  sincronizandoFactura && { opacity: 0.7 },
                ]}
                onPress={handleRegistrarPagoFactura}
                activeOpacity={0.85}
                disabled={sincronizandoFactura}
              >
                {sincronizandoFactura ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="cash-outline" size={20} color="#fff" />
                )}
                <ThemedText style={styles.btnPrimaryText}>
                  {sincronizandoFactura ? 'Actualizando factura…' : 'Registrar pago de factura'}
                </ThemedText>
              </TouchableOpacity>
            )}
            {showAccionCompletar && (
              <TouchableOpacity
                style={[
                  styles.btnPrimary,
                  { backgroundColor: '#16a34a' },
                  completandoPedido && { opacity: 0.7 },
                ]}
                onPress={handleMarcarCompletado}
                activeOpacity={0.85}
                disabled={completandoPedido}
              >
                {completandoPedido ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="checkmark-done-outline" size={20} color="#fff" />
                )}
                <ThemedText style={styles.btnPrimaryText}>
                  {completandoPedido ? 'Completando…' : 'Marcar como completado'}
                </ThemedText>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : null}

      {/* Solicitud «ver detalle de precios» — una sola línea */}
      {(verPreciosPendiente || clienteVeDetallePrecios || ultimaVerPreciosRechazada) &&
      pedido.estado !== 'CANCELADO' ? (
        <View
          style={[
            styles.verPreciosCompact,
            {
              backgroundColor: verPreciosPendiente
                ? colorScheme === 'dark'
                  ? 'rgba(30, 58, 138, 0.28)'
                  : '#eff6ff'
                : cardBackground,
              borderColor: verPreciosPendiente
                ? 'rgba(29, 78, 216, 0.4)'
                : clienteVeDetallePrecios
                  ? 'rgba(22, 163, 74, 0.35)'
                  : borderSoft,
            },
          ]}
        >
          <Ionicons
            name={
              verPreciosPendiente
                ? 'eye-outline'
                : clienteVeDetallePrecios
                  ? 'lock-open-outline'
                  : 'close-circle-outline'
            }
            size={15}
            color={
              verPreciosPendiente
                ? '#1d4ed8'
                : clienteVeDetallePrecios
                  ? '#16a34a'
                  : '#dc2626'
            }
          />
          <ThemedText
            style={[styles.verPreciosCompactTitle, { color: textColor as string }]}
            numberOfLines={1}
          >
            {verPreciosPendiente
              ? isCliente
                ? `Desglose pendiente · ${formatFecha(verPreciosPendiente.fecha_solicitud)}`
                : `${verPreciosPendiente.cliente_nombre ?? 'Cliente'} · desglose · ${formatFecha(verPreciosPendiente.fecha_solicitud)}`
              : clienteVeDetallePrecios
                ? 'Desglose de precios habilitado'
                : `Desglose rechazado${
                    ultimaVerPreciosRechazada?.mensaje_rechazo
                      ? ` · ${ultimaVerPreciosRechazada.mensaje_rechazo}`
                      : ''
                  }`}
          </ThemedText>

          {verPreciosPendiente && (isVendedor || isManager) ? (
            <>
              <TouchableOpacity
                style={[
                  styles.verPreciosCompactBtnGhost,
                  {
                    borderColor: 'rgba(29, 78, 216, 0.4)',
                    opacity: procesandoVerPrecios ? 0.55 : 1,
                  },
                ]}
                disabled={procesandoVerPrecios}
                onPress={() => {
                  setRechazarVerPreciosState(verPreciosPendiente);
                  setMensajeRechazoVerPrecios('');
                }}
                activeOpacity={0.85}
                hitSlop={6}
              >
                <ThemedText style={[styles.verPreciosCompactBtnGhostText, { color: '#1d4ed8' }]}>
                  Rechazar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.verPreciosCompactBtnPrimary,
                  {
                    backgroundColor: '#1d4ed8',
                    opacity: procesandoVerPrecios ? 0.55 : 1,
                  },
                ]}
                disabled={procesandoVerPrecios}
                onPress={() => handleAprobarVerPrecios(verPreciosPendiente)}
                activeOpacity={0.85}
                hitSlop={6}
              >
                {procesandoVerPrecios ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.verPreciosCompactBtnPrimaryText}>Aprobar</ThemedText>
                )}
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      ) : null}

      {/* COTIZACIONES */}
      {(() => {
        // Para el cliente: solo mostrar cotizaciones en estados que le conciernen.
        const cotizacionesVisibles = isCliente
          ? cotizacionesDelPedido.filter((c: any) =>
              ['ENVIADA_AL_CLIENTE', 'APROBADA', 'RECHAZADA'].includes(c.estado)
            )
          : cotizacionesDelPedido;

        if (cotizacionesVisibles.length === 0) return null;

        const getEstadoCotLabel = (
          estado: string,
          creadorTipo?: string | null
        ): { label: string; color: string } => {
          const esDelCliente = creadorTipo === 'CLIENTE';
          switch (estado) {
            case 'BORRADOR':
              return { label: 'Borrador', color: '#6b7280' };
            case 'ENVIADA':
              if (esDelCliente) {
                return isCliente
                  ? { label: 'Enviada al vendedor', color: '#6366f1' }
                  : { label: 'Recibida del cliente', color: '#6366f1' };
              }
              return isCliente
                ? { label: 'Enviada', color: '#6366f1' }
                : { label: 'Enviada', color: '#6366f1' };
            case 'ENVIADA_AL_MANAGER':
              return { label: 'En revisión manager', color: '#6366f1' };
            case 'APROBADA_POR_MANAGER':
              return { label: 'Aprobada por manager', color: '#16a34a' };
            case 'ENVIADA_AL_CLIENTE':
              return { label: 'Pendiente aprobación', color: '#ea580c' };
            case 'APROBADA':
              if (esDelCliente && !isCliente) {
                return { label: 'Aceptada por vendedor', color: '#16a34a' };
              }
              if (!esDelCliente && isCliente) {
                return { label: 'Aceptada por cliente', color: '#16a34a' };
              }
              return { label: 'Aprobada', color: '#16a34a' };
            case 'RECHAZADA':
              if (esDelCliente && !isCliente) {
                return { label: 'Rechazada por vendedor', color: '#dc2626' };
              }
              if (!esDelCliente && isCliente) {
                return { label: 'Rechazada por cliente', color: '#dc2626' };
              }
              return { label: 'Rechazada', color: '#dc2626' };
            default:
              return { label: estado, color: '#6b7280' };
          }
        };

        return (
          <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
            <SectionTitle
              icon="documents-outline"
              color={primaryColor}
              text="Cotizaciones"
              right={
                <TouchableOpacity
                  onPress={handleVerCotizacionesEnListado}
                  activeOpacity={0.85}
                  style={[styles.cotizacionListadoBtn, { borderColor: primaryColor + '45' }]}
                >
                  <Ionicons name="list-outline" size={14} color={primaryColor} />
                  <ThemedText style={[styles.cotizacionListadoBtnText, { color: primaryColor }]}>
                    Ver en listado
                  </ThemedText>
                </TouchableOpacity>
              }
            />

            <View style={styles.cotizacionList}>
              {cotizacionesVisibles.map((c: any, idx: number) => {
                const estadoCot = getEstadoCotLabel(c.estado, c.creador_tipo);
                const esPendiente =
                  c.estado === 'ENVIADA_AL_CLIENTE' ||
                  (!isCliente && c.estado === 'ENVIADA' && c.creador_tipo === 'CLIENTE');
                const esBorrador = c.estado === 'BORRADOR';
                const totalCot = Number(c.total);
                const esComplementariaNegativa =
                  !!c.es_complementaria && Number.isFinite(totalCot) && totalCot < 0;
                const puedeEliminarBorrador = !isCliente && esBorrador;
                const esUltimo = idx === cotizacionesVisibles.length - 1;
                const abrirCotizacion = () => {
                  if (
                    !isCliente &&
                    c.estado === 'ENVIADA' &&
                    c.creador_tipo === 'CLIENTE' &&
                    c.pedido_id
                  ) {
                    router.push({
                      pathname: '/nueva-cotizacion',
                      params: {
                        pedidoId: String(c.pedido_id),
                        cotizacionId: String(c.id),
                      },
                    });
                    return;
                  }
                  router.push({
                    pathname: isCliente ? '/ver-cotizacion-cliente' : '/ver-cotizacion',
                    params: { cotizacionId: String(c.id) },
                  });
                };
                return (
                  <View key={c.id} style={esUltimo ? undefined : { marginBottom: 10 }}>
                    <View
                      style={[
                        styles.cotizacionRow,
                        {
                          borderColor: esComplementariaNegativa
                            ? '#fecaca'
                            : esPendiente
                              ? '#ea580c30'
                              : borderSoft,
                          backgroundColor: esComplementariaNegativa
                            ? colorScheme === 'dark'
                              ? '#450a0a'
                              : '#fef2f2'
                            : esPendiente
                              ? colorScheme === 'dark'
                                ? '#431407'
                                : '#fff7ed'
                              : surfaceSubtle,
                          marginBottom: 0,
                        },
                      ]}
                    >
                    <TouchableOpacity
                      style={styles.cotizacionRowMain}
                      onPress={abrirCotizacion}
                      activeOpacity={0.7}
                    >
                      <View
                        style={[
                          styles.cotizacionIcon,
                          { backgroundColor: esPendiente ? '#ea580c20' : primaryColor + '15' },
                        ]}
                      >
                        <Ionicons
                          name={esPendiente ? 'alert-circle-outline' : 'document-text'}
                          size={18}
                          color={esPendiente ? '#ea580c' : primaryColor}
                        />
                      </View>
                      <View style={styles.cotizacionInfo}>
                        <ThemedText
                          style={[styles.cotizacionNumero, { color: esPendiente ? '#ea580c' : primaryColor }]}
                          numberOfLines={1}
                        >
                          {c.numero_cotizacion}
                        </ThemedText>
                        <View style={styles.cotizacionBadgeRow}>
                          <View
                            style={[
                              styles.cotizacionEstadoPill,
                              { backgroundColor: estadoCot.color + '18' },
                            ]}
                          >
                            <ThemedText
                              style={[styles.cotizacionEstadoText, { color: estadoCot.color }]}
                            >
                              {estadoCot.label}
                            </ThemedText>
                          </View>
                          {c.es_complementaria ? (
                            <View
                              style={[
                                styles.cotizacionTagPill,
                                {
                                  backgroundColor:
                                    colorScheme === 'dark' ? '#3b2a0c' : '#fef3c7',
                                  borderColor: '#f59e0b55',
                                },
                              ]}
                            >
                              <ThemedText style={[styles.cotizacionTagText, { color: '#b45309' }]}>
                                Complementaria
                              </ThemedText>
                            </View>
                          ) : null}
                          {esComplementariaNegativa ? (
                            <View
                              style={[
                                styles.cotizacionTagPill,
                                {
                                  backgroundColor:
                                    colorScheme === 'dark' ? '#7f1d1d' : '#fee2e2',
                                  borderColor: '#fca5a5',
                                },
                              ]}
                            >
                              <ThemedText style={[styles.cotizacionTagText, { color: '#dc2626' }]}>
                                Negativa
                              </ThemedText>
                            </View>
                          ) : null}
                          {!isCliente && debeMostrarWhatsappEnRevisionVendedor(c) ? (
                            <WhatsappEstadoCard
                              cotizacionId={c.id}
                              variant="badge"
                              ocultarSiVacio
                            />
                          ) : null}
                        </View>
                        {typeof c.total === 'number' ? (
                          <ThemedText
                            style={[
                              styles.cotizacionMonto,
                              {
                                color: esComplementariaNegativa ? '#dc2626' : textColor,
                              },
                            ]}
                          >
                            S/ {Number(c.total).toLocaleString('es-PE', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </ThemedText>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                    {puedeEliminarBorrador ? (
                      <TouchableOpacity
                        onPress={() => {
                          setErrorEliminarCotizacion(null);
                          setCotizacionAEliminar({
                            id: c.id,
                            numero_cotizacion: c.numero_cotizacion,
                            es_complementaria: c.es_complementaria,
                          });
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        style={styles.cotizacionDeleteBtn}
                      >
                        <Ionicons name="trash-outline" size={18} color="#dc2626" />
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity onPress={abrirCotizacion} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Ionicons name="chevron-forward" size={18} color={esPendiente ? '#ea580c' : textMuted} />
                    </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        );
      })()}

      {/* SOLICITUDES DEL CLIENTE */}
      <View
        style={[
          styles.card,
          styles.panelCard,
          {
            backgroundColor: cardBackground,
            borderColor:
              solicitudesResumen.pendientes > 0
                ? '#f59e0b55'
                : borderSoft,
          },
        ]}
      >
        <View
          style={[
            styles.panelTopStripe,
            {
              backgroundColor:
                solicitudesResumen.pendientes > 0 ? '#f59e0b' : primaryColor,
            },
          ]}
        />
        <View style={styles.panelBody}>
          <View style={styles.panelHeader}>
            <View
              style={[
                styles.panelIconBubble,
                {
                  backgroundColor:
                    solicitudesResumen.pendientes > 0
                      ? '#f59e0b18'
                      : primaryColor + '16',
                },
              ]}
            >
              <Ionicons
                name={solicitudes.length > 0 ? 'mail-unread-outline' : 'mail-outline'}
                size={22}
                color={solicitudesResumen.pendientes > 0 ? '#d97706' : primaryColor}
              />
            </View>
            <View style={styles.panelHeaderText}>
              <View style={styles.panelTitleRow}>
                <ThemedText style={[styles.panelTitle, { color: textColor as string }]}>
                  Solicitudes del cliente
                </ThemedText>
                {solicitudes.length > 0 ? (
                  <View
                    style={[
                      styles.countPill,
                      {
                        backgroundColor:
                          solicitudesResumen.pendientes > 0
                            ? '#f59e0b22'
                            : primaryColor + '18',
                      },
                    ]}
                  >
                    <ThemedText
                      style={[
                        styles.countPillText,
                        {
                          color:
                            solicitudesResumen.pendientes > 0 ? '#b45309' : primaryColor,
                        },
                      ]}
                    >
                      {solicitudes.length}
                    </ThemedText>
                  </View>
                ) : null}
                {isCliente && pedido && pedido.estado !== 'CANCELADO'
                  ? (() => {
                      const tieneFactura = !!pedido.factura_id;
                      const principalAprobada = tieneCotizacionPrincipalAprobada(
                        cotizacionesDelPedido
                      );
                      const deshabilitado = tieneFactura || !principalAprobada;
                      return (
                        <Pressable
                          style={({ pressed }) => [
                            styles.solicitudAddBtn,
                            {
                              backgroundColor: deshabilitado
                                ? surfaceSubtle
                                : primaryColor,
                              borderColor: deshabilitado ? borderSoft : primaryColor,
                              marginLeft: 'auto',
                              opacity: pressed && !deshabilitado ? 0.88 : 1,
                            },
                            deshabilitado && styles.btnDisabled,
                          ]}
                          onPress={
                            deshabilitado
                              ? undefined
                              : () =>
                                  router.push({
                                    pathname: '/solicitar-agregar-examenes',
                                    params: { id: String(pedido.id) },
                                  })
                          }
                          disabled={deshabilitado}
                          accessibilityRole="button"
                          accessibilityLabel="Nueva cotización complementaria"
                          hitSlop={6}
                        >
                          <Ionicons
                            name="add"
                            size={22}
                            color={deshabilitado ? (textMuted as string) : '#fff'}
                          />
                        </Pressable>
                      );
                    })()
                  : null}
              </View>
              <ThemedText style={[styles.panelSubtitle, { color: textMuted }]} numberOfLines={1}>
                {isCliente
                  ? 'Revisa o pide cotizaciones complementarias.'
                  : 'Cotizaciones complementarias del cliente.'}
              </ThemedText>
              {isCliente && pedido && pedido.estado !== 'CANCELADO'
                ? (() => {
                    const tieneFactura = !!pedido.factura_id;
                    const principalAprobada = tieneCotizacionPrincipalAprobada(
                      cotizacionesDelPedido
                    );
                    if (tieneFactura) {
                      return (
                        <ThemedText style={styles.facturaHint}>
                          Factura ya creada. Para más exámenes, genere otro pedido.
                        </ThemedText>
                      );
                    }
                    if (!principalAprobada) {
                      return (
                        <ThemedText style={[styles.facturaHint, { color: textMuted }]}>
                          {MSG_SIN_PRINCIPAL_APROBADA}
                        </ThemedText>
                      );
                    }
                    return null;
                  })()
                : null}
            </View>
          </View>

          {solicitudes.length > 0 ? (
            <View style={styles.solicitudStatsRow}>
              {solicitudesResumen.pendientes > 0 ? (
                <View
                  style={[
                    styles.solicitudStatChip,
                    {
                      backgroundColor: colorScheme === 'dark' ? '#422006' : '#fffbeb',
                      borderColor: '#f59e0b55',
                    },
                  ]}
                >
                  <Ionicons name="time-outline" size={13} color="#d97706" />
                  <ThemedText style={[styles.solicitudStatText, { color: '#b45309' }]}>
                    {solicitudesResumen.pendientes} pendiente
                    {solicitudesResumen.pendientes !== 1 ? 's' : ''}
                  </ThemedText>
                </View>
              ) : null}
              {solicitudesResumen.aprobadas > 0 ? (
                <View
                  style={[
                    styles.solicitudStatChip,
                    {
                      backgroundColor: colorScheme === 'dark' ? '#052e16' : '#f0fdf4',
                      borderColor: '#16a34a44',
                    },
                  ]}
                >
                  <Ionicons name="checkmark-circle-outline" size={13} color="#16a34a" />
                  <ThemedText style={[styles.solicitudStatText, { color: '#15803d' }]}>
                    {solicitudesResumen.aprobadas} aprobada
                    {solicitudesResumen.aprobadas !== 1 ? 's' : ''}
                  </ThemedText>
                </View>
              ) : null}
              {solicitudesResumen.rechazadas > 0 ? (
                <View
                  style={[
                    styles.solicitudStatChip,
                    {
                      backgroundColor: colorScheme === 'dark' ? '#450a0a' : '#fef2f2',
                      borderColor: '#dc262644',
                    },
                  ]}
                >
                  <Ionicons name="close-circle-outline" size={13} color="#dc2626" />
                  <ThemedText style={[styles.solicitudStatText, { color: '#b91c1c' }]}>
                    {solicitudesResumen.rechazadas} rechazada
                    {solicitudesResumen.rechazadas !== 1 ? 's' : ''}
                  </ThemedText>
                </View>
              ) : null}
            </View>
          ) : null}

          {solicitudes.length === 0 ? (
            <View
              style={[
                styles.solicitudEmpty,
                { borderColor: borderSoft, backgroundColor: surfaceSubtle },
              ]}
            >
              <View style={[styles.solicitudEmptyIcon, { backgroundColor: primaryColor + '12' }]}>
                <Ionicons name="mail-open-outline" size={26} color={primaryColor} />
              </View>
              <ThemedText style={[styles.solicitudEmptyTitle, { color: textColor as string }]}>
                Sin solicitudes registradas
              </ThemedText>
              <ThemedText style={[styles.solicitudEmptyDesc, { color: textMuted }]}>
                {isCliente
                  ? 'Cuando solicites una cotización complementaria, aparecerá aquí con su estado.'
                  : 'El cliente aún no ha enviado solicitudes de ampliación para este pedido.'}
              </ThemedText>
            </View>
          ) : (
            <View style={styles.solicitudList}>
              {solicitudesOrdenadas.map((sol, idx) => {
                const iconColor =
                  sol.estado === 'PENDIENTE'
                    ? '#f59e0b'
                    : sol.estado === 'APROBADA'
                      ? '#16a34a'
                      : '#dc2626';
                const estadoLabelSol =
                  sol.estado === 'PENDIENTE'
                    ? 'Pendiente'
                    : sol.estado === 'APROBADA'
                      ? 'Aprobada'
                      : 'Rechazada';
                const estadoIcon: keyof typeof Ionicons.glyphMap =
                  sol.estado === 'PENDIENTE'
                    ? 'hourglass-outline'
                    : sol.estado === 'APROBADA'
                      ? 'checkmark-circle'
                      : 'close-circle';
                const esPendiente = String(sol.estado).toUpperCase() === 'PENDIENTE';
                const esTappable =
                  esPendiente ||
                  Boolean(
                    sol.cotizacion_complementaria_id ??
                      resolverCotizacionComplementariaSolicitud(sol, cotizacionesPedidoRefs)
                  );
                const cardBg =
                  esPendiente
                    ? colorScheme === 'dark'
                      ? '#422006'
                      : '#fffbeb'
                    : sol.estado === 'RECHAZADA'
                      ? colorScheme === 'dark'
                        ? '#450a0a'
                        : '#fef2f2'
                      : surfaceSubtle;
                const cardStyle = [
                  styles.solicitudCard,
                  {
                    backgroundColor: cardBg,
                    borderColor: esPendiente ? iconColor + '50' : borderSoft,
                    borderLeftColor: iconColor,
                  },
                  esTappable && styles.solicitudCardTappable,
                ];
                const cardBody = (
                  <>
                    <View style={styles.solicitudCardHeader}>
                      <View style={styles.solicitudCardHeaderLeft}>
                        <View
                          style={[
                            styles.solicitudStatusIcon,
                            { backgroundColor: iconColor + '18' },
                          ]}
                        >
                          <Ionicons name={estadoIcon} size={18} color={iconColor} />
                        </View>
                        <View style={styles.solicitudInfo}>
                          <ThemedText style={[styles.solicitudEyebrow, { color: textMuted }]}>
                            Solicitud #{idx + 1}
                          </ThemedText>
                          <ThemedText style={styles.solicitudTitulo}>
                            Cotización complementaria
                          </ThemedText>
                          <View style={styles.solicitudMetaRow}>
                            <Ionicons
                              name="calendar-outline"
                              size={12}
                              color={textMuted as string}
                            />
                            <ThemedText style={[styles.solicitudFecha, { color: textMuted }]}>
                              {formatFecha(sol.fecha_solicitud)}
                              {sol.cliente_nombre ? ` · ${sol.cliente_nombre}` : ''}
                            </ThemedText>
                          </View>
                          {sol.fecha_revision && sol.estado !== 'PENDIENTE' ? (
                            <View style={styles.solicitudMetaRow}>
                              <Ionicons
                                name={
                                  sol.estado === 'APROBADA'
                                    ? 'checkmark-done-outline'
                                    : 'close-circle-outline'
                                }
                                size={12}
                                color={iconColor}
                              />
                              <ThemedText
                                style={[styles.solicitudFechaRevision, { color: iconColor }]}
                              >
                                {sol.estado === 'APROBADA' ? 'Aprobada' : 'Rechazada'}{' '}
                                {formatFecha(sol.fecha_revision)}
                              </ThemedText>
                            </View>
                          ) : null}
                        </View>
                      </View>
                      <View
                        style={[
                          styles.solicitudEstadoPill,
                          { backgroundColor: iconColor + '18', borderColor: iconColor + '40' },
                        ]}
                      >
                        <ThemedText style={[styles.solicitudEstadoPillText, { color: iconColor }]}>
                          {estadoLabelSol}
                        </ThemedText>
                      </View>
                    </View>

                    {sol.mensaje_cliente ? (
                      <View
                        style={[
                          styles.solicitudQuote,
                          {
                            backgroundColor: cardBackground,
                            borderColor: borderSoft,
                          },
                        ]}
                      >
                        <ThemedText style={[styles.solicitudQuoteLabel, { color: textMuted }]}>
                          Mensaje del cliente
                        </ThemedText>
                        <ThemedText
                          style={[styles.solicitudQuoteBody, { color: textColor as string }]}
                          numberOfLines={esPendiente ? 3 : undefined}
                        >
                          {sol.mensaje_cliente}
                        </ThemedText>
                      </View>
                    ) : null}

                    {sol.estado === 'RECHAZADA' && sol.mensaje_rechazo ? (
                      <View
                        style={[
                          styles.solicitudQuote,
                          {
                            backgroundColor:
                              colorScheme === 'dark' ? 'rgba(69, 10, 10, 0.5)' : '#fff',
                            borderColor: '#fecaca',
                          },
                        ]}
                      >
                        <ThemedText style={[styles.solicitudQuoteLabel, { color: '#b91c1c' }]}>
                          Motivo del rechazo
                        </ThemedText>
                        <ThemedText style={[styles.solicitudQuoteBody, { color: '#991b1b' }]}>
                          {sol.mensaje_rechazo}
                        </ThemedText>
                      </View>
                    ) : null}

                    {esTappable ? (
                      <View
                        style={[styles.solicitudTapRow, { borderTopColor: iconColor + '25' }]}
                      >
                        <Ionicons
                          name={esPendiente ? 'eye-outline' : 'document-text-outline'}
                          size={16}
                          color={primaryColor}
                        />
                        <ThemedText style={[styles.solicitudTapText, { color: primaryColor }]}>
                          {esPendiente
                            ? 'Revisar cotización y mensaje'
                            : 'Ver cotización complementaria'}
                        </ThemedText>
                        <Ionicons name="chevron-forward" size={16} color={primaryColor} />
                      </View>
                    ) : null}
                  </>
                );

                if (esTappable) {
                  return (
                    <Pressable
                      key={sol.id}
                      style={({ pressed }) => [
                        ...cardStyle,
                        pressed && { opacity: 0.92, transform: [{ scale: 0.995 }] },
                      ]}
                      onPress={() => abrirSolicitud(sol)}
                      accessibilityRole="button"
                      accessibilityLabel={`Solicitud complementaria ${idx + 1}, ${estadoLabelSol}`}
                    >
                      {cardBody}
                    </Pressable>
                  );
                }

                return (
                  <View key={sol.id} style={cardStyle}>
                    {cardBody}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </View>

      {/* HISTORIAL (timeline) */}
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor: borderSoft },
        ]}
      >
        <SectionTitle icon="time-outline" color={primaryColor} text="Historial" />
        <ThemedText style={[styles.timelineOrdenHint, { color: textMuted }]}>
          Del más antiguo al más reciente.
        </ThemedText>
        {historial.length === 0 ? (
          <View style={[styles.emptyMini, { borderColor: borderSoft }]}>
            <Ionicons name="hourglass-outline" size={24} color={textMuted} />
            <ThemedText style={[styles.emptyMiniText, { color: textMuted }]}>
              Sin eventos aún
            </ThemedText>
          </View>
        ) : (
          <View style={styles.timeline}>
            {historial.map((h, idx) => {
              const dotColor = h.esComplementariaAusente ? '#ea580c' : primaryColor;
              const tipoColor = h.esComplementariaAusente ? '#b45309' : primaryColor;
              return (
              <View key={h.reactKey} style={styles.timelineItem}>
                <View style={styles.timelineLeft}>
                  <View style={[styles.timelineDot, { backgroundColor: dotColor }]} />
                  {idx < historial.length - 1 ? (
                    <View style={[styles.timelineLine, { backgroundColor: dotColor + '30' }]} />
                  ) : null}
                </View>
                <View style={styles.timelineBody}>
                  <View style={styles.timelineTipoRow}>
                    <ThemedText style={[styles.timelineTipo, { color: tipoColor }]}>
                      {h.etiquetaTipo}
                    </ThemedText>
                    {h.esComplementariaAusente ? (
                      <View
                        style={[
                          styles.historialTagPill,
                          {
                            backgroundColor:
                              colorScheme === 'dark' ? '#3b2a0c' : '#ffedd5',
                            borderColor: '#ea580c44',
                          },
                        ]}
                      >
                        <Ionicons name="person-remove-outline" size={11} color="#c2410c" />
                        <ThemedText style={[styles.historialTagText, { color: '#c2410c' }]}>
                          Trabajador ausente
                        </ThemedText>
                      </View>
                    ) : null}
                  </View>
                  <ThemedText style={styles.timelineDesc}>{h.descripcion}</ThemedText>
                  {h.usuario ? (
                    <ThemedText style={[styles.timelineMeta, { color: textMuted }]}>
                      por {h.usuario}
                    </ThemedText>
                  ) : null}
                  {h.lineaValor ? (
                    <ThemedText style={[styles.timelineMeta, { color: textMuted }]}>
                      {h.lineaValor}
                    </ThemedText>
                  ) : null}
                  {h.atendidos != null || h.no_atendidos != null ? (
                    <ThemedText style={[styles.timelineMeta, { color: textMuted }]}>
                      {[
                        h.atendidos != null ? `Atendidos: ${h.atendidos}` : null,
                        h.no_atendidos != null ? `No atendidos: ${h.no_atendidos}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </ThemedText>
                  ) : null}
                  <ThemedText style={[styles.timelineFecha, { color: textMuted }]}>
                    {h.fecha}
                  </ThemedText>
                </View>
              </View>
            );
            })}
          </View>
        )}
      </View>

      {/* Cancelación del pedido (al final del detalle) */}
      {pedido.estado !== 'CANCELADO' &&
      (isCliente
        ? pedidoEsCancelable || cancelacionPendiente || ultimaCancelacionRechazada
        : !!cancelacionPendiente) ? (
        <View
          style={[
            styles.card,
            styles.panelCard,
            {
              backgroundColor: cardBackground,
              borderColor: cancelacionPendiente
                ? 'rgba(220, 38, 38, 0.38)'
                : ultimaCancelacionRechazada
                  ? 'rgba(220, 38, 38, 0.22)'
                  : borderSoft,
            },
          ]}
        >
          <View
            style={[
              styles.panelTopStripe,
              {
                backgroundColor: cancelacionPendiente
                  ? '#dc2626'
                  : ultimaCancelacionRechazada
                    ? '#f97316'
                    : colorScheme === 'dark'
                      ? '#64748b'
                      : '#94a3b8',
              },
            ]}
          />
          <View style={styles.panelBody}>
            <View style={styles.panelHeader}>
              <View
                style={[
                  styles.panelIconBubble,
                  {
                    backgroundColor: cancelacionPendiente
                      ? '#dc262618'
                      : ultimaCancelacionRechazada
                        ? '#f9731618'
                        : colorScheme === 'dark'
                          ? '#334155'
                          : '#f1f5f9',
                  },
                ]}
              >
                <Ionicons
                  name={
                    cancelacionPendiente
                      ? 'hourglass-outline'
                      : ultimaCancelacionRechazada
                        ? 'alert-circle-outline'
                        : 'ban-outline'
                  }
                  size={22}
                  color={
                    cancelacionPendiente
                      ? '#dc2626'
                      : ultimaCancelacionRechazada
                        ? '#ea580c'
                        : colorScheme === 'dark'
                          ? '#94a3b8'
                          : '#64748b'
                  }
                />
              </View>
              <View style={styles.panelHeaderText}>
                <View style={styles.panelTitleRow}>
                  <ThemedText
                    style={[styles.panelTitle, { color: textColor as string }]}
                    numberOfLines={2}
                  >
                    Cancelación del pedido
                  </ThemedText>
                  {cancelacionPendiente ? (
                    <View style={[styles.cancelStatusPill, { backgroundColor: '#dc262618' }]}>
                      <View style={styles.cancelStatusDot} />
                      <ThemedText style={[styles.cancelStatusPillText, { color: '#dc2626' }]}>
                        En revisión
                      </ThemedText>
                    </View>
                  ) : null}
                </View>
                <ThemedText style={[styles.panelSubtitle, { color: textMuted }]}>
                  {cancelacionPendiente
                    ? isCliente
                      ? 'Tu vendedor debe aprobar o rechazar la solicitud.'
                      : 'Revisa el mensaje y decide si cancelas el pedido.'
                    : isCliente && pedidoEsCancelable
                      ? 'Si ya no necesitas este pedido, puedes solicitar su cancelación.'
                      : 'Gestión de solicitudes de cancelación.'}
                </ThemedText>
              </View>
            </View>

            {cancelacionPendiente ? (
              <View
                style={[
                  styles.cancelPanel,
                  {
                    borderColor: 'rgba(220, 38, 38, 0.22)',
                    backgroundColor:
                      colorScheme === 'dark' ? 'rgba(59, 15, 18, 0.75)' : '#fff5f5',
                  },
                ]}
              >
                <View style={styles.cancelPanelLead}>
                  <View style={[styles.cancelPanelLeadIcon, { backgroundColor: '#dc262618' }]}>
                    <Ionicons name="document-text-outline" size={16} color="#dc2626" />
                  </View>
                  <ThemedText
                    style={[
                      styles.cancelPanelLeadText,
                      {
                        color: isCliente
                          ? colorScheme === 'dark'
                            ? '#fecaca'
                            : '#991b1b'
                          : (textColor as string),
                      },
                    ]}
                  >
                    {isCliente
                      ? 'Solicitud enviada'
                      : `${cancelacionPendiente.cliente_nombre ?? 'El cliente'} solicitó cancelar`}
                  </ThemedText>
                </View>
                <View style={styles.cancelPanelMetaRow}>
                  <Ionicons name="calendar-outline" size={14} color={textMuted as string} />
                  <ThemedText style={[styles.cancelPanelMeta, { color: textMuted }]}>
                    {formatFecha(cancelacionPendiente.fecha_solicitud)}
                  </ThemedText>
                </View>

                {cancelacionPendiente.mensaje_cliente ? (
                  <View
                    style={[
                      styles.cancelQuote,
                      {
                        backgroundColor: cardBackground,
                        borderColor: 'rgba(220, 38, 38, 0.15)',
                      },
                    ]}
                  >
                    <ThemedText style={[styles.cancelQuoteLabel, { color: textMuted }]}>
                      Mensaje del cliente
                    </ThemedText>
                    <ThemedText style={[styles.cancelQuoteBody, { color: textColor as string }]}>
                      {cancelacionPendiente.mensaje_cliente}
                    </ThemedText>
                  </View>
                ) : !isCliente ? (
                  <ThemedText
                    style={[styles.cancelPanelMeta, { color: textMuted, fontStyle: 'italic' }]}
                  >
                    El cliente no dejó mensaje adjunto.
                  </ThemedText>
                ) : null}

                {isVendedor || isManager ? (
                  <View style={styles.cancelVendorActions}>
                    <TouchableOpacity
                      style={[
                        styles.cancelVendorBtnPrimary,
                        {
                          backgroundColor: '#dc2626',
                          opacity: procesandoCancelacion ? 0.55 : 1,
                        },
                      ]}
                      disabled={procesandoCancelacion}
                      onPress={() => handleAprobarCancelacion(cancelacionPendiente)}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="checkmark-circle-outline" size={20} color="#fff" />
                      <ThemedText style={styles.cancelVendorBtnPrimaryText}>
                        Aprobar y cancelar pedido
                      </ThemedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.cancelVendorBtnGhost,
                        {
                          borderColor: 'rgba(220, 38, 38, 0.45)',
                          opacity: procesandoCancelacion ? 0.55 : 1,
                        },
                      ]}
                      disabled={procesandoCancelacion}
                      onPress={() => {
                        setRechazarCancelacionState(cancelacionPendiente);
                        setMensajeRechazoCancel('');
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="close-circle-outline" size={20} color="#dc2626" />
                      <ThemedText style={[styles.cancelVendorBtnGhostText, { color: '#dc2626' }]}>
                        Rechazar solicitud
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ) : null}

            {!cancelacionPendiente && ultimaCancelacionRechazada ? (
              <View
                style={[
                  styles.cancelPanel,
                  {
                    borderColor: 'rgba(249, 115, 22, 0.28)',
                    backgroundColor:
                      colorScheme === 'dark' ? 'rgba(67, 20, 7, 0.55)' : '#fff7ed',
                  },
                ]}
              >
                <View style={styles.cancelPanelLead}>
                  <View style={[styles.cancelPanelLeadIcon, { backgroundColor: '#f9731618' }]}>
                    <Ionicons name="information-circle-outline" size={16} color="#ea580c" />
                  </View>
                  <ThemedText style={[styles.cancelPanelLeadText, { color: textColor as string }]}>
                    Tu última solicitud fue rechazada
                  </ThemedText>
                </View>
                <View style={styles.cancelPanelMetaRow}>
                  <Ionicons name="calendar-outline" size={14} color={textMuted as string} />
                  <ThemedText style={[styles.cancelPanelMeta, { color: textMuted }]}>
                    {formatFecha(ultimaCancelacionRechazada.fecha_revision)}
                  </ThemedText>
                </View>
                {ultimaCancelacionRechazada.mensaje_rechazo ? (
                  <View
                    style={[
                      styles.cancelQuote,
                      { backgroundColor: cardBackground, borderColor: borderSoft },
                    ]}
                  >
                    <ThemedText style={[styles.cancelQuoteLabel, { color: textMuted }]}>
                      Motivo indicado
                    </ThemedText>
                    <ThemedText style={[styles.cancelQuoteBody, { color: textColor as string }]}>
                      {ultimaCancelacionRechazada.mensaje_rechazo}
                    </ThemedText>
                  </View>
                ) : null}
              </View>
            ) : null}

            {isCliente && !cancelacionPendiente && pedidoEsCancelable ? (
              <TouchableOpacity
                style={[
                  styles.cancelCtaButton,
                  {
                    borderColor: 'rgba(220, 38, 38, 0.35)',
                    backgroundColor:
                      colorScheme === 'dark' ? 'rgba(42, 10, 12, 0.9)' : '#fef2f2',
                  },
                ]}
                onPress={() => {
                  setMensajeCancelar('');
                  setMostrarModalCancelar(true);
                }}
                activeOpacity={0.85}
              >
                <View style={styles.cancelCtaInner}>
                  <View
                    style={[
                      styles.cancelCtaIconWrap,
                      { backgroundColor: 'rgba(220, 38, 38, 0.15)' },
                    ]}
                  >
                    <Ionicons name="hand-left-outline" size={22} color="#dc2626" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={[styles.cancelCtaTitle, { color: '#dc2626' }]}>
                      Solicitar cancelación
                    </ThemedText>
                    <ThemedText style={[styles.cancelCtaHint, { color: textMuted }]}>
                      Se envía a tu vendedor para su aprobación
                    </ThemedText>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#dc2626" />
                </View>
              </TouchableOpacity>
            ) : null}

            {isCliente && !pedidoEsCancelable && !cancelacionPendiente ? (
              <View
                style={[
                  styles.cancelInfoFoot,
                  { backgroundColor: surfaceSubtle, borderColor: borderSoft },
                ]}
              >
                <Ionicons name="lock-closed-outline" size={18} color={textMuted as string} />
                <ThemedText style={[styles.cancelInfoFootText, { color: textMuted }]}>
                  Este pedido ya no puede cancelarse desde la app. Contacta a tu vendedor.
                </ThemedText>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Modal: cliente solicita cancelación */}
      <Modal visible={mostrarModalCancelar} animationType="fade" transparent>
        <Pressable
          style={styles.modalCancelOverlay}
          onPress={() => !procesandoCancelacion && setMostrarModalCancelar(false)}
        >
          <Pressable
            style={[
              styles.modalCancelSheet,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalCancelTopStripe} />
            <View style={styles.modalCancelHero}>
              <View
                style={[
                  styles.modalCancelIconRing,
                  {
                    borderColor:
                      colorScheme === 'dark' ? 'rgba(248,113,113,0.35)' : 'rgba(220,38,38,0.22)',
                    backgroundColor:
                      colorScheme === 'dark' ? 'rgba(127,29,29,0.35)' : '#fef2f2',
                  },
                ]}
              >
                <Ionicons name="hand-left-outline" size={28} color="#dc2626" />
              </View>
              <ThemedText style={[styles.modalCancelEyebrow, { color: textMuted }]}>
                Pedido {pedido.numero_pedido}
              </ThemedText>
              <ThemedText style={[styles.modalCancelTitle, { color: textColor as string }]}>
                Solicitar cancelación
              </ThemedText>
            </View>

            <View
              style={[
                styles.modalCancelInfo,
                {
                  backgroundColor: surfaceSubtle,
                  borderColor: borderSoft,
                },
              ]}
            >
              <Ionicons name="shield-checkmark-outline" size={20} color={primaryColor} />
              <ThemedText style={[styles.modalCancelInfoText, { color: textColor as string }]}>
                Tu vendedor revisará la solicitud y te avisará si aprueba o rechaza la
                cancelación. Puedes explicar el motivo abajo (opcional).
              </ThemedText>
            </View>

            <View style={styles.modalCancelFieldRow}>
              <ThemedText style={[styles.modalCancelLabel, { color: textColor as string }]}>
                Mensaje para el vendedor
              </ThemedText>
              <ThemedText style={[styles.modalCancelHint, { color: textMuted }]}>
                Opcional
              </ThemedText>
            </View>
            <TextInput
              style={[
                styles.modalCancelInput,
                {
                  borderColor: borderSoft,
                  backgroundColor: surfaceSubtle,
                  color: textColor as string,
                },
              ]}
              placeholder="Ej. ya no necesitamos los exámenes para esta fecha…"
              placeholderTextColor={textMuted as string}
              value={mensajeCancelar}
              onChangeText={setMensajeCancelar}
              multiline
              numberOfLines={5}
              maxLength={2000}
              textAlignVertical="top"
            />
            <ThemedText style={[styles.modalCancelCounter, { color: textMuted }]}>
              {mensajeCancelar.length} / 2000
            </ThemedText>

            <View style={styles.modalCancelActions}>
              <TouchableOpacity
                style={[
                  styles.modalCancelBtnSecondary,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                ]}
                onPress={() => setMostrarModalCancelar(false)}
                disabled={procesandoCancelacion}
                activeOpacity={0.75}
              >
                <ThemedText style={[styles.modalCancelBtnSecondaryText, { color: textColor as string }]}>
                  Volver
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalCancelBtnPrimary,
                  {
                    backgroundColor: '#dc2626',
                    opacity: procesandoCancelacion ? 0.65 : 1,
                  },
                ]}
                onPress={handleEnviarSolicitudCancelacion}
                disabled={procesandoCancelacion}
                activeOpacity={0.85}
              >
                {procesandoCancelacion ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="send-outline" size={18} color="#fff" />
                    <ThemedText style={styles.modalCancelBtnPrimaryText}>
                      Enviar solicitud
                    </ThemedText>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: vendedor/manager rechaza la solicitud de cancelación */}
      <Modal visible={!!rechazarCancelacion} animationType="fade" transparent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !procesandoCancelacion && setRechazarCancelacionState(null)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeaderRow}>
              <View style={[styles.modalIconCircle, { backgroundColor: '#fee2e2' }]}>
                <Ionicons name="close-outline" size={22} color="#dc2626" />
              </View>
              <ThemedText style={styles.modalTitle}>Rechazar cancelación</ThemedText>
            </View>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted }]}>
              El cliente verá tu mensaje. Indica por qué no procede cancelar el pedido.
            </ThemedText>
            <TextInput
              style={[
                styles.modalInput,
                { borderColor: borderSoft, color: textColor as string, minHeight: 96 },
              ]}
              placeholder="Motivo del rechazo"
              placeholderTextColor={textMuted as string}
              value={mensajeRechazoCancel}
              onChangeText={setMensajeRechazoCancel}
              multiline
              numberOfLines={4}
              maxLength={2000}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => setRechazarCancelacionState(null)}
                disabled={procesandoCancelacion}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtnRechazar,
                  {
                    backgroundColor: '#dc2626',
                    opacity:
                      procesandoCancelacion || !mensajeRechazoCancel.trim() ? 0.6 : 1,
                  },
                ]}
                onPress={handleRechazarCancelacion}
                disabled={procesandoCancelacion || !mensajeRechazoCancel.trim()}
              >
                {procesandoCancelacion ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnRechazarText}>Rechazar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: vendedor/manager rechaza la solicitud «ver detalle de precios» */}
      <Modal visible={!!rechazarVerPreciosState} animationType="fade" transparent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !procesandoVerPrecios && setRechazarVerPreciosState(null)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeaderRow}>
              <View style={[styles.modalIconCircle, { backgroundColor: '#dbeafe' }]}>
                <Ionicons name="close-outline" size={22} color="#1d4ed8" />
              </View>
              <ThemedText style={styles.modalTitle}>
                Rechazar solicitud de ver precios
              </ThemedText>
            </View>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted }]}>
              El cliente verá tu mensaje. Indica por qué no habilitas el detalle de precios.
            </ThemedText>
            <TextInput
              style={[
                styles.modalInput,
                { borderColor: borderSoft, color: textColor as string, minHeight: 96 },
              ]}
              placeholder="Motivo del rechazo"
              placeholderTextColor={textMuted as string}
              value={mensajeRechazoVerPrecios}
              onChangeText={setMensajeRechazoVerPrecios}
              multiline
              numberOfLines={4}
              maxLength={2000}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => setRechazarVerPreciosState(null)}
                disabled={procesandoVerPrecios}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtnRechazar,
                  {
                    backgroundColor: '#1d4ed8',
                    opacity:
                      procesandoVerPrecios || !mensajeRechazoVerPrecios.trim() ? 0.6 : 1,
                  },
                ]}
                onPress={handleRechazarVerPrecios}
                disabled={procesandoVerPrecios || !mensajeRechazoVerPrecios.trim()}
              >
                {procesandoVerPrecios ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnRechazarText}>Rechazar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={!!cotizacionAEliminar} animationType="fade" transparent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => {
            if (!eliminandoCotizacion) {
              setCotizacionAEliminar(null);
              setErrorEliminarCotizacion(null);
            }
          }}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={styles.modalTitle}>¿Eliminar borrador?</ThemedText>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted }]}>
              ¿Está seguro de que desea eliminar la cotización{' '}
              {cotizacionAEliminar?.numero_cotizacion ?? ''}? Esta acción no se puede deshacer.
              {cotizacionAEliminar && !cotizacionAEliminar.es_complementaria ? (
                <>
                  {'\n\n'}
                  Al ser la cotización principal, también se eliminarán las complementarias en borrador
                  vinculadas.
                </>
              ) : null}
            </ThemedText>
            {errorEliminarCotizacion ? (
              <ThemedText style={[styles.modalSubtitle, { color: '#dc2626', marginTop: 8 }]}>
                {errorEliminarCotizacion}
              </ThemedText>
            ) : null}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => {
                  setCotizacionAEliminar(null);
                  setErrorEliminarCotizacion(null);
                }}
                disabled={eliminandoCotizacion}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnRechazar, { backgroundColor: '#dc2626' }]}
                onPress={confirmarEliminarCotizacion}
                disabled={eliminandoCotizacion}
              >
                {eliminandoCotizacion ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnRechazarText}>Eliminar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </TuSaludScreenShell>
  );
}

/* ---------- Subcomponentes presentacionales ---------- */

function SectionTitle({
  icon,
  color,
  text,
  right,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  text: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.sectionTitleRow}>
      <Ionicons name={icon} size={18} color={color} />
      <ThemedText style={styles.sectionTitleText}>{text}</ThemedText>
      {right ? <View style={{ marginLeft: 'auto' }}>{right}</View> : null}
    </View>
  );
}

function MetaCell({
  label,
  value,
  icon,
  color,
  mutedColor,
}: {
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  mutedColor: string;
}) {
  return (
    <View style={styles.metaCell}>
      <View style={[styles.metaIconWrap, { backgroundColor: color + '15' }]}>
        <Ionicons name={icon} size={16} color={color} />
      </View>
      <View style={styles.metaText}>
        <ThemedText style={[styles.metaLabel, { color: mutedColor }]} numberOfLines={1}>
          {label}
        </ThemedText>
        <ThemedText style={styles.metaValue} numberOfLines={2}>
          {value}
        </ThemedText>
      </View>
    </View>
  );
}

function StatTile({
  value,
  label,
  icon,
  color,
  surface,
  border,
  muted,
}: {
  value: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  surface: string;
  border: string;
  muted: string;
}) {
  return (
    <View style={[styles.statTile, { backgroundColor: surface, borderColor: border }]}>
      <View style={[styles.statTileIconWrap, { backgroundColor: color + '18' }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <ThemedText style={styles.statTileValue}>{value}</ThemedText>
      <ThemedText style={[styles.statTileLabel, { color: muted }]}>{label}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 60,
  },
  loadingText: { fontSize: 15, opacity: 0.8 },
  errorText: { fontSize: 16, opacity: 0.9, textAlign: 'center', paddingHorizontal: 24 },

  estadoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  estadoDot: { width: 8, height: 8, borderRadius: 4 },
  estadoText: { fontSize: 13, fontWeight: '700' },

  /* Cards */
  card: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    marginBottom: 14,
  },
  cardAccent: {
    borderWidth: 1.5,
  },
  verPreciosCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  verPreciosCompactTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    fontWeight: '600',
  },
  verPreciosCompactBtnGhost: {
    flexShrink: 0,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 7,
    borderWidth: 1,
  },
  verPreciosCompactBtnGhostText: {
    fontSize: 12,
    fontWeight: '700',
  },
  verPreciosCompactBtnPrimary: {
    flexShrink: 0,
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 7,
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verPreciosCompactBtnPrimaryText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },

  /* Section title */
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  sectionTitleText: { fontSize: 15, fontWeight: '700' },

  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 999,
    minWidth: 26,
    alignItems: 'center',
  },
  countPillText: { fontSize: 12, fontWeight: '700' },

  /* Meta grid */
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -6,
  },
  metaCell: {
    width: '50%',
    paddingHorizontal: 6,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  metaIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  metaText: { flex: 1, minWidth: 0 },
  metaLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  metaValue: { fontSize: 14, fontWeight: '600', marginTop: 2 },

  /* Stats tiles */
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  statsRowCompact: { flexDirection: 'column' },
  statTile: {
    flex: 1,
    minWidth: 140,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'flex-start',
    gap: 6,
  },
  statTileIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statTileValue: { fontSize: 22, fontWeight: '800' },
  statTileLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },

  /* Buttons */
  btnLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnLinkText: { fontSize: 14, fontWeight: '700', flex: 1, marginLeft: 4 },

  actionsCol: { gap: 10 },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
  },
  btnPrimaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  btnDisabled: { opacity: 0.55 },

  /* Alert */
  alertBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    flexWrap: 'wrap',
    marginBottom: 14,
  },
  alertText: { flex: 1, fontSize: 13, minWidth: 180 },
  alertBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  alertBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },

  /* Cotizaciones */
  cotizacionBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap' },
  cotizacionTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  cotizacionTagText: { fontSize: 10, fontWeight: '700' },
  cotizacionEstadoPill: { paddingVertical: 2, paddingHorizontal: 7, borderRadius: 999 },
  cotizacionEstadoText: { fontSize: 11, fontWeight: '700' },
  cotizacionList: { gap: 8 },
  cotizacionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 0,
  },
  cotizacionRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minWidth: 0,
  },
  cotizacionDeleteBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#fef2f2',
  },
  cotizacionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cotizacionInfo: { flex: 1, minWidth: 0 },
  cotizacionNumero: { fontSize: 14, fontWeight: '700' },
  cotizacionMonto: { fontSize: 13, fontWeight: '800', marginTop: 4 },
  cotizacionListadoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  cotizacionListadoBtnText: { fontSize: 11.5, fontWeight: '700' },
  cotizacionBadge: { fontSize: 11, marginTop: 2 },

  facturaHint: {
    fontSize: 11.5,
    color: '#b91c1c',
    textAlign: 'left',
    marginTop: 2,
    lineHeight: 15,
  },

  /* Shared panel chrome (solicitudes + cancelación) */
  panelCard: {
    padding: 0,
    overflow: 'hidden',
  },
  panelTopStripe: {
    height: 4,
    width: '100%',
  },
  panelBody: {
    padding: 16,
    gap: 14,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  panelIconBubble: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  panelHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  panelTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  panelTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  panelSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },

  /* Solicitudes del cliente */
  solicitudStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  solicitudStatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  solicitudStatDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  solicitudStatText: { fontSize: 11.5, fontWeight: '700' },
  solicitudAddBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  solicitudEmpty: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  solicitudEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  solicitudEmptyTitle: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  solicitudEmptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 18, maxWidth: 320 },

  /* Solicitud cards */
  solicitudList: { gap: 12 },
  solicitudCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 14,
    gap: 12,
  },
  solicitudCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  solicitudCardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  solicitudStatusIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  solicitudNumChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    flexShrink: 0,
  },
  solicitudNumChipText: { fontSize: 12, fontWeight: '800' },
  solicitudInfo: { flex: 1, minWidth: 0 },
  solicitudEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.45,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  solicitudTitulo: { fontSize: 14.5, fontWeight: '800' },
  solicitudMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
  },
  solicitudFecha: { fontSize: 12, lineHeight: 16, flex: 1 },
  solicitudFechaRevision: { fontSize: 11.5, fontWeight: '700', flex: 1 },
  solicitudEstadoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
  },
  solicitudEstadoPillText: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase' },
  solicitudQuote: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  solicitudQuoteLabel: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.35,
  },
  solicitudQuoteBody: { fontSize: 13, lineHeight: 18 },
  solicitudCotHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  solicitudCotHintText: { flex: 1, fontSize: 12, fontWeight: '700' },
  solicitudMensajeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  solicitudMensajeText: { flex: 1, fontSize: 13, lineHeight: 18 },
  solicitudCardTappable: {
    cursor: 'pointer' as const,
  },
  solicitudTapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  solicitudTapText: { fontSize: 13, fontWeight: '700', flex: 1 },
  solicitudCardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  solicitudBtnPrimary: {
    flex: 1,
    minWidth: 160,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  solicitudBtnPrimaryText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  solicitudBtnSecondary: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    backgroundColor: '#16a34a10',
  },
  solicitudBtnSecondaryText: { fontSize: 13, fontWeight: '800' },
  solicitudBtnDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    backgroundColor: '#dc262610',
  },
  solicitudBtnDangerText: { fontSize: 13, fontWeight: '800' },
  solicitudBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    alignSelf: 'flex-start',
  },
  solicitudBtnOutlineText: { fontSize: 13, fontWeight: '700' },

  /* Empty mini */
  emptyMini: {
    alignItems: 'center',
    paddingVertical: 22,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    gap: 6,
  },
  emptyMiniText: { fontSize: 13 },

  /* Timeline */
  timeline: { paddingLeft: 4 },
  timelineOrdenHint: { fontSize: 12, lineHeight: 17, marginBottom: 12 },
  timelineItem: { flexDirection: 'row', gap: 12, paddingBottom: 14 },
  timelineLeft: { width: 14, alignItems: 'center' },
  timelineDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  timelineLine: { flex: 1, width: 2, marginTop: 4 },
  timelineBody: { flex: 1, gap: 2 },
  timelineTipoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  timelineTipo: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.35 },
  historialTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  historialTagText: { fontSize: 10, fontWeight: '700' },
  timelineDesc: { fontSize: 14, fontWeight: '600' },
  timelineMeta: { fontSize: 12 },
  timelineFecha: { fontSize: 11, marginTop: 2 },

  /* Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    borderRadius: 16,
    padding: 24,
    width: '100%',
    maxWidth: 380,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },
  modalSubtitle: { fontSize: 14, opacity: 0.8, marginBottom: 12 },
  modalBody: { fontSize: 14, opacity: 0.9, lineHeight: 22, marginBottom: 20 },
  modalInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    minHeight: 80,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 12, paddingHorizontal: 20 },
  modalBtnRechazar: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 10 },
  modalBtnRechazarText: { color: '#fff', fontWeight: '600' },
  modalCerrar: { paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  modalCerrarText: { color: '#fff', fontWeight: '600' },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  modalIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Modal solicitar cancelación (cliente) */
  modalCancelOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCancelSheet: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 28,
    elevation: 16,
  },
  modalCancelTopStripe: {
    height: 4,
    width: '100%',
    backgroundColor: '#dc2626',
    opacity: 0.85,
  },
  modalCancelHero: {
    alignItems: 'center',
    paddingTop: 22,
    paddingHorizontal: 22,
    paddingBottom: 4,
    gap: 6,
  },
  modalCancelIconRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  modalCancelEyebrow: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  modalCancelTitle: {
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  modalCancelInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginHorizontal: 20,
    marginTop: 16,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  modalCancelInfoText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 21,
    opacity: 0.92,
  },
  modalCancelFieldRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 20,
    marginHorizontal: 20,
    marginBottom: 6,
  },
  modalCancelLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  modalCancelHint: {
    fontSize: 12,
    fontWeight: '500',
  },
  modalCancelInput: {
    marginHorizontal: 20,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    minHeight: 120,
    lineHeight: 22,
  },
  modalCancelCounter: {
    fontSize: 12,
    marginTop: 6,
    marginHorizontal: 20,
    textAlign: 'right',
  },
  modalCancelActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
    marginHorizontal: 20,
    marginBottom: 22,
  },
  modalCancelBtnSecondary: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnSecondaryText: {
    fontSize: 15,
    fontWeight: '600',
  },
  modalCancelBtnPrimary: {
    flex: 1.35,
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnPrimaryText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },

  /* Cancelación del pedido (tarjeta al final) */
  cancelStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  cancelStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#dc2626',
  },
  cancelStatusPillText: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.35,
  },
  cancelPanel: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cancelPanelLead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cancelPanelLeadIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cancelPanelLeadText: {
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
  },
  cancelPanelMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 40,
  },
  cancelPanelMeta: {
    fontSize: 12,
  },
  cancelQuote: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  cancelQuoteLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  cancelQuoteBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  cancelVendorActions: {
    gap: 10,
    marginTop: 4,
  },
  cancelVendorBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  cancelVendorBtnPrimaryText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  cancelVendorBtnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    backgroundColor: 'transparent',
  },
  cancelVendorBtnGhostText: {
    fontSize: 15,
    fontWeight: '700',
  },
  cancelCtaButton: {
    borderRadius: 14,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  cancelCtaInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  cancelCtaIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelCtaTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  cancelCtaHint: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  cancelInfoFoot: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  cancelInfoFootText: {
    fontSize: 13,
    flex: 1,
    lineHeight: 18,
  },
});
