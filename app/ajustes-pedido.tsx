import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, TouchableOpacity, ActivityIndicator } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useUser } from '@/contexts/UserContext';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import { useAppDialog } from '@/hooks/useAppDialog';
import { useIsDesktop } from '@/hooks/use-is-web';
import { buildSnapshotComplementariaNegativaDesdeAjustes } from '@/lib/nuevoPedidoSnapshot';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';

/**
 * Pantalla "Ajustes sugeridos" para un pedido.
 *
 * Cuando hay exámenes en estado AUSENTE o NO_REALIZADO, el backend calcula
 * cuánto dinero corresponde descontar de la cotización (usando los precios
 * `cotizacion_items.precio_final` o el desglose de `examenes_snapshot_json`).
 *
 * Esta pantalla calcula el monto sugerido a descontar; la cotización
 * principal no se modifica sola. El manager o vendedor puede crear desde
 * aquí una cotización complementaria negativa en borrador.
 */

type AjusteItem = {
  paciente_id: number;
  paciente_nombre: string;
  paciente_dni: string;
  examen_id: number;
  examen_nombre: string;
  estado: 'AUSENTE' | 'NO_REALIZADO' | 'POSPUESTO' | 'COMPLETADO' | 'PENDIENTE';
  motivo: string | null;
  fecha_estado: string | null;
  precio_unitario: number | null;
  monto_sugerido: number;
};

type CotizacionPrincipalInfo = {
  id: number;
  estado: string;
  puede_editar: boolean;
};

type AjustesResponse = {
  pedido_id: number;
  numero_pedido: string;
  estado_pedido: string;
  factura_id?: number | null;
  bloqueado_por_factura?: boolean;
  tiene_ajustes: boolean;
  total_examenes_no_realizados: number;
  monto_sugerido: number;
  items: AjusteItem[];
  cotizacion_principal?: CotizacionPrincipalInfo | null;
};

function tienePrecioReferencia(it: AjusteItem): boolean {
  return it.precio_unitario != null && Number(it.precio_unitario) > 0;
}

function precioUnitarioMostrar(it: AjusteItem): number {
  const px = Number(it.precio_unitario);
  return Number.isFinite(px) ? px : 0;
}

