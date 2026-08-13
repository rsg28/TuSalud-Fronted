import { useCallback, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { api } from '@/services/api';

const SCREEN_MAX_WIDTH = 880;

function shadow(level: 'sm' | 'md' = 'sm') {
  if (Platform.OS === 'ios') {
    return level === 'md'
      ? { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.09, shadowRadius: 14 }
      : { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8 };
  }
  if (Platform.OS === 'android') return { elevation: level === 'md' ? 4 : 2 };
  return {};
}

type SolicitudPendiente =
  | {
      tipo: 'cuenta';
      id: number;
      nombre_completo: string;
      email: string;
      telefono?: string | null;
      ruc?: string | null;
      empresa_razon_social?: string | null;
      created_at: string;
    }
  | {
      tipo: 'empresa';
      id: number;
      usuario_id: number;
      nombre_completo: string;
      email: string;
      telefono?: string | null;
      empresa_actual_nombre?: string | null;
      empresa_destino_nombre?: string | null;
      ruc_propuesto?: string | null;
      created_at: string;
    };

function formatearFecha(iso: string): string {
  try {
    return new Date(iso).toLocaleString('es-PE', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function textoBusqueda(s: SolicitudPendiente): string {
  const partes = [
    s.nombre_completo,
    s.email,
    s.telefono ?? '',
    s.tipo === 'cuenta' ? s.empresa_razon_social ?? '' : '',
    s.tipo === 'cuenta' ? s.ruc ?? '' : '',
    s.tipo === 'empresa' ? s.empresa_actual_nombre ?? '' : '',
    s.tipo === 'empresa' ? s.empresa_destino_nombre ?? '' : '',
    s.tipo === 'empresa' ? s.ruc_propuesto ?? '' : '',
  ];
  return partes.join(' ').toLowerCase();
}

export default function CuentasPendientesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const background = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const inputBg = useThemeColor({ light: '#ffffff', dark: '#0f1820' }, 'cardBackground');

  const [items, setItems] = useState<SolicitudPendiente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accionKey, setAccionKey] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await api.request<{ solicitudes: SolicitudPendiente[] }>(
        '/api/usuarios/solicitudes-pendientes'
      );
      setItems(res.solicitudes ?? []);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudieron cargar las solicitudes');
    } finally {
      setCargando(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      cargar();
    }, [cargar])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await cargar();
    setRefreshing(false);
  }, [cargar]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return items;
    return items.filter((s) => textoBusqueda(s).includes(q));
  }, [items, busqueda]);

  const stats = useMemo(() => {
    const cuentas = items.filter((s) => s.tipo === 'cuenta').length;
    const empresas = items.filter((s) => s.tipo === 'empresa').length;
    return { cuentas, empresas, total: items.length };
  }, [items]);

  const aprobar = useCallback(async (s: SolicitudPendiente) => {
    const key = `${s.tipo}-${s.id}`;
    setAccionKey(key);
    try {
      if (s.tipo === 'cuenta') {
        await api.request(`/api/usuarios/${s.id}/activo`, {
          method: 'PUT',
          body: { activo: true },
        });
        Alert.alert('Cuenta aprobada', `${s.nombre_completo} ya puede iniciar sesión.`);
      } else {
        await api.request(`/api/usuarios/solicitudes-cambio-empresa/${s.id}/aprobar`, {
          method: 'PUT',
        });
        Alert.alert('Solicitud aprobada', `${s.nombre_completo} ahora representa a la nueva empresa.`);
      }
      setItems((prev) => prev.filter((x) => !(x.tipo === s.tipo && x.id === s.id)));
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo aprobar');
    } finally {
      setAccionKey(null);
    }
  }, []);

  const rechazar = useCallback((s: SolicitudPendiente) => {
    const esCuenta = s.tipo === 'cuenta';
    Alert.alert(
      esCuenta ? 'Rechazar cuenta' : 'Rechazar cambio de empresa',
      esCuenta
        ? `¿Rechazar la cuenta de ${s.nombre_completo}?`
        : `¿Rechazar que ${s.nombre_completo} represente a otra empresa?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Rechazar',
          style: 'destructive',
          onPress: async () => {
            const key = `${s.tipo}-${s.id}`;
            setAccionKey(key);
            try {
              if (esCuenta) {
                await api.request(`/api/usuarios/${s.id}/solicitud`, { method: 'DELETE' });
              } else {
                await api.request(`/api/usuarios/solicitudes-cambio-empresa/${s.id}`, {
                  method: 'DELETE',
                });
              }
              setItems((prev) => prev.filter((x) => !(x.tipo === s.tipo && x.id === s.id)));
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'No se pudo rechazar');
            } finally {
              setAccionKey(null);
            }
          },
        },
      ]
    );
  }, []);

  return (
    <TuSaludScreenShell
      title="Solicitudes de cuentas"
      onBack={() => router.back()}
      maxContentWidth={SCREEN_MAX_WIDTH}
      headerSubtitle="Aprueba cuentas nuevas o cambios de empresa."
      scroll
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={primaryColor}
            colors={[primaryColor]}
          />
        ),
      }}
    >
      <View
        style={[
          styles.toolbarPanel,
          { backgroundColor: cardBackground, borderColor: borderSoft },
          shadow('sm'),
        ]}
      >
        <View style={[styles.searchBox, { borderColor: borderSoft, backgroundColor: inputBg }]}>
          <Ionicons name="search-outline" size={18} color={textMuted as string} />
          <TextInput
            style={[styles.searchInput, { color: textColor as string }]}
            placeholder="Buscar por cliente, correo o empresa…"
            placeholderTextColor={textMuted as string}
            value={busqueda}
            onChangeText={setBusqueda}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {busqueda.length > 0 ? (
            <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={textMuted as string} />
            </TouchableOpacity>
          ) : null}
        </View>

        {!cargando && items.length > 0 ? (
          <View style={styles.statsRow}>
            <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: background }]}>
              <View style={[styles.statIcon, { backgroundColor: `${primaryColor}16` }]}>
                <Ionicons name="mail-open-outline" size={16} color={primaryColor} />
              </View>
              <ThemedText style={[styles.statValue, { color: primaryColor }]}>{stats.total}</ThemedText>
              <ThemedText style={[styles.statLabel, { color: textMuted }]}>Total</ThemedText>
            </View>
            <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: background }]}>
              <View style={[styles.statIcon, { backgroundColor: `${primaryColor}14` }]}>
                <Ionicons name="person-add-outline" size={16} color={primaryColor} />
              </View>
              <ThemedText style={styles.statValue}>{stats.cuentas}</ThemedText>
              <ThemedText style={[styles.statLabel, { color: textMuted }]}>Nuevas</ThemedText>
            </View>
            <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: background }]}>
              <View style={[styles.statIcon, { backgroundColor: '#ea580c18' }]}>
                <Ionicons name="swap-horizontal-outline" size={16} color="#ea580c" />
              </View>
              <ThemedText style={[styles.statValue, { color: '#ea580c' }]}>{stats.empresas}</ThemedText>
              <ThemedText style={[styles.statLabel, { color: textMuted }]}>Cambios</ThemedText>
            </View>
          </View>
        ) : null}
      </View>

      {cargando ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={[styles.centerText, { color: textMuted }]}>Cargando…</ThemedText>
        </View>
      ) : filtrados.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { borderColor: borderSoft, backgroundColor: cardBackground },
            shadow('sm'),
          ]}
        >
          <View style={[styles.emptyIcon, { backgroundColor: `${primaryColor}12` }]}>
            <Ionicons
              name={busqueda.trim() ? 'search-outline' : 'checkmark-done-outline'}
              size={32}
              color={primaryColor}
            />
          </View>
          <ThemedText style={[styles.emptyTitle, { color: textColor }]}>
            {busqueda.trim() ? 'Sin resultados' : 'No hay solicitudes pendientes'}
          </ThemedText>
          <ThemedText style={[styles.centerText, { color: textMuted }]}>
            {busqueda.trim()
              ? 'Prueba con otro nombre, correo o empresa.'
              : 'Cuando lleguen solicitudes de registro o cambio de empresa, aparecerán aquí.'}
          </ThemedText>
        </View>
      ) : (
        <View style={styles.list}>
          {filtrados.map((s) => {
            const key = `${s.tipo}-${s.id}`;
            const busy = accionKey === key;
            const esCuenta = s.tipo === 'cuenta';
            const accent = esCuenta ? primaryColor : '#ea580c';
            return (
              <View
                key={key}
                style={[
                  styles.row,
                  {
                    backgroundColor: cardBackground,
                    borderColor: borderSoft,
                    borderLeftColor: accent,
                  },
                  shadow('sm'),
                ]}
              >
                <View style={styles.rowTop}>
                  <View style={[styles.rowIcon, { backgroundColor: `${accent}14` }]}>
                    <Ionicons
                      name={esCuenta ? 'person-add-outline' : 'swap-horizontal-outline'}
                      size={20}
                      color={accent}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={[styles.nombre, { color: textColor }]} numberOfLines={1}>
                      {s.nombre_completo}
                    </ThemedText>
                    <ThemedText style={[styles.meta, { color: textMuted }]} numberOfLines={1}>
                      {s.email}
                    </ThemedText>
                  </View>
                  <View style={[styles.badge, { backgroundColor: `${accent}14` }]}>
                    <ThemedText style={[styles.badgeText, { color: accent }]}>
                      {esCuenta ? 'Nueva cuenta' : 'Cambio empresa'}
                    </ThemedText>
                  </View>
                </View>

                <ThemedText style={[styles.fecha, { color: textMuted }]}>
                  {formatearFecha(s.created_at)}
                </ThemedText>

                <View style={[styles.metaBox, { borderColor: borderSoft, backgroundColor: background }]}>
                  {esCuenta ? (
                    <>
                      {s.empresa_razon_social ? (
                        <View style={styles.metaRow}>
                          <Ionicons name="business-outline" size={14} color={textMuted as string} />
                          <ThemedText style={[styles.metaRowText, { color: textColor }]} numberOfLines={1}>
                            {s.empresa_razon_social}
                          </ThemedText>
                        </View>
                      ) : null}
                      {s.ruc ? (
                        <View style={styles.metaRow}>
                          <Ionicons name="id-card-outline" size={14} color={textMuted as string} />
                          <ThemedText style={[styles.metaRowText, { color: textMuted }]}>
                            RUC {s.ruc}
                          </ThemedText>
                        </View>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {s.empresa_actual_nombre ? (
                        <View style={styles.metaRow}>
                          <Ionicons name="arrow-back-outline" size={14} color={textMuted as string} />
                          <ThemedText style={[styles.metaRowText, { color: textMuted }]} numberOfLines={1}>
                            Actual: {s.empresa_actual_nombre}
                          </ThemedText>
                        </View>
                      ) : null}
                      <View style={styles.metaRow}>
                        <Ionicons name="arrow-forward-outline" size={14} color={accent} />
                        <ThemedText style={[styles.metaRowText, { color: textColor }]} numberOfLines={2}>
                          Solicita: {s.empresa_destino_nombre ?? '—'}
                          {s.ruc_propuesto ? ` · RUC ${s.ruc_propuesto}` : ''}
                        </ThemedText>
                      </View>
                    </>
                  )}
                </View>

                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.btnReject, { borderColor: '#fecaca' }]}
                    onPress={() => rechazar(s)}
                    disabled={busy}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="close" size={14} color="#dc2626" />
                    <ThemedText style={styles.btnRejectText}>Rechazar</ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.btnApprove,
                      { backgroundColor: primaryColor, opacity: busy ? 0.7 : 1 },
                    ]}
                    onPress={() => aprobar(s)}
                    disabled={busy}
                    activeOpacity={0.85}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="checkmark" size={14} color="#fff" />
                        <ThemedText style={styles.btnApproveText}>Aprobar</ThemedText>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  toolbarPanel: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
    gap: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 10 : 8,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1,
    gap: 3,
  },
  statIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { fontSize: 18, fontWeight: '800' },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  center: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  centerText: { fontSize: 14, textAlign: 'center', lineHeight: 20, paddingHorizontal: 12 },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  list: { gap: 12 },
  row: {
    borderWidth: 1,
    borderRadius: 16,
    borderLeftWidth: 4,
    padding: 14,
    gap: 8,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    flexShrink: 0,
  },
  badgeText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  fecha: { fontSize: 11, marginLeft: 50 },
  nombre: { fontSize: 16, fontWeight: '800' },
  meta: { fontSize: 13 },
  metaBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 6,
    marginTop: 2,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaRowText: { fontSize: 13, flex: 1, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  btnReject: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: '#fef2f2',
  },
  btnRejectText: { fontSize: 14, fontWeight: '700', color: '#dc2626' },
  btnApprove: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 11,
    borderRadius: 10,
  },
  btnApproveText: { fontSize: 14, fontWeight: '800', color: '#fff' },
});
