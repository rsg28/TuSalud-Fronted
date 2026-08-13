import { useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Pressable,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useUser } from '@/contexts/UserContext';
import { useRouter } from 'expo-router';
import { usePedidos } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import ExcelJS from 'exceljs';
import { buildCotizacionWorkbook } from '@/lib/exportarCotizacionExcel';
import type { Cotizacion } from '@/constants/ventasData';
import { ListadoReloadIcon } from '@/components/layout/ListadoReloadIcon';
import { formatFechaCreacion, compararPorRegistroReciente } from '@/lib/formatFechaCreacion';

type RolCotizaciones = 'cliente' | 'vendedor';
type FiltroTipo = 'TODAS' | 'RECIBIDAS' | 'ENVIADAS' | 'BORRADOR';

const FILTRO_ICONS: Record<FiltroTipo, keyof typeof Ionicons.glyphMap> = {
  TODAS: 'apps-outline',
  RECIBIDAS: 'arrow-down-circle-outline',
  ENVIADAS: 'paper-plane-outline',
  BORRADOR: 'create-outline',
};

/** Etiqueta principal y sub para la card: Recibida/Borrador/Enviada y sub (Aprobada, Al cliente, etc.) */
function getCardLabel(
  cot: Cotizacion,
  rol: RolCotizaciones
): { main: string; sub: string; color: string; bgColor: string } {
  const estado = (cot.estado || 'BORRADOR') as string;
  if (estado === 'BORRADOR') {
    return { main: 'Borrador', sub: '', color: '#6b7280', bgColor: '#6b728018' };
  }
  if (['ENVIADA', 'ENVIADA_AL_CLIENTE', 'ENVIADA_AL_MANAGER'].includes(estado)) {
    // ENVIADA se usa para "pendiente" y se diferencia por creador_tipo:
    // - Para el VENDEDOR: creador_tipo=CLIENTE → Recibida del cliente
    // - Para el CLIENTE: creador_tipo=CLIENTE → Enviada al vendedor
    if (estado === 'ENVIADA' && cot.creador_tipo === 'CLIENTE') {
      if (rol === 'vendedor') {
        return { main: 'Recibida', sub: 'Del cliente', color: '#6366f1', bgColor: '#6366f118' };
      }
      // rol === 'cliente': yo la envié al vendedor
      return { main: 'Enviada', sub: 'Al vendedor', color: '#6366f1', bgColor: '#6366f118' };
    }
    // Para el cliente, ocultamos los detalles del flujo interno (manager);
    // solo ve "Enviada" genérico hasta que la reciba explícitamente.
    if (rol === 'cliente') {
      const subCliente =
        estado === 'ENVIADA_AL_CLIENTE'
          ? 'Del vendedor'
          : estado === 'ENVIADA' && cot.creador_tipo === 'VENDEDOR'
            ? 'Del vendedor'
            : '';
      return { main: 'Enviada', sub: subCliente, color: '#6366f1', bgColor: '#6366f118' };
    }

    const sub =
      estado === 'ENVIADA_AL_MANAGER'
        ? 'Al manager'
        : estado === 'ENVIADA_AL_CLIENTE'
          ? 'Al cliente'
          : 'Enviada';
    return { main: 'Enviada', sub, color: '#6366f1', bgColor: '#6366f118' };
  }
  if (estado === 'APROBADA_POR_MANAGER') {
    // Para el cliente, no mostramos el detalle del manager;
    // se mantiene como "Enviada" genérica.
    if (rol === 'cliente') {
      return { main: 'Enviada', sub: '', color: '#6366f1', bgColor: '#6366f118' };
    }
    // Para el vendedor, sí se ve como recibida/aprobada por el manager
    return { main: 'Recibida', sub: 'Aprobada por manager', color: '#16a34a', bgColor: '#16a34a18' };
  }
  if (['APROBADA', 'RECHAZADA'].includes(estado)) {
    // Quién aprobó/rechazó depende del creador_tipo:
    //   - creador_tipo VENDEDOR: la cot la creó el vendedor y la respondió el cliente.
    //   - creador_tipo CLIENTE: la cot la creó el cliente y la respondió el vendedor.
    const esDelCliente = cot.creador_tipo === 'CLIENTE';
    const sub =
      estado === 'APROBADA'
        ? esDelCliente
          ? 'Aceptada por vendedor'
          : 'Aceptada por cliente'
        : esDelCliente
          ? 'Rechazada por vendedor'
          : 'Rechazada por cliente';
    const color = estado === 'APROBADA' ? '#16a34a' : '#dc2626';
    const mainLabel = esDelCliente
      ? rol === 'cliente'
        ? 'Enviada'
        : 'Recibida'
      : rol === 'cliente'
        ? 'Recibida'
        : 'Enviada';
    return { main: mainLabel, sub, color, bgColor: color + '18' };
  }
  return { main: 'Recibida', sub: 'Pendiente', color: '#f59e0b', bgColor: '#f59e0b18' };
}

function getEstadoRecibida(estado: Cotizacion['estado']): { label: string; color: string; bgColor: string } {
  switch (estado) {
    case 'ENVIADA':
    case 'ENVIADA_AL_CLIENTE':
    case 'ENVIADA_AL_MANAGER':
    case 'BORRADOR':
      return { label: 'Pendiente', color: '#f59e0b', bgColor: '#f59e0b18' };
    case 'APROBADA_POR_MANAGER':
      return { label: 'Aprobada por manager', color: '#16a34a', bgColor: '#16a34a18' };
    case 'APROBADA':
      return { label: 'Aceptada', color: '#16a34a', bgColor: '#16a34a18' };
    case 'RECHAZADA':
      return { label: 'Rechazada', color: '#dc2626', bgColor: '#dc262618' };
    default:
      return { label: 'Pendiente', color: '#f59e0b', bgColor: '#f59e0b18' };
  }
}

