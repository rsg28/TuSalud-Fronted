/**
 * Modal para elegir un pedido al cual vincular la cotización.
 * Flujo: lista → detalle → confirmar (onSelect).
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';

export type PedidoPickerItem = {
  id: number;
  numero_pedido: string;
  cliente_nombre: string;
  fecha_creacion?: string | null;
  empresa_id?: number | null;
  total_empleados?: number | null;
};

type Props = {
  visible: boolean;
  pedidos: PedidoPickerItem[];
  /** Pedido actual: no aparece en la lista. */
  excludePedidoId?: number | null;
  /** Si hay empresa en la cotización, prioriza / filtra sus pedidos. */
  empresaId?: number | null;
  empresaNombre?: string | null;
  title?: string;
  subtitulo?: string;
  onClose: () => void;
  onSelect: (pedido: PedidoPickerItem) => void | Promise<void>;
};

function formatFechaCorta(fecha?: string | null): string | null {
  if (!fecha) return null;
  const raw = String(fecha).slice(0, 10);
  const [y, m, d] = raw.split('-').map(Number);
  if (!y || !m || !d) return null;
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function PedidoPickerModal({
  visible,
  pedidos,
  excludePedidoId = null,
  empresaId = null,
  empresaNombre = null,
  title = 'Elegir otro pedido',
  subtitulo,
  onClose,
  onSelect,
}: Props) {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const [busqueda, setBusqueda] = useState('');
  const [soloEmpresa, setSoloEmpresa] = useState(true);
  const [guardandoId, setGuardandoId] = useState<number | null>(null);
  const [seleccionado, setSeleccionado] = useState<PedidoPickerItem | null>(null);

  useEffect(() => {
    if (!visible) {
      setBusqueda('');
      setGuardandoId(null);
      setSoloEmpresa(true);
      setSeleccionado(null);
    }
  }, [visible]);

  const baseList = useMemo(() => {
    if (excludePedidoId == null) return pedidos;
    return pedidos.filter((p) => Number(p.id) !== Number(excludePedidoId));
  }, [pedidos, excludePedidoId]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    let list = baseList;
    if (empresaId != null && soloEmpresa) {
      const deEmpresa = list.filter((p) => Number(p.empresa_id) === Number(empresaId));
      if (deEmpresa.length > 0) {
        list = deEmpresa;
      } else if (empresaNombre) {
        const nombre = empresaNombre.toLowerCase();
        const porNombre = list.filter((p) =>
          (p.cliente_nombre || '').toLowerCase().includes(nombre)
        );
        if (porNombre.length > 0) list = porNombre;
      }
    }
    if (!q) return list.slice(0, 120);
    return list
      .filter((p) =>
        `${p.numero_pedido ?? ''} ${p.cliente_nombre ?? ''}`.toLowerCase().includes(q)
      )
      .slice(0, 120);
  }, [baseList, busqueda, empresaId, empresaNombre, soloEmpresa]);

  const handleConfirm = async () => {
    if (!seleccionado || guardandoId != null) return;
    setGuardandoId(seleccionado.id);
    try {
      await onSelect(seleccionado);
    } finally {
      setGuardandoId(null);
    }
  };

  const handleClose = () => {
    if (guardandoId != null) return;
    onClose();
  };

  const helpText =
    subtitulo ||
    (seleccionado
      ? 'Revisa los datos y confirma si quieres usar este pedido.'
      : empresaNombre
        ? `Elige otro pedido de ${empresaNombre}. Al tocarlo verás el detalle.`
        : 'Elige un pedido de la lista. Al tocarlo verás el detalle.');

  const fechaSel = seleccionado ? formatFechaCorta(seleccionado.fecha_creacion) : null;
  const trabSel =
    seleccionado?.total_empleados != null && Number(seleccionado.total_empleados) > 0
      ? Number(seleccionado.total_empleados)
      : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable
          style={[
            styles.card,
            { backgroundColor: cardBackground, borderColor: borderSoft },
            Platform.OS === 'web'
              ? ({ boxShadow: '0 12px 40px rgba(15, 23, 42, 0.18)' } as const)
              : null,
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.header}>
            <View style={[styles.headerIcon, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons
                name={seleccionado ? 'document-text-outline' : 'cube-outline'}
                size={18}
                color={primaryColor}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={styles.title}>
                {seleccionado ? 'Detalle del pedido' : title}
              </ThemedText>
              <ThemedText style={[styles.help, { color: textMuted }]} numberOfLines={3}>
                {helpText}
              </ThemedText>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              disabled={guardandoId != null}
              style={[styles.closeBtn, { backgroundColor: surfaceSubtle }]}
              hitSlop={8}
              accessibilityLabel="Cerrar"
            >
              <Ionicons name="close" size={16} color={textMuted as string} />
            </TouchableOpacity>
          </View>

          {seleccionado ? (
            <View style={styles.detailBox}>
              <View
                style={[
                  styles.detailCard,
                  { borderColor: primaryColor + '35', backgroundColor: primaryColor + '0c' },
                ]}
              >
                <View style={[styles.optionIcon, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="cube-outline" size={20} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <ThemedText style={[styles.detailNum, { color: textColor }]} numberOfLines={1}>
                    {seleccionado.numero_pedido || `Pedido #${seleccionado.id}`}
                  </ThemedText>
                  <ThemedText style={[styles.optionMeta, { color: textMuted }]} numberOfLines={2}>
                    {seleccionado.cliente_nombre || 'Sin empresa'}
                  </ThemedText>
                </View>
              </View>

              <View style={[styles.detailRows, { borderColor: borderSoft }]}>
                <View style={styles.detailRow}>
                  <ThemedText style={[styles.detailLabel, { color: textMuted }]}>Empresa</ThemedText>
                  <ThemedText style={[styles.detailValue, { color: textColor }]} numberOfLines={2}>
                    {seleccionado.cliente_nombre || '—'}
                  </ThemedText>
                </View>
                <View style={[styles.detailRowDivider, { backgroundColor: borderSoft }]} />
                <View style={styles.detailRow}>
                  <ThemedText style={[styles.detailLabel, { color: textMuted }]}>Fecha</ThemedText>
                  <ThemedText style={[styles.detailValue, { color: textColor }]}>
                    {fechaSel || '—'}
                  </ThemedText>
                </View>
                <View style={[styles.detailRowDivider, { backgroundColor: borderSoft }]} />
                <View style={styles.detailRow}>
                  <ThemedText style={[styles.detailLabel, { color: textMuted }]}>
                    Trabajadores
                  </ThemedText>
                  <ThemedText style={[styles.detailValue, { color: textColor }]}>
                    {trabSel != null ? String(trabSel) : '—'}
                  </ThemedText>
                </View>
              </View>

              <View style={styles.detailActions}>
                <TouchableOpacity
                  onPress={() => setSeleccionado(null)}
                  disabled={guardandoId != null}
                  style={[styles.btnSecondary, { borderColor: borderSoft }]}
                  activeOpacity={0.85}
                >
                  <Ionicons name="arrow-back" size={16} color={textMuted as string} />
                  <ThemedText style={[styles.btnSecondaryTxt, { color: textMuted }]}>
                    Volver
                  </ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void handleConfirm()}
                  disabled={guardandoId != null}
                  style={[
                    styles.btnPrimary,
                    {
                      backgroundColor: primaryColor,
                      opacity: guardandoId != null ? 0.65 : 1,
                    },
                  ]}
                  activeOpacity={0.85}
                >
                  {guardandoId != null ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Ionicons name="checkmark" size={16} color="#fff" />
                  )}
                  <ThemedText style={styles.btnPrimaryTxt}>Usar este pedido</ThemedText>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              {empresaId != null ? (
                <View style={styles.filterRow}>
                  <TouchableOpacity
                    onPress={() => setSoloEmpresa(true)}
                    style={[
                      styles.filterChip,
                      {
                        borderColor: soloEmpresa ? primaryColor + '70' : borderSoft,
                        backgroundColor: soloEmpresa ? primaryColor + '12' : surfaceSubtle,
                      },
                    ]}
                    activeOpacity={0.85}
                  >
                    <ThemedText
                      style={[
                        styles.filterChipTxt,
                        { color: soloEmpresa ? primaryColor : textMuted },
                      ]}
                    >
                      De esta empresa
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setSoloEmpresa(false)}
                    style={[
                      styles.filterChip,
                      {
                        borderColor: !soloEmpresa ? primaryColor + '70' : borderSoft,
                        backgroundColor: !soloEmpresa ? primaryColor + '12' : surfaceSubtle,
                      },
                    ]}
                    activeOpacity={0.85}
                  >
                    <ThemedText
                      style={[
                        styles.filterChipTxt,
                        { color: !soloEmpresa ? primaryColor : textMuted },
                      ]}
                    >
                      Todos
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              ) : null}

              <View
                style={[styles.searchBox, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="search" size={15} color={textMuted as string} />
                <TextInput
                  value={busqueda}
                  onChangeText={setBusqueda}
                  placeholder="Buscar por nº o empresa…"
                  placeholderTextColor={textMuted as string}
                  style={{ flex: 1, color: textColor as string, fontSize: 13, padding: 0 }}
                />
                {busqueda ? (
                  <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={16} color={textMuted as string} />
                  </TouchableOpacity>
                ) : null}
              </View>

              <ScrollView
                style={{ maxHeight: 340 }}
                contentContainerStyle={{ gap: 7, paddingVertical: 4 }}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {filtrados.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Ionicons name="document-text-outline" size={28} color={textMuted as string} />
                    <ThemedText style={[styles.emptyTxt, { color: textMuted }]}>
                      {baseList.length === 0
                        ? 'No hay otros pedidos disponibles para cotizar.'
                        : 'Sin resultados con ese filtro.'}
                    </ThemedText>
                  </View>
                ) : (
                  filtrados.map((p) => {
                    const fecha = formatFechaCorta(p.fecha_creacion);
                    const trabajadores =
                      p.total_empleados != null && Number(p.total_empleados) > 0
                        ? `${p.total_empleados} trab.`
                        : null;
                    return (
                      <TouchableOpacity
                        key={p.id}
                        onPress={() => setSeleccionado(p)}
                        style={[
                          styles.option,
                          {
                            borderColor: borderSoft,
                            backgroundColor: surfaceSubtle as string,
                          },
                        ]}
                        activeOpacity={0.78}
                      >
                        <View style={[styles.optionIcon, { backgroundColor: primaryColor + '14' }]}>
                          <Ionicons name="cube-outline" size={18} color={primaryColor} />
                        </View>
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <ThemedText style={styles.optionName} numberOfLines={1}>
                            {p.numero_pedido || `Pedido #${p.id}`}
                          </ThemedText>
                          <ThemedText
                            style={[styles.optionMeta, { color: textMuted }]}
                            numberOfLines={1}
                          >
                            {p.cliente_nombre || 'Sin empresa'}
                            {fecha ? ` · ${fecha}` : ''}
                            {trabajadores ? ` · ${trabajadores}` : ''}
                          </ThemedText>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={primaryColor} />
                      </TouchableOpacity>
                    );
                  })
                )}
              </ScrollView>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  title: { fontSize: 16, fontWeight: '800' },
  help: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipTxt: { fontSize: 12, fontWeight: '700' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
  },
  emptyBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTxt: {
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 17,
    paddingHorizontal: 12,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  optionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionName: { fontSize: 13.5, fontWeight: '800' },
  optionMeta: { fontSize: 11.5 },
  detailBox: { gap: 12 },
  detailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  detailNum: { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  detailRows: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  detailRowDivider: { height: StyleSheet.hairlineWidth },
  detailLabel: { fontSize: 12, fontWeight: '600', minWidth: 88 },
  detailValue: { flex: 1, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  detailActions: { flexDirection: 'row', gap: 10, marginTop: 2 },
  btnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1,
  },
  btnSecondaryTxt: { fontSize: 13, fontWeight: '700' },
  btnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 11,
  },
  btnPrimaryTxt: { fontSize: 13, fontWeight: '800', color: '#fff' },
});
