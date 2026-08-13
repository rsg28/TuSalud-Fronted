import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  Modal,
  Pressable,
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
import {
  useSolicitudesVerPreciosDetalle,
  type SolicitudVerPreciosDetalle,
} from '@/hooks/useSolicitudesVerPreciosDetalle';
import { FacturaDetalleOrganizado } from '@/components/facturas/FacturaDetalleOrganizado';
import { useCotizaciones, type PerfilSnapshot } from '@/hooks/useCotizaciones';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import {
  agruparFacturaPorCotizacion,
  agruparFacturaPorPerfil,
  detallesFacturaDesdeSnapshotWizard,
  enriquecerDetallesFactura,
  examenesConocidosDesdeDetalleFactura,
  examenesIdsSoloComplementaria,
  filtrarAdicionalesFacturaDesdePreview,
  fusionarPreviewFacturaLista,
  mapaPreciosFacturaPorExamen,
  reconstruirDetallesFacturaConPerfiles,
  type ModoDetalleFactura,
  type PacienteFacturaVista,
} from '@/lib/facturaOrganizacion';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import type { TipoEmo } from '@/lib/items';
import {
  buildPreviewItemsFromEmpleados,
  enriquecerPacientesConExamenesAdicionales,
} from '@/lib/cotizacionPreview';
import {
  aplicarPreciosPorExamenIdEnSnapshot,
  derivarPacientesVistaDesdeSnapshot,
  derivarPreviewItemsDesdeSnapshot,
  parseSnapshotCotizacionWizard,
  reconstruirSnapshotDesdePedidoPacientes,
} from '@/lib/nuevoPedidoSnapshot';
import type { NuevoPedidoSnapshot } from '@/lib/nuevoPedidoSnapshot';

/** Item de factura enriquecido con su snapshot ya parseado. */
type DetalleConSnapshot = FacturaDetalleItem & {
  examenes_snapshot?: PerfilSnapshot | null;
  examenes_snapshot_json?: string | Record<string, unknown> | null;
};

const TAB_FACTURAS_VENDEDOR = '/(tabs)/ventas-facturas';
const TAB_PAGOS_CLIENTE = '/(tabs)/cliente-pagos';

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

