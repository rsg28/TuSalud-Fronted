import { Platform, useWindowDimensions } from 'react-native';
import {
  getSafeContentPaddingTop,
  getSafeContentPaddingBottom,
  getFixedButtonBottom,
  BREAKPOINT_DESKTOP,
  maxContentWidth,
  maxContentWidthDesktop,
} from '@/constants/layout';

/**
 * Indica si la app se está ejecutando en la plataforma web (navegador).
 * Útil para condicionar estilos o comportamiento (ej. contenedor con max-width, teclado).
 */
export function useIsWeb(): boolean {
  return Platform.OS === 'web';
}

/**
 * En web: true si el ancho del viewport >= BREAKPOINT_DESKTOP (pantalla tipo PC).
 * En móvil (iOS/Android): siempre false.
 * Útil para aplicar estilos que solo queremos en PC (ej. contenedor más ancho, grids de más columnas).
 */
export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= BREAKPOINT_DESKTOP;
}

/**
 * Devuelve ancho y alto del viewport (reacciona al redimensionar).
 */
export function useWindowSize(): { width: number; height: number } {
  const { width, height } = useWindowDimensions();
  return { width, height };
}

/**
 * Estilo para el contenedor principal en web.
 *
 * - En móvil web (viewport < BREAKPOINT_DESKTOP): centra el contenido y limita el ancho (maxContentWidth),
 *   para que se vea como una app móvil dentro del navegador.
 * - En desktop web (viewport >= BREAKPOINT_DESKTOP): ocupa todo el ancho disponible para que la UI (y la
 *   barra lateral de tabs) lleguen hasta el borde izquierdo de la pantalla.
 * - En iOS/Android devuelve undefined (no aplicar maxWidth).
 */
export function useWebContainerStyle():
  | { maxWidth: number; width: '100%'; alignSelf: 'center'; flex: 1 }
  | { width: '100%'; alignSelf: 'stretch'; flex: 1 }
  | undefined {
  const { width } = useWindowDimensions();
  if (Platform.OS !== 'web') {
    return undefined;
  }
  if (width < BREAKPOINT_DESKTOP) {
    return {
      maxWidth: maxContentWidth,
      width: '100%',
      alignSelf: 'center',
      flex: 1,
    };
  }
  return {
    width: '100%',
    alignSelf: 'stretch',
    flex: 1,
  };
}

/**
 * Padding recomendado para el contenido de pantallas (scroll views).
 * En web usa valores más compactos; en móvil respeta safe area (iOS/Android).
 * Uso: contentContainerStyle={[styles.content, useContentPadding()]}
 */
export function useContentPadding(): {
  paddingTop: number;
  paddingBottom: number;
} {
  return {
    paddingTop: getSafeContentPaddingTop(),
    paddingBottom: getSafeContentPaddingBottom(),
  };
}

/**
 * Posición bottom para botones fijos o FABs (arriba del tab bar).
 */
export function useFixedButtonBottom(): number {
  return getFixedButtonBottom();
}
