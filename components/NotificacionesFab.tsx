import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useUser } from '@/contexts/UserContext';
import { useNotificaciones } from '@/hooks/useNotificaciones';

/**
 * Botón flotante con campana + badge de no leídas.
 * - Sondea el contador cada 60s mientras el componente esté montado.
 * - Se oculta automáticamente al estar dentro de la página de notificaciones.
 */
export function NotificacionesFab() {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useUser();
  const { contadorNoLeidas } = useNotificaciones();
  const primaryColor = useThemeColor({}, 'primary');

  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const n = await contadorNoLeidas();
      setCount(n);
    } catch {
      /* silent */
    }
  }, [contadorNoLeidas]);

  useEffect(() => {
    if (!user) return;
    refresh();
    const id = setInterval(refresh, 60000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [user, refresh]);

  // Refresca también al cambiar de pantalla (al volver de /notificaciones por
  // ejemplo, donde el usuario probablemente acaba de marcar mensajes leídos).
  useEffect(() => {
    if (!user) return;
    refresh();
  }, [pathname, user, refresh]);

  if (!user) return null;
  if (pathname?.includes('/notificaciones')) return null;

  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <Pressable
        accessibilityLabel="Notificaciones"
        onPress={() => router.push('/notificaciones')}
        style={({ pressed }) => [
          styles.fab,
          {
            backgroundColor: primaryColor,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <Ionicons name="notifications" size={22} color="#fff" />
        {count > 0 ? (
          <View style={styles.badge}>
            <ThemedText lightColor="#fff" darkColor="#fff" style={styles.badgeText}>
              {count > 99 ? '99+' : count}
            </ThemedText>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 16,
    bottom: Platform.OS === 'ios' ? 96 : 80,
    zIndex: 100,
  },
  fab: {
    width: 52,
    height: 52,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.18,
        shadowRadius: 10,
      },
      android: { elevation: 6 },
      default: {},
    }),
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: '#dc2626',
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  badgeText: { fontSize: 10, fontWeight: '700' },
});
