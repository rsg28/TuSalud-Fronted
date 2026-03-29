import { StyleSheet, View, TouchableOpacity, Animated } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';

export type NotificationType = 'success' | 'error' | 'warning' | 'info';

interface NotificationProps {
  type?: NotificationType;
  message: string;
  subText?: string;
  onClose?: () => void;
  visible?: boolean;
  autoHide?: boolean;
  duration?: number;
}

const typeColors = {
  success: {
    iconBg: '#04e40048',
    iconColor: '#269b24',
    waveColor: '#04e4003a',
    textColor: '#269b24',
  },
  error: {
    iconBg: '#ff444448',
    iconColor: '#cc0000',
    waveColor: '#ff44443a',
    textColor: '#cc0000',
  },
  warning: {
    iconBg: '#ffaa0048',
    iconColor: '#cc8800',
    waveColor: '#ffaa003a',
    textColor: '#cc8800',
  },
  info: {
    iconBg: '#1b9cd948',
    iconColor: '#1b9cd9',
    waveColor: '#1b9cd93a',
    textColor: '#1b9cd9',
  },
};

export function Notification({
  type = 'success',
  message,
  subText,
  onClose,
  visible = true,
  autoHide = false,
  duration = 3000,
}: NotificationProps) {
  const slideAnim = useRef(new Animated.Value(-100)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      // Animación de entrada
      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: 0,
          useNativeDriver: true,
          tension: 50,
          friction: 8,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
      ]).start();

      // Auto ocultar si está habilitado
      if (autoHide && onClose) {
        const timer = setTimeout(() => {
          handleClose();
        }, duration);
        return () => clearTimeout(timer);
      }
    } else {
      handleClose();
    }
  }, [visible, autoHide, duration]);

  const handleClose = () => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: -100,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onClose?.();
    });
  };

  const colors = typeColors[type];
  const iconName = type === 'success' ? 'checkmark-circle' : 
                   type === 'error' ? 'close-circle' :
                   type === 'warning' ? 'warning' : 'information-circle';

  if (!visible) return null;

  return (
    <Animated.View
      style={[
        styles.card,
        {
          transform: [{ translateY: slideAnim }],
          opacity: opacityAnim,
        },
      ]}
    >
      {/* Onda decorativa */}
      <View style={[styles.waveContainer, { backgroundColor: colors.waveColor }]} />

      {/* Contenedor del icono */}
      <View style={[styles.iconContainer, { backgroundColor: colors.iconBg }]}>
        <Ionicons name={iconName} size={17} color={colors.iconColor} />
      </View>

      {/* Contenedor del mensaje */}
      <View style={styles.messageContainer}>
        <ThemedText style={[styles.messageText, { color: colors.textColor }]}>
          {message}
        </ThemedText>
        {subText && (
          <ThemedText style={styles.subText}>{subText}</ThemedText>
        )}
      </View>

      {/* Botón de cerrar */}
      {onClose && (
        <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
          <Ionicons name="close" size={18} color="#555" />
        </TouchableOpacity>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 480,
    minHeight: 80,
    borderRadius: 8,
    padding: 10,
    paddingHorizontal: 15,
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    gap: 15,
  },
  waveContainer: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
    left: -31,
    top: 0,
    opacity: 0.3,
  },
  iconContainer: {
    width: 35,
    height: 35,
    borderRadius: 17.5,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  messageContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 2,
  },
  messageText: {
    fontSize: 17,
    fontWeight: '700',
    margin: 0,
  },
  subText: {
    fontSize: 14,
    color: '#555',
    margin: 0,
  },
  closeButton: {
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 0,
  },
});
