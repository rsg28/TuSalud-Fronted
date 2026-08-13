import { useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Modal,
  Pressable,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';

export const PERFILES_OCULTOS_INFO_MSG =
  'El sistema no inventa perfiles: solo muestra lo que el PDF deja leer. En algunos archivos, parte del contenido queda oculto (texto blanco sobre blanco) o fuera de vista hasta hacer scroll en la tabla. Si falta algo en la vista, verifique el PDF original.';

/** Icono (i) que abre un diálogo con la ayuda (no se recorta por toolbars ni scroll). */
export function PerfilesOcultosInfoBubble({ color }: { color: string }) {
  const [open, setOpen] = useState(false);
  const cardBg = useThemeColor({}, 'cardBackground');
  const border = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textMuted = useThemeColor({ light: '#475569', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        accessibilityLabel="Información sobre perfiles ocultos en el archivo"
        activeOpacity={0.7}
        style={styles.trigger}
      >
        <Ionicons name="information-circle-outline" size={17} color={color} />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable
            style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <View style={[styles.iconBubble, { backgroundColor: color + '18' }]}>
                  <Ionicons name="eye-off-outline" size={20} color={color} />
                </View>
                <ThemedText style={styles.title}>Algunos perfiles pueden quedar ocultos</ThemedText>
              </View>
              <TouchableOpacity onPress={() => setOpen(false)} hitSlop={8} activeOpacity={0.7}>
                <Ionicons name="close" size={22} color={textMuted} />
              </TouchableOpacity>
            </View>

            <View style={[styles.bodyBox, { borderColor: border, backgroundColor: surfaceSubtle }]}>
              <ThemedText style={[styles.bodyText, { color: textMuted }]}>
                {PERFILES_OCULTOS_INFO_MSG}
              </ThemedText>
            </View>

            <TouchableOpacity
              style={[styles.btnOk, { backgroundColor: color }]}
              onPress={() => setOpen(false)}
              activeOpacity={0.85}
            >
              <ThemedText style={styles.btnOkText}>Entendido</ThemedText>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { zIndex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    ...Platform.select({
      web: { boxShadow: '0 12px 40px rgba(15, 23, 42, 0.22)' } as object,
      default: {},
    }),
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 12,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  iconBubble: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: '800', flex: 1, lineHeight: 22 },
  bodyBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  bodyText: { fontSize: 14, lineHeight: 21 },
  btnOk: {
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnOkText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
