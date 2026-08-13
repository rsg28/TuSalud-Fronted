import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { EXAMENES_POR_ACTIVIDAD } from '@/constants/examenesPorActividad';
import { EMO_TIPOS, EMO_TIPO_LABELS, type EmoTipo } from '@/constants/sugerenciasPerfilesDummy';
import { maxContentWidthDesktop } from '@/constants/layout';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useEmoPerfiles, type EmoPerfilVisible } from '@/hooks/useEmoPerfiles';
import { useEmpresaUsuario } from '@/hooks/useEmpresaUsuario';
import { useUser } from '@/contexts/UserContext';

export default function SugerenciasExamenesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const isDesktop = useIsDesktop();

  const { user } = useUser();
  const { getEmpresaUsuario } = useEmpresaUsuario();
  const { listarVisiblesParaEmpresa } = useEmoPerfiles();

  const [emoTipoSeleccionado, setEmoTipoSeleccionado] = useState<EmoTipo>('PREOC');
  const [perfiles, setPerfiles] = useState<EmoPerfilVisible[]>([]);
  const [empresaNombre, setEmpresaNombre] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setErrorMsg(null);
    try {
      let empresaId = user?.empresa_id ?? null;
      if (!empresaId) {
        const emp = await getEmpresaUsuario().catch(() => null);
        empresaId = emp?.id ?? null;
        setEmpresaNombre(emp?.razon_social ?? null);
      }

      if (!empresaId) {
        setPerfiles([]);
        setErrorMsg('Vincula tu empresa en Perfil → Mi empresa para ver los perfiles disponibles.');
        return;
      }

      const list = await listarVisiblesParaEmpresa(empresaId, {
        tipo: emoTipoSeleccionado,
        includeExamenes: true,
        silent: true,
      });
      setPerfiles(list);
    } catch (e: unknown) {
      setPerfiles([]);
      setErrorMsg(e instanceof Error ? e.message : 'No se pudieron cargar los perfiles EMO');
    }
  }, [user?.empresa_id, getEmpresaUsuario, listarVisiblesParaEmpresa, emoTipoSeleccionado]);

  useEffect(() => {
    setLoading(true);
    cargar().finally(() => setLoading(false));
  }, [cargar]);

  const recargar = useCallback(async () => {
    setRefreshing(true);
    await cargar();
    setRefreshing(false);
  }, [cargar]);

  return (
    <TuSaludScreenShell
      title="Sugerencias de exámenes"
      headerSubtitle="Perfiles EMO de tu empresa y referencias por actividad laboral"
      onBack={() => router.back()}
      maxContentWidth={maxContentWidthDesktop}
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={recargar}
            colors={[primaryColor]}
            tintColor={primaryColor}
          />
        ),
      }}
    >
      <View style={[styles.hero, isDesktop && styles.heroDesktop]}>
        <ThemedText style={[styles.heroTitle, { color: accentColor }]}>
          Guía de exámenes sugeridos
        </ThemedText>
        <ThemedText style={[styles.heroSubtitle, { color: textMuted }]}>
          Consulta los perfiles EMO habilitados para tu empresa y orienta los exámenes de tu personal
          según el tipo de evaluación (preocupacional, anual, retiro o visita).
        </ThemedText>
      </View>

      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeader}>
          <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Perfiles EMO</ThemedText>
          <ThemedText style={[styles.sectionHint, { color: textMuted }]}>
            {empresaNombre
              ? `Catálogo visible para ${empresaNombre}. Los exámenes cambian según el tipo de EMO.`
              : 'Catálogo de perfiles disponibles para tu empresa según el tipo de EMO seleccionado.'}
          </ThemedText>
        </View>

        <View style={[styles.emoMenuRow, isDesktop && styles.emoMenuRowDesktop]} accessibilityRole="tablist">
          {EMO_TIPOS.map((tipo) => {
            const selected = emoTipoSeleccionado === tipo;
            return (
              <TouchableOpacity
                key={tipo}
                style={[
                  styles.emoChip,
                  isDesktop && styles.emoChipDesktop,
                  { borderColor: primaryColor + (selected ? 'FF' : '55') },
                  selected && { backgroundColor: primaryColor },
                ]}
                onPress={() => setEmoTipoSeleccionado(tipo)}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
              >
                <ThemedText
                  style={[styles.emoChipLabel, { color: selected ? '#fff' : textColor }]}
                  numberOfLines={1}
                >
                  {EMO_TIPO_LABELS[tipo]}
                </ThemedText>
                <ThemedText
                  style={[
                    styles.emoChipCode,
                    { color: selected ? 'rgba(255,255,255,0.9)' : textMuted },
                  ]}
                >
                  {tipo}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>

        {errorMsg ? (
          <View style={[styles.infoBox, { borderColor: '#fcd34d', backgroundColor: '#fffbeb' }]}>
            <Ionicons name="information-circle-outline" size={18} color="#d97706" />
            <ThemedText style={[styles.infoBoxText, { color: textMuted }]}>{errorMsg}</ThemedText>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingBlock}>
            <ActivityIndicator size="small" color={primaryColor} />
            <ThemedText style={[styles.loadingText, { color: textMuted }]}>Cargando perfiles…</ThemedText>
          </View>
        ) : perfiles.length === 0 && !errorMsg ? (
          <View style={[styles.emptyCard, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
            <Ionicons name="file-tray-outline" size={28} color={textMuted as string} />
            <ThemedText style={[styles.emptyTitle, { color: textColor }]}>
              Sin perfiles para {EMO_TIPO_LABELS[emoTipoSeleccionado]}
            </ThemedText>
            <ThemedText style={[styles.emptySubtitle, { color: textMuted }]}>
              Prueba otro tipo de EMO o consulta con tu ejecutivo de ventas.
            </ThemedText>
          </View>
        ) : (
          <View style={[styles.cardsWrap, isDesktop && styles.cardsWrapDesktop]}>
            {perfiles.map((perfil) => {
              const examenes = perfil.examenes_por_tipo?.[emoTipoSeleccionado] ?? [];
              return (
                <View
                  key={perfil.id}
                  style={[
                    styles.card,
                    { borderColor: primaryColor + '25', backgroundColor: cardBackground },
                    isDesktop && styles.cardDesktop,
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <View style={[styles.cardIcon, { backgroundColor: primaryColor + '18' }]}>
                      <Ionicons name="briefcase-outline" size={24} color={primaryColor} />
                    </View>
                    <View style={styles.cardTitleWrap}>
                      <ThemedText style={[styles.cardTitle, { color: primaryColor }]}>
                        {perfil.nombre}
                      </ThemedText>
                      <ThemedText style={[styles.cardDesc, { color: textMuted }]}>
                        {examenes.length}{' '}
                        {examenes.length === 1 ? 'examen sugerido' : 'exámenes sugeridos'} ·{' '}
                        {EMO_TIPO_LABELS[emoTipoSeleccionado]}
                      </ThemedText>
                    </View>
                  </View>
                  {examenes.length > 0 ? (
                    <View style={[styles.examenesList, isDesktop && styles.examenesListDesktop]}>
                      {examenes.map((ex) => (
                        <View key={ex.examen_id} style={styles.examenItem}>
                          <View style={[styles.examenBullet, { backgroundColor: primaryColor }]} />
                          <ThemedText style={[styles.examenNombre, { color: textColor }]}>
                            {ex.nombre_examen}
                          </ThemedText>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <ThemedText style={[styles.cardDesc, { color: textMuted }]}>
                      Este perfil no tiene exámenes configurados para este tipo de EMO.
                    </ThemedText>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </View>

      <View style={[styles.sectionDivider, { backgroundColor: primaryColor + '22' }]} />

      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeader}>
          <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>
            Por actividad laboral
          </ThemedText>
          <ThemedText style={[styles.sectionHint, { color: textMuted }]}>
            Referencia general según el tipo de trabajo o exposición a riesgos. No sustituye el
            protocolo acordado con tu asesor.
          </ThemedText>
        </View>

        <View style={[styles.cardsWrap, isDesktop && styles.cardsWrapDesktop]}>
          {EXAMENES_POR_ACTIVIDAD.map((actividad) => (
            <View
              key={actividad.id}
              style={[
                styles.card,
                { borderColor: primaryColor + '25', backgroundColor: cardBackground },
                isDesktop && styles.cardDesktop,
              ]}
            >
              <View style={styles.cardHeader}>
                <View style={[styles.cardIcon, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name={actividad.icon as keyof typeof Ionicons.glyphMap} size={24} color={primaryColor} />
                </View>
                <View style={styles.cardTitleWrap}>
                  <ThemedText style={[styles.cardTitle, { color: primaryColor }]}>
                    {actividad.titulo}
                  </ThemedText>
                  <ThemedText style={[styles.cardDesc, { color: textMuted }]}>
                    {actividad.descripcion}
                  </ThemedText>
                </View>
              </View>
              <View style={[styles.examenesList, isDesktop && styles.examenesListDesktop]}>
                {actividad.examenes.map((ex, i) => (
                  <View key={i} style={styles.examenItem}>
                    <View style={[styles.examenBullet, { backgroundColor: primaryColor }]} />
                    <View style={styles.examenContent}>
                      <ThemedText style={[styles.examenNombre, { color: textColor }]}>{ex.nombre}</ThemedText>
                      {ex.motivo ? (
                        <ThemedText style={[styles.examenMotivo, { color: textMuted }]}>{ex.motivo}</ThemedText>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  hero: { marginBottom: 24, width: '100%' },
  heroDesktop: { marginBottom: 28 },
  heroTitle: { fontSize: 24, fontWeight: '800', marginBottom: 10, letterSpacing: -0.3 },
  heroSubtitle: { fontSize: 15, lineHeight: 22 },
  sectionBlock: { marginBottom: 20, width: '100%' },
  sectionHeader: { marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  sectionHint: { fontSize: 13, lineHeight: 19 },
  sectionDivider: { height: 2, width: '100%', marginVertical: 28, borderRadius: 1 },
  emoMenuRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16, justifyContent: 'center' },
  emoMenuRowDesktop: { flexWrap: 'nowrap', justifyContent: 'space-between', gap: 8 },
  emoChip: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    minWidth: 112,
    alignItems: 'center',
  },
  emoChipDesktop: { flex: 1, minWidth: 0, paddingHorizontal: 8 },
  emoChipLabel: { fontSize: 13, fontWeight: '700' },
  emoChipCode: { fontSize: 11, fontWeight: '600', marginTop: 2, letterSpacing: 0.5 },
  loadingBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 28,
  },
  loadingText: { fontSize: 13 },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  infoBoxText: { flex: 1, fontSize: 13, lineHeight: 18 },
  emptyCard: {
    alignItems: 'center',
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptySubtitle: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  cardsWrap: { width: '100%' },
  cardsWrapDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    justifyContent: 'flex-start',
    alignContent: 'flex-start',
  },
  card: { borderRadius: 18, padding: 20, borderWidth: 1, marginBottom: 16 },
  cardDesktop: { width: '48%', flexGrow: 0, flexShrink: 0, marginBottom: 0 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, marginBottom: 16 },
  cardIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardTitleWrap: { flex: 1 },
  cardTitle: { fontSize: 17, fontWeight: '700', marginBottom: 6 },
  cardDesc: { fontSize: 14, lineHeight: 20 },
  examenesList: { gap: 12, paddingLeft: 4 },
  examenesListDesktop: {
    paddingLeft: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
    paddingTop: 14,
    marginTop: 4,
  },
  examenItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  examenBullet: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  examenContent: { flex: 1 },
  examenNombre: { fontSize: 15, fontWeight: '600', marginBottom: 2, flex: 1 },
  examenMotivo: { fontSize: 13, lineHeight: 18 },
});
