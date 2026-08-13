import { useCallback, useEffect, useState } from 'react';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

/**
 * Hook para consultar y operar sobre las aprobaciones WhatsApp/SMS asociadas
 * a una cotización.
 *
 * Backend involucrado:
 *   - GET  /api/whatsapp/aprobaciones/cotizacion/:cotizacionId
 *   - POST /api/whatsapp/reenviar/:cotizacionId
 *
 * El backend solo expone el teléfono completo cuando el usuario logueado es
 * manager o vendedor; para clientes y pacientes el campo `destinatario_telefono`
 * llega como `null` y `destinatario_telefono_enmascarado` siempre llega para
 * que el frontend pinte algo legible.
 */

export type EstadoAprobacion =
  | 'PENDIENTE'
  | 'ESPERANDO_MOTIVO_RECHAZO'
  | 'APROBADA'
  | 'RECHAZADA'
  | 'CANCELADA';

export type CanalEnvio = 'WHATSAPP' | 'SMS' | 'WHATSAPP_THEN_SMS';

/**
 * Estado de entrega que reporta el provider (Twilio/Meta) por status callback.
 * `null` significa que aún no llegó ningún status update.
 */
export type EstadoEntrega =
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'undelivered'
  | 'failed'
  | 'read'
  | null;

export interface WhatsappAprobacion {
  id: number;
  cotizacion_id: number;
  numero_cotizacion: string | null;
  destinatario_rol: string | null;
  destinatario_usuario_id: number | null;
  destinatario_telefono_enmascarado: string;
  destinatario_telefono: string | null;
  estado: EstadoAprobacion;
  canal_envio: CanalEnvio | null;
  estado_entrega_whatsapp: EstadoEntrega;
  motivo_rechazo: string | null;
  mensaje_enviado_sid: string | null;
  sms_enviado_sid: string | null;
  sms_enviado_at: string | null;
  enviado_at: string | null;
  respondido_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WhatsappEstadoResponse {
  cotizacionId: number;
  total: number;
  activo: WhatsappAprobacion | null;
  historial: WhatsappAprobacion[];
}

export function useWhatsappAprobaciones(cotizacionId: number | null | undefined) {
  const [data, setData] = useState<WhatsappEstadoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reenviando, setReenviando] = useState(false);

  const getToken = useCallback(async () => {
    const token = await storage.getToken();
    if (!token) throw new Error('Debes iniciar sesión');
    return token;
  }, []);

  const cargar = useCallback(async () => {
    if (!cotizacionId || !Number.isFinite(cotizacionId)) {
      setData(null);
      return null;
    }
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await api.request<WhatsappEstadoResponse>(
        `/api/whatsapp/aprobaciones/cotizacion/${cotizacionId}`,
        { token }
      );
      setData(res);
      return res;
    } catch (err: any) {
      const msg = err?.message || 'Error al consultar estado de WhatsApp';
      setError(msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, [cotizacionId, getToken]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /**
   * POST /api/whatsapp/reenviar/:cotizacionId
   *
   * Cancela los pendientes abiertos y vuelve a generar/mandar el WhatsApp.
   * Solo manager/vendedor (el backend lo enforza con `requireRole`).
   *
   * Devuelve el `WhatsappEstadoResponse` actualizado, o null si falló.
   */
  const reenviar = useCallback(async () => {
    if (!cotizacionId || !Number.isFinite(cotizacionId)) return null;
    setReenviando(true);
    setError(null);
    try {
      const token = await getToken();
      await api.request(`/api/whatsapp/reenviar/${cotizacionId}`, {
        method: 'POST',
        token,
      });
      return await cargar();
    } catch (err: any) {
      const msg = err?.message || 'Error al reenviar la solicitud';
      setError(msg);
      throw new Error(msg);
    } finally {
      setReenviando(false);
    }
  }, [cotizacionId, getToken, cargar]);

  return {
    data,
    activo: data?.activo ?? null,
    historial: data?.historial ?? [],
    loading,
    reenviando,
    error,
    refetch: cargar,
    reenviar,
  };
}
