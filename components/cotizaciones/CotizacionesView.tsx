import { useState, useEffect, useCallback, useMemo } from 'react';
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
import { useRouter } from 'expo-router';
import { usePedidos } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import ExcelJS from 'exceljs';
import type { Cotizacion } from '@/constants/ventasData';

type RolCotizaciones = 'cliente' | 'vendedor';
type FiltroTipo = 'TODAS' | 'RECIBIDAS' | 'ENVIADAS' | 'BORRADOR';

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
    const sub = estado === 'APROBADA' ? 'Aceptada por cliente' : 'Rechazada por cliente';
    const color = estado === 'APROBADA' ? '#16a34a' : '#dc2626';
    return { main: 'Recibida', sub, color, bgColor: color + '18' };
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

/** Genera el Excel "Formato default" para una cotización, con estilos bonitos usando exceljs. */
async function buildExcelCotizacionDefault(
  detalle: {
    id: number;
    numero_cotizacion?: string;
    pedido_numero?: string;
    pedido_id?: number;
    total?: number;
    estado?: string;
    fecha?: string;
  },
  items: Array<{ nombre: string; cantidad: number; precio_final: number }>,
  cot: Cotizacion
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();

  // Colores base
  const primary = 'FF0EA5E9'; // sky-500
  const primaryDark = 'FF0F172A'; // slate-900
  const borderSoft = 'FFE2E8F0'; // slate-200

  // Helpers de estilos
  const applyHeaderCellStyle = (cell: ExcelJS.Cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primary } };
    cell.border = {
      top: { style: 'thin', color: { argb: primaryDark } },
      left: { style: 'thin', color: { argb: primaryDark } },
      bottom: { style: 'thin', color: { argb: primaryDark } },
      right: { style: 'thin', color: { argb: primaryDark } },
    };
  };

  const applyDataCellStyle = (cell: ExcelJS.Cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: borderSoft } },
      left: { style: 'thin', color: { argb: borderSoft } },
      bottom: { style: 'thin', color: { argb: borderSoft } },
      right: { style: 'thin', color: { argb: borderSoft } },
    };
  };

  const resumenRows = [
    ['Cotización', detalle.numero_cotizacion || `#${detalle.id}`],
    ['Pedido', detalle.pedido_numero || detalle.pedido_id || '—'],
    ['Cliente', (detalle as any).cliente_nombre || '—'],
    ['Estado', detalle.estado],
    ['Fecha', detalle.fecha || '—'],
    ['Total', `S/ ${Number(detalle.total || cot.total).toFixed(2)}`],
  ];

  const resumenSheet = wb.addWorksheet('Resumen');
  resumenSheet.columns = [
    { header: '', key: 'label', width: 18 },
    { header: '', key: 'value', width: 40 },
  ];

  resumenSheet.mergeCells('A1:B1');
  const titleCell = resumenSheet.getCell('A1');
  titleCell.value = 'TuSalud - Cotización';
  titleCell.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primary } };

  resumenSheet.mergeCells('A2:B2');
  const subtitleCell = resumenSheet.getCell('A2');
  subtitleCell.value = 'Detalle de la cotización para el pedido seleccionado';
  subtitleCell.font = { size: 11, color: { argb: primaryDark } };
  subtitleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  resumenSheet.getRow(3).height = 6;

  let currentRow = 4;
  for (const [label, value] of resumenRows) {
    const row = resumenSheet.getRow(currentRow);
    row.getCell(1).value = label;
    row.getCell(2).value = value;
    row.getCell(1).font = { bold: true, color: { argb: primaryDark } };
    row.getCell(2).font = { color: { argb: primaryDark } };
    applyDataCellStyle(row.getCell(1));
    applyDataCellStyle(row.getCell(2));
    currentRow += 1;
  }

  const itemsSheet = wb.addWorksheet('Ítems');
  itemsSheet.columns = [
    { header: 'Examen', key: 'nombre', width: 40 },
    { header: 'Cantidad', key: 'cantidad', width: 12 },
    { header: 'Precio unitario', key: 'precio', width: 18 },
    { header: 'Subtotal', key: 'subtotal', width: 18 },
  ];

  itemsSheet.mergeCells('A1:D1');
  const itemsTitle = itemsSheet.getCell('A1');
  itemsTitle.value = 'Ítems de la cotización';
  itemsTitle.font = { bold: true, size: 14, color: { argb: primaryDark } };
  itemsTitle.alignment = { horizontal: 'left', vertical: 'middle' };

  itemsSheet.getRow(2).height = 4;

  const headerRow = itemsSheet.getRow(3);
  headerRow.values = ['Examen', 'Cantidad', 'Precio unitario', 'Subtotal'];
  headerRow.height = 20;
  headerRow.eachCell((cell) => applyHeaderCellStyle(cell));

  let rowIndex = 4;
  for (const it of items) {
    const subtotal = (it.precio_final || 0) * (it.cantidad || 0);
    const row = itemsSheet.getRow(rowIndex);
    row.getCell(1).value = it.nombre;
    row.getCell(2).value = it.cantidad;
    row.getCell(3).value = Number(it.precio_final || 0);
    row.getCell(3).numFmt = '"S/ "0.00';
    row.getCell(4).value = subtotal;
    row.getCell(4).numFmt = '"S/ "0.00';
    row.eachCell((cell) => applyDataCellStyle(cell));
    rowIndex += 1;
  }

  return wb;
}

