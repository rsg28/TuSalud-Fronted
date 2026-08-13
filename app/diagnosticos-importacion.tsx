import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  SectionList,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  Platform,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import { useVentasContext } from '@/contexts/VentasContext';
import { useThemeColor } from '@/hooks/use-theme-color';
import { contentPaddingWeb } from '@/constants/layout';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  grupoDeCategoriaDiagnostico,
  etiquetaGrupoDiagnosticoImportacion,
  etiquetaCategoriaDiagnostico,
  gruposDiagnosticoOrdenados,
  type DiagnosticoImportacion,
  type GrupoDiagnosticoImportacion,
  type SeveridadDiagnostico,
} from '@/utils/diagnosticosImportacion';

type FiltroSeveridad = 'todos' | SeveridadDiagnostico;

const MENU_OVERLAY_SHADOW =
  Platform.OS === 'web'
    ? ({ boxShadow: '0 10px 40px rgba(15,23,42,0.14), 0 2px 10px rgba(15,23,42,0.08)' } as const)
    : Platform.OS === 'ios'
      ? {
          shadowColor: '#0f172a',
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.18,
          shadowRadius: 14,
        }
      : { elevation: 28 };

function chipColor(
  sev: SeveridadDiagnostico,
  dark: boolean
): { bg: string; fg: string; bar: string } {
  if (dark) {
    switch (sev) {
      case 'error':
        return { bg: '#3f1d1d', fg: '#fca5a5', bar: '#ef4444' };
      case 'advertencia':
        return { bg: '#3d2e0f', fg: '#fcd34d', bar: '#f59e0b' };
      default:
        return { bg: '#1e2a3d', fg: '#93c5fd', bar: '#3b82f6' };
    }
  }
  switch (sev) {
    case 'error':
      return { bg: '#fef2f2', fg: '#b91c1c', bar: '#dc2626' };
    case 'advertencia':
      return { bg: '#fffbeb', fg: '#b45309', bar: '#d97706' };
    default:
      return { bg: '#eff6ff', fg: '#1d4ed8', bar: '#3b82f6' };
  }
}

function textoBusquedaDiag(d: DiagnosticoImportacion): string {
  const extra =
    d.afectados?.map((a) => `${a.nombrePaciente ?? ''} ${a.dni ?? ''}`).join(' ') ?? '';
  return `${d.titulo} ${d.detalle} ${d.nombrePaciente ?? ''} ${d.dni ?? ''} ${extra}`.toLowerCase();
}

