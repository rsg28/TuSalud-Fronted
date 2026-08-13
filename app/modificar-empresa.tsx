import { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useUser } from '@/contexts/UserContext';
import { useEmpresaUsuario } from '@/hooks/useEmpresaUsuario';
import type { Empresa } from '@/hooks/useEmpresas';

function getInitials(name?: string | null): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? '?').toUpperCase();
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
}

type MetaRowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  primaryColor: string;
  textColor: string;
  textMuted: string;
};

function MetaRow({ icon, label, value, primaryColor, textColor, textMuted }: MetaRowProps) {
  return (
    <View style={styles.metaItem}>
      <View style={[styles.metaIconWrap, { backgroundColor: primaryColor + '12' }]}>
        <Ionicons name={icon} size={14} color={primaryColor} />
      </View>
      <View style={styles.metaTextWrap}>
        <ThemedText style={[styles.metaLabel, { color: textMuted }]}>{label}</ThemedText>
        <ThemedText style={[styles.metaText, { color: textColor }]} numberOfLines={3}>
          {value}
        </ThemedText>
      </View>
    </View>
  );
}

export default function ModificarEmpresaScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');

  const { user, isCliente } = useUser();
  const { getEmpresaUsuario } = useEmpresaUsuario();

  const [empresaActual, setEmpresaActual] = useState<Empresa | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const userId = user?.id;

  const cargarActual = useCallback(async () => {
    if (!userId) return;
    try {
      const emp = await getEmpresaUsuario();
      setEmpresaActual(emp);
      setErrorMsg(null);
    } catch {
      setEmpresaActual(null);
      setErrorMsg('No se pudo cargar la información de la empresa.');
    }
  }, [userId, getEmpresaUsuario]);

  const recargar = useCallback(async () => {
    if (!userId) return;
    setRefreshing(true);
    await cargarActual();
    setRefreshing(false);
  }, [userId, cargarActual]);

  useEffect(() => {
    if (!userId || !isCliente) {
      if (!isCliente) {
        const t = setTimeout(() => router.replace('/(tabs)/perfil'), 0);
        return () => clearTimeout(t);
      }
      return;
    }
    setLoading(true);
    cargarActual().finally(() => setLoading(false));
  }, [userId, isCliente, cargarActual, router]);

  if (!userId || !isCliente) return null;

  const tieneEmpresa = empresaActual != null;

  return (
    <TuSaludScreenShell
      title="Mi empresa"
      headerSubtitle="Consulta los datos de la empresa que representas"
      onBack={() => router.back()}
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
      {errorMsg ? (
        <View style={[styles.errorBanner, { borderColor: '#fecaca' }]}>
          <Ionicons name="alert-circle" size={16} color="#b91c1c" />
          <ThemedText style={styles.errorBannerText}>{errorMsg}</ThemedText>
        </View>
      ) : null}

      {loading ? (
        <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <View style={styles.cardHeader}>
            <View style={[styles.cardHeaderIcon, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons name="briefcase-outline" size={17} color={primaryColor} />
            </View>
            <View style={styles.cardHeaderText}>
              <ThemedText style={[styles.cardTitle, { color: textColor }]}>Empresa vinculada</ThemedText>
              <ThemedText style={[styles.cardSubtitle, { color: textMuted }]}>
                La empresa activa en tu cuenta
              </ThemedText>
            </View>
          </View>
          <View style={styles.loadingBlock}>
            <ActivityIndicator size="small" color={primaryColor} />
            <ThemedText style={[styles.loadingText, { color: textMuted }]}>Cargando...</ThemedText>
          </View>
        </View>
      ) : !tieneEmpresa ? (
        <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <View style={styles.cardHeader}>
            <View style={[styles.cardHeaderIcon, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons name="briefcase-outline" size={17} color={primaryColor} />
            </View>
            <View style={styles.cardHeaderText}>
              <ThemedText style={[styles.cardTitle, { color: textColor }]}>Empresa vinculada</ThemedText>
              <ThemedText style={[styles.cardSubtitle, { color: textMuted }]}>
                La empresa activa en tu cuenta
              </ThemedText>
            </View>
          </View>
          <View style={[styles.emptyStateHero, { borderColor: primaryColor + '25' }]}>
            <LinearGradient
              colors={
                isDark
                  ? [primaryColor + '22', primaryColor + '08', 'transparent']
                  : [primaryColor + '14', primaryColor + '04', 'transparent']
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
            <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '18' }]}>
              <Ionicons name="business-outline" size={32} color={primaryColor} />
            </View>
            <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Sin empresa vinculada</ThemedText>
            <ThemedText style={[styles.emptySubtitle, { color: textMuted }]}>
              Tu cuenta aún no tiene una empresa asignada. Contacta a tu ejecutivo de ventas para que
              vincule la empresa que representas.
            </ThemedText>
          </View>
        </View>
      ) : (
        <View
          style={[
            styles.heroCard,
            { backgroundColor: cardBackground, borderColor: primaryColor + '30' },
          ]}
        >
          <LinearGradient
            colors={
              isDark
                ? [primaryColor + '28', primaryColor + '08']
                : [primaryColor + '18', primaryColor + '04']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroGradient}
          >
            <View style={styles.heroTopRow}>
              <View style={styles.heroLabelWrap}>
                <Ionicons name="briefcase" size={13} color={primaryColor} />
                <ThemedText style={[styles.heroLabel, { color: primaryColor }]}>
                  Empresa vinculada
                </ThemedText>
              </View>
              <View
                style={[
                  styles.readOnlyBadge,
                  { backgroundColor: primaryColor + '12', borderColor: primaryColor + '35' },
                ]}
              >
                <Ionicons name="eye-outline" size={11} color={primaryColor} />
                <ThemedText style={[styles.readOnlyBadgeText, { color: primaryColor }]}>
                  Solo lectura
                </ThemedText>
              </View>
            </View>

            <View style={styles.heroAvatarRow}>
              <LinearGradient
                colors={[primaryColor, accentColor || primaryColor]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.avatarLarge}
              >
                <ThemedText style={styles.avatarLargeText}>
                  {getInitials(empresaActual?.razon_social)}
                </ThemedText>
              </LinearGradient>
              <View style={styles.heroAvatarInfo}>
                <ThemedText style={[styles.empresaNombre, { color: textColor }]} numberOfLines={2}>
                  {empresaActual?.razon_social ?? `Empresa ${empresaActual?.id}`}
                </ThemedText>
                {empresaActual?.ruc ? (
                  <View
                    style={[
                      styles.rucBadge,
                      { backgroundColor: cardBackground, borderColor: primaryColor + '35' },
                    ]}
                  >
                    <Ionicons name="card" size={11} color={primaryColor} />
                    <ThemedText style={[styles.rucBadgeText, { color: primaryColor }]}>
                      RUC {empresaActual.ruc}
                    </ThemedText>
                  </View>
                ) : (
                  <ThemedText style={[styles.heroSubtle, { color: textMuted }]}>
                    Sin RUC registrado
                  </ThemedText>
                )}
              </View>
            </View>
          </LinearGradient>

          <View style={styles.heroBody}>
            <View style={styles.metaList}>
              <MetaRow
                icon="location"
                label="Dirección"
                value={empresaActual?.direccion?.trim() || '—'}
                primaryColor={primaryColor}
                textColor={textColor}
                textMuted={textMuted as string}
              />
              <MetaRow
                icon="person"
                label="Contacto"
                value={empresaActual?.contacto?.trim() || '—'}
                primaryColor={primaryColor}
                textColor={textColor}
                textMuted={textMuted as string}
              />
              <MetaRow
                icon="mail"
                label="Email"
                value={empresaActual?.email?.trim() || '—'}
                primaryColor={primaryColor}
                textColor={textColor}
                textMuted={textMuted as string}
              />
            </View>

            <View style={[styles.infoBox, { borderColor: primaryColor + '30', backgroundColor: primaryColor + '08' }]}>
              <Ionicons name="information-circle-outline" size={18} color={primaryColor} />
              <ThemedText style={[styles.infoBoxText, { color: textMuted }]}>
                Los datos de la empresa son gestionados por tu ejecutivo de ventas. Si necesitas
                actualizarlos o cambiar de empresa, contáctalo directamente.
              </ThemedText>
            </View>
          </View>
        </View>
      )}
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fef2f2',
    marginBottom: 4,
  },
  errorBannerText: { flex: 1, fontSize: 13.5, color: '#991b1b' },

  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 16,
    marginBottom: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
      },
      android: { elevation: 2 },
      default: {},
    }),
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeaderText: { flex: 1, gap: 2 },
  cardTitle: { fontSize: 15.5, fontWeight: '800' },
  cardSubtitle: { fontSize: 12.5, opacity: 0.85 },

  loadingBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 20,
  },
  loadingText: { fontSize: 13 },

  emptyStateHero: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 28,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptySubtitle: { fontSize: 13, opacity: 0.85, textAlign: 'center', lineHeight: 18 },

  heroCard: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.08,
        shadowRadius: 14,
      },
      android: { elevation: 3 },
      default: {},
    }),
  },
  heroGradient: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  readOnlyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  readOnlyBadgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.2 },
  heroAvatarRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroAvatarInfo: { flex: 1, minWidth: 0, gap: 6 },
  heroSubtle: { fontSize: 12, fontWeight: '600', fontStyle: 'italic' },
  heroBody: { padding: 16, gap: 14 },

  avatarLarge: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.18,
        shadowRadius: 8,
      },
      android: { elevation: 4 },
      default: {},
    }),
  },
  avatarLargeText: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: 0.5 },
  empresaNombre: { fontSize: 17, fontWeight: '800', lineHeight: 22, letterSpacing: -0.2 },
  rucBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  rucBadgeText: { fontSize: 11.5, fontWeight: '700' },

  metaList: { gap: 10 },
  metaItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  metaIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  metaTextWrap: { flex: 1, minWidth: 0, gap: 1 },
  metaLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  metaText: { flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 18 },

  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  infoBoxText: { flex: 1, fontSize: 13, lineHeight: 18 },
});
