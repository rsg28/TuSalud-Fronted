import {
  StyleSheet,
  View,
  ScrollView,
  Animated,
  TouchableOpacity,
  Platform,
  Pressable,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useUser } from '@/contexts/UserContext';
import { getSafeContentPaddingBottom } from '@/constants/layout';

export default function PerfilScreen() {
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);
  const router = useRouter();
  const colorScheme = useColorScheme() ?? 'light';
  const isDesktop = useIsDesktop();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const borderColor = useThemeColor({}, 'border');
  const textColor = useThemeColor({}, 'text');
  const { isVendedor, isCliente, isManager, userType, user, setUser } = useUser();

  const nombreCompleto = user?.nombre_completo ?? '—';
  const email = user?.email ?? '—';
  const telefono = user?.telefono ?? null;
  const ruc = user?.ruc ?? null;
  const nombreUsuario = user?.nombre_usuario ?? null;
  const rol = user?.rol ?? userType ?? 'cliente';

  const getRolLabel = (r: string) => {
    switch (r) {
      case 'manager':
        return 'Manager';
      case 'vendedor':
        return 'Ejecutivo de ventas';
      case 'cliente':
        return 'Cliente';
      default:
        return 'Usuario';
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        contentOpacity.setValue(0);
        Animated.timing(contentOpacity, { toValue: 1, duration: 280, useNativeDriver: true }).start(() =>
          setHasAnimated(true)
        );
      } else {
        contentOpacity.setValue(1);
      }
    }, [hasAnimated, contentOpacity])
  );

  const handleLogout = () => {
    setUser(null);
    router.replace('/welcome');
  };

  const menuOptions = [
    ...(isCliente ? [{ label: 'Modificar empresa', icon: 'business-outline' as const, action: () => router.push('/modificar-empresa') }] : []),
    ...((isManager || isVendedor)
      ? [{ label: 'Perfiles EMO', icon: 'briefcase-outline' as const, action: () => router.push('/emo-perfiles') }]
      : []),
    { label: 'Editar perfil', icon: 'create-outline' as const, action: () => router.push('/editar-perfil') },
    { label: 'Configuración', icon: 'settings-outline' as const, action: () => router.push('/configuracion') },
    { label: 'Notificaciones', icon: 'notifications-outline' as const, action: () => router.push('/notificaciones') },
    { label: 'Ayuda y soporte', icon: 'help-circle-outline' as const, action: () => router.push('/ayuda-soporte') },
    { label: 'Acerca de', icon: 'information-circle-outline' as const, action: () => router.push('/acerca-de') },
  ];

  const bottomPad = getSafeContentPaddingBottom() + 32;
  const isLight = colorScheme === 'light';
  const cardShadow = isLight
    ? {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
        elevation: 5,
      }
    : { shadowColor: 'transparent', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0, shadowRadius: 0, elevation: 0 };

  const sectionCardSurface = { backgroundColor: cardBackground };

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad }]}
        showsVerticalScrollIndicator={Platform.OS !== 'web'}
        bounces={Platform.OS !== 'web'}
        overScrollMode="never"
      >
        <TuSaludTabScreenHeader title="Perfil" subtitle="Tu cuenta, rol y accesos rápidos" />

        <Animated.View style={[styles.body, { opacity: contentOpacity }]}>
          <View style={isDesktop ? styles.desktopRow : styles.mobileCol}>
            {/* Columna identidad */}
            <View style={isDesktop ? styles.colProfile : undefined}>
              <ThemedView
                style={[
                  styles.profileCard,
                  sectionCardSurface,
                  { borderColor: primaryColor + '22' },
                  cardShadow,
                ]}
              >
                <View style={[styles.cardAccent, { backgroundColor: primaryColor }]} />
                <View style={styles.profileHeader}>
                  <View
                    style={[
                      styles.avatarRing,
                      { borderColor: primaryColor + '35', backgroundColor: primaryColor + '12' },
                    ]}
                  >
                    <View style={[styles.avatar, { backgroundColor: primaryColor + '18' }]}>
                      <Ionicons
                        name={isManager ? 'briefcase' : isVendedor ? 'person' : 'people'}
                        size={isDesktop ? 36 : 32}
                        color={primaryColor}
                      />
                    </View>
                  </View>
                  <View style={styles.profileInfo}>
                    <ThemedText type="subtitle" style={[styles.profileName, isDesktop && styles.profileNameDesktop]}>
                      {nombreCompleto}
                    </ThemedText>
                    {nombreUsuario ? (
                      <ThemedText style={styles.profileUser} numberOfLines={1}>
                        @{nombreUsuario}
                      </ThemedText>
                    ) : null}
                    <View style={[styles.rolPill, { backgroundColor: primaryColor + '14' }]}>
                      <ThemedText style={[styles.rolPillText, { color: primaryColor }]}>{getRolLabel(rol)}</ThemedText>
                    </View>
                  </View>
                </View>

                <View style={[styles.profileDetails, { borderTopColor: borderColor }]}>
                  <View style={styles.detailRow}>
                    <View style={[styles.detailIconWrap, { backgroundColor: primaryColor + '10' }]}>
                      <Ionicons name="mail-outline" size={18} color={primaryColor} />
                    </View>
                    <View style={styles.detailContent}>
                      <ThemedText style={styles.detailLabel}>Email</ThemedText>
                      <ThemedText style={[styles.detailText, { color: textColor }]} selectable>
                        {email}
                      </ThemedText>
                    </View>
                  </View>
                  {telefono ? (
                    <View style={styles.detailRow}>
                      <View style={[styles.detailIconWrap, { backgroundColor: primaryColor + '10' }]}>
                        <Ionicons name="call-outline" size={18} color={primaryColor} />
                      </View>
                      <View style={styles.detailContent}>
                        <ThemedText style={styles.detailLabel}>Teléfono</ThemedText>
                        <ThemedText style={[styles.detailText, { color: textColor }]}>{telefono}</ThemedText>
                      </View>
                    </View>
                  ) : null}
                  {ruc ? (
                    <View style={styles.detailRow}>
                      <View style={[styles.detailIconWrap, { backgroundColor: primaryColor + '10' }]}>
                        <Ionicons name="id-card-outline" size={18} color={primaryColor} />
                      </View>
                      <View style={styles.detailContent}>
                        <ThemedText style={styles.detailLabel}>RUC</ThemedText>
                        <ThemedText style={[styles.detailText, { color: textColor }]}>{ruc}</ThemedText>
                      </View>
                    </View>
                  ) : null}
                </View>
              </ThemedView>
            </View>

            {/* Columna menú + salir */}
            <View style={isDesktop ? styles.colMenu : styles.colMenuMobile}>
              <ThemedText style={[styles.sectionTitle, { color: textColor }]}>Accesos</ThemedText>
              <ThemedText style={styles.sectionHint}>Gestiona tu cuenta y la aplicación</ThemedText>

              <View
                style={[
                  styles.menuGrid,
                  isDesktop ? styles.menuGridDesktop : styles.menuGridMobile,
                ]}
              >
                {menuOptions.map((option, index) => (
                  <Pressable
                    key={`${option.label}-${index}`}
                    style={({ pressed }) => [
                      styles.menuTile,
                      sectionCardSurface,
                      { borderColor: primaryColor + '20' },
                      cardShadow,
                      isDesktop ? styles.menuTileDesktop : styles.menuTileFullWidth,
                      pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
                    ]}
                    onPress={option.action}
                    android_ripple={{ color: primaryColor + '22' }}
                  >
                    <View style={[styles.menuTileIcon, { backgroundColor: primaryColor + '12' }]}>
                      <Ionicons name={option.icon as keyof typeof Ionicons.glyphMap} size={22} color={primaryColor} />
                    </View>
                    <View style={styles.menuTileTextWrap}>
                      <ThemedText style={[styles.menuTileTitle, { color: textColor }]} numberOfLines={2}>
                        {option.label}
                      </ThemedText>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={primaryColor} style={styles.menuTileChevron} />
                  </Pressable>
                ))}
              </View>

              <TouchableOpacity
                style={[
                  styles.logoutButton,
                  {
                    borderColor: '#dc2626' + '55',
                    backgroundColor: isLight ? '#fef2f2' : 'rgba(220, 38, 38, 0.12)',
                  },
                ]}
                onPress={handleLogout}
                activeOpacity={0.75}
              >
                <Ionicons name="log-out-outline" size={20} color="#dc2626" />
                <ThemedText style={styles.logoutButtonText}>Cerrar sesión</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>
      </ScrollView>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    minHeight: 0,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    flexGrow: 1,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 4,
  },
  desktopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
    width: '100%',
  },
  mobileCol: {
    width: '100%',
    gap: 24,
  },
  colProfile: {
    width: 320,
    flexShrink: 0,
    maxWidth: '100%',
  },
  colMenu: {
    flex: 1,
    minWidth: 0,
    paddingTop: 4,
  },
  colMenuMobile: {
    width: '100%',
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  sectionHint: {
    fontSize: 14,
    lineHeight: 20,
    opacity: 0.65,
    marginBottom: 16,
  },
  profileCard: {
    borderRadius: 16,
    padding: 20,
    paddingLeft: 18,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  cardAccent: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    borderTopLeftRadius: 16,
    borderBottomLeftRadius: 16,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 18,
    paddingLeft: 4,
  },
  avatarRing: {
    padding: 3,
    borderRadius: 44,
    borderWidth: 2,
    marginRight: 16,
  },
  avatar: {
    width: 68,
    height: 68,
    borderRadius: 34,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  profileName: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  profileNameDesktop: {
    fontSize: 22,
  },
  profileUser: {
    fontSize: 13,
    opacity: 0.55,
    marginTop: -2,
  },
  rolPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginTop: 4,
  },
  rolPillText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  profileDetails: {
    gap: 14,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingLeft: 4,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  detailIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  detailContent: {
    flex: 1,
    minWidth: 0,
  },
  detailLabel: {
    fontSize: 11,
    fontWeight: '700',
    opacity: 0.5,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  detailText: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
  },
  menuGrid: {
    width: '100%',
  },
  menuGridMobile: {
    gap: 10,
  },
  menuGridDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  menuTile: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 12,
    minHeight: 56,
  },
  menuTileDesktop: {
    width: '47.5%',
    flexGrow: 0,
  },
  menuTileFullWidth: {
    width: '100%',
    alignSelf: 'stretch',
  },
  menuTileIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuTileTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  menuTileTitle: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  menuTileChevron: {
    opacity: 0.45,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    marginTop: 20,
  },
  logoutButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#dc2626',
  },
});
