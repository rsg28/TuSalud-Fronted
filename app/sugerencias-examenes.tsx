import { useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, View, ScrollView, TouchableOpacity, Platform } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { EXAMENES_POR_ACTIVIDAD } from '@/constants/examenesPorActividad';
import {
  EMO_TIPOS,
  EMO_TIPO_LABELS,
  PERFILES_SUGERENCIAS_DUMMY,
  type EmoTipo,
} from '@/constants/sugerenciasPerfilesDummy';
import { maxContentWidthDesktop, contentPaddingWeb, getSafeContentPaddingTop } from '@/constants/layout';

export default function SugerenciasExamenesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const headerPadTop = Platform.OS === 'web' ? getSafeContentPaddingTop() : 56;
  const [emoTipoSeleccionado, setEmoTipoSeleccionado] = useState<EmoTipo>('PREOC');

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.header, { paddingTop: headerPadTop }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Volver"
        >
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
      </View>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.content,
          isDesktop && styles.contentDesktop,
        ]}
        showsVerticalScrollIndicator={isDesktop}
      >
        <View style={[styles.pageInner, isDesktop && styles.pageInnerDesktop]}>
          <View style={[styles.hero, isDesktop && styles.heroDesktop]}>
            <ThemedText style={[styles.heroTitle, { color: primaryColor }]}>Guía de exámenes sugeridos</ThemedText>
            <ThemedText style={styles.heroSubtitle}>
              Revisa perfiles EMO y actividades laborales para orientar los exámenes de tu personal.
            </ThemedText>
          </View>

          {/* —— Perfiles EMO (dummy → luego API) —— */}
          <View style={styles.sectionBlock}>
            <View style={[styles.sectionHeader, isDesktop && styles.sectionHeaderDesktop]}>
              <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Perfiles EMO</ThemedText>
              <ThemedText style={styles.sectionHint}>
                Ejemplo de referencia. Aquí se listarán los perfiles disponibles de tu sede; los exámenes
                dependen del tipo de EMO seleccionado.
              </ThemedText>
            </View>

            <View
              style={[styles.emoMenuRow, isDesktop && styles.emoMenuRowDesktop]}
              accessibilityRole="tablist"
            >
              {EMO_TIPOS.map((tipo) => {
                const selected = emoTipoSeleccionado === tipo;
                return (
                  <TouchableOpacity
                    key={tipo}
                    style={[
                      styles.emoChip,
                      isDesktop && styles.emoChipDesktop,
                      { borderColor: primaryColor + (selected ? 'FF' : '55') },
                      selected && { backgroundColor: primaryColor },
                    ]}
                    onPress={() => setEmoTipoSeleccionado(tipo)}
                    activeOpacity={0.85}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                  >
                    <ThemedText
                      style={[styles.emoChipLabel, selected && styles.emoChipLabelSelected]}
                      numberOfLines={1}
                    >
                      {EMO_TIPO_LABELS[tipo]}
                    </ThemedText>
                    <ThemedText style={[styles.emoChipCode, selected && styles.emoChipCodeSelected]}>
                      {tipo}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={[styles.cardsWrap, isDesktop && styles.cardsWrapDesktop]}>
              {PERFILES_SUGERENCIAS_DUMMY.map((perfil) => {
                const examenes = perfil.examenesPorTipo[emoTipoSeleccionado];
                return (
                  <View
                    key={perfil.id}
                    style={[
                      styles.card,
                      { borderColor: primaryColor + '25' },
                      isDesktop && styles.cardDesktop,
                    ]}
                  >
                    <View style={styles.cardHeader}>
                      <View style={[styles.cardIcon, { backgroundColor: primaryColor + '18' }]}>
                        <Ionicons name={perfil.icon as any} size={24} color={primaryColor} />
                      </View>
                      <View style={styles.cardTitleWrap}>
                        <ThemedText style={[styles.cardTitle, { color: primaryColor }]}>{perfil.nombre}</ThemedText>
                        <ThemedText style={styles.cardDesc}>{perfil.descripcion}</ThemedText>
                      </View>
                    </View>
                    <View style={[styles.examenesList, isDesktop && styles.examenesListDesktop]}>
                      {examenes.map((ex, i) => (
                        <View key={i} style={styles.examenItem}>
                          <View style={[styles.examenBullet, { backgroundColor: primaryColor }]} />
                          <View style={styles.examenContent}>
                            <ThemedText style={styles.examenNombre}>{ex.nombre}</ThemedText>
                            {ex.motivo ? <ThemedText style={styles.examenMotivo}>{ex.motivo}</ThemedText> : null}
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          <View style={[styles.sectionDivider, { backgroundColor: primaryColor + '22' }]} />

          {/* —— Por actividad laboral —— */}
          <View style={styles.sectionBlock}>
            <View style={[styles.sectionHeader, isDesktop && styles.sectionHeaderDesktop]}>
              <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Por actividad laboral</ThemedText>
              <ThemedText style={styles.sectionHint}>
                Sugerencias generales según el tipo de trabajo o exposición a riesgos.
              </ThemedText>
            </View>

            <View style={[styles.cardsWrap, isDesktop && styles.cardsWrapDesktop]}>
              {EXAMENES_POR_ACTIVIDAD.map((actividad) => (
                <View
                  key={actividad.id}
                  style={[
                    styles.card,
                    { borderColor: primaryColor + '25' },
                    isDesktop && styles.cardDesktop,
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <View style={[styles.cardIcon, { backgroundColor: primaryColor + '18' }]}>
                      <Ionicons name={actividad.icon as any} size={24} color={primaryColor} />
                    </View>
                    <View style={styles.cardTitleWrap}>
                      <ThemedText style={[styles.cardTitle, { color: primaryColor }]}>{actividad.titulo}</ThemedText>
                      <ThemedText style={styles.cardDesc}>{actividad.descripcion}</ThemedText>
                    </View>
                  </View>
                  <View style={[styles.examenesList, isDesktop && styles.examenesListDesktop]}>
                    {actividad.examenes.map((ex, i) => (
                      <View key={i} style={styles.examenItem}>
                        <View style={[styles.examenBullet, { backgroundColor: primaryColor }]} />
                        <View style={styles.examenContent}>
                          <ThemedText style={styles.examenNombre}>{ex.nombre}</ThemedText>
                          {ex.motivo ? <ThemedText style={styles.examenMotivo}>{ex.motivo}</ThemedText> : null}
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          </View>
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
    backgroundColor: 'transparent',
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  contentDesktop: {
    paddingHorizontal: contentPaddingWeb,
    paddingBottom: 48,
    alignItems: 'stretch',
  },
  pageInner: {
    width: '100%',
  },
  pageInnerDesktop: {
    maxWidth: maxContentWidthDesktop,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  backBtn: { padding: 8, marginLeft: -4 },
  hero: {
    marginBottom: 24,
    width: '100%',
  },
  heroDesktop: {
    marginBottom: 28,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 10,
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontSize: 15,
    opacity: 0.78,
    lineHeight: 22,
  },
  sectionBlock: {
    marginBottom: 20,
    width: '100%',
  },
  sectionHeader: {
    marginBottom: 12,
  },
  sectionHeaderDesktop: {
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  sectionHint: {
    fontSize: 13,
    opacity: 0.72,
    lineHeight: 19,
  },
  sectionDivider: {
    height: 2,
    width: '100%',
    marginVertical: 28,
    borderRadius: 1,
  },
  emoMenuRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
    justifyContent: 'center',
  },
  emoMenuRowDesktop: {
    flexWrap: 'nowrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  emoChip: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    minWidth: 112,
    alignItems: 'center',
  },
  emoChipDesktop: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
  },
  emoChipLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  emoChipLabelSelected: {
    color: '#fff',
  },
  emoChipCode: {
    fontSize: 11,
    fontWeight: '600',
    opacity: 0.55,
    marginTop: 2,
    letterSpacing: 0.5,
    color: '#64748b',
  },
  emoChipCodeSelected: {
    color: 'rgba(255,255,255,0.9)',
    opacity: 1,
  },
  cardsWrap: {
    width: '100%',
  },
  cardsWrapDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    justifyContent: 'flex-start',
    alignContent: 'flex-start',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    marginBottom: 16,
  },
  cardDesktop: {
    width: '48%',
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 0,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
    marginBottom: 16,
  },
  cardIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardTitleWrap: { flex: 1 },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 6,
  },
  cardDesc: {
    fontSize: 14,
    opacity: 0.75,
    lineHeight: 20,
  },
  examenesList: {
    gap: 12,
    paddingLeft: 4,
  },
  examenesListDesktop: {
    paddingLeft: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
    paddingTop: 14,
    marginTop: 4,
  },
  examenItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  examenBullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 8,
  },
  examenContent: { flex: 1 },
  examenNombre: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 2,
  },
  examenMotivo: {
    fontSize: 13,
    opacity: 0.75,
    lineHeight: 18,
  },
});
