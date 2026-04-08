import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

type ExamenItem = {
  examen_id: number;
  nombre: string;
  completado: boolean;
  fecha_completado: string | null;
};
type PacienteItem = {
  id: number;
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  examenes: ExamenItem[];
  examenes_completados?: number;
  examenes_total?: number;
};

type Resumen = {
  total_pacientes: number;
  total_examenes_asignados: number;
  total_examenes_completados: number;
};

type ApiResponse = {
  numero_pedido: string;
  pacientes: PacienteItem[];
  resumen?: Resumen;
};

export default function PacientesExamenesPedidoScreen() {
  const params = useLocalSearchParams<{ id?: string; pedido_id?: string }>();
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  // Soporte id o pedido_id (Expo puede enviar params con distinto nombre)
  const idRaw = params.id ?? params.pedido_id;
  const idStr = Array.isArray(idRaw) ? idRaw[0] : idRaw;
  const pedidoId = idStr != null && idStr !== '' ? parseInt(String(idStr), 10) : null;
  const pedidoIdValid = Number.isInteger(pedidoId) && (pedidoId as number) > 0 ? (pedidoId as number) : null;
  const [numeroPedido, setNumeroPedido] = useState('');
  const [pacientes, setPacientes] = useState<PacienteItem[]>([]);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');

  const cargarDatos = useCallback(async () => {
    if (!pedidoIdValid) return;
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) {
        setError('Debes iniciar sesión');
        return;
      }
      const data = await api.request<ApiResponse>(
        `/api/pedidos/${pedidoIdValid}/pacientes-examenes`,
        { token }
      );
      setNumeroPedido(data.numero_pedido ?? '');
      setPacientes(Array.isArray(data.pacientes) ? data.pacientes : []);
      setResumen(data.resumen ?? null);
    } catch (err: any) {
      setError(err?.message ?? 'Error al cargar');
    } finally {
      setLoading(false);
    }
  }, [pedidoIdValid]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  const filtrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    if (!q) return pacientes;
    return pacientes.filter(
      (p) =>
        (p.nombre_completo ?? '').toLowerCase().includes(q) ||
        (p.dni ?? '').toLowerCase().includes(q) ||
        (p.cargo ?? '').toLowerCase().includes(q) ||
        (p.area ?? '').toLowerCase().includes(q)
    );
  }, [pacientes, buscar]);

  const handleVolver = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    if (pedidoIdValid) {
      router.replace({ pathname: '/detalle-pedido', params: { id: String(pedidoIdValid) } } as Href);
      return;
    }
    router.replace('/(tabs)/cliente-pacientes' as Href);
  }, [router, pedidoIdValid]);

  if (!pedidoIdValid) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.backBtn}
              onPress={handleVolver}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Volver"
            >
              <Ionicons name="arrow-back" size={24} color={primaryColor} />
            </TouchableOpacity>
            <ThemedText style={styles.errMsg}>Pedido no válido</ThemedText>
          </View>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '25' }]}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={handleVolver}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Volver"
          >
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText style={styles.title} numberOfLines={1}>
            Pacientes y exámenes
          </ThemedText>
        </View>
        {numeroPedido ? (
          <ThemedText style={[styles.subtitle, { color: primaryColor }]} numberOfLines={1}>
            {numeroPedido}
          </ThemedText>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando...</ThemedText>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={48} color={primaryColor} />
          <ThemedText style={styles.errMsg}>{error}</ThemedText>
          <TouchableOpacity style={[styles.retryBtn, { borderColor: primaryColor }]} onPress={cargarDatos}>
            <ThemedText style={[styles.retryText, { color: primaryColor }]}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={[styles.searchRow, { borderColor: primaryColor + '35' }]}>
            <Ionicons name="search" size={20} color={primaryColor} />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar por nombre, DNI, cargo o área..."
              placeholderTextColor="#999"
              value={buscar}
              onChangeText={setBuscar}
              autoCapitalize="none"
            />
          </View>

          {resumen && resumen.total_examenes_asignados > 0 ? (
            <View style={[styles.progressCard, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '08' }]}>
              <ThemedText style={[styles.progressTitle, { color: primaryColor }]}>Progreso del pedido</ThemedText>
              <View style={styles.progressRow}>
                <View style={styles.progressStat}>
                  <ThemedText style={styles.progressNumber}>{resumen.total_pacientes}</ThemedText>
                  <ThemedText style={styles.progressLabel}>Pacientes</ThemedText>
                </View>
                <View style={[styles.progressBarWrap, { backgroundColor: primaryColor + '25' }]}>
                  <View
                    style={[
                      styles.progressBarFill,
                      {
                        width: `${resumen.total_examenes_asignados ? (100 * resumen.total_examenes_completados) / resumen.total_examenes_asignados : 0}%`,
                        backgroundColor: primaryColor,
                      },
                    ]}
                  />
                </View>
                <ThemedText style={[styles.progressText, { color: primaryColor }]}>
                  {resumen.total_examenes_completados} / {resumen.total_examenes_asignados} exámenes realizados
                </ThemedText>
              </View>
            </View>
          ) : null}

          {filtrados.length === 0 ? (
              <View style={[styles.empty, { borderColor: primaryColor + '25' }]}>
                <Ionicons name="people-outline" size={48} color={primaryColor} />
                <ThemedText style={styles.emptyTitle}>
                  {pacientes.length === 0 ? 'Sin pacientes en este pedido' : 'Ningún resultado'}
                </ThemedText>
                <ThemedText style={styles.emptyDesc}>
                  {pacientes.length === 0
                    ? 'Este pedido no tiene empleados indicados aún. Puedes agregar exámenes y empleados desde el detalle del pedido.'
                    : 'Prueba otro término de búsqueda.'}
                </ThemedText>
              </View>
            ) : (
              filtrados.map((p) => {
                const total = p.examenes_total ?? p.examenes?.length ?? 0;
                const completados = p.examenes_completados ?? (Array.isArray(p.examenes) ? p.examenes.filter((e) => e.completado).length : 0);
                return (
                  <View key={p.id} style={[styles.card, { borderLeftColor: primaryColor, borderColor: primaryColor + '25' }]}>
                    <View style={styles.cardHeader}>
                      <ThemedText style={[styles.nombre, { color: primaryColor }]}>{p.nombre_completo}</ThemedText>
                      {total > 0 ? (
                        <View style={[styles.badge, { backgroundColor: completados === total ? '#22c55e' : primaryColor + '30' }]}>
                          <ThemedText style={[styles.badgeText, { color: completados === total ? '#fff' : primaryColor }]}>
                            {completados}/{total}
                          </ThemedText>
                        </View>
                      ) : null}
                    </View>
                    {p.dni ? <ThemedText style={styles.dni}>DNI {p.dni}</ThemedText> : null}
                    {(p.cargo || p.area) ? (
                      <ThemedText style={styles.meta}>
                        {[p.cargo, p.area].filter(Boolean).join(' · ')}
                      </ThemedText>
                    ) : null}
                    <View style={styles.examenesBlock}>
                      <ThemedText style={[styles.examenesTitle, { color: primaryColor }]}>
                        Exámenes ({p.examenes?.length ?? 0})
                      </ThemedText>
                      {Array.isArray(p.examenes) && p.examenes.length > 0 ? (
                        p.examenes.map((e, i) => (
                          <View key={i} style={styles.examenRow}>
                            {e.completado ? (
                              <Ionicons name="checkmark-circle" size={20} color="#22c55e" />
                            ) : (
                              <View style={[styles.bullet, { backgroundColor: primaryColor + '50' }]} />
                            )}
                            <ThemedText style={[styles.examenNombre, e.completado && styles.examenCompletado]}>
                              {e.nombre ?? `Examen ${e.examen_id}`}
                            </ThemedText>
                            {e.completado ? (
                              <ThemedText style={styles.examenCompletadoLabel}>Realizado</ThemedText>
                            ) : null}
                          </View>
                        ))
                      ) : (
                        <ThemedText style={styles.sinExamenes}>Sin exámenes asignados</ThemedText>
                      )}
                    </View>
                  </View>
                );
              })
            )}
        </ScrollView>
      )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  header: {
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 10,
    gap: 8,
    borderBottomWidth: 1,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  backBtn: { padding: 8, marginRight: 0 },
  title: { flex: 1, minWidth: 0, fontSize: 18, fontWeight: '700' },
  subtitle: { fontSize: 12, fontWeight: '600', paddingLeft: 4 },
  errMsg: { fontSize: 16, padding: 20 },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 60,
  },
  loadingText: { fontSize: 15, opacity: 0.8 },
  retryBtn: { marginTop: 12, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12, borderWidth: 2 },
  retryText: { fontWeight: '600', fontSize: 15 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#334155', paddingVertical: 2 },
  progressCard: {
    marginBottom: 14,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  progressTitle: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  progressRow: { gap: 8 },
  progressStat: { marginBottom: 4 },
  progressNumber: { fontSize: 18, fontWeight: '800' },
  progressLabel: { fontSize: 11, opacity: 0.8 },
  progressBarWrap: { height: 6, borderRadius: 3, overflow: 'hidden', marginVertical: 6 },
  progressBarFill: { height: '100%', borderRadius: 3 },
  progressText: { fontSize: 12, fontWeight: '600' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 40, gap: 16 },
  empty: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 8,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  emptyDesc: { fontSize: 14, opacity: 0.75, textAlign: 'center', lineHeight: 20 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, gap: 8 },
  nombre: { fontSize: 17, fontWeight: '700', flex: 1, minWidth: 0 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  badgeText: { fontSize: 13, fontWeight: '700' },
  dni: { fontSize: 13, opacity: 0.75, marginBottom: 4 },
  meta: { fontSize: 13, opacity: 0.7, marginBottom: 12 },
  examenesBlock: { marginTop: 8 },
  examenesTitle: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  examenRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, gap: 10 },
  bullet: { width: 6, height: 6, borderRadius: 3 },
  examenNombre: { fontSize: 14, flex: 1 },
  examenCompletado: { opacity: 0.85 },
  examenCompletadoLabel: { fontSize: 12, color: '#22c55e', fontWeight: '600' },
  sinExamenes: { fontSize: 13, opacity: 0.6, fontStyle: 'italic' },
});
