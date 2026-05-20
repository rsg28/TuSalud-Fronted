/**
 * PerfilExamenPicker
 * ------------------
 * Modal compartido para agregar items al modelo HÍBRIDO
 * (cotizaciones / pedidos / facturas).
 *
 * Permite seleccionar:
 *   - PERFIL EMO completo (con tipo_emo: PREOC | ANUAL | RETIRO | VISITA)
 *   - EXAMEN suelto (catálogo de exámenes con precios resueltos por sede)
 *
 * El componente resuelve precio del perfil contra
 *   GET /api/emo-perfiles/:id/precio?tipo_emo=...&empresa_id=...&sede_id=...
 *
 * Si no hay precio configurado, se usa `precio_sugerido` (suma de exámenes).
 *
 * Optimizaciones para que el buscador "vaya rápido":
 *   - debounce de 200ms para perfiles (server) y filtrado local instantáneo
 *     para exámenes ya cargados.
 *   - prefetch al abrir.
 *   - render virtual con FlatList.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import type { EmoTipo, EmoPerfilConExamenes, EmoPerfilVisible } from '@/hooks/useEmoPerfiles';
import { usePrecios } from '@/hooks/usePrecios';
import type { ExamenBusqueda } from '@/hooks/usePrecios';
import { labelTipoEmo } from '@/lib/items';
import type { TipoEmo } from '@/lib/items';

type Tab = 'PERFIL' | 'EXAMEN';

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

export type PickerSelection =
  | {
      tipo_item: 'PERFIL';
      perfil_id: number;
      tipo_emo: TipoEmo;
      nombre: string;
      precio_base: number;
      cantidad: number;
    }
  | {
      tipo_item: 'EXAMEN';
      examen_id: number;
      nombre: string;
      precio_base: number;
      cantidad: number;
    };

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Sede aplicable para resolver precios. */
  sedeId: number | null | undefined;
  /** Empresa para precios específicos por convenio. También limita el catálogo de perfiles visibles. */
  empresaId?: number | null;
  /** Callback con el item seleccionado (cantidad por defecto = 1). */
  onSelect: (item: PickerSelection) => void;
  /** Si solo debe mostrarse PERFIL o EXAMEN. */
  soloTab?: Tab;
  /** Texto del título. */
  titulo?: string;
  /**
   * Si se proporciona, el selector de tipo EMO queda fijo en este valor (no se puede cambiar)
   * y solo se buscan perfiles compatibles con él. Útil cuando el picker se abre desde un paciente
   * cuyo tipo EMO ya está asignado: no tiene sentido permitir elegir un perfil de otro tipo.
   */
  tipoEmoFijo?: EmoTipo;
}

