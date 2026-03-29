import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  Modal,
  Pressable,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  Alert,
  Platform,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useRouter } from 'expo-router';
import { useFacturas } from '@/hooks/useFacturas';
import ExcelJS from 'exceljs';
import { useUser } from '@/contexts/UserContext';
import type { Factura } from '@/constants/ventasData';

const ESTADO_COLORS: Record<string, { color: string; bgColor: string }> = {
  PENDIENTE: { color: '#f59e0b', bgColor: '#f59e0b18' },
  PAGADA: { color: '#16a34a', bgColor: '#16a34a18' },
};

/** Genera el Excel "Formato default" para una factura, con estilos bonitos usando exceljs. */
async function buildExcelFacturaDefault(
  detalle: {
    id: number;
    numero_factura?: string;
    pedido_numero?: string;
    pedido_id?: number;
    total?: number;
    estado?: string;
    fecha?: string;
    cliente_nombre?: string;
    items?: Array<{ descripcion?: string; nombre?: string; cantidad: number; precio_unitario: number }>;
    [k: string]: unknown;
  },
  f: Factura
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();

  // Colores base
  const primary = 'FF0EA5E9'; // sky-500
  const primaryDark = 'FF0F172A'; // slate-900
  const borderSoft = 'FFE2E8F0'; // slate-200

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
    ['Factura', detalle.numero_factura || `#${detalle.id}`],
    ['Pedido', detalle.pedido_numero || detalle.pedido_id || '—'],
    ['Cliente', detalle.cliente_nombre || '—'],
    ['Estado', detalle.estado],
    ['Fecha', detalle.fecha || '—'],
    ['Total', `S/ ${Number(detalle.total || f.total).toFixed(2)}`],
  ];

  const resumenSheet = wb.addWorksheet('Resumen');
  resumenSheet.columns = [
    { header: '', key: 'label', width: 18 },
    { header: '', key: 'value', width: 40 },
  ];

  resumenSheet.mergeCells('A1:B1');
  const titleCell = resumenSheet.getCell('A1');
  titleCell.value = 'TuSalud - Factura';
  titleCell.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primary } };

  resumenSheet.mergeCells('A2:B2');
  const subtitleCell = resumenSheet.getCell('A2');
  subtitleCell.value = 'Detalle de la factura para el pedido seleccionado';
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
    { header: 'Descripción', key: 'descripcion', width: 40 },
    { header: 'Cantidad', key: 'cantidad', width: 12 },
    { header: 'Precio unitario', key: 'precio', width: 18 },
    { header: 'Subtotal', key: 'subtotal', width: 18 },
  ];

  itemsSheet.mergeCells('A1:D1');
  const itemsTitle = itemsSheet.getCell('A1');
  itemsTitle.value = 'Ítems de la factura';
  itemsTitle.font = { bold: true, size: 14, color: { argb: primaryDark } };
  itemsTitle.alignment = { horizontal: 'left', vertical: 'middle' };

  itemsSheet.getRow(2).height = 4;

  const headerRow = itemsSheet.getRow(3);
  headerRow.values = ['Descripción', 'Cantidad', 'Precio unitario', 'Subtotal'];
  headerRow.height = 20;
  headerRow.eachCell((cell) => applyHeaderCellStyle(cell));

  let rowIndex = 4;
  for (const it of detalle.items || []) {
    const subtotal = (it.precio_unitario || 0) * (it.cantidad || 0);
    const row = itemsSheet.getRow(rowIndex);
    row.getCell(1).value = it.descripcion || it.nombre || '';
    row.getCell(2).value = it.cantidad;
    row.getCell(3).value = Number(it.precio_unitario || 0);
    row.getCell(3).numFmt = '"S/ "0.00';
    row.getCell(4).value = subtotal;
    row.getCell(4).numFmt = '"S/ "0.00';
    row.eachCell((cell) => applyDataCellStyle(cell));
    rowIndex += 1;
  }

  return wb;
}

