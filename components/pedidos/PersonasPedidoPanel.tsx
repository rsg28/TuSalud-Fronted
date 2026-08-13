import { Pressable, StyleSheet, View, ActivityIndicator, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import { labelTipoEmo } from '@/lib/items';
import {
  CeldaPrecioBase,
  estadoIconoPrecioBd,
  HeaderPrecioBase,
} from '@/components/cotizaciones/PrecioBaseColumn';

const COLOR_ADICIONAL = '#ea580c';
const COLOR_ADICIONAL_BG = '#fff7ed';
const COLOR_ADICIONAL_BORDER = '#f59e0b55';

type Props = {
  pacientes: PacienteFacturaVista[];
  loading: boolean;
  expandidas: Set<number>;
  onToggle: (id: number) => void;
  titulo?: string;
  /** Si true, muestra columna de precio editable por examen (mismo precio para todas las personas). */
  editablePrecios?: boolean;
  /** Muestra precios en solo lectura (p. ej. cotización ya aprobada por manager). */
  verPreciosCotizacion?: boolean;
  getPrecioExamen?: (examenId: number) => number;
  /** Precio base BD (columna «P. base»). */
  getPrecioBase?: (examenId: number) => number;
  /** Muestra columna de precio base y el icono de variación junto al precio final. */
  mostrarReferenciaBd?: boolean;
  precioRawPorExamen?: Record<number, string>;
  onPrecioChange?: (examenId: number, raw: string) => void;
  inputSurfaceColor?: string;
  primaryColor?: string;
  /** Slot opcional para acciones del manager (p. ej. "Editar precios en BD"). */
  managerActions?: React.ReactNode;
  /**
   * Vista previa al crear pedido: en lugar de pendiente/hecho, muestra si el examen
   * proviene de un perfil EMO o es adicional suelto.
   */
  mostrarOrigenExamen?: boolean;
  /**
   * Regla nueva del cliente: cuando es `false`, se ocultan los precios
   * individuales por examen (tanto de perfil como de adicionales sueltos).
   * El cliente solo verá el precio agregado por perfil en otras vistas
   * (PERFILES). Se sigue mostrando el nombre del examen y su estado.
   * Default `true` para no romper llamadores existentes.
   */
  mostrarPreciosIndividuales?: boolean;
  /** Oculta exámenes incluidos en perfiles EMO (solo chips de perfil + adicionales). */
  ocultarExamenesDePerfil?: boolean;
};

export function PersonasPedidoPanel({
  pacientes,
  loading,
  expandidas,
  onToggle,
  titulo = 'Personas del pedido',
  editablePrecios = false,
  verPreciosCotizacion = false,
  getPrecioExamen,
  getPrecioBase,
  mostrarReferenciaBd = false,
  precioRawPorExamen,
  onPrecioChange,
  inputSurfaceColor,
  primaryColor: primaryColorProp,
  managerActions,
  mostrarOrigenExamen = false,
  mostrarPreciosIndividuales = true,
  ocultarExamenesDePerfil = false,
}: Props) {
  const primaryColor = primaryColorProp ?? useThemeColor({}, 'primary');
  const inputBg = inputSurfaceColor ?? useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const mostrarColumnaPrecio =
    !!getPrecioExamen && (editablePrecios || verPreciosCotizacion) && mostrarPreciosIndividuales;
  const mostrarColumnaOrigen = mostrarOrigenExamen || mostrarColumnaPrecio;
  const mostrarIconoBd = mostrarReferenciaBd && !!getPrecioBase && mostrarPreciosIndividuales;

  return (
    <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
      <View style={styles.cardSectionHeader}>
        <Ionicons name="people-outline" size={16} color={primaryColor} />
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText style={[styles.cardSectionTitle, { color: textColor }]}>
            {titulo}
            {pacientes.length > 0 ? ` (${pacientes.length})` : ''}
          </ThemedText>
        </View>
      </View>

      {editablePrecios ? (
        <ThemedText style={[styles.notaCompacta, { color: textMuted }]}>
          {ocultarExamenesDePerfil
            ? 'Asigna el precio de cada perfil en la vista Perfiles. Aquí solo verás exámenes adicionales.'
            : 'Tip: el precio que edites en una persona se aplica al mismo examen en todas las demás.'}
        </ThemedText>
      ) : null}

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={[styles.loadingText, { color: textMuted }]}>Cargando trabajadores…</ThemedText>
        </View>
      ) : pacientes.length === 0 ? (
        <View style={styles.empty}>
          <ThemedText style={[styles.emptyText, { color: textMuted }]}>
            No hay trabajadores registrados en este pedido.
          </ThemedText>
        </View>
      ) : (
        pacientes.map((p) => {
          const expandido = expandidas.has(p.id);
          const examenes = p.examenes ?? [];
          const perfiles = p.perfiles_aplicados ?? [];
          const examenesAdicionales = examenes.filter((ex) => ex.es_adicional === true);
          const countAdicionales = examenesAdicionales.length;
          const examenesVisibles = ocultarExamenesDePerfil ? examenesAdicionales : examenes;

          return (
            <View
              key={p.id}
              style={[styles.personaCard, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}
            >
              <Pressable
                onPress={() => onToggle(p.id)}
                style={({ pressed }) => [styles.personaHead, pressed && { opacity: 0.85 }]}
              >
                <View style={[styles.personaAvatar, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="person-outline" size={18} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.personaNombre, { color: textColor }]} numberOfLines={2}>
                    {p.nombre_completo}
                  </ThemedText>
                  <ThemedText style={[styles.personaMeta, { color: textMuted }]}>
                    DNI {p.dni}
                    {p.cargo ? ` · ${p.cargo}` : ''}
                    {p.area ? ` · ${p.area}` : ''}
                  </ThemedText>
                  {perfiles.length > 0 ? (
                    <View style={styles.personaPerfilesRow}>
                      {perfiles.map((pr, i) => {
                        const nombre = pr.perfil_nombre?.trim() || 'Perfil';
                        const tipo = pr.emo_tipo ? labelTipoEmo(pr.emo_tipo) : null;
                        return (
                          <View
                            key={`${pr.emo_perfil_id ?? i}-${pr.emo_tipo ?? i}`}
                            style={[
                              styles.personaPerfilChip,
                              {
                                borderColor: primaryColor + '40',
                                backgroundColor: primaryColor + '10',
                              },
                            ]}
                          >
                            <ThemedText
                              style={[styles.personaPerfilNombre, { color: textColor }]}
                              numberOfLines={1}
                            >
                              {nombre}
                            </ThemedText>
                            {tipo ? (
                              <ThemedText style={[styles.personaPerfilTipo, { color: primaryColor }]}>
                                {tipo}
                              </ThemedText>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                  {countAdicionales > 0 ? (
                    <View style={styles.personaAdicionalesRow}>
                      {examenesAdicionales.map((ex, i) => (
                        <View
                          key={`adic-${ex.examen_id}-${i}`}
                          style={[
                            styles.personaAdicionalChip,
                            {
                              borderColor: COLOR_ADICIONAL_BORDER,
                              backgroundColor: COLOR_ADICIONAL_BG,
                            },
                          ]}
                        >
                          <ThemedText
                            style={[styles.personaAdicionalNombre, { color: '#9a3412' }]}
                            numberOfLines={1}
                          >
                            {ex.nombre}
                          </ThemedText>
                          <ThemedText style={[styles.personaAdicionalTag, { color: COLOR_ADICIONAL }]}>
                            Adicional
                          </ThemedText>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
                <View style={styles.personaRight}>
                  {ocultarExamenesDePerfil ? (
                    countAdicionales > 0 ? (
                      <ThemedText style={[styles.personaExamCount, { color: COLOR_ADICIONAL }]}>
                        {countAdicionales} adic.
                      </ThemedText>
                    ) : perfiles.length > 0 ? (
                      <ThemedText style={[styles.personaExamCount, { color: textMuted }]}>
                        Perfil
                      </ThemedText>
                    ) : null
                  ) : (
                    <ThemedText style={[styles.personaExamCount, { color: textMuted }]}>
                      {examenes.length} ex.
                      {countAdicionales > 0 ? (
                        <ThemedText style={{ color: COLOR_ADICIONAL }}>
                          {' '}
                          · {countAdicionales} adic.
                        </ThemedText>
                      ) : null}
                    </ThemedText>
                  )}
                  <Ionicons
                    name={expandido ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={primaryColor}
                  />
                </View>
              </Pressable>

              {expandido && examenesVisibles.length > 0 ? (
                <View style={[styles.personaPanel, { borderTopColor: borderSoft }]}>
                  {mostrarColumnaOrigen ? (
                    <View style={[styles.examenHeaderRow, { borderBottomColor: borderSoft }]}>
                      <ThemedText style={[styles.examenHeaderLabel, { color: textMuted, flex: 1 }]}>
                        Examen
                      </ThemedText>
                      <ThemedText style={[styles.examenHeaderLabel, { color: textMuted, width: 80 }]}>
                        {mostrarOrigenExamen ? 'Origen' : 'Estado'}
                      </ThemedText>
                      {mostrarIconoBd ? <HeaderPrecioBase accent={textMuted} /> : null}
                      <ThemedText
                        style={[
                          styles.examenHeaderLabel,
                          styles.examenHeaderPrecio,
                          { color: textMuted },
                        ]}
                      >
                        Precio
                      </ThemedText>
                    </View>
                  ) : null}
                  {examenesVisibles.map((ex, i) => {
                    const esAdicional = ex.es_adicional === true;
                    const estado = ex.estado ?? (ex.completado ? 'COMPLETADO' : 'PENDIENTE');
                    const estadoColor =
                      estado === 'COMPLETADO'
                        ? '#16a34a'
                        : estado === 'AUSENTE' || estado === 'NO_REALIZADO'
                          ? '#dc2626'
                          : '#f59e0b';
                    const precioActual = getPrecioExamen?.(ex.examen_id) ?? 0;
                    const baseBd = getPrecioBase?.(ex.examen_id) ?? 0;
                    const { es20MasBarato, variacionMayor20 } =
                      estadoIconoPrecioBd(precioActual, baseBd, primaryColor);

                    return (
                      <View
                        key={`${ex.examen_id}-${i}`}
                        style={[
                          styles.examenLine,
                          i < examenesVisibles.length - 1 && {
                            borderBottomColor: borderSoft,
                            borderBottomWidth: StyleSheet.hairlineWidth,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.examDot,
                            { backgroundColor: esAdicional ? COLOR_ADICIONAL : estadoColor + '55' },
                          ]}
                        />
                        <ThemedText
                          style={[styles.examName, { color: textColor, flex: 1 }]}
                          numberOfLines={2}
                        >
                          {ex.nombre}
                        </ThemedText>
                        <View style={mostrarColumnaOrigen ? styles.estadoCol : styles.estadoColSolo}>
                          {mostrarOrigenExamen ? (
                            esAdicional ? (
                              <View
                                style={[
                                  styles.estadoChip,
                                  {
                                    backgroundColor: COLOR_ADICIONAL_BG,
                                    borderColor: COLOR_ADICIONAL_BORDER,
                                    borderWidth: 1,
                                  },
                                ]}
                              >
                                <ThemedText style={[styles.estadoText, { color: COLOR_ADICIONAL }]}>
                                  Adicional
                                </ThemedText>
                              </View>
                            ) : (
                              <View
                                style={[
                                  styles.estadoChip,
                                  {
                                    backgroundColor: primaryColor + '12',
                                    borderColor: primaryColor + '35',
                                    borderWidth: 1,
                                  },
                                ]}
                              >
                                <ThemedText style={[styles.estadoText, { color: primaryColor }]}>
                                  Perfil
                                </ThemedText>
                              </View>
                            )
                          ) : esAdicional ? (
                            <View
                              style={[
                                styles.estadoChip,
                                { backgroundColor: COLOR_ADICIONAL_BG, borderColor: COLOR_ADICIONAL_BORDER, borderWidth: 1 },
                              ]}
                            >
                              <ThemedText style={[styles.estadoText, { color: COLOR_ADICIONAL }]}>
                                Adicional
                              </ThemedText>
                            </View>
                          ) : (
                            <View style={[styles.estadoChip, { backgroundColor: estadoColor + '18' }]}>
                              <ThemedText style={[styles.estadoText, { color: estadoColor }]}>
                                {estado === 'COMPLETADO'
                                  ? 'Hecho'
                                  : estado === 'AUSENTE'
                                    ? 'Ausente'
                                    : estado === 'NO_REALIZADO'
                                      ? 'No realizado'
                                      : estado === 'POSPUESTO'
                                        ? 'Pospuesto'
                                        : 'Pendiente'}
                              </ThemedText>
                            </View>
                          )}
                        </View>
                        {mostrarColumnaPrecio ? (
                          <>
                            {mostrarIconoBd ? (
                              <CeldaPrecioBase
                                precioBase={baseBd}
                                precioActual={precioActual}
                                accent={primaryColor}
                              />
                            ) : null}
                            <View style={styles.precioCol}>
                              {editablePrecios && onPrecioChange ? (
                                <TextInput
                                  style={[
                                    styles.precioInput,
                                    { borderColor: primaryColor + '40', backgroundColor: inputBg },
                                    variacionMayor20 || es20MasBarato
                                      ? styles.precioInputWarning
                                      : null,
                                    es20MasBarato ? styles.precioInputDanger : null,
                                  ]}
                                  keyboardType="decimal-pad"
                                  value={
                                    precioRawPorExamen?.[ex.examen_id] ?? String(precioActual)
                                  }
                                  onChangeText={(t) => onPrecioChange(ex.examen_id, t)}
                                />
                              ) : (
                                <ThemedText style={styles.precioReadonly}>
                                  S/ {precioActual.toFixed(2)}
                                </ThemedText>
                              )}
                            </View>
                          </>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 12 },
  cardSectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  cardSectionTitle: { fontSize: 15, fontWeight: '800' },
  cardSectionHint: { fontSize: 11.5, fontWeight: '600' },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 24 },
  loadingText: { fontSize: 13, fontWeight: '600' },
  empty: { paddingVertical: 18, alignItems: 'center' },
  emptyText: { fontSize: 13 },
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
  personaPerfilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  personaPerfilChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
    maxWidth: '100%',
    gap: 1,
  },
  personaPerfilNombre: { fontSize: 11.5, fontWeight: '700' },
  personaPerfilTipo: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  personaAdicionalesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  personaAdicionalChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
    maxWidth: '100%',
    gap: 1,
  },
  personaAdicionalNombre: { fontSize: 11.5, fontWeight: '700' },
  personaAdicionalTag: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  personaRight: { alignItems: 'flex-end', gap: 4 },
  personaExamCount: { fontSize: 11.5, fontWeight: '700' },
  personaPanel: { paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1 },
  examenHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 6,
    marginBottom: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  examenHeaderLabel: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase' },
  examenHeaderPrecio: { width: 108, textAlign: 'right' },
  examenLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  precioCol: { width: 108, alignItems: 'flex-end', gap: 2, minWidth: 108 },
  precioConIcono: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  precioInput: {
    width: 88,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'right',
  },
  precioInputWarning: { borderColor: '#cc8800' },
  precioInputDanger: { borderColor: '#c53030', backgroundColor: '#fff5f5' },
  precioReadonly: { fontSize: 13, fontWeight: '700', textAlign: 'right', width: 96 },
  notaCompacta: {
    fontSize: 11.5,
    lineHeight: 16,
    fontStyle: 'italic',
    marginTop: -4,
    marginBottom: 8,
  },
  examDot: { width: 6, height: 6, borderRadius: 3 },
  examName: { fontSize: 13, fontWeight: '600' },
  estadoCol: { width: 80, alignItems: 'flex-start' },
  estadoColSolo: { alignItems: 'flex-start', marginLeft: 'auto' },
  estadoChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  estadoText: { fontSize: 10, fontWeight: '800' },
});
