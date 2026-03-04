import { useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Pressable,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useRouter } from 'expo-router';
import type { Cotizacion } from '@/constants/ventasData';

const CLIENTE_ID_DEMO = 1;

type FiltroTipo = 'RECIBIDAS' | 'ENVIADAS';

function getEstadoRecibida(estado: Cotizacion['estado']): { label: string; color: string; bgColor: string } {
  switch (estado) {
    case 'ENVIADA':
    case 'BORRADOR':
      return { label: 'Pendiente', color: '#1b9cd9', bgColor: '#1b9cd918' };
    case 'APROBADA':
      return { label: 'Aprobado', color: '#16a34a', bgColor: '#16a34a18' };
    case 'RECHAZADA':
      return { label: 'Rechazado', color: '#dc2626', bgColor: '#dc262618' };
    default:
      return { label: 'Pendiente', color: '#1b9cd9', bgColor: '#1b9cd918' };
  }
}

function getEstadoEnviada(estado: Cotizacion['estado']): { label: string; color: string; bgColor: string } {
  switch (estado) {
    case 'ENVIADA':
    case 'BORRADOR':
      return { label: 'Pendiente', color: '#f59e0b', bgColor: '#f59e0b18' };
    case 'APROBADA':
      return { label: 'Aceptada', color: '#16a34a', bgColor: '#16a34a18' };
    case 'RECHAZADA':
      return { label: 'Rechazada', color: '#dc2626', bgColor: '#dc262618' };
    default:
      return { label: 'Pendiente', color: '#f59e0b', bgColor: '#f59e0b18' };
  }
}

