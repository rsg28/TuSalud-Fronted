import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { getSafeContentPaddingTop } from '@/constants/layout';

export type TuSaludTabScreenHeaderStat = {
  label: string;
  value: string | number;
  /** Color del valor (acento). Por defecto: color primario o blanco en banner. */
  color?: string;
  /** Icono opcional al lado del valor. */
  icon?: keyof typeof Ionicons.glyphMap;
};

export type TuSaludTabScreenHeaderProps = {
  title: string;
  subtitle?: string;
  /** Centrar título y barra (ej. bienvenida cliente en home). */
  centerTitle?: boolean;
  /** Icono mostrado en un cuadrado redondeado a la izquierda del título. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Color base del icono (por defecto: color primario o blanco en banner). */
  iconColor?: string;
  /** Mini-estadísticas mostradas en una fila debajo del subtítulo. */
  stats?: TuSaludTabScreenHeaderStat[];
  /** Slot personalizado en la zona derecha del encabezado. */
  right?: React.ReactNode;
  /**
   * Texto pequeño en mayúsculas mostrado encima del título (solo visible
   * en el modo "banner"). Funciona como categoría/eyebrow.
   */
  eyebrow?: string;
  /**
   * Cuando se define, activa el modo "banner" (fondo de color con esquinas
   * inferiores redondeadas y texto en blanco), parecido a las cabeceras del
   * cliente. Si no se define, se usa el modo "plain" (clásico).
   */
  bannerColor?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * Encabezado consistente en pestañas. Tiene dos variantes:
 * - "plain" (por defecto): jerarquía clara, barra de acento y separador suave.
 * - "banner" (cuando se pasa `bannerColor`): tarjeta de color con esquinas
 *   inferiores redondeadas, texto blanco, eyebrow opcional y pills translúcidas
 *   para las estadísticas. Replica el estilo de las cabeceras del cliente.
 */
export function TuSaludTabScreenHeader({
  title,
  subtitle,
  centerTitle = false,
  icon,
  iconColor,
  stats,
  right,
  eyebrow,
  bannerColor,
  style,
}: TuSaludTabScreenHeaderProps) {
  const primaryColor = useThemeColor({}, 'primary');
  const borderColor = useThemeColor({}, 'border');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const isDesktop = useIsDesktop();

  const isBanner = !!bannerColor;
  const titleSize = isDesktop ? (isBanner ? 32 : 28) : isBanner ? 28 : 24;
  const titleLineHeight = titleSize + (isBanner ? 6 : 8);

  const accent = iconColor ?? (isBanner ? '#ffffff' : primaryColor);
  const hasStats = Array.isArray(stats) && stats.length > 0;
  const hasIconOrRight = !!icon || !!right;

  return (
    <View
      style={[
        styles.wrap,
        isBanner && styles.wrapBanner,
        isBanner && {
          backgroundColor: bannerColor,
          paddingTop: getSafeContentPaddingTop() + 20,
        },
        !isBanner && { paddingTop: getSafeContentPaddingTop() },
        centerTitle && styles.wrapCenter,
        style,
      ]}
    >
      {isBanner ? (
        eyebrow ? (
          <View style={styles.eyebrow}>
            {icon ? <Ionicons name={icon} size={13} color="#ffffff" /> : null}
            <ThemedText style={styles.eyebrowText} lightColor="#ffffffbb" darkColor="#ffffffbb">
              {eyebrow}
            </ThemedText>
          </View>
        ) : null
      ) : (
        <View style={[styles.accentRow, centerTitle && styles.accentRowCenter]}>
          <View style={[styles.accentBar, { backgroundColor: accent }]} />
        </View>
      )}

      <View style={[styles.headerMain, centerTitle && styles.headerMainCenter]}>
        {icon && !isBanner ? (
          <View
            style={[
              styles.iconWrap,
              {
                backgroundColor: accent + '18',
                borderColor: accent + '33',
              },
            ]}
          >
            <Ionicons name={icon} size={22} color={accent} />
          </View>
        ) : null}
        {icon && isBanner && !eyebrow ? (
          <View
            style={[
              styles.iconWrap,
              styles.iconWrapBanner,
              { backgroundColor: '#ffffff22', borderColor: '#ffffff44' },
            ]}
          >
            <Ionicons name={icon} size={22} color="#ffffff" />
          </View>
        ) : null}

        <View style={[styles.textCol, !hasIconOrRight && { flex: 1 }]}>
          <ThemedText
            type="title"
            style={[
              styles.title,
              isBanner && styles.titleBanner,
              { fontSize: titleSize, lineHeight: titleLineHeight },
              centerTitle && styles.titleCenter,
            ]}
            lightColor={isBanner ? '#ffffff' : undefined}
            darkColor={isBanner ? '#ffffff' : undefined}
            numberOfLines={2}
          >
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText
              style={[
                styles.subtitle,
                isBanner && styles.subtitleBanner,
                { color: isBanner ? '#ffffffcc' : textMuted },
                centerTitle && styles.subtitleCenter,
              ]}
              lightColor={isBanner ? '#ffffffcc' : undefined}
              darkColor={isBanner ? '#ffffffcc' : undefined}
              numberOfLines={3}
            >
              {subtitle}
            </ThemedText>
          ) : null}
        </View>

        {right ? <View style={styles.rightSlot}>{right}</View> : null}
      </View>

      {hasStats ? (
        <View style={[styles.statsRow, isBanner && styles.statsRowBanner]}>
          {stats!.map((s, idx) => {
            const valueColor = isBanner ? '#ffffff' : s.color ?? primaryColor;
            const labelColor = isBanner ? '#ffffffcc' : textMuted;
            const iconCol = isBanner ? '#ffffffee' : s.color ?? primaryColor;
            return (
              <View
                key={`${s.label}-${idx}`}
                style={[
                  styles.statPill,
                  {
                    backgroundColor: isBanner ? '#ffffff22' : cardBackground,
                    borderColor: isBanner ? '#ffffff33' : borderColor,
                  },
                ]}
              >
                {s.icon ? <Ionicons name={s.icon} size={13} color={iconCol} /> : null}
                <ThemedText
                  style={[styles.statValue, { color: valueColor }]}
                  lightColor={isBanner ? '#ffffff' : undefined}
                  darkColor={isBanner ? '#ffffff' : undefined}
                >
                  {s.value}
                </ThemedText>
                <ThemedText
                  style={[styles.statLabel, { color: labelColor }]}
                  numberOfLines={1}
                  lightColor={isBanner ? '#ffffffcc' : undefined}
                  darkColor={isBanner ? '#ffffffcc' : undefined}
                >
                  {s.label}
                </ThemedText>
              </View>
            );
          })}
        </View>
      ) : null}

      {!isBanner ? <View style={[styles.divider, { backgroundColor: borderColor }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 20,
    paddingBottom: 4,
  },
  wrapBanner: {
    paddingHorizontal: 24,
    paddingBottom: 22,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    marginBottom: 8,
  },
  wrapCenter: {
    alignItems: 'center',
  },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  accentRow: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  accentRowCenter: {
    justifyContent: 'center',
    width: '100%',
  },
  accentBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  headerMain: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  headerMainCenter: {
    justifyContent: 'center',
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  iconWrapBanner: {
    width: 40,
    height: 40,
    borderRadius: 12,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  rightSlot: {
    flexShrink: 0,
    marginLeft: 4,
  },
  title: {
    fontWeight: '800',
    letterSpacing: -0.6,
    marginBottom: 4,
  },
  titleBanner: {
    fontWeight: '800',
    letterSpacing: -0.8,
    marginBottom: 6,
  },
  titleCenter: {
    textAlign: 'center',
    width: '100%',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    maxWidth: '100%',
  },
  subtitleBanner: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  subtitleCenter: {
    textAlign: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  statsRowBanner: {
    marginTop: 16,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  statValue: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginTop: 16,
    opacity: 0.85,
    alignSelf: 'stretch',
  },
});
