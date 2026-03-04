import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'expo-router';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { ServiceCard } from '@/components/service-card';
import { useSedes } from '@/hooks/useSedes';
import { usePrecios } from '@/hooks/usePrecios';
import type { Sede } from '@/hooks/useSedes';

type CategoriaItem = { nombre: string; cantidad: number };
type ExamenItem = { examen_id: number; nombre_examen: string; examen_principal?: string; precio: number };

function toTitleCase(str: string): string {
  return str
    .toLowerCase()
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export default function PreciosExamenesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { listarSedes, loading: loadingSedes, error: errorSedes } = useSedes();
  const { listarCategorias, listarExamenesPorCategoria, loading: loadingPrecios, error: errorPrecios } = usePrecios();

  const [sedes, setSedes] = useState<Sede[]>([]);
  const [sedeSeleccionada, setSedeSeleccionada] = useState<Sede | null>(null);
  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [categoriaSeleccionada, setCategoriaSeleccionada] = useState<string | null>(null);
  const [examenesDeCategoria, setExamenesDeCategoria] = useState<ExamenItem[]>([]);
  const [busquedaExamen, setBusquedaExamen] = useState('');

  const cargarSedes = useCallback(async () => {
    try {
      const list = await listarSedes();
      setSedes(list);
    } catch {
      // error ya en errorSedes
    }
  }, [listarSedes]);

  useEffect(() => {
    cargarSedes();
  }, [cargarSedes]);

  // Al seleccionar una sede, cargar categorías
  useEffect(() => {
    if (!sedeSeleccionada) {
      setCategorias([]);
      setCategoriaSeleccionada(null);
      setExamenesDeCategoria([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const list = await listarCategorias(sedeSeleccionada.id);
        if (!cancelled) setCategorias(list);
      } catch {
        if (!cancelled) setCategorias([]);
      }
    })();
    return () => { cancelled = true; };
  }, [sedeSeleccionada?.id, listarCategorias]);

  // Al seleccionar una categoría, cargar exámenes de esa categoría
  useEffect(() => {
    if (!sedeSeleccionada || !categoriaSeleccionada) {
      setExamenesDeCategoria([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const list = await listarExamenesPorCategoria(sedeSeleccionada.id, categoriaSeleccionada);
        if (!cancelled) setExamenesDeCategoria(list);
      } catch {
        if (!cancelled) setExamenesDeCategoria([]);
      }
    })();
    return () => { cancelled = true; };
  }, [sedeSeleccionada?.id, categoriaSeleccionada, listarExamenesPorCategoria]);

  const examenesFiltrados = busquedaExamen.trim()
    ? examenesDeCategoria.filter(
        (e) =>
          e.nombre_examen.toLowerCase().includes(busquedaExamen.trim().toLowerCase())
      )
    : examenesDeCategoria;

  // Vista inicial: selección de sede (datos desde API)
  if (!sedeSeleccionada) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="subtitle" style={[styles.title, styles.titleCompact]} numberOfLines={1}>
            Precios de exámenes
          </ThemedText>
        </View>

        <ThemedText style={styles.subtitle}>
          Selecciona una sede para ver los precios
        </ThemedText>

        {errorSedes ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={24} color={primaryColor} />
            <ThemedText style={styles.errorText}>{errorSedes}</ThemedText>
            <TouchableOpacity style={[styles.retryBtn, { borderColor: primaryColor }]} onPress={cargarSedes}>
              <ThemedText style={[styles.retryBtnText, { color: primaryColor }]}>Reintentar</ThemedText>
            </TouchableOpacity>
          </View>
        ) : loadingSedes ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando sedes...</ThemedText>
          </View>
        ) : (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.sedeCardsContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={loadingSedes} onRefresh={cargarSedes} colors={[primaryColor]} />
            }
          >
            {sedes.length === 0 ? (
              <View style={styles.emptySedes}>
                <Ionicons name="business-outline" size={48} color={primaryColor} />
                <ThemedText style={styles.emptySedesText}>No hay sedes disponibles</ThemedText>
              </View>
            ) : (
              sedes.map((sede) => (
                <ServiceCard
                  key={sede.id}
                  title={sede.nombre}
                  icon="business"
                  color={primaryColor}
                  onPress={() => setSedeSeleccionada(sede)}
                />
              ))
            )}
          </ScrollView>
        )}
      </ThemedView>
    );
  }

  // Vista de categorías de la sede seleccionada (cards)
  if (sedeSeleccionada && !categoriaSeleccionada) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.headerExamenes, { borderBottomColor: primaryColor + '15' }]}>
          <TouchableOpacity
            style={styles.backBtnPill}
            onPress={() => {
              setSedeSeleccionada(null);
              setCategorias([]);
            }}
          >
            <Ionicons name="arrow-back" size={22} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="subtitle" style={[styles.headerTitle, { color: primaryColor }]} numberOfLines={1}>
            {toTitleCase(sedeSeleccionada.nombre)}
          </ThemedText>
        </View>
        <ThemedText style={styles.subtitle}>Selecciona una categoría</ThemedText>
        {errorPrecios ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={24} color={primaryColor} />
            <ThemedText style={styles.errorText}>{errorPrecios}</ThemedText>
            <TouchableOpacity
              style={[styles.retryBtn, { borderColor: primaryColor }]}
              onPress={() => sedeSeleccionada && listarCategorias(sedeSeleccionada.id).then(setCategorias)}
            >
              <ThemedText style={[styles.retryBtnText, { color: primaryColor }]}>Reintentar</ThemedText>
            </TouchableOpacity>
          </View>
        ) : loadingPrecios ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando categorías...</ThemedText>
          </View>
        ) : (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.sedeCardsContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={loadingPrecios}
                onRefresh={() => sedeSeleccionada && listarCategorias(sedeSeleccionada.id).then(setCategorias)}
                colors={[primaryColor]}
              />
            }
          >
            {categorias.length === 0 ? (
              <View style={styles.emptySedes}>
                <Ionicons name="folder-open-outline" size={48} color={primaryColor} />
                <ThemedText style={styles.emptySedesText}>No hay categorías con precio en esta sede</ThemedText>
              </View>
            ) : (
              categorias.map((cat) => (
                <ServiceCard
                  key={cat.nombre}
                  title={toTitleCase(cat.nombre)}
                  subtitle={`${cat.cantidad} ${cat.cantidad === 1 ? 'examen' : 'exámenes'}`}
                  icon="folder-open-outline"
                  color={primaryColor}
                  onPress={() => setCategoriaSeleccionada(cat.nombre)}
                />
              ))
            )}
          </ScrollView>
        )}
      </ThemedView>
    );
  }

  // Vista de exámenes de la categoría seleccionada
  if (sedeSeleccionada && categoriaSeleccionada) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.headerExamenes, { borderBottomColor: primaryColor + '15' }]}>
          <TouchableOpacity
            style={styles.backBtnPill}
            onPress={() => {
              setCategoriaSeleccionada(null);
              setExamenesDeCategoria([]);
              setBusquedaExamen('');
            }}
          >
            <Ionicons name="arrow-back" size={22} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="subtitle" style={[styles.headerTitle, { color: primaryColor }]} numberOfLines={1}>
            {toTitleCase(categoriaSeleccionada)}
          </ThemedText>
        </View>
        <View style={styles.topSection}>
          <ThemedText style={[styles.searchLabel, { color: primaryColor }]}>Buscar por nombre</ThemedText>
          <View style={[styles.searchContainer, { backgroundColor: '#fff', borderColor: primaryColor + '25' }]}>
            <Ionicons name="search" size={22} color={primaryColor} style={styles.searchIconLeft} />
            <TextInput
              style={styles.searchInput}
              placeholder="Escribe el nombre del examen..."
              placeholderTextColor="#94a3b8"
              value={busquedaExamen}
              onChangeText={setBusquedaExamen}
              returnKeyType="search"
            />
          </View>
          <View style={[styles.counterRow, { backgroundColor: primaryColor + '10', borderColor: primaryColor + '20' }]}>
            <Ionicons name="pricetag-outline" size={16} color={primaryColor} />
            <ThemedText style={[styles.counterText, { color: primaryColor }]}>
              {examenesFiltrados.length} de {examenesDeCategoria.length} {examenesDeCategoria.length === 1 ? 'examen' : 'exámenes'}
              {busquedaExamen.trim() ? ' encontrados' : ''}
            </ThemedText>
          </View>
        </View>
        {loadingPrecios ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>Cargando exámenes...</ThemedText>
          </View>
        ) : (
          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {examenesFiltrados.length > 0 ? (
              <View style={[styles.sectionCard, { borderColor: primaryColor + '15' }]}>
                <View style={styles.sectionItems}>
                  {examenesFiltrados.map((item, idx) => (
                    <View
                      key={item.examen_id}
                      style={[
                        styles.examenRow,
                        { borderBottomColor: primaryColor + '08' },
                        idx === examenesFiltrados.length - 1 && styles.examenRowLast,
                      ]}
                    >
                      <ThemedText style={styles.examenNombre} numberOfLines={2}>
                        {toTitleCase(item.nombre_examen)}
                      </ThemedText>
                      <ThemedText style={[styles.examenPrecio, { color: primaryColor }]}>
                        S/ {Number(item.precio).toFixed(2)}
                      </ThemedText>
                    </View>
                  ))}
                </View>
              </View>
            ) : (
              <View style={[styles.empty, { borderColor: primaryColor + '25' }]}>
                <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '12' }]}>
                  <Ionicons name="search-outline" size={44} color={primaryColor} />
                </View>
                <ThemedText style={styles.emptyText}>
                  {busquedaExamen.trim()
                    ? `No se encontraron exámenes con "${busquedaExamen.trim()}"`
                    : 'No hay exámenes en esta categoría'}
                </ThemedText>
              </View>
            )}
          </ScrollView>
        )}
      </ThemedView>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 48,
    paddingBottom: 16,
    gap: 12,
  },
  headerExamenes: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    gap: 12,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 4 },
  backBtnPill: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '600' },
  title: { flex: 1 },
  titleCompact: { fontSize: 18, lineHeight: 24 },
  subtitle: {
    fontSize: 15,
    opacity: 0.8,
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  scroll: { flex: 1 },
  sedeCardsContent: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  topSection: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 12,
  },
  searchLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  searchIconLeft: { marginRight: 4 },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 4,
    color: '#334155',
  },
  searchButton: {
    padding: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  counterText: { fontSize: 13, fontWeight: '600', flex: 1 },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 20, paddingBottom: 40, paddingTop: 4 },
  sectionCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderLeftWidth: 4,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', flex: 1 },
  sectionBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  sectionCount: { fontSize: 12, fontWeight: '700' },
  sectionItems: {},
  examenRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  examenRowLast: { borderBottomWidth: 0 },
  examenNombre: { flex: 1, fontSize: 14, color: '#334155', marginRight: 12 },
  examenPrecio: { fontSize: 15, fontWeight: '600' },
  empty: {
    alignItems: 'center',
    paddingVertical: 48,
    gap: 14,
    marginTop: 24,
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: '#fff',
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: { fontSize: 15, fontWeight: '600', textAlign: 'center', paddingHorizontal: 20 },
  emptySubtext: { fontSize: 13, opacity: 0.65, textAlign: 'center', paddingHorizontal: 20 },
  errorBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },
  errorText: { fontSize: 15, textAlign: 'center', opacity: 0.9 },
  retryBtn: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
    borderWidth: 2,
  },
  retryBtnText: { fontSize: 15, fontWeight: '600' },
  loadingBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  loadingText: { fontSize: 15, opacity: 0.8 },
  emptySedes: {
    alignItems: 'center',
    paddingVertical: 48,
    gap: 12,
  },
  emptySedesText: { fontSize: 16, opacity: 0.8 },
});
