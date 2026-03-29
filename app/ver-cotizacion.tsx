import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Animated,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import Swipeable from 'react-native-gesture-handler/Swipeable';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useContentPadding, useFixedButtonBottom, useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import type { PedidoDetail } from '@/hooks/usePedidos';

type ItemEdit = {
  examen_id: number;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
};

const ESTADOS_SOLO_LECTURA = ['ENVIADA_AL_MANAGER', 'APROBADA_POR_MANAGER', 'ENVIADA_AL_CLIENTE', 'APROBADA', 'RECHAZADA'];
const ITEMS_POR_PAGINA = 5;

type EstadoCotizacion = 'BORRADOR' | 'ENVIADA' | 'ENVIADA_AL_CLIENTE' | 'ENVIADA_AL_MANAGER' | 'APROBADA_POR_MANAGER' | 'APROBADA' | 'RECHAZADA';
function getEstadoLabel(estado: string | undefined, creadorTipo?: string | null): { label: string; color: string; bgColor: string } {
  switch (estado as EstadoCotizacion) {
    case 'BORRADOR':
      return { label: 'Borrador', color: '#6b7280', bgColor: '#6b728018' };
    case 'ENVIADA':
      // ENVIADA + creador_tipo=CLIENTE => el vendedor la recibe del cliente
      if (creadorTipo === 'CLIENTE') return { label: 'Recibida del cliente', color: '#6366f1', bgColor: '#6366f118' };
      return { label: 'Enviada', color: '#6366f1', bgColor: '#6366f118' };
    case 'ENVIADA_AL_MANAGER':
      return { label: 'Enviada al manager', color: '#6366f1', bgColor: '#6366f118' };
    case 'APROBADA_POR_MANAGER':
      return { label: 'Aprobada por el manager', color: '#16a34a', bgColor: '#16a34a18' };
    case 'ENVIADA_AL_CLIENTE':
      return { label: 'Enviada al cliente', color: '#6366f1', bgColor: '#6366f118' };
    case 'APROBADA':
      return { label: 'Aprobada por el cliente', color: '#16a34a', bgColor: '#16a34a18' };
    case 'RECHAZADA':
      return { label: 'Rechazada', color: '#dc2626', bgColor: '#dc262618' };
    default:
      return { label: estado || '—', color: '#6b7280', bgColor: '#6b728018' };
  }
}

