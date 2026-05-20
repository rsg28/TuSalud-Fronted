import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useThemeColor } from '@/hooks/use-theme-color';

/** Ancho máximo del bloque de vista previa (tablas Excel anchas). Alinear con `TuSaludScreenShell` en las pantallas de importación. */
export const IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH = 1200;

type Props = {
  children: ReactNode;
  /** Por defecto coincide con el shell de «Revisar archivo». */
  maxContentWidth?: number;
};

/**
 * Contenedor centrado (escritorio) y tarjeta con acento primario para pantallas «Revisar archivo importado».
 */
export function ImportArchivoPreviewContentChrome({
  children,
  maxContentWidth = IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH,
}: Props) {
  const colorScheme = useColorScheme() ?? 'light';
  const border = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const cardBg = useThemeColor({}, 'cardBackground');
  const primary = useThemeColor({}, 'primary');

  return (
    <View style={[styles.outer, { maxWidth: maxContentWidth }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: cardBg, borderColor: border, borderLeftColor: primary },
          colorScheme === 'light' ? styles.cardShadowLight : styles.cardShadowDark,
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
    overflow: 'hidden',
    paddingHorizontal: 16,
    paddingVertical: 18,
  },
  cardShadowLight: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
    elevation: 6,
  },
  cardShadowDark: {
    elevation: 2,
  },
  footerInner: {
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 4,
  },
});

type FooterSlotProps = {
  children: ReactNode;
  maxContentWidth?: number;
};

/** Centra el CTA del pie en el mismo ancho que la tarjeta de vista previa. */
export function ImportArchivoPreviewFooterSlot({
  children,
  maxContentWidth = IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH,
}: FooterSlotProps) {
  return <View style={[styles.footerInner, { maxWidth: maxContentWidth }]}>{children}</View>;
}