export default function PerfilExamenPicker({
  visible,
  onClose,
  sedeId,
  empresaId,
  onSelect,
  soloTab,
  titulo = 'Agregar al item',
  tipoEmoFijo,
}: Props) {
  const colorScheme = useColorScheme() ?? 'light';
  const isDesktop = useIsDesktop();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBg = useThemeColor({}, 'cardBackground');
  const inputBg = useThemeColor({ light: '#f8fafc' }, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderColor = colorScheme === 'dark' ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.35)';
  const sheetBorder = colorScheme === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.4)';
  const rowBorder = colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0';
  const maxSheetH = Math.min(640, Dimensions.get('window').height * 0.88);

  const { listarPerfilesFiltrados, listarVisiblesParaEmpresa, obtenerPrecioPerfil } = useEmoPerfiles();
  const { buscarExamenes } = usePrecios();

  const [tab, setTab] = useState<Tab>(soloTab ?? 'PERFIL');
  const [tipoEmo, setTipoEmo] = useState<EmoTipo>(tipoEmoFijo ?? 'PREOC');

  // Si `tipoEmoFijo` cambia (al reabrir desde otro paciente), sincronizar el estado interno.
  useEffect(() => {
    if (tipoEmoFijo) setTipoEmo(tipoEmoFijo);
  }, [tipoEmoFijo]);
  const [query, setQuery] = useState('');
  /**
   * Estado tipado como intersección permisiva: el backend devuelve `EmoPerfilConExamenes`
   * (catálogo global) o `EmoPerfilVisible` (visible para empresa, con `origenes`); ambos comparten
   * `examenes_por_tipo` cuando se pide `include_examenes=1`.
   */
  type PerfilItem = EmoPerfilConExamenes & Partial<EmoPerfilVisible>;
  const [perfiles, setPerfiles] = useState<PerfilItem[]>([]);
  const [examenes, setExamenes] = useState<ExamenBusqueda[]>([]);
  const [loadingPerfiles, setLoadingPerfiles] = useState(false);
  const [loadingExamenes, setLoadingExamenes] = useState(false);
  const [resolviendoPerfilId, setResolviendoPerfilId] = useState<number | null>(null);
  /** Perfil con la lista de exámenes desplegada (solo uno a la vez). */
  const [perfilExpandedId, setPerfilExpandedId] = useState<number | null>(null);

  // Debounce para no saturar el backend al teclear.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mantenemos una "versión" para descartar respuestas obsoletas.
  const queryVersionRef = useRef(0);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setResolviendoPerfilId(null);
      setPerfilExpandedId(null);
    }
  }, [visible]);

  // Cerrar la expansión al cambiar de búsqueda/tipo/pestaña.
  useEffect(() => {
    setPerfilExpandedId(null);
  }, [query, tipoEmo, tab]);

  /**
   * Cargar perfiles (se filtran por server-side `q` + `tipo_emo`).
   *
   * Estrategia de filtrado:
   *   - Sin búsqueda → enviamos `tipo` para reducir el catálogo al subset relevante.
   *   - Con búsqueda → omitimos `tipo` deliberadamente para que «administrativo» o
   *     fragmentos parciales muestren cualquier coincidencia por nombre, aunque el
   *     perfil no tenga aún exámenes definidos para el tipo EMO actual. La
   *     compatibilidad se evalúa luego en la UI (chip verde/ámbar) y los
   *     incompatibles se relegan al final, sin ocultarse.
   *
   * Si hay `empresaId`, restringimos al catálogo visible para esa empresa
   * (globales + privados asignados directa o vía grupos).
   */
  const cargarPerfiles = useCallback(
    async (q: string, tipo: EmoTipo) => {
      const version = ++queryVersionRef.current;
      setLoadingPerfiles(true);
      try {
        const tipoBusqueda = q ? undefined : tipo;
        const res = empresaId
          ? await listarVisiblesParaEmpresa(empresaId, {
              q,
              tipo: tipoBusqueda,
              silent: true,
              includeExamenes: true,
            })
          : await listarPerfilesFiltrados({ q, tipo: tipoBusqueda, silent: true });
        if (version !== queryVersionRef.current) return;
        setPerfiles(res as PerfilItem[]);
      } finally {
        if (version === queryVersionRef.current) setLoadingPerfiles(false);
      }
    },
    [empresaId, listarPerfilesFiltrados, listarVisiblesParaEmpresa]
  );

  // Cargar exámenes por nombre, server-side.
  const cargarExamenes = useCallback(
    async (q: string) => {
      if (!sedeId) {
        setExamenes([]);
        return;
      }
      const version = ++queryVersionRef.current;
      setLoadingExamenes(true);
      try {
        const res = await buscarExamenes(sedeId, q);
        if (version !== queryVersionRef.current) return;
        setExamenes(res);
      } finally {
        if (version === queryVersionRef.current) setLoadingExamenes(false);
      }
    },
    [buscarExamenes, sedeId]
  );

  // Effect para refrescar al abrir / cambiar pestaña / tipo / query.
  useEffect(() => {
    if (!visible) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      if (tab === 'PERFIL') {
        cargarPerfiles(query.trim(), tipoEmo);
      } else if (query.trim().length >= 2) {
        cargarExamenes(query.trim());
      } else {
        setExamenes([]);
      }
    }, 200);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [visible, tab, tipoEmo, query, cargarPerfiles, cargarExamenes]);

  const handlePickPerfil = useCallback(
    async (p: EmoPerfilConExamenes) => {
      try {
        setResolviendoPerfilId(p.id);
        const precio = await obtenerPrecioPerfil({
          perfil_id: p.id,
          tipo_emo: tipoEmo,
          empresa_id: empresaId ?? null,
          sede_id: sedeId ?? null,
        });
        const valor = precio.precio ?? precio.precio_sugerido ?? 0;
        onSelect({
          tipo_item: 'PERFIL',
          perfil_id: p.id,
          tipo_emo: tipoEmo as TipoEmo,
          nombre: p.nombre,
          precio_base: Number(valor) || 0,
          cantidad: 1,
        });
        onClose();
      } finally {
        setResolviendoPerfilId(null);
      }
    },
    [empresaId, obtenerPrecioPerfil, onClose, onSelect, sedeId, tipoEmo]
  );

  const handlePickExamen = useCallback(
    (e: ExamenBusqueda) => {
      onSelect({
        tipo_item: 'EXAMEN',
        examen_id: e.examen_id,
        nombre: e.nombre_examen,
        precio_base: Number(e.precio) || 0,
        cantidad: 1,
      });
      onClose();
    },
    [onClose, onSelect]
  );

  const tabsVisibles = soloTab ? [soloTab] : (['PERFIL', 'EXAMEN'] as Tab[]);

  const conteoPerfilExamenes = useCallback(
    (p: EmoPerfilConExamenes) => p.examenes_por_tipo?.[tipoEmo]?.length ?? 0,
    [tipoEmo]
  );

  const subtituloPicker =
    tab === 'PERFIL'
      ? 'Elija el tipo de evaluación y busque por nombre. Toque un perfil para confirmarlo.'
      : 'Busque por nombre (mínimo 2 caracteres). Mostramos los 5 más parecidos.';

  /**
   * Descompone `origenes` en chips legibles para mostrar bajo el nombre del perfil.
   * - 'GLOBAL'          → chip neutro «Catálogo general»
   * - 'EMPRESA'         → chip primario «Asignado a esta empresa»
   * - 'GRUPO:<nombre>'  → chip primario «Grupo: <nombre>»
   * Si no hay `origenes` (vino de listarPerfilesFiltrados sin empresa), recurrimos a la
   * info de `empresas` / `grupos` del propio perfil o a `visibilidad`.
   */
  /**
   * Tipo discriminado para alimentar la FlatList con un encabezado de sección que separa
   * perfiles compatibles (con exámenes para el tipo EMO actual) de los incompatibles.
   * Mantenemos la lista plana para reaprovechar la `keyExtractor` y el render virtualizado.
   */
  type PerfilFila =
    | { kind: 'PERFIL'; perfil: PerfilItem; compatible: boolean }
    | { kind: 'DIVIDER'; key: string; label: string };

  /**
   * Ordena perfiles: compatibles primero, incompatibles luego, con un divisor visible
   * entre ambos grupos cuando coexisten resultados de ambos tipos. Si todos son
   * compatibles o todos incompatibles, no se inserta divisor.
   */
  const perfilesProcesados = useMemo<PerfilFila[]>(() => {
    const compat: PerfilItem[] = [];
    const incompat: PerfilItem[] = [];
    perfiles.forEach((p) => {
      const cnt = p.examenes_por_tipo?.[tipoEmo]?.length ?? 0;
      if (cnt > 0) compat.push(p);
      else incompat.push(p);
    });
    const rows: PerfilFila[] = [];
    compat.forEach((p) => rows.push({ kind: 'PERFIL', perfil: p, compatible: true }));
    if (compat.length > 0 && incompat.length > 0) {
      rows.push({
        kind: 'DIVIDER',
        key: 'divider-incompat',
        label: `Otros perfiles sin exámenes para ${labelTipoEmo(tipoEmo)}`,
      });
    } else if (compat.length === 0 && incompat.length > 0) {
      rows.push({
        kind: 'DIVIDER',
        key: 'divider-only-incompat',
        label: `Sin perfiles compatibles con ${labelTipoEmo(tipoEmo)} · se muestran otros perfiles disponibles`,
      });
    }
    incompat.forEach((p) => rows.push({ kind: 'PERFIL', perfil: p, compatible: false }));
    return rows;
  }, [perfiles, tipoEmo]);

  const chipsOrigenDelPerfil = useCallback(
    (perfil: PerfilItem): Array<{ key: string; label: string; tone: 'global' | 'empresa' | 'grupo' }> => {
      const chips: Array<{ key: string; label: string; tone: 'global' | 'empresa' | 'grupo' }> = [];
      if (perfil.origenes && perfil.origenes.length > 0) {
        perfil.origenes.forEach((o) => {
          if (o === 'GLOBAL') {
            chips.push({ key: 'global', label: 'Catálogo general', tone: 'global' });
          } else if (o === 'EMPRESA') {
            chips.push({ key: 'empresa', label: 'Asignado a esta empresa', tone: 'empresa' });
          } else if (o.startsWith('GRUPO:')) {
            const nombre = o.slice('GRUPO:'.length).trim();
            chips.push({ key: `grupo-${nombre}`, label: `Grupo: ${nombre || 'sin nombre'}`, tone: 'grupo' });
          }
        });
      } else if (perfil.visibilidad === 'GLOBAL') {
        chips.push({ key: 'global', label: 'Catálogo general', tone: 'global' });
      } else {
        (perfil.empresas ?? []).slice(0, 2).forEach((e) => {
          chips.push({ key: `emp-${e.empresa_id}`, label: e.nombre || 'Empresa', tone: 'empresa' });
        });
        (perfil.grupos ?? []).slice(0, 2).forEach((g) => {
          chips.push({ key: `gr-${g.grupo_id}`, label: `Grupo: ${g.nombre}`, tone: 'grupo' });
        });
        const restantes =
          Math.max(0, (perfil.empresas?.length ?? 0) - 2) +
          Math.max(0, (perfil.grupos?.length ?? 0) - 2);
        if (restantes > 0) {
          chips.push({ key: 'mas', label: `+${restantes} más`, tone: 'grupo' });
        }
      }
      return chips;
    },
    []
  );

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Cerrar"
          accessibilityRole="button"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: cardBg,
              borderColor: sheetBorder,
              maxWidth: isDesktop ? 640 : 440,
              height: maxSheetH,
              maxHeight: maxSheetH,
              ...(Platform.OS === 'ios'
                ? {
                    shadowColor: '#0f172a',
                    shadowOffset: { width: 0, height: 14 },
                    shadowOpacity: 0.22,
                    shadowRadius: 28,
                  }
                : {}),
              ...(Platform.OS === 'android' ? { elevation: 16 } : {}),
            },
          ]}
          pointerEvents="box-none"
        >
          <View style={[styles.accentBar, { backgroundColor: primaryColor }]} />
          <TouchableOpacity
            style={styles.closeFab}
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityLabel="Cerrar"
          >
            <Ionicons name="close" size={22} color={mutedText} />
          </TouchableOpacity>

          <View style={styles.sheetBody}>
            <View style={styles.sheetHeaderBlock}>
              <ThemedText
                style={[styles.sheetEyebrow, { color: primaryColor }]}
                numberOfLines={1}
              >
                {tab === 'PERFIL' ? 'CATÁLOGO · PERFILES EMO' : 'CATÁLOGO · EXÁMENES SUELTOS'}
              </ThemedText>
              <ThemedText
                style={[styles.sheetTitle, { color: textColor }]}
                numberOfLines={2}
              >
                {titulo}
              </ThemedText>
              <ThemedText style={[styles.sheetSubtitle, { color: mutedText }]}>
                {subtituloPicker}
              </ThemedText>
            </View>

            {tabsVisibles.length > 1 && (
              <View
                style={[
                  styles.tabsSegmented,
                  { backgroundColor: inputBg, borderColor },
                ]}
              >
                {tabsVisibles.map((t) => {
                  const active = tab === t;
                  return (
                    <Pressable
                      key={t}
                      onPress={() => setTab(t)}
                      style={[
                        styles.tabSegmentedBtn,
                        active && { backgroundColor: primaryColor },
                      ]}
                    >
                      <Ionicons
                        name={t === 'PERFIL' ? 'layers-outline' : 'medkit-outline'}
                        size={14}
                        color={active ? '#fff' : mutedText}
                        style={{ marginRight: 6 }}
                      />
                      <ThemedText
                        style={[
                          styles.tabSegmentedText,
                          { color: active ? '#fff' : mutedText },
                          active && { fontWeight: '800' },
                        ]}
                      >
                        {t === 'PERFIL' ? 'Perfil EMO' : 'Examen suelto'}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {tab === 'PERFIL' && (
              <View style={styles.tipoEmoRow}>
                <View style={styles.tipoEmoLabelRow}>
                  <ThemedText style={[styles.tipoEmoLabel, { color: mutedText }]}>
                    Tipo EMO
                  </ThemedText>
                  {tipoEmoFijo ? (
                    <View style={[styles.lockTag, { backgroundColor: primaryColor + '14' }]}>
                      <Ionicons name="lock-closed" size={10} color={primaryColor} />
                      <ThemedText style={[styles.lockTagText, { color: primaryColor }]}>
                        Fijo del paciente
                      </ThemedText>
                    </View>
                  ) : null}
                </View>
                <View style={styles.tipoEmoChips}>
                  {TIPOS_EMO.map((t) => {
                    const active = tipoEmo === t;
                    const locked = Boolean(tipoEmoFijo) && t !== tipoEmoFijo;
                    return (
                      <Pressable
                        key={t}
                        onPress={() => {
                          if (tipoEmoFijo) return;
                          setTipoEmo(t);
                        }}
                        disabled={locked}
                        style={[
                          styles.tipoChip,
                          { borderColor: active ? primaryColor : borderColor },
                          active && { backgroundColor: primaryColor, borderColor: primaryColor },
                          locked && { opacity: 0.3 },
                        ]}
                      >
                        <ThemedText
                          style={[
                            styles.tipoChipText,
                            { color: active ? '#fff' : textColor },
                            active && { fontWeight: '800' },
                          ]}
                        >
                          {labelTipoEmo(t)}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            <View
              style={[
                styles.searchRow,
                {
                  backgroundColor: inputBg,
                  borderColor: query ? primaryColor + '88' : borderColor,
                },
              ]}
            >
              <Ionicons name="search-outline" size={20} color={query ? primaryColor : mutedText} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={
                  tab === 'PERFIL' ? 'Buscar perfil por nombre…' : 'Buscar examen (mín. 2 letras)…'
                }
                placeholderTextColor={mutedText}
                style={[styles.searchInput, { color: textColor }]}
                autoCorrect={false}
                autoFocus={Platform.OS !== 'web'}
              />
              {query ? (
                <TouchableOpacity
                  onPress={() => setQuery('')}
                  accessibilityLabel="Limpiar búsqueda"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close-circle" size={22} color={mutedText} />
                </TouchableOpacity>
              ) : null}
            </View>

            {tab === 'PERFIL' ? (
              <FlatList
                data={perfilesProcesados}
                keyExtractor={(row) =>
                  row.kind === 'PERFIL' ? `perfil-${row.perfil.id}` : `div-${row.key}`
                }
                contentContainerStyle={styles.listContent}
                ListHeaderComponent={
                  !loadingPerfiles && perfilesProcesados.length > 0 ? (
                    <ThemedText style={[styles.listHeaderHint, { color: mutedText }]}>
                      {perfiles.length} resultado{perfiles.length === 1 ? '' : 's'} · toque un perfil para añadirlo
                    </ThemedText>
                  ) : null
                }
                ListEmptyComponent={
                  loadingPerfiles ? (
                    <ListSpinner />
                  ) : (
                    <ListEmpty
                      icon="folder-open-outline"
                      text={
                        query.trim()
                          ? `No hay perfiles que coincidan con "${query.trim()}".`
                          : 'Escriba para buscar o espere la carga del catálogo.'
                      }
                    />
                  )
                }
                renderItem={({ item: row }) => {
                  if (row.kind === 'DIVIDER') {
                    return (
                      <View style={styles.divider}>
                        <View style={[styles.dividerLine, { backgroundColor: rowBorder }]} />
                        <ThemedText style={[styles.dividerText, { color: mutedText }]} numberOfLines={2}>
                          {row.label}
                        </ThemedText>
                        <View style={[styles.dividerLine, { backgroundColor: rowBorder }]} />
                      </View>
                    );
                  }
                  const item = row.perfil;
                  const compatible = row.compatible;
                  const cnt = conteoPerfilExamenes(item);
                  const isResolving = resolviendoPerfilId === item.id;
                  const expanded = perfilExpandedId === item.id;
                  const examenesDelPerfil = item.examenes_por_tipo?.[tipoEmo] ?? [];
                  const origenChips = chipsOrigenDelPerfil(item);
                  return (
                    <View
                      style={[
                        styles.perfilCard,
                        {
                          borderColor: compatible ? rowBorder : rowBorder,
                          backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                        },
                        !compatible && { opacity: 0.78 },
                      ]}
                    >
                      <TouchableOpacity
                        style={styles.perfilCardHeader}
                        onPress={() => handlePickPerfil(item)}
                        disabled={isResolving}
                        activeOpacity={0.72}
                      >
                        <View
                          style={[
                            styles.rowIconWrap,
                            {
                              backgroundColor: compatible
                                ? primaryColor + '14'
                                : colorScheme === 'dark'
                                  ? '#1e293b'
                                  : '#f1f5f9',
                            },
                          ]}
                        >
                          <Ionicons
                            name="layers-outline"
                            size={22}
                            color={compatible ? primaryColor : mutedText}
                          />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <ThemedText style={styles.rowTitle} numberOfLines={2}>
                            {item.nombre}
                          </ThemedText>
                          <View style={styles.rowMetaWrap}>
                            {compatible ? (
                              <View
                                style={[styles.compatBadge, { backgroundColor: '#10b98118' }]}
                              >
                                <Ionicons name="checkmark-circle" size={11} color="#059669" />
                                <ThemedText style={[styles.compatBadgeText, { color: '#059669' }]}>
                                  {cnt} examen{cnt === 1 ? '' : 'es'} · {labelTipoEmo(tipoEmo)}
                                </ThemedText>
                              </View>
                            ) : (
                              <View style={[styles.compatBadge, { backgroundColor: '#f59e0b18' }]}>
                                <Ionicons name="alert-circle" size={11} color="#d97706" />
                                <ThemedText style={[styles.compatBadgeText, { color: '#d97706' }]}>
                                  Sin exámenes para {labelTipoEmo(tipoEmo)}
                                </ThemedText>
                              </View>
                            )}
                          </View>
                          {origenChips.length > 0 ? (
                            <View style={styles.origenChipsWrap}>
                              {origenChips.map((c) => {
                                const isGlobal = c.tone === 'global';
                                const isEmpresa = c.tone === 'empresa';
                                const bg = isGlobal
                                  ? colorScheme === 'dark'
                                    ? '#1e293b'
                                    : '#e2e8f0'
                                  : isEmpresa
                                    ? '#10b98118'
                                    : primaryColor + '12';
                                const fg = isGlobal ? mutedText : isEmpresa ? '#059669' : primaryColor;
                                const icon: ComponentProps<typeof Ionicons>['name'] = isGlobal
                                  ? 'earth-outline'
                                  : isEmpresa
                                    ? 'business-outline'
                                    : 'people-outline';
                                return (
                                  <View
                                    key={c.key}
                                    style={[styles.origenChip, { backgroundColor: bg }]}
                                  >
                                    <Ionicons name={icon} size={11} color={fg} />
                                    <ThemedText
                                      style={[styles.origenChipText, { color: fg }]}
                                      numberOfLines={1}
                                    >
                                      {c.label}
                                    </ThemedText>
                                  </View>
                                );
                              })}
                            </View>
                          ) : null}
                        </View>
                        {isResolving ? (
                          <ActivityIndicator size="small" color={primaryColor} />
                        ) : (
                          <Ionicons
                            name="add-circle"
                            size={28}
                            color={compatible ? primaryColor : mutedText}
                          />
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.expandBtn, { borderTopColor: rowBorder }]}
                        onPress={() => setPerfilExpandedId(expanded ? null : item.id)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={expanded ? 'Ocultar exámenes' : 'Ver exámenes del perfil'}
                      >
                        <Ionicons
                          name={expanded ? 'chevron-up-outline' : 'chevron-down-outline'}
                          size={14}
                          color={compatible ? primaryColor : mutedText}
                        />
                        <ThemedText
                          style={[
                            styles.expandBtnText,
                            { color: compatible ? primaryColor : mutedText },
                          ]}
                        >
                          {expanded ? 'Ocultar exámenes' : `Ver exámenes (${cnt})`}
                        </ThemedText>
                      </TouchableOpacity>
                      {expanded ? (
                        <View
                          style={[
                            styles.expandedBox,
                            {
                              borderTopColor: rowBorder,
                              backgroundColor: colorScheme === 'dark' ? '#0b1220' : '#f8fafc',
                            },
                          ]}
                        >
                          {examenesDelPerfil.length === 0 ? (
                            <View style={styles.expandedEmptyRow}>
                              <Ionicons name="alert-circle-outline" size={14} color={mutedText} />
                              <ThemedText style={[styles.expandedEmptyText, { color: mutedText }]}>
                                Sin exámenes asociados para {labelTipoEmo(tipoEmo)}.
                              </ThemedText>
                            </View>
                          ) : (
                            examenesDelPerfil.map((ex) => (
                              <View
                                key={`pex-${item.id}-${ex.examen_id}`}
                                style={styles.expandedItem}
                              >
                                <Ionicons name="ellipse" size={6} color={primaryColor} />
                                <ThemedText
                                  style={[styles.expandedItemText, { color: textColor }]}
                                  numberOfLines={2}
                                >
                                  {ex.nombre_examen}
                                </ThemedText>
                              </View>
                            ))
                          )}
                        </View>
                      ) : null}
                    </View>
                  );
                }}
                keyboardShouldPersistTaps="handled"
                style={styles.listFlex}
              />
            ) : (
              <FlatList
                data={examenes.slice(0, 5)}
                keyExtractor={(e) => `examen-${e.examen_id}`}
                contentContainerStyle={styles.listContent}
                ListEmptyComponent={
                  loadingExamenes ? (
                    <ListSpinner />
                  ) : query.trim().length < 2 ? (
                    <ListEmpty icon="search-outline" text="Escriba al menos 2 letras para buscar en el catálogo." />
                  ) : (
                    <ListEmpty icon="flask-outline" text="No hay exámenes que coincidan con la búsqueda." />
                  )
                }
                ListHeaderComponent={
                  examenes.length > 0 ? (
                    <ThemedText style={[styles.listHeaderHint, { color: mutedText }]}>
                      Mostrando {Math.min(5, examenes.length)} de {examenes.length} resultado
                      {examenes.length === 1 ? '' : 's'} más parecidos.
                    </ThemedText>
                  ) : null
                }
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={[
                      styles.row,
                      {
                        borderColor: rowBorder,
                        backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                      },
                    ]}
                    onPress={() => handlePickExamen(item)}
                    activeOpacity={0.72}
                  >
                    <View style={[styles.rowIconWrap, { backgroundColor: primaryColor + '14' }]}>
                      <Ionicons name="medkit-outline" size={22} color={primaryColor} />
                    </View>
                    <View style={{ flex: 1, paddingRight: 8, minWidth: 0 }}>
                      <ThemedText style={styles.rowTitle} numberOfLines={2}>
                        {item.nombre_examen}
                      </ThemedText>
                      {item.examen_principal ? (
                        <ThemedText style={[styles.rowMeta, { color: mutedText }]} numberOfLines={1}>
                          {item.examen_principal}
                        </ThemedText>
                      ) : null}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <ThemedText style={[styles.precioText, { color: primaryColor }]}>
                        S/ {Number(item.precio || 0).toFixed(2)}
                      </ThemedText>
                      <Ionicons name="add-circle" size={26} color={primaryColor} />
                    </View>
                  </TouchableOpacity>
                )}
                keyboardShouldPersistTaps="handled"
                style={styles.listFlex}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ListSpinner() {
  const primaryColor = useThemeColor({}, 'primary');
  return (
    <View style={{ paddingVertical: 24, alignItems: 'center' }}>
      <ActivityIndicator size="small" color={primaryColor} />
    </View>
  );
}

function ListEmpty({ text, icon }: { text: string; icon?: ComponentProps<typeof Ionicons>['name'] }) {
  const muted = useThemeColor({ light: '#94a3b8', dark: '#64748b' }, 'text');
  return (
    <View style={styles.listEmptyWrap}>
      <Ionicons name={icon ?? 'document-text-outline'} size={40} color={muted} style={{ marginBottom: 12 }} />
      <ThemedText style={[styles.listEmptyText, { color: muted }]}>{text}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 22,
  },
  sheet: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
  },
  accentBar: {
    height: 4,
    width: '100%',
  },
  closeFab: {
    position: 'absolute',
    right: 8,
    top: 10,
    zIndex: 4,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    flex: 1,
    minHeight: 0,
  },
  sheetHeaderBlock: {
    marginBottom: 14,
    paddingRight: 32,
  },
  sheetEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  sheetTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  sheetSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    opacity: 0.95,
  },
  tabsSegmented: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
    marginBottom: 14,
  },
  tabSegmentedBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  tabSegmentedText: { fontSize: 13, fontWeight: '700', letterSpacing: 0.2 },
  tipoEmoRow: {
    marginBottom: 14,
  },
  tipoEmoLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  tipoEmoLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  lockTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  lockTagText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  tipoEmoChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tipoChip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  tipoChipText: { fontSize: 12, fontWeight: '700' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    gap: 10,
    marginBottom: 14,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 2 },
  listFlex: { flex: 1, minHeight: 120 },
  listContent: { paddingBottom: 8, flexGrow: 1 },
  listEmptyWrap: {
    paddingVertical: 36,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listEmptyText: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 280,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
    gap: 12,
  },
  rowIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  rowMetaWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  rowMeta: { fontSize: 12, fontWeight: '500' },
  badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  /** Chip que muestra la compatibilidad del perfil con el tipo EMO seleccionado. */
  compatBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  compatBadgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.1 },
  precioText: { fontSize: 15, fontWeight: '800', marginBottom: 4 },
  /** Divisor visual entre perfiles compatibles e incompatibles dentro de la lista. */
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 10,
    paddingHorizontal: 4,
  },
  dividerLine: { flex: 1, height: 1 },
  dividerText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    flexShrink: 1,
    textAlign: 'center',
  },
  /** Card de perfil: cabecera tappable + botón «Ver exámenes» + bloque expandible. */
  perfilCard: {
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    overflow: 'hidden',
  },
  perfilCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    gap: 12,
  },
  origenChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  origenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 999,
    maxWidth: '100%',
  },
  origenChipText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.1,
    flexShrink: 1,
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  expandBtnText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.15 },
  expandedBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  expandedItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  expandedItemText: { fontSize: 13, lineHeight: 18, fontWeight: '500', flex: 1 },
  expandedEmptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  expandedEmptyText: { fontSize: 12, fontStyle: 'italic' },
  listHeaderHint: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
});
