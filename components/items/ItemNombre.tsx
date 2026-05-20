/**
 * ItemNombre
 * ----------
 * Componente compartido para mostrar la "etiqueta" de una línea de item en
 * el modelo HÍBRIDO (PERFIL EMO o EXAMEN). Renderiza:
 *   - El nombre principal.
 *   - Un badge con el tipo EMO cuando es un PERFIL.
 *
 * Uso:
 *   <ItemNombre item={it} />
 *   <ItemNombre item={it} numberOfLines={1} />
 */

import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { isPerfil, nombreMostrar, shortTipoEmo } from '@/lib/items';
import type { ItemBase } from '@/lib/items';

export interface ItemNombreProps {
  item: Partial<ItemBase> & {
    tipo_item?: string | null;
    perfil_id?: number | null;
    tipo_emo?: string | null;
    examen_id?: number | null;
    nombre?: string;
    perfil_nombre?: string | null;
    examen_nombre?: string | null;
  };
  numberOfLines?: number;
  style?: object;
  /** Tamaño de la tipografía del nombre. */
  size?: 'sm' | 'md' | 'lg';
  /** Si false, no muestra el badge. */
  showBadge?: boolean;
}

export default function ItemNombre({ item, numberOfLines = 2, style, size = 'md', showBadge = true }: ItemNombreProps) {
  const primaryColor = useThemeColor({}, 'primary');
  const perfil = isPerfil(item);
  const nombre = nombreMostrar({
    tipo_item: (item.tipo_item as 'PERFIL' | 'EXAMEN' | undefined) ?? (item.perfil_id ? 'PERFIL' : 'EXAMEN'),
    perfil_id: item.perfil_id ?? null,
    tipo_emo: (item.tipo_emo as 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null | undefined) ?? null,
    examen_id: item.examen_id ?? null,
    nombre: item.nombre ?? '',
    cantidad: 1,
    precio_base: 0,
    perfil_nombre: item.perfil_nombre ?? null,
    examen_nombre: item.examen_nombre ?? null,
  });

  const fontSize = size === 'lg' ? 16 : size === 'sm' ? 12 : 14;

  return (
    <View style={[styles.row, style]}>
      <ThemedText style={[styles.nombre, { fontSize }]} numberOfLines={numberOfLines}>
        {nombre}
      </ThemedText>
      {perfil && showBadge ? (
        <View style={[styles.badge, { backgroundColor: primaryColor + '14', borderColor: primaryColor + '55' }]}>
          <ThemedText style={[styles.badgeText, { color: primaryColor }]}>
            EMO · {shortTipoEmo(item.tipo_emo)}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  nombre: {
    fontWeight: '600',
    flexShrink: 1,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
  },
  badgeText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
});
