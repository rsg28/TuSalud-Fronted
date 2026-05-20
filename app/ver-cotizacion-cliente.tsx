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
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { useCotizaciones, type CotizacionItem, type PerfilSnapshot } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

const ESTADOS_PENDIENTES_CLIENTE = ['ENVIADA_AL_CLIENTE'];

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

export default function VerCotizacionClienteScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;
  const colorScheme = useColorScheme() ?? 'light';
  const isDark = colorScheme === 'dark';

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

  const [cotizacion, setCotizacion] = useState<Awaited<ReturnType<typeof obtenerCotizacion>> | null>(null);
  const [items, setItems] = useState<CotizacionItem[]>([]);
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
  const initialLoadDone = useRef(false);

  const cargarTodo = useCallback(async () => {
    if (!cotizacionId) { setLoading(false); return; }
    setLoading(true);
    setLoadError(null);
    try {
      const [cot, itemsApi] = await Promise.all([
        obtenerCotizacion(cotizacionId),
        obtenerItemsCotizacion(cotizacionId),
      ]);
      setCotizacion(cot);
      setItems(itemsApi);
      if (cot.pedido_id) {
        const ped = await obtenerPedido(cot.pedido_id);
        setPedidoNumero(ped?.numero_pedido ?? null);
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Error al cargar');
    } finally {
      setLoading(false);
    }
  }, [cotizacionId, obtenerCotizacion, obtenerItemsCotizacion, obtenerPedido]);

  useEffect(() => {
    initialLoadDone.current = false;
    cargarTodo().then(() => { initialLoadDone.current = true; });
  }, [cargarTodo]);

  useFocusEffect(useCallback(() => {
    if (!cotizacionId || !initialLoadDone.current) return;
    obtenerCotizacion(cotizacionId).then(setCotizacion).catch(() => {});
  }, [cotizacionId, obtenerCotizacion]));

  const puedeAprobarRechazar =
    !!cotizacion?.estado &&
    ESTADOS_PENDIENTES_CLIENTE.includes(cotizacion.estado) &&
    !(cotizacion.creador_tipo === 'CLIENTE' && cotizacion.estado === 'ENVIADA');

  const { perfiles, examenesAdicionales } = useMemo(() => {
    const p: CotizacionItem[] = [];
    const e: CotizacionItem[] = [];
    for (const it of items) {
      if (it.tipo_item === 'PERFIL') p.push(it);
      else e.push(it);
    }
    return { perfiles: p, examenesAdicionales: e };
  }, [items]);

  const total = useMemo(() => items.reduce((s, i) => s + i.precio_final * i.cantidad, 0), [items]);
  const totalPacientes = useMemo(
    () => perfiles.reduce((s, p) => s + p.cantidad, 0),
    [perfiles]
  );

  const togglePerfil = useCallback((idx: number) => {
    setPerfilesExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }, []);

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
    setAprobando(true);
    setErrorAprobacion(null);
    try {
      await actualizarEstado(cotizacionId, 'APROBADA');
      await esperarEstadoPedido(obtenerPedido, pedidoId, 'COTIZACION_APROBADA');
      setModalAprobacion(false);
      irADetallePedido(pedidoId);
    } catch (err) {
      setErrorAprobacion(err instanceof Error ? err.message : 'Intente de nuevo.');
    } finally {
      setAprobando(false);
    }
  }, [cotizacionId, cotizacion?.pedido_id, actualizarEstado, obtenerPedido, irADetallePedido]);

  const handleRechazar = useCallback(async () => {
    if (!cotizacionId || !motivoRechazo.trim() || !cotizacion?.pedido_id) return;
    const pedidoId = cotizacion.pedido_id;
    setRechazando(true);
    setErrorRechazo(null);
    try {
      await actualizarEstado(cotizacionId, 'RECHAZADA', { mensaje_rechazo: motivoRechazo.trim() });
      await esperarEstadoPedido(obtenerPedido, pedidoId, 'COTIZACION_RECHAZADA');
      setModalRechazo(false);
      setMotivoRechazo('');
      irADetallePedido(pedidoId);
    } catch (err) {
      setErrorRechazo(err instanceof Error ? err.message : 'Intente de nuevo.');
    } finally {
      setRechazando(false);
    }
  }, [cotizacionId, cotizacion?.pedido_id, motivoRechazo, actualizarEstado, obtenerPedido, irADetallePedido]);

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
                  <ThemedText style={[st.docMetaInlineText, { color: muted }]}>
                    Pedido <ThemedText style={{ color: text, fontWeight: '700' }}>{pedidoNumero}</ThemedText>
                  </ThemedText>
                </>
              ) : null}
            </View>
          </LinearGradient>

          {/* total destacado */}
          {items.length > 0 ? (
            <View style={[st.totalBlock, { borderTopColor: border }]}>
              <View style={{ flex: 1 }}>
                <ThemedText style={[st.totalLabel, { color: muted }]}>
                  Importe total
                </ThemedText>
                <View style={st.totalLineRow}>
                  <ThemedText style={[st.totalMoneda, { color: muted }]}>S/</ThemedText>
                  <ThemedText style={[st.totalValor, { color: text }]}>
                    {formatMoney(total)}
                  </ThemedText>
                </View>
              </View>
              <View style={[st.totalDivider, { backgroundColor: border }]} />
              <View style={st.totalRight}>
                {perfiles.length > 0 ? (
                  <View style={st.totalStat}>
                    <ThemedText style={[st.totalStatNum, { color: text }]}>{perfiles.length}</ThemedText>
                    <ThemedText style={[st.totalStatLabel, { color: muted }]}>
                      {perfiles.length === 1 ? 'perfil' : 'perfiles'}
                    </ThemedText>
                  </View>
                ) : null}
                {totalPacientes > 0 ? (
                  <View style={st.totalStat}>
                    <ThemedText style={[st.totalStatNum, { color: text }]}>{totalPacientes}</ThemedText>
                    <ThemedText style={[st.totalStatLabel, { color: muted }]}>
                      {totalPacientes === 1 ? 'paciente' : 'pacientes'}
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

        {/* Notas / rechazo */}
        {cotizacion.notas_manager ? (
          <View style={[st.noteCard, { backgroundColor: card, borderColor: border }]}>
            <View style={[st.noteAccent, { backgroundColor: primary }]} />
            <View style={st.noteContent}>
              <View style={st.noteHead}>
                <Ionicons name="chatbubble-ellipses" size={14} color={primary} />
                <ThemedText style={[st.noteLabel, { color: primary }]}>Mensaje del vendedor</ThemedText>
              </View>
              <ThemedText style={[st.noteBody, { color: text }]}>{cotizacion.notas_manager}</ThemedText>
            </View>
          </View>
        ) : null}

        {cotizacion.estado === 'RECHAZADA' && (cotizacion as any).mensaje_rechazo ? (
          <View style={[st.noteCard, { backgroundColor: card, borderColor: border }]}>
            <View style={[st.noteAccent, { backgroundColor: '#dc2626' }]} />
            <View style={st.noteContent}>
              <View style={st.noteHead}>
                <Ionicons name="alert-circle" size={14} color="#dc2626" />
                <ThemedText style={[st.noteLabel, { color: '#dc2626' }]}>Motivo de rechazo</ThemedText>
              </View>
              <ThemedText style={[st.noteBody, { color: text }]}>
                {(cotizacion as any).mensaje_rechazo}
              </ThemedText>
            </View>
          </View>
        ) : null}

        {/* ═══════ CONTENIDO ═══════ */}
        {items.length > 0 ? (
          <View style={st.contenidoWrap}>
            <View style={st.contenidoHeader}>
              <ThemedText style={[st.contenidoLabel, { color: subtle }]}>
                CONTENIDO DE {cotizacion.numero_cotizacion}
              </ThemedText>
              <View style={[st.contenidoUnderline, { backgroundColor: borderStrong }]} />
            </View>

            {/* Perfiles */}
            {perfiles.length > 0 ? (
              <View style={st.groupSection}>
                <View style={st.groupTitleRow}>
                  <View style={[st.groupIcon, { backgroundColor: primary + '14' }]}>
                    <Ionicons name="layers" size={16} color={primary} />
                  </View>
                  <ThemedText style={[st.groupTitle, { color: text }]}>
                    Perfiles cotizados
                  </ThemedText>
                  <View style={[st.countPill, { backgroundColor: surfaceTint }]}>
                    <ThemedText style={[st.countPillText, { color: muted }]}>{perfiles.length}</ThemedText>
                  </View>
                </View>

                {perfiles.map((perfil, idx) => {
                  const expandido = perfilesExpandidos.has(idx);
                  const subtotal = perfil.precio_final * perfil.cantidad;
                  const examenes = flattenExamenesSnapshot(perfil.examenes_snapshot);
                  const tieneExamenes = examenes.length > 0;
                  const tipoEmo = perfil.tipo_emo ? (ETIQUETA_TIPO_EMO[perfil.tipo_emo] ?? perfil.tipo_emo) : null;

                  return (
                    <View key={`perfil-${idx}`} style={[st.perfilCard, { backgroundColor: card, borderColor: border }]}>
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
                            {perfil.nombre}
                          </ThemedText>
                          <View style={st.perfilSubRow}>
                            <Ionicons name="people-outline" size={13} color={muted} />
                            <ThemedText style={[st.perfilSubText, { color: muted }]}>
                              {perfil.cantidad} {perfil.cantidad === 1 ? 'paciente' : 'pacientes'} × S/ {formatMoney(perfil.precio_final)}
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
                                {examenes.length} exámenes
                              </ThemedText>
                            </View>
                          ) : null}
                        </View>
                      </Pressable>

                      {expandido && tieneExamenes ? (
                        <View style={[st.examPanel, { backgroundColor: surfaceTint, borderTopColor: border }]}>
                          <ThemedText style={[st.examPanelHint, { color: muted }]}>
                            Exámenes incluidos en este perfil · precio referencial por examen
                          </ThemedText>

                          {(() => {
                            const grupos = new Map<string, typeof examenes>();
                            for (const ex of examenes) {
                              const c = ex.categoria || 'Otros';
                              if (!grupos.has(c)) grupos.set(c, []);
                              grupos.get(c)!.push(ex);
                            }
                            return Array.from(grupos.entries()).map(([cat, exs]) => (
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
                                    <ThemedText style={[st.examMoney, { color: ex.precio > 0 ? text : subtle }]}>
                                      S/ {formatMoney(ex.precio)}
                                    </ThemedText>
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
            {examenesAdicionales.length > 0 ? (
              <View style={st.groupSection}>
                <View style={st.groupTitleRow}>
                  <View style={[st.groupIcon, { backgroundColor: primary + '14' }]}>
                    <Ionicons name="flask" size={16} color={primary} />
                  </View>
                  <ThemedText style={[st.groupTitle, { color: text }]}>
                    {perfiles.length > 0 ? 'Exámenes adicionales' : 'Exámenes'}
                  </ThemedText>
                  <View style={[st.countPill, { backgroundColor: surfaceTint }]}>
                    <ThemedText style={[st.countPillText, { color: muted }]}>{examenesAdicionales.length}</ThemedText>
                  </View>
                </View>

                <View style={[st.extrasList, { backgroundColor: card, borderColor: border }]}>
                  {examenesAdicionales.map((ex, idx) => {
                    const sub = ex.precio_final * ex.cantidad;
                    const last = idx === examenesAdicionales.length - 1;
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
              </View>
            ) : null}
          </View>
        ) : (
          <View style={[st.empty, { backgroundColor: card, borderColor: border }]}>
            <ThemedText style={{ color: muted }}>Sin ítems en esta cotización</ThemedText>
          </View>
        )}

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

            <View style={st.popupActions}>
              <TouchableOpacity
                style={[st.popupBtnSecondary, { borderColor: border, backgroundColor: surface }]}
                onPress={cerrarModalAprobacion}
                disabled={aprobando}
                activeOpacity={0.8}
              >
                <ThemedText style={[st.popupBtnSecondaryText, { color: muted }]}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[st.popupBtnPrimary, st.popupBtnApprove, aprobando && st.disabled]}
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

      {/* Sheet rechazar */}
      <Modal visible={modalRechazo} animationType="slide" transparent statusBarTranslucent>
        <Pressable
          style={st.modalOverlay}
          onPress={() => {
            if (!rechazando) {
              setModalRechazo(false);
              setMotivoRechazo('');
              setErrorRechazo(null);
            }
          }}
        >
          <Pressable style={[st.modalSheet, { backgroundColor: card }]} onPress={(e) => e.stopPropagation()}>
            <View style={[st.sheetHandle, { backgroundColor: border }]} />
            <View style={[st.modalIconCircle, { backgroundColor: isDark ? '#7f1d1d30' : '#fef2f2' }]}>
              <Ionicons name="close-circle" size={28} color="#dc2626" />
            </View>
            <ThemedText style={[st.modalTitle, { color: text }]}>Rechazar cotización</ThemedText>
            <ThemedText style={[st.modalSub, { color: muted }]}>
              Indique el motivo del rechazo. Se enviará al vendedor.
            </ThemedText>
            <TextInput
              style={[st.textArea, { borderColor: border, color: text, backgroundColor: surface }]}
              multiline
              value={motivoRechazo}
              onChangeText={setMotivoRechazo}
              placeholder="Motivo del rechazo…"
              placeholderTextColor={muted}
              editable={!rechazando}
            />
            {errorRechazo ? (
              <View style={[st.popupError, { backgroundColor: isDark ? '#7f1d1d30' : '#fef2f2', borderColor: '#fecaca', marginBottom: 12 }]}>
                <Ionicons name="alert-circle" size={18} color="#dc2626" />
                <ThemedText style={st.popupErrorText}>{errorRechazo}</ThemedText>
              </View>
            ) : null}
            <View style={st.modalActions}>
              <TouchableOpacity
                style={[st.popupBtnSecondary, { borderColor: border, flex: 1 }]}
                onPress={() => {
                  setModalRechazo(false);
                  setMotivoRechazo('');
                  setErrorRechazo(null);
                }}
                disabled={rechazando}
              >
                <ThemedText style={[st.popupBtnSecondaryText, { color: muted }]}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[st.popupBtnPrimary, st.popupBtnReject, (!motivoRechazo.trim() || rechazando) && st.disabled]}
                onPress={handleRechazar}
                disabled={rechazando || !motivoRechazo.trim()}
              >
                {rechazando ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <ThemedText style={st.popupBtnPrimaryText}>Confirmar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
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
  dotSep: { width: 3, height: 3, borderRadius: 2 },

  totalBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderTopWidth: 1,
    gap: 16,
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
  totalRight: { flexDirection: 'row', gap: 14 },
  totalStat: { alignItems: 'center', minWidth: 48 },
  totalStatNum: { fontSize: 18, fontWeight: '800' },
  totalStatLabel: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.4,
    marginTop: 1,
    textTransform: 'uppercase',
  },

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
  perfilHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14 },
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
    paddingBottom: Platform.OS === 'ios' ? 32 : 16,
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

  /* Sheet rechazar */
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingTop: 10 },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  modalIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 20, fontWeight: '800', textAlign: 'center', marginBottom: 6 },
  modalSub: { fontSize: 14, lineHeight: 20, marginBottom: 16, textAlign: 'center' },
  textArea: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    minHeight: 110,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  modalActions: { flexDirection: 'row', gap: 10 },
});
