import type { ReactNode } from 'react';
import { StyleSheet, View, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { ThemedView } from '@/components/themed-view';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { TAB_CANVAS_GRADIENT_LIGHT, TAB_SCENE_BACKGROUND_DARK } from '@/constants/layout';

import { TUSALUD_SHELL_MAX_WIDTH } from './TuSaludScreenShell';

type TuSaludTabScaffoldProps = {
  children: ReactNode;
  maxContentWidth?: number;
  /**
   * Web escritorio: el contenido usa todo el ancho del área principal (hasta el borde derecho),
   * sin columna centrada `maxContentWidth`. Útil para Perfil u otras vistas que deben “respirar” en PC.
   */
  fullWidthDesktop?: boolean;
};

/**
 * Contenedor de pestañas: lienzo **neutro** (gris muy suave en claro), distinto del stack con gradiente azulado.
 * Centra el ancho en escritorio web. No incluye barra de título propia.
 */
export function TuSaludTabScaffold({
  children,
  maxContentWidth = TUSALUD_SHELL_MAX_WIDTH,
  fullWidthDesktop = false,
}: TuSaludTabScaffoldProps) {
  const colorScheme = useColorScheme() ?? 'light';
  const isDesktop = useIsDesktop();

  const desktopConstrain =
    isDesktop && !fullWidthDesktop
      ? ({ width: '100%' as const, maxWidth: maxContentWidth, alignSelf: 'center' as const })
      : null;

  const isDark = colorScheme === 'dark';

  return (
    <ThemedView
      style={styles.container}
      lightColor={isDark ? undefined : 'transparent'}
      darkColor={isDark ? 'transparent' : undefined}
    >
      <View style={styles.pageColumn}>
        {isDark ? (
          <LinearGradient
            colors={[TAB_SCENE_BACKGROUND_DARK, '#161e2e', TAB_SCENE_BACKGROUND_DARK]}
            locations={[0, 0.55, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
        ) : (
          <>
            <LinearGradient
              colors={[...TAB_CANVAS_GRADIENT_LIGHT]}
              locations={[0, 0.5, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFillObject}
              pointerEvents="none"
            />
            {Platform.OS === 'web' ? (
              <View style={styles.tabCanvasTopHairline} pointerEvents="none" />
            ) : null}
          </>
        )}
        <View style={[styles.inner, desktopConstrain]}>{children}</View>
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
  /** En web, separación muy sutil respecto al chrome del navegador (sin color azul). */
  tabCanvasTopHairline: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(0,0,0,0.04)',
  },
  inner: { flex: 1, width: '100%' },
});
