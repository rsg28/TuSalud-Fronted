import { StyleSheet, View, ScrollView, Animated, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useUser } from '@/contexts/UserContext';

export default function PerfilScreen() {
  // Animaciones de aparición
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const profileOpacity = useRef(new Animated.Value(0)).current;
  const optionsOpacity = useRef(new Animated.Value(0)).current;
  const buttonOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const isDesktop = useIsDesktop();
  const { isVendedor, isCliente, isManager, userType, user } = useUser();

  // Datos del usuario ingresado (desde UserContext / storage)
  const nombreCompleto = user?.nombre_completo ?? '—';
  const email = user?.email ?? '—';
  const telefono = user?.telefono ?? null;
  const rol = user?.rol ?? userType ?? 'cliente';

  const getRolLabel = (rol: string) => {
    switch (rol) {
      case 'manager':
        return 'Manager';
      case 'vendedor':
        return 'Ejecutivo de Ventas';
      case 'cliente':
        return 'Cliente';
      default:
        return 'Usuario';
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        // Resetear opacidades
        titleOpacity.setValue(0);
        profileOpacity.setValue(0);
        optionsOpacity.setValue(0);
        buttonOpacity.setValue(0);

        // Animar elementos secuencialmente de arriba a abajo
        const animations = [
          Animated.timing(titleOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(profileOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(optionsOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(buttonOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
        ];

        Animated.sequence(animations).start(() => {
          setHasAnimated(true);
        });
      } else {
        // Si ya se animó, mostrar inmediatamente
        titleOpacity.setValue(1);
        profileOpacity.setValue(1);
        optionsOpacity.setValue(1);
        buttonOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity, profileOpacity, optionsOpacity, buttonOpacity])
  );

  const handleLogout = () => {
    // TODO: Implementar lógica de logout con fake signal
    console.log('Logout');
    // Navegar de vuelta a welcome
    router.replace('/welcome');
  };

  const menuOptions = [
    ...(isCliente ? [{ label: 'Modificar empresa', icon: 'business-outline' as const, action: () => router.push('/modificar-empresa') }] : []),
    { label: 'Editar Perfil', icon: 'create-outline' as const, action: () => console.log('Editar perfil') },
    { label: 'Configuración', icon: 'settings-outline' as const, action: () => console.log('Configuración') },
    { label: 'Notificaciones', icon: 'notifications-outline' as const, action: () => console.log('Notificaciones') },
    { label: 'Ayuda y Soporte', icon: 'help-circle-outline' as const, action: () => console.log('Ayuda') },
    { label: 'Acerca de', icon: 'information-circle-outline' as const, action: () => console.log('Acerca de') },
  ];

  return (
    <ThemedView style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        <View style={[styles.contentInner, isDesktop && styles.contentInnerDesktop]}>
        <Animated.View style={{ opacity: titleOpacity }}>
          <ThemedText type="title" style={styles.title}>
            Perfil
          </ThemedText>
        </Animated.View>
        
        {/* Información del Usuario */}
        <Animated.View style={{ opacity: profileOpacity }}>
          <ThemedView style={styles.profileCard}>
            <View style={styles.profileHeader}>
              <View style={[styles.avatar, { backgroundColor: primaryColor + '20' }]}>
                <Ionicons 
                  name={isManager ? "briefcase" : isVendedor ? "person" : "people"} 
                  size={40} 
                  color={primaryColor} 
                />
              </View>
              <View style={styles.profileInfo}>
                <ThemedText type="subtitle" style={styles.profileName}>
                  {nombreCompleto}
                </ThemedText>
                <ThemedText style={styles.profileCargo}>
                  {getRolLabel(rol)}
                </ThemedText>
              </View>
            </View>
            
            <View style={styles.profileDetails}>
              <View style={styles.detailRow}>
                <Ionicons name="mail-outline" size={18} color={primaryColor} />
                <View style={styles.detailContent}>
                  <ThemedText style={styles.detailLabel}>Email</ThemedText>
                  <ThemedText style={styles.detailText}>{email}</ThemedText>
                </View>
              </View>
              {telefono && (
                <View style={styles.detailRow}>
                  <Ionicons name="call-outline" size={18} color={primaryColor} />
                  <View style={styles.detailContent}>
                    <ThemedText style={styles.detailLabel}>Teléfono</ThemedText>
                    <ThemedText style={styles.detailText}>{telefono}</ThemedText>
                  </View>
                </View>
              )}
            </View>
          </ThemedView>
        </Animated.View>

        {/* Opciones del Menú */}
        <Animated.View style={[styles.optionsSection, { opacity: optionsOpacity }]}>
          <ThemedText style={styles.sectionTitle}>Opciones</ThemedText>
          <View style={styles.menuContainer}>
            {menuOptions.map((option, index) => (
              <TouchableOpacity
                key={index}
                style={styles.menuItem}
                onPress={option.action}
                activeOpacity={0.7}
              >
                <View style={styles.menuItemLeft}>
                  <Ionicons name={option.icon as any} size={22} color={primaryColor} />
                  <ThemedText style={styles.menuItemText}>{option.label}</ThemedText>
                </View>
                <Ionicons name="chevron-forward-outline" size={20} color="#999" />
              </TouchableOpacity>
            ))}
          </View>
        </Animated.View>

        {/* Botón de Logout */}
        <Animated.View style={[styles.logoutContainer, { opacity: buttonOpacity }]}>
          <TouchableOpacity
            style={[styles.logoutButton, { borderColor: primaryColor }]}
            onPress={handleLogout}
            activeOpacity={0.7}
          >
            <Ionicons name="log-out-outline" size={20} color={primaryColor} />
            <ThemedText style={[styles.logoutButtonText, { color: primaryColor }]}>
              Salir de la cuenta
            </ThemedText>
          </TouchableOpacity>
        </Animated.View>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    minHeight: 0,
    backgroundColor: 'transparent',
  },
  content: {
    padding: 20,
    paddingTop: 25,
    paddingBottom: 40,
    gap: 20,
    flexGrow: 1,
  },
  contentInner: {},
  contentInnerDesktop: { maxWidth: 960, width: '100%', alignSelf: 'center' },
  title: {
    marginTop: 0,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
  },
  optionsSection: {
    marginTop: 15,
  },
  // Profile Card
  profileCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  avatar: {
    width: 70,
    height: 70,
    borderRadius: 35,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: 20,
    marginBottom: 4,
  },
  profileCargo: {
    fontSize: 14,
    opacity: 0.7,
    marginBottom: 4,
  },
  profileCode: {
    fontSize: 12,
    opacity: 0.5,
  },
  profileDetails: {
    gap: 12,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 16,
  },
  detailContent: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '600',
    opacity: 0.6,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  detailText: {
    fontSize: 15,
    fontWeight: '500',
    color: '#1A1A1A',
  },
  detailSubtext: {
    fontSize: 12,
    opacity: 0.7,
    marginTop: 2,
  },
  // Menu Options
  menuContainer: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  menuItemText: {
    fontSize: 16,
    flex: 1,
  },
  // Logout
  logoutContainer: {
    marginTop: 20,
    paddingTop: 20,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 8,
    borderWidth: 2,
    gap: 8,
  },
  logoutButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
});
