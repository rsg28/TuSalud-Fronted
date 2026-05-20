import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  TextInput,
  Animated,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import Swipeable from 'react-native-gesture-handler/Swipeable';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import type { PedidoDetail } from '@/hooks/usePedidos';
import ItemNombre from '@/components/items/ItemNombre';
import { itemKey, getTipoItem } from '@/lib/items';
import type { TipoItem, TipoEmo } from '@/lib/items';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

type ItemEdit = {
  key?: string;
  tipo_item: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
};

const ESTADOS_SOLO_LECTURA = ['ENVIADA_AL_MANAGER', 'APROBADA_POR_MANAGER', 'ENVIADA_AL_CLIENTE', 'APROBADA', 'RECHAZADA'];
const ITEMS_POR_PAGINA = 8;

type EstadoCotizacion = 'BORRADOR' | 'ENVIADA' | 'ENVIADA_AL_CLIENTE' | 'ENVIADA_AL_MANAGER' | 'APROBADA_POR_MANAGER' | 'APROBADA' | 'RECHAZADA';
function getEstadoInfo(estado: string | undefined, creadorTipo?: string | null): { label: string; color: string; bgColor: string; icon: keyof typeof Ionicons.glyphMap } {
  switch (estado as EstadoCotizacion) {
    case 'BORRADOR':
      return { label: 'Borrador', color: '#6b7280', bgColor: '#6b728018', icon: 'create-outline' };
    case 'ENVIADA':
      if (creadorTipo === 'CLIENTE') return { label: 'Recibida del cliente', color: '#6366f1', bgColor: '#6366f118', icon: 'arrow-down-circle-outline' };
      return { label: 'Enviada', color: '#6366f1', bgColor: '#6366f118', icon: 'paper-plane-outline' };
    case 'ENVIADA_AL_MANAGER':
      return { label: 'Enviada al manager', color: '#6366f1', bgColor: '#6366f118', icon: 'person-outline' };
    case 'APROBADA_POR_MANAGER':
      return { label: 'Aprobada por manager', color: '#16a34a', bgColor: '#16a34a18', icon: 'checkmark-circle-outline' };
    case 'ENVIADA_AL_CLIENTE':
      return { label: 'Enviada al cliente', color: '#6366f1', bgColor: '#6366f118', icon: 'send-outline' };
    case 'APROBADA':
      return { label: 'Aprobada por cliente', color: '#16a34a', bgColor: '#16a34a18', icon: 'checkmark-circle' };
    case 'RECHAZADA':
      return { label: 'Rechazada', color: '#dc2626', bgColor: '#dc262618', icon: 'close-circle-outline' };
    default:
      return { label: estado || '—', color: '#6b7280', bgColor: '#6b728018', icon: 'ellipse-outline' };
  }
}

function formatFecha(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch { return iso; }
}

