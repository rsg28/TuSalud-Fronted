import { Image } from 'expo-image';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Animated,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef } from 'react';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function WelcomeScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const isDesktop = useIsDesktop();
  const { height, width } = useWindowDimensions();
  // En pantallas cortas (landscape o teléfonos pequeños) o muy estrechas (< 360 px)
  // el logo gigante empuja a los botones fuera de la vista; reducimos el branding.
  const isCompactMobile = !isDesktop && (height < 720 || width < 360);
  // Pantallas muy bajas (landscape) también ocultan el bloque de stats/features
  // y necesitan que el contenedor permita scroll.
  const isLandscapeShort = !isDesktop && height < 520;

  const fadeIn = useRef(new Animated.Value(0)).current;
  const slideUp = useRef(new Animated.Value(30)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeIn, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(slideUp, { toValue: 0, duration: 700, useNativeDriver: true }),
    ]).start();
  }, [fadeIn, slideUp]);

  /** Bloque de marca (logo + título + tagline). */
  const branding = (
    <Animated.View
      style={[
        styles.brandingWrap,
        isDesktop && styles.brandingWrapDesktop,
        { opacity: fadeIn, transform: [{ translateY: slideUp }] },
      ]}
    >
      <View
        style={[
          styles.logoCard,
          isDesktop && styles.logoCardDesktop,
          isCompactMobile && styles.logoCardCompact,
        ]}
      >
        <Image
          source={require('@/assets/images/logo.png')}
          style={[
            styles.logo,
            isDesktop && styles.logoDesktop,
            isCompactMobile && styles.logoCompact,
          ]}
          contentFit="contain"
        />
      </View>
      <ThemedText
        type="title"
        style={[
          styles.brandTitle,
          isDesktop && styles.brandTitleDesktop,
          isCompactMobile && styles.brandTitleCompact,
        ]}
      >
        Bienvenido a{' '}
        <ThemedText
          type="title"
          style={[styles.brandTitleAccent, { color: '#fff' }]}
        >
          TuSalud
        </ThemedText>
      </ThemedText>
      <ThemedText style={[styles.brandTagline, isDesktop && styles.brandTaglineDesktop]}>
        Salud ocupacional simple, rápida y conectada para clínicas, empresas y trabajadores.
      </ThemedText>
    </Animated.View>
  );

  /** Tres mini-features para que el bloque inferior de mobile no se sienta vacío. */
  const FEATURES: Array<{
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    desc: string;
    color: string;
  }> = [
    { icon: 'document-text-outline', title: 'Cotizaciones', desc: 'Crea y aprueba en segundos', color: '#38bdf8' },
    { icon: 'people-outline', title: 'Pedidos', desc: 'Sigue cada examen al detalle', color: '#a78bfa' },
    { icon: 'shield-checkmark-outline', title: 'Seguro', desc: 'Backups y encriptación', color: '#34d399' },
  ];

  const mobileFeatures = (
    <Animated.View
      style={[
        styles.mobileFeatures,
        { opacity: fadeIn, transform: [{ translateY: slideUp }] },
      ]}
    >
      <View style={styles.mobileFeatureGrid}>
        {FEATURES.map((f) => (
          <View key={f.title} style={styles.mobileFeatureCard}>
            <View style={[styles.mobileFeatureCardIcon, { backgroundColor: f.color + '30' }]}>
              <Ionicons name={f.icon} size={22} color={f.color} />
            </View>
            <ThemedText style={styles.mobileFeatureCardTitle}>{f.title}</ThemedText>
            <ThemedText style={styles.mobileFeatureCardDesc} numberOfLines={2}>
              {f.desc}
            </ThemedText>
          </View>
        ))}
      </View>
      <View style={styles.statsStrip}>
        <View style={styles.statItem}>
          <ThemedText style={styles.statNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            500+
          </ThemedText>
          <ThemedText style={styles.statLabel} numberOfLines={1}>Empresas</ThemedText>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <ThemedText style={styles.statNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            10 000+
          </ThemedText>
          <ThemedText style={styles.statLabel} numberOfLines={1}>Empleados</ThemedText>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <ThemedText style={styles.statNum} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            99.9%
          </ThemedText>
          <ThemedText style={styles.statLabel} numberOfLines={1}>Online</ThemedText>
        </View>
      </View>
    </Animated.View>
  );

  /** Pequeño highlight destacado para la columna izquierda en desktop. */
  const highlight = (
    <Animated.View
      style={[
        styles.highlightWrap,
        { opacity: fadeIn, transform: [{ translateY: slideUp }] },
      ]}
    >
      <View style={styles.highlightBadge}>
        <Ionicons name="sparkles-outline" size={14} color="#fff" />
        <ThemedText style={styles.highlightBadgeText}>Plataforma todo-en-uno</ThemedText>
      </View>
      <ThemedText style={styles.highlightCopy}>
        Cotizaciones, pedidos y personal en un mismo lugar — para clínicas, empresas y trabajadores.
      </ThemedText>
    </Animated.View>
  );

  const cardBg = useThemeColor({}, 'cardBackground');
  const borderCol = useThemeColor({}, 'border');

  /** Tarjeta de acciones (Continuar / Crear cuenta). */
  const actionsCard = (
    <Animated.View
      style={[
        styles.actionsCard,
        {
          backgroundColor: cardBg,
          borderColor: borderCol,
          opacity: fadeIn,
          transform: [{ translateY: slideUp }],
        },
        isDesktop && styles.actionsCardDesktop,
      ]}
    >
      <View style={styles.actionsHeader}>
        <ThemedText style={styles.actionsTitle}>Comencemos</ThemedText>
        <ThemedText style={styles.actionsSubtitle}>
          Inicia sesión o crea una nueva cuenta para continuar.
        </ThemedText>
      </View>

      <TouchableOpacity
        style={[styles.btnPrimary, { backgroundColor: primaryColor }]}
        onPress={() => router.push('/login')}
        activeOpacity={0.85}
      >
        <Ionicons name="log-in-outline" size={20} color="#fff" />
        <ThemedText style={styles.btnPrimaryText}>Iniciar sesión</ThemedText>
        <Ionicons name="arrow-forward" size={18} color="#fff" />
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.btnSecondary, { borderColor: primaryColor + '55', backgroundColor: primaryColor + '08' }]}
        onPress={() => router.push('/registro')}
        activeOpacity={0.85}
      >
        <Ionicons name="person-add-outline" size={18} color={primaryColor} />
        <ThemedText style={[styles.btnSecondaryText, { color: primaryColor }]}>
          Crear cuenta nueva
        </ThemedText>
      </TouchableOpacity>

      <View style={styles.terms}>
        <Ionicons name="shield-checkmark-outline" size={14} color="#64748b" />
        <ThemedText style={styles.termsText}>
          Al continuar aceptas los términos y la política de privacidad.
        </ThemedText>
      </View>
    </Animated.View>
  );

  return (
    <ThemedView style={styles.container}>
      {/* Fondo gradiente para mobile (toda la pantalla) y para panel izquierdo en desktop */}
      <LinearGradient
        colors={[primaryColor, primaryColor + 'E6', accentColor + '70']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.gradientBg, isDesktop && styles.gradientBgDesktop]}
      >
        {/* Decoraciones */}
        <View style={[styles.blob, styles.blobTop, { backgroundColor: '#ffffff14' }]} />
        <View style={[styles.blob, styles.blobBottom, { backgroundColor: '#ffffff14' }]} />

        {isDesktop ? (
          <View style={styles.desktopShell}>
            <View style={styles.leftCol}>
              {branding}
              {highlight}
            </View>
            <View style={styles.rightCol}>{actionsCard}</View>
          </View>
        ) : (
          <ScrollView
            style={styles.mobileScroll}
            contentContainerStyle={[
              styles.mobileShell,
              isLandscapeShort && styles.mobileShellLandscape,
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            <View style={styles.mobileTop}>{branding}</View>
            {!isCompactMobile && <View style={styles.mobileMid}>{mobileFeatures}</View>}
            <View style={styles.mobileBottom}>{actionsCard}</View>
          </ScrollView>
        )}
      </LinearGradient>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  gradientBg: { flex: 1, position: 'relative' },
  gradientBgDesktop: { padding: 32 },

  blob: {
    position: 'absolute',
    borderRadius: 999,
  },
  blobTop: {
    width: 320,
    height: 320,
    top: -120,
    right: -80,
  },
  blobBottom: {
    width: 280,
    height: 280,
    bottom: -100,
    left: -80,
  },

  /* Mobile */
  mobileScroll: { flex: 1 },
  mobileShell: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 28,
    justifyContent: 'space-between',
    gap: 18,
  },
  /** En landscape muy corto reducimos paddings y dejamos crecer el scroll. */
  mobileShellLandscape: {
    paddingTop: 24,
    paddingBottom: 20,
    justifyContent: 'flex-start',
  },
  mobileTop: { alignItems: 'center', justifyContent: 'center', paddingTop: 12 },
  mobileMid: { width: '100%', marginTop: 4 },
  mobileBottom: { width: '100%' },

  /* Mini-features bajo el branding (solo mobile no compacto) */
  mobileFeatures: {
    width: '100%',
    gap: 12,
    paddingHorizontal: 4,
  },
  mobileFeatureGrid: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  mobileFeatureCard: {
    flex: 1,
    minWidth: 92,
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 6,
    borderRadius: 16,
    backgroundColor: '#ffffff14',
    borderWidth: 1,
    borderColor: '#ffffff22',
    gap: 6,
  },
  mobileFeatureCardIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  mobileFeatureCardTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
  },
  mobileFeatureCardDesc: {
    color: '#ffffffb0',
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'center',
  },
  statsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#ffffff10',
    borderWidth: 1,
    borderColor: '#ffffff1a',
    gap: 0,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statNum: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  statLabel: {
    color: '#ffffffaa',
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#ffffff25',
    marginHorizontal: 4,
  },

  /* Desktop */
  desktopShell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 64,
    maxWidth: 1180,
    width: '100%',
    alignSelf: 'center',
  },
  leftCol: { flex: 1, maxWidth: 520 },
  rightCol: { width: 420, flexShrink: 0 },

  /* Branding */
  brandingWrap: {
    alignItems: 'center',
  },
  brandingWrapDesktop: {
    alignItems: 'flex-start',
  },
  logoCard: {
    width: 200,
    height: 200,
    borderRadius: 32,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    shadowColor: '#0f172a',
    shadowOpacity: 0.22,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 14 },
    elevation: 8,
  },
  logoCardDesktop: {
    width: 140,
    height: 140,
    borderRadius: 24,
    marginBottom: 24,
    alignSelf: 'flex-start',
  },
  logoCardCompact: {
    width: 130,
    height: 130,
    borderRadius: 24,
    marginBottom: 14,
  },
  logo: {
    width: 160,
    height: 160,
  },
  logoDesktop: {
    width: 110,
    height: 110,
  },
  logoCompact: {
    width: 100,
    height: 100,
  },
  brandTitle: {
    color: '#ffffffEE',
    fontSize: 30,
    textAlign: 'center',
    marginBottom: 10,
    lineHeight: 36,
  },
  brandTitleDesktop: {
    fontSize: 44,
    textAlign: 'left',
    lineHeight: 52,
    marginBottom: 12,
  },
  brandTitleCompact: {
    fontSize: 24,
    lineHeight: 30,
    marginBottom: 6,
  },
  brandTitleAccent: {
    fontWeight: '800',
  },
  brandTagline: {
    color: '#ffffffD0',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 360,
  },
  brandTaglineDesktop: {
    fontSize: 17,
    textAlign: 'left',
    lineHeight: 25,
    maxWidth: 460,
  },

  /* Highlight (desktop) */
  highlightWrap: {
    marginTop: 28,
    alignItems: 'flex-start',
    gap: 14,
    maxWidth: 460,
  },
  highlightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#ffffff22',
    borderWidth: 1,
    borderColor: '#ffffff35',
  },
  highlightBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  highlightCopy: {
    color: '#ffffffD8',
    fontSize: 14.5,
    lineHeight: 21,
  },

  /* Actions card */
  actionsCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
    gap: 12,
    shadowColor: '#0f172a',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 6,
  },
  actionsCardDesktop: {
    padding: 26,
  },
  actionsHeader: {
    marginBottom: 6,
  },
  actionsTitle: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 4,
  },
  actionsSubtitle: {
    fontSize: 13.5,
    opacity: 0.7,
    lineHeight: 19,
  },
  btnPrimary: {
    height: 52,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  btnPrimaryText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  btnSecondary: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    backgroundColor: 'transparent',
  },
  btnSecondaryText: {
    fontSize: 15,
    fontWeight: '700',
  },
  terms: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 4,
  },
  termsText: {
    flex: 1,
    fontSize: 11.5,
    color: '#64748b',
    lineHeight: 16,
  },
});
