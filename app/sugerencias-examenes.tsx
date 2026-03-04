import { useRouter } from 'expo-router';
import { StyleSheet, View, ScrollView, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { EXAMENES_POR_ACTIVIDAD } from '@/constants/examenesPorActividad';

export default function SugerenciasExamenesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');

  return (
    <ThemedView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.headerTitle}>
          Sugerencias de exámenes
        </ThemedText>
      </View>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <View style={[styles.introIcon, { backgroundColor: primaryColor + '25' }]}>
            <Ionicons name="medical-outline" size={32} color={primaryColor} />
          </View>
          <ThemedText style={styles.headerTitle}>Exámenes por actividad laboral</ThemedText>
          <ThemedText style={styles.headerSubtitle}>
            Consulta qué exámenes debe realizar tu personal según su puesto de trabajo
          </ThemedText>
        </View>

        {EXAMENES_POR_ACTIVIDAD.map((actividad) => (
          <View key={actividad.id} style={[styles.card, { borderColor: primaryColor + '25' }]}>
            <View style={styles.cardHeader}>
              <View style={[styles.cardIcon, { backgroundColor: primaryColor + '18' }]}>
                <Ionicons name={actividad.icon as any} size={24} color={primaryColor} />
              </View>
              <View style={styles.cardTitleWrap}>
                <ThemedText style={[styles.cardTitle, { color: primaryColor }]}>{actividad.titulo}</ThemedText>
                <ThemedText style={styles.cardDesc}>{actividad.descripcion}</ThemedText>
              </View>
            </View>
            <View style={styles.examenesList}>
              {actividad.examenes.map((ex, i) => (
                <View key={i} style={styles.examenItem}>
                  <View style={[styles.examenBullet, { backgroundColor: primaryColor }]} />
                  <View style={styles.examenContent}>
                    <ThemedText style={styles.examenNombre}>{ex.nombre}</ThemedText>
                    {ex.motivo && (
                      <ThemedText style={styles.examenMotivo}>{ex.motivo}</ThemedText>
                    )}
                  </View>
                </View>
              ))}
            </View>
          </View>
        ))}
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 12,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerTitle: { flex: 1 },
  intro: {
    alignItems: 'center',
    marginBottom: 28,
  },
  introIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  introTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  introSubtitle: {
    fontSize: 15,
    opacity: 0.75,
    textAlign: 'center',
    lineHeight: 22,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    marginBottom: 16,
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
