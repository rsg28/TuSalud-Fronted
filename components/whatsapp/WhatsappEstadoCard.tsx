import { useMemo, useState } from 'react';
import { StyleSheet, View, TouchableOpacity, ActivityIndicator, Alert, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useUser } from '@/contexts/UserContext';
import {
  useWhatsappAprobaciones,
  type WhatsappAprobacion,
  type EstadoAprobacion,
  type EstadoEntrega,
} from '@/hooks/useWhatsappAprobaciones';

/**
 * Card unificada que muestra el estado del envío WhatsApp/SMS de una cotización.
 *
 * Tres niveles de visibilidad según el rol del usuario logueado:
 *   - manager / vendedor: ven todo, pueden reenviar.
 *   - cliente / paciente: ven el estado conversacional (aprobada/rechazada)
 *     pero NO el teléfono completo del destinatario, y no pueden reenviar.
 *
 * Si la cotización aún no tiene ningún envío (`activo === null`) y el usuario
 * es manager/vendedor, mostramos un placeholder explicando por qué no se
 * disparó WhatsApp todavía (el flujo automático solo dispara cuando el cliente
 * envía su cotización).
 */
export interface WhatsappEstadoCardProps {
  cotizacionId: number;
  /** Si es true, no muestra nada cuando no existe ningún envío (modo compacto). */
  ocultarSiVacio?: boolean;
  /** Estilo extra para el contenedor (margin, etc.). */
  containerStyle?: any;
  /**
   * Variante "inline" para listas: mini-fila con estado + entrega (legado).
   * Preferir `variant="badge"` en listados compactos.
   */
  compact?: boolean;
  /**
   * Insignia compacta junto al estado de la cotización (sin bloque ni métricas).
   */
  /**
   * `inline`: una sola fila (estado + reenviar). Ideal en editar cotización.
   */
  variant?: 'card' | 'compact' | 'badge' | 'inline';
}

