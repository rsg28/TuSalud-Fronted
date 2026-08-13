/**
 * Pantalla del vendedor / manager: bandeja de solicitudes de perfiles EMO
 * enviadas por clientes.
 *
 * Acciones por solicitud:
 *   - Aprobar → abre modal para confirmar el nombre final; al aprobar se crea el
 *     perfil PRIVADO asignado a la empresa y se navega a la pantalla de edición
 *     para que el vendedor asigne los exámenes.
 *   - Rechazar → abre modal para escribir un motivo (opcional pero recomendado).
 *
 * Se soportan filtros por estado (PENDIENTE / APROBADA / RECHAZADA / ALL).
 */
import { useCallback, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Platform,
  ScrollView,
  Modal,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import {
  useSolicitudesPerfilEmo,
  type SolicitudPerfilEmoStaff,
  type EstadoSolicitudPerfilEmo,
  type VisibilidadPerfilEmo,
} from '@/hooks/useSolicitudesPerfilEmo';
import type { EmoTipo } from '@/hooks/useEmoPerfiles';

const MAX_WIDTH = 960;

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

const TIPO_LABEL: Record<EmoTipo, string> = {
  PREOC: 'Pre-ocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Visita',
};

type FiltroEstado = EstadoSolicitudPerfilEmo | 'ALL';

function shadow(level: 'sm' | 'md' = 'sm') {
  if (Platform.OS === 'ios') {
    return level === 'md'
      ? { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.09, shadowRadius: 14 }
      : { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8 };
  }
  if (Platform.OS === 'android') return { elevation: level === 'md' ? 4 : 2 };
  return {};
}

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

function estiloEstado(estado: EstadoSolicitudPerfilEmo) {
  if (estado === 'PENDIENTE')
    return { label: 'Pendiente', color: '#b45309', bg: '#fef3c7', icon: 'time-outline' as const };
  if (estado === 'APROBADA')
    return {
      label: 'Aprobada',
      color: '#166534',
      bg: '#dcfce7',
      icon: 'checkmark-circle' as const,
    };
  if (estado === 'RECHAZADA')
    return {
      label: 'Rechazada',
      color: '#991b1b',
      bg: '#fee2e2',
      icon: 'close-circle-outline' as const,
    };
  return { label: 'Cancelada', color: '#475569', bg: '#e2e8f0', icon: 'ban-outline' as const };
}

export default function SolicitudesPerfilesEmoScreen() {
  const router = useRouter();

  const primaryColor = useThemeColor({}, 'primary');
  const cardBg = useThemeColor({}, 'cardBackground');
  const background = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const inputBg = useThemeColor({ light: '#ffffff', dark: '#0f1820' }, 'cardBackground');
  const overlayColor = 'rgba(15, 23, 42, 0.55)';

  const { listarParaStaff, aprobar, rechazar } = useSolicitudesPerfilEmo();

  const [filtro, setFiltro] = useState<FiltroEstado>('PENDIENTE');
  const [items, setItems] = useState<SolicitudPerfilEmoStaff[]>([]);
  const [cargando, setCargando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const [seleccion, setSeleccion] = useState<SolicitudPerfilEmoStaff | null>(null);
  const [modo, setModo] = useState<null | 'aprobar' | 'rechazar'>(null);
  const [nombreFinal, setNombreFinal] = useState('');
  const [motivo, setMotivo] = useState('');
  const [visibilidadAprobar, setVisibilidadAprobar] = useState<VisibilidadPerfilEmo>('PRIVADO');
  const [tipoEmoAprobar, setTipoEmoAprobar] = useState<EmoTipo>('PREOC');
  const [enviando, setEnviando] = useState(false);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const list = await listarParaStaff(filtro);
      setItems(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudieron cargar las solicitudes';
      setErrorCarga(msg);
    } finally {
      setCargando(false);
    }
  }, [listarParaStaff, filtro]);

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

  const totales = useMemo(() => {
    const total = items.length;
    const pendientes = items.filter((s) => s.estado === 'PENDIENTE').length;
    return { total, pendientes };
  }, [items]);

  const itemsFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return items;
    return items.filter((s) =>
      [
        s.nombre_propuesto,
        s.empresa_nombre ?? '',
        s.empresa_ruc ?? '',
        s.solicitante_nombre ?? '',
        s.solicitante_email ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [items, busqueda]);

  const abrirAprobar = useCallback((sol: SolicitudPerfilEmoStaff) => {
    setSeleccion(sol);
    setNombreFinal(sol.nombre_propuesto);
    setVisibilidadAprobar('PRIVADO');
    setTipoEmoAprobar('PREOC');
    setErrorAccion(null);
    setModo('aprobar');
  }, []);

  const abrirRechazar = useCallback((sol: SolicitudPerfilEmoStaff) => {
    setSeleccion(sol);
    setMotivo('');
    setErrorAccion(null);
    setModo('rechazar');
  }, []);

  const cerrarModal = useCallback(() => {
    if (enviando) return;
    setModo(null);
    setSeleccion(null);
  }, [enviando]);

  const confirmarAprobar = useCallback(async () => {
    if (!seleccion) return;
    const nombre = nombreFinal.trim();
    if (!nombre) {
      setErrorAccion('El nombre no puede quedar vacío.');
      return;
    }
    setErrorAccion(null);
    setEnviando(true);
    try {
      const res = await aprobar(seleccion.id, {
        nombreFinal: nombre,
        visibilidad: visibilidadAprobar,
        tipo_emo: tipoEmoAprobar,
      });
      setItems((prev) => prev.filter((s) => s.id !== seleccion.id));
      const perfilIdCreado = res.perfil_id;
      setModo(null);
      setSeleccion(null);
      router.push({
        pathname: '/emo-perfiles/[perfilId]',
        params: {
          perfilId: String(perfilIdCreado),
          nombre: res.nombre,
          tipo: res.tipo_emo,
          origen: 'solicitud',
          flash: 'aprobado',
        },
      });
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No se pudo aprobar');
    } finally {
      setEnviando(false);
    }
  }, [seleccion, nombreFinal, visibilidadAprobar, tipoEmoAprobar, aprobar, router]);

  const confirmarRechazar = useCallback(async () => {
    if (!seleccion) return;
    setEnviando(true);
    setErrorAccion(null);
    try {
      await rechazar(seleccion.id, motivo.trim() || undefined);
      setItems((prev) => prev.filter((s) => s.id !== seleccion.id));
      setModo(null);
      setSeleccion(null);
    } catch (err) {
      setErrorAccion(err instanceof Error ? err.message : 'No se pudo rechazar');
    } finally {
      setEnviando(false);
    }
  }, [seleccion, motivo, rechazar]);

  return (
    <TuSaludScreenShell
      title="Solicitudes de perfiles EMO"
      onBack={() => router.back()}
      maxContentWidth={MAX_WIDTH}
      headerSubtitle="Perfiles solicitados por los clientes. Aprueba y asigna sus exámenes."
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
          { backgroundColor: cardBg, borderColor: borderSoft },
          shadow('sm'),
        ]}
      >
      {/* Filtros por estado */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filtersRow}
      >
        {(
          [
            { key: 'PENDIENTE' as const, label: 'Pendientes', icon: 'time-outline' as const, count: totales.pendientes },
            { key: 'APROBADA' as const, label: 'Aprobadas', icon: 'checkmark-outline' as const, count: items.filter((s) => s.estado === 'APROBADA').length },
            { key: 'RECHAZADA' as const, label: 'Rechazadas', icon: 'close-outline' as const, count: items.filter((s) => s.estado === 'RECHAZADA').length },
            { key: 'ALL' as const, label: 'Todas', icon: 'apps-outline' as const, count: totales.total },
          ]
        ).map((opt) => {
          const active = filtro === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[
                styles.filterChip,
                {
                  borderColor: active ? primaryColor : borderSoft,
                  backgroundColor: active ? primaryColor : background,
                },
              ]}
              onPress={() => setFiltro(opt.key)}
              activeOpacity={0.85}
            >
              <Ionicons name={opt.icon} size={14} color={active ? '#fff' : (mutedText as string)} />
              <ThemedText
                style={[styles.filterChipText, { color: active ? '#fff' : (textColor as string) }]}
              >
                {opt.label}
              </ThemedText>
              <View
                style={[
                  styles.filterBadge,
                  { backgroundColor: active ? 'rgba(255,255,255,0.25)' : `${primaryColor}14` },
                ]}
              >
                <ThemedText
                  style={[styles.filterBadgeText, { color: active ? '#fff' : primaryColor }]}
                >
                  {opt.count}
                </ThemedText>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Buscador */}
      <View
        style={[
          styles.searchBox,
          { borderColor: borderSoft, backgroundColor: inputBg },
        ]}
      >
        <Ionicons name="search-outline" size={18} color={mutedText as string} />
        <TextInput
          value={busqueda}
          onChangeText={setBusqueda}
          placeholder="Buscar por empresa, RUC, cliente o nombre…"
          placeholderTextColor={mutedText as string}
          style={[styles.searchInput, { color: textColor as string }]}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {busqueda.length > 0 ? (
          <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={mutedText as string} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Contadores */}
      {items.length > 0 ? (
        <View style={styles.statsRow}>
          <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: background }]}>
            <View style={[styles.statIcon, { backgroundColor: `${primaryColor}18` }]}>
              <Ionicons name="mail-open-outline" size={16} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.statValue}>{totales.total}</ThemedText>
              <ThemedText style={[styles.statLabel, { color: mutedText }]}>
                Solicitudes en vista
              </ThemedText>
            </View>
          </View>
          <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: background }]}>
            <View style={[styles.statIcon, { backgroundColor: '#fef3c7' }]}>
              <Ionicons name="time-outline" size={16} color="#b45309" />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[styles.statValue, { color: '#b45309' }]}>
                {totales.pendientes}
              </ThemedText>
              <ThemedText style={[styles.statLabel, { color: mutedText }]}>
                Pendientes
              </ThemedText>
            </View>
          </View>
        </View>
        ) : null}
      </View>

      {errorCarga ? (
        <View style={[styles.errorCard, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
          <Ionicons name="alert-circle-outline" size={18} color="#dc2626" />
          <ThemedText style={styles.errorText}>{errorCarga}</ThemedText>
          <TouchableOpacity
            style={[styles.retryBtn, { backgroundColor: primaryColor }]}
            onPress={cargar}
          >
            <ThemedText style={styles.retryBtnText}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      ) : null}

      {cargando && !refreshing ? (
        <View style={styles.loader}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={[styles.loaderText, { color: mutedText }]}>Cargando…</ThemedText>
        </View>
      ) : itemsFiltrados.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { borderColor: borderSoft, backgroundColor: cardBg },
          ]}
        >
          <View style={[styles.emptyIcon, { backgroundColor: `${primaryColor}12` }]}>
            <Ionicons
              name={busqueda.trim() ? 'search-outline' : 'checkmark-done-outline'}
              size={30}
              color={primaryColor}
            />
          </View>
          <ThemedText style={[styles.emptyTitle, { color: textColor }]}>
            {busqueda.trim() ? 'Sin resultados' : 'No hay solicitudes'}
          </ThemedText>
          <ThemedText style={[styles.emptySub, { color: mutedText }]}>
            {busqueda.trim()
              ? 'Prueba con otro término.'
              : 'Cuando un cliente solicite un perfil, aparecerá aquí.'}
          </ThemedText>
        </View>
      ) : (
        <View style={styles.list}>
          {itemsFiltrados.map((sol) => {
            const s = estiloEstado(sol.estado);
            const esPendiente = sol.estado === 'PENDIENTE';
            return (
              <View
                key={sol.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: cardBg,
                    borderColor: borderSoft,
                    borderLeftColor: s.color,
                  },
                  shadow('sm'),
                ]}
              >
                <View style={styles.cardTop}>
                  <View style={[styles.cardIcon, { backgroundColor: s.bg }]}>
                    <Ionicons name={s.icon} size={20} color={s.color} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText
                      style={[styles.cardTitle, { color: textColor }]}
                      numberOfLines={2}
                    >
                      {sol.nombre_propuesto}
                    </ThemedText>
                    <ThemedText style={[styles.cardMeta, { color: mutedText }]}>
                      {formatearFecha(sol.created_at)}
                    </ThemedText>
                  </View>
                  <View style={[styles.pill, { backgroundColor: s.bg }]}>
                    <ThemedText style={[styles.pillText, { color: s.color }]}>
                      {s.label}
                    </ThemedText>
                  </View>
                </View>

                <View style={styles.metaRows}>
                  <View style={styles.metaRow}>
                    <Ionicons name="business-outline" size={13} color={mutedText as string} />
                    <ThemedText style={[styles.metaText, { color: textColor }]} numberOfLines={1}>
                      {sol.empresa_nombre ?? 'Empresa sin nombre'}
                      {sol.empresa_ruc ? ` · RUC ${sol.empresa_ruc}` : ''}
                    </ThemedText>
                  </View>
                  <View style={styles.metaRow}>
                    <Ionicons name="person-outline" size={13} color={mutedText as string} />
                    <ThemedText style={[styles.metaText, { color: mutedText }]} numberOfLines={1}>
                      {sol.solicitante_nombre ?? '—'}
                      {sol.solicitante_email ? ` · ${sol.solicitante_email}` : ''}
                    </ThemedText>
                  </View>
                </View>

                {sol.notas ? (
                  <View style={[styles.notasBox, { borderColor: borderSoft }]}>
                    <ThemedText style={styles.notasLabel}>Notas del cliente</ThemedText>
                    <ThemedText style={[styles.notasText, { color: textColor }]}>
                      {sol.notas}
                    </ThemedText>
                  </View>
                ) : (
                  <ThemedText style={[styles.notasVacio, { color: mutedText }]}>
                    Sin notas adicionales del cliente.
                  </ThemedText>
                )}

                {sol.estado === 'RECHAZADA' && sol.motivo_rechazo ? (
                  <View style={styles.motivoBox}>
                    <ThemedText style={styles.motivoLabel}>Motivo del rechazo</ThemedText>
                    <ThemedText style={styles.motivoText}>{sol.motivo_rechazo}</ThemedText>
                  </View>
                ) : null}

                {sol.estado === 'APROBADA' && sol.perfil_creado_id ? (
                  <TouchableOpacity
                    style={[styles.linkPerfil, { borderColor: `${primaryColor}30`, backgroundColor: `${primaryColor}10` }]}
                    onPress={() =>
                      router.push({
                        pathname: '/emo-perfiles/[perfilId]',
                        params: {
                          perfilId: String(sol.perfil_creado_id),
                          nombre: sol.perfil_nombre ?? sol.nombre_propuesto,
                        },
                      })
                    }
                    activeOpacity={0.85}
                  >
                    <Ionicons name="briefcase-outline" size={14} color={primaryColor} />
                    <ThemedText style={[styles.linkPerfilText, { color: primaryColor }]}>
                      Ir al perfil creado
                    </ThemedText>
                    <Ionicons name="chevron-forward" size={14} color={primaryColor} />
                  </TouchableOpacity>
                ) : null}

                {esPendiente ? (
                  <View style={styles.actions}>
                    <TouchableOpacity
                      style={[styles.btnReject, { borderColor: '#fecaca' }]}
                      onPress={() => abrirRechazar(sol)}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="close" size={14} color="#dc2626" />
                      <ThemedText style={styles.btnRejectText}>Rechazar</ThemedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btnApprove, { backgroundColor: primaryColor }]}
                      onPress={() => abrirAprobar(sol)}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="checkmark" size={14} color="#fff" />
                      <ThemedText style={styles.btnApproveText}>Aprobar y asignar exámenes</ThemedText>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      {/* Modal — aprobar */}
      <Modal
        visible={modo === 'aprobar' && !!seleccion}
        transparent
        animationType="fade"
        onRequestClose={cerrarModal}
      >
        <View style={[styles.modalOverlay, { backgroundColor: overlayColor }]}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: cardBg, borderColor: borderSoft },
              shadow('md'),
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalIcon, { backgroundColor: `${primaryColor}14` }]}>
                <Ionicons name="checkmark-circle-outline" size={20} color={primaryColor} />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Crear perfil y asignar exámenes
                </ThemedText>
                <ThemedText style={[styles.modalSub, { color: mutedText }]}>
                  Define nombre, tipo EMO, visibilidad y luego asigna los exámenes (solo tú, no el
                  cliente).
                </ThemedText>
              </View>
              <TouchableOpacity onPress={cerrarModal} disabled={enviando} hitSlop={10}>
                <Ionicons name="close" size={22} color={mutedText as string} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <ThemedText style={[styles.fieldLabel, { color: textColor }]}>
                Nombre final del perfil
              </ThemedText>
              <View
                style={[
                  styles.inputWrap,
                  { backgroundColor: inputBg, borderColor: borderSoft },
                ]}
              >
                <Ionicons name="pricetag-outline" size={16} color={mutedText as string} />
                <TextInput
                  value={nombreFinal}
                  onChangeText={setNombreFinal}
                  placeholder="Nombre del perfil"
                  placeholderTextColor={mutedText as string}
                  style={[styles.input, { color: textColor as string }]}
                  editable={!enviando}
                  autoFocus
                  maxLength={200}
                />
              </View>

              <ThemedText style={[styles.fieldLabel, { color: textColor, marginTop: 14 }]}>
                Tipo EMO
              </ThemedText>
              <View style={styles.chipsRow}>
                {TIPOS_EMO.map((t) => {
                  const selected = tipoEmoAprobar === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      style={[
                        styles.chip,
                        {
                          borderColor: selected ? primaryColor : borderSoft,
                          backgroundColor: selected ? `${primaryColor}14` : inputBg,
                        },
                      ]}
                      onPress={() => setTipoEmoAprobar(t)}
                      disabled={enviando}
                      activeOpacity={0.85}
                    >
                      <ThemedText
                        style={[
                          styles.chipCode,
                          { color: selected ? primaryColor : (textColor as string) },
                        ]}
                      >
                        {t}
                      </ThemedText>
                      <ThemedText style={[styles.chipSub, { color: mutedText }]}>
                        {TIPO_LABEL[t]}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <ThemedText style={[styles.fieldLabel, { color: textColor, marginTop: 14 }]}>
                Visibilidad
              </ThemedText>
              <View style={styles.visRow}>
                {(
                  [
                    {
                      id: 'PRIVADO' as const,
                      label: 'Privado',
                      sub: `Solo ${seleccion?.empresa_nombre ?? 'la empresa solicitante'}`,
                      icon: 'lock-closed-outline' as const,
                      color: '#7c3aed',
                    },
                    {
                      id: 'GLOBAL' as const,
                      label: 'Global',
                      sub: 'Todas las empresas pueden usarlo',
                      icon: 'earth-outline' as const,
                      color: primaryColor,
                    },
                  ]
                ).map((opt) => {
                  const selected = visibilidadAprobar === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.visCard,
                        {
                          borderColor: selected ? opt.color : borderSoft,
                          backgroundColor: selected ? `${opt.color}10` : inputBg,
                        },
                      ]}
                      onPress={() => setVisibilidadAprobar(opt.id)}
                      disabled={enviando}
                      activeOpacity={0.85}
                    >
                      <Ionicons
                        name={opt.icon}
                        size={20}
                        color={selected ? opt.color : (mutedText as string)}
                      />
                      <ThemedText
                        style={[
                          styles.visCardTitle,
                          { color: selected ? opt.color : (textColor as string) },
                        ]}
                      >
                        {opt.label}
                      </ThemedText>
                      <ThemedText style={[styles.visCardSub, { color: mutedText }]} numberOfLines={2}>
                        {opt.sub}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={[styles.formHint, { backgroundColor: `${primaryColor}10` }]}>
                <Ionicons name="information-circle-outline" size={16} color={primaryColor} />
                <ThemedText style={[styles.formHintText, { color: primaryColor }]}>
                  Al confirmar, se abrirá el editor del tipo {tipoEmoAprobar} para que asignes los
                  exámenes. El cliente no puede hacer este paso.
                </ThemedText>
              </View>
              {errorAccion ? (
                <View style={styles.formError}>
                  <Ionicons name="alert-circle-outline" size={16} color="#dc2626" />
                  <ThemedText style={styles.formErrorText}>{errorAccion}</ThemedText>
                </View>
              ) : null}
            </View>

            <View style={[styles.modalActions, { borderTopColor: borderSoft }]}>
              <TouchableOpacity
                style={[styles.modalBtnGhost, { borderColor: borderSoft, backgroundColor: background }]}
                onPress={cerrarModal}
                disabled={enviando}
                activeOpacity={0.85}
              >
                <ThemedText style={[styles.modalBtnGhostText, { color: textColor }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalBtnPrimary,
                  { backgroundColor: primaryColor, opacity: enviando ? 0.75 : 1 },
                ]}
                onPress={confirmarAprobar}
                disabled={enviando}
                activeOpacity={0.85}
              >
                {enviando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark" size={16} color="#fff" />
                    <ThemedText style={styles.modalBtnPrimaryText}>Crear y asignar exámenes</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal — rechazar */}
      <Modal
        visible={modo === 'rechazar' && !!seleccion}
        transparent
        animationType="fade"
        onRequestClose={cerrarModal}
      >
        <View style={[styles.modalOverlay, { backgroundColor: overlayColor }]}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: cardBg, borderColor: borderSoft },
              shadow('md'),
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalIcon, { backgroundColor: '#fee2e2' }]}>
                <Ionicons name="close-circle-outline" size={20} color="#dc2626" />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Rechazar solicitud
                </ThemedText>
                <ThemedText style={[styles.modalSub, { color: mutedText }]}>
                  Se notificará al cliente. Incluye un motivo breve.
                </ThemedText>
              </View>
              <TouchableOpacity onPress={cerrarModal} disabled={enviando} hitSlop={10}>
                <Ionicons name="close" size={22} color={mutedText as string} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <ThemedText style={[styles.fieldLabel, { color: textColor }]}>
                Motivo{' '}
                <ThemedText style={[styles.fieldOptional, { color: mutedText }]}>
                  (opcional pero recomendado)
                </ThemedText>
              </ThemedText>
              <View
                style={[styles.textareaWrap, { backgroundColor: inputBg, borderColor: borderSoft }]}
              >
                <TextInput
                  value={motivo}
                  onChangeText={setMotivo}
                  placeholder="Ej: el nombre es demasiado genérico, usar 'ADMINISTRATIVO MINERO' ya existente…"
                  placeholderTextColor={mutedText as string}
                  style={[styles.textarea, { color: textColor as string }]}
                  editable={!enviando}
                  multiline
                  maxLength={800}
                />
              </View>
              {errorAccion ? (
                <View style={styles.formError}>
                  <Ionicons name="alert-circle-outline" size={16} color="#dc2626" />
                  <ThemedText style={styles.formErrorText}>{errorAccion}</ThemedText>
                </View>
              ) : null}
            </View>

            <View style={[styles.modalActions, { borderTopColor: borderSoft }]}>
              <TouchableOpacity
                style={[styles.modalBtnGhost, { borderColor: borderSoft, backgroundColor: background }]}
                onPress={cerrarModal}
                disabled={enviando}
                activeOpacity={0.85}
              >
                <ThemedText style={[styles.modalBtnGhostText, { color: textColor }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnDanger, { opacity: enviando ? 0.75 : 1 }]}
                onPress={confirmarRechazar}
                disabled={enviando}
                activeOpacity={0.85}
              >
                {enviando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="close" size={16} color="#fff" />
                    <ThemedText style={styles.modalBtnPrimaryText}>Rechazar</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  filtersRow: { gap: 8, paddingBottom: 4 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: { fontSize: 12, fontWeight: '700' },
  filterBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
    minWidth: 20,
    alignItems: 'center',
  },
  filterBadgeText: { fontSize: 10, fontWeight: '800' },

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
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },

  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  statTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  statIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { fontSize: 18, fontWeight: '800' },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 2,
  },

  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  errorText: { color: '#991b1b', fontSize: 13, flex: 1 },
  retryBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  retryBtnText: { color: '#fff', fontWeight: '800', fontSize: 12 },

  loader: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  loaderText: { fontSize: 13 },

  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 26,
    alignItems: 'center',
    gap: 8,
  },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptySub: { fontSize: 13, lineHeight: 18, textAlign: 'center' },

  list: { gap: 12 },
  card: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    gap: 10,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  cardMeta: { fontSize: 11, marginTop: 2 },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    flexShrink: 0,
  },
  pillText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },

  metaRows: { gap: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 12, flex: 1 },

  notasBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    marginTop: 4,
  },
  notasLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  notasText: { fontSize: 13, lineHeight: 18 },
  notasVacio: { fontSize: 12, fontStyle: 'italic' },

  motivoBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    marginTop: 4,
  },
  motivoLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#991b1b',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  motivoText: { fontSize: 12, color: '#991b1b', marginTop: 3, lineHeight: 16 },

  linkPerfil: {
    marginTop: 4,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  linkPerfilText: { fontSize: 12, fontWeight: '700' },

  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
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
  btnRejectText: { fontSize: 13, fontWeight: '700', color: '#dc2626' },
  btnApprove: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 11,
    borderRadius: 10,
  },
  btnApproveText: { fontSize: 13, fontWeight: '800', color: '#fff' },

  /* Modal */
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 18,
  },
  modalIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  modalSub: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  modalBody: { paddingHorizontal: 18, paddingBottom: 18 },
  fieldLabel: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  fieldOptional: { fontSize: 11, fontWeight: '600', textTransform: 'none' },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  chip: {
    minWidth: '47%',
    flexGrow: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 2,
  },
  chipCode: { fontSize: 13, fontWeight: '800' },
  chipSub: { fontSize: 10, lineHeight: 13 },
  visRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  visCard: {
    flex: 1,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    gap: 6,
    alignItems: 'flex-start',
  },
  visCardTitle: { fontSize: 14, fontWeight: '800' },
  visCardSub: { fontSize: 11, lineHeight: 15 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 10 : 8,
    marginTop: 6,
  },
  input: { flex: 1, fontSize: 14 },
  textareaWrap: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 6,
  },
  textarea: {
    fontSize: 13,
    lineHeight: 18,
    minHeight: 90,
    textAlignVertical: 'top',
  },
  formHint: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    borderRadius: 10,
    padding: 8,
  },
  formHintText: { fontSize: 12, flex: 1, lineHeight: 16 },
  formError: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
  },
  formErrorText: { color: '#991b1b', fontSize: 12, flex: 1 },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderTopWidth: 1,
  },
  modalBtnGhost: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  modalBtnGhostText: { fontSize: 14, fontWeight: '700' },
  modalBtnPrimary: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
  },
  modalBtnPrimaryText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  modalBtnDanger: {
    flex: 1.3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#dc2626',
  },
});
