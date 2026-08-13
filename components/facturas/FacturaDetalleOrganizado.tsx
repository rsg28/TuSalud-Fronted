import { useCallback, useMemo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import ItemNombre from '@/components/items/ItemNombre';
import { PersonasPedidoPanel } from '@/components/pedidos/PersonasPedidoPanel';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import {
  flattenExamenesSnapshot,
  OPCIONES_MODO_DETALLE,
  parsePerfilSnapshot,
  type FacturaDetalleLinea,
  type GrupoFacturaCotizacion,
  type GrupoFacturaPerfil,
  type ModoDetalleFactura,
  type PacienteFacturaVista,
  agregarItemsListaPorExamenId,
  estadisticasListaCotizacion,
  fusionarPreviewFacturaLista,
  lineaFacturaEsAdicional,
  resumenPerfilesOrigenParaExamen,
  subtotalFacturaPorExamenId,
  textoResumenListaOrigen,
} from '@/lib/facturaOrganizacion';
import type { NuevoPedidoSnapshot } from '@/lib/nuevoPedidoSnapshot';

const ETIQUETA_TIPO_EMO: Record<string, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Por visita',
};

function formatMonto(value: number | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'S/ 0.00';
  return `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function esMontoNegativo(value: number | null | undefined): boolean {
  const n = Number(value);
  return Number.isFinite(n) && n < 0;
}

type Props = {
  detalles: FacturaDetalleLinea[];
  modoDetalle: ModoDetalleFactura;
  onModoDetalleChange: (modo: ModoDetalleFactura) => void;
  grupos: GrupoFacturaPerfil[];
  examenesAdicionales: FacturaDetalleLinea[];
  gruposCotizacion: GrupoFacturaCotizacion[];
  usarVistaPorGrupos: boolean;
  perfilesExpandidos: Set<number>;
  onTogglePerfil: (idx: number) => void;
  personasExpandidas: Set<number>;
  onTogglePersona: (id: number) => void;
  pacientes: PacienteFacturaVista[];
  loadingPacientes: boolean;
  getPrecioExamen?: (examenId: number) => number;
  /** Si hay snapshot wizard, fuente para vista Lista / Perfiles. */
  previewItemsWizard?: PreviewCotizacionItem[] | null;
  /** Snapshots de cotizaciones complementarias negativas (marca exámenes retirados). */
  snapshotsNegativos?: NuevoPedidoSnapshot[];
  /**
   * Regla nueva: cuando es `false` (cliente sin permiso de ver detalle), se
   * ocultan los precios individuales por examen dentro de un perfil y los
   * precios de los adicionales sueltos. Los modos PLANA y COTIZACION también
   * se ocultan, dejando solo PERFILES (con precio agregado por perfil) y
   * PERSONAS. Default `true`.
   */
  mostrarPreciosIndividuales?: boolean;
};

function TablaLineaFactura({
  d,
  idx,
  isLast,
  compact = false,
  mostrarPrecioUnitario = true,
}: {
  d: FacturaDetalleLinea;
  idx: number;
  isLast?: boolean;
  compact?: boolean;
  /** Si false, no muestra el precio c/u (cliente sin permiso de desglose). */
  mostrarPrecioUnitario?: boolean;
}) {
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const subtotalLinea = Number(d.subtotal ?? 0);
  const esComplementariaLinea = Boolean(d.cotizacion_es_complementaria);
  const esAdicional = lineaFacturaEsAdicional(d);

  const nombreBlock = (
    <>
      {esComplementariaLinea ? (
        <View
          style={[
            styles.complementariaLineBadge,
            {
              backgroundColor: esMontoNegativo(subtotalLinea) ? '#fef2f2' : '#f0fdf4',
              borderColor: esMontoNegativo(subtotalLinea) ? '#fecaca' : '#bbf7d0',
            },
          ]}
        >
          <ThemedText
            style={[
              styles.complementariaLineBadgeText,
              { color: esMontoNegativo(subtotalLinea) ? '#b91c1c' : '#15803d' },
            ]}
          >
            {esMontoNegativo(subtotalLinea) ? 'Ajuste negativo' : 'Complementaria'}
            {d.cotizacion_numero ? ` · ${d.cotizacion_numero}` : ''}
          </ThemedText>
        </View>
      ) : null}
      <View style={styles.listaNombreRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ItemNombre
            item={{
              tipo_item: d.tipo_item ?? undefined,
              perfil_id: d.perfil_id ?? null,
              tipo_emo: d.tipo_emo ?? null,
              examen_id: d.examen_id ?? null,
              nombre: d.descripcion ?? d.examen_nombre ?? d.perfil_nombre ?? '—',
              perfil_nombre: d.perfil_nombre ?? null,
              examen_nombre: d.examen_nombre ?? null,
            }}
            numberOfLines={compact ? 3 : 2}
            size="md"
          />
        </View>
        {esAdicional ? (
          <View style={styles.chipAdicional}>
            <ThemedText style={styles.chipAdicionalText}>Adicional</ThemedText>
          </View>
        ) : null}
      </View>
      {mostrarPrecioUnitario && d.precio_unitario != null ? (
        <ThemedText
          style={[
            styles.tablaPU,
            { color: esMontoNegativo(d.precio_unitario) ? '#dc2626' : textMuted },
          ]}
        >
          {formatMonto(d.precio_unitario)} c/u
        </ThemedText>
      ) : null}
    </>
  );

  if (compact) {
    return (
      <View
        key={`linea-${idx}`}
        style={[
          styles.tablaRowCompact,
          { borderColor: borderSoft },
          isLast && { borderBottomWidth: 0 },
        ]}
      >
        {nombreBlock}
        <View style={styles.tablaCompactMeta}>
          <ThemedText style={[styles.tablaCantCompact, { color: textMuted }]}>
            Cant. {d.cantidad ?? 0}
          </ThemedText>
          <ThemedText
            style={[
              styles.tablaSubtotalCompact,
              { color: esMontoNegativo(subtotalLinea) ? '#dc2626' : textColor },
            ]}
          >
            {formatMonto(subtotalLinea)}
          </ThemedText>
        </View>
      </View>
    );
  }

  return (
    <View
      key={`linea-${idx}`}
      style={[
        styles.tablaRow,
        { borderColor: borderSoft },
        isLast && { borderBottomWidth: 0 },
      ]}
    >
      <View style={{ flex: 1, paddingRight: 8 }}>{nombreBlock}</View>
      <ThemedText style={[styles.tablaCant, { color: textColor }]}>{d.cantidad ?? 0}</ThemedText>
      <ThemedText
        style={[
          styles.tablaSubtotal,
          { color: esMontoNegativo(subtotalLinea) ? '#dc2626' : textColor },
        ]}
      >
        {formatMonto(subtotalLinea)}
      </ThemedText>
    </View>
  );
}

function TablaHeader({ compact = false }: { compact?: boolean }) {
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  if (compact) return null;

  return (
    <View style={[styles.tablaHeader, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
      <ThemedText style={[styles.tablaHeaderText, { color: textMuted, flex: 1 }]}>
        Descripción
      </ThemedText>
      <ThemedText
        style={[styles.tablaHeaderText, { color: textMuted, width: 50, textAlign: 'right' }]}
      >
        Cant.
      </ThemedText>
      <ThemedText
        style={[styles.tablaHeaderText, { color: textMuted, width: 90, textAlign: 'right' }]}
      >
        Subtotal
      </ThemedText>
    </View>
  );
}

export function FacturaDetalleOrganizado({
  detalles,
  modoDetalle,
  onModoDetalleChange,
  grupos,
  examenesAdicionales,
  gruposCotizacion,
  usarVistaPorGrupos,
  perfilesExpandidos,
  onTogglePerfil,
  personasExpandidas,
  onTogglePersona,
  pacientes,
  loadingPacientes,
  getPrecioExamen,
  previewItemsWizard = null,
  snapshotsNegativos = [],
  mostrarPreciosIndividuales = true,
}: Props) {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const compact = !useIsDesktop();
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const renderTablaLineas = useCallback(
    (lineas: FacturaDetalleLinea[]) =>
      lineas.map((d, idx) => (
        <TablaLineaFactura
          key={`${d.examen_id ?? d.perfil_id ?? idx}-${idx}`}
          d={d}
          idx={idx}
          isLast={idx === lineas.length - 1}
          compact={compact}
          mostrarPrecioUnitario={mostrarPreciosIndividuales}
        />
      )),
    [compact, mostrarPreciosIndividuales]
  );

  const previewItemsFactura = useMemo(
    () =>
      previewItemsWizard
        ? fusionarPreviewFacturaLista(previewItemsWizard, detalles, snapshotsNegativos)
        : fusionarPreviewFacturaLista(null, detalles, snapshotsNegativos),
    [previewItemsWizard, detalles, snapshotsNegativos]
  );
  const itemsListaAgregados = useMemo(() => {
    const lineasExamen = previewItemsFactura.filter(
      (it) => String(it.tipo_item ?? 'EXAMEN').toUpperCase() !== 'PERFIL' && Number(it.examen_id) > 0
    );
    return agregarItemsListaPorExamenId(lineasExamen);
  }, [previewItemsFactura]);
  const estadisticasLista = useMemo(
    () => estadisticasListaCotizacion(previewItemsFactura),
    [previewItemsFactura]
  );

  /** Sin permiso de desglose: nunca renderizar Lista / Por cotización aunque el modo quede viejo. */
  const modoEfectivo: ModoDetalleFactura =
    !mostrarPreciosIndividuales && (modoDetalle === 'PLANA' || modoDetalle === 'COTIZACION')
      ? 'PERFILES'
      : modoDetalle;

  if (detalles.length === 0) {
    return (
      <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <View style={styles.cardSectionHeader}>
          <Ionicons name="list-outline" size={16} color={primaryColor} />
          <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>Detalle</ThemedText>
        </View>
        <View style={styles.tablaEmpty}>
          <ThemedText style={[styles.tablaEmptyText, { color: textMuted }]}>
            Sin líneas registradas.
          </ThemedText>
        </View>
      </View>
    );
  }

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.vistaModoRow}
      >
        {OPCIONES_MODO_DETALLE.filter((opt) =>
          mostrarPreciosIndividuales
            ? true
            : opt.value === 'PERFILES' || opt.value === 'PERSONAS'
        ).map((opt) => {
          const on = modoEfectivo === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              style={[
                styles.vistaModoChip,
                {
                  backgroundColor: on ? primaryColor : 'transparent',
                  borderColor: on ? primaryColor : primaryColor + '40',
                },
              ]}
              onPress={() => onModoDetalleChange(opt.value)}
              activeOpacity={0.85}
            >
              <Ionicons
                name={opt.icon as keyof typeof Ionicons.glyphMap}
                size={14}
                color={on ? '#fff' : primaryColor}
              />
              <ThemedText style={[styles.vistaModoChipText, { color: on ? '#fff' : primaryColor }]}>
                {opt.label}
              </ThemedText>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {modoEfectivo === 'PERFILES' && (
        <>
          {usarVistaPorGrupos ? (
            <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
              <View style={styles.cardSectionHeader}>
                <Ionicons name="layers-outline" size={16} color={primaryColor} />
                <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>
                  Perfiles ({grupos.length})
                </ThemedText>
              </View>

              {grupos.map((g, idx) => {
                const expandido = perfilesExpandidos.has(idx);
                const cant = g.cantidadTotal;
                const subtotal = g.subtotal;
                const tipoEmoLabel = g.tipoEmo ? (ETIQUETA_TIPO_EMO[g.tipoEmo] ?? g.tipoEmo) : null;
                const snapshotPerfil = g.lineaPerfil
                  ? parsePerfilSnapshot(
                      g.lineaPerfil.examenes_snapshot ?? g.lineaPerfil.examenes_snapshot_json ?? null
                    )
                  : null;
                const examenesDelSnapshot = flattenExamenesSnapshot(snapshotPerfil);
                const examenesRaw =
                  examenesDelSnapshot.length > 0
                    ? examenesDelSnapshot
                    : g.lineasExamenes.map((d, i) => ({
                        id: d.examen_id ?? i,
                        nombre: d.examen_nombre ?? d.descripcion ?? '—',
                        categoria: null as string | null,
                        precio: Number(d.precio_unitario ?? 0) || 0,
                      }));
                /** Sin permiso: no filtrar nombres, pero anular precios por examen. */
                const examenes = mostrarPreciosIndividuales
                  ? examenesRaw
                  : examenesRaw.map((ex) => ({ ...ex, precio: 0 }));
                const tieneExamenes = examenes.length > 0;
                const precioUnit = g.lineaPerfil ? Number(g.lineaPerfil.precio_unitario ?? 0) || 0 : 0;

                return (
                  <View
                    key={`perfil-${idx}`}
                    style={[
                      styles.perfilCard,
                      { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                    ]}
                  >
                    <Pressable
                      onPress={() => tieneExamenes && onTogglePerfil(idx)}
                      style={({ pressed }) => [
                        styles.perfilHead,
                        pressed && tieneExamenes && { opacity: 0.85 },
                      ]}
                    >
                      <View style={[styles.perfilNum, { backgroundColor: primaryColor }]}>
                        <ThemedText style={styles.perfilNumText}>{idx + 1}</ThemedText>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.perfilHeadRow}>
                          <ThemedText
                            style={[styles.perfilNombre, { color: textColor }]}
                            numberOfLines={2}
                          >
                            {g.nombre}
                          </ThemedText>
                          {tipoEmoLabel ? (
                            <View
                              style={[
                                styles.perfilTipoChip,
                                {
                                  backgroundColor: primaryColor + '14',
                                  borderColor: primaryColor + '33',
                                },
                              ]}
                            >
                              <ThemedText
                                style={[styles.perfilTipoChipText, { color: primaryColor }]}
                              >
                                {tipoEmoLabel}
                              </ThemedText>
                            </View>
                          ) : null}
                        </View>
                        <ThemedText style={[styles.perfilMeta, { color: textMuted }]}>
                          {cant} {cant === 1 ? 'trabajador' : 'trabajadores'}
                          {precioUnit > 0 ? ` × ${formatMonto(precioUnit)}` : ''}
                          {tieneExamenes ? ` · ${examenes.length} exámenes` : ''}
                        </ThemedText>
                      </View>
                      <View style={styles.perfilRight}>
                        <ThemedText
                          style={[
                            styles.perfilSubtotal,
                            { color: esMontoNegativo(subtotal) ? '#dc2626' : textColor },
                          ]}
                        >
                          {formatMonto(subtotal)}
                        </ThemedText>
                        {tieneExamenes ? (
                          <View style={styles.perfilChev}>
                            <Ionicons
                              name={expandido ? 'chevron-up' : 'chevron-down'}
                              size={18}
                              color={primaryColor}
                            />
                          </View>
                        ) : null}
                      </View>
                    </Pressable>

                    {expandido && tieneExamenes ? (
                      <View style={[styles.perfilPanel, { borderTopColor: borderSoft }]}>
                        <ThemedText style={[styles.perfilPanelHint, { color: textMuted }]}>
                          {mostrarPreciosIndividuales
                            ? 'Exámenes incluidos · precio referencial'
                            : 'Exámenes incluidos en el perfil'}
                        </ThemedText>
                        {(() => {
                          const cats = new Map<string, typeof examenes>();
                          for (const ex of examenes) {
                            const c = ex.categoria || 'Exámenes';
                            if (!cats.has(c)) cats.set(c, []);
                            cats.get(c)!.push(ex);
                          }
                          return Array.from(cats.entries()).map(([cat, exs]) => (
                            <View key={cat} style={styles.examCat}>
                              <ThemedText style={[styles.examCatLabel, { color: textMuted }]}>
                                {cat}
                              </ThemedText>
                              {exs.map((ex, i) => (
                                <View
                                  key={`${ex.id}-${i}`}
                                  style={[
                                    styles.examLine,
                                    i < exs.length - 1 && {
                                      borderBottomColor: borderSoft,
                                      borderBottomWidth: StyleSheet.hairlineWidth,
                                    },
                                  ]}
                                >
                                  <View
                                    style={[styles.examDot, { backgroundColor: primaryColor + '40' }]}
                                  />
                                  <ThemedText
                                    style={[styles.examName, { color: textColor }]}
                                    numberOfLines={2}
                                  >
                                    {ex.nombre}
                                  </ThemedText>
                                  {mostrarPreciosIndividuales ? (
                                    <ThemedText
                                      style={[
                                        styles.examMoney,
                                        {
                                          color:
                                            ex.precio > 0 ? (textColor as string) : (textMuted as string),
                                        },
                                      ]}
                                    >
                                      {ex.precio > 0 ? formatMonto(ex.precio) : '—'}
                                    </ThemedText>
                                  ) : null}
                                </View>
                              ))}
                            </View>
                          ));
                        })()}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}

          {examenesAdicionales.length > 0 ? (
            <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
              <View style={styles.cardSectionHeader}>
                <Ionicons name="flask-outline" size={16} color={primaryColor} />
                <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>
                  {usarVistaPorGrupos ? 'Exámenes adicionales' : 'Exámenes'} (
                  {examenesAdicionales.length})
                </ThemedText>
              </View>
              {mostrarPreciosIndividuales ? (
                <>
                  <TablaHeader compact={compact} />
                  {renderTablaLineas(examenesAdicionales)}
                </>
              ) : (
                <View style={styles.adicionalesChipList}>
                  {examenesAdicionales.map((d, i) => {
                    const nombre = d.examen_nombre ?? d.descripcion ?? '—';
                    return (
                      <View
                        key={`adic-chip-${d.examen_id ?? i}-${i}`}
                        style={[
                          styles.adicionalChip,
                          { borderColor: '#fdba74', backgroundColor: '#fff7ed' },
                        ]}
                      >
                        <Ionicons name="flask-outline" size={13} color="#c2410c" />
                        <ThemedText
                          style={[styles.adicionalChipText, { color: '#9a3412' }]}
                          numberOfLines={2}
                        >
                          {nombre}
                        </ThemedText>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          ) : null}
        </>
      )}

      {modoEfectivo === 'PLANA' && mostrarPreciosIndividuales && (
        <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <View style={styles.cardSectionHeader}>
            <Ionicons name="list-outline" size={16} color={primaryColor} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>
                Lista de exámenes
              </ThemedText>
              <ThemedText style={[styles.listaStatsSub, { color: textMuted }]}>
                {estadisticasLista.examenesUnicos}{' '}
                {estadisticasLista.examenesUnicos === 1 ? 'examen' : 'exámenes'} ·{' '}
                {estadisticasLista.unidades}{' '}
                {estadisticasLista.unidades === 1 ? 'unidad' : 'unidades'}
                {estadisticasLista.lineasInternas > estadisticasLista.examenesUnicos
                  ? ` (${estadisticasLista.lineasInternas} líneas internas)`
                  : ''}
              </ThemedText>
            </View>
          </View>
          {itemsListaAgregados.length === 0 ? (
            <View style={styles.tablaEmpty}>
              <ThemedText style={[styles.tablaEmptyText, { color: textMuted }]}>
                No hay líneas de examen en esta factura.
              </ThemedText>
            </View>
          ) : (
            <>
              <TablaHeader compact={compact} />
              {itemsListaAgregados.map((item, idx) => {
                const resumen = resumenPerfilesOrigenParaExamen(
                  previewItemsFactura,
                  Number(item.examen_id)
                );
                const subtotal = subtotalFacturaPorExamenId(
                  previewItemsFactura,
                  Number(item.examen_id)
                );
                const precioRef =
                  item.cantidad > 0 ? subtotal / item.cantidad : Number(item.precio_final) || 0;
                const esAdicionalLista = resumen.length === 0;
                const esRetirado = Boolean(item.retirado_de_cotizacion);
                const nombreBlock = (
                  <>
                    <View style={styles.listaNombreRow}>
                      <ThemedText
                        style={[styles.listaNombre, { color: textColor }]}
                        numberOfLines={compact ? 3 : 2}
                      >
                        {item.nombre}
                      </ThemedText>
                      {esRetirado ? (
                        <View style={styles.chipRetirado}>
                          <ThemedText style={styles.chipRetiradoText}>
                            Retirado de la cotización
                          </ThemedText>
                        </View>
                      ) : null}
                      {esAdicionalLista && !esRetirado ? (
                        <View style={styles.chipAdicional}>
                          <ThemedText style={styles.chipAdicionalText}>Adicional</ThemedText>
                        </View>
                      ) : null}
                    </View>
                    <ThemedText style={[styles.listaOrigenMeta, { color: textMuted }]} numberOfLines={3}>
                      {textoResumenListaOrigen(resumen)}
                    </ThemedText>
                    <ThemedText
                      style={[
                        styles.tablaPU,
                        { color: esMontoNegativo(precioRef) ? '#dc2626' : textMuted },
                      ]}
                    >
                      {formatMonto(precioRef)} c/u
                    </ThemedText>
                  </>
                );

                if (compact) {
                  return (
                    <View
                      key={`lista-${item.examen_id}-${idx}`}
                      style={[
                        styles.tablaRowCompact,
                        { borderColor: borderSoft },
                        idx === itemsListaAgregados.length - 1 && { borderBottomWidth: 0 },
                      ]}
                    >
                      {nombreBlock}
                      <View style={styles.tablaCompactMeta}>
                        <ThemedText style={[styles.tablaCantCompact, { color: textMuted }]}>
                          Cant. {item.cantidad}
                        </ThemedText>
                        <ThemedText
                          style={[
                            styles.tablaSubtotalCompact,
                            { color: esMontoNegativo(subtotal) ? '#dc2626' : textColor },
                          ]}
                        >
                          {formatMonto(subtotal)}
                        </ThemedText>
                      </View>
                    </View>
                  );
                }

                return (
                  <View
                    key={`lista-${item.examen_id}-${idx}`}
                    style={[
                      styles.tablaRow,
                      { borderColor: borderSoft },
                      idx === itemsListaAgregados.length - 1 && { borderBottomWidth: 0 },
                    ]}
                  >
                    <View style={{ flex: 1, paddingRight: 8 }}>{nombreBlock}</View>
                    <ThemedText style={[styles.tablaCant, { color: textColor }]}>
                      {item.cantidad}
                    </ThemedText>
                    <ThemedText
                      style={[
                        styles.tablaSubtotal,
                        { color: esMontoNegativo(subtotal) ? '#dc2626' : textColor },
                      ]}
                    >
                      {formatMonto(subtotal)}
                    </ThemedText>
                  </View>
                );
              })}
            </>
          )}
        </View>
      )}

      {modoEfectivo === 'COTIZACION' && mostrarPreciosIndividuales && (
        <>
          {gruposCotizacion.map((g) => (
            <View
              key={g.key}
              style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}
            >
              <View style={styles.cardSectionHeader}>
                <Ionicons
                  name={g.esComplementaria ? 'add-circle-outline' : 'document-text-outline'}
                  size={16}
                  color={g.esComplementaria ? '#ea580c' : primaryColor}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>
                    {g.numero}
                  </ThemedText>
                  <ThemedText
                    style={[
                      styles.cotizacionSubtitulo,
                      { color: g.esComplementaria ? '#9a3412' : textMuted },
                    ]}
                  >
                    {g.esComplementaria
                      ? esMontoNegativo(g.subtotal)
                        ? 'Complementaria · ajuste negativo'
                        : 'Complementaria · adicional'
                      : 'Cotización principal'}
                  </ThemedText>
                </View>
                <ThemedText
                  style={[
                    styles.cotizacionSubtotal,
                    { color: esMontoNegativo(g.subtotal) ? '#dc2626' : textColor },
                  ]}
                >
                  {formatMonto(g.subtotal)}
                </ThemedText>
              </View>
              <TablaHeader compact={compact} />
              {renderTablaLineas(g.lineas)}
            </View>
          ))}
        </>
      )}

      {modoEfectivo === 'PERSONAS' && (
        <PersonasPedidoPanel
          pacientes={pacientes}
          loading={loadingPacientes}
          expandidas={personasExpandidas}
          onToggle={onTogglePersona}
          verPreciosCotizacion={mostrarPreciosIndividuales && !!getPrecioExamen}
          getPrecioExamen={mostrarPreciosIndividuales ? getPrecioExamen : undefined}
          primaryColor={primaryColor as string}
          mostrarPreciosIndividuales={mostrarPreciosIndividuales}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  vistaModoRow: { gap: 8, paddingVertical: 2, paddingHorizontal: 2, marginBottom: 12 },
  vistaModoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  vistaModoChipText: { fontSize: 13, fontWeight: '700' },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  cardSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  cardSectionTitle: { fontSize: 15, fontWeight: '800', flex: 1 },
  listaStatsSub: { fontSize: 12, fontWeight: '600', marginTop: 2, lineHeight: 16 },
  listaNombreRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    flexWrap: 'wrap',
  },
  listaNombre: { fontSize: 14, fontWeight: '600', flex: 1, minWidth: 0 },
  listaOrigenMeta: { fontSize: 11.5, lineHeight: 16, marginTop: 2 },
  chipAdicional: {
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  chipAdicionalText: { fontSize: 10, fontWeight: '800', color: '#c2410c' },
  chipRetirado: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  chipRetiradoText: { fontSize: 10, fontWeight: '800', color: '#b91c1c' },
  cotizacionSubtitulo: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  cotizacionSubtotal: { fontSize: 14, fontWeight: '800' },
  tablaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    marginBottom: 2,
  },
  tablaHeaderText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
  tablaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tablaRowCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  tablaCompactMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  tablaCantCompact: { fontSize: 12, fontWeight: '700' },
  tablaSubtotalCompact: { fontSize: 15, fontWeight: '800' },
  tablaCant: { width: 50, textAlign: 'right', fontSize: 14, fontWeight: '700' },
  tablaSubtotal: { width: 90, textAlign: 'right', fontSize: 14, fontWeight: '700' },
  complementariaLineBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 6,
  },
  complementariaLineBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.2 },
  tablaPU: { fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  tablaEmpty: { paddingVertical: 18, alignItems: 'center' },
  tablaEmptyText: { fontSize: 13 },
  perfilCard: { borderRadius: 12, borderWidth: 1, marginTop: 10, overflow: 'hidden' },
  perfilHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12 },
  perfilNum: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilNumText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  perfilHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 4,
  },
  perfilNombre: { fontSize: 14.5, fontWeight: '800', flexShrink: 1 },
  perfilTipoChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  perfilTipoChipText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.3 },
  perfilMeta: { fontSize: 12, fontWeight: '600' },
  perfilRight: { alignItems: 'flex-end', gap: 4, minWidth: 90 },
  perfilSubtotal: { fontSize: 14, fontWeight: '800' },
  perfilChev: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  perfilPanel: { paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1 },
  perfilPanelHint: { fontSize: 11.5, fontWeight: '600', fontStyle: 'italic', marginBottom: 6 },
  examCat: { marginTop: 6 },
  examCatLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  examLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingVertical: 6 },
  examDot: { width: 6, height: 6, borderRadius: 3 },
  examName: { flex: 1, flexBasis: 140, minWidth: 120, fontSize: 13, fontWeight: '600' },
  examMoney: { fontSize: 12.5, fontWeight: '700', minWidth: 72, textAlign: 'right' },
  adicionalesChipList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  adicionalChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: '100%',
  },
  adicionalChipText: { fontSize: 12, fontWeight: '700', maxWidth: 220 },
  personasLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 24,
  },
  personasLoadingText: { fontSize: 13, fontWeight: '600' },
  personaCard: { borderRadius: 12, borderWidth: 1, marginTop: 10, overflow: 'hidden' },
  personaHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12 },
  personaAvatar: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personaNombre: { fontSize: 14.5, fontWeight: '800' },
  personaMeta: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  personaPerfiles: { fontSize: 11.5, fontWeight: '600', marginTop: 4, fontStyle: 'italic' },
  personaRight: { alignItems: 'flex-end', gap: 4 },
  personaExamCount: { fontSize: 11.5, fontWeight: '700' },
  personaPanel: { paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1 },
  personaExamenLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  personaEstadoChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  personaEstadoText: { fontSize: 10, fontWeight: '800' },
});
