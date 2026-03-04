import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, TouchableOpacity, ScrollView, ActivityIndicator, Modal, Pressable, TextInput } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useUser } from '@/contexts/UserContext';
import { usePedidos } from '@/hooks/usePedidos';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useSolicitudesAgregar, type SolicitudAgregar } from '@/hooks/useSolicitudesAgregar';
import type { PedidoDetail, HistorialItem } from '@/hooks/usePedidos';
import type { EstadoPedido } from '@/constants/ventasData';
import { getLabelEstadoPedido } from '@/utils/estadoPedido';

// Orden de estados del pedido (para historial/visual)
const ESTADOS_PEDIDO_ORDER: EstadoPedido[] = [
  'PENDIENTE',
  'ESPERA_COTIZACION',
  'LISTO_PARA_COTIZACION',
  'FALTA_APROBAR_COTIZACION',
  'COTIZACION_APROBADA',
  'COTIZACION_RECHAZADA',
  'FALTA_PAGO_FACTURA',
  'FACTURADO',
  'COMPLETADO',
  'CANCELADO',
];

function formatFecha(iso?: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

export default function DetallePedidoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { obtenerPedido } = usePedidos();
  const {
    setPedidoIdParaCotizar,
    setPedidoIdParaFacturar,
    setCotizacionesFiltroDesdePedido,
    cotizaciones,
  } = useVentasContext();
  const { isCliente, isManager, isVendedor } = useUser();
  const isDesktop = useIsDesktop();

  const pedidoId = id ? parseInt(id, 10) : null;
  const [pedidoDetail, setPedidoDetail] = useState<PedidoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { listarPorPedido, actualizarEstado } = useSolicitudesAgregar();
  const [solicitudes, setSolicitudes] = useState<SolicitudAgregar[]>([]);
  const [modalSolicitudMsg, setModalSolicitudMsg] = useState<{ solicitud: SolicitudAgregar; texto: string } | null>(null);
  const [rechazarSolicitud, setRechazarSolicitud] = useState<SolicitudAgregar | null>(null);
  const [mensajeRechazo, setMensajeRechazo] = useState('');
  const [actualizandoEstado, setActualizandoEstado] = useState(false);

  const recargarSolicitudes = useCallback(() => {
    if (pedidoId) {
      listarPorPedido(pedidoId).then((r) => setSolicitudes(r.solicitudes ?? [])).catch(() => setSolicitudes([]));
    }
  }, [pedidoId, listarPorPedido]);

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
    return () => { cancelled = true; };
  }, [pedidoId, obtenerPedido]);

  useEffect(() => {
    if (pedidoId && pedidoDetail) recargarSolicitudes();
  }, [pedidoId, pedidoDetail, recargarSolicitudes]);

  useFocusEffect(
    useCallback(() => {
      if (pedidoId) recargarSolicitudes();
    }, [pedidoId, recargarSolicitudes])
  );

  const pedido = useMemo(() => {
    if (!pedidoDetail) return null;
    const examenes = (pedidoDetail.examenes ?? []).map((e: any) => ({
      id: e.id ?? e.examen_id,
      nombre: e.examen_nombre ?? e.nombre_examen ?? `Examen ${e.examen_id}`,
      cantidad: Number(e.cantidad) || 0,
      precio_base: Number(e.precio_base) || 0,
    }));
    return {
      ...pedidoDetail,
      cotizacion_id: pedidoDetail.cotizacion_principal_id ?? (pedidoDetail as any).cotizacion_id,
      examenes,
    };
  }, [pedidoDetail]);

  const historial = useMemo(() => {
    const raw = pedidoDetail?.historial ?? [];
    return raw.map((h: HistorialItem) => ({
      id: h.id,
      descripcion: h.descripcion,
      usuario: h.usuario_nombre ?? (h as any).usuario,
      valor_anterior: h.valor_anterior,
      valor_nuevo: h.valor_nuevo,
      atendidos: h.atendidos,
      no_atendidos: h.no_atendidos,
      fecha: formatFecha(h.created_at),
    }));
  }, [pedidoDetail?.historial]);

  const cotizacionBase = useMemo(() => {
    const cots = (pedidoDetail as any)?.cotizaciones ?? [];
    return Array.isArray(cots) ? cots.find((c: any) => !c.es_complementaria) ?? null : null;
  }, [pedidoDetail]);

  const cotizacionesDelPedido = useMemo(() => {
    const cots = (pedidoDetail as any)?.cotizaciones ?? [];
    return Array.isArray(cots) ? cots : [];
  }, [pedidoDetail]);

  const tieneSolicitudesAprobadasNoCubiertas = useMemo(() => {
    if (!cotizacionBase) return false;
    const fechaBase = (cotizacionBase as any).fecha;
    if (!fechaBase) return false;
    const baseMs = new Date(fechaBase as string).getTime();
    return solicitudes.some(
      (s) =>
        s.estado === 'APROBADA' &&
        s.fecha_revision &&
        new Date(s.fecha_revision as string).getTime() > baseMs
    );
  }, [cotizacionBase, solicitudes]);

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

  const handleCrearComplementariaDesdePedido = () => {
    if (!pedido || !cotizacionBase) return;
    router.push({
      pathname: '/nueva-cotizacion',
      params: {
        pedidoId: String(pedido.id),
        cotizacionBaseId: String(cotizacionBase.id),
      },
    });
  };

  if (loading && !pedidoDetail) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="title" style={styles.title}>Cargando...</ThemedText>
        </View>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando pedido</ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (error && !pedidoDetail) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
        </View>
        <View style={styles.loadingWrap}>
          <Ionicons name="alert-circle-outline" size={48} color={primaryColor} />
          <ThemedText style={styles.error}>{error}</ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (!pedido) {
    return (
      <ThemedView style={styles.container}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText style={styles.error}>Pedido no encontrado</ThemedText>
      </ThemedView>
    );
  }

  // Mostrar acción si falta generar (o regenerar) cotización
  const necesitaCotizacion =
    !pedido.cotizacion_id ||
    pedido.estado === 'PENDIENTE' ||
    pedido.estado === 'ESPERA_COTIZACION' ||
    pedido.estado === 'COTIZACION_RECHAZADA';
  // Mostrar acción si falta generar factura (cuando la cotización ya fue aprobada)
  const necesitaFactura =
    (pedido.estado === 'COTIZACION_APROBADA' || pedido.estado === 'FALTA_PAGO_FACTURA') &&
    !pedido.factura_id;

  const puedeAgregarExamenesAdicionales =
    !!pedido.cotizacion_id &&
    (pedido.estado === 'COTIZACION_APROBADA' || pedido.estado === 'FALTA_PAGO_FACTURA' || pedido.estado === 'FACTURADO' || pedido.estado === 'COMPLETADO');
  const handleGenerarCotizacion = () => {
    router.push({ pathname: '/nueva-cotizacion', params: { pedidoId: String(pedido.id) } });
  };

  const handleIrAFacturas = () => {
    setPedidoIdParaFacturar(pedido.id);
    router.push('/nueva-factura');
  };

  const handleAgregarExamenesAdicionales = () => {
    if (!cotizacionBase) return;
    router.push({
      pathname: '/agregar-examenes-adicionales',
      params: {
        pedidoId: String(pedido.id),
        cotizacionBaseId: String(cotizacionBase.id),
        ...(isCliente ? { desdeCliente: '1' } : {}),
      },
    });
  };

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          {pedido.numero_pedido}
        </ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Datos del pedido (empresa, sede, vendedor, fecha) */}
        <View style={[styles.section, { borderColor: primaryColor + '30' }]}>
          <ThemedText style={styles.sectionTitle}>Datos del pedido</ThemedText>
          <View style={styles.datoRow}>
            <ThemedText style={styles.datoLabel}>Empresa</ThemedText>
            <ThemedText style={styles.datoValor}>{(pedido as any).empresa_nombre ?? '—'}</ThemedText>
          </View>
          <View style={styles.datoRow}>
            <ThemedText style={styles.datoLabel}>Sede</ThemedText>
            <ThemedText style={styles.datoValor}>{(pedido as any).sede_nombre ?? '—'}</ThemedText>
          </View>
          {(pedido as any).vendedor_nombre && (
            <View style={styles.datoRow}>
              <ThemedText style={styles.datoLabel}>Vendedor</ThemedText>
              <ThemedText style={styles.datoValor}>{(pedido as any).vendedor_nombre}</ThemedText>
            </View>
          )}
          <View style={styles.datoRow}>
            <ThemedText style={styles.datoLabel}>Fecha de creación</ThemedText>
            <ThemedText style={styles.datoValor}>{formatFecha((pedido as any).fecha_creacion ?? (pedido as any).created_at)}</ThemedText>
          </View>
        </View>

        {/* Estado del pedido: solo el estado actual (valores de la base de datos) */}
        <View style={[styles.section, { borderColor: primaryColor + '30' }]}>
          <ThemedText style={styles.sectionTitle}>Estado del pedido</ThemedText>
          <View style={styles.estadoActualRow}>
            <View
              style={[
                styles.estadoActualDot,
                {
                  backgroundColor:
                    pedido.estado === 'CANCELADO'
                      ? '#999'
                      : pedido.estado === 'COTIZACION_RECHAZADA'
                        ? '#dc2626'
                        : primaryColor,
                },
              ]}
            />
            <ThemedText
              style={[
                styles.estadoActualLabel,
                {
                  color:
                    pedido.estado === 'CANCELADO'
                      ? '#666'
                      : pedido.estado === 'COTIZACION_RECHAZADA'
                        ? '#dc2626'
                        : primaryColor,
                },
              ]}
            >
              {getLabelEstadoPedido(pedido)}
            </ThemedText>
          </View>
        </View>

        {/* Lista de cotizaciones del pedido (principal + complementarias) — solo para vendedor/manager */}
        {!isCliente && cotizacionesDelPedido.length > 0 && (
          <View style={[styles.section, { borderColor: primaryColor + '30' }]}>
            <ThemedText style={styles.sectionTitle}>Cotizaciones</ThemedText>
            {tieneSolicitudesAprobadasNoCubiertas && cotizacionBase && (
              <View style={[styles.cotizacionAlert, { borderColor: primaryColor + '30', backgroundColor: primaryColor + '08' }]}>
                <ThemedText style={styles.cotizacionAlertText}>
                  Hay solicitudes de agregar exámenes aprobadas para este pedido.
                </ThemedText>
                <TouchableOpacity
                  style={[styles.cotizacionAlertBtn, { borderColor: primaryColor }]}
                  onPress={handleCrearComplementariaDesdePedido}
                  activeOpacity={0.8}
                >
                  <Ionicons name="add-circle-outline" size={18} color={primaryColor} />
                  <ThemedText style={[styles.cotizacionAlertBtnText, { color: primaryColor }]} numberOfLines={1}>
                    Crear cotización complementaria
                  </ThemedText>
                </TouchableOpacity>
              </View>
            )}
            {cotizacionesDelPedido.map((c: any) => (
              <TouchableOpacity
                key={c.id}
                style={[styles.cotizacionRow, { borderColor: primaryColor + '20' }]}
                onPress={() =>
                  router.push({
                    pathname: isCliente ? '/ver-cotizacion-cliente' : '/ver-cotizacion',
                    params: { cotizacionId: String(c.id) },
                  })
                }
                activeOpacity={0.7}
              >
                <ThemedText style={[styles.cotizacionRowNumero, { color: primaryColor }]} numberOfLines={1}>
                  {c.numero_cotizacion}
                </ThemedText>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Generar cotización si no tiene cotización, o si la cotización fue rechazada (crear nueva) */}
        {pedido.estado !== 'CANCELADO' && !isCliente && (necesitaCotizacion || necesitaFactura) && (
          <View style={styles.actions}>
            {necesitaCotizacion && (cotizacionesDelPedido.length === 0 || pedido.estado === 'COTIZACION_RECHAZADA') && (
              <TouchableOpacity
                style={[styles.btnAction, { backgroundColor: primaryColor }]}
                onPress={handleGenerarCotizacion}
              >
                <Ionicons name="document-text-outline" size={22} color="#fff" />
                <ThemedText style={styles.btnActionText}>
                  {pedido.estado === 'COTIZACION_RECHAZADA' ? 'Crear nueva cotización' : 'Generar cotización'}
                </ThemedText>
              </TouchableOpacity>
            )}
            {necesitaFactura && (
              <TouchableOpacity
                style={[styles.btnAction, { backgroundColor: primaryColor }]}
                onPress={handleIrAFacturas}
              >
                <Ionicons name="receipt-outline" size={22} color="#fff" />
                <ThemedText style={styles.btnActionText}>Ir a Facturas</ThemedText>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Agregar exámenes adicionales: solo cliente cuando hay cotización aprobada */}
        {isCliente && puedeAgregarExamenesAdicionales && cotizacionBase && (
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.btnAction, styles.btnActionSecondary, { borderColor: primaryColor }]}
              onPress={handleAgregarExamenesAdicionales}
            >
              <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
              <ThemedText style={[styles.btnActionTextSecondary, { color: primaryColor }]}>
                Agregar exámenes adicionales
              </ThemedText>
            </TouchableOpacity>
          </View>
        )}

        {/* Composición del pedido */}
        <View style={[styles.section, { borderColor: primaryColor + '30' }]}>
          <ThemedText style={styles.sectionTitle}>Composición del pedido</ThemedText>
          <View style={styles.composicionRow}>
            <Ionicons name="people-outline" size={20} color={primaryColor} />
            <ThemedText style={styles.composicionText}>
              {pedido.total_empleados ?? (pedido as any).pacientes?.length ?? 0} empleados
            </ThemedText>
          </View>
          <View style={styles.composicionRow}>
            <Ionicons name="document-text-outline" size={20} color={primaryColor} />
            <ThemedText style={styles.composicionText}>
              {(pedido.examenes ?? []).reduce((sum: number, e: any) => sum + (Number(e.cantidad) || 0), 0)} exámenes
            </ThemedText>
          </View>
          <TouchableOpacity
            style={[styles.btnVerPacientesExamenes, { borderColor: primaryColor, backgroundColor: primaryColor + '12' }]}
            onPress={() => router.push({ pathname: '/pacientes-examenes-pedido', params: { id: String(pedido.id) } })}
            activeOpacity={0.8}
          >
            <Ionicons name="people" size={22} color={primaryColor} />
            <ThemedText style={[styles.btnVerPacientesExamenesText, { color: primaryColor }]}>
              Ver pacientes y exámenes por persona
            </ThemedText>
            <Ionicons name="chevron-forward" size={20} color={primaryColor} />
          </TouchableOpacity>
        </View>

        {/* Solicitudes del cliente */}
        <View style={[styles.section, { borderColor: primaryColor + '30' }]}>
          <ThemedText style={styles.sectionTitle}>Solicitudes del cliente</ThemedText>
          {isCliente && pedido && pedido.estado !== 'CANCELADO' && (() => {
            const tieneSolicitudPendiente = solicitudes.some((s) => s.estado === 'PENDIENTE');
            return (
              <TouchableOpacity
                style={[
                  styles.btnSolicitarAgregar,
                  { borderColor: primaryColor, backgroundColor: primaryColor + '12' },
                  tieneSolicitudPendiente && styles.btnSolicitarAgregarDisabled,
                ]}
                onPress={tieneSolicitudPendiente ? undefined : () => router.push({ pathname: '/solicitar-agregar-examenes', params: { id: String(pedido.id) } })}
                activeOpacity={0.8}
                disabled={tieneSolicitudPendiente}
              >
                <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
                <ThemedText style={[styles.btnSolicitarAgregarText, { color: primaryColor }]}>
                  {tieneSolicitudPendiente ? 'Hay una solicitud pendiente' : 'Solicitar agregar exámenes'}
                </ThemedText>
              </TouchableOpacity>
            );
          })()}
          {solicitudes.length === 0 ? (
            <ThemedText style={styles.emptyHistorial}>Sin solicitudes</ThemedText>
          ) : (
            solicitudesOrdenadas.map((sol, idx) => {
              const iconName: keyof typeof Ionicons.glyphMap =
                sol.estado === 'PENDIENTE'
                  ? 'time-outline'
                  : sol.estado === 'APROBADA'
                    ? 'checkmark-circle'
                    : 'close-circle';
              const iconColor =
                sol.estado === 'PENDIENTE' ? '#f59e0b' : sol.estado === 'APROBADA' ? '#16a34a' : '#dc2626';
              const textoPopup =
                sol.estado === 'RECHAZADA'
                  ? sol.mensaje_rechazo || 'Sin motivo indicado'
                  : sol.estado === 'PENDIENTE' && sol.mensaje_cliente
                    ? sol.mensaje_cliente
                    : sol.estado === 'PENDIENTE'
                      ? 'Sin mensaje'
                      : 'Aprobada';
              return (
                <View key={sol.id} style={styles.solicitudRow}>
                  <View style={[styles.solicitudIconWrap, { backgroundColor: iconColor + '20' }]}>
                    <Ionicons name={iconName} size={22} color={iconColor} />
                  </View>
                  <View style={styles.solicitudInfo}>
                    <ThemedText style={styles.solicitudId}>Solicitud #{idx + 1}</ThemedText>
                    <ThemedText style={styles.solicitudFecha}>
                      {formatFecha(sol.fecha_solicitud)}
                    </ThemedText>
                  </View>
                  <TouchableOpacity
                    style={[styles.solicitudMsgBtn, { backgroundColor: primaryColor + '18' }]}
                    onPress={() => setModalSolicitudMsg({ solicitud: sol, texto: textoPopup })}
                  >
                    <Ionicons name="chatbox-ellipses-outline" size={20} color={primaryColor} />
                  </TouchableOpacity>
                  {(isVendedor || isManager) && sol.estado === 'PENDIENTE' && (
                    <View style={styles.solicitudActions}>
                  <TouchableOpacity
                    style={[styles.solicitudActionBtn, { backgroundColor: '#16a34a' }]}
                    onPress={async () => {
                      setActualizandoEstado(true);
                      try {
                        await actualizarEstado(sol.id, 'APROBADA');
                        recargarSolicitudes();
                        if (pedidoId) {
                          obtenerPedido(pedidoId)
                            .then((data) => setPedidoDetail(data))
                            .catch(() => {});
                        }
                      } finally {
                        setActualizandoEstado(false);
                      }
                    }}
                    disabled={actualizandoEstado}
                  >
                        <Ionicons name="checkmark" size={18} color="#fff" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.solicitudActionBtn, { backgroundColor: '#dc2626' }]}
                        onPress={() => {
                          setRechazarSolicitud(sol);
                          setMensajeRechazo('');
                        }}
                      >
                        <Ionicons name="close" size={18} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>

        {/* Historial */}
        <View style={[styles.section, { borderColor: primaryColor + '30' }]}>
          <ThemedText style={styles.sectionTitle}>Historial</ThemedText>
          {historial.length === 0 ? (
            <ThemedText style={styles.emptyHistorial}>Sin eventos aún</ThemedText>
          ) : (
            historial.map((h) => (
              <View key={h.id} style={styles.historialItem}>
                <View style={[styles.historialDot, { backgroundColor: primaryColor }]} />
                <View style={styles.historialContent}>
                  <ThemedText style={styles.historialDesc}>{h.descripcion}</ThemedText>
                  {h.usuario && (
                    <ThemedText style={styles.historialUsuario}>— {h.usuario}</ThemedText>
                  )}
                  {h.valor_anterior != null && h.valor_nuevo != null && (
                    <ThemedText style={styles.historialValor}>
                      S/ {h.valor_anterior} → S/ {h.valor_nuevo}
                    </ThemedText>
                  )}
                  {h.atendidos != null && h.no_atendidos != null && (
                    <ThemedText style={styles.historialValor}>
                      Atendidos: {h.atendidos}, No atendidos: {h.no_atendidos}
                    </ThemedText>
                  )}
                  <ThemedText style={styles.historialFecha}>{h.fecha}</ThemedText>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <Modal visible={!!modalSolicitudMsg} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalSolicitudMsg(null)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>
              {modalSolicitudMsg?.solicitud.estado === 'RECHAZADA' ? 'Motivo de rechazo' : 'Mensaje'}
            </ThemedText>
            <ThemedText style={styles.modalBody}>{modalSolicitudMsg?.texto}</ThemedText>
            <TouchableOpacity style={[styles.modalCerrar, { backgroundColor: primaryColor }]} onPress={() => setModalSolicitudMsg(null)}>
              <ThemedText style={styles.modalCerrarText}>Cerrar</ThemedText>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={!!rechazarSolicitud} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => !actualizandoEstado && setRechazarSolicitud(null)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={styles.modalTitle}>Rechazar solicitud</ThemedText>
            <ThemedText style={styles.modalSubtitle}>Indique el motivo (el cliente lo verá):</ThemedText>
            <TextInput
              style={[styles.modalInput, { borderColor: primaryColor + '50' }]}
              placeholder="Motivo de rechazo"
              placeholderTextColor="#999"
              value={mensajeRechazo}
              onChangeText={setMensajeRechazo}
              multiline
              numberOfLines={3}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setRechazarSolicitud(null)} disabled={actualizandoEstado}>
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnRechazar, { backgroundColor: '#dc2626' }]}
                onPress={async () => {
                  if (!rechazarSolicitud || !mensajeRechazo.trim()) return;
                  setActualizandoEstado(true);
                  try {
                    await actualizarEstado(rechazarSolicitud.id, 'RECHAZADA', mensajeRechazo.trim());
                    setRechazarSolicitud(null);
                    setMensajeRechazo('');
                    recargarSolicitudes();
                  } finally {
                    setActualizandoEstado(false);
                  }
                }}
                disabled={actualizandoEstado || !mensajeRechazo.trim()}
              >
                <ThemedText style={styles.modalBtnRechazarText}>Rechazar</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: {
    flex: 1,
  },
  innerDesktop: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 16,
    gap: 12,
  },
  backBtn: { padding: 4 },
  title: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 40, gap: 24 },
  section: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 16 },
  cotizacionAlert: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  cotizacionAlertText: {
    fontSize: 13,
    opacity: 0.9,
  },
  cotizacionAlertBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  cotizacionAlertBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  cotizacionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 10,
    marginBottom: 8,
  },
  cotizacionRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  cotizacionRowNumero: { fontSize: 15, fontWeight: '600' },
  badgeComplementaria: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  badgeComplementariaText: { fontSize: 11, fontWeight: '600' },
  cotizacionRowEstado: { fontSize: 13, opacity: 0.85, marginRight: 8 },
  estadoActualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  estadoActualDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  estadoActualLabel: { fontSize: 16, fontWeight: '600' },
  datoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  datoLabel: { fontSize: 14, opacity: 0.8 },
  datoValor: { fontSize: 14, fontWeight: '600', flex: 1, marginLeft: 12, textAlign: 'right' },
  alertaCliente: {
    borderRadius: 12,
    padding: 16,
    borderWidth: 1.5,
  },
  alertaClienteHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  alertaClienteIcono: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  alertaClienteContenido: { flex: 1 },
  alertaClienteTitulo: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  alertaClienteDesc: {
    fontSize: 14,
    opacity: 0.85,
    lineHeight: 20,
  },
  btnIrCotizaciones: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnIrCotizacionesText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 15,
  },
  actions: { gap: 12 },
  btnAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: 12,
  },
  btnActionText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  btnActionSecondary: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
  },
  btnActionTextSecondary: { fontWeight: '600', fontSize: 16 },
  composicionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  composicionText: { fontSize: 15, fontWeight: '600' },
  examenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  examenNombre: { fontSize: 14, flex: 1 },
  examenCantidad: { fontSize: 14, opacity: 0.8, marginRight: 12 },
  examenPrecio: { fontSize: 14, fontWeight: '600' },
  btnVerPacientesExamenes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    marginTop: 16,
  },
  btnVerPacientesExamenesText: { fontSize: 15, fontWeight: '600' },
  historialNotaCliente: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 16,
  },
  historialNotaClienteText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
  },
  historialItem: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  historialDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
    marginRight: 12,
  },
  historialContent: { flex: 1 },
  historialDesc: { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  historialUsuario: { fontSize: 12, opacity: 0.7, marginBottom: 2 },
  historialValor: { fontSize: 12, opacity: 0.8, marginBottom: 2 },
  historialFecha: { fontSize: 11, opacity: 0.5 },
  emptyHistorial: { fontSize: 14, opacity: 0.6, fontStyle: 'italic' },
  btnSolicitarAgregar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 16,
  },
  btnSolicitarAgregarDisabled: { opacity: 0.5 },
  btnSolicitarAgregarText: { fontSize: 15, fontWeight: '600' },
  solicitudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
    gap: 12,
  },
  solicitudIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  solicitudInfo: { flex: 1 },
  solicitudId: { fontSize: 14, fontWeight: '600', marginBottom: 2 },
  solicitudFecha: { fontSize: 12, opacity: 0.7 },
  solicitudMsgBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  solicitudActions: { flexDirection: 'row', gap: 8 },
  solicitudActionBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    width: '100%',
    maxWidth: 360,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },
  modalBody: { fontSize: 14, opacity: 0.9, lineHeight: 22, marginBottom: 20 },
  modalCerrar: { paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  modalCerrarText: { color: '#fff', fontWeight: '600' },
  modalSubtitle: { fontSize: 14, opacity: 0.8, marginBottom: 12 },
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
  error: { fontSize: 16, padding: 20 },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 60,
  },
  loadingText: { fontSize: 15, opacity: 0.8 },
});
