import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';

type Props = {
  numeroCotizacion?: string | null;
  numeroBase?: string | null;
  total?: number;
  onVerBase?: () => void;
  /** Resumen opcional de la base (perfiles / exámenes ya cotizados). */
  resumenBase?: string | null;
};

function formatMonto(value: number): string {
  return `S/ ${value.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function CotizacionComplementariaBanner({
  numeroCotizacion,
  numeroBase,
  total = 0,
  onVerBase,
  resumenBase,
}: Props) {
  const accent = '#ea580c';
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const esAjusteNegativo = Number(total) < 0;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: esAjusteNegativo ? '#fef2f2' : '#fff7ed',
          borderColor: esAjusteNegativo ? '#fecaca' : accent + '55',
          borderLeftColor: esAjusteNegativo ? '#dc2626' : accent,
        },
      ]}
    >
      <View style={styles.head}>
        <View
          style={[
            styles.icon,
            { backgroundColor: (esAjusteNegativo ? '#dc2626' : accent) + '18' },
          ]}
        >
          <Ionicons
            name={esAjusteNegativo ? 'remove-circle-outline' : 'add-circle-outline'}
            size={20}
            color={esAjusteNegativo ? '#dc2626' : accent}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ThemedText
            style={[styles.title, { color: esAjusteNegativo ? '#b91c1c' : '#9a3412' }]}
          >
            {esAjusteNegativo ? 'Cotización complementaria (ajuste)' : 'Cotización complementaria'}
          </ThemedText>
          <ThemedText style={[styles.sub, { color: textMuted }]}>
            {numeroCotizacion ? `${numeroCotizacion} · ` : ''}
            {esAjusteNegativo
              ? 'Descuento o devolución por exámenes no realizados o ausencias.'
              : 'Exámenes o perfiles adicionales sobre la cotización principal.'}
          </ThemedText>
          {numeroBase ? (
            <ThemedText style={[styles.baseRef, { color: textMuted }]}>
              Continuación de la cotización base{' '}
              <ThemedText style={{ color: accent, fontWeight: '800' }}>{numeroBase}</ThemedText>
            </ThemedText>
          ) : null}
          {resumenBase ? (
            <ThemedText style={[styles.resumenBase, { color: textMuted }]} numberOfLines={3}>
              {resumenBase}
            </ThemedText>
          ) : null}
        </View>
        <View style={styles.totalCol}>
          <ThemedText style={[styles.totalLabel, { color: textMuted }]}>Delta</ThemedText>
          <ThemedText
            style={[
              styles.totalValue,
              { color: esAjusteNegativo ? '#dc2626' : textColor },
            ]}
          >
            {formatMonto(Number(total) || 0)}
          </ThemedText>
        </View>
      </View>

      {onVerBase && numeroBase ? (
        <TouchableOpacity
          style={[styles.btnBase, { borderColor: accent + '45', backgroundColor: cardBackground }]}
          onPress={onVerBase}
          activeOpacity={0.85}
        >
          <Ionicons name="document-text-outline" size={16} color={accent} />
          <ThemedText style={[styles.btnBaseText, { color: accent }]}>
            Ver cotización base {numeroBase}
          </ThemedText>
          <Ionicons name="chevron-forward" size={16} color={accent} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 14,
    marginBottom: 12,
    gap: 10,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 14.5, fontWeight: '800' },
  sub: { fontSize: 12.5, lineHeight: 18, marginTop: 4 },
  baseRef: { fontSize: 12, fontWeight: '600', marginTop: 6 },
  resumenBase: { fontSize: 11.5, fontStyle: 'italic', marginTop: 4 },
  totalCol: { alignItems: 'flex-end', gap: 2 },
  totalLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  totalValue: { fontSize: 14, fontWeight: '800' },
  btnBase: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnBaseText: { flex: 1, fontSize: 13, fontWeight: '700' },
});
