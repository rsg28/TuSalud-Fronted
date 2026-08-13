import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';

export type FeedbackTipo = 'success' | 'error';

type Props = {
  tipo: FeedbackTipo;
  mensaje: string;
  onCerrar?: () => void;
};

export function ActionFeedbackBanner({ tipo, mensaje, onCerrar }: Props) {
  const isOk = tipo === 'success';
  const color = isOk ? '#166534' : '#991b1b';
  const bg = isOk ? '#dcfce7' : '#fee2e2';
  const border = isOk ? '#86efac' : '#fecaca';

  return (
    <View style={[styles.wrap, { backgroundColor: bg, borderColor: border }]}>
      <Ionicons
        name={isOk ? 'checkmark-circle' : 'alert-circle'}
        size={18}
        color={color}
      />
      <ThemedText style={[styles.text, { color }]}>{mensaje}</ThemedText>
      {onCerrar ? (
        <TouchableOpacity onPress={onCerrar} hitSlop={8} accessibilityLabel="Cerrar mensaje">
          <Ionicons name="close" size={16} color={color} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  text: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
});
