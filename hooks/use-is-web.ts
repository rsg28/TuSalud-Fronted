import { useState, useEffect } from 'react';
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
 * En web asumimos desktop en el primer frame para que la primera pintada no se vea apretada;
 * luego useEffect corrige si el viewport es realmente móvil.
 */
export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (Platform.OS !== 'web') return false;
    return true;
  });

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const update = () => {
      if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
        setIsDesktop(window.innerWidth >= BREAKPOINT_DESKTOP);
      }
    };
    update();
    requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
      setIsDesktop(window.innerWidth >= BREAKPOINT_DESKTOP);
    } else {
      setIsDesktop(width >= BREAKPOINT_DESKTOP);
    }
  }, [width]);

  if (Platform.OS !== 'web') return false;
  return isDesktop;
}

/** Vista estrecha o app nativa (no layout desktop en web). */
export function useCompactScreen(): boolean {
  return !useIsDesktop();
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
  const [effectiveWidth, setEffectiveWidth] = useState<number>(() => {
    if (Platform.OS !== 'web') return width;
    return BREAKPOINT_DESKTOP;
  });

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const update = () => {
      if (typeof window !== 'undefined') {
        setEffectiveWidth(window.innerWidth);
      }
    };
    update();
    requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    setEffectiveWidth(
      typeof window !== 'undefined' ? window.innerWidth : width
    );
  }, [width]);

  if (Platform.OS !== 'web') {
    return undefined;
  }
  if (effectiveWidth < BREAKPOINT_DESKTOP) {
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
