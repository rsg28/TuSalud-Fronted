import { Alert, Platform } from 'react-native';

/**
 * `Alert.alert` en react-native-web es un no-op.
 * En web usamos `window.alert` para que el usuario vea el mensaje.
 */
export function appAlert(title: string, message?: string): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}
