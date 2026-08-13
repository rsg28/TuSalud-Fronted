import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';

const SIDEBAR_WIDTH_WITH_LABELS = 228;
const SIDEBAR_WIDTH_ICONS_ONLY = 72;

export type DesktopSidebarItem = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  path: string;
};

type Props = {
  items: DesktopSidebarItem[];
  pathname: string;
  tint: string;
  iconDefault: string;
  backgroundColor: string;
  borderColor: string;
  onNavigate: (path: string) => void;
  /** En escritorio: icono + etiqueta. En vista compacta: solo iconos. */
  showLabels?: boolean;
};

function isItemActive(pathname: string, itemPath: string) {
  if (itemPath === '/') return pathname === '/' || pathname === '/index';
  return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
}

function sidebarWidth(showLabels: boolean): number {
  return showLabels ? SIDEBAR_WIDTH_WITH_LABELS : SIDEBAR_WIDTH_ICONS_ONLY;
}

export function DesktopSidebar({
  items,
  pathname,
  tint,
  iconDefault,
  backgroundColor,
  borderColor,
  onNavigate,
  showLabels = true,
}: Props) {
  const width = sidebarWidth(showLabels);

  return (
    <View
      style={[
        styles.sidebar,
        {
          width,
          backgroundColor,
          borderRightColor: borderColor,
        },
      ]}
    >
      <View style={styles.items}>
        {items.map((item) => {
          const isActive = isItemActive(pathname, item.path);
          const color = isActive ? tint : iconDefault;
          const bg = isActive ? `${tint}18` : 'transparent';

          return (
            <TouchableOpacity
              key={item.key}
              style={[
                styles.sidebarItem,
                showLabels ? styles.sidebarItemExpanded : styles.sidebarItemCompact,
                { backgroundColor: bg },
              ]}
              onPress={() => onNavigate(item.path)}
              accessibilityLabel={item.label}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
            >
              <View
                style={[
                  styles.iconWrap,
                  !showLabels && styles.iconWrapCompact,
                  isActive && { backgroundColor: `${tint}22` },
                ]}
              >
                <Ionicons name={item.icon} size={22} color={color} />
              </View>
              {showLabels ? (
                <ThemedText
                  style={[styles.sidebarLabel, { color: isActive ? tint : iconDefault }]}
                  numberOfLines={1}
                >
                  {item.label}
                </ThemedText>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    paddingTop: 55,
    paddingBottom: 16,
    paddingHorizontal: 12,
    borderRightWidth: StyleSheet.hairlineWidth,
    zIndex: 20,
    ...(Platform.OS === 'web'
      ? ({
          boxShadow: '2px 0 12px rgba(15, 23, 42, 0.04)',
        } as object)
      : {}),
  },
  items: {
    gap: 6,
  },
  sidebarItem: {
    height: 48,
    borderRadius: 14,
  },
  sidebarItemExpanded: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingRight: 14,
    gap: 10,
  },
  sidebarItemCompact: {
    width: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconWrapCompact: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'transparent',
  },
  sidebarLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: -0.15,
  },
});
