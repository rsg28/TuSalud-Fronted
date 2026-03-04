import { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import { usePrecios } from '@/hooks/usePrecios';
import type { ExamenBusqueda } from '@/hooks/usePrecios';

export default function AgregarExamenCotizacionScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;

  const primaryColor = useThemeColor({}, 'primary');
  const { obtenerCotizacion, obtenerItemsCotizacion, actualizarCotizacion } = useCotizaciones();
  const { obtenerPedido } = usePedidos();
  const { buscarExamenes: buscarExamenesApi } = usePrecios();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sedeId, setSedeId] = useState<number | null>(null);
  const [items, setItems] = useState<Array<{ examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }>>([]);
  const [buscarExamen, setBuscarExamen] = useState('');
  const [resultadosBusqueda, setResultadosBusqueda] = useState<ExamenBusqueda[] | null>(null);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const [agregandoId, setAgregandoId] = useState<number | null>(null);

  const idsEnItems = new Set(items.map((i) => i.examen_id));

  useEffect(() => {
    if (!cotizacionId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const [cot, itemsApi] = await Promise.all([
          obtenerCotizacion(cotizacionId),
          obtenerItemsCotizacion(cotizacionId),
        ]);
        if (cancelled) return;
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
          if (!cancelled && ped?.sede_id) setSedeId(ped.sede_id);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Error al cargar');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [cotizacionId, obtenerCotizacion, obtenerItemsCotizacion, obtenerPedido]);

  const ejecutarBusqueda = useCallback(async () => {
    const q = buscarExamen.trim();
    if (q.length < 2 || !sedeId) return;
    setLoadingBusqueda(true);
    setResultadosBusqueda([]);
    try {
      const list = await buscarExamenesApi(sedeId, q);
      const enItems = new Set(items.map((i) => i.examen_id));
      const seen = new Set<number>();
      const sinRepetidos = list.filter((e) => {
        if (enItems.has(e.examen_id) || seen.has(e.examen_id)) return false;
        seen.add(e.examen_id);
        return true;
      });
      setResultadosBusqueda(sinRepetidos);
    } finally {
      setLoadingBusqueda(false);
    }
  }, [buscarExamen, sedeId, buscarExamenesApi, items]);

  const handleAgregar = useCallback(
    async (examen: ExamenBusqueda) => {
      if (!cotizacionId || items.some((i) => i.examen_id === examen.examen_id)) return;
      setAgregandoId(examen.examen_id);
      try {
        const newItems = [
          ...items,
          {
            examen_id: examen.examen_id,
            nombre: examen.nombre_examen,
            cantidad: 1,
            precio_base: examen.precio,
            precio_final: examen.precio,
          },
        ];
        await actualizarCotizacion(cotizacionId, {
          items: newItems.map((i) => ({
            examen_id: i.examen_id,
            nombre: i.nombre,
            cantidad: i.cantidad,
            precio_base: i.precio_base,
            precio_final: i.precio_final,
          })),
        });
        router.back();
      } catch {
        setAgregandoId(null);
      }
    },
    [cotizacionId, items, actualizarCotizacion]
  );

  if (!cotizacionId) {
    return (
      <ThemedView style={styles.container}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText style={styles.error}>Cotización no especificada</ThemedText>
      </ThemedView>
    );
  }

  if (loading && items.length === 0) {
    return (
      <ThemedView style={styles.container}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando...</ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (error && items.length === 0) {
    return (
      <ThemedView style={styles.container}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText style={styles.error}>{error}</ThemedText>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="subtitle" style={[styles.title, { color: '#000' }]}>
          Agregar examen
        </ThemedText>
      </View>

      <View style={[styles.buscarWrap, { borderColor: primaryColor + '25', marginHorizontal: 20, marginTop: 20 }]}>
        <TextInput
          style={styles.buscarInput}
          placeholder="Mín. 2 letras..."
          placeholderTextColor="#999"
          value={buscarExamen}
          onChangeText={(t) => { setBuscarExamen(t); setResultadosBusqueda(null); }}
          autoCapitalize="none"
        />
        <TouchableOpacity
          style={[styles.buscarIconBtn, { backgroundColor: primaryColor + '20' }]}
          onPress={ejecutarBusqueda}
          disabled={buscarExamen.trim().length < 2 || !sedeId || loadingBusqueda}
        >
          {loadingBusqueda ? (
            <ActivityIndicator size="small" color={primaryColor} />
          ) : (
            <Ionicons name="search" size={22} color={primaryColor} />
          )}
        </TouchableOpacity>
      </View>
      <ThemedText style={[styles.hint, { marginHorizontal: 20, marginTop: 8 }]}>
        Escriba al menos 2 letras y pulse el ícono para buscar (exámenes de la sede del pedido).
      </ThemedText>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {resultadosBusqueda === null ? (
          <View style={[styles.placeholder, { borderColor: primaryColor + '20' }]}>
            <Ionicons name="search-outline" size={48} color={primaryColor} style={{ opacity: 0.5 }} />
            <ThemedText style={styles.placeholderText}>Use la barra de arriba y pulse buscar para listar exámenes.</ThemedText>
          </View>
        ) : loadingBusqueda ? (
          <View style={[styles.placeholder, { borderColor: primaryColor + '20' }]}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.placeholderText}>Buscando...</ThemedText>
          </View>
        ) : resultadosBusqueda.length === 0 ? (
          <View style={[styles.placeholder, { borderColor: primaryColor + '20' }]}>
            <ThemedText style={styles.placeholderText}>Sin resultados. Pruebe otro término.</ThemedText>
          </View>
        ) : (
          <View style={styles.list}>
            {resultadosBusqueda.map((e, idx) => {
              const yaAgregado = idsEnItems.has(e.examen_id);
              const agregando = agregandoId === e.examen_id;
              return (
                <TouchableOpacity
                  key={`${e.examen_id}-${idx}`}
                  style={[
                    styles.resultCard,
                    { borderColor: primaryColor + '25' },
                    yaAgregado && styles.resultCardDisabled,
                  ]}
                  onPress={() => !yaAgregado && handleAgregar(e)}
                  disabled={yaAgregado || !!agregandoId}
                  activeOpacity={0.7}
                >
                  <View style={styles.resultContent}>
                    <ThemedText style={[styles.resultNombre, { color: primaryColor }]} numberOfLines={2}>
                      {e.nombre_examen}
                    </ThemedText>
                    <ThemedText style={styles.resultPrecio}>S/ {Number(e.precio).toFixed(2)}</ThemedText>
                  </View>
                  {yaAgregado ? (
                    <ThemedText style={styles.resultBadge}>Ya en cotización</ThemedText>
                  ) : agregando ? (
                    <ActivityIndicator size="small" color={primaryColor} />
                  ) : (
                    <Ionicons name="add-circle-outline" size={26} color={primaryColor} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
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
  title: { flex: 1 },
  error: { fontSize: 16, padding: 20 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  buscarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  buscarInput: { flex: 1, fontSize: 15, color: '#334155' },
  buscarIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { fontSize: 12, opacity: 0.75 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24, paddingTop: 16 },
  placeholder: {
    marginTop: 24,
    padding: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 12,
  },
  placeholderText: { fontSize: 14, opacity: 0.8, textAlign: 'center' },
  list: { gap: 12, marginTop: 8 },
  resultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
  },
  resultCardDisabled: { opacity: 0.7 },
  resultContent: { flex: 1, marginRight: 12 },
  resultNombre: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  resultPrecio: { fontSize: 14, fontWeight: '700', opacity: 0.9 },
  resultBadge: { fontSize: 12, opacity: 0.7 },
});
