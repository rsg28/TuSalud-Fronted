import type { ReactNode } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
  type StyleProp,
  type ViewStyle,
  type ScrollViewProps,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Sombra del header en web (evita props shadow* deprecadas en react-native-web). */
const headerShadowLightStyle =
  Platform.OS === 'web'
    ? ({ boxShadow: '0px 3px 14px rgba(15, 23, 42, 0.1)' } as const)
    : ({
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.1,
        shadowRadius: 14,
        elevation: 5,
      } as const);

export const TUSALUD_SHELL_MAX_WIDTH = 1000;

export type TuSaludScreenShellProps = {
  title?: string;
  /** Color opcional del título (p. ej. para pruebas de hot-reload). */
  titleColor?: string;
  onBack?: () => void;
  children: React.ReactNode;
  scroll?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  scrollViewProps?: Omit<ScrollViewProps, 'contentContainerStyle' | 'children' | 'style'>;
  headerRight?: ReactNode;
  /** Ancho máximo del contenido y de la fila del título en escritorio (por defecto 1000). */
  maxContentWidth?: number;
  showsVerticalScrollIndicator?: boolean;
  /** Envuelve el cuerpo (scroll o hijos) en KeyboardAvoidingView (formularios). */
  keyboardAvoiding?: boolean;
  keyboardVerticalOffset?: number;
  /** Texto o nodo bajo la fila del título (dentro del header con gradiente). */
  headerSubtitle?: ReactNode;
  /** Barra fija bajo el scroll (ej. acciones). */
  footer?: ReactNode;
};

/**
 * Patrón de pantalla alineado con Nuevo pedido: fondo con gradiente (claro), header a todo el ancho,
 * botón volver circular, cuerpo centrado en desktop.
 */
