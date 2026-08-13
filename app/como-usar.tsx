import { useRouter } from 'expo-router';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { maxContentWidthDesktop, contentPaddingWeb } from '@/constants/layout';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

type StepItem = {
  step: number;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
};

const HOW_TO_STEPS: StepItem[] = [
  {
    step: 1,
    icon: 'people-outline',
    title: 'Realiza tu pedido',
    desc:
      'Desde Realizar pedido registra trabajadores, sede y perfiles EMO. Puedes cargar datos manualmente o importar desde Excel. Asigna exámenes del catálogo o adicionales por persona.',
  },
  {
    step: 2,
    icon: 'document-text-outline',
    title: 'Cotizaciones',
    desc:
      'En Cotizaciones revisa las propuestas de tu ejecutivo (las más recientes aparecen primero). Aprueba o rechaza cada una; también puedes enviar tu propia propuesta de precios si aplica.',
  },
  {
    step: 3,
    icon: 'receipt-outline',
    title: 'Facturación y pagos',
    desc:
      'Cuando la cotización esté acordada, se generará la factura. En Pagos verás el estado de cada documento y podrás dar seguimiento según lo acordado con tu asesor.',
  },
  {
    step: 4,
    icon: 'clipboard-outline',
    title: 'Seguimiento y resultados',
    desc:
      'En Revisión consulta el avance de los exámenes por pedido: completados, pendientes y próximos pasos. Usa la vista por personas para ver exámenes base y adicionales de cada trabajador.',
  },
];

const CONSEJOS_MANUAL: string[] = [
  'Consulta la empresa vinculada a tu cuenta en Perfil → Mi empresa. Los cambios los gestiona tu ejecutivo de ventas.',
  'Antes de armar el pedido, revisa Sugerencias de exámenes: muestra los perfiles EMO habilitados para tu empresa según el tipo de evaluación.',
  'Si importas un archivo EMO, el sistema intentará resolver perfiles y exámenes según la sede y el catálogo disponible.',
  'En cotizaciones puedes filtrar por personas para ver qué exámenes —incluidos los adicionales— aplican a cada trabajador.',
];

export default function ComoUsarScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const isDesktop = useIsDesktop();

  return (
    <TuSaludScreenShell
      onBack={() => router.back()}
      maxContentWidth={maxContentWidthDesktop}
      showsVerticalScrollIndicator={isDesktop}
      contentContainerStyle={[styles.contentExtra, isDesktop && styles.contentDesktop]}
    >
      <View style={[styles.pageInner, isDesktop && styles.pageInnerDesktop]}>
        <View style={[styles.hero, isDesktop && styles.heroDesktop]}>
          <ThemedText style={[styles.heroTitle, { color: accentColor }]}>
            Manual rápido para empresas (cliente)
          </ThemedText>
          <ThemedText style={styles.heroSubtitle}>
            Flujo habitual en TuSalud: pedido, cotización, facturación y seguimiento de exámenes ocupacionales.
          </ThemedText>
        </View>

        <View style={styles.sectionLabelWrap}>
          <ThemedText style={[styles.sectionLabel, { color: primaryColor }]}>Flujo principal</ThemedText>
        </View>

        <View style={[styles.stepsGrid, isDesktop && styles.stepsGridDesktop]}>
          {HOW_TO_STEPS.map((item, idx) => (
            <View
              key={item.step}
              style={[
                styles.stepCard,
                isDesktop && styles.stepCardDesktop,
                { borderColor: primaryColor + '22' },
                isDesktop && { backgroundColor: cardBackground },
                !isDesktop && idx < HOW_TO_STEPS.length - 1 && styles.stepCardBorderMobile,
                isDesktop && styles.stepCardElevated,
              ]}
            >
              <View style={styles.stepCardTop}>
                <View style={[styles.stepNum, { backgroundColor: primaryColor }]}>
                  <ThemedText style={styles.stepNumText}>{item.step}</ThemedText>
                </View>
                <View style={[styles.stepIcon, { backgroundColor: primaryColor + '15' }]}>
                  <Ionicons name={item.icon} size={24} color={primaryColor} />
                </View>
              </View>
              <ThemedText style={[styles.stepTitle, { color: primaryColor }]}>{item.title}</ThemedText>
              <ThemedText style={styles.stepDesc}>{item.desc}</ThemedText>
            </View>
          ))}
        </View>

        <View
          style={[
            styles.consejosBox,
            {
              borderColor: primaryColor + '30',
              backgroundColor: primaryColor + '08',
              borderLeftWidth: 4,
              borderLeftColor: primaryColor,
            },
            styles.consejosElevated,
          ]}
        >
          <View style={styles.consejosHeader}>
            <Ionicons name="bulb-outline" size={22} color={primaryColor} />
            <ThemedText style={[styles.consejosTitle, { color: primaryColor }]}>Consejos y buenas prácticas</ThemedText>
          </View>
          {CONSEJOS_MANUAL.map((text, i) => (
            <View key={i} style={styles.consejoRow}>
              <View style={[styles.consejoBullet, { backgroundColor: primaryColor }]} />
              <ThemedText style={styles.consejoText}>{text}</ThemedText>
            </View>
          ))}
          <TouchableOpacity
            style={[
              styles.linkSugerencias,
              { borderColor: primaryColor + '50', backgroundColor: cardBackground },
              styles.linkSugerenciasRaised,
            ]}
            onPress={() => router.push('/sugerencias-examenes')}
            activeOpacity={0.85}
          >
            <Ionicons name="medical-outline" size={20} color={primaryColor} />
            <ThemedText style={[styles.linkSugerenciasText, { color: primaryColor }]}>
              Abrir sugerencias de exámenes y perfiles EMO
            </ThemedText>
            <Ionicons name="chevron-forward" size={20} color={primaryColor} />
          </TouchableOpacity>
        </View>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  contentExtra: { paddingBottom: 40 },
  contentDesktop: {
    paddingHorizontal: contentPaddingWeb,
    paddingBottom: 48,
    alignItems: 'stretch',
  },
  pageInner: { width: '100%' },
  pageInnerDesktop: {
    maxWidth: maxContentWidthDesktop,
    width: '100%',
    alignSelf: 'center',
  },
  hero: {
    marginBottom: 20,
    width: '100%',
  },
  heroDesktop: {
    marginBottom: 24,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 10,
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontSize: 15,
    opacity: 0.78,
    lineHeight: 22,
  },
  sectionLabelWrap: {
    marginBottom: 14,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    opacity: 0.95,
  },
  stepsGrid: {
    width: '100%',
    marginBottom: 28,
  },
  stepsGridDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    justifyContent: 'flex-start',
    alignContent: 'flex-start',
  },
  stepCard: {
    paddingVertical: 18,
    width: '100%',
  },
  stepCardDesktop: {
    width: '48%',
    flexGrow: 0,
    flexShrink: 0,
    paddingVertical: 20,
    paddingHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 0,
  },
  stepCardElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.09,
    shadowRadius: 14,
    elevation: 4,
  },
  stepCardBorderMobile: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.08)',
  },
  stepCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  stepNum: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepNumText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  stepIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
  },
  stepDesc: {
    fontSize: 14,
    opacity: 0.78,
    lineHeight: 22,
  },
  consejosBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    marginBottom: 8,
  },
  consejosElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  consejosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  consejosTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  consejoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 12,
  },
  consejoBullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 8,
  },
  consejoText: {
    flex: 1,
    fontSize: 14,
    opacity: 0.85,
    lineHeight: 21,
  },
  linkSugerencias: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  linkSugerenciasRaised: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  linkSugerenciasText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
});
