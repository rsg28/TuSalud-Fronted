import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useFacturas } from '@/hooks/useFacturas';
import type { FacturaDetalleItem, FacturaDetalleApi } from '@/hooks/useFacturas';
import { useUser } from '@/contexts/UserContext';
import ItemNombre from '@/components/items/ItemNombre';

const TAB_FACTURAS = '/(tabs)/ventas-facturas';

function formatFecha(value?: string | null): string {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value).split('T')[0] ?? '—';
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '—';
  }
}

function formatMonto(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'S/ 0.00';
  return `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getEstadoColors(estado?: string): { bg: string; fg: string; dot: string; label: string } {
  switch (estado) {
    case 'PAGADA':
      return { bg: '#16a34a18', fg: '#16a34a', dot: '#16a34a', label: 'Pagada' };
    case 'PENDIENTE':
      return { bg: '#f59e0b18', fg: '#b45309', dot: '#f59e0b', label: 'Pendiente de pago' };
    default:
      return { bg: '#64748b22', fg: '#475569', dot: '#64748b', label: estado ?? '—' };
  }
}

export default function VerFacturaScreen() {
  const params = useLocalSearchParams<{ facturaId: string }>();
  const facturaId = params.facturaId ? parseInt(params.facturaId, 10) : null;

  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const { obtenerFacturaDetalle, eliminarFactura, enviarFacturaAlCliente, actualizarFactura } = useFacturas();
  const { isVendedor, isManager } = useUser();
  const puedeMarcarPagada = isVendedor || isManager;

  const [detalle, setDetalle] = useState<FacturaDetalleApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [marcandoPagada, setMarcandoPagada] = useState(false);
  const [modalEliminar, setModalEliminar] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [modalPago, setModalPago] = useState(false);
  const [fechaPago, setFechaPago] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [errorAccion, setErrorAccion] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    if (!facturaId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await obtenerFacturaDetalle(facturaId);
      setDetalle(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al cargar factura');
    } finally {
      setLoading(false);
    }
  }, [facturaId, obtenerFacturaDetalle]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const irATabFacturas = useCallback(() => {
    router.replace(TAB_FACTURAS);
  }, []);

  const handleEnviarAlCliente = useCallback(async () => {
    if (!facturaId) return;
    setEnviando(true);
    setErrorAccion(null);
    try {
      await enviarFacturaAlCliente(facturaId);
      irATabFacturas();
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No pudimos enviar la factura al cliente.');
    } finally {
      setEnviando(false);
    }
  }, [facturaId, enviarFacturaAlCliente, irATabFacturas]);

  const handleEliminar = useCallback(async () => {
    if (!facturaId) return;
    setEliminando(true);
    setErrorAccion(null);
    try {
      await eliminarFactura(facturaId);
      setModalEliminar(false);
      irATabFacturas();
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No pudimos eliminar la factura.');
      setEliminando(false);
    }
  }, [facturaId, eliminarFactura, irATabFacturas]);

  const handleMarcarPagada = useCallback(async () => {
    if (!facturaId) return;
    setMarcandoPagada(true);
    setErrorAccion(null);
    try {
      await actualizarFactura(facturaId, { estado: 'PAGADA', fecha_pago: fechaPago });
      setModalPago(false);
      await recargar();
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No pudimos registrar el pago.');
    } finally {
      setMarcandoPagada(false);
    }
  }, [facturaId, actualizarFactura, fechaPago, recargar]);

  const totales = useMemo(() => {
    const f = detalle?.factura as any;
    const total = Number(f?.total ?? 0);
    const subtotal = Number(f?.subtotal ?? 0);
    const igv = Number(f?.igv ?? 0);
    return { total, subtotal, igv };
  }, [detalle]);

  if (!facturaId) {
    return (
      <TuSaludScreenShell title="Ver factura" onBack={() => router.back()}>
        <View style={[styles.emptyCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Factura no especificada</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loading && !detalle) {
    return (
      <TuSaludScreenShell title="Ver factura" onBack={() => router.back()}>
        <View style={[styles.emptyCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={[styles.emptySubtitle, { color: textMuted }]}>Cargando factura...</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (error || !detalle) {
    return (
      <TuSaludScreenShell title="Ver factura" onBack={() => router.back()}>
        <View style={[styles.emptyCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={[styles.emptyTitle, { color: textColor }]}>
            {error || 'Factura no encontrada'}
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const factura = detalle.factura as any;
  const cotizaciones = detalle.cotizaciones ?? [];
  const detalles = (detalle.detalles ?? []) as FacturaDetalleItem[];
  const estadoColors = getEstadoColors(factura.estado);
  const esPagada = factura.estado === 'PAGADA';
  const esPendiente = factura.estado === 'PENDIENTE';

  return (
    <TuSaludScreenShell
      title="Factura"
      onBack={() => router.back()}
      headerRight={
        <View style={[styles.estadoPill, { backgroundColor: estadoColors.bg }]}>
          <View style={[styles.estadoDot, { backgroundColor: estadoColors.dot }]} />
          <ThemedText style={[styles.estadoText, { color: estadoColors.fg }]} numberOfLines={1}>
            {estadoColors.label}
          </ThemedText>
        </View>
      }
      footer={
        <View style={[styles.footer, { backgroundColor: cardBackground, borderTopColor: borderSoft }]}>
          {esPendiente && puedeMarcarPagada ? (
            <TouchableOpacity
              style={[styles.btnFooter, styles.btnPrimary, { backgroundColor: '#16a34a' }]}
              onPress={() => setModalPago(true)}
              activeOpacity={0.85}
              disabled={marcandoPagada || enviando}
            >
              <Ionicons name="cash-outline" size={20} color="#fff" />
              <ThemedText style={styles.btnFooterTextPrimary}>Marcar como pagada</ThemedText>
            </TouchableOpacity>
          ) : null}

          {!esPagada ? (
            <View style={styles.footerRow}>
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnSecondary, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}
                onPress={handleEnviarAlCliente}
                disabled={enviando || marcandoPagada}
                activeOpacity={0.85}
              >
                {enviando ? (
                  <ActivityIndicator size="small" color={primaryColor} />
                ) : (
                  <>
                    <Ionicons name="paper-plane-outline" size={18} color={primaryColor} />
                    <ThemedText style={[styles.btnFooterText, { color: primaryColor }]}>
                      Enviar al cliente
                    </ThemedText>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnDangerOutline]}
                onPress={() => setModalEliminar(true)}
                disabled={enviando || marcandoPagada}
                activeOpacity={0.85}
              >
                <Ionicons name="trash-outline" size={18} color="#dc2626" />
                <ThemedText style={[styles.btnFooterText, { color: '#dc2626' }]}>
                  Eliminar
                </ThemedText>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.btnFooter, styles.btnSecondary, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}
              onPress={handleEnviarAlCliente}
              disabled={enviando}
              activeOpacity={0.85}
            >
              {enviando ? (
                <ActivityIndicator size="small" color={primaryColor} />
              ) : (
                <>
                  <Ionicons name="paper-plane-outline" size={18} color={primaryColor} />
                  <ThemedText style={[styles.btnFooterText, { color: primaryColor }]}>
                    Reenviar al cliente
                  </ThemedText>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      }
    >
      {/* HERO con número de factura y total */}
      <View
        style={[
          styles.hero,
          { backgroundColor: cardBackground, borderColor: borderSoft },
        ]}
      >
        <View style={styles.heroTop}>
          <View style={[styles.heroIcon, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="receipt" size={28} color={primaryColor} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <ThemedText style={[styles.heroLabel, { color: textMuted }]}>Número de factura</ThemedText>
            <ThemedText
              style={[styles.heroNumero, { color: textColor }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {factura.numero_factura}
            </ThemedText>
          </View>
        </View>
        <View style={[styles.heroDivider, { backgroundColor: borderSoft }]} />
        <View style={styles.heroBottom}>
          <View>
            <ThemedText style={[styles.heroLabel, { color: textMuted }]}>Total</ThemedText>
            <ThemedText style={[styles.heroTotal, { color: primaryColor }]}>
              {formatMonto(totales.total)}
            </ThemedText>
          </View>
          {esPagada && factura.fecha_pago ? (
            <View style={styles.heroBottomRight}>
              <ThemedText style={[styles.heroLabel, { color: textMuted }]}>Fecha de pago</ThemedText>
              <ThemedText style={[styles.heroSecondary, { color: '#16a34a' }]}>
                {formatFecha(factura.fecha_pago)}
              </ThemedText>
            </View>
          ) : null}
        </View>
      </View>

      {/* Cliente / Pedido */}
      <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <View style={styles.cardSectionHeader}>
          <Ionicons name="business-outline" size={16} color={primaryColor} />
          <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>Cliente</ThemedText>
        </View>
        <ThemedText style={[styles.clienteNombre, { color: textColor }]} numberOfLines={2}>
          {factura.empresa_nombre ?? '—'}
        </ThemedText>
        <View style={styles.metaRow}>
          {factura.empresa_ruc ? (
            <View style={styles.metaItem}>
              <Ionicons name="card-outline" size={13} color={textMuted as string} />
              <ThemedText style={[styles.metaText, { color: textMuted }]}>
                RUC {factura.empresa_ruc}
              </ThemedText>
            </View>
          ) : null}
        </View>

        <View style={[styles.cardDivider, { backgroundColor: borderSoft }]} />

        <View style={styles.metaGrid}>
          <View style={styles.metaCell}>
            <ThemedText style={[styles.metaLabel, { color: textMuted }]}>Pedido</ThemedText>
            <ThemedText style={[styles.metaValue, { color: textColor }]} numberOfLines={1}>
              {factura.numero_pedido ?? `PED-${factura.pedido_id}`}
            </ThemedText>
          </View>
          <View style={styles.metaCell}>
            <ThemedText style={[styles.metaLabel, { color: textMuted }]}>Fecha de emisión</ThemedText>
            <ThemedText style={[styles.metaValue, { color: textColor }]} numberOfLines={1}>
              {formatFecha(factura.fecha_emision)}
            </ThemedText>
          </View>
        </View>
      </View>

      {/* Cotizaciones */}
      {cotizaciones.length > 0 ? (
        <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <View style={styles.cardSectionHeader}>
            <Ionicons name="document-text-outline" size={16} color={primaryColor} />
            <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>
              Cotizaciones incluidas ({cotizaciones.length})
            </ThemedText>
          </View>
          {cotizaciones.map((c: any, idx: number) => (
            <View
              key={c.id ?? idx}
              style={[
                styles.cotRow,
                { borderColor: borderSoft },
                idx === cotizaciones.length - 1 && { borderBottomWidth: 0, paddingBottom: 4 },
              ]}
            >
              <View style={[styles.cotIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons
                  name={c.es_principal ? 'document-text-outline' : 'add-circle-outline'}
                  size={16}
                  color={primaryColor}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.cotNum, { color: textColor }]} numberOfLines={1}>
                  {c.numero_cotizacion ?? `Cot. ${c.cotizacion_id ?? c.id}`}
                </ThemedText>
                <ThemedText style={[styles.cotTipo, { color: textMuted }]}>
                  {c.es_principal ? 'Principal' : 'Complementaria'}
                </ThemedText>
              </View>
              <ThemedText style={[styles.cotMonto, { color: textColor }]}>
                {formatMonto(c.monto)}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}

      {/* Detalle de items */}
      <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <View style={styles.cardSectionHeader}>
          <Ionicons name="list-outline" size={16} color={primaryColor} />
          <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>
            Detalle ({detalles.length} {detalles.length === 1 ? 'línea' : 'líneas'})
          </ThemedText>
        </View>
        <View style={[styles.tablaHeader, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
          <ThemedText style={[styles.tablaHeaderText, { color: textMuted, flex: 1 }]}>Descripción</ThemedText>
          <ThemedText style={[styles.tablaHeaderText, { color: textMuted, width: 50, textAlign: 'right' }]}>
            Cant.
          </ThemedText>
          <ThemedText style={[styles.tablaHeaderText, { color: textMuted, width: 90, textAlign: 'right' }]}>
            Subtotal
          </ThemedText>
        </View>
        {detalles.length === 0 ? (
          <View style={styles.tablaEmpty}>
            <ThemedText style={[styles.tablaEmptyText, { color: textMuted }]}>
              Sin líneas registradas.
            </ThemedText>
          </View>
        ) : (
          detalles.map((d, idx) => (
            <View
              key={idx}
              style={[
                styles.tablaRow,
                { borderColor: borderSoft },
                idx === detalles.length - 1 && { borderBottomWidth: 0 },
              ]}
            >
              <View style={{ flex: 1, paddingRight: 8 }}>
                <ItemNombre
                  item={{
                    tipo_item: d.tipo_item ?? undefined,
                    perfil_id: d.perfil_id ?? null,
                    tipo_emo: d.tipo_emo ?? null,
                    examen_id: d.examen_id ?? null,
                    nombre: d.descripcion ?? d.examen_nombre ?? d.perfil_nombre ?? '—',
                    perfil_nombre: d.perfil_nombre ?? null,
                    examen_nombre: d.examen_nombre ?? null,
                  }}
                  numberOfLines={2}
                  size="md"
                />
                {d.precio_unitario != null ? (
                  <ThemedText style={[styles.tablaPU, { color: textMuted }]}>
                    {formatMonto(d.precio_unitario)} c/u
                  </ThemedText>
                ) : null}
              </View>
              <ThemedText style={[styles.tablaCant, { color: textColor }]}>
                {d.cantidad ?? 0}
              </ThemedText>
              <ThemedText style={[styles.tablaSubtotal, { color: textColor }]}>
                {formatMonto(d.subtotal)}
              </ThemedText>
            </View>
          ))
        )}
      </View>

      {/* Totales */}
      <View
        style={[
          styles.totalesCard,
          { backgroundColor: cardBackground, borderColor: borderSoft },
        ]}
      >
        <View style={styles.totalLine}>
          <ThemedText style={[styles.totalLabel, { color: textMuted }]}>Subtotal</ThemedText>
          <ThemedText style={[styles.totalValue, { color: textColor }]}>
            {formatMonto(totales.subtotal)}
          </ThemedText>
        </View>
        <View style={styles.totalLine}>
          <ThemedText style={[styles.totalLabel, { color: textMuted }]}>IGV (18%)</ThemedText>
          <ThemedText style={[styles.totalValue, { color: textColor }]}>
            {formatMonto(totales.igv)}
          </ThemedText>
        </View>
        <View style={[styles.totalLineFinal, { borderTopColor: borderSoft }]}>
          <ThemedText style={[styles.totalLabelFinal, { color: textColor }]}>Total</ThemedText>
          <ThemedText style={[styles.totalValueFinal, { color: primaryColor }]}>
            {formatMonto(totales.total)}
          </ThemedText>
        </View>
      </View>

      {errorAccion ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={16} color="#dc2626" />
          <ThemedText style={styles.errorText}>{errorAccion}</ThemedText>
        </View>
      ) : null}

      {/* Modal eliminar */}
      <Modal
        visible={modalEliminar}
        animationType="fade"
        transparent
        statusBarTranslucent
        onRequestClose={() => !eliminando && setModalEliminar(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !eliminando && setModalEliminar(false)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.modalIconWrap, { backgroundColor: '#fee2e2' }]}>
              <Ionicons name="trash-outline" size={28} color="#dc2626" />
            </View>
            <ThemedText style={[styles.modalTitle, { color: textColor }]}>
              Eliminar factura
            </ThemedText>
            <ThemedText style={[styles.modalDesc, { color: textMuted }]}>
              Esta acción no se puede deshacer. El pedido volverá a estar disponible para una nueva factura.
            </ThemedText>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtnGhost, { borderColor: borderSoft }]}
                onPress={() => setModalEliminar(false)}
                disabled={eliminando}
                activeOpacity={0.75}
              >
                <ThemedText style={[styles.modalBtnGhostText, { color: textColor }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnDanger, eliminando && { opacity: 0.6 }]}
                onPress={handleEliminar}
                disabled={eliminando}
                activeOpacity={0.85}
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

      {/* Modal marcar como pagada */}
      <Modal
        visible={modalPago}
        animationType="fade"
        transparent
        statusBarTranslucent
        onRequestClose={() => !marcandoPagada && setModalPago(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !marcandoPagada && setModalPago(false)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.modalIconWrap, { backgroundColor: '#dcfce7' }]}>
              <Ionicons name="cash-outline" size={28} color="#16a34a" />
            </View>
            <ThemedText style={[styles.modalTitle, { color: textColor }]}>
              Registrar pago
            </ThemedText>
            <ThemedText style={[styles.modalDesc, { color: textMuted }]}>
              Indica la fecha en que se recibió el pago. El pedido pasará a "Facturado".
            </ThemedText>

            <View style={[styles.fechaInputWrap, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
              <Ionicons name="calendar-outline" size={18} color={textMuted as string} />
              <TextInput
                style={[styles.fechaInput, { color: textColor }]}
                value={fechaPago}
                onChangeText={setFechaPago}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={textMuted as string}
              />
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtnGhost, { borderColor: borderSoft }]}
                onPress={() => setModalPago(false)}
                disabled={marcandoPagada}
                activeOpacity={0.75}
              >
                <ThemedText style={[styles.modalBtnGhostText, { color: textColor }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnSuccess, marcandoPagada && { opacity: 0.6 }]}
                onPress={handleMarcarPagada}
                disabled={marcandoPagada}
                activeOpacity={0.85}
              >
                {marcandoPagada ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={18} color="#fff" />
                    <ThemedText style={styles.modalBtnSuccessText}>Confirmar pago</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  /* Estado pill (header right) */
  estadoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    maxWidth: 180,
  },
  estadoDot: { width: 7, height: 7, borderRadius: 4 },
  estadoText: { fontSize: 12, fontWeight: '700' },

  /* Empty / error */
  emptyCard: {
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    gap: 12,
    marginTop: 24,
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { fontSize: 13.5, opacity: 0.85, textAlign: 'center', lineHeight: 19 },

  /* Hero */
  hero: {
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    marginBottom: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 8,
      },
      android: { elevation: 2 },
      default: {},
    }),
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  heroNumero: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  heroDivider: { height: 1, marginBottom: 14 },
  heroBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  heroBottomRight: { alignItems: 'flex-end' },
  heroTotal: { fontSize: 28, fontWeight: '800', letterSpacing: -0.6 },
  heroSecondary: { fontSize: 15, fontWeight: '700' },

  /* Cards */
  card: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    marginBottom: 14,
  },
  cardSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  cardSectionTitle: { fontSize: 14, fontWeight: '700' },
  clienteNombre: { fontSize: 17, fontWeight: '700', marginBottom: 6 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 13, fontWeight: '600' },
  cardDivider: { height: 1, marginVertical: 14 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metaCell: { minWidth: 130, flex: 1 },
  metaLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  metaValue: { fontSize: 14.5, fontWeight: '700' },

  /* Cotizaciones */
  cotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cotIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cotNum: { fontSize: 14, fontWeight: '700' },
  cotTipo: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  cotMonto: { fontSize: 14, fontWeight: '700' },

  /* Tabla detalle */
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 4,
  },
  tablaHeaderText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  tablaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tablaCant: { width: 50, textAlign: 'right', fontSize: 14, fontWeight: '700' },
  tablaSubtotal: { width: 90, textAlign: 'right', fontSize: 14, fontWeight: '700' },
  tablaPU: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  tablaEmpty: { paddingVertical: 18, alignItems: 'center' },
  tablaEmptyText: { fontSize: 13 },

  /* Totales */
  totalesCard: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    marginBottom: 14,
  },
  totalLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  totalLabel: { fontSize: 13.5, fontWeight: '600' },
  totalValue: { fontSize: 14.5, fontWeight: '700' },
  totalLineFinal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    marginTop: 6,
    borderTopWidth: 1,
  },
  totalLabelFinal: { fontSize: 15, fontWeight: '800' },
  totalValueFinal: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },

  /* Errores */
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fee2e2',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 14,
  },
  errorText: { color: '#991b1b', fontSize: 13, fontWeight: '600', flex: 1 },

  /* Footer */
  footer: {
    padding: 12,
    paddingBottom: Platform.OS === 'ios' ? 28 : 14,
    borderTopWidth: 1,
    gap: 10,
  },
  footerRow: { flexDirection: 'row', gap: 10 },
  btnFooter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  btnPrimary: { borderColor: 'transparent' },
  btnSecondary: {},
  btnDangerOutline: { borderColor: '#fecaca', backgroundColor: '#fef2f2' },
  btnFooterText: { fontWeight: '700', fontSize: 14 },
  btnFooterTextPrimary: { fontWeight: '700', fontSize: 15, color: '#fff' },

  /* Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  modalIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6, textAlign: 'center' },
  modalDesc: { fontSize: 13.5, textAlign: 'center', lineHeight: 19, marginBottom: 16 },
  fechaInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    width: '100%',
    marginBottom: 16,
  },
  fechaInput: { flex: 1, fontSize: 15 },
  modalActions: { flexDirection: 'row', gap: 10, width: '100%' },
  modalBtnGhost: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnGhostText: { fontWeight: '700', fontSize: 14 },
  modalBtnDanger: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnDangerText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  modalBtnSuccess: {
    flex: 1.2,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#16a34a',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  modalBtnSuccessText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
