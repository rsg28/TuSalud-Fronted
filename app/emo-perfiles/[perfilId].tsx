import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ActionFeedbackBanner, type FeedbackTipo } from '@/components/ui/ActionFeedbackBanner';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useUser } from '@/contexts/UserContext';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useSedes } from '@/hooks/useSedes';
import { usePrecios } from '@/hooks/usePrecios';
import { useEmoPerfiles, type EmoTipo, type EmoPerfilExamen } from '@/hooks/useEmoPerfiles';
import { PerfilCondicionalesModal } from '@/components/cotizaciones/PerfilCondicionalesModal';
import {
  labelsCondiciones,
  normalizarCondicionesItem,
  type CondicionesItemPerfil,
} from '@/lib/condicionesPerfil';

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];
const MAX_RESULTADOS_BUSQUEDA = 5;

const TIPO_LABEL: Record<EmoTipo, string> = {
  PREOC: 'Pre-ocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Visita',
};

function parseEmoTipo(raw: unknown): EmoTipo {
  const t = String(raw ?? '').trim().toUpperCase();
  return (TIPOS_EMO.includes(t as EmoTipo) ? (t as EmoTipo) : 'PREOC') as EmoTipo;
}

function formatSoles(precio: unknown): string {
  const n = Number(precio);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function shadow(level: 'sm' | 'md'): ViewStyle {
  if (Platform.OS === 'web') {
    return {
      boxShadow:
        level === 'sm' ? '0 1px 4px rgba(15,23,42,0.06)' : '0 4px 16px rgba(15,23,42,0.08)',
    } as ViewStyle;
  }
  return {
    shadowColor: '#000',
    shadowOpacity: level === 'sm' ? 0.06 : 0.1,
    shadowRadius: level === 'sm' ? 6 : 12,
    shadowOffset: { width: 0, height: level === 'sm' ? 2 : 4 },
    elevation: level === 'sm' ? 2 : 4,
  };
}

type ExamenDraft = EmoPerfilExamen;

export default function EmoPerfilEditarScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBg = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const surfaceAlt = useThemeColor({ light: '#f8fafc', dark: '#0f172a' }, 'surfaceAlt');
  const isDesktop = useIsDesktop();
  const { isManager, isVendedor } = useUser();
  const puedeEmoPerfiles = isManager || isVendedor;

  const params = useLocalSearchParams<{
    perfilId?: string;
    tipo?: string;
    nombre?: string;
    origen?: string;
    flash?: string;
  }>();
  const perfilId = params.perfilId ? parseInt(String(params.perfilId), 10) : NaN;
  const tipoSeleccionado = parseEmoTipo(params.tipo);
  const desdeSolicitud = String(params.origen ?? '').trim().toLowerCase() === 'solicitud';

  const { listarSedes } = useSedes();
  const { buscarExamenes } = usePrecios();
  const { listarPerfiles, obtenerExamenesPorTipo, guardarExamenesPorTipoReal, eliminarPerfil, actualizarPerfil } =
    useEmoPerfiles();

  const [nombrePerfil, setNombrePerfil] = useState(String(params.nombre ?? '').trim());
  const [condicionesPerfil, setCondicionesPerfil] = useState<CondicionesItemPerfil | null>(null);
  const [condicionesModalOpen, setCondicionesModalOpen] = useState(false);
  const [guardandoCondiciones, setGuardandoCondiciones] = useState(false);

  const [sedeId, setSedeId] = useState<number | null>(null);
  const [sedes, setSedes] = useState<Array<{ id: number; nombre: string }>>([]);
  const [loadingSedes, setLoadingSedes] = useState(false);
  const [modalSedeOpen, setModalSedeOpen] = useState(false);

  const [loadingMapeo, setLoadingMapeo] = useState(false);
  const [examenesActuales, setExamenesActuales] = useState<ExamenDraft[]>([]);
  const [draftExamenes, setDraftExamenes] = useState<ExamenDraft[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: FeedbackTipo; mensaje: string } | null>(null);

  const [qInput, setQInput] = useState('');
  const [qActive, setQActive] = useState('');
  const [loadingBuscar, setLoadingBuscar] = useState(false);
  const [resultados, setResultados] = useState<
    Array<{ examen_id: number; nombre_examen: string; precio: number }>
  >([]);
  const [totalResultadosBusqueda, setTotalResultadosBusqueda] = useState(0);

  const sedeDeshabilitadaPorExamenes = draftExamenes.length > 0;

  const sedeLabel = useMemo(() => {
    if (!sedeId) return 'Selecciona sede';
    return sedes.find((s) => s.id === sedeId)?.nombre ?? `Sede ${sedeId}`;
  }, [sedeId, sedes]);

  const hasChanges = useMemo(() => {
    const a = [...examenesActuales].map((x) => x.examen_id).sort((x, y) => x - y);
    const b = [...draftExamenes].map((x) => x.examen_id).sort((x, y) => x - y);
    if (a.length !== b.length) return true;
    return a.some((id, i) => id !== b[i]);
  }, [examenesActuales, draftExamenes]);

  useEffect(() => {
    if (!puedeEmoPerfiles) return;
    (async () => {
      setLoadingSedes(true);
      try {
        const list = await listarSedes();
        setSedes(list.map((s) => ({ id: s.id, nombre: s.nombre })));
        if (list.length > 0) setSedeId(list[0].id);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'No se pudieron cargar sedes';
        Alert.alert('Error', msg);
      } finally {
        setLoadingSedes(false);
      }
    })();
  }, [puedeEmoPerfiles, listarSedes]);

  useEffect(() => {
    if (!puedeEmoPerfiles || !Number.isInteger(perfilId) || perfilId <= 0) return;
    (async () => {
      try {
        const perfiles = await listarPerfiles();
        const p = perfiles.find((x) => x.id === perfilId);
        if (p) {
          if (p.nombre && !nombrePerfil) setNombrePerfil(p.nombre);
          setCondicionesPerfil(
            p.condiciones ? normalizarCondicionesItem(p.condiciones) : null
          );
        }
      } catch {
        /* opcional */
      }
    })();
    // Se ejecuta una sola vez al montar; `nombrePerfil` cambiante no debe re-disparar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puedeEmoPerfiles, perfilId, listarPerfiles]);

  useEffect(() => {
    if (!puedeEmoPerfiles) return;
    if (!Number.isInteger(perfilId) || perfilId <= 0) return;

    (async () => {
      setLoadingMapeo(true);
      try {
        const ex = await obtenerExamenesPorTipo(perfilId, tipoSeleccionado);
        setExamenesActuales(ex);
        setDraftExamenes(ex);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'No se pudo cargar el mapeo del perfil.';
        Alert.alert('Error', msg);
      } finally {
        setLoadingMapeo(false);
      }
    })();
  }, [puedeEmoPerfiles, perfilId, tipoSeleccionado, obtenerExamenesPorTipo]);

  useEffect(() => {
    const flash = String(params.flash ?? '').trim().toLowerCase();
    if (flash === 'creado') {
      setFeedback({
        tipo: 'success',
        mensaje: 'Perfil creado exitosamente. Asigna los exámenes y guarda el mapeo.',
      });
    } else if (flash === 'aprobado') {
      setFeedback({
        tipo: 'success',
        mensaje: 'Solicitud aprobada. Asigna los exámenes y guarda para que el cliente pueda usarlo.',
      });
    }
  }, [params.flash]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 6000);
    return () => clearTimeout(t);
  }, [feedback]);

  const addExamenDraft = (ex: ExamenDraft) => {
    setDraftExamenes((prev) => {
      if (prev.some((p) => p.examen_id === ex.examen_id)) return prev;
      return [...prev, ex];
    });
  };

  const removeExamenDraft = (examen_id: number) => {
    setDraftExamenes((prev) => prev.filter((x) => x.examen_id !== examen_id));
  };

  const handleBuscarExamenes = async () => {
    const q = qInput.trim();
    if (q.length < 2) {
      Alert.alert('Búsqueda', 'Ingresa al menos 2 caracteres.');
      return;
    }
    if (!sedeId) {
      Alert.alert('Falta sede', 'Selecciona una sede para buscar exámenes.');
      return;
    }

    setLoadingBuscar(true);
    setQActive(q);
    try {
      const res = await buscarExamenes(sedeId, q);
      setTotalResultadosBusqueda(res.length);
      setResultados(res.slice(0, MAX_RESULTADOS_BUSQUEDA));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo buscar exámenes';
      Alert.alert('Error', msg);
    } finally {
      setLoadingBuscar(false);
    }
  };

  const handleGuardar = async () => {
    if (!Number.isInteger(perfilId) || perfilId <= 0) {
      Alert.alert('Perfil inválido');
      return;
    }
    setGuardando(true);
    setFeedback(null);
    try {
      await guardarExamenesPorTipoReal(
        perfilId,
        tipoSeleccionado,
        draftExamenes.map((x) => x.examen_id)
      );
      setExamenesActuales([...draftExamenes]);
      const flashEntrada = String(params.flash ?? '').trim().toLowerCase();
      const esFlujoCreacion =
        desdeSolicitud || flashEntrada === 'creado' || flashEntrada === 'aprobado';
      router.replace({
        pathname: '/(tabs)/perfil',
        params: { flash: esFlujoCreacion ? 'emo-perfil-creado' : 'emo-perfil-guardado' },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo guardar el mapeo.';
      setFeedback({ tipo: 'error', mensaje: msg });
      setGuardando(false);
    }
  };

  const handleEliminarPerfil = async () => {
    if (!Number.isInteger(perfilId) || perfilId <= 0) {
      Alert.alert('Perfil inválido');
      return;
    }
    Alert.alert(
      'Eliminar perfil',
      'Se eliminará el perfil EMO y sus exámenes asociados. ¿Deseas continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              await eliminarPerfil(perfilId);
              Alert.alert('Eliminado', 'Perfil eliminado correctamente.');
              router.replace('/emo-perfiles');
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : 'No se pudo eliminar el perfil.';
              Alert.alert('Error', msg);
            }
          },
        },
      ]
    );
  };

  const tipoBadge = (
    <View style={[styles.tipoBadge, { backgroundColor: `${primaryColor}12`, borderColor: `${primaryColor}35` }]}>
      <ThemedText style={[styles.tipoBadgeCode, { color: primaryColor }]}>{tipoSeleccionado}</ThemedText>
      <ThemedText style={[styles.tipoBadgeLabel, { color: mutedText }]}>
        {TIPO_LABEL[tipoSeleccionado]}
      </ThemedText>
    </View>
  );

  const deleteHeaderBtn = (
    <TouchableOpacity
      style={[styles.deleteBtn, { borderColor: '#fecaca', backgroundColor: '#fff5f5' }]}
      onPress={handleEliminarPerfil}
      activeOpacity={0.85}
      accessibilityLabel="Eliminar perfil"
    >
      <Ionicons name="trash-outline" size={18} color="#dc2626" />
    </TouchableOpacity>
  );

  const footer = (
    <View style={[styles.footer, { borderTopColor: borderSoft, backgroundColor: cardBg }, shadow('md')]}>
      {hasChanges ? (
        <View style={styles.footerHintRow}>
          <View style={[styles.unsavedDot, { backgroundColor: '#f59e0b' }]} />
          <ThemedText style={[styles.footerHint, { color: mutedText }]}>Cambios sin guardar</ThemedText>
        </View>
      ) : null}
      <View style={[styles.footerActions, isDesktop && styles.footerActionsDesktop]}>
        <TouchableOpacity
          style={[styles.footerBtnGhost, { borderColor: `${primaryColor}40` }]}
          onPress={() => setDraftExamenes([])}
          disabled={draftExamenes.length === 0 || guardando}
          activeOpacity={0.85}
        >
          <Ionicons name="trash-bin-outline" size={17} color={primaryColor} />
          <ThemedText style={[styles.footerBtnGhostText, { color: primaryColor }]}>Limpiar</ThemedText>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.footerBtnPrimary,
            { backgroundColor: primaryColor, opacity: guardando || loadingMapeo ? 0.65 : 1 },
          ]}
          onPress={handleGuardar}
          disabled={guardando || loadingMapeo}
          activeOpacity={0.85}
        >
          {guardando ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="save-outline" size={17} color="#fff" />
          )}
          <ThemedText style={styles.footerBtnPrimaryText}>Guardar cambios</ThemedText>
        </TouchableOpacity>
      </View>
    </View>
  );

  if (!puedeEmoPerfiles) {
    return (
      <TuSaludScreenShell title="Editar perfil EMO" onBack={() => router.back()} maxContentWidth={980}>
        <View style={[styles.restrictedCard, { borderColor: borderSoft, backgroundColor: cardBg }]}>
          <Ionicons name="lock-closed-outline" size={28} color={mutedText} />
          <ThemedText style={[styles.restrictedTitle, { color: textColor }]}>Acceso restringido</ThemedText>
          <ThemedText style={[styles.restrictedBody, { color: mutedText }]}>
            Solo personal interno (manager o vendedor) puede editar perfiles EMO.
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  return (
    <>
      <TuSaludScreenShell
        title="Editar perfil EMO"
        onBack={() => router.back()}
        maxContentWidth={980}
        headerSubtitle={tipoBadge}
        headerRight={deleteHeaderBtn}
        footer={footer}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {feedback ? (
          <ActionFeedbackBanner
            tipo={feedback.tipo}
            mensaje={feedback.mensaje}
            onCerrar={() => setFeedback(null)}
          />
        ) : null}

        {desdeSolicitud ? (
          <View
            style={[
              styles.solicitudBanner,
              { backgroundColor: `${primaryColor}12`, borderColor: `${primaryColor}30` },
            ]}
          >
            <Ionicons name="flask-outline" size={18} color={primaryColor} />
            <ThemedText style={[styles.solicitudBannerText, { color: textColor }]}>
              Asigna los exámenes del tipo {tipoSeleccionado} ({TIPO_LABEL[tipoSeleccionado]}).
              El cliente no puede hacerlo; hasta que guardes el mapeo, no podrá usarlo en pedidos.
            </ThemedText>
          </View>
        ) : null}

        {/* Resumen del perfil */}
        <View
          style={[
            styles.profileStrip,
            { backgroundColor: cardBg, borderColor: `${primaryColor}22` },
            shadow('sm'),
          ]}
        >
          <View style={[styles.profileIcon, { backgroundColor: `${primaryColor}14` }]}>
            <Ionicons name="briefcase-outline" size={22} color={primaryColor} />
          </View>
          <View style={styles.profileBody}>
            <ThemedText style={[styles.profileEyebrow, { color: mutedText }]}>Perfil EMO</ThemedText>
            <ThemedText style={[styles.profileName, { color: textColor }]} numberOfLines={2}>
              {nombrePerfil || `Perfil #${perfilId}`}
            </ThemedText>
          </View>
          <View style={[styles.countPill, { backgroundColor: `${primaryColor}10`, borderColor: `${primaryColor}25` }]}>
            <ThemedText style={[styles.countPillValue, { color: primaryColor }]}>
              {draftExamenes.length}
            </ThemedText>
            <ThemedText style={[styles.countPillLabel, { color: mutedText }]}>exámenes</ThemedText>
          </View>
        </View>

        {/* Condicionales del perfil (atributo del catálogo) */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderSoft }, shadow('sm')]}>
          <View style={styles.cardHeader}>
            <View style={[styles.cardIcon, { backgroundColor: `${primaryColor}12` }]}>
              <Ionicons name="funnel-outline" size={18} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[styles.cardTitle, { color: textColor }]}>Condicionales</ThemedText>
              <ThemedText style={[styles.cardHint, { color: mutedText }]}>
                A quién aplica este perfil (sexo, edad, condición clínica). Se copian al aplicarlo a un paciente.
              </ThemedText>
            </View>
            <TouchableOpacity
              onPress={() => setCondicionesModalOpen(true)}
              disabled={guardandoCondiciones}
              style={[
                styles.sedeChip,
                {
                  borderColor: `${primaryColor}35`,
                  backgroundColor: surfaceAlt,
                  opacity: guardandoCondiciones ? 0.6 : 1,
                },
              ]}
              activeOpacity={0.85}
            >
              <Ionicons name="create-outline" size={15} color={primaryColor} />
              <ThemedText style={[styles.sedeChipText, { color: primaryColor }]}>Editar</ThemedText>
            </TouchableOpacity>
          </View>

          <View style={styles.condicionesRow}>
            {condicionesPerfil && condicionesPerfil.codigos.length > 0 ? (
              <>
                {labelsCondiciones(condicionesPerfil.codigos).map((lb) => (
                  <View
                    key={lb}
                    style={[
                      styles.condicionTag,
                      { borderColor: `${primaryColor}35`, backgroundColor: `${primaryColor}12` },
                    ]}
                  >
                    <ThemedText style={[styles.condicionTagTxt, { color: primaryColor }]}>{lb}</ThemedText>
                  </View>
                ))}
                {condicionesPerfil.nota ? (
                  <View
                    style={[
                      styles.condicionTag,
                      { borderColor: borderSoft, backgroundColor: surfaceAlt },
                    ]}
                  >
                    <ThemedText style={[styles.condicionTagTxt, { color: mutedText }]} numberOfLines={2}>
                      {condicionesPerfil.nota}
                    </ThemedText>
                  </View>
                ) : null}
              </>
            ) : (
              <ThemedText style={[styles.condicionesEmpty, { color: mutedText }]}>
                Sin condicionales — este perfil aplica a cualquier trabajador.
              </ThemedText>
            )}
          </View>
        </View>

        {/* Buscar y agregar */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderSoft }, shadow('sm')]}>
          <View style={styles.cardHeader}>
            <View style={[styles.cardIcon, { backgroundColor: `${primaryColor}12` }]}>
              <Ionicons name="search-outline" size={18} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[styles.cardTitle, { color: textColor }]}>Agregar exámenes</ThemedText>
              <ThemedText style={[styles.cardHint, { color: mutedText }]}>
                Busca en el catálogo de la sede seleccionada
              </ThemedText>
            </View>
          </View>

          <TouchableOpacity
            style={[
              styles.sedeChip,
              { borderColor: `${primaryColor}35`, backgroundColor: surfaceAlt },
              sedeDeshabilitadaPorExamenes && { opacity: 0.55 },
            ]}
            onPress={() => setModalSedeOpen(true)}
            activeOpacity={0.85}
            disabled={loadingSedes || sedeDeshabilitadaPorExamenes}
          >
            <Ionicons name="location-outline" size={15} color={primaryColor} />
            <ThemedText style={[styles.sedeChipText, { color: textColor }]} numberOfLines={1}>
              {loadingSedes ? 'Cargando sedes…' : sedeLabel}
            </ThemedText>
            {!sedeDeshabilitadaPorExamenes ? (
              <Ionicons name="chevron-down" size={15} color={mutedText} />
            ) : (
              <Ionicons name="lock-closed-outline" size={14} color={mutedText} />
            )}
          </TouchableOpacity>
          {sedeDeshabilitadaPorExamenes ? (
            <ThemedText style={[styles.sedeLockHint, { color: '#b45309' }]}>
              La sede queda fijada mientras haya exámenes asignados.
            </ThemedText>
          ) : null}

          <View style={styles.searchRow}>
            <View style={[styles.searchInputWrap, { borderColor: borderSoft, backgroundColor: surfaceAlt }]}>
              <Ionicons name="flask-outline" size={16} color={mutedText} style={{ marginRight: 8 }} />
              <TextInput
                placeholder="Nombre del examen (mín. 2 caracteres)"
                value={qInput}
                onChangeText={setQInput}
                style={[styles.searchInput, { color: textColor }]}
                placeholderTextColor={mutedText}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={handleBuscarExamenes}
                returnKeyType="search"
              />
            </View>
            <TouchableOpacity
              style={[styles.searchBtn, { backgroundColor: primaryColor }]}
              onPress={handleBuscarExamenes}
              disabled={loadingBuscar}
              activeOpacity={0.85}
            >
              {loadingBuscar ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="search" size={18} color="#fff" />
              )}
            </TouchableOpacity>
          </View>

          {resultados.length > 0 ? (
            <View style={[styles.resultsBox, { borderColor: borderSoft, backgroundColor: surfaceAlt }]}>
              {resultados.map((r, idx) => {
                const already = draftExamenes.some((d) => d.examen_id === r.examen_id);
                return (
                  <View
                    key={r.examen_id}
                    style={[
                      styles.resultRow,
                      idx < resultados.length - 1 && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: borderSoft,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={[styles.resultName, { color: textColor }]} numberOfLines={2}>
                        {r.nombre_examen}
                      </ThemedText>
                      {Number(r.precio) > 0 ? (
                        <ThemedText style={[styles.resultMeta, { color: mutedText }]}>
                          S/ {formatSoles(r.precio)}
                        </ThemedText>
                      ) : null}
                    </View>
                    <TouchableOpacity
                      style={[
                        styles.addBtn,
                        {
                          backgroundColor: already ? surfaceAlt : primaryColor,
                          borderColor: already ? borderSoft : primaryColor,
                        },
                      ]}
                      onPress={() => {
                        if (already) return;
                        addExamenDraft({
                          examen_id: r.examen_id,
                          nombre_examen: r.nombre_examen,
                          precio: Number(r.precio) || 0,
                        });
                        setResultados([]);
                        setTotalResultadosBusqueda(0);
                        setQInput('');
                        setQActive('');
                      }}
                      disabled={already}
                      activeOpacity={0.85}
                    >
                      <Ionicons
                        name={already ? 'checkmark' : 'add'}
                        size={18}
                        color={already ? mutedText : '#fff'}
                      />
                    </TouchableOpacity>
                  </View>
                );
              })}
              {totalResultadosBusqueda > MAX_RESULTADOS_BUSQUEDA ? (
                <ThemedText style={[styles.resultadosMas, { color: mutedText }]}>
                  Mostrando {MAX_RESULTADOS_BUSQUEDA} de {totalResultadosBusqueda}. Refina la
                  búsqueda para ver otros.
                </ThemedText>
              ) : null}
            </View>
          ) : qActive ? (
            <ThemedText style={[styles.emptyHint, { color: mutedText }]}>
              Sin resultados para «{qActive}».
            </ThemedText>
          ) : null}
        </View>

        {/* Exámenes asignados */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderSoft }, shadow('sm')]}>
          <View style={styles.cardHeader}>
            <View style={[styles.cardIcon, { backgroundColor: '#0891b214' }]}>
              <Ionicons name="list-outline" size={18} color="#0891b2" />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[styles.cardTitle, { color: textColor }]}>Exámenes del mapeo</ThemedText>
              <ThemedText style={[styles.cardHint, { color: mutedText }]}>
                {TIPO_LABEL[tipoSeleccionado]} · {draftExamenes.length} asignado
                {draftExamenes.length === 1 ? '' : 's'}
              </ThemedText>
            </View>
            {loadingMapeo ? <ActivityIndicator color={primaryColor} /> : null}
          </View>

          {draftExamenes.length === 0 ? (
            <View style={[styles.emptyBox, { borderColor: borderSoft, backgroundColor: surfaceAlt }]}>
              <Ionicons name="document-outline" size={28} color={mutedText} />
              <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Sin exámenes</ThemedText>
              <ThemedText style={[styles.emptyHint, { color: mutedText, textAlign: 'center' }]}>
                Busca y agrega exámenes del catálogo para este tipo de EMO.
              </ThemedText>
            </View>
          ) : (
            <View style={styles.mappedList}>
              {draftExamenes.map((ex) => (
                <View
                  key={ex.examen_id}
                  style={[styles.mappedRow, { borderColor: borderSoft, backgroundColor: surfaceAlt }]}
                >
                  <View style={[styles.mappedDot, { backgroundColor: '#0891b2' }]} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={[styles.mappedName, { color: textColor }]} numberOfLines={2}>
                      {ex.nombre_examen}
                    </ThemedText>
                    {ex.precio != null && Number(ex.precio) > 0 ? (
                      <ThemedText style={[styles.resultMeta, { color: mutedText }]}>
                        S/ {formatSoles(ex.precio)}
                      </ThemedText>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    style={[styles.removeBtn, { borderColor: '#fecaca', backgroundColor: '#fff' }]}
                    onPress={() => removeExamenDraft(ex.examen_id)}
                    activeOpacity={0.85}
                    accessibilityLabel={`Quitar ${ex.nombre_examen}`}
                  >
                    <Ionicons name="close" size={16} color="#dc2626" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </View>
      </TuSaludScreenShell>

      {guardando ? (
        <View style={styles.loadingOverlay} pointerEvents="auto">
          <View
            style={[
              styles.loadingCard,
              { borderColor: `${primaryColor}25`, backgroundColor: cardBg },
            ]}
          >
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={[styles.loadingText, { color: textColor }]}>
              Guardando cambios…
            </ThemedText>
          </View>
        </View>
      ) : null}

      <Modal visible={modalSedeOpen} transparent animationType="fade" onRequestClose={() => setModalSedeOpen(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setModalSedeOpen(false)}>
          <Pressable
            style={[styles.modalCard, { borderColor: borderSoft, backgroundColor: cardBg }]}
            onPress={() => {}}
          >
            <ThemedText style={[styles.modalTitle, { color: textColor }]}>Selecciona sede</ThemedText>
            <ThemedText style={[styles.modalSub, { color: mutedText }]}>
              Los precios de búsqueda dependen de la sede.
            </ThemedText>
            <ScrollView style={{ marginTop: 12, maxHeight: 360 }}>
              {sedes.map((s) => {
                const selected = s.id === sedeId;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[
                      styles.modalItem,
                      { borderColor: selected ? primaryColor : borderSoft },
                      selected && { backgroundColor: `${primaryColor}0c` },
                    ]}
                    onPress={() => {
                      setSedeId(s.id);
                      setModalSedeOpen(false);
                      setResultados([]);
                      setQInput('');
                      setQActive('');
                    }}
                    activeOpacity={0.85}
                  >
                    <ThemedText
                      style={{ flex: 1, color: selected ? primaryColor : textColor, fontWeight: selected ? '700' : '500' }}
                      numberOfLines={1}
                    >
                      {s.nombre}
                    </ThemedText>
                    {selected ? <Ionicons name="checkmark-circle" size={18} color={primaryColor} /> : null}
                  </TouchableOpacity>
                );
              })}
              {sedes.length === 0 ? (
                <ThemedText style={{ color: mutedText, textAlign: 'center', padding: 16 }}>
                  No hay sedes disponibles.
                </ThemedText>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <PerfilCondicionalesModal
        visible={condicionesModalOpen}
        onClose={() => setCondicionesModalOpen(false)}
        perfilNombre={nombrePerfil || `Perfil #${perfilId}`}
        tipoEmo={null}
        value={condicionesPerfil}
        contexto="el catálogo"
        onSave={async (next) => {
          setGuardandoCondiciones(true);
          try {
            const normalizado = normalizarCondicionesItem(next);
            const payload = normalizado.codigos.length === 0 && !normalizado.nota ? null : normalizado;
            await actualizarPerfil(perfilId, { condiciones: payload });
            setCondicionesPerfil(payload);
            setCondicionesModalOpen(false);
            setFeedback({ tipo: 'success', mensaje: 'Condicionales del perfil actualizadas.' });
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'No se pudo guardar las condicionales.';
            Alert.alert('Error', msg);
          } finally {
            setGuardandoCondiciones(false);
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingBottom: 24 },

  solicitudBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  solicitudBannerText: { flex: 1, fontSize: 13, lineHeight: 18 },

  condicionesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  condicionTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: '100%',
  },
  condicionTagTxt: { fontSize: 11.5, fontWeight: '700' },
  condicionesEmpty: { fontSize: 12.5, fontStyle: 'italic' },

  restrictedCard: {
    alignItems: 'center',
    gap: 8,
    padding: 28,
    borderRadius: 16,
    borderWidth: 1,
  },
  restrictedTitle: { fontSize: 17, fontWeight: '700' },
  restrictedBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },

  tipoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  tipoBadgeCode: { fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
  tipoBadgeLabel: { fontSize: 11 },

  deleteBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },

  profileStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  profileIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBody: { flex: 1, minWidth: 0 },
  profileEyebrow: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  profileName: { fontSize: 17, fontWeight: '700', marginTop: 2, lineHeight: 22 },
  countPill: {
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 64,
  },
  countPillValue: { fontSize: 20, fontWeight: '800', lineHeight: 24 },
  countPillLabel: { fontSize: 10, fontWeight: '600' },

  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    gap: 12,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardHint: { fontSize: 12.5, marginTop: 2, lineHeight: 17 },

  sedeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    maxWidth: '100%',
  },
  sedeChipText: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  sedeLockHint: { fontSize: 11.5, lineHeight: 16 },

  searchRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
  },
  searchInput: { flex: 1, padding: 0, margin: 0, fontSize: 15, minHeight: 24 },
  searchBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  resultsBox: { borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  resultadosMas: {
    fontSize: 12,
    lineHeight: 17,
    paddingHorizontal: 12,
    paddingBottom: 10,
    paddingTop: 4,
    fontStyle: 'italic',
  },
  resultName: { fontSize: 14, fontWeight: '600', lineHeight: 19 },
  resultMeta: { fontSize: 12, marginTop: 2 },
  addBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  emptyBox: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptyHint: { fontSize: 13, lineHeight: 18 },

  mappedList: { gap: 8 },
  mappedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  mappedDot: { width: 6, height: 6, borderRadius: 3 },
  mappedName: { fontSize: 14, fontWeight: '600', lineHeight: 19 },
  removeBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  footerHintRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  unsavedDot: { width: 7, height: 7, borderRadius: 4 },
  footerHint: { fontSize: 12, fontWeight: '600' },
  footerActions: { flexDirection: 'column', gap: 10 },
  footerActionsDesktop: { flexDirection: 'row' },
  footerBtnGhost: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    minHeight: 48,
  },
  footerBtnGhostText: { fontSize: 15, fontWeight: '600' },
  footerBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    minHeight: 48,
  },
  footerBtnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 20 },
  modalCard: { borderRadius: 16, borderWidth: 1, padding: 18, maxWidth: 440, width: '100%', alignSelf: 'center' },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  modalSub: { fontSize: 13, marginTop: 4, lineHeight: 18 },
  modalItem: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },

  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  loadingCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
    marginHorizontal: 24,
    alignItems: 'center',
    gap: 14,
  },
  loadingText: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
