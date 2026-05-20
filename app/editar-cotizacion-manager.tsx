import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Pressable,
  ScrollView,
  TextInput,
  Platform,
  Animated,
  ActivityIndicator,
  Alert,
  Modal,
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
import { api } from '@/services/api';
import { storage } from '@/services/storage';

const SNACKBAR_BOTTOM = typeof Platform !== 'undefined' && Platform.OS === 'ios' ? 100 : 90;

type ItemEdit = {
  examen_id: number;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
};

const ITEMS_POR_PAGINA = 5;

export default function EditarCotizacionManagerScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;

  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const { paddingTop: contentPaddingTop, paddingBottom: contentPaddingBottom } = useContentPadding();
  const fixedButtonBottom = useFixedButtonBottom();
  const { obtenerCotizacion, obtenerItemsCotizacion } = useCotizaciones();
  const { obtenerPedido } = usePedidos();

  const [cotizacion, setCotizacion] = useState<Awaited<ReturnType<typeof obtenerCotizacion>> | null>(null);
  const [pedido, setPedido] = useState<PedidoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [items, setItems] = useState<ItemEdit[]>([]);
  const [buscarExamenTabla, setBuscarExamenTabla] = useState('');
  const [soloConVariacion, setSoloConVariacion] = useState(false);
  const [precioBaseVisible, setPrecioBaseVisible] = useState<number | null>(null);
  const [undoItem, setUndoItem] = useState<{ item: ItemEdit; originalIndex: number } | null>(null);
  const [notasManager, setNotasManager] = useState('');
  const [confirmarAprobarVisible, setConfirmarAprobarVisible] = useState(false);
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
        setNotasManager(cot.notas_manager ?? '');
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

  const enviarActualizacion = useCallback(
    async (opts: { estado?: 'APROBADA_POR_MANAGER'; notas_manager?: string }) => {
      if (!cotizacionId || items.length === 0) return;
      setSaveError(null);
      setSaving(true);
      const itemsFormato = items.map((i) => ({
        examen_id: i.examen_id,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base,
        precio_final: i.precio_final,
      }));
      try {
        const token = await storage.getToken();
        if (!token) {
          setSaveError('Debes iniciar sesión');
          return;
        }
        const body: Record<string, unknown> = {
          items: itemsFormato,
          notas_manager: opts.notas_manager ?? (notasManager.trim() || undefined),
        };
        if (opts.estado) body.estado = opts.estado;
        await api.request<{ cotizacion: unknown }>(`/api/cotizaciones/${cotizacionId}`, {
          method: 'PUT',
          token,
          body,
        });
        router.back();
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Error al guardar';
        setSaveError(msg);
        Alert.alert('Error', msg);
      } finally {
        setSaving(false);
      }
    },
    [cotizacionId, items, notasManager]
  );

  const handleGuardarCambios = useCallback(() => {
    if (saving) return;
    enviarActualizacion({});
  }, [saving, enviarActualizacion]);

  const handleAprobar = useCallback(() => {
    if (saving) return;
    setConfirmarAprobarVisible(true);
  }, [saving]);

  const confirmarAprobar = useCallback(() => {
    setConfirmarAprobarVisible(false);
    enviarActualizacion({ estado: 'APROBADA_POR_MANAGER' });
  }, [enviarActualizacion]);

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

  /** Ocultar botones cuando la cotización ya fue aprobada por el manager o por el cliente. */
  const yaAprobada =
    cotizacion.estado === 'APROBADA' || cotizacion.estado === 'APROBADA_POR_MANAGER';

  /** Determina los colores del pill de estado de la cotización. */
  const estadoCotPill = (() => {
    if (yaAprobada) return { bg: '#dcfce7', fg: '#16a34a', label: 'Aprobada por manager' };
    if (cotizacion.estado === 'ENVIADA_AL_MANAGER')
      return { bg: '#6366f118', fg: '#6366f1', label: 'Por revisar' };
    if (cotizacion.estado === 'RECHAZADA' || (cotizacion as any).estado === 'COTIZACION_RECHAZADA')
      return { bg: '#fee2e2', fg: '#dc2626', label: 'Rechazada' };
    return { bg: primaryColor + '18', fg: primaryColor, label: String(cotizacion.estado ?? '—') };
  })();

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
        <View style={[styles.headerHero, { borderBottomColor: primaryColor + '22', paddingTop: contentPaddingTop, backgroundColor: '#fff' }]}>
          <View style={styles.headerRow}>
            <TouchableOpacity
              style={[styles.backBtnCircle, { backgroundColor: primaryColor + '18' }]}
              onPress={() => router.back()}
            >
              <Ionicons name="arrow-back" size={22} color={primaryColor} />
            </TouchableOpacity>
            <View style={styles.headerTitleCol}>
              <ThemedText style={styles.headerEyebrow}>Bandeja de entrada</ThemedText>
              <ThemedText type="subtitle" style={styles.title}>
                Revisar cotización
              </ThemedText>
            </View>
            <View style={[styles.estadoCotPill, { backgroundColor: estadoCotPill.bg }]}>
              <ThemedText style={[styles.estadoCotPillText, { color: estadoCotPill.fg }]} numberOfLines={1}>
                {estadoCotPill.label}
              </ThemedText>
            </View>
          </View>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Resumen: cotización, cliente, pedido */}
        <View style={[styles.infoCard, { borderColor: primaryColor + '25' }]}>
          <View style={styles.infoRow}>
            <View style={styles.infoBlock}>
              <View style={[styles.infoIconWrap, { backgroundColor: primaryColor + '15' }]}>
                <Ionicons name="document-text-outline" size={16} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Cotización</ThemedText>
                <ThemedText style={styles.infoValue} numberOfLines={1}>{cotizacion.numero_cotizacion}</ThemedText>
              </View>
            </View>
            <View style={styles.infoBlock}>
              <View style={[styles.infoIconWrap, { backgroundColor: primaryColor + '15' }]}>
                <Ionicons name="business-outline" size={16} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Cliente</ThemedText>
                <ThemedText style={styles.infoValue} numberOfLines={1}>{cotizacion.cliente_nombre}</ThemedText>
              </View>
            </View>
            {pedido && (
              <View style={styles.infoBlock}>
                <View style={[styles.infoIconWrap, { backgroundColor: primaryColor + '15' }]}>
                  <Ionicons name="cube-outline" size={16} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Pedido</ThemedText>
                  <ThemedText style={styles.infoValue} numberOfLines={1}>{pedido.numero_pedido}</ThemedText>
                </View>
              </View>
            )}
          </View>
        </View>

        {/* Sección: Ítems de la cotización */}
        <ThemedText style={styles.sectionTitle}>Ítems de la cotización</ThemedText>
        <ThemedText style={styles.sectionSubtitle}>
          {yaAprobada ? 'Vista de solo lectura.' : 'Edite cantidad y precio. Deslice a la izquierda para quitar.'}
        </ThemedText>

        {items.length > 0 && (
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
              <ThemedText
                style={[
                  styles.filtroVariacionText,
                  { color: soloConVariacion ? '#fff' : primaryColor },
                ]}
              >
                Solo con variación
              </ThemedText>
            </TouchableOpacity>
          </>
        )}

        {items.length === 0 ? (
          <View style={[styles.tablaVacia, { borderColor: primaryColor + '25', backgroundColor: '#fff' }]}>
            <View style={[styles.tablaVaciaIcon, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons name="list-outline" size={28} color={primaryColor} />
            </View>
            <ThemedText style={styles.tablaVaciaTitle}>Sin ítems en la cotización</ThemedText>
            <ThemedText style={styles.tablaVaciaText}>Use el botón de abajo para agregar exámenes.</ThemedText>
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
                const renderLeftActions = () => (
                  <View style={[styles.swipeDelete, { width: 200 }]} />
                );
                const rowContent = (
                  <View style={[styles.tablaRowWrapper, { borderBottomColor: primaryColor + '12' }]}>
                    <View style={styles.tablaRow}>
                      <View style={styles.tablaColNombre}>
                        <ThemedText style={styles.tablaNombre} textBreakStrategy="balanced">{item.nombre}</ThemedText>
                      </View>
                      <View style={styles.tablaColCant}>
                        <TextInput
                          style={[styles.inputCant, { borderColor: primaryColor + '40' }]}
                          keyboardType="numeric"
                          value={String(item.cantidad)}
                          onChangeText={(t) => !yaAprobada && handleActualizarItem(originalIndex, 'cantidad', parseInt(t, 10) || 0)}
                          editable={!yaAprobada}
                        />
                      </View>
                      <View style={styles.tablaColPrecio}>
                        <View style={styles.tablaPrecioWrap}>
                          <View style={styles.tablaPrecioIcon}>
                            {iconoAlerta && !yaAprobada ? (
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
                          <View style={styles.tablaPrecioCol}>
                            {precioBaseVisible === item.examen_id ? (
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
                                onChangeText={(t) => !yaAprobada && handleActualizarItem(originalIndex, 'precio_final', parseFloat(t) || 0)}
                                editable={!yaAprobada}
                              />
                            )}
                          </View>
                        </View>
                      </View>
                    </View>
                  </View>
                );
                return yaAprobada ? (
                  <View key={item.examen_id}>{rowContent}</View>
                ) : (
                  <Swipeable
                    key={item.examen_id}
                    renderLeftActions={renderLeftActions}
                    friction={1}
                    overshootLeft={true}
                    leftThreshold={80}
                    onSwipeableWillOpen={(direction) => direction === 'left' && handleQuitarItem(originalIndex)}
                  >
                    {rowContent}
                  </Swipeable>
                );
              })
            )}
            {hayMasItems && (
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

        {/* Botón: Agregar exámenes (solo si no está aprobada) */}
        {!yaAprobada && (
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

        {/* Total */}
        {items.length > 0 && (
          <View style={[styles.totalRow, { borderColor: primaryColor + '30' }]}>
            <View>
              <ThemedText style={styles.totalLabel}>Total a cobrar</ThemedText>
              <ThemedText style={[styles.totalSubLabel]}>{items.length} ítem{items.length === 1 ? '' : 's'}</ThemedText>
            </View>
            <ThemedText style={[styles.totalValue, { color: primaryColor }]}>S/ {total.toFixed(2)}</ThemedText>
          </View>
        )}

        <View style={[styles.notasManagerWrap, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.notasManagerLabel, { color: primaryColor }]}>Notas para el cliente (opcional)</ThemedText>
          <TextInput
            style={[styles.notasManagerInput, { borderColor: primaryColor + '40' }]}
            placeholder="Ej: Se agregó examen X; precios según convenio."
            placeholderTextColor="#999"
            value={notasManager}
            onChangeText={setNotasManager}
            multiline
            numberOfLines={3}
          />
        </View>

        <View style={styles.spacer} />
        </ScrollView>

        {undoItem && (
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

        <Modal
        visible={confirmarAprobarVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmarAprobarVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setConfirmarAprobarVisible(false)}>
          <Pressable style={[styles.modalConfirmBox, { borderColor: primaryColor + '40' }]} onPress={(e) => e.stopPropagation()}>
            <ThemedText style={[styles.modalConfirmTitle, { color: primaryColor }]}>Confirmar aprobación</ThemedText>
            <ThemedText style={styles.modalConfirmMessage}>
              ¿Está seguro de que desea aprobar esta cotización? Quedará lista para enviar al cliente.
            </ThemedText>
            <View style={styles.modalConfirmActions}>
              <Pressable
                style={[styles.modalConfirmBtn, styles.modalConfirmBtnCancel, { borderColor: primaryColor }]}
                onPress={() => setConfirmarAprobarVisible(false)}
              >
                <ThemedText style={[styles.modalConfirmBtnText, { color: primaryColor }]}>Cancelar</ThemedText>
              </Pressable>
              <Pressable
                style={[styles.modalConfirmBtn, styles.modalConfirmBtnOk, { backgroundColor: primaryColor }]}
                onPress={confirmarAprobar}
              >
                <ThemedText style={[styles.modalConfirmBtnText, styles.modalConfirmBtnTextOk]}>Aprobar</ThemedText>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
        </Modal>

        {saveError && (
        <View style={[styles.saveErrorBox, { borderColor: '#dc2626', backgroundColor: '#fef2f2' }]}>
          <Ionicons name="alert-circle" size={20} color="#dc2626" />
          <ThemedText style={styles.saveErrorText}>{saveError}</ThemedText>
          <TouchableOpacity onPress={() => setSaveError(null)} style={styles.saveErrorDismiss}>
            <Ionicons name="close" size={20} color="#dc2626" />
          </TouchableOpacity>
        </View>
        )}
        {items.length > 0 && !yaAprobada && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '15', paddingBottom: contentPaddingBottom }]}>
          <Pressable
            style={({ pressed }: { pressed: boolean }) => [
              styles.btnFooter,
              styles.btnGuardar,
              { borderColor: primaryColor },
              (saving || pressed) && { opacity: 0.7 },
            ]}
            onPress={handleGuardarCambios}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color={primaryColor} />
            ) : (
              <Ionicons name="create-outline" size={22} color={primaryColor} />
            )}
            <ThemedText style={[styles.btnFooterText, { color: primaryColor }]}>
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </ThemedText>
          </Pressable>
          <Pressable
            style={({ pressed }: { pressed: boolean }) => [
              styles.btnFooter,
              styles.btnAprobar,
              { backgroundColor: primaryColor },
              (saving || pressed) && { opacity: 0.7 },
            ]}
            onPress={handleAprobar}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="checkmark-circle" size={22} color="#fff" />
            )}
            <ThemedText style={[styles.btnFooterText, styles.btnAprobarText]}>{saving ? 'Guardando…' : 'Aprobar'}</ThemedText>
          </Pressable>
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
  headerHero: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerTitleCol: { flex: 1, minWidth: 0 },
  headerEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    opacity: 0.6,
    marginBottom: 2,
  },
  backBtn: { padding: 4 },
  backBtnCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: { flex: 1, marginBottom: 0, fontSize: 19, fontWeight: '800' },
  estadoCotPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    maxWidth: 160,
  },
  estadoCotPillText: { fontSize: 11, fontWeight: '800' },
  subtitle: { fontSize: 14, opacity: 0.75, marginTop: 0 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 24 },
  error: { fontSize: 16, padding: 20 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  infoCard: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    marginBottom: 18,
    backgroundColor: '#fff',
  },
  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  infoBlock: {
    minWidth: 160,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  infoIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 2,
    opacity: 0.85,
  },
  infoValue: { fontSize: 14, fontWeight: '700' },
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
  tablaVacia: {
    padding: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  tablaVaciaIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  tablaVaciaTitle: { fontSize: 15, fontWeight: '700' },
  tablaVaciaText: { fontSize: 13, opacity: 0.65, textAlign: 'center' },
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
  tabla: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1.5,
    minHeight: 44,
  },
  tablaHeaderText: { fontSize: 12, fontWeight: '700' },
  tablaHeaderRight: { textAlign: 'right' },
  tablaHeaderCenter: { textAlign: 'right', alignSelf: 'stretch', paddingRight: 20 },
  tablaRowWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  tablaRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 58,
  },
  tablaRowEmpty: {
    justifyContent: 'center',
    paddingVertical: 20,
  },
  swipeDelete: {
    width: 200,
    marginVertical: 2,
  },
  snackbar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: SNACKBAR_BOTTOM,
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
  precioBaseOverlay: {
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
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
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginTop: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderTopWidth: 1,
    backgroundColor: '#fff',
  },
  totalLabel: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, opacity: 0.7 },
  totalSubLabel: { fontSize: 12, opacity: 0.55, marginTop: 2 },
  totalValue: { fontSize: 26, fontWeight: '800' },
  notasManagerWrap: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
  },
  notasManagerLabel: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  notasManagerInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  spacer: { height: 20 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalConfirmBox: {
    minWidth: 280,
    maxWidth: 400,
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
  },
  modalConfirmTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 12,
  },
  modalConfirmMessage: {
    fontSize: 15,
    opacity: 0.85,
    marginBottom: 20,
    lineHeight: 22,
  },
  modalConfirmActions: {
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'flex-end',
  },
  modalConfirmBtn: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  modalConfirmBtnCancel: { borderWidth: 1.5 },
  modalConfirmBtnOk: {},
  modalConfirmBtnText: { fontSize: 15, fontWeight: '600' },
  modalConfirmBtnTextOk: { color: '#fff' },
  saveErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderRadius: 10,
  },
  saveErrorText: { flex: 1, color: '#dc2626', fontSize: 14 },
  saveErrorDismiss: { padding: 4 },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 12,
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