function getEstadoEnviada(estado: Cotizacion['estado'], cot?: Cotizacion): { label: string; color: string; bgColor: string } {
  const est = (estado || 'BORRADOR') as string;
  if (est === 'ENVIADA_AL_MANAGER') return { label: 'Al manager', color: '#6366f1', bgColor: '#6366f118' };
  if (est === 'ENVIADA') {
    if (cot?.creador_tipo === 'CLIENTE') return { label: 'Al vendedor', color: '#6366f1', bgColor: '#6366f118' };
    return { label: 'Pendiente', color: '#6366f1', bgColor: '#6366f118' };
  }
  if (est === 'ENVIADA_AL_CLIENTE') return { label: 'Al cliente', color: '#6366f1', bgColor: '#6366f118' };
  if (est === 'APROBADA_POR_MANAGER') return { label: 'Aprobada por manager', color: '#16a34a', bgColor: '#16a34a18' };
  if (cot?.solicitud_manager_pendiente) return { label: 'En revisión (manager)', color: '#6366f1', bgColor: '#6366f118' };
  switch (est) {
    case 'APROBADA':
      return { label: 'Aceptada', color: '#16a34a', bgColor: '#16a34a18' };
    case 'RECHAZADA':
      return { label: 'Rechazada', color: '#dc2626', bgColor: '#dc262618' };
    default:
      return { label: 'Pendiente', color: '#f59e0b', bgColor: '#f59e0b18' };
  }
}

interface CotizacionesViewProps {
  rol: RolCotizaciones;
  /** Cabecera opcional dentro del scroll vertical (ej. título de pantalla cliente) */
  listHeader?: ReactNode;
  /** Notifica conteos al padre (para mini-stats en el header). */
  onStatsChange?: (stats: {
    total: number;
    pendientes: number;
    aprobadas: number;
    rechazadas: number;
    borrador: number;
  }) => void;
}

const FILTRO_OPCIONES: { value: FiltroTipo; label: string }[] = [
  { value: 'TODAS', label: 'Todas' },
  { value: 'RECIBIDAS', label: 'Recibidas' },
  { value: 'BORRADOR', label: 'Borrador' },
  { value: 'ENVIADAS', label: 'Enviadas' },
];

