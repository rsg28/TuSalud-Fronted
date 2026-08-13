import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  TextInput,
  Animated,
  ActivityIndicator,
  Alert,
  Pressable,
  Modal,
  ScrollView,
  Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import Swipeable from 'react-native-gesture-handler/Swipeable';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import type { PedidoDetail } from '@/hooks/usePedidos';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import { useProtocoloImporter } from '@/hooks/useProtocoloImporter';
import ItemNombre from '@/components/items/ItemNombre';
import { itemKey, getTipoItem, labelTipoEmo, nombreMostrar, type ItemBase } from '@/lib/items';

import type { TipoItem, TipoEmo } from '@/lib/items';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import {
  agregarItemsListaPorExamenId,
  agruparPreviewCotizacionItems,
  resumenPerfilesOrigenParaExamen,
  textoResumenListaOrigen,
  type ResumenPerfilOrigenLista,
  buildPacientesVistaDesdeSolicitud,
  complementarPacientesVistaConItemsCotizacion,
  buildPreviewItemsFromEmpleados,
  alinearPacientesConItemsCotizacion,
  enriquecerPacientesConExamenesAdicionales,
  filtrarIndicesExtrasDesdePreviewPedido,
  mergeItemsCotizacionConPreviewPedido,
  type GrupoPerfilCotizacion,
  type ModoVistaCotizacion,
} from '@/lib/cotizacionPreview';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { CotizacionVistaModoChips } from '@/components/cotizaciones/CotizacionVistaModoChips';
import {
  CotizacionVistaItemsPanel,
  type CotizacionListaRow,
} from '@/components/cotizaciones/CotizacionVistaItemsPanel';
import {
  CeldaPrecioBase,
  estadoIconoPrecioBd,
  IconoVariacionPrecio,
} from '@/components/cotizaciones/PrecioBaseColumn';
import { CotizacionComplementariaBanner } from '@/components/cotizaciones/CotizacionComplementariaBanner';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import { extraerPreciosDesdeArchivo, type PrecioImportado } from '@/lib/extraerPreciosDesdeArchivo';
import {
  coincidenNombreExamenImport,
  scoreCoincidenciaExamenImport,
} from '@/utils/parseEmpleadosFile';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { WhatsappEstadoCard } from '@/components/whatsapp/WhatsappEstadoCard';
import { debeMostrarWhatsappEnRevisionVendedor } from '@/lib/whatsappCotizacionVisibilidad';
import {
  AgregarItemCotizacionModal,
  pacienteTienePerfil,
  type AsignacionPacienteInfo,
  type PacientePickerItem,
} from '@/components/cotizaciones/AgregarItemCotizacionModal';
import type { CotizacionItem } from '@/hooks/useCotizaciones';
import { BYPASS_MANAGER_REVIEW } from '@/constants/featureFlags';
import { precioRequiereAprobacionManager } from '@/lib/cotizacionVariacionManager';
import { useSolicitudesAgregar } from '@/hooks/useSolicitudesAgregar';
import {
  aplicarPreciosCotizacionEnSnapshot,
  aplicarPreciosPorExamenIdEnSnapshot,
  buildCrearPedidoPayloadDesdeSnapshot,
  buildSnapshotDesdeSolicitudDetalle,
  buildSnapshotComplementariaNegativaDesdeItems,
  asignarPerfilEnSnapshot,
  reconstruirSnapshotDesdePacientesYItemsCotizacion,
  derivarCotizacionItemsDesdeSnapshot,
  derivarPacientesVistaDesdeSnapshot,
  derivarPreviewItemsDesdeSnapshot,
  alinearIdsPacientesVistaConPedido,
  parseSnapshotCotizacionWizard,
  preciosPorExamenIdDesdeCotizacionItems,
  reconstruirSnapshotDesdePedidoPacientes,
  listaPreciosSnapshotSoloNoCero,
  resumenEstructuraSnapshotParaDebug,
  type NuevoPedidoSnapshot,
  type SnapshotPaciente,
} from '@/lib/nuevoPedidoSnapshot';
import { sumarTotalCotizacionItems } from '@/lib/cotizacionTotal';

type ItemEdit = {
  key?: string;
  tipo_item: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
};

const COLOR_PERFIL = '#7c3aed';
const COLOR_EXTRAS = '#0ea5e9';

type ColorsLinea = { primary: string; text: string; border: string };
type ColorsGrupo = ColorsLinea & { mutedText: string; cardBg: string };

type RenderFilaArgs = {
  item: ItemEdit;
  originalIndex: number;
  readOnly: boolean;
  colors: ColorsLinea;
  handleActualizarItem: (index: number, field: 'cantidad' | 'precio_final', value: number) => void;
  handleQuitarItem: (index: number) => void;
  /** Vista apilada para móvil / ventana estrecha */
  compact?: boolean;
  /** Vista Lista: cantidad es suma de perfiles (no editable línea a línea). */
  cantidadSoloLectura?: boolean;
  /** Vista Lista: de qué perfiles EMO proviene la cantidad agregada. */
  listaOrigenResumen?: ResumenPerfilOrigenLista[];
  /** Vista Lista: no quitar una sola línea interna (evita inconsistencias). */
  sinQuitar?: boolean;
};

