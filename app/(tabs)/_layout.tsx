import React, { useMemo } from 'react';
import { Tabs, usePathname, useRouter, Href } from 'expo-router';
import { View, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { HapticTab } from '@/components/haptic-tab';
import { Colors } from '@/constants/theme';
import { useUser } from '@/contexts/UserContext';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function TabLayout() {
  const backgroundColor = Colors.light.background;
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
        tabBarActiveTintColor: Colors.light.tint,
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarStyle: {
          backgroundColor,
          display: renderSidebar ? 'none' : 'flex',
        },
        sceneStyle: {
          backgroundColor,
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
      <View style={[styles.container, styles.desktopContainer, { backgroundColor }]}>
        <View style={styles.sidebar}>
          {desktopItems.map((item) => {
            const isActive = pathname === item.path;
            const color = isActive ? Colors.light.tint : Colors.light.icon;
            const bg = isActive ? `${Colors.light.tint}15` : 'transparent';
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
        <View style={styles.desktopContent}>{tabs}</View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor }]}>
      {tabs}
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
    borderRightColor: '#e2e8f0',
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
