import { StyleSheet, View, TouchableOpacity, Platform, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { Pedido } from '@/hooks/usePedidos';
import { getEstadoVisualPedido, getLabelEstadoPedido } from '@/utils/estadoPedido';

export function getEstadoColorsPedido(
  estado: string,
  primary: string,
  isDark: boolean
): { fg: string; bg: string; dot: string } {
  if (estado === 'CANCELADO') {
    return { bg: isDark ? '#1f2937' : '#e5e7eb', fg: isDark ? '#cbd5e1' : '#475569', dot: '#94a3b8' };
  }
  if (estado === 'COTIZACION_RECHAZADA') {
    return { bg: isDark ? '#3b0f12' : '#fee2e2', fg: '#dc2626', dot: '#dc2626' };
  }
  if (estado === 'COMPLETADO') {
    return { bg: isDark ? '#0b3320' : '#dcfce7', fg: '#16a34a', dot: '#16a34a' };
  }
  if (estado === 'FACTURADO') {
    return { bg: isDark ? '#0d2538' : '#dbeafe', fg: '#1d4ed8', dot: '#3b82f6' };
  }
  if (estado === 'FALTA_PAGO_FACTURA') {
    return { bg: isDark ? '#3a1e07' : '#ffedd5', fg: '#9a3412', dot: '#ea580c' };
  }
  if (estado === 'COTIZACION_APROBADA') {
    return { bg: isDark ? '#0d2538' : '#dbeafe', fg: '#1d4ed8', dot: '#3b82f6' };
  }
  if (estado === 'FALTA_APROBAR_COTIZACION') {
    return { bg: isDark ? '#2a1d4a' : '#ede9fe', fg: '#5b21b6', dot: '#8b5cf6' };
  }
  if (
    estado === 'PENDIENTE' ||
    estado === 'ESPERA_COTIZACION' ||
    estado === 'LISTO_PARA_COTIZACION'
  ) {
    return { bg: isDark ? '#3b2a0c' : '#fef3c7', fg: '#b45309', dot: '#f59e0b' };
  }
  return { bg: primary + (isDark ? '33' : '18'), fg: primary, dot: primary };
}

function formatFechaHora(iso?: string | null): string | null {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const fecha = d.toLocaleDateString('es-PE', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
    });
    const hora = d.toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${fecha} · ${hora}`;
  } catch {
    return null;
  }
}

/**
 * Devuelve true si `iso` viene del campo DATE (sin hora) `pedidos.fecha_creacion`.
 * Detectamos eso porque solo es `YYYY-MM-DD` o ese mismo string seguido de hora
 * `00:00:00`. En esos casos preferimos no mostrar hora ficticia.
 */
function esFechaSoloDia(iso?: string | null): boolean {
  if (!iso) return true;
  return /^\d{4}-\d{2}-\d{2}(T00:00:00(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(iso);
}

/** Formatea solo la fecha (sin hora) preservando la zona local del usuario. */
function formatSoloFecha(iso?: string | null): string | null {
  if (!iso) return null;
  // Parsear YYYY-MM-DD como fecha local (no UTC) para que un pedido del 27/05
  // no se vea como 26/05 en zonas horarias al oeste de UTC.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const [, yyyy, mm, dd] = m;
  const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('es-PE', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function empresaNombre(p: Pedido): string {
  return p.empresa_nombre ?? (p as { cliente_nombre?: string }).cliente_nombre ?? '—';
}

export type PedidoListCardProps = {
  pedido: Pedido;
  variant: 'vendedor' | 'cliente' | 'manager';
  onOpen: () => void;
  onDelete?: () => void;
  highlight?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
};

export function PedidoListCard({
  pedido: p,
  variant,
  onOpen,
  onDelete,
  highlight = false,
  onLayout,
}: PedidoListCardProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const accentColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'background');
  const borderSoft = useThemeColor({}, 'border');
  const textMuted = useThemeColor({}, 'textMuted');

  const estadoColors = getEstadoColorsPedido(
    getEstadoVisualPedido(p),
    accentColor,
    isDark
  );
  const empresa = empresaNombre(p);
  // Para la hora preferimos `ultima_actividad_at` (timestamp real del último cambio
  // en historial_pedido). Si no viene, caemos a `fecha_creacion`; pero como esa
  // columna es DATE (sin hora), evitamos formatearla con `new Date()` porque
  // arrastra el offset UTC y muestra horas falsas (p.ej. 17:00). En ese caso
  // mostramos solo la fecha.
  const fechaHora = p.ultima_actividad_at && !esFechaSoloDia(p.ultima_actividad_at)
    ? formatFechaHora(p.ultima_actividad_at)
    : esFechaSoloDia(p.fecha_creacion)
      ? formatSoloFecha(p.fecha_creacion)
      : formatFechaHora(p.fecha_creacion);
  const empleados = p.total_empleados ?? 0;
  const estadoLabel = getLabelEstadoPedido(p, { paraCliente: variant === 'cliente' });
  const isHighlight = highlight;

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.card,
        {
          backgroundColor: cardBackground,
          borderColor: isHighlight ? accentColor + '70' : borderSoft,
          borderLeftColor: estadoColors.dot,
        },
      ]}
    >
      {isHighlight && (
        <View
          pointerEvents="none"
          style={[styles.highlightOverlay, { backgroundColor: accentColor + '10' }]}
        />
      )}

      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderLeft}>
          <ThemedText style={[styles.cardNumero, { color: accentColor }]} numberOfLines={1}>
            {p.numero_pedido}
          </ThemedText>
          <View style={styles.cardMetaRow}>
            <Ionicons name="business-outline" size={12} color={textMuted as string} />
            <ThemedText style={[styles.cardMetaTxt, { color: textMuted }]} numberOfLines={1}>
              {empresa}
            </ThemedText>
          </View>
          {p.sede_nombre ? (
            <View style={styles.cardMetaRow}>
              <Ionicons name="location-outline" size={12} color={textMuted as string} />
              <ThemedText style={[styles.cardMetaTxt, { color: textMuted }]} numberOfLines={1}>
                {p.sede_nombre}
              </ThemedText>
            </View>
          ) : null}
        </View>

        <View style={[styles.estadoPill, { backgroundColor: estadoColors.bg }]}>
          <View style={[styles.estadoDot, { backgroundColor: estadoColors.dot }]} />
          <ThemedText style={[styles.estadoPillText, { color: estadoColors.fg }]} numberOfLines={1}>
            {estadoLabel}
          </ThemedText>
        </View>
      </View>

      <View style={[styles.cardFooter, { borderTopColor: borderSoft }]}>
        <View style={styles.cardFooterMetaRow}>
          <View style={styles.footerMetaItem}>
            <Ionicons name="people-outline" size={14} color={textMuted as string} />
            <ThemedText style={[styles.footerMetaText, { color: textMuted }]}>
              {empleados} {empleados === 1 ? 'empleado' : 'empleados'}
            </ThemedText>
          </View>
          {fechaHora ? (
            <View style={styles.footerMetaItem}>
              <Ionicons name="time-outline" size={14} color={textMuted as string} />
              <ThemedText style={[styles.footerMetaText, { color: textMuted }]}>{fechaHora}</ThemedText>
            </View>
          ) : null}
        </View>

        <View style={styles.cardActions}>
          <TouchableOpacity
            style={[styles.cardBtn, { backgroundColor: accentColor + '18' }]}
            onPress={onOpen}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            activeOpacity={0.7}
            accessibilityLabel="Abrir pedido"
          >
            <Ionicons name="open-outline" size={20} color={accentColor} />
          </TouchableOpacity>
          {variant === 'vendedor' && onDelete && p.estado !== 'CANCELADO' ? (
            <TouchableOpacity
              style={[styles.cardBtn, { backgroundColor: '#dc262618' }]}
              onPress={onDelete}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              activeOpacity={0.7}
              accessibilityLabel="Cancelar pedido"
            >
              <Ionicons name="trash-outline" size={20} color="#dc2626" />
            </TouchableOpacity>
          ) : null}
          {variant === 'manager' && onDelete && p.estado === 'CANCELADO' ? (
            <TouchableOpacity
              style={[styles.cardBtn, { backgroundColor: '#dc262618' }]}
              onPress={onDelete}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              activeOpacity={0.7}
              accessibilityLabel="Eliminar pedido de la base de datos"
            >
              <Ionicons name="trash-outline" size={20} color="#dc2626" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 5,
    padding: 16,
    position: 'relative',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: { elevation: 2 },
      default: {},
    }),
  },
  highlightOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  cardHeaderLeft: { flex: 1, minWidth: 0, gap: 4 },
  cardNumero: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardMetaTxt: { fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
  estadoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    maxWidth: 200,
  },
  estadoDot: { width: 7, height: 7, borderRadius: 4 },
  estadoPillText: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.2 },
  cardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  cardFooterMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  footerMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  footerMetaText: { fontSize: 12.5, fontWeight: '600' },
  cardActions: { flexDirection: 'row', gap: 8, flexShrink: 0 },
  cardBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
