import { ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import {
  OPCIONES_MODO_VISTA_COTIZACION,
  type ModoVistaCotizacion,
} from '@/lib/cotizacionPreview';

type Props = {
  value: ModoVistaCotizacion;
  onChange: (modo: ModoVistaCotizacion) => void;
  /** Modos que no deben mostrarse (p. ej. PERSONAS en complementaria). */
  excludeModes?: ModoVistaCotizacion[];
};

export function CotizacionVistaModoChips({ value, onChange, excludeModes }: Props) {
  const primaryColor = useThemeColor({}, 'primary');

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {OPCIONES_MODO_VISTA_COTIZACION.filter(
        (opt) => !excludeModes?.includes(opt.value)
      ).map((opt) => {
        const on = value === opt.value;
        return (
          <TouchableOpacity
            key={opt.value}
            style={[
              styles.chip,
              {
                backgroundColor: on ? primaryColor : 'transparent',
                borderColor: on ? primaryColor : primaryColor + '40',
              },
            ]}
            onPress={() => onChange(opt.value)}
            activeOpacity={0.85}
          >
            <Ionicons
              name={opt.icon as keyof typeof Ionicons.glyphMap}
              size={14}
              color={on ? '#fff' : primaryColor}
            />
            <ThemedText style={[styles.chipText, { color: on ? '#fff' : primaryColor }]}>
              {opt.label}
            </ThemedText>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 2, paddingHorizontal: 2, marginBottom: 12 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  chipText: { fontSize: 13, fontWeight: '700' },
});
