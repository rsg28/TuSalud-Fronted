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

export const TUSALUD_SHELL_MAX_WIDTH = 1000;

export type TuSaludScreenShellProps = {
  title?: string;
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

  const scrollBody = scroll ? (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 32 + scrollBottomInset },
        contentContainerStyle,
      ]}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      keyboardShouldPersistTaps="handled"
      {...scrollViewProps}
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
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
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
            colorScheme === 'light' && styles.headerShadowLight,
          ]}
        >
          <View style={[styles.headerInnerRow, desktopConstrain]}>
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
              <ThemedText type="title" style={styles.title} numberOfLines={2}>
                {title}
              </ThemedText>
            ) : (
              <View style={styles.titleFlex} />
            )}
            {headerRight != null ? <View style={styles.headerRightSlot}>{headerRight}</View> : null}
          </View>
          {headerSubtitle != null ? (
            <View style={[styles.headerSubtitleWrap, desktopConstrain]}>{headerSubtitle}</View>
          ) : null}
        </LinearGradient>

        <View style={[styles.scrollAreaWrap, desktopConstrain, footer != null && styles.scrollAreaColumn]}>
          {bodyWrapped}
          {footer}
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
  },
  headerBleed: {
    width: '100%',
    alignSelf: 'stretch',
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  headerInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    width: '100%',
    maxWidth: '100%',
  },
  headerSubtitleWrap: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    paddingTop: 0,
    maxWidth: '100%',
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
  titleFlex: { flex: 1, minWidth: 0, minHeight: 44 },
  headerRightSlot: { flexShrink: 0, marginLeft: 8 },
  headerShadowLight: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 5,
  },
  scrollAreaWrap: { flex: 1, width: '100%' },
  scrollAreaColumn: { flexDirection: 'column' },
  nonScrollBody: { flex: 1, width: '100%', minHeight: 0 },
  bodyFill: { flex: 1, minHeight: 0 },
  keyboardFlex: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 32, paddingTop: 16 },
});
