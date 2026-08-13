import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';

/** Ancho estándar de la columna «Precio base» en tablas de cotización. */
export const COL_PRECIO_BASE_WIDTH = 108;
const ICON_SLOT = 18;

export function estadoIconoPrecioBd(precioActual: number, precioBase: number, colorOk: string) {
  const sinBd = precioBase <= 0;
  const es20MasBarato = !sinBd && precioActual <= precioBase * 0.8;
  const variacionMayor20 = !sinBd && (precioActual - precioBase) / precioBase > 0.2;
  const esDiferenteAlBase = !sinBd && Math.abs(precioActual - precioBase) > 0.001;
  const icono: 'warning' | 'information-circle-outline' =
    sinBd || es20MasBarato || esDiferenteAlBase ? 'warning' : 'information-circle-outline';
  const colorIcono = sinBd
    ? '#b45309'
    : es20MasBarato
      ? '#c53030'
      : esDiferenteAlBase
        ? '#cc8800'
        : colorOk;
  return { sinBd, es20MasBarato, variacionMayor20, esDiferenteAlBase, icono, colorIcono };
}

type ValorProps = {
  precioBase: number;
  accent?: string;
  compact?: boolean;
  /** Si true (default), muestra el icono de aviso junto a «Sin BD». */
  mostrarAvisoSinBd?: boolean;
  /**
   * Precio cotizado: si se pasa, el icono de variación vive siempre en esta
   * columna (alineado a la derecha), no junto al input de precio.
   */
  precioActual?: number;
};

/** Celda de solo lectura con el precio base de BD (+ icono fijo a la derecha). */
export function ValorPrecioBase({
  precioBase,
  accent,
  compact,
  mostrarAvisoSinBd = true,
  precioActual,
}: ValorProps) {
  const hasVariacion = precioActual != null && Number.isFinite(precioActual);
  const estado = hasVariacion
    ? estadoIconoPrecioBd(Number(precioActual), precioBase, accent ?? '#64748b')
    : precioBase <= 0
      ? { sinBd: true, icono: 'warning' as const, colorIcono: '#b45309' }
      : null;

  const mostrarIcono =
    estado != null &&
    (estado.sinBd ? mostrarAvisoSinBd : hasVariacion && estado.icono === 'warning');

  const texto =
    precioBase > 0 ? (
      <ThemedText
        style={[
          styles.valor,
          compact && styles.valorCompact,
          accent ? { color: accent } : null,
        ]}
        numberOfLines={1}
      >
        {precioBase.toFixed(2)}
      </ThemedText>
    ) : (
      <ThemedText style={[styles.sinBd, compact && styles.valorCompact]} numberOfLines={1}>
        Sin BD
      </ThemedText>
    );

  return (
    <View style={[styles.celdaRow, compact && styles.celdaRowCompact]}>
      <View style={styles.textoSlot}>{texto}</View>
      <View style={styles.iconSlot}>
        {mostrarIcono && estado ? (
          <Ionicons
            name={estado.icono}
            size={compact ? 13 : 14}
            color={estado.colorIcono}
          />
        ) : null}
      </View>
    </View>
  );
}

type HeaderProps = {
  accent?: string;
  label?: string;
};

export function HeaderPrecioBase({ accent, label = 'P. base' }: HeaderProps) {
  return (
    <View style={styles.colPrecioBase}>
      <ThemedText
        style={[
          styles.header,
          styles.headerRight,
          accent ? { color: accent } : null,
        ]}
      >
        {label}
      </ThemedText>
    </View>
  );
}

type IconoVariacionProps = {
  icono: 'warning' | 'information-circle-outline';
  colorIcono: string;
  size?: number;
};

/** Indicador visual de variación respecto al precio base (sin interacción). */
export function IconoVariacionPrecio({ icono, colorIcono, size = 14 }: IconoVariacionProps) {
  return <Ionicons name={icono} size={size} color={colorIcono} />;
}

export function CeldaPrecioBase({
  precioBase,
  accent,
  compact,
  mostrarAvisoSinBd,
  precioActual,
}: ValorProps) {
  const content = (
    <ValorPrecioBase
      precioBase={precioBase}
      accent={accent}
      compact={compact}
      mostrarAvisoSinBd={mostrarAvisoSinBd}
      precioActual={precioActual}
    />
  );
  if (compact) return content;
  return <View style={styles.colPrecioBase}>{content}</View>;
}

const styles = StyleSheet.create({
  colPrecioBase: {
    width: COL_PRECIO_BASE_WIDTH,
    minWidth: COL_PRECIO_BASE_WIDTH,
    flexShrink: 0,
    alignItems: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  header: { fontSize: 11, fontWeight: '700' },
  headerRight: { textAlign: 'right', paddingRight: ICON_SLOT + 2 },
  celdaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    width: '100%',
    gap: 2,
  },
  celdaRowCompact: {
    minWidth: COL_PRECIO_BASE_WIDTH - 8,
  },
  textoSlot: {
    flex: 1,
    alignItems: 'flex-end',
    justifyContent: 'center',
    minWidth: 0,
  },
  iconSlot: {
    width: ICON_SLOT,
    minWidth: ICON_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valor: { fontSize: 13, fontWeight: '600', textAlign: 'right' },
  valorCompact: { fontSize: 12 },
  sinBd: { fontSize: 11, fontWeight: '700', color: '#b45309', textAlign: 'right' },
});