export default function DiagnosticosImportacionScreen() {
  const { diagnosticosImportacion } = useVentasContext();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderMuted = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'text');
  const textColor = useThemeColor({}, 'text');
  const surfaceAlt = useThemeColor({ light: '#f8fafc', dark: '#1e293b' }, 'surfaceAlt');
  const mutedTextColor = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');

  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [filtroSeveridad, setFiltroSeveridad] = useState<FiltroSeveridad>('todos');
  const [filtroGrupo, setFiltroGrupo] = useState<GrupoDiagnosticoImportacion>('todos');
  const [ddSeveridadOpen, setDdSeveridadOpen] = useState(false);
  const [ddTemaOpen, setDdTemaOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (filtroGrupo === 'todos') return;
    let base = diagnosticosImportacion;
    if (filtroSeveridad !== 'todos') base = base.filter((x) => x.severidad === filtroSeveridad);
    const n = base.filter((x) => grupoDeCategoriaDiagnostico(x.categoria) === filtroGrupo).length;
    if (n === 0) setFiltroGrupo('todos');
  }, [filtroSeveridad, filtroGrupo, diagnosticosImportacion]);

  const counts = useMemo(() => {
    const d = diagnosticosImportacion;
    const reniecItems = d.filter((x) => x.categoria === 'reniec_dni_no_coincide');
    const reniecDniSet = new Set<string>();
    for (const x of reniecItems) {
      if (x.afectados?.length) {
        x.afectados.forEach((a) => {
          if (a.dni) reniecDniSet.add(String(a.dni));
        });
      } else if (x.dni) reniecDniSet.add(String(x.dni));
    }
    const reniecUniqueDnis = reniecDniSet.size;
    return {
      total: d.length,
      e: d.filter((x) => x.severidad === 'error').length,
      a: d.filter((x) => x.severidad === 'advertencia').length,
      i: d.filter((x) => x.severidad === 'info').length,
      reniecItems: reniecItems.length,
      reniecUniqueDnis,
    };
  }, [diagnosticosImportacion]);

  const trasSeveridadYGrupo = useMemo(() => {
    let d = diagnosticosImportacion;
    if (filtroSeveridad !== 'todos') d = d.filter((x) => x.severidad === filtroSeveridad);
    if (filtroGrupo !== 'todos') d = d.filter((x) => grupoDeCategoriaDiagnostico(x.categoria) === filtroGrupo);
    return d;
  }, [diagnosticosImportacion, filtroSeveridad, filtroGrupo]);

  const filtradosLista = useMemo(() => {
    const t = qDebounced.trim().toLowerCase();
    if (!t) return trasSeveridadYGrupo;
    return trasSeveridadYGrupo.filter((x) => textoBusquedaDiag(x).includes(t));
  }, [trasSeveridadYGrupo, qDebounced]);

  const countsGrupo = useMemo(() => {
    let base = diagnosticosImportacion;
    if (filtroSeveridad !== 'todos') base = base.filter((x) => x.severidad === filtroSeveridad);
    const acc: Record<Exclude<GrupoDiagnosticoImportacion, 'todos'>, number> = {
      dni_reniec: 0,
      perfil_emo: 0,
      examenes_archivo: 0,
      otro: 0,
    };
    for (const item of base) {
      acc[grupoDeCategoriaDiagnostico(item.categoria)]++;
    }
    return acc;
  }, [diagnosticosImportacion, filtroSeveridad]);

  const sections = useMemo(() => {
    const order = gruposDiagnosticoOrdenados();
    const byGrupo = new Map<Exclude<GrupoDiagnosticoImportacion, 'todos'>, DiagnosticoImportacion[]>();
    for (const g of order) byGrupo.set(g, []);
    for (const item of filtradosLista) {
      const g = grupoDeCategoriaDiagnostico(item.categoria);
      byGrupo.get(g)!.push(item);
    }
    const out: { title: string; data: DiagnosticoImportacion[] }[] = [];
    for (const g of order) {
      if (filtroGrupo !== 'todos' && filtroGrupo !== g) continue;
      const data = byGrupo.get(g)!;
      if (data.length === 0) continue;
      out.push({
        title: etiquetaGrupoDiagnosticoImportacion(g),
        data,
      });
    }
    return out;
  }, [filtradosLista, filtroGrupo]);

  const severidadOpciones: { key: FiltroSeveridad; label: string; count: number }[] = [
    { key: 'todos', label: 'Todas las severidades', count: counts.total },
    { key: 'error', label: 'Errores', count: counts.e },
    { key: 'advertencia', label: 'Avisos', count: counts.a },
    { key: 'info', label: 'Informativos', count: counts.i },
  ];

  const labelSeveridadSeleccionada =
    severidadOpciones.find((o) => o.key === filtroSeveridad)?.label ?? 'Todas las severidades';
  const labelTemaSeleccionado =
    filtroGrupo === 'todos' ? 'Todos los temas' : etiquetaGrupoDiagnosticoImportacion(filtroGrupo);

  const openSeveridadDd = useCallback(() => {
    setDdSeveridadOpen((v) => !v);
    setDdTemaOpen(false);
  }, []);
  const openTemaDd = useCallback(() => {
    setDdTemaOpen((v) => !v);
    setDdSeveridadOpen(false);
  }, []);

  const cardShadow =
    Platform.OS === 'web'
      ? ({ boxShadow: '0 1px 2px rgba(15,23,42,0.05)' } as const)
      : Platform.OS === 'ios'
        ? {
            shadowColor: '#0f172a',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.06,
            shadowRadius: 3,
          }
        : { elevation: 1 };

  const hPad = Platform.OS === 'web' ? contentPaddingWeb : 16;
  const headerRaised = ddSeveridadOpen || ddTemaOpen;

  /** El VirtualizedList envuelve el header en un View; sin esto el z-index del contenido no gana a las filas. */
  const listHeaderWrapperStyle = useMemo(
    () =>
      headerRaised
        ? ({
            position: 'relative' as const,
            zIndex: 999999,
            ...(Platform.OS === 'android' ? { elevation: 60 } : {}),
          } as const)
        : ({ position: 'relative' as const } as const),
    [headerRaised]
  );

  const cellRenderer = useCallback((props: any) => {
    const { style: cellStyle, onLayout, children } = props;
    return (
      <View style={[cellStyle, headerRaised && styles.listRowUnderDropdown]} onLayout={onLayout} collapsable={false}>
        {children}
      </View>
    );
  }, [headerRaised]);

  const listHeader = useMemo(
    () => (
      <View style={[styles.headerBlock, { paddingTop: 16 }, headerRaised && styles.headerBlockRaised]}>
        <View
          style={[
            styles.cardShell,
            {
              backgroundColor: cardBackground,
              borderColor: borderMuted,
            },
            cardShadow,
          ]}
        >
          <View style={styles.searchClip}>
            <View style={[styles.searchRow, { borderBottomColor: borderMuted }]}>
              <Ionicons name="search-outline" size={20} color={mutedTextColor} style={styles.searchIcon} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Buscar por texto, trabajador o DNI…"
                placeholderTextColor={mutedTextColor}
                style={[
                  styles.searchInput,
                  { color: textColor },
                  Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
                ]}
              />
              {q.length > 0 ? (
                <TouchableOpacity onPress={() => setQ('')} hitSlop={12} style={styles.searchClear}>
                  <Ionicons name="close-circle" size={22} color={mutedTextColor} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <View style={styles.dropdownBlock}>
            <ThemedText style={[styles.fieldLabel, { color: mutedTextColor }]}>Severidad</ThemedText>
            <View style={[styles.dropdownWrap, ddSeveridadOpen && styles.dropdownWrapRaised]}>
              <TouchableOpacity
                style={[styles.dropdownTrigger, { borderColor: borderMuted, backgroundColor: surfaceAlt }]}
                onPress={openSeveridadDd}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ expanded: ddSeveridadOpen }}
              >
                <ThemedText style={[styles.dropdownTriggerText, { color: textColor }]} numberOfLines={1}>
                  {labelSeveridadSeleccionada}
                </ThemedText>
                <Ionicons
                  name={ddSeveridadOpen ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={mutedTextColor}
                />
              </TouchableOpacity>
              {ddSeveridadOpen ? (
                <View
                  style={[
                    styles.dropdownMenuOverlay,
                    {
                      borderColor: borderMuted,
                      backgroundColor: cardBackground,
                    },
                    MENU_OVERLAY_SHADOW,
                  ]}
                >
                  {severidadOpciones.map((op, idx) => {
                    const selected = filtroSeveridad === op.key;
                    const isLast = idx === severidadOpciones.length - 1;
                    return (
                      <TouchableOpacity
                        key={op.key}
                        style={[
                          styles.dropdownItem,
                          !isLast && styles.dropdownItemWithBorder,
                          selected && { backgroundColor: primaryColor + (isDark ? '28' : '12') },
                        ]}
                        onPress={() => {
                          setFiltroSeveridad(op.key);
                          setDdSeveridadOpen(false);
                        }}
                        activeOpacity={0.7}
                      >
                        <ThemedText
                          style={[
                            styles.dropdownItemText,
                            { color: selected ? primaryColor : textColor },
                            selected && { fontWeight: '700' },
                          ]}
                          numberOfLines={2}
                        >
                          {op.label}
                        </ThemedText>
                        <ThemedText style={[styles.dropdownItemCount, { color: mutedTextColor }]}>{op.count}</ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>

            <ThemedText style={[styles.fieldLabel, styles.fieldLabelSpaced, { color: mutedTextColor }]}>
              Tema
            </ThemedText>
            <View style={[styles.dropdownWrap, ddTemaOpen && styles.dropdownWrapRaised]}>
              <TouchableOpacity
                style={[styles.dropdownTrigger, { borderColor: borderMuted, backgroundColor: surfaceAlt }]}
                onPress={openTemaDd}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ expanded: ddTemaOpen }}
              >
                <ThemedText style={[styles.dropdownTriggerText, { color: textColor }]} numberOfLines={1}>
                  {labelTemaSeleccionado}
                </ThemedText>
                <Ionicons name={ddTemaOpen ? 'chevron-up' : 'chevron-down'} size={20} color={mutedTextColor} />
              </TouchableOpacity>
              {ddTemaOpen ? (
                <View
                  style={[
                    styles.dropdownMenuOverlay,
                    {
                      borderColor: borderMuted,
                      backgroundColor: cardBackground,
                    },
                    MENU_OVERLAY_SHADOW,
                  ]}
                >
                  <TouchableOpacity
                    style={[
                      styles.dropdownItem,
                      styles.dropdownItemWithBorder,
                      filtroGrupo === 'todos' && { backgroundColor: primaryColor + (isDark ? '28' : '12') },
                    ]}
                    onPress={() => {
                      setFiltroGrupo('todos');
                      setDdTemaOpen(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <ThemedText
                      style={[
                        styles.dropdownItemText,
                        { color: filtroGrupo === 'todos' ? primaryColor : textColor },
                        filtroGrupo === 'todos' && { fontWeight: '700' },
                      ]}
                    >
                      Todos los temas
                    </ThemedText>
                  </TouchableOpacity>
                  {gruposDiagnosticoOrdenados().map((g, idx, arr) => {
                    const n = countsGrupo[g];
                    const selected = filtroGrupo === g;
                    const disabled = n === 0;
                    const isLast = idx === arr.length - 1;
                    return (
                      <TouchableOpacity
                        key={g}
                        style={[
                          styles.dropdownItem,
                          !isLast && styles.dropdownItemWithBorder,
                          selected && { backgroundColor: primaryColor + (isDark ? '28' : '12') },
                          disabled && styles.dropdownItemDisabled,
                        ]}
                        onPress={() => {
                          if (disabled) return;
                          setFiltroGrupo(selected ? 'todos' : g);
                          setDdTemaOpen(false);
                        }}
                        activeOpacity={0.7}
                        disabled={disabled}
                      >
                        <ThemedText
                          style={[
                            styles.dropdownItemText,
                            { color: selected ? primaryColor : textColor, opacity: disabled ? 0.45 : 1 },
                            selected && { fontWeight: '700' },
                          ]}
                          numberOfLines={2}
                        >
                          {etiquetaGrupoDiagnosticoImportacion(g)}
                        </ThemedText>
                        <ThemedText style={[styles.dropdownItemCount, { color: mutedTextColor, opacity: disabled ? 0.4 : 1 }]}>
                          {n}
                        </ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </View>
    ),
    [
      cardBackground,
      borderMuted,
      cardShadow,
      q,
      textColor,
      mutedTextColor,
      surfaceAlt,
      primaryColor,
      isDark,
      ddSeveridadOpen,
      ddTemaOpen,
      headerRaised,
      labelSeveridadSeleccionada,
      labelTemaSeleccionado,
      filtroSeveridad,
      filtroGrupo,
      countsGrupo,
      severidadOpciones,
      openSeveridadDd,
      openTemaDd,
    ]
  );

  const listEmpty = useMemo(() => {
    const emptyOuter = [styles.emptyWrap, headerRaised && styles.listRowUnderDropdown];
    if (counts.total === 0) {
      return (
        <View style={emptyOuter}>
          <View style={[styles.emptyIconCircle, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="document-text-outline" size={36} color={primaryColor} />
          </View>
          <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Sin incidencias</ThemedText>
          <ThemedText style={[styles.emptyBody, { color: mutedTextColor }]}>
            Vuelva a importar o revise el pedido para generar avisos aquí.
          </ThemedText>
        </View>
      );
    }
    return (
      <View style={emptyOuter}>
        <View style={[styles.emptyIconCircle, { backgroundColor: primaryColor + '12' }]}>
          <Ionicons name="funnel-outline" size={32} color={primaryColor} />
        </View>
        <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Sin resultados</ThemedText>
        <ThemedText style={[styles.emptyBody, { color: mutedTextColor }]}>
          Cambie severidad o tema, o borre el texto de búsqueda.
        </ThemedText>
      </View>
    );
  }, [counts.total, primaryColor, textColor, mutedTextColor, headerRaised]);

  return (
    <TuSaludScreenShell
      title="Importación y validación"
      onBack={() => router.back()}
      scroll={false}
      headerSubtitle={
        <ThemedText style={[styles.headerSub, { color: mutedTextColor }]}>
          {counts.total === 0
            ? 'No hay incidencias registradas.'
            : `${counts.total} incidencia(s) · ${counts.e} error(es) · ${counts.a} avisos · ${counts.i} info${
                counts.reniecUniqueDnis > 0 ? ` · ${counts.reniecUniqueDnis} DNI(s) RENIEC` : ''
              }`}
        </ThemedText>
      }
    >
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        style={styles.list}
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: hPad, paddingTop: 0, paddingBottom: 32 },
        ]}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        initialNumToRender={12}
        maxToRenderPerBatch={20}
        windowSize={10}
        removeClippedSubviews={false}
        ListHeaderComponent={listHeader}
        ListHeaderComponentStyle={listHeaderWrapperStyle}
        CellRendererComponent={cellRenderer}
        ListEmptyComponent={listEmpty}
        renderSectionHeader={({ section }) => (
          <View
            style={[
              styles.sectionHeader,
              { borderBottomColor: borderMuted },
              headerRaised && styles.listRowUnderDropdown,
            ]}
          >
            <ThemedText style={[styles.sectionTitle, { color: textColor }]}>{section.title}</ThemedText>
            <View style={[styles.sectionCountPill, { backgroundColor: surfaceAlt }]}>
              <ThemedText style={[styles.sectionCountText, { color: mutedTextColor }]}>{section.data.length}</ThemedText>
            </View>
          </View>
        )}
        renderItem={({ item }) => {
          const c = chipColor(item.severidad, isDark);
          return (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: cardBackground,
                  borderColor: borderMuted,
                  borderLeftColor: c.bar,
                },
                !headerRaised && cardShadow,
              ]}
            >
              <View style={styles.cardTopRow}>
                <View style={[styles.sevPill, { backgroundColor: c.bg }]}>
                  <ThemedText style={[styles.sevPillText, { color: c.fg }]}>
                    {item.severidad === 'advertencia' ? 'AVISO' : item.severidad.toUpperCase()}
                  </ThemedText>
                </View>
                <View style={[styles.categoriaPill, { backgroundColor: surfaceAlt, borderColor: borderMuted }]}>
                  <ThemedText style={[styles.categoriaPillText, { color: mutedTextColor }]} numberOfLines={1}>
                    {etiquetaCategoriaDiagnostico(item.categoria)}
                  </ThemedText>
                </View>
              </View>
              <ThemedText style={[styles.cardTitle, { color: textColor }]}>{item.titulo}</ThemedText>
              {item.afectados && item.afectados.length > 1 ? (
                <View style={styles.cardMetaRow}>
                  <Ionicons name="people-outline" size={14} color={mutedTextColor} />
                  <ThemedText style={[styles.cardMeta, { color: mutedTextColor }]}>
                    {item.afectados.length} trabajadores
                  </ThemedText>
                </View>
              ) : item.nombrePaciente || item.dni ? (
                <View style={styles.cardMetaRow}>
                  <Ionicons name="person-outline" size={14} color={mutedTextColor} />
                  <ThemedText style={[styles.cardMeta, { color: mutedTextColor }]}>
                    {[item.nombrePaciente, item.dni].filter(Boolean).join(' · ')}
                  </ThemedText>
                </View>
              ) : null}
              <ThemedText style={[styles.cardBody, { color: textColor }]}>{item.detalle}</ThemedText>
            </View>
          );
        }}
      />
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  headerSub: { fontSize: 13, lineHeight: 19, paddingHorizontal: 0 },
  list: { flex: 1, width: '100%' },
  listContent: { flexGrow: 1 },
  /** Por debajo del header del listado cuando el menú está abierto (web / orden de capas). */
  listRowUnderDropdown: {
    zIndex: 0,
    elevation: 0,
    position: 'relative' as const,
  },
  headerBlock: {
    width: '100%',
    alignSelf: 'stretch',
    position: 'relative',
    zIndex: 0,
  },
  headerBlockRaised: {
    zIndex: 999998,
    elevation: 58,
  },
  cardShell: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'visible',
    marginBottom: 12,
  },
  searchClip: {
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    overflow: 'hidden',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingLeft: 16,
    paddingRight: 12,
    minHeight: 48,
  },
  searchIcon: { marginRight: 10 },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 10,
    paddingHorizontal: 0,
    minHeight: 44,
  },
  searchClear: { padding: 4, marginLeft: 4 },
  dropdownBlock: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
    overflow: 'visible',
    zIndex: 1,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  fieldLabelSpaced: {
    marginTop: 16,
  },
  dropdownWrap: {
    width: '100%',
    position: 'relative',
    zIndex: 1,
  },
  dropdownWrapRaised: {
    zIndex: 50,
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  dropdownTriggerText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  dropdownMenuOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '100%',
    marginTop: 4,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 60,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    gap: 12,
  },
  dropdownItemWithBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148,163,184,0.25)',
  },
  dropdownItemDisabled: {
    opacity: 0.85,
  },
  dropdownItemText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  dropdownItemCount: {
    fontSize: 13,
    fontWeight: '700',
    minWidth: 28,
    textAlign: 'right',
  },
  emptyWrap: {
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 32,
  },
  emptyIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginBottom: 8 },
  emptyBody: { fontSize: 14, lineHeight: 21, textAlign: 'center', maxWidth: 300 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 10,
    marginTop: 0,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  sectionCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    minWidth: 30,
    alignItems: 'center',
  },
  sectionCountText: { fontSize: 12, fontWeight: '700' },
  card: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 3,
    marginBottom: 12,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  sevPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sevPillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  categoriaPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    maxWidth: '100%',
    flexShrink: 1,
  },
  categoriaPillText: { fontSize: 11, fontWeight: '600' },
  cardTitle: { fontSize: 15, fontWeight: '700', lineHeight: 21, marginBottom: 6 },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  cardMeta: { fontSize: 13, fontWeight: '600', flex: 1 },
  cardBody: { fontSize: 14, lineHeight: 21, opacity: 0.92 },
});