export function ClienteCotizaciones() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const { pedidos, cotizaciones, aprobarCotizacionCliente, rechazarCotizacionCliente } = useVentasContext();

  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>('RECIBIDAS');
  const [modalRechazar, setModalRechazar] = useState<{ cotId: number } | null>(null);
  const [modalPendiente, setModalPendiente] = useState<Cotizacion | null>(null);
  const [mensajeRechazo, setMensajeRechazo] = useState('');

  const misPedidos = pedidos.filter((p) => p.cliente_id === CLIENTE_ID_DEMO);
  const cotizacionesRecibidas = cotizaciones.filter(
    (c) => c.creador_tipo !== 'CLIENTE' && misPedidos.some((p) => p.id === c.pedido_id)
  );
  const cotizacionesEnviadas = cotizaciones.filter(
    (c) => c.creador_tipo === 'CLIENTE' && misPedidos.some((p) => p.id === c.pedido_id)
  );
  const pedidosDisponiblesParaCotizar = misPedidos.filter(
    (p) =>
      (p.estado === 'PENDIENTE' || p.estado === 'LISTO_PARA_COTIZACION' || p.estado === 'COTIZACION_RECHAZADA') &&
      !cotizaciones.some((c) => c.pedido_id === p.id && c.creador_tipo === 'CLIENTE' && c.estado !== 'RECHAZADA')
  );

  const listaActual = filtroTipo === 'RECIBIDAS' ? cotizacionesRecibidas : cotizacionesEnviadas;
  const getEstado = filtroTipo === 'RECIBIDAS' ? getEstadoRecibida : getEstadoEnviada;

  // Ordenar: pendientes primero
  const listaOrdenada = [...listaActual].sort((a, b) => {
    const aPend = a.estado === 'ENVIADA' ? 1 : 0;
    const bPend = b.estado === 'ENVIADA' ? 1 : 0;
    return bPend - aPend;
  });

  const handleNuevaCotizacion = () => {
    if (pedidosDisponiblesParaCotizar.length === 1) {
      router.push({ pathname: '/nueva-cotizacion', params: { pedidoId: String(pedidosDisponiblesParaCotizar[0].id), desdeCliente: '1' } });
    } else {
      router.push({ pathname: '/nueva-cotizacion', params: { desdeCliente: '1' } });
    }
  };

  const handleRechazar = () => {
    if (modalRechazar) {
      rechazarCotizacionCliente(modalRechazar.cotId, mensajeRechazo || undefined);
      setModalRechazar(null);
      setModalPendiente(null);
      setMensajeRechazo('');
    }
  };

  return (
    <View style={styles.container}>
      {/* Barra superior: filtros + botón */}
      <View style={styles.toolbar}>
        <View style={styles.filtroRow}>
          <TouchableOpacity
            style={[
              styles.filtroChip,
              { borderColor: primaryColor },
              filtroTipo === 'RECIBIDAS' && { backgroundColor: primaryColor },
            ]}
            onPress={() => setFiltroTipo('RECIBIDAS')}
            activeOpacity={0.8}
          >
            <ThemedText
              style={[
                styles.filtroChipText,
                { color: filtroTipo === 'RECIBIDAS' ? '#fff' : primaryColor },
              ]}
            >
              Recibidas
            </ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filtroChip,
              { borderColor: primaryColor },
              filtroTipo === 'ENVIADAS' && { backgroundColor: primaryColor },
            ]}
            onPress={() => setFiltroTipo('ENVIADAS')}
            activeOpacity={0.8}
          >
            <ThemedText
              style={[
                styles.filtroChipText,
                { color: filtroTipo === 'ENVIADAS' ? '#fff' : primaryColor },
              ]}
            >
              Enviadas
            </ThemedText>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {listaOrdenada.length === 0 ? (
          <View style={[styles.emptyState, { borderColor: primaryColor + '20' }]}>
            <View style={[styles.emptyIcon, { backgroundColor: primaryColor + '12' }]}>
              <Ionicons name="document-text-outline" size={44} color={primaryColor} />
            </View>
            <ThemedText style={styles.emptyTitle}>
              {filtroTipo === 'RECIBIDAS' ? 'Sin cotizaciones recibidas' : 'Sin cotizaciones enviadas'}
            </ThemedText>
            <ThemedText style={styles.emptyDesc}>
              {filtroTipo === 'RECIBIDAS'
                ? 'Las cotizaciones que te envíe el equipo aparecerán aquí'
                : 'Crea una cotización desde uno de tus pedidos para enviarla al equipo'}
            </ThemedText>
            {filtroTipo === 'ENVIADAS' && pedidosDisponiblesParaCotizar.length > 0 && (
              <TouchableOpacity style={[styles.btnEmpty, { backgroundColor: primaryColor }]} onPress={handleNuevaCotizacion}>
                <ThemedText style={styles.btnEmptyText}>Crear cotización</ThemedText>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          listaOrdenada.map((cot) => {
            const estadoInfo = getEstado(cot.estado);
            const esPendiente = cot.estado === 'ENVIADA' && cot.creador_tipo !== 'CLIENTE';
            return (
              <TouchableOpacity
                key={cot.id}
                style={[styles.card, { borderLeftColor: estadoInfo.color }]}
                onPress={() => (esPendiente ? setModalPendiente(cot) : router.push({ pathname: '/detalle-pedido', params: { id: String(cot.pedido_id) } }))}
                activeOpacity={0.8}
              >
                <View style={styles.cardMain}>
                  <View style={styles.cardLeft}>
                    <ThemedText style={[styles.cardNumero, { color: primaryColor }]}>{cot.numero_cotizacion}</ThemedText>
                    <ThemedText style={styles.cardPedido}>Pedido {cot.pedido_numero}</ThemedText>
                  </View>
                  <View style={[styles.badge, { backgroundColor: estadoInfo.bgColor }]}>
                    <ThemedText style={[styles.badgeText, { color: estadoInfo.color }]}>{estadoInfo.label}</ThemedText>
                  </View>
                </View>
                <View style={styles.cardFooter}>
                  <ThemedText style={[styles.cardTotal, { color: primaryColor }]}>S/ {cot.total.toFixed(2)}</ThemedText>
                  {esPendiente && (
                    <View style={styles.cardAction}>
                      <ThemedText style={[styles.cardActionText, { color: primaryColor }]}>Revisar</ThemedText>
                      <Ionicons name="chevron-forward" size={16} color={primaryColor} />
                    </View>
                  )}
                </View>
                {cot.estado === 'RECHAZADA' && cot.mensaje_rechazo && (
                  <View style={styles.rechazoBox}>
                    <ThemedText style={styles.rechazoText} numberOfLines={2}>{cot.mensaje_rechazo}</ThemedText>
                  </View>
                )}
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* Modal: detalle pendiente + aprobar/rechazar */}
      <Modal visible={!!modalPendiente} animationType="fade" transparent statusBarTranslucent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalPendiente(null)}>
          <Pressable style={styles.modalBox} onPress={(e) => e.stopPropagation()}>
            {modalPendiente && modalPendiente.creador_tipo !== 'CLIENTE' && (
              <>
                <View style={styles.modalHeader}>
                  <ThemedText style={styles.modalTitle}>{modalPendiente.numero_cotizacion}</ThemedText>
                  <TouchableOpacity onPress={() => setModalPendiente(null)} hitSlop={12}>
                    <Ionicons name="close" size={24} color="#666" />
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setModalPendiente(null);
                    router.push({ pathname: '/detalle-pedido', params: { id: String(modalPendiente.pedido_id) } });
                  }}
                  style={[styles.modalPedidoLink, { borderColor: primaryColor + '30' }]}
                >
                  <Ionicons name="document-text-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.modalPedido, { color: primaryColor }]}>Pedido {modalPendiente.pedido_numero}</ThemedText>
                  <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                </TouchableOpacity>
                <View style={[styles.modalItems, { borderColor: primaryColor + '20' }]}>
                  {modalPendiente.items.map((i, idx) => (
                    <View key={i.examen_id} style={[styles.modalItem, idx < modalPendiente.items.length - 1 && styles.modalItemBorder]}>
                      <ThemedText style={styles.modalItemNombre}>{i.nombre}</ThemedText>
                      <ThemedText style={styles.modalItemMeta}>x{i.cantidad}</ThemedText>
                      <ThemedText style={[styles.modalItemPrecio, { color: primaryColor }]}>S/ {(i.precio_final * i.cantidad).toFixed(2)}</ThemedText>
                    </View>
                  ))}
                </View>
                <View style={[styles.modalTotal, { borderTopColor: primaryColor + '25' }]}>
                  <ThemedText style={styles.modalTotalLabel}>Total</ThemedText>
                  <ThemedText style={[styles.modalTotalVal, { color: primaryColor }]}>S/ {modalPendiente.total.toFixed(2)}</ThemedText>
                </View>
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.modalBtnRechazar]}
                    onPress={() => {
                      setModalPendiente(null);
                      setModalRechazar({ cotId: modalPendiente.id });
                    }}
                  >
                    <Ionicons name="close-circle-outline" size={20} color="#dc2626" />
                    <ThemedText style={styles.modalBtnRechazarText}>Rechazar</ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalBtn, { backgroundColor: primaryColor }]}
                    onPress={() => {
                      aprobarCotizacionCliente(modalPendiente.id);
                      setModalPendiente(null);
                    }}
                  >
                    <Ionicons name="checkmark-circle-outline" size={20} color="#fff" />
                    <ThemedText style={styles.modalBtnAprobarText}>Aprobar</ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: rechazar con mensaje */}
      <Modal visible={!!modalRechazar} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <ThemedText style={styles.modalTitle}>Rechazar cotización</ThemedText>
            <ThemedText style={styles.modalSubtitle}>Mensaje opcional (motivo del rechazo):</ThemedText>
            <TextInput
              style={[styles.textArea, { borderColor: primaryColor + '40' }]}
              multiline
              numberOfLines={4}
              value={mensajeRechazo}
              onChangeText={setMensajeRechazo}
              placeholder="Ej: Los precios superan nuestro presupuesto..."
              placeholderTextColor="#999"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalBtnCancel} onPress={() => { setModalRechazar(null); setMensajeRechazo(''); }}>
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalBtn, { backgroundColor: '#dc2626' }]} onPress={handleRechazar}>
                <ThemedText style={styles.modalBtnAprobarText}>Rechazar</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    marginBottom: 20,
  },
  filtroRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 10,
  },
  filtroChip: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtroChipText: { fontSize: 15, fontWeight: '600' },
  btnNueva: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  btnNuevaText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 32 },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 8,
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  emptyDesc: { fontSize: 14, opacity: 0.75, textAlign: 'center', lineHeight: 20, marginBottom: 20 },
  btnEmpty: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
  btnEmptyText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#f0f0f0',
  },
  cardMain: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  cardLeft: { flex: 1 },
  cardNumero: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  cardPedido: { fontSize: 13, opacity: 0.7 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTotal: { fontSize: 17, fontWeight: '700' },
  cardAction: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardActionText: { fontSize: 14, fontWeight: '600' },
  rechazoBox: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f5f5f5' },
  rechazoText: { fontSize: 13, opacity: 0.8, fontStyle: 'italic' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
    width: '100%',
    maxWidth: 380,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  modalPedidoLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 20,
  },
  modalPedido: { fontSize: 15, fontWeight: '600', flex: 1 },
  modalItems: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 20 },
  modalItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  modalItemBorder: { borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  modalItemNombre: { flex: 1, fontSize: 14 },
  modalItemMeta: { fontSize: 14, opacity: 0.7, marginRight: 12 },
  modalItemPrecio: { fontSize: 14, fontWeight: '600' },
  modalTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 16, borderTopWidth: 1, marginBottom: 24 },
  modalTotalLabel: { fontSize: 16, fontWeight: '700' },
  modalTotalVal: { fontSize: 20, fontWeight: '700' },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'center' },
  modalBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 24, borderRadius: 14 },
  modalBtnRechazar: { borderWidth: 1, borderColor: '#dc2626' },
  modalBtnRechazarText: { color: '#dc2626', fontWeight: '600' },
  modalBtnAprobarText: { color: '#fff', fontWeight: '600' },
  modalBtnCancel: { paddingVertical: 14, paddingHorizontal: 24 },
  modalSubtitle: { fontSize: 14, opacity: 0.8, marginBottom: 12 },
  textArea: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    minHeight: 90,
    textAlignVertical: 'top',
    marginBottom: 24,
    fontSize: 15,
  },
});
