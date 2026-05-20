import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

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
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const idRaw = params.id ?? params.pedido_id;
  const idStr = Array.isArray(idRaw) ? idRaw[0] : idRaw;
  const pedidoId = idStr != null && idStr !== '' ? parseInt(String(idStr), 10) : null;
  const pedidoIdValid =
    Number.isInteger(pedidoId) && (pedidoId as number) > 0 ? (pedidoId as number) : null;

  const [numeroPedido, setNumeroPedido] = useState('');
  const [pacientes, setPacientes] = useState<PacienteItem[]>([]);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  /** Pacientes con la lista de exámenes desplegada (por defecto todo colapsado). */
  const [pacientesExamenesExpanded, setPacientesExamenesExpanded] = useState<Set<number>>(() => new Set());
  const listaExamenesAbiertaPorBusquedaRef = useRef(false);

  const toggleExamenesPaciente = useCallback((pacienteDbId: number) => {
    setPacientesExamenesExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(pacienteDbId)) next.delete(pacienteDbId);
      else next.add(pacienteDbId);
      return next;
    });
  }, []);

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
      setPacientesExamenesExpanded(new Set());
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

  /** Si hay solo un resultado de búsqueda, mostrar los exámenes desplegados automáticamente (una vez). */
  useEffect(() => {
    const q = buscar.trim().length > 0;
    if (!q) {
      listaExamenesAbiertaPorBusquedaRef.current = false;
      return;
    }
    if (filtrados.length === 1 && !listaExamenesAbiertaPorBusquedaRef.current) {
      const only = filtrados[0];
      listaExamenesAbiertaPorBusquedaRef.current = true;
      setPacientesExamenesExpanded(new Set([only.id]));
      return;
    }
    if (filtrados.length !== 1) {
      listaExamenesAbiertaPorBusquedaRef.current = false;
    }
  }, [buscar, filtrados]);

  const handleVolver = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    if (pedidoIdValid) {
      router.replace({
        pathname: '/detalle-pedido',
        params: { id: String(pedidoIdValid) },
      } as Href);
      return;
    }
    router.replace('/(tabs)/cliente-pacientes' as Href);
  }, [router, pedidoIdValid]);

  if (!pedidoIdValid) {
    return (
      <TuSaludScreenShell title="Pacientes y exámenes" onBack={handleVolver}>
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.errMsg}>Pedido no válido</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const progresoPct =
    resumen && resumen.total_examenes_asignados > 0
      ? Math.round((100 * resumen.total_examenes_completados) / resumen.total_examenes_asignados)
      : 0;

  const headerSubtitle = numeroPedido ? (
    <View style={styles.subtitleRow}>
      <Ionicons name="document-text-outline" size={14} color={primaryColor} />
      <ThemedText style={[styles.subtitleText, { color: primaryColor }]} numberOfLines={1}>
        {numeroPedido}
      </ThemedText>
    </View>
  ) : null;

  if (loading) {
    return (
      <TuSaludScreenShell
        title="Pacientes y exámenes"
        onBack={handleVolver}
        headerSubtitle={headerSubtitle}
      >
        <View style={styles.center}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando información…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (error) {
    return (
      <TuSaludScreenShell
        title="Pacientes y exámenes"
        onBack={handleVolver}
        headerSubtitle={headerSubtitle}
      >
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.errMsg}>{error}</ThemedText>
          <TouchableOpacity
            style={[styles.retryBtn, { borderColor: primaryColor }]}
            onPress={cargarDatos}
          >
            <ThemedText style={[styles.retryText, { color: primaryColor }]}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      </TuSaludScreenShell>
    );
  }

  return (
    <TuSaludScreenShell
      title="Pacientes y exámenes"
      onBack={handleVolver}
      headerSubtitle={headerSubtitle}
    >
      {/* HERO: progreso */}
      {resumen && resumen.total_examenes_asignados > 0 ? (
        <View
          style={[
            styles.card,
            { backgroundColor: cardBackground, borderColor: borderSoft },
          ]}
        >
          <View style={styles.progressHeader}>
            <View style={[styles.progressIconWrap, { backgroundColor: primaryColor + '18' }]}>
              <Ionicons name="trending-up" size={20} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.progressTitle}>Progreso del pedido</ThemedText>
              <ThemedText style={[styles.progressSub, { color: textMuted }]}>
                {resumen.total_examenes_completados} de {resumen.total_examenes_asignados} exámenes
                realizados
              </ThemedText>
            </View>
            <View style={[styles.progressPct, { backgroundColor: primaryColor + '15' }]}>
              <ThemedText style={[styles.progressPctText, { color: primaryColor }]}>
                {progresoPct}%
              </ThemedText>
            </View>
          </View>
          <View style={[styles.progressBarTrack, { backgroundColor: primaryColor + '20' }]}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${progresoPct}%`, backgroundColor: primaryColor },
              ]}
            />
          </View>
          <View style={styles.statsRow}>
            <StatChip
              icon="people-outline"
              value={String(resumen.total_pacientes)}
              label="Pacientes"
              color={primaryColor}
              surface={surfaceSubtle}
              border={borderSoft}
              muted={textMuted}
            />
            <StatChip
              icon="checkmark-circle-outline"
              value={String(resumen.total_examenes_completados)}
              label="Realizados"
              color="#16a34a"
              surface={surfaceSubtle}
              border={borderSoft}
              muted={textMuted}
            />
            <StatChip
              icon="hourglass-outline"
              value={String(
                Math.max(
                  0,
                  resumen.total_examenes_asignados - resumen.total_examenes_completados
                )
              )}
              label="Pendientes"
              color="#f59e0b"
              surface={surfaceSubtle}
              border={borderSoft}
              muted={textMuted}
            />
          </View>
        </View>
      ) : null}

      {/* Buscador */}
      <View
        style={[
          styles.searchRow,
          {
            backgroundColor: cardBackground,
            borderColor: borderSoft,
          },
        ]}
      >
        <Ionicons name="search" size={18} color={textMuted as string} />
        <TextInput
          style={[styles.searchInput, { color: textColor as string }]}
          placeholder="Buscar por nombre, DNI, cargo o área…"
          placeholderTextColor={textMuted as string}
          value={buscar}
          onChangeText={setBuscar}
          autoCapitalize="none"
        />
        {buscar.length > 0 ? (
          <TouchableOpacity onPress={() => setBuscar('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={textMuted as string} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Lista de pacientes */}
      {filtrados.length === 0 ? (
        <View
          style={[
            styles.empty,
            { borderColor: borderSoft, backgroundColor: cardBackground },
          ]}
        >
          <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
            <Ionicons name="people-outline" size={32} color={primaryColor} />
          </View>
          <ThemedText style={styles.emptyTitle}>
            {pacientes.length === 0 ? 'Sin pacientes en este pedido' : 'Ningún resultado'}
          </ThemedText>
          <ThemedText style={[styles.emptyDesc, { color: textMuted }]}>
            {pacientes.length === 0
              ? 'Aún no hay empleados indicados en este pedido.'
              : 'Pruebe otro término de búsqueda.'}
          </ThemedText>
        </View>
      ) : (
        <View style={styles.pacientesList}>
          {filtrados.map((p) => {
            const total = p.examenes_total ?? p.examenes?.length ?? 0;
            const completados =
              p.examenes_completados ??
              (Array.isArray(p.examenes) ? p.examenes.filter((e) => e.completado).length : 0);
            const completo = total > 0 && completados === total;
            const pct = total > 0 ? Math.round((100 * completados) / total) : 0;
            return (
              <View
                key={p.id}
                style={[
                  styles.pacienteCard,
                  {
                    backgroundColor: cardBackground,
                    borderColor: borderSoft,
                    borderLeftColor: completo ? '#16a34a' : primaryColor,
                  },
                ]}
              >
                <View style={styles.pacienteHeader}>
                  <View style={[styles.avatar, { backgroundColor: primaryColor + '18' }]}>
                    <ThemedText style={[styles.avatarText, { color: primaryColor }]}>
                      {(p.nombre_completo || 'P').charAt(0).toUpperCase()}
                    </ThemedText>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={styles.pacienteNombre} numberOfLines={1}>
                      {p.nombre_completo || 'Sin nombre'}
                    </ThemedText>
                    <View style={styles.pacienteMetaRow}>
                      {p.dni ? (
                        <ThemedText style={[styles.pacienteMeta, { color: textMuted }]}>
                          DNI {p.dni}
                        </ThemedText>
                      ) : null}
                      {(p.cargo || p.area) ? (
                        <ThemedText
                          style={[styles.pacienteMeta, { color: textMuted }]}
                          numberOfLines={1}
                        >
                          {p.dni ? '·  ' : ''}
                          {[p.cargo, p.area].filter(Boolean).join(' · ')}
                        </ThemedText>
                      ) : null}
                    </View>
                  </View>
                  {total > 0 ? (
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: completo ? '#16a34a' : primaryColor + '20',
                        },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.badgeText,
                          { color: completo ? '#fff' : primaryColor },
                        ]}
                      >
                        {completados}/{total}
                      </ThemedText>
                    </View>
                  ) : null}
                </View>

                {total > 0 ? (
                  <View style={[styles.miniBarTrack, { backgroundColor: borderSoft }]}>
                    <View
                      style={[
                        styles.miniBarFill,
                        {
                          width: `${pct}%`,
                          backgroundColor: completo ? '#16a34a' : primaryColor,
                        },
                      ]}
                    />
                  </View>
                ) : null}

                <View style={styles.examenesBlock}>
                  {total > 0 ? (
                    <>
                      <TouchableOpacity
                        style={[
                          styles.examenesToggleRow,
                          { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                        ]}
                        onPress={() => toggleExamenesPaciente(p.id)}
                        activeOpacity={0.76}
                        accessibilityRole="button"
                        accessibilityLabel={
                          pacientesExamenesExpanded.has(p.id)
                            ? 'Ocultar lista de exámenes'
                            : `Ver lista de exámenes, ${total} en total`
                        }
                        accessibilityState={{ expanded: pacientesExamenesExpanded.has(p.id) }}
                      >
                        <View style={styles.examenesToggleTextCol}>
                          <ThemedText style={[styles.examenesToggleTitle, { color: primaryColor }]}>
                            Exámenes ({p.examenes?.length ?? total})
                          </ThemedText>
                          <ThemedText style={[styles.examenesToggleSub, { color: textMuted }]}>
                            {completados}/{total} realizados —{' '}
                            {pacientesExamenesExpanded.has(p.id) ? 'Pulse para ocultar' : 'Pulse para ver el detalle'}
                          </ThemedText>
                        </View>
                        <Ionicons
                          name={pacientesExamenesExpanded.has(p.id) ? 'chevron-up' : 'chevron-down'}
                          size={22}
                          color={primaryColor}
                        />
                      </TouchableOpacity>
                      {pacientesExamenesExpanded.has(p.id) && Array.isArray(p.examenes) && p.examenes.length > 0 ? (
                        <View style={styles.examenesListaDesplegable}>
                          {p.examenes.map((e, i) => (
                            <View key={`${e.examen_id}-${i}`} style={styles.examenRow}>
                              {e.completado ? (
                                <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
                              ) : (
                                <Ionicons
                                  name="ellipse-outline"
                                  size={18}
                                  color={textMuted as string}
                                />
                              )}
                              <ThemedText
                                style={[
                                  styles.examenNombre,
                                  e.completado && { color: textMuted as string },
                                ]}
                                numberOfLines={2}
                              >
                                {e.nombre ?? `Examen ${e.examen_id}`}
                              </ThemedText>
                              {e.completado ? (
                                <ThemedText style={styles.examenDone}>Realizado</ThemedText>
                              ) : null}
                            </View>
                          ))}
                        </View>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <ThemedText style={[styles.examenesTitle, { color: textMuted }]}>
                        Exámenes ({p.examenes?.length ?? 0})
                      </ThemedText>
                      <ThemedText style={[styles.sinExamenes, { color: textMuted }]}>
                        Sin exámenes asignados
                      </ThemedText>
                    </>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </TuSaludScreenShell>
  );
}

function StatChip({
  icon,
  value,
  label,
  color,
  surface,
  border,
  muted,
}: {
  icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap;
  value: string;
  label: string;
  color: string;
  surface: string;
  border: string;
  muted: string;
}) {
  return (
    <View style={[styles.statChip, { backgroundColor: surface, borderColor: border }]}>
      <Ionicons name={icon} size={16} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <ThemedText style={styles.statChipValue}>{value}</ThemedText>
        <ThemedText style={[styles.statChipLabel, { color: muted }]}>{label}</ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 60,
    paddingHorizontal: 24,
  },
  errMsg: { fontSize: 15, textAlign: 'center', opacity: 0.9 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  retryBtn: {
    marginTop: 4,
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  retryText: { fontWeight: '700', fontSize: 14 },

  /* Header subtitle */
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subtitleText: { fontSize: 13, fontWeight: '700' },

  /* Cards */
  card: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    marginBottom: 14,
  },

  /* Progress */
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  progressIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTitle: { fontSize: 14, fontWeight: '700' },
  progressSub: { fontSize: 12, marginTop: 2 },
  progressPct: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  progressPctText: { fontSize: 14, fontWeight: '800' },
  progressBarTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 12,
  },
  progressBarFill: { height: '100%', borderRadius: 4 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  statChipValue: { fontSize: 16, fontWeight: '800' },
  statChipLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },

  /* Search */
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 14,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 4 },

  /* Empty */
  empty: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 24,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 18 },

  /* Paciente card */
  pacientesList: { gap: 12 },
  pacienteCard: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  pacienteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 16, fontWeight: '800' },
  pacienteNombre: { fontSize: 15, fontWeight: '700' },
  pacienteMetaRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  pacienteMeta: { fontSize: 12 },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: { fontSize: 12, fontWeight: '800' },

  miniBarTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 12,
  },
  miniBarFill: { height: '100%', borderRadius: 2 },

  examenesBlock: { marginTop: 4 },
  examenesToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  examenesToggleTextCol: { flex: 1, minWidth: 0 },
  examenesToggleTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  examenesToggleSub: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  examenesListaDesplegable: { marginTop: 10 },
  examenesTitle: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  examenRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, gap: 10 },
  examenNombre: { fontSize: 13, flex: 1 },
  examenDone: { fontSize: 11, color: '#16a34a', fontWeight: '700' },
  sinExamenes: { fontSize: 13, fontStyle: 'italic' },
});
