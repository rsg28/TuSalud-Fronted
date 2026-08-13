import { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
  RefreshControl,
  Modal,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import {
  useNotificaciones,
  type Notificacion,
  type NotificacionTipo,
} from '@/hooks/useNotificaciones';
import { storage } from '@/services/storage';

const SCREEN_MAX_WIDTH = 880;

const TIPO_META: Record<
  NotificacionTipo,
  { icon: keyof typeof Ionicons.glyphMap; label: string; color: string }
> = {
  COTIZACION_CREADA: { icon: 'document-text-outline', label: 'Cotización', color: '#2563eb' },
  PERFIL_ASIGNADO: { icon: 'medkit-outline', label: 'Perfil asignado', color: '#16a34a' },
  MENSAJE: { icon: 'chatbubble-ellipses-outline', label: 'Mensaje', color: '#6366f1' },
  RESPUESTA: { icon: 'return-down-back-outline', label: 'Mensaje', color: '#6366f1' },
};

function formatearFecha(iso: string): string {
  try {
    const d = new Date(iso);
    const ahora = Date.now();
    const diffMs = ahora - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'hace instantes';
    if (diffMin < 60) return `hace ${diffMin} min`;
    const diffHs = Math.floor(diffMin / 60);
    if (diffHs < 24) return `hace ${diffHs} h`;
    return d.toLocaleString('es-PE', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

type DeleteDialogState =
  | { type: 'confirm_one'; notif: Notificacion }
  | { type: 'confirm_all' }
  | { type: 'error'; message: string };

export default function NotificacionesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const modalSheetBg = useThemeColor({ light: '#ffffff', dark: '#1e293b' }, 'cardBackground');

  const {
    listarMias,
    marcarLeida,
    marcarTodasLeidas,
    eliminar,
    eliminarTodas,
  } = useNotificaciones();

  const [items, setItems] = useState<Notificacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accionEnCurso, setAccionEnCurso] = useState<number | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const data = await listarMias({ limit: 200 });
      setItems(data);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudieron cargar las notificaciones');
    } finally {
      setCargando(false);
    }
  }, [listarMias]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useFocusEffect(
    useCallback(() => {
      cargar();
    }, [cargar])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await listarMias({ limit: 200 });
      setItems(data);
    } catch {
      /* no-op */
    } finally {
      setRefreshing(false);
    }
  }, [listarMias]);

  const totalNoLeidas = items.filter((n) => !n.leida).length;

  /**
   * Marca como leída sin removerla de la lista; el ítem sigue visible y solo
   * pierde el indicador rojo. Si el usuario quiere ocultarlas, debe usar
   * "Eliminar" explícitamente.
   */
  const handleTapNotificacion = useCallback(
    async (n: Notificacion) => {
      if (!n.leida) {
        setItems((prev) =>
          prev.map((x) => (x.id === n.id ? { ...x, leida: 1 } : x))
        );
        try {
          await marcarLeida(n.id);
        } catch {
          setItems((prev) =>
            prev.map((x) => (x.id === n.id ? { ...x, leida: 0 } : x))
          );
        }
      }

      const ctx = n.contexto_json;
      if (!ctx || typeof ctx !== 'object') return;

      const user = await storage.getUser();
      const rol = (user?.rol || '').toLowerCase();
      const esPersonal = rol === 'vendedor' || rol === 'manager';

      if (ctx.cotizacion_id != null) {
        const evento =
          ctx && typeof ctx === 'object' && 'evento' in ctx
            ? String((ctx as { evento?: string }).evento ?? '')
            : '';
        if (
          esPersonal &&
          ctx.pedido_id != null &&
          evento === 'COTIZACION_RECIBIDA_DEL_CLIENTE'
        ) {
          router.push({
            pathname: '/nueva-cotizacion',
            params: {
              pedidoId: String(ctx.pedido_id),
              cotizacionId: String(ctx.cotizacion_id),
            },
          });
        } else {
          router.push({
            pathname: esPersonal ? '/ver-cotizacion' : '/ver-cotizacion-cliente',
            params: { cotizacionId: String(ctx.cotizacion_id) },
          });
        }
      } else if (ctx.pedido_id != null) {
        router.push({ pathname: '/detalle-pedido', params: { id: String(ctx.pedido_id) } });
      } else if (ctx.solicitud_id != null && ctx.pedido_id != null) {
        router.push({ pathname: '/detalle-pedido', params: { id: String(ctx.pedido_id) } });
      }
    },
    [marcarLeida, router]
  );

  const handleMarcarTodas = useCallback(async () => {
    if (totalNoLeidas === 0) return;
    setItems((prev) => prev.map((n) => ({ ...n, leida: 1 })));
    try {
      await marcarTodasLeidas();
    } catch {
      // best-effort
    }
  }, [marcarTodasLeidas, totalNoLeidas]);

  const ejecutarEliminarUna = useCallback(
    async (n: Notificacion) => {
      setDeleteDialog(null);
      setAccionEnCurso(n.id);
      const snapshot = items;
      setItems((prev) => prev.filter((x) => x.id !== n.id));
      try {
        await eliminar(n.id);
      } catch (err: any) {
        setItems(snapshot);
        setDeleteDialog({
          type: 'error',
          message: err?.message || 'No se pudo eliminar la notificación',
        });
      } finally {
        setAccionEnCurso(null);
      }
    },
    [eliminar, items]
  );

  const ejecutarEliminarTodas = useCallback(async () => {
    setDeleteDialog(null);
    if (items.length === 0) return;
    const snapshot = items;
    setItems([]);
    try {
      await eliminarTodas();
    } catch (err: any) {
      setItems(snapshot);
      setDeleteDialog({
        type: 'error',
        message: err?.message || 'No se pudieron eliminar las notificaciones',
      });
    }
  }, [eliminarTodas, items]);

  const solicitarEliminarUna = useCallback((n: Notificacion) => {
    setDeleteDialog({ type: 'confirm_one', notif: n });
  }, []);

  const solicitarEliminarTodas = useCallback(() => {
    if (items.length === 0) return;
    setDeleteDialog({ type: 'confirm_all' });
  }, [items.length]);

  return (
    <TuSaludScreenShell
      title="Notificaciones"
      onBack={() => router.back()}
      maxContentWidth={SCREEN_MAX_WIDTH}
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={primaryColor}
            colors={[primaryColor]}
          />
        ),
      }}
    >
      {items.length > 0 ? (
        <View style={styles.toolbarRow}>
          {totalNoLeidas > 0 ? (
            <TouchableOpacity
              style={[styles.toolbarBtn, { borderColor: primaryColor + '55', backgroundColor: primaryColor + '12' }]}
              onPress={handleMarcarTodas}
              activeOpacity={0.75}
            >
              <Ionicons name="checkmark-done" size={16} color={primaryColor} />
              <ThemedText style={[styles.toolbarBtnText, { color: primaryColor }]}>
                Marcar leídas
              </ThemedText>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.toolbarBtn, styles.toolbarBtnDanger]}
            onPress={solicitarEliminarTodas}
            activeOpacity={0.75}
          >
            <Ionicons name="trash-outline" size={16} color="#dc2626" />
            <ThemedText style={[styles.toolbarBtnText, { color: '#dc2626' }]}>
              Eliminar todas
            </ThemedText>
          </TouchableOpacity>
        </View>
      ) : null}

      {cargando ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={{ marginTop: 8, opacity: 0.8 }}>Cargando…</ThemedText>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="notifications-off-outline" size={42} color={textColor + '88'} />
          <ThemedText style={styles.emptyText}>
            No tienes notificaciones.
          </ThemedText>
          <ThemedText style={[styles.emptyHint, { color: textMuted }]}>
            Las notificaciones se eliminan automáticamente después de 24 horas.
          </ThemedText>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {items.map((n) => {
            const meta = TIPO_META[n.tipo] ?? TIPO_META.MENSAJE;
            const noLeida = !n.leida;
            const procesando = accionEnCurso === n.id;
            // Atribución del remitente: si la notif vino del cliente y la lees
            // como vendedor, mostramos "de Cliente · Nombre" y viceversa.
            const remitenteEtiqueta = n.remitente_nombre
              ? n.remitente_rol === 'cliente'
                ? `Cliente · ${n.remitente_nombre}`
                : n.remitente_rol === 'vendedor'
                  ? `Vendedor · ${n.remitente_nombre}`
                  : n.remitente_rol === 'manager'
                    ? `Manager · ${n.remitente_nombre}`
                    : n.remitente_nombre
              : 'Sistema';

            return (
              <View
                key={n.id}
                style={[
                  styles.notifCard,
                  {
                    backgroundColor: cardBackground,
                    borderColor: noLeida ? meta.color + '80' : borderColor,
                  },
                ]}
              >
                <TouchableOpacity
                  onPress={() => handleTapNotificacion(n)}
                  activeOpacity={0.85}
                  style={styles.notifHeader}
                >
                  <View style={[styles.iconBubble, { backgroundColor: meta.color + '18' }]}>
                    <Ionicons name={meta.icon} size={20} color={meta.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.notifTopRow}>
                      <ThemedText style={[styles.notifTipoTag, { color: meta.color }]}>
                        {meta.label}
                      </ThemedText>
                      {noLeida ? (
                        <View style={styles.unreadDot} />
                      ) : null}
                      <ThemedText style={[styles.notifFecha, { color: textMuted }]}>
                        {formatearFecha(n.created_at)}
                      </ThemedText>
                    </View>
                    <ThemedText
                      style={[styles.notifTitulo, noLeida && { fontWeight: '700' }]}
                      numberOfLines={2}
                    >
                      {n.titulo}
                    </ThemedText>
                    {n.mensaje ? (
                      <ThemedText style={[styles.notifMensaje, { color: textMuted }]} numberOfLines={4}>
                        {n.mensaje}
                      </ThemedText>
                    ) : null}
                    <View style={styles.notifMetaRow}>
                      <Ionicons name="person-outline" size={11} color={textMuted} />
                      <ThemedText style={[styles.notifMetaText, { color: textMuted }]} numberOfLines={1}>
                        {remitenteEtiqueta}
                      </ThemedText>
                    </View>
                  </View>
                </TouchableOpacity>

                <View style={[styles.actionsRow, { backgroundColor: surfaceSubtle, borderTopColor: borderColor }]}>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => solicitarEliminarUna(n)}
                    disabled={procesando}
                    activeOpacity={0.7}
                  >
                    {procesando ? (
                      <ActivityIndicator size="small" color="#dc2626" />
                    ) : (
                      <>
                        <Ionicons name="trash-outline" size={16} color="#dc2626" />
                        <ThemedText style={[styles.actionBtnText, { color: '#dc2626' }]}>
                          Eliminar
                        </ThemedText>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
      )}

      <Modal
        visible={deleteDialog != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteDialog(null)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setDeleteDialog(null)}>
          <Pressable
            style={[
              styles.modalSheet,
              { backgroundColor: modalSheetBg, borderColor: borderColor },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {deleteDialog?.type === 'error' ? (
              <>
                <View style={[styles.modalIconWrap, { backgroundColor: '#dc262618' }]}>
                  <Ionicons name="alert-circle-outline" size={28} color="#dc2626" />
                </View>
                <ThemedText style={styles.modalTitle}>No se pudo completar</ThemedText>
                <ThemedText style={[styles.modalBody, { color: textMuted }]}>
                  {deleteDialog.message}
                </ThemedText>
                <TouchableOpacity
                  style={[styles.modalPrimaryBtn, { backgroundColor: primaryColor }]}
                  onPress={() => setDeleteDialog(null)}
                  activeOpacity={0.85}
                >
                  <ThemedText style={styles.modalPrimaryBtnText}>Entendido</ThemedText>
                </TouchableOpacity>
              </>
            ) : deleteDialog?.type === 'confirm_one' ? (
              <>
                <View style={[styles.modalIconWrap, { backgroundColor: '#dc262618' }]}>
                  <Ionicons name="trash-outline" size={26} color="#dc2626" />
                </View>
                <ThemedText style={styles.modalTitle}>¿Eliminar esta notificación?</ThemedText>
                <ThemedText style={[styles.modalBody, { color: textMuted }]} numberOfLines={3}>
                  {deleteDialog.notif.titulo}
                </ThemedText>
                <View style={styles.modalActionsRow}>
                  <TouchableOpacity
                    style={[styles.modalSecondaryBtn, { borderColor }]}
                    onPress={() => setDeleteDialog(null)}
                    activeOpacity={0.85}
                  >
                    <ThemedText style={[styles.modalSecondaryBtnText, { color: textColor }]}>
                      Cancelar
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalDangerBtn, { backgroundColor: '#dc2626' }]}
                    onPress={() => ejecutarEliminarUna(deleteDialog.notif)}
                    activeOpacity={0.85}
                  >
                    <ThemedText style={styles.modalPrimaryBtnText}>Eliminar</ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            ) : deleteDialog?.type === 'confirm_all' ? (
              <>
                <View style={[styles.modalIconWrap, { backgroundColor: '#dc262618' }]}>
                  <Ionicons name="trash-outline" size={26} color="#dc2626" />
                </View>
                <ThemedText style={styles.modalTitle}>¿Eliminar todas las notificaciones?</ThemedText>
                <ThemedText style={[styles.modalBody, { color: textMuted }]}>
                  Esta acción no se puede deshacer. Se borrarán {items.length} notificación
                  {items.length !== 1 ? 'es' : ''} de tu bandeja.
                </ThemedText>
                <View style={styles.modalActionsRow}>
                  <TouchableOpacity
                    style={[styles.modalSecondaryBtn, { borderColor }]}
                    onPress={() => setDeleteDialog(null)}
                    activeOpacity={0.85}
                  >
                    <ThemedText style={[styles.modalSecondaryBtnText, { color: textColor }]}>
                      Cancelar
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalDangerBtn, { backgroundColor: '#dc2626' }]}
                    onPress={ejecutarEliminarTodas}
                    activeOpacity={0.85}
                  >
                    <ThemedText style={styles.modalPrimaryBtnText}>Eliminar todas</ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  toolbarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  toolbarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: 'transparent',
    borderColor: '#dc262640',
  },
  toolbarBtnDanger: {
    borderColor: '#dc262655',
    backgroundColor: '#dc262610',
  },
  toolbarBtnText: { fontSize: 13, fontWeight: '600' },
  loadingWrap: { paddingVertical: 32, alignItems: 'center', justifyContent: 'center' },
  emptyWrap: { paddingVertical: 60, alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyText: { fontSize: 15, fontWeight: '600', textAlign: 'center', paddingHorizontal: 24 },
  emptyHint: { fontSize: 12, textAlign: 'center', paddingHorizontal: 32 },
  notifCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 },
      android: { elevation: 1 },
      default: {},
    }),
  },
  notifHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  iconBubble: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 3,
  },
  notifTipoTag: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  notifFecha: { marginLeft: 'auto', fontSize: 11 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#dc2626' },
  notifTitulo: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  notifMensaje: { fontSize: 13, marginTop: 4, lineHeight: 18 },
  notifMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
  notifMetaText: { fontSize: 11, fontWeight: '500' },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  actionBtnText: { fontSize: 12, fontWeight: '600' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
    alignItems: 'stretch',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.2, shadowRadius: 24 },
      android: { elevation: 12 },
      default: {},
    }),
  },
  modalIconWrap: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 10 },
  modalBody: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 20 },
  modalActionsRow: { flexDirection: 'row', gap: 10 },
  modalPrimaryBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalPrimaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  modalSecondaryBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  modalSecondaryBtnText: { fontSize: 15, fontWeight: '600' },
  modalDangerBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
});
