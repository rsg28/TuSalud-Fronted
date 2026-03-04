/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 *
 * Layout web vs móvil: usar constants/layout.ts (isWeb, maxContentWidth, getSafeContentPaddingTop/Bottom)
 * y hooks/use-is-web.ts (useIsWeb, useContentPadding, useFixedButtonBottom) para paddings y contenedores.
 */

import { Platform } from 'react-native';

// Colores principales del logo TuSalud
const primaryBlue = '#1b9cd9';      // Azul cielo del logo
const accentYellow = '#d8da00';    // Amarillo lima del logo

// Paleta de colores claros basada en el logo
const veryLightBlue = '#ffffff';   // Blanco puro para fondos
const lightBlue = '#cce8fc';       // Azul claro suave
const softBlue = '#7dd3fc';        // Azul pastel suave
const lightYellow = '#fefce8';    // Amarillo muy claro para fondos (basado en #d8da00)
const softYellow = '#fef9c3';     // Amarillo pastel suave
const white = '#ffffff';           // Blanco puro

// Colores neutros claros y suaves
const offWhite = '#ffffff';        // Blanco puro
const lightGray = '#f8fafc';      // Gris muy claro casi blanco
const mediumGray = '#cbd5e1';    // Gris medio claro
const softBorder = '#e2e8f0';     // Borde muy claro

const tintColorLight = primaryBlue;
const tintColorDark = softBlue; // Azul claro para modo oscuro

export const Colors = {
  light: {
    text: '#334155',                // Gris suave pero legible
    background: veryLightBlue,      // Blanco puro (#ffffff)
    tint: tintColorLight,            // Azul principal del logo
    icon: '#94a3b8',                // Gris medio claro
    tabIconDefault: '#cbd5e1',      // Gris claro suave
    tabIconSelected: tintColorLight,
    accent: accentYellow,           // Amarillo lima del logo para acentos
    primary: primaryBlue,           // Azul principal del logo
    secondary: accentYellow,        // Amarillo secundario del logo
    border: '#d1d5db',             // Borde claro
    cardBackground: white,          // Blanco puro para tarjetas
    surface: veryLightBlue,         // Superficie azul muy claro
    surfaceAlt: lightYellow,       // Superficie alternativa amarilla muy clara
  },
  dark: {
    text: '#f9fafb',                // Casi blanco para buen contraste
    background: '#1e293b',          // Azul oscuro suave
    tint: tintColorDark,            // Azul claro suave para modo oscuro
    icon: '#94a3b8',
    tabIconDefault: '#94a3b8',
    tabIconSelected: tintColorDark,
    accent: '#f0f200',             // Amarillo claro para modo oscuro
    primary: '#7dd3fc',            // Azul claro para modo oscuro
    secondary: '#f0f200',           // Amarillo claro para modo oscuro
    border: '#334155',              // Borde oscuro suave
    cardBackground: '#273548',      // Fondo de tarjetas oscuro suave
    surface: '#1e3a5f',            // Superficie azul oscuro
    surfaceAlt: '#3d3d1e',         // Superficie alternativa oscura
  },
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
