import { useState } from 'react';
import { StyleSheet, View, ScrollView, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { PRECIOS_BASE } from '@/constants/ventasData';
import { useRouter } from 'expo-router';

const CLIENTE_ID_DEMO = 1;

export function ClienteRevision() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { pedidos, getPacientesPorPedido } = useVentasContext();

  const [pedidoExpandido, setPedidoExpandido] = useState<number | null>(null);

  const misPedidos = pedidos.filter((p) => p.cliente_id === CLIENTE_ID_DEMO);

  const getNombreExamen = (id: number) => PRECIOS_BASE.find((e) => e.id === id)?.nombre || `Examen ${id}`;

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {misPedidos.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="clipboard-outline" size={48} color="#ccc" />
            <ThemedText style={styles.emptyText}>No hay pedidos para revisar</ThemedText>
          </View>
        ) : (
          misPedidos.map((p) => {
            const pacientes = getPacientesPorPedido(p.id);
            const expandido = pedidoExpandido === p.id;

            const totalExamenes = pacientes.reduce(
              (s, pa) => s + pa.examenes_asignados.length,
              0
            );
            const completados = pacientes.reduce(
              (s, pa) => s + pa.examenes_completados.length,
              0
            );
            const pendientes = totalExamenes - completados;
            const pct = totalExamenes > 0 ? Math.round((completados / totalExamenes) * 100) : 0;

            return (
              <View key={p.id} style={[styles.card, { borderColor: primaryColor + '30' }]}>
                <View style={styles.cardHeader}>
                  <TouchableOpacity
                    onPress={() => router.push({ pathname: '/detalle-pedido', params: { id: String(p.id) } })}
                    activeOpacity={0.8}
                  >
                    <ThemedText style={[styles.numero, { color: primaryColor }]}>
                      {p.numero_pedido}
                    </ThemedText>
                    <ThemedText style={styles.progressText}>
                      {completados}/{totalExamenes} exámenes realizados ({pct}%)
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setPedidoExpandido(expandido ? null : p.id)}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={expandido ? 'chevron-up' : 'chevron-down'}
                      size={24}
                      color={primaryColor}
                    />
                  </TouchableOpacity>
                </View>

                <View style={styles.barContainer}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        width: `${pct}%`,
                        backgroundColor: primaryColor,
                      },
                    ]}
                  />
                </View>

                {expandido && (
                  <View style={styles.detalle}>
                    {pacientes.map((pa) => {
                      const totalPa = pa.examenes_asignados.length;
                      const hechosPa = pa.examenes_completados.length;
                      const completo = hechosPa >= totalPa;
                      return (
                        <View key={pa.id} style={styles.pacienteRow}>
                          <View style={styles.pacienteInfo}>
                            <ThemedText style={styles.pacienteNombre}>{pa.nombre_completo}</ThemedText>
                            <ThemedText style={styles.pacienteDni}>{pa.dni}</ThemedText>
                          </View>
                          <View style={styles.examenesStatus}>
                            {pa.examenes_asignados.map((exId) => {
                              const hecho = pa.examenes_completados.includes(exId);
                              return (
                                <View
                                  key={exId}
                                  style={[
                                    styles.examenChip,
                                    hecho && { backgroundColor: primaryColor + '30' },
                                  ]}
                                >
                                  <Ionicons
                                    name={hecho ? 'checkmark-circle' : 'ellipse-outline'}
                                    size={16}
                                    color={hecho ? primaryColor : '#999'}
                                  />
                                  <ThemedText
                                    style={[styles.examenNombre, hecho && { fontWeight: '600' }]}
                                  >
                                    {getNombreExamen(exId)}
                                  </ThemedText>
                                </View>
                              );
                            })}
                          </View>
                          <View
                            style={[
                              styles.estadoBadge,
                              completo && { backgroundColor: '#04e40020' },
                            ]}
                          >
                            <ThemedText
                              style={[
                                styles.estadoText,
                                completo && { color: '#269b24' },
                              ]}
                            >
                              {completo ? 'Completo' : `${hechosPa}/${totalPa}`}
                            </ThemedText>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingBottom: 24, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  numero: { fontSize: 16, fontWeight: '700' },
  progressText: { fontSize: 13, opacity: 0.7, marginTop: 4 },
  barContainer: {
    height: 6,
    backgroundColor: '#eee',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 12,
  },
  barFill: { height: '100%', borderRadius: 3 },
  detalle: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#eee' },
  pacienteRow: {
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f5f5f5',
    position: 'relative',
  },
  pacienteInfo: { marginBottom: 8 },
  pacienteNombre: { fontSize: 14, fontWeight: '600' },
  pacienteDni: { fontSize: 12, opacity: 0.6 },
  examenesStatus: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  examenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#f5f5f5',
  },
  examenNombre: { fontSize: 12 },
  estadoBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#ffaa0020',
  },
  estadoText: { fontSize: 11, fontWeight: '600', color: '#cc8800' },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: { fontSize: 16, opacity: 0.6, marginTop: 12 },
});