function formatSoles(value: number): string {
  return `S/ ${value.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function AjustesPedidoScreen() {
  const params = useLocalSearchParams<{ id?: string; pedido_id?: string }>();
  const router = useRouter();
  const { isManager, isVendedor } = useUser();
  const puedeGestionarCotizacion = isManager || isVendedor;
  const { crearCotizacionComplementaria } = useCotizaciones();
  const { aplicarAjustesDirectos } = usePedidos();
  const { showAlert, showConfirm, DialogHost } = useAppDialog();
  const compact = !useIsDesktop();

  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const idRaw = params.id ?? params.pedido_id;
  const idStr = Array.isArray(idRaw) ? idRaw[0] : idRaw;
  const pedidoId = idStr ? parseInt(String(idStr), 10) : null;
  const pedidoIdValid = Number.isInteger(pedidoId) && (pedidoId as number) > 0 ? (pedidoId as number) : null;

  const [data, setData] = useState<AjustesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generandoComplementaria, setGenerandoComplementaria] = useState(false);

  const cargar = useCallback(async () => {
    if (!pedidoIdValid) return;
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) {
        setError('Debes iniciar sesión');
        return;
      }
      const resp = await api.request<AjustesResponse>(
        `/api/pedidos/${pedidoIdValid}/ajustes-sugeridos`,
        { token }
      );
      setData(resp);
    } catch (err: any) {
      setError(err?.message ?? 'Error al cargar');
    } finally {
      setLoading(false);
    }
  }, [pedidoIdValid]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const handleVolver = useCallback(() => {
    if (router.canGoBack()) router.back();
    else if (pedidoIdValid) router.replace({ pathname: '/detalle-pedido', params: { id: String(pedidoIdValid) } } as Href);
    else router.replace('/(tabs)' as Href);
  }, [router, pedidoIdValid]);

  const aplicarDirectoEnPrincipal = useCallback(async () => {
    if (!pedidoIdValid || !data) return;
    const sinReferencia = data.items.filter((it) => !tienePrecioReferencia(it)).length;
    const avisoPrecio =
      sinReferencia > 0
        ? `\n\nNota: ${sinReferencia} examen${sinReferencia === 1 ? '' : 'es'} tiene${sinReferencia === 1 ? '' : 'n'} precio S/ 0.00 en la cotización; el ajuste de cantidades se aplicará igualmente.`
        : '';
    const confirmar = await showConfirm(
      'Aplicar al pedido',
      `La cotización principal aún no está aprobada. Se reducirán las cantidades (o se eliminarán las líneas) de los exámenes no realizados directamente en la cotización.${avisoPrecio}`,
      { confirmLabel: 'Aplicar', variant: 'warning' }
    );
    if (!confirmar) return;

    setGenerandoComplementaria(true);
    try {
      const res = await aplicarAjustesDirectos(pedidoIdValid);
      const partes: string[] = [];
      if (res.modificados > 0) partes.push(`${res.modificados} cantidad${res.modificados === 1 ? '' : 'es'} reducida${res.modificados === 1 ? '' : 's'}`);
      if (res.eliminados > 0) partes.push(`${res.eliminados} línea${res.eliminados === 1 ? '' : 's'} eliminada${res.eliminados === 1 ? '' : 's'}`);
      if (res.en_perfil > 0) partes.push(`${res.en_perfil} dentro de perfil (sin tocar)`);
      if (res.sin_match > 0) partes.push(`${res.sin_match} sin coincidencia`);
      const resumen = partes.length > 0 ? partes.join(' · ') : 'Sin cambios aplicados';
      await showAlert(
        'Ajustes aplicados',
        `${resumen}${res.nuevo_total != null ? `\n\nNuevo total: S/ ${res.nuevo_total.toFixed(2)}` : ''}`,
        { variant: 'success' }
      );
      if (res.cotizacion_id) {
        router.replace({
          pathname: '/ver-cotizacion',
          params: { cotizacionId: String(res.cotizacion_id) },
        } as Href);
      } else if (router.canGoBack()) {
        router.back();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudieron aplicar los ajustes';
      await showAlert('No se pudo aplicar', msg, { variant: 'error' });
    } finally {
      setGenerandoComplementaria(false);
    }
  }, [pedidoIdValid, data, aplicarAjustesDirectos, router, showConfirm, showAlert]);

  const generarCotizacionComplementaria = useCallback(async () => {
    if (!pedidoIdValid || !data) return;
    if (data.bloqueado_por_factura) {
      await showAlert(
        'Factura pendiente',
        'No puede generar una cotización complementaria negativa mientras el pedido tiene una factura asignada. Elimine la factura primero.',
        { variant: 'warning' }
      );
      return;
    }
    const itemsSinReferencia = data.items.filter((it) => !tienePrecioReferencia(it));
    const itemsConReferencia = data.items.filter((it) => tienePrecioReferencia(it));

    let titulo = 'Generar cotización complementaria';
    let mensaje: string;
    if (itemsSinReferencia.length === data.items.length) {
      titulo = 'Precios de referencia en S/ 0.00';
      mensaje =
        `Ningún examen tiene precio de referencia en la cotización (la base de datos puede no estar actualizada).\n\n` +
        `Se creará un borrador con ${data.items.length} línea${data.items.length === 1 ? '' : 's'} en S/ 0.00. Podrás ingresar los montos manualmente antes de enviarla.`;
    } else if (itemsSinReferencia.length > 0) {
      titulo = 'Algunos exámenes sin precio';
      mensaje =
        `Se creará una cotización complementaria negativa por ${formatSoles(data.monto_sugerido)} ` +
        `(${itemsConReferencia.length} línea${itemsConReferencia.length === 1 ? '' : 's'} con precio).\n\n` +
        `Advertencia: ${itemsSinReferencia.length} examen${itemsSinReferencia.length === 1 ? '' : 'es'} ` +
        `tiene${itemsSinReferencia.length === 1 ? '' : 'n'} precio S/ 0.00 (sin referencia). Esas líneas se crearán en cero y podrás editarlas después.`;
    } else {
      mensaje =
        `Se creará una cotización complementaria negativa por ${formatSoles(data.monto_sugerido)} ` +
        `(${itemsConReferencia.length} línea${itemsConReferencia.length === 1 ? '' : 's'}).`;
    }

    const confirmar = await showConfirm(titulo, mensaje, {
      confirmLabel: 'Continuar',
      variant: 'warning',
    });
    if (!confirmar) return;

    setGenerandoComplementaria(true);
    try {
      const token = await storage.getToken();
      let wizardSnapshot: ReturnType<typeof buildSnapshotComplementariaNegativaDesdeAjustes> = null;
      if (token) {
        try {
          const [pedidoData, pacData] = await Promise.all([
            api.request<{ empresa_id?: number | null; sede_id?: number | null }>(
              `/api/pedidos/${pedidoIdValid}`,
              { token }
            ),
            api.request<{ pacientes?: Array<PacienteFacturaVista & { id?: number }> }>(
              `/api/pedidos/${pedidoIdValid}/pacientes-examenes`,
              { token }
            ),
          ]);
          wizardSnapshot = buildSnapshotComplementariaNegativaDesdeAjustes({
            pedido_id: pedidoIdValid,
            empresa_id: pedidoData.empresa_id ?? null,
            sede_id: pedidoData.sede_id ?? null,
            items: data.items.map((it) => ({
              paciente_id: it.paciente_id,
              paciente_dni: it.paciente_dni,
              paciente_nombre: it.paciente_nombre,
              examen_id: it.examen_id,
              examen_nombre: it.examen_nombre,
              precio_unitario: it.precio_unitario,
              estado: it.estado,
              motivo: it.motivo,
            })),
            pedidoPacientes: (pacData.pacientes ?? []).map((p) => ({
              id: p.id,
              dni: p.dni,
              nombre_completo: p.nombre_completo,
              cargo: p.cargo,
              area: p.area,
              examenes_por_perfil: p.examenes_por_perfil,
              perfiles_aplicados: p.perfiles_aplicados,
            })),
          });
        } catch {
          wizardSnapshot = buildSnapshotComplementariaNegativaDesdeAjustes({
            pedido_id: pedidoIdValid,
            empresa_id: null,
            sede_id: null,
            items: data.items.map((it) => ({
              paciente_id: it.paciente_id,
              paciente_dni: it.paciente_dni,
              paciente_nombre: it.paciente_nombre,
              examen_id: it.examen_id,
              examen_nombre: it.examen_nombre,
              precio_unitario: it.precio_unitario,
              estado: it.estado,
              motivo: it.motivo,
            })),
          });
        }
      }

      const cot = await crearCotizacionComplementaria({
        pedido_id: pedidoIdValid,
        items: data.items.map((it) => {
          const monto = tienePrecioReferencia(it) ? Number(it.precio_unitario) : 0;
          return {
            tipo_item: 'EXAMEN',
            examen_id: it.examen_id,
            nombre: `${it.examen_nombre} — ${it.paciente_nombre}`,
            cantidad: 1,
            precio_base: -monto,
            precio_final: -monto,
            nombre_cliente_protocolo: `Ajuste (${it.estado}): ${it.examen_nombre}`,
          };
        }),
        wizard_snapshot_json: wizardSnapshot ?? undefined,
      });
      router.replace({
        pathname: '/ver-cotizacion',
        params: { cotizacionId: String(cot.id) },
      } as Href);
    } catch (err: unknown) {
      await showAlert(
        'No se pudo crear',
        err instanceof Error ? err.message : 'Error al crear la cotización complementaria',
        { variant: 'error' }
      );
    } finally {
      setGenerandoComplementaria(false);
    }
  }, [pedidoIdValid, data, crearCotizacionComplementaria, router, showConfirm, showAlert]);

  /** Agrupa por paciente para mostrar mejor. */
  const grupos = useMemo(() => {
    if (!data?.items) return [];
    const m = new Map<number, { paciente: { id: number; nombre: string; dni: string }; items: AjusteItem[]; subtotal: number }>();
    for (const it of data.items) {
      const g = m.get(it.paciente_id) || {
        paciente: { id: it.paciente_id, nombre: it.paciente_nombre, dni: it.paciente_dni },
        items: [],
        subtotal: 0,
      };
      g.items.push(it);
      g.subtotal += it.monto_sugerido;
      m.set(it.paciente_id, g);
    }
    return Array.from(m.values());
  }, [data]);

  const resumenPrecios = useMemo(() => {
    if (!data?.items?.length) {
      return { conReferencia: 0, sinReferencia: 0, todosSinReferencia: false };
    }
    const sinReferencia = data.items.filter((it) => !tienePrecioReferencia(it)).length;
    return {
      conReferencia: data.items.length - sinReferencia,
      sinReferencia,
      todosSinReferencia: sinReferencia === data.items.length,
    };
  }, [data]);

  if (!pedidoIdValid) {
    return (
      <TuSaludScreenShell title="Ajustes sugeridos" onBack={handleVolver}>
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.errMsg}>Pedido no válido</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loading) {
    return (
      <TuSaludScreenShell title="Ajustes sugeridos" onBack={handleVolver}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Calculando ajustes…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (error) {
    return (
      <TuSaludScreenShell title="Ajustes sugeridos" onBack={handleVolver}>
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.errMsg}>{error}</ThemedText>
          <TouchableOpacity style={[styles.retryBtn, { borderColor: primaryColor }]} onPress={cargar}>
            <ThemedText style={[styles.retryText, { color: primaryColor }]}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (!data?.tiene_ajustes) {
    return (
      <TuSaludScreenShell title="Ajustes sugeridos" onBack={handleVolver}>
        <View style={[styles.empty, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
          <Ionicons name="checkmark-circle" size={48} color="#16a34a" />
          <ThemedText style={styles.emptyTitle}>Sin ajustes pendientes</ThemedText>
          <ThemedText style={[styles.emptyDesc, { color: textMuted }]}>
            No hay exámenes en estado ausente o no realizado en este pedido.
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  return (
    <>
    <TuSaludScreenShell
      title="Ajustes sugeridos"
      onBack={handleVolver}
      headerSubtitle={
        data.numero_pedido ? (
          <View style={styles.subtitleRow}>
            <Ionicons name="document-text-outline" size={14} color={primaryColor} />
            <ThemedText style={[styles.subtitleText, { color: primaryColor }]} numberOfLines={1}>
              {data.numero_pedido}
            </ThemedText>
          </View>
        ) : null
      }
    >
      {/* Hero: monto + meta-stats */}
      {(() => {
        const { conReferencia, sinReferencia, todosSinReferencia } = resumenPrecios;
        return (
          <View style={[styles.heroCard, { backgroundColor: cardBackground, borderColor: primaryColor + '30' }]}>
            <View style={styles.heroTopRow}>
              <View style={[styles.heroIconWrap, { backgroundColor: '#f9731618' }]}>
                <Ionicons name="trending-down-outline" size={22} color="#f97316" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.heroLabel, { color: textMuted }]}>
                  Monto sugerido a descontar
                </ThemedText>
                <ThemedText
                  style={[
                    styles.heroAmount,
                    compact && styles.heroAmountCompact,
                    todosSinReferencia && { color: '#b45309' },
                  ]}
                >
                  {formatSoles(data.monto_sugerido)}
                </ThemedText>
                {todosSinReferencia ? (
                  <ThemedText style={[styles.heroAmountHint, { color: '#b45309' }]}>
                    Sin precios de referencia — podrás editarlos al crear la complementaria
                  </ThemedText>
                ) : null}
              </View>
            </View>
            <View style={[styles.heroStatsRow, { borderTopColor: borderSoft }]}>
              <View style={styles.heroStat}>
                <ThemedText style={styles.heroStatValue}>{data.total_examenes_no_realizados}</ThemedText>
                <ThemedText style={[styles.heroStatLabel, { color: textMuted }]}>
                  {data.total_examenes_no_realizados === 1 ? 'examen' : 'exámenes'}
                </ThemedText>
              </View>
              <View style={[styles.heroStatDivider, { backgroundColor: borderSoft }]} />
              <View style={styles.heroStat}>
                <ThemedText style={styles.heroStatValue}>{grupos.length}</ThemedText>
                <ThemedText style={[styles.heroStatLabel, { color: textMuted }]}>
                  {grupos.length === 1 ? 'empleado' : 'empleados'}
                </ThemedText>
              </View>
              <View style={[styles.heroStatDivider, { backgroundColor: borderSoft }]} />
              <View style={styles.heroStat}>
                <ThemedText
                  style={[
                    styles.heroStatValue,
                    { color: sinReferencia > 0 ? '#b45309' : '#16a34a' },
                  ]}
                >
                  {conReferencia}
                  <ThemedText style={[styles.heroStatLabel, { color: textMuted }]}>
                    {' '}/ {data.items.length}
                  </ThemedText>
                </ThemedText>
                <ThemedText style={[styles.heroStatLabel, { color: textMuted }]}>con precio</ThemedText>
              </View>
            </View>
          </View>
        );
      })()}

      {resumenPrecios.sinReferencia > 0 ? (
        <View style={[styles.advertenciaCard, { backgroundColor: '#fffbeb', borderColor: '#fcd34d' }]}>
          <Ionicons name="warning-outline" size={20} color="#b45309" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <ThemedText style={[styles.advertenciaTitle, { color: '#92400e' }]}>
              {resumenPrecios.todosSinReferencia
                ? 'Ningún examen tiene precio de referencia'
                : `${resumenPrecios.sinReferencia} examen${resumenPrecios.sinReferencia === 1 ? '' : 'es'} con precio S/ 0.00`}
            </ThemedText>
            <ThemedText style={[styles.advertenciaText, { color: '#92400e' }]}>
              Los precios pueden no estar cargados en la cotización o en la base de datos. Puedes continuar:
              se creará la cotización complementaria y podrás ajustar los montos manualmente.
            </ThemedText>
          </View>
        </View>
      ) : null}

      {/* Aviso contextual según el estado de la cotización */}
      {(() => {
        const principal = data.cotizacion_principal ?? null;
        if (!principal) {
          return (
            <View style={[styles.avisoCard, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
              <Ionicons name="alert-circle" size={18} color="#dc2626" />
              <ThemedText style={[styles.avisoText, { color: '#7f1d1d' }]}>
                Este pedido aún no tiene cotización principal. <ThemedText style={{ fontWeight: '800' }}>Primero crea la cotización principal</ThemedText> y luego vuelve aquí para registrar los ajustes.
              </ThemedText>
            </View>
          );
        }
        if (principal.puede_editar) {
          return (
            <View style={[styles.avisoCard, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}>
              <Ionicons name="flash-outline" size={18} color="#2563eb" />
              <ThemedText style={[styles.avisoText, { color: '#1e3a8a' }]}>
                La cotización principal todavía <ThemedText style={{ fontWeight: '800' }}>no está aprobada</ThemedText>. Los ajustes se aplicarán directamente sobre ella (reducen cantidades o eliminan líneas), sin necesidad de una complementaria.
              </ThemedText>
            </View>
          );
        }
        return (
          <View style={[styles.avisoCard, { backgroundColor: surfaceSubtle, borderColor: borderSoft }]}>
            <Ionicons name="information-circle" size={18} color={primaryColor} />
            <ThemedText style={[styles.avisoText, { color: textColor }]}>
              La cotización principal <ThemedText style={{ fontWeight: '800' }}>ya fue aprobada</ThemedText>. Para descontar los exámenes no realizados se generará una cotización complementaria negativa que podrás confirmar directamente (sin aprobación del cliente).
            </ThemedText>
          </View>
        );
      })()}

      {data.bloqueado_por_factura ? (
        <View style={[styles.avisoCard, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
          <Ionicons name="lock-closed-outline" size={18} color="#dc2626" />
          <ThemedText style={[styles.avisoText, { color: '#7f1d1d' }]}>
            Este pedido tiene una <ThemedText style={{ fontWeight: '800' }}>factura pendiente</ThemedText>. Elimínala antes de generar la cotización complementaria negativa por trabajadores ausentes.
          </ThemedText>
        </View>
      ) : null}

      {/* Detalle por paciente */}
      <View style={styles.lista}>
        {grupos.map((g) => (
          <View
            key={g.paciente.id}
            style={[styles.grupoCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}
          >
            <View style={[styles.grupoHeader, compact && styles.grupoHeaderStack]}>
              <View style={[styles.avatar, { backgroundColor: primaryColor + '18' }]}>
                <ThemedText style={[styles.avatarText, { color: primaryColor }]}>
                  {(g.paciente.nombre || 'P').charAt(0).toUpperCase()}
                </ThemedText>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={styles.grupoNombre} numberOfLines={1}>
                  {g.paciente.nombre}
                </ThemedText>
                <ThemedText style={[styles.grupoSub, { color: textMuted }]}>
                  DNI {g.paciente.dni} · {g.items.length} examen{g.items.length === 1 ? '' : 'es'}
                </ThemedText>
              </View>
              <View style={styles.grupoMontoCol}>
                <ThemedText style={[styles.grupoMontoLabel, { color: textMuted }]}>Subtotal</ThemedText>
                <ThemedText style={styles.grupoMonto}>{formatSoles(g.subtotal)}</ThemedText>
              </View>
            </View>

            {g.items.map((it, i) => {
              const colorEstado = it.estado === 'AUSENTE' ? '#dc2626' : '#f97316';
              const sinReferencia = !tienePrecioReferencia(it);
              const precioUnit = precioUnitarioMostrar(it);
              return (
                <View
                  key={`${it.examen_id}-${i}`}
                  style={[styles.itemRow, compact && styles.itemRowStack, { borderTopColor: borderSoft }]}
                >
                  <View style={styles.itemInfoCol}>
                    <View style={styles.itemHeaderRow}>
                      <View style={[styles.estadoChip, { backgroundColor: colorEstado + '15' }]}>
                        <Ionicons
                          name={it.estado === 'AUSENTE' ? 'person-remove-outline' : 'close-circle-outline'}
                          size={11}
                          color={colorEstado}
                        />
                        <ThemedText style={[styles.estadoChipText, { color: colorEstado }]}>
                          {it.estado}
                        </ThemedText>
                      </View>
                      <ThemedText style={styles.examenNombre} numberOfLines={2}>
                        {it.examen_nombre}
                      </ThemedText>
                    </View>
                    {it.motivo ? (
                      <ThemedText style={[styles.motivoText, { color: textMuted }]} numberOfLines={2}>
                        “{it.motivo}”
                      </ThemedText>
                    ) : null}
                  </View>
                  <View style={[styles.itemMontoCol, compact && styles.itemMontoColStack]}>
                    <View style={styles.precioRow}>
                      <ThemedText style={[styles.precioLabel, { color: textMuted }]}>Precio unit.</ThemedText>
                      <ThemedText
                        style={[
                          styles.precioValor,
                          sinReferencia && { color: '#b45309' },
                        ]}
                      >
                        {formatSoles(precioUnit)}
                      </ThemedText>
                    </View>
                    {sinReferencia ? (
                      <View style={[styles.sinPrecioChip, { borderColor: '#f59e0b66', backgroundColor: '#fef3c7' }]}>
                        <Ionicons name="alert-circle-outline" size={11} color="#b45309" />
                        <ThemedText style={styles.sinPrecioChipText}>sin referencia</ThemedText>
                      </View>
                    ) : null}
                    <View style={styles.precioRow}>
                      <ThemedText style={[styles.precioLabel, { color: textMuted }]}>Descuento</ThemedText>
                      <ThemedText style={styles.itemMonto}>
                        - {formatSoles(it.monto_sugerido)}
                      </ThemedText>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ))}
      </View>

      {/* CTA: depende del estado de la cotización principal */}
      {puedeGestionarCotizacion ? (() => {
        const principal = data.cotizacion_principal ?? null;
        const sinPrincipal = !principal;
        const puedeEditarDirecto = !!principal && principal.puede_editar === true;
        if (sinPrincipal) {
          return (
            <TouchableOpacity
              style={[styles.ctaBtn, compact && styles.ctaBtnStack, { backgroundColor: primaryColor }]}
              activeOpacity={0.85}
              onPress={() =>
                router.replace({
                  pathname: '/nueva-cotizacion',
                  params: { pedidoId: String(pedidoIdValid) },
                } as Href)
              }
            >
              <Ionicons name="document-text-outline" size={18} color="#fff" />
              <ThemedText style={styles.ctaBtnText}>Crear cotización principal</ThemedText>
            </TouchableOpacity>
          );
        }
        const bloqueadoNegativa = !puedeEditarDirecto && !!data.bloqueado_por_factura;
        const onPress = puedeEditarDirecto
          ? aplicarDirectoEnPrincipal
          : generarCotizacionComplementaria;
        const labelInicial = puedeEditarDirecto
          ? 'Aplicar al pedido (reducir o eliminar exámenes)'
          : bloqueadoNegativa
            ? 'Factura pendiente — elimínala primero'
            : 'Actualizar cotización (complementaria negativa)';
        const labelProcesando = puedeEditarDirecto
          ? 'Aplicando ajustes…'
          : 'Creando cotización…';
        const iconName = puedeEditarDirecto
          ? 'checkmark-done-outline'
          : 'document-text-outline';
        return (
          <>
            <TouchableOpacity
              style={[
                styles.ctaBtn,
                compact && styles.ctaBtnStack,
                { backgroundColor: bloqueadoNegativa ? '#94a3b8' : primaryColor },
                (generandoComplementaria || bloqueadoNegativa) && { opacity: 0.65 },
              ]}
              activeOpacity={0.85}
              onPress={onPress}
              disabled={generandoComplementaria || bloqueadoNegativa}
            >
              {generandoComplementaria ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Ionicons name={iconName} size={18} color="#fff" />
              )}
              <ThemedText style={styles.ctaBtnText}>
                {generandoComplementaria ? labelProcesando : labelInicial}
              </ThemedText>
            </TouchableOpacity>
          </>
        );
      })() : null}

      <TouchableOpacity
        style={[styles.ctaSecondary, { borderColor: primaryColor }]}
        activeOpacity={0.75}
        onPress={() =>
          router.replace({
            pathname: '/detalle-pedido',
            params: { id: String(pedidoIdValid) },
          } as Href)
        }
      >
        <Ionicons name="arrow-back" size={18} color={primaryColor} />
        <ThemedText style={[styles.ctaSecondaryText, { color: primaryColor }]}>Volver al pedido</ThemedText>
      </TouchableOpacity>
    </TuSaludScreenShell>
    <DialogHost />
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, paddingVertical: 60, paddingHorizontal: 24 },
  errMsg: { fontSize: 15, textAlign: 'center', opacity: 0.9 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  retryBtn: { marginTop: 4, paddingVertical: 10, paddingHorizontal: 22, borderRadius: 999, borderWidth: 1.5 },
  retryText: { fontWeight: '700', fontSize: 14 },

  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subtitleText: { fontSize: 13, fontWeight: '700' },

  heroCard: { padding: 16, borderRadius: 16, borderWidth: 1.5, marginBottom: 12, gap: 14 },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroIconWrap: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  heroLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  heroAmount: { fontSize: 28, fontWeight: '900', marginTop: 2, letterSpacing: -0.5 },
  heroAmountCompact: { fontSize: 24 },
  heroAmountHint: { fontSize: 11.5, fontWeight: '600', marginTop: 4, lineHeight: 16 },
  heroStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 12,
    flexWrap: 'wrap',
    rowGap: 10,
  },
  heroStat: { flex: 1, minWidth: 80, alignItems: 'center', gap: 2 },
  heroStatValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  heroStatLabel: { fontSize: 11, fontWeight: '600' },
  heroStatDivider: { width: 1, height: 28, marginHorizontal: 4 },

  avisoCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderWidth: 1, borderRadius: 12, marginBottom: 16 },
  avisoText: { flex: 1, fontSize: 12, lineHeight: 18 },
  advertenciaCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 12,
  },
  advertenciaTitle: { fontSize: 13, fontWeight: '800', marginBottom: 4 },
  advertenciaText: { fontSize: 12, lineHeight: 17 },

  empty: { alignItems: 'center', paddingVertical: 50, paddingHorizontal: 24, borderRadius: 14, borderWidth: 1, gap: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 18 },

  lista: { gap: 12, marginBottom: 16 },
  grupoCard: { borderWidth: 1, borderRadius: 14, padding: 14 },
  grupoHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12 },
  grupoHeaderStack: { flexWrap: 'wrap' },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 14, fontWeight: '800' },
  grupoNombre: { fontSize: 14, fontWeight: '700' },
  grupoSub: { fontSize: 11, marginTop: 1 },
  grupoMontoCol: { alignItems: 'flex-end' },
  grupoMontoLabel: { fontSize: 9, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  grupoMonto: { fontSize: 15, fontWeight: '800', color: '#dc2626', marginTop: 1 },

  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: 1 },
  itemRowStack: { flexDirection: 'column', alignItems: 'stretch' },
  itemInfoCol: { flex: 1, minWidth: 0, gap: 4 },
  itemHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  estadoChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  estadoChipText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  examenNombre: { flex: 1, fontSize: 13, fontWeight: '600' },
  motivoText: { fontSize: 11, fontStyle: 'italic' },
  itemMontoCol: { alignItems: 'flex-end', minWidth: 108, gap: 4 },
  itemMontoColStack: { alignItems: 'flex-start', minWidth: 0, marginTop: 4 },
  precioRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, justifyContent: 'flex-end' },
  precioLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  precioValor: { fontSize: 13, fontWeight: '700' },
  itemMonto: { fontSize: 14, fontWeight: '800', color: '#dc2626' },
  sinPrecioChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  sinPrecioChipText: { fontSize: 10, fontWeight: '800', color: '#b45309', letterSpacing: 0.3 },

  ctaBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 18, borderRadius: 12, marginBottom: 10 },
  ctaBtnStack: { paddingHorizontal: 14 },
  ctaBtnText: { color: '#fff', fontWeight: '800', fontSize: 14, textAlign: 'center', flexShrink: 1 },
  ctaSecondary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1.5 },
  ctaSecondaryText: { fontWeight: '800', fontSize: 14 },
});