export function TuSaludScreenShell({
  title,
  titleColor,
  onBack,
  children,
  scroll = true,
  contentContainerStyle,
  scrollViewProps,
  headerRight,
  maxContentWidth = TUSALUD_SHELL_MAX_WIDTH,
  showsVerticalScrollIndicator = false,
  keyboardAvoiding = false,
  keyboardVerticalOffset = Platform.OS === 'ios' ? 80 : 0,
  headerSubtitle,
  footer,
}: TuSaludScreenShellProps) {
  const colorScheme = useColorScheme() ?? 'light';
  const primaryColor = useThemeColor({}, 'primary');
  const headerSurface = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const isDesktop = useIsDesktop();
  const insets = useSafeAreaInsets();

  const desktopConstrain = isDesktop
    ? ({ width: '100%' as const, maxWidth: maxContentWidth, alignSelf: 'center' as const })
    : null;

  /** Móvil/tablet: respeta notch y barra de estado; web: compacto en ventana estrecha y algo más aire en PC. */
  const headerPaddingTop =
    Platform.OS === 'web'
      ? isDesktop
        ? 24
        : 20
      : insets.top > 0
        ? insets.top + 10
        : Platform.OS === 'ios'
          ? 56
          : 48;

  const scrollBottomInset = Platform.OS === 'web' ? 0 : insets.bottom;
  const contentPadH = isDesktop ? 20 : 14;
  const footerBottomPad =
    Platform.OS === 'web'
      ? isDesktop
        ? 16
        : Math.max(insets.bottom, 12)
      : Math.max(insets.bottom, 10);

  const {
    contentContainerStyle: scrollContentContainerStyleOverride,
    ...restScrollViewProps
  } = scrollViewProps ?? {};

  const scrollBody = scroll ? (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingHorizontal: contentPadH, paddingBottom: 28 + scrollBottomInset },
        scrollContentContainerStyleOverride,
        contentContainerStyle,
      ]}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      keyboardShouldPersistTaps="handled"
      {...restScrollViewProps}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.nonScrollBody, { paddingBottom: scrollBottomInset }]}>{children}</View>
  );

  const body = keyboardAvoiding ? (
    <KeyboardAvoidingView
      style={styles.keyboardFlex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      {scrollBody}
    </KeyboardAvoidingView>
  ) : (
    scrollBody
  );

  const bodyWrapped =
    footer != null ? (
      <View style={styles.bodyFill}>
        {body}
      </View>
    ) : (
      body
    );

  return (
    <ThemedView
      style={styles.container}
      lightColor={colorScheme === 'light' ? 'transparent' : undefined}
    >
      <View style={styles.pageColumn}>
        {colorScheme === 'light' ? (
          <LinearGradient
            colors={['#d8e6f2', '#eef4f9', '#f4f7fa']}
            locations={[0, 0.45, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ ...StyleSheet.absoluteFillObject, pointerEvents: 'none' }}
          />
        ) : null}

        <LinearGradient
          colors={colorScheme === 'light' ? ['#ffffff', '#f2f8fc'] : [headerSurface, headerSurface]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={[
            styles.headerBleed,
            {
              borderBottomColor: primaryColor + '22',
              paddingTop: headerPaddingTop,
            },
            colorScheme === 'light' && headerShadowLightStyle,
          ]}
        >
          <View
            style={[
              styles.headerInnerRow,
              { paddingHorizontal: contentPadH },
              desktopConstrain,
            ]}
          >
            {onBack ? (
              <TouchableOpacity
                onPress={onBack}
                style={[styles.btnBack, { backgroundColor: `${primaryColor}18` }]}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Volver"
              >
                <Ionicons name="arrow-back" size={24} color={primaryColor} />
              </TouchableOpacity>
            ) : (
              <View style={styles.btnBackSpacer} />
            )}
            {title ? (
              <ThemedText
                type="title"
                style={[
                  styles.title,
                  !isDesktop && styles.titleMobile,
                  titleColor ? { color: titleColor } : null,
                ]}
                numberOfLines={2}
              >
                {title}
              </ThemedText>
            ) : (
              <View style={styles.titleFlex} />
            )}
            {headerRight != null ? <View style={styles.headerRightSlot}>{headerRight}</View> : null}
          </View>
          {headerSubtitle != null ? (
            <View
              style={[
                styles.headerSubtitleWrap,
                { paddingHorizontal: contentPadH },
                desktopConstrain,
              ]}
            >
              {typeof headerSubtitle === 'string' ? (
                <ThemedText style={styles.headerSubtitleText} numberOfLines={3}>
                  {headerSubtitle}
                </ThemedText>
              ) : (
                headerSubtitle
              )}
            </View>
          ) : null}
        </LinearGradient>

        <View style={[styles.scrollAreaWrap, desktopConstrain, footer != null && styles.scrollAreaColumn]}>
          {bodyWrapped}
          {footer != null ? (
            <View
              style={[
                styles.footerSlot,
                {
                  paddingBottom: footerBottomPad,
                  borderTopColor: primaryColor + '22',
                  backgroundColor: headerSurface,
                },
              ]}
            >
              {footer}
            </View>
          ) : null}
        </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  pageColumn: {
    flex: 1,
    width: '100%',
    alignSelf: 'stretch',
    position: 'relative',
    minHeight: 0,
  },
  headerBleed: {
    width: '100%',
    alignSelf: 'stretch',
    paddingBottom: 16,
    borderBottomWidth: 1,
    flexShrink: 0,
    zIndex: 2,
  },
  headerInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: '100%',
  },
  headerSubtitleWrap: {
    paddingBottom: 12,
    paddingTop: 0,
    maxWidth: '100%',
  },
  headerSubtitleText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    opacity: 0.88,
  },
  btnBack: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnBackSpacer: { width: 44, height: 44, marginRight: 10 },
  title: { fontSize: 22, flex: 1, minWidth: 0 },
  titleMobile: { fontSize: 18, lineHeight: 24 },
  titleFlex: { flex: 1, minWidth: 0, minHeight: 44 },
  headerRightSlot: { flexShrink: 0, marginLeft: 8 },
  scrollAreaWrap: { flex: 1, width: '100%', minHeight: 0 },
  scrollAreaColumn: { flexDirection: 'column' },
  nonScrollBody: { flex: 1, width: '100%', minHeight: 0 },
  bodyFill: { flex: 1, minHeight: 0 },
  keyboardFlex: { flex: 1, minHeight: 0 },
  scroll: { flex: 1, minHeight: 0 },
  content: { paddingTop: 16 },
  footerSlot: {
    width: '100%',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
});