export default function VerCotizacionScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;
  const colorScheme = useColorScheme() ?? 'light';
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const isDesktop = useIsDesktop();

  const { obtenerCotizacion, obtenerItemsCotizacion, actualizarCotizacion, actualizarEstado } = useCotizaciones();
  const { obtenerPedido } = usePedidos();

  const [cotizacion, setCotizacion] = useState<Awaited<ReturnType<typeof obtenerCotizacion>> | null>(null);
  const [pedido, setPedido] = useState<PedidoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<ItemEdit[]>([]);
  const [buscarExamenTabla, setBuscarExamenTabla] = useState('');
  const [soloConVariacion, setSoloConVariacion] = useState(false);
  const [precioBaseVisible, setPrecioBaseVisible] = useState<number | null>(null);
  const [undoItem, setUndoItem] = useState<{ item: ItemEdit; originalIndex: number } | null>(null);
  const [enviandoAlCliente, setEnviandoAlCliente] = useState(false);
  const [enviandoAlManager, setEnviandoAlManager] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [notasAlManager, setNotasAlManager] = useState('');
  const snackbarAnim = useState(() => new Animated.Value(0))[0];
  const [itemsVisibleCount, setItemsVisibleCount] = useState(ITEMS_POR_PAGINA);
  /** Evita que useFocusEffect dispare una segunda carga al montar. */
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
      setItems(itemsApi.map((i) => ({
        tipo_item: getTipoItem(i),
        perfil_id: i.perfil_id ?? null,
        tipo_emo: i.tipo_emo ?? null,
        examen_id: i.examen_id ?? null,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base,
        precio_final: i.precio_final,
        key: itemKey(i),
      })));
      setItemsVisibleCount(ITEMS_POR_PAGINA);
      if (cot.pedido_id) {
        const ped = await obtenerPedido(cot.pedido_id);
        setPedido(ped);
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

  /** Refrescar solo ítems y cotización al volver a la pantalla (sin re-cargar pedido completo). */
  useFocusEffect(useCallback(() => {
    if (!cotizacionId || !initialLoadDone.current) return;
    Promise.all([
      obtenerCotizacion(cotizacionId),
      obtenerItemsCotizacion(cotizacionId),
    ]).then(([cot, itemsApi]) => {
      setCotizacion(cot);
      setItems(itemsApi.map((i) => ({
        tipo_item: getTipoItem(i),
        perfil_id: i.perfil_id ?? null,
        tipo_emo: i.tipo_emo ?? null,
        examen_id: i.examen_id ?? null,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base,
        precio_final: i.precio_final,
        key: itemKey(i),
      })));
    }).catch(() => {});
  }, [cotizacionId, obtenerCotizacion, obtenerItemsCotizacion]));

  const readOnly = useMemo(
    () => (cotizacion?.estado ? ESTADOS_SOLO_LECTURA.includes(cotizacion.estado) : true),
    [cotizacion?.estado]
  );
  const puedeEnviarAlManager =
    cotizacion?.estado === 'BORRADOR' ||
    (cotizacion?.estado === 'ENVIADA' && cotizacion?.creador_tipo === 'CLIENTE');
  const puedeEnviarAlCliente = cotizacion?.estado === 'APROBADA_POR_MANAGER';

  const requiereAprobacionManager = items.some((item) => {
    const base = Number(item.precio_base) || 0;
    const final = Number(item.precio_final) ?? 0;
    if (base === 0) return false;
    return Math.abs((final - base) / base) > 0.2;
  });

  const itemsFiltrados = useMemo(() => {
    return items
      .filter((i) => !buscarExamenTabla.trim() || i.nombre.toLowerCase().includes(buscarExamenTabla.trim().toLowerCase()))
      .filter((i) => {
        if (!soloConVariacion) return true;
        return Math.abs(i.precio_final - i.precio_base) > 0.001;
      })
      .map((item) => ({
        item,
        originalIndex: items.findIndex((i) => itemKey(i) === itemKey(item)),
      }));
  }, [items, buscarExamenTabla, soloConVariacion]);

  const itemsFiltradosPaginated = useMemo(
    () => itemsFiltrados.slice(0, itemsVisibleCount),
    [itemsFiltrados, itemsVisibleCount]
  );
  const hayMasItems = itemsFiltrados.length > itemsVisibleCount;

  useEffect(() => { setItemsVisibleCount(ITEMS_POR_PAGINA); }, [buscarExamenTabla, soloConVariacion]);

  const total = items.reduce((s, i) => s + i.precio_final * i.cantidad, 0);
  const totalFiltrado = itemsFiltrados.reduce((s, { item }) => s + item.precio_final * item.cantidad, 0);
  const hayFiltroActivo = buscarExamenTabla.trim() !== '' || soloConVariacion;

  const handleQuitarItem = (index: number) => {
    const item = items[index];
    if (!item) return;
    setUndoItem({ item: { ...item }, originalIndex: index });
    setItems((prev) => prev.filter((_, i) => i !== index));
    Animated.spring(snackbarAnim, { toValue: 1, useNativeDriver: true, tension: 65, friction: 11 }).start();
  };

  const handleUndo = () => {
    if (!undoItem) return;
    setItems((prev) => {
      const next = [...prev];
      next.splice(undoItem.originalIndex, 0, undoItem.item);
      return next;
    });
    Animated.timing(snackbarAnim, { toValue: 0, useNativeDriver: true, duration: 200 }).start(() => setUndoItem(null));
  };

  useEffect(() => {
    if (!undoItem) return;
    const t = setTimeout(() => {
      Animated.timing(snackbarAnim, { toValue: 0, useNativeDriver: true, duration: 200 }).start(() => setUndoItem(null));
    }, 3500);
    return () => clearTimeout(t);
  }, [undoItem, snackbarAnim]);

  const handleActualizarItem = (index: number, field: 'cantidad' | 'precio_final', value: number) => {
    setItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const itemsToApi = useCallback(
    () => items.map((i) => ({
      tipo_item: i.tipo_item,
      perfil_id: i.perfil_id ?? null,
      tipo_emo: i.tipo_emo ?? null,
      examen_id: i.examen_id ?? null,
      nombre: i.nombre,
      cantidad: i.cantidad,
      precio_base: i.precio_base,
      precio_final: i.precio_final,
    })),
    [items]
  );

  const handleGuardarCambios = useCallback(async () => {
    if (!cotizacionId) return;
    if (items.length === 0) {
      Alert.alert('Sin ítems', 'La cotización no tiene ítems. Agregue al menos uno antes de guardar.');
      return;
    }
    setGuardando(true);
    try {
      await actualizarCotizacion(cotizacionId, { items: itemsToApi() });
      Alert.alert('Guardado', 'Los cambios se guardaron correctamente.', [{ text: 'OK', onPress: () => router.back() }]);
    } catch {
      // error shown by hook
    } finally {
      setGuardando(false);
    }
  }, [cotizacionId, items, actualizarCotizacion, itemsToApi]);

  const handleEnviarAlManager = useCallback(async () => {
    if (!cotizacionId) return;
    setEnviandoAlManager(true);
    try {
      await actualizarCotizacion(cotizacionId, { items: itemsToApi() });
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_MANAGER', {
        notas_manager: notasAlManager.trim() || undefined,
      });
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_MANAGER' } : null));
    } catch {
      // error shown by hook
    } finally {
      setEnviandoAlManager(false);
    }
  }, [cotizacionId, notasAlManager, actualizarCotizacion, actualizarEstado, itemsToApi]);

  const handleEnviarAlCliente = useCallback(async () => {
    if (!cotizacionId) return;
    setEnviandoAlCliente(true);
    try {
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_CLIENTE');
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_CLIENTE' } : null));
    } catch {
      // error shown by hook
    } finally {
      setEnviandoAlCliente(false);
    }
  }, [cotizacionId, actualizarEstado]);

  const handleEnviarDirectoAlCliente = useCallback(async () => {
    if (!cotizacionId || items.length === 0) return;
    setEnviandoAlCliente(true);
    try {
      await actualizarCotizacion(cotizacionId, { items: itemsToApi() });
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_CLIENTE');
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_CLIENTE' } : null));
    } catch {
      // error shown by hook
    } finally {
      setEnviandoAlCliente(false);
    }
  }, [cotizacionId, items.length, actualizarCotizacion, actualizarEstado, itemsToApi]);

  // ─── Renderizado de estados especiales ───────────────────────────────────
  if (!cotizacionId) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={() => router.back()}>
        <View style={styles.centeredMsg}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.centeredMsgText}>Cotización no especificada</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loading) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={() => router.back()}>
        <View style={styles.centeredMsg}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={[styles.centeredMsgText, { color: textMuted as string }]}>Cargando cotización…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loadError || !cotizacion) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={() => router.back()}>
        <View style={styles.centeredMsg}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.centeredMsgText}>{loadError || 'Cotización no encontrada'}</ThemedText>
          <TouchableOpacity
            style={[styles.retryBtn, { borderColor: primaryColor }]}
            onPress={cargarTodo}
          >
            <ThemedText style={[styles.retryText, { color: primaryColor }]}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      </TuSaludScreenShell>
    );
  }

  const estadoInfo = getEstadoInfo(cotizacion.estado, cotizacion.creador_tipo);

  const footerNode = (
    <>
      {!readOnly && items.length > 0 && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '18', backgroundColor: cardBackground }]}>
          {puedeEnviarAlManager && (
            <View style={[styles.razonEnvioBox, { backgroundColor: primaryColor + '0A', borderColor: primaryColor + '25' }]}>
              <Ionicons
                name={requiereAprobacionManager ? 'warning-outline' : 'checkmark-circle-outline'}
                size={16}
                color={requiereAprobacionManager ? '#b45309' : '#16a34a'}
              />
              <ThemedText style={[styles.razonEnvioText, { color: requiereAprobacionManager ? '#b45309' : '#16a34a' }]}>
                {requiereAprobacionManager
                  ? 'Algún precio supera ±20% del base — se requiere aprobación del manager.'
                  : 'Todos los precios están dentro del margen — puede enviar directo al cliente.'}
              </ThemedText>
            </View>
          )}
          {puedeEnviarAlManager && requiereAprobacionManager && (
            <View style={[styles.notasWrap, { borderColor: primaryColor + '28' }]}>
              <ThemedText style={[styles.notasLabel, { color: primaryColor }]}>Nota al manager (opcional)</ThemedText>
              <TextInput
                style={[styles.notasInput, { borderColor: primaryColor + '35', color: textColor as string, backgroundColor: colorScheme === 'dark' ? '#1e293b' : '#f8fafc' }]}
                placeholder="Ej: Descuento por volumen acordado con el cliente"
                placeholderTextColor={textMuted as string}
                value={notasAlManager}
                onChangeText={setNotasAlManager}
                multiline
                numberOfLines={2}
              />
            </View>
          )}
          <View style={styles.footerActions}>
            <TouchableOpacity
              style={[styles.btnFooter, styles.btnSecundario, { borderColor: primaryColor }]}
              onPress={handleGuardarCambios}
              disabled={guardando}
            >
              {guardando ? <ActivityIndicator size="small" color={primaryColor} /> : (
                <>
                  <Ionicons name="save-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.btnFooterText, { color: primaryColor }]}>Guardar</ThemedText>
                </>
              )}
            </TouchableOpacity>
            {puedeEnviarAlManager && requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnPrimario, { backgroundColor: primaryColor }]}
                onPress={handleEnviarAlManager}
                disabled={enviandoAlManager}
              >
                {enviandoAlManager ? <ActivityIndicator size="small" color="#fff" /> : (
                  <>
                    <Ionicons name="person" size={20} color="#fff" />
                    <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Enviar al manager</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
            {puedeEnviarAlManager && !requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnPrimario, { backgroundColor: primaryColor }]}
                onPress={handleEnviarDirectoAlCliente}
                disabled={enviandoAlCliente}
              >
                {enviandoAlCliente ? <ActivityIndicator size="small" color="#fff" /> : (
                  <>
                    <Ionicons name="send" size={20} color="#fff" />
                    <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Enviar al cliente</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
      {readOnly && puedeEnviarAlCliente && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '18', backgroundColor: cardBackground }]}>
          <TouchableOpacity
            style={[styles.btnFooter, styles.btnPrimario, { backgroundColor: primaryColor }]}
            onPress={handleEnviarAlCliente}
            disabled={enviandoAlCliente}
          >
            {enviandoAlCliente ? <ActivityIndicator size="small" color="#fff" /> : (
              <>
                <Ionicons name="send" size={20} color="#fff" />
                <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Enviar al cliente</ThemedText>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </>
  );

  return (
    <TuSaludScreenShell
      title={readOnly ? 'Ver cotización' : 'Editar cotización'}
      onBack={() => router.back()}
      footer={footerNode}
      headerSubtitle={
        <ThemedText style={{ fontSize: 13, opacity: 0.85, fontWeight: '600' }}>
          {cotizacion.numero_cotizacion}
        </ThemedText>
      }
    >
      {/* Hero: resumen visual de la cotización */}
      <View style={[styles.heroCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        {/* Estado + número */}
        <View style={styles.heroTopRow}>
          <View style={[styles.estadoBadge, { backgroundColor: estadoInfo.bgColor }]}>
            <Ionicons name={estadoInfo.icon} size={13} color={estadoInfo.color} />
            <ThemedText style={[styles.estadoBadgeText, { color: estadoInfo.color }]}>
              {estadoInfo.label}
            </ThemedText>
          </View>
          {!readOnly && (
            <View style={[styles.editingPill, { backgroundColor: primaryColor + '14', borderColor: primaryColor + '35' }]}>
              <Ionicons name="create-outline" size={12} color={primaryColor} />
              <ThemedText style={[styles.editingPillText, { color: primaryColor }]}>Editando</ThemedText>
            </View>
          )}
        </View>

        {/* Grid de metadatos */}
        <View style={styles.heroGrid}>
          <View style={styles.heroCell}>
            <ThemedText style={[styles.heroCellLabel, { color: textMuted as string }]}>Cotización</ThemedText>
            <ThemedText style={[styles.heroCellValue, { color: textColor as string }]} numberOfLines={1}>
              {cotizacion.numero_cotizacion || '—'}
            </ThemedText>
          </View>
          <View style={styles.heroCell}>
            <ThemedText style={[styles.heroCellLabel, { color: textMuted as string }]}>Pedido</ThemedText>
            {pedido ? (
              <TouchableOpacity
                onPress={() => router.push({ pathname: '/detalle-pedido', params: { id: String(pedido.id) } })}
                activeOpacity={0.7}
                style={styles.heroPedidoLink}
              >
                <ThemedText style={[styles.heroCellValue, { color: primaryColor, textDecorationLine: 'underline' }]} numberOfLines={1}>
                  {pedido.numero_pedido}
                </ThemedText>
                <Ionicons name="open-outline" size={13} color={primaryColor} />
              </TouchableOpacity>
            ) : (
              <ThemedText style={[styles.heroCellValue, { color: textColor as string }]}>—</ThemedText>
            )}
          </View>
          <View style={styles.heroCell}>
            <ThemedText style={[styles.heroCellLabel, { color: textMuted as string }]}>Cliente</ThemedText>
            <ThemedText style={[styles.heroCellValue, { color: textColor as string }]} numberOfLines={1}>
              {(cotizacion as any).cliente_nombre || pedido?.empresa_nombre || '—'}
            </ThemedText>
          </View>
          <View style={styles.heroCell}>
            <ThemedText style={[styles.heroCellLabel, { color: textMuted as string }]}>Fecha</ThemedText>
            <ThemedText style={[styles.heroCellValue, { color: textColor as string }]}>
              {formatFecha((cotizacion as any).fecha)}
            </ThemedText>
          </View>
        </View>

        {/* Total destacado */}
        <View style={[styles.heroTotalRow, { borderTopColor: borderSoft }]}>
          <View style={styles.heroTotalLeft}>
            <ThemedText style={[styles.heroTotalLabel, { color: textMuted as string }]}>
              {items.length} ítem{items.length !== 1 ? 's' : ''}
            </ThemedText>
          </View>
          <View style={styles.heroTotalRight}>
            <ThemedText style={[styles.heroTotalLabel, { color: textMuted as string }]}>Total</ThemedText>
            <ThemedText style={[styles.heroTotalValue, { color: primaryColor }]}>
              S/ {total.toFixed(2)}
            </ThemedText>
          </View>
        </View>
      </View>

      {/* Notas del manager */}
      {cotizacion.notas_manager ? (
        <View style={[styles.notasManagerBox, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '08' }]}>
          <View style={styles.notasManagerHeader}>
            <Ionicons name="chatbubble-ellipses-outline" size={15} color={primaryColor} />
            <ThemedText style={[styles.notasManagerTitle, { color: primaryColor }]}>Notas del manager</ThemedText>
          </View>
          <ThemedText style={[styles.notasManagerBody, { color: textColor as string }]}>
            {cotizacion.notas_manager}
          </ThemedText>
        </View>
      ) : null}

      {/* Motivo de rechazo */}
      {cotizacion.estado === 'RECHAZADA' && (cotizacion as any).mensaje_rechazo ? (
        <View style={[styles.rechazoBox, { borderColor: '#dc262630', backgroundColor: '#dc262608' }]}>
          <View style={styles.notasManagerHeader}>
            <Ionicons name="close-circle-outline" size={15} color="#dc2626" />
            <ThemedText style={[styles.notasManagerTitle, { color: '#dc2626' }]}>Motivo del rechazo</ThemedText>
          </View>
          <ThemedText style={[styles.notasManagerBody, { color: textColor as string }]}>
            {(cotizacion as any).mensaje_rechazo}
          </ThemedText>
        </View>
      ) : null}

      {/* Sección ítems */}
      <View style={styles.seccionHeader}>
        <ThemedText style={[styles.seccionTitulo, { color: textColor as string }]}>
          Ítems de la cotización
        </ThemedText>
        {!readOnly && (
          <ThemedText style={[styles.seccionHint, { color: textMuted as string }]}>
            Deslice a la derecha para quitar un ítem.
          </ThemedText>
        )}
      </View>

      {/* Buscador (siempre visible si hay ítems) */}
      {items.length > 0 && (
        <View style={styles.filtrosRow}>
          <View style={[styles.buscarWrap, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
            <Ionicons name="search" size={17} color={textMuted as string} />
            <TextInput
              style={[styles.buscarInput, { color: textColor as string }]}
              placeholder="Buscar ítem…"
              placeholderTextColor={textMuted as string}
              value={buscarExamenTabla}
              onChangeText={setBuscarExamenTabla}
              autoCapitalize="none"
            />
            {buscarExamenTabla.length > 0 && (
              <TouchableOpacity onPress={() => setBuscarExamenTabla('')} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={textMuted as string} />
              </TouchableOpacity>
            )}
          </View>
          {!readOnly && (
            <TouchableOpacity
              style={[
                styles.filtroChip,
                { borderColor: soloConVariacion ? primaryColor : borderSoft },
                soloConVariacion && { backgroundColor: primaryColor },
              ]}
              onPress={() => setSoloConVariacion((v) => !v)}
              activeOpacity={0.75}
            >
              <Ionicons name="pricetag-outline" size={15} color={soloConVariacion ? '#fff' : (primaryColor as string)} />
              <ThemedText style={[styles.filtroChipText, { color: soloConVariacion ? '#fff' : primaryColor }]}>
                Con variación
              </ThemedText>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Tabla */}
      {items.length === 0 ? (
        <View style={[styles.tablaVacia, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
          <Ionicons name="list-outline" size={36} color={primaryColor} style={{ opacity: 0.4 }} />
          <ThemedText style={[styles.tablaVaciaText, { color: textMuted as string }]}>
            {readOnly ? 'Esta cotización no tiene ítems.' : 'Sin ítems. Agregue exámenes más abajo.'}
          </ThemedText>
        </View>
      ) : (
        <View style={[styles.tabla, { borderColor: borderSoft }]}>
          {/* Cabecera */}
          <View style={[styles.tablaHeaderRow, { backgroundColor: primaryColor + '10', borderBottomColor: primaryColor + '25' }]}>
            <View style={styles.colNombre}>
              <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Ítem</ThemedText>
            </View>
            <View style={styles.colCant}>
              <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Cant.</ThemedText>
            </View>
            <View style={styles.colPrecioUnit}>
              <ThemedText style={[styles.tablaHeaderText, styles.textRight, { color: primaryColor }]}>P. unit.</ThemedText>
            </View>
            <View style={styles.colSubtotal}>
              <ThemedText style={[styles.tablaHeaderText, styles.textRight, { color: primaryColor }]}>Subtotal</ThemedText>
            </View>
          </View>

          {/* Filas */}
          {itemsFiltrados.length === 0 ? (
            <View style={styles.tablaFilaVacia}>
              <ThemedText style={[styles.tablaVaciaText, { color: textMuted as string }]}>
                {buscarExamenTabla.trim()
                  ? 'Ningún ítem coincide con la búsqueda'
                  : 'Ningún ítem tiene variación de precio'}
              </ThemedText>
            </View>
          ) : (
            itemsFiltradosPaginated.map(({ item, originalIndex }) => {
              const esDiferente = Math.abs(item.precio_final - item.precio_base) > 0.001;
              const esMuyBarato = item.precio_base > 0 && item.precio_final <= item.precio_base * 0.8;
              const esMuyCaro = item.precio_base > 0 && (item.precio_final - item.precio_base) / item.precio_base > 0.2;
              const rowKey = item.key ?? `item-${originalIndex}`;
              const subtotal = item.precio_final * item.cantidad;

              const rowContent = (
                <View style={[styles.tablaFila, { borderBottomColor: borderSoft }]}>
                  <View style={styles.colNombre}>
                    <ItemNombre item={item} numberOfLines={2} size="md" />
                    {esDiferente && !readOnly && (
                      <View style={[styles.variacionPill, { backgroundColor: (esMuyCaro || esMuyBarato) ? '#fef3c7' : '#f0f9ff' }]}>
                        <ThemedText style={[styles.variacionText, { color: esMuyCaro ? '#b45309' : esMuyBarato ? '#dc2626' : '#0369a1' }]}>
                          base S/ {item.precio_base.toFixed(2)}
                        </ThemedText>
                      </View>
                    )}
                  </View>
                  <View style={styles.colCant}>
                    {readOnly ? (
                      <ThemedText style={[styles.cellText, { color: textColor as string }]}>{item.cantidad}</ThemedText>
                    ) : (
                      <TextInput
                        style={[styles.inputCant, { borderColor: primaryColor + '35', color: textColor as string }]}
                        keyboardType="numeric"
                        value={String(item.cantidad)}
                        onChangeText={(t) => handleActualizarItem(originalIndex, 'cantidad', parseInt(t, 10) || 0)}
                      />
                    )}
                  </View>
                  <View style={styles.colPrecioUnit}>
                    {readOnly ? (
                      <ThemedText style={[styles.cellText, styles.textRight, { color: textColor as string }]}>
                        S/ {item.precio_final.toFixed(2)}
                      </ThemedText>
                    ) : precioBaseVisible === originalIndex ? (
                      <View style={[styles.inputPrecio, { borderColor: primaryColor, justifyContent: 'center', alignItems: 'flex-end' }]}>
                        <ThemedText style={[styles.cellText, { color: primaryColor }]}>{item.precio_base.toFixed(2)}</ThemedText>
                      </View>
                    ) : (
                      <View style={styles.precioInputWrap}>
                        {esDiferente && (
                          <TouchableOpacity
                            onLongPress={() => setPrecioBaseVisible(originalIndex)}
                            onPressOut={() => setPrecioBaseVisible(null)}
                            delayLongPress={280}
                            hitSlop={4}
                          >
                            <Ionicons
                              name="warning"
                              size={15}
                              color={esMuyCaro ? '#b45309' : esMuyBarato ? '#dc2626' : '#6b7280'}
                            />
                          </TouchableOpacity>
                        )}
                        <TextInput
                          style={[
                            styles.inputPrecio,
                            { borderColor: primaryColor + '35', color: textColor as string },
                            esMuyCaro && { borderColor: '#f59e0b' },
                            esMuyBarato && { borderColor: '#dc2626' },
                          ]}
                          keyboardType="numeric"
                          value={String(item.precio_final)}
                          onChangeText={(t) => handleActualizarItem(originalIndex, 'precio_final', parseFloat(t) || 0)}
                        />
                      </View>
                    )}
                  </View>
                  <View style={styles.colSubtotal}>
                    <ThemedText style={[styles.cellText, styles.textRight, styles.subtotalText, { color: primaryColor }]}>
                      S/ {subtotal.toFixed(2)}
                    </ThemedText>
                  </View>
                </View>
              );

              if (readOnly) return <View key={rowKey}>{rowContent}</View>;
              return (
                <Swipeable
                  key={rowKey}
                  renderRightActions={() => (
                    <View style={styles.swipeDeleteArea}>
                      <Ionicons name="trash" size={22} color="#fff" />
                    </View>
                  )}
                  friction={1.5}
                  rightThreshold={60}
                  onSwipeableOpen={(direction) => direction === 'right' && handleQuitarItem(originalIndex)}
                >
                  {rowContent}
                </Swipeable>
              );
            })
          )}

          {/* Cargar más */}
          {hayMasItems && (
            <TouchableOpacity
              style={[styles.cargarMasRow, { borderTopColor: borderSoft }]}
              onPress={() => setItemsVisibleCount((c) => c + ITEMS_POR_PAGINA)}
            >
              <ThemedText style={[styles.cargarMasText, { color: primaryColor }]}>
                Ver {Math.min(ITEMS_POR_PAGINA, itemsFiltrados.length - itemsVisibleCount)} más ({itemsFiltrados.length - itemsVisibleCount} restantes)
              </ThemedText>
              <Ionicons name="chevron-down" size={20} color={primaryColor} />
            </TouchableOpacity>
          )}

          {/* Subtotal filtrado si hay filtro activo */}
          {hayFiltroActivo && itemsFiltrados.length > 0 && (
            <View style={[styles.totalFiltradoRow, { borderTopColor: primaryColor + '20', backgroundColor: primaryColor + '06' }]}>
              <ThemedText style={[styles.totalFiltradoLabel, { color: textMuted as string }]}>
                Subtotal ({itemsFiltrados.length} ítem{itemsFiltrados.length !== 1 ? 's' : ''})
              </ThemedText>
              <ThemedText style={[styles.totalFiltradoValue, { color: primaryColor }]}>
                S/ {totalFiltrado.toFixed(2)}
              </ThemedText>
            </View>
          )}
        </View>
      )}

      {/* Totales */}
      {items.length > 0 && (
        <View style={[styles.totalCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <ThemedText style={[styles.totalLabel, { color: textMuted as string }]}>Total cotización</ThemedText>
          <ThemedText style={[styles.totalValue, { color: primaryColor }]}>S/ {total.toFixed(2)}</ThemedText>
        </View>
      )}

      {/* Botón agregar exámenes (solo edición) */}
      {!readOnly && (
        <TouchableOpacity
          style={[styles.btnAgregarExamenes, { borderColor: primaryColor, backgroundColor: primaryColor + '0D' }]}
          onPress={() => router.push({ pathname: '/agregar-examen-cotizacion', params: { cotizacionId: String(cotizacionId) } })}
        >
          <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
          <ThemedText style={[styles.btnAgregarExamenesText, { color: primaryColor }]}>Agregar exámenes / perfiles</ThemedText>
          <Ionicons name="chevron-forward" size={18} color={primaryColor} />
        </TouchableOpacity>
      )}

      {/* Snackbar deshacer */}
      {!readOnly && undoItem && (
        <Animated.View
          style={[
            styles.snackbar,
            { backgroundColor: cardBackground, borderColor: primaryColor + '40' },
            { transform: [{ translateY: snackbarAnim.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] },
          ]}
        >
          <ThemedText style={[styles.snackbarText, { color: textColor as string }]}>Ítem eliminado</ThemedText>
          <TouchableOpacity onPress={handleUndo} style={[styles.snackbarBtn, { borderColor: primaryColor }]}>
            <ThemedText style={[styles.snackbarBtnText, { color: primaryColor }]}>Deshacer</ThemedText>
          </TouchableOpacity>
        </Animated.View>
      )}
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  // ── Estados vacíos ─────────────────────────────────────────────────────────
  centeredMsg: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, paddingVertical: 60, paddingHorizontal: 24 },
  centeredMsgText: { fontSize: 15, textAlign: 'center', opacity: 0.9 },
  retryBtn: { marginTop: 4, paddingVertical: 10, paddingHorizontal: 24, borderRadius: 999, borderWidth: 1.5 },
  retryText: { fontWeight: '700', fontSize: 14 },

  // ── Hero ───────────────────────────────────────────────────────────────────
  heroCard: { borderRadius: 16, borderWidth: 1, marginBottom: 16, overflow: 'hidden' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 14, paddingBottom: 10 },
  estadoBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 12, borderRadius: 999 },
  estadoBadgeText: { fontSize: 12, fontWeight: '700' },
  editingPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1 },
  editingPillText: { fontSize: 11, fontWeight: '700' },
  heroGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14, gap: 12, paddingBottom: 12 },
  heroCell: { minWidth: 140, flex: 1 },
  heroCellLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 3 },
  heroCellValue: { fontSize: 14, fontWeight: '600' },
  heroPedidoLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heroTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  heroTotalLeft: {},
  heroTotalRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroTotalLabel: { fontSize: 13, fontWeight: '600' },
  heroTotalValue: { fontSize: 18, fontWeight: '800' },

  // ── Cajas de info ──────────────────────────────────────────────────────────
  notasManagerBox: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 12 },
  notasManagerHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  notasManagerTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  notasManagerBody: { fontSize: 14, lineHeight: 21, opacity: 0.9 },
  rechazoBox: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 12 },

  // ── Sección ítems ──────────────────────────────────────────────────────────
  seccionHeader: { marginBottom: 10 },
  seccionTitulo: { fontSize: 15, fontWeight: '700' },
  seccionHint: { fontSize: 12, marginTop: 2 },

  // ── Filtros ────────────────────────────────────────────────────────────────
  filtrosRow: { flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  buscarWrap: { flex: 1, minWidth: 160, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  buscarInput: { flex: 1, fontSize: 14 },
  filtroChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1 },
  filtroChipText: { fontSize: 12, fontWeight: '700' },

  // ── Tabla ──────────────────────────────────────────────────────────────────
  tablaVacia: { padding: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', gap: 10, marginBottom: 14 },
  tablaVaciaText: { fontSize: 13, opacity: 0.8 },
  tabla: { borderRadius: 14, borderWidth: 1, overflow: 'hidden', marginBottom: 14 },
  tablaHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1.5 },
  tablaHeaderText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  tablaFila: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 1 },
  tablaFilaVacia: { padding: 20, alignItems: 'center' },
  colNombre: { flex: 1, paddingRight: 8, minWidth: 0 },
  colCant: { width: 48, alignItems: 'center' },
  colPrecioUnit: { width: 80, alignItems: 'flex-end' },
  colSubtotal: { width: 84, alignItems: 'flex-end' },
  cellText: { fontSize: 13, fontWeight: '600' },
  textRight: { textAlign: 'right' },
  subtotalText: { fontWeight: '700' },
  variacionPill: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, marginTop: 3, alignSelf: 'flex-start' },
  variacionText: { fontSize: 11, fontWeight: '600' },

  // ── Inputs tabla ──────────────────────────────────────────────────────────
  inputCant: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 5, fontSize: 13, textAlign: 'center', width: 44 },
  precioInputWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  inputPrecio: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 5, fontSize: 13, textAlign: 'right', width: 68 },

  // ── Paginación y totales ───────────────────────────────────────────────────
  cargarMasRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderTopWidth: 1 },
  cargarMasText: { fontSize: 13, fontWeight: '600' },
  totalFiltradoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
  totalFiltradoLabel: { fontSize: 12, fontWeight: '600' },
  totalFiltradoValue: { fontSize: 14, fontWeight: '700' },
  totalCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderRadius: 14, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 14, marginBottom: 14 },
  totalLabel: { fontSize: 14, fontWeight: '700' },
  totalValue: { fontSize: 22, fontWeight: '800' },

  // ── Agregar ────────────────────────────────────────────────────────────────
  btnAgregarExamenes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderRadius: 12, paddingVertical: 14, marginBottom: 14 },
  btnAgregarExamenesText: { fontSize: 14, fontWeight: '700', flex: 1, textAlign: 'center' },

  // ── Swipe delete ───────────────────────────────────────────────────────────
  swipeDeleteArea: { width: 68, backgroundColor: '#dc2626', justifyContent: 'center', alignItems: 'center' },

  // ── Snackbar ───────────────────────────────────────────────────────────────
  snackbar: { position: 'absolute', left: 16, right: 16, bottom: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 10, elevation: 8 },
  snackbarText: { fontSize: 14 },
  snackbarBtn: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1 },
  snackbarBtnText: { fontSize: 13, fontWeight: '700' },

  // ── Footer ─────────────────────────────────────────────────────────────────
  footer: { padding: 14, borderTopWidth: 1, gap: 10 },
  razonEnvioBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1 },
  razonEnvioText: { flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  notasWrap: { borderBottomWidth: 1, paddingBottom: 10 },
  notasLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  notasInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, minHeight: 56, textAlignVertical: 'top' },
  footerActions: { flexDirection: 'row', gap: 10 },
  btnFooter: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12 },
  btnSecundario: { borderWidth: 1.5 },
  btnPrimario: {},
  btnFooterText: { fontWeight: '700', fontSize: 14 },
  btnPrimarioText: { color: '#fff' },
});
