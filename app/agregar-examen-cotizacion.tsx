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
import type { CotizacionItem } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import { usePrecios } from '@/hooks/usePrecios';
import type { ExamenBusqueda } from '@/hooks/usePrecios';
import PerfilExamenPicker from '@/components/items/PerfilExamenPicker';
import type { PickerSelection } from '@/components/items/PerfilExamenPicker';
import ItemNombre from '@/components/items/ItemNombre';
import { itemKey, getTipoItem } from '@/lib/items';

export default function AgregarExamenCotizacionScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;

  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const inputSurfaceColor = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const { obtenerCotizacion, obtenerItemsCotizacion, actualizarCotizacion } = useCotizaciones();
  const { obtenerPedido } = usePedidos();
  const { buscarExamenes: buscarExamenesApi } = usePrecios();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sedeId, setSedeId] = useState<number | null>(null);
  const [empresaId, setEmpresaId] = useState<number | null>(null);
  const [items, setItems] = useState<CotizacionItem[]>([]);
  const [buscarExamen, setBuscarExamen] = useState('');
  const [resultadosBusqueda, setResultadosBusqueda] = useState<ExamenBusqueda[] | null>(null);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const [agregandoId, setAgregandoId] = useState<number | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);

  // Set de claves "tipo|id|tipo_emo" para detectar items ya agregados (incluye PERFIL).
  const clavesEnItems = new Set(items.map((i) => itemKey(i)));
  const idsEnItems = new Set(items.filter((i) => getTipoItem(i) === 'EXAMEN').map((i) => i.examen_id ?? 0));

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
        setItems(itemsApi);
        if (cot.pedido_id) {
          const ped = await obtenerPedido(cot.pedido_id);
          if (!cancelled) {
            if (ped?.sede_id) setSedeId(ped.sede_id);
            if (ped?.empresa_id) setEmpresaId(ped.empresa_id);
          }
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
      const seen = new Set<number>();
      const sinRepetidos = list.filter((e) => {
        if (idsEnItems.has(e.examen_id) || seen.has(e.examen_id)) return false;
        seen.add(e.examen_id);
        return true;
      });
      setResultadosBusqueda(sinRepetidos);
    } finally {
      setLoadingBusqueda(false);
    }
  }, [buscarExamen, sedeId, buscarExamenesApi, idsEnItems]);

  /** Persiste la nueva lista de items en la cotización. El hook hace el normalize hibrido. */
  const persistirItems = useCallback(
    async (nuevos: CotizacionItem[]) => {
      if (!cotizacionId) return;
      await actualizarCotizacion(cotizacionId, {
        items: nuevos.map((i) => ({
          tipo_item: getTipoItem(i),
          perfil_id: i.perfil_id ?? null,
          tipo_emo: i.tipo_emo ?? null,
          examen_id: i.examen_id ?? null,
          nombre: i.nombre,
          cantidad: i.cantidad,
          precio_base: i.precio_base,
          precio_final: i.precio_final,
        })),
      });
    },
    [cotizacionId, actualizarCotizacion]
  );

  const handleAgregar = useCallback(
    async (examen: ExamenBusqueda) => {
      if (!cotizacionId || idsEnItems.has(examen.examen_id)) return;
      setAgregandoId(examen.examen_id);
      try {
        const nuevo: CotizacionItem = {
          tipo_item: 'EXAMEN',
          examen_id: examen.examen_id,
          perfil_id: null,
          tipo_emo: null,
          nombre: examen.nombre_examen,
          cantidad: 1,
          precio_base: examen.precio,
          precio_final: examen.precio,
        };
        await persistirItems([...items, nuevo]);
        router.back();
      } catch {
        setAgregandoId(null);
      }
    },
    [cotizacionId, items, idsEnItems, persistirItems]
  );

  const handlePickerSelect = useCallback(
    async (sel: PickerSelection) => {
      if (!cotizacionId) return;
      const nuevoItem: CotizacionItem =
        sel.tipo_item === 'PERFIL'
          ? {
              tipo_item: 'PERFIL',
              perfil_id: sel.perfil_id,
              tipo_emo: sel.tipo_emo,
              examen_id: null,
              nombre: sel.nombre,
              cantidad: sel.cantidad,
              precio_base: sel.precio_base,
              precio_final: sel.precio_base,
            }
          : {
              tipo_item: 'EXAMEN',
              examen_id: sel.examen_id,
              perfil_id: null,
              tipo_emo: null,
              nombre: sel.nombre,
              cantidad: sel.cantidad,
              precio_base: sel.precio_base,
              precio_final: sel.precio_base,
            };
      if (clavesEnItems.has(itemKey(nuevoItem))) return;
      try {
        await persistirItems([...items, nuevoItem]);
        router.back();
      } catch {
        // error mostrado por el hook
      }
    },
    [cotizacionId, items, clavesEnItems, persistirItems]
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
        <ThemedText type="subtitle" style={[styles.title, { color: textColor }]}>
          Agregar examen / perfil
        </ThemedText>
      </View>

      <TouchableOpacity
        style={[
          styles.pickerBtn,
          { borderColor: primaryColor, backgroundColor: primaryColor + '14' },
        ]}
        onPress={() => setPickerVisible(true)}
        activeOpacity={0.7}
      >
        <Ionicons name="add-circle" size={22} color={primaryColor} />
        <ThemedText style={[styles.pickerBtnText, { color: primaryColor }]}>
          Agregar perfil EMO
        </ThemedText>
      </TouchableOpacity>

      <View style={[styles.buscarWrap, { borderColor: primaryColor + '25', backgroundColor: inputSurfaceColor, marginHorizontal: 20, marginTop: 12 }]}>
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
        Para exámenes sueltos: escriba al menos 2 letras y pulse buscar. Para perfiles EMO completos use el botón de arriba.
      </ThemedText>

      <PerfilExamenPicker
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        sedeId={sedeId}
        empresaId={empresaId}
        onSelect={handlePickerSelect}
        soloTab="PERFIL"
        titulo="Agregar perfil EMO"
      />

      {/* Resumen de items existentes (mostrando PERFIL/EXAMEN). */}
      {items.length > 0 ? (
        <View style={[styles.resumenWrap, { borderColor: primaryColor + '20', backgroundColor: cardBackground, borderLeftColor: primaryColor }]}>
          <ThemedText style={styles.resumenTitle}>Items actuales ({items.length})</ThemedText>
          {items.slice(0, 3).map((it) => (
            <View key={itemKey(it)} style={styles.resumenRow}>
              <ItemNombre item={it} numberOfLines={1} size="sm" />
            </View>
          ))}
          {items.length > 3 ? (
            <ThemedText style={styles.resumenMore}>+ {items.length - 3} más…</ThemedText>
          ) : null}
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {resultadosBusqueda === null ? (
          <View style={[styles.placeholder, { borderColor: primaryColor + '20', backgroundColor: cardBackground, borderLeftColor: primaryColor }]}>
            <Ionicons name="search-outline" size={48} color={primaryColor} style={{ opacity: 0.5 }} />
            <ThemedText style={styles.placeholderText}>Use la barra de arriba y pulse buscar para listar exámenes.</ThemedText>
          </View>
        ) : loadingBusqueda ? (
          <View style={[styles.placeholder, { borderColor: primaryColor + '20', backgroundColor: cardBackground, borderLeftColor: primaryColor }]}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.placeholderText}>Buscando...</ThemedText>
          </View>
        ) : resultadosBusqueda.length === 0 ? (
          <View style={[styles.placeholder, { borderColor: primaryColor + '20', backgroundColor: cardBackground, borderLeftColor: primaryColor }]}>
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
                    { borderColor: primaryColor + '25', backgroundColor: cardBackground, borderLeftColor: primaryColor },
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
    borderLeftWidth: 4,
    alignItems: 'center',
    gap: 12,
  },
  placeholderText: { fontSize: 14, opacity: 0.8, textAlign: 'center' },
  list: { gap: 12, marginTop: 8 },
  resultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  resultCardDisabled: { opacity: 0.7 },
  resultContent: { flex: 1, marginRight: 12 },
  resultNombre: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  resultPrecio: { fontSize: 14, fontWeight: '700', opacity: 0.9 },
  resultBadge: { fontSize: 12, opacity: 0.7 },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginTop: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
  pickerBtnText: { fontSize: 14, fontWeight: '700' },
  resumenWrap: {
    marginHorizontal: 20,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  resumenTitle: { fontSize: 12, fontWeight: '700', opacity: 0.8, marginBottom: 6 },
  resumenRow: { paddingVertical: 4 },
  resumenMore: { fontSize: 12, opacity: 0.7, marginTop: 4 },
});
