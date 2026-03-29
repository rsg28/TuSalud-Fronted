/**
 * Constantes de layout para web vs m?vil.
 * Usar para que la app se vea bien tanto en app (iOS/Android) como en navegador (web).
 * En PC (viewport ancho) se usa maxContentWidthDesktop para que el contenido no quede tan estrecho.
 */
import { Platform } from 'react-native';

export const isWeb = Platform.OS === 'web';

/**
 * Pestañas (tabs): lienzo neutro, sin el gradiente azulado de las pantallas stack.
 * Las tarjetas blancas destacan sobre este fondo; el stack sigue con tono "agua" en TuSaludScreenShell.
 */
export const TAB_CANVAS_GRADIENT_LIGHT = ['#fafafa', '#f4f4f5', '#f2f3f5'] as const;

/** Fondo de la escena de navegación (tabs) en claro — coherente con el centro del gradiente. */
export const TAB_SCENE_BACKGROUND_LIGHT = '#f3f4f6';

/** Barra inferior de tabs en claro: blanca, separada del lienzo con un borde fino. */
export const TAB_BAR_BACKGROUND_LIGHT = '#ffffff';
export const TAB_BAR_BORDER_LIGHT = '#e4e4e8';

/** Pestañas en modo oscuro: escena y barra ligeramente distintas para dar profundidad. */
export const TAB_SCENE_BACKGROUND_DARK = '#1e293b';
export const TAB_BAR_BACKGROUND_DARK = '#0f172a';
export const TAB_BAR_BORDER_DARK = '#334155';

/** Ancho m?ximo del contenido en web - vista m?vil o ventana estrecha (px). */
export const maxContentWidth = 720;

/** Ancho m?ximo del contenido en web cuando la ventana es ancha (PC). */
export const maxContentWidthDesktop = 960;

/** Ancho m?nimo del viewport para considerar "desktop" (solo afecta estilos en web). */
export const BREAKPOINT_DESKTOP = 768;

/** Padding horizontal del contenido en web cuando est? centrado. */
export const contentPaddingWeb = 24;

/**
 * Padding superior recomendado para el contenido de pantallas (debajo del header/status).
 * En web usa valores m?s compactos; en m?vil respeta safe area (iOS vs Android).
 */
export function getSafeContentPaddingTop(): number {
  if (isWeb) return 24;
  return Platform.OS === 'ios' ? 56 : 48;
}

/**
 * Padding inferior recomendado para scroll views (arriba del tab bar o botones).
 * En web usa valores m?s compactos.
 */
export function getSafeContentPaddingBottom(): number {
  if (isWeb) return 24;
  return Platform.OS === 'ios' ? 36 : 24;
}

/**
 * Posici?n bottom para FABs o botones fijos (arriba del tab bar).
 * En web el tab bar puede ser distinto; usar valor m?s bajo.
 */
export function getFixedButtonBottom(): number {
  if (isWeb) return 24;
  return Platform.OS === 'ios' ? 100 : 90;
}

/** Objeto con estilos de contenedor para web (maxWidth m?vil, centrado). En PC usar useWebContainerStyle() para maxWidth mayor. */
export const webContainerStyle = isWeb
  ? { maxWidth: maxContentWidth, width: '100%' as const, alignSelf: 'center' as const }
  : undefined;

/**
 * Uso en pantallas: para paddings adaptativos (web vs m?vil), importar
 * useContentPadding() y useFixedButtonBottom() desde @/hooks/use-is-web
 * y aplicarlos en header/footer/snackbar en lugar de Platform.OS === 'ios' ? 56 : 48.
 *
 * Para adaptar una pantalla solo en PC (ej. m?s columnas en un grid): usar
 * useIsDesktop() desde @/hooks/use-is-web; si es true, aplicar estilos m?s anchos
 * (ej. width: '32%' en tarjetas para 3 columnas). El contenedor ra?z ya usa
 * maxContentWidthDesktop en web cuando el viewport >= BREAKPOINT_DESKTOP.
 */