/** Fila editable individual (cantidad, precio y subtotal). Sin swipe-to-delete dentro de grupos. */
function FilaItem({
  item,
  originalIndex,
  readOnly,
  colors,
  handleActualizarItem,
  compact = false,
  cantidadSoloLectura = false,
  listaOrigenResumen,
}: Omit<RenderFilaArgs, 'handleQuitarItem'>) {
  const cant = Math.max(0, Number(item.cantidad) || 0);
  const subtotal = item.precio_final * cant;
  const mostrarSubtotal = cant > 1;
  const mostrarReferenciaBd = !readOnly;
  const { icono: iconoBd, colorIcono: colorIconoBd, sinBd, variacionMayor20, es20MasBarato } =
    estadoIconoPrecioBd(item.precio_final, item.precio_base, colors.primary);
  const esMuyCaro = item.precio_base > 0 && variacionMayor20;
  const esMuyBarato = es20MasBarato;

  if (compact) {
    return (
      <View style={[styles.tablaFilaCompact, { borderBottomColor: colors.border }]}>
        <ItemNombre item={item} numberOfLines={3} size="md" />
        {listaOrigenResumen && listaOrigenResumen.length > 0 ? (
          <ThemedText style={styles.listaOrigenMeta} numberOfLines={3}>
            {textoResumenListaOrigen(listaOrigenResumen)}
          </ThemedText>
        ) : null}
        <View style={styles.compactControlsRow}>
          <View style={styles.compactField}>
            <ThemedText style={styles.compactFieldLabel}>Cantidad</ThemedText>
            {readOnly || cantidadSoloLectura ? (
              <ThemedText style={[styles.cellText, { color: colors.text }]}>{item.cantidad}</ThemedText>
            ) : (
              <TextInput
                style={[styles.inputCant, styles.inputCantCompact, { borderColor: colors.primary + '35', color: colors.text }]}
                keyboardType="numeric"
                value={String(item.cantidad)}
                onChangeText={(t) => handleActualizarItem(originalIndex, 'cantidad', parseInt(t, 10) || 0)}
              />
            )}
          </View>
          {mostrarReferenciaBd ? (
            <View style={styles.compactField}>
              <ThemedText style={styles.compactFieldLabel}>P. base</ThemedText>
              <CeldaPrecioBase precioBase={item.precio_base} accent={colors.primary} compact />
            </View>
          ) : null}
          <View style={[styles.compactField, { flex: 1.4 }]}>
            <ThemedText style={styles.compactFieldLabel}>Precio</ThemedText>
            <View style={styles.compactPrecioRow}>
              {mostrarReferenciaBd && !sinBd ? (
                <IconoVariacionPrecio icono={iconoBd} colorIcono={colorIconoBd} size={15} />
              ) : null}
              <View style={{ flex: 1 }}>
                {readOnly ? (
                  <ThemedText style={[styles.cellText, styles.textRight, { color: colors.text }]}>
                    S/ {item.precio_final.toFixed(2)}
                  </ThemedText>
                ) : (
                  <TextInput
                    style={[
                      styles.inputPrecio,
                      styles.inputPrecioCompact,
                      { borderColor: colors.primary + '35', color: colors.text },
                      esMuyCaro && { borderColor: '#f59e0b' },
                      esMuyBarato && { borderColor: '#dc2626' },
                    ]}
                    keyboardType="numeric"
                    value={String(item.precio_final)}
                    onChangeText={(t) =>
                      handleActualizarItem(originalIndex, 'precio_final', parseFloat(t) || 0)
                    }
                  />
                )}
              </View>
            </View>
            {mostrarSubtotal ? (
              <ThemedText style={[styles.subtotalInline, { color: colors.primary, marginTop: 4 }]}>
                ×{cant} = S/ {subtotal.toFixed(2)}
              </ThemedText>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.tablaFila, { borderBottomColor: colors.border }]}>
      <View style={styles.colNombre}>
        <ItemNombre item={item} numberOfLines={2} size="md" />
        {listaOrigenResumen && listaOrigenResumen.length > 0 ? (
          <ThemedText style={styles.listaOrigenMeta} numberOfLines={2}>
            {textoResumenListaOrigen(listaOrigenResumen)}
          </ThemedText>
        ) : null}
      </View>
      <View style={styles.colCant}>
        {readOnly || cantidadSoloLectura ? (
          <ThemedText style={[styles.cellText, { color: colors.text }]}>{item.cantidad}</ThemedText>
        ) : (
          <TextInput
            style={[styles.inputCant, { borderColor: colors.primary + '35', color: colors.text }]}
            keyboardType="numeric"
            value={String(item.cantidad)}
            onChangeText={(t) => handleActualizarItem(originalIndex, 'cantidad', parseInt(t, 10) || 0)}
          />
        )}
      </View>
      {mostrarReferenciaBd ? (
        <CeldaPrecioBase precioBase={item.precio_base} accent={colors.primary} />
      ) : null}
      <View style={styles.colPrecioUnit}>
        <View style={styles.precioColInner}>
          {readOnly ? (
            <ThemedText style={[styles.cellText, styles.textRight, { color: colors.text }]}>
              S/ {item.precio_final.toFixed(2)}
            </ThemedText>
          ) : (
            <View style={styles.precioConIcono}>
              {!sinBd ? (
                <IconoVariacionPrecio icono={iconoBd} colorIcono={colorIconoBd} size={15} />
              ) : null}
              <TextInput
                style={[
                  styles.inputPrecio,
                  { borderColor: colors.primary + '35', color: colors.text },
                  esMuyCaro && { borderColor: '#f59e0b' },
                  esMuyBarato && { borderColor: '#dc2626' },
                ]}
                keyboardType="numeric"
                value={String(item.precio_final)}
                onChangeText={(t) =>
                  handleActualizarItem(originalIndex, 'precio_final', parseFloat(t) || 0)
                }
              />
            </View>
          )}
          {mostrarSubtotal ? (
            <ThemedText style={[styles.subtotalInline, { color: colors.primary }]}>
              ×{cant} = S/ {subtotal.toFixed(2)}
            </ThemedText>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** Fila para la vista plana (legacy): incluye swipe-to-delete. */
function renderFilaPlana(args: RenderFilaArgs) {
  const rowKey = `item-${args.originalIndex}`;
  const content = <FilaItem {...args} />;
  if (args.readOnly || args.sinQuitar) return <View key={rowKey}>{content}</View>;
  return (
    <Swipeable
      key={rowKey}
      renderRightActions={() => (
        <View style={styles.swipeDeleteArea}>
          <Ionicons name="trash" size={22} color="#fff" />
        </View>
      )}
      friction={1.5}
      rightThreshold={60}
      onSwipeableOpen={(direction) => direction === 'right' && args.handleQuitarItem(args.originalIndex)}
    >
      {content}
    </Swipeable>
  );
}

type RenderGrupoBase = {
  items: ItemEdit[];
  indicesVisibles: Set<number>;
  expandido: boolean;
  toggleGrupo: (key: string) => void;
  readOnly: boolean;
  colors: ColorsGrupo;
  handleActualizarItem: (index: number, field: 'cantidad' | 'precio_final', value: number) => void;
  handleQuitarItem: (index: number) => void;
  compact?: boolean;
  sinQuitar?: boolean;
  cantidadSoloLectura?: boolean;
};

function renderGrupoPerfil(args: RenderGrupoBase & { grupo: GrupoPerfilCotizacion }) {
  const { grupo, items, indicesVisibles, expandido, toggleGrupo, readOnly, colors } = args;
  const accent = COLOR_PERFIL;
  const todosIndices =
    grupo.indicesExamenes.length > 0 ? grupo.indicesExamenes : grupo.indices;
  const indicesEnGrupo = todosIndices.filter((i) => indicesVisibles.has(i));
  if (indicesEnGrupo.length === 0) return null;
  const sub = indicesEnGrupo.reduce((acc, idx) => {
    const it = items[idx];
    if (!it) return acc;
    return acc + (Number(it.precio_final) || 0) * Math.max(0, Number(it.cantidad) || 0);
  }, 0);
  const unidadesTotales = indicesEnGrupo.reduce(
    (acc, idx) => acc + Math.max(0, Number(items[idx]?.cantidad) || 0),
    0
  );
  const countLabel = `${indicesEnGrupo.length} examen${indicesEnGrupo.length === 1 ? '' : 'es'} · ${unidadesTotales} unidad${unidadesTotales === 1 ? '' : 'es'}`;

  return (
    <View
      key={grupo.key}
      style={[styles.grupoCard, { borderColor: accent + '35', backgroundColor: colors.cardBg, borderLeftColor: accent }]}
    >
      <Pressable
        onPress={() => toggleGrupo(grupo.key)}
        style={({ pressed }) => [styles.grupoHeader, pressed && { backgroundColor: accent + '08' }]}
      >
        <View style={[styles.grupoIcon, { backgroundColor: accent + '18' }]}>
          <Ionicons name="albums-outline" size={18} color={accent} />
        </View>
        <View style={styles.grupoHeaderText}>
          <ThemedText style={[styles.grupoNombre, { color: colors.text }]} numberOfLines={2}>
            {grupo.nombre}
          </ThemedText>
          <View style={styles.grupoMetaRow}>
            {grupo.tipoEmo ? (
              <View style={[styles.grupoChip, { borderColor: accent + '45', backgroundColor: accent + '12' }]}>
                <ThemedText style={[styles.grupoChipText, { color: accent }]}>
                  {labelTipoEmo(grupo.tipoEmo)}
                </ThemedText>
              </View>
            ) : null}
            <ThemedText style={[styles.grupoMeta, { color: colors.mutedText }]}>{countLabel}</ThemedText>
          </View>
        </View>
        <View style={styles.grupoSubtotalCol}>
          <ThemedText style={[styles.grupoSubtotal, { color: accent }]}>S/ {sub.toFixed(2)}</ThemedText>
        </View>
        <View style={[styles.grupoChevron, { backgroundColor: accent + '12' }]}>
          <Ionicons name={expandido ? 'chevron-up' : 'chevron-down'} size={18} color={accent} />
        </View>
      </Pressable>
      {expandido ? (
        <View style={styles.grupoBody}>
          {indicesEnGrupo.map((idx) =>
            renderFilaPlana({
              item: items[idx],
              originalIndex: idx,
              readOnly,
              sinQuitar: args.sinQuitar,
              cantidadSoloLectura: args.cantidadSoloLectura,
              colors: { primary: colors.primary, text: colors.text, border: colors.border },
              handleActualizarItem: args.handleActualizarItem,
              handleQuitarItem: args.handleQuitarItem,
              compact: args.compact,
            })
          )}
        </View>
      ) : null}
    </View>
  );
}

function renderGrupoExtras(args: RenderGrupoBase & { indicesExtras: number[] }) {
  const { indicesExtras, items, indicesVisibles, expandido, toggleGrupo, readOnly, colors } = args;
  const accent = COLOR_EXTRAS;
  const visibles = indicesExtras.filter((i) => indicesVisibles.has(i));
  if (visibles.length === 0) return null;
  const sub = visibles.reduce((acc, idx) => {
    const it = items[idx];
    if (!it) return acc;
    return acc + (Number(it.precio_final) || 0) * Math.max(0, Number(it.cantidad) || 0);
  }, 0);

  return (
    <View style={[styles.grupoCard, { borderColor: accent + '35', backgroundColor: colors.cardBg, borderLeftColor: accent }]}>
      <Pressable
        onPress={() => toggleGrupo('extras')}
        style={({ pressed }) => [styles.grupoHeader, pressed && { backgroundColor: accent + '08' }]}
      >
        <View style={[styles.grupoIcon, { backgroundColor: accent + '18' }]}>
          <Ionicons name="flask-outline" size={18} color={accent} />
        </View>
        <View style={styles.grupoHeaderText}>
          <ThemedText style={[styles.grupoNombre, { color: colors.text }]}>Exámenes adicionales</ThemedText>
          <ThemedText style={[styles.grupoMeta, { color: colors.mutedText }]}>
            {visibles.length} examen{visibles.length === 1 ? '' : 'es'} fuera de perfil
          </ThemedText>
        </View>
        <View style={styles.grupoSubtotalCol}>
          <ThemedText style={[styles.grupoSubtotal, { color: accent }]}>S/ {sub.toFixed(2)}</ThemedText>
        </View>
        <View style={[styles.grupoChevron, { backgroundColor: accent + '12' }]}>
          <Ionicons name={expandido ? 'chevron-up' : 'chevron-down'} size={18} color={accent} />
        </View>
      </Pressable>
      {expandido ? (
        <View style={styles.grupoBody}>
          {visibles.map((idx) =>
            renderFilaPlana({
              item: items[idx],
              originalIndex: idx,
              readOnly,
              sinQuitar: args.sinQuitar,
              cantidadSoloLectura: args.cantidadSoloLectura,
              colors: { primary: colors.primary, text: colors.text, border: colors.border },
              handleActualizarItem: args.handleActualizarItem,
              handleQuitarItem: args.handleQuitarItem,
              compact: args.compact,
            })
          )}
        </View>
      ) : null}
    </View>
  );
}

const ESTADOS_SOLO_LECTURA = ['ENVIADA_AL_MANAGER', 'APROBADA_POR_MANAGER', 'ENVIADA_AL_CLIENTE', 'APROBADA', 'RECHAZADA'];
const ITEMS_POR_PAGINA = 8;

type PacienteSnapshotRaw = {
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  examenes_snapshot_json?: unknown;
};

async function cargarSnapshotPedidoWizard(
  pedidoId: number,
  meta: { empresa_id: number | null; sede_id: number | null }
): Promise<NuevoPedidoSnapshot | null> {
  const token = await storage.getToken();
  if (!token) return null;
  try {
    const data = await api.request<{ pacientes?: PacienteSnapshotRaw[] }>(
      `/api/pedidos/${pedidoId}/pacientes-examenes`,
      { token }
    );
    return reconstruirSnapshotDesdePedidoPacientes(meta, data.pacientes ?? []);
  } catch {
    return null;
  }
}

function previewItemsToItemEdit(preview: PreviewCotizacionItem[]): ItemEdit[] {
  return preview.map((p) => ({
    tipo_item: 'EXAMEN' as const,
    perfil_id: null,
    tipo_emo: null,
    examen_id: p.examen_id,
    nombre: p.nombre,
    cantidad: p.cantidad,
    precio_base: p.precio_base,
    precio_final: p.precio_final,
    perfil_origen_id: p.perfil_origen_id ?? null,
    perfil_origen_nombre: p.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: p.perfil_origen_tipo_emo ?? null,
    key: `EXAMEN-${p.examen_id}`,
  }));
}

function mapItemsApiToEdit(itemsApi: CotizacionItem[]): ItemEdit[] {
  return itemsApi.map((i) => ({
    tipo_item: getTipoItem(i),
    perfil_id: i.perfil_id ?? null,
    tipo_emo: i.tipo_emo ?? null,
    examen_id: i.examen_id ?? null,
    nombre: i.nombre,
    cantidad: i.cantidad,
    precio_base: i.precio_base,
    precio_final: i.precio_final,
    perfil_origen_id: i.perfil_origen_id ?? null,
    perfil_origen_nombre: i.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: i.perfil_origen_tipo_emo ?? null,
    key: itemKey(i),
  }));
}

/** Fusiona precios de ítems API en snapshot y devuelve vista agregada (sin duplicar por paciente). */
function hidratarSnapshotConItemsCotizacion(
  snapIn: NuevoPedidoSnapshot,
  itemsApi: CotizacionItem[]
): {
  snap: NuevoPedidoSnapshot;
  items: ItemEdit[];
  preview: PreviewCotizacionItem[];
  pacientes: PacienteFacturaVista[];
} {
  const snap = aplicarPreciosCotizacionEnSnapshot(snapIn, itemsApi);
  const preview = derivarPreviewItemsDesdeSnapshot(snap);
  return {
    snap,
    items: previewItemsToItemEdit(preview),
    preview,
    pacientes: derivarPacientesVistaDesdeSnapshot(snap),
  };
}

type EstadoCotizacion = 'BORRADOR' | 'ENVIADA' | 'ENVIADA_AL_CLIENTE' | 'ENVIADA_AL_MANAGER' | 'APROBADA_POR_MANAGER' | 'APROBADA' | 'RECHAZADA';
function getEstadoInfo(estado: string | undefined, creadorTipo?: string | null): { label: string; color: string; bgColor: string; icon: keyof typeof Ionicons.glyphMap } {
  switch (estado as EstadoCotizacion) {
    case 'BORRADOR':
      return { label: 'Borrador', color: '#6b7280', bgColor: '#6b728018', icon: 'create-outline' };
    case 'ENVIADA':
      if (creadorTipo === 'CLIENTE') return { label: 'Recibida del cliente', color: '#6366f1', bgColor: '#6366f118', icon: 'arrow-down-circle-outline' };
      return { label: 'Enviada', color: '#6366f1', bgColor: '#6366f118', icon: 'paper-plane-outline' };
    case 'ENVIADA_AL_MANAGER':
      return { label: 'Enviada al manager', color: '#6366f1', bgColor: '#6366f118', icon: 'person-outline' };
    case 'APROBADA_POR_MANAGER':
      return { label: 'Aprobada por manager', color: '#16a34a', bgColor: '#16a34a18', icon: 'checkmark-circle-outline' };
    case 'ENVIADA_AL_CLIENTE':
      return { label: 'Enviada al cliente', color: '#6366f1', bgColor: '#6366f118', icon: 'send-outline' };
    case 'APROBADA':
      return { label: 'Aprobada por cliente', color: '#16a34a', bgColor: '#16a34a18', icon: 'checkmark-circle' };
    case 'RECHAZADA':
      return { label: 'Rechazada', color: '#dc2626', bgColor: '#dc262618', icon: 'close-circle-outline' };
    default:
      return { label: estado || '—', color: '#6b7280', bgColor: '#6b728018', icon: 'ellipse-outline' };
  }
}

function formatFecha(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch { return iso; }
}

export default function VerCotizacionScreen() {
  const params = useLocalSearchParams<{ cotizacionId: string; solicitudId?: string; revisionManager?: string }>();
  const cotizacionId = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;
  const esRevisionManager = params.revisionManager === '1';
  const solicitudIdHint = params.solicitudId ? parseInt(String(params.solicitudId), 10) : null;
  const colorScheme = useColorScheme() ?? 'light';
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const inputSurfaceColor = useThemeColor({ light: '#f8fafc', dark: '#1e293b' }, 'background');
  const isDesktop = useIsDesktop();
  const compact = !isDesktop;
  const bannerTopPad = getSafeContentPaddingTop() + 16;

  const {
    obtenerCotizacion,
    obtenerItemsCotizacion,
    actualizarCotizacion,
    actualizarEstado,
    eliminarCotizacion,
  } = useCotizaciones();
  const { obtenerPedido, actualizarWizardSnapshotPedido } = usePedidos();
  const { obtenerExamenesPorTipo } = useEmoPerfiles();
  const { cargando: importandoArchivo, elegirYParsear } = useProtocoloImporter();
  const { obtenerDetalle, obtenerDetallePorComplementaria } = useSolicitudesAgregar();

  const [cotizacion, setCotizacion] = useState<Awaited<ReturnType<typeof obtenerCotizacion>> | null>(null);
  const [pedido, setPedido] = useState<PedidoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<ItemEdit[]>([]);
  /** Snapshot al cargar; sirve para detectar si el vendedor modificó la cotización del cliente. */
  const [itemsOriginales, setItemsOriginales] = useState<ItemEdit[]>([]);
  const [buscarExamenTabla, setBuscarExamenTabla] = useState('');
  const [soloConVariacion, setSoloConVariacion] = useState(false);
  const [undoItem, setUndoItem] = useState<{ item: ItemEdit; originalIndex: number } | null>(null);
  const [enviandoAlCliente, setEnviandoAlCliente] = useState(false);
  const [enviandoAlManager, setEnviandoAlManager] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [notasAlManager, setNotasAlManager] = useState('');
  const [mensajeAlCliente, setMensajeAlCliente] = useState('');
  const snackbarAnim = useState(() => new Animated.Value(0))[0];
  const [itemsVisibleCount, setItemsVisibleCount] = useState(ITEMS_POR_PAGINA);
  /** Evita que useFocusEffect dispare una segunda carga al montar. */
  const initialLoadDone = useRef(false);
  /** Evita intentar el backfill de `perfil_origen_*` más de una vez por cotización. */
  const backfillIntentadoRef = useRef<number | null>(null);
  /**
   * Estado del cálculo de grupos:
   *  - 'cargando': aún esperando datos para decidir si hace falta backfill.
   *  - 'listo': los items ya tienen `perfil_origen_*` resueltos (o no aplica).
   * Evita que el usuario vea la vista plana y luego un “salto” a grupos.
   */
  const [estadoGrupos, setEstadoGrupos] = useState<'cargando' | 'listo'>('cargando');
  const [previewPedido, setPreviewPedido] = useState<PreviewCotizacionItem[]>([]);
  const [modoVista, setModoVista] = useState<ModoVistaCotizacion>('PERFILES');
  const [pacientes, setPacientes] = useState<PacienteFacturaVista[]>([]);
  const [loadingPacientes, setLoadingPacientes] = useState(false);
  const [personasExpandidas, setPersonasExpandidas] = useState<Set<number>>(() => new Set());
  const [precioRawPorExamenId, setPrecioRawPorExamenId] = useState<Record<number, string>>({});
  const [modalAgregarItemVisible, setModalAgregarItemVisible] = useState(false);
  const [eliminarPerfilPendiente, setEliminarPerfilPendiente] = useState<{
    perfilId: number;
    tipoEmo: string;
    nombre: string;
  } | null>(null);
  const [eliminandoPerfilPaciente, setEliminandoPerfilPaciente] = useState(false);
  const [herramientasExpandidas, setHerramientasExpandidas] = useState(true);
  const [ajustePctInput, setAjustePctInput] = useState('');
  const [modalRechazoVisible, setModalRechazoVisible] = useState(false);
  const [mensajeRechazoVendedor, setMensajeRechazoVendedor] = useState('');
  const [errorRechazoVendedor, setErrorRechazoVendedor] = useState<string | null>(null);
  const [rechazandoCotizacion, setRechazandoCotizacion] = useState(false);
  const [modalAprobacionVisible, setModalAprobacionVisible] = useState(false);
  const [errorAprobacion, setErrorAprobacion] = useState<string | null>(null);
  const [modalEliminarVisible, setModalEliminarVisible] = useState(false);
  const [eliminandoCotizacion, setEliminandoCotizacion] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);
  const [cotizacionBaseMeta, setCotizacionBaseMeta] = useState<{
    id: number;
    numero: string;
  } | null>(null);
  const [notasManager, setNotasManager] = useState('');
  const [guardandoRevisionManager, setGuardandoRevisionManager] = useState(false);
  const [confirmarAprobarManagerVisible, setConfirmarAprobarManagerVisible] = useState(false);
  /** Ítems crudos de cotización (fuente de verdad para totales manager/vendedor post-revisión). */
  const [itemsCotizacionApi, setItemsCotizacionApi] = useState<CotizacionItem[]>([]);
  /** Pedido wizard: fuente única para Personas / Perfiles / Lista (precios incluidos). */
  const [snapshotPedidoWizard, setSnapshotPedidoWizard] = useState<NuevoPedidoSnapshot | null>(null);
  const snapshotPedidoWizardRef = useRef<NuevoPedidoSnapshot | null>(null);
  snapshotPedidoWizardRef.current = snapshotPedidoWizard;

  const cargarTodo = useCallback(async () => {
    if (!cotizacionId) { setLoading(false); return; }
    setLoading(true);
    setLoadError(null);
    setEstadoGrupos('cargando');
    backfillIntentadoRef.current = null;
    setPreviewPedido([]);
    setSnapshotPedidoWizard(null);
    setItemsCotizacionApi([]);
    setItems([]);
    setItemsOriginales([]);
    try {
      const [cot, itemsApi] = await Promise.all([
        obtenerCotizacion(cotizacionId),
        obtenerItemsCotizacion(cotizacionId),
      ]);
      setItemsCotizacionApi(itemsApi);
      setCotizacion(cot);
      if (esRevisionManager) {
        setNotasManager(cot.notas_manager?.trim() ?? '');
      }
      if (
        !esRevisionManager &&
        cot.estado === 'ENVIADA' &&
        cot.creador_tipo === 'CLIENTE' &&
        cot.pedido_id
      ) {
        const routeParams: Record<string, string> = {
          pedidoId: String(cot.pedido_id),
          cotizacionId: String(cotizacionId),
        };
        if (solicitudIdHint != null && Number.isFinite(solicitudIdHint)) {
          routeParams.solicitudId = String(solicitudIdHint);
        }
        router.replace({ pathname: '/nueva-cotizacion', params: routeParams });
        return;
      }
      if (cot.es_complementaria && cot.cotizacion_base_id) {
        try {
          const base = await obtenerCotizacion(cot.cotizacion_base_id);
          setCotizacionBaseMeta({
            id: base.id,
            numero: base.numero_cotizacion || `#${base.id}`,
          });
        } catch {
          setCotizacionBaseMeta(null);
        }
      } else {
        setCotizacionBaseMeta(null);
      }

      if (cot.pedido_id) {
        const ped = await obtenerPedido(cot.pedido_id);
        setPedido(ped);

        let snap: NuevoPedidoSnapshot | null = null;
        if (cot.es_complementaria) {
          snap = parseSnapshotCotizacionWizard(
            (cot as { wizard_snapshot_json?: unknown }).wizard_snapshot_json
          );
          if (!snap) {
            try {
              let detalle = null;
              if (solicitudIdHint != null && Number.isFinite(solicitudIdHint)) {
                detalle = await obtenerDetalle(solicitudIdHint);
              } else {
                detalle = await obtenerDetallePorComplementaria(cotizacionId, cot.pedido_id);
              }
              if (detalle) {
                const tokenFb = await storage.getToken();
                let pedidoPacientes: PacienteFacturaVista[] | undefined;
                if (tokenFb) {
                  const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
                    `/api/pedidos/${cot.pedido_id}/pacientes-examenes`,
                    { token: tokenFb }
                  );
                  pedidoPacientes = Array.isArray(data.pacientes) ? data.pacientes : [];
                }
                snap = buildSnapshotDesdeSolicitudDetalle(
                  detalle,
                  {
                    pedido_id: cot.pedido_id,
                    empresa_id: ped.empresa_id ?? null,
                    sede_id: ped.sede_id ?? null,
                  },
                  { pedidoPacientes }
                );
              }
            } catch {
              snap = null;
            }
          }
          const totalCot = sumarTotalCotizacionItems(itemsApi);
          if (
            !snap &&
            cot.es_complementaria &&
            Number.isFinite(totalCot) &&
            totalCot < 0 &&
            cot.creador_tipo === 'VENDEDOR'
          ) {
            snap = buildSnapshotComplementariaNegativaDesdeItems(itemsApi, {
              pedido_id: cot.pedido_id,
              empresa_id: ped.empresa_id ?? null,
              sede_id: ped.sede_id ?? null,
            });
          }
        } else {
          snap = parseSnapshotCotizacionWizard(
            (cot as { wizard_snapshot_json?: unknown }).wizard_snapshot_json
          );
          if (!snap) {
            snap = await cargarSnapshotPedidoWizard(cot.pedido_id, {
              empresa_id: ped.empresa_id ?? null,
              sede_id: ped.sede_id ?? null,
            });
          }
        }

        console.log('[ver-cotizacion] carga snapshot', {
          cotizacionId,
          pedidoId: cot.pedido_id,
          estado: cot.estado,
          creador_tipo: cot.creador_tipo,
          esComplementaria: !!cot.es_complementaria,
          snapshotOk: !!snap,
          preciosUnicos: snap ? listaPreciosSnapshotSoloNoCero(snap) : [],
          estructura: snap ? resumenEstructuraSnapshotParaDebug(snap) : [],
          fallbackItemsApi: !snap,
          itemsAgregados: snap ? derivarPreviewItemsDesdeSnapshot(snap).length : null,
          itemsApi: itemsApi.map(
            (it) =>
              `${it.nombre ?? it.examen_id}×${it.cantidad}:S/${Number(it.precio_final).toFixed(2)}`
          ),
        });
        if (snap) {
          const hidratado = hidratarSnapshotConItemsCotizacion(snap, itemsApi);
          setSnapshotPedidoWizard(hidratado.snap);
          setItems(hidratado.items);
          setItemsOriginales(hidratado.items.map((it) => ({ ...it })));
          setPreviewPedido(hidratado.preview);
          setPacientes(hidratado.pacientes);
          setEstadoGrupos('listo');
          setItemsVisibleCount(ITEMS_POR_PAGINA);
          backfillIntentadoRef.current = cotizacionId;
        } else {
          // Fallback: armar snapshot desde pacientes + ítems con perfil_origen.
          let snapRepair: NuevoPedidoSnapshot | null = null;
          try {
            const token = await storage.getToken();
            if (token && cot.pedido_id) {
              const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
                `/api/pedidos/${cot.pedido_id}/pacientes-examenes`,
                { token }
              );
              snapRepair = reconstruirSnapshotDesdePacientesYItemsCotizacion(
                {
                  empresa_id: ped.empresa_id ?? null,
                  sede_id: ped.sede_id ?? null,
                  pedido_id: cot.pedido_id,
                  cotizacion_id: cotizacionId,
                },
                Array.isArray(data.pacientes) ? data.pacientes : [],
                itemsApi
              );
            }
          } catch {
            snapRepair = null;
          }
          if (snapRepair) {
            const hidratado = hidratarSnapshotConItemsCotizacion(snapRepair, itemsApi);
            setSnapshotPedidoWizard(hidratado.snap);
            setItems(hidratado.items);
            setItemsOriginales(hidratado.items.map((it) => ({ ...it })));
            setPreviewPedido(hidratado.preview);
            setPacientes(hidratado.pacientes);
            setEstadoGrupos('listo');
            setItemsVisibleCount(ITEMS_POR_PAGINA);
            backfillIntentadoRef.current = cotizacionId;
          } else {
            const itemsMapeados = mapItemsApiToEdit(itemsApi);
            setItems(itemsMapeados);
            setItemsOriginales(itemsMapeados.map((it) => ({ ...it })));
            setItemsVisibleCount(ITEMS_POR_PAGINA);
          }
        }
      } else {
        const itemsMapeados = mapItemsApiToEdit(itemsApi);
        setItems(itemsMapeados);
        setItemsOriginales(itemsMapeados.map((it) => ({ ...it })));
        setItemsVisibleCount(ITEMS_POR_PAGINA);
        setEstadoGrupos('listo');
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Error al cargar');
    } finally {
      setLoading(false);
    }
  }, [cotizacionId, esRevisionManager, solicitudIdHint, obtenerCotizacion, obtenerItemsCotizacion, obtenerPedido, obtenerDetalle, obtenerDetallePorComplementaria]);

  useEffect(() => {
    initialLoadDone.current = false;
    cargarTodo().then(() => { initialLoadDone.current = true; });
  }, [cargarTodo]);

  /** Refrescar solo ítems y cotización al volver a la pantalla (sin re-cargar pedido completo). */
  useFocusEffect(useCallback(() => {
    if (!cotizacionId || !initialLoadDone.current) return;
    (async () => {
      try {
        const [cot, itemsApi] = await Promise.all([
          obtenerCotizacion(cotizacionId),
          obtenerItemsCotizacion(cotizacionId),
        ]);
        setCotizacion(cot);
        setItemsCotizacionApi(itemsApi);
        if (cot.pedido_id) {
          const ped = pedido?.id === cot.pedido_id ? pedido : await obtenerPedido(cot.pedido_id);
          let snap: NuevoPedidoSnapshot | null = null;
          if (cot.es_complementaria) {
            snap = parseSnapshotCotizacionWizard(cot.wizard_snapshot_json);
          } else {
            snap = parseSnapshotCotizacionWizard(cot.wizard_snapshot_json);
            if (!snap) {
              snap = await cargarSnapshotPedidoWizard(cot.pedido_id, {
                empresa_id: ped.empresa_id ?? null,
                sede_id: ped.sede_id ?? null,
              });
            }
            if (!snap) {
              // Recuperar estructura cuando el JSON wizard de pacientes se corrompió.
              try {
                const token = await storage.getToken();
                if (token) {
                  const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
                    `/api/pedidos/${cot.pedido_id}/pacientes-examenes`,
                    { token }
                  );
                  snap = reconstruirSnapshotDesdePacientesYItemsCotizacion(
                    {
                      empresa_id: ped.empresa_id ?? null,
                      sede_id: ped.sede_id ?? null,
                      pedido_id: cot.pedido_id,
                      cotizacion_id: cotizacionId,
                    },
                    Array.isArray(data.pacientes) ? data.pacientes : [],
                    itemsApi
                  );
                }
              } catch {
                snap = null;
              }
            }
          }
          if (snap) {
            const hidratado = hidratarSnapshotConItemsCotizacion(snap, itemsApi);
            setSnapshotPedidoWizard(hidratado.snap);
            setItems(hidratado.items);
            setItemsOriginales(hidratado.items.map((it) => ({ ...it })));
            setPreviewPedido(hidratado.preview);
            setPacientes(hidratado.pacientes);
            return;
          }
        }
        // No borrar snapshot en memoria: evita desync Personas (API) vs Perfiles (ítems).
        const prevSnap = snapshotPedidoWizardRef.current;
        if (prevSnap) {
          const hidratado = hidratarSnapshotConItemsCotizacion(prevSnap, itemsApi);
          setSnapshotPedidoWizard(hidratado.snap);
          setItems(hidratado.items);
          setItemsOriginales(hidratado.items.map((it) => ({ ...it })));
          setPreviewPedido(hidratado.preview);
          setPacientes(hidratado.pacientes);
          return;
        }
        const itemsMapeados = mapItemsApiToEdit(itemsApi);
        setItems(itemsMapeados);
        setItemsOriginales(itemsMapeados.map((it) => ({ ...it })));
        setSnapshotPedidoWizard(null);
      } catch {
        // ignore
      }
    })();
  }, [cotizacionId, esRevisionManager, pedido, obtenerCotizacion, obtenerItemsCotizacion, obtenerPedido]));

  /**
   * Enriquece ítems desde el pedido actual: todos los perfiles y cantidades de pacientes,
   * conservando precios ya guardados en la cotización.
   */
  useEffect(() => {
    if (snapshotPedidoWizard) {
      setEstadoGrupos('listo');
      return;
    }
    if (!cotizacionId || items.length === 0) return;
    if (!cotizacion) return;
    if (cotizacion.es_complementaria) {
      setEstadoGrupos('listo');
      return;
    }
    if (!pedido?.id) {
      if (!cotizacion.pedido_id) setEstadoGrupos('listo');
      return;
    }
    if (backfillIntentadoRef.current === cotizacionId) {
      setEstadoGrupos('listo');
      return;
    }

    let cancelled = false;
    setEstadoGrupos('cargando');

    type PacienteExamenesResp = {
      pacientes?: Array<{
        id: number;
        examenes?: Array<{ examen_id: number }>;
        perfiles_aplicados?: Array<{
          emo_perfil_id: number;
          perfil_nombre: string;
          emo_tipo?: string | null;
        }>;
        emo_perfil_id?: number | null;
        emo_tipo?: string | null;
      }>;
    };

    (async () => {
      try {
        const token = await storage.getToken();
        if (!token) return;
        const data = await api.request<PacienteExamenesResp>(
          `/api/pedidos/${pedido.id}/pacientes-examenes`,
          { token }
        );
        const listaPacientes = data.pacientes ?? [];
        if (listaPacientes.length === 0) return;

        const empleados = listaPacientes.map((pp) => ({
          examenes_asignados: (pp.examenes ?? [])
            .map((e) => Number(e.examen_id))
            .filter((n) => Number.isFinite(n) && n > 0),
          perfiles_aplicados: (pp.perfiles_aplicados ?? [])
            .map((p) => ({
              emo_perfil_id: Number(p.emo_perfil_id),
              perfil_nombre: String(p.perfil_nombre ?? ''),
              emo_tipo: (p.emo_tipo as TipoEmo) ?? 'PREOC',
            }))
            .filter((p) => Number.isFinite(p.emo_perfil_id) && p.emo_perfil_id > 0),
          emo_perfil_id: pp.emo_perfil_id ?? null,
          emo_tipo: (pp.emo_tipo as TipoEmo | null) ?? undefined,
        }));

        if (empleados.every((e) => e.examenes_asignados.length === 0)) return;

        const previewItems = await buildPreviewItemsFromEmpleados(
          empleados,
          {},
          obtenerExamenesPorTipo
        );
        if (previewItems.length === 0) return;

        if (!cancelled) setPreviewPedido(previewItems);

        const mapMergedToEdit = (merged: ReturnType<typeof mergeItemsCotizacionConPreviewPedido>) =>
          merged.map((it) => ({
            tipo_item: getTipoItem(it),
            perfil_id: it.perfil_id ?? null,
            tipo_emo: it.tipo_emo ?? null,
            examen_id: it.examen_id ?? null,
            nombre: it.nombre,
            cantidad: it.cantidad,
            precio_base: it.precio_base,
            precio_final: it.precio_final,
            perfil_origen_id: it.perfil_origen_id ?? null,
            perfil_origen_nombre: it.perfil_origen_nombre ?? null,
            perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
            key: itemKey(it),
          }));

        setItems((prev) => {
          const merged = mergeItemsCotizacionConPreviewPedido(
            prev.map((it) => ({
              examen_id: it.examen_id ?? 0,
              nombre: it.nombre,
              cantidad: it.cantidad,
              precio_base: it.precio_base,
              precio_final: it.precio_final,
              tipo_item: it.tipo_item,
              perfil_id: it.perfil_id ?? null,
              tipo_emo: it.tipo_emo ?? null,
              perfil_origen_id: it.perfil_origen_id ?? null,
              perfil_origen_nombre: it.perfil_origen_nombre ?? null,
              perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
            })),
            previewItems
          );
          const editados = mapMergedToEdit(merged);
          setItemsOriginales(editados.map((it) => ({ ...it })));
          return editados;
        });
        if (!cancelled) backfillIntentadoRef.current = cotizacionId;
      } catch {
        // Si falla, se muestra la cotización tal cual está en BD (se puede reintentar al recargar).
      } finally {
        if (!cancelled) setEstadoGrupos('listo');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cotizacionId, pedido?.id, items.length, cotizacion, obtenerExamenesPorTipo, snapshotPedidoWizard]);

  const yaAprobadaRevisionManager =
    esRevisionManager && cotizacion?.estado === 'APROBADA_POR_MANAGER';

  const readOnly = useMemo(() => {
    if (!cotizacion?.estado) return true;
    if (esRevisionManager && cotizacion.estado === 'ENVIADA_AL_MANAGER') return false;
    return ESTADOS_SOLO_LECTURA.includes(cotizacion.estado);
  }, [cotizacion?.estado, esRevisionManager]);
  const puedeEliminarBorrador = cotizacion?.estado === 'BORRADOR';

  const mostrarWhatsapp = useMemo(
    () => (cotizacion ? debeMostrarWhatsappEnRevisionVendedor(cotizacion) : false),
    [cotizacion]
  );
  const puedeEnviarAlManager =
    cotizacion?.estado === 'BORRADOR' ||
    (cotizacion?.estado === 'ENVIADA' && cotizacion?.creador_tipo === 'CLIENTE');
  const puedeEnviarAlCliente = cotizacion?.estado === 'APROBADA_POR_MANAGER';

  /**
   * El vendedor está revisando una cotización propuesta por el cliente
   * (estado ENVIADA, creador_tipo CLIENTE). En este modo aparecen botones
   * específicos: «Aprobar sin cambios» o «Devolver al cliente con cambios».
   */
  const esRevisionDeCotizacionDeCliente =
    cotizacion?.estado === 'ENVIADA' && cotizacion?.creador_tipo === 'CLIENTE';
  const esComplementariaCliente =
    esRevisionDeCotizacionDeCliente && !!cotizacion?.es_complementaria;

  /** Pedido wizard o complementaria: Personas / Perfiles / Lista desde snapshot. */
  const esModoSnapshotWizard = !!snapshotPedidoWizard;

  const precioPorExamenIdEnItems = useMemo(() => {
    const desdeApi = preciosPorExamenIdDesdeCotizacionItems(itemsCotizacionApi);
    const desdeUi = preciosPorExamenIdDesdeCotizacionItems(items);
    return { ...desdeApi, ...desdeUi };
  }, [itemsCotizacionApi, items]);

  const previewItemsParaVista = useMemo((): PreviewCotizacionItem[] | null => {
    if (!snapshotPedidoWizard || esComplementariaCliente) return null;
    const precios: Record<number, number> = {};
    for (const pac of snapshotPedidoWizard.pacientes) {
      for (const pr of pac.perfiles) {
        for (const ex of pr.examenes) {
          precios[ex.examen_id] =
            precioPorExamenIdEnItems[ex.examen_id] ?? (Number(ex.precio) || 0);
        }
      }
      for (const ex of pac.adicionales) {
        precios[ex.examen_id] =
          precioPorExamenIdEnItems[ex.examen_id] ?? (Number(ex.precio) || 0);
      }
    }
    return derivarPreviewItemsDesdeSnapshot(
      aplicarPreciosPorExamenIdEnSnapshot(snapshotPedidoWizard, precios)
    );
  }, [snapshotPedidoWizard, esComplementariaCliente, precioPorExamenIdEnItems]);

  const itemsParaRender: ItemEdit[] = useMemo(
    () =>
      previewItemsParaVista
        ? previewItemsToItemEdit(previewItemsParaVista)
        : items,
    [previewItemsParaVista, items]
  );

  /** Vendedor no puede aprobar/rechazar complementaria mientras exista factura en el pedido. */
  const bloqueadoPorFacturaPendiente =
    esComplementariaCliente && pedido?.factura_id != null;

  /** Complementaria: precios editables; cantidades e ítems fijos (solo lo solicitado). */
  const bloquearEstructuraItems = readOnly || esComplementariaCliente || esRevisionManager;
  const preciosEditables = !readOnly;
  const mostrarReferenciaBd = preciosEditables && !esComplementariaCliente;

  const requiereAprobacionManager = BYPASS_MANAGER_REVIEW
    ? false
    : items.some((item) =>
        precioRequiereAprobacionManager(
          Number(item.precio_final) ?? 0,
          Number(item.precio_base) || 0
        )
      );

  /** Detecta si el vendedor modificó alguna línea respecto al snapshot original. */
  const huboCambios = useMemo(() => {
    if (itemsOriginales.length !== items.length) return true;
    const indexOriginal = new Map<string, ItemEdit>();
    for (const it of itemsOriginales) {
      indexOriginal.set(itemKey(it), it);
    }
    return items.some((it) => {
      const orig = indexOriginal.get(itemKey(it));
      if (!orig) return true;
      return (
        Math.abs((orig.precio_final ?? 0) - (it.precio_final ?? 0)) > 0.001 ||
        Math.abs((orig.cantidad ?? 0) - (it.cantidad ?? 0)) > 0
      );
    });
  }, [items, itemsOriginales]);

  const itemsFiltrados = useMemo(() => {
    return itemsParaRender
      .filter((i) => !buscarExamenTabla.trim() || i.nombre.toLowerCase().includes(buscarExamenTabla.trim().toLowerCase()))
      .filter((i) => {
        if (!soloConVariacion) return true;
        return Math.abs(i.precio_final - i.precio_base) > 0.001;
      })
      .map((item) => ({
        item,
        originalIndex: itemsParaRender.findIndex((i) => itemKey(i) === itemKey(item)),
      }));
  }, [itemsParaRender, buscarExamenTabla, soloConVariacion]);

  const itemsFiltradosPaginated = useMemo(
    () => itemsFiltrados.slice(0, itemsVisibleCount),
    [itemsFiltrados, itemsVisibleCount]
  );
  const hayMasItems = itemsFiltrados.length > itemsVisibleCount;

  useEffect(() => { setItemsVisibleCount(ITEMS_POR_PAGINA); }, [buscarExamenTabla, soloConVariacion]);

  const total = useMemo(() => {
    if (previewItemsParaVista) {
      return itemsParaRender.reduce((s, i) => s + i.precio_final * i.cantidad, 0);
    }
    if (itemsCotizacionApi.length > 0) {
      return sumarTotalCotizacionItems(itemsCotizacionApi);
    }
    return itemsParaRender.reduce((s, i) => s + i.precio_final * i.cantidad, 0);
  }, [previewItemsParaVista, itemsParaRender, itemsCotizacionApi]);

  /** Complementaria negativa por ausencia: el vendedor confirma sin pasar por el cliente. */
  const esComplementariaNegativaAusencia = useMemo(
    () =>
      !!cotizacion?.es_complementaria &&
      cotizacion.estado === 'BORRADOR' &&
      cotizacion.creador_tipo === 'VENDEDOR' &&
      total < 0,
    [cotizacion, total]
  );
  const totalFiltrado = itemsFiltrados.reduce((s, { item }) => s + item.precio_final * item.cantidad, 0);
  const hayFiltroActivo = buscarExamenTabla.trim() !== '' || soloConVariacion;

  /**
   * Agrupa ítems por perfil EMO. En modo snapshot usa la derivación del wizard
   * (perfiles ordenados + bloque de adicionales al final).
   */
  const itemsParaAgrupar: PreviewCotizacionItem[] = useMemo(
    () =>
      previewItemsParaVista ??
      items.map((it) => ({
        examen_id: it.examen_id ?? 0,
        nombre: it.nombre,
        cantidad: it.cantidad,
        precio_base: it.precio_base,
        precio_final: it.precio_final,
        tipo_item: it.tipo_item,
        perfil_id: it.perfil_id ?? null,
        tipo_emo: it.tipo_emo ?? null,
        perfil_nombre: null,
        perfil_origen_id: it.perfil_origen_id ?? null,
        perfil_origen_nombre: it.perfil_origen_nombre ?? null,
        perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
      })),
    [previewItemsParaVista, items]
  );

  const { perfiles: gruposPerfil, extras: indicesExtras } = useMemo(() => {
    const agrupado = agruparPreviewCotizacionItems(itemsParaAgrupar);
    const previewRef = previewItemsParaVista ?? previewPedido;
    return {
      perfiles: agrupado.perfiles,
      extras: filtrarIndicesExtrasDesdePreviewPedido(
        itemsParaAgrupar,
        agrupado.extras,
        previewRef
      ),
    };
  }, [itemsParaAgrupar, previewItemsParaVista, previewPedido]);

  /** Sólo agrupamos visualmente si al menos un item tiene perfil identificado. */
  const usarVistaPorGrupos = gruposPerfil.length > 0;

  const indicesVisibles = useMemo(() => {
    if (esRevisionManager) {
      const q = buscarExamenTabla.trim().toLowerCase();
      if (!q) return new Set(itemsParaRender.map((_, i) => i));
      return new Set(
        itemsParaRender
          .map((item, originalIndex) => ({ item, originalIndex }))
          .filter(({ item }) => item.nombre.toLowerCase().includes(q))
          .map((x) => x.originalIndex)
      );
    }
    return new Set(itemsFiltrados.map((x) => x.originalIndex));
  }, [itemsParaRender, itemsFiltrados, esRevisionManager, buscarExamenTabla]);

  /** Filtra los índices del grupo dejando solo los que pasaron el filtro. */
  const filtrarIndicesGrupo = useCallback(
    (idxs: number[]) => idxs.filter((i) => indicesVisibles.has(i)),
    [indicesVisibles]
  );

  const [gruposExpandidos, setGruposExpandidos] = useState<Record<string, boolean>>({});
  const toggleGrupo = useCallback((key: string) => {
    setGruposExpandidos((prev) => ({ ...prev, [key]: !(prev[key] === true) }));
  }, []);

  const togglePersonaExpand = useCallback((id: number) => {
    setPersonasExpandidas((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const pedidoId = pedido?.id;
    if (!pedidoId) {
      setPacientes([]);
      return;
    }
    if (snapshotPedidoWizard && !esComplementariaCliente) {
      let cancelled = false;
      (async () => {
        setLoadingPacientes(true);
        try {
          let vista = derivarPacientesVistaDesdeSnapshot(snapshotPedidoWizard);
          const token = await storage.getToken();
          if (token) {
            const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
              `/api/pedidos/${pedidoId}/pacientes-examenes`,
              { token }
            );
            const raw = Array.isArray(data.pacientes) ? data.pacientes : [];
            if (raw.length > 0) {
              vista = alinearIdsPacientesVistaConPedido(vista, raw);
            }
          }
          if (!cancelled) setPacientes(vista);
        } catch {
          if (!cancelled) {
            setPacientes(derivarPacientesVistaDesdeSnapshot(snapshotPedidoWizard));
          }
        } finally {
          if (!cancelled) setLoadingPacientes(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    (async () => {
      setLoadingPacientes(true);
      try {
        if (esComplementariaCliente && cotizacionId) {
          let detalle = null;
          if (solicitudIdHint != null && Number.isFinite(solicitudIdHint)) {
            detalle = await obtenerDetalle(solicitudIdHint);
          } else {
            detalle = await obtenerDetallePorComplementaria(cotizacionId, pedidoId);
          }
          if (cancelled) return;
          if (detalle) {
            let pedidoPacientes: PacienteFacturaVista[] | undefined;
            if (detalle.pacientes.length === 0 && detalle.examenes.some((e) => e.solicitud_agregar_paciente_id == null)) {
              const token = await storage.getToken();
              if (token) {
                const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
                  `/api/pedidos/${pedidoId}/pacientes-examenes`,
                  { token }
                );
                pedidoPacientes = Array.isArray(data.pacientes) ? data.pacientes : [];
              }
            }
            let vista = buildPacientesVistaDesdeSolicitud(detalle, { pedidoPacientes });
            const itemsVista = items.map((it) => ({
              examen_id: it.examen_id ?? 0,
              nombre: it.nombre,
              cantidad: it.cantidad,
              precio_base: it.precio_base,
              precio_final: it.precio_final,
              tipo_item: it.tipo_item,
              perfil_id: it.perfil_id ?? null,
              tipo_emo: it.tipo_emo ?? null,
              perfil_origen_id: it.perfil_origen_id ?? null,
              perfil_origen_nombre: it.perfil_origen_nombre ?? null,
              perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
              examenes_snapshot_json:
                (it as { examenes_snapshot_json?: unknown }).examenes_snapshot_json ?? null,
            }));
            if (itemsVista.length > 0) {
              vista = complementarPacientesVistaConItemsCotizacion(vista, itemsVista);
              vista = alinearPacientesConItemsCotizacion(vista, itemsVista);
            }
            setPacientes(vista);
            return;
          }
        }

        const token = await storage.getToken();
        if (!token) return;
        const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
          `/api/pedidos/${pedidoId}/pacientes-examenes`,
          { token }
        );
        const raw = Array.isArray(data.pacientes) ? data.pacientes : [];
        const enriched = await enriquecerPacientesConExamenesAdicionales(raw, obtenerExamenesPorTipo);
        if (!cancelled) setPacientes(enriched);
      } catch {
        if (!cancelled) setPacientes([]);
      } finally {
        if (!cancelled) setLoadingPacientes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    pedido?.id,
    cotizacionId,
    esComplementariaCliente,
    solicitudIdHint,
    obtenerExamenesPorTipo,
    obtenerDetalle,
    obtenerDetallePorComplementaria,
    items,
    snapshotPedidoWizard,
  ]);
  /** Si hay búsqueda activa, expandir grupos con coincidencias para que sean visibles. */
  const gruposExpandidosEfectivo = useMemo(() => {
    if (!hayFiltroActivo) return gruposExpandidos;
    const out: Record<string, boolean> = { ...gruposExpandidos };
    for (const g of gruposPerfil) {
      const visibles = filtrarIndicesGrupo(
        g.indicesExamenes.length > 0 ? g.indicesExamenes : g.indices
      );
      if (visibles.length > 0) out[g.key] = true;
    }
    if (filtrarIndicesGrupo(indicesExtras).length > 0) out.extras = true;
    return out;
  }, [gruposExpandidos, gruposPerfil, indicesExtras, hayFiltroActivo, filtrarIndicesGrupo]);

  const handleQuitarItem = (index: number) => {
    const item = items[index];
    if (!item) return;
    setUndoItem({ item: { ...item }, originalIndex: index });
    setItems((prev) => prev.filter((_, i) => i !== index));
    Animated.spring(snackbarAnim, { toValue: 1, useNativeDriver: true, tension: 65, friction: 11 }).start();
  };

  const handleEliminarExamenVista = useCallback(
    (
      examenId: number,
      meta?: { perfilId?: number | null; tipoEmo?: string | null }
    ) => {
      const exId = Number(examenId);
      if (!Number.isFinite(exId) || exId <= 0) return;
      const tipo = meta?.tipoEmo != null ? String(meta.tipoEmo).toUpperCase() : null;
      const perfilId = meta?.perfilId != null ? Number(meta.perfilId) : null;

      const aplicar = () => {
        const snapPrev = snapshotPedidoWizardRef.current;
        if (!snapPrev) {
          // Sin snapshot: solo filtramos items (fallback antiguo).
          setItems((prev) =>
            prev.filter((it) => {
              if (Number(it.examen_id) !== exId) return true;
              if (perfilId != null && Number.isFinite(perfilId) && perfilId > 0) {
                const origen = Number(it.perfil_origen_id ?? 0);
                const tipoIt = String(it.perfil_origen_tipo_emo ?? '').toUpperCase();
                if (origen === perfilId && (!tipo || tipoIt === tipo || !tipoIt)) return false;
                if (origen <= 0) return true;
                return origen !== perfilId;
              }
              return false;
            })
          );
          return;
        }
        const snapNext: NuevoPedidoSnapshot = {
          ...snapPrev,
          generado_en: new Date().toISOString(),
          pacientes: snapPrev.pacientes.map((pac) => {
            const perfiles = pac.perfiles.map((pr) => {
              // Si se pidió borrar de un perfil concreto, respeta esa restricción.
              if (
                perfilId != null &&
                Number(perfilId) > 0 &&
                (Number(pr.perfil_id) !== perfilId ||
                  (tipo && String(pr.emo_tipo).toUpperCase() !== tipo))
              ) {
                return pr;
              }
              return {
                ...pr,
                examenes: pr.examenes.filter((e) => Number(e.examen_id) !== exId),
              };
            });
            return {
              ...pac,
              adicionales: pac.adicionales.filter((e) => Number(e.examen_id) !== exId),
              perfiles,
            };
          }),
        };
        setSnapshotPedidoWizard(snapNext);
        setPacientes((prev) =>
          alinearIdsPacientesVistaConPedido(
            derivarPacientesVistaDesdeSnapshot(snapNext),
            prev
          )
        );
        const preview = derivarPreviewItemsDesdeSnapshot(snapNext);
        const itemsSnap = previewItemsToItemEdit(preview);
        setItems(itemsSnap);
        setItemsOriginales(itemsSnap.map((it) => ({ ...it })));
        setPreviewPedido(preview);
      };

      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.confirm) {
        if (window.confirm('¿Eliminar este examen de la cotización?')) aplicar();
        return;
      }
      Alert.alert('Eliminar examen', '¿Quitar este examen de la cotización?', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: aplicar },
      ]);
    },
    []
  );

  const handleEliminarGrupoPerfilVista = useCallback(
    (perfilId: number, tipoEmo: string | null) => {
      const pid = Number(perfilId);
      if (!Number.isFinite(pid) || pid <= 0) return;
      const tipo = String(tipoEmo ?? 'PREOC').toUpperCase();
      const grupo = gruposPerfil.find(
        (g) =>
          Number(g.perfilId) === pid &&
          String(g.tipoEmo ?? 'PREOC').toUpperCase() === tipo
      );
      setEliminarPerfilPendiente({
        perfilId: pid,
        tipoEmo: tipo,
        nombre: grupo?.nombre ?? `Perfil #${pid}`,
      });
    },
    [gruposPerfil]
  );

  const pacientesConPerfilPendiente = useMemo((): PacientePickerItem[] => {
    if (!eliminarPerfilPendiente) return [];
    const { perfilId, tipoEmo } = eliminarPerfilPendiente;
    return pacientes
      .filter((p) => pacienteTienePerfil(p, perfilId, tipoEmo))
      .map((p) => ({
        id: p.id,
        dni: String(p.dni ?? ''),
        nombre_completo: p.nombre_completo ?? '',
        emo_perfil_id: p.emo_perfil_id ?? null,
        emo_tipo: p.emo_tipo ?? null,
        perfiles_aplicados: (p.perfiles_aplicados ?? []).map((pf) => ({
          emo_perfil_id: Number(pf.emo_perfil_id),
          emo_tipo: pf.emo_tipo ?? null,
        })),
      }));
  }, [eliminarPerfilPendiente, pacientes]);

  const aplicarEliminarPerfilDePacientes = useCallback(
    (destino: 'todos' | number) => {
      if (!eliminarPerfilPendiente) return;
      const snapPrev = snapshotPedidoWizardRef.current;
      if (!snapPrev) {
        setEliminarPerfilPendiente(null);
        return;
      }
      const { perfilId: pid, tipoEmo: tipo } = eliminarPerfilPendiente;
      setEliminandoPerfilPaciente(true);
      try {
        const dnisObjetivo = new Set<string>();
        if (destino === 'todos') {
          for (const p of pacientes) {
            if (!pacienteTienePerfil(p, pid, tipo)) continue;
            const d = String(p.dni ?? '').trim().toLowerCase();
            if (d) dnisObjetivo.add(d);
          }
        } else {
          const local = pacientes.find((p) => Number(p.id) === Number(destino));
          const d = String(local?.dni ?? '').trim().toLowerCase();
          if (d) dnisObjetivo.add(d);
        }

        if (dnisObjetivo.size === 0) {
          setEliminarPerfilPendiente(null);
          return;
        }

        // Única mutación: en el snapshot movemos los exámenes del perfil a
        // adicionales (para los pacientes elegidos). Pacientes/Perfiles/Lista
        // se derivan íntegramente del snapshot resultante.
        const snapNext: NuevoPedidoSnapshot = {
          ...snapPrev,
          generado_en: new Date().toISOString(),
          pacientes: snapPrev.pacientes.map((pac) => {
            const d = String(pac.dni ?? '').trim().toLowerCase();
            if (!dnisObjetivo.has(d)) return pac;
            const perfilAQuitar = pac.perfiles.find(
              (pr) =>
                Number(pr.perfil_id) === pid &&
                String(pr.emo_tipo).toUpperCase() === tipo
            );
            if (!perfilAQuitar) return pac;
            const perfilesRest = pac.perfiles.filter((pr) => pr !== perfilAQuitar);
            // IDs que siguen cubiertos por OTROS perfiles del paciente → no se duplican como adicional.
            const cubiertosPorOtroPerfil = new Set(
              perfilesRest.flatMap((pr) => pr.examenes.map((e) => Number(e.examen_id)))
            );
            const yaAdicionales = new Set(
              pac.adicionales.map((a) => Number(a.examen_id))
            );
            const nuevosAdicionales = perfilAQuitar.examenes
              .filter((ex) => {
                const id = Number(ex.examen_id);
                return !cubiertosPorOtroPerfil.has(id) && !yaAdicionales.has(id);
              })
              .map((ex) => ({ ...ex }));
            return {
              ...pac,
              perfiles: perfilesRest,
              adicionales: [...pac.adicionales, ...nuevosAdicionales],
            };
          }),
        };

        setSnapshotPedidoWizard(snapNext);
        setPacientes((prev) =>
          alinearIdsPacientesVistaConPedido(
            derivarPacientesVistaDesdeSnapshot(snapNext),
            prev
          )
        );
        const preview = derivarPreviewItemsDesdeSnapshot(snapNext);
        const itemsSnap = previewItemsToItemEdit(preview);
        setItems(itemsSnap);
        setItemsOriginales(itemsSnap.map((it) => ({ ...it })));
        setPreviewPedido(preview);

        setEliminarPerfilPendiente(null);
      } finally {
        setEliminandoPerfilPaciente(false);
      }
    },
    [eliminarPerfilPendiente, pacientes]
  );

  const handleEliminarExtrasVista = useCallback(() => {
    const aplicar = () => {
      setItems((prev) =>
        prev.filter((it) => {
          if (getTipoItem(it) === 'PERFIL') return true;
          return it.perfil_origen_id != null && Number(it.perfil_origen_id) > 0;
        })
      );
      setSnapshotPedidoWizard((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          generado_en: new Date().toISOString(),
          pacientes: prev.pacientes.map((pac) => ({ ...pac, adicionales: [] })),
        };
      });
      setPacientes((prev) =>
        prev.map((p) => ({
          ...p,
          examenes_adicionales_ids: [],
          examenes: (p.examenes ?? []).filter((ex) => !ex.es_adicional),
        }))
      );
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.confirm) {
      if (window.confirm('¿Eliminar todos los exámenes adicionales?')) aplicar();
      return;
    }
    Alert.alert('Eliminar adicionales', '¿Quitar todos los exámenes adicionales?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: aplicar },
    ]);
  }, []);

  const handleUndo = () => {
    if (!undoItem) return;
    setItems((prev) => {
      const next = [...prev];
      next.splice(undoItem.originalIndex, 0, undoItem.item);
      return next;
    });
    Animated.timing(snackbarAnim, { toValue: 0, useNativeDriver: true, duration: 200 }).start(() => setUndoItem(null));
  };

  useEffect(() => {
    if (!undoItem) return;
    const t = setTimeout(() => {
      Animated.timing(snackbarAnim, { toValue: 0, useNativeDriver: true, duration: 200 }).start(() => setUndoItem(null));
    }, 3500);
    return () => clearTimeout(t);
  }, [undoItem, snackbarAnim]);

  const aplicarPrecioGlobalPorExamenId = useCallback((examenId: number, num: number, raw: string) => {
    setItems((prev) =>
      prev.map((it) => (Number(it.examen_id) === examenId ? { ...it, precio_final: num } : it))
    );
    setPrecioRawPorExamenId((prev) => ({ ...prev, [examenId]: raw }));
  }, []);

  const handleActualizarItem = useCallback(
    (index: number, field: 'cantidad' | 'precio_final', value: number) => {
      if (esModoSnapshotWizard && field === 'precio_final') {
        const exId = itemsParaRender[index]?.examen_id;
        if (exId != null && Number(exId) > 0) {
          aplicarPrecioGlobalPorExamenId(Number(exId), value, String(value));
          return;
        }
      }
      setItems((prev) => {
        const next = [...prev];
        next[index] = { ...next[index], [field]: value };
        return next;
      });
    },
    [esModoSnapshotWizard, itemsParaRender, aplicarPrecioGlobalPorExamenId]
  );

  const getPrecioGlobalPorExamenId = useCallback(
    (examenId: number): number => precioPorExamenIdEnItems[examenId] ?? 0,
    [precioPorExamenIdEnItems]
  );

  const getPrecioBasePorExamenId = useCallback(
    (examenId: number): number => {
      const it = items.find((i) => Number(i.examen_id) === examenId);
      return it ? Number(it.precio_base) || 0 : 0;
    },
    [items]
  );

  const mapItemsApiToEdit = useCallback(
    (itemsApi: CotizacionItem[]): ItemEdit[] =>
      itemsApi.map((i) => ({
        tipo_item: getTipoItem(i),
        perfil_id: i.perfil_id ?? null,
        tipo_emo: i.tipo_emo ?? null,
        examen_id: i.examen_id ?? null,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base,
        precio_final: i.precio_final,
        perfil_origen_id: i.perfil_origen_id ?? null,
        perfil_origen_nombre: i.perfil_origen_nombre ?? null,
        perfil_origen_tipo_emo: i.perfil_origen_tipo_emo ?? null,
        key: itemKey(i),
      })),
    []
  );

  const handleItemsAgregadosDesdeModal = useCallback(
    (itemsApi: CotizacionItem[]) => {
      const mapped = mapItemsApiToEdit(itemsApi);
      setItems(mapped);
      setItemsOriginales(mapped.map((it) => ({ ...it })));
      setItemsCotizacionApi(itemsApi);
      setModalAgregarItemVisible(false);
      // Expandir grupo del perfil recién añadido para que se vea al instante.
      for (const it of mapped) {
        const origenId = it.perfil_origen_id ?? it.perfil_id;
        const tipo = it.perfil_origen_tipo_emo ?? it.tipo_emo;
        if (origenId != null && Number(origenId) > 0) {
          const key = `perfil-${origenId}-${String(tipo ?? '')}`;
          setGruposExpandidos((prev) => ({ ...prev, [key]: true }));
        }
      }
    },
    [mapItemsApiToEdit]
  );

  const pacientesPicker = useMemo(
    () =>
      pacientes
        .filter((p) => p.id > 0)
        .map((p) => ({
          id: p.id,
          dni: p.dni,
          nombre_completo: p.nombre_completo,
          emo_perfil_id: p.emo_perfil_id ?? null,
          emo_tipo: p.emo_tipo ?? null,
          perfiles_aplicados: (p.perfiles_aplicados ?? []).map((pf) => ({
            emo_perfil_id: Number(pf.emo_perfil_id),
            emo_tipo: pf.emo_tipo ?? null,
          })),
        })),
    [pacientes]
  );

  const handleAsignacionPaciente = useCallback(
    async (info: AsignacionPacienteInfo) => {
      const pedidoId = pedido?.id;
      if (!pedidoId) return;
      const token = await storage.getToken();
      if (!token) return;

      let destinoBody: { para_todos: true } | { paciente_id: number };
      let dnisAfectados = new Set<string>();

      if (info.destino === 'todos') {
        destinoBody = { para_todos: true };
        for (const p of pacientes) {
          const d = String(p.dni ?? '')
            .trim()
            .toLowerCase();
          if (d) dnisAfectados.add(d);
        }
      } else {
        const local = pacientes.find((p) => Number(p.id) === Number(info.destino));
        const dataLookup = await api.request<{ pacientes?: Array<{ id: number; dni?: string }> }>(
          `/api/pedidos/${pedidoId}/pacientes-examenes`,
          { token }
        );
        const rawLookup = Array.isArray(dataLookup.pacientes) ? dataLookup.pacientes : [];
        const dniNorm = String(local?.dni ?? '')
          .trim()
          .toLowerCase();
        const match =
          (dniNorm
            ? rawLookup.find((r) => String(r.dni ?? '').trim().toLowerCase() === dniNorm)
            : null) ?? rawLookup.find((r) => Number(r.id) === Number(info.destino));
        if (!match?.id) {
          throw new Error(
            'No se pudo identificar al trabajador en el pedido. Recarga la página e inténtalo de nuevo.'
          );
        }
        destinoBody = { paciente_id: Number(match.id) };
        const dniMatch = String(match.dni ?? local?.dni ?? '')
          .trim()
          .toLowerCase();
        if (dniMatch) dnisAfectados = new Set([dniMatch]);
      }

      if (info.tipo === 'EXAMEN') {
        await api.request(`/api/pedidos/${pedidoId}/asignar-examen-pacientes`, {
          method: 'POST',
          token,
          body: { examen_id: info.examen_id, ...destinoBody },
        });
      } else {
        const examenesBody = (info.examenes ?? [])
          .map((e) => ({
            examen_id: Number(e.examen_id),
            nombre: String(e.nombre || '').trim(),
            precio: Number(e.precio_base) || 0,
          }))
          .filter((e) => e.examen_id > 0 && e.nombre.length > 0);
        if (examenesBody.length === 0) {
          throw new Error(
            'El perfil no trae exámenes congelados. Ábrelo de nuevo desde el buscador e inténtalo otra vez.'
          );
        }
        await api.request(`/api/pedidos/${pedidoId}/asignar-perfil-pacientes`, {
          method: 'POST',
          token,
          body: {
            perfil_id: info.perfil_id,
            tipo_emo: info.tipo_emo,
            nombre: info.nombre,
            precio_base: info.precio_base,
            examenes: examenesBody,
            ...destinoBody,
          },
        });
      }

      // Refrescar pacientes; el snapshot wizard es la fuente única Personas/Perfiles/Lista.
      const data = await api.request<{
        pacientes?: Array<
          PacienteFacturaVista & {
            examenes_snapshot_json?: unknown;
            dni?: string;
          }
        >;
      }>(`/api/pedidos/${pedidoId}/pacientes-examenes`, { token });
      const raw = Array.isArray(data.pacientes) ? data.pacientes : [];

      const metaSnap = {
        empresa_id: pedido?.empresa_id ?? null,
        sede_id: pedido?.sede_id ?? null,
        pedido_id: pedidoId,
        cotizacion_id: cotizacionId ?? null,
      };

      let snapBase =
        reconstruirSnapshotDesdePedidoPacientes(
          metaSnap,
          raw.map((p) => ({
            id: p.id,
            dni: p.dni,
            nombre_completo: p.nombre_completo,
            cargo: p.cargo,
            area: p.area,
            examenes_snapshot_json: p.examenes_snapshot_json,
          }))
        ) ?? snapshotPedidoWizard;

      if (!snapBase && cotizacionId) {
        try {
          const itemsApi = await obtenerItemsCotizacion(cotizacionId);
          snapBase = reconstruirSnapshotDesdePacientesYItemsCotizacion(metaSnap, raw, itemsApi);
        } catch {
          snapBase = null;
        }
      }

      if (info.tipo === 'PERFIL') {
        // Snapshot autosuficiente: no reconsultar el catálogo por perfil_id.
        // Los exámenes (id + nombre + precio) vienen del picker / body de asignación.
        const examenesSnap = (info.examenes ?? [])
          .map((e) => ({
            examen_id: Number(e.examen_id),
            nombre: String(e.nombre || '').trim(),
            precio: Number(e.precio_base) || 0,
          }))
          .filter((e) => e.examen_id > 0 && e.nombre.length > 0);
        if (examenesSnap.length === 0) {
          throw new Error(
            'No se pudo congelar el perfil en el snapshot (sin exámenes con nombre).'
          );
        }

        if (!snapBase) {
          snapBase = {
            version: 2,
            generado_en: new Date().toISOString(),
            sede_id: metaSnap.sede_id,
            empresa_id: metaSnap.empresa_id,
            pedido_id: pedidoId,
            cotizacion_id: cotizacionId ?? null,
            pacientes: raw.map((p) => ({
              pedido_paciente_id: Number(p.id) > 0 ? Number(p.id) : null,
              dni: String(p.dni ?? ''),
              nombre_completo: String(p.nombre_completo ?? ''),
              cargo: p.cargo ?? undefined,
              area: p.area ?? undefined,
              perfiles: [],
              adicionales: (p.examenes ?? []).map((ex) => ({
                examen_id: Number(ex.examen_id),
                nombre: String(ex.nombre || `Examen ${ex.examen_id}`),
                precio: 0,
              })),
            })),
          };
        }

        const snapPatched = asignarPerfilEnSnapshot(snapBase, {
          dnis: dnisAfectados.size > 0 ? dnisAfectados : undefined,
          perfil_id: info.perfil_id,
          perfil_nombre: info.nombre,
          emo_tipo: info.tipo_emo,
          examenes: examenesSnap,
        });
        const snapConMeta: NuevoPedidoSnapshot = {
          ...snapPatched,
          pedido_id: pedidoId,
          cotizacion_id: cotizacionId ?? snapPatched.cotizacion_id ?? null,
          generado_en: new Date().toISOString(),
        };

        setSnapshotPedidoWizard(snapConMeta);
        setPacientes(
          alinearIdsPacientesVistaConPedido(
            derivarPacientesVistaDesdeSnapshot(snapConMeta),
            raw
          )
        );
        const preview = derivarPreviewItemsDesdeSnapshot(snapConMeta);
        const itemsFromSnap = previewItemsToItemEdit(preview);
        setItems(itemsFromSnap);
        setItemsOriginales(itemsFromSnap.map((it) => ({ ...it })));
        setPreviewPedido(preview);

        try {
          const payload = buildCrearPedidoPayloadDesdeSnapshot(snapConMeta);
          if (payload?.pacientes?.length) {
            await actualizarWizardSnapshotPedido(pedidoId, payload.pacientes);
          }
        } catch {
          /* best-effort: UI ya unificada por snapshot en memoria */
        }
        if (cotizacionId) {
          try {
            await actualizarCotizacion(cotizacionId, {
              wizard_snapshot_json: snapConMeta,
              items: derivarCotizacionItemsDesdeSnapshot(snapConMeta),
            });
            const itemsApi = await obtenerItemsCotizacion(cotizacionId);
            setItemsCotizacionApi(itemsApi);
          } catch {
            /* items locales ya sincronizados desde snapshot */
          }
        }
        return;
      }

      // EXAMEN adicional
      if (snapBase) {
        const examenId = Number(info.examen_id);
        const snapPatched: NuevoPedidoSnapshot = {
          ...snapBase,
          generado_en: new Date().toISOString(),
          pedido_id: pedidoId,
          cotizacion_id: cotizacionId ?? snapBase.cotizacion_id ?? null,
          pacientes: snapBase.pacientes.map((pac) => {
            const dni = String(pac.dni ?? '')
              .trim()
              .toLowerCase();
            if (dnisAfectados.size > 0 && !dnisAfectados.has(dni)) return pac;
            if (pac.adicionales.some((a) => Number(a.examen_id) === examenId)) return pac;
            const yaEnPerfil = pac.perfiles.some((pr) =>
              pr.examenes.some((e) => Number(e.examen_id) === examenId)
            );
            if (yaEnPerfil) return pac;
            return {
              ...pac,
              adicionales: [
                ...pac.adicionales,
                {
                  examen_id: examenId,
                  nombre: info.nombre,
                  precio: 0,
                },
              ],
            };
          }),
        };
        setSnapshotPedidoWizard(snapPatched);
        setPacientes(
          alinearIdsPacientesVistaConPedido(
            derivarPacientesVistaDesdeSnapshot(snapPatched),
            raw
          )
        );
        const preview = derivarPreviewItemsDesdeSnapshot(snapPatched);
        setItems(previewItemsToItemEdit(preview));
        setPreviewPedido(preview);
        try {
          const payload = buildCrearPedidoPayloadDesdeSnapshot(snapPatched);
          if (payload?.pacientes?.length) {
            await actualizarWizardSnapshotPedido(pedidoId, payload.pacientes);
          }
        } catch {
          /* ignore */
        }
      } else {
        const enriched = await enriquecerPacientesConExamenesAdicionales(
          raw,
          obtenerExamenesPorTipo
        );
        setPacientes(enriched);
      }

      if (cotizacionId) {
        try {
          const itemsApi = await obtenerItemsCotizacion(cotizacionId);
          setItemsCotizacionApi(itemsApi);
        } catch {
          /* ignore */
        }
      }
    },
    [
      pedido?.id,
      pedido?.empresa_id,
      pedido?.sede_id,
      cotizacionId,
      obtenerExamenesPorTipo,
      obtenerItemsCotizacion,
      actualizarWizardSnapshotPedido,
      actualizarCotizacion,
      pacientes,
      snapshotPedidoWizard,
    ]
  );

  const aplicarPreciosBdEnItems = useCallback(() => {
    setItems((prev) =>
      prev.map((it) => ({ ...it, precio_final: Number(it.precio_base) || 0 }))
    );
    setPrecioRawPorExamenId({});
  }, []);

  const handleAplicarPreciosBd = useCallback(() => {
    aplicarPreciosBdEnItems();
  }, [aplicarPreciosBdEnItems]);

  const aplicarAjusteATodos = useCallback(() => {
    const pct = parseFloat(ajustePctInput.replace(',', '.'));
    if (isNaN(pct)) return;
    const factor = 1 + pct / 100;
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        precio_final:
          Math.round(Math.max(0, (Number(it.precio_base) || 0) * factor) * 100) / 100,
      }))
    );
    setPrecioRawPorExamenId({});
  }, [ajustePctInput]);

  const handlePrecioExamenGlobalChange = useCallback(
    (examenId: number, t: string) => {
      const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
      const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
      const valid = match ? match[0] : '';
      if (soloNumerosYPunto !== valid) return;
      const num = parseFloat(valid) || 0;
      aplicarPrecioGlobalPorExamenId(examenId, num, valid);
    },
    [aplicarPrecioGlobalPorExamenId]
  );

  /** Lista plana: totales por examen (varias líneas internas → una fila). */
  const itemsListaAgregados = useMemo(() => {
    const lineasExamen = itemsParaAgrupar.filter(
      (it) => getTipoItem(it) !== 'PERFIL' && Number(it.examen_id) > 0
    );
    const agregados = agregarItemsListaPorExamenId(lineasExamen);
    return agregados.map((pv) => {
      const exId = Number(pv.examen_id);
      const listaOrigenResumen = resumenPerfilesOrigenParaExamen(itemsParaAgrupar, exId);
      const origIdx = itemsParaRender.findIndex((i) => Number(i.examen_id) === exId);
      const orig = origIdx >= 0 ? itemsParaRender[origIdx] : null;
      return {
        item: {
          ...(orig ?? {
            tipo_item: getTipoItem(pv),
            perfil_id: pv.perfil_id ?? null,
            tipo_emo: pv.tipo_emo ?? null,
            examen_id: pv.examen_id,
            nombre: pv.nombre,
            precio_base: pv.precio_base,
            precio_final: pv.precio_final,
            perfil_origen_id: null,
            perfil_origen_nombre: null,
            perfil_origen_tipo_emo: null,
            key: itemKey(pv),
          }),
          cantidad: pv.cantidad,
          precio_final: getPrecioGlobalPorExamenId(exId),
        } as ItemEdit,
        listaOrigenResumen,
        originalIndex: origIdx >= 0 ? origIdx : 0,
      };
    });
  }, [itemsParaAgrupar, itemsParaRender, getPrecioGlobalPorExamenId]);

  const itemsListaFiltrados = useMemo(() => {
    const q = buscarExamenTabla.trim().toLowerCase();
    return itemsListaAgregados
      .filter(({ item }) => !q || item.nombre.toLowerCase().includes(q))
      .filter(({ item }) => {
        if (esRevisionManager || !soloConVariacion) return true;
        return Math.abs(item.precio_final - item.precio_base) > 0.001;
      });
  }, [itemsListaAgregados, buscarExamenTabla, soloConVariacion, esRevisionManager]);

  const listaRowsParaPanel = useMemo((): CotizacionListaRow[] =>
    itemsListaFiltrados.map(({ item, listaOrigenResumen }) => ({
      examenId: Number(item.examen_id) || 0,
      nombre: item.nombre,
      cantidad: item.cantidad,
      precio_final: item.precio_final,
      listaOrigenResumen: listaOrigenResumen ?? [],
    })),
    [itemsListaFiltrados]
  );

  const previewPasaFiltro = useCallback(
    (idx: number) => {
      const it = itemsParaAgrupar[idx];
      if (!it) return false;
      const q = buscarExamenTabla.trim().toLowerCase();
      if (q && !it.nombre.toLowerCase().includes(q)) return false;
      if (soloConVariacion && mostrarReferenciaBd) {
        const exId = Number(it.examen_id);
        const precioActual =
          exId > 0 ? getPrecioGlobalPorExamenId(exId) : Number(it.precio_final) || 0;
        return Math.abs(precioActual - (Number(it.precio_base) || 0)) > 0.001;
      }
      return true;
    },
    [
      itemsParaAgrupar,
      buscarExamenTabla,
      soloConVariacion,
      mostrarReferenciaBd,
      getPrecioGlobalPorExamenId,
    ]
  );

  const itemsToApi = useCallback(
    () => items.map((i) => ({
      tipo_item: i.tipo_item,
      perfil_id: i.perfil_id ?? null,
      tipo_emo: i.tipo_emo ?? null,
      examen_id: i.examen_id ?? null,
      nombre: i.nombre,
      cantidad: i.cantidad,
      precio_base: i.precio_base,
      precio_final: i.precio_final,
      perfil_origen_id: i.perfil_origen_id ?? null,
      perfil_origen_nombre: i.perfil_origen_nombre ?? null,
      perfil_origen_tipo_emo: i.perfil_origen_tipo_emo ?? null,
    })),
    [items]
  );

  /**
   * Persiste snapshot wizard en el pedido y devuelve ítems API derivados del snapshot.
   * Sin snapshot, devuelve el mapeo clásico desde `items`.
   */
  const resolverItemsParaPersistencia = useCallback(async () => {
    if (snapshotPedidoWizard) {
      const snap = aplicarPreciosCotizacionEnSnapshot(snapshotPedidoWizard, items);
      const apiItems = derivarCotizacionItemsDesdeSnapshot(snap);
      if (cotizacionId) {
        await actualizarCotizacion(cotizacionId, {
          items: apiItems,
          wizard_snapshot_json: snap,
        });
        setSnapshotPedidoWizard(snap);
        if (!cotizacion?.es_complementaria && pedido?.id) {
          const payload = buildCrearPedidoPayloadDesdeSnapshot(snap);
          if (payload?.pacientes?.length) {
            await actualizarWizardSnapshotPedido(pedido.id, payload.pacientes);
          }
        }
        return apiItems;
      }
    }
    return itemsToApi();
  }, [
    snapshotPedidoWizard,
    pedido?.id,
    items,
    cotizacion?.es_complementaria,
    cotizacionId,
    actualizarWizardSnapshotPedido,
    actualizarCotizacion,
    itemsToApi,
  ]);

  const handleGuardarCambios = useCallback(async () => {
    if (!cotizacionId) return;
    if (items.length === 0) {
      Alert.alert('Sin ítems', 'La cotización no tiene ítems. Agregue al menos uno antes de guardar.');
      return;
    }
    setGuardando(true);
    try {
      const apiItems = await resolverItemsParaPersistencia();
      await actualizarCotizacion(cotizacionId, { items: apiItems });
      setItemsOriginales(items.map((it) => ({ ...it })));
      if (esComplementariaNegativaAusencia) {
        Alert.alert('Guardado', 'Los montos del ajuste se guardaron. Puedes confirmarlo cuando estén listos.');
      } else {
        Alert.alert('Guardado', 'Los cambios se guardaron correctamente.', [
          { text: 'OK', onPress: () => router.back() },
        ]);
      }
    } catch {
      // error shown by hook
    } finally {
      setGuardando(false);
    }
  }, [cotizacionId, items, actualizarCotizacion, resolverItemsParaPersistencia, esComplementariaNegativaAusencia]);

  const handleGuardarRevisionManager = useCallback(
    async (aprobar: boolean) => {
      if (!cotizacionId || items.length === 0) return;
      setGuardandoRevisionManager(true);
      try {
        const apiItems = await resolverItemsParaPersistencia();
        await actualizarCotizacion(cotizacionId, {
          items: apiItems,
          notas_manager: notasManager.trim() || undefined,
          ...(aprobar ? { estado: 'APROBADA_POR_MANAGER' as const } : {}),
        });
        router.replace('/(tabs)/bandeja-entrada');
      } catch {
        // error shown by hook
      } finally {
        setGuardandoRevisionManager(false);
        setConfirmarAprobarManagerVisible(false);
      }
    },
    [cotizacionId, items.length, resolverItemsParaPersistencia, notasManager, actualizarCotizacion]
  );

  const handleVolverBandeja = useCallback(() => {
    router.replace('/(tabs)/bandeja-entrada');
  }, []);

  const handleEnviarAlManager = useCallback(async () => {
    if (!cotizacionId) return;
    setEnviandoAlManager(true);
    try {
      const apiItems = await resolverItemsParaPersistencia();
      await actualizarCotizacion(cotizacionId, { items: apiItems });
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_MANAGER', {
        notas_manager: notasAlManager.trim() || undefined,
      });
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_MANAGER' } : null));
    } catch {
      // error shown by hook
    } finally {
      setEnviandoAlManager(false);
    }
  }, [cotizacionId, notasAlManager, actualizarCotizacion, actualizarEstado, resolverItemsParaPersistencia]);

  const handleEnviarAlCliente = useCallback(async () => {
    if (!cotizacionId) return;
    setEnviandoAlCliente(true);
    try {
      if (huboCambios || (esComplementariaCliente && snapshotPedidoWizard)) {
        await resolverItemsParaPersistencia();
        setItemsOriginales(items.map((it) => ({ ...it })));
      }
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_CLIENTE');
      setCotizacion((prev) => (prev ? { ...prev, estado: 'ENVIADA_AL_CLIENTE' } : null));
    } catch {
      // error shown by hook
    } finally {
      setEnviandoAlCliente(false);
    }
  }, [
    cotizacionId,
    huboCambios,
    esComplementariaCliente,
    snapshotPedidoWizard,
    resolverItemsParaPersistencia,
    items,
    actualizarEstado,
  ]);

  const requiereManagerNoComplementaria =
    requiereAprobacionManager && !esComplementariaCliente;

  const mostrarMensajeAlCliente =
    (esRevisionDeCotizacionDeCliente &&
      huboCambios &&
      (!requiereAprobacionManager || esComplementariaCliente)) ||
    (puedeEnviarAlManager && !esRevisionDeCotizacionDeCliente && !requiereAprobacionManager);

  const handleEnviarDirectoAlCliente = useCallback(async () => {
    if (!cotizacionId || items.length === 0) return;
    setEnviandoAlCliente(true);
    try {
      const notas = mensajeAlCliente.trim() || undefined;
      const apiItems = await resolverItemsParaPersistencia();
      await actualizarCotizacion(cotizacionId, { items: apiItems });
      await actualizarEstado(cotizacionId, 'ENVIADA_AL_CLIENTE', { notas_manager: notas });
      setCotizacion((prev) =>
        prev ? { ...prev, estado: 'ENVIADA_AL_CLIENTE', notas_manager: notas ?? prev.notas_manager } : null
      );
      Alert.alert(
        esComplementariaCliente ? 'Complementaria enviada al cliente' : 'Enviada al cliente',
        esComplementariaCliente
          ? 'El cliente deberá aprobar los precios antes de que se adjunte la complementaria al pedido.'
          : 'Tus cambios se enviaron al cliente para su aprobación.',
        [{ text: 'OK', onPress: () => router.back() }]
      );
    } catch {
      // error shown by hook
    } finally {
      setEnviandoAlCliente(false);
    }
  }, [
    cotizacionId,
    items.length,
    mensajeAlCliente,
    actualizarCotizacion,
    actualizarEstado,
    resolverItemsParaPersistencia,
    esComplementariaCliente,
  ]);

  const [aprobandoSinCambios, setAprobandoSinCambios] = useState(false);
  /** Resultado del último import de precios desde archivo (PDF/Excel). */
  const [resultadoImportPrecios, setResultadoImportPrecios] = useState<{
    fileName: string;
    totalDetectados: number;
    actualizados: Array<{ nombreItem: string; nombreArchivo: string; precio: number }>;
    noEncontrados: PrecioImportado[];
  } | null>(null);

  /**
   * Aplica un lote de precios extraídos del archivo a los `items` actuales.
   * Misma estrategia que `ver-cotizacion-preview.tsx`: match estricto y fallback fuzzy.
   */
  const aplicarPreciosImportados = useCallback(
    (precios: PrecioImportado[], fileName: string) => {
      const nombrePorIdx = items.map((it) =>
        nombreMostrar({
          tipo_item: it.tipo_item,
          perfil_id: it.perfil_id ?? null,
          tipo_emo: it.tipo_emo ?? null,
          examen_id: it.examen_id ?? null,
          nombre: it.nombre,
          cantidad: it.cantidad,
          precio_base: it.precio_base,
        } as ItemBase)
      );

      const usados = new Set<number>();
      const actualizaciones: Array<{ idx: number; precio: number; nombreArchivo: string }> = [];
      const noEncontrados: PrecioImportado[] = [];

      for (const p of precios) {
        let mejor: { idx: number; score: number } | null = null;
        for (let i = 0; i < items.length; i++) {
          if (usados.has(i)) continue;
          if (coincidenNombreExamenImport(p.texto, nombrePorIdx[i])) {
            mejor = { idx: i, score: 1 };
            break;
          }
        }
        if (!mejor) {
          for (let i = 0; i < items.length; i++) {
            if (usados.has(i)) continue;
            const s = scoreCoincidenciaExamenImport(p.texto, nombrePorIdx[i]);
            if (s >= 0.45 && (!mejor || s > mejor.score)) mejor = { idx: i, score: s };
          }
        }
        if (!mejor) {
          noEncontrados.push(p);
          continue;
        }
        usados.add(mejor.idx);
        actualizaciones.push({ idx: mejor.idx, precio: p.precio, nombreArchivo: p.texto });
      }

      if (actualizaciones.length > 0) {
        setItems((prev) =>
          prev.map((it, i) => {
            const u = actualizaciones.find((a) => a.idx === i);
            return u ? { ...it, precio_final: u.precio } : it;
          })
        );
      }

      setResultadoImportPrecios({
        fileName,
        totalDetectados: precios.length,
        actualizados: actualizaciones.map((a) => ({
          nombreItem: nombrePorIdx[a.idx],
          nombreArchivo: a.nombreArchivo,
          precio: a.precio,
        })),
        noEncontrados,
      });
    },
    [items]
  );

  /** Pick archivo → extraer precios → aplicar → mostrar resultado. */
  const handleImportarPreciosArchivo = useCallback(async () => {
    const preview = await elegirYParsear({ context: 'cotizacion' });
    if (!preview) return;
    const precios = extraerPreciosDesdeArchivo(preview);
    if (precios.length === 0) {
      setResultadoImportPrecios({
        fileName: preview.fileName,
        totalDetectados: 0,
        actualizados: [],
        noEncontrados: [],
      });
      return;
    }
    aplicarPreciosImportados(precios, preview.fileName);
  }, [elegirYParsear, aplicarPreciosImportados]);
  const avisarCrossPlatform = useCallback((titulo: string, mensaje: string) => {
    if (Platform.OS === 'web') {
      // eslint-disable-next-line no-alert
      if (typeof window !== 'undefined') window.alert(`${titulo}\n\n${mensaje}`);
      return;
    }
    Alert.alert(titulo, mensaje);
  }, []);

  const confirmarAprobacionSinCambios = useCallback(async () => {
    if (!cotizacionId) return;
    setAprobandoSinCambios(true);
    setErrorAprobacion(null);
    try {
      if (esComplementariaCliente || snapshotPedidoWizard) {
        await resolverItemsParaPersistencia();
        setItemsOriginales(items.map((it) => ({ ...it })));
      } else if (esComplementariaNegativaAusencia && huboCambios) {
        const apiItems = await resolverItemsParaPersistencia();
        await actualizarCotizacion(cotizacionId, { items: apiItems });
        setItemsOriginales(items.map((it) => ({ ...it })));
      }
      await actualizarEstado(cotizacionId, 'APROBADA');
      setCotizacion((prev) => (prev ? { ...prev, estado: 'APROBADA' } : null));
      setModalAprobacionVisible(false);
      router.back();
    } catch (err) {
      setErrorAprobacion(err instanceof Error ? err.message : 'No se pudo aprobar la cotización.');
    } finally {
      setAprobandoSinCambios(false);
    }
  }, [
    cotizacionId,
    actualizarEstado,
    actualizarCotizacion,
    esComplementariaNegativaAusencia,
    esComplementariaCliente,
    snapshotPedidoWizard,
    huboCambios,
    items,
    resolverItemsParaPersistencia,
  ]);

  const confirmarEliminarBorrador = useCallback(async () => {
    if (!cotizacionId) return;
    setEliminandoCotizacion(true);
    setErrorEliminar(null);
    try {
      await eliminarCotizacion(cotizacionId);
      setModalEliminarVisible(false);
      router.back();
    } catch (err) {
      setErrorEliminar(err instanceof Error ? err.message : 'No se pudo eliminar la cotización');
    } finally {
      setEliminandoCotizacion(false);
    }
  }, [cotizacionId, eliminarCotizacion, router]);

  const handleConfirmarAjusteAusencia = useCallback(() => {
    if (!cotizacionId) return;
    if (items.length === 0) {
      avisarCrossPlatform('Sin ítems', 'Agrega al menos un ítem antes de confirmar el ajuste.');
      return;
    }
    if (bloqueadoPorFacturaPendiente) {
      avisarCrossPlatform(
        'Factura pendiente',
        'Elimina la factura del pedido antes de confirmar este ajuste.'
      );
      return;
    }
    setErrorAprobacion(null);
    setModalAprobacionVisible(true);
  }, [cotizacionId, items.length, bloqueadoPorFacturaPendiente, avisarCrossPlatform]);

  /**
   * Vendedor aprueba la cotización del cliente tal cual: marca APROBADA y el
   * pedido pasa a COTIZACION_APROBADA, listo para facturación.
   */
  const handleAprobarSinCambios = useCallback(() => {
    if (!cotizacionId) return;
    if (huboCambios) {
      avisarCrossPlatform(
        'Hay cambios sin enviar',
        esComplementariaCliente
          ? 'Modificaste precios. Devuelve la complementaria al cliente para que los apruebe antes de aceptarla.'
          : 'Modificaste la cotización. Devuélvela al cliente para su aprobación.'
      );
      return;
    }
    if (requiereAprobacionManager && !esComplementariaCliente) {
      avisarCrossPlatform(
        'Requiere aprobación del manager',
        'Hay al menos un examen con variación mayor al 20% respecto al precio base de BD. Debe enviar la cotización al manager.'
      );
      return;
    }
    setErrorAprobacion(null);
    setModalAprobacionVisible(true);
  }, [
    cotizacionId,
    requiereAprobacionManager,
    esComplementariaCliente,
    huboCambios,
    avisarCrossPlatform,
  ]);

  const handleRechazarCotizacionCliente = useCallback(async () => {
    if (!cotizacionId) return;
    const motivo = mensajeRechazoVendedor.trim();
    if (!motivo) {
      setErrorRechazoVendedor('Indica el motivo del rechazo.');
      return;
    }
    setRechazandoCotizacion(true);
    setErrorRechazoVendedor(null);
    try {
      await actualizarEstado(cotizacionId, 'RECHAZADA', {
        mensaje_rechazo: motivo,
      });
      setCotizacion((prev) =>
        prev
          ? {
              ...prev,
              estado: 'RECHAZADA',
              mensaje_rechazo: motivo,
            }
          : null
      );
      setModalRechazoVisible(false);
      setMensajeRechazoVendedor('');
      router.back();
    } catch (err) {
      setErrorRechazoVendedor(err instanceof Error ? err.message : 'No se pudo rechazar la cotización.');
    } finally {
      setRechazandoCotizacion(false);
    }
  }, [cotizacionId, actualizarEstado, mensajeRechazoVendedor]);

  const tituloPantalla = useMemo(() => {
    if (esRevisionManager) {
      return yaAprobadaRevisionManager ? 'Cotización revisada' : 'Revisar cotización';
    }
    if (esComplementariaCliente) return 'Revisar complementaria';
    if (esComplementariaNegativaAusencia) return 'Ajuste por ausencia';
    if (readOnly) return 'Ver cotización';
    return 'Editar cotización';
  }, [
    esRevisionManager,
    yaAprobadaRevisionManager,
    esComplementariaCliente,
    esComplementariaNegativaAusencia,
    readOnly,
  ]);

  const headerAccent = esRevisionManager
    ? '#6366f1'
    : esComplementariaCliente || esComplementariaNegativaAusencia
      ? '#ea580c'
      : '#7c3aed';

  // ─── Renderizado de estados especiales ───────────────────────────────────
  if (!cotizacionId) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={() => router.back()}>
        <View style={styles.centeredMsg}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.centeredMsgText}>Cotización no especificada</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loading) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={() => router.back()}>
        <View style={styles.centeredMsg}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={[styles.centeredMsgText, { color: textMuted as string }]}>Cargando cotización…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (loadError || !cotizacion) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={() => router.back()}>
        <View style={styles.centeredMsg}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.centeredMsgText}>{loadError || 'Cotización no encontrada'}</ThemedText>
          <TouchableOpacity
            style={[styles.retryBtn, { borderColor: primaryColor }]}
            onPress={cargarTodo}
          >
            <ThemedText style={[styles.retryText, { color: primaryColor }]}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      </TuSaludScreenShell>
    );
  }

  const estadoInfo = getEstadoInfo(cotizacion.estado, cotizacion.creador_tipo);

  const footerNode = (
    <>
      {esRevisionManager && items.length > 0 && (
        <View style={[styles.footer, { borderTopColor: headerAccent + '25', backgroundColor: cardBackground }]}>
          {yaAprobadaRevisionManager ? (
            <View style={[styles.razonEnvioBox, { backgroundColor: '#ecfdf5', borderColor: '#86efac' }]}>
              <Ionicons name="checkmark-circle-outline" size={16} color="#16a34a" />
              <ThemedText style={[styles.razonEnvioText, { color: '#166534' }]}>
                Vista de solo lectura. Esta cotización ya fue aprobada y está lista para enviar al cliente.
              </ThemedText>
            </View>
          ) : (
            <View style={[styles.notasWrap, { borderColor: headerAccent + '28' }]}>
              <ThemedText style={[styles.notasLabel, { color: headerAccent }]}>
                Notas de revisión (opcional)
              </ThemedText>
              <TextInput
                style={[
                  styles.notasInput,
                  {
                    borderColor: headerAccent + '35',
                    color: textColor as string,
                    backgroundColor: inputSurfaceColor,
                  },
                ]}
                placeholder="Ej: descuento acordado, precios alineados a convenio…"
                placeholderTextColor={textMuted as string}
                value={notasManager}
                onChangeText={setNotasManager}
                multiline
                numberOfLines={2}
              />
            </View>
          )}
          <View style={[styles.footerActions, compact && styles.footerActionsStack]}>
            <TouchableOpacity
              style={[styles.btnFooter, compact && styles.btnFooterStack, styles.btnSecundario, { borderColor: borderSoft }]}
              onPress={handleVolverBandeja}
              disabled={guardandoRevisionManager}
            >
              <Ionicons name="arrow-back-outline" size={20} color={textMuted as string} />
              <ThemedText style={styles.btnFooterText}>Bandeja</ThemedText>
            </TouchableOpacity>
            {!yaAprobadaRevisionManager ? (
              <>
                <TouchableOpacity
                  style={[
                    styles.btnFooter,
                    compact && styles.btnFooterStack,
                    styles.btnSecundario,
                    { borderColor: headerAccent + '55' },
                    guardandoRevisionManager && { opacity: 0.5 },
                  ]}
                  onPress={() => handleGuardarRevisionManager(false)}
                  disabled={guardandoRevisionManager}
                >
                  {guardandoRevisionManager ? (
                    <ActivityIndicator size="small" color={headerAccent} />
                  ) : (
                    <>
                      <Ionicons name="save-outline" size={20} color={headerAccent} />
                      <ThemedText style={[styles.btnFooterText, { color: headerAccent }]}>
                        Guardar cambios
                      </ThemedText>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.btnFooter,
                    compact && styles.btnFooterStack,
                    styles.btnPrimario,
                    { backgroundColor: headerAccent },
                    guardandoRevisionManager && { opacity: 0.6 },
                  ]}
                  onPress={() => setConfirmarAprobarManagerVisible(true)}
                  disabled={guardandoRevisionManager}
                >
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>
                    Aprobar cotización
                  </ThemedText>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        </View>
      )}
      {!esRevisionManager && !readOnly && items.length > 0 && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '18', backgroundColor: cardBackground }]}>
          {/* Mensaje contextual */}
          {esComplementariaNegativaAusencia ? (
            <View style={[styles.razonEnvioBox, { backgroundColor: '#fff7ed', borderColor: '#fed7aa' }]}>
              <Ionicons name="remove-circle-outline" size={16} color="#ea580c" />
              <ThemedText style={[styles.razonEnvioText, { color: '#9a3412' }]}>
                Ajuste por exámenes no realizados. No requiere aprobación del cliente: revisa los montos y confírmalo para que quede como complementaria aprobada en el pedido y en la factura.
              </ThemedText>
            </View>
          ) : esRevisionDeCotizacionDeCliente ? (
            <View style={[styles.razonEnvioBox, { backgroundColor: primaryColor + '0A', borderColor: primaryColor + '25' }]}>
              <Ionicons
                name={
                  requiereManagerNoComplementaria
                    ? 'warning-outline'
                    : huboCambios
                      ? 'create-outline'
                      : 'checkmark-circle-outline'
                }
                size={16}
                color={requiereManagerNoComplementaria ? '#b45309' : huboCambios ? '#b45309' : '#16a34a'}
              />
              <ThemedText
                style={[
                  styles.razonEnvioText,
                  {
                    color: requiereManagerNoComplementaria
                      ? '#b45309'
                      : huboCambios
                        ? '#b45309'
                        : '#16a34a',
                  },
                ]}
              >
                {requiereManagerNoComplementaria
                  ? huboCambios
                    ? 'Has hecho cambios y algún precio supera ±20% del base — envía al manager.'
                    : 'Sin cambios tuyos, pero hay precios que superan ±20% del base — envía al manager.'
                  : huboCambios
                    ? esComplementariaCliente
                      ? 'Has hecho cambios. Devuelve la complementaria al cliente para su aprobación.'
                      : 'Has hecho cambios. Devuelve al cliente para su aprobación.'
                    : esComplementariaCliente
                      ? 'Sin cambios. Aprueba y los exámenes se aplicarán al pedido junto a la cotización principal.'
                      : 'No has hecho cambios. Puedes aprobar la cotización tal cual el cliente la envió.'}
              </ThemedText>
            </View>
          ) : puedeEnviarAlManager ? (
            <View style={[styles.razonEnvioBox, { backgroundColor: primaryColor + '0A', borderColor: primaryColor + '25' }]}>
              <Ionicons
                name={requiereAprobacionManager ? 'warning-outline' : 'checkmark-circle-outline'}
                size={16}
                color={requiereAprobacionManager ? '#b45309' : '#16a34a'}
              />
              <ThemedText style={[styles.razonEnvioText, { color: requiereAprobacionManager ? '#b45309' : '#16a34a' }]}>
                {requiereAprobacionManager
                  ? 'Algún precio supera ±20% del base — se requiere aprobación del manager.'
                  : 'Todos los precios están dentro del margen — puede enviar directo al cliente.'}
              </ThemedText>
            </View>
          ) : null}

          {requiereManagerNoComplementaria &&
            (puedeEnviarAlManager || esRevisionDeCotizacionDeCliente) && (
            <View style={[styles.notasWrap, { borderColor: primaryColor + '28' }]}>
              <ThemedText style={[styles.notasLabel, { color: primaryColor }]}>Nota al manager (opcional)</ThemedText>
              <TextInput
                style={[styles.notasInput, { borderColor: primaryColor + '35', color: textColor as string, backgroundColor: colorScheme === 'dark' ? '#1e293b' : '#f8fafc' }]}
                placeholder="Ej: Descuento por volumen acordado con el cliente"
                placeholderTextColor={textMuted as string}
                value={notasAlManager}
                onChangeText={setNotasAlManager}
                multiline
                numberOfLines={2}
              />
            </View>
          )}
          {mostrarMensajeAlCliente ? (
            <View style={[styles.notasWrap, { borderColor: primaryColor + '28' }]}>
              <ThemedText style={[styles.notasLabel, { color: primaryColor }]}>
                Mensaje al cliente (opcional)
              </ThemedText>
              <TextInput
                style={[styles.notasInput, { borderColor: primaryColor + '35', color: textColor as string, backgroundColor: colorScheme === 'dark' ? '#1e293b' : '#f8fafc' }]}
                placeholder="Ej: Ajustamos precios según el convenio acordado"
                placeholderTextColor={textMuted as string}
                value={mensajeAlCliente}
                onChangeText={setMensajeAlCliente}
                multiline
                numberOfLines={2}
              />
            </View>
          ) : null}
          {bloqueadoPorFacturaPendiente ? (
            <View style={[styles.razonEnvioBox, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
              <Ionicons name="lock-closed-outline" size={16} color="#dc2626" />
              <ThemedText style={[styles.razonEnvioText, { color: '#7f1d1d' }]}>
                Este pedido tiene una factura pendiente. Elimínala antes de aceptar o rechazar la cotización complementaria.
              </ThemedText>
            </View>
          ) : null}
          <View style={[styles.footerActions, compact && styles.footerActionsStack]}>
            {!esComplementariaCliente ? (
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnSecundario, compact && styles.btnFooterStack, { borderColor: primaryColor }]}
                onPress={handleGuardarCambios}
                disabled={guardando}
              >
                {guardando ? <ActivityIndicator size="small" color={primaryColor} /> : (
                  <>
                    <Ionicons name="save-outline" size={20} color={primaryColor} />
                    <ThemedText style={[styles.btnFooterText, { color: primaryColor }]}>Guardar</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            ) : null}

            {/* Vendor revisando cot. del cliente: «Aprobar» o «Devolver con cambios». */}
            {esRevisionDeCotizacionDeCliente && !huboCambios && !requiereManagerNoComplementaria && !bloqueadoPorFacturaPendiente && (
              <>
                <TouchableOpacity
                  style={[styles.btnFooter, compact && styles.btnFooterStack, styles.btnPrimario, { backgroundColor: '#16a34a' }]}
                  onPress={handleAprobarSinCambios}
                  disabled={aprobandoSinCambios}
                >
                  {aprobandoSinCambios ? <ActivityIndicator size="small" color="#fff" /> : (
                    <>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>
                    {esComplementariaCliente ? 'Aceptar' : 'Aprobar'}
                  </ThemedText>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btnFooter, compact && styles.btnFooterStack, { borderColor: '#dc2626', borderWidth: 1.5 }]}
                  onPress={() => {
                    setMensajeRechazoVendedor('');
                    setErrorRechazoVendedor(null);
                    setModalRechazoVisible(true);
                  }}
                  disabled={rechazandoCotizacion}
                >
                  <Ionicons name="close-circle-outline" size={20} color="#dc2626" />
                  <ThemedText style={[styles.btnFooterText, { color: '#dc2626' }]}>Rechazar</ThemedText>
                </TouchableOpacity>
              </>
            )}
            {esRevisionDeCotizacionDeCliente && requiereManagerNoComplementaria && !bloqueadoPorFacturaPendiente && (
              <>
                <TouchableOpacity
                  style={[styles.btnFooter, compact && styles.btnFooterStack, styles.btnPrimario, { backgroundColor: primaryColor }]}
                  onPress={handleEnviarAlManager}
                  disabled={enviandoAlManager}
                >
                  {enviandoAlManager ? <ActivityIndicator size="small" color="#fff" /> : (
                    <>
                      <Ionicons name="person" size={20} color="#fff" />
                      <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Enviar al manager</ThemedText>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btnFooter, compact && styles.btnFooterStack, { borderColor: '#dc2626', borderWidth: 1.5 }]}
                  onPress={() => {
                    setMensajeRechazoVendedor('');
                    setErrorRechazoVendedor(null);
                    setModalRechazoVisible(true);
                  }}
                  disabled={rechazandoCotizacion}
                >
                  <Ionicons name="close-circle-outline" size={20} color="#dc2626" />
                  <ThemedText style={[styles.btnFooterText, { color: '#dc2626' }]}>Rechazar</ThemedText>
                </TouchableOpacity>
              </>
            )}
            {esRevisionDeCotizacionDeCliente &&
              huboCambios &&
              (!requiereAprobacionManager || esComplementariaCliente) &&
              !bloqueadoPorFacturaPendiente && (
              <>
                <TouchableOpacity
                  style={[styles.btnFooter, compact && styles.btnFooterStack, styles.btnPrimario, { backgroundColor: primaryColor }]}
                  onPress={handleEnviarDirectoAlCliente}
                  disabled={enviandoAlCliente}
                >
                  {enviandoAlCliente ? <ActivityIndicator size="small" color="#fff" /> : (
                    <>
                      <Ionicons name="send" size={20} color="#fff" />
                      <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Devolver al cliente</ThemedText>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btnFooter, compact && styles.btnFooterStack, { borderColor: '#dc2626', borderWidth: 1.5 }]}
                  onPress={() => {
                    setMensajeRechazoVendedor('');
                    setErrorRechazoVendedor(null);
                    setModalRechazoVisible(true);
                  }}
                  disabled={rechazandoCotizacion}
                >
                  <Ionicons name="close-circle-outline" size={20} color="#dc2626" />
                  <ThemedText style={[styles.btnFooterText, { color: '#dc2626' }]}>Rechazar</ThemedText>
                </TouchableOpacity>
              </>
            )}

            {esComplementariaNegativaAusencia && (
              <TouchableOpacity
                style={[
                  styles.btnFooter,
                  compact && styles.btnFooterStack,
                  styles.btnPrimario,
                  { backgroundColor: bloqueadoPorFacturaPendiente ? '#94a3b8' : '#16a34a' },
                ]}
                onPress={handleConfirmarAjusteAusencia}
                disabled={aprobandoSinCambios || bloqueadoPorFacturaPendiente}
              >
                {aprobandoSinCambios ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-done-outline" size={20} color="#fff" />
                    <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>
                      Confirmar ajuste
                    </ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}

            {/* Vendor creando/editando su propia cotización (BORRADOR): flujo legacy. */}
            {puedeEnviarAlManager &&
              !esRevisionDeCotizacionDeCliente &&
              !esComplementariaNegativaAusencia &&
              requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, compact && styles.btnFooterStack, styles.btnPrimario, { backgroundColor: primaryColor }]}
                onPress={handleEnviarAlManager}
                disabled={enviandoAlManager}
              >
                {enviandoAlManager ? <ActivityIndicator size="small" color="#fff" /> : (
                  <>
                    <Ionicons name="person" size={20} color="#fff" />
                    <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Enviar al manager</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
            {puedeEnviarAlManager &&
              !esRevisionDeCotizacionDeCliente &&
              !esComplementariaNegativaAusencia &&
              !requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, compact && styles.btnFooterStack, styles.btnPrimario, { backgroundColor: primaryColor }]}
                onPress={handleEnviarDirectoAlCliente}
                disabled={enviandoAlCliente}
              >
                {enviandoAlCliente ? <ActivityIndicator size="small" color="#fff" /> : (
                  <>
                    <Ionicons name="send" size={20} color="#fff" />
                    <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Enviar al cliente</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
            {puedeEliminarBorrador ? (
              <TouchableOpacity
                style={[
                  styles.btnFooter,
                  compact && styles.btnFooterStack,
                  { borderColor: '#dc2626', borderWidth: 1.5 },
                ]}
                onPress={() => {
                  setErrorEliminar(null);
                  setModalEliminarVisible(true);
                }}
                disabled={eliminandoCotizacion}
              >
                <Ionicons name="trash-outline" size={20} color="#dc2626" />
                <ThemedText style={[styles.btnFooterText, { color: '#dc2626' }]}>Eliminar borrador</ThemedText>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}
      {!esRevisionManager && readOnly && puedeEnviarAlCliente && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '18', backgroundColor: cardBackground }]}>
          <TouchableOpacity
            style={[styles.btnFooter, compact && styles.btnFooterStack, styles.btnPrimario, { backgroundColor: primaryColor }]}
            onPress={handleEnviarAlCliente}
            disabled={enviandoAlCliente}
          >
            {enviandoAlCliente ? <ActivityIndicator size="small" color="#fff" /> : (
              <>
                <Ionicons name="send" size={20} color="#fff" />
                <ThemedText style={[styles.btnFooterText, styles.btnPrimarioText]}>Enviar al cliente</ThemedText>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </>
  );

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.banner, { backgroundColor: headerAccent, paddingTop: bannerTopPad }]}>
            <View style={styles.bannerTopRow}>
              <TouchableOpacity
                onPress={esRevisionManager ? handleVolverBandeja : () => router.back()}
                style={styles.bannerBack}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Ionicons name="arrow-back" size={22} color="#ffffff" />
              </TouchableOpacity>
              <View style={styles.bannerEyebrow}>
                <Ionicons name="document-text-outline" size={13} color="#ffffff" />
                <ThemedText style={styles.bannerEyebrowText} lightColor="#ffffffcc" darkColor="#ffffffcc">
                  {esRevisionManager
                    ? 'MANAGER · REVISAR COTIZACIÓN'
                    : esComplementariaCliente
                      ? 'VENTAS · COMPLEMENTARIA'
                      : readOnly
                        ? 'VENTAS · COTIZACIÓN'
                        : 'VENTAS · EDITAR COTIZACIÓN'}
                </ThemedText>
              </View>
            </View>
            <ThemedText style={styles.bannerTitle} lightColor="#ffffff" darkColor="#ffffff" numberOfLines={2}>
              {tituloPantalla}
            </ThemedText>
            <ThemedText style={styles.bannerSubtitle} lightColor="#ffffffcc" darkColor="#ffffffcc" numberOfLines={2}>
              {cotizacion.numero_cotizacion}
              {formatFecha((cotizacion as any).fecha) ? ` · ${formatFecha((cotizacion as any).fecha)}` : ''}
            </ThemedText>
            <View style={styles.bannerStatsRow}>
              <View style={[styles.estadoBadge, { backgroundColor: '#ffffff22' }]}>
                <Ionicons name={estadoInfo.icon} size={12} color="#fff" />
                <ThemedText style={[styles.estadoBadgeText, { color: '#fff' }]}>{estadoInfo.label}</ThemedText>
              </View>
              <View style={styles.bannerStatPill}>
                <Ionicons name="business-outline" size={13} color="#ffffffee" />
                <ThemedText style={styles.bannerStatLabel} lightColor="#ffffff" darkColor="#ffffff" numberOfLines={1}>
                  {String((cotizacion as any).cliente_nombre || pedido?.empresa_nombre || '—').slice(0, 28)}
                </ThemedText>
              </View>
              {pedido ? (
                <TouchableOpacity
                  style={styles.bannerStatPill}
                  onPress={() => router.push({ pathname: '/detalle-pedido', params: { id: String(pedido.id) } })}
                  activeOpacity={0.85}
                >
                  <Ionicons name="file-tray-full-outline" size={13} color="#ffffffee" />
                  <ThemedText style={styles.bannerStatLabel} lightColor="#ffffff" darkColor="#ffffff" numberOfLines={1}>
                    {pedido.numero_pedido}
                  </ThemedText>
                </TouchableOpacity>
              ) : null}
              <View style={styles.bannerStatPill}>
                <Ionicons name="flask-outline" size={13} color="#ffffffee" />
                <ThemedText style={styles.bannerStatValue} lightColor="#ffffff" darkColor="#ffffff">
                  {items.length}
                </ThemedText>
                <ThemedText style={styles.bannerStatLabel} lightColor="#ffffffcc" darkColor="#ffffffcc">
                  ítems
                </ThemedText>
              </View>
              <View style={styles.bannerStatPill}>
                <Ionicons name="cash-outline" size={13} color="#ffffffee" />
                <ThemedText style={styles.bannerStatValue} lightColor="#ffffff" darkColor="#ffffff">
                  S/ {total.toFixed(2)}
                </ThemedText>
              </View>
            </View>
          </View>

          <View style={styles.scrollInner}>
      {cotizacion.es_complementaria ? (
        <CotizacionComplementariaBanner
          numeroCotizacion={cotizacion.numero_cotizacion}
          numeroBase={cotizacionBaseMeta?.numero}
          total={total}
          onVerBase={
            cotizacionBaseMeta
              ? () =>
                  router.push({
                    pathname: '/ver-cotizacion',
                    params: { cotizacionId: String(cotizacionBaseMeta.id) },
                  })
              : undefined
          }
        />
      ) : null}

      {/* Mensaje del cliente (complementaria) o notas del manager */}
      {cotizacion.notas_manager && !(esRevisionManager && !yaAprobadaRevisionManager) ? (
        <View style={[styles.notasManagerBox, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '08' }]}>
          <View style={styles.notasManagerHeader}>
            <Ionicons name="chatbubble-ellipses-outline" size={15} color={primaryColor} />
            <ThemedText style={[styles.notasManagerTitle, { color: primaryColor }]}>
              {esComplementariaCliente ? 'Mensaje del cliente' : 'Notas del manager'}
            </ThemedText>
          </View>
          <ThemedText style={[styles.notasManagerBody, { color: textColor as string }]}>
            {cotizacion.notas_manager}
          </ThemedText>
        </View>
      ) : null}

      {/* Motivo de rechazo */}
      {cotizacion.estado === 'RECHAZADA' && (cotizacion as any).mensaje_rechazo ? (
        <View style={[styles.rechazoBox, { borderColor: '#dc262630', backgroundColor: '#dc262608' }]}>
          <View style={styles.notasManagerHeader}>
            <Ionicons name="close-circle-outline" size={15} color="#dc2626" />
            <ThemedText style={[styles.notasManagerTitle, { color: '#dc2626' }]}>Motivo del rechazo</ThemedText>
          </View>
          <ThemedText style={[styles.notasManagerBody, { color: textColor as string }]}>
            {(cotizacion as any).mensaje_rechazo}
          </ThemedText>
        </View>
      ) : null}

      {/*
        WhatsApp solo para complementarias pendientes de aprobación del cliente.
        La principal se cierra en la app; no mostramos «esperando WhatsApp».
      */}
      {mostrarWhatsapp && cotizacionId ? (
        <WhatsappEstadoCard
          cotizacionId={cotizacionId}
          variant="inline"
          ocultarSiVacio
          containerStyle={{ marginBottom: 12 }}
        />
      ) : null}

      <View style={styles.sectionTitleRow}>
        <View style={[styles.sectionTitleIcon, { backgroundColor: headerAccent + '15' }]}>
          <Ionicons
            name={esComplementariaCliente ? 'add-circle-outline' : 'pricetag-outline'}
            size={16}
            color={headerAccent}
          />
        </View>
        <View style={{ flex: 1 }}>
          <ThemedText style={[styles.sectionTitle, { color: textColor as string }]}>
            {esRevisionManager
              ? 'Revisión de precios'
              : esComplementariaCliente
                ? 'Nuevos ítems solicitados'
                : readOnly
                  ? 'Detalle de la cotización'
                  : 'Asignación de precios'}
          </ThemedText>
          <ThemedText style={[styles.sectionSubtitle, { color: textMuted as string }]}>
            {esRevisionManager
              ? yaAprobadaRevisionManager
                ? 'Consulte perfiles, lista o personas. Los exámenes adicionales aparecen en Personas o en Extras.'
                : 'Revise precios en perfiles, lista o personas. Los adicionales se ven en Personas o en el grupo Extras.'
              : readOnly
                ? 'Revise perfiles, lista o personas según la pestaña.'
                : esComplementariaCliente
                  ? 'Ajuste precios si es necesario. Los exámenes y cantidades son los que el cliente solicitó.'
                  : 'Deslice a la derecha para quitar un ítem. Busque y ajuste precios con las herramientas.'}
          </ThemedText>
        </View>
      </View>

      {!readOnly ? (
        <View style={[styles.toolsCard, { borderColor: headerAccent + '22', backgroundColor: cardBackground }]}>
          <TouchableOpacity
            style={styles.toolsCardHead}
            onPress={() => setHerramientasExpandidas((v) => !v)}
            activeOpacity={0.85}
          >
            <View style={[styles.toolsCardHeadIcon, { backgroundColor: headerAccent + '14' }]}>
              <Ionicons name="options-outline" size={18} color={headerAccent} />
            </View>
            <ThemedText style={[styles.toolsCardTitle, { color: textColor as string, flex: 1 }]}>
              Herramientas
            </ThemedText>
            <Ionicons
              name={herramientasExpandidas ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={headerAccent}
            />
          </TouchableOpacity>

          {herramientasExpandidas ? (
            <>
              <View style={[styles.toolsSection, { borderTopColor: borderSoft }]}>
                <View style={styles.toolsSearchHead}>
                  <ThemedText style={[styles.toolsSectionLabel, { color: textMuted as string }]}>
                    Buscar en la lista
                  </ThemedText>
                  <TouchableOpacity
                    style={[
                      styles.toolsFilterToggle,
                      { borderColor: headerAccent + '40' },
                      soloConVariacion && { backgroundColor: headerAccent, borderColor: headerAccent },
                    ]}
                    onPress={() => setSoloConVariacion((v) => !v)}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="pricetag-outline"
                      size={14}
                      color={soloConVariacion ? '#fff' : headerAccent}
                    />
                    <ThemedText
                      style={[
                        styles.toolsFilterToggleText,
                        { color: soloConVariacion ? '#fff' : headerAccent },
                      ]}
                    >
                      Solo variación
                    </ThemedText>
                  </TouchableOpacity>
                </View>
                <View
                  style={[
                    styles.toolsSearchWrap,
                    { borderColor: borderSoft, backgroundColor: inputSurfaceColor },
                  ]}
                >
                  <Ionicons name="search" size={18} color={headerAccent} />
                  <TextInput
                    style={[styles.toolsSearchInput, { color: textColor as string }]}
                    placeholder="Nombre del examen o perfil…"
                    placeholderTextColor={textMuted as string}
                    value={buscarExamenTabla}
                    onChangeText={setBuscarExamenTabla}
                    autoCapitalize="none"
                  />
                  {buscarExamenTabla.length > 0 ? (
                    <TouchableOpacity onPress={() => setBuscarExamenTabla('')} hitSlop={8}>
                      <Ionicons name="close-circle" size={18} color={textMuted as string} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              {items.length > 0 ? (
                <>
                  <View style={[styles.toolsSection, { borderTopColor: borderSoft }]}>
                    <ThemedText style={[styles.toolsSectionLabel, { color: textMuted as string }]}>
                      Precios del catálogo
                    </ThemedText>
                    <ThemedText style={[styles.toolsSectionHint, { color: textMuted as string }]}>
                      Asigna el precio base de BD a todos los exámenes de la cotización
                    </ThemedText>
                    <TouchableOpacity
                      style={[
                        styles.toolsBdBtn,
                        { borderColor: headerAccent + '50', backgroundColor: headerAccent + '12' },
                      ]}
                      onPress={handleAplicarPreciosBd}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="pricetags-outline" size={20} color={headerAccent} />
                      <ThemedText style={[styles.toolsBdBtnText, { color: headerAccent }]}>
                        Usar precios de BD
                      </ThemedText>
                    </TouchableOpacity>
                  </View>

                  <View
                    style={[
                      styles.toolsGrid,
                      isDesktop && styles.toolsGridDesktop,
                      { borderTopColor: borderSoft },
                    ]}
                  >
                    <View style={[styles.toolsSection, styles.toolsSectionInGrid, { borderTopWidth: 0 }]}>
                      <ThemedText style={[styles.toolsSectionLabel, { color: textMuted as string }]}>
                        Ajuste de precios en lote
                      </ThemedText>
                      <ThemedText style={[styles.toolsSectionHint, { color: textMuted as string }]}>
                        Porcentaje sobre el precio base de cada ítem
                      </ThemedText>
                      <View style={styles.toolsPctRow}>
                        <View
                          style={[
                            styles.toolsPctInputWrap,
                            { borderColor: borderSoft, backgroundColor: inputSurfaceColor },
                          ]}
                        >
                          <ThemedText style={[styles.toolsPctPrefix, { color: headerAccent }]}>%</ThemedText>
                          <TextInput
                            style={[styles.toolsPctInput, { color: textColor as string }]}
                            placeholder="Ej. -10 o +5"
                            placeholderTextColor={textMuted as string}
                            keyboardType="numeric"
                            value={ajustePctInput}
                            onChangeText={setAjustePctInput}
                          />
                        </View>
                        <TouchableOpacity
                          style={[
                            styles.toolsPctBtn,
                            { backgroundColor: headerAccent + '12', borderColor: headerAccent + '50' },
                          ]}
                          onPress={aplicarAjusteATodos}
                          activeOpacity={0.85}
                        >
                          <Ionicons name="calculator-outline" size={18} color={headerAccent} />
                          <ThemedText style={[styles.toolsPctBtnText, { color: headerAccent }]}>
                            Aplicar
                          </ThemedText>
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View
                      style={[
                        styles.toolsSection,
                        styles.toolsSectionInGrid,
                        { borderTopColor: isDesktop ? 'transparent' : borderSoft },
                        isDesktop && {
                          borderLeftWidth: 1,
                          borderLeftColor: borderSoft,
                          paddingLeft: 14,
                        },
                      ]}
                    >
                      <ThemedText style={[styles.toolsSectionLabel, { color: textMuted as string }]}>
                        Importar desde archivo
                      </ThemedText>
                      <ThemedText style={[styles.toolsSectionHint, { color: textMuted as string }]}>
                        Excel o PDF con nombres y precios
                      </ThemedText>
                      <TouchableOpacity
                        style={[
                          styles.toolsImportBtn,
                          { backgroundColor: headerAccent },
                          importandoArchivo && { opacity: 0.75 },
                        ]}
                        onPress={handleImportarPreciosArchivo}
                        disabled={importandoArchivo}
                        activeOpacity={0.9}
                      >
                        {importandoArchivo ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Ionicons name="cloud-upload-outline" size={20} color="#fff" />
                        )}
                        <ThemedText style={styles.toolsImportBtnText}>
                          {importandoArchivo ? 'Leyendo archivo…' : 'Subir archivo'}
                        </ThemedText>
                      </TouchableOpacity>
                    </View>
                  </View>
                </>
              ) : null}

              {!readOnly && !esComplementariaCliente && !esRevisionManager ? (
                <View style={[styles.toolsSection, { borderTopColor: borderSoft }]}>
                  <ThemedText style={[styles.toolsSectionLabel, { color: textMuted as string }]}>
                    Agregar ítems
                  </ThemedText>
                  <ThemedText style={[styles.toolsSectionHint, { color: textMuted as string }]}>
                    Incluye perfiles EMO o exámenes sueltos en la cotización
                  </ThemedText>
                  <TouchableOpacity
                    style={[
                      styles.listaAddRow,
                      styles.listaAddRowInTools,
                      { borderColor: headerAccent + '45', backgroundColor: headerAccent + '08' },
                    ]}
                    onPress={() => setModalAgregarItemVisible(true)}
                    activeOpacity={0.85}
                    disabled={!cotizacionId}
                  >
                    <View style={[styles.listaAddIcon, { backgroundColor: headerAccent + '18' }]}>
                      <Ionicons name="add" size={22} color={headerAccent} />
                    </View>
                    <View style={styles.listaAddTextCol}>
                      <ThemedText style={[styles.listaAddTitle, { color: textColor as string }]}>
                        Añadir perfil o examen
                      </ThemedText>
                      <ThemedText style={[styles.listaAddSub, { color: textMuted as string }]}>
                        Se sumará a la lista de abajo con los ítems del pedido
                      </ThemedText>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={headerAccent} />
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}

      {(readOnly || esComplementariaCliente) && items.length > 0 ? (
        <View style={styles.filtrosRow}>
          <View style={[styles.buscarWrap, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
            <Ionicons name="search" size={17} color={textMuted as string} />
            <TextInput
              style={[styles.buscarInput, { color: textColor as string }]}
              placeholder="Buscar ítem…"
              placeholderTextColor={textMuted as string}
              value={buscarExamenTabla}
              onChangeText={setBuscarExamenTabla}
              autoCapitalize="none"
            />
            {buscarExamenTabla.length > 0 && (
              <TouchableOpacity onPress={() => setBuscarExamenTabla('')} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={textMuted as string} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : null}

      {items.length > 0 ? (
        <CotizacionVistaModoChips
          value={modoVista}
          onChange={setModoVista}
          excludeModes={undefined}
        />
      ) : null}

      {mostrarReferenciaBd ? (
        <View
          style={[
            styles.notaPrecios,
            { borderColor: (primaryColor as string) + '35', backgroundColor: (primaryColor as string) + '0c' },
          ]}
        >
          <Ionicons name="information-circle-outline" size={15} color={primaryColor as string} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <ThemedText style={[styles.notaPreciosTitle, { color: primaryColor as string }]}>
              Precios sincronizados entre vistas
            </ThemedText>
            <ThemedText style={[styles.notaPreciosBody, { color: textMuted as string }]}>
              Editar el precio de un examen lo cambia para todas las personas, perfiles y la vista
              Lista. La columna «P. base» muestra el precio de referencia en BD
              {pacientes.length > 0
                ? ` (tramo ${pacientes.length >= 16 ? '16+' : '1–15'} · ${pacientes.length} en pedido)`
                : ''}
              .
            </ThemedText>
            <TouchableOpacity
              style={[styles.editBdBtn, { borderColor: (primaryColor as string) + '55', marginTop: 4 }]}
              onPress={() => router.push('/precios-examenes')}
              activeOpacity={0.85}
            >
              <Ionicons name="pricetag-outline" size={13} color={primaryColor as string} />
              <ThemedText style={[styles.editBdBtnText, { color: primaryColor as string }]}>
                Editar precios base en BD
              </ThemedText>
              <Ionicons name="open-outline" size={12} color={primaryColor as string} />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <CotizacionVistaItemsPanel
          modoVista={modoVista}
          hayItems={items.length > 0}
          readOnly={readOnly}
          puedeEditarPrecios={preciosEditables}
          mostrarReferenciaBd={mostrarReferenciaBd}
          headerAccent={headerAccent}
          cardBackground={cardBackground as string}
          textColor={textColor as string}
          mutedText={textMuted as string}
          borderSoft={borderSoft as string}
          inputSurfaceColor={inputSurfaceColor}
          pacientes={pacientes}
          loadingPacientes={loadingPacientes}
          personasExpandidas={personasExpandidas}
          onTogglePersona={togglePersonaExpand}
          getPrecioExamen={getPrecioGlobalPorExamenId}
          getPrecioBase={getPrecioBasePorExamenId}
          precioRawPorExamen={precioRawPorExamenId}
          onPrecioChange={handlePrecioExamenGlobalChange}
          itemsListaFiltrados={listaRowsParaPanel}
          buscarTexto={buscarExamenTabla}
          soloVariacion={soloConVariacion}
          previewItems={itemsParaAgrupar}
          previewPasaFiltro={previewPasaFiltro}
          gruposPerfil={gruposPerfil}
          indicesExtras={indicesExtras}
          gruposExpandidos={gruposExpandidosEfectivo}
          onToggleGrupo={toggleGrupo}
          estadoGruposCargando={estadoGrupos === 'cargando'}
          usarVistaPorGrupos={usarVistaPorGrupos}
          emptyReadOnlyMsg="Esta cotización no tiene ítems."
          emptyEditableMsg="Sin ítems. Agregue exámenes desde Herramientas."
          puedeEliminar={!readOnly && !bloquearEstructuraItems}
          onEliminarExamen={handleEliminarExamenVista}
          onEliminarGrupoPerfil={handleEliminarGrupoPerfilVista}
          onEliminarExtras={handleEliminarExtrasVista}
        />

      {items.length > 0 ? (
        <View style={[styles.totalCard, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <View style={[styles.totalCardIcon, { backgroundColor: headerAccent }]}>
            <Ionicons name="cash-outline" size={20} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={[styles.totalLabel, { color: textMuted as string }]}>Total cotización</ThemedText>
          </View>
          <ThemedText style={[styles.totalValue, { color: primaryColor }]}>S/ {total.toFixed(2)}</ThemedText>
        </View>
      ) : null}
          </View>
        </ScrollView>
        {footerNode}

      {cotizacionId ? (
        <AgregarItemCotizacionModal
          visible={modalAgregarItemVisible}
          onClose={() => setModalAgregarItemVisible(false)}
          cotizacionId={cotizacionId}
          sedeId={pedido?.sede_id ?? null}
          empresaId={pedido?.empresa_id ?? null}
          pedidoId={pedido?.id ?? null}
          pacientes={pacientesPicker}
          onAsignacionPaciente={handleAsignacionPaciente}
          items={items.map((i) => ({
            tipo_item: i.tipo_item,
            perfil_id: i.perfil_id ?? null,
            tipo_emo: i.tipo_emo ?? null,
            examen_id: i.examen_id ?? null,
            nombre: i.nombre,
            cantidad: i.cantidad,
            precio_base: i.precio_base,
            precio_final: i.precio_final,
            perfil_origen_id: i.perfil_origen_id ?? null,
            perfil_origen_nombre: i.perfil_origen_nombre ?? null,
            perfil_origen_tipo_emo: i.perfil_origen_tipo_emo ?? null,
          }))}
          onItemsChange={handleItemsAgregadosDesdeModal}
        />
      ) : null}

      {/* Snackbar deshacer */}
      {!readOnly && undoItem && (
        <Animated.View
          style={[
            styles.snackbar,
            { backgroundColor: cardBackground, borderColor: primaryColor + '40' },
            { transform: [{ translateY: snackbarAnim.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] },
          ]}
        >
          <ThemedText style={[styles.snackbarText, { color: textColor as string }]}>Ítem eliminado</ThemedText>
          <TouchableOpacity onPress={handleUndo} style={[styles.snackbarBtn, { borderColor: primaryColor }]}>
            <ThemedText style={[styles.snackbarBtnText, { color: primaryColor }]}>Deshacer</ThemedText>
          </TouchableOpacity>
        </Animated.View>
      )}

      {/* Modal: resultado del import de precios desde archivo */}
      <Modal
        visible={!!resultadoImportPrecios}
        animationType="slide"
        transparent
        onRequestClose={() => setResultadoImportPrecios(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setResultadoImportPrecios(null)}>
          <Pressable
            style={[
              styles.modalSheet,
              {
                backgroundColor: cardBackground,
                shadowColor: colorScheme === 'dark' ? '#000' : '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.modalHandle, { backgroundColor: borderSoft }]} />

            {/* Header */}
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeaderIcon, { backgroundColor: primaryColor + '1E' }]}>
                <Ionicons name="document-attach" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor as string }]}>
                  Resultado del archivo
                </ThemedText>
                {resultadoImportPrecios ? (
                  <ThemedText
                    style={[styles.modalFile, { color: textMuted as string }]}
                    numberOfLines={1}
                  >
                    {resultadoImportPrecios.fileName}
                  </ThemedText>
                ) : null}
              </View>
              <Pressable
                onPress={() => setResultadoImportPrecios(null)}
                hitSlop={12}
                style={({ pressed }) => [
                  styles.modalCloseBtn,
                  { backgroundColor: pressed ? primaryColor + '14' : 'transparent' },
                ]}
              >
                <Ionicons name="close" size={22} color={textMuted as string} />
              </Pressable>
            </View>

            {resultadoImportPrecios ? (
              <>
                {/* Empty state si no se detectaron precios */}
                {resultadoImportPrecios.totalDetectados === 0 ? (
                  <View
                    style={[
                      styles.modalEmpty,
                      {
                        backgroundColor: colorScheme === 'dark' ? '#422006' : '#fffbeb',
                        borderColor: colorScheme === 'dark' ? '#92400e' : '#fde68a',
                      },
                    ]}
                  >
                    <View style={[styles.modalEmptyIcon, { backgroundColor: '#f59e0b25' }]}>
                      <Ionicons name="document-text-outline" size={28} color="#d97706" />
                    </View>
                    <ThemedText
                      style={[
                        styles.modalEmptyTitle,
                        { color: colorScheme === 'dark' ? '#fcd34d' : '#92400e' },
                      ]}
                    >
                      No se detectaron precios
                    </ThemedText>
                    <ThemedText
                      style={[
                        styles.modalEmptyMsg,
                        { color: colorScheme === 'dark' ? '#fde68a' : '#a16207' },
                      ]}
                    >
                      Asegúrate de que el archivo incluya nombres de exámenes y montos en S/.
                    </ThemedText>
                  </View>
                ) : (
                  <>
                    {/* Resumen tipo «hero» con el conteo principal */}
                    <View
                      style={[
                        styles.modalSummaryHero,
                        {
                          backgroundColor: primaryColor + '0F',
                          borderColor: primaryColor + '30',
                        },
                      ]}
                    >
                      <ThemedText style={[styles.modalSummaryNum, { color: primaryColor }]}>
                        {resultadoImportPrecios.actualizados.length}
                        <ThemedText style={[styles.modalSummaryNumOf, { color: textMuted as string }]}>
                          {' / '}
                          {resultadoImportPrecios.totalDetectados}
                        </ThemedText>
                      </ThemedText>
                      <ThemedText style={[styles.modalSummaryLbl, { color: textColor as string }]}>
                        precios aplicados al pedido
                      </ThemedText>
                    </View>

                    {/* KPIs (3 chips compactos) */}
                    <View style={styles.modalKpis}>
                      <View
                        style={[
                          styles.modalKpi,
                          { borderColor: borderSoft, backgroundColor: primaryColor + '08' },
                        ]}
                      >
                        <Ionicons name="document-text-outline" size={18} color={primaryColor} />
                        <ThemedText style={[styles.modalKpiNum, { color: textColor as string }]}>
                          {resultadoImportPrecios.totalDetectados}
                        </ThemedText>
                        <ThemedText style={[styles.modalKpiLbl, { color: textMuted as string }]}>
                          Detectados
                        </ThemedText>
                      </View>
                      <View
                        style={[
                          styles.modalKpi,
                          { borderColor: '#10b98140', backgroundColor: '#10b9810F' },
                        ]}
                      >
                        <Ionicons name="checkmark-circle" size={18} color="#059669" />
                        <ThemedText style={[styles.modalKpiNum, { color: '#059669' }]}>
                          {resultadoImportPrecios.actualizados.length}
                        </ThemedText>
                        <ThemedText style={[styles.modalKpiLbl, { color: textMuted as string }]}>
                          Aplicados
                        </ThemedText>
                      </View>
                      <View
                        style={[
                          styles.modalKpi,
                          { borderColor: '#f59e0b55', backgroundColor: '#f59e0b12' },
                        ]}
                      >
                        <Ionicons name="help-circle" size={18} color="#d97706" />
                        <ThemedText style={[styles.modalKpiNum, { color: '#d97706' }]}>
                          {resultadoImportPrecios.noEncontrados.length}
                        </ThemedText>
                        <ThemedText style={[styles.modalKpiLbl, { color: textMuted as string }]}>
                          Sin match
                        </ThemedText>
                      </View>
                    </View>
                  </>
                )}

                {/* Listas detalladas */}
                {(resultadoImportPrecios.actualizados.length > 0 ||
                  resultadoImportPrecios.noEncontrados.length > 0) && (
                  <ScrollView
                    style={styles.modalScroll}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                  >
                    {resultadoImportPrecios.actualizados.length > 0 ? (
                      <View style={styles.modalSection}>
                        <View style={styles.modalSectionHeader}>
                          <Ionicons name="checkmark-circle" size={15} color="#059669" />
                          <ThemedText
                            style={[styles.modalSectionTitle, { color: textColor as string }]}
                          >
                            Aplicados al pedido
                          </ThemedText>
                          <View style={[styles.modalSectionCount, { backgroundColor: '#10b98120' }]}>
                            <ThemedText style={styles.modalSectionCountText}>
                              {resultadoImportPrecios.actualizados.length}
                            </ThemedText>
                          </View>
                        </View>
                        <View
                          style={[
                            styles.modalList,
                            {
                              borderColor: '#10b98135',
                              backgroundColor: colorScheme === 'dark' ? '#022c2210' : '#f0fdf4',
                            },
                          ]}
                        >
                          {resultadoImportPrecios.actualizados.slice(0, 10).map((a, i) => (
                            <View
                              key={`a-${i}`}
                              style={[
                                styles.modalListRow,
                                i > 0 && {
                                  borderTopWidth: StyleSheet.hairlineWidth,
                                  borderTopColor: '#10b98135',
                                },
                              ]}
                            >
                              <View style={[styles.modalRowDot, { backgroundColor: '#10b98125' }]}>
                                <Ionicons name="checkmark" size={12} color="#059669" />
                              </View>
                              <View style={styles.modalRowText}>
                                <ThemedText
                                  style={[styles.modalListName, { color: textColor as string }]}
                                  numberOfLines={1}
                                >
                                  {a.nombreItem}
                                </ThemedText>
                                {a.nombreArchivo && a.nombreArchivo !== a.nombreItem ? (
                                  <ThemedText
                                    style={[styles.modalRowSub, { color: textMuted as string }]}
                                    numberOfLines={1}
                                  >
                                    del archivo: «{a.nombreArchivo}»
                                  </ThemedText>
                                ) : null}
                              </View>
                              <ThemedText style={styles.modalListPriceOk}>
                                S/ {a.precio.toFixed(2)}
                              </ThemedText>
                            </View>
                          ))}
                          {resultadoImportPrecios.actualizados.length > 10 ? (
                            <View
                              style={[
                                styles.modalListMore,
                                { borderTopColor: '#10b98135' },
                              ]}
                            >
                              <ThemedText
                                style={[styles.modalListMoreText, { color: textMuted as string }]}
                              >
                                +{resultadoImportPrecios.actualizados.length - 10} más
                              </ThemedText>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    ) : null}

                    {resultadoImportPrecios.noEncontrados.length > 0 ? (
                      <View style={[styles.modalSection, { marginTop: 14 }]}>
                        <View style={styles.modalSectionHeader}>
                          <Ionicons name="help-circle" size={15} color="#d97706" />
                          <ThemedText
                            style={[styles.modalSectionTitle, { color: textColor as string }]}
                          >
                            Sin coincidencia en el pedido
                          </ThemedText>
                          <View style={[styles.modalSectionCount, { backgroundColor: '#f59e0b22' }]}>
                            <ThemedText
                              style={[styles.modalSectionCountText, { color: '#d97706' }]}
                            >
                              {resultadoImportPrecios.noEncontrados.length}
                            </ThemedText>
                          </View>
                        </View>
                        <View
                          style={[
                            styles.modalList,
                            {
                              borderColor: '#fde68a',
                              backgroundColor: colorScheme === 'dark' ? '#422006' : '#fffbeb',
                            },
                          ]}
                        >
                          {resultadoImportPrecios.noEncontrados.slice(0, 8).map((n, i) => (
                            <View
                              key={`n-${i}`}
                              style={[
                                styles.modalListRow,
                                i > 0 && {
                                  borderTopWidth: StyleSheet.hairlineWidth,
                                  borderTopColor: '#fde68a',
                                },
                              ]}
                            >
                              <View style={[styles.modalRowDot, { backgroundColor: '#f59e0b25' }]}>
                                <Ionicons name="alert" size={12} color="#d97706" />
                              </View>
                              <View style={styles.modalRowText}>
                                <ThemedText
                                  style={[styles.modalListName, { color: textColor as string }]}
                                  numberOfLines={1}
                                >
                                  {n.texto}
                                </ThemedText>
                                <ThemedText
                                  style={[styles.modalRowSub, { color: textMuted as string }]}
                                >
                                  No está en el pedido actual
                                </ThemedText>
                              </View>
                              <ThemedText style={styles.modalListPriceWarn}>
                                S/ {n.precio.toFixed(2)}
                              </ThemedText>
                            </View>
                          ))}
                          {resultadoImportPrecios.noEncontrados.length > 8 ? (
                            <View
                              style={[styles.modalListMore, { borderTopColor: '#fde68a' }]}
                            >
                              <ThemedText
                                style={[styles.modalListMoreText, { color: textMuted as string }]}
                              >
                                +{resultadoImportPrecios.noEncontrados.length - 8} más
                              </ThemedText>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    ) : null}
                  </ScrollView>
                )}

                {/* Footer: botón primario «Listo» */}
                <View style={[styles.modalFooter, { borderTopColor: borderSoft }]}>
                  <TouchableOpacity
                    style={[styles.modalBtnSolid, { backgroundColor: primaryColor }]}
                    onPress={() => setResultadoImportPrecios(null)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="checkmark" size={18} color="#fff" />
                    <ThemedText style={styles.modalBtnSolidText}>Listo</ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={eliminarPerfilPendiente != null}
        animationType="fade"
        transparent
        onRequestClose={() => {
          if (!eliminandoPerfilPaciente) setEliminarPerfilPendiente(null);
        }}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !eliminandoPerfilPaciente && setEliminarPerfilPendiente(null)}
        >
          <Pressable
            style={[styles.modalBox, styles.modalBoxPicker, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={styles.modalTitle}>¿A quién le quitas este perfil?</ThemedText>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted as string }]} numberOfLines={3}>
              {eliminarPerfilPendiente?.nombre ?? 'Perfil'}
              {'\n'}
              Elige el trabajador. Personas, Perfiles y Lista se actualizarán solo para esa persona.
            </ThemedText>

            {eliminandoPerfilPaciente ? (
              <View style={styles.eliminarPerfilCentered}>
                <ActivityIndicator size="small" color={primaryColor} />
              </View>
            ) : (
              <ScrollView
                style={styles.eliminarPerfilScroll}
                contentContainerStyle={styles.eliminarPerfilScrollContent}
                keyboardShouldPersistTaps="handled"
              >
                {pacientesConPerfilPendiente.length === 0 ? (
                  <ThemedText style={[styles.modalSubtitle, { color: textMuted as string, marginBottom: 8 }]}>
                    No hay pacientes con este perfil en la vista actual. Puedes quitarlo de toda la cotización.
                  </ThemedText>
                ) : null}

                {pacientesConPerfilPendiente.length > 1 ||
                pacientesConPerfilPendiente.length === 0 ? (
                  <TouchableOpacity
                    style={[
                      styles.eliminarPerfilRow,
                      {
                        borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                        backgroundColor: '#dc262610',
                      },
                    ]}
                    onPress={() => aplicarEliminarPerfilDePacientes('todos')}
                    disabled={eliminandoPerfilPaciente}
                    activeOpacity={0.72}
                  >
                    <View style={[styles.eliminarPerfilIcon, { backgroundColor: '#dc262620' }]}>
                      <Ionicons name="people-outline" size={20} color="#dc2626" />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={[styles.eliminarPerfilNombre, { color: textColor }]}>
                        Todos los que lo tienen
                      </ThemedText>
                      <ThemedText style={[styles.eliminarPerfilMeta, { color: textMuted as string }]}>
                        {pacientesConPerfilPendiente.length > 0
                          ? `${pacientesConPerfilPendiente.length} persona${
                              pacientesConPerfilPendiente.length !== 1 ? 's' : ''
                            }`
                          : 'Quitar de la cotización'}
                      </ThemedText>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#dc2626" />
                  </TouchableOpacity>
                ) : null}

                {pacientesConPerfilPendiente.map((p) => (
                  <TouchableOpacity
                    key={`${p.id}-${p.dni}`}
                    style={[
                      styles.eliminarPerfilRow,
                      {
                        borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                        backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                      },
                    ]}
                    onPress={() => aplicarEliminarPerfilDePacientes(p.id)}
                    disabled={eliminandoPerfilPaciente}
                    activeOpacity={0.72}
                  >
                    <View style={[styles.eliminarPerfilIcon, { backgroundColor: primaryColor + '14' }]}>
                      <ThemedText style={{ color: primaryColor, fontWeight: '700', fontSize: 15 }}>
                        {(p.nombre_completo || 'P').charAt(0).toUpperCase()}
                      </ThemedText>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText
                        style={[styles.eliminarPerfilNombre, { color: textColor }]}
                        numberOfLines={2}
                      >
                        {p.nombre_completo || 'Sin nombre'}
                      </ThemedText>
                      <ThemedText style={[styles.eliminarPerfilMeta, { color: textMuted as string }]}>
                        DNI {p.dni || '—'}
                      </ThemedText>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={primaryColor} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalBtnGhost}
                onPress={() => setEliminarPerfilPendiente(null)}
                disabled={eliminandoPerfilPaciente}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalEliminarVisible} animationType="fade" transparent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !eliminandoCotizacion && setModalEliminarVisible(false)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={styles.modalTitle}>¿Eliminar borrador?</ThemedText>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted as string }]}>
              ¿Está seguro de que desea eliminar la cotización {cotizacion?.numero_cotizacion}? Esta acción no
              se puede deshacer.
              {cotizacion && !cotizacion.es_complementaria ? (
                <>
                  {'\n\n'}
                  Al ser la cotización principal, también se eliminarán las complementarias en borrador vinculadas.
                </>
              ) : null}
            </ThemedText>
            {errorEliminar ? (
              <View style={[styles.modalErrorBox, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
                <Ionicons name="alert-circle" size={18} color="#dc2626" />
                <ThemedText style={styles.modalErrorText}>{errorEliminar}</ThemedText>
              </View>
            ) : null}
            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalBtnGhost}
                onPress={() => setModalEliminarVisible(false)}
                disabled={eliminandoCotizacion}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnSolid, { backgroundColor: '#dc2626' }]}
                onPress={confirmarEliminarBorrador}
                disabled={eliminandoCotizacion}
              >
                {eliminandoCotizacion ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnSolidText}>Eliminar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalAprobacionVisible} animationType="fade" transparent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !aprobandoSinCambios && setModalAprobacionVisible(false)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={styles.modalTitle}>
              {esComplementariaNegativaAusencia
                ? '¿Confirmar ajuste por ausencia?'
                : esComplementariaCliente
                  ? '¿Aceptar complementaria?'
                  : '¿Aprobar cotización?'}
            </ThemedText>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted as string }]}>
              {esComplementariaNegativaAusencia
                ? 'El descuento quedará como cotización complementaria aprobada. Se incluirá al facturar el pedido junto con las demás complementarias.'
                : esComplementariaCliente
                  ? 'Los ítems propuestos por el cliente se aplicarán al pedido junto a la cotización principal.'
                  : 'La cotización del cliente quedará aprobada y el pedido podrá continuar el flujo normal.'}
            </ThemedText>
            <View style={[styles.aprobacionResumen, { borderColor: borderSoft, backgroundColor: inputSurfaceColor }]}>
              <ThemedText style={[styles.aprobacionResumenLabel, { color: textMuted as string }]}>
                Total cotización
              </ThemedText>
              <ThemedText style={[styles.aprobacionResumenTotal, { color: primaryColor as string }]}>
                S/ {total.toFixed(2)}
              </ThemedText>
            </View>
            {errorAprobacion ? (
              <View style={[styles.modalErrorBox, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
                <Ionicons name="alert-circle" size={18} color="#dc2626" />
                <ThemedText style={styles.modalErrorText}>{errorAprobacion}</ThemedText>
              </View>
            ) : null}
            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalBtnGhost}
                onPress={() => setModalAprobacionVisible(false)}
                disabled={aprobandoSinCambios}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnSolid, { backgroundColor: '#16a34a' }]}
                onPress={confirmarAprobacionSinCambios}
                disabled={aprobandoSinCambios}
              >
                {aprobandoSinCambios ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnSolidText}>
                    {esComplementariaNegativaAusencia
                      ? 'Confirmar'
                      : esComplementariaCliente
                        ? 'Aceptar'
                        : 'Aprobar'}
                  </ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={confirmarAprobarManagerVisible} animationType="fade" transparent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !guardandoRevisionManager && setConfirmarAprobarManagerVisible(false)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={styles.modalTitle}>Confirmar aprobación</ThemedText>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted as string }]}>
              ¿Está seguro de que desea aprobar esta cotización? Quedará lista para enviar al cliente.
            </ThemedText>
            <View style={[styles.aprobacionResumen, { borderColor: borderSoft, backgroundColor: inputSurfaceColor }]}>
              <ThemedText style={[styles.aprobacionResumenLabel, { color: textMuted as string }]}>
                Total cotización
              </ThemedText>
              <ThemedText style={[styles.aprobacionResumenTotal, { color: headerAccent }]}>
                S/ {total.toFixed(2)}
              </ThemedText>
            </View>
            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalBtnGhost}
                onPress={() => setConfirmarAprobarManagerVisible(false)}
                disabled={guardandoRevisionManager}
              >
                <ThemedText>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtnSolid, { backgroundColor: headerAccent }]}
                onPress={() => handleGuardarRevisionManager(true)}
                disabled={guardandoRevisionManager}
              >
                {guardandoRevisionManager ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnSolidText}>Aprobar</ThemedText>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalRechazoVisible} animationType="fade" transparent>
        <Pressable
          style={styles.modalOverlay}
          onPress={() => !rechazandoCotizacion && setModalRechazoVisible(false)}
        >
          <Pressable
            style={[styles.modalBox, { backgroundColor: cardBackground }]}
            onPress={() => {}}
          >
            <ThemedText style={styles.modalTitle}>Rechazar cotización</ThemedText>
            <ThemedText style={[styles.modalSubtitle, { color: textMuted as string }]}>
              El cliente verá este motivo y podrá enviar una nueva propuesta.
            </ThemedText>
            <TextInput
              style={[styles.modalInput, { borderColor: borderSoft, color: textColor as string }]}
              placeholder="Motivo de rechazo (obligatorio)"
              placeholderTextColor={textMuted as string}
              value={mensajeRechazoVendedor}
              onChangeText={(t) => {
                setMensajeRechazoVendedor(t);
                if (errorRechazoVendedor) setErrorRechazoVendedor(null);
              }}
              multiline
              numberOfLines={3}
              editable={!rechazandoCotizacion}
            />
            {errorRechazoVendedor ? (
              <View style={[styles.modalErrorBox, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
                <Ionicons name="alert-circle" size={18} color="#dc2626" />
                <ThemedText style={styles.modalErrorText}>{errorRechazoVendedor}</ThemedText>
              </View>
            ) : null}
            <View style={styles.modalFooterRow}>
              <Pressable
                style={styles.modalBtnGhost}
                onPress={() => setModalRechazoVisible(false)}
                disabled={rechazandoCotizacion}
              >
                <ThemedText>Cancelar</ThemedText>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.modalBtnSolid,
                  { backgroundColor: '#dc2626' },
                  rechazandoCotizacion && styles.modalBtnDisabled,
                  pressed && !rechazandoCotizacion && { opacity: 0.88 },
                ]}
                onPress={handleRechazarCotizacionCliente}
                disabled={rechazandoCotizacion}
              >
                {rechazandoCotizacion ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.modalBtnSolidText}>Rechazar</ThemedText>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { alignSelf: 'center', width: '100%', maxWidth: 1000 },
  scroll: { flex: 1 },
  content: { paddingBottom: 24 },
  scrollInner: { paddingHorizontal: 20, paddingTop: 20 },
  banner: {
    paddingHorizontal: 22,
    paddingBottom: 22,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  bannerBack: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#ffffff22',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerEyebrow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bannerEyebrowText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  bannerTitle: { fontSize: 24, fontWeight: '800', lineHeight: 30, marginBottom: 6 },
  bannerSubtitle: { fontSize: 14, lineHeight: 20, marginBottom: 14 },
  bannerStatsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  bannerStatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: '#ffffff18',
  },
  bannerStatValue: { fontSize: 13, fontWeight: '800' },
  bannerStatLabel: { fontSize: 12, fontWeight: '600' },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 6,
    marginBottom: 12,
  },
  sectionTitleIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  sectionSubtitle: { fontSize: 13, lineHeight: 18, marginTop: 3 },
  listaAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    marginBottom: 14,
  },
  listaAddIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listaAddTextCol: { flex: 1, minWidth: 0 },
  listaAddTitle: { fontSize: 15, fontWeight: '800' },
  listaAddSub: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  listaAddRowInTools: { marginBottom: 0 },
  notaPrecios: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 8,
    marginBottom: 12,
  },
  notaPreciosTitle: { fontSize: 12.5, fontWeight: '800' },
  notaPreciosBody: { fontSize: 11.5, lineHeight: 16, fontWeight: '500' },
  editBdBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  editBdBtnText: { fontSize: 11.5, fontWeight: '800' },
  // ── Estados vacíos ─────────────────────────────────────────────────────────
  centeredMsg: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, paddingVertical: 60, paddingHorizontal: 24 },
  centeredMsgText: { fontSize: 15, textAlign: 'center', opacity: 0.9 },
  retryBtn: { marginTop: 4, paddingVertical: 10, paddingHorizontal: 24, borderRadius: 999, borderWidth: 1.5 },
  retryText: { fontWeight: '700', fontSize: 14 },

  // ── Hero ───────────────────────────────────────────────────────────────────
  heroCard: { borderRadius: 16, borderWidth: 1, marginBottom: 16, overflow: 'hidden' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 14, paddingBottom: 10 },
  estadoBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 12, borderRadius: 999 },
  estadoBadgeText: { fontSize: 12, fontWeight: '700' },
  editingPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1 },
  editingPillText: { fontSize: 11, fontWeight: '700' },
  heroGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14, gap: 12, paddingBottom: 12 },
  heroCell: { minWidth: 140, flex: 1 },
  heroCellCompact: { minWidth: 0, flexBasis: '48%' },
  heroCellLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 3 },
  heroCellValue: { fontSize: 14, fontWeight: '600' },
  heroPedidoLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heroTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  heroTotalLeft: {},
  heroTotalRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroTotalLabel: { fontSize: 13, fontWeight: '600' },
  heroTotalValue: { fontSize: 18, fontWeight: '800' },

  // ── Cajas de info ──────────────────────────────────────────────────────────
  notasManagerBox: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 12 },
  notasManagerHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  notasManagerTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  notasManagerBody: { fontSize: 14, lineHeight: 21, opacity: 0.9 },
  rechazoBox: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 12 },

  // ── Sección ítems ──────────────────────────────────────────────────────────
  itemsSectionCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
    gap: 12,
  },
  seccionHeader: { marginBottom: 4 },
  seccionTitulo: { fontSize: 15, fontWeight: '700' },
  seccionHint: { fontSize: 12, marginTop: 2 },

  // ── Filtros ────────────────────────────────────────────────────────────────
  filtrosRow: { flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  buscarWrap: { flex: 1, minWidth: 160, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  buscarInput: { flex: 1, fontSize: 14 },
  filtroChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1 },
  filtroChipText: { fontSize: 12, fontWeight: '700' },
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

  // ── Tabla ──────────────────────────────────────────────────────────────────
  tablaVacia: { padding: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', gap: 10, marginBottom: 14 },
  tablaVaciaText: { fontSize: 13, opacity: 0.8 },
  tabla: { borderRadius: 14, borderWidth: 1, overflow: 'hidden', marginBottom: 14 },
  tablaHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1.5 },
  tablaHeaderText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  tablaFila: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 1, gap: 6 },
  tablaFilaVacia: { padding: 20, alignItems: 'center' },
  colNombre: { flex: 1, paddingRight: 8, minWidth: 0 },
  listaOrigenMeta: { fontSize: 11, lineHeight: 15, opacity: 0.72, marginTop: 4 },
  colCant: { width: 56, alignItems: 'center' },
  colPrecioUnit: { width: 110, alignItems: 'flex-end', justifyContent: 'center' },
  precioConIcono: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  precioColInner: { flex: 1, alignItems: 'flex-end', gap: 2, minWidth: 0 },
  cellText: { fontSize: 13, fontWeight: '600' },
  textRight: { textAlign: 'right' },
  subtotalText: { fontWeight: '700' },
  subtotalInline: { fontSize: 11, fontWeight: '700', marginTop: 4 },
  variacionPill: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, marginTop: 3, alignSelf: 'flex-start' },
  variacionText: { fontSize: 11, fontWeight: '600' },

  // ── Inputs tabla ──────────────────────────────────────────────────────────
  inputCant: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 5, fontSize: 13, textAlign: 'center', width: 48 },
  precioInputWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  inputPrecio: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 5, fontSize: 13, textAlign: 'right', width: 78 },
  inputPrecioCompact: { width: '100%', minWidth: 0 },
  inputCantCompact: { width: '100%' },
  tablaFilaCompact: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  compactControlsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  compactField: { flex: 1, minWidth: 0, gap: 4 },
  compactFieldLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, color: '#64748b' },
  compactPrecioRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },

  // ── Paginación y totales ───────────────────────────────────────────────────
  cargarMasRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderTopWidth: 1 },
  cargarMasText: { fontSize: 13, fontWeight: '600' },
  totalFiltradoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
  totalFiltradoLabel: { fontSize: 12, fontWeight: '600' },
  totalFiltradoValue: { fontSize: 14, fontWeight: '700' },
  totalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 24,
    marginBottom: 14,
  },
  totalCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalLabel: { fontSize: 13, fontWeight: '700', letterSpacing: 0.2 },
  totalValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },

  // ── Herramientas ───────────────────────────────────────────────────────────
  toolsCard: {
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 14,
    overflow: 'hidden',
  },
  toolsCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  toolsCardHeadIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolsCardTitle: { fontSize: 15, fontWeight: '800' },
  toolsSection: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    gap: 8,
  },
  toolsSectionInGrid: { flex: 1, minWidth: 0 },
  toolsSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  toolsSectionHint: { fontSize: 12, lineHeight: 17 },
  toolsGrid: { borderTopWidth: 1 },
  toolsGridDesktop: { flexDirection: 'row', alignItems: 'stretch' },
  toolsSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  toolsSearchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  toolsSearchHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  toolsFilterToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1.5,
    flexShrink: 0,
  },
  toolsFilterToggleText: { fontSize: 11, fontWeight: '700' },
  toolsPctRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10, marginTop: 4, flexWrap: 'wrap' },
  toolsPctInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 46,
    gap: 6,
    minWidth: 140,
  },
  toolsPctPrefix: { fontSize: 15, fontWeight: '800' },
  toolsPctInput: { flex: 1, fontSize: 15, paddingVertical: 8 },
  toolsPctBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    minHeight: 46,
  },
  toolsPctBtnText: { fontSize: 14, fontWeight: '800' },
  toolsImportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginTop: 4,
  },
  toolsImportBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  toolsBdBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    marginTop: 4,
  },
  toolsBdBtnText: { fontSize: 14, fontWeight: '800' },

  // ── Grupos colapsables ────────────────────────────────────────────────────
  gruposWrap: { gap: 12, marginBottom: 14 },
  grupoCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    overflow: 'hidden',
  },
  grupoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexWrap: 'wrap',
  },
  grupoIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  grupoHeaderText: { flex: 1, minWidth: 0 },
  grupoNombre: { fontSize: 14, fontWeight: '700' },
  grupoMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3, flexWrap: 'wrap' },
  grupoChip: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 999, borderWidth: 1 },
  grupoChipText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  grupoMeta: { fontSize: 12, fontWeight: '600' },
  grupoSubtotalCol: { alignItems: 'flex-end' },
  grupoSubtotal: { fontSize: 15, fontWeight: '800' },
  grupoChevron: {
    width: 30,
    height: 30,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  grupoBody: { paddingHorizontal: 0, paddingBottom: 4 },

  // ── Swipe delete ───────────────────────────────────────────────────────────
  swipeDeleteArea: { width: 68, backgroundColor: '#dc2626', justifyContent: 'center', alignItems: 'center' },

  // ── Snackbar ───────────────────────────────────────────────────────────────
  snackbar: { position: 'absolute', left: 16, right: 16, bottom: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 10, elevation: 8 },
  snackbarText: { fontSize: 14 },
  snackbarBtn: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1 },
  snackbarBtnText: { fontSize: 13, fontWeight: '700' },

  // ── Footer ─────────────────────────────────────────────────────────────────
  footer: { padding: 14, borderTopWidth: 1, gap: 10, flexShrink: 0 },
  aprobacionResumen: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  aprobacionResumenLabel: { fontSize: 13 },
  aprobacionResumenTotal: { fontSize: 18, fontWeight: '800' },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  modalErrorText: { flex: 1, fontSize: 13, color: '#dc2626', lineHeight: 18 },
  razonEnvioBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1 },
  razonEnvioText: { flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  notasWrap: { borderBottomWidth: 1, paddingBottom: 10 },
  notasLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  notasInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, minHeight: 56, textAlignVertical: 'top' },
  footerActions: { flexDirection: 'row', gap: 10 },
  footerActionsStack: { flexDirection: 'column', alignItems: 'stretch' },
  btnFooter: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12 },
  btnFooterStack: { flex: 0, width: '100%' },
  btnSecundario: { borderWidth: 1.5 },
  btnPrimario: {},
  btnFooterText: { fontWeight: '700', fontSize: 14 },
  btnPrimarioText: { color: '#fff' },

  // ── Modal resultado import ────────────────────────────────────────────────
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 18,
    gap: 14,
    maxHeight: '88%',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.18,
    shadowRadius: 22,
    elevation: 16,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 48,
    height: 5,
    borderRadius: 999,
    marginBottom: 4,
    opacity: 0.65,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 2 },
  modalHeaderIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  modalFile: { fontSize: 12, marginTop: 2, fontWeight: '500' },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Hero «X / Y aplicados»
  modalSummaryHero: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  modalSummaryNum: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1,
    lineHeight: 38,
  },
  modalSummaryNumOf: {
    fontSize: 20,
    fontWeight: '600',
    letterSpacing: -0.4,
  },
  modalSummaryLbl: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },

  // Empty state
  modalEmpty: {
    alignItems: 'center',
    padding: 22,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
  },
  modalEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  modalEmptyTitle: { fontSize: 15, fontWeight: '700' },
  modalEmptyMsg: { fontSize: 12.5, textAlign: 'center', lineHeight: 18 },

  // KPIs
  modalKpis: { flexDirection: 'row', gap: 10 },
  modalKpi: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    gap: 2,
  },
  modalKpiNum: { fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 4 },
  modalKpiLbl: {
    fontSize: 10.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },

  // Secciones de listas
  modalScroll: { maxHeight: 260 },
  modalSection: {},
  modalSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  modalSectionTitle: { flex: 1, fontSize: 13, fontWeight: '700', letterSpacing: -0.1 },
  modalSectionCount: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  modalSectionCountText: {
    color: '#059669',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2,
  },

  modalList: { borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  modalListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  modalRowDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalRowText: { flex: 1, minWidth: 0 },
  modalListName: { fontSize: 13, fontWeight: '600' },
  modalRowSub: { fontSize: 11, marginTop: 1, fontStyle: 'italic' },
  modalListPriceOk: { color: '#059669', fontWeight: '800', fontSize: 13.5 },
  modalListPriceWarn: { color: '#d97706', fontWeight: '800', fontSize: 13.5 },
  modalListMore: {
    paddingVertical: 8,
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  modalListMoreText: { fontSize: 11.5, fontWeight: '600' },

  // Footer / botones
  modalFooter: { flexDirection: 'row', gap: 10, paddingTop: 12, borderTopWidth: 1 },
  modalBtnSolid: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
  },
  modalBtnSolidText: { color: '#fff', fontWeight: '700', fontSize: 14.5 },
  modalBtnDisabled: { opacity: 0.55 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: { borderRadius: 16, padding: 24, width: '100%', maxWidth: 400 },
  modalBoxPicker: { maxWidth: 440, maxHeight: 560, paddingBottom: 16 },
  eliminarPerfilScroll: { maxHeight: 320, marginBottom: 8 },
  eliminarPerfilScrollContent: { gap: 8, paddingBottom: 4 },
  eliminarPerfilCentered: {
    minHeight: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eliminarPerfilRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  eliminarPerfilIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eliminarPerfilNombre: { fontSize: 14.5, fontWeight: '700' },
  eliminarPerfilMeta: { fontSize: 12.5, marginTop: 2 },
  modalSubtitle: { fontSize: 14, lineHeight: 20, marginBottom: 12, marginTop: 4 },
  modalInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    minHeight: 88,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  modalFooterRow: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalBtnGhost: { paddingVertical: 12, paddingHorizontal: 16 },
});
