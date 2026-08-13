/**
 * Pantalla del cliente para:
 *  - Ver los perfiles PRIVADOS que la empresa ya tiene disponibles.
 *  - Solicitar la creación de un nuevo perfil al vendedor (nombre + notas).
 *  - Ver solicitudes pendientes y el estado de perfiles privados aprobados.
 *
 * No hay chat técnico: el cliente solo indica QUÉ quiere, no CÓMO configurarlo.
 * El vendedor se encarga después de escoger los exámenes al aprobar.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
  Platform,
  Modal,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ActionFeedbackBanner, type FeedbackTipo } from '@/components/ui/ActionFeedbackBanner';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import {
  useSolicitudesPerfilEmo,
  type SolicitudPerfilEmoMia,
  type PerfilPrivadoEmpresa,
  type EstadoSolicitudPerfilEmo,
} from '@/hooks/useSolicitudesPerfilEmo';

const MAX_WIDTH = 900;

function shadow(level: 'sm' | 'md' = 'sm') {
  if (Platform.OS === 'ios') {
    return level === 'md'
      ? { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.09, shadowRadius: 14 }
      : { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8 };
  }
  if (Platform.OS === 'android') {
    return { elevation: level === 'md' ? 4 : 2 };
  }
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

function normalizar(s: string) {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

type EstadoStyle = { label: string; color: string; bg: string; icon: keyof typeof Ionicons.glyphMap };
function estiloEstado(estado: EstadoSolicitudPerfilEmo): EstadoStyle {
  if (estado === 'PENDIENTE')
    return { label: 'Pendiente', color: '#b45309', bg: '#fef3c7', icon: 'time-outline' };
  if (estado === 'APROBADA')
    return { label: 'Aprobada', color: '#166534', bg: '#dcfce7', icon: 'checkmark-circle' };
  if (estado === 'RECHAZADA')
    return { label: 'No aprobada', color: '#991b1b', bg: '#fee2e2', icon: 'close-circle-outline' };
  return { label: 'Cancelada', color: '#475569', bg: '#e2e8f0', icon: 'ban-outline' };
}

export default function MisPerfilesEmpresaScreen() {
  const router = useRouter();

  const primaryColor = useThemeColor({}, 'primary');
  const cardBg = useThemeColor({}, 'cardBackground');
  const background = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const inputBg = useThemeColor({ light: '#ffffff', dark: '#0f1820' }, 'cardBackground');
  const overlayColor = 'rgba(15, 23, 42, 0.55)';

  const {
    crearSolicitud,
    listarMias,
    listarPerfilesPrivadosMiEmpresa,
    cancelar,
  } = useSolicitudesPerfilEmo();

  const [cargando, setCargando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [perfiles, setPerfiles] = useState<PerfilPrivadoEmpresa[]>([]);
  const [solicitudes, setSolicitudes] = useState<SolicitudPerfilEmoMia[]>([]);
  const [erroresCarga, setErroresCarga] = useState<string | null>(null);

  const [modalAbierto, setModalAbierto] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [notasNuevo, setNotasNuevo] = useState('');
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [cancelandoId, setCancelandoId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ tipo: FeedbackTipo; mensaje: string } | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setErroresCarga(null);
    try {
      const [pf, sols] = await Promise.all([
        listarPerfilesPrivadosMiEmpresa(),
        listarMias(),
      ]);
      setPerfiles(pf);
      setSolicitudes(sols);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo cargar la información';
      setErroresCarga(msg);
    } finally {
      setCargando(false);
    }
  }, [listarPerfilesPrivadosMiEmpresa, listarMias]);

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

  const nombresExistentesNormalizados = useMemo(() => {
    const set = new Set<string>();
    perfiles.forEach((p) => set.add(normalizar(p.nombre)));
    solicitudes
      .filter((s) => s.estado === 'PENDIENTE')
      .forEach((s) => set.add(normalizar(s.nombre_propuesto)));
    return set;
  }, [perfiles, solicitudes]);

  const abrirModal = useCallback(() => {
    setNombreNuevo('');
    setNotasNuevo('');
    setErrorFormulario(null);
    setModalAbierto(true);
  }, []);

  const cerrarModal = useCallback(() => {
    if (enviando) return;
    setModalAbierto(false);
  }, [enviando]);

  const enviarSolicitud = useCallback(async () => {
    setErrorFormulario(null);
    const nombre = nombreNuevo.trim();
    if (!nombre) {
      setErrorFormulario('Escribe el nombre que quieres para el perfil.');
      return;
    }
    if (nombre.length < 3) {
      setErrorFormulario('El nombre debe tener al menos 3 caracteres.');
      return;
    }
    if (nombre.length > 120) {
      setErrorFormulario('El nombre es demasiado largo (máx 120).');
      return;
    }
    if (nombresExistentesNormalizados.has(normalizar(nombre))) {
      setErrorFormulario(
        'Ya existe un perfil o una solicitud pendiente con ese nombre. Elige otro.'
      );
      return;
    }
    setEnviando(true);
    setFeedback(null);
    try {
      const sol = await crearSolicitud(nombre, notasNuevo.trim() || null);
      setSolicitudes((prev) => [sol, ...prev]);
      setModalAbierto(false);
      setNombreNuevo('');
      setNotasNuevo('');
      setFeedback({
        tipo: 'success',
        mensaje: `Solicitud de «${nombre}» enviada. Tu vendedor la revisará pronto.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo enviar la solicitud';
      setErrorFormulario(msg);
    } finally {
      setEnviando(false);
    }
  }, [nombreNuevo, notasNuevo, nombresExistentesNormalizados, crearSolicitud]);

  const confirmarCancelar = useCallback(
    (sol: SolicitudPerfilEmoMia) => {
      Alert.alert(
        'Cancelar solicitud',
        `¿Cancelar la solicitud del perfil "${sol.nombre_propuesto}"?`,
        [
          { text: 'No', style: 'cancel' },
          {
            text: 'Sí, cancelar',
            style: 'destructive',
            onPress: async () => {
              setCancelandoId(sol.id);
              try {
                await cancelar(sol.id);
                setSolicitudes((prev) =>
                  prev.map((s) =>
                    s.id === sol.id ? { ...s, estado: 'CANCELADA' as const } : s
                  )
                );
              } catch (err) {
                Alert.alert(
                  'Error',
                  err instanceof Error ? err.message : 'No se pudo cancelar'
                );
              } finally {
                setCancelandoId(null);
              }
            },
          },
        ]
      );
    },
    [cancelar]
  );

  const solicitudesPendientes = solicitudes.filter((s) => s.estado === 'PENDIENTE');

  const solicitudAprobadaPorPerfilId = useMemo(() => {
    const map = new Map<number, SolicitudPerfilEmoMia>();
    solicitudes
      .filter((s) => s.estado === 'APROBADA' && s.perfil_creado_id != null)
      .forEach((s) => map.set(s.perfil_creado_id!, s));
    return map;
  }, [solicitudes]);

  const stats = useMemo(() => {
    const listos = perfiles.filter((p) => p.total_examenes > 0).length;
    const enConfig = perfiles.filter((p) => p.total_examenes === 0).length;
    return { listos, enConfig, solicitudesActivas: solicitudesPendientes.length };
  }, [perfiles, solicitudesPendientes]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 6000);
    return () => clearTimeout(t);
  }, [feedback]);

  return (
    <TuSaludScreenShell
      title="Perfiles de mi empresa"
      onBack={() => router.back()}
      maxContentWidth={MAX_WIDTH}
      headerSubtitle="Consulta tus perfiles privados y solicita perfiles nuevos al vendedor."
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
      {feedback ? (
        <ActionFeedbackBanner
          tipo={feedback.tipo}
          mensaje={feedback.mensaje}
          onCerrar={() => setFeedback(null)}
        />
      ) : null}

      {/* Hero + CTA */}
      <View
        style={[
          styles.heroCard,
          { backgroundColor: cardBg, borderColor: `${primaryColor}28` },
          shadow('md'),
        ]}
      >
        <View style={[styles.heroAccent, { backgroundColor: primaryColor }]} />
        <View style={styles.heroInner}>
          <View style={styles.heroTop}>
            <View style={[styles.heroIcon, { backgroundColor: `${primaryColor}16` }]}>
              <Ionicons name="briefcase-outline" size={24} color={primaryColor} />
            </View>
            <View style={styles.heroBody}>
              <ThemedText style={[styles.heroEyebrow, { color: primaryColor }]}>
                PERFILES EMO
              </ThemedText>
              <ThemedText style={[styles.heroTitle, { color: textColor }]}>
                ¿Necesitas un perfil a la medida?
              </ThemedText>
              <ThemedText style={[styles.heroSub, { color: mutedText }]}>
                Solicita un nombre y notas. Tu vendedor define tipo, visibilidad y exámenes.
              </ThemedText>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.heroBtn, { backgroundColor: primaryColor }]}
            onPress={abrirModal}
            activeOpacity={0.85}
          >
            <Ionicons name="add-circle-outline" size={20} color="#fff" />
            <ThemedText style={styles.heroBtnText}>Solicitar nuevo perfil</ThemedText>
          </TouchableOpacity>
        </View>
      </View>

      {!cargando && !erroresCarga ? (
        <View style={styles.statsRow}>
          <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: cardBg }]}>
            <View style={[styles.statIcon, { backgroundColor: `${primaryColor}16` }]}>
              <Ionicons name="checkmark-circle-outline" size={18} color={primaryColor} />
            </View>
            <ThemedText style={[styles.statValue, { color: primaryColor }]}>{stats.listos}</ThemedText>
            <ThemedText style={[styles.statLabel, { color: mutedText }]}>Listos</ThemedText>
          </View>
          <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: cardBg }]}>
            <View style={[styles.statIcon, { backgroundColor: '#fef3c7' }]}>
              <Ionicons name="time-outline" size={18} color="#b45309" />
            </View>
            <ThemedText style={[styles.statValue, { color: '#b45309' }]}>{stats.enConfig}</ThemedText>
            <ThemedText style={[styles.statLabel, { color: mutedText }]}>En configuración</ThemedText>
          </View>
          <View style={[styles.statTile, { borderColor: borderSoft, backgroundColor: cardBg }]}>
            <View style={[styles.statIcon, { backgroundColor: '#dbeafe' }]}>
              <Ionicons name="paper-plane-outline" size={18} color="#2563eb" />
            </View>
            <ThemedText style={[styles.statValue, { color: '#2563eb' }]}>
              {stats.solicitudesActivas}
            </ThemedText>
            <ThemedText style={[styles.statLabel, { color: mutedText }]}>Solicitudes</ThemedText>
          </View>
        </View>
      ) : null}

      {erroresCarga ? (
        <View
          style={[
            styles.errorCard,
            { borderColor: '#fecaca', backgroundColor: '#fef2f2' },
          ]}
        >
          <Ionicons name="alert-circle-outline" size={20} color="#dc2626" />
          <ThemedText style={styles.errorText}>{erroresCarga}</ThemedText>
        </View>
      ) : null}

      {cargando && !refreshing ? (
        <View style={styles.loader}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={[styles.loaderText, { color: mutedText }]}>Cargando…</ThemedText>
        </View>
      ) : (
        <>
          {/* Solicitudes pendientes */}
          {solicitudesPendientes.length > 0 ? (
            <View
              style={[
                styles.sectionPanel,
                { backgroundColor: cardBg, borderColor: borderSoft },
                shadow('sm'),
              ]}
            >
              <View style={styles.sectionHeader}>
                <View style={[styles.sectionIcon, { backgroundColor: '#fef3c7' }]}>
                  <Ionicons name="time-outline" size={16} color="#b45309" />
                </View>
                <ThemedText style={[styles.sectionTitle, { color: textColor }]}>
                  Solicitudes pendientes
                </ThemedText>
                <View style={[styles.sectionBadge, { backgroundColor: `${primaryColor}14` }]}>
                  <ThemedText style={[styles.sectionBadgeText, { color: primaryColor }]}>
                    {solicitudesPendientes.length}
                  </ThemedText>
                </View>
              </View>
              <View style={styles.list}>
                {solicitudesPendientes.map((sol) => (
                  <SolicitudRow
                    key={sol.id}
                    sol={sol}
                    cardBg={background}
                    borderSoft={borderSoft}
                    textColor={textColor}
                    mutedText={mutedText}
                    onCancelar={() => confirmarCancelar(sol)}
                    cancelando={cancelandoId === sol.id}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {/* Perfiles privados */}
          <View
            style={[
              styles.sectionPanel,
              { backgroundColor: cardBg, borderColor: borderSoft },
              shadow('sm'),
            ]}
          >
            <View style={styles.sectionHeader}>
              <View style={[styles.sectionIcon, { backgroundColor: `${primaryColor}14` }]}>
                <Ionicons name="briefcase-outline" size={16} color={primaryColor} />
              </View>
              <ThemedText style={[styles.sectionTitle, { color: textColor }]}>
                Perfiles privados
              </ThemedText>
              <View style={[styles.sectionBadge, { backgroundColor: `${primaryColor}14` }]}>
                <ThemedText style={[styles.sectionBadgeText, { color: primaryColor }]}>
                  {perfiles.length}
                </ThemedText>
              </View>
            </View>
            {perfiles.length === 0 ? (
              <View
                style={[
                  styles.emptyCard,
                  { borderColor: borderSoft, backgroundColor: cardBg },
                ]}
              >
                <View style={[styles.emptyIcon, { backgroundColor: `${primaryColor}12` }]}>
                  <Ionicons name="briefcase-outline" size={26} color={primaryColor} />
                </View>
                <ThemedText style={[styles.emptyTitle, { color: textColor }]}>
                  Aún no tienes perfiles privados
                </ThemedText>
                <ThemedText style={[styles.emptySub, { color: mutedText }]}>
                  Cuando el vendedor apruebe tu solicitud y asigne los exámenes, el perfil
                  aparecerá aquí listo para usar en pedidos.
                </ThemedText>
              </View>
            ) : (
              <View style={styles.list}>
                {perfiles.map((p) => {
                  const listo = p.total_examenes > 0;
                  const solAprobada = solicitudAprobadaPorPerfilId.get(p.id);
                  const aprobadoSinExamenes = !listo && !!solAprobada;
                  const accent = listo ? primaryColor : aprobadoSinExamenes ? '#166534' : '#b45309';
                  const fechaAprobacion = solAprobada?.resuelta_at ?? solAprobada?.created_at;
                  return (
                  <View key={p.id} style={styles.perfilCard}>
                  <View
                    style={[
                      styles.perfilRow,
                      {
                        backgroundColor: background,
                        borderColor: borderSoft,
                        borderLeftColor: accent,
                      },
                    ]}
                  >
                    <View style={[styles.perfilIcon, { backgroundColor: `${accent}14` }]}>
                      <Ionicons
                        name={listo ? 'briefcase' : aprobadoSinExamenes ? 'checkmark-circle' : 'hourglass-outline'}
                        size={18}
                        color={accent}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText
                        style={[styles.perfilNombre, { color: textColor }]}
                        numberOfLines={2}
                      >
                        {p.nombre}
                      </ThemedText>
                      <ThemedText style={[styles.perfilSub, { color: mutedText }]}>
                        {listo
                          ? `${p.total_examenes} examen${p.total_examenes === 1 ? '' : 'es'} · listo para pedidos`
                          : aprobadoSinExamenes && fechaAprobacion
                            ? `Aprobado el ${formatearFecha(fechaAprobacion)}`
                            : 'Tu vendedor debe asignar los exámenes'}
                      </ThemedText>
                    </View>
                    <View
                      style={[
                        styles.pill,
                        {
                          backgroundColor: listo
                            ? `${primaryColor}14`
                            : aprobadoSinExamenes
                              ? '#dcfce7'
                              : '#fef3c714',
                        },
                      ]}
                    >
                      <Ionicons
                        name={listo ? 'lock-closed' : aprobadoSinExamenes ? 'checkmark' : 'time-outline'}
                        size={11}
                        color={listo ? primaryColor : aprobadoSinExamenes ? '#166534' : '#b45309'}
                      />
                      <ThemedText
                        style={[
                          styles.pillText,
                          {
                            color: listo
                              ? primaryColor
                              : aprobadoSinExamenes
                                ? '#166534'
                                : '#b45309',
                          },
                        ]}
                      >
                        {listo ? 'Listo' : aprobadoSinExamenes ? 'Aprobado' : 'Pendiente'}
                      </ThemedText>
                    </View>
                  </View>
                  {solAprobada?.notas ? (
                    <NotasDesplegable
                      notas={solAprobada.notas}
                      borderSoft={borderSoft}
                      textColor={textColor}
                      mutedText={mutedText}
                      tint={accent}
                    />
                  ) : null}
                  </View>
                  );
                })}
              </View>
            )}
          </View>
        </>
      )}

      {/* Modal — solicitar perfil */}
      <Modal
        visible={modalAbierto}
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
                <Ionicons name="briefcase-outline" size={20} color={primaryColor} />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Solicitar nuevo perfil
                </ThemedText>
                <ThemedText style={[styles.modalSub, { color: mutedText }]}>
                  El vendedor recibirá tu solicitud y se encargará de configurar los exámenes.
                </ThemedText>
              </View>
              <TouchableOpacity onPress={cerrarModal} disabled={enviando} hitSlop={10}>
                <Ionicons name="close" size={22} color={mutedText as string} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <ThemedText style={[styles.fieldLabel, { color: textColor }]}>
                Nombre del perfil
              </ThemedText>
              <View
                style={[
                  styles.inputWrap,
                  { backgroundColor: inputBg, borderColor: borderSoft },
                ]}
              >
                <Ionicons name="pricetag-outline" size={16} color={mutedText as string} />
                <TextInput
                  value={nombreNuevo}
                  onChangeText={setNombreNuevo}
                  placeholder="Ej: ADMINISTRATIVO MINERO"
                  placeholderTextColor={mutedText as string}
                  style={[styles.input, { color: textColor as string }]}
                  editable={!enviando}
                  autoFocus
                  maxLength={120}
                />
              </View>

              <ThemedText style={[styles.fieldLabel, { color: textColor, marginTop: 14 }]}>
                Notas para el vendedor{' '}
                <ThemedText style={[styles.fieldOptional, { color: mutedText }]}>
                  (opcional)
                </ThemedText>
              </ThemedText>
              <View
                style={[
                  styles.textareaWrap,
                  { backgroundColor: inputBg, borderColor: borderSoft },
                ]}
              >
                <TextInput
                  value={notasNuevo}
                  onChangeText={setNotasNuevo}
                  placeholder="Ej: perfil para trabajadores en altura, incluir audiometría y espirometría…"
                  placeholderTextColor={mutedText as string}
                  style={[styles.textarea, { color: textColor as string }]}
                  editable={!enviando}
                  multiline
                  numberOfLines={4}
                  maxLength={1500}
                />
              </View>

              {errorFormulario ? (
                <View style={styles.formError}>
                  <Ionicons name="alert-circle-outline" size={16} color="#dc2626" />
                  <ThemedText style={styles.formErrorText}>{errorFormulario}</ThemedText>
                </View>
              ) : null}

              <View
                style={[styles.formHint, { backgroundColor: `${primaryColor}10` }]}
              >
                <Ionicons name="information-circle-outline" size={16} color={primaryColor} />
                <ThemedText style={[styles.formHintText, { color: primaryColor }]}>
                  El nombre debe ser único. No verás mensajes ni chat: solo tu solicitud.
                </ThemedText>
              </View>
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
                style={[styles.modalBtnPrimary, { backgroundColor: primaryColor, opacity: enviando ? 0.75 : 1 }]}
                onPress={enviarSolicitud}
                disabled={enviando}
                activeOpacity={0.85}
              >
                {enviando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="paper-plane-outline" size={16} color="#fff" />
                    <ThemedText style={styles.modalBtnPrimaryText}>Enviar solicitud</ThemedText>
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

/* ------------------------------------------------------------------ */
/*  Sub-componente: notas colapsables                                  */
/* ------------------------------------------------------------------ */
type NotasDesplegableProps = {
  notas: string;
  label?: string;
  borderSoft: string;
  textColor: string;
  mutedText: string;
  tint?: string;
};

function NotasDesplegable({
  notas,
  label = 'Tus notas',
  borderSoft,
  textColor,
  mutedText,
  tint,
}: NotasDesplegableProps) {
  const [expandido, setExpandido] = useState(false);
  const tintColor = tint ?? (mutedText as string);

  return (
    <View style={styles.notasDesplegable}>
      <TouchableOpacity
        onPress={() => setExpandido((v) => !v)}
        activeOpacity={0.85}
        style={[
          styles.notasToggle,
          {
            borderColor: borderSoft,
            backgroundColor: tint ? `${tint}08` : `${mutedText}10`,
          },
        ]}
      >
        <Ionicons name="document-text-outline" size={14} color={tintColor} />
        <ThemedText style={[styles.notasToggleText, { color: textColor }]}>{label}</ThemedText>
        <Ionicons
          name={expandido ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={mutedText as string}
        />
      </TouchableOpacity>
      {expandido ? (
        <View style={[styles.notasBox, { borderColor: borderSoft }]}>
          <ThemedText style={[styles.solicitudNotas, { color: textColor }]}>{notas}</ThemedText>
        </View>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/*  Sub-componente: fila de solicitud                                  */
/* ------------------------------------------------------------------ */
type SolicitudRowProps = {
  sol: SolicitudPerfilEmoMia;
  cardBg: string;
  borderSoft: string;
  textColor: string;
  mutedText: string;
  onCancelar: (() => void) | null;
  cancelando: boolean;
};

function SolicitudRow({
  sol,
  cardBg,
  borderSoft,
  textColor,
  mutedText,
  onCancelar,
  cancelando,
}: SolicitudRowProps) {
  const s = estiloEstado(sol.estado);
  return (
    <View
      style={[
        styles.solicitudRow,
        { backgroundColor: cardBg, borderColor: borderSoft, borderLeftColor: s.color },
      ]}
    >
      <View style={styles.solicitudHeader}>
        <View style={[styles.solicitudIcon, { backgroundColor: s.bg }]}>
          <Ionicons name={s.icon} size={18} color={s.color} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ThemedText style={[styles.solicitudNombre, { color: textColor }]} numberOfLines={2}>
            {sol.nombre_propuesto}
          </ThemedText>
          <ThemedText style={[styles.solicitudFecha, { color: mutedText }]}>
            {formatearFecha(sol.created_at)}
          </ThemedText>
        </View>
        <View style={[styles.pill, { backgroundColor: s.bg }]}>
          <ThemedText style={[styles.pillText, { color: s.color }]}>{s.label}</ThemedText>
        </View>
      </View>
      {sol.notas ? (
        <NotasDesplegable
          notas={sol.notas}
          borderSoft={borderSoft}
          textColor={textColor}
          mutedText={mutedText}
          tint={s.color}
        />
      ) : null}
      {sol.estado === 'RECHAZADA' && sol.motivo_rechazo ? (
        <View style={styles.motivoBox}>
          <ThemedText style={styles.motivoLabel}>Motivo del rechazo</ThemedText>
          <ThemedText style={styles.motivoText}>{sol.motivo_rechazo}</ThemedText>
        </View>
      ) : null}
      {onCancelar ? (
        <TouchableOpacity
          style={styles.solicitudCancelBtn}
          onPress={onCancelar}
          disabled={cancelando}
          activeOpacity={0.85}
        >
          {cancelando ? (
            <ActivityIndicator size="small" color="#dc2626" />
          ) : (
            <>
              <Ionicons name="close-outline" size={14} color="#dc2626" />
              <ThemedText style={styles.solicitudCancelText}>Cancelar solicitud</ThemedText>
            </>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 14,
    overflow: 'hidden',
  },
  heroAccent: {
    height: 4,
    width: '100%',
  },
  heroInner: {
    padding: 18,
    gap: 16,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { flex: 1, minWidth: 0 },
  heroEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 4,
  },
  heroTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  heroSub: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  heroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  heroBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },

  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  statTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    textAlign: 'center',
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

  loader: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  loaderText: { fontSize: 13 },

  sectionPanel: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
    gap: 12,
  },
  section: { marginBottom: 18 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  sectionIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', letterSpacing: 0.2 },
  sectionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    minWidth: 22,
    alignItems: 'center',
  },
  sectionBadgeText: { fontSize: 11, fontWeight: '800' },

  list: { gap: 10 },

  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 8,
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
  emptySub: { fontSize: 13, lineHeight: 18, textAlign: 'center' },

  perfilCard: {
    gap: 8,
  },
  perfilRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  perfilIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilNombre: { fontSize: 14, fontWeight: '700' },
  perfilSub: { fontSize: 12, marginTop: 2 },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillText: { fontSize: 11, fontWeight: '800' },

  solicitudRow: {
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderLeftWidth: 4,
    gap: 10,
  },
  solicitudHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  solicitudIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  solicitudNombre: { fontSize: 15, fontWeight: '800' },
  solicitudFecha: { fontSize: 11, marginTop: 2 },
  notasDesplegable: {
    marginTop: 8,
    gap: 6,
  },
  notasToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  notasToggleText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  notasBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
  },
  solicitudNotas: { fontSize: 13, lineHeight: 18 },
  motivoBox: {
    marginTop: 6,
    padding: 8,
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  motivoLabel: { fontSize: 10, fontWeight: '800', color: '#991b1b', textTransform: 'uppercase' },
  motivoText: { fontSize: 12, color: '#991b1b', marginTop: 2, lineHeight: 16 },
  solicitudCancelBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  solicitudCancelText: { fontSize: 12, fontWeight: '700', color: '#dc2626' },

  /* Modal */
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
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
    minHeight: 80,
    textAlignVertical: 'top',
  },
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
  formHint: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    borderRadius: 10,
    padding: 8,
  },
  formHintText: { fontSize: 12, flex: 1, lineHeight: 16 },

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
});
