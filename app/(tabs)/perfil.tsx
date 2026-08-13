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
import { useRef, useState, useCallback, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Notification } from '@/components/notification';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useUser } from '@/contexts/UserContext';
import { useAuth } from '@/hooks/useAuth';
import { getSafeContentPaddingBottom, getSafeContentPaddingTop } from '@/constants/layout';

/* @refresh reset */

const FLASH_PERFIL_MENSAJES: Record<string, string> = {
  'emo-perfil-creado': 'Perfil creado exitosamente.',
  'emo-perfil-guardado': 'Cambios guardados exitosamente.',
};

export default function PerfilScreen() {
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);
  const router = useRouter();
  const params = useLocalSearchParams<{ flash?: string }>();
  const [feedback, setFeedback] = useState<string | null>(null);
  const colorScheme = useColorScheme() ?? 'light';
  const isDesktop = useIsDesktop();
  const primaryColor = useThemeColor({}, 'primary');
  const topPad = getSafeContentPaddingTop();
  const cardBackground = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const borderColor = useThemeColor({}, 'border');
  const textColor = useThemeColor({}, 'text');
  const { isVendedor, isCliente, isManager, userType, user, setUser } = useUser();
  const { logout } = useAuth();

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

  useEffect(() => {
    const flash = String(params.flash ?? '').trim();
    if (!flash) return;
    const mensaje = FLASH_PERFIL_MENSAJES[flash];
    if (mensaje) {
      setFeedback(mensaje);
      router.setParams({ flash: '' });
    }
  }, [params.flash, router]);

  const handleLogout = () => {
    logout();
  };

  type MenuOption = {
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    action: () => void;
    /** Texto secundario bajo el título (p. ej. aclarar qué tipo de solicitud es). */
    subtitle?: string;
    /** Muestra aviso de funcionalidad pendiente en la fila del menú. */
    comingSoon?: boolean;
  };
  type MenuSection = { id: string; title: string; options: MenuOption[] };

  const menuSections: MenuSection[] = [
    {
      id: 'cuenta',
      title: 'Mi cuenta',
      options: [
        { label: 'Editar perfil', icon: 'create-outline', action: () => router.push('/editar-perfil') },
        { label: 'Notificaciones', icon: 'notifications-outline', action: () => router.push('/notificaciones') },
      ],
    },
    ...(isCliente || isManager || isVendedor
      ? [
          {
            id: 'gestion',
            title: 'Gestión',
            options: [
              ...(isCliente
                ? [
                    {
                      label: 'Mi empresa',
                      icon: 'business-outline' as const,
                      action: () => router.push('/modificar-empresa'),
                    },
                    {
                      label: 'Perfiles de mi empresa',
                      icon: 'briefcase-outline' as const,
                      action: () => router.push('/mis-perfiles-empresa'),
                    },
                  ]
                : []),
              ...((isManager || isVendedor)
                ? [
                    {
                      label: 'Perfiles EMO',
                      icon: 'briefcase-outline' as const,
                      action: () => router.push('/emo-perfiles'),
                    },
                  ]
                : []),
              ...((isManager || isVendedor)
                ? [
                    {
                      label: 'Mis archivos de cotizaciones',
                      icon: 'cloud-upload-outline' as const,
                      subtitle: 'Guarda, descarga o elimina tus PDFs y Excels de cotizaciones',
                      action: () => router.push('/mis-archivos-cotizaciones'),
                    },
                  ]
                : []),
              ...(isVendedor
                ? [
                    {
                      label: 'Creación de reportes',
                      icon: 'bar-chart-outline' as const,
                      comingSoon: true,
                      action: () =>
                        router.push({
                          pathname: '/en-desarrollo',
                          params: { serviceName: 'Creación de reportes' },
                        }),
                    },
                  ]
                : []),
            ],
          },
        ].filter((s) => s.options.length > 0)
      : []),
    ...(isManager || isVendedor
      ? [
          {
            id: 'solicitudes',
            title: 'Solicitudes pendientes',
            options: [
              {
                label: 'Perfiles EMO',
                icon: 'file-tray-full-outline' as const,
                subtitle: 'Creación de perfiles solicitados por clientes',
                action: () => router.push('/solicitudes-perfiles-emo'),
              },
              {
                label: 'Cuentas y empresas',
                icon: 'person-add-outline' as const,
                subtitle: 'Registro de cuentas nuevas y cambios de empresa',
                action: () => router.push('/cuentas-pendientes'),
              },
            ],
          },
        ]
      : []),
    {
      id: 'sistema',
      title: 'Sistema',
      options: [
        { label: 'Configuración', icon: 'settings-outline', action: () => router.push('/configuracion') },
        { label: 'Ayuda y soporte', icon: 'help-circle-outline', action: () => router.push('/ayuda-soporte') },
        { label: 'Acerca de', icon: 'information-circle-outline', action: () => router.push('/acerca-de') },
      ],
    },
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
      {feedback ? (
        <View style={[styles.notificationWrapper, { top: topPad + 8 }]}>
          <Notification
            type="success"
            message={feedback}
            visible
            autoHide
            duration={3000}
            onClose={() => setFeedback(null)}
          />
        </View>
      ) : null}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad }]}
        showsVerticalScrollIndicator={Platform.OS !== 'web'}
        bounces={Platform.OS !== 'web'}
        overScrollMode="never"
      >
        <View style={[styles.header, { backgroundColor: primaryColor, paddingTop: topPad + 20 }]}>
          <View style={styles.eyebrow}>
            <Ionicons name="person-circle-outline" size={13} color="#fff" />
            <ThemedText style={styles.eyebrowText}>MI CUENTA</ThemedText>
          </View>
          <ThemedText style={styles.headerTitle}>Perfil</ThemedText>
          <ThemedText style={styles.headerSubtitle}>Tu cuenta, rol y accesos rápidos</ThemedText>
        </View>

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

              {menuSections.map((section) => (
                <View key={section.id} style={styles.menuSection}>
                  <ThemedText style={[styles.menuSectionLabel, { color: primaryColor }]}>
                    {section.title.toUpperCase()}
                  </ThemedText>
                  <View
                    style={[
                      sectionCardSurface,
                      styles.menuSectionCard,
                      { borderColor: primaryColor + '20' },
                      cardShadow,
                    ]}
                  >
                    {section.options.map((option, index) => (
                      <Pressable
                        key={`${section.id}-${option.label}`}
                        style={({ pressed }) => [
                          styles.menuRow,
                          index < section.options.length - 1 && {
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: borderColor,
                          },
                          pressed && { backgroundColor: primaryColor + '08' },
                        ]}
                        onPress={option.action}
                        android_ripple={{ color: primaryColor + '22' }}
                      >
                        <View style={[styles.menuRowIcon, { backgroundColor: primaryColor + '12' }]}>
                          <Ionicons name={option.icon} size={20} color={primaryColor} />
                        </View>
                        <View style={styles.menuRowTextWrap}>
                          <ThemedText style={[styles.menuRowTitle, { color: textColor }]} numberOfLines={2}>
                            {option.label}
                          </ThemedText>
                          {option.subtitle ? (
                            <ThemedText style={styles.menuRowSubtitle} numberOfLines={2}>
                              {option.subtitle}
                            </ThemedText>
                          ) : option.comingSoon ? (
                            <ThemedText style={[styles.menuRowSubtitle, { color: primaryColor }]}>
                              Estamos trabajando en ello
                            </ThemedText>
                          ) : null}
                        </View>
                        {option.comingSoon ? (
                          <View style={[styles.menuRowSoonPill, { backgroundColor: primaryColor + '14' }]}>
                            <ThemedText style={[styles.menuRowSoonPillText, { color: primaryColor }]}>
                              Próximamente
                            </ThemedText>
                          </View>
                        ) : (
                          <Ionicons
                            name="chevron-forward"
                            size={18}
                            color={primaryColor}
                            style={styles.menuRowChevron}
                          />
                        )}
                      </Pressable>
                    ))}
                  </View>
                </View>
              ))}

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
  notificationWrapper: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 1000,
    alignItems: 'center',
  },
  header: {
    paddingHorizontal: 24,
    paddingBottom: 32,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  eyebrowText: {
    color: '#ffffffbb',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 38,
    marginBottom: 6,
  },
  headerSubtitle: {
    color: '#ffffffcc',
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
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
    paddingTop: 16,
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
  menuSection: {
    width: '100%',
    marginBottom: 18,
  },
  menuSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 8,
    marginLeft: 4,
    opacity: 0.85,
  },
  menuSectionCard: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 56,
  },
  menuRowIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuRowTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  menuRowTitle: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  menuRowSubtitle: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
    marginTop: 2,
    opacity: 0.85,
  },
  menuRowSoonPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    flexShrink: 0,
  },
  menuRowSoonPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  menuRowChevron: {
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