interface CotizacionesViewProps {
  rol: RolCotizaciones;
}

const FILTRO_OPCIONES: { value: FiltroTipo; label: string }[] = [
  { value: 'TODAS', label: 'Todas' },
  { value: 'RECIBIDAS', label: 'Recibidas' },
  { value: 'BORRADOR', label: 'Borrador' },
  { value: 'ENVIADAS', label: 'Enviadas' },
];

export function CotizacionesView({ rol }: CotizacionesViewProps) {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { mostrarNotificacionAprobacion, cotizacionesFiltroDesdePedido, setCotizacionesFiltroDesdePedido } = useVentasContext();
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

  const [pedidos, setPedidos] = useState<Array<{ id: number; numero_pedido: string; estado: string; empresa_nombre?: string }>>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>('TODAS');
  const [buscarTexto, setBuscarTexto] = useState('');
  const [dropdownFiltroOpen, setDropdownFiltroOpen] = useState(false);
  const [modalRechazar, setModalRechazar] = useState<{ cotId: number } | null>(null);
  const [modalPendiente, setModalPendiente] = useState<Cotizacion | null>(null);
  const [mensajeRechazo, setMensajeRechazo] = useState('');
  const [loadingDetalle, setLoadingDetalle] = useState(false);
  const [cotizacionAEliminar, setCotizacionAEliminar] = useState<Cotizacion | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [eliminarError, setEliminarError] = useState<string | null>(null);

  useEffect(() => {
    if (cotizacionesFiltroDesdePedido) {
      setFiltroTipo('TODAS');
      setBuscarTexto(cotizacionesFiltroDesdePedido.buscar);
      setCotizacionesFiltroDesdePedido(null);
    }
  }, [cotizacionesFiltroDesdePedido, setCotizacionesFiltroDesdePedido]);

  const isCliente = rol === 'cliente';
  const misPedidos = pedidos; // Para cliente: solo pedidos del usuario (listarMisPedidos). Lista de cotizaciones ya viene filtrada por backend por rol cliente.

  const cargarDatos = useCallback(async () => {
    try {
      const pedidosPromise = isCliente
        ? listarMisPedidos({ limit: 100 }).then((r) => r.pedidos ?? [])
        : listarPedidos({ limit: 100 }).then((r) => r.pedidos ?? []);
      const [pedidosRes] = await Promise.all([pedidosPromise, listarCotizaciones().then(() => ({}))]);
      setPedidos(
        (pedidosRes ?? []).map((p: { id: number; numero_pedido: string; estado: string; empresa_nombre?: string }) => ({
          id: p.id,
          numero_pedido: p.numero_pedido,
          estado: p.estado,
          empresa_nombre: p.empresa_nombre,
        }))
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

  const pedidosDisponiblesParaCotizar = misPedidos.filter((p) => {
    const estadosOk = isCliente
      ? ['PENDIENTE', 'LISTO_PARA_COTIZACION', 'COTIZACION_RECHAZADA']
      : ['PENDIENTE', 'LISTO_PARA_COTIZACION', 'FALTA_APROBAR_COTIZACION', 'COTIZACION_RECHAZADA'];
    if (!estadosOk.includes(p.estado)) return false;
    if (isCliente) {
      return !cotizaciones.some((c) => c.pedido_id === p.id && c.creador_tipo === 'CLIENTE' && c.estado !== 'RECHAZADA');
    }
    return !cotizaciones.some(
      (c) => c.pedido_id === p.id && c.estado !== 'RECHAZADA' && (c.creador_tipo !== 'CLIENTE' || !c.creador_tipo)
    );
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

  const listaOrdenada = [...listaActual].sort((a, b) => {
    const aPend = a.estado === 'ENVIADA' ? 1 : 0;
    const bPend = b.estado === 'ENVIADA' ? 1 : 0;
    return bPend - aPend;
  });

  // Pendiente = la recibí y necesita mi aprobación/rechazo
  const esPendienteParaMi = (cot: Cotizacion) =>
    cot.estado === 'ENVIADA' &&
    ((isCliente && cot.creador_tipo !== 'CLIENTE') || (!isCliente && cot.creador_tipo === 'CLIENTE'));

  const handleContinuarBorrador = (cot: Cotizacion) => {
    if (cot.es_complementaria && cot.cotizacion_base_id) {
      router.push({
        pathname: '/agregar-examenes-adicionales',
        params: {
          pedidoId: String(cot.pedido_id),
          cotizacionBaseId: String(cot.cotizacion_base_id),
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

        let wb: ExcelJS.Workbook;
        switch (formatoId) {
          case 'default':
            wb = await buildExcelCotizacionDefault(detalle, items as any[], cot);
            break;
          default:
            wb = await buildExcelCotizacionDefault(detalle, items as any[], cot);
        }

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
          <View style={styles.toolbar}>
            {!isCliente && pedidosDisponiblesParaCotizar.length > 0 && (
              <TouchableOpacity style={[styles.btnNueva, { backgroundColor: primaryColor }]} onPress={handleNuevaCotizacion} activeOpacity={0.85}>
                <Ionicons name="add" size={20} color="#fff" />
                <ThemedText style={styles.btnNuevaText}>Nueva</ThemedText>
              </TouchableOpacity>
            )}
            <View style={styles.filtroRow}>
              <TextInput
                style={[styles.searchInput, { borderColor: primaryColor + '50' }]}
                placeholder="Buscar por número, pedido, cliente..."
                placeholderTextColor="#999"
                value={buscarTexto}
                onChangeText={setBuscarTexto}
              />
              <View style={styles.filtroDropdownWrap}>
                <TouchableOpacity
                  style={[styles.filtroDropdown, { borderColor: primaryColor }]}
                  onPress={() => setDropdownFiltroOpen((v) => !v)}
                  activeOpacity={0.8}
                >
                  <ThemedText style={[styles.filtroDropdownText, { color: primaryColor }]}>
                    {FILTRO_OPCIONES.find((o) => o.value === filtroTipo)?.label ?? 'Todas'}
                  </ThemedText>
                  <Ionicons name={dropdownFiltroOpen ? 'chevron-up' : 'chevron-down'} size={18} color={primaryColor} />
                </TouchableOpacity>
                {dropdownFiltroOpen && (
                  <View style={[styles.filtroDropdownMenu, { borderColor: primaryColor + '40' }]}>
                    {FILTRO_OPCIONES.map((opt) => (
                      <TouchableOpacity
                        key={opt.value}
                        style={[styles.filtroDropdownItem, filtroTipo === opt.value && { backgroundColor: primaryColor + '15' }]}
                        onPress={() => {
                          setFiltroTipo(opt.value);
                          setDropdownFiltroOpen(false);
                        }}
                      >
                        <ThemedText style={[styles.filtroDropdownItemText, filtroTipo === opt.value && { color: primaryColor, fontWeight: '700' }]}>
                          {opt.label}
                        </ThemedText>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </View>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
            }
          >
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
          listaOrdenada.map((cot) => {
            const estadoInfo = getEstado(cot);
            const esPendiente = esPendienteParaMi(cot);
            const esBorrador = cot.estado === 'BORRADOR';
            const handleRevisar = () => {
              if (esBorrador) {
                handleContinuarBorrador(cot);
                return;
              }
              if (isCliente) {
                router.push({ pathname: '/ver-cotizacion-cliente', params: { cotizacionId: String(cot.id) } });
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

            return (
              <View key={cot.id} style={[styles.card, { borderLeftColor: cardLabel.color }]}>
                <View style={styles.cardMain}>
                  <View style={styles.cardLeft}>
                    <View style={styles.cardNumeroRow}>
                      <ThemedText style={[styles.cardNumero, { color: primaryColor }]} numberOfLines={1}>{cot.numero_cotizacion}</ThemedText>
                      {cot.es_complementaria && (
                        <View style={[styles.badgeAdicional, { backgroundColor: primaryColor + '20' }]}>
                          <ThemedText style={[styles.badgeAdicionalText, { color: primaryColor }]}>Adicionales</ThemedText>
                        </View>
                      )}
                    </View>
                    <ThemedText style={styles.cardPedido}>Pedido {cot.pedido_numero}</ThemedText>
                    {!isCliente && (cot as any).cliente_nombre && (
                      <ThemedText style={styles.cardCliente} numberOfLines={1}>{(cot as any).cliente_nombre}</ThemedText>
                    )}
                  </View>
                  <View style={[styles.badge, { backgroundColor: cardLabel.bgColor }, styles.badgeBelow]}>
                    <ThemedText style={[styles.badgeText, { color: cardLabel.color }]} numberOfLines={1}>{badgeLabel}</ThemedText>
                  </View>
                </View>
                <View style={styles.cardFooter}>
                  <ThemedText style={[styles.cardTotal, { color: primaryColor }]}>S/ {cot.total.toFixed(2)}</ThemedText>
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
                    {!isCliente && (
                      <TouchableOpacity
                        style={[styles.cardBtnIcon, styles.cardBtnIconDanger]}
                        onPress={handleBorrar}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="trash-outline" size={22} color="#dc2626" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
                {cot.estado === 'RECHAZADA' && cot.mensaje_rechazo && (
                  <View style={styles.rechazoBox}>
                    <ThemedText style={styles.rechazoText} numberOfLines={2}>
                      {cot.mensaje_rechazo}
                    </ThemedText>
                  </View>
                )}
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
                  ) : (
                    <>
                      {modalPendiente.items.map((i, idx) => (
                        <View key={i.examen_id} style={[styles.modalItem, idx < modalPendiente.items.length - 1 && styles.modalItemBorder]}>
                          <ThemedText style={styles.modalItemNombre}>{i.nombre}</ThemedText>
                          <ThemedText style={styles.modalItemMeta}>x{i.cantidad}</ThemedText>
                          <ThemedText style={[styles.modalItemPrecio, { color: primaryColor }]}>
                            S/ {(i.precio_final * i.cantidad).toFixed(2)}
                          </ThemedText>
                        </View>
                      ))}
                    </>
                  )}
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
            <ThemedText style={styles.modalTitle}>Eliminar cotización</ThemedText>
            <ThemedText style={styles.modalSubtitle}>
              ¿Eliminar la cotización {cotizacionAEliminar?.numero_cotizacion}? Esta acción no se puede deshacer.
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
  toolbar: { marginBottom: 20, gap: 14, zIndex: 1000 },
  filtroRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    minWidth: 120,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    fontSize: 14,
    color: '#111',
  },
  filtroDropdownWrap: {
    position: 'relative',
    zIndex: 9999,
  },
  filtroDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  filtroDropdownText: { fontSize: 14, fontWeight: '600' },
  filtroDropdownMenu: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: 4,
    minWidth: 140,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 16,
    zIndex: 10000,
  },
  filtroDropdownItem: {
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  filtroDropdownItemText: { fontSize: 14, fontWeight: '500' },
  btnNueva: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
  },
  btnNuevaText: { color: '#fff', fontWeight: '600', fontSize: 14 },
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
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#f0f0f0',
  },
  cardMain: { flexDirection: 'column', marginBottom: 10 },
  cardLeft: { marginBottom: 8 },
  cardNumeroRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  cardNumero: { fontSize: 16, fontWeight: '700', flexShrink: 0 },
  badgeAdicional: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  badgeAdicionalText: { fontSize: 11, fontWeight: '600' },
  cardPedido: { fontSize: 13, opacity: 0.7 },
  cardCliente: { fontSize: 12, opacity: 0.6, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  badgeBelow: { alignSelf: 'flex-start', marginTop: 0 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTotal: { fontSize: 17, fontWeight: '700', flexShrink: 1, marginRight: 8 },
  cardActions: { flexDirection: 'row', gap: 10, flexShrink: 0 },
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
