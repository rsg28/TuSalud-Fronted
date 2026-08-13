import {
  Modal,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { BREAKPOINT_DESKTOP } from '@/constants/layout';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';

export type AppDialogVariant = 'info' | 'warning' | 'success' | 'error';

export type AppDialogProps = {
  visible: boolean;
  title: string;
  message: string;
  variant?: AppDialogVariant;
  /** 'alert' = solo OK; 'confirm' = Cancelar + acción principal */
  mode?: 'alert' | 'confirm';
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
  onRequestClose?: () => void;
};

const VARIANT_META: Record<
  AppDialogVariant,
  { icon: keyof typeof Ionicons.glyphMap; bg: string; fg: string }
> = {
  info: { icon: 'information-circle-outline', bg: '#dbeafe', fg: '#1d4ed8' },
  warning: { icon: 'warning-outline', bg: '#fef3c7', fg: '#b45309' },
  success: { icon: 'checkmark-circle-outline', bg: '#dcfce7', fg: '#16a34a' },
  error: { icon: 'alert-circle-outline', bg: '#fee2e2', fg: '#dc2626' },
};

export function AppDialog({
  visible,
  title,
  message,
  variant = 'info',
  mode = 'alert',
  confirmLabel = 'Aceptar',
  cancelLabel = 'Cancelar',
  loading = false,
  onConfirm,
  onCancel,
  onRequestClose,
}: AppDialogProps) {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');

  const { width } = useWindowDimensions();
  const compact = width < BREAKPOINT_DESKTOP;

  const meta = VARIANT_META[variant];
  const isConfirm = mode === 'confirm';
  const canDismiss = !loading;

  const handleClose = () => {
    if (!canDismiss) return;
    onCancel?.();
    onRequestClose?.();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <Pressable style={[styles.overlay, compact && styles.overlayCompact]} onPress={handleClose}>
        <Pressable
          style={[styles.box, compact && styles.boxCompact, { backgroundColor: cardBackground, borderColor: borderSoft }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={[styles.iconWrap, { backgroundColor: meta.bg }]}>
            <Ionicons name={meta.icon} size={28} color={meta.fg} />
          </View>
          <ThemedText style={[styles.title, { color: textColor }]}>{title}</ThemedText>
          <ThemedText style={[styles.message, { color: textMuted }]}>{message}</ThemedText>

          <View style={styles.actions}>
            {isConfirm ? (
              <TouchableOpacity
                style={[styles.btnCancel, { borderColor: borderSoft }]}
                onPress={handleClose}
                disabled={!canDismiss}
                activeOpacity={0.85}
              >
                <ThemedText style={[styles.btnCancelText, { color: textMuted }]}>
                  {cancelLabel}
                </ThemedText>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[
                styles.btnConfirm,
                { backgroundColor: variant === 'error' ? '#dc2626' : primaryColor },
                !isConfirm && styles.btnConfirmFull,
                loading && { opacity: 0.65 },
              ]}
              onPress={onConfirm}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <ThemedText style={styles.btnConfirmText}>{confirmLabel}</ThemedText>
              )}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  overlayCompact: { padding: 16 },
  box: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
  },
  boxCompact: { padding: 20, maxWidth: '100%' },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  btnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCancelText: { fontSize: 14, fontWeight: '700' },
  btnConfirm: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnConfirmFull: { flex: 1 },
  btnConfirmText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
