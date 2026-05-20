import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  LayoutChangeEvent,
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Pressable,
  Platform,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import ExcelJS from 'exceljs';
import { useVentasContext } from '@/contexts/VentasContext';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido } from '@/hooks/usePedidos';
import { getLabelEstadoPedido } from '@/utils/estadoPedido';
import {
  processLoadedExcelWorkbook,
  logParsedSubTableToConsole,
  shouldIgnoreExcelSheetByName,
  type ExcelSheetLog,
  type ParsedSubTable,
  type ReadExcelAllSheetsOptions,
} from '@/lib/excelSheetLogsCore';

export { logParsedSubTableToConsole, shouldIgnoreExcelSheetByName };
export type { ExcelSheetLog, ParsedSubTable, ReadExcelAllSheetsOptions };

interface VentasPedidosProps {
  onNavigateToCotizaciones: (pedidoId?: number) => void;
  onNavigateToFacturas: (pedidoId?: number) => void;
  /** Notifica conteos agregados para que el header pueda mostrarlos. */
  onStatsChange?: (stats: {
    total: number;
    enCotizacion: number;
    porFacturar: number;
    cerrados: number;
    cancelados: number;
  }) => void;
}

/** Filtros visibles arriba del listado. Cubrimos los grupos más relevantes
 * para el vendedor: en proceso de cotización, listos para facturar, ya
 * facturados/completados y cancelados. */
type FiltroEstado = 'TODAS' | 'EN_COTIZACION' | 'POR_FACTURAR' | 'CERRADOS' | 'CANCELADOS';

const FILTROS: Array<{
  value: FiltroEstado;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  estados: string[];
}> = [
  { value: 'TODAS', label: 'Todos', icon: 'apps-outline', estados: [] },
  {
    value: 'EN_COTIZACION',
    label: 'En cotización',
    icon: 'document-text-outline',
    estados: ['PENDIENTE', 'ESPERA_COTIZACION', 'LISTO_PARA_COTIZACION', 'FALTA_APROBAR_COTIZACION', 'COTIZACION_RECHAZADA'],
  },
  {
    value: 'POR_FACTURAR',
    label: 'Por facturar',
    icon: 'receipt-outline',
    estados: ['COTIZACION_APROBADA', 'FALTA_PAGO_FACTURA'],
  },
  {
    value: 'CERRADOS',
    label: 'Cerrados',
    icon: 'checkmark-done-outline',
    estados: ['FACTURADO', 'COMPLETADO'],
  },
  {
    value: 'CANCELADOS',
    label: 'Cancelados',
    icon: 'close-circle-outline',
    estados: ['CANCELADO'],
  },
];

function getEstadoColors(estado: string, primary: string, isDark: boolean): { fg: string; bg: string; dot: string } {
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
  if (estado === 'COTIZACION_APROBADA') {
    return { bg: isDark ? '#0d2538' : '#dbeafe', fg: '#1d4ed8', dot: '#3b82f6' };
  }
  if (estado === 'FALTA_APROBAR_COTIZACION') {
    return { bg: isDark ? '#2a1d4a' : '#ede9fe', fg: '#5b21b6', dot: '#8b5cf6' };
  }
  if (
    estado === 'PENDIENTE' ||
    estado === 'ESPERA_COTIZACION' ||
    estado === 'LISTO_PARA_COTIZACION'
  ) {
    return { bg: isDark ? '#3b2a0c' : '#fef3c7', fg: '#b45309', dot: '#f59e0b' };
  }
  return { bg: primary + (isDark ? '33' : '18'), fg: primary, dot: primary };
}

function formatFechaCorta(iso?: string | null): string | null {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: '2-digit' });
  } catch {
    return null;
  }
}