export function CotizacionesView({ rol, listHeader, onStatsChange }: CotizacionesViewProps) {
  const router = useRouter();
  const { isVendedor } = useUser();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const { mostrarNotificacionAprobacion, cotizacionesFiltroDesdePedido, setCotizacionesFiltroDesdePedido, setPedidoIdParaFacturar } = useVentasContext();
  const { listarPedidos, listarMisPedidos } = usePedidos();
  const {
    cotizaciones,
    loading,
    error,
    listarCotizaciones,
    obtenerCotizacion,
    obtenerItemsCotizacion,
    actualizarEstado,
    actualizarCotizacion,
    eliminarCotizacion,
  } = useCotizaciones();

  const [pedidos, setPedidos] = useState<
    Array<{
      id: number;
      numero_pedido: string;
      estado: string;
      empresa_nombre?: string;
      cliente_ve_precios_individuales?: 0 | 1 | boolean;
    }>
  >([]);
  const [refreshing, setRefreshing] = useState(false);
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>('TODAS');
  const [buscarTexto, setBuscarTexto] = useState('');
  const [modalRechazar, setModalRechazar] = useState<{ cotId: number } | null>(null);
  const [modalPendiente, setModalPendiente] = useState<Cotizacion | null>(null);
  const [mensajeRechazo, setMensajeRechazo] = useState('');
  const [loadingDetalle, setLoadingDetalle] = useState(false);
  const [cotizacionAEliminar, setCotizacionAEliminar] = useState<Cotizacion | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [eliminarError, setEliminarError] = useState<string | null>(null);
  /** IDs de cotización base con el bloque de complementarias desplegado (por defecto colapsado). */
  const [gruposComplementariasExpandidos, setGruposComplementariasExpandidos] = useState<Set<number>>(
    () => new Set()
  );

  const toggleGrupoComplementarias = useCallback((baseId: number) => {
    setGruposComplementariasExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(baseId)) next.delete(baseId);
      else next.add(baseId);
      return next;
    });
  }, []);

  useEffect(() => {
    if (cotizacionesFiltroDesdePedido) {
      setFiltroTipo('TODAS');
      setBuscarTexto(cotizacionesFiltroDesdePedido.buscar);
      setCotizacionesFiltroDesdePedido(null);
    }
  }, [cotizacionesFiltroDesdePedido, setCotizacionesFiltroDesdePedido]);

  const isCliente = rol === 'cliente';
  const misPedidos = pedidos; // Para cliente: solo pedidos del usuario (listarMisPedidos). Lista de cotizaciones ya viene filtrada por backend por rol cliente.

  /** Mapa id de pedido → estado, para decidir si una cotización APROBADA aún puede facturarse. */
  const estadoPorPedidoId = useMemo(() => {
    const m = new Map<number, string>();
    for (const p of pedidos) m.set(p.id, p.estado);
    return m;
  }, [pedidos]);

  const cargarDatos = useCallback(async () => {
    try {
      const pedidosPromise = isCliente
        ? listarMisPedidos({ limit: 100 }).then((r) => r.pedidos ?? [])
        : listarPedidos({ limit: 100 }).then((r) => r.pedidos ?? []);
      const [pedidosRes] = await Promise.all([pedidosPromise, listarCotizaciones().then(() => ({}))]);
      setPedidos(
        (pedidosRes ?? []).map(
          (p: {
            id: number;
            numero_pedido: string;
            estado: string;
            empresa_nombre?: string;
            cliente_ve_precios_individuales?: 0 | 1 | boolean;
          }) => ({
            id: p.id,
            numero_pedido: p.numero_pedido,
            estado: p.estado,
            empresa_nombre: p.empresa_nombre,
            cliente_ve_precios_individuales: p.cliente_ve_precios_individuales,
          })
        )
      );
    } catch {
      // error ya en hooks
    }
  }, [isCliente, listarPedidos, listarMisPedidos, listarCotizaciones]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  useFocusEffect(
    useCallback(() => {
      cargarDatos();
    }, [cargarDatos])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await cargarDatos();
    setRefreshing(false);
  }, [cargarDatos]);

  // Recibidas = las que el otro rol me envió O (vendedor) las mías que ya recibieron respuesta (manager aprobó, cliente aceptó/rechazó)
  // Enviadas = las que yo envié y siguen en trámite (sin respuesta aún)
  const cotizacionesRecibidas = cotizaciones.filter((c) => {
    const pertenece = isCliente ? misPedidos.some((p) => p.id === c.pedido_id) : true;
    if (!pertenece) return false;
    if (isCliente) {
      return c.creador_tipo !== 'CLIENTE'; // cliente: recibidas = las que el vendedor/manager me enviaron
    }
    // Vendedor: recibidas = creadas por el cliente O creadas por mí pero ya con respuesta (APROBADA_POR_MANAGER, APROBADA, RECHAZADA)
    const esDelCliente = c.creador_tipo === 'CLIENTE';
    const esMiaConRespuesta =
      c.creador_tipo !== 'CLIENTE' &&
      (c.estado === 'APROBADA_POR_MANAGER' || c.estado === 'APROBADA' || c.estado === 'RECHAZADA');
    return esDelCliente || esMiaConRespuesta;
  });
  const cotizacionesEnBorrador = cotizaciones.filter((c) => {
    const esMia = isCliente ? c.creador_tipo === 'CLIENTE' : c.creador_tipo !== 'CLIENTE';
    const pertenece = isCliente ? misPedidos.some((p) => p.id === c.pedido_id) : true;
    return esMia && pertenece && c.estado === 'BORRADOR';
  });
  const cotizacionesEnviadas = cotizaciones.filter((c) => {
    const esMia = isCliente ? c.creador_tipo === 'CLIENTE' : c.creador_tipo !== 'CLIENTE';
    const pertenece = isCliente ? misPedidos.some((p) => p.id === c.pedido_id) : true;
    if (!esMia || !pertenece || c.estado === 'BORRADOR') return false;
    // Vendedor: enviadas = solo las que siguen en trámite (aún no recibieron respuesta del manager/cliente)
    if (!isCliente) {
      const yaRecibiRespuesta =
        c.estado === 'APROBADA_POR_MANAGER' || c.estado === 'APROBADA' || c.estado === 'RECHAZADA';
      if (yaRecibiRespuesta) return false;
    }
    return true;
  });

  const listaSinFiltro =
    filtroTipo === 'TODAS'
      ? [...cotizacionesRecibidas, ...cotizacionesEnBorrador, ...cotizacionesEnviadas].filter(
          (c, i, arr) => arr.findIndex((x) => x.id === c.id) === i
        )
      : filtroTipo === 'RECIBIDAS'
        ? cotizacionesRecibidas
        : filtroTipo === 'BORRADOR'
          ? cotizacionesEnBorrador
          : cotizacionesEnviadas;

  const listaActual = useMemo(() => {
    const q = buscarTexto.trim().toLowerCase();
    if (!q) return listaSinFiltro;
    return listaSinFiltro.filter(
      (c) =>
        (c.numero_cotizacion || '').toLowerCase().includes(q) ||
        (c.pedido_numero || '').toLowerCase().includes(q) ||
        ((c as any).cliente_nombre || '').toLowerCase().includes(q)
    );
  }, [listaSinFiltro, buscarTexto]);

  const getEstado = (cot: Cotizacion) => {
    if (filtroTipo === 'RECIBIDAS') return getEstadoRecibida(cot.estado);
    if (filtroTipo === 'BORRADOR') return { label: 'Borrador', color: '#6b7280', bgColor: '#6b728018' };
    return getEstadoEnviada(cot.estado, cot);
  };

  const listaOrdenada = [...listaActual].sort(compararPorRegistroReciente);

  /**
   * Agrupa cada cotización base con sus complementarias visibles para mostrarlas
   * juntas en la lista (anidadas con conector visual). Si una complementaria no
   * tiene su base visible (por filtros), se renderiza como "huérfana" indicando
   * de qué cotización es continuación.
   */
  const gruposCotizacion = useMemo(() => {
    type Grupo = { base: Cotizacion; hijas: Cotizacion[] };
    const visiblesIds = new Set(listaOrdenada.map((c) => c.id));
    const orderBase: number[] = [];
    const grupos = new Map<number, Grupo>();
    const huerfanas: Cotizacion[] = [];

    for (const c of listaOrdenada) {
      if (c.es_complementaria && c.cotizacion_base_id) {
        const baseId = Number(c.cotizacion_base_id);
        if (visiblesIds.has(baseId)) {
          // ya se agrega cuando recorramos a la base
          continue;
        }
        // base no visible: render como huérfana
        huerfanas.push(c);
        continue;
      }
      // es base (o sin marca de complementaria)
      if (!grupos.has(c.id)) {
        grupos.set(c.id, { base: c, hijas: [] });
        orderBase.push(c.id);
      }
    }

    // Asignar complementarias a sus bases visibles (de toda la lista de cotizaciones,
    // no solo las filtradas, para que el usuario vea el contexto completo).
    for (const c of cotizaciones) {
      if (!c.es_complementaria || !c.cotizacion_base_id) continue;
      const baseId = Number(c.cotizacion_base_id);
      const grupo = grupos.get(baseId);
      if (!grupo) continue;
      // Solo añadir si la complementaria está dentro de listaOrdenada
      // (respeta los filtros activos) o si filtroTipo='TODAS'.
      if (filtroTipo === 'TODAS' || visiblesIds.has(c.id)) {
        grupo.hijas.push(c);
      }
    }

    // Complementarias más recientes primero dentro de cada grupo
    for (const g of grupos.values()) {
      g.hijas.sort(compararPorRegistroReciente);
    }

    const baseGrupos = orderBase.map((id) => grupos.get(id)!).filter(Boolean);
    const huerfanasGrupos: Grupo[] = huerfanas.map((c) => ({ base: c, hijas: [] }));
    return [...baseGrupos, ...huerfanasGrupos];
  }, [cotizaciones, listaOrdenada, filtroTipo]);

  /** Resuelve el número de la cotización base para una complementaria huérfana. */
  const numeroBaseDe = (cot: Cotizacion): string | null => {
    if (!cot.es_complementaria || !cot.cotizacion_base_id) return null;
    const base = cotizaciones.find((c) => c.id === Number(cot.cotizacion_base_id));
    return base?.numero_cotizacion ?? `#${cot.cotizacion_base_id}`;
  };

  useEffect(() => {
    if (!onStatsChange) return;
    let pendientes = 0;
    let aprobadas = 0;
    let rechazadas = 0;
    let borrador = 0;
    for (const c of cotizaciones) {
      const e = String(c.estado);
      if (e === 'ENVIADA') pendientes += 1;
      else if (e === 'APROBADA' || e === 'APROBADA_POR_MANAGER') aprobadas += 1;
      else if (e === 'RECHAZADA') rechazadas += 1;
      else if (e === 'BORRADOR') borrador += 1;
    }
    onStatsChange({ total: cotizaciones.length, pendientes, aprobadas, rechazadas, borrador });
  }, [cotizaciones, onStatsChange]);

  // Pendiente = la recibí y necesita mi aprobación/rechazo
  const esPendienteParaMi = (cot: Cotizacion) =>
    cot.estado === 'ENVIADA' &&
    ((isCliente && cot.creador_tipo !== 'CLIENTE') || (!isCliente && cot.creador_tipo === 'CLIENTE'));

  const handleContinuarBorrador = (cot: Cotizacion) => {
    if (cot.es_complementaria && cot.cotizacion_base_id) {
      router.push({
        pathname: '/nueva-cotizacion',
        params: {
          pedidoId: String(cot.pedido_id),
          cotizacionBaseId: String(cot.cotizacion_base_id),
          cotizacionId: String(cot.id),
          ...(isCliente ? { desdeCliente: '1' } : {}),
        },
      });
    } else {
      const params: Record<string, string> = {
        pedidoId: String(cot.pedido_id),
        cotizacionId: String(cot.id),
      };
      if (isCliente) params.desdeCliente = '1';
      router.push({ pathname: '/nueva-cotizacion', params });
    }
  };

  const debeMostrarModal = (cot: Cotizacion) =>
    (isCliente && cot.creador_tipo !== 'CLIENTE') || (!isCliente && cot.creador_tipo === 'CLIENTE');

  const handleNuevaCotizacion = () => {
    const params: Record<string, string> = isCliente ? { desdeCliente: '1' } : {};
    // Siempre ir a la pantalla de selección de pedido en nueva-cotizacion
    router.push({ pathname: '/nueva-cotizacion', params });
  };

  const handleRechazar = async () => {
    if (!modalRechazar) return;
    try {
      await actualizarEstado(modalRechazar.cotId, 'RECHAZADA', {
        mensaje_rechazo: mensajeRechazo || undefined,
      });
      setModalRechazar(null);
      setModalPendiente(null);
      setMensajeRechazo('');
    } catch {
      // error en hook
    }
  };

  const confirmarEliminar = async () => {
    if (!cotizacionAEliminar) return;
    setEliminando(true);
    setEliminarError(null);
    try {
      await eliminarCotizacion(cotizacionAEliminar.id);
      setCotizacionAEliminar(null);
    } catch (e) {
      setEliminarError(e instanceof Error ? e.message : 'No se pudo eliminar la cotización');
    } finally {
      setEliminando(false);
    }
  };

  const handleAprobar = async (cot: Cotizacion) => {
    try {
      await actualizarEstado(cot.id, 'APROBADA');
      mostrarNotificacionAprobacion(cot.pedido_numero);
      setModalPendiente(null);
    } catch {
      // error en hook
    }
  };

  const handleSolicitarRevisionManager = async (cot: Cotizacion) => {
    try {
      await actualizarCotizacion(cot.id, { solicitud_manager_pendiente: true });
      setModalPendiente(null);
    } catch {
      // error en hook
    }
  };

  /** Formatos de exportación a Excel para cotizaciones. Añade aquí nuevos formatos cuando los necesites. */
  const FORMATOS_EXPORTAR_COTIZACION: { id: string; label: string }[] = [
    { id: 'default', label: 'Formato default' },
  ];

  const exportarCotizacionAExcel = useCallback(
    async (cot: Cotizacion, formatoId: string) => {
      if (Platform.OS !== 'web') {
        Alert.alert(
          'Disponible en web',
          'Por ahora la exportación a Excel está disponible solo en la versión web.'
        );
        return;
      }
      try {
        const [detalle, items] = await Promise.all([
          obtenerCotizacion(cot.id),
          obtenerItemsCotizacion(cot.id),
        ]);

        const safeNumero = (detalle.numero_cotizacion || `cotizacion-${detalle.id}`).replace(
          /[^a-zA-Z0-9_-]/g,
          '_'
        );

        // Enriquecemos el detalle con datos de la cotización que no siempre
        // vienen del endpoint principal (empresa/RUC) para que el Excel
        // pueda mostrarlos en el encabezado.
        const detalleParaExcel = {
          ...detalle,
          total: detalle.total ?? cot.total,
          empresa_nombre:
            (detalle as any).empresa_nombre ||
            (cot as any).empresa_nombre ||
            (detalle as any).cliente_nombre,
          empresa_ruc: (detalle as any).empresa_ruc || (cot as any).empresa_ruc,
        };
        // `formatoId` queda reservado por si en el futuro añadimos más
        // formatos; por ahora todos los ids devuelven el formato "propuesta
        // EMO" (columnas por perfil × tipo EMO).
        void formatoId;
        const wb = await buildCotizacionWorkbook(detalleParaExcel, items as any[]);

        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeNumero}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch (e) {
        console.error('[Cotizaciones] Error exportando Excel', e);
        Alert.alert(
          'No se pudo exportar',
          'Ocurrió un problema al generar el archivo Excel de la cotización.'
        );
      }
    },
    [obtenerCotizacion, obtenerItemsCotizacion]
  );

  const renderCotizacionesToolbar = () => (
    <View style={styles.toolbar}>
      <View style={styles.searchRow}>
        <View
          style={[
            styles.searchWrap,
            { borderColor: primaryColor + '35', backgroundColor: cardBackground },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={primaryColor} style={{ opacity: 0.8 }} />
          <TextInput
            style={[styles.searchInput, { color: textColor as string }]}
            placeholder="Buscar por número, pedido, cliente…"
            placeholderTextColor={(textMuted as string) + 'cc'}
            value={buscarTexto}
            onChangeText={setBuscarTexto}
          />
          {buscarTexto.length > 0 && (
            <TouchableOpacity onPress={() => setBuscarTexto('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={textMuted as string} />
            </TouchableOpacity>
          )}
        </View>
        <ListadoReloadIcon onPress={onRefresh} refreshing={refreshing} />
        {rol === 'vendedor' && (
          <TouchableOpacity
            style={[
              styles.btnPropuestas,
              { borderColor: primaryColor + '55', backgroundColor: primaryColor + '10' },
            ]}
            onPress={() => router.push('/borradores-cotizacion')}
            activeOpacity={0.85}
          >
            <Ionicons name="cloud-upload-outline" size={18} color={primaryColor} />
            <ThemedText style={[styles.btnPropuestasText, { color: primaryColor }]}>
              Propuestas
            </ThemedText>
          </TouchableOpacity>
        )}
        {!isCliente && !isVendedor && (
          <TouchableOpacity
            style={[styles.btnNueva, { backgroundColor: primaryColor }]}
            onPress={handleNuevaCotizacion}
            activeOpacity={0.85}
          >
            <Ionicons name="create-outline" size={18} color="#fff" />
            <ThemedText style={styles.btnNuevaText}>Manual</ThemedText>
          </TouchableOpacity>
        )}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.segmentedRow}
      >
        {FILTRO_OPCIONES.map((opt) => {
          const on = filtroTipo === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              style={[
                styles.segmentChip,
                {
                  backgroundColor: on ? primaryColor : 'transparent',
                  borderColor: on ? primaryColor : primaryColor + '40',
                },
              ]}
              onPress={() => setFiltroTipo(opt.value)}
              activeOpacity={0.85}
            >
              <Ionicons
                name={FILTRO_ICONS[opt.value]}
                size={14}
                color={on ? '#fff' : primaryColor}
              />
              <ThemedText
                style={[
                  styles.segmentChipText,
                  { color: on ? '#fff' : primaryColor },
                ]}
              >
                {opt.label}
              </ThemedText>
            </TouchableOpacity>
          );
          })}
        </ScrollView>
      </View>
  );

  const showContent = !error && !(loading && cotizaciones.length === 0 && pedidos.length === 0);

  return (
    <View style={styles.container}>
      {error && (
        <View style={[styles.errorBox, { borderColor: primaryColor + '40' }]}>
          <ThemedText style={styles.errorText}>{error}</ThemedText>
          <TouchableOpacity style={[styles.retryBtn, { backgroundColor: primaryColor }]} onPress={cargarDatos}>
            <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      )}
      {!error && loading && cotizaciones.length === 0 && pedidos.length === 0 && (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando cotizaciones...</ThemedText>
        </View>
      )}
      {showContent && (
        <>
          {!listHeader && renderCotizacionesToolbar()}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
            }
          >
            {listHeader}
            {listHeader && renderCotizacionesToolbar()}
        {!isCliente && filtroTipo === 'ENVIADAS' && (
          <View style={[styles.notaEnviadas, { backgroundColor: primaryColor + '0c', borderColor: primaryColor + '30' }]}>
            <Ionicons name="information-circle-outline" size={20} color={primaryColor} />
            <ThemedText style={[styles.notaEnviadasText, { color: primaryColor }]}>
              Cuando el manager acepte la cotización (después de los cambios), ahí recién será enviable para el cliente.
            </ThemedText>
          </View>
        )}
        {listaOrdenada.length === 0 ? (
          <View style={[styles.emptyState, styles.emptyStateMinimal, { borderColor: primaryColor + '20' }]}>
            <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '12' }]}>
              <Ionicons name="document-text-outline" size={44} color={primaryColor} />
            </View>
            <ThemedText style={styles.emptyTitle}>Sin Cotizaciones</ThemedText>
          </View>
        ) : (
          gruposCotizacion.map((grupo) => {
            const tieneHijas = grupo.hijas.length > 0;
            const renderCard = (cot: Cotizacion, opts: { esHija?: boolean; ultimaHija?: boolean } = {}) => {
            const esHija = !!opts.esHija;
            const estadoInfo = getEstado(cot);
            const esPendiente = esPendienteParaMi(cot);
            const esBorrador = cot.estado === 'BORRADOR';
            const puedeEliminarBorrador =
              esBorrador && (!isCliente || cot.creador_tipo === 'CLIENTE');
            const handleRevisar = () => {
              if (esBorrador) {
                handleContinuarBorrador(cot);
                return;
              }
              if (isCliente) {
                router.push({ pathname: '/ver-cotizacion-cliente', params: { cotizacionId: String(cot.id) } });
                return;
              }
              if (cot.estado === 'ENVIADA' && cot.creador_tipo === 'CLIENTE' && cot.pedido_id) {
                router.push({
                  pathname: '/nueva-cotizacion',
                  params: {
                    pedidoId: String(cot.pedido_id),
                    cotizacionId: String(cot.id),
                  },
                });
                return;
              }
              router.push({ pathname: '/ver-cotizacion', params: { cotizacionId: String(cot.id) } });
            };
            const cardLabel = getCardLabel(cot, rol);
            const badgeLabel = cardLabel.sub ? `${cardLabel.main} · ${cardLabel.sub}` : cardLabel.main;
            const handleBorrar = () => {
              setEliminarError(null);
              setCotizacionAEliminar(cot);
            };
            const baseNumeroHuerfana =
              !esHija && cot.es_complementaria && cot.cotizacion_base_id
                ? numeroBaseDe(cot)
                : null;
            const fechaCreacionTxt = formatFechaCreacion(cot.created_at, cot.fecha);

            const cardElement = (
              <View
                style={[
                  styles.card,
                  esHija && styles.cardHija,
                  {
                    backgroundColor: cardBackground,
                    borderColor: borderSoft,
                    borderLeftColor: cardLabel.color,
                  },
                ]}
              >
                <View style={styles.cardHeader}>
                  <View style={styles.cardHeaderLeft}>
                    <ThemedText style={[styles.cardNumero, { color: primaryColor }]} numberOfLines={1}>
                      {cot.numero_cotizacion}
                    </ThemedText>
                    <View style={styles.cardMetaRow}>
                      <Ionicons name="document-text-outline" size={12} color={textMuted as string} />
                      <ThemedText style={[styles.cardMetaTxt, { color: textMuted }]} numberOfLines={1}>
                        Pedido {cot.pedido_numero}
                      </ThemedText>
                      {cot.es_complementaria && (
                        <View style={[styles.badgeAdicional, { backgroundColor: '#ea580c20' }]}>
                          <Ionicons name="add" size={11} color="#ea580c" />
                          <ThemedText style={[styles.badgeAdicionalText, { color: '#ea580c' }]}>
                            Complementaria
                          </ThemedText>
                        </View>
                      )}
                    </View>
                    {fechaCreacionTxt ? (
                      <View style={styles.cardMetaRow}>
                        <Ionicons name="time-outline" size={12} color={textMuted as string} />
                        <ThemedText style={[styles.cardMetaTxt, { color: textMuted }]} numberOfLines={1}>
                          Creada {fechaCreacionTxt}
                        </ThemedText>
                      </View>
                    ) : null}
                    {baseNumeroHuerfana ? (
                      <View style={styles.cardMetaRow}>
                        <Ionicons name="git-branch-outline" size={12} color={textMuted as string} />
                        <ThemedText style={[styles.cardCliente, { color: textMuted }]} numberOfLines={1}>
                          Continuación de {baseNumeroHuerfana}
                        </ThemedText>
                      </View>
                    ) : null}
                    {!isCliente && (cot as any).cliente_nombre && (
                      <View style={styles.cardMetaRow}>
                        <Ionicons name="business-outline" size={12} color={textMuted as string} />
                        <ThemedText style={[styles.cardCliente, { color: textMuted }]} numberOfLines={1}>
                          {(cot as any).cliente_nombre}
                        </ThemedText>
                      </View>
                    )}
                  </View>
                  <View style={[styles.badge, { backgroundColor: cardLabel.bgColor }]}>
                    <View style={[styles.badgeDot, { backgroundColor: cardLabel.color }]} />
                    <ThemedText
                      style={[styles.badgeText, { color: cardLabel.color }]}
                      numberOfLines={1}
                    >
                      {badgeLabel}
                    </ThemedText>
                  </View>
                </View>
                <View style={[styles.cardFooter, { borderTopColor: borderSoft }]}>
                  <View style={styles.cardTotalCol}>
                    <ThemedText style={[styles.cardTotalLabel, { color: textMuted }]}>Total</ThemedText>
                    <ThemedText
                      style={[
                        styles.cardTotal,
                        {
                          color:
                            cot.es_complementaria && cot.total < 0 ? '#dc2626' : primaryColor,
                        },
                      ]}
                    >
                      S/ {cot.total.toFixed(2)}
                    </ThemedText>
                  </View>
                  <View style={styles.cardActions}>
                    <TouchableOpacity
                      style={[styles.cardBtnIcon, { backgroundColor: primaryColor + '18' }]}
                      onPress={handleRevisar}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={esBorrador ? 'create-outline' : 'eye-outline'}
                        size={22}
                        color={primaryColor}
                      />
                    </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.cardBtnIcon, { backgroundColor: primaryColor + '18' }]}
                    onPress={() => {
                      if (Platform.OS === 'web') {
                        // En web usamos directamente el formato default (Alert con múltiples opciones no funciona igual).
                        exportarCotizacionAExcel(cot, 'default');
                      } else {
                        Alert.alert(
                          'Exportar a Excel',
                          'Elige el formato a generar',
                          [
                            { text: 'Cancelar', style: 'cancel' },
                            ...FORMATOS_EXPORTAR_COTIZACION.map((fmt) => ({
                              text: fmt.label,
                              onPress: () => exportarCotizacionAExcel(cot, fmt.id),
                            })),
                          ]
                        );
                      }
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="download-outline" size={20} color={primaryColor} />
                  </TouchableOpacity>
                    {puedeEliminarBorrador ? (
                      <TouchableOpacity
                        style={[styles.cardBtnIcon, styles.cardBtnIconDanger]}
                        onPress={handleBorrar}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="trash-outline" size={22} color="#dc2626" />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
                {cot.estado === 'RECHAZADA' && cot.mensaje_rechazo && (
                  <View style={styles.rechazoBox}>
                    <ThemedText style={styles.rechazoText} numberOfLines={2}>
                      {cot.mensaje_rechazo}
                    </ThemedText>
                  </View>
                )}
                {!isCliente && !isVendedor && !esHija && (
                  <TouchableOpacity
                    style={[styles.cardPlantillaBtn, { borderColor: primaryColor + '45', backgroundColor: primaryColor + '0a' }]}
                    onPress={() =>
                      router.push({
                        pathname: '/nueva-cotizacion',
                        params: { plantillaCotizacionId: String(cot.id) },
                      })
                    }
                    activeOpacity={0.8}
                  >
                    <Ionicons name="copy-outline" size={18} color={primaryColor} />
                    <ThemedText style={[styles.cardPlantillaBtnText, { color: primaryColor }]}>
                      Reutilizar para otra empresa
                    </ThemedText>
                    <Ionicons name="chevron-forward" size={16} color={primaryColor} style={{ opacity: 0.65 }} />
                  </TouchableOpacity>
                )}
                {!isCliente &&
                  !cot.es_complementaria &&
                  cot.estado === 'APROBADA' &&
                  cot.pedido_id != null &&
                  estadoPorPedidoId.get(Number(cot.pedido_id)) === 'COTIZACION_APROBADA' && (
                    <TouchableOpacity
                      style={[styles.cardFacturarBtn, { backgroundColor: primaryColor }]}
                      onPress={() => {
                        setPedidoIdParaFacturar(Number(cot.pedido_id));
                        router.push({
                          pathname: '/nueva-factura',
                          params: { pedidoId: String(cot.pedido_id) },
                        });
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="receipt-outline" size={18} color="#fff" />
                      <ThemedText style={styles.cardFacturarBtnText}>Generar factura</ThemedText>
                      <Ionicons name="arrow-forward" size={16} color="#ffffffcc" />
                    </TouchableOpacity>
                  )}
              </View>
            );

            if (!esHija) return cardElement;
            return cardElement;
            };

            const subtotalHijas = grupo.hijas.reduce((s, h) => s + (Number(h.total) || 0), 0);
            const hijasColapsadas = !gruposComplementariasExpandidos.has(grupo.base.id);

            return (
              <View key={`grupo-${grupo.base.id}`} style={styles.grupoWrap}>
                {renderCard(grupo.base, { esHija: false })}
                {tieneHijas && hijasColapsadas ? (
                  <View style={[styles.grupoResumenInline, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
                    <Ionicons name="layers-outline" size={14} color={primaryColor} />
                    <ThemedText style={[styles.grupoResumenInlineText, { color: textMuted }]}>
                      +{grupo.hijas.length} complementaria{grupo.hijas.length === 1 ? '' : 's'} ·{' '}
                      <ThemedText style={{ color: subtotalHijas < 0 ? '#dc2626' : primaryColor, fontWeight: '800' }}>
                        S/ {subtotalHijas.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </ThemedText>
                    </ThemedText>
                  </View>
                ) : null}
                {tieneHijas ? (
                  <>
                    <Pressable
                      style={[
                        styles.grupoToggle,
                        {
                          borderColor: borderSoft,
                          backgroundColor: surfaceSubtle,
                        },
                        gruposComplementariasExpandidos.has(grupo.base.id) && {
                          borderColor: primaryColor + '35',
                          backgroundColor: primaryColor + '08',
                        },
                      ]}
                      onPress={() => toggleGrupoComplementarias(grupo.base.id)}
                    >
                      <View style={[styles.grupoToggleIcon, { backgroundColor: primaryColor + '18' }]}>
                        <Ionicons
                          name={
                            gruposComplementariasExpandidos.has(grupo.base.id)
                              ? 'chevron-up'
                              : 'chevron-down'
                          }
                          size={16}
                          color={primaryColor}
                        />
                      </View>
                      <ThemedText style={[styles.grupoToggleText, { color: textColor }]} numberOfLines={1}>
                        {grupo.hijas.length === 1
                          ? '1 complementaria'
                          : `${grupo.hijas.length} complementarias`}
                      </ThemedText>
                      <ThemedText style={[styles.grupoToggleTotal, { color: primaryColor }]}>
                        S/{' '}
                        {grupo.hijas
                          .reduce((s, h) => s + (Number(h.total) || 0), 0)
                          .toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </ThemedText>
                    </Pressable>
                    {gruposComplementariasExpandidos.has(grupo.base.id) ? (
                      <View style={[styles.grupoHijasPanel, { borderColor: borderSoft }]}>
                        {grupo.hijas.map((hija) => (
                          <View key={hija.id}>{renderCard(hija, { esHija: true })}</View>
                        ))}
                      </View>
                    ) : null}
                  </>
                ) : null}
              </View>
            );
          })
        )}
          </ScrollView>
        </>
      )}

      <Modal visible={!!modalPendiente} animationType="fade" transparent statusBarTranslucent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalPendiente(null)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            {modalPendiente && (
              <>
                <View style={styles.modalHeader}>
                  <ThemedText style={styles.modalTitle}>{modalPendiente.numero_cotizacion}</ThemedText>
                  <TouchableOpacity onPress={() => setModalPendiente(null)} hitSlop={12}>
                    <Ionicons name="close" size={24} color="#666" />
                  </TouchableOpacity>
                </View>
                {!isCliente && (
                  <ThemedText style={styles.modalCliente}>{modalPendiente.cliente_nombre}</ThemedText>
                )}
                <TouchableOpacity
                  onPress={() => {
                    setModalPendiente(null);
                    router.push({ pathname: '/detalle-pedido', params: { id: String(modalPendiente.pedido_id) } });
                  }}
                  style={[styles.modalPedidoLink, { borderColor: primaryColor + '30' }]}
                >
                  <Ionicons name="document-text-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.modalPedido, { color: primaryColor }]}>Pedido {modalPendiente.pedido_numero}</ThemedText>
                  <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                </TouchableOpacity>
                <View style={[styles.modalItems, { borderColor: primaryColor + '20' }]}>
                  {loadingDetalle ? (
                    <View style={styles.modalItemsLoading}>
                      <ActivityIndicator size="small" color={primaryColor} />
                      <ThemedText style={styles.modalItemsLoadingText}>Cargando ítems...</ThemedText>
                    </View>
                  ) : (() => {
                    /**
                     * Regla nueva: cliente sin permiso de ver detalle NO ve el
                     * precio individual de cada línea. Solo ve nombre × cantidad
                     * y el total del modal al fondo.
                     */
                    const pedidoActual = pedidos.find((p) => p.id === modalPendiente.pedido_id);
                    const clientePuedeVerDetalle = !isCliente
                      ? true
                      : Number(pedidoActual?.cliente_ve_precios_individuales) === 1;
                    return (
                      <>
                        {modalPendiente.items.map((i, idx) => (
                          <View
                            key={i.examen_id}
                            style={[
                              styles.modalItem,
                              idx < modalPendiente.items.length - 1 && styles.modalItemBorder,
                            ]}
                          >
                            <ThemedText style={styles.modalItemNombre}>{i.nombre}</ThemedText>
                            <ThemedText style={styles.modalItemMeta}>x{i.cantidad}</ThemedText>
                            {clientePuedeVerDetalle ? (
                              <ThemedText style={[styles.modalItemPrecio, { color: primaryColor }]}>
                                S/ {(i.precio_final * i.cantidad).toFixed(2)}
                              </ThemedText>
                            ) : null}
                          </View>
                        ))}
                      </>
                    );
                  })()}
                </View>
                <View style={[styles.modalTotal, { borderTopColor: primaryColor + '25' }]}>
                  <ThemedText style={styles.modalTotalLabel}>Total</ThemedText>
                  <ThemedText style={[styles.modalTotalVal, { color: primaryColor }]}>S/ {modalPendiente.total.toFixed(2)}</ThemedText>
                </View>
                {modalPendiente.estado === 'ENVIADA' && debeMostrarModal(modalPendiente) && (
                  <View style={styles.modalActions}>
                    <TouchableOpacity
                      style={[styles.modalBtn, styles.modalBtnIconOnly, styles.modalBtnRechazar]}
                      onPress={() => {
                        setModalPendiente(null);
                        setModalRechazar({ cotId: modalPendiente.id });
                      }}
                    >
                      <Ionicons name="close-circle-outline" size={24} color="#dc2626" />
                    </TouchableOpacity>
                    {!isCliente && (
                      <TouchableOpacity
                        style={[
                          styles.modalBtn,
                          styles.modalBtnIconOnly,
                          styles.modalBtnManager,
                          { borderColor: primaryColor, backgroundColor: modalPendiente.solicitud_manager_pendiente ? primaryColor + '20' : primaryColor + '12' },
                        ]}
                        onPress={() => {
                          if (!modalPendiente.solicitud_manager_pendiente) {
                            handleSolicitarRevisionManager(modalPendiente);
                          }
                        }}
                        disabled={!!modalPendiente.solicitud_manager_pendiente}
                      >
                        <Ionicons
                          name={modalPendiente.solicitud_manager_pendiente ? 'checkmark-done' : 'person-outline'}
                          size={24}
                          color={primaryColor}
                        />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.modalBtn, styles.modalBtnIconOnly, { backgroundColor: primaryColor }]}
                      onPress={() => handleAprobar(modalPendiente)}
                    >
                      <Ionicons name="checkmark-circle-outline" size={24} color="#fff" />
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={!!modalRechazar} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <ThemedText style={styles.modalTitle}>Rechazar cotización</ThemedText>
            <ThemedText style={styles.modalSubtitle}>Mensaje opcional (motivo del rechazo):</ThemedText>
            <TextInput
              style={[styles.textArea, { borderColor: primaryColor + '40' }]}
              multiline
              numberOfLines={4}
              value={mensajeRechazo}
              onChangeText={setMensajeRechazo}
              placeholder="Ej: Los precios superan nuestro presupuesto..."
              placeholderTextColor="#999"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => { setModalRechazar(null); setMensajeRechazo(''); }}>
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalBtn, { backgroundColor: '#dc2626' }]} onPress={handleRechazar}>
                <ThemedText style={styles.modalBtnAprobarText}>Rechazar</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!cotizacionAEliminar} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => { if (!eliminando) { setCotizacionAEliminar(null); setEliminarError(null); } }}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>¿Eliminar borrador?</ThemedText>
            <ThemedText style={styles.modalSubtitle}>
              ¿Está seguro de que desea eliminar la cotización {cotizacionAEliminar?.numero_cotizacion}? Esta acción no se puede deshacer.
              {cotizacionAEliminar && !cotizacionAEliminar.es_complementaria && (
                <>
                  {'\n\n'}
                  Al ser la cotización principal, al borrarla también se borrarán todas las cotizaciones subsidiarias.
                </>
              )}
            </ThemedText>
            {eliminarError && (
              <ThemedText style={[styles.modalSubtitle, { color: '#dc2626', marginTop: 8 }]}>{eliminarError}</ThemedText>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => { setCotizacionAEliminar(null); setEliminarError(null); }}
                disabled={eliminando}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: '#dc2626' }]}
                onPress={confirmarEliminar}
                disabled={eliminando}
              >
                <ThemedText style={styles.modalBtnAprobarText}>
                  {eliminando ? 'Eliminando...' : 'Eliminar'}
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  errorBox: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  errorText: { fontSize: 14, marginBottom: 12 },
  retryBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, alignSelf: 'flex-start' },
  retryBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  loadingWrap: { paddingVertical: 48, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 12, fontSize: 14, opacity: 0.8 },
  toolbar: { marginBottom: 16, gap: 10 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  searchWrap: {
    flex: 1,
    minWidth: 160,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  segmentedRow: {
    gap: 8,
    paddingVertical: 2,
    paddingHorizontal: 2,
  },
  segmentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  segmentChipText: { fontSize: 13, fontWeight: '700' },
  grupoResumenInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: -6,
    marginBottom: 4,
    marginHorizontal: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  grupoResumenInlineText: { fontSize: 12.5, fontWeight: '600', flex: 1 },
  btnNueva: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  btnNuevaText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  btnPropuestas: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  btnPropuestasText: { fontWeight: '700', fontSize: 13 },
  scroll: { flex: 1 },
  scrollContent: { paddingTop: 8, paddingBottom: 32 },
  notaEnviadas: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  notaEnviadasText: { flex: 1, fontSize: 13, lineHeight: 20 },
  emptyState: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24, borderRadius: 20, borderWidth: 1, marginTop: 8 },
  emptyStateMinimal: { borderWidth: 0, paddingVertical: 32 },
  emptyIcon: { width: 80, height: 80, borderRadius: 40, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  emptyDesc: { fontSize: 14, opacity: 0.75, textAlign: 'center', lineHeight: 20, marginBottom: 20 },
  btnEmpty: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
  btnEmptyText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  card: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderLeftWidth: 5,
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: { elevation: 2 },
      default: {},
    }),
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  cardHeaderLeft: { flex: 1, minWidth: 0, gap: 4 },
  cardNumero: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  cardMetaTxt: { fontSize: 12.5, fontWeight: '600' },
  badgeAdicional: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  badgeAdicionalText: { fontSize: 10.5, fontWeight: '700' },

  /* Agrupado base + complementarias (desplegable) */
  grupoWrap: { marginBottom: 12 },
  grupoToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: -4,
    marginBottom: 0,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  grupoToggleIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grupoToggleText: { flex: 1, fontSize: 13, fontWeight: '700' },
  grupoToggleTotal: { fontSize: 13, fontWeight: '800' },
  grupoHijasPanel: {
    marginTop: 6,
    paddingLeft: 10,
    borderLeftWidth: 3,
    gap: 0,
  },
  cardHija: {
    borderLeftWidth: 4,
    marginBottom: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  cardCliente: { fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.2 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cardTotalCol: { flexDirection: 'column', gap: 1 },
  cardTotalLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  cardTotal: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  cardActions: { flexDirection: 'row', gap: 8, flexShrink: 0 },
  cardBtnIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBtnIconDanger: { backgroundColor: '#dc262618' },
  rechazoBox: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f5f5f5' },
  rechazoText: { fontSize: 13, opacity: 0.8, fontStyle: 'italic' },
  cardPlantillaBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardPlantillaBtnText: { flex: 1, fontSize: 13, fontWeight: '600' },
  cardFacturarBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  cardFacturarBtnText: { color: '#fff', fontSize: 14, fontWeight: '700', letterSpacing: 0.2 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalBox: { backgroundColor: '#fff', borderRadius: 24, padding: 24, width: '100%', maxWidth: 380 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  modalCliente: { fontSize: 14, opacity: 0.8, marginBottom: 16 },
  modalPedidoLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 20,
  },
  modalPedido: { fontSize: 15, fontWeight: '600', flex: 1 },
  modalItems: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 20 },
  modalItemsLoading: { paddingVertical: 24, alignItems: 'center', gap: 8 },
  modalItemsLoadingText: { fontSize: 13, opacity: 0.8 },
  modalItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  modalItemBorder: { borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  modalItemNombre: { flex: 1, fontSize: 14 },
  modalItemMeta: { fontSize: 14, opacity: 0.7, marginRight: 12 },
  modalItemPrecio: { fontSize: 14, fontWeight: '600' },
  modalTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 16, borderTopWidth: 1, marginBottom: 24 },
  modalTotalLabel: { fontSize: 16, fontWeight: '700' },
  modalTotalVal: { fontSize: 20, fontWeight: '700' },
  modalActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  modalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    minWidth: 0,
    flex: 1,
  },
  modalBtnIconOnly: {
    paddingHorizontal: 16,
  },
  modalBtnRechazar: { borderWidth: 1, borderColor: '#dc2626' },
  modalBtnManager: { borderWidth: 1 },
  modalBtnAprobarText: { color: '#fff', fontWeight: '600' },
  modalBtnCancel: { paddingVertical: 14, paddingHorizontal: 24 },
  modalSubtitle: { fontSize: 14, opacity: 0.8, marginBottom: 12 },
  textArea: { borderWidth: 1, borderRadius: 12, padding: 14, minHeight: 90, textAlignVertical: 'top', marginBottom: 24, fontSize: 15 },
});
