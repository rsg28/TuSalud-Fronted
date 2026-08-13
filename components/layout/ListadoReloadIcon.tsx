import { ActivityIndicator, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '@/hooks/use-theme-color';

type Props = {
  onPress: () => void;
  refreshing?: boolean;
  /** Color del icono; por defecto color primario del tema. */
  color?: string;
};

/** Botón compacto (solo icono) para volver a cargar el listado desde el backend. */
export function ListadoReloadIcon({ onPress, refreshing = false, color }: Props) {
  const primaryColor = useThemeColor({}, 'primary');
  const iconColor = color ?? primaryColor;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={refreshing}
      activeOpacity={0.75}
      hitSlop={8}
      accessibilityLabel="Actualizar listado"
      style={styles.btn}
    >
      {refreshing ? (
        <ActivityIndicator size="small" color={iconColor} />
      ) : (
        <Ionicons name="refresh-outline" size={22} color={iconColor} />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
