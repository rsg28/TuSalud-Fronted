import { useEffect, useRef } from 'react';
import { FlatList, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';

export type ImportArchivoPreviewTab = {
  key: string;
  title: string;
  badge?: string | number;
  /** Línea secundaria (p. ej. tipo de hoja) cuando solo hay una pestaña. */
  subtitle?: string;
};

type Props = {
  esPdf: boolean;
  tabs: ImportArchivoPreviewTab[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
};

/**
 * Barra de pestañas horizontal (misma idea que paso 2 «Revisar perfiles»)
 * para alternar hojas Excel o tablas PDF en la vista previa del archivo.
 */
export function ImportArchivoPreviewSheetToolbar({
  esPdf,
  tabs,
  activeIndex,
  onActiveIndexChange,
}: Props) {
  const primaryColor = useThemeColor({}, 'primary');
  const borderColor = useThemeColor({}, 'border');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const listRef = useRef<FlatList<ImportArchivoPreviewTab>>(null);

  // Mantener visible el chip activo: al avanzar/retroceder el FlatList no
  // sigue por sí solo, por lo que la barra "se queda freezeada" en las
  // primeras pestañas. Scrolleamos al chip activo cada vez que cambia.
  useEffect(() => {
    if (tabs.length <= 1) return;
    const list = listRef.current;
    if (!list) return;
    const idx = Math.max(0, Math.min(tabs.length - 1, activeIndex));
    const id = requestAnimationFrame(() => {
      try {
        list.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
      } catch {
        // scrollToIndex puede fallar si el ítem aún no fue medido; el
        // onScrollToIndexFailed hace fallback con scrollToOffset.
      }
    });
    return () => cancelAnimationFrame(id);
  }, [activeIndex, tabs.length]);

  if (tabs.length <= 1) return null;

  const irTab = (delta: number) => {
    const next = activeIndex + delta;
    if (next < 0 || next >= tabs.length) return;
    onActiveIndexChange(next);
  };

  return (
    <View
      style={[
        styles.toolbarWrap,
        {
          backgroundColor: cardBackground,
          borderColor: borderColor + 'cc',
        },
      ]}
    >
      <View style={styles.toolbarHeader}>
        <Ionicons
          name={esPdf ? 'document-text-outline' : 'grid-outline'}
          size={14}
          color={primaryColor}
        />
        <ThemedText style={[styles.toolbarHeaderText, { color: primaryColor }]}>
          {esPdf ? 'Tablas detectadas' : 'Hojas del archivo'}
        </ThemedText>
        <View style={styles.toolbarHeaderActions}>
          <ThemedText style={[styles.toolbarHeaderCount, { color: primaryColor + 'cc' }]}>
            {activeIndex + 1} / {tabs.length}
          </ThemedText>
        </View>
      </View>

      <View style={styles.toolbarRow}>
        <TouchableOpacity
          style={[styles.toolbarArrow, { borderColor, backgroundColor: cardBackground }]}
          onPress={() => irTab(-1)}
          activeOpacity={0.8}
          disabled={activeIndex <= 0}
        >
          <Ionicons
            name="chevron-back"
            size={18}
            color={activeIndex <= 0 ? borderColor : primaryColor}
          />
        </TouchableOpacity>

        <FlatList
          ref={listRef}
          horizontal
          data={tabs}
          keyExtractor={(item) => item.key}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolbarList}
          extraData={activeIndex}
          onScrollToIndexFailed={(info) => {
            const list = listRef.current;
            if (!list) return;
            const offset = Math.max(0, info.averageItemLength * info.index - 24);
            list.scrollToOffset({ offset, animated: true });
            setTimeout(() => {
              try {
                list.scrollToIndex({
                  index: info.index,
                  animated: true,
                  viewPosition: 0.5,
                });
              } catch {
                /* noop */
              }
            }, 80);
          }}
          renderItem={({ item, index }) => {
            const on = index === activeIndex;
            const badgeLabel =
              item.badge != null && item.badge !== '' ? String(item.badge) : null;
            return (
              <TouchableOpacity
                style={[
                  styles.toolbarChip,
                  {
                    backgroundColor: on ? primaryColor : 'transparent',
                    borderColor: on ? primaryColor : borderColor,
                  },
                ]}
                onPress={() => onActiveIndexChange(index)}
                activeOpacity={0.82}
              >
                <ThemedText
                  style={[styles.toolbarChipText, { color: on ? '#fff' : primaryColor }]}
                >
                  {item.title}
                </ThemedText>
                {badgeLabel ? (
                  <View
                    style={[
                      styles.toolbarChipBadge,
                      {
                        backgroundColor: on ? '#ffffff22' : primaryColor + '14',
                        borderColor: on ? '#ffffff44' : primaryColor + '44',
                      },
                    ]}
                  >
                    <ThemedText
                      style={[styles.toolbarChipBadgeText, { color: on ? '#fff' : primaryColor }]}
                    >
                      {badgeLabel}
                    </ThemedText>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          }}
        />

        <TouchableOpacity
          style={[styles.toolbarArrow, { borderColor, backgroundColor: cardBackground }]}
          onPress={() => irTab(1)}
          activeOpacity={0.8}
          disabled={activeIndex >= tabs.length - 1}
        >
          <Ionicons
            name="chevron-forward"
            size={18}
            color={activeIndex >= tabs.length - 1 ? borderColor : primaryColor}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  toolbarWrap: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    overflow: 'visible',
    zIndex: 20,
  },
  toolbarHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, zIndex: 30 },
  toolbarHeaderText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  toolbarHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 'auto' as never,
  },
  toolbarHeaderCount: { fontSize: 11, fontWeight: '700' },
  toolbarRow: { flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'visible' },
  toolbarArrow: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarList: { gap: 8, paddingHorizontal: 2 },
  toolbarChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    flexShrink: 0,
    minHeight: 36,
  },
  toolbarChipText: { fontSize: 12, fontWeight: '700', flexShrink: 0 },
  toolbarChipBadge: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarChipBadgeText: { fontSize: 10, fontWeight: '800' },
});
