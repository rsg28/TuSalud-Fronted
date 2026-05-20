import React, { useMemo } from 'react';
import { Tabs, usePathname, useRouter, Href } from 'expo-router';
import { View, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { HapticTab } from '@/components/haptic-tab';
import { NotificacionesFab } from '@/components/NotificacionesFab';
import {
  TAB_BAR_BACKGROUND_DARK,
  TAB_BAR_BACKGROUND_LIGHT,
  TAB_BAR_BORDER_DARK,
  TAB_BAR_BORDER_LIGHT,
  TAB_SCENE_BACKGROUND_DARK,
  TAB_SCENE_BACKGROUND_LIGHT,
} from '@/constants/layout';
import { Colors } from '@/constants/theme';
import { useUser } from '@/contexts/UserContext';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function TabLayout() {
  const colorScheme = useColorScheme() ?? 'light';
  const isDark = colorScheme === 'dark';
  const theme = isDark ? Colors.dark : Colors.light;
  const sceneBackground = isDark ? TAB_SCENE_BACKGROUND_DARK : TAB_SCENE_BACKGROUND_LIGHT;
  const tabBarBackground = isDark ? TAB_BAR_BACKGROUND_DARK : TAB_BAR_BACKGROUND_LIGHT;
  const tabBarBorder = isDark ? TAB_BAR_BORDER_DARK : TAB_BAR_BORDER_LIGHT;
  const { isCliente, isManager, isVendedor } = useUser();
  const isDesktop = useIsDesktop();
  const pathname = usePathname();
  const router = useRouter();

  const desktopItems = useMemo(
    () => {
      const items: Array<{
        key: string;
        label: string;
        icon: keyof typeof Ionicons.glyphMap;
        path: string;
        visible: boolean;
      }> = [
        {
          key: 'home',
          label: 'Home',
          icon: 'home',
          // Ruta visible en web (grupo (tabs) se oculta en la URL)
          path: '/',
          visible: true,
        },
        {
          key: 'cliente-pacientes',
          label: 'Realizar pedido',
          icon: 'people',
          path: '/cliente-pacientes',
          visible: isCliente,
        },
        {
          key: 'cliente-cotizaciones',
          label: 'Cotizaciones',
          icon: 'document-text',
          path: '/cliente-cotizaciones',
          visible: isCliente,
        },
        {
          key: 'cliente-pagos',
          label: 'Pagos',
          icon: 'receipt',
          path: '/cliente-pagos',
          visible: isCliente,
        },
        {
          key: 'ventas-pedidos',
          label: 'Pedidos',
          icon: 'cube',
          path: '/ventas-pedidos',
          visible: isVendedor,
        },
        {
          key: 'ventas-cotizaciones',
          label: 'Cotizaciones',
          icon: 'document-text',
          path: '/ventas-cotizaciones',
          visible: isVendedor,
        },
        {
          key: 'ventas-facturas',
          label: 'Facturas',
          icon: 'receipt',
          path: '/ventas-facturas',
          visible: isVendedor,
        },
        {
          key: 'bandeja-entrada',
          label: 'Bandeja',
          icon: 'mail-open-outline',
          path: '/bandeja-entrada',
          visible: isManager,
        },
        {
          key: 'manager-pedidos',
          label: 'Pedidos',
          icon: 'cube-outline',
          path: '/manager-pedidos',
          visible: isManager,
        },
        {
          key: 'perfil',
          label: 'Perfil',
          icon: 'person',
          path: '/perfil',
          visible: true,
        },
      ];
      return items.filter((i) => i.visible);
    },
    [isCliente, isManager, isVendedor]
  );

  const renderSidebar = isDesktop && Platform.OS === 'web';

  const tabs = (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: theme.tint,
        tabBarInactiveTintColor: theme.tabIconDefault,
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarStyle: {
          backgroundColor: tabBarBackground,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: tabBarBorder,
          display: renderSidebar ? 'none' : 'flex',
          ...(Platform.OS === 'ios'
            ? {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: -3 },
                shadowOpacity: 0.07,
                shadowRadius: 8,
              }
            : { elevation: 10 }),
        },
        sceneStyle: {
          backgroundColor: sceneBackground,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home" size={size || 24} color={color} />
          ),
          }}
        />
      <Tabs.Screen
        name="mis-examenes"
        options={{
          title: 'Resultados',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="medical" size={size || 24} color={color} />
          ),
          href: null,
          }}
        />
        <Tabs.Screen
          name="visitas"
          options={{
            title: 'Visitas',
            tabBarIcon: ({ color, size }) => <Ionicons name="calendar" size={size || 24} color={color} />,
            href: null,
        }}
      />
        <Tabs.Screen
          name="reservar-examenes"
          options={{
            title: 'Reservar',
            tabBarIcon: ({ color, size }) => <Ionicons name="calendar-outline" size={size || 24} color={color} />,
            href: null,
          }}
        />
        <Tabs.Screen
          name="cliente-pacientes"
          options={{
            title: 'Realizar pedido',
            tabBarIcon: ({ color, size }) => <Ionicons name="people" size={size || 24} color={color} />,
            href: isCliente ? '/(tabs)/cliente-pacientes' : null,
          }}
        />
        <Tabs.Screen
          name="cliente-cotizaciones"
          options={{
            title: 'Cotizaciones',
            tabBarIcon: ({ color, size }) => <Ionicons name="document-text" size={size || 24} color={color} />,
            href: isCliente ? '/(tabs)/cliente-cotizaciones' : null,
          }}
        />
        <Tabs.Screen
          name="cliente-pagos"
          options={{
            title: 'Pagos',
            tabBarIcon: ({ color, size }) => <Ionicons name="receipt" size={size || 24} color={color} />,
            href: isCliente ? '/(tabs)/cliente-pagos' : null,
          }}
        />
        <Tabs.Screen
          name="cliente-revision"
          options={{
            title: 'Revisión',
            tabBarIcon: ({ color, size }) => <Ionicons name="clipboard" size={size || 24} color={color} />,
            href: null,
          }}
        />
        <Tabs.Screen
          name="cliente"
          options={{
            href: null,
          }}
        />
      <Tabs.Screen
          name="ventas-pedidos"
          options={{
            title: 'Pedidos',
            tabBarIcon: ({ color, size }) => <Ionicons name="cube" size={size || 24} color={color} />,
            href: isVendedor ? '/(tabs)/ventas-pedidos' : null,
          }}
        />
        <Tabs.Screen
          name="ventas-cotizaciones"
          options={{
            title: 'Cotizaciones',
            tabBarIcon: ({ color, size }) => <Ionicons name="document-text" size={size || 24} color={color} />,
            href: isVendedor ? '/(tabs)/ventas-cotizaciones' : null,
          }}
        />
        <Tabs.Screen
          name="ventas-facturas"
          options={{
            title: 'Facturas',
            tabBarIcon: ({ color, size }) => <Ionicons name="receipt" size={size || 24} color={color} />,
            href: isVendedor ? '/(tabs)/ventas-facturas' : null,
          }}
        />
        <Tabs.Screen
          name="bandeja-entrada"
          options={{
            title: 'Bandeja',
            tabBarIcon: ({ color, size }) => <Ionicons name="mail-open-outline" size={size || 24} color={color} />,
            href: isManager ? '/(tabs)/bandeja-entrada' : null,
          }}
        />
        <Tabs.Screen
          name="manager-pedidos"
          options={{
            title: 'Pedidos',
            tabBarIcon: ({ color, size }) => <Ionicons name="cube-outline" size={size || 24} color={color} />,
            href: isManager ? '/(tabs)/manager-pedidos' : null,
          }}
        />
        <Tabs.Screen
          name="ventas"
          options={{
            href: null,
          }}
        />
      <Tabs.Screen
          name="perfil"
        options={{
          title: 'Perfil',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person" size={size || 24} color={color} />
          ),
        }}
      />
    </Tabs>
  );

  if (renderSidebar) {
    return (
      <View style={[styles.container, styles.desktopContainer, { backgroundColor: sceneBackground }]}>
        <View
          style={[
            styles.sidebar,
            {
              backgroundColor: tabBarBackground,
              borderRightColor: tabBarBorder,
            },
          ]}
        >
          {desktopItems.map((item) => {
            const isActive = pathname === item.path;
            const color = isActive ? theme.tint : theme.icon;
            const bg = isActive ? `${theme.tint}18` : 'transparent';
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.sidebarItem, { backgroundColor: bg }]}
                onPress={() => router.push(item.path as Href)}
              >
                <Ionicons name={item.icon} size={22} color={color} />
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={[styles.desktopContent, { backgroundColor: sceneBackground }]}>
          {tabs}
          <NotificacionesFab />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: sceneBackground }]}>
      {tabs}
      <NotificacionesFab />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  desktopContainer: {
    flexDirection: 'row',
  },
  sidebar: {
    width: 72,
    paddingTop: 55,
    paddingBottom: 16,
    paddingHorizontal: 12,
    borderRightWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  sidebarItem: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  desktopContent: {
    flex: 1,
  },
});
