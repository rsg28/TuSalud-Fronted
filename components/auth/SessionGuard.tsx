import { useEffect } from 'react';
import { Alert, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useUser } from '@/contexts/UserContext';
import { registerSessionReplacedHandler } from '@/lib/sessionGuard';
import { storage } from '@/services/storage';

const DEFAULT_MESSAGE =
  'Tu sesión se cerró porque la cuenta inició sesión en otro dispositivo o navegador.';

/**
 * Escucha respuestas SESSION_REPLACED de la API y cierra la sesión local.
 */
export function SessionGuard() {
  const { setUser } = useUser();
  const router = useRouter();

  useEffect(() => {
    registerSessionReplacedHandler(async (message) => {
      await storage.removeToken();
      setUser(null);
      const text = message?.trim() || DEFAULT_MESSAGE;
      if (Platform.OS === 'web') {
        window.alert(text);
      } else {
        Alert.alert('Sesión cerrada', text);
      }
      router.replace('/login');
    });
    return () => registerSessionReplacedHandler(null);
  }, [setUser, router]);

  return null;
}