export default function VerCotizacionScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;

  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const { paddingTop: contentPaddingTop, paddingBottom: contentPaddingBottom } = useContentPadding();
  const fixedButtonBottom = useFixedButtonBottom();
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
  const [notasAlManager, setNotasAlManager] = useState('');
  const snackbarAnim = useState(() => new Animated.Value(0))[0];
  const [itemsVisibleCount, setItemsVisibleCount] = useState(ITEMS_POR_PAGINA);

  useEffect(() => {
    if (!cotizacionId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const [cot, itemsApi] = await Promise.all([
          obtenerCotizacion(cotizacionId),
          obtenerItemsCotizacion(cotizacionId),
        ]);
        if (cancelled) return;
        setCotizacion(cot);
        setItems(
          itemsApi.map((i) => ({
            examen_id: i.examen_id,
            nombre: i.nombre,
            cantidad: i.cantidad,
            precio_base: i.precio_base,
            precio_final: i.precio_final,
          }))
        );
        if (cot.pedido_id) {
          const ped = await obtenerPedido(cot.pedido_id);
          if (!cancelled) setPedido(ped);
        }
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Error al cargar');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cotizacionId, obtenerCotizacion, obtenerItemsCotizacion, obtenerPedido]);

  useFocusEffect(
    useCallback(() => {
      if (!cotizacionId) return;
      obtenerItemsCotizacion(cotizacionId).then((itemsApi) => {
        setItems(
          itemsApi.map((i) => ({
            examen_id: i.examen_id,
            nombre: i.nombre,
            cantidad: i.cantidad,
            precio_base: i.precio_base,
            precio_final: i.precio_final,
          }))
        );
      }).catch(() => {});
    }, [cotizacionId, obtenerItemsCotizacion])
  );

  const readOnly = useMemo(
    () => (cotizacion?.estado ? ESTADOS_SOLO_LECTURA.includes(cotizacion.estado) : true),
    [cotizacion?.estado]
  );
  const puedeEnviarAlManager =
    cotizacion?.estado === 'BORRADOR' ||
    (cotizacion?.estado === 'ENVIADA' && cotizacion?.creador_tipo === 'CLIENTE');
  const puedeEnviarAlCliente = cotizacion?.estado === 'APROBADA_POR_MANAGER';

  /** Si algún ítem se desvía más de 20% del precio base, el vendedor debe enviar al manager. Si no, puede ir directo al cliente. Sin precio base (0) no aplicamos la regla. */
  const requiereAprobacionManager = items.some((item) => {
    const base = Number(item.precio_base) || 0;
    const final = Number(item.precio_final) ?? 0;
    if (base === 0) return false; // Sin base no hay variación porcentual → no exigir manager
    const variacionPct = Math.abs((final - base) / base);
    return variacionPct > 0.2;
  });

  const itemsFiltrados = useMemo(() => {
    return items
      .filter((i) => !buscarExamenTabla.trim() || i.nombre.toLowerCase().includes(buscarExamenTabla.trim().toLowerCase()))
      .filter((i) => {
        if (!soloConVariacion) return true;
        return Math.abs(i.precio_final - i.precio_base) > 0.001;
      })
      .map((item) => ({ item, originalIndex: items.findIndex((i) => i.examen_id === item.examen_id) }));
  }, [items, buscarExamenTabla, soloConVariacion]);

  const itemsFiltradosPaginated = useMemo(
    () => itemsFiltrados.slice(0, itemsVisibleCount),
    [itemsFiltrados, itemsVisibleCount]
  );
  const hayMasItems = itemsFiltrados.length > itemsVisibleCount;

  useEffect(() => {
    setItemsVisibleCount(ITEMS_POR_PAGINA);
  }, [buscarExamenTabla, soloConVariacion]);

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
    }, 3000);
    return () => clearTimeout(t);
  }, [undoItem]);

  const handleActualizarItem = (index: number, field: 'cantidad' | 'precio_final', value: number) => {
    setItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const total = items.reduce((s, i) => s + i.precio_final * i.cantidad, 0);

  const handleGuardarCambios = useCallback(async () => {
    if (!cotizacionId || items.length === 0) return;
    const itemsFormato = items.map((i) => ({
      examen_id: i.examen_id,
      nombre: i.nombre,
      cantidad: i.cantidad,
      precio_base: i.precio_base,
      precio_final: i.precio_final,
    }));
    try {
      await actualizarCotizacion(cotizacionId, { items: itemsFormato });
      router.back();
    } catch {
      // error en hook
    }
  }, [cotizacionId, items, actualizarCotizacion]);

  const handleEnviarAlManager = useCallback(async () => {
    if (!cotizacionId) return;
    setEnviandoAlManager(true);
    try {
      const itemsFormato = items.map((i) => ({
        examen_id: i.examen_id,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base,
        precio_final: i.precio_final,
      }));
      await actualizarCotizacion(cotizacionId, { items: itemsFormato });
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_MANAGER', {
        notas_manager: notasAlManager.trim() || undefined,
      });
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_MANAGER' } : null));
    } catch {
      // error en hook
    } finally {
      setEnviandoAlManager(false);
    }
  }, [cotizacionId, items, notasAlManager, actualizarCotizacion, actualizarEstado]);

  const handleEnviarAlCliente = useCallback(async () => {
    if (!cotizacionId) return;
    setEnviandoAlCliente(true);
    try {
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_CLIENTE');
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_CLIENTE' } : null));
    } catch {
      // error en hook
    } finally {
      setEnviandoAlCliente(false);
    }
  }, [cotizacionId, actualizarEstado]);

  /** Enviar directo al cliente (sin pasar por manager): guarda ítems y luego actualiza estado. */
  const handleEnviarDirectoAlCliente = useCallback(async () => {
    if (!cotizacionId || items.length === 0) return;
    setEnviandoAlCliente(true);
    try {
      const itemsFormato = items.map((i) => ({
        examen_id: i.examen_id,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base,
        precio_final: i.precio_final,
      }));
      await actualizarCotizacion(cotizacionId, { items: itemsFormato });
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_CLIENTE');
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_CLIENTE' } : null));
    } catch {
      // error en hook
    } finally {
      setEnviandoAlCliente(false);
    }
  }, [cotizacionId, items, actualizarCotizacion, actualizarEstado]);

  if (!cotizacionId) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText style={styles.error}>Cotización no especificada</ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (loading) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando cotización...</ThemedText>
          </View>
        </View>
      </ThemedView>
    );
  }

  if (loadError || !cotizacion) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText style={styles.error}>{loadError || 'Cotización no encontrada'}</ThemedText>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20', paddingTop: contentPaddingTop }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="subtitle" style={[styles.title, { color: '#000' }]}>
            {readOnly ? 'Ver cotización' : 'Editar cotización'}
          </ThemedText>
        </View>
        <ThemedText style={styles.subtitle}>
          {readOnly
            ? 'Solo lectura. No se pueden modificar ítems.'
            : 'Edite cantidad y precios. Guarde los cambios.'}
        </ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.infoCard, { borderColor: primaryColor + '25' }]}>
          <View style={styles.infoRow}>
            <View style={styles.infoBlock}>
              <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Estado</ThemedText>
              {cotizacion.estado && (() => {
                const { label, color, bgColor } = getEstadoLabel(cotizacion.estado, cotizacion.creador_tipo);
                return (
                  <View style={[styles.estadoBadgeWrap, { backgroundColor: bgColor }]}>
                    <ThemedText style={[styles.estadoBadgeText, { color }]}>{label}</ThemedText>
                  </View>
                );
              })()}
            </View>
            <View style={styles.infoBlock}>
              <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Cliente</ThemedText>
              <ThemedText style={styles.infoValue} numberOfLines={1}>{cotizacion.cliente_nombre}</ThemedText>
            </View>
          </View>
          <View style={styles.infoRow}>
            <View style={styles.infoBlock}>
              <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Cotización</ThemedText>
              <ThemedText style={styles.infoValue} numberOfLines={1}>{cotizacion.numero_cotizacion}</ThemedText>
            </View>
            <View style={styles.infoBlock}>
              <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Pedido</ThemedText>
              {pedido ? (
                <TouchableOpacity
                  onPress={() => router.push({ pathname: '/detalle-pedido', params: { id: String(pedido.id) } })}
                  activeOpacity={0.7}
                >
                  <ThemedText style={[styles.infoValue, { textDecorationLine: 'underline' }]} numberOfLines={1}>
                    {pedido.numero_pedido}
                  </ThemedText>
                </TouchableOpacity>
              ) : (
                <ThemedText style={styles.infoValue} numberOfLines={1}>—</ThemedText>
              )}
            </View>
          </View>
        </View>

        <ThemedText style={styles.sectionTitle}>Ítems de la cotización</ThemedText>
        {!readOnly && (
          <ThemedText style={styles.sectionSubtitle}>Edite cantidad y precio. Deslice a la izquierda para quitar.</ThemedText>
        )}

        {!readOnly && items.length > 0 && (
          <>
            <View style={[styles.buscarTablaWrap, { borderColor: primaryColor + '25' }]}>
              <Ionicons name="search" size={18} color={primaryColor} />
              <TextInput
                style={styles.buscarTablaInput}
                placeholder="Buscar en la lista..."
                placeholderTextColor="#999"
                value={buscarExamenTabla}
                onChangeText={setBuscarExamenTabla}
                autoCapitalize="none"
              />
            </View>
            <TouchableOpacity
              style={[
                styles.filtroVariacionChip,
                { borderColor: primaryColor + '40' },
                soloConVariacion && { backgroundColor: primaryColor, borderColor: primaryColor },
              ]}
              onPress={() => setSoloConVariacion((v) => !v)}
              activeOpacity={0.7}
            >
              <Ionicons
                name="pricetag"
                size={16}
                color={soloConVariacion ? '#fff' : primaryColor}
                style={styles.filtroVariacionIcon}
              />
              <ThemedText style={[styles.filtroVariacionText, { color: soloConVariacion ? '#fff' : primaryColor }]}>
                Solo con variación
              </ThemedText>
            </TouchableOpacity>
          </>
        )}

        {items.length === 0 ? (
          <View style={[styles.tablaVacia, { borderColor: primaryColor + '25' }]}>
            <Ionicons name="list-outline" size={40} color={primaryColor} style={{ opacity: 0.5 }} />
            <ThemedText style={styles.tablaVaciaText}>
              {readOnly ? 'Sin ítems.' : 'Sin ítems. Agregue exámenes más abajo.'}
            </ThemedText>
          </View>
        ) : (
          <View style={[styles.tabla, { borderColor: primaryColor + '20' }]}>
            <View style={[styles.tablaHeader, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '30' }]}>
              <View style={styles.tablaColNombre}>
                <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Examen</ThemedText>
              </View>
              <View style={styles.tablaColCant}>
                <ThemedText style={[styles.tablaHeaderText, { color: primaryColor }]}>Cant.</ThemedText>
              </View>
              <View style={styles.tablaColPrecio}>
                <ThemedText style={[styles.tablaHeaderText, styles.tablaHeaderCenter, { color: primaryColor }]}>Precio</ThemedText>
              </View>
            </View>
            {itemsFiltrados.length === 0 ? (
              <View style={[styles.tablaRowWrapper, styles.tablaRowEmpty, { borderBottomColor: primaryColor + '12' }]}>
                <ThemedText style={styles.tablaVaciaText}>
                  {buscarExamenTabla.trim()
                    ? 'Ningún examen coincide con la búsqueda'
                    : soloConVariacion
                      ? 'Ningún examen tiene variación de precio'
                      : 'Sin exámenes'}
                </ThemedText>
              </View>
            ) : (
              itemsFiltradosPaginated.map(({ item, originalIndex }) => {
                const esDiferenteAlBase = Math.abs(item.precio_final - item.precio_base) > 0.001;
                const es20MasBarato = item.precio_base > 0 && item.precio_final <= item.precio_base * 0.8;
                const variacionMayor20 = item.precio_base > 0 && (item.precio_final - item.precio_base) / item.precio_base > 0.2;
                const iconoAlerta = esDiferenteAlBase ? 'warning' : null;
                const colorIcono = es20MasBarato ? '#c53030' : '#cc8800';
                const rowContent = (
                  <View style={[styles.tablaRowWrapper, { borderBottomColor: primaryColor + '12' }]}>
                    <View style={styles.tablaRow}>
                      <View style={styles.tablaColNombre}>
                        <ThemedText style={styles.tablaNombre} textBreakStrategy="balanced">{item.nombre}</ThemedText>
                      </View>
                      <View style={styles.tablaColCant}>
                        {readOnly ? (
                          <ThemedText style={styles.tablaNombre}>{item.cantidad}</ThemedText>
                        ) : (
                          <TextInput
                            style={[styles.inputCant, { borderColor: primaryColor + '40' }]}
                            keyboardType="numeric"
                            value={String(item.cantidad)}
                            onChangeText={(t) => handleActualizarItem(originalIndex, 'cantidad', parseInt(t, 10) || 0)}
                          />
                        )}
                      </View>
                      <View style={styles.tablaColPrecio}>
                        <View style={styles.tablaPrecioWrap}>
                          {!readOnly && (
                            <View style={styles.tablaPrecioIcon}>
                              {iconoAlerta ? (
                                <TouchableOpacity
                                  onLongPress={() => setPrecioBaseVisible(item.examen_id)}
                                  onPressOut={() => setPrecioBaseVisible(null)}
                                  delayLongPress={300}
                                >
                                  <Ionicons name={iconoAlerta} size={18} color={colorIcono} />
                                </TouchableOpacity>
                              ) : (
                                <View style={{ width: 18 }} />
                              )}
                            </View>
                          )}
                          <View style={styles.tablaPrecioCol}>
                            {readOnly ? (
                              <ThemedText style={[styles.tablaNombre, { color: primaryColor }]}>
                                S/ {item.precio_final.toFixed(2)}
                              </ThemedText>
                            ) : precioBaseVisible === item.examen_id ? (
                              <View style={[styles.inputPrecio, styles.precioBaseOverlay, { borderColor: primaryColor }]}>
                                <ThemedText style={[styles.precioBaseText, { color: primaryColor }]}>
                                  {item.precio_base.toFixed(2)}
                                </ThemedText>
                              </View>
                            ) : (
                              <TextInput
                                style={[
                                  styles.inputPrecio,
                                  { borderColor: primaryColor + '40' },
                                  (variacionMayor20 || es20MasBarato) && styles.inputWarning,
                                  es20MasBarato && styles.inputDanger,
                                ]}
                                keyboardType="numeric"
                                value={String(item.precio_final)}
                                onChangeText={(t) => handleActualizarItem(originalIndex, 'precio_final', parseFloat(t) || 0)}
                              />
                            )}
                          </View>
                        </View>
                      </View>
                    </View>
                  </View>
                );
                if (readOnly) return <View key={item.examen_id}>{rowContent}</View>;
                return (
                  <Swipeable
                    key={item.examen_id}
                    renderLeftActions={() => <View style={[styles.swipeDelete, { width: 200 }]} />}
                    friction={1}
                    overshootLeft
                    leftThreshold={80}
                    onSwipeableWillOpen={(direction) => direction === 'left' && handleQuitarItem(originalIndex)}
                  >
                    {rowContent}
                  </Swipeable>
                );
              })
            )}
            {!readOnly && hayMasItems && (
              <TouchableOpacity
                style={[styles.cargarMasRow, { borderTopColor: primaryColor + '20' }]}
                onPress={() => setItemsVisibleCount((c) => c + ITEMS_POR_PAGINA)}
                activeOpacity={0.7}
              >
                <ThemedText style={[styles.cargarMasText, { color: primaryColor }]}>
                  Ver más ({itemsFiltrados.length - itemsVisibleCount} restantes)
                </ThemedText>
                <Ionicons name="chevron-down" size={22} color={primaryColor} />
              </TouchableOpacity>
            )}
          </View>
        )}

        {!readOnly && (
          <TouchableOpacity
            style={[styles.btnAgregarExamenes, { borderColor: primaryColor, backgroundColor: primaryColor + '12' }]}
            onPress={() => router.push({ pathname: '/agregar-examen-cotizacion', params: { cotizacionId: String(cotizacionId) } })}
            activeOpacity={0.7}
          >
            <Ionicons name="add-circle-outline" size={24} color={primaryColor} />
            <ThemedText style={[styles.btnAgregarExamenesText, { color: primaryColor }]}>Agregar exámenes</ThemedText>
            <Ionicons name="chevron-forward" size={20} color={primaryColor} />
          </TouchableOpacity>
        )}

        {items.length > 0 && (
          <View style={[styles.totalRow, { borderTopColor: primaryColor + '30' }]}>
            <ThemedText style={styles.totalLabel}>Total</ThemedText>
            <ThemedText style={[styles.totalValue, { color: primaryColor }]}>S/ {total.toFixed(2)}</ThemedText>
          </View>
        )}

        {cotizacion.notas_manager && (
          <View style={[styles.notasManagerBox, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '08' }]}>
            <ThemedText style={[styles.notasManagerLabel, { color: primaryColor }]}>Notas del manager</ThemedText>
            <ThemedText style={styles.notasManagerText}>{cotizacion.notas_manager}</ThemedText>
          </View>
        )}

        <View style={styles.spacer} />
      </ScrollView>

      {!readOnly && undoItem && (
        <Animated.View
          style={[
            styles.snackbar,
            { backgroundColor: '#fff', borderColor: primaryColor + '40', bottom: fixedButtonBottom },
            { transform: [{ translateY: snackbarAnim.interpolate({ inputRange: [0, 1], outputRange: [100, 0] }) }] },
          ]}
        >
          <ThemedText style={styles.snackbarText}>Elemento eliminado</ThemedText>
          <TouchableOpacity onPress={handleUndo} style={[styles.snackbarBtn, { borderColor: primaryColor }]}>
            <ThemedText style={[styles.snackbarBtnText, { color: primaryColor }]}>Deshacer</ThemedText>
          </TouchableOpacity>
        </Animated.View>
      )}

      {!readOnly && items.length > 0 && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '15', paddingBottom: contentPaddingBottom }]}>
          {puedeEnviarAlManager && (
            <View style={styles.footerEnvioRazon}>
              <ThemedText style={[styles.footerEnvioRazonText, { color: primaryColor }]}>
                {requiereAprobacionManager
                  ? 'Al menos un precio se desvía más del 20% del base → enviar al manager.'
                  : 'Precios dentro del límite → puede enviar directo al cliente.'}
              </ThemedText>
            </View>
          )}
          {puedeEnviarAlManager && requiereAprobacionManager && (
            <View style={[styles.notasManagerWrap, { borderColor: primaryColor + '30' }]}>
              <ThemedText style={[styles.notasManagerLabel, { color: primaryColor }]}>Notas al manager (opcional)</ThemedText>
              <TextInput
                style={[styles.notasManagerInput, { borderColor: primaryColor + '40' }]}
                placeholder="Ej: Descuento por volumen acordado con el cliente"
                placeholderTextColor="#999"
                value={notasAlManager}
                onChangeText={setNotasAlManager}
                multiline
                numberOfLines={2}
              />
            </View>
          )}
          <View style={styles.footerActions}>
            <TouchableOpacity
              style={[styles.btnFooter, styles.btnGuardar, { borderColor: primaryColor }]}
              onPress={handleGuardarCambios}
            >
              <Ionicons name="create-outline" size={22} color={primaryColor} />
              <ThemedText style={[styles.btnFooterText, { color: primaryColor }]}>Guardar cambios</ThemedText>
            </TouchableOpacity>
            {puedeEnviarAlManager && requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnAprobar, { backgroundColor: primaryColor }]}
                onPress={handleEnviarAlManager}
                disabled={enviandoAlManager}
              >
                {enviandoAlManager ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="person" size={22} color="#fff" />
                    <ThemedText style={[styles.btnFooterText, styles.btnAprobarText]}>Enviar al manager</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
            {puedeEnviarAlManager && !requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnAprobar, { backgroundColor: primaryColor }]}
                onPress={handleEnviarDirectoAlCliente}
                disabled={enviandoAlCliente}
              >
                {enviandoAlCliente ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="send" size={22} color="#fff" />
                    <ThemedText style={[styles.btnFooterText, styles.btnAprobarText]}>Enviar al cliente</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {readOnly && puedeEnviarAlCliente && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '15', paddingBottom: contentPaddingBottom }]}>
          <TouchableOpacity
            style={[styles.btnFooter, styles.btnAprobar, { backgroundColor: primaryColor }]}
            onPress={handleEnviarAlCliente}
            disabled={enviandoAlCliente}
          >
            {enviandoAlCliente ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="send" size={22} color="#fff" />
                <ThemedText style={[styles.btnFooterText, styles.btnAprobarText]}>Enviar al cliente</ThemedText>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 1000, alignSelf: 'center', width: '100%' },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  backBtn: { padding: 4 },
  title: { flex: 1, marginBottom: 0 },
  subtitle: { fontSize: 14, opacity: 0.75, marginTop: 0 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 24 },
  error: { fontSize: 16, padding: 20 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  infoCard: { borderRadius: 14, padding: 18, borderWidth: 1, marginBottom: 24 },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  infoBlock: { minWidth: 140, flex: 1 },
  infoLabel: { fontSize: 12, fontWeight: '600', opacity: 0.7, marginBottom: 4 },
  infoValue: { fontSize: 15, fontWeight: '600' },
  infoValueRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  infoEstadoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    gap: 12,
  },
  estadoBadgeWrap: {
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 10,
    alignSelf: 'flex-start',
  },
  estadoBadgeText: { fontSize: 13, fontWeight: '600' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  sectionTitleSpaced: { marginTop: 8 },
  sectionSubtitle: { fontSize: 14, opacity: 0.7, marginBottom: 12 },
  btnAgregarExamenes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 16,
    marginBottom: 8,
  },
  btnAgregarExamenesText: { fontSize: 15, fontWeight: '600' },
  tablaVacia: { padding: 32, borderRadius: 14, borderWidth: 1, alignItems: 'center', gap: 12 },
  tablaVaciaText: { fontSize: 14, opacity: 0.7 },
  cargarMasRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderTopWidth: 1,
  },
  cargarMasText: { fontSize: 14, fontWeight: '600' },
  buscarTablaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  buscarTablaInput: { flex: 1, fontSize: 15, color: '#334155' },
  filtroVariacionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  filtroVariacionIcon: { marginRight: 6 },
  filtroVariacionText: { fontSize: 13, fontWeight: '600' },
  tabla: { borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1.5,
    minHeight: 44,
  },
  tablaHeaderText: { fontSize: 12, fontWeight: '700' },
  tablaHeaderCenter: { textAlign: 'right', alignSelf: 'stretch', paddingRight: 20 },
  tablaRowWrapper: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  tablaRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 58,
  },
  tablaRowEmpty: { justifyContent: 'center', paddingVertical: 20 },
  swipeDelete: { width: 200, marginVertical: 2 },
  snackbar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 8,
  },
  snackbarText: { color: '#334155', fontSize: 14 },
  snackbarBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, backgroundColor: '#fff' },
  snackbarBtnText: { fontSize: 14, fontWeight: '600' },
  tablaColNombre: { flex: 1, minWidth: 0, paddingRight: 8, justifyContent: 'center' },
  tablaColCant: { width: 52, alignItems: 'center', justifyContent: 'center' },
  tablaColPrecio: { width: 120, alignItems: 'flex-end', justifyContent: 'center' },
  tablaNombre: { fontSize: 13, fontWeight: '600' },
  tablaPrecioWrap: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end' },
  tablaPrecioIcon: { width: 24, alignItems: 'center', marginRight: 4 },
  tablaPrecioCol: { flexDirection: 'column', alignItems: 'flex-end' },
  precioBaseOverlay: { justifyContent: 'center', alignItems: 'flex-end' },
  precioBaseText: { fontSize: 14, fontWeight: '600' },
  inputCant: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    textAlign: 'center',
    width: 48,
  },
  inputPrecio: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 6,
    fontSize: 14,
    textAlign: 'right',
    width: 64,
  },
  inputWarning: { borderColor: '#cc8800' },
  inputDanger: { borderColor: '#c53030' },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 20,
    marginTop: 20,
    borderTopWidth: 1,
  },
  totalLabel: { fontSize: 18, fontWeight: '700' },
  totalValue: { fontSize: 22, fontWeight: '700' },
  notasManagerBox: {
    marginTop: 20,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  notasManagerLabel: { fontSize: 13, fontWeight: '600', marginBottom: 8 },
  notasManagerText: { fontSize: 15, lineHeight: 22, opacity: 0.9 },
  spacer: { height: 20 },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    flexDirection: 'column',
    gap: 12,
  },
  footerActions: {
    flexDirection: 'row',
    gap: 12,
  },
  footerEnvioRazon: {
    marginBottom: 8,
  },
  footerEnvioRazonText: {
    fontSize: 12,
    fontWeight: '500',
  },
  notasManagerWrap: {
    marginBottom: 4,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  notasManagerInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 56,
    textAlignVertical: 'top',
  },
  btnFooter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  btnGuardar: { borderWidth: 1.5 },
  btnAprobar: {},
  btnFooterText: { fontWeight: '600', fontSize: 14 },
  btnAprobarText: { color: '#fff' },
});