function base64ToUint8Array(b64: string): Uint8Array {
  const B = (globalThis as unknown as { Buffer?: typeof import('buffer').Buffer }).Buffer;
  if (B?.from) return new Uint8Array(B.from(b64, 'base64'));
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export async function readExcelAllSheetsForConsole(
  asset: DocumentPicker.DocumentPickerAsset,
  options?: ReadExcelAllSheetsOptions
): Promise<ExcelSheetLog[]> {
  let bytes: Uint8Array;
  if (Platform.OS === 'web' && asset.file) {
    bytes = new Uint8Array(await asset.file.arrayBuffer());
  } else {
    const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' });
    bytes = base64ToUint8Array(base64);
  }

  const wb = new ExcelJS.Workbook();
  const B = (globalThis as unknown as { Buffer?: { from(data: Uint8Array): import('buffer').Buffer } }).Buffer;
  const payload = B?.from ? B.from(bytes) : bytes.buffer;
  await wb.xlsx.load(payload as ExcelJS.Buffer);

  return processLoadedExcelWorkbook(wb, options);
}

export function VentasPedidos({
  onNavigateToCotizaciones,
  onNavigateToFacturas,
  onStatsChange,
}: VentasPedidosProps) {
  const router = useRouter();
  const colorScheme = useColorScheme() ?? 'light';
  const isDark = colorScheme === 'dark';
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const {
    pedidoIdParaCotizar,
    pedidoIdParaFacturar,
    pedidoIdParaVer,
    setPedidoIdParaVer,
  } = useVentasContext();
  const { listarPedidos, cancelarPedido, loading, error } = usePedidos();

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ScrollView | null>(null);
  const yByPedidoIdRef = useRef<Record<number, number>>({});
  const [highlightPedidoId, setHighlightPedidoId] = useState<number | null>(null);
  const [buscar, setBuscar] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('TODAS');
  const [pedidoAEliminar, setPedidoAEliminar] = useState<Pedido | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);

  const cargarPedidos = useCallback(async () => {
    try {
      const res = await listarPedidos({ limit: 100 });
      setPedidos(res.pedidos);
    } catch {
      // error en hook
    }
  }, [listarPedidos]);

  useEffect(() => {
    cargarPedidos();
  }, [cargarPedidos]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await cargarPedidos();
    setRefreshing(false);
  }, [cargarPedidos]);

  const stats = useMemo(() => {
    let enCotizacion = 0;
    let porFacturar = 0;
    let cerrados = 0;
    let cancelados = 0;
    for (const p of pedidos) {
      const e = String(p.estado);
      if (FILTROS[1].estados.includes(e)) enCotizacion += 1;
      else if (FILTROS[2].estados.includes(e)) porFacturar += 1;
      else if (FILTROS[3].estados.includes(e)) cerrados += 1;
      else if (e === 'CANCELADO') cancelados += 1;
    }
    return { total: pedidos.length, enCotizacion, porFacturar, cerrados, cancelados };
  }, [pedidos]);

  useEffect(() => {
    onStatsChange?.(stats);
  }, [stats, onStatsChange]);

  const pedidosFiltrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    const estadosOk = FILTROS.find((f) => f.value === filtroEstado)?.estados ?? [];
    return pedidos.filter((p) => {
      if (estadosOk.length > 0 && !estadosOk.includes(String(p.estado))) return false;
      if (!q) return true;
      return (
        (p.numero_pedido || '').toLowerCase().includes(q) ||
        (p.empresa_nombre && p.empresa_nombre.toLowerCase().includes(q))
      );
    });
  }, [pedidos, buscar, filtroEstado]);

  useEffect(() => {
    if (pedidoIdParaCotizar) {
      onNavigateToCotizaciones(pedidoIdParaCotizar);
    }
  }, [pedidoIdParaCotizar]);

  useEffect(() => {
    if (pedidoIdParaFacturar) {
      onNavigateToFacturas(pedidoIdParaFacturar);
    }
  }, [pedidoIdParaFacturar]);

  useEffect(() => {
    if (!pedidoIdParaVer) return;
    const y = yByPedidoIdRef.current[pedidoIdParaVer];
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
      setHighlightPedidoId(pedidoIdParaVer);
      const t = setTimeout(() => setHighlightPedidoId(null), 1200);
      setPedidoIdParaVer(null);
      return () => clearTimeout(t);
    }
  }, [pedidoIdParaVer]);

  const onCardLayout = (pedidoId: number) => (e: LayoutChangeEvent) => {
    yByPedidoIdRef.current[pedidoId] = e.nativeEvent.layout.y;
    if (pedidoIdParaVer === pedidoId) {
      scrollRef.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 12), animated: true });
      setHighlightPedidoId(pedidoId);
      setTimeout(() => setHighlightPedidoId(null), 1200);
      setPedidoIdParaVer(null);
    }
  };

  const handlePedidoPress = (pedidoId: number) => {
    router.push({ pathname: '/detalle-pedido', params: { id: String(pedidoId) } });
  };

  const handleCancelar = (p: Pedido) => {
    setErrorEliminar(null);
    setPedidoAEliminar(p);
  };

  const clienteNombre = (p: Pedido) =>
    p.empresa_nombre ?? (p as { cliente_nombre?: string }).cliente_nombre ?? '—';

  if (loading && pedidos.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={primaryColor} />
        <ThemedText style={[styles.loadingText, { color: textMuted }]}>Cargando pedidos…</ThemedText>
      </View>
    );
  }

  if (error && pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <View style={[styles.emptyIconWrap, { backgroundColor: '#dc262615' }]}>
          <Ionicons name="alert-circle-outline" size={42} color="#dc2626" />
        </View>
        <ThemedText style={styles.emptyTitle}>Algo salió mal</ThemedText>
        <ThemedText style={[styles.emptyText, { color: textMuted }]}>{error}</ThemedText>
        <TouchableOpacity
          style={[styles.retryButton, { borderColor: primaryColor }]}
          onPress={cargarPedidos}
        >
          <Ionicons name="refresh" size={16} color={primaryColor} />
          <ThemedText style={[styles.retryButtonText, { color: primaryColor }]}>Reintentar</ThemedText>
        </TouchableOpacity>
      </View>
    );
  }

  if (pedidos.length === 0) {
    return (
      <View style={styles.empty}>
        <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
          <Ionicons name="cube-outline" size={56} color={primaryColor} />
        </View>
        <ThemedText style={styles.emptyTitle}>Aún no tienes pedidos</ThemedText>
        <ThemedText style={[styles.emptyText, { color: textMuted }]}>
          Los pedidos de tus clientes aparecerán aquí cuando los creen.
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <View
          style={[
            styles.searchWrap,
            { borderColor: primaryColor + '35', backgroundColor: cardBackground },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={primaryColor} style={{ opacity: 0.85 }} />
          <TextInput
            style={[styles.searchInput, { color: textColor as string }]}
            placeholder="Buscar por número o empresa…"
            placeholderTextColor={(textMuted as string) + 'cc'}
            value={buscar}
            onChangeText={setBuscar}
            autoCapitalize="none"
          />
          {buscar.length > 0 && (
            <TouchableOpacity onPress={() => setBuscar('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={textMuted as string} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersRow}
        >
          {FILTROS.map((opt) => {
            const on = filtroEstado === opt.value;
            const count =
              opt.value === 'TODAS'
                ? stats.total
                : opt.value === 'EN_COTIZACION'
                  ? stats.enCotizacion
                  : opt.value === 'POR_FACTURAR'
                    ? stats.porFacturar
                    : opt.value === 'CERRADOS'
                      ? stats.cerrados
                      : stats.cancelados;
            return (
              <TouchableOpacity
                key={opt.value}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: on ? primaryColor : 'transparent',
                    borderColor: on ? primaryColor : primaryColor + '40',
                  },
                ]}
                onPress={() => setFiltroEstado(opt.value)}
                activeOpacity={0.85}
              >
                <Ionicons name={opt.icon} size={14} color={on ? '#fff' : primaryColor} />
                <ThemedText style={[styles.filterChipText, { color: on ? '#fff' : primaryColor }]}>
                  {opt.label}
                </ThemedText>
                {count > 0 && (
                  <View
                    style={[
                      styles.filterChipCount,
                      {
                        backgroundColor: on ? 'rgba(255,255,255,0.22)' : primaryColor + '18',
                      },
                    ]}
                  >
                    <ThemedText
                      style={[
                        styles.filterChipCountText,
                        { color: on ? '#fff' : primaryColor },
                      ]}
                    >
                      {count}
                    </ThemedText>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        ref={(r) => {
          scrollRef.current = r;
        }}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
        {pedidosFiltrados.length === 0 ? (
          <View
            style={[
              styles.emptyInline,
              { borderColor: borderSoft, backgroundColor: surfaceSubtle },
            ]}
          >
            <Ionicons name="filter-outline" size={28} color={textMuted as string} />
            <ThemedText style={[styles.emptyInlineText, { color: textMuted }]}>
              Ningún pedido coincide con los filtros activos.
            </ThemedText>
          </View>
        ) : (
          pedidosFiltrados.map((p) => {
            const estadoColors = getEstadoColors(String(p.estado), primaryColor, isDark);
            const empresa = clienteNombre(p);
            const fecha = formatFechaCorta(p.fecha_creacion);
            const isHighlight = highlightPedidoId === p.id;
            const empleados = p.total_empleados ?? 0;

            return (
              <View
                key={p.id}
                onLayout={onCardLayout(p.id)}
                style={[
                  styles.card,
                  {
                    backgroundColor: cardBackground,
                    borderColor: isHighlight ? primaryColor + '70' : borderSoft,
                    borderLeftColor: estadoColors.dot,
                  },
                ]}
              >
                {isHighlight && (
                  <View
                    pointerEvents="none"
                    style={[styles.highlightOverlay, { backgroundColor: primaryColor + '10' }]}
                  />
                )}

                <View style={styles.cardHeader}>
                  <View style={styles.cardHeaderLeft}>
                    <ThemedText style={[styles.cardNumero, { color: primaryColor }]} numberOfLines={1}>
                      {p.numero_pedido}
                    </ThemedText>
                    <View style={styles.cardMetaRow}>
                      <Ionicons name="business-outline" size={12} color={textMuted as string} />
                      <ThemedText
                        style={[styles.cardMetaTxt, { color: textMuted }]}
                        numberOfLines={1}
                      >
                        {empresa}
                      </ThemedText>
                    </View>
                    {p.sede_nombre ? (
                      <View style={styles.cardMetaRow}>
                        <Ionicons name="location-outline" size={12} color={textMuted as string} />
                        <ThemedText
                          style={[styles.cardMetaTxt, { color: textMuted }]}
                          numberOfLines={1}
                        >
                          {p.sede_nombre}
                        </ThemedText>
                      </View>
                    ) : null}
                  </View>

                  <View style={[styles.estadoPill, { backgroundColor: estadoColors.bg }]}>
                    <View style={[styles.estadoDot, { backgroundColor: estadoColors.dot }]} />
                    <ThemedText
                      style={[styles.estadoPillText, { color: estadoColors.fg }]}
                      numberOfLines={1}
                    >
                      {getLabelEstadoPedido(p)}
                    </ThemedText>
                  </View>
                </View>

                <View style={[styles.cardFooter, { borderTopColor: borderSoft }]}>
                  <View style={styles.cardFooterMetaRow}>
                    <View style={styles.footerMetaItem}>
                      <Ionicons name="people-outline" size={14} color={textMuted as string} />
                      <ThemedText style={[styles.footerMetaText, { color: textMuted }]}>
                        {empleados} {empleados === 1 ? 'empleado' : 'empleados'}
                      </ThemedText>
                    </View>
                    {fecha ? (
                      <View style={styles.footerMetaItem}>
                        <Ionicons name="calendar-outline" size={14} color={textMuted as string} />
                        <ThemedText style={[styles.footerMetaText, { color: textMuted }]}>
                          {fecha}
                        </ThemedText>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.cardActions}>
                    <TouchableOpacity
                      style={[
                        styles.cardBtn,
                        { backgroundColor: primaryColor + '18' },
                      ]}
                      onPress={() => handlePedidoPress(p.id)}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      activeOpacity={0.7}
                      accessibilityLabel="Abrir pedido"
                    >
                      <Ionicons name="open-outline" size={20} color={primaryColor} />
                    </TouchableOpacity>
                    {p.estado !== 'CANCELADO' && (
                      <TouchableOpacity
                        style={[
                          styles.cardBtn,
                          { backgroundColor: '#dc262618' },
                        ]}
                        onPress={() => handleCancelar(p)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        activeOpacity={0.7}
                        accessibilityLabel="Cancelar pedido"
                      >
                        <Ionicons name="trash-outline" size={20} color="#dc2626" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={!!pedidoAEliminar} animationType="fade" transparent statusBarTranslucent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => (!eliminando ? setPedidoAEliminar(null) : undefined)}
        >
          <Pressable
            style={[
              styles.modalBox,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.modalIconWrap, { backgroundColor: '#dc262618' }]}>
              <Ionicons name="alert-outline" size={28} color="#dc2626" />
            </View>
            <ThemedText style={styles.modalTitle}>Cancelar pedido</ThemedText>
            <ThemedText style={[styles.modalMessage, { color: textMuted }]}>
              ¿Quieres cancelar el pedido{' '}
              <ThemedText style={[styles.modalMessageBold, { color: textColor as string }]}>
                {pedidoAEliminar?.numero_pedido}
              </ThemedText>
              ? Se eliminarán cotizaciones, facturas e historial asociados. Esta acción no se puede
              deshacer.
            </ThemedText>
            {errorEliminar && (
              <View style={[styles.modalError, { backgroundColor: '#fee2e2' }]}>
                <Ionicons name="alert-circle-outline" size={16} color="#b91c1c" />
                <ThemedText style={styles.modalErrorText}>{errorEliminar}</ThemedText>
              </View>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[
                  styles.modalBtnCancel,
                  { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                ]}
                disabled={eliminando}
                onPress={() => setPedidoAEliminar(null)}
                activeOpacity={0.85}
              >
                <ThemedText style={[styles.modalBtnCancelText, { color: textColor as string }]}>
                  Volver
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnDelete, { opacity: eliminando ? 0.65 : 1 }]}
                disabled={eliminando}
                onPress={async () => {
                  if (!pedidoAEliminar) return;
                  setEliminando(true);
                  setErrorEliminar(null);
                  try {
                    await cancelarPedido(pedidoAEliminar.id);
                    setPedidoAEliminar(null);
                    await cargarPedidos();
                  } catch (err: any) {
                    setErrorEliminar(err?.message ?? 'No se pudo cancelar el pedido');
                  } finally {
                    setEliminando(false);
                  }
                }}
                activeOpacity={0.85}
              >
                {eliminando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="trash-outline" size={16} color="#fff" />
                    <ThemedText style={styles.modalBtnDeleteText}>Sí, cancelar</ThemedText>
                  </>
                )}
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

  /* Toolbar */
  toolbar: { gap: 10, marginBottom: 14 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },

  filtersRow: { gap: 8, paddingVertical: 2, paddingHorizontal: 2 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  filterChipText: { fontSize: 13, fontWeight: '700' },
  filterChipCount: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
    minWidth: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  filterChipCountText: { fontSize: 11, fontWeight: '800' },

  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 12 },

  /* Card */
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 5,
    padding: 16,
    position: 'relative',
    overflow: 'hidden',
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
  highlightOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 16,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  cardHeaderLeft: { flex: 1, minWidth: 0, gap: 4 },
  cardNumero: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardMetaTxt: { fontSize: 12.5, fontWeight: '600', flexShrink: 1 },

  estadoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    maxWidth: 200,
  },
  estadoDot: { width: 7, height: 7, borderRadius: 4 },
  estadoPillText: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.2 },

  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  cardFooterMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  footerMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  footerMetaText: { fontSize: 12.5, fontWeight: '600' },
  cardActions: { flexDirection: 'row', gap: 8, flexShrink: 0 },
  cardBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Empty / Loading inline */
  emptyInline: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 32,
    paddingHorizontal: 24,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyInlineText: { fontSize: 13, textAlign: 'center' },

  /* Loading / Error / Empty (pantalla completa) */
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  loadingText: { fontSize: 14 },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 32,
  },
  emptyIconWrap: {
    width: 96,
    height: 96,
    borderRadius: 48,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  retryButton: {
    marginTop: 20,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 12,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  retryButtonText: { fontSize: 14, fontWeight: '700' },

  /* Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 18,
    borderWidth: 1,
    padding: 22,
    alignItems: 'stretch',
  },
  modalIconWrap: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 10 },
  modalMessage: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 14 },
  modalMessageBold: { fontWeight: '700' },
  modalError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 12,
  },
  modalErrorText: { color: '#b91c1c', fontSize: 13, flex: 1 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  modalBtnCancel: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnCancelText: { fontSize: 15, fontWeight: '600' },
  modalBtnDelete: {
    flex: 1.1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#dc2626',
  },
  modalBtnDeleteText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