function formatFechaCorta(iso?: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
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

function estadoColores(
  estado: EstadoAprobacion,
  primary: string,
  scheme: 'light' | 'dark'
): { bg: string; fg: string; dot: string; label: string; icon: keyof typeof Ionicons.glyphMap } {
  const isDark = scheme === 'dark';
  switch (estado) {
    case 'PENDIENTE':
      return {
        bg: isDark ? '#3b2a0c' : '#fef3c7',
        fg: '#b45309',
        dot: '#f59e0b',
        label: 'Esperando respuesta',
        icon: 'time-outline',
      };
    case 'ESPERANDO_MOTIVO_RECHAZO':
      return {
        bg: isDark ? '#3a1e07' : '#ffedd5',
        fg: '#9a3412',
        dot: '#ea580c',
        label: 'Esperando motivo de rechazo',
        icon: 'chatbubble-ellipses-outline',
      };
    case 'APROBADA':
      return {
        bg: isDark ? '#0b3320' : '#dcfce7',
        fg: '#16a34a',
        dot: '#16a34a',
        label: 'Aprobada por WhatsApp',
        icon: 'checkmark-circle-outline',
      };
    case 'RECHAZADA':
      return {
        bg: isDark ? '#3b0f12' : '#fee2e2',
        fg: '#dc2626',
        dot: '#dc2626',
        label: 'Rechazada por WhatsApp',
        icon: 'close-circle-outline',
      };
    case 'CANCELADA':
      return {
        bg: isDark ? '#1f2937' : '#e5e7eb',
        fg: isDark ? '#cbd5e1' : '#475569',
        dot: '#94a3b8',
        label: 'Envío cancelado',
        icon: 'ban-outline',
      };
    default:
      return {
        bg: primary + (isDark ? '33' : '18'),
        fg: primary,
        dot: primary,
        label: String(estado),
        icon: 'help-circle-outline',
      };
  }
}

/** Traduce el `estado_entrega_whatsapp` (último update del provider) a texto humano. */
function entregaHumano(estado: EstadoEntrega): { texto: string; icon: keyof typeof Ionicons.glyphMap; color: string } {
  switch (estado) {
    case 'queued':
      return { texto: 'En cola en Twilio', icon: 'time-outline', color: '#94a3b8' };
    case 'sent':
      return { texto: 'Enviado al servidor de WhatsApp', icon: 'send-outline', color: '#0ea5e9' };
    case 'delivered':
      return { texto: 'Entregado al destinatario', icon: 'checkmark-done-outline', color: '#16a34a' };
    case 'read':
      return { texto: 'Leído por el destinatario', icon: 'eye-outline', color: '#2563eb' };
    case 'undelivered':
      return {
        texto: 'No se pudo entregar (sin internet / sin WhatsApp)',
        icon: 'cloud-offline-outline',
        color: '#dc2626',
      };
    case 'failed':
      return { texto: 'Error al enviar', icon: 'warning-outline', color: '#dc2626' };
    case null:
    case undefined:
      return { texto: 'Esperando confirmación del proveedor', icon: 'sync-outline', color: '#94a3b8' };
    default:
      return { texto: String(estado), icon: 'help-circle-outline', color: '#94a3b8' };
  }
}

/** Etiqueta amable para el canal_envio. */
function etiquetaCanal(canal: WhatsappAprobacion['canal_envio']): string {
  switch (canal) {
    case 'WHATSAPP':
      return 'WhatsApp';
    case 'SMS':
      return 'SMS';
    case 'WHATSAPP_THEN_SMS':
      return 'WhatsApp → SMS';
    default:
      return 'WhatsApp';
  }
}

export function WhatsappEstadoCard({
  cotizacionId,
  ocultarSiVacio,
  containerStyle,
  compact,
  variant,
}: WhatsappEstadoCardProps) {
  const resolvedVariant = variant ?? (compact ? 'compact' : 'card');
  const colorScheme = useColorScheme() ?? 'light';
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const { isManager, isVendedor } = useUser();
  const puedeReenviar = isManager || isVendedor;

  const { activo, historial, loading, reenviando, error, reenviar, refetch } =
    useWhatsappAprobaciones(cotizacionId);
  const [mostrarHistorial, setMostrarHistorial] = useState(false);

  const colores = useMemo(
    () => (activo ? estadoColores(activo.estado, primaryColor, colorScheme) : null),
    [activo, primaryColor, colorScheme]
  );
  const entrega = useMemo(
    () => entregaHumano(activo?.estado_entrega_whatsapp ?? null),
    [activo?.estado_entrega_whatsapp]
  );

  const handleReenviar = async () => {
    try {
      await reenviar();
      if (Platform.OS === 'web') {
        window.alert('Solicitud reenviada por WhatsApp.');
      } else {
        Alert.alert('Listo', 'Solicitud reenviada por WhatsApp.');
      }
    } catch (err: any) {
      const msg = err?.message || 'No se pudo reenviar.';
      if (Platform.OS === 'web') {
        window.alert(msg);
      } else {
        Alert.alert('No se pudo reenviar', msg);
      }
    }
  };

  if (resolvedVariant === 'badge') {
    if (loading || !activo) return null;
    const colores = estadoColores(activo.estado, primaryColor, colorScheme);
    return (
      <View
        style={[styles.badgeWrap, { backgroundColor: colores.bg, borderColor: colores.fg + '44' }, containerStyle]}
        accessibilityLabel={colores.label}
      >
        <Ionicons name="logo-whatsapp" size={12} color="#25D366" />
        <Ionicons name={colores.icon} size={11} color={colores.fg} />
        <ThemedText style={[styles.badgeText, { color: colores.fg }]} numberOfLines={1}>
          {colores.label}
        </ThemedText>
      </View>
    );
  }

  if (loading && !activo) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor: borderSoft },
          containerStyle,
        ]}
      >
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={[styles.muted, { color: textMuted, marginLeft: 8 }]}>
            Consultando estado de WhatsApp…
          </ThemedText>
        </View>
      </View>
    );
  }

  if (error && !activo) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor: '#fca5a5' },
          containerStyle,
        ]}
      >
        <View style={styles.headerRow}>
          <View style={[styles.iconBubble, { backgroundColor: '#fee2e2' }]}>
            <Ionicons name="warning-outline" size={18} color="#dc2626" />
          </View>
          <ThemedText style={styles.title}>No se pudo cargar el estado de WhatsApp</ThemedText>
        </View>
        <ThemedText style={[styles.muted, { color: textMuted }]}>{error}</ThemedText>
        <TouchableOpacity onPress={refetch} style={styles.linkBtn}>
          <Ionicons name="refresh" size={14} color={primaryColor} />
          <ThemedText style={[styles.linkBtnText, { color: primaryColor }]}>Reintentar</ThemedText>
        </TouchableOpacity>
      </View>
    );
  }

  if (!activo) {
    if (ocultarSiVacio) return null;
    if (!puedeReenviar) return null;
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor: borderSoft },
          containerStyle,
        ]}
      >
        <View style={styles.headerRow}>
          <View style={[styles.iconBubble, { backgroundColor: '#25D36622' }]}>
            <Ionicons name="logo-whatsapp" size={18} color="#25D366" />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.title}>WhatsApp / SMS</ThemedText>
            <ThemedText style={[styles.muted, { color: textMuted }]}>
              Aún no se envió ninguna solicitud por WhatsApp para esta cotización.
            </ThemedText>
          </View>
        </View>
        <View style={[styles.helpBox, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
          <Ionicons name="information-circle-outline" size={16} color={textMuted} />
          <ThemedText style={[styles.helpText, { color: textMuted }]}>
            El envío automático se dispara cuando el cliente envía su cotización al vendedor. Si
            quieres forzar el envío ahora, usa el botón.
          </ThemedText>
        </View>
        <TouchableOpacity
          style={[
            styles.btnPrimary,
            { backgroundColor: '#25D366' },
            reenviando && { opacity: 0.6 },
          ]}
          onPress={handleReenviar}
          disabled={reenviando}
          activeOpacity={0.85}
        >
          {reenviando ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="paper-plane-outline" size={16} color="#fff" />
          )}
          <ThemedText style={styles.btnPrimaryText}>
            {reenviando ? 'Enviando…' : 'Enviar ahora por WhatsApp'}
          </ThemedText>
        </TouchableOpacity>
      </View>
    );
  }

  const telefonoVisible =
    activo.destinatario_telefono || activo.destinatario_telefono_enmascarado || '—';

  const puedeMostrarReenviar =
    puedeReenviar &&
    activo &&
    (activo.estado === 'PENDIENTE' ||
      activo.estado === 'ESPERANDO_MOTIVO_RECHAZO' ||
      activo.estado === 'CANCELADA' ||
      activo.estado_entrega_whatsapp === 'undelivered' ||
      activo.estado_entrega_whatsapp === 'failed');

  if (resolvedVariant === 'inline') {
    if (loading) {
      return (
        <View
          style={[
            styles.inlineRow,
            { borderColor: borderSoft, backgroundColor: surfaceSubtle },
            containerStyle,
          ]}
        >
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={[styles.inlineText, { color: textMuted }]}>WhatsApp…</ThemedText>
        </View>
      );
    }
    if (error && !activo) {
      return (
        <View
          style={[
            styles.inlineRow,
            { borderColor: '#fca5a5', backgroundColor: surfaceSubtle },
            containerStyle,
          ]}
        >
          <Ionicons name="warning-outline" size={14} color="#dc2626" />
          <ThemedText style={[styles.inlineText, { color: '#dc2626', flex: 1 }]} numberOfLines={1}>
            Error al cargar WhatsApp
          </ThemedText>
          <TouchableOpacity onPress={refetch} hitSlop={8}>
            <Ionicons name="refresh" size={16} color={primaryColor} />
          </TouchableOpacity>
        </View>
      );
    }
    if (!activo) {
      if (ocultarSiVacio || !puedeReenviar) return null;
      return (
        <View
          style={[
            styles.inlineRow,
            { borderColor: borderSoft, backgroundColor: surfaceSubtle },
            containerStyle,
          ]}
        >
          <Ionicons name="logo-whatsapp" size={15} color="#25D366" />
          <ThemedText style={[styles.inlineText, { color: textMuted, flex: 1 }]} numberOfLines={1}>
            Sin envío por WhatsApp
          </ThemedText>
          <TouchableOpacity
            onPress={handleReenviar}
            disabled={reenviando}
            style={[styles.inlineBtn, { borderColor: '#25D366' }]}
            activeOpacity={0.85}
          >
            {reenviando ? (
              <ActivityIndicator size="small" color="#25D366" />
            ) : (
              <ThemedText style={[styles.inlineBtnText, { color: '#25D366' }]}>Enviar</ThemedText>
            )}
          </TouchableOpacity>
        </View>
      );
    }
    if (!colores) return null;
    return (
      <View
        style={[
          styles.inlineRow,
          { borderColor: colores.fg + '33', backgroundColor: colores.bg },
          containerStyle,
        ]}
      >
        <Ionicons name="logo-whatsapp" size={15} color="#25D366" />
        <Ionicons name={colores.icon} size={13} color={colores.fg} />
        <ThemedText style={[styles.inlineText, { color: colores.fg, flex: 1 }]} numberOfLines={1}>
          {colores.label}
        </ThemedText>
        {puedeMostrarReenviar ? (
          <TouchableOpacity
            onPress={handleReenviar}
            disabled={reenviando}
            style={[styles.inlineBtn, { borderColor: colores.fg }]}
            activeOpacity={0.85}
          >
            {reenviando ? (
              <ActivityIndicator size="small" color={colores.fg} />
            ) : (
              <>
                <Ionicons name="refresh" size={13} color={colores.fg} />
                <ThemedText style={[styles.inlineBtnText, { color: colores.fg }]}>Reenviar</ThemedText>
              </>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  if (resolvedVariant === 'compact' && colores) {
    return (
      <View
        style={[
          styles.compactRow,
          { borderColor: borderSoft, backgroundColor: surfaceSubtle },
          containerStyle,
        ]}
      >
        <Ionicons name="logo-whatsapp" size={14} color="#25D366" />
        <View style={[styles.compactPill, { backgroundColor: colores.bg }]}>
          <Ionicons name={colores.icon} size={11} color={colores.fg} />
          <ThemedText style={[styles.compactPillText, { color: colores.fg }]} numberOfLines={1}>
            {colores.label}
          </ThemedText>
        </View>
        <View style={styles.compactDeliveryRow}>
          <Ionicons name={entrega.icon} size={11} color={entrega.color} />
          <ThemedText style={[styles.compactDeliveryText, { color: entrega.color }]} numberOfLines={1}>
            {entrega.texto}
          </ThemedText>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: cardBackground, borderColor: borderSoft },
        containerStyle,
      ]}
    >
      <View style={styles.headerRow}>
        <View style={[styles.iconBubble, { backgroundColor: '#25D36622' }]}>
          <Ionicons name="logo-whatsapp" size={18} color="#25D366" />
        </View>
        <View style={{ flex: 1 }}>
          <ThemedText style={styles.title}>Aprobación por {etiquetaCanal(activo.canal_envio)}</ThemedText>
          <ThemedText style={[styles.muted, { color: textMuted }]} numberOfLines={1}>
            {activo.destinatario_rol ? `Para: ${activo.destinatario_rol}` : 'Para: vendedor'} · {telefonoVisible}
          </ThemedText>
        </View>
        {colores ? (
          <View style={[styles.statusPill, { backgroundColor: colores.bg }]}>
            <Ionicons name={colores.icon} size={12} color={colores.fg} />
            <ThemedText style={[styles.statusPillText, { color: colores.fg }]} numberOfLines={1}>
              {colores.label}
            </ThemedText>
          </View>
        ) : null}
      </View>

      <View style={[styles.metricsBox, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
        <View style={styles.metricRow}>
          <Ionicons name={entrega.icon} size={14} color={entrega.color} />
          <ThemedText style={[styles.metricText, { color: entrega.color }]}>{entrega.texto}</ThemedText>
        </View>
        <View style={styles.metricRow}>
          <Ionicons name="paper-plane-outline" size={14} color={textMuted} />
          <ThemedText style={[styles.metricText, { color: textMuted }]}>
            Enviado: {formatFechaCorta(activo.enviado_at || activo.created_at)}
          </ThemedText>
        </View>
        {activo.respondido_at ? (
          <View style={styles.metricRow}>
            <Ionicons name="return-down-back-outline" size={14} color={textMuted} />
            <ThemedText style={[styles.metricText, { color: textMuted }]}>
              Respondido: {formatFechaCorta(activo.respondido_at)}
            </ThemedText>
          </View>
        ) : null}
        {activo.canal_envio === 'WHATSAPP_THEN_SMS' && activo.sms_enviado_at ? (
          <View style={styles.metricRow}>
            <Ionicons name="chatbubble-outline" size={14} color={textMuted} />
            <ThemedText style={[styles.metricText, { color: textMuted }]}>
              SMS de respaldo: {formatFechaCorta(activo.sms_enviado_at)}
            </ThemedText>
          </View>
        ) : null}
      </View>

      {activo.motivo_rechazo ? (
        <View style={[styles.motivoBox, { borderColor: '#fecaca', backgroundColor: colorScheme === 'dark' ? '#3b0f12' : '#fef2f2' }]}>
          <Ionicons name="document-text-outline" size={14} color="#dc2626" />
          <ThemedText style={[styles.motivoText, { color: '#991b1b' }]}>
            <ThemedText style={{ fontWeight: '700', color: '#991b1b' }}>Motivo del rechazo: </ThemedText>
            {activo.motivo_rechazo}
          </ThemedText>
        </View>
      ) : null}

      {puedeMostrarReenviar ? (
        <TouchableOpacity
          style={[
            styles.btnSecondary,
            { borderColor: '#25D366' },
            reenviando && { opacity: 0.6 },
          ]}
          onPress={handleReenviar}
          disabled={reenviando}
          activeOpacity={0.85}
        >
          {reenviando ? (
            <ActivityIndicator size="small" color="#25D366" />
          ) : (
            <Ionicons name="refresh" size={16} color="#25D366" />
          )}
          <ThemedText style={[styles.btnSecondaryText, { color: '#25D366' }]}>
            {reenviando ? 'Reenviando…' : 'Reenviar por WhatsApp'}
          </ThemedText>
        </TouchableOpacity>
      ) : null}

      {historial.length > 1 ? (
        <TouchableOpacity
          onPress={() => setMostrarHistorial((v) => !v)}
          style={styles.linkBtn}
          activeOpacity={0.7}
        >
          <Ionicons
            name={mostrarHistorial ? 'chevron-up' : 'chevron-down'}
            size={14}
            color={textMuted}
          />
          <ThemedText style={[styles.linkBtnText, { color: textMuted }]}>
            {mostrarHistorial ? 'Ocultar historial' : `Ver intentos anteriores (${historial.length - 1})`}
          </ThemedText>
        </TouchableOpacity>
      ) : null}

      {mostrarHistorial
        ? historial.slice(1).map((h) => {
            const c = estadoColores(h.estado, primaryColor, colorScheme);
            return (
              <View
                key={h.id}
                style={[styles.historialRow, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}
              >
                <View style={[styles.historialDot, { backgroundColor: c.dot }]} />
                <View style={{ flex: 1 }}>
                  <ThemedText style={[styles.historialEstado, { color: c.fg }]}>{c.label}</ThemedText>
                  <ThemedText style={[styles.muted, { color: textMuted, fontSize: 11 }]}>
                    {etiquetaCanal(h.canal_envio)} · {formatFechaCorta(h.created_at)}
                  </ThemedText>
                </View>
              </View>
            );
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBubble: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 14, fontWeight: '700' },
  muted: { fontSize: 12 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 180,
  },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  metricsBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  metricRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metricText: { fontSize: 12, flexShrink: 1 },
  motivoBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  motivoText: { fontSize: 12, flex: 1, lineHeight: 16 },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: 10,
  },
  btnPrimaryText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  btnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  btnSecondaryText: { fontWeight: '700', fontSize: 13 },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  linkBtnText: { fontSize: 12, fontWeight: '600' },
  loadingRow: { flexDirection: 'row', alignItems: 'center' },
  helpBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  helpText: { fontSize: 12, flex: 1, lineHeight: 16 },
  historialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 8,
  },
  historialDot: { width: 8, height: 8, borderRadius: 4 },
  historialEstado: { fontSize: 12, fontWeight: '700' },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 8,
    flexWrap: 'wrap',
  },
  compactPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  compactPillText: { fontSize: 11, fontWeight: '700' },
  compactDeliveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 0,
  },
  compactDeliveryText: { fontSize: 11, flexShrink: 1 },
  badgeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
    maxWidth: '100%',
  },
  badgeText: { fontSize: 10, fontWeight: '700', flexShrink: 1 },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 10,
    minHeight: 40,
  },
  inlineText: { fontSize: 12, fontWeight: '600' },
  inlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  inlineBtnText: { fontSize: 11, fontWeight: '700' },
});
