import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, StyleSheet, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { Colors } from '@/constants/theme';
import { useWebContainerStyle } from '@/hooks/use-is-web';
import { UserProvider } from '@/contexts/UserContext';
import { VentasProvider } from '@/contexts/VentasContext';
import { SessionGuard } from '@/components/auth/SessionGuard';

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const backgroundColor = Colors.light.background;
  const webContainerStyle = useWebContainerStyle();

  const customTheme = {
    ...DefaultTheme,
    colors: {
      ...DefaultTheme.colors,
      background: backgroundColor,
      card: backgroundColor,
    },
  };
  const darkCustomTheme = {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      background: backgroundColor,
      card: backgroundColor,
    },
  };

  return (
    <SafeAreaProvider>
    <UserProvider>
      <SessionGuard />
      <VentasProvider>
      <View style={[styles.container, styles.containerWeb, { backgroundColor }]}>
        <View style={[styles.contentWrapper, webContainerStyle]}>
        <ThemeProvider value={customTheme}>
          <Stack
          screenOptions={{
            headerShown: false,
            animation: 'slide_from_right',
            animationDuration: 300,
            gestureEnabled: true,
            gestureDirection: 'horizontal',
            contentStyle: {
              backgroundColor: backgroundColor,
            },
          }}
        >
          <Stack.Screen 
            name="welcome" 
            options={{ 
              headerShown: false,
              contentStyle: {
                backgroundColor: backgroundColor,
              },
            }} 
          />
          <Stack.Screen 
            name="login" 
            options={{ 
              headerShown: false,
              animation: 'none',
              gestureEnabled: false,
              contentStyle: {
                backgroundColor: backgroundColor,
              },
            }} 
          />
          <Stack.Screen 
            name="loading" 
            options={{ 
              headerShown: false,
              animation: 'fade',
              animationDuration: 200,
              gestureEnabled: false,
              contentStyle: {
                backgroundColor: backgroundColor,
              },
            }} 
          />
          <Stack.Screen 
            name="(tabs)" 
            options={{ 
              headerShown: false,
              animation: 'none',
              gestureEnabled: false,
              contentStyle: {
                backgroundColor: backgroundColor,
              },
            }} 
          />
        <Stack.Screen name="nuevo-pedido" options={{ headerShown: false, title: 'Nuevo pedido' }} />
        <Stack.Screen name="editar-pedido" options={{ headerShown: false, title: 'Pedido' }} />
        <Stack.Screen name="importar-empleados-pedido" options={{ headerShown: false, title: 'Importar empleados' }} />
        <Stack.Screen
          name="diagnosticos-importacion"
          options={{ title: 'Importación y validación', presentation: 'modal' }}
        />
        <Stack.Screen name="detalle-pedido" options={{ title: 'Detalle Pedido' }} />
        <Stack.Screen name="pacientes-examenes-pedido" options={{ title: 'Trabajadores y exámenes' }} />
        <Stack.Screen name="nueva-cotizacion" options={{ headerShown: false, title: 'Nueva cotización' }} />
        <Stack.Screen
          name="borradores-cotizacion"
          options={{ headerShown: false, title: 'Propuestas de cotización' }}
        />
        <Stack.Screen name="borrador-cotizacion" options={{ headerShown: false, title: 'Propuesta de cotización' }} />
        <Stack.Screen
          name="previsualizar-importacion-cotizacion"
          options={{ title: 'Revisar archivo importado' }}
        />
        <Stack.Screen
          name="revisar-perfiles-cotizacion"
          options={{ title: 'Revisar perfiles' }}
        />
        <Stack.Screen
          name="asignar-cotizacion-destino"
          options={{ title: 'Asignar destino' }}
        />
        <Stack.Screen
          name="examenes-no-encontrados"
          options={{ title: 'Sin coincidencias en catálogo' }}
        />
        <Stack.Screen
          name="previsualizar-importacion-emo-perfil"
          options={{ title: 'Revisar archivo (perfiles EMO)' }}
        />
        <Stack.Screen name="revisar-perfiles-emo" options={{ title: 'Revisar perfiles EMO' }} />
        <Stack.Screen name="asignar-perfiles-emo" options={{ title: 'Asignar perfiles EMO' }} />
        <Stack.Screen name="editar-cotizacion-manager" options={{ title: 'Sugerir cambios' }} />
        <Stack.Screen name="nueva-factura" options={{ title: 'Nueva factura' }} />
        <Stack.Screen name="precios-examenes" options={{ title: 'Precios de exámenes' }} />
        <Stack.Screen name="sugerencias-examenes" options={{ title: 'Sugerencias de exámenes' }} />
        <Stack.Screen name="como-usar" options={{ title: 'Cómo usar la aplicación' }} />
        <Stack.Screen name="notificaciones" options={{ title: 'Notificaciones' }} />
        <Stack.Screen name="mis-perfiles-empresa" options={{ headerShown: false, title: 'Perfiles de mi empresa' }} />
        <Stack.Screen name="solicitudes-perfiles-emo" options={{ headerShown: false, title: 'Solicitudes de perfiles' }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
        </View>
      </View>
    </VentasProvider>
    </UserProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  containerWeb: Platform.OS === 'web' ? { minHeight: '100vh' as unknown as number } : {},
  contentWrapper: {
    flex: 1,
  },
});
