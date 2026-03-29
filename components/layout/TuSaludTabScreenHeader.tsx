import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { getSafeContentPaddingTop } from '@/constants/layout';

export type TuSaludTabScreenHeaderProps = {
  title: string;
  subtitle?: string;
  /** Centrar título y barra (ej. bienvenida cliente en home). */
  centerTitle?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Encabezado consistente en pestañas: jerarquía clara, barra de acento y separador suave.
 */
export function TuSaludTabScreenHeader({
  title,
  subtitle,
  centerTitle = false,
  style,
}: TuSaludTabScreenHeaderProps) {
  const primaryColor = useThemeColor({}, 'primary');
  const borderColor = useThemeColor({}, 'border');
  const isDesktop = useIsDesktop();

  const titleSize = isDesktop ? 28 : 24;
  const titleLineHeight = titleSize + 8;

  return (
    <View
      style={[
        styles.wrap,
        centerTitle && styles.wrapCenter,
        { paddingTop: getSafeContentPaddingTop() },
        style,
      ]}
    >
      <View style={[styles.accentRow, centerTitle && styles.accentRowCenter]}>
        <View style={[styles.accentBar, { backgroundColor: primaryColor }]} />
      </View>
      <ThemedText
        type="title"
        style={[
          styles.title,
          { fontSize: titleSize, lineHeight: titleLineHeight },
          centerTitle && styles.titleCenter,
        ]}
        numberOfLines={2}
      >
        {title}
      </ThemedText>
      {subtitle ? (
        <ThemedText style={[styles.subtitle, centerTitle && styles.subtitleCenter]} numberOfLines={3}>
          {subtitle}
        </ThemedText>
      ) : null}
      <View style={[styles.divider, { backgroundColor: borderColor }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 20,
    paddingBottom: 4,
  },
  wrapCenter: {
    alignItems: 'center',
  },
  accentRow: {
    flexDirection: 'row',
    marginBottom: 10,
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
  title: {
    fontWeight: '800',
    letterSpacing: -0.6,
    marginBottom: 6,
  },
  titleCenter: {
    textAlign: 'center',
    width: '100%',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    opacity: 0.72,
    maxWidth: '100%',
  },
  subtitleCenter: {
    textAlign: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginTop: 16,
    opacity: 0.85,
    alignSelf: 'stretch',
  },
});