export function VentasFacturas() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { pedidoIdParaFacturar } = useVentasContext();
  const {
    facturas,
    loading,
    error,
    listarFacturas,
    obtenerFactura,
    eliminarFactura,
    actualizarFactura,
  } = useFacturas();
  const { isVendedor } = useUser();
  const [modalFactura, setModalFactura] = useState<Factura | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingDetalle, setLoadingDetalle] = useState(false);
  const [facturaAEliminar, setFacturaAEliminar] = useState<Factura | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [marcandoPagada, setMarcandoPagada] = useState(false);
  type FiltroEstado = 'TODAS' | 'PENDIENTE' | 'PAGADA';
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('TODAS');
  const [filtroDropdownOpen, setFiltroDropdownOpen] = useState(false);
  const [buscar, setBuscar] = useState('');

  const filtroLabels: Record<FiltroEstado, string> = {
    TODAS: 'Todas',
    PENDIENTE: 'Pendientes',
    PAGADA: 'Pagadas',
  };

  const facturasFiltrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    if (!q) return facturas;
    return facturas.filter(
      (f) =>
        (f.numero_factura || '').toLowerCase().includes(q) ||
        (f.cliente_nombre || '').toLowerCase().includes(q)
    );
  }, [facturas, buscar]);

  const cargarDatos = useCallback(async () => {
    try {
      await listarFacturas({
        estado: filtroEstado === 'TODAS' ? undefined : filtroEstado,
      });
    } catch {
      // error en hook
    }
  }, [listarFacturas, filtroEstado]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  useEffect(() => {
    if (pedidoIdParaFacturar) {
      router.replace('/nueva-factura');
    }
  }, [pedidoIdParaFacturar]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await cargarDatos();
    setRefreshing(false);
  }, [cargarDatos]);

  const handleAbrirModal = useCallback(
    async (f: Factura) => {
      setModalFactura(f);
      if (f.cotizacion_numero === '—') {
        setLoadingDetalle(true);
        try {
          const detalle = await obtenerFactura(f.id);
          setModalFactura(detalle);
        } catch {
          // error en hook
        } finally {
          setLoadingDetalle(false);
        }
      }
    },
    [obtenerFactura]
  );

  const handleConfirmarEliminar = useCallback(async () => {
    if (!facturaAEliminar) return;
    setEliminando(true);
    try {
      await eliminarFactura(facturaAEliminar.id);
      setFacturaAEliminar(null);
      if (modalFactura?.id === facturaAEliminar.id) setModalFactura(null);
    } catch {
      // error en hook
    } finally {
      setEliminando(false);
    }
  }, [facturaAEliminar, eliminarFactura, modalFactura]);

  const handleMarcarComoPagada = useCallback(async () => {
    if (!modalFactura || modalFactura.estado === 'PAGADA' || !isVendedor) return;
    setMarcandoPagada(true);
    try {
      const fechaPago = new Date().toISOString().split('T')[0];
      await actualizarFactura(modalFactura.id, { estado: 'PAGADA', fecha_pago: fechaPago });
      setModalFactura((prev) => (prev ? { ...prev, estado: 'PAGADA' as const } : null));
      await cargarDatos();
    } catch {
      // error en hook
    } finally {
      setMarcandoPagada(false);
    }
  }, [modalFactura, isVendedor, actualizarFactura, cargarDatos]);

  /** Formatos de exportación a Excel para facturas. Añade aquí nuevos formatos cuando los necesites. */
  const FORMATOS_EXPORTAR_FACTURA: { id: string; label: string }[] = [
    { id: 'default', label: 'Formato default' },
  ];

  const exportarFacturaAExcel = useCallback(
    async (f: Factura, formatoId: string) => {
      if (Platform.OS !== 'web') {
        Alert.alert(
          'Disponible en web',
          'Por ahora la exportación a Excel está disponible solo en la versión web.'
        );
        return;
      }
      try {
        const detalle = await obtenerFactura(f.id);

        let wb: ExcelJS.Workbook;
        switch (formatoId) {
          case 'default':
            wb = await buildExcelFacturaDefault(detalle, f);
            break;
          default:
            wb = await buildExcelFacturaDefault(detalle, f);
        }

        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const safeNumero = (detalle.numero_factura || `factura-${detalle.id}`).replace(/[^a-zA-Z0-9_-]/g, '_');
        a.download = `${safeNumero}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch {
        Alert.alert(
          'No se pudo exportar',
          'Ocurrió un problema al generar el archivo Excel de la factura.'
        );
      }
    },
    [obtenerFactura]
  );

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={[styles.btnNueva, { backgroundColor: primaryColor }]}
        onPress={() => router.push('/nueva-factura')}
      >
        <Ionicons name="add" size={22} color="#fff" />
        <ThemedText style={styles.btnNuevaText}>Nueva factura</ThemedText>
      </TouchableOpacity>

      <View
        style={[
          styles.buscarYFiltroRow,
          { borderColor: primaryColor + '25' },
          filtroDropdownOpen && styles.buscarYFiltroRowDropdownOpen,
        ]}
      >
        <View style={[styles.buscarWrap, { borderColor: primaryColor + '25' }]}>
          <TextInput
            style={styles.buscarInput}
            placeholder="Buscar por número de factura o empresa..."
            placeholderTextColor="#999"
            value={buscar}
            onChangeText={setBuscar}
            autoCapitalize="none"
          />
        </View>
        <View style={[styles.filtroDropdownWrap, filtroDropdownOpen && styles.filtroDropdownWrapOpen]}>
          <TouchableOpacity
            style={[styles.filtroDropdownTrigger, { borderColor: primaryColor + '50' }]}
            onPress={() => setFiltroDropdownOpen((v) => !v)}
            activeOpacity={0.7}
          >
            <ThemedText style={[styles.filtroDropdownTriggerText, { color: primaryColor }]}>
              {filtroLabels[filtroEstado]}
            </ThemedText>
            <Ionicons name={filtroDropdownOpen ? 'chevron-up' : 'chevron-down'} size={20} color={primaryColor} />
          </TouchableOpacity>
          {filtroDropdownOpen && (
            <View style={[styles.filtroDropdownList, { borderColor: primaryColor + '20', backgroundColor: '#fff' }]}>
              {(['TODAS', 'PENDIENTE', 'PAGADA'] as const).map((key) => (
                <TouchableOpacity
                  key={key}
                  style={[
                    styles.filtroDropdownItem,
                    filtroEstado === key && { backgroundColor: primaryColor + '12', borderColor: primaryColor + '40' },
                  ]}
                  onPress={() => {
                    setFiltroEstado(key);
                    setFiltroDropdownOpen(false);
                  }}
                  activeOpacity={0.7}
                >
                  <ThemedText
                    style={[
                      styles.filtroDropdownItemText,
                      { color: filtroEstado === key ? primaryColor : '#334155' },
                      filtroEstado === key && { fontWeight: '600' },
                    ]}
                  >
                    {filtroLabels[key]}
                  </ThemedText>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[primaryColor]} />
        }
      >
        {error && (
          <View style={[styles.errorBox, { borderColor: primaryColor + '40' }]}>
            <ThemedText style={styles.errorText}>{error}</ThemedText>
            <TouchableOpacity style={[styles.retryBtn, { backgroundColor: primaryColor }]} onPress={cargarDatos}>
              <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
            </TouchableOpacity>
          </View>
        )}
        {loading && facturas.length === 0 ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando facturas...</ThemedText>
          </View>
        ) : facturas.length === 0 ? (
          <View style={[styles.emptyState, { borderColor: primaryColor + '20' }]}>
            <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '12' }]}>
              <Ionicons name="receipt-outline" size={44} color={primaryColor} />
            </View>
            <ThemedText style={styles.emptyTitle}>No hay facturas</ThemedText>
            <ThemedText style={styles.emptyDesc}>
              Crea una factura desde un pedido con cotización aprobada (Nueva factura).
            </ThemedText>
          </View>
        ) : (
        facturasFiltrados.map((f) => {
          const estadoInfo = ESTADO_COLORS[f.estado] || { color: '#6b7280', bgColor: '#6b728018' };
          return (
            <View key={f.id} style={[styles.card, { borderLeftColor: estadoInfo.color }]}>
              <View style={styles.cardMain}>
                <View style={styles.cardLeft}>
                  <ThemedText style={[styles.numero, { color: primaryColor }]}>{f.numero_factura}</ThemedText>
                  <ThemedText style={styles.cardPedido}>Pedido {f.pedido_numero}</ThemedText>
                  <ThemedText style={styles.cardCliente}>{f.cliente_nombre}</ThemedText>
                </View>
                <View style={[styles.badge, { backgroundColor: estadoInfo.bgColor }]}>
                  <ThemedText style={[styles.badgeText, { color: estadoInfo.color }]}>{f.estado}</ThemedText>
                </View>
              </View>
              <View style={styles.cardFooter}>
                <ThemedText style={[styles.cardTotal, { color: primaryColor }]}>S/ {f.total.toFixed(2)}</ThemedText>
                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={[styles.cardBtnIcon, { backgroundColor: primaryColor + '18' }]}
                    onPress={() => handleAbrirModal(f)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="eye-outline" size={22} color={primaryColor} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.cardBtnIcon, { backgroundColor: primaryColor + '18' }]}
                    onPress={() => {
                      if (Platform.OS === 'web') {
                        // En web usamos directamente el formato default.
                        exportarFacturaAExcel(f, 'default');
                      } else {
                        Alert.alert(
                          'Exportar a Excel',
                          'Elige el formato a generar',
                          [
                            { text: 'Cancelar', style: 'cancel' },
                            ...FORMATOS_EXPORTAR_FACTURA.map((fmt) => ({
                              text: fmt.label,
                              onPress: () => exportarFacturaAExcel(f, fmt.id),
                            })),
                          ]
                        );
                      }
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="download-outline" size={20} color={primaryColor} />
                  </TouchableOpacity>
                  {isVendedor && (
                    <TouchableOpacity
                      style={[styles.cardBtnIcon, styles.cardBtnIconDanger]}
                      onPress={() => setFacturaAEliminar(f)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="trash-outline" size={22} color="#dc2626" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
          );
        })
        )}
      {facturasFiltrados.length === 0 && facturas.length > 0 && (
        <View style={styles.emptyResult}>
          <ThemedText style={styles.emptyResultText}>Ninguna factura coincide con la búsqueda</ThemedText>
        </View>
      )}
      </ScrollView>

      <Modal visible={!!modalFactura} animationType="fade" transparent statusBarTranslucent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalFactura(null)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            {modalFactura && (
              <>
                <View style={styles.modalHeader}>
                  <ThemedText style={styles.modalTitle}>{modalFactura.numero_factura}</ThemedText>
                  <TouchableOpacity onPress={() => setModalFactura(null)} hitSlop={12}>
                    <Ionicons name="close" size={24} color="#666" />
                  </TouchableOpacity>
                </View>
                <ThemedText style={styles.modalCliente}>{modalFactura.cliente_nombre}</ThemedText>
                <TouchableOpacity
                  onPress={() => {
                    setModalFactura(null);
                    router.push({ pathname: '/detalle-pedido', params: { id: String(modalFactura.pedido_id) } });
                  }}
                  style={[styles.modalPedidoLink, { borderColor: primaryColor + '30' }]}
                >
                  <Ionicons name="document-text-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.modalPedido, { color: primaryColor }]}>Pedido {modalFactura.pedido_numero}</ThemedText>
                  <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                </TouchableOpacity>
                <View style={[styles.modalInfo, { borderColor: primaryColor + '20' }]}>
                  <View style={styles.modalInfoRow}>
                    <ThemedText style={styles.modalInfoLabel}>Cotización</ThemedText>
                    <ThemedText style={styles.modalInfoValue}>
                      {loadingDetalle ? 'Cargando...' : modalFactura.cotizacion_numero}
                    </ThemedText>
                  </View>
                  <View style={[styles.modalInfoRow, styles.modalInfoRowBorder]}>
                    <ThemedText style={styles.modalInfoLabel}>Fecha</ThemedText>
                    <ThemedText style={styles.modalInfoValue}>{modalFactura.fecha}</ThemedText>
                  </View>
                  <View style={[styles.modalInfoRow, styles.modalInfoRowBorder]}>
                    <ThemedText style={styles.modalInfoLabel}>Estado</ThemedText>
                    <ThemedText style={[styles.modalInfoValue, { color: ESTADO_COLORS[modalFactura.estado]?.color || primaryColor }]}>
                      {modalFactura.estado}
                    </ThemedText>
                  </View>
                </View>
                <View style={[styles.modalTotal, { borderTopColor: primaryColor + '25' }]}>
                  <ThemedText style={styles.modalTotalLabel}>Total</ThemedText>
                  <ThemedText style={[styles.modalTotalVal, { color: primaryColor }]}>S/ {modalFactura.total.toFixed(2)}</ThemedText>
                </View>
                {isVendedor && modalFactura.estado !== 'PAGADA' && (
                  <TouchableOpacity
                    style={[styles.modalBtnPagada, { backgroundColor: '#16a34a', borderColor: '#16a34a' }]}
                    onPress={handleMarcarComoPagada}
                    disabled={marcandoPagada}
                    activeOpacity={0.8}
                  >
                    {marcandoPagada ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="checkmark-circle-outline" size={22} color="#fff" />
                        <ThemedText style={styles.modalBtnPagadaText}>Marcar como pagada</ThemedText>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={!!facturaAEliminar} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => !eliminando && setFacturaAEliminar(null)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>Eliminar factura</ThemedText>
            <ThemedText style={styles.modalSubtitle}>
              ¿Eliminar la factura {facturaAEliminar?.numero_factura}? El pedido volverá a estado "Cotización aprobada".
            </ThemedText>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => setFacturaAEliminar(null)}
                disabled={eliminando}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnDanger]}
                onPress={handleConfirmarEliminar}
                disabled={eliminando}
              >
                {eliminando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnDangerText}>Eliminar</ThemedText>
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
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 8,
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  emptyDesc: { fontSize: 14, opacity: 0.75, textAlign: 'center', lineHeight: 20 },
  btnNueva: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 16,
  },
  btnNuevaText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  buscarYFiltroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  buscarYFiltroRowDropdownOpen: {
    zIndex: 10000,
    elevation: 10,
    overflow: 'visible',
  },
  buscarWrap: {
    flex: 1,
    minWidth: 120,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#fff',
  },
  buscarInput: { flex: 1, minWidth: 0, fontSize: 14, color: '#334155' },
  filtroDropdownWrap: {
    position: 'relative',
  },
  filtroDropdownWrapOpen: {
    zIndex: 10001,
    elevation: 11,
  },
  filtroDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fff',
    gap: 6,
  },
  filtroDropdownTriggerText: { fontSize: 14, fontWeight: '600' },
  filtroDropdownList: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: 4,
    minWidth: 140,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#fff',
    zIndex: 10002,
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
  },
  filtroDropdownItem: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  filtroDropdownItemText: { fontSize: 14, fontWeight: '500' },
  emptyResult: { paddingVertical: 24, alignItems: 'center' },
  emptyResultText: { fontSize: 14, opacity: 0.8 },
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#f0f0f0',
  },
  cardMain: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  cardLeft: { flex: 1 },
  numero: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  cardPedido: { fontSize: 13, opacity: 0.7 },
  cardCliente: { fontSize: 12, opacity: 0.6, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTotal: { fontSize: 17, fontWeight: '700' },
  cardActions: { flexDirection: 'row', gap: 8 },
  cardBtnIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBtnIconDanger: {},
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
  modalInfo: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 20 },
  modalInfoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  modalInfoRowBorder: { borderTopWidth: 1, borderTopColor: '#f0f0f0' },
  modalInfoLabel: { fontSize: 14, opacity: 0.7 },
  modalInfoValue: { fontSize: 14, fontWeight: '600' },
  modalTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 16, borderTopWidth: 1 },
  modalTotalLabel: { fontSize: 16, fontWeight: '700' },
  modalTotalVal: { fontSize: 20, fontWeight: '700' },
  modalSubtitle: { fontSize: 14, opacity: 0.85, marginBottom: 20 },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 12, paddingHorizontal: 20 },
  modalBtn: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
  modalBtnDanger: { backgroundColor: '#dc2626' },
  modalBtnDangerText: { color: '#fff', fontWeight: '600' },
  modalBtnPagada: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 16,
  },
  modalBtnPagadaText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
