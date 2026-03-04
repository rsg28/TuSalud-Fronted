import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import { PRECIOS_BASE } from '@/constants/ventasData';
import { TODOS_LOS_EXAMENES } from '@/constants/preciosExamenes';

/** Simula búsqueda en base de datos: combina catálogos y filtra por término */
function buscarExamenesSimulado(termino: string): { id: number; nombre: string; precio_base: number }[] {
  const catalog = [
    ...PRECIOS_BASE.map((e) => ({ id: e.id, nombre: e.nombre, precio_base: e.precio })),
    ...TODOS_LOS_EXAMENES.map((e) => ({ id: e.id, nombre: e.nombre, precio_base: e.precio })),
  ];
  const unicos = catalog.filter((e, i, arr) => arr.findIndex((x) => x.id === e.id) === i);
  if (!termino.trim()) return [];
  const q = termino.trim().toLowerCase();
  return unicos.filter((e) => e.nombre.toLowerCase().includes(q)).slice(0, 5);
}

type ItemAgregado = {
  examen_id: number;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
};

export default function AgregarExamenesAdicionalesScreen() {
  const params = useLocalSearchParams<{ pedidoId: string; cotizacionBaseId: string; desdeCliente?: string }>();
  const pedidoId = params.pedidoId ? parseInt(params.pedidoId, 10) : null;
  const cotizacionBaseId = params.cotizacionBaseId ? parseInt(params.cotizacionBaseId, 10) : null;
  const desdeCliente = params.desdeCliente === '1';

  const primaryColor = useThemeColor({}, 'primary');
  const { getPedido, getCotizacion } = useVentasContext();
  const {
    cotizaciones,
    listarCotizaciones,
    obtenerItemsCotizacion,
    crearCotizacionComplementaria,
    actualizarCotizacion,
    actualizarEstado,
    loading: loadingCotizaciones,
  } = useCotizaciones();
  const { obtenerPedido } = usePedidos();

  const pedidoContext = pedidoId ? getPedido(pedidoId) : null;
  const [pedidoApi, setPedidoApi] = useState<{ numero_pedido: string } | null>(null);
  const pedido = pedidoContext ?? (pedidoId && pedidoApi ? { id: pedidoId, numero_pedido: pedidoApi.numero_pedido } : null);
  const cotizacionBaseFromList = useMemo(
    () => (cotizacionBaseId ? cotizaciones.find((c) => c.id === cotizacionBaseId) : null),
    [cotizacionBaseId, cotizaciones]
  );
  const cotizacionBase = cotizacionBaseId ? (getCotizacion(cotizacionBaseId) ?? cotizacionBaseFromList) : null;

  useEffect(() => {
    if (pedidoId) {
      listarCotizaciones({ pedido_id: pedidoId }).catch(() => {});
    }
  }, [pedidoId, listarCotizaciones]);

  useEffect(() => {
    if (pedidoId && !pedidoContext) {
      obtenerPedido(pedidoId)
        .then((d) => setPedidoApi({ numero_pedido: (d as any).numero_pedido ?? `#${pedidoId}` }))
        .catch(() => setPedidoApi({ numero_pedido: `#${pedidoId}` }));
    } else if (pedidoContext) {
      setPedidoApi(null);
    }
  }, [pedidoId, pedidoContext, obtenerPedido]);

  const idsEnCotizacionBase = useMemo(
    () => new Set(cotizacionBase?.items?.map((i) => i.examen_id) ?? []),
    [cotizacionBase?.items]
  );

  const [buscarExamen, setBuscarExamen] = useState('');
  const [itemsAgregados, setItemsAgregados] = useState<ItemAgregado[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const cotizacionBorradorComplementaria = cotizaciones.find(
    (c) => c.pedido_id === pedidoId && c.cotizacion_base_id === cotizacionBaseId && c.estado === 'BORRADOR'
  );

  useEffect(() => {
    const borrador = cotizacionBorradorComplementaria;
    if (!borrador) return;
    if (borrador.items?.length) {
      setItemsAgregados(
        borrador.items.map((i) => ({
          examen_id: i.examen_id,
          nombre: i.nombre,
          cantidad: i.cantidad,
          precio_base: i.precio_base,
          precio_final: i.precio_final,
        }))
      );
    } else {
      obtenerItemsCotizacion(borrador.id).then((items) => {
        setItemsAgregados(
          items.map((i) => ({
            examen_id: i.examen_id,
            nombre: i.nombre,
            cantidad: i.cantidad,
            precio_base: i.precio_base,
            precio_final: i.precio_final,
          }))
        );
      }).catch(() => {});
    }
  }, [cotizacionBorradorComplementaria?.id, obtenerItemsCotizacion]);

  const resultadosBusqueda = useMemo(() => {
    const res = buscarExamenesSimulado(buscarExamen);
    return res.filter((e) => !idsEnCotizacionBase.has(e.id) && !itemsAgregados.some((i) => i.examen_id === e.id));
  }, [buscarExamen, idsEnCotizacionBase, itemsAgregados]);

  const handleAgregarExamen = (examen: { id: number; nombre: string; precio_base: number }) => {
    if (itemsAgregados.some((i) => i.examen_id === examen.id)) return;
    setItemsAgregados((prev) => [
      ...prev,
      {
        examen_id: examen.id,
        nombre: examen.nombre,
        cantidad: 1,
        precio_base: examen.precio_base,
        precio_final: 0,
      },
    ]);
    setBuscarExamen('');
  };

  const handleActualizarItem = (index: number, field: 'cantidad' | 'precio_final', value: number) => {
    setItemsAgregados((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleQuitarItem = (index: number) => {
    setItemsAgregados((prev) => prev.filter((_, i) => i !== index));
  };

  const totalComplementaria = itemsAgregados.reduce((s, i) => s + i.precio_final * i.cantidad, 0);

  const itemsParaEnviar = useMemo(
    () =>
      itemsAgregados.map((i) => ({
        examen_id: i.examen_id,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base,
        precio_final: i.precio_final,
      })),
    [itemsAgregados]
  );

  const handleGuardarBorrador = useCallback(async () => {
    if (!pedidoId || !cotizacionBaseId || itemsAgregados.length === 0) return;
    setSubmitting(true);
    try {
      if (cotizacionBorradorComplementaria) {
        await actualizarCotizacion(cotizacionBorradorComplementaria.id, { items: itemsParaEnviar });
      } else {
        await crearCotizacionComplementaria({
          pedido_id: pedidoId,
          cotizacion_base_id: cotizacionBaseId,
          items: itemsParaEnviar,
        });
      }
      router.back();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al guardar';
      if (Alert.alert) Alert.alert('Error', msg);
    } finally {
      setSubmitting(false);
    }
  }, [pedidoId, cotizacionBaseId, itemsAgregados.length, itemsParaEnviar, cotizacionBorradorComplementaria, actualizarCotizacion, crearCotizacionComplementaria]);

  const handleCrearYEnviar = useCallback(async () => {
    if (!pedidoId || !cotizacionBaseId || itemsAgregados.length === 0) return;
    setSubmitting(true);
    try {
      let cotId: number;
      if (cotizacionBorradorComplementaria) {
        await actualizarCotizacion(cotizacionBorradorComplementaria.id, { items: itemsParaEnviar });
        cotId = cotizacionBorradorComplementaria.id;
      } else {
        const cot = await crearCotizacionComplementaria({
          pedido_id: pedidoId,
          cotizacion_base_id: cotizacionBaseId,
          items: itemsParaEnviar,
        });
        cotId = cot.id;
      }
      await actualizarEstado(cotId, 'ENVIADA_AL_CLIENTE');
      router.back();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al crear o enviar';
      if (Alert.alert) Alert.alert('Error', msg);
    } finally {
      setSubmitting(false);
    }
  }, [pedidoId, cotizacionBaseId, itemsAgregados.length, itemsParaEnviar, cotizacionBorradorComplementaria, actualizarCotizacion, crearCotizacionComplementaria, actualizarEstado]);

  const numeroPedido = pedido?.numero_pedido ?? (pedidoId ? `#${pedidoId}` : '');
  const numeroCotizacionBase = cotizacionBase?.numero_cotizacion ?? (cotizacionBaseId ? `#${cotizacionBaseId}` : '');

  if (!pedidoId || !cotizacionBaseId) {
    return (
      <ThemedView style={styles.container}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText style={styles.error}>Faltan pedido o cotización base</ThemedText>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>Exámenes adicionales</ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.infoCard, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Pedido</ThemedText>
          <ThemedText style={styles.infoValue}>{numeroPedido}</ThemedText>
          <ThemedText style={styles.infoLabel}>Cotización base</ThemedText>
          <ThemedText style={styles.infoValue}>{numeroCotizacionBase}</ThemedText>
        </View>

        <ThemedText style={styles.sectionTitle}>Buscar y agregar exámenes</ThemedText>
        <ThemedText style={styles.sectionSubtitle}>
          Escriba para ver sugerencias. Toque un examen para agregarlo.
        </ThemedText>

        <View style={styles.buscarContainer}>
          <View
            style={[
              styles.buscarWrap,
              { borderColor: primaryColor + '25' },
              buscarExamen.trim().length > 0 && {
                borderBottomLeftRadius: 0,
                borderBottomRightRadius: 0,
              },
            ]}
          >
            <Ionicons name="search" size={18} color={primaryColor} />
            <TextInput
              style={styles.buscarInput}
              placeholder="Buscar examen..."
              placeholderTextColor="#999"
              value={buscarExamen}
              onChangeText={setBuscarExamen}
              autoCapitalize="none"
            />
          </View>
          {buscarExamen.trim().length > 0 && (
            <View style={[styles.buscarDropdown, { borderColor: primaryColor + '20', borderTopWidth: 0 }]}>
              {resultadosBusqueda.length === 0 ? (
                <ThemedText style={styles.buscarDropdownEmpty}>Sin resultados</ThemedText>
              ) : (
                resultadosBusqueda.map((e, idx) => {
                  const isLast = idx === resultadosBusqueda.length - 1;
                  return (
                    <TouchableOpacity
                      key={e.id}
                      style={[
                        styles.buscarDropdownItem,
                        { borderBottomColor: primaryColor + '12' },
                        isLast && { borderBottomWidth: 0 },
                      ]}
                      onPress={() => handleAgregarExamen(e)}
                      activeOpacity={0.7}
                    >
                      <ThemedText style={styles.buscarDropdownItemText} numberOfLines={1}>{e.nombre}</ThemedText>
                      <Ionicons name="add-circle-outline" size={20} color={primaryColor} />
                    </TouchableOpacity>
                  );
                })
              )}
            </View>
          )}
        </View>

        <ThemedText style={[styles.sectionTitle, { marginTop: 24 }]}>Exámenes agregados</ThemedText>
        <ThemedText style={styles.sectionSubtitle}>
          Edite cantidad y precio (por defecto 0). Toque el ícono para quitar.
        </ThemedText>

        {itemsAgregados.length === 0 ? (
          <View style={[styles.tablaVacia, { borderColor: primaryColor + '25' }]}>
            <Ionicons name="list-outline" size={40} color={primaryColor} style={{ opacity: 0.5 }} />
            <ThemedText style={styles.tablaVaciaText}>Agregue exámenes desde la búsqueda</ThemedText>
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
                <ThemedText style={[styles.tablaHeaderText, styles.tablaHeaderRight, { color: primaryColor }]}>Precio</ThemedText>
              </View>
              <View style={styles.tablaColQuitar} />
            </View>
            {itemsAgregados.map((item, index) => (
              <View key={`${item.examen_id}-${index}`} style={[styles.tablaRow, { borderBottomColor: primaryColor + '12' }]}>
                <View style={styles.tablaColNombre}>
                  <ThemedText style={styles.tablaNombre} numberOfLines={2}>{item.nombre}</ThemedText>
                </View>
                <View style={styles.tablaColCant}>
                  <TextInput
                    style={[styles.inputCant, { borderColor: primaryColor + '40' }]}
                    keyboardType="numeric"
                    value={String(item.cantidad)}
                    onChangeText={(t) => handleActualizarItem(index, 'cantidad', parseInt(t, 10) || 0)}
                  />
                </View>
                <View style={styles.tablaColPrecio}>
                  <TextInput
                    style={[styles.inputPrecio, { borderColor: primaryColor + '40' }]}
                    keyboardType="numeric"
                    value={String(item.precio_final)}
                    onChangeText={(t) => handleActualizarItem(index, 'precio_final', parseFloat(t) || 0)}
                  />
                </View>
                <View style={styles.tablaColQuitar}>
                  <TouchableOpacity onPress={() => handleQuitarItem(index)} hitSlop={12}>
                    <Ionicons name="trash-outline" size={20} color="#dc2626" />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        <View style={[styles.totalRow, { borderTopColor: primaryColor + '30' }]}>
          <ThemedText style={styles.totalLabel}>Total adicional</ThemedText>
          <ThemedText style={[styles.totalValue, { color: primaryColor }]}>
            S/ {totalComplementaria.toFixed(2)}
          </ThemedText>
        </View>
      </ScrollView>

      <View style={[styles.footer, styles.footerActions, { borderTopColor: primaryColor + '15' }]}>
        <TouchableOpacity
          style={[styles.btnFooter, styles.btnGuardarBorrador, { borderColor: primaryColor }]}
          onPress={handleGuardarBorrador}
          disabled={itemsAgregados.length === 0 || submitting}
        >
          {submitting ? (
            <ActivityIndicator size="small" color={primaryColor} />
          ) : (
            <>
              <Ionicons name="save-outline" size={20} color={primaryColor} />
              <ThemedText style={[styles.btnFooterText, { color: primaryColor }]} numberOfLines={1}>
                Guardar borrador
              </ThemedText>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btnFooter, styles.btnCrear, { backgroundColor: primaryColor }]}
          onPress={handleCrearYEnviar}
          disabled={itemsAgregados.length === 0 || submitting}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="send" size={20} color="#fff" />
              <ThemedText style={[styles.btnFooterText, { color: '#fff' }]} numberOfLines={1}>
                Crear y enviar
              </ThemedText>
            </>
          )}
        </TouchableOpacity>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 8, marginRight: 8 },
  title: { fontSize: 22, flex: 1 },
  error: { fontSize: 16, padding: 20 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24 },
  infoCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    marginBottom: 20,
  },
  infoLabel: { fontSize: 12, fontWeight: '600', opacity: 0.7, marginBottom: 4 },
  infoValue: { fontSize: 16, fontWeight: '600', marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  sectionSubtitle: { fontSize: 14, opacity: 0.7, marginBottom: 16 },
  buscarContainer: {
    marginBottom: 16,
    position: 'relative',
  },
  buscarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fff',
  },
  buscarInput: { flex: 1, fontSize: 16, paddingVertical: 4 },
  buscarDropdown: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    overflow: 'hidden',
    marginTop: -1,
  },
  buscarDropdownEmpty: {
    paddingVertical: 14,
    paddingHorizontal: 14,
    fontSize: 14,
    opacity: 0.6,
    fontStyle: 'italic',
  },
  buscarDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  buscarDropdownItemText: { flex: 1, fontSize: 14, marginRight: 12 },
  tablaVacia: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  tablaVaciaText: { fontSize: 14, opacity: 0.6 },
  tabla: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 16,
  },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  tablaHeaderText: { fontSize: 13, fontWeight: '700' },
  tablaHeaderRight: { textAlign: 'right' },
  tablaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  tablaColNombre: { flex: 1 },
  tablaColCant: { width: 56 },
  tablaColPrecio: { width: 70 },
  tablaColQuitar: { width: 36, alignItems: 'center' },
  tablaNombre: { fontSize: 14 },
  inputCant: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    textAlign: 'center',
  },
  inputPrecio: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    textAlign: 'right',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 16,
  },
  totalLabel: { fontSize: 16, fontWeight: '600' },
  totalValue: { fontSize: 20, fontWeight: '700' },
  footer: {
    padding: 16,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopWidth: 1,
  },
  footerActions: {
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
    borderRadius: 14,
    borderWidth: 1.5,
  },
  btnGuardarBorrador: {},
  btnCrear: { borderWidth: 0 },
  btnFooterText: { fontSize: 14, fontWeight: '600' },
});