function esMontoNegativo(value: number | null | undefined): boolean {
  const n = Number(value);
  return Number.isFinite(n) && n < 0;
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

  const {
    obtenerFacturaDetalle,
    sincronizarFacturaCotizaciones,
    eliminarFactura,
    enviarFacturaAlCliente,
    actualizarFactura,
    reportarPagoCliente,
  } = useFacturas();
  const { isVendedor, isManager, isCliente } = useUser();
  const { obtenerExamenesPorTipo } = useEmoPerfiles();
  const { obtenerItemsCotizacion, obtenerCotizacion } = useCotizaciones();
  const {
    listar: listarSolicitudesPrecios,
    crear: crearSolicitudPrecios,
    loading: enviandoSolicitudPrecios,
  } = useSolicitudesVerPreciosDetalle();
  /** Solo vendedor/manager confirman el pago (cambian estado). */
  const puedeMarcarPagada = isVendedor || isManager;
  /** Solo vendedor/manager: enviar al cliente. */
  const puedeAccionar = isVendedor || isManager;
  /** Solo manager puede eliminar facturas. */
  const puedeEliminar = isManager;

  const [detalle, setDetalle] = useState<FacturaDetalleApi | null>(null);
  /** Perfiles del detalle que el usuario ya expandió (set de índices del grupo). */
  const [perfilesExpandidos, setPerfilesExpandidos] = useState<Set<number>>(new Set());
  const togglePerfilExpand = useCallback((idx: number) => {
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

  const abrirModalSolicitudPrecios = useCallback(() => {
    setMensajeSolicitudPrecios('');
    setErrorSolicitudPrecios(null);
    setModalSolicitudPrecios(true);
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [marcandoPagada, setMarcandoPagada] = useState(false);
  const [modalEliminar, setModalEliminar] = useState(false);
  const [modalNoEliminarPagada, setModalNoEliminarPagada] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [modalPago, setModalPago] = useState(false);
  const [fechaPago, setFechaPago] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [modoDetalle, setModoDetalle] = useState<ModoDetalleFactura>('PERFILES');
  const [pacientes, setPacientes] = useState<PacienteFacturaVista[]>([]);
  const [loadingPacientes, setLoadingPacientes] = useState(false);
  const [personasExpandidas, setPersonasExpandidas] = useState<Set<number>>(() => new Set());
  const [solicitudPrecios, setSolicitudPrecios] = useState<SolicitudVerPreciosDetalle | null>(null);
  const [modalSolicitudPrecios, setModalSolicitudPrecios] = useState(false);
  const [mensajeSolicitudPrecios, setMensajeSolicitudPrecios] = useState('');
  const [errorSolicitudPrecios, setErrorSolicitudPrecios] = useState<string | null>(null);
  /** Preview derivado del snapshot wizard (Personas / Perfiles / Lista). */
  const [previewWizard, setPreviewWizard] = useState<PreviewCotizacionItem[] | null>(null);
  /** Snapshots de cotizaciones complementarias negativas (ajuste por ausencia). */
  const [snapshotsNegativos, setSnapshotsNegativos] = useState<NuevoPedidoSnapshot[]>([]);

  const recargar = useCallback(async () => {
    if (!facturaId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadingPacientes(true);
    setError(null);
    setPreviewWizard(null);
    setSnapshotsNegativos([]);
    try {
      if (puedeMarcarPagada) {
        try {
          await sincronizarFacturaCotizaciones(facturaId);
        } catch {
          /* continuar con el detalle actual */
        }
      }
      const data = await obtenerFacturaDetalle(facturaId);
      const cots = data.cotizaciones ?? [];
      const itemsPorCotizacion = new Map<number, Awaited<ReturnType<typeof obtenerItemsCotizacion>>>();
      const snapsNegativos: NuevoPedidoSnapshot[] = [];
      await Promise.all(
        cots.map(async (c) => {
          const cotId = Number(c.cotizacion_id ?? c.id);
          if (!Number.isFinite(cotId) || cotId <= 0) return;
          try {
            const items = await obtenerItemsCotizacion(cotId);
            itemsPorCotizacion.set(cotId, items);
          } catch {
            /* snapshots opcionales */
          }
          const esComp = Boolean(c.es_complementaria) || !c.es_principal;
          const totalCot = Number(c.cotizacion_total ?? c.total ?? 0);
          if (esComp && Number.isFinite(totalCot) && totalCot < 0) {
            let snapNeg = parseSnapshotCotizacionWizard(
              (c as { wizard_snapshot_json?: unknown }).wizard_snapshot_json
            );
            if (!snapNeg) {
              try {
                const cotFull = await obtenerCotizacion(cotId);
                snapNeg = parseSnapshotCotizacionWizard(cotFull.wizard_snapshot_json);
              } catch {
                /* sin snapshot */
              }
            }
            if (snapNeg) snapsNegativos.push(snapNeg);
          }
        })
      );
      setSnapshotsNegativos(snapsNegativos);
      let detallesEnriquecidos = enriquecerDetallesFactura(
        data.detalles ?? [],
        itemsPorCotizacion
      );

      const pedidoId = data.factura?.pedido_id;
      if (pedidoId) {
        try {
          const token = await storage.getToken();
          if (token) {
            const pacData = await api.request<{
              pacientes?: Array<
                PacienteFacturaVista & {
                  examenes_snapshot_json?: unknown;
                }
              >;
            }>(`/api/pedidos/${pedidoId}/pacientes-examenes`, { token });
            const listaPacientes = Array.isArray(pacData.pacientes) ? pacData.pacientes : [];
            if (listaPacientes.length === 0) {
              setPacientes([]);
            } else {
              const empresaId =
                data.factura.empresa_id != null ? Number(data.factura.empresa_id) : null;
              const snap = reconstruirSnapshotDesdePedidoPacientes(
                { empresa_id: empresaId, sede_id: null },
                listaPacientes
              );

              const idsComplementaria = examenesIdsSoloComplementaria(detallesEnriquecidos);

              if (snap) {
                const preciosMap = mapaPreciosFacturaPorExamen(detallesEnriquecidos);
                const precios: Record<number, number> = {};
                preciosMap.forEach((v, k) => {
                  precios[k] = v;
                });
                const snapConPrecios = aplicarPreciosPorExamenIdEnSnapshot(snap, precios);
                const previewDesdeSnap = derivarPreviewItemsDesdeSnapshot(snapConPrecios).filter(
                  (p) => !idsComplementaria.has(p.examen_id)
                );
                if (previewDesdeSnap.length > 0) {
                  detallesEnriquecidos = detallesFacturaDesdeSnapshotWizard(
                    detallesEnriquecidos,
                    previewDesdeSnap
                  );
                  setPreviewWizard(previewDesdeSnap);
                }
                setPacientes(derivarPacientesVistaDesdeSnapshot(snap));
              } else {
                setPreviewWizard(null);
                const empleados = listaPacientes.map((pp) => ({
                  examenes_asignados: (pp.examenes ?? [])
                    .map((e) => Number(e.examen_id))
                    .filter((n) => Number.isFinite(n) && n > 0),
                  perfiles_aplicados: (pp.perfiles_aplicados ?? [])
                    .map((p) => ({
                      emo_perfil_id: Number(p.emo_perfil_id),
                      perfil_nombre: String(p.perfil_nombre ?? ''),
                      emo_tipo: (p.emo_tipo ?? 'PREOC') as TipoEmo,
                    }))
                    .filter((p) => Number.isFinite(p.emo_perfil_id) && p.emo_perfil_id > 0),
                  emo_perfil_id: pp.emo_perfil_id ?? null,
                  emo_tipo: (pp.emo_tipo as TipoEmo | null) ?? undefined,
                }));

                const empleadosParaFactura = empleados.map((e) => ({
                  ...e,
                  examenes_asignados: e.examenes_asignados.filter(
                    (id) => !idsComplementaria.has(id)
                  ),
                }));

                if (empleadosParaFactura.some((e) => e.examenes_asignados.length > 0)) {
                  const previewPedido = await buildPreviewItemsFromEmpleados(
                    empleadosParaFactura,
                    examenesConocidosDesdeDetalleFactura(detallesEnriquecidos),
                    obtenerExamenesPorTipo
                  );
                  if (previewPedido.length > 0) {
                    detallesEnriquecidos = reconstruirDetallesFacturaConPerfiles(
                      detallesEnriquecidos,
                      previewPedido
                    );
                  }
                }

                const enrichedPacientes = await enriquecerPacientesConExamenesAdicionales(
                  listaPacientes,
                  obtenerExamenesPorTipo
                );
                setPacientes(enrichedPacientes);
              }
            }
          }
        } catch {
          /* vista factura sin backfill de perfiles */
        }
      }

      setDetalle({ ...data, detalles: detallesEnriquecidos as FacturaDetalleItem[] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al cargar factura');
    } finally {
      setLoading(false);
      setLoadingPacientes(false);
    }
  }, [
    facturaId,
    obtenerFacturaDetalle,
    obtenerItemsCotizacion,
    obtenerCotizacion,
    sincronizarFacturaCotizaciones,
    puedeMarcarPagada,
    obtenerExamenesPorTipo,
  ]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  useEffect(() => {
    if (!detalle?.factura?.pedido_id) {
      setPacientes([]);
      setLoadingPacientes(false);
    }
  }, [detalle?.factura?.pedido_id]);

  const pedidoIdDeFactura = detalle?.factura?.pedido_id ?? null;
  useEffect(() => {
    if (!isCliente || !pedidoIdDeFactura) {
      setSolicitudPrecios(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { solicitudes } = await listarSolicitudesPrecios({
          pedidoId: Number(pedidoIdDeFactura),
        });
        if (cancelled) return;
        setSolicitudPrecios(solicitudes?.[0] ?? null);
      } catch {
        if (!cancelled) setSolicitudPrecios(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isCliente, pedidoIdDeFactura, listarSolicitudesPrecios]);

  const enviarSolicitudPrecios = useCallback(async () => {
    if (!pedidoIdDeFactura) return;
    setErrorSolicitudPrecios(null);
    try {
      const nueva = await crearSolicitudPrecios(
        Number(pedidoIdDeFactura),
        mensajeSolicitudPrecios.trim() || undefined
      );
      setSolicitudPrecios(nueva);
      setModalSolicitudPrecios(false);
      setMensajeSolicitudPrecios('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo enviar la solicitud';
      setErrorSolicitudPrecios(msg);
    }
  }, [pedidoIdDeFactura, mensajeSolicitudPrecios, crearSolicitudPrecios]);

  const irAListaFacturas = useCallback(() => {
    router.replace(isCliente ? TAB_PAGOS_CLIENTE : TAB_FACTURAS_VENDEDOR);
  }, [isCliente]);

  const handleEnviarAlCliente = useCallback(async () => {
    if (!facturaId) return;
    setEnviando(true);
    setErrorAccion(null);
    try {
      await enviarFacturaAlCliente(facturaId);
      irAListaFacturas();
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No pudimos enviar la factura al cliente.');
    } finally {
      setEnviando(false);
    }
  }, [facturaId, enviarFacturaAlCliente, irAListaFacturas]);

  const handleEliminar = useCallback(async () => {
    if (!facturaId) return;
    setEliminando(true);
    setErrorAccion(null);
    try {
      await eliminarFactura(facturaId);
      setModalEliminar(false);
      irAListaFacturas();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/pagada/i.test(msg)) {
        setModalEliminar(false);
        setModalNoEliminarPagada(true);
      } else {
        setErrorAccion(msg || 'No pudimos eliminar la factura.');
      }
      setEliminando(false);
    }
  }, [facturaId, eliminarFactura, irAListaFacturas]);

  const handleConfirmarPago = useCallback(async () => {
    if (!facturaId) return;
    setMarcandoPagada(true);
    setErrorAccion(null);
    try {
      if (isCliente) {
        const res = await reportarPagoCliente(facturaId, { fecha_pago: fechaPago });
        setModalPago(false);
        setDetalle((prev) =>
          prev
            ? {
                ...prev,
                cliente_reporto_pago: true,
                factura: res.factura ?? prev.factura,
              }
            : prev
        );
      } else {
        await actualizarFactura(facturaId, { estado: 'PAGADA', fecha_pago: fechaPago });
        setModalPago(false);
        irAListaFacturas();
      }
    } catch (err) {
      setErrorAccion(
        err instanceof Error
          ? err.message
          : isCliente
            ? 'No pudimos enviar el aviso de pago.'
            : 'No pudimos registrar el pago.'
      );
    } finally {
      setMarcandoPagada(false);
    }
  }, [
    facturaId,
    isCliente,
    reportarPagoCliente,
    actualizarFactura,
    fechaPago,
    irAListaFacturas,
  ]);

  const totales = useMemo(() => {
    const f = detalle?.factura as any;
    const total = Number(f?.total ?? 0);
    const subtotal = Number(f?.subtotal ?? 0);
    const igv = Number(f?.igv ?? 0);
    return { total, subtotal, igv };
  }, [detalle]);

  /**
   * Cliente sin permiso de ver detalle: oculta precios individuales dentro de
   * perfil y de adicionales sueltos. Se puede desbloquear vía solicitud (el
   * flag `cliente_ve_precios_individuales` del pedido lo activa el vendedor).
   * Usar Number === 1 (no Boolean): evita que "0" u otros truthy falsos abran el desglose.
   */
  const puedeVerPreciosIndividuales = !isCliente
    ? true
    : Number((detalle?.factura as { cliente_ve_precios_individuales?: unknown } | undefined)
        ?.cliente_ve_precios_individuales) === 1;

  useEffect(() => {
    if (!puedeVerPreciosIndividuales && modoDetalle !== 'PERFILES' && modoDetalle !== 'PERSONAS') {
      setModoDetalle('PERFILES');
    }
  }, [puedeVerPreciosIndividuales, modoDetalle]);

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
  const detalles = (detalle.detalles ?? []) as DetalleConSnapshot[];

  const { grupos, examenesAdicionales: extrasRaw } = agruparFacturaPorPerfil(detalles);
  const examenesAdicionales = previewWizard
    ? filtrarAdicionalesFacturaDesdePreview(extrasRaw, previewWizard)
    : extrasRaw;
  const gruposCotizacion = agruparFacturaPorCotizacion(detalles, cotizaciones);
  const mapaPreciosExamen = mapaPreciosFacturaPorExamen(detalles);
  const getPrecioExamen = (examenId: number) => mapaPreciosExamen.get(examenId) ?? 0;
  const usarVistaPorGrupos = grupos.length > 0;
  const estadoColors = getEstadoColors(factura.estado);
  const esPagada = factura.estado === 'PAGADA';
  const esPendiente = factura.estado === 'PENDIENTE';
  const clienteReportoPago = Boolean(detalle?.cliente_reporto_pago);
  const puedeNotificarPago = isCliente && esPendiente && !clienteReportoPago;
  const muestraAccionPago = esPendiente && (puedeMarcarPagada || puedeNotificarPago);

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
        muestraAccionPago ? (
        <View style={[styles.footer, { backgroundColor: cardBackground, borderTopColor: borderSoft }]}>
          <TouchableOpacity
            style={[styles.btnFooter, styles.btnPrimary, { backgroundColor: '#16a34a' }]}
            onPress={() => {
              setErrorAccion(null);
              setModalPago(true);
            }}
            activeOpacity={0.85}
            disabled={marcandoPagada || enviando}
          >
            <Ionicons name="cash-outline" size={20} color="#fff" />
            <ThemedText style={styles.btnFooterTextPrimary}>
              {isCliente ? 'Notificar que pagué' : 'Marcar como pagada'}
            </ThemedText>
          </TouchableOpacity>

          {puedeAccionar && !esPagada ? (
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
              {puedeEliminar ? (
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
              ) : null}
            </View>
          ) : null}

          {puedeAccionar && esPagada ? (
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
          ) : null}
        </View>
        ) : puedeAccionar && esPagada ? (
        <View style={[styles.footer, { backgroundColor: cardBackground, borderTopColor: borderSoft }]}>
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
        </View>
        ) : null
      }
    >
      {clienteReportoPago && esPendiente ? (
        <View
          style={[
            styles.avisoPagoBanner,
            {
              backgroundColor: isCliente ? '#eff6ff' : '#fffbeb',
              borderColor: isCliente ? '#bfdbfe' : '#fde68a',
            },
          ]}
        >
          <Ionicons
            name={isCliente ? 'time-outline' : 'alert-circle-outline'}
            size={22}
            color={isCliente ? '#2563eb' : '#d97706'}
          />
          <ThemedText
            style={[
              styles.avisoPagoText,
              { color: isCliente ? '#1e40af' : '#92400e' },
            ]}
          >
            {isCliente
              ? 'Ya notificaste el pago. Tu vendedor lo revisará y confirmará la factura cuando verifique el comprobante.'
              : 'El cliente reportó un pago. Revisa el comprobante y marca la factura como pagada cuando lo confirmes.'}
          </ThemedText>
        </View>
      ) : null}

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
          {cotizaciones.map((c: any, idx: number) => {
            const esComplementaria = Boolean(c.es_complementaria) || !c.es_principal;
            const montoCot = Number(c.monto ?? c.cotizacion_total ?? 0);
            const montoNegativo = esMontoNegativo(montoCot);
            return (
            <View
              key={c.id ?? idx}
              style={[
                styles.cotRow,
                { borderColor: borderSoft },
                idx === cotizaciones.length - 1 && { borderBottomWidth: 0, paddingBottom: 4 },
              ]}
            >
              <View
                style={[
                  styles.cotIcon,
                  {
                    backgroundColor: esComplementaria
                      ? (montoNegativo ? '#fef2f2' : '#f0fdf4')
                      : primaryColor + '14',
                  },
                ]}
              >
                <Ionicons
                  name={esComplementaria ? 'remove-circle-outline' : 'document-text-outline'}
                  size={16}
                  color={esComplementaria ? (montoNegativo ? '#dc2626' : '#16a34a') : primaryColor}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.cotNum, { color: textColor }]} numberOfLines={1}>
                  {c.numero_cotizacion ?? `Cot. ${c.cotizacion_id ?? c.id}`}
                </ThemedText>
                <ThemedText style={[styles.cotTipo, { color: textMuted }]}>
                  {esComplementaria
                    ? montoNegativo
                      ? 'Complementaria (ajuste / descuento)'
                      : 'Complementaria'
                    : 'Principal'}
                </ThemedText>
              </View>
              <ThemedText
                style={[
                  styles.cotMonto,
                  { color: montoNegativo ? '#dc2626' : textColor },
                ]}
              >
                {formatMonto(montoCot)}
              </ThemedText>
            </View>
            );
          })}
        </View>
      ) : null}

      {/* Banner: solicitud de ver detalle de precios individuales (cliente) */}
      {isCliente && !puedeVerPreciosIndividuales ? (
        <View
          style={[
            styles.verPreciosBanner,
            { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' },
          ]}
        >
          <View style={[styles.verPreciosIcon, { backgroundColor: '#dbeafe' }]}>
            <Ionicons
              name={
                solicitudPrecios?.estado === 'PENDIENTE'
                  ? 'hourglass-outline'
                  : solicitudPrecios?.estado === 'RECHAZADA'
                    ? 'close-circle-outline'
                    : 'lock-closed-outline'
              }
              size={18}
              color="#1d4ed8"
            />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={[styles.verPreciosTitle, { color: '#1e3a8a' }]}>
              {solicitudPrecios?.estado === 'PENDIENTE'
                ? 'Solicitud enviada al vendedor'
                : solicitudPrecios?.estado === 'RECHAZADA'
                  ? 'Solicitud rechazada'
                  : 'Solo estás viendo precios por perfil'}
            </ThemedText>
            <ThemedText style={[styles.verPreciosSub, { color: '#1e40af' }]}>
              {solicitudPrecios?.estado === 'PENDIENTE'
                ? 'Tu solicitud para ver el precio de cada examen está en revisión.'
                : solicitudPrecios?.estado === 'RECHAZADA'
                  ? solicitudPrecios.mensaje_rechazo ||
                    'El vendedor rechazó tu solicitud anterior. Puedes enviar otra si lo necesitas.'
                  : 'El precio de cada examen dentro de un perfil no está visible. Si necesitas el desglose, solicita al vendedor que lo habilite.'}
            </ThemedText>
            {solicitudPrecios?.estado !== 'PENDIENTE' ? (
              <TouchableOpacity
                style={[styles.verPreciosBtn, { backgroundColor: '#1d4ed8' }]}
                onPress={abrirModalSolicitudPrecios}
                activeOpacity={0.85}
              >
                <Ionicons name="paper-plane-outline" size={14} color="#fff" />
                <ThemedText style={styles.verPreciosBtnText}>
                  {solicitudPrecios?.estado === 'RECHAZADA'
                    ? 'Volver a solicitar'
                    : 'Solicitar ver desglose'}
                </ThemedText>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}

      <FacturaDetalleOrganizado
        detalles={detalles}
        modoDetalle={modoDetalle}
        onModoDetalleChange={setModoDetalle}
        grupos={grupos}
        examenesAdicionales={examenesAdicionales}
        gruposCotizacion={gruposCotizacion}
        usarVistaPorGrupos={usarVistaPorGrupos}
        perfilesExpandidos={perfilesExpandidos}
        onTogglePerfil={togglePerfilExpand}
        personasExpandidas={personasExpandidas}
        onTogglePersona={togglePersonaExpand}
        pacientes={pacientes}
        loadingPacientes={loadingPacientes}
        getPrecioExamen={puedeVerPreciosIndividuales ? getPrecioExamen : undefined}
        previewItemsWizard={previewWizard}
        snapshotsNegativos={snapshotsNegativos}
        mostrarPreciosIndividuales={puedeVerPreciosIndividuales}
      />

      {/* Totales */}
      <View
        style={[
          styles.totalesCard,
          { backgroundColor: cardBackground, borderColor: borderSoft },
        ]}
      >
        <View style={styles.totalLine}>
          <ThemedText style={[styles.totalLabel, { color: textMuted }]}>Subtotal</ThemedText>
          <ThemedText
            style={[
              styles.totalValue,
              { color: esMontoNegativo(totales.subtotal) ? '#dc2626' : textColor },
            ]}
          >
            {formatMonto(totales.subtotal)}
          </ThemedText>
        </View>
        <View style={styles.totalLine}>
          <ThemedText style={[styles.totalLabel, { color: textMuted }]}>IGV (18%)</ThemedText>
          <ThemedText
            style={[
              styles.totalValue,
              { color: esMontoNegativo(totales.igv) ? '#dc2626' : textColor },
            ]}
          >
            {formatMonto(totales.igv)}
          </ThemedText>
        </View>
        <View style={[styles.totalLineFinal, { borderTopColor: borderSoft }]}>
          <ThemedText style={[styles.totalLabelFinal, { color: textColor }]}>Total</ThemedText>
          <ThemedText
            style={[
              styles.totalValueFinal,
              { color: esMontoNegativo(totales.total) ? '#dc2626' : primaryColor },
            ]}
          >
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

      <Modal
        visible={modalNoEliminarPagada}
        animationType="fade"
        transparent
        statusBarTranslucent
        onRequestClose={() => setModalNoEliminarPagada(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setModalNoEliminarPagada(false)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.modalIconWrap, { backgroundColor: '#fef3c7' }]}>
              <Ionicons name="lock-closed-outline" size={28} color="#b45309" />
            </View>
            <ThemedText style={[styles.modalTitle, { color: textColor }]}>
              No se puede eliminar
            </ThemedText>
            <ThemedText style={[styles.modalDesc, { color: textMuted }]}>
              Esta factura ya fue pagada y no puede eliminarse.
            </ThemedText>
            <TouchableOpacity
              style={[styles.modalBtnSuccess, { backgroundColor: primaryColor }]}
              onPress={() => setModalNoEliminarPagada(false)}
              activeOpacity={0.85}
            >
              <ThemedText style={styles.modalBtnSuccessText}>Entendido</ThemedText>
            </TouchableOpacity>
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
              {isCliente ? 'Notificar pago' : 'Registrar pago'}
            </ThemedText>
            <ThemedText style={[styles.modalDesc, { color: textMuted }]}>
              {isCliente
                ? 'Esto no marca la factura como pagada. Solo avisará a tu vendedor para que revise y confirme el pago.'
                : 'Indica la fecha en que se recibió el pago. El pedido pasará a "Facturado".'}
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
                onPress={handleConfirmarPago}
                disabled={marcandoPagada}
                activeOpacity={0.85}
              >
                {marcandoPagada ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={18} color="#fff" />
                    <ThemedText style={styles.modalBtnSuccessText}>
                      {isCliente ? 'Enviar aviso' : 'Confirmar pago'}
                    </ThemedText>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: solicitar ver detalle de precios */}
      <Modal visible={modalSolicitudPrecios} animationType="fade" transparent statusBarTranslucent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => (enviandoSolicitudPrecios ? undefined : setModalSolicitudPrecios(false))}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={[styles.modalTitle, { color: textColor }]}>
              Solicitar ver desglose de precios
            </ThemedText>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted }]}>
              Envía al vendedor un pedido para ver el precio individual de cada examen. Cuando lo apruebe, los precios se desbloquearán en esta factura y en las cotizaciones del pedido.
            </ThemedText>

            <ThemedText style={[styles.metaLabel, { color: textMuted, marginBottom: 6 }]}>
              Mensaje al vendedor (opcional)
            </ThemedText>
            <View
              style={[
                styles.fechaInputWrap,
                {
                  borderColor: borderSoft,
                  backgroundColor: surfaceSubtle,
                  alignItems: 'flex-start',
                  minHeight: 90,
                },
              ]}
            >
              <TextInput
                style={[styles.fechaInput, { color: textColor, textAlignVertical: 'top' }]}
                value={mensajeSolicitudPrecios}
                onChangeText={setMensajeSolicitudPrecios}
                placeholder="Ej. Necesito revisar el desglose para nuestro presupuesto interno."
                placeholderTextColor={textMuted as string}
                multiline
                maxLength={2000}
              />
            </View>

            {errorSolicitudPrecios ? (
              <ThemedText style={{ color: '#dc2626', fontSize: 12, marginTop: 6 }}>
                {errorSolicitudPrecios}
              </ThemedText>
            ) : null}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtnGhost, { borderColor: borderSoft }]}
                onPress={() => setModalSolicitudPrecios(false)}
                disabled={enviandoSolicitudPrecios}
                activeOpacity={0.75}
              >
                <ThemedText style={[styles.modalBtnGhostText, { color: textColor }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtnSuccess,
                  { backgroundColor: '#1d4ed8' },
                  enviandoSolicitudPrecios && { opacity: 0.6 },
                ]}
                onPress={enviarSolicitudPrecios}
                disabled={enviandoSolicitudPrecios}
                activeOpacity={0.85}
              >
                {enviandoSolicitudPrecios ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="paper-plane-outline" size={16} color="#fff" />
                    <ThemedText style={styles.modalBtnSuccessText}>Enviar solicitud</ThemedText>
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
  avisoPagoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  avisoPagoText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '500' },

  /* Banner «solo estás viendo precios por perfil» */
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
  complementariaLineBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 6,
  },
  complementariaLineBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.2 },
  tablaPU: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  tablaEmpty: { paddingVertical: 18, alignItems: 'center' },
  tablaEmptyText: { fontSize: 13 },

  /* Perfil acordeón (mismo patrón que ver-cotizacion-cliente) */
  perfilCard: {
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 10,
    overflow: 'hidden',
  },
  perfilHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
  },
  perfilNum: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilNumText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  perfilHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 4,
  },
  perfilNombre: { fontSize: 14.5, fontWeight: '800', flexShrink: 1 },
  perfilTipoChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  perfilTipoChipText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.3 },
  perfilMeta: { fontSize: 12, fontWeight: '600' },
  perfilRight: { alignItems: 'flex-end', gap: 4, minWidth: 90 },
  perfilSubtotal: { fontSize: 14, fontWeight: '800' },
  perfilChev: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  perfilPanel: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  perfilPanelHint: {
    fontSize: 11.5,
    fontWeight: '600',
    fontStyle: 'italic',
    marginBottom: 6,
  },
  examCat: { marginTop: 6 },
  examCatLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  examLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  examDot: { width: 6, height: 6, borderRadius: 3 },
  examName: { flex: 1, fontSize: 13, fontWeight: '500' },
  examMoney: { fontSize: 12.5, fontWeight: '700', minWidth: 70, textAlign: 'right' },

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
  footerRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  btnFooter: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 12,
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
