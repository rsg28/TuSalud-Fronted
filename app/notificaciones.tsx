import { useState } from 'react';
import { StyleSheet, View, Switch } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useIsDesktop } from '@/hooks/use-is-web';

export default function NotificacionesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const isDesktop = useIsDesktop();

  const [pedidos, setPedidos] = useState(true);
  const [recordatorios, setRecordatorios] = useState(true);
  const [promociones, setPromociones] = useState(false);

  const sectionSurface = {
    borderColor: primaryColor + '25',
    backgroundColor: cardBackground,
    borderLeftWidth: 4,
    borderLeftColor: primaryColor,
  };

  return (
    <TuSaludScreenShell
      title="Notificaciones"
      onBack={() => router.back()}
      maxContentWidth={960}
      showsVerticalScrollIndicator={isDesktop}
    >
      <View style={[styles.section, sectionSurface]}>
        <ThemedText style={[styles.sectionTitle, { color: primaryColor }]}>Tipos de notificación</ThemedText>

        <View style={[styles.row, styles.rowSwitch]}>
          <View style={styles.rowLeft}>
            <Ionicons name="document-text-outline" size={22} color={primaryColor} />
            <View>
              <ThemedText style={styles.rowLabel}>Pedidos y cotizaciones</ThemedText>
              <ThemedText style={styles.rowSub}>Estado de pedidos, cotizaciones aprobadas o rechazadas</ThemedText>
            </View>
          </View>
          <Switch
            value={pedidos}
            onValueChange={setPedidos}
            trackColor={{ false: '#e2e8f0', true: primaryColor + '80' }}
            thumbColor={pedidos ? primaryColor : '#f8fafc'}
          />
        </View>

        <View style={[styles.row, styles.rowSwitch]}>
          <View style={styles.rowLeft}>
            <Ionicons name="alarm-outline" size={22} color={primaryColor} />
            <View>
              <ThemedText style={styles.rowLabel}>Recordatorios</ThemedText>
              <ThemedText style={styles.rowSub}>Recordatorios de fechas de exámenes o vencimientos</ThemedText>
            </View>
          </View>
          <Switch
            value={recordatorios}
            onValueChange={setRecordatorios}
            trackColor={{ false: '#e2e8f0', true: primaryColor + '80' }}
            thumbColor={recordatorios ? primaryColor : '#f8fafc'}
          />
        </View>

        <View style={[styles.row, styles.rowSwitch, styles.rowSwitchLast]}>
          <View style={styles.rowLeft}>
            <Ionicons name="megaphone-outline" size={22} color={primaryColor} />
            <View>
              <ThemedText style={styles.rowLabel}>Promociones y novedades</ThemedText>
              <ThemedText style={styles.rowSub}>Ofertas y noticias de TuSalud</ThemedText>
            </View>
          </View>
          <Switch
            value={promociones}
            onValueChange={setPromociones}
            trackColor={{ false: '#e2e8f0', true: primaryColor + '80' }}
            thumbColor={promociones ? primaryColor : '#f8fafc'}
          />
        </View>
      </View>

      <ThemedText style={styles.footerHint}>
        Los cambios se guardan automáticamente. Las notificaciones push dependen de la configuración del dispositivo.
      </ThemedText>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  section: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 16, letterSpacing: 0.2 },
  row: { marginBottom: 8 },
  rowSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  rowSwitchLast: { borderBottomWidth: 0 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, marginRight: 12 },
  rowLabel: { fontSize: 16, fontWeight: '600' },
  rowSub: { fontSize: 12, opacity: 0.7, marginTop: 2 },
  footerHint: { fontSize: 12, opacity: 0.7 },
});
