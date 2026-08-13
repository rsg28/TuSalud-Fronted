import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

export type CoberturaItem = {
  tipo?: 'EXAMEN' | 'PERFIL';
  examen_id?: number;
  perfil_id?: number;
  tipo_emo?: string;
  examen_nombre: string;
  necesarios: number;
  cotizados: number;
  diferencia: number;
  severidad: 'OK' | 'FALTANTE' | 'EXCESO';
};

export type CoberturaResponse = {
  numero_pedido?: string;
  pedido_id: number;
  cotizacion_principal_id?: number | null;
  tiene_cotizacion: boolean;
  items: CoberturaItem[];
  resumen: { ok: number; faltantes: number; excesos: number };
};

type Props = {
  pedidoId: number;
  /** Si se pasa, el panel se renderiza siempre; si no, se oculta cuando todo está OK. */
  alwaysShow?: boolean;
};

export function CoberturaCotizacionPanel({ pedidoId, alwaysShow = false }: Props) {
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const primaryColor = useThemeColor({}, 'primary');

  const [data, setData] = useState<CoberturaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandido, setExpandido] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) {
        setError('Sin sesión');
        return;
      }
      const res = await api.request<CoberturaResponse>(
        `/api/pedidos/${pedidoId}/cobertura-cotizacion`,
        { token }
      );
      setData(res);
    } catch (err: any) {
      setError(err?.message ?? 'Error al cargar cobertura');
    } finally {
      setLoading(false);
    }
  }, [pedidoId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (loading) {
    return (
      <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <ActivityIndicator color={primaryColor} size="small" />
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <ThemedText style={{ color: '#dc2626', fontSize: 12 }}>{error}</ThemedText>
      </View>
    );
  }

  if (!data) return null;
  if (!data.tiene_cotizacion) {
    if (!alwaysShow) return null;
    return (
      <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <View style={styles.headerRow}>
          <Ionicons name="alert-circle-outline" size={18} color="#94a3b8" />
          <ThemedText style={[styles.headerTitle, { color: textMuted }]}>
            Aún no hay cotización principal — sin cobertura que verificar.
          </ThemedText>
        </View>
      </View>
    );
  }

  const { resumen, items } = data;
  const tieneDiscrepancias = resumen.faltantes > 0 || resumen.excesos > 0;
  if (!tieneDiscrepancias && !alwaysShow) return null;

  const colorPrimario = tieneDiscrepancias ? '#b45309' : '#16a34a';
  const fondoBanner = tieneDiscrepancias ? '#fffbeb' : '#f0fdf4';
  const bordeBanner = tieneDiscrepancias ? '#fcd34d' : '#bbf7d0';

  const discrepancias = items.filter((it) => it.severidad !== 'OK');
  const itemsVisibles = expandido ? items : discrepancias;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: fondoBanner, borderColor: bordeBanner },
      ]}
    >
      <View style={styles.headerRow}>
        <Ionicons
          name={tieneDiscrepancias ? 'warning-outline' : 'checkmark-circle-outline'}
          size={20}
          color={colorPrimario}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <ThemedText style={[styles.headerTitle, { color: colorPrimario }]}>
            {tieneDiscrepancias
              ? 'Cobertura de la cotización con diferencias'
              : 'Cobertura correcta'}
          </ThemedText>
          <ThemedText style={[styles.headerSub, { color: colorPrimario }]}>
            {resumen.ok} OK · {resumen.faltantes} faltante{resumen.faltantes === 1 ? '' : 's'} ·{' '}
            {resumen.excesos} en exceso
          </ThemedText>
        </View>
        <TouchableOpacity onPress={cargar} hitSlop={8} accessibilityLabel="Refrescar cobertura">
          <Ionicons name="refresh-outline" size={18} color={colorPrimario} />
        </TouchableOpacity>
      </View>

      {tieneDiscrepancias ? (
        <ThemedText style={[styles.descripcion, { color: colorPrimario }]}>
          Algunos exámenes o perfiles tienen{' '}
          <ThemedText style={{ fontWeight: '800' }}>cantidad distinta</ThemedText> a la que
          necesitan los trabajadores del pedido. Revisa antes de aprobar la cotización para evitar
          cobrar de más o de menos.
        </ThemedText>
      ) : null}

      <View style={[styles.tabla, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
        <View style={[styles.tablaHeader, { borderBottomColor: borderSoft }]}>
          <ThemedText style={[styles.tablaHeaderCell, styles.cellExamen, { color: textMuted }]}>
            Ítem
          </ThemedText>
          <ThemedText style={[styles.tablaHeaderCell, styles.cellNum, { color: textMuted }]}>
            Necesarios
          </ThemedText>
          <ThemedText style={[styles.tablaHeaderCell, styles.cellNum, { color: textMuted }]}>
            Cotizados
          </ThemedText>
          <ThemedText style={[styles.tablaHeaderCell, styles.cellNum, { color: textMuted }]}>
            Δ
          </ThemedText>
        </View>
        {itemsVisibles.length === 0 ? (
          <View style={styles.tablaVacia}>
            <ThemedText style={{ fontSize: 12, color: textMuted }}>
              No hay discrepancias.
            </ThemedText>
          </View>
        ) : (
          itemsVisibles.map((it, idx) => {
            let color = textMuted as string;
            let icon: keyof typeof Ionicons.glyphMap = 'checkmark-outline';
            if (it.severidad === 'FALTANTE') {
              color = '#dc2626';
              icon = 'remove-circle-outline';
            } else if (it.severidad === 'EXCESO') {
              color = '#2563eb';
              icon = 'add-circle-outline';
            }
            const diferenciaTxt =
              it.diferencia > 0 ? `+${it.diferencia}` : String(it.diferencia);
            const rowKey =
              it.tipo === 'PERFIL' && it.perfil_id
                ? `perfil-${it.perfil_id}-${it.tipo_emo}`
                : `examen-${it.examen_id ?? idx}`;
            return (
              <View
                key={rowKey}
                style={[
                  styles.tablaRow,
                  idx > 0 && { borderTopColor: borderSoft, borderTopWidth: 1 },
                ]}
              >
                <View style={[styles.cellExamen, styles.cellExamenWrap]}>
                  <Ionicons name={icon} size={14} color={color} />
                  <ThemedText
                    style={[styles.cellExamenText]}
                    numberOfLines={2}
                  >
                    {it.examen_nombre}
                  </ThemedText>
                </View>
                <ThemedText style={[styles.cellNum, { color: textMuted }]}>
                  {it.necesarios}
                </ThemedText>
                <ThemedText style={[styles.cellNum, { color: textMuted }]}>
                  {it.cotizados}
                </ThemedText>
                <ThemedText style={[styles.cellNum, { color, fontWeight: '800' }]}>
                  {it.diferencia === 0 ? '0' : diferenciaTxt}
                </ThemedText>
              </View>
            );
          })
        )}
      </View>

      {items.length > discrepancias.length && tieneDiscrepancias ? (
        <TouchableOpacity
          onPress={() => setExpandido((p) => !p)}
          style={[styles.verTodos, { borderColor: colorPrimario + '55' }]}
          activeOpacity={0.8}
        >
          <Ionicons
            name={expandido ? 'chevron-up-outline' : 'chevron-down-outline'}
            size={14}
            color={colorPrimario}
          />
          <ThemedText style={[styles.verTodosText, { color: colorPrimario }]}>
            {expandido ? 'Mostrar solo diferencias' : `Ver todos (${items.length})`}
          </ThemedText>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
    gap: 10,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { fontSize: 13.5, fontWeight: '800' },
  headerSub: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  descripcion: { fontSize: 11.5, lineHeight: 16 },
  tabla: { borderRadius: 10, borderWidth: 1, overflow: 'hidden' },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  tablaHeaderCell: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  tablaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  tablaVacia: { padding: 12, alignItems: 'center' },
  cellExamen: { flex: 2, minWidth: 0 },
  cellExamenWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cellExamenText: { flex: 1, fontSize: 12, fontWeight: '600' },
  cellNum: { width: 70, textAlign: 'right', fontSize: 12 },
  verTodos: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  verTodosText: { fontSize: 12, fontWeight: '700' },
});
