import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
// UI perfiles alineada con borrador-cotizacion (rename/delete/condicionales)
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  Pressable,
  FlatList,
  Dimensions,
  ActivityIndicator,
  Alert,
  Modal,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import type { CotizacionItemInput, CotizacionItem } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido as PedidoApi } from '@/hooks/usePedidos';
import { useUser } from '@/contexts/UserContext';
import { useEmpresaUsuario } from '@/hooks/useEmpresaUsuario';
import { useEmpresas } from '@/hooks/useEmpresas';
import type { Empresa } from '@/hooks/useEmpresas';
import {
  perfilCondKey,
  normalizarCondicionesItem,
  labelsCondiciones,
  type CondicionesItemPerfil,
} from '@/lib/condicionesPerfil';
import { PerfilCondicionalesModal } from '@/components/cotizaciones/PerfilCondicionalesModal';
import { useSedes } from '@/hooks/useSedes';
import type { Cotizacion, CotizacionItemView } from '@/constants/ventasData';
import { BYPASS_MANAGER_REVIEW } from '@/constants/featureFlags';
import { useIsDesktop } from '@/hooks/use-is-web';
import type { PickerSelection } from '@/components/items/PerfilExamenPicker';
import {
  PropuestaCatalogoBuscarModal,
  type CatalogoPerfilHit,
} from '@/components/cotizaciones/PropuestaCatalogoBuscarModal';
import { AgregarExamenPerfilModal } from '@/components/solicitudes/AgregarExamenPerfilModal';
import ItemNombre from '@/components/items/ItemNombre';
import { itemKey, nombreCandidatoValido, nombreExamenLegible, getTipoItem, nombreMostrar } from '@/lib/items';
import type { TipoItem, TipoEmo } from '@/lib/items';
import { useProtocoloImporter } from '@/hooks/useProtocoloImporter';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { CotizacionVistaModoChips } from '@/components/cotizaciones/CotizacionVistaModoChips';
import {
  pacienteTienePerfil,
  type PacientePickerItem,
} from '@/components/cotizaciones/AgregarItemCotizacionModal';
import {
  CeldaPrecioBase,
  COL_PRECIO_BASE_WIDTH,
  estadoIconoPrecioBd,
  HeaderPrecioBase,
  IconoVariacionPrecio,
} from '@/components/cotizaciones/PrecioBaseColumn';
import { examenFilaCompactStyles as compactS } from '@/components/cotizaciones/examenFilaCompactStyles';
import { PersonasPedidoPanel } from '@/components/pedidos/PersonasPedidoPanel';
import { EmpresaPickerModal } from '@/components/cotizaciones/EmpresaPickerModal';
import { PedidoPickerModal } from '@/components/cotizaciones/PedidoPickerModal';
import type { ModoVistaCotizacion } from '@/lib/cotizacionPreview';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { extraerPreciosDesdeArchivo, type PrecioImportado } from '@/lib/extraerPreciosDesdeArchivo';
import { computeAplicarPreciosBd } from '@/lib/aplicarPreciosBdCotizacion';
import { cotizacionItemsRequierenAprobacionManager } from '@/lib/cotizacionVariacionManager';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import { usePrecios } from '@/hooks/usePrecios';
import { nombreSedeParaUi } from '@/lib/sedeNombreUi';
import { construirParseoPlantillaManual } from '@/lib/borradorCotizacionParseo';
import {
  agregarItemsListaPorExamenId,
  agruparPreviewCotizacionItems,
  buildExamenDePerfilSnapshot,
  enriquecerPacientesConExamenesAdicionales,
  extraerPerfilOrigenDesdeSnapshot,
  pacientesAlineadosConPreviewItems,
  resumenPerfilesOrigenParaExamen,
  textoResumenListaOrigen,
} from '@/lib/cotizacionPreview';
import { agruparItemsExtraCotizacion } from '@/lib/agruparItemsExtraCotizacion';
import { cargarSnapshot, derivarPacientesVistaDesdeSnapshot, derivarPreviewItemsDesdeSnapshot, derivarCotizacionItemsDesdeSnapshot, aplicarPreciosPorExamenIdEnSnapshot, aplicarPreciosCotizacionEnSnapshot, aplicarPreciosVigentesEnSnapshot, guardarSnapshot, reconstruirSnapshotDesdePedidoPacientes, asignarPedidoIdEnSnapshot, asignarCotizacionIdEnSnapshot, buildCrearPedidoPayloadDesdeSnapshot, preciosPorExamenIdDesdeCotizacionItems, listaPreciosSnapshotSoloNoCero, resumenEstructuraSnapshotParaDebug, sincronizarPreciosClienteEnSnapshot, restaurarPreciosSuperficialesEnSnapshot, aplicarPreciosClienteAlSnapshot, parseSnapshotCotizacionWizard, alinearIdsPacientesVistaConPedido, actualizarCondicionesPerfilEnSnapshot, type NuevoPedidoSnapshot } from '@/lib/nuevoPedidoSnapshot';
import {
  pedidoExamenSnapshotToCotizacionInput,
  pedidoTieneLineasPerfilResumen,
  perfilOrigenDesdePedidoItem,
  precioClienteDesdeSnapshotPedido,
} from '@/lib/pedidoItemsSnapshot';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import {
  coincidenNombreExamenImport,
  scoreCoincidenciaExamenImport,
} from '@/utils/parseEmpleadosFile';

/** Item extra agregado mediante el picker (EXAMEN suelto o examen expandido de un PERFIL EMO). */
type ItemExtra = {
  tipo_item: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre: string;
  /** Texto del protocolo del cliente (si viene del import Excel). */
  nombre_cliente_protocolo?: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  /**
   * Si vino expandido de un perfil EMO, guardamos referencia al perfil de origen
   * para poder agrupar visualmente las filas. El backend recibe los exámenes
   * como ítems individuales (tipo EXAMEN) sin que esta info viaje.
   */
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
  /** Códigos de condicional de la variante de perfil de origen (identidad de matching). */
  perfil_origen_condiciones?: CondicionesItemPerfil | null;
  /** Condicionales del ítem PERFIL (perfil creado desde cero / uni). */
  condiciones?: CondicionesItemPerfil | null;
  /** Clave local de perfiles creados desde cero (une shell + exámenes). */
  local_perfil_key?: string | null;
  /** Examen de un perfil local (mismo valor que local_perfil_key del shell). */
  perfil_origen_local_key?: string | null;
};

function perfilBaseKey(
  perfilId: number | null | undefined,
  tipoEmo: string | null | undefined,
  codigos?: string[] | null
): string {
  return perfilCondKey(perfilId, tipoEmo, codigos);
}

function codigosDesdeItemCotizacion(it: {
  examenes_snapshot_json?: unknown;
  condiciones?: { codigos?: string[] } | null;
  condiciones_firma?: string | null;
  perfil_origen_id?: number | null;
  perfil_origen_condiciones?: CondicionesItemPerfil | null;
}): string[] {
  if (it.perfil_origen_condiciones?.codigos) {
    return normalizarCondicionesItem(it.perfil_origen_condiciones).codigos;
  }
  if (it.condiciones?.codigos) return normalizarCondicionesItem(it.condiciones).codigos;
  if (it.condiciones_firma) {
    return String(it.condiciones_firma)
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  }
  try {
    const snap =
      typeof it.examenes_snapshot_json === 'string'
        ? JSON.parse(it.examenes_snapshot_json)
        : it.examenes_snapshot_json;
    if (snap && typeof snap === 'object') {
      return normalizarCondicionesItem((snap as { condiciones?: unknown }).condiciones).codigos;
    }
  } catch {
    /* ignore */
  }
  return [];
}

function mensajePerfilSinMatchCondicional(opts: {
  nombrePedido: string;
  codigosPedido: string[];
  nombreCot: string;
  codigosCot: string[];
}): string {
  const labelPedido =
    opts.codigosPedido.length > 0
      ? `${opts.nombrePedido} (${labelsCondiciones(opts.codigosPedido).join(', ')})`
      : `${opts.nombrePedido} sin condicional`;
  const labelCot =
    opts.codigosCot.length > 0
      ? `${opts.nombreCot} (${labelsCondiciones(opts.codigosCot).join(', ')})`
      : `${opts.nombreCot} sin condicional`;
  return `El pedido tiene ${labelPedido}; la cotización trae ${labelCot}. No son el mismo ítem (mismas condicionales requeridas).`;
}

/** Ícono (?) con tooltip flotante al pasar el cursor; no desplaza el layout. */
function InfoHoverHint({
  text,
  color,
  borderColor,
  backgroundColor,
}: {
  text: string;
  color: string;
  borderColor: string;
  backgroundColor: string;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <View style={styles.infoHintWrap}>
      <Pressable
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={styles.infoHintTrigger}
        accessibilityLabel={text}
        accessibilityRole="button"
        {...(Platform.OS === 'web' ? ({ title: text } as object) : {})}
      >
        <Ionicons name="help-circle-outline" size={15} color={color} />
      </Pressable>
      {hovered ? (
        <View
          pointerEvents="none"
          style={[
            styles.infoHintBubble,
            { backgroundColor, borderColor },
            Platform.OS === 'web'
              ? ({ boxShadow: '0 4px 14px rgba(15, 23, 42, 0.14)' } as const)
              : null,
          ]}
        >
          <ThemedText style={[styles.infoHintBubbleTxt, { color }]}>{text}</ThemedText>
        </View>
      ) : null}
    </View>
  );
}

const ETIQUETA_TIPO_EMO: Record<string, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Por visita',
};

/** ¿La línea de cotización ya está cubierta por un ítem del pedido (no en base)? */
function itemCotizacionRepresentadoEnPedido(
  it: CotizacionItemView,
  pedidoExamenes: PedidoExamenNorm[],
  pedidoItemEstaEnBase: (e: PedidoExamenNorm) => boolean,
  examenesCubiertosPorPerfil?: Set<number>
): boolean {
  const tipo = getTipoItem(it);
  if (tipo === 'PERFIL' && it.perfil_id) {
    return pedidoExamenes.some((e) => {
      if (pedidoItemEstaEnBase(e)) return false;
      const t = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return (
        t === 'PERFIL' &&
        Number(e.perfil_id) === Number(it.perfil_id) &&
        String(e.tipo_emo) === String(it.tipo_emo)
      );
    });
  }
  const exId = it.examen_id != null ? Number(it.examen_id) : null;
  if (exId == null || !Number.isFinite(exId)) return false;

  // Vincula por similitud: examen suelto del pedido o cubierto por un perfil del pedido.
  if (
    pedidoExamenes.some((e) => {
      if (pedidoItemEstaEnBase(e)) return false;
      const t = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return t === 'EXAMEN' && Number(e.examen_id) === exId;
    })
  ) {
    return true;
  }
  if (examenesCubiertosPorPerfil?.has(exId)) return true;

  // Misma familia de perfil (snapshot examen_de_perfil ↔ perfil del pedido).
  if (it.perfil_origen_id != null && Number(it.perfil_origen_id) > 0) {
    return pedidoExamenes.some((e) => {
      if (pedidoItemEstaEnBase(e)) return false;
      const t = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return (
        t === 'PERFIL' &&
        Number(e.perfil_id) === Number(it.perfil_origen_id) &&
        String(e.tipo_emo) === String(it.perfil_origen_tipo_emo ?? '')
      );
    });
  }
  return false;
}

function itemCotizacionToExtra(it: CotizacionItemView): ItemExtra {
  const tipo = getTipoItem(it);
  if (tipo === 'PERFIL') {
    const raw = String(it.tipo_emo || 'PREOC').toUpperCase();
    const te: TipoEmo = (['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const).includes(raw as TipoEmo)
      ? (raw as TipoEmo)
      : 'PREOC';
    return {
      tipo_item: 'PERFIL',
      perfil_id: it.perfil_id ?? null,
      tipo_emo: te,
      examen_id: null,
      nombre: nombreMostrar({
        tipo_item: 'PERFIL',
        perfil_id: it.perfil_id,
        tipo_emo: it.tipo_emo,
        nombre: it.nombre,
        perfil_nombre: it.perfil_nombre,
        examen_nombre: it.examen_nombre,
        examen_id: null,
        cantidad: it.cantidad,
        precio_base: it.precio_base,
        precio_final: it.precio_final,
      }),
      cantidad: it.cantidad,
      precio_base: it.precio_base,
      precio_final: it.precio_final,
    };
  }
  return {
    tipo_item: 'EXAMEN',
    perfil_id: null,
    tipo_emo: null,
    examen_id: it.examen_id ?? null,
    nombre: nombreExamenLegible(
      { nombre: it.nombre, examen_nombre: it.examen_nombre },
      it.examen_id
    ),
    nombre_cliente_protocolo: it.nombre_cliente_protocolo?.trim() || undefined,
    cantidad: it.cantidad,
    precio_base: it.precio_base,
    precio_final: it.precio_final,
    perfil_origen_id: it.perfil_origen_id ?? null,
    perfil_origen_nombre: it.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
  };
}

function cotizacionInputToPreviewItem(it: CotizacionItemInput): PreviewCotizacionItem {
  const snapRaw = it.examenes_snapshot_json;
  let snapObj: unknown = snapRaw ?? null;
  if (typeof snapRaw === 'string' && snapRaw.trim()) {
    try {
      snapObj = JSON.parse(snapRaw);
    } catch {
      snapObj = null;
    }
  }
  const origen = extraerPerfilOrigenDesdeSnapshot(snapObj);
  return {
    tipo_item: it.tipo_item,
    examen_id: Number(it.examen_id) || 0,
    nombre: it.nombre || 'Ítem',
    cantidad: Number(it.cantidad) || 0,
    precio_base: Number(it.precio_base) || 0,
    precio_final: Number(it.precio_final) || 0,
    perfil_id: it.perfil_id ?? null,
    tipo_emo: it.tipo_emo ?? null,
    perfil_nombre: null,
    perfil_origen_id: origen?.perfil_origen_id ?? null,
    perfil_origen_nombre: origen?.perfil_origen_nombre ?? null,
    perfil_origen_tipo_emo: origen?.perfil_origen_tipo_emo ?? null,
  };
}

/** Mapa `preciosEditados`: por `examen_id` y por `pedido_items.id` (cotización del cliente). */
function preciosEditadosMapDesdeCotizacionItems(
  items: Array<{
    tipo_item?: string;
    perfil_id?: number | null;
    tipo_emo?: string | null;
    examen_id?: number | null;
    precio_final: number;
  }>,
  pedidoExamenes: PedidoExamenNorm[]
): Record<number, number> {
  const precios = preciosPorExamenIdDesdeCotizacionItems(items);
  for (const i of items) {
    if (i.examen_id == null) continue;
    const precio = Number(i.precio_final) || 0;
    const matching = pedidoExamenes.find((e) => {
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return tipo === 'EXAMEN' && Number(e.examen_id) === Number(i.examen_id);
    });
    if (matching) precios[matching.id] = precio;
  }
  return precios;
}

/** ¿Examen suelto del pedido duplicado de un PERFIL del pedido ya expandido? */
function examenSueltoDuplicadoDePerfilPedido(
  examenId: number,
  perfiles: PedidoExamenNorm[],
  examenesPorPerfil: Record<string, Array<{ examen_id: number }>>
): boolean {
  for (const p of perfiles) {
    if (p.perfil_id == null) continue;
    const key = `${p.perfil_id}|${p.tipo_emo}`;
    const arr = examenesPorPerfil[key];
    if (arr?.some((ex) => Number(ex.examen_id) === examenId)) return true;
  }
  return false;
}

function clavePerfilEmoCot(
  perfilId: number | null | undefined,
  tipoEmo: TipoEmo | string | null | undefined,
  codigos?: string[] | null
): string {
  return perfilCondKey(perfilId, tipoEmo, codigos);
}

/** examen_id ya listados como EXAMEN suelto del pedido (no duplicado de perfil). */
function idsExamenesStandaloneDelPedido(
  examenes: PedidoExamenNorm[] | undefined,
  perfiles: PedidoExamenNorm[],
  examenesPorPerfil: Record<string, Array<{ examen_id: number }>>,
  pedidoItemEstaEnBase: (e: PedidoExamenNorm) => boolean
): Set<number> {
  const s = new Set<number>();
  for (const e of examenes ?? []) {
    if (pedidoItemEstaEnBase(e)) continue;
    const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
    if (tipo !== 'EXAMEN' || e.examen_id == null) continue;
    const exId = Number(e.examen_id);
    if (examenSueltoDuplicadoDePerfilPedido(exId, perfiles, examenesPorPerfil)) continue;
    s.add(exId);
  }
  return s;
}

/** Forma normalizada de un ítem del pedido (de pedido_items, puede ser PERFIL o EXAMEN). */
type PedidoExamenNorm = {
  id: number; // pedido_items.id (clave única por fila)
  tipo_item: 'PERFIL' | 'EXAMEN';
  perfil_id: number | null;
  tipo_emo: TipoEmo | null;
  examen_id: number | null;
  perfil_nombre: string | null;
  nombre: string;
  cantidad: number;
  precio_base: number;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: TipoEmo | null;
  examenes_snapshot_json?: unknown;
  condiciones_firma?: string;
  condiciones?: CondicionesItemPerfil | null;
};

/** Item de lista para esta pantalla: datos del API sin examenes (se cargan al seleccionar). */
type PedidoListItem = {
  id: number;
  numero_pedido: string;
  cliente_nombre: string;
  fecha_creacion: string;
  /** Presentes en detalle API; en lista suelen faltar hasta cargar el pedido. */
  empresa_id?: number | null;
  sede_id?: number | null;
  total_empleados?: number;
  examenes: PedidoExamenNorm[];
};

/**
 * Normaliza examenes del API al formato del formulario.
 * IMPORTANTE: ahora preservamos `tipo_item`, `perfil_id`, `tipo_emo`, `examen_id` y
 * `perfil_nombre` porque el pedido puede contener ítems PERFIL además de EXAMEN.
 * El campo `id` corresponde a `pedido_items.id` (clave única por fila) — lo usamos
 * para `preciosEditados` y `precioRawInput`.
 */
function normalizeExamenesFromApi(
  examenes: Array<{
    id?: number;
    tipo_item?: 'PERFIL' | 'EXAMEN' | string;
    perfil_id?: number | null;
    tipo_emo?: string | null;
    examen_id?: number | null;
    nombre?: string | null;
    examen_nombre?: string | null;
    perfil_nombre?: string | null;
    cantidad?: number;
    precio_base?: number;
    perfil_origen_id?: number | null;
    perfil_origen_nombre?: string | null;
    perfil_origen_tipo_emo?: string | null;
    examenes_snapshot_json?: unknown;
    condiciones_firma?: string | null;
    condiciones?: CondicionesItemPerfil | null;
  }>
) {
  return (examenes ?? []).map((e, idx) => {
    const tipo_item =
      (e.tipo_item && String(e.tipo_item).toUpperCase() === 'PERFIL') ||
      (e.perfil_id != null && e.examen_id == null)
        ? ('PERFIL' as const)
        : ('EXAMEN' as const);
    const filaId = Number(e.id != null ? e.id : (e.examen_id != null ? e.examen_id : idx));
    const examenId = e.examen_id != null ? Number(e.examen_id) : null;
    const nombreResuelto =
      tipo_item === 'PERFIL'
        ? (e.perfil_nombre || e.nombre || `Perfil ${e.perfil_id ?? ''}`).toString().trim()
        : nombreExamenLegible(
            { examen_nombre: e.examen_nombre ?? null, nombre: e.nombre ?? null },
            examenId
          );
    const origen = perfilOrigenDesdePedidoItem(e);
    const condiciones = normalizarCondicionesItem(
      e.condiciones ??
        (() => {
          try {
            const snap =
              typeof e.examenes_snapshot_json === 'string'
                ? JSON.parse(e.examenes_snapshot_json)
                : e.examenes_snapshot_json;
            return (snap as { condiciones?: unknown } | null)?.condiciones;
          } catch {
            return null;
          }
        })()
    );
    const condiciones_firma =
      e.condiciones_firma != null
        ? String(e.condiciones_firma)
        : condiciones.codigos.join(',');
    return {
      id: filaId,
      tipo_item,
      perfil_id: e.perfil_id != null ? Number(e.perfil_id) : null,
      tipo_emo: (e.tipo_emo ? String(e.tipo_emo).toUpperCase() : null) as TipoEmo | null,
      examen_id: examenId,
      perfil_nombre: e.perfil_nombre ?? null,
      nombre: nombreResuelto,
      cantidad: Number(e.cantidad ?? 1),
      precio_base: Number(e.precio_base ?? 0),
      perfil_origen_id: origen.perfil_origen_id,
      perfil_origen_nombre: origen.perfil_origen_nombre,
      perfil_origen_tipo_emo: origen.perfil_origen_tipo_emo,
      examenes_snapshot_json: e.examenes_snapshot_json ?? null,
      condiciones_firma,
      condiciones,
    };
  });
}

/** Fecha de referencia para el filtro. En __DEV__ usamos fecha fija (demos en feb 2025). */
const getFechaReferencia = () => (__DEV__ ? new Date(2025, 1, 4) : new Date());

export default function NuevaCotizacionScreen() {
  const params = useLocalSearchParams<{
    pedidoId?: string;
    desdeCliente?: string;
    cotizacionId?: string;
    cotizacionBaseId?: string;
    /** 1: ítems resueltos del protocolo Excel se incorporan al elegir un pedido */
    desdeProtocolo?: string;
    /** ID de cotización existente: copiar ítems como plantilla para otra empresa */
    plantillaCotizacionId?: string;
    /** 1: manager revisa cotización enviada desde bandeja de entrada */
    revisionManager?: string;
    /** 1: datos del wizard «nuevo pedido» (snapshot local, precios en 0) */
    desdeNuevoPedido?: string;
  }>();
  const desdeProtocolo = params.desdeProtocolo === '1';
  const desdeCliente = params.desdeCliente === '1';
  const desdeNuevoPedido = params.desdeNuevoPedido === '1';
  const esRevisionManager = params.revisionManager === '1';
  const plantillaCotizacionIdParam = params.plantillaCotizacionId
    ? parseInt(String(params.plantillaCotizacionId), 10)
    : null;
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const inputSurfaceColor = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const navigation = useNavigation();
  const { user, isManager, isVendedor } = useUser();
  const { getEmpresaUsuario } = useEmpresaUsuario();
  const isDesktop = useIsDesktop();
  const compact = !isDesktop;

  const handleBackCotizacion = useCallback(() => {
    if (params.pedidoId) {
      router.replace({ pathname: '/detalle-pedido', params: { id: params.pedidoId } });
    } else if (esRevisionManager) {
      router.replace('/(tabs)/bandeja-entrada');
    } else if (desdeNuevoPedido) {
      router.replace({ pathname: '/nuevo-pedido', params: { paso: '3' } });
    } else {
      router.replace(desdeCliente ? '/(tabs)/cliente-cotizaciones' : '/(tabs)/ventas-cotizaciones');
    }
  }, [params.pedidoId, esRevisionManager, desdeNuevoPedido, desdeCliente]);

  useEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  const goToTabCotizaciones = () => {
    router.replace(desdeCliente ? '/(tabs)/cliente-cotizaciones' : '/(tabs)/ventas-cotizaciones');
  };

  const goToDetallePedido = () => {
    if (params.pedidoId) {
      router.replace({ pathname: '/detalle-pedido', params: { id: params.pedidoId } });
    } else {
      goToTabCotizaciones();
    }
  };

  const {
    pedidoIdParaCotizar,
    setPedidoIdParaCotizar,
    previewCotizacionItems: previewCotizacionDesdeProtocolo,
    setPreviewCotizacionItems,
    previewPacientesWizard,
    setPreviewPacientesWizard,
    examenesNoEncontrados,
    solicitarRefetchListaPedidosCliente,
  } = useVentasContext();
  const protocoloPedidoAplicadoRef = useRef<number | null>(null);
  const nuevoPedidoHidratadoRef = useRef(false);
  const plantillaAplicadaRef = useRef<number | null>(null);
  const cotizacionItemsHidratadosRef = useRef<number | null>(null);
  const pedidoAdicionalesHidratadosRef = useRef<number | null>(null);
  const omitirPedidoDesdeParamsRef = useRef(false);
  const {
    cotizaciones,
    listarCotizaciones,
    crearCotizacion: crearCotizacionApi,
    crearCotizacionComplementaria,
    actualizarCotizacion: actualizarCotizacionApi,
    obtenerCotizacion: obtenerCotizacionApi,
  } = useCotizaciones();
  const { getAllEmpresas } = useEmpresas();
  const { listarSedes } = useSedes();
  const {
    listarPedidos,
    listarMisPedidos,
    obtenerPedido: obtenerPedidoApi,
    crearPedido: crearPedidoApi,
    actualizarWizardSnapshotPedido,
  } = usePedidos();

  const cotizacionIdParam = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;
  const cotizacionBaseIdParam = params.cotizacionBaseId ? parseInt(params.cotizacionBaseId, 10) : null;
  const esComplementaria = !!cotizacionBaseIdParam;
  const [cotizacionExistenteApi, setCotizacionExistenteApi] = useState<Cotizacion | null>(null);
  const cotizacionExistente = cotizacionExistenteApi ?? (cotizacionIdParam ? cotizaciones.find((c) => c.id === cotizacionIdParam) : null);
  const esRevisionCotizacionCliente =
    !desdeCliente &&
    cotizacionExistente?.estado === 'ENVIADA' &&
    cotizacionExistente?.creador_tipo === 'CLIENTE';
  const cotizacionPropuestaPorCliente =
    !desdeCliente &&
    cotizacionExistente?.creador_tipo === 'CLIENTE' &&
    (cotizacionExistente.estado === 'BORRADOR' || cotizacionExistente.estado === 'ENVIADA');
  const yaAprobadaRevision =
    esRevisionManager &&
    (cotizacionExistente?.estado === 'APROBADA_POR_MANAGER' ||
      cotizacionExistente?.estado === 'APROBADA');
  const puedeEditarPrecios =
    (!desdeCliente || desdeNuevoPedido) && !yaAprobadaRevision;
  const mostrarSeccionVendedor = !desdeCliente || esRevisionManager || esRevisionCotizacionCliente;
  /** Cliente en paso 3 del wizard: precio por perfil, sin listar exámenes internos. */
  const cotizacionClienteOcultarExamenesPerfil = desdeCliente && desdeNuevoPedido;
  const esPersonalVentas = isVendedor || isManager;
  const mostrarBtnUsarPreciosBd =
    esPersonalVentas && !desdeCliente && puedeEditarPrecios;
  const [notasManager, setNotasManager] = useState('');
  const [confirmarAprobarManagerVisible, setConfirmarAprobarManagerVisible] = useState(false);
  const [guardandoRevisionManager, setGuardandoRevisionManager] = useState(false);
  const [errorCargaRevisionManager, setErrorCargaRevisionManager] = useState<string | null>(null);
  const preciosRevisionHidratadosRef = useRef(false);

  const [pedidoDesdeApi, setPedidoDesdeApi] = useState<{
    id: number;
    numero_pedido?: string;
    cliente_nombre?: string;
    empresa_id?: number | null;
    sede_id?: number | null;
    total_empleados?: number;
    examenes: PedidoExamenNorm[];
  } | null>(null);
  const [cotizacionBaseDetalle, setCotizacionBaseDetalle] = useState<Cotizacion | null>(null);
  const [pedidoSeleccionado, setPedidoSeleccionado] = useState<number | null>(null);
  const [preciosEditados, setPreciosEditados] = useState<Record<number, number>>({});
  const [filtroEmpresa, setFiltroEmpresa] = useState('');
  const [filtroNumero, setFiltroNumero] = useState('');
  const [filtroFecha, setFiltroFecha] = useState<'todos' | 'semana' | '2semanas' | '1mes' | '3meses'>('todos');
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [ajustePctInput, setAjustePctInput] = useState('');
  const [buscarExamen, setBuscarExamen] = useState('');
  const [soloConVariacion, setSoloConVariacion] = useState(false);
  const [precioRawInput, setPrecioRawInput] = useState<Record<number, string>>({});
  const [precioRawPerfilCliente, setPrecioRawPerfilCliente] = useState<Record<string, string>>({});
  const [empresaUsuario, setEmpresaUsuario] = useState<Empresa | null>(null);
  const [listaPedidos, setListaPedidos] = useState<PedidoListItem[]>([]);
  const [loadingInicial, setLoadingInicial] = useState(true);
  const [loadingDetallePedido, setLoadingDetallePedido] = useState(false);
  const [notasAlManager, setNotasAlManager] = useState('');
  const [enviandoAlManager, setEnviandoAlManager] = useState(false);
  const [enviandoAlCliente, setEnviandoAlCliente] = useState(false);
  /**
   * Items extras que NO vienen del pedido original: perfiles EMO (catálogo o desde cero).
   */
  const [itemsExtra, setItemsExtra] = useState<ItemExtra[]>([]);
  /** Catálogo de perfiles (mismo popup que Propuestas, con sección privados de empresa). */
  const [agregarDesdeCatalogoOpen, setAgregarDesdeCatalogoOpen] = useState(false);
  /** Chooser compacto: crear perfil nuevo vs catálogo (igual que Propuestas). */
  const [agregarPerfilChooserOpen, setAgregarPerfilChooserOpen] = useState(false);
  const [agregarPerfilModal, setAgregarPerfilModal] = useState<{
    nombre: string;
    tipo: TipoEmo | null;
  } | null>(null);
  /** Renombrar un grupo de perfil en itemsExtra (mismo UX que Propuestas). */
  const [renombrarExtraModal, setRenombrarExtraModal] = useState<{
    indices: number[];
    nombre: string;
    kind: 'perfil' | 'perfil-uni';
  } | null>(null);
  /** Renombrar un perfil que viene del pedido (línea PERFIL). */
  const [renombrarPedidoModal, setRenombrarPedidoModal] = useState<{
    pedidoItemId: number;
    nombre: string;
  } | null>(null);
  /** Condicionales de un grupo extra (se aplican a todas las filas del grupo). */
  const [condicionesExtraGroup, setCondicionesExtraGroup] = useState<{
    indices: number[];
    nombre: string;
    tipoEmo: TipoEmo | null;
    value: CondicionesItemPerfil;
  } | null>(null);
  /** Agregar examen a un perfil extra (mismo flujo que Propuestas). */
  const [agregarExamenAGrupo, setAgregarExamenAGrupo] = useState<{
    indices: number[];
    perfilOrigenId: number | null;
    perfilOrigenNombre: string;
    perfilOrigenTipoEmo: TipoEmo | null;
    localPerfilKey: string | null;
    omitirExamenIds: number[];
  } | null>(null);
  /** Edición de condicionales de un ítem PERFIL del pedido (por pedido_items.id). */
  const [condicionesPedidoItemId, setCondicionesPedidoItemId] = useState<number | null>(null);
  /** Tras elegir en el picker: si hay pedido con pacientes, pedimos a quién asignar. */
  const [selPendienteAsignar, setSelPendienteAsignar] = useState<PickerSelection | null>(null);
  const [asignandoAPaciente, setAsignandoAPaciente] = useState(false);
  const [guardandoPlantilla, setGuardandoPlantilla] = useState(false);
  const [cargandoPlantilla, setCargandoPlantilla] = useState(false);
  const [plantillaOrigen, setPlantillaOrigen] = useState<{ id: number; numero: string } | null>(null);
  const [nombrePlantillaModal, setNombrePlantillaModal] = useState(false);
  const [nombrePlantillaInput, setNombrePlantillaInput] = useState('');

  /** Repara ítems que quedaron como EXAMEN sin id (deben ser shells de perfil). */
  useEffect(() => {
    setItemsExtra((prev) => {
      let changed = false;
      const next = prev.map((it, idx) => {
        const tipo = String(it.tipo_item || '').toUpperCase();
        if (
          tipo === 'EXAMEN' &&
          (it.examen_id == null || Number(it.examen_id) <= 0) &&
          !it.perfil_origen_id &&
          !it.perfil_origen_local_key
        ) {
          changed = true;
          const teRaw = String(it.tipo_emo || 'PREOC').toUpperCase();
          const te: TipoEmo = (['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const).includes(
            teRaw as TipoEmo
          )
            ? (teRaw as TipoEmo)
            : 'PREOC';
          return {
            ...it,
            tipo_item: 'PERFIL' as const,
            perfil_id: null,
            tipo_emo: te,
            examen_id: null,
            local_perfil_key:
              it.local_perfil_key ||
              `heal-${String(it.nombre || 'perfil')
                .trim()
                .toLowerCase()
                .replace(/\s+/g, '-')}-${te}-${idx}`,
            condiciones: it.condiciones ?? { codigos: [], nota: null },
          };
        }
        if (tipo === 'PERFIL' && !it.local_perfil_key && !it.perfil_id) {
          changed = true;
          return {
            ...it,
            local_perfil_key: `heal-shell-${idx}-${String(it.nombre || '')
              .trim()
              .toLowerCase()}`,
          };
        }
        return it;
      });
      return changed ? next : prev;
    });
  }, [itemsExtra]);

  /** Vendedor: cotización puede armarse sin empresa/pedido; se asignan después. */
  const [todasEmpresas, setTodasEmpresas] = useState<Empresa[]>([]);
  const [sedesLista, setSedesLista] = useState<Array<{ id: number; nombre: string; activa: boolean }>>([]);
  const [busquedaEmpresa, setBusquedaEmpresa] = useState('');
  const [empresaElegida, setEmpresaElegida] = useState<Empresa | null>(null);
  const [sedeElegidaId, setSedeElegidaId] = useState<number | null>(null);
  const [cargandoEmpresasSedes, setCargandoEmpresasSedes] = useState(false);
  const [creandoPedidoPorEmpresa, setCreandoPedidoPorEmpresa] = useState(false);
  const [mostrarPedidosExistentes, setMostrarPedidosExistentes] = useState(false);
  /** Cuál de los dos paneles opcionales está abierto en la pantalla de bienvenida. */
  const [panelSetup, setPanelSetup] = useState<'empresa' | 'pedido' | null>(null);
  /**
   * Modal reutilizable para elegir empresa **sin** crear pedido. Se usa
   * tanto desde el setup inicial (opción rápida "Solo empresa") como desde
   * el context-card del panel de cotización (para cambiar / desasignar).
   */
  const [empresaSoloPickerOpen, setEmpresaSoloPickerOpen] = useState(false);
  /**
   * Modal para cambiar la sede activa desde el context-card. La sede define
   * qué tarifa del catálogo se usa al agregar exámenes / perfiles; sin sede
   * los ítems aparecen como "Sin BD".
   */
  const [sedePickerOpen, setSedePickerOpen] = useState(false);
  /** Lista → detalle para cambiar el pedido vinculado sin resetear la cotización. */
  const [pedidoPickerOpen, setPedidoPickerOpen] = useState(false);
  /**
   * Cotización “libre”: se pueden añadir ítems/precios sin haber elegido
   * empresa ni pedido. Al guardar/enviar sí hace falta asignar.
   */
  const [modoSinAsignar, setModoSinAsignar] = useState(
    () =>
      !desdeCliente &&
      !esRevisionManager &&
      !params.pedidoId &&
      !params.cotizacionId &&
      !params.cotizacionBaseId &&
      !desdeNuevoPedido &&
      !desdeProtocolo
  );
  const [hidratandoNuevoPedido, setHidratandoNuevoPedido] = useState(() => desdeNuevoPedido);
  /** Pedido creado por wizard cliente: snapshot reconstruido desde API (vendedor cotiza). */
  const [snapshotPedidoWizard, setSnapshotPedidoWizard] = useState<NuevoPedidoSnapshot | null>(null);
  const [vinculandoAlPedido, setVinculandoAlPedido] = useState(false);

  /** Import de precios desde archivo (Excel / PDF) usando el mismo pipeline del protocolo. */
  const { cargando: importandoArchivoPrecios, elegirYParsear: elegirArchivoPrecios } = useProtocoloImporter();
  /** Para obtener los exámenes que componen un perfil EMO al añadirlo. */
  const { obtenerExamenesPorTipo } = useEmoPerfiles();
  const {
    obtenerExamenesPerfil: obtenerPreciosExamenesPerfil,
    listarPreciosSede,
  } = usePrecios();
  const [aplicandoPreciosBd, setAplicandoPreciosBd] = useState(false);
  /**
   * Cache de exámenes constituyentes de cada perfil presente en `pedido.examenes`.
   * Se llena de forma asíncrona al cargar el pedido. Key: `${perfil_id}|${tipo_emo}`.
   */
  const [examenesPorPerfilPedido, setExamenesPorPerfilPedido] = useState<
    Record<string, Array<{ examen_id: number; nombre_examen: string; precio_base?: number }>>
  >({});

  /** Set de examen_ids que están cubiertos por un perfil del pedido (para no mostrarlos dos veces). */
  const examenesCubiertosPorPerfilPedido = useMemo(() => {
    const s = new Set<number>();
    Object.values(examenesPorPerfilPedido).forEach((arr) => {
      arr.forEach((e) => s.add(Number(e.examen_id)));
    });
    return s;
  }, [examenesPorPerfilPedido]);

  /**
   * Precios por examen dentro de un perfil del pedido. El usuario asigna un precio
   * a cada examen que compone el perfil (no un único precio para el perfil entero).
   * Estructura: `pedidoItem.id -> examen_id -> precio`.
   */
  const [preciosExamenesPerfilPedido, setPreciosExamenesPerfilPedido] = useState<
    Record<number, Record<number, number>>
  >({});
  /** Buffer de input crudo para los precios por examen del perfil del pedido. Key: `${pedidoItemId}-${examenId}`. */
  const [precioRawExamenesPerfilPedido, setPrecioRawExamenesPerfilPedido] = useState<
    Record<string, string>
  >({});
  /** Buffer de input para precios globales por examen_id (vista Personas / propagación). */
  const [precioRawPorExamenId, setPrecioRawPorExamenId] = useState<Record<number, string>>({});

  /**
   * Estado de expansión por grupo. Por defecto los grupos están colapsados
   * para no ocupar pantalla; el usuario despliega el que quiere editar.
   * El estado guarda los grupos *expandidos*; los que no aparecen están colapsados.
   */
  const [gruposExpandidos, setGruposExpandidos] = useState<Record<string, boolean>>({});
  const toggleGrupo = useCallback((key: string) => {
    setGruposExpandidos((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);
  const [modoVista, setModoVista] = useState<ModoVistaCotizacion>('PERFILES');

  useEffect(() => {
    if (cotizacionClienteOcultarExamenesPerfil && modoVista === 'PLANA') {
      setModoVista('PERFILES');
    }
  }, [cotizacionClienteOcultarExamenesPerfil, modoVista]);
  const [pacientesRaw, setPacientesRaw] = useState<PacienteFacturaVista[]>([]);
  const [pacientes, setPacientes] = useState<PacienteFacturaVista[]>([]);
  const [loadingPacientes, setLoadingPacientes] = useState(false);
  const [personasExpandidas, setPersonasExpandidas] = useState<Set<number>>(() => new Set());
  const [herramientasExpandidas, setHerramientasExpandidas] = useState(false);
  const togglePersonaExpand = useCallback((id: number) => {
    setPersonasExpandidas((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const [resultadoImportPrecios, setResultadoImportPrecios] = useState<{
    fileName: string;
    actualizados: Array<{ nombre: string; precio: number; matchedNombre: string }>;
    noEncontrados: PrecioImportado[];
    totalDetectados: number;
  } | null>(null);

  /** Mapear respuesta API a formato de lista (sin examenes; se cargan al seleccionar). */
  const mapApiPedidoToListItem = useCallback((p: PedidoApi): PedidoListItem => ({
    id: p.id,
    numero_pedido: p.numero_pedido ?? '',
    cliente_nombre: (p.empresa_nombre ?? '').trim(),
    fecha_creacion: (p.fecha_creacion ?? '').split('T')[0] || '',
    empresa_id: p.empresa_id,
    sede_id: p.sede_id,
    total_empleados: p.total_empleados != null ? Number(p.total_empleados) : undefined,
    examenes: [],
  }), []);

  const empresasFiltradas = useMemo(() => {
    const q = busquedaEmpresa.trim().toLowerCase();
    if (!q) return todasEmpresas;
    return todasEmpresas.filter((e) => {
      const nombre = (e.razon_social ?? '').toLowerCase();
      const r = (e.ruc ?? '').toLowerCase();
      return nombre.includes(q) || r.includes(q);
    });
  }, [busquedaEmpresa, todasEmpresas]);

  useEffect(() => {
    if (desdeCliente) return;
    let cancelled = false;
    setCargandoEmpresasSedes(true);
    Promise.all([getAllEmpresas().catch(() => [] as Empresa[]), listarSedes().catch(() => [])])
      .then(([em, sd]) => {
        if (cancelled) return;
        setTodasEmpresas(Array.isArray(em) ? em : []);
        setSedesLista(sd);
        const primera = sd.find((s) => s.activa) ?? sd[0];
        if (primera) setSedeElegidaId(primera.id);
      })
      .finally(() => {
        if (!cancelled) setCargandoEmpresasSedes(false);
      });
    return () => { cancelled = true; };
  }, [desdeCliente, getAllEmpresas, listarSedes]);

  useFocusEffect(
    useCallback(() => {
      if (desdeCliente) return;
      getAllEmpresas()
        .then((em) => {
          setTodasEmpresas(Array.isArray(em) ? em : []);
        })
        .catch(() => {});
    }, [desdeCliente, getAllEmpresas])
  );

  /**
   * Cuando cambia la sede (o al montar con ítems ya presentes), refresca el
   * `precio_base` de los ítems provenientes de perfiles EMO que están con
   * "Sin BD" (precio_base <= 0). Así el usuario ve la tarifa correcta sin
   * tener que eliminar y re-agregar el perfil.
   */
  useEffect(() => {
    if (desdeCliente) return;
    if (sedeElegidaId == null) return;
    // Ítems que provienen de un perfil (perfil_origen_id > 0) y aparecen
    // con "Sin BD". Solo estos requieren consulta al catálogo por perfil.
    const perfilesConItemsSinPrecio = new Map<
      string,
      { perfilId: number; tipoEmo: string; examenIds: Set<number> }
    >();
    for (const it of itemsExtra) {
      const perfilId = Number(it.perfil_origen_id) || 0;
      const tipoEmo = String(it.perfil_origen_tipo_emo ?? '').toUpperCase();
      const examenId = Number(it.examen_id) || 0;
      if (perfilId <= 0 || !tipoEmo || examenId <= 0) continue;
      if (Number(it.precio_base) > 0) continue;
      const key = `${perfilId}|${tipoEmo}`;
      let bucket = perfilesConItemsSinPrecio.get(key);
      if (!bucket) {
        bucket = { perfilId, tipoEmo, examenIds: new Set() };
        perfilesConItemsSinPrecio.set(key, bucket);
      }
      bucket.examenIds.add(examenId);
    }
    if (perfilesConItemsSinPrecio.size === 0) return;

    let cancelled = false;
    (async () => {
      const preciosPorExamenId = new Map<number, number>();
      for (const { perfilId, tipoEmo } of perfilesConItemsSinPrecio.values()) {
        try {
          const porTipo = await obtenerPreciosExamenesPerfil(perfilId, sedeElegidaId);
          const lista = (porTipo as Record<string, Array<{
            examen_id: number;
            precio_hasta_15?: number | null;
            precio_desde_16?: number | null;
          }>>)?.[tipoEmo] ?? [];
          for (const ex of lista) {
            const id = Number(ex.examen_id);
            if (!Number.isFinite(id) || id <= 0) continue;
            const desde16 =
              ex.precio_desde_16 != null ? Number(ex.precio_desde_16) : NaN;
            const hasta15 =
              ex.precio_hasta_15 != null ? Number(ex.precio_hasta_15) : NaN;
            const precio = Number.isFinite(desde16)
              ? desde16
              : Number.isFinite(hasta15)
                ? hasta15
                : 0;
            if (precio > 0) preciosPorExamenId.set(id, precio);
          }
        } catch {
          // Si un perfil falla, seguimos con los demás.
        }
      }
      if (cancelled || preciosPorExamenId.size === 0) return;
      setItemsExtra((prev) =>
        prev.map((it) => {
          const exId = Number(it.examen_id) || 0;
          if (exId <= 0) return it;
          if (Number(it.precio_base) > 0) return it;
          const nuevoPrecio = preciosPorExamenId.get(exId);
          if (nuevoPrecio == null || nuevoPrecio <= 0) return it;
          return { ...it, precio_base: nuevoPrecio };
        })
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [sedeElegidaId, itemsExtra, obtenerPreciosExamenesPerfil, desdeCliente]);

  const continuarConEmpresaYSede = useCallback(async () => {
    if (!empresaElegida || sedeElegidaId == null) {
      Alert.alert('Empresa y sede', 'Elija una empresa y la sede para la cual aplican los precios del catálogo.');
      return;
    }
    setCreandoPedidoPorEmpresa(true);
    try {
      const { pedido } = await crearPedidoApi({
        empresa_id: empresaElegida.id,
        sede_id: sedeElegidaId,
        total_empleados: 0,
      });
      setPrecioRawInput({});
      setPedidoSeleccionado(pedido.id);
      setModoSinAsignar(false);
      setListaPedidos((prev) => {
        if (prev.some((x) => x.id === pedido.id)) return prev;
        return [mapApiPedidoToListItem(pedido as PedidoApi), ...prev];
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'No se pudo iniciar la cotización para esta empresa';
      Alert.alert('Error', msg);
    } finally {
      setCreandoPedidoPorEmpresa(false);
    }
  }, [empresaElegida, sedeElegidaId, crearPedidoApi, mapApiPedidoToListItem]);

  /** Carga inicial: pedidos, cotizaciones y empresa (si cliente). Sin datos dummy. */
  useEffect(() => {
    let cancelled = false;
    setLoadingInicial(true);
    const load = async () => {
      try {
        const [pedidosRes] = await Promise.all([
          desdeCliente ? listarMisPedidos({ limit: 100 }) : listarPedidos({ limit: 100 }),
          listarCotizaciones(),
        ]);
        if (cancelled) return;
        setListaPedidos((pedidosRes.pedidos ?? []).map(mapApiPedidoToListItem));
        if (desdeCliente && user?.id) {
          const emp = await getEmpresaUsuario().catch(() => null);
          if (!cancelled) setEmpresaUsuario(emp);
        }
      } catch {
        if (!cancelled) setListaPedidos([]);
      } finally {
        if (!cancelled) setLoadingInicial(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [desdeCliente, user?.id, listarMisPedidos, listarPedidos, listarCotizaciones, getEmpresaUsuario, mapApiPedidoToListItem]);

  /** Cargar detalle del pedido cuando el usuario elige uno de la lista (no desde params). */
  useEffect(() => {
    if (!pedidoSeleccionado || params.pedidoId || esRevisionManager) return;
    if (pedidoDesdeApi?.id === pedidoSeleccionado) {
      setLoadingDetallePedido(false);
      return;
    }
    let cancelled = false;
    setLoadingDetallePedido(true);
    obtenerPedidoApi(pedidoSeleccionado)
      .then((res: any) => {
        if (cancelled) return;
        const examenes = normalizeExamenesFromApi(res.examenes ?? []);
        setPedidoDesdeApi({
          id: res.id,
          numero_pedido: res.numero_pedido,
          cliente_nombre: String(res.empresa_nombre ?? '').trim(),
          empresa_id: res.empresa_id != null ? Number(res.empresa_id) : null,
          sede_id: res.sede_id != null ? Number(res.sede_id) : null,
          total_empleados: res.total_empleados != null ? Number(res.total_empleados) : undefined,
          examenes,
        });
        setPreciosEditados((prev) => {
          const next = { ...prev };
          examenes.forEach((e) => {
            if (next[e.id] === undefined) next[e.id] = desdeCliente ? 0 : 0;
          });
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setPedidoDesdeApi(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetallePedido(false);
      });
    return () => { cancelled = true; };
  }, [pedidoSeleccionado, params.pedidoId, esRevisionManager, pedidoDesdeApi?.id, obtenerPedidoApi, desdeCliente]);

  /** Hidrata ítems y pacientes desde el snapshot del wizard «nuevo pedido». */
  useEffect(() => {
    if (!desdeNuevoPedido || nuevoPedidoHidratadoRef.current) return;
    let cancelled = false;
    (async () => {
      let items = previewCotizacionDesdeProtocolo;
      let pacientesSnap = previewPacientesWizard;
      if (!items?.length || !pacientesSnap?.length) {
        const snap = await cargarSnapshot();
        if (snap?.pacientes?.length) {
          items = derivarPreviewItemsDesdeSnapshot(snap);
          pacientesSnap = derivarPacientesVistaDesdeSnapshot(snap);
        }
      }
      if (pacientesSnap?.length) {
        setPacientesRaw(pacientesSnap);
        if (!previewPacientesWizard?.length) {
          setPreviewPacientesWizard(pacientesSnap);
        }
      }
      if (!items?.length) {
        if (!cancelled) {
          nuevoPedidoHidratadoRef.current = true;
          setHidratandoNuevoPedido(false);
        }
        return;
      }
      const extras: ItemExtra[] = items.map((p) => ({
        tipo_item: 'EXAMEN',
        perfil_id: null,
        tipo_emo: null,
        examen_id: p.examen_id,
        nombre: p.nombre,
        cantidad: Math.max(1, Number(p.cantidad) || 1),
        precio_base: desdeCliente ? 0 : Number(p.precio_base) || 0,
        precio_final: 0,
        perfil_origen_id: p.perfil_origen_id ?? null,
        perfil_origen_nombre: p.perfil_origen_nombre ?? null,
        perfil_origen_tipo_emo: (p.perfil_origen_tipo_emo as TipoEmo | null) ?? null,
      }));
      setItemsExtra((prev) => (prev.length > 0 ? prev : extras));
      if (!cancelled) {
        nuevoPedidoHidratadoRef.current = true;
        setHidratandoNuevoPedido(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    desdeNuevoPedido,
    previewCotizacionDesdeProtocolo,
    previewPacientesWizard,
    setPreviewPacientesWizard,
    desdeCliente,
  ]);

  /** Persiste precios importados/editados en el snapshot del wizard (paso 4 cliente). */
  useEffect(() => {
    if (!desdeNuevoPedido || !desdeCliente || hidratandoNuevoPedido) return;
    if (!nuevoPedidoHidratadoRef.current || itemsExtra.length === 0) return;

    void (async () => {
      const snap = await cargarSnapshot();
      if (!snap?.pacientes.length) return;
      const actualizado = aplicarPreciosClienteAlSnapshot(snap, itemsExtra, preciosEditados);
      await guardarSnapshot(actualizado);
    })();
  }, [desdeNuevoPedido, desdeCliente, hidratandoNuevoPedido, itemsExtra, preciosEditados]);

  /** Incorpora exámenes resueltos del protocolo (import en Cotizaciones) al elegir un pedido. */
  useEffect(() => {
    if (!desdeProtocolo) return;
    if (!previewCotizacionDesdeProtocolo?.length) return;
    if (!pedidoDesdeApi?.id || pedidoDesdeApi.id !== pedidoSeleccionado) return;
    if (protocoloPedidoAplicadoRef.current === pedidoDesdeApi.id) return;
    const examenIdsEnPedido = new Set(
      (pedidoDesdeApi.examenes ?? [])
        .map((e) => (e.examen_id != null ? Number(e.examen_id) : null))
        .filter((id): id is number => id != null && Number.isFinite(id))
    );
    const extras: ItemExtra[] = previewCotizacionDesdeProtocolo
      .filter(
        (p) =>
          typeof p.examen_id === 'number' &&
          !Number.isNaN(p.examen_id) &&
          !examenIdsEnPedido.has(p.examen_id)
      )
      .map((p) => ({
        tipo_item: 'EXAMEN',
        perfil_id: null,
        tipo_emo: null,
        examen_id: p.examen_id,
        nombre: nombreExamenLegible({ nombre: p.nombre }, p.examen_id),
        nombre_cliente_protocolo: p.nombre_cliente_protocolo?.trim() || undefined,
        cantidad: Math.max(1, Number(p.cantidad) || 1),
        precio_base: Number(p.precio_base) || 0,
        precio_final: Number(p.precio_final) || 0,
      }));
    if (extras.length > 0) {
      setItemsExtra((prev) => {
        const ex = new Set(
          prev.map((x) => x.examen_id).filter((id): id is number => id != null)
        );
        const toAdd = extras.filter((e) => e.examen_id != null && !ex.has(e.examen_id));
        return toAdd.length ? [...prev, ...toAdd] : prev;
      });
    }
    protocoloPedidoAplicadoRef.current = pedidoDesdeApi.id;
    setPreviewCotizacionItems(null);
  }, [
    desdeProtocolo,
    pedidoDesdeApi,
    pedidoSeleccionado,
    previewCotizacionDesdeProtocolo,
    setPreviewCotizacionItems,
  ]);

  /** Cargar ítems de otra cotización como plantilla (misma oferta, otra empresa / pedido). */
  useEffect(() => {
    if (desdeCliente) return;
    if (plantillaCotizacionIdParam == null || Number.isNaN(plantillaCotizacionIdParam)) return;
    if (plantillaAplicadaRef.current === plantillaCotizacionIdParam) return;
    let cancelled = false;
    setCargandoPlantilla(true);
    obtenerCotizacionApi(plantillaCotizacionIdParam)
      .then((cot) => {
        if (cancelled) return;
        setPreviewCotizacionItems(null);
        const extras = (cot.items ?? []).map(itemCotizacionToExtra);
        setItemsExtra(extras);
        setPlantillaOrigen({
          id: plantillaCotizacionIdParam,
          numero: cot.numero_cotizacion || `#${cot.id}`,
        });
        plantillaAplicadaRef.current = plantillaCotizacionIdParam;
      })
      .catch((e) => {
        if (!cancelled) {
          Alert.alert(
            'Plantilla',
            e instanceof Error ? e.message : 'No se pudo cargar la cotización de referencia'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setCargandoPlantilla(false);
      });
    return () => {
      cancelled = true;
    };
  }, [desdeCliente, plantillaCotizacionIdParam, obtenerCotizacionApi, setPreviewCotizacionItems]);

  const pedidosBase = listaPedidos;

  const getNombreCliente = useMemo(() => {
    if (!desdeCliente) return (n: string) => n;
    const nombreEmpresa = (empresaUsuario?.razon_social || '').trim();
    return (nombreFallback: string) => (nombreEmpresa ? nombreEmpresa : nombreFallback);
  }, [desdeCliente, empresaUsuario?.razon_social]);

  const pedidosSinCotizacionBase = pedidosBase.filter((p) => {
    if (desdeCliente) {
      return !cotizaciones.some(
        (c) => c.pedido_id === p.id && c.creador_tipo === 'CLIENTE' && c.estado !== 'RECHAZADA'
      );
    }
    return !cotizaciones.some(
      (c) => c.pedido_id === p.id && c.estado !== 'RECHAZADA' && (c.creador_tipo !== 'CLIENTE' || !c.creador_tipo)
    );
  });

  const pedidosSinCotizacion = pedidosSinCotizacionBase.filter((p) => {
    const qEmpresa = filtroEmpresa.trim().toLowerCase();
    const qNumero = filtroNumero.trim().toLowerCase();
    if (qEmpresa && !getNombreCliente(p.cliente_nombre).toLowerCase().includes(qEmpresa)) return false;
    if (qNumero && !p.numero_pedido.toLowerCase().includes(qNumero)) return false;
    if (!desdeCliente && filtroFecha !== 'todos' && p.fecha_creacion) {
      const [y, m, d] = p.fecha_creacion.split('-').map(Number);
      const fechaPedido = new Date(y, m - 1, d);
      if (Number.isNaN(fechaPedido.getTime())) return true;
      const ref = getFechaReferencia();
      const refInicio = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
      const diasAtras = Math.floor((refInicio.getTime() - fechaPedido.getTime()) / (24 * 60 * 60 * 1000));
      const limiteDias =
        filtroFecha === 'semana' ? 7 : filtroFecha === '2semanas' ? 14 : filtroFecha === '1mes' ? 30 : 90;
      if (diasAtras > limiteDias || diasAtras < 0) return false;
    }
    return true;
  });

  useEffect(() => {
    if (omitirPedidoDesdeParamsRef.current) return;
    const idFromParams = params.pedidoId ? parseInt(params.pedidoId, 10) : null;
    const idFromContext = !desdeCliente ? pedidoIdParaCotizar : null;
    const id = idFromParams || idFromContext;
    if (id) {
      setPedidoSeleccionado(id);
      setPrecioRawInput({});
      const pedido = pedidosBase.find((p) => p.id === id);
      if (pedido) {
        if (cotizacionExistente && cotizacionExistente.pedido_id === id) {
          setPreciosEditados(
            preciosEditadosMapDesdeCotizacionItems(
              cotizacionExistente.items ?? [],
              pedido.examenes
            )
          );
        } else {
          // Default 0 tanto para cliente como vendedor: el precio se asigna manualmente
          // o vía "Importar precios desde archivo" / adjuntar propuesta.
          const precios: Record<number, number> = {};
          pedido.examenes.forEach((e) => {
            precios[e.id] = 0;
          });
          setPreciosEditados(precios);
        }
      }
      setPedidoIdParaCotizar(null);
    }
  }, [params.pedidoId, params.cotizacionId, pedidoIdParaCotizar, desdeCliente]);

  useEffect(() => {
    const id =
      pedidoSeleccionado ??
      (params.pedidoId ? parseInt(params.pedidoId, 10) : null);
    if (!id) return;
    let cancelled = false;
    obtenerPedidoApi(id)
      .then((res: any) => {
        if (cancelled) return;
        let examenes = normalizeExamenesFromApi(res.examenes ?? []);
        // En complementarias, ocultar ítems ya incluidos en la cotización base
        if (esComplementaria && cotizacionBaseDetalle?.items?.length) {
          const exclPerfil = new Set<string>();
          const exclExamen = new Set<number>();
          for (const it of cotizacionBaseDetalle.items) {
            if (it.tipo_item === 'PERFIL' && it.perfil_id) {
              exclPerfil.add(
                perfilBaseKey(it.perfil_id, it.tipo_emo, codigosDesdeItemCotizacion(it))
              );
            }
            if (it.examen_id) exclExamen.add(Number(it.examen_id));
          }
          examenes = examenes.filter((e) => {
            if (e.tipo_item === 'PERFIL' && e.perfil_id) {
              return !exclPerfil.has(
                perfilBaseKey(e.perfil_id, e.tipo_emo, codigosDesdeItemCotizacion(e as any))
              );
            }
            if (e.examen_id != null) return !exclExamen.has(Number(e.examen_id));
            return true;
          });
        }
        setPedidoDesdeApi({
          id: res.id,
          numero_pedido: res.numero_pedido,
          // El backend devuelve empresa_nombre (JOIN empresas). Esto es lo que mostramos como "Cliente" en la cotización.
          cliente_nombre: String(res.empresa_nombre ?? '').trim(),
          empresa_id: res.empresa_id != null ? Number(res.empresa_id) : null,
          sede_id: res.sede_id != null ? Number(res.sede_id) : null,
          total_empleados: res.total_empleados != null ? Number(res.total_empleados) : undefined,
          examenes,
        });
        // Inicializar precios. Por defecto 0 (el vendedor los asigna manualmente o
        // los carga desde catálogo / archivo). No sobreescribimos los que ya vinieron
        // de una cotización existente.
        setPreciosEditados((prev) => {
          const next = { ...prev };
          examenes.forEach((e) => {
            if (next[e.id] === undefined) {
              next[e.id] = 0;
            }
          });
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setPedidoDesdeApi(null);
      });
    return () => { cancelled = true; };
  }, [pedidoSeleccionado, params.pedidoId, obtenerPedidoApi, esComplementaria, cotizacionBaseDetalle]);

  useEffect(() => {
    cotizacionItemsHidratadosRef.current = null;
    pedidoAdicionalesHidratadosRef.current = null;
  }, [cotizacionIdParam]);

  useEffect(() => {
    pedidoAdicionalesHidratadosRef.current = null;
  }, [pedidoSeleccionado, examenesPorPerfilPedido]);

  /**
   * Los exámenes adicionales del pedido viven en paciente_examen_asignado; en pedido_items
   * a veces comparten examen_id con el catálogo del perfil y se ocultan al cotizar.
   * Reconstruimos solo los que cada paciente tiene marcados como adicional (no por perfil).
   */
  useEffect(() => {
    const pedidoId = pedidoDesdeApi?.id;
    if (!pedidoId || pedidoDesdeApi.id !== pedidoSeleccionado) return;
    if (pacientesRaw.length === 0) return;
    if (plantillaCotizacionIdParam != null) return;
    if (desdeProtocolo && protocoloPedidoAplicadoRef.current === pedidoId) return;
    if (pedidoAdicionalesHidratadosRef.current === pedidoId) return;

    let cancelled = false;
    (async () => {
      try {
        const preciosPedido = new Map<number, number>();
        for (const e of pedidoDesdeApi.examenes ?? []) {
          const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
          if (tipo === 'EXAMEN' && e.examen_id != null) {
            preciosPedido.set(Number(e.examen_id), Number(e.precio_base) || 0);
          }
        }

        const perfilesDelPedido = (pedidoDesdeApi.examenes ?? []).filter((e) => {
          const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
          return tipo === 'PERFIL' && e.perfil_id != null;
        });
        const idsEnPedidoStandalone = idsExamenesStandaloneDelPedido(
          pedidoDesdeApi.examenes,
          perfilesDelPedido,
          examenesPorPerfilPedido,
          () => false
        );

        const pacientesEnriquecidos = await enriquecerPacientesConExamenesAdicionales(
          pacientesRaw,
          obtenerExamenesPorTipo
        );
        if (cancelled) return;

        const porExamen = new Map<
          number,
          { cantidad: number; nombre: string; precio_base: number }
        >();
        for (const p of pacientesEnriquecidos) {
          for (const ex of p.examenes ?? []) {
            if (ex.es_adicional !== true) continue;
            const exId = Number(ex.examen_id);
            if (!Number.isFinite(exId) || exId <= 0) continue;
            if (idsEnPedidoStandalone.has(exId)) continue;
            const prev = porExamen.get(exId);
            porExamen.set(exId, {
              cantidad: (prev?.cantidad ?? 0) + 1,
              nombre: String(ex.nombre ?? prev?.nombre ?? `Examen ${exId}`),
              precio_base: preciosPedido.get(exId) ?? prev?.precio_base ?? 0,
            });
          }
        }

        if (porExamen.size === 0) {
          pedidoAdicionalesHidratadosRef.current = pedidoId;
          return;
        }

        const extras: ItemExtra[] = [...porExamen.entries()].map(([exId, meta]) => ({
          tipo_item: 'EXAMEN',
          perfil_id: null,
          tipo_emo: null,
          examen_id: exId,
          nombre: nombreExamenLegible({ nombre: meta.nombre }, exId),
          cantidad: meta.cantidad,
          precio_base: meta.precio_base,
          precio_final: 0,
        }));

        setItemsExtra((prev) => {
          const hidratadosIds = new Set(
            extras.map((e) => e.examen_id).filter((id): id is number => id != null)
          );
          const manual = prev.filter((p) => {
            if (p.perfil_origen_id != null || p.tipo_item === 'PERFIL') return true;
            if (p.examen_id == null) return true;
            return !hidratadosIds.has(p.examen_id);
          });
          const porId = new Map<number, ItemExtra>();
          for (const e of extras) {
            if (e.examen_id != null) porId.set(e.examen_id, e);
          }
          for (const p of manual) {
            if (p.examen_id != null && !porId.has(p.examen_id)) {
              porId.set(p.examen_id, p);
            }
          }
          const sinId = manual.filter((p) => p.examen_id == null);
          return [...sinId, ...porId.values()];
        });

        pedidoAdicionalesHidratadosRef.current = pedidoId;
      } catch {
        // Sin marcar ref: permite reintentar si falló la carga de pacientes o catálogo.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    pedidoDesdeApi,
    pedidoSeleccionado,
    pacientesRaw,
    cotizacionIdParam,
    plantillaCotizacionIdParam,
    desdeProtocolo,
    examenesPorPerfilPedido,
    obtenerExamenesPorTipo,
  ]);

  useEffect(() => {
    if (!cotizacionIdParam) return;
    let cancelled = false;
    preciosRevisionHidratadosRef.current = false;
    if (esRevisionManager) setErrorCargaRevisionManager(null);
    obtenerCotizacionApi(cotizacionIdParam)
      .then((cot) => {
        if (!cancelled) {
          setCotizacionExistenteApi(cot);
          if (esRevisionManager) {
            setNotasManager(cot.notas_manager ?? '');
            if (cot.pedido_id) setPedidoSeleccionado(cot.pedido_id);
            else setErrorCargaRevisionManager('La cotización no tiene un pedido asociado.');
          } else if (
            !desdeCliente &&
            cot.creador_tipo === 'CLIENTE' &&
            (cot.estado === 'ENVIADA' || cot.estado === 'BORRADOR') &&
            cot.pedido_id
          ) {
            setPedidoSeleccionado(cot.pedido_id);
          }
          // Aplicar precios de la cotización (propuesta adjuntada, plantilla, cliente…)
          // al mapa editable, vinculando por examen_id / líneas del pedido.
          if (cot.items?.length) {
            setPreciosEditados((prev) => {
              const pedidoExamenes =
                pedidoDesdeApi?.examenes ??
                pedidosBase.find((p) => p.id === cot.pedido_id)?.examenes ??
                [];
              const desdeCot = preciosEditadosMapDesdeCotizacionItems(
                cot.items ?? [],
                pedidoExamenes
              );
              return { ...prev, ...desdeCot };
            });
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setCotizacionExistenteApi(null);
          if (esRevisionManager) {
            setErrorCargaRevisionManager(
              err instanceof Error ? err.message : 'No se pudo cargar la cotización.'
            );
          }
        }
      });
    return () => { cancelled = true; };
  }, [cotizacionIdParam, esRevisionManager, obtenerCotizacionApi, pedidoDesdeApi, pedidosBase]);

  /** Vendedor/cliente: al cargar pedido + cotización, mapear precios por examen_id. */
  useEffect(() => {
    if (!pedidoDesdeApi?.examenes?.length) return;
    const cot = cotizacionExistenteApi ?? cotizacionExistente;
    if (!cot?.items?.length) return;
    if (cot.pedido_id != null && Number(cot.pedido_id) !== Number(pedidoDesdeApi.id)) return;
    setPreciosEditados((prev) => ({
      ...prev,
      ...preciosEditadosMapDesdeCotizacionItems(cot.items, pedidoDesdeApi.examenes),
    }));
  }, [
    cotizacionExistenteApi,
    cotizacionExistente,
    pedidoDesdeApi,
  ]);

  // Cotización base (solo lectura): define qué ya está cotizado y no debe repetirse en la complementaria
  useEffect(() => {
    if (!cotizacionBaseIdParam) {
      setCotizacionBaseDetalle(null);
      return;
    }
    let cancelled = false;
    obtenerCotizacionApi(cotizacionBaseIdParam)
      .then((cot) => {
        if (!cancelled) setCotizacionBaseDetalle(cot);
      })
      .catch(() => {
        if (!cancelled) setCotizacionBaseDetalle(null);
      });
    return () => { cancelled = true; };
  }, [cotizacionBaseIdParam, obtenerCotizacionApi]);

  const { perfilesBaseKeys, examenesBaseIds, itemsBasePerfiles, itemsBaseExamenes } = useMemo(() => {
    const pk = new Set<string>();
    const ek = new Set<number>();
    const perfiles: CotizacionItemView[] = [];
    const examenes: CotizacionItemView[] = [];
    for (const it of cotizacionBaseDetalle?.items ?? []) {
      if (it.tipo_item === 'PERFIL' && it.perfil_id) {
        pk.add(perfilBaseKey(it.perfil_id, it.tipo_emo, codigosDesdeItemCotizacion(it)));
        perfiles.push(it);
      } else if (it.examen_id) {
        ek.add(Number(it.examen_id));
        examenes.push(it);
      }
    }
    return {
      perfilesBaseKeys: pk,
      examenesBaseIds: ek,
      itemsBasePerfiles: perfiles,
      itemsBaseExamenes: examenes,
    };
  }, [cotizacionBaseDetalle]);

  const pedidoItemEstaEnBase = useCallback(
    (e: PedidoExamenNorm) => {
      if (!esComplementaria) return false;
      if (e.tipo_item === 'PERFIL' && e.perfil_id) {
        return perfilesBaseKeys.has(
          perfilBaseKey(e.perfil_id, e.tipo_emo, codigosDesdeItemCotizacion(e as any))
        );
      }
      if (e.examen_id != null) return examenesBaseIds.has(Number(e.examen_id));
      return false;
    },
    [esComplementaria, perfilesBaseKeys, examenesBaseIds]
  );

  /**
   * Al editar un borrador o complementaria (p. ej. solicitud del cliente), los ítems
   * viven en la cotización y aún no están en el pedido. Sin esto faltan adicionales.
   */
  useEffect(() => {
    if (!cotizacionIdParam || !cotizacionExistenteApi?.id) return;
    if (plantillaCotizacionIdParam != null && !Number.isNaN(plantillaCotizacionIdParam)) return;
    if (cotizacionItemsHidratadosRef.current === cotizacionExistenteApi.id) return;
    if (!pedidoDesdeApi?.id || pedidoDesdeApi.id !== pedidoSeleccionado) return;

    const cotItems = cotizacionExistenteApi.items ?? [];
    if (cotItems.length === 0) return;

    const extrasDesdeCot = cotItems
      .filter(
        (it) =>
          !itemCotizacionRepresentadoEnPedido(
            it,
            pedidoDesdeApi.examenes ?? [],
            pedidoItemEstaEnBase,
            examenesCubiertosPorPerfilPedido
          )
      )
      .map(itemCotizacionToExtra);

    setItemsExtra((prev) => {
      const porExamen = new Map<number, ItemExtra>();
      for (const e of extrasDesdeCot) {
        if (e.examen_id != null) porExamen.set(e.examen_id, e);
      }
      for (const p of prev) {
        if (p.examen_id != null && !porExamen.has(p.examen_id)) {
          porExamen.set(p.examen_id, p);
        }
      }
      return Array.from(porExamen.values());
    });
    cotizacionItemsHidratadosRef.current = cotizacionExistenteApi.id;
  }, [
    cotizacionIdParam,
    cotizacionExistenteApi,
    pedidoDesdeApi,
    pedidoSeleccionado,
    plantillaCotizacionIdParam,
    examenesCubiertosPorPerfilPedido,
    pedidoItemEstaEnBase,
  ]);

  const pedidoContext = pedidosBase.find((p) => p.id === pedidoSeleccionado);
  const pedido = pedidoSeleccionado && pedidoDesdeApi?.id === pedidoSeleccionado
    ? {
        ...pedidoDesdeApi,
        cliente_nombre:
          (pedidoDesdeApi.cliente_nombre && pedidoDesdeApi.cliente_nombre.trim()) ||
          pedidoContext?.cliente_nombre ||
          '',
        fecha_creacion: pedidoContext?.fecha_creacion ?? '',
      }
    : pedidoContext;

  const perfilesPedido = (pedido?.examenes ?? []).filter((e) => {
    const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
    return tipo === 'PERFIL' && !pedidoItemEstaEnBase(e);
  });

  const clavesPerfilPedido = useMemo(
    () =>
      new Set(
        perfilesPedido.map((p) =>
          clavePerfilEmoCot(p.perfil_id, p.tipo_emo, codigosDesdeItemCotizacion(p))
        )
      ),
    [perfilesPedido]
  );

  /** Perfiles de ítems extra que comparten perfil+tipo con el pedido pero otras condicionales. */
  const avisosCondicionalesMatch = useMemo(() => {
    const msgs: string[] = [];
    const seen = new Set<string>();
    for (const it of itemsExtra) {
      if (!it.perfil_origen_id) continue;
      const codigosExtra =
        it.perfil_origen_condiciones?.codigos ?? codigosDesdeItemCotizacion(it);
      const keyFull = clavePerfilEmoCot(
        it.perfil_origen_id,
        it.perfil_origen_tipo_emo,
        codigosExtra
      );
      if (clavesPerfilPedido.has(keyFull)) continue;
      const near = perfilesPedido.find(
        (p) =>
          Number(p.perfil_id) === Number(it.perfil_origen_id) &&
          String(p.tipo_emo) === String(it.perfil_origen_tipo_emo)
      );
      if (!near) continue;
      const msgKey = `${keyFull}|${near.id}`;
      if (seen.has(msgKey)) continue;
      seen.add(msgKey);
      msgs.push(
        mensajePerfilSinMatchCondicional({
          nombrePedido: near.perfil_nombre || near.nombre || `Perfil #${near.perfil_id}`,
          codigosPedido: codigosDesdeItemCotizacion(near),
          nombreCot: it.perfil_origen_nombre || `Perfil #${it.perfil_origen_id}`,
          codigosCot: codigosExtra,
        })
      );
    }
    return msgs;
  }, [itemsExtra, clavesPerfilPedido, perfilesPedido]);

  const examenIdsPedidoStandalone = useMemo(
    () =>
      idsExamenesStandaloneDelPedido(
        pedido?.examenes,
        perfilesPedido,
        examenesPorPerfilPedido,
        pedidoItemEstaEnBase
      ),
    [pedido?.examenes, perfilesPedido, examenesPorPerfilPedido, pedidoItemEstaEnBase]
  );

  /** Quita de itemsExtra lo que ya aparece bajo un perfil del pedido o como examen suelto del pedido. */
  useEffect(() => {
    setItemsExtra((prev) => {
      const next = prev.filter((it) => {
        if (it.perfil_origen_id) {
          const k = clavePerfilEmoCot(
            it.perfil_origen_id,
            it.perfil_origen_tipo_emo,
            it.perfil_origen_condiciones?.codigos ??
              codigosDesdeItemCotizacion(it)
          );
          if (clavesPerfilPedido.has(k)) return false;
        }
        if (
          it.tipo_item === 'EXAMEN' &&
          it.examen_id != null &&
          examenesCubiertosPorPerfilPedido.has(Number(it.examen_id))
        ) {
          return false;
        }
        if (
          it.tipo_item === 'EXAMEN' &&
          !it.perfil_origen_id &&
          it.examen_id != null &&
          examenIdsPedidoStandalone.has(Number(it.examen_id))
        ) {
          return false;
        }
        return true;
      });
      return next.length === prev.length ? prev : next;
    });
  }, [
    clavesPerfilPedido,
    examenIdsPedidoStandalone,
    examenesCubiertosPorPerfilPedido,
  ]);

  const clienteNombreMostrar = getNombreCliente(pedido?.cliente_nombre ?? user?.nombre_completo ?? '');

  /** Lee el precio asignado a un examen dentro de un perfil del pedido. */
  const getPrecioExamenPerfilPedido = useCallback(
    (pedidoItemId: number, examenId: number): number => {
      const explicit = preciosExamenesPerfilPedido[pedidoItemId]?.[examenId];
      if (explicit !== undefined && explicit !== null) {
        return Number(explicit) || 0;
      }
      const pedidoItem = (pedido?.examenes ?? []).find((e) => e.id === pedidoItemId);
      if (pedidoItem?.perfil_id != null && pedidoItem?.tipo_emo != null) {
        const key = `${pedidoItem.perfil_id}|${pedidoItem.tipo_emo}`;
        const ex = examenesPorPerfilPedido[key]?.find(
          (x) => Number(x.examen_id) === examenId
        );
        if (ex?.precio_base != null) return Number(ex.precio_base) || 0;
      }
      return 0;
    },
    [preciosExamenesPerfilPedido, pedido?.examenes, examenesPorPerfilPedido]
  );

  /** Suma los precios de los exámenes que componen un perfil del pedido (para una unidad del perfil). */
  const getSubtotalUnitarioPerfilPedido = useCallback(
    (pedidoItemId: number, snapshotKey: string): number => {
      const exs = examenesPorPerfilPedido[snapshotKey];
      if (!exs || exs.length === 0) return 0;
      return exs.reduce(
        (acc, ex) => acc + getPrecioExamenPerfilPedido(pedidoItemId, ex.examen_id),
        0
      );
    },
    [examenesPorPerfilPedido, getPrecioExamenPerfilPedido]
  );

  const esComplementariaCotizacion =
    esComplementaria || !!cotizacionExistenteApi?.es_complementaria;

  useEffect(() => {
    const pedidoId = pedidoSeleccionado ?? pedido?.id;
    if (desdeNuevoPedido && !pedidoId && previewPacientesWizard?.length) {
      setPacientesRaw(previewPacientesWizard);
      setLoadingPacientes(false);
      return;
    }
    if (!pedidoId) {
      setSnapshotPedidoWizard(null);
      setPacientesRaw([]);
      setPacientes([]);
      return;
    }

    const snapDesdeCotizacion = cotizacionExistenteApi?.wizard_snapshot_json
      ? parseSnapshotCotizacionWizard(cotizacionExistenteApi.wizard_snapshot_json)
      : null;
    if (snapDesdeCotizacion) {
      const snapConPrecios =
        cotizacionExistenteApi?.items?.length
          ? aplicarPreciosCotizacionEnSnapshot(snapDesdeCotizacion, cotizacionExistenteApi.items)
          : snapDesdeCotizacion;
      setSnapshotPedidoWizard(snapConPrecios);
      setPacientesRaw(derivarPacientesVistaDesdeSnapshot(snapConPrecios));
      setLoadingPacientes(false);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoadingPacientes(true);
      try {
        const token = await storage.getToken();
        if (!token) return;
        const data = await api.request<{
          pacientes?: Array<{
            dni: string;
            nombre_completo: string;
            cargo?: string | null;
            area?: string | null;
            examenes_snapshot_json?: unknown;
          }>;
        }>(`/api/pedidos/${pedidoId}/pacientes-examenes`, { token });
        if (cancelled) return;
        const rawPacientes = Array.isArray(data.pacientes) ? data.pacientes : [];
        const snap = reconstruirSnapshotDesdePedidoPacientes(
          {
            empresa_id: pedido?.empresa_id ?? pedidoDesdeApi?.empresa_id ?? null,
            sede_id: pedido?.sede_id ?? pedidoDesdeApi?.sede_id ?? null,
          },
          rawPacientes
        );
        if (snap) {
          setSnapshotPedidoWizard(snap);
          setPacientesRaw(derivarPacientesVistaDesdeSnapshot(snap));
        } else {
          setSnapshotPedidoWizard(null);
          setPacientesRaw(rawPacientes as PacienteFacturaVista[]);
        }
      } catch {
        if (!cancelled) {
          setSnapshotPedidoWizard(null);
          setPacientesRaw([]);
        }
      } finally {
        if (!cancelled) setLoadingPacientes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    pedidoSeleccionado,
    pedido?.id,
    pedido?.empresa_id,
    pedido?.sede_id,
    pedidoDesdeApi?.empresa_id,
    pedidoDesdeApi?.sede_id,
    desdeNuevoPedido,
    previewPacientesWizard,
    desdeCliente,
    cotizacionIdParam,
    esComplementariaCotizacion,
    cotizacionExistenteApi?.es_complementaria,
    cotizacionExistenteApi?.wizard_snapshot_json,
    cotizacionExistenteApi?.items,
  ]);

  /**
   * Cuando el pedido tiene ítems de tipo PERFIL, cargamos sus exámenes constituyentes
   * para poder (a) ocultar los exámenes individuales duplicados y (b) mostrar el detalle
   * dentro del grupo del perfil. La carga es idempotente: solo pide perfiles que aún no
   * estén en cache.
   */
  useEffect(() => {
    const perfilesDelPedido = (pedido?.examenes ?? []).filter((e) => {
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return tipo === 'PERFIL' && e.perfil_id != null && e.tipo_emo != null;
    });
    if (perfilesDelPedido.length === 0) return;
    let cancelado = false;
    (async () => {
      const updates: Record<
        string,
        Array<{ examen_id: number; nombre_examen: string; precio_base?: number }>
      > = {};
      for (const it of perfilesDelPedido) {
        try {
          const exs = await obtenerExamenesPorTipo(
            Number(it.perfil_id),
            it.tipo_emo as TipoEmo
          );
          if (cancelado) return;
          const k = `${it.perfil_id}|${it.tipo_emo}`;
          updates[k] = exs.map((e) => ({
            examen_id: e.examen_id,
            nombre_examen: e.nombre_examen,
            precio_base: typeof e.precio === 'number' ? e.precio : undefined,
          }));
        } catch {
          // Si falla, dejamos el perfil sin expandir; el usuario aún puede asignar precio al perfil.
        }
      }
      if (!cancelado && Object.keys(updates).length > 0) {
        setExamenesPorPerfilPedido((prev) => ({ ...prev, ...updates }));
      }
    })();
    return () => { cancelado = true; };
    // Intencional: no depender de `examenesPorPerfilPedido` para evitar re-fetch infinito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido?.examenes, obtenerExamenesPorTipo]);

  /** Cotización desde wizard local: pedido aún no existe en backend. */
  const cotizacionPedidoLocal =
    desdeNuevoPedido && !pedidoSeleccionado && itemsExtra.length > 0;
  const mostrarPanelCotizacion =
    !!pedidoSeleccionado || cotizacionPedidoLocal || modoSinAsignar;

  /**
   * En modo manual (sin pedido) exigimos que TODOS los ítems locales estén
   * vinculados a un perfil / examen real de la BD para poder pasar a la
   * fase "adjuntar a pedido". Los ítems generados desde el picker traen
   * `perfil_id` o `examen_id` seteados; los ítems creados desde archivo
   * (protocolos) pueden llegar sin ID y por eso quedan bloqueados hasta
   * que se enlacen manualmente.
   */
  const todosItemsExtraEnlazados = useMemo(() => {
    if (itemsExtra.length === 0) return false;
    return itemsExtra.every((it) => {
      if (it.tipo_item === 'PERFIL') return Number(it.perfil_id) > 0;
      return Number(it.examen_id) > 0;
    });
  }, [itemsExtra]);

  const pedirAsignacionPedido = useCallback(() => {
    Alert.alert(
      'Primero guarda la plantilla',
      'Esta cotización es una plantilla. Usa «Guardar en Propuestas» abajo. Después, desde Propuestas, podrás asignarla a uno o más pedidos.'
    );
  }, []);

  const vincularPedido = useCallback(
    (p: PedidoListItem) => {
      setPedidoSeleccionado(p.id);
      setModoSinAsignar(false);
      setPrecioRawInput({});
      const precios: Record<number, number> = {};
      p.examenes.forEach((e) => {
        precios[e.id] = 0;
      });
      setPreciosEditados(precios);
    },
    []
  );

  /** Mostrar pantalla de carga hasta que listado y (si aplica) detalle del pedido estén listos. Sin datos dummy. */
  const esperandoDatos =
    !errorCargaRevisionManager &&
    (loadingInicial ||
      (hidratandoNuevoPedido && desdeNuevoPedido && !pedidoSeleccionado) ||
      loadingDetallePedido ||
      (pedidoSeleccionado != null && pedidoDesdeApi?.id !== pedidoSeleccionado) ||
      (esRevisionManager &&
        cotizacionIdParam != null &&
        (!pedidoSeleccionado || cotizacionExistenteApi == null)));

  /** Cancelar: si es nueva → pedido individual; si se está editando borrador → tab cotizaciones */
  const handleCancelar = () => {
    if (esRevisionManager) {
      router.replace('/(tabs)/bandeja-entrada');
      return;
    }
    if (cotizacionExistente && cotizacionExistente.estado === 'BORRADOR') {
      goToTabCotizaciones();
    } else {
      goToDetallePedido();
    }
  };

  const buildItemsExtraInputs = (): CotizacionItemInput[] =>
    itemsExtra.map((it) => {
      const snapshotPerfilOrigen =
        it.tipo_item === 'EXAMEN' && it.perfil_origen_id
          ? buildExamenDePerfilSnapshot({
              perfil_origen_id: Number(it.perfil_origen_id),
              perfil_origen_nombre: it.perfil_origen_nombre ?? null,
              perfil_origen_tipo_emo: (it.perfil_origen_tipo_emo as TipoEmo | null) ?? null,
              examen_id: it.examen_id ?? null,
              nombre: it.nombre,
            })
          : undefined;
      return {
        tipo_item: it.tipo_item,
        perfil_id: it.perfil_id ?? null,
        tipo_emo: it.tipo_emo ?? null,
        examen_id: it.examen_id ?? null,
        nombre:
          it.tipo_item === 'EXAMEN'
            ? nombreExamenLegible({ nombre: it.nombre }, it.examen_id)
            : nombreCandidatoValido(it.nombre) ?? (it.tipo_item === 'PERFIL' ? 'Perfil' : 'Ítem'),
        nombre_cliente_protocolo:
          it.tipo_item === 'EXAMEN' ? it.nombre_cliente_protocolo?.trim() || undefined : undefined,
        cantidad: it.cantidad,
        precio_base: it.precio_base,
        precio_final: it.precio_final,
        examenes_snapshot_json: snapshotPerfilOrigen,
      };
    });

  const buildItems = (): CotizacionItemInput[] => {
    const examenesPedido = pedido?.examenes ?? [];
    const fromExtras = buildItemsExtraInputs();

    /**
     * Pedidos nuevos del cliente: solo líneas EXAMEN con snapshot (sin PERFIL resumido).
     * Se leen tal cual — no se re-expande el catálogo EMO.
     */
    if (!pedidoTieneLineasPerfilResumen(examenesPedido)) {
      const fromSnapshot: CotizacionItemInput[] = examenesPedido
        .filter((e) => !pedidoItemEstaEnBase(e))
        .filter((e) => getTipoItem(e) === 'EXAMEN' && e.examen_id != null)
        .map((e) =>
          pedidoExamenSnapshotToCotizacionInput(
            e,
            desdeCliente ? (preciosEditados[e.id] ?? 0) : (preciosEditados[e.id] ?? e.precio_base),
            desdeCliente ? { respetarCero: true } : undefined
          )
        );
      return [...fromSnapshot, ...fromExtras];
    }

    const perfilesDelPedidoEnItems = examenesPedido.filter((e) => {
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return tipo === 'PERFIL' && !pedidoItemEstaEnBase(e);
    });
    const fromPedido: CotizacionItemInput[] = examenesPedido
      // No enviar al backend los EXAMEN sueltos duplicados de un PERFIL del pedido.
      .filter((e) => {
        if (pedidoItemEstaEnBase(e)) return false;
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        if (tipo === 'PERFIL') return true;
        if (e.examen_id == null) return false;
        return !examenSueltoDuplicadoDePerfilPedido(
          Number(e.examen_id),
          perfilesDelPedidoEnItems,
          examenesPorPerfilPedido
        );
      })
      .flatMap((e): CotizacionItemInput[] => {
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        if (tipo === 'PERFIL') {
          // Cuando el snapshot ya está cargado, expandimos el PERFIL en N EXAMEN, cada
          // uno con su precio individual. Esto refleja la regla de negocio: los precios
          // se asignan a cada examen dentro del perfil, no al perfil entero.
          const snapshotKey = `${e.perfil_id}|${e.tipo_emo}`;
          const snap = examenesPorPerfilPedido[snapshotKey];
          const condicionesLinea = normalizarCondicionesItem(e.condiciones);
          if (snap && snap.length > 0) {
            const precioPerfilCliente =
              desdeCliente && desdeNuevoPedido ? (preciosEditados[e.id] ?? 0) : null;
            return snap.map((ex, idx) => ({
              tipo_item: 'EXAMEN' as const,
              examen_id: ex.examen_id,
              perfil_id: null,
              tipo_emo: null,
              nombre: nombreExamenLegible({ examen_nombre: ex.nombre_examen }, ex.examen_id),
              cantidad: e.cantidad,
              precio_base: Number(ex.precio_base) || 0,
              precio_final:
                precioPerfilCliente != null
                  ? idx === 0
                    ? precioPerfilCliente
                    : 0
                  : getPrecioExamenPerfilPedido(e.id, ex.examen_id),
              examenes_snapshot_json: buildExamenDePerfilSnapshot({
                perfil_origen_id: Number(e.perfil_id),
                perfil_origen_nombre: e.perfil_nombre ?? e.nombre ?? null,
                perfil_origen_tipo_emo: (e.tipo_emo as TipoEmo | null) ?? null,
                examen_id: ex.examen_id,
                nombre: ex.nombre_examen,
                condiciones: condicionesLinea,
              }),
            }));
          }
          // Fallback: si aún no tenemos el snapshot, enviamos el PERFIL como una sola línea.
          return [
            {
              tipo_item: 'PERFIL' as const,
              perfil_id: e.perfil_id ?? null,
              tipo_emo: (e.tipo_emo as TipoEmo | null) ?? null,
              examen_id: null,
              nombre: e.perfil_nombre || e.nombre || 'Perfil',
              cantidad: e.cantidad,
              precio_base: e.precio_base,
              precio_final: desdeCliente
                ? (preciosEditados[e.id] ?? 0)
                : (preciosEditados[e.id] ?? e.precio_base),
              examenes_snapshot_json: {
                origen: 'perfil_pedido',
                snapshot_at: new Date().toISOString(),
                perfil_id: e.perfil_id,
                tipo_emo: e.tipo_emo,
                condiciones: condicionesLinea,
                condiciones_firma: condicionesLinea.codigos.join(','),
              },
            },
          ];
        }
        return [
          {
            tipo_item: 'EXAMEN' as const,
            examen_id: e.examen_id ?? null,
            perfil_id: null,
            tipo_emo: null,
            nombre: nombreExamenLegible({ nombre: e.nombre }, e.examen_id),
            cantidad: e.cantidad,
            precio_base: e.precio_base,
            precio_final: desdeCliente ? (preciosEditados[e.id] ?? 0) : (preciosEditados[e.id] ?? e.precio_base),
          },
        ];
      });
    return [...fromPedido, ...fromExtras];
  };

  const esPedidoModoSnapshot =
    pedido != null &&
    snapshotPedidoWizard != null &&
    !pedidoTieneLineasPerfilResumen(pedido.examenes ?? []);

  const obtenerSnapshotConPreciosVigentes = (): NuevoPedidoSnapshot | null => {
    if (!snapshotPedidoWizard) return null;
    return aplicarPreciosVigentesEnSnapshot(snapshotPedidoWizard, getPrecioGlobalPorExamenId);
  };

  /** Ítems para API: en pedidos wizard usa snapshot + extras; si no, buildItems clásico. */
  const buildItemsParaEnvio = (): CotizacionItemInput[] => {
    if (esPedidoModoSnapshot) {
      const snap = obtenerSnapshotConPreciosVigentes();
      if (snap) {
        return [...derivarCotizacionItemsDesdeSnapshot(snap), ...buildItemsExtraInputs()];
      }
    }
    return buildItems();
  };

  /** Persiste snapshot en BD: cotización (v2) y pedido (principal). */
  const persistirSnapshotPedidoVigente = async (
    cotizacionIdOverride?: number | null
  ): Promise<NuevoPedidoSnapshot | null> => {
    const snap = obtenerSnapshotConPreciosVigentes();
    if (!snap) return null;

    const cotId =
      cotizacionIdOverride ??
      cotizacionIdParam ??
      (esComplementariaCotizacion ? cotizacionExistenteApi?.id : null) ??
      cotizacionExistente?.id ??
      cotizacionExistenteApi?.id ??
      null;

    if (cotId) {
      await actualizarCotizacionApi(cotId, {
        items: derivarCotizacionItemsDesdeSnapshot(snap),
        wizard_snapshot_json: snap,
      });
    }

    if (!esComplementariaCotizacion && pedido?.id) {
      const payload = buildCrearPedidoPayloadDesdeSnapshot(snap);
      if (payload?.pacientes?.length) {
        await actualizarWizardSnapshotPedido(pedido.id, payload.pacientes);
      }
    }

    setSnapshotPedidoWizard(snap);
    return snap;
  };

  /** Registra el pedido (si falta), guarda cotización borrador y vuelve al paso 3 del wizard. */
  const handleVincularAlPedido = async () => {
    if (!desdeNuevoPedido || vinculandoAlPedido) return;

    const items = buildItems();
    if (items.length === 0) {
      Alert.alert('Sin ítems', 'Agrega al menos un examen con precio antes de vincular.');
      return;
    }

    setVinculandoAlPedido(true);
    try {
      let snap = await cargarSnapshot();
      if (!snap?.pacientes.length) {
        Alert.alert('Borrador no encontrado', 'Vuelve al asistente de nuevo pedido e intenta de nuevo.');
        return;
      }
      snap = aplicarPreciosClienteAlSnapshot(snap, itemsExtra, preciosEditados);
      await guardarSnapshot(snap);

      let pedidoId = snap.pedido_id ?? pedidoSeleccionado ?? null;
      if (!pedidoId) {
        const payload = buildCrearPedidoPayloadDesdeSnapshot(snap);
        if (!payload) {
          Alert.alert(
            'Datos incompletos',
            'Confirma sede, empresa y al menos un trabajador con exámenes antes de vincular.'
          );
          return;
        }
        const { pedido: pedidoCreado } = await crearPedidoApi(payload);
        pedidoId = pedidoCreado.id;
        snap = asignarPedidoIdEnSnapshot(snap, pedidoId);
        await guardarSnapshot(snap);
        await actualizarWizardSnapshotPedido(pedidoId, payload.pacientes);
      } else {
        const payload = buildCrearPedidoPayloadDesdeSnapshot(snap);
        if (payload?.pacientes?.length) {
          await actualizarWizardSnapshotPedido(pedidoId, payload.pacientes);
        }
      }

      const cotBorrador = cotizaciones.find(
        (c) =>
          c.pedido_id === pedidoId &&
          c.creador_tipo === 'CLIENTE' &&
          c.estado === 'BORRADOR'
      );
      let cotizacionId: number;
      if (cotBorrador) {
        await actualizarCotizacionApi(cotBorrador.id, { items });
        cotizacionId = cotBorrador.id;
      } else {
        const cot = await crearCotizacionApi({
          pedido_id: pedidoId,
          creador_tipo: 'CLIENTE',
          items,
        });
        if (!cot?.id) {
          throw new Error('No se pudo crear la cotización');
        }
        cotizacionId = cot.id;
      }
      snap = asignarCotizacionIdEnSnapshot(snap, cotizacionId);
      await guardarSnapshot(snap);

      solicitarRefetchListaPedidosCliente();
      await listarCotizaciones();

      router.replace({
        pathname: '/nuevo-pedido',
        params: { paso: '3' },
      });
    } catch (err) {
      Alert.alert(
        'No se pudo vincular',
        err instanceof Error ? err.message : 'Error al registrar el pedido y la cotización'
      );
    } finally {
      setVinculandoAlPedido(false);
    }
  };

  /** Ítems desde buildItems (guardar cotización). Para vista snapshot se usa derivación aparte. */
  const previewItemsDesdeBuild = useMemo(
    () => buildItems().map(cotizacionInputToPreviewItem),
    [
      pedido?.examenes,
      pedidoItemEstaEnBase,
      examenesPorPerfilPedido,
      getPrecioExamenPerfilPedido,
      preciosEditados,
      itemsExtra,
    ]
  );

  const pacientesParaVista = useMemo(() => {
    if (desdeNuevoPedido && !pedidoSeleccionado && itemsExtra.length > 0) return pacientes;
    if (snapshotPedidoWizard) return pacientes;
    return pacientesAlineadosConPreviewItems(pacientes, previewItemsDesdeBuild);
  }, [
    desdeNuevoPedido,
    pedidoSeleccionado,
    itemsExtra.length,
    pacientes,
    previewItemsDesdeBuild,
    snapshotPedidoWizard,
  ]);

  const hayPacientesPedido = pacientesParaVista.length > 0 || pacientesRaw.length > 0;
  /** Pedido real + trabajadores: al añadir ítem hay que elegir a quién. */
  const requiereAsignarPacienteAlAnadir = Boolean(pedido?.id) && hayPacientesPedido;

  useEffect(() => {
    if (!hayPacientesPedido && modoVista === 'PERSONAS') {
      setModoVista('PERFILES');
    }
  }, [hayPacientesPedido, modoVista]);

  const pacientesPickerAsignar: PacientePickerItem[] = useMemo(
    () =>
      (pacientesParaVista.length > 0 ? pacientesParaVista : pacientesRaw).map((p) => ({
        id: p.id,
        dni: p.dni,
        nombre_completo: p.nombre_completo,
        emo_perfil_id: p.emo_perfil_id,
        emo_tipo: p.emo_tipo,
        perfiles_aplicados: (p.perfiles_aplicados ?? [])
          .filter((pf) => pf.emo_perfil_id != null)
          .map((pf) => ({
            emo_perfil_id: Number(pf.emo_perfil_id),
            emo_tipo: pf.emo_tipo ?? null,
          })),
      })),
    [pacientesParaVista, pacientesRaw]
  );

  const pacientesElegiblesPendiente = useMemo(() => {
    if (!selPendienteAsignar || selPendienteAsignar.tipo_item !== 'PERFIL') {
      return pacientesPickerAsignar;
    }
    return pacientesPickerAsignar.filter(
      (p) => !pacienteTienePerfil(p, selPendienteAsignar.perfil_id, selPendienteAsignar.tipo_emo)
    );
  }, [selPendienteAsignar, pacientesPickerAsignar]);

  const refrescarPacientesPedido = useCallback(async () => {
    const pedidoId = pedido?.id;
    if (!pedidoId) return;
    try {
      const token = await storage.getToken();
      if (!token) return;
      const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
        `/api/pedidos/${pedidoId}/pacientes-examenes`,
        { token }
      );
      const raw = Array.isArray(data.pacientes) ? data.pacientes : [];
      const snap = reconstruirSnapshotDesdePedidoPacientes(
        {
          empresa_id: pedido?.empresa_id ?? pedidoDesdeApi?.empresa_id ?? null,
          sede_id: pedido?.sede_id ?? pedidoDesdeApi?.sede_id ?? null,
        },
        raw
      );
      if (snap) {
        setSnapshotPedidoWizard(snap);
        setPacientesRaw(derivarPacientesVistaDesdeSnapshot(snap));
      } else {
        setPacientesRaw(raw);
      }
    } catch {
      /* la cotización local ya tiene el ítem; Personas se refrescará al reentrar */
    }
  }, [pedido?.id, pedido?.empresa_id, pedido?.sede_id, pedidoDesdeApi?.empresa_id, pedidoDesdeApi?.sede_id]);

  const empresaIdCatalogo =
    pedido?.empresa_id ?? pedidoDesdeApi?.empresa_id ?? empresaElegida?.id ?? null;
  const empresaNombreCatalogo =
    pedido?.cliente_nombre ||
    pedidoDesdeApi?.cliente_nombre ||
    empresaElegida?.razon_social ||
    null;

  const buscarPerfilesCatalogo = useCallback(
    async (q: string, tipoEmo?: string | null) => {
      const token = await storage.getToken();
      if (!token) throw new Error('Sesión inválida');
      const res = await api.buscarPerfilesBorradorCatalogo(q, token, {
        tipo_emo: tipoEmo || null,
        empresa_id: empresaIdCatalogo,
      });
      return res.perfiles ?? [];
    },
    [empresaIdCatalogo]
  );

  const perfilYaEnCotizacion = useCallback(
    (hit: CatalogoPerfilHit, tipoEmo: string | null) => {
      const tipoFiltro = tipoEmo ? String(tipoEmo).toUpperCase() : null;
      for (const it of itemsExtra) {
        if (it.tipo_item === 'PERFIL') {
          if (tipoFiltro && String(it.tipo_emo || '').toUpperCase() !== tipoFiltro) continue;
          if (it.perfil_id != null && Number(it.perfil_id) === Number(hit.perfil_id)) return true;
          if (
            String(it.nombre || '')
              .trim()
              .toLowerCase() === String(hit.nombre || '').trim().toLowerCase() &&
            String(it.tipo_emo || '').toUpperCase() === (tipoFiltro || String(it.tipo_emo || '').toUpperCase())
          ) {
            return true;
          }
        }
        if (
          it.perfil_origen_id != null &&
          Number(it.perfil_origen_id) === Number(hit.perfil_id) &&
          (!tipoFiltro ||
            String(it.perfil_origen_tipo_emo || '').toUpperCase() === tipoFiltro)
        ) {
          return true;
        }
      }
      return false;
    },
    [itemsExtra]
  );

  const aplicarSeleccionPicker = useCallback(
    async (sel: PickerSelection, destino: 'todos' | number | null) => {
      if (sel.tipo_item !== 'PERFIL') {
        Alert.alert(
          'Solo perfiles',
          'En cotización manual solo se agregan perfiles EMO (del catálogo).'
        );
        return;
      }
      const elegibles = pacientesPickerAsignar.filter(
        (p) => !pacienteTienePerfil(p, sel.perfil_id, sel.tipo_emo)
      );
      const multiplicador =
        destino == null
          ? 1
          : destino === 'todos'
            ? Math.max(1, elegibles.length)
            : 1;

      if (sel.tipo_item === 'PERFIL') {
        try {
          // Preferir examenes ya congelados en el picker (id + nombre).
          // Solo consultar catálogo si el picker no trajo lista (legacy).
          const examenesPicker = Array.isArray(sel.examenes) ? sel.examenes : [];
          const examenesNorm: Array<{ examen_id: number; nombre_examen: string; precio: number }> =
            examenesPicker.length > 0
              ? examenesPicker.map((e) => ({
                  examen_id: Number(e.examen_id),
                  nombre_examen: String(e.nombre || `Examen ${e.examen_id}`),
                  precio: Number(e.precio_base) || 0,
                }))
              : ((await obtenerExamenesPorTipo(sel.perfil_id, sel.tipo_emo)) ?? []).map((e) => ({
                  examen_id: Number(e.examen_id),
                  nombre_examen: String(e.nombre_examen || `Examen ${e.examen_id}`),
                  precio: Number(e.precio) || 0,
                }));
          // Mapa examen_id → precio de catálogo (viene resuelto contra la sede
          // desde `PerfilExamenPicker.handlePickPerfil`). Se usa tanto para
          // insertar ítems nuevos como para refrescar el `precio_base` de los
          // que ya estaban en la cotización con precio 0 (por ejemplo, cuando
          // fueron agregados antes de este fix o antes de tener sede fijada).
          const precioBdPorExamenId = new Map<number, number>();
          for (const e of examenesNorm) {
            const precio = Number(e.precio) || 0;
            if (precio > 0) precioBdPorExamenId.set(e.examen_id, precio);
          }
          const idsExistentes = new Set(
            itemsExtra
              .filter(
                (it) =>
                  it.perfil_origen_id === sel.perfil_id &&
                  it.perfil_origen_tipo_emo === sel.tipo_emo
              )
              .map((it) => it.examen_id)
          );
          const nuevos: ItemExtra[] = examenesNorm
            .filter((e) => e.examen_id > 0 && !idsExistentes.has(e.examen_id))
            .map((e) => ({
              tipo_item: 'EXAMEN' as const,
              perfil_id: null,
              tipo_emo: null,
              examen_id: e.examen_id,
              nombre: nombreExamenLegible({ examen_nombre: e.nombre_examen }, e.examen_id),
              cantidad: multiplicador,
              precio_base: e.precio,
              precio_final: 0,
              perfil_origen_id: sel.perfil_id,
              perfil_origen_nombre: sel.nombre,
              perfil_origen_tipo_emo: sel.tipo_emo,
              perfil_origen_condiciones: { codigos: [], nota: null },
            }));
          if (nuevos.length > 0) {
            setItemsExtra((prev) => {
              const next = prev.map((it) => {
                // Refresca precio_base de ítems que ya existían pero con
                // precio 0 (típico si el ítem fue agregado antes del fix
                // que resuelve el precio en `PerfilExamenPicker`).
                if (
                  it.perfil_origen_id !== sel.perfil_id ||
                  it.perfil_origen_tipo_emo !== sel.tipo_emo
                )
                  return it;
                const nuevoPrecio = precioBdPorExamenId.get(Number(it.examen_id));
                if (
                  nuevoPrecio == null ||
                  Number(it.precio_base) > 0 ||
                  nuevoPrecio <= 0
                )
                  return it;
                return { ...it, precio_base: nuevoPrecio };
              });
              for (const n of nuevos) {
                const exId = n.examen_id;
                const idx = next.findIndex(
                  (x) =>
                    Number(x.examen_id) === Number(exId) &&
                    x.perfil_origen_id === sel.perfil_id &&
                    x.perfil_origen_tipo_emo === sel.tipo_emo
                );
                if (idx >= 0) {
                  next[idx] = {
                    ...next[idx],
                    cantidad: Math.max(1, Number(next[idx].cantidad) || 1) + multiplicador,
                  };
                } else {
                  next.push(n);
                }
              }
              return next;
            });
            setGruposExpandidos((prev) => ({
              ...prev,
              [`perfil-${sel.perfil_id}-${sel.tipo_emo ?? ''}`]: true,
            }));
          } else if (examenesNorm.length === 0) {
            Alert.alert(
              'Perfil sin exámenes',
              'Este perfil no tiene exámenes definidos para el tipo EMO seleccionado.'
            );
            return;
          } else {
            // Todos los exámenes ya estaban: suma cantidad y, de paso,
            // refresca `precio_base` para los que estaban en 0.
            setItemsExtra((prev) =>
              prev.map((it) => {
                if (
                  it.perfil_origen_id !== sel.perfil_id ||
                  it.perfil_origen_tipo_emo !== sel.tipo_emo
                )
                  return it;
                const nuevoPrecio = precioBdPorExamenId.get(Number(it.examen_id));
                const precioBaseFresco =
                  nuevoPrecio != null && nuevoPrecio > 0 && Number(it.precio_base) <= 0
                    ? nuevoPrecio
                    : it.precio_base;
                return {
                  ...it,
                  cantidad: Math.max(1, Number(it.cantidad) || 1) + multiplicador,
                  precio_base: precioBaseFresco,
                };
              })
            );
          }
        } catch (e) {
          Alert.alert(
            'No se pudo añadir el perfil',
            e instanceof Error ? e.message : 'Inténtelo nuevamente.'
          );
          return;
        }
      }

      if (destino != null && pedido?.id) {
        try {
          const token = await storage.getToken();
          if (token) {
            let destinoBody: { para_todos: true } | { paciente_id: number };
            if (destino === 'todos') {
              destinoBody = { para_todos: true };
            } else {
              const local = pacientesPickerAsignar.find((p) => Number(p.id) === Number(destino));
              const data = await api.request<{ pacientes?: Array<{ id: number; dni?: string }> }>(
                `/api/pedidos/${pedido.id}/pacientes-examenes`,
                { token }
              );
              const raw = Array.isArray(data.pacientes) ? data.pacientes : [];
              const dniNorm = String(local?.dni ?? '')
                .trim()
                .toLowerCase();
              const match =
                (dniNorm
                  ? raw.find((r) => String(r.dni ?? '').trim().toLowerCase() === dniNorm)
                  : null) ?? raw.find((r) => Number(r.id) === Number(destino));
              if (!match?.id) {
                throw new Error(
                  'No se pudo identificar al trabajador en el pedido. Recarga e inténtalo de nuevo.'
                );
              }
              destinoBody = { paciente_id: Number(match.id) };
              setPacientesRaw((prev) => alinearIdsPacientesVistaConPedido(prev, raw));
            }
            await api.request(`/api/pedidos/${pedido.id}/asignar-perfil-pacientes`, {
              method: 'POST',
              token,
              body: {
                perfil_id: sel.perfil_id,
                tipo_emo: sel.tipo_emo,
                nombre: sel.nombre,
                precio_base: sel.precio_base,
                ...destinoBody,
              },
            });
            await refrescarPacientesPedido();
          }
        } catch (e) {
          Alert.alert(
            'Ítem añadido a la cotización',
            e instanceof Error
              ? `No se pudo asignar al trabajador: ${e.message}`
              : 'No se pudo asignar al trabajador del pedido.'
          );
        }
      }
    },
    [
      itemsExtra,
      obtenerExamenesPorTipo,
      pacientesPickerAsignar,
      pedido?.id,
      refrescarPacientesPedido,
    ]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!pacientesRaw.length) {
        if (!cancelled) setPacientes([]);
        return;
      }
      if (snapshotPedidoWizard) {
        if (!cancelled) setPacientes(pacientesRaw);
        return;
      }
      const vista = await enriquecerPacientesConExamenesAdicionales(
        pacientesRaw,
        obtenerExamenesPorTipo
      );
      if (!cancelled) setPacientes(vista);
    })();
    return () => {
      cancelled = true;
    };
  }, [pacientesRaw, snapshotPedidoWizard, obtenerExamenesPorTipo]);

  /** Misma regla que al guardar: solo líneas que buildItems enviaría al backend. */
  const requiereAprobacionManager = useMemo(() => {
    if (BYPASS_MANAGER_REVIEW || desdeCliente || !pedido) return false;
    return cotizacionItemsRequierenAprobacionManager(buildItems());
  }, [
    desdeCliente,
    pedido,
    pedidoItemEstaEnBase,
    examenesCubiertosPorPerfilPedido,
    examenesPorPerfilPedido,
    getPrecioExamenPerfilPedido,
    preciosEditados,
    itemsExtra,
  ]);

  /** Guardar cambios: crea o actualiza en la API como BORRADOR y redirige a la tab de cotizaciones.
   * Sin pedido: se guarda como plantilla/propuesta (igual que subir un archivo). */
  const handleGuardarCambios = async () => {
    if (!pedido) {
      abrirModalNombrePlantilla();
      return;
    }
    const items = buildItems();
    if (items.length === 0) return;
    try {
      if (cotizacionExistente && cotizacionExistente.estado === 'BORRADOR') {
        await actualizarCotizacionApi(cotizacionExistente.id, { items });
      } else {
        if (cotizacionBaseIdParam) {
          await crearCotizacionComplementaria({
            pedido_id: pedido.id,
            cotizacion_base_id: cotizacionBaseIdParam,
            items,
          });
        } else {
          await crearCotizacionApi({
            pedido_id: pedido.id,
            creador_tipo: desdeCliente ? 'CLIENTE' : 'VENDEDOR',
            items,
          });
        }
      }
      goToTabCotizaciones();
    } catch {
      // Error ya mostrado por useCotizaciones
    }
  };

  /**
   * Abre el modal para que el vendedor asigne un nombre a la propuesta
   * antes de guardarla. Validamos que haya al menos un ítem para evitar
   * mostrar el modal sin razón.
   */
  const abrirModalNombrePlantilla = () => {
    const cantidadItems = itemsExtra.length > 0 ? itemsExtra.length : buildItems().length;
    if (cantidadItems === 0) {
      Alert.alert('Sin ítems', 'Agrega al menos un perfil antes de guardar la plantilla.');
      return;
    }
    const empresaLabel = (empresaElegida?.razon_social || '').trim();
    const nombreDefault =
      (empresaLabel ? `${empresaLabel} — ` : '') +
      `Plantilla ${new Date().toLocaleDateString('es-PE')}`;
    setNombrePlantillaInput(nombreDefault);
    setNombrePlantillaModal(true);
  };

  const handleGuardarComoPlantilla = async (nombreForzado?: string) => {
    type FuenteItem = {
      tipo_item: 'PERFIL' | 'EXAMEN';
      perfil_id?: number | null;
      tipo_emo?: string | null;
      examen_id?: number | null;
      nombre: string;
      cantidad?: number;
      precio_base?: number;
      precio_final?: number;
      perfil_origen_id?: number | null;
      perfil_origen_nombre?: string | null;
      perfil_origen_tipo_emo?: string | null;
      perfil_origen_condiciones?: CondicionesItemPerfil | null;
      condiciones?: CondicionesItemPerfil | null;
    };

    const fuente: FuenteItem[] =
      itemsExtra.length > 0
        ? itemsExtra
            .filter(
              (it) =>
                it.tipo_item === 'PERFIL' ||
                (it.tipo_item === 'EXAMEN' &&
                  it.perfil_origen_id != null &&
                  Number(it.perfil_origen_id) > 0)
            )
            .map((it) => ({
            tipo_item: it.tipo_item === 'PERFIL' ? 'PERFIL' : 'EXAMEN',
            perfil_id: it.perfil_id ?? null,
            tipo_emo: it.tipo_emo ?? null,
            examen_id: it.examen_id ?? null,
            nombre: String(it.nombre || (it.tipo_item === 'PERFIL' ? 'Perfil' : 'Examen')),
            cantidad: it.cantidad,
            precio_base: it.precio_base,
            precio_final: it.precio_final,
            perfil_origen_id: it.perfil_origen_id ?? null,
            perfil_origen_nombre: it.perfil_origen_nombre ?? null,
            perfil_origen_tipo_emo: it.perfil_origen_tipo_emo ?? null,
            perfil_origen_condiciones: it.perfil_origen_condiciones ?? null,
            condiciones: it.condiciones ?? null,
          }))
        : buildItems().map((it) => {
            const tipo = getTipoItem(it) === 'PERFIL' ? 'PERFIL' : 'EXAMEN';
            return {
              tipo_item: tipo as 'PERFIL' | 'EXAMEN',
              perfil_id: it.perfil_id ?? null,
              tipo_emo: it.tipo_emo ?? null,
              examen_id: it.examen_id ?? null,
              nombre: String(it.nombre || (tipo === 'PERFIL' ? 'Perfil' : 'Examen')),
              cantidad: it.cantidad,
              precio_base: it.precio_base,
              precio_final: it.precio_final,
            };
          });

    if (fuente.length === 0) {
      Alert.alert('Sin ítems', 'Agrega al menos un perfil antes de guardar la plantilla.');
      return;
    }

    const nombreLimpio = (nombreForzado ?? nombrePlantillaInput ?? '').trim();
    if (nombreLimpio.length < 2) {
      Alert.alert(
        'Nombre requerido',
        'Escribe un nombre para identificar esta propuesta (mínimo 2 caracteres).'
      );
      return;
    }

    setGuardandoPlantilla(true);
    try {
      const token = await storage.getToken();
      if (!token) {
        Alert.alert('Sesión', 'Inicia sesión de nuevo para guardar la plantilla.');
        return;
      }
      const parseo = construirParseoPlantillaManual({
        items: fuente,
        nombreArchivo: nombreLimpio,
        empresaId: empresaElegida?.id ?? null,
        empresaNombre: empresaElegida?.razon_social ?? null,
        empresaRuc: empresaElegida?.ruc ?? null,
      });
      if (parseo.items.length === 0) {
        Alert.alert(
          'Sin ítems válidos',
          'Agrega al menos un perfil (nuevo o del catálogo) para guardar la plantilla.'
        );
        return;
      }

      // Evitar nombres repetidos entre propuestas (también lo valida el backend).
      try {
        const lista = await api.listarBorradoresCotizacion(token);
        const existentes = Array.isArray(lista?.borradores) ? lista.borradores : [];
        const dup = existentes.some(
          (b: { nombre_archivo?: string }) =>
            String(b?.nombre_archivo || '').trim().toLowerCase() === nombreLimpio.toLowerCase()
        );
        if (dup) {
          Alert.alert(
            'Nombre repetido',
            `Ya existe una propuesta llamada "${nombreLimpio}". Elige un nombre distinto.`
          );
          return;
        }
      } catch {
        /* si falla el listado, el backend igual bloqueará el 409 */
      }

      await api.crearBorradorCotizacionManual(
        {
          nombre: parseo.nombre_archivo,
          parseo,
          empresa_id: empresaElegida?.id ?? null,
          empresa_nombre: empresaElegida?.razon_social ?? null,
          empresa_ruc: empresaElegida?.ruc ?? null,
        },
        token
      );
      setNombrePlantillaModal(false);
      Alert.alert(
        'Plantilla guardada',
        `"${nombreLimpio}" quedó en Propuestas.\n\nSiguiente paso: ábrela ahí y asígnala a un pedido (puedes usarla en varios). Al asignar, te llevarán a editar la cotización de ese pedido.`
      );
      router.replace('/borradores-cotizacion');
    } catch (e) {
      Alert.alert(
        'No se pudo guardar',
        e instanceof Error ? e.message : 'Inténtalo de nuevo.'
      );
    } finally {
      setGuardandoPlantilla(false);
    }
  };

  /** Enviar al manager: crea/actualiza items y marca estado ENVIADA_AL_MANAGER con notas (solo si requiereAprobacionManager). */
  const handleEnviarAlManager = async () => {
    if (!pedido || desdeCliente) {
      if (!pedido) pedirAsignacionPedido();
      return;
    }
    setEnviandoAlManager(true);
    try {
      const snapPersistido = await persistirSnapshotPedidoVigente();
      const items = buildItemsParaEnvio();
      if (items.length === 0) return;
      const snapPayload = snapPersistido ?? undefined;
      let cotId: number | null = null;
      const cotEditable =
        cotizacionExistente &&
        (cotizacionExistente.estado === 'BORRADOR' ||
          (cotizacionExistente.estado === 'ENVIADA' &&
            cotizacionExistente.creador_tipo === 'CLIENTE'));
      if (cotEditable) {
        await actualizarCotizacionApi(cotizacionExistente.id, {
          items,
          wizard_snapshot_json: snapPayload,
        });
        cotId = cotizacionExistente.id;
      } else {
        if (cotizacionBaseIdParam) {
          const cot = await crearCotizacionComplementaria({
            pedido_id: pedido.id,
            cotizacion_base_id: cotizacionBaseIdParam,
            items,
            wizard_snapshot_json: snapPayload,
          });
          cotId = cot?.id ?? null;
        } else {
          const cot = await crearCotizacionApi({
            pedido_id: pedido.id,
            creador_tipo: 'VENDEDOR',
            items,
            wizard_snapshot_json: snapPayload,
          });
          cotId = cot?.id ?? null;
        }
      }
      if (cotId) {
        await actualizarCotizacionApi(cotId, {
          estado: 'ENVIADA_AL_MANAGER',
          notas_manager: notasAlManager.trim() || undefined,
          wizard_snapshot_json: snapPayload,
        });
        goToTabCotizaciones();
      }
    } catch {
      // Error ya mostrado por useCotizaciones
    } finally {
      setEnviandoAlManager(false);
    }
  };

  /** Enviar directo al cliente: crea/actualiza items y marca estado ENVIADA_AL_CLIENTE (sin pasar por manager). */
  const handleEnviarAlCliente = async () => {
    if (!pedido || desdeCliente) {
      if (!pedido) pedirAsignacionPedido();
      return;
    }
    setEnviandoAlCliente(true);
    try {
      const snapPersistido = await persistirSnapshotPedidoVigente();
      const items = buildItemsParaEnvio();
      if (items.length === 0) return;
      let cotId: number | null = null;
      const cotEditable =
        cotizacionExistente &&
        (cotizacionExistente.estado === 'BORRADOR' ||
          (cotizacionExistente.estado === 'ENVIADA' &&
            cotizacionExistente.creador_tipo === 'CLIENTE'));
      if (cotEditable) {
        await actualizarCotizacionApi(cotizacionExistente.id, {
          items,
          wizard_snapshot_json: snapPersistido ?? undefined,
        });
        cotId = cotizacionExistente.id;
      } else {
        if (cotizacionBaseIdParam) {
          const cot = await crearCotizacionComplementaria({
            pedido_id: pedido.id,
            cotizacion_base_id: cotizacionBaseIdParam,
            items,
            wizard_snapshot_json: snapPersistido ?? undefined,
          });
          cotId = cot?.id ?? null;
        } else {
          const cot = await crearCotizacionApi({
            pedido_id: pedido.id,
            creador_tipo: 'VENDEDOR',
            items,
            wizard_snapshot_json: snapPersistido ?? undefined,
          });
          cotId = cot?.id ?? null;
        }
      }
      if (cotId) {
        console.log('[nueva-cotizacion] enviar al cliente — snapshot', {
          pedidoId: pedido.id,
          cotizacionId: cotId,
          esPedidoModoSnapshot,
          snapshotPersistido: snapPersistido != null,
          preciosUnicos: snapPersistido ? listaPreciosSnapshotSoloNoCero(snapPersistido) : [],
          estructura: snapPersistido ? resumenEstructuraSnapshotParaDebug(snapPersistido) : [],
          itemsAgregados: items.length,
          itemsEnviados: items.map(
            (it) =>
              `${it.nombre ?? it.examen_id}×${it.cantidad}:S/${Number(it.precio_final).toFixed(2)}`
          ),
        });
        await actualizarCotizacionApi(cotId, { estado: 'ENVIADA_AL_CLIENTE' });
        goToTabCotizaciones();
      }
    } catch {
      // Error ya mostrado por useCotizaciones
    } finally {
      setEnviandoAlCliente(false);
    }
  };

  const totalCotizacion =
    (pedido?.examenes.reduce((s, e) => {
      if (pedidoItemEstaEnBase(e)) return s;
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      // Excluir EXAMEN cubiertos por un PERFIL del pedido para no duplicar.
      if (
        tipo === 'EXAMEN' &&
        e.examen_id != null &&
        examenSueltoDuplicadoDePerfilPedido(
          Number(e.examen_id),
          perfilesPedido,
          examenesPorPerfilPedido
        )
      ) {
        return s;
      }
      // PERFIL del pedido: si ya tenemos el snapshot, el precio del perfil es la suma
      // de los precios asignados a cada examen interno. Si todavía no tenemos el snapshot,
      // caemos a `precio_base` (fallback durante la carga).
      if (tipo === 'PERFIL' && e.perfil_id != null && e.tipo_emo != null) {
        const snapshotKey = `${e.perfil_id}|${e.tipo_emo}`;
        const snap = examenesPorPerfilPedido[snapshotKey];
        if (snap && snap.length > 0) {
          if (cotizacionClienteOcultarExamenesPerfil) {
            return s + (preciosEditados[e.id] ?? 0) * Number(e.cantidad || 1);
          }
          return s + getSubtotalUnitarioPerfilPedido(e.id, snapshotKey) * Number(e.cantidad || 1);
        }
      }
      return s + (desdeCliente ? (preciosEditados[e.id] ?? 0) : (preciosEditados[e.id] ?? e.precio_base)) * e.cantidad;
    }, 0) ?? 0) +
    itemsExtra.reduce((s, it) => s + (Number(it.precio_final) || 0) * (Number(it.cantidad) || 0), 0);

  const aplicarAjusteATodos = () => {
    const pct = parseFloat(ajustePctInput.replace(',', '.'));
    if (isNaN(pct) || !pedido) return;
    const factor = 1 + pct / 100;
    const nuevos: Record<number, number> = {};
    pedido.examenes.forEach((e) => {
      const base = desdeCliente ? (preciosEditados[e.id] ?? 0) : e.precio_base;
      const nuevo = Math.max(0, base * factor);
      nuevos[e.id] = Math.round(nuevo * 100) / 100;
    });
    setPreciosEditados((prev) => ({ ...prev, ...nuevos }));
    setPrecioRawInput({});
    setPrecioRawPorExamenId({});
    // Aplicar también a los precios por examen dentro de un perfil del pedido.
    setPreciosExamenesPerfilPedido((prev) => {
      const next: Record<number, Record<number, number>> = {};
      Object.entries(prev).forEach(([pedidoIdStr, mapa]) => {
        const inner: Record<number, number> = {};
        Object.entries(mapa).forEach(([examenIdStr, val]) => {
          inner[Number(examenIdStr)] = Math.round((Number(val) || 0) * factor * 100) / 100;
        });
        next[Number(pedidoIdStr)] = inner;
      });
      return next;
    });
    setPrecioRawExamenesPerfilPedido({});
    setAjustePctInput('');
  };

  /**
   * Aplica una lista de precios extraídos del archivo a los ítems de la cotización
   * (exámenes del pedido + items extras agregados). Hace match por nombre usando
   * `coincidenNombreExamenImport` (estricto) y, si no hay match estricto, cae al
   * mejor score (>= 0.45) entre todos los ítems candidatos.
   */
  const aplicarPreciosImportados = useCallback(
    (precios: PrecioImportado[]) => {
      const examenesPedido = pedido?.examenes ?? [];
      type Candidato =
        | {
            kind: 'pedido';
            /** id del pedido_examen */
            idx: number;
            examenId: number;
            nombre: string;
          }
        | {
            kind: 'extra';
            /** índice en itemsExtra */
            idx: number;
            nombre: string;
          }
        | {
            kind: 'pedido-perfil-examen';
            /** id del pedido_examen (PERFIL) */
            pedidoItemId: number;
            examenId: number;
            nombre: string;
          };
      const candidatos: Candidato[] = [];
      examenesPedido.forEach((e) => {
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        if (tipo === 'PERFIL') {
          // Para perfiles del pedido NO matcheamos el nombre del perfil. En su lugar
          // matcheamos cada examen interno, así un archivo con precios por examen
          // asigna correctamente a cada uno.
          const snapshotKey = `${e.perfil_id}|${e.tipo_emo}`;
          const snap = examenesPorPerfilPedido[snapshotKey];
          (snap ?? []).forEach((ex) => {
            candidatos.push({
              kind: 'pedido-perfil-examen',
              pedidoItemId: e.id,
              examenId: ex.examen_id,
              nombre: nombreExamenLegible({ examen_nombre: ex.nombre_examen }, ex.examen_id),
            });
          });
          return;
        }
        candidatos.push({
          kind: 'pedido',
          idx: e.id,
          examenId: e.examen_id != null ? Number(e.examen_id) : e.id,
          nombre: nombreExamenLegible({ nombre: e.nombre }, e.examen_id ?? e.id),
        });
      });
      itemsExtra.forEach((it, idx) => {
        candidatos.push({
          kind: 'extra',
          idx,
          nombre: it.nombre || '',
        });
      });

      const candidatoKey = (c: Candidato): string => {
        if (c.kind === 'pedido-perfil-examen') return `${c.kind}:${c.pedidoItemId}:${c.examenId}`;
        return `${c.kind}:${c.idx}`;
      };

      const usados = new Set<string>();
      const noEncontrados: PrecioImportado[] = [];
      const actualizados: Array<{ nombre: string; precio: number; matchedNombre: string }> = [];
      const nextPrecios: Record<number, number> = {};
      const nextExtrasPrecio: Record<number, number> = {};
      const nextPreciosPerfilPedido: Record<number, Record<number, number>> = {};

      for (const p of precios) {
        // Primero match estricto.
        let mejor: { c: Candidato; score: number } | null = null;
        for (const c of candidatos) {
          if (usados.has(candidatoKey(c))) continue;
          if (coincidenNombreExamenImport(p.texto, c.nombre)) {
            mejor = { c, score: 1 };
            break;
          }
        }
        // Fallback: mejor score >= 0.45.
        if (!mejor) {
          for (const c of candidatos) {
            if (usados.has(candidatoKey(c))) continue;
            const s = scoreCoincidenciaExamenImport(p.texto, c.nombre);
            if (s >= 0.45 && (!mejor || s > mejor.score)) mejor = { c, score: s };
          }
        }
        if (!mejor) {
          noEncontrados.push(p);
          continue;
        }
        usados.add(candidatoKey(mejor.c));
        if (mejor.c.kind === 'pedido') {
          nextPrecios[mejor.c.idx] = p.precio;
        } else if (mejor.c.kind === 'extra') {
          nextExtrasPrecio[mejor.c.idx] = p.precio;
        } else {
          const inner = nextPreciosPerfilPedido[mejor.c.pedidoItemId] ?? {};
          inner[mejor.c.examenId] = p.precio;
          nextPreciosPerfilPedido[mejor.c.pedidoItemId] = inner;
        }
        actualizados.push({ nombre: p.texto, precio: p.precio, matchedNombre: mejor.c.nombre });
      }

      if (Object.keys(nextPrecios).length > 0) {
        setPreciosEditados((prev) => ({ ...prev, ...nextPrecios }));
        setPrecioRawInput((prev) => {
          const next = { ...prev };
          for (const id of Object.keys(nextPrecios)) {
            delete next[Number(id)];
          }
          return next;
        });
      }
      if (Object.keys(nextExtrasPrecio).length > 0) {
        setItemsExtra((prev) =>
          prev.map((it, i) =>
            nextExtrasPrecio[i] != null ? { ...it, precio_final: nextExtrasPrecio[i] } : it
          )
        );
        setPreciosEditados((prev) => {
          const next = { ...prev };
          for (const [idxStr, precio] of Object.entries(nextExtrasPrecio)) {
            const exId = itemsExtra[Number(idxStr)]?.examen_id;
            if (exId != null) next[Number(exId)] = precio;
          }
          return next;
        });
      }
      if (Object.keys(nextPreciosPerfilPedido).length > 0) {
        setPreciosExamenesPerfilPedido((prev) => {
          const next = { ...prev };
          Object.entries(nextPreciosPerfilPedido).forEach(([pedidoIdStr, mapa]) => {
            const pid = Number(pedidoIdStr);
            next[pid] = { ...(next[pid] ?? {}), ...mapa };
          });
          return next;
        });
        // Limpiar raw inputs para que el valor mostrado refleje el nuevo precio.
        setPrecioRawExamenesPerfilPedido((prev) => {
          const next = { ...prev };
          Object.entries(nextPreciosPerfilPedido).forEach(([pedidoIdStr, mapa]) => {
            Object.keys(mapa).forEach((examenIdStr) => {
              delete next[`${pedidoIdStr}-${examenIdStr}`];
            });
          });
          return next;
        });
        // Auto-expandir los grupos de perfiles del pedido que recibieron precios,
        // para que el usuario vea los cambios sin tener que abrir cada perfil.
        setGruposExpandidos((prev) => {
          const next = { ...prev };
          Object.keys(nextPreciosPerfilPedido).forEach((pedidoIdStr) => {
            next[`perfil-pedido-${pedidoIdStr}`] = true;
          });
          return next;
        });
      }
      return { actualizados, noEncontrados, totalDetectados: precios.length };
    },
    [pedido?.examenes, itemsExtra, examenesPorPerfilPedido]
  );

  const handleImportarPreciosArchivo = useCallback(async () => {
    const preview = await elegirArchivoPrecios({
      context: 'cotizacion',
    });
    if (!preview) return;
    const precios = extraerPreciosDesdeArchivo(preview);
    if (precios.length === 0) {
      setResultadoImportPrecios({
        fileName: preview.fileName,
        actualizados: [],
        noEncontrados: [],
        totalDetectados: 0,
      });
      return;
    }
    const { actualizados, noEncontrados, totalDetectados } = aplicarPreciosImportados(precios);
    setResultadoImportPrecios({
      fileName: preview.fileName,
      actualizados,
      noEncontrados,
      totalDetectados,
    });
  }, [elegirArchivoPrecios, aplicarPreciosImportados]);

  const numPacientesPedido = Math.max(
    Number(pedido?.total_empleados ?? 0),
    pacientes.length
  );

  /** Precio base en BD para un examen (sede actual). Útil para mostrar como referencia. */
  const getPrecioBasePorExamenId = useCallback(
    (examenId: number): number => {
      const standalone = (pedido?.examenes ?? []).find((e) => {
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        return tipo === 'EXAMEN' && Number(e.examen_id) === examenId && !pedidoItemEstaEnBase(e);
      });
      if (standalone) return Number(standalone.precio_base) || 0;
      for (const arr of Object.values(examenesPorPerfilPedido)) {
        const found = arr.find((ex) => Number(ex.examen_id) === examenId);
        if (found && found.precio_base != null) return Number(found.precio_base) || 0;
      }
      const extra = itemsExtra.find((it) => Number(it.examen_id) === examenId);
      if (extra) return Number(extra.precio_base) || 0;
      return 0;
    },
    [pedido?.examenes, examenesPorPerfilPedido, itemsExtra, pedidoItemEstaEnBase]
  );

  /**
   * Carga precios reales del catálogo de la sede y los aplica a la cotización
   * (pedido + ítems extras / modo plantilla sin pedido).
   *
   * Antes fallaba en silencio si no había `pedido` (cotización manual) y además
   * solo copiaba `precio_base` local (a menudo 0 → "Sin BD").
   */
  const cargarPreciosCatalogo = useCallback(async (): Promise<{
    aplicados: number;
    sinPrecio: number;
  }> => {
    if (!esPersonalVentas || desdeCliente) {
      return { aplicados: 0, sinPrecio: 0 };
    }

    const sedeId = pedido?.sede_id ?? sedeElegidaId ?? null;
    if (sedeId == null) {
      throw new Error(
        'Elige una sede primero. Sin sede no se pueden leer los precios del catálogo.'
      );
    }

    const examenesPedido = pedido?.examenes ?? [];
    const preciosSedeRaw = await listarPreciosSede(sedeId);
    const nPac = Math.max(Number(pedido?.total_empleados ?? 0), pacientes.length, 1);

    // Preferir fila de la sede sobre la global (sede_id NULL).
    type FilaPrecio = {
      examen_id?: number;
      sede_id?: number | null;
      precio?: number | null;
      precio_hasta_15?: number | null;
      precio_desde_16?: number | null;
    };
    const mejorPorExamen = new Map<number, FilaPrecio>();
    for (const raw of preciosSedeRaw as FilaPrecio[]) {
      const id = Number(raw?.examen_id);
      if (!Number.isFinite(id) || id <= 0) continue;
      const prev = mejorPorExamen.get(id);
      const esSede = raw.sede_id != null && Number(raw.sede_id) === Number(sedeId);
      if (!prev) {
        mejorPorExamen.set(id, raw);
        continue;
      }
      const prevEsSede = prev.sede_id != null && Number(prev.sede_id) === Number(sedeId);
      if (esSede && !prevEsSede) mejorPorExamen.set(id, raw);
    }

    const precioDesdeFila = (row: FilaPrecio | undefined): number => {
      if (!row) return 0;
      const hasta15 =
        row.precio_hasta_15 != null && Number.isFinite(Number(row.precio_hasta_15))
          ? Number(row.precio_hasta_15)
          : null;
      const desde16 =
        row.precio_desde_16 != null && Number.isFinite(Number(row.precio_desde_16))
          ? Number(row.precio_desde_16)
          : row.precio != null && Number.isFinite(Number(row.precio))
            ? Number(row.precio)
            : null;
      if (nPac >= 16 && desde16 != null) return desde16;
      if (nPac > 0 && nPac < 16 && hasta15 != null) return hasta15;
      return desde16 ?? hasta15 ?? 0;
    };

    const catalogoPorExamenId = new Map<number, number>();
    for (const [id, row] of mejorPorExamen) {
      const p = precioDesdeFila(row);
      if (p > 0) catalogoPorExamenId.set(id, p);
    }

    const resolverBd = (examenId: number): number => {
      const fromCat = catalogoPorExamenId.get(examenId);
      if (fromCat != null && fromCat > 0) return fromCat;
      return getPrecioBasePorExamenId(examenId);
    };

    const result = computeAplicarPreciosBd({
      examenes: examenesPedido.map((e) => ({
        id: e.id,
        tipo_item: e.tipo_item,
        perfil_id: e.perfil_id,
        tipo_emo: e.tipo_emo,
        examen_id: e.examen_id,
        precio_base: Number(e.precio_base) || 0,
      })),
      examenesPorPerfilPedido,
      itemsExtra,
      pedidoItemEstaEnBase: (e) => {
        const orig = examenesPedido.find((x) => x.id === e.id);
        return orig ? pedidoItemEstaEnBase(orig) : false;
      },
      examenesCubiertosPorPerfil: examenesCubiertosPorPerfilPedido,
      resolverPrecioBdExamen: resolverBd,
    });

    const preciosPorExamenId: Record<number, number> = {};
    const registrarPrecioBd = (examenId: number) => {
      if (!examenId) return;
      const p = resolverBd(examenId);
      if (p > 0) preciosPorExamenId[examenId] = p;
    };
    if (snapshotPedidoWizard) {
      for (const pac of snapshotPedidoWizard.pacientes) {
        for (const pr of pac.perfiles) {
          for (const ex of pr.examenes) registrarPrecioBd(ex.examen_id);
        }
        for (const ex of pac.adicionales) registrarPrecioBd(ex.examen_id);
      }
    }
    for (const e of examenesPedido) {
      if (pedidoItemEstaEnBase(e)) continue;
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      if (tipo === 'EXAMEN' && e.examen_id != null) {
        registrarPrecioBd(Number(e.examen_id));
      }
      if (tipo === 'PERFIL' && e.perfil_id != null && e.tipo_emo != null) {
        const snapshotKey = `${e.perfil_id}|${String(e.tipo_emo).toUpperCase()}`;
        for (const ex of examenesPorPerfilPedido[snapshotKey] ?? []) {
          registrarPrecioBd(Number(ex.examen_id));
        }
      }
    }
    for (const it of itemsExtra) {
      if (it.examen_id != null) registrarPrecioBd(Number(it.examen_id));
    }
    for (const inner of Object.values(result.preciosExamenesPerfilPedido)) {
      for (const [exId, precio] of Object.entries(inner)) {
        const p = Number(precio) || 0;
        if (p > 0) preciosPorExamenId[Number(exId)] = p;
      }
    }

    setPreciosEditados((prev) => ({
      ...prev,
      ...result.preciosEditados,
      ...preciosPorExamenId,
    }));
    setPreciosExamenesPerfilPedido(result.preciosExamenesPerfilPedido);
    setItemsExtra((prev) =>
      prev.map((it, i) => {
        const nextFinal = Number(result.itemsExtra[i]?.precio_final) || 0;
        const exId = Number(it.examen_id) || 0;
        const fromCat = exId > 0 ? catalogoPorExamenId.get(exId) : undefined;
        // También refresca precio_base si estaba en 0 ("Sin BD") y el catálogo sí tiene tarifa.
        const nextBase =
          fromCat != null && fromCat > 0 && Number(it.precio_base) <= 0
            ? fromCat
            : it.precio_base;
        return {
          ...it,
          precio_base: nextBase,
          precio_final: nextFinal > 0 ? nextFinal : fromCat ?? nextFinal,
        };
      })
    );
    if (snapshotPedidoWizard) {
      setSnapshotPedidoWizard((snap) =>
        snap ? aplicarPreciosPorExamenIdEnSnapshot(snap, preciosPorExamenId) : null
      );
    }
    setPrecioRawInput({});
    setPrecioRawPorExamenId({});
    setPrecioRawExamenesPerfilPedido({});

    const idsCotizados = new Set<number>();
    for (const it of itemsExtra) {
      if (it.examen_id != null) idsCotizados.add(Number(it.examen_id));
    }
    for (const e of examenesPedido) {
      if (pedidoItemEstaEnBase(e)) continue;
      if (e.examen_id != null) idsCotizados.add(Number(e.examen_id));
    }
    for (const id of Object.keys(preciosPorExamenId)) idsCotizados.add(Number(id));

    let aplicados = 0;
    let sinPrecio = 0;
    for (const id of idsCotizados) {
      if ((preciosPorExamenId[id] ?? 0) > 0) aplicados += 1;
      else sinPrecio += 1;
    }
    return { aplicados, sinPrecio };
  }, [
    pedido,
    sedeElegidaId,
    listarPreciosSede,
    pacientes.length,
    examenesPorPerfilPedido,
    itemsExtra,
    pedidoItemEstaEnBase,
    examenesCubiertosPorPerfilPedido,
    getPrecioBasePorExamenId,
    desdeCliente,
    esPersonalVentas,
    snapshotPedidoWizard,
  ]);

  const handleAplicarPreciosBd = useCallback(async () => {
    if (!mostrarBtnUsarPreciosBd || aplicandoPreciosBd) return;
    setAplicandoPreciosBd(true);
    try {
      const { aplicados, sinPrecio } = await cargarPreciosCatalogo();
      if (aplicados === 0 && sinPrecio === 0) {
        Alert.alert(
          'Sin ítems',
          'Agrega perfiles a la cotización antes de aplicar precios de BD.'
        );
        return;
      }
      if (aplicados === 0) {
        Alert.alert(
          'Sin precios en el catálogo',
          'Ningún examen de esta cotización tiene tarifa en la sede seleccionada. Revisa Precios de exámenes.'
        );
        return;
      }
      Alert.alert(
        'Precios aplicados',
        sinPrecio > 0
          ? `Se actualizaron ${aplicados} examen(es). ${sinPrecio} quedaron sin tarifa en esta sede.`
          : `Se actualizaron ${aplicados} examen(es) con el precio del catálogo.`
      );
    } catch (e) {
      Alert.alert(
        'No se pudieron aplicar',
        e instanceof Error ? e.message : 'Error al leer precios de BD.'
      );
    } finally {
      setAplicandoPreciosBd(false);
    }
  }, [mostrarBtnUsarPreciosBd, aplicandoPreciosBd, cargarPreciosCatalogo]);

  /** Precio vigente de un examen (mismo valor en Personas, Lista y Perfiles). */
  const getPrecioGlobalPorExamenId = useCallback(
    (examenId: number): number => {
      if (preciosEditados[examenId] !== undefined) {
        return Number(preciosEditados[examenId]) || 0;
      }

      const pedidoEsModoSnapshot =
        pedido != null && !pedidoTieneLineasPerfilResumen(pedido.examenes ?? []);

      /** Vendedor + pedido wizard: snapshot primero; si falta precio, cotización CLIENTE. */
      if (pedidoEsModoSnapshot && !desdeCliente) {
        let precioSnapshot: number | undefined;
        if (snapshotPedidoWizard) {
          for (const pac of snapshotPedidoWizard.pacientes) {
            for (const pr of pac.perfiles) {
              const ex = pr.examenes.find((e) => e.examen_id === examenId);
              if (ex) {
                precioSnapshot = Number(ex.precio) || 0;
                break;
              }
            }
            if (precioSnapshot !== undefined) break;
            const ad = pac.adicionales.find((e) => e.examen_id === examenId);
            if (ad) {
              precioSnapshot = Number(ad.precio) || 0;
              break;
            }
          }
        }
        if (precioSnapshot !== undefined && precioSnapshot > 0) {
          return precioSnapshot;
        }
        // Precios de cotización adjunta (propuesta/cliente): por examen_id.
        if (cotizacionExistente?.items?.length) {
          const cotItem = cotizacionExistente.items.find(
            (it) => it.examen_id != null && Number(it.examen_id) === examenId
          );
          if (cotItem) {
            const p = Number(cotItem.precio_final) || 0;
            if (p > 0) return p;
          }
        }
        if (precioSnapshot !== undefined) return precioSnapshot;
        const standalone = (pedido?.examenes ?? []).find((e) => {
          const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
          return tipo === 'EXAMEN' && Number(e.examen_id) === examenId && !pedidoItemEstaEnBase(e);
        });
        if (standalone) {
          if (preciosEditados[standalone.id] !== undefined) {
            return Number(preciosEditados[standalone.id]) || 0;
          }
          if (preciosEditados[examenId] !== undefined) {
            return Number(preciosEditados[examenId]) || 0;
          }
          const { precio_cliente } = precioClienteDesdeSnapshotPedido(
            standalone.examenes_snapshot_json,
            Number(standalone.precio_base) || 0
          );
          if (precio_cliente != null && precio_cliente > 0) return precio_cliente;
        }
        return 0;
      }

      if (snapshotPedidoWizard) {
        for (const pac of snapshotPedidoWizard.pacientes) {
          for (const pr of pac.perfiles) {
            const ex = pr.examenes.find((e) => e.examen_id === examenId);
            if (ex) return Number(ex.precio) || 0;
          }
          const ad = pac.adicionales.find((e) => e.examen_id === examenId);
          if (ad) return Number(ad.precio) || 0;
        }
      }
      if (desdeCliente) {
        for (const map of Object.values(preciosExamenesPerfilPedido)) {
          if (map[examenId] !== undefined) return Number(map[examenId]) || 0;
        }
        const standalone = (pedido?.examenes ?? []).find((e) => {
          const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
          return tipo === 'EXAMEN' && Number(e.examen_id) === examenId && !pedidoItemEstaEnBase(e);
        });
        if (standalone && preciosEditados[standalone.id] !== undefined) {
          return Number(preciosEditados[standalone.id]) || 0;
        }
        const extra = itemsExtra.find((it) => Number(it.examen_id) === examenId);
        if (extra) return Number(extra.precio_final) || 0;
        return 0;
      }
      for (const map of Object.values(preciosExamenesPerfilPedido)) {
        if (map[examenId] !== undefined) return Number(map[examenId]) || 0;
      }
      const standalone = (pedido?.examenes ?? []).find((e) => {
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        return tipo === 'EXAMEN' && Number(e.examen_id) === examenId && !pedidoItemEstaEnBase(e);
      });
      if (standalone && preciosEditados[standalone.id] !== undefined) {
        return Number(preciosEditados[standalone.id]) || 0;
      }
      if (standalone) return Number(standalone.precio_base) || 0;
      const extra = itemsExtra.find((it) => Number(it.examen_id) === examenId);
      if (extra) return Number(extra.precio_final) || 0;
      return 0;
    },
    [
      preciosExamenesPerfilPedido,
      preciosEditados,
      pedido,
      pedidoItemEstaEnBase,
      itemsExtra,
      desdeCliente,
      snapshotPedidoWizard,
      cotizacionExistente,
    ]
  );

  /**
   * Vista Personas / Perfiles / Lista: misma derivación que el wizard cliente
   * (copia directa en Personas; perfiles + adicionales en Perfiles; exámenes en Lista).
   */
  const previewItemsParaVista = useMemo(() => {
    if (
      snapshotPedidoWizard &&
      pedido &&
      !pedidoTieneLineasPerfilResumen(pedido.examenes ?? [])
    ) {
      const preciosPorExamenId: Record<number, number> = {};
      for (const pac of snapshotPedidoWizard.pacientes) {
        for (const pr of pac.perfiles) {
          for (const ex of pr.examenes) {
            preciosPorExamenId[ex.examen_id] = getPrecioGlobalPorExamenId(ex.examen_id);
          }
        }
        for (const ex of pac.adicionales) {
          preciosPorExamenId[ex.examen_id] = getPrecioGlobalPorExamenId(ex.examen_id);
        }
      }
      return derivarPreviewItemsDesdeSnapshot(
        aplicarPreciosPorExamenIdEnSnapshot(snapshotPedidoWizard, preciosPorExamenId)
      );
    }
    return previewItemsDesdeBuild;
  }, [
    snapshotPedidoWizard,
    pedido,
    previewItemsDesdeBuild,
    getPrecioGlobalPorExamenId,
    preciosEditados,
    itemsExtra,
    preciosExamenesPerfilPedido,
  ]);

  /** Al editar un examen en Personas/Lista, el precio se replica en todos los perfiles y personas. */
  const aplicarPrecioGlobalPorExamenId = useCallback(
    (examenId: number, num: number, raw: string) => {
      (pedido?.examenes ?? []).forEach((e) => {
        if (pedidoItemEstaEnBase(e)) return;
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        if (tipo === 'PERFIL' && e.perfil_id != null && e.tipo_emo != null) {
          const snapshotKey = `${e.perfil_id}|${e.tipo_emo}`;
          const snap = examenesPorPerfilPedido[snapshotKey];
          if (snap?.some((ex) => ex.examen_id === examenId)) {
            setPreciosExamenesPerfilPedido((prev) => ({
              ...prev,
              [e.id]: { ...(prev[e.id] ?? {}), [examenId]: num },
            }));
            setPrecioRawExamenesPerfilPedido((prev) => ({
              ...prev,
              [`${e.id}-${examenId}`]: raw,
            }));
          }
        }
        if (tipo === 'EXAMEN' && Number(e.examen_id) === examenId) {
          setPreciosEditados((prev) => ({ ...prev, [e.id]: num }));
          setPrecioRawInput((prev) => ({ ...prev, [e.id]: raw }));
        }
      });
      setPrecioRawPorExamenId((prev) => ({ ...prev, [examenId]: raw }));
      setItemsExtra((prev) =>
        prev.map((it) =>
          Number(it.examen_id) === examenId ? { ...it, precio_final: num } : it
        )
      );
      setPreciosEditados((prev) => ({ ...prev, [examenId]: num }));
    },
    [pedido?.examenes, examenesPorPerfilPedido, pedidoItemEstaEnBase]
  );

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

  const clavePrecioPerfilCliente = useCallback(
    (perfilId: number, tipoEmo: TipoEmo | null | undefined, codigos?: string[] | null) =>
      `perfil-precio-${clavePerfilEmoCot(perfilId, tipoEmo, codigos)}`,
    []
  );

  const getPrecioPerfilCliente = useCallback(
    (
      perfilId: number,
      tipoEmo: TipoEmo | null | undefined,
      pedidoItemId?: number,
      codigos?: string[] | null
    ): number => {
      if (pedidoItemId != null && preciosEditados[pedidoItemId] !== undefined) {
        return Number(preciosEditados[pedidoItemId]) || 0;
      }
      const k = clavePerfilEmoCot(perfilId, tipoEmo, codigos);
      const items = itemsExtra.filter(
        (it) =>
          it.perfil_origen_id != null &&
          clavePerfilEmoCot(
            it.perfil_origen_id,
            it.perfil_origen_tipo_emo,
            it.perfil_origen_condiciones?.codigos
          ) === k
      );
      if (items.length === 0) return 0;
      return Math.max(...items.map((it) => Number(it.precio_final) || 0));
    },
    [itemsExtra, preciosEditados]
  );

  const setPrecioPerfilCliente = useCallback(
    (
      perfilId: number,
      tipoEmo: TipoEmo | null | undefined,
      raw: string,
      num: number,
      pedidoItemId?: number,
      codigos?: string[] | null
    ) => {
      const key = clavePrecioPerfilCliente(perfilId, tipoEmo, codigos);
      setPrecioRawPerfilCliente((prev) => ({ ...prev, [key]: raw }));
      if (pedidoItemId != null) {
        setPreciosEditados((prev) => ({ ...prev, [pedidoItemId]: num }));
        setPrecioRawInput((prev) => ({ ...prev, [pedidoItemId]: raw }));
      }
      const k = clavePerfilEmoCot(perfilId, tipoEmo, codigos);
      setItemsExtra((prev) => {
        const matchingIdx = prev
          .map((it, idx) => ({ it, idx }))
          .filter(
            ({ it }) =>
              it.perfil_origen_id != null &&
              clavePerfilEmoCot(
                it.perfil_origen_id,
                it.perfil_origen_tipo_emo,
                it.perfil_origen_condiciones?.codigos
              ) === k
          )
          .sort((a, b) => (Number(a.it.examen_id) || 0) - (Number(b.it.examen_id) || 0));
        if (matchingIdx.length === 0) return prev;
        const firstIdx = matchingIdx[0].idx;
        return prev.map((it, idx) => {
          if (
            it.perfil_origen_id != null &&
            clavePerfilEmoCot(
              it.perfil_origen_id,
              it.perfil_origen_tipo_emo,
              it.perfil_origen_condiciones?.codigos
            ) === k
          ) {
            return { ...it, precio_final: idx === firstIdx ? num : 0 };
          }
          return it;
        });
      });
    },
    [clavePrecioPerfilCliente]
  );

  const handlePrecioPerfilClienteChange = useCallback(
    (
      perfilId: number,
      tipoEmo: TipoEmo | null | undefined,
      t: string,
      pedidoItemId?: number,
      codigos?: string[] | null
    ) => {
      const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
      const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
      const valid = match ? match[0] : '';
      if (soloNumerosYPunto !== valid) return;
      const num = parseFloat(valid) || 0;
      setPrecioPerfilCliente(perfilId, tipoEmo, valid, num, pedidoItemId, codigos);
    },
    [setPrecioPerfilCliente]
  );

  /** Al abrir revisión manager, propagar precios de la cotización a todas las vistas. */
  useEffect(() => {
    if (!esRevisionManager || !cotizacionExistenteApi?.items?.length) {
      return;
    }
    if (preciosRevisionHidratadosRef.current) return;
    preciosRevisionHidratadosRef.current = true;
    for (const it of cotizacionExistenteApi.items) {
      if (it.examen_id != null) {
        const num = Number(it.precio_final) || 0;
        aplicarPrecioGlobalPorExamenId(Number(it.examen_id), num, String(num));
      }
    }
  }, [
    esRevisionManager,
    cotizacionExistenteApi,
    aplicarPrecioGlobalPorExamenId,
  ]);

  const guardarRevisionManager = async (aprobar: boolean) => {
    if (!cotizacionIdParam) return;
    setGuardandoRevisionManager(true);
    try {
      const snapPersistido = await persistirSnapshotPedidoVigente(cotizacionIdParam);
      const items = buildItemsParaEnvio();
      if (items.length === 0) return;
      await actualizarCotizacionApi(cotizacionIdParam, {
        items,
        wizard_snapshot_json: snapPersistido ?? undefined,
        notas_manager: notasManager.trim() || undefined,
        ...(aprobar ? { estado: 'APROBADA_POR_MANAGER' as const } : {}),
      });
      router.replace('/(tabs)/bandeja-entrada');
    } catch {
      // error en hook
    } finally {
      setGuardandoRevisionManager(false);
      setConfirmarAprobarManagerVisible(false);
    }
  };

  const examenesFiltrados = (pedido?.examenes ?? [])
    .filter((e) => {
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return tipo === 'EXAMEN' && !pedidoItemEstaEnBase(e);
    })
    .filter((e) => {
      if (e.examen_id == null) return true;
      return !examenSueltoDuplicadoDePerfilPedido(
        Number(e.examen_id),
        perfilesPedido,
        examenesPorPerfilPedido
      );
    })
    .filter(
      (e) =>
        !buscarExamen.trim() ||
        nombreExamenLegible({ nombre: e.nombre }, e.examen_id ?? e.id)
          .toLowerCase()
          .includes(buscarExamen.trim().toLowerCase())
    )
    .filter((e) => {
      if (!soloConVariacion || !mostrarSeccionVendedor) return true;
      const precioActual = preciosEditados[e.id] ?? e.precio_base;
      return Math.abs(precioActual - e.precio_base) > 0.001;
    });

  /** Pedidos nuevos del cliente: líneas EXAMEN con snapshot (sin PERFIL resumido). */
  const pedidoModoSnapshot = !pedidoTieneLineasPerfilResumen(pedido?.examenes ?? []);

  const gruposPerfilPreview = useMemo(
    () =>
      pedidoModoSnapshot
        ? agruparPreviewCotizacionItems(previewItemsParaVista)
        : null,
    [pedidoModoSnapshot, previewItemsParaVista]
  );

  type GrupoSnapshotPedido = {
    key: string;
    perfilId: number;
    tipoEmo: TipoEmo | null;
    nombre: string;
    items: PedidoExamenNorm[];
  };

  const gruposSnapshotPedido: GrupoSnapshotPedido[] = pedidoModoSnapshot
    ? (() => {
        const map = new Map<string, GrupoSnapshotPedido>();
        for (const e of examenesFiltrados) {
          const origen = perfilOrigenDesdePedidoItem(e);
          const pid = origen.perfil_origen_id;
          if (!pid || pid <= 0) continue;
          const tipoEmo = origen.perfil_origen_tipo_emo;
          const mapKey = clavePerfilEmoCot(
            pid,
            tipoEmo,
            codigosDesdeItemCotizacion(e)
          );
          let g = map.get(mapKey);
          if (!g) {
            g = {
              key: `snapshot-perfil-${mapKey}`,
              perfilId: pid,
              tipoEmo,
              nombre: origen.perfil_origen_nombre || `Perfil #${pid}`,
              items: [],
            };
            map.set(mapKey, g);
          }
          g.items.push(e);
        }
        return [...map.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      })()
    : [];

  const examenesPedidoAdicionales = pedidoModoSnapshot
    ? examenesFiltrados.filter((e) => {
        const origen = perfilOrigenDesdePedidoItem(e);
        return !origen.perfil_origen_id || origen.perfil_origen_id <= 0;
      })
    : examenesFiltrados;

  const itemsListaAgregados = useMemo(() => {
    const lineasExamen = previewItemsParaVista.filter(
      (it) => getTipoItem(it) !== 'PERFIL' && Number(it.examen_id) > 0
    );
    return agregarItemsListaPorExamenId(lineasExamen).map((pv) => {
      const exId = Number(pv.examen_id);
      const listaOrigenResumen = resumenPerfilesOrigenParaExamen(previewItemsParaVista, exId);
      return {
        examenId: exId,
        nombre: pv.nombre,
        cantidad: pv.cantidad,
        precio_base: pv.precio_base,
        precio_final: getPrecioGlobalPorExamenId(exId),
        listaOrigenResumen,
      };
    });
  }, [previewItemsParaVista, getPrecioGlobalPorExamenId]);

  const itemsListaFiltrados = useMemo(() => {
    const q = buscarExamen.trim().toLowerCase();
    return itemsListaAgregados
      .filter(
        (row) =>
          !q ||
          row.nombre.toLowerCase().includes(q) ||
          textoResumenListaOrigen(row.listaOrigenResumen).toLowerCase().includes(q)
      )
      .filter((row) => {
        if (!soloConVariacion || !mostrarSeccionVendedor) return true;
        return Math.abs(row.precio_final - row.precio_base) > 0.001;
      });
  }, [itemsListaAgregados, buscarExamen, soloConVariacion, mostrarSeccionVendedor]);

  const ALTURA_TABLA_EXAMENES = Math.max(220, Math.min(400, Dimensions.get('window').height * 0.4));

  const renderExamenRow = ({ item: e }: { item: typeof examenesFiltrados[0] }) => {
    const precioActual = preciosEditados[e.id] ?? e.precio_base;
    const { es20MasBarato, variacionMayor20, icono: iconoAlerta, colorIcono } = estadoIconoPrecioBd(
      precioActual,
      e.precio_base,
      primaryColor
    );
    const nombre = (
      <ThemedText style={styles.examenNombre} numberOfLines={compact ? 3 : 2}>
        {nombreExamenLegible({ nombre: e.nombre }, e.examen_id ?? e.id)}
      </ThemedText>
    );
    const precioInput = puedeEditarPrecios ? (
      <View style={compact ? compactS.precioRow : styles.precioConIcono}>
        {mostrarSeccionVendedor ? (
          <IconoVariacionPrecio icono={iconoAlerta} colorIcono={colorIcono} />
        ) : null}
        <TextInput
          style={[
            styles.input,
            compact ? compactS.inputFull : styles.inputCompact,
            { borderColor: primaryColor + '40', backgroundColor: inputSurfaceColor },
            mostrarSeccionVendedor && (variacionMayor20 || es20MasBarato) && styles.inputWarning,
            mostrarSeccionVendedor && es20MasBarato && styles.inputDanger,
          ]}
          keyboardType="decimal-pad"
          value={precioRawInput[e.id] ?? String(preciosEditados[e.id] ?? e.precio_base)}
          onChangeText={(t) => {
            const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
            const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
            const valid = match ? match[0] : '';
            if (soloNumerosYPunto !== valid) return;
            const num = parseFloat(valid) || 0;
            setPrecioRawInput((prev) => ({ ...prev, [e.id]: valid }));
            setPreciosEditados((prev) => ({ ...prev, [e.id]: num }));
          }}
        />
      </View>
    ) : (
      <ThemedText style={styles.precioBaseText}>
        S/ {(preciosEditados[e.id] ?? e.precio_base).toFixed(2)}
      </ThemedText>
    );

    if (compact) {
      return (
        <View style={[compactS.row, { borderBottomColor: primaryColor + '15' }]}>
          <View style={compactS.nombreBlock}>{nombre}</View>
          <View style={compactS.controlsRow}>
            <View style={compactS.field}>
              <ThemedText style={compactS.fieldLabel}>Cant.</ThemedText>
              <ThemedText style={compactS.cantValue}>{e.cantidad}</ThemedText>
            </View>
            {mostrarSeccionVendedor ? (
              <View style={compactS.field}>
                <ThemedText style={compactS.fieldLabel}>P. base</ThemedText>
                <CeldaPrecioBase precioBase={e.precio_base} accent={primaryColor} compact />
              </View>
            ) : null}
            <View style={compactS.fieldPrecio}>
              <ThemedText style={compactS.fieldLabel}>Precio</ThemedText>
              {precioInput}
            </View>
          </View>
        </View>
      );
    }

    return (
      <View style={[styles.examenRow, { borderBottomColor: primaryColor + '15' }]}>
        <View style={styles.examenColNombre}>{nombre}</View>
        <View style={styles.examenColCant}>
          <ThemedText style={styles.examenCantidad}>{e.cantidad}</ThemedText>
        </View>
        {mostrarSeccionVendedor ? (
          <CeldaPrecioBase precioBase={e.precio_base} accent={primaryColor} />
        ) : null}
        <View style={styles.examenColPrecio}>{precioInput}</View>
      </View>
    );
  };

  if (errorCargaRevisionManager && esRevisionManager) {
    return (
      <TuSaludScreenShell title="Revisar cotización" onBack={() => router.replace('/(tabs)/bandeja-entrada')}>
        <View style={[styles.loadingScreen, { backgroundColor: '#fee2e2', borderRadius: 16, padding: 24 }]}>
          <Ionicons name="alert-circle-outline" size={40} color="#dc2626" />
          <ThemedText style={[styles.loadingText, { color: '#991b1b', textAlign: 'center' }]}>
            {errorCargaRevisionManager}
          </ThemedText>
          <TouchableOpacity
            style={[styles.retryBtnRevision, { backgroundColor: primaryColor }]}
            onPress={() => router.replace('/(tabs)/bandeja-entrada')}
          >
            <ThemedText style={{ color: '#fff', fontWeight: '700' }}>Volver a la bandeja</ThemedText>
          </TouchableOpacity>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (esperandoDatos) {
    return (
      <TuSaludScreenShell title="Cotización" onBack={handleBackCotizacion} scroll={false}>
        <View style={styles.loadingScreen}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={[styles.loadingText, { color: primaryColor }]}>Cargando...</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  /** Acento de UI: primary del tema (sin purple hardcodeado). */
  const headerAccent = primaryColor;
  const totalItemsCount =
    (pedido?.examenes?.filter((e) => {
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      if (
        tipo === 'EXAMEN' &&
        e.examen_id != null &&
        examenSueltoDuplicadoDePerfilPedido(
          Number(e.examen_id),
          perfilesPedido,
          examenesPorPerfilPedido
        )
      ) {
        return false;
      }
      return true;
    }).length ?? 0) + itemsExtra.length;

  const pageTitle = esRevisionManager
    ? yaAprobadaRevision
      ? 'Cotización revisada'
      : 'Revisar cotización'
    : cotizacionExistente && cotizacionExistente.estado === 'BORRADOR'
      ? 'Editar borrador'
      : cotizacionBaseIdParam
        ? 'Cotización complementaria'
        : 'Nueva cotización';

  const pageSubtitle = esRevisionManager
    ? yaAprobadaRevision
      ? 'Solo lectura · ya aprobada por el manager'
      : 'Revisa y ajusta precios antes de aprobar'
    : esComplementaria
      ? 'Solo ítems nuevos respecto a la cotización base'
      : desdeCliente
        ? 'Propón precios al vendedor'
        : mostrarPanelCotizacion
          ? pedidoSeleccionado
            ? `${totalItemsCount} ítem${totalItemsCount === 1 ? '' : 's'} · Total S/ ${totalCotizacion.toFixed(2)}`
            : `${totalItemsCount} ítem${totalItemsCount === 1 ? '' : 's'} · Plantilla (Propuestas)`
          : 'Elige empresa o pedido, o empieza sin asignar';

  const sedeActivaIdEfectiva = pedido?.sede_id ?? sedeElegidaId ?? null;
  const sedeActivaNombre =
    sedeActivaIdEfectiva != null
      ? nombreSedeParaUi(sedesLista.find((s) => s.id === sedeActivaIdEfectiva)?.nombre) ||
        sedesLista.find((s) => s.id === sedeActivaIdEfectiva)?.nombre ||
        `Sede #${sedeActivaIdEfectiva}`
      : null;

  return (
    <TuSaludScreenShell
      title={pageTitle}
      headerSubtitle={pageSubtitle}
      onBack={handleBackCotizacion}
      scroll={false}
      keyboardAvoiding
    >
      <View style={styles.pageBody}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.shellContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        {!mostrarPanelCotizacion ? (
          <>
            {hidratandoNuevoPedido && desdeNuevoPedido ? (
              <View style={{ paddingVertical: 48, alignItems: 'center', gap: 12 }}>
                <ActivityIndicator size="large" color={primaryColor} />
                <ThemedText style={{ color: mutedText }}>Cargando datos del pedido…</ThemedText>
              </View>
            ) : (
          <>
            {desdeProtocolo && (
              <View
                style={[
                  styles.protocoloHint,
                  { borderColor: primaryColor + '35', backgroundColor: primaryColor + '0c' },
                ]}
              >
                <Ionicons name="document-attach-outline" size={20} color={primaryColor} style={{ marginTop: 2 }} />
                <View style={styles.protocoloHintCol}>
                  <ThemedText style={styles.protocoloHintText}>
                    Archivo de protocolo cargado: se muestran los perfiles y exámenes reconocidos en el
                    catálogo para armar la cotización.
                  </ThemedText>
                  {examenesNoEncontrados && examenesNoEncontrados.length > 0 && (
                    <TouchableOpacity
                      style={[
                        styles.sinCoincidenciaLink,
                        { borderColor: '#c2410c50', backgroundColor: '#ffedd520' },
                      ]}
                      onPress={() => router.push({ pathname: '/examenes-no-encontrados', params: { origen: 'cotizacion' } })}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="list-circle-outline" size={20} color="#c2410c" />
                      <ThemedText style={styles.sinCoincidenciaLinkText}>
                        Ver {examenesNoEncontrados.length} fila(s) del protocolo sin coincidir en el catálogo
                      </ThemedText>
                      <Ionicons name="chevron-forward" size={18} color="#c2410c" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {desdeNuevoPedido && itemsExtra.length > 0 && !mostrarPanelCotizacion && (
              <View
                style={[
                  styles.protocoloHint,
                  { borderColor: '#0f766e55', backgroundColor: '#0f766e12' },
                ]}
              >
                <Ionicons name="people-outline" size={20} color="#0f766e" style={{ marginTop: 2 }} />
                <View style={styles.protocoloHintCol}>
                  <ThemedText style={styles.protocoloHintText}>
                    {`Tienes ${itemsExtra.length} examen${itemsExtra.length === 1 ? '' : 'es'} listos desde tu nuevo pedido. Usa «Armar cotización» en el paso 3 para registrar el pedido y cotizar.`}
                  </ThemedText>
                </View>
              </View>
            )}

            {!desdeCliente && (cargandoPlantilla || plantillaOrigen) && (
              <View
                style={[
                  styles.protocoloHint,
                  { borderColor: primaryColor + '40', backgroundColor: primaryColor + '08' },
                ]}
              >
                <Ionicons name="copy-outline" size={20} color={primaryColor} style={{ marginTop: 2 }} />
                <View style={styles.protocoloHintCol}>
                  {cargandoPlantilla ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <ActivityIndicator size="small" color={primaryColor} />
                      <ThemedText style={styles.protocoloHintText}>Cargando plantilla de cotización…</ThemedText>
                    </View>
                  ) : (
                    <ThemedText style={styles.protocoloHintText}>
                      {`Plantilla desde `}
                      <ThemedText style={{ fontWeight: '700' }}>{plantillaOrigen?.numero}</ThemedText>
                      {`: ítems y precios copiados. Elija otra empresa o un pedido existente y ajuste lo necesario. La cotización original no se modifica.`}
                    </ThemedText>
                  )}
                </View>
              </View>
            )}

            {desdeCliente ? (
              <>
                <ThemedText style={styles.sectionTitle}>Seleccione un pedido</ThemedText>
                <ThemedText style={styles.sectionSubtitle}>
                  Elija el pedido para enviar su propuesta de cotización
                </ThemedText>
                {(pedidosSinCotizacionBase.length > 5) && pedidosSinCotizacionBase.length > 0 && (
              <View style={[styles.filtrosContainer, { borderColor: primaryColor + '20', borderLeftColor: primaryColor, backgroundColor: cardBackground }]}>
                <TouchableOpacity
                  style={styles.filtrosHeader}
                  onPress={() => setFiltrosAbiertos((v) => !v)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.filtrosHeaderIcon, { backgroundColor: primaryColor + '15' }]}>
                    <Ionicons name="filter" size={18} color={primaryColor} />
                  </View>
                  <ThemedText style={styles.filtrosTitle}>Filtros</ThemedText>
                  {pedidosSinCotizacion.length < pedidosSinCotizacionBase.length && (
                    <View style={[styles.filtrosBadge, { backgroundColor: primaryColor }]}>
                      <ThemedText style={styles.filtrosBadgeText}>{pedidosSinCotizacion.length}</ThemedText>
                    </View>
                  )}
                  <Ionicons
                    name={filtrosAbiertos ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={primaryColor}
                    style={styles.filtrosChevron}
                  />
                </TouchableOpacity>

                {filtrosAbiertos && (
                  <>
                <View style={styles.filtrosInputsRow}>
                  <View style={[styles.filtroInputWrapper, { borderColor: primaryColor + '25' }]}>
                    <Ionicons name="business-outline" size={18} color={primaryColor} style={styles.filtroInputIcon} />
                    <TextInput
                      style={styles.filtroInput}
                      placeholder="Empresa"
                      placeholderTextColor="#999"
                      value={filtroEmpresa}
                      onChangeText={setFiltroEmpresa}
                    />
                  </View>
                  <View style={[styles.filtroInputWrapper, { borderColor: primaryColor + '25' }]}>
                    <Ionicons name="document-text-outline" size={18} color={primaryColor} style={styles.filtroInputIcon} />
                    <TextInput
                      style={styles.filtroInput}
                      placeholder="Nº pedido"
                      placeholderTextColor="#999"
                      value={filtroNumero}
                      onChangeText={setFiltroNumero}
                    />
                  </View>
                </View>
                  </>
                )}
              </View>
            )}

            {pedidosSinCotizacion.length === 0 ? (
              <View style={[styles.emptyCard, { borderColor: primaryColor + '30', backgroundColor: cardBackground }]}>
                <Ionicons name="document-text-outline" size={48} color={primaryColor} />
                <ThemedText style={styles.emptyTitle}>No hay pedidos disponibles</ThemedText>
                <ThemedText style={styles.emptySubtitle}>
                  Todos tus pedidos ya tienen una cotización enviada o no están disponibles
                </ThemedText>
              </View>
            ) : (
              <View style={styles.pedidosList}>
                {pedidosSinCotizacion.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.pedidoCard, { borderColor: primaryColor + '40', backgroundColor: cardBackground }]}
                    onPress={() => vincularPedido(p)}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.pedidoCardIcon, { backgroundColor: primaryColor + '18' }]}>
                      <Ionicons name="cube-outline" size={24} color={primaryColor} />
                    </View>
                    <View style={styles.pedidoCardContent}>
                      <ThemedText style={[styles.pedidoNumero, { color: primaryColor }]}>
                        {p.numero_pedido}
                      </ThemedText>
                      <ThemedText style={styles.pedidoCliente}>{getNombreCliente(p.cliente_nombre)}</ThemedText>
                    </View>
                    <Ionicons name="chevron-forward" size={22} color={primaryColor} />
                  </TouchableOpacity>
                ))}
              </View>
            )}
              </>
            ) : (
              <>
                {/* HERO — bienvenida + CTA principal “empezar en blanco” */}
                <View
                  style={[
                    styles.setupHero,
                    { borderColor: primaryColor + '25', backgroundColor: primaryColor + '08' },
                  ]}
                >
                  <View style={[styles.setupHeroIcon, { backgroundColor: primaryColor + '18' }]}>
                    <Ionicons name="sparkles-outline" size={26} color={primaryColor} />
                  </View>
                  <ThemedText style={styles.setupHeroTitle}>Empieza tu cotización</ThemedText>
                  <ThemedText style={[styles.setupHeroSub, { color: mutedText }]}>
                    Arma ítems y precios ahora. Sin pedido se guarda como plantilla en Propuestas
                    (igual que un archivo subido). Para enviarla al cliente, asígnala a un pedido.
                  </ThemedText>
                  <View style={styles.setupHeroCtaRow}>
                    <TouchableOpacity
                      onPress={() => {
                        setPanelSetup(null);
                        setModoSinAsignar(true);
                      }}
                      style={[styles.setupHeroCta, { backgroundColor: primaryColor }]}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="create-outline" size={20} color="#fff" />
                      <ThemedText style={styles.setupHeroCtaText}>Empezar en blanco</ThemedText>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setEmpresaSoloPickerOpen(true)}
                      style={[
                        styles.setupHeroCtaSecondary,
                        { borderColor: primaryColor + '55', backgroundColor: cardBackground },
                      ]}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="business-outline" size={18} color={primaryColor} />
                      <ThemedText style={[styles.setupHeroCtaSecondaryText, { color: primaryColor }]}>
                        Con empresa (sin pedido)
                      </ThemedText>
                    </TouchableOpacity>
                  </View>

                  <ThemedText style={[styles.setupHeroHint, { color: mutedText }]}>
                    El pedido se puede vincular después, cuando todos los perfiles y exámenes ya
                    estén enlazados a la base de datos.
                  </ThemedText>
                </View>

                <View style={styles.setupDividerRow}>
                  <View style={[styles.setupDividerLine, { backgroundColor: borderSoft }]} />
                  <ThemedText style={[styles.setupDividerLabel, { color: mutedText }]}>
                    o vincula empresa + sede + pedido de una vez
                  </ThemedText>
                  <View style={[styles.setupDividerLine, { backgroundColor: borderSoft }]} />
                </View>

                {/* OPCIÓN 1 — Empresa + sede */}
                <TouchableOpacity
                  style={[
                    styles.setupOption,
                    {
                      borderColor: panelSetup === 'empresa' ? primaryColor + '55' : borderSoft,
                      backgroundColor: cardBackground,
                    },
                  ]}
                  onPress={() => setPanelSetup((v) => (v === 'empresa' ? null : 'empresa'))}
                  activeOpacity={0.85}
                >
                  <View style={[styles.setupOptionIcon, { backgroundColor: primaryColor + '15' }]}>
                    <Ionicons name="business-outline" size={20} color={primaryColor} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={styles.setupOptionTitle}>Con empresa y sede</ThemedText>
                    <ThemedText style={[styles.setupOptionSub, { color: mutedText }]}>
                      {empresaElegida
                        ? `${empresaElegida.razon_social}${sedeElegidaId != null ? ' · ' + (nombreSedeParaUi(sedesLista.find((s) => s.id === sedeElegidaId)?.nombre) || '—') : ''}`
                        : 'Elige cliente y sede (Arequipa / Ilo) para usar precios de catálogo'}
                    </ThemedText>
                  </View>
                  <Ionicons
                    name={panelSetup === 'empresa' ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={mutedText}
                  />
                </TouchableOpacity>

                {panelSetup === 'empresa' && (
                  cargandoEmpresasSedes ? (
                    <View style={styles.empresaLoader}>
                      <ActivityIndicator color={primaryColor} />
                      <ThemedText style={styles.empresaLoaderText}>Cargando empresas y sedes…</ThemedText>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.setupPanel,
                        { borderColor: primaryColor + '25', backgroundColor: cardBackground },
                      ]}
                    >
                      <ThemedText style={styles.empresaFieldLabel}>Buscar empresa</ThemedText>
                      <View style={[styles.empresaSearchRow, { borderColor: primaryColor + '30' }]}>
                        <Ionicons name="search" size={18} color={primaryColor} />
                        <TextInput
                          style={styles.empresaSearchInput}
                          placeholder="Razón social o RUC…"
                          placeholderTextColor={(mutedText as string) + 'cc'}
                          value={busquedaEmpresa}
                          onChangeText={setBusquedaEmpresa}
                        />
                        <TouchableOpacity
                          onPress={() => router.push('/nueva-empresa')}
                          style={[
                            styles.nuevaEmpresaChip,
                            {
                              borderColor: primaryColor + '55',
                              backgroundColor: primaryColor + '12',
                            },
                          ]}
                          activeOpacity={0.8}
                          accessibilityLabel="Registrar empresa nueva"
                          hitSlop={4}
                        >
                          <Ionicons name="add" size={15} color={primaryColor} />
                          <ThemedText style={[styles.nuevaEmpresaChipTxt, { color: primaryColor }]}>
                            Nueva
                          </ThemedText>
                        </TouchableOpacity>
                      </View>
                      <ScrollView style={styles.empresaList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                        {empresasFiltradas.slice(0, 80).map((e) => {
                          const sel = empresaElegida?.id === e.id;
                          return (
                            <TouchableOpacity
                              key={e.id}
                              style={[
                                styles.empresaRow,
                                {
                                  borderColor: primaryColor + (sel ? '99' : '20'),
                                  backgroundColor: sel ? primaryColor + '12' : 'transparent',
                                },
                              ]}
                              onPress={() => setEmpresaElegida(e)}
                              activeOpacity={0.8}
                            >
                              <Ionicons name="business" size={18} color={primaryColor} />
                              <View style={{ flex: 1 }}>
                                <ThemedText style={styles.empresaNombre} numberOfLines={2}>
                                  {e.razon_social || `Empresa #${e.id}`}
                                </ThemedText>
                                {e.ruc ? <ThemedText style={styles.empresaRuc}>RUC {e.ruc}</ThemedText> : null}
                              </View>
                              {sel && <Ionicons name="checkmark-circle" size={20} color={primaryColor} />}
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                      {empresasFiltradas.length > 80 && (
                        <ThemedText style={styles.empresaListHint}>
                          Refina la búsqueda ({empresasFiltradas.length} coincidencias)
                        </ThemedText>
                      )}

                      <ThemedText style={[styles.empresaFieldLabel, { marginTop: 10 }]}>
                        Sede (precios del catálogo)
                      </ThemedText>
                      <View style={styles.sedeChipsRow}>
                        {sedesLista.map((s) => {
                          const on = sedeElegidaId === s.id;
                          const nombreUi = nombreSedeParaUi(s.nombre) || s.nombre;
                          return (
                            <TouchableOpacity
                              key={s.id}
                              style={[
                                styles.sedeChip,
                                { borderColor: on ? primaryColor : primaryColor + '35' },
                                on && { backgroundColor: primaryColor + '18' },
                              ]}
                              onPress={() => setSedeElegidaId(s.id)}
                              disabled={!s.activa}
                              activeOpacity={0.8}
                            >
                              <ThemedText style={{ fontSize: 13, fontWeight: on ? '700' : '500' }}>
                                {nombreUi}
                              </ThemedText>
                              {!s.activa && (
                                <ThemedText style={{ fontSize: 10, opacity: 0.6 }}> (inactiva)</ThemedText>
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>

                      <TouchableOpacity
                        style={[
                          styles.btnContinuarEmpresa,
                          {
                            backgroundColor:
                              !empresaElegida || sedeElegidaId == null || creandoPedidoPorEmpresa
                                ? '#94a3b8'
                                : primaryColor,
                          },
                        ]}
                        disabled={!empresaElegida || sedeElegidaId == null || creandoPedidoPorEmpresa}
                        onPress={continuarConEmpresaYSede}
                        activeOpacity={0.9}
                      >
                        {creandoPedidoPorEmpresa ? (
                          <ActivityIndicator color="#fff" />
                        ) : (
                          <>
                            <Ionicons name="arrow-forward-circle" size={20} color="#fff" />
                            <ThemedText style={styles.btnContinuarEmpresaText}>
                              Continuar con esta empresa
                            </ThemedText>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  )
                )}

                {/* OPCIÓN 2 — Pedido existente */}
                <TouchableOpacity
                  style={[
                    styles.setupOption,
                    {
                      borderColor: panelSetup === 'pedido' ? primaryColor + '55' : borderSoft,
                      backgroundColor: cardBackground,
                    },
                  ]}
                  onPress={() => setPanelSetup((v) => (v === 'pedido' ? null : 'pedido'))}
                  activeOpacity={0.85}
                >
                  <View style={[styles.setupOptionIcon, { backgroundColor: primaryColor + '15' }]}>
                    <Ionicons name="cube-outline" size={20} color={primaryColor} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={styles.setupOptionTitle}>Desde un pedido existente</ThemedText>
                    <ThemedText style={[styles.setupOptionSub, { color: mutedText }]}>
                      {pedidosSinCotizacion.length > 0
                        ? `${pedidosSinCotizacion.length} pedido${pedidosSinCotizacion.length === 1 ? '' : 's'} listo${pedidosSinCotizacion.length === 1 ? '' : 's'} para cotizar`
                        : 'No hay pedidos disponibles en este momento'}
                    </ThemedText>
                  </View>
                  <Ionicons
                    name={panelSetup === 'pedido' ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={mutedText}
                  />
                </TouchableOpacity>

                {panelSetup === 'pedido' && (
                  <View
                    style={[
                      styles.setupPanel,
                      { borderColor: primaryColor + '25', backgroundColor: cardBackground },
                    ]}
                  >
                    {pedidosSinCotizacionBase.length > 5 && (
                      <View style={styles.pedidosFiltroCompactRow}>
                        <View style={[styles.pedidosFiltroInput, { borderColor: primaryColor + '30' }]}>
                          <Ionicons name="business-outline" size={16} color={primaryColor} />
                          <TextInput
                            style={styles.pedidosFiltroInputTxt}
                            placeholder="Filtrar por empresa"
                            placeholderTextColor={(mutedText as string) + 'cc'}
                            value={filtroEmpresa}
                            onChangeText={setFiltroEmpresa}
                          />
                        </View>
                        <View style={[styles.pedidosFiltroInput, { borderColor: primaryColor + '30' }]}>
                          <Ionicons name="document-text-outline" size={16} color={primaryColor} />
                          <TextInput
                            style={styles.pedidosFiltroInputTxt}
                            placeholder="Nº pedido"
                            placeholderTextColor={(mutedText as string) + 'cc'}
                            value={filtroNumero}
                            onChangeText={setFiltroNumero}
                          />
                        </View>
                        {(filtroEmpresa || filtroNumero || filtroFecha !== 'todos') && (
                          <TouchableOpacity
                            onPress={() => {
                              setFiltroEmpresa('');
                              setFiltroNumero('');
                              setFiltroFecha('todos');
                            }}
                            style={[styles.pedidosFiltroLimpiar, { borderColor: primaryColor + '30' }]}
                            hitSlop={6}
                          >
                            <Ionicons name="close-circle" size={16} color={primaryColor} />
                          </TouchableOpacity>
                        )}
                      </View>
                    )}

                    {pedidosSinCotizacion.length === 0 ? (
                      <View style={styles.pedidosEmpty}>
                        <Ionicons name="document-text-outline" size={30} color={mutedText as string} />
                        <ThemedText style={[styles.pedidosEmptyTxt, { color: mutedText }]}>
                          No hay pedidos disponibles para cotizar.
                        </ThemedText>
                      </View>
                    ) : (
                      <View style={{ gap: 8 }}>
                        {pedidosSinCotizacion.map((p) => (
                          <TouchableOpacity
                            key={p.id}
                            style={[
                              styles.pedidoRowSlim,
                              { borderColor: primaryColor + '25', backgroundColor: primaryColor + '06' },
                            ]}
                            onPress={() => vincularPedido(p)}
                            activeOpacity={0.8}
                          >
                            <Ionicons name="cube-outline" size={18} color={primaryColor} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <ThemedText style={[styles.pedidoRowNum, { color: primaryColor }]} numberOfLines={1}>
                                {p.numero_pedido}
                              </ThemedText>
                              <ThemedText style={[styles.pedidoRowSub, { color: mutedText }]} numberOfLines={1}>
                                {p.cliente_nombre}
                              </ThemedText>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                )}
              </>
            )}
          </>
            )}
          </>
        ) : (
          <>
            {!desdeCliente && modoSinAsignar && !pedidoSeleccionado ? (
              <View
                style={[
                  styles.metaBar,
                  { borderColor: borderSoft, backgroundColor: cardBackground },
                ]}
              >
                <View style={styles.metaBarHead}>
                  <ThemedText style={[styles.metaBarTitle, { color: textColor }]}>
                    Contexto
                  </ThemedText>
                  <ThemedText style={[styles.metaBarHint, { color: mutedText }]}>
                    Se guarda como plantilla
                  </ThemedText>
                </View>

                <View style={styles.metaChipsRow}>
                  <TouchableOpacity
                    onPress={() => setEmpresaSoloPickerOpen(true)}
                    style={[
                      styles.metaChip,
                      {
                        borderColor: empresaElegida ? primaryColor + '50' : borderSoft,
                        backgroundColor: empresaElegida
                          ? primaryColor + '10'
                          : (inputSurfaceColor as string),
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="business-outline"
                      size={14}
                      color={empresaElegida ? primaryColor : (mutedText as string)}
                    />
                    <View style={styles.metaChipTextCol}>
                      <ThemedText style={[styles.metaChipLabel, { color: mutedText }]}>
                        Empresa
                      </ThemedText>
                      <ThemedText
                        style={[
                          styles.metaChipValue,
                          { color: empresaElegida ? textColor : mutedText },
                        ]}
                        numberOfLines={1}
                      >
                        {empresaElegida?.razon_social || 'Sin asignar'}
                      </ThemedText>
                    </View>
                    <Ionicons
                      name="chevron-down"
                      size={14}
                      color={mutedText as string}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setSedePickerOpen(true)}
                    style={[
                      styles.metaChip,
                      {
                        borderColor:
                          sedeActivaNombre != null ? primaryColor + '50' : '#f59e0b66',
                        backgroundColor:
                          sedeActivaNombre != null
                            ? primaryColor + '10'
                            : '#f59e0b12',
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="location-outline"
                      size={14}
                      color={sedeActivaNombre != null ? primaryColor : '#d97706'}
                    />
                    <View style={styles.metaChipTextCol}>
                      <ThemedText style={[styles.metaChipLabel, { color: mutedText }]}>
                        Sede
                      </ThemedText>
                      <ThemedText
                        style={[
                          styles.metaChipValue,
                          {
                            color:
                              sedeActivaNombre != null ? textColor : '#b45309',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {sedeActivaNombre || 'Elegir sede'}
                      </ThemedText>
                    </View>
                    <Ionicons
                      name="chevron-down"
                      size={14}
                      color={mutedText as string}
                    />
                  </TouchableOpacity>
                </View>

                {/* Flujo claro: plantilla → Propuestas → (luego) pedidos */}
                <View
                  style={[
                    styles.plantillaSteps,
                    { borderColor: primaryColor + '22', backgroundColor: primaryColor + '08' },
                  ]}
                >
                  <View style={styles.plantillaStepRow}>
                    <View style={[styles.plantillaStepNum, { backgroundColor: primaryColor }]}>
                      <ThemedText style={styles.plantillaStepNumTxt}>1</ThemedText>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={[styles.plantillaStepTitle, { color: textColor }]}>
                        Armar y guardar en Propuestas
                      </ThemedText>
                      <ThemedText style={[styles.plantillaStepSub, { color: mutedText }]}>
                        {todosItemsExtraEnlazados
                          ? 'Ítems listos. Usa «Guardar en Propuestas» abajo.'
                          : itemsExtra.length === 0
                            ? 'Pulsa + para crear uno o traerlo del catálogo.'
                            : 'Enlaza todos los ítems al catálogo antes de guardar.'}
                      </ThemedText>
                    </View>
                    <Ionicons
                      name={todosItemsExtraEnlazados ? 'checkmark-circle' : 'ellipse-outline'}
                      size={18}
                      color={todosItemsExtraEnlazados ? '#16a34a' : (mutedText as string)}
                    />
                  </View>
                  <View style={[styles.plantillaStepDivider, { backgroundColor: primaryColor + '20' }]} />
                  <View style={styles.plantillaStepRow}>
                    <View
                      style={[
                        styles.plantillaStepNum,
                        { backgroundColor: todosItemsExtraEnlazados ? primaryColor + '55' : borderSoft },
                      ]}
                    >
                      <ThemedText style={styles.plantillaStepNumTxt}>2</ThemedText>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={[styles.plantillaStepTitle, { color: textColor }]}>
                        Asignar a pedidos (después)
                      </ThemedText>
                      <ThemedText style={[styles.plantillaStepSub, { color: mutedText }]}>
                        Desde Propuestas puedes usarla en varios pedidos. Al asignar, te llevará a
                        editar la cotización de ese pedido.
                      </ThemedText>
                    </View>
                    <Ionicons name="lock-closed-outline" size={16} color={mutedText as string} />
                  </View>
                </View>
              </View>
            ) : (
              <View
                style={[
                  styles.metaBar,
                  { borderColor: borderSoft, backgroundColor: cardBackground },
                ]}
              >
                <View style={styles.metaChipsRow}>
                  <View
                    style={[
                      styles.metaChip,
                      styles.metaChipStatic,
                      {
                        borderColor: headerAccent + '35',
                        backgroundColor: headerAccent + '0c',
                      },
                    ]}
                  >
                    <Ionicons
                      name={desdeCliente ? 'cube-outline' : 'business-outline'}
                      size={14}
                      color={headerAccent}
                    />
                    <View style={styles.metaChipTextCol}>
                      <ThemedText style={[styles.metaChipLabel, { color: mutedText }]}>
                        {desdeCliente ? 'Pedido' : 'Empresa'}
                      </ThemedText>
                      <ThemedText
                        style={[styles.metaChipValue, { color: textColor }]}
                        numberOfLines={1}
                      >
                        {desdeCliente
                          ? cotizacionPedidoLocal
                            ? 'Borrador (sin pedido)'
                            : (pedido?.numero_pedido ?? '—')
                          : pedidoDesdeApi?.cliente_nombre ||
                            pedidoContext?.cliente_nombre ||
                            empresaElegida?.razon_social ||
                            '—'}
                      </ThemedText>
                    </View>
                  </View>
                  {(() => {
                    const puedeCambiarPedido =
                      !esRevisionManager &&
                      !cotizacionPedidoLocal &&
                      !desdeCliente &&
                      !!pedidoSeleccionado;
                    const pedidoChipInner = (
                      <>
                        <Ionicons
                          name={desdeCliente ? 'person-outline' : 'cube-outline'}
                          size={14}
                          color={headerAccent}
                        />
                        <View style={styles.metaChipTextCol}>
                          <ThemedText style={[styles.metaChipLabel, { color: mutedText }]}>
                            {desdeCliente ? 'Cliente' : 'Pedido'}
                          </ThemedText>
                          <ThemedText
                            style={[styles.metaChipValue, { color: textColor }]}
                            numberOfLines={1}
                          >
                            {desdeCliente
                              ? clienteNombreMostrar
                              : pedido?.numero_pedido ?? '—'}
                          </ThemedText>
                        </View>
                        {puedeCambiarPedido ? (
                          <Ionicons name="chevron-down" size={14} color={mutedText as string} />
                        ) : null}
                      </>
                    );
                    const chipStyle = [
                      styles.metaChip,
                      styles.metaChipStatic,
                      {
                        borderColor: headerAccent + '35',
                        backgroundColor: headerAccent + '0c',
                      },
                    ];
                    if (puedeCambiarPedido) {
                      return (
                        <TouchableOpacity
                          style={chipStyle}
                          onPress={() => setPedidoPickerOpen(true)}
                          activeOpacity={0.8}
                          accessibilityLabel="Elegir otro pedido"
                        >
                          {pedidoChipInner}
                        </TouchableOpacity>
                      );
                    }
                    return <View style={chipStyle}>{pedidoChipInner}</View>;
                  })()}
                  {!desdeCliente && sedeActivaNombre ? (
                    <View
                      style={[
                        styles.metaChip,
                        styles.metaChipStatic,
                        {
                          borderColor: headerAccent + '35',
                          backgroundColor: headerAccent + '0c',
                        },
                      ]}
                    >
                      <Ionicons name="location-outline" size={14} color={headerAccent} />
                      <View style={styles.metaChipTextCol}>
                        <ThemedText style={[styles.metaChipLabel, { color: mutedText }]}>
                          Sede
                        </ThemedText>
                        <ThemedText
                          style={[styles.metaChipValue, { color: textColor }]}
                          numberOfLines={1}
                        >
                          {sedeActivaNombre}
                        </ThemedText>
                      </View>
                    </View>
                  ) : null}
                </View>
              </View>
            )}

            {mostrarSeccionVendedor && !modoSinAsignar ? (
              <View
                style={[
                  styles.notaPreciosCompact,
                  { borderColor: headerAccent + '28', backgroundColor: headerAccent + '08' },
                ]}
              >
                <Ionicons name="sync-outline" size={14} color={headerAccent} />
                <ThemedText style={[styles.notaPreciosCompactTxt, { color: mutedText }]} numberOfLines={1}>
                  «P. base» = referencia BD
                  {numPacientesPedido > 0
                    ? ` · tramo ${numPacientesPedido >= 16 ? '16+' : '1–15'}`
                    : ''}
                </ThemedText>
                {isManager || isVendedor ? (
                  <TouchableOpacity
                    onPress={() => router.push('/precios-examenes')}
                    hitSlop={8}
                    style={[styles.notaPreciosCompactLink, { borderColor: headerAccent + '40' }]}
                  >
                    <ThemedText style={[styles.notaPreciosCompactLinkTxt, { color: headerAccent }]}>
                      BD
                    </ThemedText>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {esComplementaria && cotizacionBaseDetalle ? (
              <View
                style={[
                  styles.complementariaBaseCard,
                  { borderColor: headerAccent + '35', backgroundColor: cardBackground },
                ]}
              >
                <View style={styles.complementariaBaseHead}>
                  <View style={[styles.complementariaBaseIcon, { backgroundColor: headerAccent + '18' }]}>
                    <Ionicons name="lock-closed-outline" size={18} color={headerAccent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={[styles.complementariaBaseTitle, { color: textColor }]}>
                      Ya cotizado en la base
                    </ThemedText>
                    <ThemedText style={styles.complementariaBaseSub}>
                      {cotizacionBaseDetalle.numero_cotizacion} · no se repite en esta complementaria
                    </ThemedText>
                  </View>
                </View>
                {itemsBasePerfiles.length > 0 ? (
                  <View style={styles.complementariaBaseBlock}>
                    <ThemedText style={[styles.complementariaBaseLabel, { color: headerAccent }]}>
                      Perfiles ({itemsBasePerfiles.length})
                    </ThemedText>
                    {itemsBasePerfiles.map((it, i) => (
                      <View
                        key={`base-p-${it.perfil_id}-${it.tipo_emo}-${i}`}
                        style={[styles.complementariaBaseLine, { borderBottomColor: borderSoft }]}
                      >
                        <ThemedText style={styles.complementariaBaseLineName} numberOfLines={2}>
                          {it.nombre}
                        </ThemedText>
                        <ThemedText style={[styles.complementariaBaseLineMeta, { color: mutedText }]}>
                          {it.tipo_emo ? ETIQUETA_TIPO_EMO[it.tipo_emo] ?? it.tipo_emo : ''} · {it.cantidad} pac. · S/{' '}
                          {(Number(it.precio_final) * Number(it.cantidad)).toFixed(2)}
                        </ThemedText>
                      </View>
                    ))}
                  </View>
                ) : null}
                {itemsBaseExamenes.length > 0 ? (
                  <View style={styles.complementariaBaseBlock}>
                    <ThemedText style={[styles.complementariaBaseLabel, { color: headerAccent }]}>
                      Exámenes ({itemsBaseExamenes.length})
                    </ThemedText>
                    {itemsBaseExamenes.map((it, i) => (
                      <View
                        key={`base-e-${it.examen_id}-${i}`}
                        style={[styles.complementariaBaseLine, { borderBottomColor: borderSoft }]}
                      >
                        <ThemedText style={styles.complementariaBaseLineName} numberOfLines={2}>
                          {it.nombre}
                        </ThemedText>
                        <ThemedText style={[styles.complementariaBaseLineMeta, { color: mutedText }]}>
                          {it.cantidad} × S/ {Number(it.precio_final).toFixed(2)}
                        </ThemedText>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.sectionTitleRow}>
              <View style={[styles.sectionTitleIcon, { backgroundColor: (esComplementaria ? '#ea580c' : headerAccent) + '15' }]}>
                <Ionicons
                  name={esComplementaria ? 'add-circle-outline' : 'pricetag-outline'}
                  size={16}
                  color={esComplementaria ? '#ea580c' : headerAccent}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.sectionTitle}>
                  {esRevisionManager
                    ? 'Revisión de precios'
                    : esComplementaria
                      ? 'Exámenes adicionales a cotizar'
                      : desdeCliente
                        ? 'Propuesta de precios'
                        : modoSinAsignar
                          ? 'Ítems de la cotización'
                          : 'Asignación de precios'}
                </ThemedText>
                {!modoSinAsignar ? (
                  <ThemedText style={styles.sectionSubtitle}>
                    {esRevisionManager
                      ? 'Ajusta precios. «P. base» es la referencia en BD.'
                      : esComplementaria
                        ? 'Solo ítems nuevos respecto a la cotización base.'
                        : desdeCliente
                          ? 'Indica el precio propuesto para cada examen.'
                          : 'Usa herramientas para importar, buscar o aplicar precios.'}
                  </ThemedText>
                ) : null}
              </View>
            </View>

            {avisosCondicionalesMatch.length > 0 ? (
              <View
                style={[
                  styles.condicionesMatchAviso,
                  { borderColor: '#f59e0b55', backgroundColor: '#fffbeb' },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={16} color="#b45309" />
                <View style={{ flex: 1, gap: 4 }}>
                  {avisosCondicionalesMatch.map((m, i) => (
                    <ThemedText
                      key={`aviso-cond-${i}`}
                      style={[styles.condicionesMatchAvisoTxt, { color: '#92400e' }]}
                    >
                      {m}
                    </ThemedText>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Herramientas: búsqueda, precios en lote, importar */}
            <View
              style={[
                styles.toolsCard,
                { borderColor: headerAccent + '22', backgroundColor: cardBackground },
              ]}
            >
              <TouchableOpacity
                style={styles.toolsCardHead}
                onPress={() => setHerramientasExpandidas((v) => !v)}
                activeOpacity={0.85}
              >
                <View style={[styles.toolsCardHeadIcon, { backgroundColor: headerAccent + '14' }]}>
                  <Ionicons name="options-outline" size={18} color={headerAccent} />
                </View>
                <ThemedText style={[styles.toolsCardTitle, { color: textColor, flex: 1 }]}>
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
                  <ThemedText style={[styles.toolsSectionLabel, { color: mutedText }]}>
                    Buscar en la lista
                  </ThemedText>
                  {mostrarSeccionVendedor ? (
                    <TouchableOpacity
                      style={[
                        styles.toolsFilterToggle,
                        { borderColor: headerAccent + '40' },
                        soloConVariacion && {
                          backgroundColor: headerAccent,
                          borderColor: headerAccent,
                        },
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
                  ) : null}
                </View>
                <View
                  style={[
                    styles.toolsSearchWrap,
                    { borderColor: borderSoft, backgroundColor: inputSurfaceColor },
                  ]}
                >
                  <Ionicons name="search" size={18} color={headerAccent} />
                  <TextInput
                    style={[styles.toolsSearchInput, { color: textColor }]}
                    placeholder="Nombre del examen o perfil…"
                    placeholderTextColor={mutedText}
                    value={buscarExamen}
                    onChangeText={setBuscarExamen}
                  />
                  {buscarExamen.length > 0 ? (
                    <TouchableOpacity onPress={() => setBuscarExamen('')} hitSlop={8}>
                      <Ionicons name="close-circle" size={18} color={mutedText} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              {mostrarBtnUsarPreciosBd ? (
                <View style={[styles.toolsSection, { borderTopColor: borderSoft }]}>
                  <ThemedText style={[styles.toolsSectionLabel, { color: mutedText }]}>
                    Precios del catálogo
                  </ThemedText>
                  <ThemedText style={[styles.toolsSectionHint, { color: mutedText }]}>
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
              ) : null}

              {puedeEditarPrecios ? (
                <>
                <View
                  style={[
                    styles.toolsGrid,
                    isDesktop && styles.toolsGridDesktop,
                    { borderTopColor: borderSoft },
                  ]}
                >
                  <View style={[styles.toolsSection, styles.toolsSectionInGrid, { borderTopWidth: 0 }]}>
                    <ThemedText style={[styles.toolsSectionLabel, { color: mutedText }]}>
                      Ajuste de precios en lote
                    </ThemedText>
                    <ThemedText style={[styles.toolsSectionHint, { color: mutedText }]}>
                      Porcentaje sobre el precio base de cada ítem visible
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
                          style={[styles.toolsPctInput, { color: textColor }]}
                          placeholder="Ej. -10 o +5"
                          placeholderTextColor={mutedText}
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
                    <View style={styles.toolsSectionLabelRow}>
                      <ThemedText style={[styles.toolsSectionLabel, { color: mutedText }]}>
                        Importar desde archivo
                      </ThemedText>
                      <InfoHoverHint
                        text="Solo sirve para modificar precios de los ítems que ya agregaste."
                        color={mutedText as string}
                        borderColor={borderSoft as string}
                        backgroundColor={cardBackground as string}
                      />
                    </View>
                    <ThemedText style={[styles.toolsSectionHint, { color: mutedText }]}>
                      Excel o PDF con nombres y precios
                    </ThemedText>
                    <TouchableOpacity
                      style={[
                        styles.toolsImportBtn,
                        { backgroundColor: headerAccent },
                        importandoArchivoPrecios && { opacity: 0.75 },
                      ]}
                      onPress={handleImportarPreciosArchivo}
                      disabled={importandoArchivoPrecios}
                      activeOpacity={0.9}
                    >
                      {importandoArchivoPrecios ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Ionicons name="cloud-upload-outline" size={20} color="#fff" />
                      )}
                      <ThemedText style={styles.toolsImportBtnText}>
                        {importandoArchivoPrecios ? 'Leyendo archivo…' : 'Subir archivo'}
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                </View>
                </>
              ) : null}

              </>
              ) : null}
            </View>

            {desdeProtocolo && (examenesNoEncontrados?.length ?? 0) > 0 && (
              <TouchableOpacity
                style={[
                  styles.sinCoincidenciaLink,
                  { borderColor: '#c2410c50', backgroundColor: '#ffedd520' },
                ]}
                onPress={() => router.push({ pathname: '/examenes-no-encontrados', params: { origen: 'cotizacion' } })}
                activeOpacity={0.85}
              >
                <Ionicons name="warning-outline" size={20} color="#c2410c" />
                <ThemedText style={styles.sinCoincidenciaLinkText}>
                  Revisar textos del protocolo sin match en catálogo ({examenesNoEncontrados!.length})
                </ThemedText>
                <Ionicons name="chevron-forward" size={18} color="#c2410c" />
              </TouchableOpacity>
            )}

            <View style={styles.vistaAccionesRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <CotizacionVistaModoChips
                  value={modoVista}
                  onChange={setModoVista}
                  excludeModes={[
                    ...(cotizacionClienteOcultarExamenesPerfil ? (['PLANA'] as const) : []),
                    ...(!hayPacientesPedido ? (['PERSONAS'] as const) : []),
                  ]}
                />
              </View>
              {puedeEditarPrecios && !esRevisionManager ? (
                <TouchableOpacity
                  onPress={() => setAgregarPerfilChooserOpen(true)}
                  style={[styles.addPerfilFab, { backgroundColor: headerAccent }]}
                  activeOpacity={0.85}
                  accessibilityLabel="Agregar perfil"
                  hitSlop={6}
                >
                  <Ionicons name="add" size={22} color="#fff" />
                </TouchableOpacity>
              ) : null}
            </View>

            {modoVista === 'PERSONAS' ? (
              <PersonasPedidoPanel
                pacientes={pacientesParaVista}
                loading={loadingPacientes}
                expandidas={personasExpandidas}
                onToggle={togglePersonaExpand}
                editablePrecios={puedeEditarPrecios}
                verPreciosCotizacion={mostrarSeccionVendedor}
                mostrarReferenciaBd={mostrarSeccionVendedor}
                mostrarOrigenExamen={
                  mostrarSeccionVendedor || (desdeNuevoPedido && !cotizacionClienteOcultarExamenesPerfil)
                }
                ocultarExamenesDePerfil={cotizacionClienteOcultarExamenesPerfil}
                getPrecioExamen={getPrecioGlobalPorExamenId}
                getPrecioBase={getPrecioBasePorExamenId}
                precioRawPorExamen={precioRawPorExamenId}
                onPrecioChange={handlePrecioExamenGlobalChange}
                inputSurfaceColor={inputSurfaceColor}
                primaryColor={primaryColor}
              />
            ) : (
            (() => {
              // Vista unificada: agrupamos todos los ítems por perfil de origen, perfil suelto,
              // exámenes sueltos extras y los del pedido original.
              type GrupoTipo = 'pedido' | 'perfil' | 'sueltos' | 'perfil-uni';
              // Plantilla / cotización manual: no existen «exámenes adicionales».
              const forzarPerfilPlantilla = modoSinAsignar && !pedido;
              const ocultarGrupoSueltos = forzarPerfilPlantilla;

              const { gruposPerfiles, grupoSueltos } = agruparItemsExtraCotizacion(
                itemsExtra,
                {
                  forzarPerfilPlantilla,
                  clavesPerfilPedido,
                  examenIdsPedidoStandalone,
                  clavePerfilPedido: (perfilId, tipoEmo, codigos) =>
                    clavePerfilEmoCot(perfilId, tipoEmo as TipoEmo | null, codigos),
                }
              );

              const COLOR_PERFIL = '#7c3aed';
              const COLOR_ADICIONAL = '#ea580c';

              const extraPasaFiltro = (idx: number) => {
                const it = itemsExtra[idx];
                const q = buscarExamen.trim().toLowerCase();
                if (q && !it.nombre.toLowerCase().includes(q)) return false;
                if (soloConVariacion && mostrarSeccionVendedor) {
                  const precioActual =
                    it.examen_id != null
                      ? getPrecioGlobalPorExamenId(Number(it.examen_id))
                      : Number(it.precio_final) || 0;
                  return Math.abs(precioActual - Number(it.precio_base) || 0) > 0.001;
                }
                return true;
              };

              const indicesSueltosFiltrados = ocultarGrupoSueltos
                ? []
                : (grupoSueltos?.indices ?? []).filter(extraPasaFiltro);
              const hayAlgoSinFiltro =
                perfilesPedido.length > 0 ||
                gruposSnapshotPedido.length > 0 ||
                examenesPedidoAdicionales.length > 0 ||
                itemsExtra.length > 0;
              const hayPerfilesExtraVisibles = gruposPerfiles.some((g) =>
                g.indices.some(extraPasaFiltro)
              );
              const hayVisiblesConFiltro =
                modoVista === 'PLANA'
                  ? itemsListaFiltrados.length > 0
                  : perfilesPedido.length > 0 ||
                    gruposSnapshotPedido.some((g) => g.items.length > 0) ||
                    examenesPedidoAdicionales.length > 0 ||
                    indicesSueltosFiltrados.length > 0 ||
                    hayPerfilesExtraVisibles;

              if (!hayAlgoSinFiltro) {
                return (
                  <View style={[styles.emptyGrupo, { borderColor: primaryColor + '25', backgroundColor: cardBackground }]}>
                    <Ionicons name="document-text-outline" size={32} color={primaryColor + '70'} />
                    <ThemedText style={styles.emptyGrupoTitle}>
                      {buscarExamen.trim()
                        ? 'Ningún examen coincide con la búsqueda'
                        : soloConVariacion
                          ? 'Ningún examen tiene variación de precio'
                          : esComplementaria
                            ? 'Sin exámenes adicionales pendientes de cotizar'
                            : 'Sin exámenes todavía'}
                    </ThemedText>
                    {!buscarExamen.trim() && !soloConVariacion && !desdeCliente && (
                      <ThemedText style={styles.emptyGrupoSub}>
                        {esComplementaria
                          ? 'Apruebe solicitudes del cliente o use «Añadir y asignar a trabajador».'
                          : 'Pulsa + para agregar un perfil.'}
                      </ThemedText>
                    )}
                  </View>
                );
              }

              if (!hayVisiblesConFiltro) {
                return (
                  <View style={[styles.emptyGrupo, { borderColor: primaryColor + '25', backgroundColor: cardBackground }]}>
                    <Ionicons name="search-outline" size={32} color={primaryColor + '70'} />
                    <ThemedText style={styles.emptyGrupoTitle}>
                      {buscarExamen.trim()
                        ? 'Ningún examen coincide con la búsqueda'
                        : 'Ningún examen tiene variación de precio'}
                    </ThemedText>
                  </View>
                );
              }

              const renderPropExamenExtra = (idx: number) => {
                const it = itemsExtra[idx];
                if (!it) return null;
                const ok = it.examen_id != null && Number(it.examen_id) > 0;
                const danger = '#dc2626';
                const successColor = '#16a34a';
                const warnColor = '#d97706';
                return (
                  <View key={`prop-ex-${idx}`} style={styles.propExamenRow}>
                    <Ionicons
                      name={ok ? 'checkmark-circle' : 'alert-circle'}
                      size={15}
                      color={ok ? successColor : warnColor}
                      style={styles.propExamenIcon}
                    />
                    <View style={styles.propExamenMain}>
                      <ThemedText style={styles.propExamenTxt} numberOfLines={2}>
                        {nombreExamenLegible({ nombre: it.nombre }, it.examen_id)}
                      </ThemedText>
                    </View>
                    <View style={styles.propExamenTrailing}>
                      {puedeEditarPrecios ? (
                        <View
                          style={[
                            styles.propPrecioBox,
                            {
                              borderColor: borderSoft,
                              backgroundColor: inputSurfaceColor,
                              width: 96,
                            },
                          ]}
                        >
                          <ThemedText style={[styles.propPrecioPrefix, { color: mutedText }]}>
                            S/
                          </ThemedText>
                          <TextInput
                            style={[styles.propPrecioInput, { color: textColor }]}
                            keyboardType="decimal-pad"
                            value={String(it.precio_final)}
                            onChangeText={(t) => {
                              const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
                              const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
                              const valid = match ? match[0] : '';
                              if (soloNumerosYPunto !== valid) return;
                              const num = parseFloat(valid) || 0;
                              setItemsExtra((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, precio_final: num } : x))
                              );
                            }}
                          />
                        </View>
                      ) : (
                        <ThemedText style={styles.propExamenPrecioReadonly}>
                          S/ {Number(it.precio_final).toFixed(2)}
                        </ThemedText>
                      )}
                      {puedeEditarPrecios && !esRevisionManager ? (
                        <TouchableOpacity
                          onPress={() =>
                            setItemsExtra((prev) => prev.filter((_, i) => i !== idx))
                          }
                          hitSlop={6}
                          accessibilityLabel="Eliminar examen del perfil"
                          style={styles.propExamenTrash}
                        >
                          <Ionicons name="trash-outline" size={15} color={danger} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                );
              };

              const renderExtraRow = (idx: number, accent: string, esAdicional = false) => {
                const it = itemsExtra[idx];
                const esPerfilUni = it.tipo_item === 'PERFIL' && !it.perfil_origen_id;
                const mostrarEtiquetaAdicional =
                  esAdicional && it.tipo_item === 'EXAMEN' && !it.perfil_origen_id;
                return (
                  <View key={`extra-${itemKey(it)}-${idx}`} style={[styles.examenRow, { borderBottomColor: accent + '15' }]}>
                    <View style={styles.examenColNombre}>
                      <ItemNombre item={it} style={styles.examenNombre} />
                      {mostrarEtiquetaAdicional ? (
                        <View
                          style={[
                            styles.miniChip,
                            {
                              alignSelf: 'flex-start',
                              marginTop: 4,
                              borderColor: COLOR_ADICIONAL + '55',
                              backgroundColor: COLOR_ADICIONAL + '12',
                            },
                          ]}
                        >
                          <ThemedText style={[styles.miniChipText, { color: COLOR_ADICIONAL }]}>
                            Adicional
                          </ThemedText>
                        </View>
                      ) : null}
                      {esPerfilUni && it.tipo_emo ? (
                        <ThemedText style={styles.itemExtraMeta}>EMO {it.tipo_emo}</ThemedText>
                      ) : null}
                    </View>
                    <View style={styles.examenColCant}>
                      <ThemedText style={styles.examenCantidad}>{it.cantidad}</ThemedText>
                    </View>
                    {mostrarSeccionVendedor ? (
                      <CeldaPrecioBase
                        precioBase={
                          it.examen_id != null
                            ? getPrecioBasePorExamenId(Number(it.examen_id))
                            : it.precio_base
                        }
                        accent={accent}
                      />
                    ) : null}
                    {puedeEditarPrecios && !esRevisionManager ? (
                      <TouchableOpacity
                        style={styles.examenColIcon}
                        onPress={() => setItemsExtra((prev) => prev.filter((_, i) => i !== idx))}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Ionicons name="trash-outline" size={16} color="#c53030" />
                      </TouchableOpacity>
                    ) : null}
                    <View style={styles.examenColPrecio}>
                      {puedeEditarPrecios ? (
                        <TextInput
                          style={[
                            styles.input,
                            styles.inputCompact,
                            { borderColor: accent + '40', backgroundColor: inputSurfaceColor },
                          ]}
                          keyboardType="decimal-pad"
                          value={String(it.precio_final)}
                          onChangeText={(t) => {
                            const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
                            const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
                            const valid = match ? match[0] : '';
                            if (soloNumerosYPunto !== valid) return;
                            const num = parseFloat(valid) || 0;
                            setItemsExtra((prev) => prev.map((x, i) => i === idx ? { ...x, precio_final: num } : x));
                          }}
                        />
                      ) : (
                        <ThemedText style={styles.precioBaseText}>S/ {Number(it.precio_final).toFixed(2)}</ThemedText>
                      )}
                    </View>
                  </View>
                );
              };

              const renderPedidoRow = (
                e: typeof examenesFiltrados[0],
                opciones?: { esAdicional?: boolean; accent?: string; sinEtiqueta?: boolean }
              ) => {
                const esAdicional = opciones?.esAdicional ?? false;
                const accent = opciones?.accent ?? COLOR_ADICIONAL;
                const precioActual =
                  e.examen_id != null
                    ? getPrecioGlobalPorExamenId(Number(e.examen_id))
                    : (preciosEditados[e.id] ?? e.precio_base);
                const { es20MasBarato, variacionMayor20, icono: iconoAlerta, colorIcono } =
                  estadoIconoPrecioBd(precioActual, e.precio_base, accent);
                return (
                  <View key={`pedido-${e.id}`} style={[styles.examenRow, { borderBottomColor: accent + '15' }]}>
                    <View style={styles.examenColNombre}>
                      <ThemedText style={styles.examenNombre} numberOfLines={2}>
                        {nombreExamenLegible({ nombre: e.nombre }, e.examen_id ?? e.id)}
                      </ThemedText>
                      {!opciones?.sinEtiqueta && esAdicional ? (
                        <View
                          style={[
                            styles.miniChip,
                            {
                              alignSelf: 'flex-start',
                              marginTop: 4,
                              borderColor: COLOR_ADICIONAL + '55',
                              backgroundColor: COLOR_ADICIONAL + '12',
                            },
                          ]}
                        >
                          <ThemedText style={[styles.miniChipText, { color: COLOR_ADICIONAL }]}>
                            Adicional
                          </ThemedText>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.examenColCant}>
                      <ThemedText style={styles.examenCantidad}>{e.cantidad}</ThemedText>
                    </View>
                    {mostrarSeccionVendedor ? (
                      <CeldaPrecioBase precioBase={e.precio_base} accent={accent} />
                    ) : null}
                    <View style={styles.examenColPrecio}>
                      {puedeEditarPrecios ? (
                        <View style={styles.precioConIcono}>
                          {mostrarSeccionVendedor ? (
                            <IconoVariacionPrecio icono={iconoAlerta} colorIcono={colorIcono} />
                          ) : null}
                          <TextInput
                            style={[
                              styles.input,
                              styles.inputCompact,
                              { borderColor: accent + '40', backgroundColor: inputSurfaceColor },
                              mostrarSeccionVendedor && (variacionMayor20 || es20MasBarato) && styles.inputWarning,
                              mostrarSeccionVendedor && es20MasBarato && styles.inputDanger,
                            ]}
                            keyboardType="decimal-pad"
                            value={
                              e.examen_id != null
                                ? (precioRawPorExamenId[Number(e.examen_id)] ??
                                  precioRawInput[e.id] ??
                                  String(precioActual))
                                : (precioRawInput[e.id] ?? String(preciosEditados[e.id] ?? e.precio_base))
                            }
                            onChangeText={(t) => {
                              if (e.examen_id != null) {
                                handlePrecioExamenGlobalChange(Number(e.examen_id), t);
                              } else {
                                const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
                                const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
                                const valid = match ? match[0] : '';
                                if (soloNumerosYPunto !== valid) return;
                                const num = parseFloat(valid) || 0;
                                setPrecioRawInput((prev) => ({ ...prev, [e.id]: valid }));
                                setPreciosEditados((prev) => ({ ...prev, [e.id]: num }));
                              }
                            }}
                          />
                        </View>
                      ) : (
                        <ThemedText style={styles.precioBaseText}>S/ {precioActual.toFixed(2)}</ThemedText>
                      )}
                    </View>
                  </View>
                );
              };

              const renderGrupoCard = (params: {
                groupKey: string;
                tipo: GrupoTipo;
                titulo: string;
                accent: string;
                icon: keyof typeof Ionicons.glyphMap;
                tipoEmo?: TipoEmo | null;
                cantidad: number;
                subtotal: number;
                onRemoveAll?: () => void;
                onRename?: () => void;
                onEditCondiciones?: () => void;
                onAddExamen?: () => void;
                condicionesCodigos?: string[];
                vinculado?: boolean;
                children: React.ReactNode;
                ocultarDetalleExamenes?: boolean;
                metaCantidadTexto?: string;
              }) => {
                const expandido = !!gruposExpandidos[params.groupKey];
                const sinDetalleExamenes = params.ocultarDetalleExamenes === true;
                const esPerfilExtra = params.tipo === 'perfil' || params.tipo === 'perfil-uni';
                const danger = '#dc2626';
                const successColor = '#16a34a';
                const warnColor = '#d97706';
                const metaCantidad =
                  params.metaCantidadTexto ??
                  `${params.cantidad} examen${params.cantidad === 1 ? '' : 'es'}`;
                const codigos = params.condicionesCodigos ?? [];
                const puedeEditarPerfil =
                  puedeEditarPrecios && !esRevisionManager && esPerfilExtra;
                const mostrarAccionesPerfil =
                  !esRevisionManager &&
                  esPerfilExtra &&
                  (params.onRename != null || params.onRemoveAll != null);

                // Formato Propuestas (igual que borrador-cotizacion) para todo perfil.
                if (esPerfilExtra && !sinDetalleExamenes) {
                  const estadoColor =
                    params.vinculado !== false ? successColor : warnColor;
                  return (
                    <View
                      style={[
                        styles.propPerfilCard,
                        { backgroundColor: cardBackground, borderColor: borderSoft },
                      ]}
                    >
                      <View style={styles.propPerfilHeader}>
                        <Pressable
                          onPress={() => toggleGrupo(params.groupKey)}
                          style={{ flex: 1, minWidth: 0, gap: 4 }}
                        >
                          <View style={styles.propPerfilTitleRow}>
                            <ThemedText
                              style={[styles.propPerfilTitle, { color: textColor }]}
                              numberOfLines={2}
                            >
                              {params.titulo}
                            </ThemedText>
                            <View
                              style={[
                                styles.propTipoBadge,
                                {
                                  backgroundColor: `${primaryColor}12`,
                                  borderColor: `${primaryColor}35`,
                                },
                              ]}
                            >
                              <ThemedText
                                style={[styles.propTipoBadgeTxt, { color: primaryColor }]}
                              >
                                {params.tipoEmo ?? '—'}
                              </ThemedText>
                            </View>
                          </View>
                          <View style={styles.propPerfilMetaRow}>
                            <View
                              style={[
                                styles.propEstadoBadge,
                                { backgroundColor: `${estadoColor}14` },
                              ]}
                            >
                              <ThemedText
                                style={[styles.propEstadoBadgeTxt, { color: estadoColor }]}
                              >
                                {params.vinculado !== false ? 'Vinculado' : 'Pendiente'}
                              </ThemedText>
                            </View>
                            <ThemedText style={[styles.propItemMeta, { color: mutedText }]}>
                              {metaCantidad}
                            </ThemedText>
                          </View>
                        </Pressable>
                        {mostrarAccionesPerfil ? (
                          <View style={styles.propPerfilActions}>
                            {params.onRename ? (
                              <TouchableOpacity
                                onPress={() => params.onRename?.()}
                                hitSlop={10}
                                style={[
                                  styles.propIconBtnQuiet,
                                  {
                                    backgroundColor: inputSurfaceColor,
                                    borderWidth: 1,
                                    borderColor: borderSoft,
                                  },
                                ]}
                                accessibilityLabel="Renombrar perfil"
                              >
                                <Ionicons
                                  name="create-outline"
                                  size={16}
                                  color={mutedText as string}
                                />
                              </TouchableOpacity>
                            ) : null}
                            {params.onRemoveAll ? (
                              <TouchableOpacity
                                onPress={() => params.onRemoveAll?.()}
                                hitSlop={10}
                                style={[
                                  styles.propIconBtnQuiet,
                                  {
                                    backgroundColor: '#fef2f2',
                                    borderWidth: 1,
                                    borderColor: '#fecaca',
                                  },
                                ]}
                                accessibilityLabel="Eliminar perfil"
                              >
                                <Ionicons name="trash-outline" size={16} color={danger} />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : null}
                        <Pressable
                          onPress={() => toggleGrupo(params.groupKey)}
                          hitSlop={8}
                          style={{ marginTop: 2, padding: 4 }}
                        >
                          <Ionicons
                            name={expandido ? 'chevron-up' : 'chevron-down'}
                            size={18}
                            color={mutedText as string}
                          />
                        </Pressable>
                      </View>

                      {expandido ? (
                        <View>
                          <View
                            style={[styles.propPerfilSubheader, { borderTopColor: borderSoft }]}
                          >
                            <View style={styles.propSubRow}>
                              <ThemedText style={[styles.propSubLabel, { color: mutedText }]}>
                                Precio del perfil
                              </ThemedText>
                              <View
                                style={[
                                  styles.propPrecioBox,
                                  {
                                    borderColor: borderSoft,
                                    backgroundColor: inputSurfaceColor,
                                  },
                                ]}
                              >
                                <ThemedText style={[styles.propPrecioPrefix, { color: mutedText }]}>
                                  S/
                                </ThemedText>
                                <ThemedText style={[styles.propPrecioVal, { color: textColor }]}>
                                  {params.subtotal.toFixed(2)}
                                </ThemedText>
                              </View>
                            </View>
                            <View style={styles.propSubRow}>
                              <ThemedText style={[styles.propSubLabel, { color: mutedText }]}>
                                Tipo EMO
                              </ThemedText>
                              <View
                                style={[
                                  styles.propTipoBadge,
                                  {
                                    backgroundColor: `${primaryColor}12`,
                                    borderColor: `${primaryColor}35`,
                                  },
                                ]}
                              >
                                <ThemedText
                                  style={[styles.propTipoBadgeTxt, { color: primaryColor }]}
                                >
                                  {params.tipoEmo ?? 'Sin tipo'}
                                </ThemedText>
                              </View>
                            </View>
                            {params.onEditCondiciones ? (
                              <View style={styles.propSubRow}>
                                <ThemedText style={[styles.propSubLabel, { color: mutedText }]}>
                                  Condicionales
                                </ThemedText>
                                <TouchableOpacity
                                  onPress={params.onEditCondiciones}
                                  style={[
                                    styles.propCondicionesTrigger,
                                    {
                                      borderColor:
                                        codigos.length > 0 ? `${primaryColor}50` : borderSoft,
                                      backgroundColor: inputSurfaceColor,
                                    },
                                  ]}
                                  activeOpacity={0.75}
                                >
                                  <View style={styles.propCondicionesChips}>
                                    {codigos.length > 0 ? (
                                      labelsCondiciones(codigos)
                                        .slice(0, 3)
                                        .map((lb) => (
                                          <View
                                            key={lb}
                                            style={[
                                              styles.propCondicionChip,
                                              {
                                                borderColor: `${primaryColor}35`,
                                                backgroundColor: `${primaryColor}10`,
                                              },
                                            ]}
                                          >
                                            <ThemedText
                                              style={[
                                                styles.propCondicionChipTxt,
                                                { color: primaryColor },
                                              ]}
                                            >
                                              {lb}
                                            </ThemedText>
                                          </View>
                                        ))
                                    ) : (
                                      <ThemedText
                                        style={[styles.propCondicionesEmpty, { color: mutedText }]}
                                      >
                                        Sin condicional
                                      </ThemedText>
                                    )}
                                    {codigos.length > 3 ? (
                                      <ThemedText
                                        style={[styles.propCondicionesEmpty, { color: mutedText }]}
                                      >
                                        {'+' + (codigos.length - 3)}
                                      </ThemedText>
                                    ) : null}
                                  </View>
                                  <Ionicons name="create-outline" size={14} color={primaryColor} />
                                </TouchableOpacity>
                              </View>
                            ) : null}
                          </View>

                          <View style={[styles.propPerfilCuerpo, { borderTopColor: borderSoft }]}>
                            <View style={styles.propCuerpoHeader}>
                              <ThemedText style={[styles.propSubLabel, { color: mutedText }]}>
                                Exámenes
                              </ThemedText>
                              {puedeEditarPerfil && params.onAddExamen ? (
                                <TouchableOpacity
                                  onPress={params.onAddExamen}
                                  style={[
                                    styles.propAddExamenFab,
                                    { backgroundColor: primaryColor },
                                  ]}
                                  activeOpacity={0.85}
                                  accessibilityLabel="Agregar examen"
                                  hitSlop={6}
                                >
                                  <Ionicons name="add" size={18} color="#fff" />
                                </TouchableOpacity>
                              ) : null}
                            </View>
                            {params.children}
                          </View>
                        </View>
                      ) : null}
                    </View>
                  );
                }

                return (
                  <View
                    style={[
                      styles.grupoPerfilCard,
                      {
                        borderColor: params.accent + '35',
                        backgroundColor: cardBackground,
                        borderLeftColor: params.accent,
                      },
                    ]}
                  >
                    {sinDetalleExamenes ? (
                      <View style={styles.grupoPerfilHeader}>
                        <View style={[styles.grupoPerfilIcon, { backgroundColor: params.accent + '18' }]}>
                          <Ionicons name={params.icon} size={16} color={params.accent} />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          <ThemedText style={styles.grupoPerfilNombre} numberOfLines={2}>
                            {params.titulo}
                          </ThemedText>
                          <View style={styles.grupoPerfilMetaRow}>
                            {params.tipoEmo ? (
                              <View
                                style={[
                                  styles.miniChip,
                                  {
                                    borderColor: params.accent + '55',
                                    backgroundColor: params.accent + '12',
                                  },
                                ]}
                              >
                                <ThemedText style={[styles.miniChipText, { color: params.accent }]}>
                                  {params.tipoEmo}
                                </ThemedText>
                              </View>
                            ) : null}
                            <ThemedText style={styles.grupoPerfilMeta}>{metaCantidad}</ThemedText>
                          </View>
                        </View>
                        {mostrarAccionesPerfil ? (
                          <View style={styles.propPerfilActions}>
                            {params.onRename ? (
                              <TouchableOpacity
                                onPress={() => params.onRename?.()}
                                hitSlop={10}
                                style={[
                                  styles.propIconBtnQuiet,
                                  {
                                    backgroundColor: inputSurfaceColor,
                                    borderWidth: 1,
                                    borderColor: borderSoft,
                                  },
                                ]}
                                accessibilityLabel="Renombrar perfil"
                              >
                                <Ionicons
                                  name="create-outline"
                                  size={16}
                                  color={mutedText as string}
                                />
                              </TouchableOpacity>
                            ) : null}
                            {params.onRemoveAll ? (
                              <TouchableOpacity
                                onPress={() => params.onRemoveAll?.()}
                                hitSlop={10}
                                style={[
                                  styles.propIconBtnQuiet,
                                  {
                                    backgroundColor: '#fef2f2',
                                    borderWidth: 1,
                                    borderColor: '#fecaca',
                                  },
                                ]}
                                accessibilityLabel="Eliminar perfil"
                              >
                                <Ionicons name="trash-outline" size={16} color={danger} />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : (
                          <View style={{ alignItems: 'flex-end', gap: 4 }}>
                            <ThemedText style={[styles.grupoPerfilSubtotal, { color: params.accent }]}>
                              S/ {params.subtotal.toFixed(2)}
                            </ThemedText>
                          </View>
                        )}
                      </View>
                    ) : (
                      <View style={styles.grupoPerfilHeader}>
                        <Pressable
                          onPress={() => toggleGrupo(params.groupKey)}
                          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}
                        >
                          <View
                            style={[
                              styles.grupoPerfilIcon,
                              { backgroundColor: params.accent + '18' },
                            ]}
                          >
                            <Ionicons name={params.icon} size={16} color={params.accent} />
                          </View>
                          <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                            <ThemedText style={styles.grupoPerfilNombre} numberOfLines={2}>
                              {params.titulo}
                            </ThemedText>
                            <View style={styles.grupoPerfilMetaRow}>
                              {params.tipoEmo ? (
                                <View
                                  style={[
                                    styles.miniChip,
                                    {
                                      borderColor: params.accent + '55',
                                      backgroundColor: params.accent + '12',
                                    },
                                  ]}
                                >
                                  <ThemedText style={[styles.miniChipText, { color: params.accent }]}>
                                    EMO {params.tipoEmo}
                                  </ThemedText>
                                </View>
                              ) : null}
                              <ThemedText style={styles.grupoPerfilMeta}>{metaCantidad}</ThemedText>
                            </View>
                          </View>
                          {!mostrarAccionesPerfil ? (
                            <ThemedText style={[styles.grupoPerfilSubtotal, { color: params.accent }]}>
                              S/ {params.subtotal.toFixed(2)}
                            </ThemedText>
                          ) : null}
                        </Pressable>
                        {mostrarAccionesPerfil ? (
                          <View style={styles.propPerfilActions}>
                            {params.onRename ? (
                              <TouchableOpacity
                                onPress={() => params.onRename?.()}
                                hitSlop={10}
                                style={[
                                  styles.propIconBtnQuiet,
                                  {
                                    backgroundColor: inputSurfaceColor,
                                    borderWidth: 1,
                                    borderColor: borderSoft,
                                  },
                                ]}
                                accessibilityLabel="Renombrar perfil"
                              >
                                <Ionicons
                                  name="create-outline"
                                  size={16}
                                  color={mutedText as string}
                                />
                              </TouchableOpacity>
                            ) : null}
                            {params.onRemoveAll ? (
                              <TouchableOpacity
                                onPress={() => params.onRemoveAll?.()}
                                hitSlop={10}
                                style={[
                                  styles.propIconBtnQuiet,
                                  {
                                    backgroundColor: '#fef2f2',
                                    borderWidth: 1,
                                    borderColor: '#fecaca',
                                  },
                                ]}
                                accessibilityLabel="Eliminar perfil"
                              >
                                <Ionicons name="trash-outline" size={16} color={danger} />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : null}
                        <Pressable onPress={() => toggleGrupo(params.groupKey)} hitSlop={8} style={{ padding: 4 }}>
                          <Ionicons
                            name={expandido ? 'chevron-up' : 'chevron-down'}
                            size={18}
                            color={mutedText as string}
                          />
                        </Pressable>
                      </View>
                    )}
                    {sinDetalleExamenes ? (
                      params.children
                    ) : expandido ? (
                      <>
                        {!compact ? (
                          <View
                            style={[
                              styles.grupoExamenHeader,
                              {
                                backgroundColor: params.accent + '0c',
                                borderBottomColor: params.accent + '20',
                              },
                            ]}
                          >
                            <View style={styles.examenColNombre}>
                              <ThemedText style={[styles.examenHeaderText, { color: params.accent }]}>
                                Examen
                              </ThemedText>
                            </View>
                            <View style={styles.examenColCant}>
                              <ThemedText style={[styles.examenHeaderText, { color: params.accent }]}>
                                Cant.
                              </ThemedText>
                            </View>
                            {mostrarSeccionVendedor ? (
                              <HeaderPrecioBase accent={params.accent} />
                            ) : null}
                            <View style={styles.examenColPrecio}>
                              <ThemedText
                                style={[
                                  styles.examenHeaderText,
                                  styles.examenHeaderRight,
                                  { color: params.accent },
                                ]}
                              >
                                Precio
                              </ThemedText>
                            </View>
                          </View>
                        ) : null}
                        {params.children}
                      </>
                    ) : null}
                  </View>
                );
              };

              const renderPrecioPerfilClienteRow = (opts: {
                perfilId: number;
                tipoEmo: TipoEmo | null | undefined;
                pedidoItemId?: number;
                cantidadTrabajadores: number;
                accent: string;
                codigos?: string[] | null;
              }) => {
                const precioActual = getPrecioPerfilCliente(
                  opts.perfilId,
                  opts.tipoEmo,
                  opts.pedidoItemId,
                  opts.codigos
                );
                const rawKey = clavePrecioPerfilCliente(
                  opts.perfilId,
                  opts.tipoEmo,
                  opts.codigos
                );
                return (
                  <View style={[styles.examenRow, { borderBottomColor: opts.accent + '15' }]}>
                    <View style={styles.examenColNombre}>
                      <ThemedText style={styles.examenNombre} numberOfLines={2}>
                        Precio del perfil
                      </ThemedText>
                      <ThemedText style={styles.itemExtraMeta}>
                        Aplica a {opts.cantidadTrabajadores} trabajador
                        {opts.cantidadTrabajadores === 1 ? '' : 'es'}
                      </ThemedText>
                    </View>
                    <View style={styles.examenColCant}>
                      <ThemedText style={styles.examenCantidad}>{opts.cantidadTrabajadores}</ThemedText>
                    </View>
                    {mostrarSeccionVendedor ? <View style={styles.examenColPrecioBaseSpacer} /> : null}
                    <View style={styles.examenColPrecio}>
                      {puedeEditarPrecios ? (
                        <TextInput
                          style={[
                            styles.input,
                            styles.inputCompact,
                            { borderColor: opts.accent + '40', backgroundColor: inputSurfaceColor },
                          ]}
                          keyboardType="decimal-pad"
                          value={
                            (opts.pedidoItemId != null
                              ? precioRawInput[opts.pedidoItemId]
                              : precioRawPerfilCliente[rawKey]) ??
                            String(precioActual)
                          }
                          onChangeText={(t) =>
                            handlePrecioPerfilClienteChange(
                              opts.perfilId,
                              opts.tipoEmo,
                              t,
                              opts.pedidoItemId,
                              opts.codigos
                            )
                          }
                        />
                      ) : (
                        <ThemedText style={styles.precioBaseText}>
                          S/ {precioActual.toFixed(2)}
                        </ThemedText>
                      )}
                    </View>
                  </View>
                );
              };

              const subtotalAdicionalesPedido = examenesPedidoAdicionales.reduce(
                (acc, e) => acc + Number(preciosEditados[e.id] ?? e.precio_base) * Number(e.cantidad ?? 1),
                0
              );
              const subtotalSueltosExtra = indicesSueltosFiltrados.reduce(
                (acc, i) =>
                  acc + Number(itemsExtra[i].precio_final || 0) * Number(itemsExtra[i].cantidad || 1),
                0
              );
              const subtotalAdicionales = subtotalAdicionalesPedido + subtotalSueltosExtra;
              const cantidadAdicionales =
                examenesPedidoAdicionales.length + indicesSueltosFiltrados.length;

              const todasLasKeys: string[] = [];
              perfilesPedido.forEach((p) => todasLasKeys.push(`perfil-pedido-${p.id}`));
              gruposSnapshotPedido.forEach((g) => todasLasKeys.push(g.key));
              gruposPerfiles.forEach((g) => {
                if (g.indices.some(extraPasaFiltro)) todasLasKeys.push(g.key);
              });
              if (cantidadAdicionales > 0) todasLasKeys.push('sueltos');
              const todosExpandidos = todasLasKeys.length > 0 && todasLasKeys.every((k) => gruposExpandidos[k]);

              if (modoVista === 'PLANA') {
                return (
                  <View
                    style={[
                      styles.grupoPerfilCard,
                      {
                        borderColor: headerAccent + '35',
                        backgroundColor: cardBackground,
                        borderLeftColor: headerAccent,
                      },
                    ]}
                  >
                    {!compact ? (
                      <View
                        style={[
                          styles.grupoExamenHeader,
                          { backgroundColor: headerAccent + '0c', borderBottomColor: headerAccent + '20' },
                        ]}
                      >
                        <View style={styles.examenColNombre}>
                          <ThemedText style={[styles.examenHeaderText, { color: headerAccent }]}>
                            Examen
                          </ThemedText>
                        </View>
                        <View style={styles.examenColCant}>
                          <ThemedText style={[styles.examenHeaderText, { color: headerAccent }]}>
                            Cant.
                          </ThemedText>
                        </View>
                        {mostrarSeccionVendedor ? <HeaderPrecioBase accent={headerAccent} /> : null}
                        <View style={styles.examenColPrecio}>
                          <ThemedText
                            style={[
                              styles.examenHeaderText,
                              styles.examenHeaderRight,
                              { color: headerAccent },
                            ]}
                          >
                            Precio
                          </ThemedText>
                        </View>
                      </View>
                    ) : null}
                    {itemsListaFiltrados.map((row) => {
                      const baseBd = getPrecioBasePorExamenId(row.examenId);
                      const { es20MasBarato, variacionMayor20, icono: iconoAlerta, colorIcono } =
                        estadoIconoPrecioBd(row.precio_final, baseBd, headerAccent);
                      const origenTexto = textoResumenListaOrigen(row.listaOrigenResumen);
                      const esSoloAdicional = origenTexto === 'Adicional';
                      return (
                        <View
                          key={`lista-${row.examenId}`}
                          style={[styles.examenRow, { borderBottomColor: headerAccent + '15' }]}
                        >
                          <View style={styles.examenColNombre}>
                            <ThemedText style={styles.examenNombre} numberOfLines={2}>
                              {row.nombre}
                            </ThemedText>
                            <ThemedText
                              style={[
                                styles.itemExtraMeta,
                                esSoloAdicional && { color: COLOR_ADICIONAL },
                              ]}
                              numberOfLines={2}
                            >
                              {origenTexto}
                            </ThemedText>
                          </View>
                          <View style={styles.examenColCant}>
                            <ThemedText style={styles.examenCantidad}>{row.cantidad}</ThemedText>
                          </View>
                          {mostrarSeccionVendedor ? (
                            <CeldaPrecioBase precioBase={baseBd} accent={headerAccent} />
                          ) : null}
                          <View style={styles.examenColPrecio}>
                            {puedeEditarPrecios ? (
                              <View style={styles.precioConIcono}>
                                {mostrarSeccionVendedor ? (
                                  <IconoVariacionPrecio icono={iconoAlerta} colorIcono={colorIcono} />
                                ) : null}
                                <TextInput
                                  style={[
                                    styles.input,
                                    styles.inputCompact,
                                    { borderColor: headerAccent + '40', backgroundColor: inputSurfaceColor },
                                    mostrarSeccionVendedor &&
                                      (variacionMayor20 || es20MasBarato) &&
                                      styles.inputWarning,
                                    mostrarSeccionVendedor && es20MasBarato && styles.inputDanger,
                                  ]}
                                  keyboardType="decimal-pad"
                                  value={
                                    precioRawPorExamenId[row.examenId] ?? String(row.precio_final)
                                  }
                                  onChangeText={(t) => handlePrecioExamenGlobalChange(row.examenId, t)}
                                />
                              </View>
                            ) : (
                              <ThemedText style={styles.precioBaseText}>
                                S/ {row.precio_final.toFixed(2)}
                              </ThemedText>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                );
              }

              if (pedido && pedidoModoSnapshot && gruposPerfilPreview) {
                const { perfiles: gruposPrev, extras: extrasPrev } = gruposPerfilPreview;

                const previewPasaFiltro = (idx: number) => {
                  const it = previewItemsParaVista[idx];
                  if (!it) return false;
                  const q = buscarExamen.trim().toLowerCase();
                  if (q && !it.nombre.toLowerCase().includes(q)) return false;
                  if (soloConVariacion && mostrarSeccionVendedor) {
                    const exId = Number(it.examen_id);
                    const precioActual = exId > 0 ? getPrecioGlobalPorExamenId(exId) : 0;
                    return Math.abs(precioActual - Number(it.precio_base) || 0) > 0.001;
                  }
                  return true;
                };

                const renderPreviewRow = (it: PreviewCotizacionItem, idx: number, accent: string) => {
                  const exId = Number(it.examen_id);
                  const precioActual = exId > 0 ? getPrecioGlobalPorExamenId(exId) : Number(it.precio_final) || 0;
                  const baseBd = exId > 0 ? getPrecioBasePorExamenId(exId) : Number(it.precio_base) || 0;
                  const { icono: iconoAlerta, colorIcono, variacionMayor20, es20MasBarato } =
                    estadoIconoPrecioBd(precioActual, baseBd, accent);
                  return (
                    <View
                      key={`preview-row-${idx}-${exId}`}
                      style={[styles.examenRow, { borderBottomColor: accent + '15' }]}
                    >
                      <View style={styles.examenColNombre}>
                        <ThemedText style={styles.examenNombre} numberOfLines={2}>
                          {it.nombre}
                        </ThemedText>
                      </View>
                      <View style={styles.examenColCant}>
                        <ThemedText style={styles.examenCantidad}>{it.cantidad}</ThemedText>
                      </View>
                      {mostrarSeccionVendedor ? (
                        <CeldaPrecioBase precioBase={baseBd} accent={accent} />
                      ) : null}
                      <View style={styles.examenColPrecio}>
                        {puedeEditarPrecios && !esRevisionManager && exId > 0 ? (
                          <View style={styles.precioConIcono}>
                            {mostrarSeccionVendedor ? (
                              <IconoVariacionPrecio icono={iconoAlerta} colorIcono={colorIcono} />
                            ) : null}
                            <TextInput
                              style={[
                                styles.input,
                                styles.inputCompact,
                                { borderColor: accent + '40', backgroundColor: inputSurfaceColor },
                                mostrarSeccionVendedor &&
                                  (variacionMayor20 || es20MasBarato) &&
                                  styles.inputWarning,
                                mostrarSeccionVendedor && es20MasBarato && styles.inputDanger,
                              ]}
                              keyboardType="decimal-pad"
                              value={precioRawPorExamenId[exId] ?? String(precioActual)}
                              onChangeText={(t) => handlePrecioExamenGlobalChange(exId, t)}
                            />
                          </View>
                        ) : (
                          <ThemedText style={styles.precioBaseText}>
                            S/ {precioActual.toFixed(2)}
                          </ThemedText>
                        )}
                      </View>
                    </View>
                  );
                };

                const extrasVisibles = extrasPrev.filter(previewPasaFiltro);
                const hayGrupos =
                  gruposPrev.some((g) => g.indices.some(previewPasaFiltro)) || extrasVisibles.length > 0;

                if (!hayGrupos) {
                  return (
                    <View style={[styles.emptyGrupo, { borderColor: primaryColor + '25', backgroundColor: cardBackground }]}>
                      <Ionicons name="search-outline" size={32} color={primaryColor + '70'} />
                      <ThemedText style={styles.emptyGrupoTitle}>
                        {buscarExamen.trim()
                          ? 'Ningún examen coincide con la búsqueda'
                          : 'Ningún examen tiene variación de precio'}
                      </ThemedText>
                    </View>
                  );
                }

                return (
                  <View style={{ gap: 14 }}>
                    {gruposPrev.map((grupo) => {
                      const indicesVisibles = grupo.indices.filter(previewPasaFiltro);
                      if (indicesVisibles.length === 0) return null;
                      if (cotizacionClienteOcultarExamenesPerfil && !grupo.perfilId) return null;
                      const trabajadores =
                        Math.max(
                          ...indicesVisibles.map(
                            (idx) => Number(previewItemsParaVista[idx].cantidad) || 1
                          ),
                          0
                        ) || 1;
                      const precioPerfilUnit = getPrecioPerfilCliente(
                        grupo.perfilId as number,
                        grupo.tipoEmo
                      );
                      const subtotal = cotizacionClienteOcultarExamenesPerfil
                        ? precioPerfilUnit * trabajadores
                        : indicesVisibles.reduce((acc, idx) => {
                            const it = previewItemsParaVista[idx];
                            const exId = Number(it.examen_id);
                            const p =
                              exId > 0
                                ? getPrecioGlobalPorExamenId(exId)
                                : Number(it.precio_final) || 0;
                            return acc + p * (Number(it.cantidad) || 0);
                          }, 0);
                      const unidades = cotizacionClienteOcultarExamenesPerfil
                        ? trabajadores
                        : indicesVisibles.reduce(
                            (acc, idx) => acc + (Number(previewItemsParaVista[idx].cantidad) || 0),
                            0
                          );
                      return (
                        <React.Fragment key={grupo.key}>
                          {renderGrupoCard({
                            groupKey: grupo.key,
                            tipo: 'perfil',
                            titulo: grupo.nombre,
                            accent: COLOR_PERFIL,
                            icon: 'albums-outline',
                            tipoEmo: grupo.tipoEmo,
                            cantidad: unidades,
                            subtotal,
                            ocultarDetalleExamenes: cotizacionClienteOcultarExamenesPerfil,
                            metaCantidadTexto: cotizacionClienteOcultarExamenesPerfil
                              ? `${trabajadores} trabajador${trabajadores === 1 ? '' : 'es'}`
                              : undefined,
                            children: cotizacionClienteOcultarExamenesPerfil ? (
                              renderPrecioPerfilClienteRow({
                                perfilId: grupo.perfilId as number,
                                tipoEmo: grupo.tipoEmo,
                                cantidadTrabajadores: trabajadores,
                                accent: COLOR_PERFIL,
                              })
                            ) : (
                              indicesVisibles.map((idx) =>
                                renderPreviewRow(previewItemsParaVista[idx], idx, COLOR_PERFIL)
                              )
                            ),
                          })}
                        </React.Fragment>
                      );
                    })}
                    {extrasVisibles.length > 0 && !(modoSinAsignar && !pedido) ? (
                      <React.Fragment key="sueltos-prev">
                        {renderGrupoCard({
                          groupKey: 'sueltos-prev',
                          tipo: 'sueltos',
                          titulo: 'Exámenes adicionales',
                          accent: COLOR_ADICIONAL,
                          icon: 'flask-outline',
                          cantidad: extrasVisibles.reduce(
                            (acc, idx) => acc + (Number(previewItemsParaVista[idx].cantidad) || 0),
                            0
                          ),
                          subtotal: extrasVisibles.reduce((acc, idx) => {
                            const it = previewItemsParaVista[idx];
                            const exId = Number(it.examen_id);
                            const p = exId > 0 ? getPrecioGlobalPorExamenId(exId) : Number(it.precio_final) || 0;
                            return acc + p * (Number(it.cantidad) || 0);
                          }, 0),
                          children: extrasVisibles.map((idx) =>
                            renderPreviewRow(previewItemsParaVista[idx], idx, COLOR_ADICIONAL)
                          ),
                        })}
                      </React.Fragment>
                    ) : null}
                  </View>
                );
              }

              return (
                <View style={{ gap: 14 }}>
                  {todasLasKeys.length > 1 && (
                    <View style={styles.gruposToggleRow}>
                      <TouchableOpacity
                        onPress={() => {
                          if (todosExpandidos) {
                            setGruposExpandidos({});
                          } else {
                            const next: Record<string, boolean> = {};
                            todasLasKeys.forEach((k) => { next[k] = true; });
                            setGruposExpandidos(next);
                          }
                        }}
                        style={[styles.gruposToggleBtn, { borderColor: headerAccent + '40' }]}
                        activeOpacity={0.7}
                      >
                        <Ionicons
                          name={todosExpandidos ? 'contract-outline' : 'expand-outline'}
                          size={14}
                          color={headerAccent}
                        />
                        <ThemedText style={[styles.gruposToggleText, { color: headerAccent }]}>
                          {todosExpandidos ? 'Colapsar todo' : 'Expandir todo'}
                        </ThemedText>
                      </TouchableOpacity>
                    </View>
                  )}
                  {gruposSnapshotPedido.map((g) => {
                    const groupKey = g.key;
                    const qPerfil = buscarExamen.trim().toLowerCase();
                    const itemsVisibles = g.items.filter(
                      (e) =>
                        !qPerfil ||
                        nombreExamenLegible({ nombre: e.nombre }, e.examen_id ?? e.id)
                          .toLowerCase()
                          .includes(qPerfil) ||
                        g.nombre.toLowerCase().includes(qPerfil)
                    );
                    if (g.items.length > 0 && qPerfil && itemsVisibles.length === 0) {
                      return null;
                    }
                    const trabajadores =
                      Math.max(...itemsVisibles.map((e) => Number(e.cantidad ?? 1) || 1), 0) || 1;
                    const precioPerfilUnit = getPrecioPerfilCliente(g.perfilId, g.tipoEmo);
                    const subtotal = cotizacionClienteOcultarExamenesPerfil
                      ? precioPerfilUnit * trabajadores
                      : itemsVisibles.reduce(
                          (acc, e) =>
                            acc +
                            Number(
                              e.examen_id != null
                                ? getPrecioGlobalPorExamenId(Number(e.examen_id))
                                : preciosEditados[e.id] ?? e.precio_base
                            ) *
                              Number(e.cantidad ?? 1),
                          0
                        );
                    const cantidadUnidades = cotizacionClienteOcultarExamenesPerfil
                      ? trabajadores
                      : itemsVisibles.reduce((acc, e) => acc + Number(e.cantidad ?? 1), 0);
                    return (
                      <React.Fragment key={groupKey}>
                        {renderGrupoCard({
                          groupKey,
                          tipo: 'perfil',
                          titulo: g.nombre,
                          accent: COLOR_PERFIL,
                          icon: 'albums-outline',
                          tipoEmo: g.tipoEmo,
                          cantidad: cantidadUnidades,
                          subtotal,
                          ocultarDetalleExamenes: cotizacionClienteOcultarExamenesPerfil,
                          metaCantidadTexto: cotizacionClienteOcultarExamenesPerfil
                            ? `${trabajadores} trabajador${trabajadores === 1 ? '' : 'es'}`
                            : undefined,
                          children: cotizacionClienteOcultarExamenesPerfil ? (
                            renderPrecioPerfilClienteRow({
                              perfilId: g.perfilId,
                              tipoEmo: g.tipoEmo,
                              cantidadTrabajadores: trabajadores,
                              accent: COLOR_PERFIL,
                            })
                          ) : (
                            itemsVisibles.map((e) =>
                              renderPedidoRow(e, {
                                esAdicional: false,
                                accent: COLOR_PERFIL,
                                sinEtiqueta: true,
                              })
                            )
                          ),
                        })}
                      </React.Fragment>
                    );
                  })}

                  {perfilesPedido.map((p) => {
                    const groupKey = `perfil-pedido-${p.id}`;
                    const snapshotKey = `${p.perfil_id}|${p.tipo_emo}`;
                    const examenesDelPerfilRaw = examenesPorPerfilPedido[snapshotKey];
                    const qPerfil = buscarExamen.trim().toLowerCase();
                    const tituloBase = p.perfil_nombre || p.nombre || `Perfil #${p.perfil_id}`;
                    const examenesDelPerfil = examenesDelPerfilRaw?.filter(
                      (ex) =>
                        !qPerfil ||
                        nombreExamenLegible({ examen_nombre: ex.nombre_examen }, ex.examen_id)
                          .toLowerCase()
                          .includes(qPerfil) ||
                        tituloBase.toLowerCase().includes(qPerfil)
                    );
                    if (
                      qPerfil &&
                      examenesDelPerfilRaw &&
                      examenesDelPerfilRaw.length > 0 &&
                      (!examenesDelPerfil || examenesDelPerfil.length === 0)
                    ) {
                      return null;
                    }
                    const titulo = esComplementaria ? `Perfil nuevo · ${tituloBase}` : tituloBase;
                    const codigosPedido = codigosDesdeItemCotizacion(p);
                    const precioPerfilPedido = getPrecioPerfilCliente(
                      Number(p.perfil_id),
                      (p.tipo_emo as TipoEmo | null) ?? null,
                      p.id,
                      codigosPedido
                    );
                    const subtotalUnitario =
                      cotizacionClienteOcultarExamenesPerfil
                        ? precioPerfilPedido
                        : examenesDelPerfil && examenesDelPerfil.length > 0
                          ? getSubtotalUnitarioPerfilPedido(p.id, snapshotKey)
                          : Number(preciosEditados[p.id] ?? p.precio_base);
                    const subtotalPerfil = subtotalUnitario * Number(p.cantidad || 1);
                    return (
                      <React.Fragment key={groupKey}>
                        {renderGrupoCard({
                          groupKey,
                          tipo: 'perfil',
                          titulo,
                          accent: primaryColor,
                          icon: 'albums-outline',
                          tipoEmo: (p.tipo_emo as TipoEmo | null) ?? null,
                          cantidad: examenesDelPerfil?.length ?? p.cantidad,
                          subtotal: subtotalPerfil,
                          vinculado: Number(p.perfil_id) > 0,
                          condicionesCodigos: codigosPedido,
                          ocultarDetalleExamenes: cotizacionClienteOcultarExamenesPerfil,
                          metaCantidadTexto: cotizacionClienteOcultarExamenesPerfil
                            ? `${p.cantidad} trabajador${p.cantidad === 1 ? '' : 'es'}`
                            : `${examenesDelPerfil?.length ?? 0} exám.`,
                          onRename: () => {
                            setRenombrarPedidoModal({
                              pedidoItemId: p.id,
                              nombre: tituloBase,
                            });
                          },
                          onEditCondiciones: () => setCondicionesPedidoItemId(p.id),
                          onRemoveAll: () => {
                            Alert.alert(
                              'Eliminar perfil',
                              `¿Quitar «${tituloBase}» de esta cotización? El catálogo no cambia.`,
                              [
                                { text: 'Cancelar', style: 'cancel' },
                                {
                                  text: 'Eliminar',
                                  style: 'destructive',
                                  onPress: () => {
                                    setPedidoDesdeApi((prev) => {
                                      if (!prev) return prev;
                                      return {
                                        ...prev,
                                        examenes: prev.examenes.filter((e) => e.id !== p.id),
                                      };
                                    });
                                  },
                                },
                              ]
                            );
                          },
                          onAddExamen: () => {
                            setAgregarExamenAGrupo({
                              indices: [],
                              perfilOrigenId: Number(p.perfil_id) || null,
                              perfilOrigenNombre: tituloBase,
                              perfilOrigenTipoEmo: (p.tipo_emo as TipoEmo | null) ?? null,
                              localPerfilKey: null,
                              omitirExamenIds: (examenesDelPerfil ?? []).map((ex) =>
                                Number(ex.examen_id)
                              ),
                            });
                          },
                          children: cotizacionClienteOcultarExamenesPerfil ? (
                            renderPrecioPerfilClienteRow({
                              perfilId: Number(p.perfil_id),
                              tipoEmo: (p.tipo_emo as TipoEmo | null) ?? null,
                              pedidoItemId: p.id,
                              cantidadTrabajadores: Number(p.cantidad) || 1,
                              accent: primaryColor,
                              codigos: codigosPedido,
                            })
                          ) : examenesDelPerfil === undefined ? (
                            <View style={{ paddingVertical: 12, alignItems: 'center' }}>
                              <ActivityIndicator size="small" color={primaryColor} />
                            </View>
                          ) : examenesDelPerfil.length > 0 ? (
                            <View style={styles.propExamenesList}>
                              {examenesDelPerfil.map((ex) => {
                                const precioExamen = getPrecioGlobalPorExamenId(ex.examen_id);
                                const ok = Number(ex.examen_id) > 0;
                                return (
                                  <View
                                    key={`perfil-${p.id}-ex-${ex.examen_id}`}
                                    style={styles.propExamenRow}
                                  >
                                    <Ionicons
                                      name={ok ? 'checkmark-circle' : 'alert-circle'}
                                      size={15}
                                      color={ok ? '#16a34a' : '#d97706'}
                                      style={styles.propExamenIcon}
                                    />
                                    <View style={styles.propExamenMain}>
                                      <ThemedText style={styles.propExamenTxt} numberOfLines={2}>
                                        {nombreExamenLegible(
                                          { examen_nombre: ex.nombre_examen },
                                          ex.examen_id
                                        )}
                                      </ThemedText>
                                    </View>
                                    <View style={styles.propExamenTrailing}>
                                      {puedeEditarPrecios ? (
                                        <View
                                          style={[
                                            styles.propPrecioBox,
                                            {
                                              borderColor: borderSoft,
                                              backgroundColor: inputSurfaceColor,
                                              width: 96,
                                            },
                                          ]}
                                        >
                                          <ThemedText
                                            style={[styles.propPrecioPrefix, { color: mutedText }]}
                                          >
                                            S/
                                          </ThemedText>
                                          <TextInput
                                            style={[styles.propPrecioInput, { color: textColor }]}
                                            keyboardType="decimal-pad"
                                            value={
                                              precioRawPorExamenId[ex.examen_id] ??
                                              String(precioExamen)
                                            }
                                            onChangeText={(t) =>
                                              handlePrecioExamenGlobalChange(ex.examen_id, t)
                                            }
                                          />
                                        </View>
                                      ) : (
                                        <ThemedText style={styles.propExamenPrecioReadonly}>
                                          S/ {Number(precioExamen).toFixed(2)}
                                        </ThemedText>
                                      )}
                                    </View>
                                  </View>
                                );
                              })}
                            </View>
                          ) : (
                            <ThemedText style={[styles.propEmptyExamenes, { color: mutedText }]}>
                              Sin exámenes aún.
                            </ThemedText>
                          ),
                        })}
                      </React.Fragment>
                    );
                  })}

                  {gruposPerfiles.length > 0 ? (
                    <View style={styles.propSeccionHeader}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.propSeccionTitleRow}>
                          <ThemedText style={[styles.propSeccionTitle, { color: textColor }]}>
                            Perfiles
                          </ThemedText>
                          <View
                            style={[
                              styles.propSeccionCount,
                              { backgroundColor: `${primaryColor}14` },
                            ]}
                          >
                            <ThemedText
                              style={[styles.propSeccionCountTxt, { color: primaryColor }]}
                            >
                              {gruposPerfiles.filter((g) => g.indices.some(extraPasaFiltro)).length}
                            </ThemedText>
                          </View>
                        </View>
                        <ThemedText style={[styles.propSeccionHelp, { color: mutedText }]}>
                          Crea uno nuevo o agrégalo desde el catálogo.
                        </ThemedText>
                      </View>
                    </View>
                  ) : null}

                  {gruposPerfiles.map((g) => {
                    const indicesVisibles = g.indices.filter(extraPasaFiltro);
                    if (indicesVisibles.length === 0) return null;
                    const indicesExamenes = indicesVisibles.filter((i) => {
                      const it = itemsExtra[i];
                      if (!it) return false;
                      const t = String(it.tipo_item || '').toUpperCase();
                      // Solo exámenes reales del catálogo (con id). El shell PERFIL no cuenta.
                      return t === 'EXAMEN' && it.examen_id != null && Number(it.examen_id) > 0;
                    });
                    const trabajadores =
                      Math.max(
                        ...indicesVisibles.map((i) => Number(itemsExtra[i].cantidad) || 1),
                        0
                      ) || 1;
                    const precioPerfilUnit =
                      g.perfilId != null
                        ? getPrecioPerfilCliente(g.perfilId, g.tipoEmo)
                        : 0;
                    const subtotal = cotizacionClienteOcultarExamenesPerfil && g.perfilId != null
                      ? precioPerfilUnit * trabajadores
                      : indicesExamenes.reduce(
                          (acc, i) =>
                            acc +
                            Number(itemsExtra[i].precio_final || 0) * Number(itemsExtra[i].cantidad || 1),
                          0
                        );
                    const nExamenes = indicesExamenes.length;
                    const first = itemsExtra[g.indices[0]];
                    const omitIds = indicesExamenes
                      .map((i) => Number(itemsExtra[i]?.examen_id))
                      .filter((id) => Number.isFinite(id) && id > 0);
                    return (
                      <React.Fragment key={g.key}>
                        {renderGrupoCard({
                          groupKey: g.key,
                          tipo: g.tipo === 'perfil-uni' ? 'perfil-uni' : 'perfil',
                          titulo: esComplementaria ? `Perfil adicional · ${g.nombre}` : g.nombre,
                          accent: primaryColor,
                          icon: 'albums-outline',
                          tipoEmo: g.tipoEmo,
                          cantidad: cotizacionClienteOcultarExamenesPerfil
                            ? trabajadores
                            : nExamenes,
                          subtotal,
                          vinculado:
                            g.tipo === 'perfil-uni'
                              ? Number(first?.perfil_id) > 0
                              : g.perfilId != null && g.perfilId > 0,
                          condicionesCodigos: (() => {
                            if (!first) return [];
                            if (first.tipo_item === 'PERFIL') {
                              return codigosDesdeItemCotizacion(first);
                            }
                            return (
                              first.perfil_origen_condiciones?.codigos ??
                              codigosDesdeItemCotizacion(first)
                            );
                          })(),
                          ocultarDetalleExamenes:
                            cotizacionClienteOcultarExamenesPerfil &&
                            g.tipo !== 'perfil-uni' &&
                            g.perfilId != null,
                          metaCantidadTexto:
                            cotizacionClienteOcultarExamenesPerfil && g.perfilId != null
                              ? `${trabajadores} trabajador${trabajadores === 1 ? '' : 'es'}`
                              : `${nExamenes} exám.`,
                          onRename: () => {
                            setRenombrarExtraModal({
                              indices: g.indices,
                              nombre: g.nombre,
                              kind: g.tipo === 'perfil-uni' ? 'perfil-uni' : 'perfil',
                            });
                          },
                          onEditCondiciones: () => {
                            const value =
                              first?.tipo_item === 'PERFIL'
                                ? normalizarCondicionesItem(first.condiciones)
                                : normalizarCondicionesItem(
                                    first?.perfil_origen_condiciones ?? {
                                      codigos: [],
                                      nota: null,
                                    }
                                  );
                            setCondicionesExtraGroup({
                              indices: g.indices,
                              nombre: g.nombre,
                              tipoEmo: g.tipoEmo,
                              value,
                            });
                          },
                          onAddExamen: () => {
                            const localKey =
                              g.indices
                                .map((i) => itemsExtra[i])
                                .find((it) => it?.local_perfil_key || it?.perfil_origen_local_key)
                                ?.local_perfil_key ||
                              g.indices
                                .map((i) => itemsExtra[i])
                                .find((it) => it?.perfil_origen_local_key)
                                ?.perfil_origen_local_key ||
                              null;
                            setAgregarExamenAGrupo({
                              indices: g.indices,
                              perfilOrigenId:
                                g.tipo === 'perfil-uni'
                                  ? first?.perfil_id ?? null
                                  : g.perfilId,
                              perfilOrigenNombre: g.nombre,
                              perfilOrigenTipoEmo: g.tipoEmo,
                              localPerfilKey: localKey,
                              omitirExamenIds: omitIds,
                            });
                          },
                          onRemoveAll: () => {
                            Alert.alert(
                              'Eliminar perfil',
                              `¿Quitar «${g.nombre}» de esta cotización? El catálogo no cambia.`,
                              [
                                { text: 'Cancelar', style: 'cancel' },
                                {
                                  text: 'Eliminar',
                                  style: 'destructive',
                                  onPress: () => {
                                    const ids = new Set(g.indices);
                                    setItemsExtra((prev) =>
                                      prev.filter((_, i) => !ids.has(i))
                                    );
                                  },
                                },
                              ]
                            );
                          },
                          children:
                            cotizacionClienteOcultarExamenesPerfil && g.perfilId != null ? (
                              renderPrecioPerfilClienteRow({
                                perfilId: g.perfilId,
                                tipoEmo: g.tipoEmo,
                                cantidadTrabajadores: trabajadores,
                                accent: primaryColor,
                              })
                            ) : nExamenes === 0 ? (
                              <ThemedText
                                style={[styles.propEmptyExamenes, { color: mutedText }]}
                              >
                                Sin exámenes aún.
                              </ThemedText>
                            ) : (
                              <View style={styles.propExamenesList}>
                                {indicesExamenes.map((idx) => renderPropExamenExtra(idx))}
                              </View>
                            ),
                        })}
                      </React.Fragment>
                    );
                  })}

                  {!ocultarGrupoSueltos && cantidadAdicionales > 0 && (
                    <React.Fragment key="grupo-sueltos">
                      {renderGrupoCard({
                        groupKey: 'sueltos',
                        tipo: 'sueltos',
                        titulo: esComplementaria ? 'Exámenes adicionales' : 'Exámenes adicionales',
                        accent: COLOR_ADICIONAL,
                        icon: 'flask-outline',
                        cantidad: cantidadAdicionales,
                        subtotal: subtotalAdicionales,
                        children: (
                          <>
                            {examenesPedidoAdicionales.map((e) =>
                              renderPedidoRow(e, { esAdicional: true })
                            )}
                            {indicesSueltosFiltrados.map((idx) =>
                              renderExtraRow(idx, COLOR_ADICIONAL, true)
                            )}
                          </>
                        ),
                      })}
                    </React.Fragment>
                  )}
                </View>
              );
            })())}

            {mostrarSeccionVendedor && (
              <View
                style={[
                  styles.totalCard,
                  {
                    borderColor: headerAccent + '30',
                    backgroundColor: headerAccent + '0c',
                  },
                ]}
              >
                <View style={[styles.totalCardIcon, { backgroundColor: headerAccent }]}>
                  <Ionicons name="cash-outline" size={20} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.totalCardLabel}>
                    {esComplementaria ? 'Total complementaria' : 'Total de la cotización'}
                  </ThemedText>
                </View>
                <ThemedText style={[styles.totalCardValue, { color: headerAccent }]}>
                  S/ {totalCotizacion.toFixed(2)}
                </ThemedText>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {mostrarPanelCotizacion && (() => {
        const hayItems = buildItems().length > 0 || itemsExtra.length > 0;
        const esPlantillaSinPedido = !pedido && !desdeCliente && !esRevisionManager;
        const procesando = esRevisionManager
          ? guardandoRevisionManager
          : enviandoAlCliente || enviandoAlManager || guardandoPlantilla;
        const requiereManager = !desdeCliente && !esRevisionManager && !!pedido && requiereAprobacionManager;

        if (esRevisionManager) {
          return (
            <View
              style={[
                styles.footer,
                { borderTopColor: headerAccent + '15', backgroundColor: cardBackground },
              ]}
            >
              {!yaAprobadaRevision ? (
                <View
                  style={[
                    styles.aprobacionManagerCard,
                    { backgroundColor: headerAccent + '0c', borderColor: headerAccent + '35' },
                  ]}
                >
                  <View style={styles.aprobacionManagerHeader}>
                    <View
                      style={[styles.aprobacionManagerIcon, { backgroundColor: headerAccent + '18' }]}
                    >
                      <Ionicons name="create-outline" size={18} color={headerAccent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={[styles.aprobacionManagerTitle, { color: textColor }]}>
                        Notas de revisión (opcional)
                      </ThemedText>
                      <ThemedText style={[styles.aprobacionManagerSub, { color: mutedText }]}>
                        Comentarios internos sobre los ajustes de precio realizados.
                      </ThemedText>
                    </View>
                  </View>
                  <TextInput
                    style={[
                      styles.aprobacionManagerInput,
                      {
                        borderColor: headerAccent + '35',
                        backgroundColor: inputSurfaceColor,
                        color: textColor as string,
                      },
                    ]}
                    placeholder="Ej: descuento acordado, precios alineados a convenio…"
                    placeholderTextColor={(mutedText as string) + 'cc'}
                    value={notasManager}
                    onChangeText={setNotasManager}
                    multiline
                    numberOfLines={2}
                  />
                </View>
              ) : null}

              <View style={styles.footerActions}>
                <TouchableOpacity
                  style={[styles.btnGhost, { borderColor: borderSoft }]}
                  onPress={handleCancelar}
                  accessibilityLabel="Volver a bandeja"
                  disabled={procesando}
                >
                  <Ionicons name="close-outline" size={20} color={mutedText as string} />
                </TouchableOpacity>
                {!yaAprobadaRevision ? (
                  <>
                    <TouchableOpacity
                      style={[
                        styles.btnSecondary,
                        { borderColor: headerAccent + '55' },
                        (!hayItems || procesando) && { opacity: 0.5 },
                      ]}
                      onPress={() => guardarRevisionManager(false)}
                      disabled={!hayItems || procesando}
                    >
                      {procesando ? (
                        <ActivityIndicator size="small" color={headerAccent} />
                      ) : (
                        <>
                          <Ionicons name="save-outline" size={18} color={headerAccent} />
                          <ThemedText style={[styles.btnSecondaryText, { color: headerAccent }]}>
                            Guardar cambios
                          </ThemedText>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.btnPrimary,
                        { backgroundColor: headerAccent },
                        (!hayItems || procesando) && { opacity: 0.6 },
                      ]}
                      onPress={() => setConfirmarAprobarManagerVisible(true)}
                      disabled={!hayItems || procesando}
                    >
                      <Ionicons name="checkmark-circle" size={18} color="#fff" />
                      <ThemedText style={styles.btnPrimaryText}>Aprobar cotización</ThemedText>
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>
            </View>
          );
        }

        return (
          <View
            style={[
              styles.footer,
              { borderTopColor: primaryColor + '15', backgroundColor: cardBackground },
            ]}
          >
            {requiereManager ? (
              <View style={[styles.aprobacionManagerCard, { backgroundColor: '#fff7ed', borderColor: '#fdba74' }]}>
                <View style={styles.aprobacionManagerHeader}>
                  <View style={[styles.aprobacionManagerIcon, { backgroundColor: '#f9731620' }]}>
                    <Ionicons name="shield-checkmark-outline" size={18} color="#c2410c" />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={[styles.aprobacionManagerTitle, { color: '#9a3412' }]}>
                      Esta cotización necesita aprobación del manager
                    </ThemedText>
                    <ThemedText style={[styles.aprobacionManagerSub, { color: '#9a3412' }]}>
                      Hay precios que varían más del 20% respecto al precio base. El manager la recibirá por WhatsApp para aprobar o rechazar.
                    </ThemedText>
                  </View>
                </View>
                <TextInput
                  style={[styles.aprobacionManagerInput, { borderColor: '#fdba7488', backgroundColor: inputSurfaceColor, color: textColor as string }]}
                  placeholder="Notas al manager (opcional, ej: descuento acordado con el cliente)"
                  placeholderTextColor={(mutedText as string) + 'cc'}
                  value={notasAlManager}
                  onChangeText={setNotasAlManager}
                  multiline
                  numberOfLines={2}
                />
              </View>
            ) : null}

            <View style={styles.footerActions}>
              {desdeNuevoPedido && desdeCliente ? (
                <TouchableOpacity
                  style={[
                    styles.btnPrimary,
                    styles.btnPrimaryFull,
                    { backgroundColor: headerAccent },
                    (vinculandoAlPedido || !hayItems || procesando) && { opacity: 0.6 },
                  ]}
                  onPress={handleVincularAlPedido}
                  disabled={vinculandoAlPedido || !hayItems || procesando}
                  activeOpacity={0.9}
                >
                  {vinculandoAlPedido ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="link-outline" size={20} color="#fff" />
                      <ThemedText style={styles.btnPrimaryText}>Vincular al pedido</ThemedText>
                    </>
                  )}
                </TouchableOpacity>
              ) : (
                <>
                  <TouchableOpacity
                    style={[styles.btnGhost, { borderColor: borderSoft }]}
                    onPress={handleCancelar}
                    accessibilityLabel="Cancelar"
                    disabled={procesando}
                  >
                    <Ionicons name="close-outline" size={20} color={mutedText as string} />
                  </TouchableOpacity>
                  {esPlantillaSinPedido ? (
                    <TouchableOpacity
                      style={[
                        styles.btnPrimary,
                        styles.btnPrimaryFull,
                        { backgroundColor: primaryColor },
                        (!hayItems || procesando) && { opacity: 0.6 },
                      ]}
                      onPress={abrirModalNombrePlantilla}
                      disabled={!hayItems || procesando}
                    >
                      {guardandoPlantilla ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="folder-open-outline" size={18} color="#fff" />
                          <ThemedText style={styles.btnPrimaryText}>Guardar en Propuestas</ThemedText>
                        </>
                      )}
                    </TouchableOpacity>
                  ) : (
                    <>
                      <TouchableOpacity
                        style={[
                          styles.btnSecondary,
                          { borderColor: primaryColor + '55' },
                          (!hayItems || procesando) && { opacity: 0.5 },
                        ]}
                        onPress={handleGuardarCambios}
                        disabled={!hayItems || procesando}
                      >
                        <Ionicons name="save-outline" size={18} color={primaryColor} />
                        <ThemedText style={[styles.btnSecondaryText, { color: primaryColor }]}>
                          Guardar borrador
                        </ThemedText>
                      </TouchableOpacity>
                      {!desdeCliente ? (
                        <TouchableOpacity
                          style={[
                            styles.btnPrimary,
                            { backgroundColor: requiereManager ? '#c2410c' : primaryColor },
                            (!hayItems || procesando) && { opacity: 0.6 },
                          ]}
                          onPress={requiereManager ? handleEnviarAlManager : handleEnviarAlCliente}
                          disabled={!hayItems || procesando}
                        >
                          {procesando ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <>
                              <Ionicons
                                name={requiereManager ? 'shield-checkmark' : 'send'}
                                size={18}
                                color="#fff"
                              />
                              <ThemedText
                                style={styles.btnPrimaryText}
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.8}
                              >
                                {requiereManager ? 'Enviar al manager' : 'Enviar al cliente'}
                              </ThemedText>
                            </>
                          )}
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[
                            styles.btnPrimary,
                            { backgroundColor: headerAccent },
                            (!hayItems || procesando) && { opacity: 0.6 },
                          ]}
                          onPress={handleGuardarCambios}
                          disabled={!hayItems || procesando}
                        >
                          {procesando ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <>
                              <Ionicons name="save-outline" size={18} color="#fff" />
                              <ThemedText style={styles.btnPrimaryText}>Guardar borrador</ThemedText>
                            </>
                          )}
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </>
              )}
            </View>
          </View>
        );
      })()}
      </View>

      <Modal
        visible={nombrePlantillaModal}
        transparent
        animationType="fade"
        onRequestClose={() => (guardandoPlantilla ? null : setNombrePlantillaModal(false))}
      >
        <Pressable
          style={styles.alertOverlay}
          onPress={() => (guardandoPlantilla ? null : setNombrePlantillaModal(false))}
        >
          <Pressable
            style={[
              styles.alertBox,
              { backgroundColor: cardBackground, borderColor: primaryColor + '40' },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={[styles.alertTitle, { color: primaryColor }]}>
              Nombre de la propuesta
            </ThemedText>
            <ThemedText style={[styles.alertText, { color: textColor }]}>
              Asigna un nombre para reconocer esta propuesta en el listado de Propuestas.
            </ThemedText>
            <TextInput
              value={nombrePlantillaInput}
              onChangeText={setNombrePlantillaInput}
              placeholder="Ej: Cotización Minera XYZ — Julio"
              placeholderTextColor={mutedText as string}
              autoFocus
              editable={!guardandoPlantilla}
              maxLength={120}
              style={{
                borderWidth: 1,
                borderColor: borderSoft,
                borderRadius: 10,
                paddingHorizontal: 12,
                paddingVertical: Platform.OS === 'web' ? 10 : 8,
                fontSize: 14,
                color: textColor,
                marginTop: 10,
                marginBottom: 4,
              }}
              returnKeyType="done"
              onSubmitEditing={() => handleGuardarComoPlantilla()}
            />
            <View style={styles.alertActions}>
              <Pressable
                style={styles.alertBtnCancel}
                onPress={() => setNombrePlantillaModal(false)}
                disabled={guardandoPlantilla}
              >
                <ThemedText style={{ color: primaryColor, fontWeight: '600' }}>
                  Cancelar
                </ThemedText>
              </Pressable>
              <Pressable
                style={[
                  styles.alertBtnOk,
                  { backgroundColor: primaryColor },
                  (guardandoPlantilla || nombrePlantillaInput.trim().length < 2) && {
                    opacity: 0.6,
                  },
                ]}
                onPress={() => handleGuardarComoPlantilla()}
                disabled={guardandoPlantilla || nombrePlantillaInput.trim().length < 2}
              >
                {guardandoPlantilla ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={{ color: '#fff', fontWeight: '700' }}>Guardar</ThemedText>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <EmpresaPickerModal
        visible={empresaSoloPickerOpen}
        currentEmpresaId={empresaElegida?.id ?? null}
        title="Elegir empresa"
        subtitulo="La cotización se vinculará a esta empresa. El pedido se puede asignar después desde Propuestas."
        onClose={() => setEmpresaSoloPickerOpen(false)}
        onSelect={(empresa) => {
          setEmpresaElegida(empresa);
          // Preservamos la sede ya seleccionada (o la primera activa por
          // defecto) para que los precios del catálogo se resuelvan de
          // inmediato al agregar exámenes / perfiles.
          if (sedeElegidaId == null) {
            const primera = sedesLista.find((s) => s.activa) ?? sedesLista[0];
            if (primera) setSedeElegidaId(primera.id);
          }
          setPanelSetup(null);
          setModoSinAsignar(true);
          setPedidoSeleccionado(null);
          setEmpresaSoloPickerOpen(false);
        }}
      />

      <PedidoPickerModal
        visible={pedidoPickerOpen}
        pedidos={pedidosSinCotizacion.map((p) => ({
          id: p.id,
          numero_pedido: p.numero_pedido,
          cliente_nombre: p.cliente_nombre,
          fecha_creacion: p.fecha_creacion,
          empresa_id: p.empresa_id ?? null,
          total_empleados: p.total_empleados ?? null,
        }))}
        excludePedidoId={pedidoSeleccionado}
        empresaId={
          pedidoDesdeApi?.empresa_id ??
          empresaElegida?.id ??
          pedidoContext?.empresa_id ??
          null
        }
        empresaNombre={
          pedidoDesdeApi?.cliente_nombre ||
          pedidoContext?.cliente_nombre ||
          empresaElegida?.razon_social ||
          null
        }
        title="Elegir otro pedido"
        subtitulo="Toca un pedido para ver el detalle. Tus ítems se conservan."
        onClose={() => setPedidoPickerOpen(false)}
        onSelect={(p) => {
          const full = pedidosSinCotizacion.find((x) => x.id === p.id);
          if (full) vincularPedido(full);
          setPedidoPickerOpen(false);
        }}
      />

      {/* Modal simple para elegir sede activa desde el context-card. */}
      <Modal
        visible={sedePickerOpen}
        animationType="fade"
        transparent
        onRequestClose={() => setSedePickerOpen(false)}
      >
        <Pressable
          style={styles.sedePickerBackdrop}
          onPress={() => setSedePickerOpen(false)}
        >
          <Pressable
            style={[
              styles.sedePickerCard,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.sedePickerHeader}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.sedePickerTitle}>Elegir sede</ThemedText>
                <ThemedText style={[styles.sedePickerHelp, { color: mutedText }]}>
                  Define qué tarifa del catálogo se aplica al agregar exámenes o perfiles a la cotización.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setSedePickerOpen(false)}
                hitSlop={8}
                style={[styles.sedePickerCloseBtn, { backgroundColor: borderSoft }]}
                accessibilityLabel="Cerrar"
              >
                <Ionicons name="close" size={16} color={mutedText as string} />
              </TouchableOpacity>
            </View>

            <View style={{ gap: 8, marginTop: 4 }}>
              {sedesLista.length === 0 ? (
                <ThemedText style={[styles.sedePickerEmpty, { color: mutedText }]}>
                  Cargando sedes…
                </ThemedText>
              ) : (
                sedesLista.map((s) => {
                  const on = sedeElegidaId === s.id;
                  const nombreUi = nombreSedeParaUi(s.nombre) || s.nombre;
                  return (
                    <TouchableOpacity
                      key={s.id}
                      onPress={() => {
                        setSedeElegidaId(s.id);
                        setSedePickerOpen(false);
                      }}
                      disabled={!s.activa}
                      style={[
                        styles.sedePickerOption,
                        {
                          borderColor: on ? primaryColor + '80' : borderSoft,
                          backgroundColor: on ? primaryColor + '10' : (cardBackground as string),
                          opacity: s.activa ? 1 : 0.5,
                        },
                      ]}
                      activeOpacity={0.78}
                    >
                      <View
                        style={[
                          styles.sedePickerOptionIcon,
                          { backgroundColor: primaryColor + '15' },
                        ]}
                      >
                        <Ionicons name="location" size={16} color={primaryColor} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <ThemedText style={styles.sedePickerOptionName} numberOfLines={1}>
                          {nombreUi}
                        </ThemedText>
                        <ThemedText
                          style={[styles.sedePickerOptionMeta, { color: mutedText }]}
                        >
                          {s.activa ? 'Sede activa' : 'Sede inactiva'}
                        </ThemedText>
                      </View>
                      {on ? (
                        <Ionicons name="checkmark-circle" size={18} color={primaryColor} />
                      ) : (
                        <Ionicons
                          name="chevron-forward"
                          size={14}
                          color={mutedText as string}
                        />
                      )}
                    </TouchableOpacity>
                  );
                })
              )}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={confirmarAprobarManagerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmarAprobarManagerVisible(false)}
      >
        <Pressable
          style={styles.alertOverlay}
          onPress={() => setConfirmarAprobarManagerVisible(false)}
        >
          <Pressable
            style={[
              styles.alertBox,
              { backgroundColor: cardBackground, borderColor: headerAccent + '40' },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={[styles.alertTitle, { color: headerAccent }]}>
              Confirmar aprobación
            </ThemedText>
            <ThemedText style={[styles.alertText, { color: textColor }]}>
              ¿Está seguro de que desea aprobar esta cotización? Quedará lista para enviar al
              cliente.
            </ThemedText>
            <View style={styles.alertActions}>
              <Pressable
                style={styles.alertBtnCancel}
                onPress={() => setConfirmarAprobarManagerVisible(false)}
              >
                <ThemedText style={{ color: headerAccent, fontWeight: '600' }}>Cancelar</ThemedText>
              </Pressable>
              <Pressable
                style={[styles.alertBtnOk, { backgroundColor: headerAccent }]}
                onPress={() => guardarRevisionManager(true)}
                disabled={guardandoRevisionManager}
              >
                {guardandoRevisionManager ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={{ color: '#fff', fontWeight: '700' }}>Aprobar</ThemedText>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={resultadoImportPrecios != null}
        transparent
        animationType="fade"
        onRequestClose={() => setResultadoImportPrecios(null)}
      >
        <Pressable style={styles.alertOverlay} onPress={() => setResultadoImportPrecios(null)}>
          <Pressable
            style={[
              styles.importResultBox,
              { backgroundColor: cardBackground, borderColor: primaryColor + '30' },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View
              style={[
                styles.importResultIcon,
                {
                  backgroundColor:
                    (resultadoImportPrecios?.actualizados.length ?? 0) > 0
                      ? primaryColor + '18'
                      : '#f59e0b18',
                },
              ]}
            >
              <Ionicons
                name={
                  (resultadoImportPrecios?.actualizados.length ?? 0) > 0
                    ? 'checkmark-done-circle'
                    : 'alert-circle-outline'
                }
                size={36}
                color={
                  (resultadoImportPrecios?.actualizados.length ?? 0) > 0 ? primaryColor : '#b45309'
                }
              />
            </View>
            <ThemedText style={styles.importResultTitle}>
              {resultadoImportPrecios?.totalDetectados === 0
                ? 'Sin precios en el archivo'
                : 'Precios importados'}
            </ThemedText>
            <ThemedText style={[styles.importResultSubtitle, { opacity: 0.8 }]} numberOfLines={2}>
              {resultadoImportPrecios?.fileName}
            </ThemedText>
            <View style={styles.importResultStatsRow}>
              <View
                style={[
                  styles.importResultStat,
                  { borderColor: primaryColor + '30', backgroundColor: primaryColor + '0c' },
                ]}
              >
                <ThemedText style={[styles.importResultStatValue, { color: primaryColor }]}>
                  {resultadoImportPrecios?.actualizados.length ?? 0}
                </ThemedText>
                <ThemedText style={styles.importResultStatLabel}>Aplicados</ThemedText>
              </View>
              <View
                style={[
                  styles.importResultStat,
                  { borderColor: '#b4530930', backgroundColor: '#b453090c' },
                ]}
              >
                <ThemedText style={[styles.importResultStatValue, { color: '#b45309' }]}>
                  {resultadoImportPrecios?.noEncontrados.length ?? 0}
                </ThemedText>
                <ThemedText style={styles.importResultStatLabel}>Sin coincidencia</ThemedText>
              </View>
              <View
                style={[
                  styles.importResultStat,
                  { borderColor: primaryColor + '20', backgroundColor: 'transparent' },
                ]}
              >
                <ThemedText style={styles.importResultStatValue}>
                  {resultadoImportPrecios?.totalDetectados ?? 0}
                </ThemedText>
                <ThemedText style={styles.importResultStatLabel}>En archivo</ThemedText>
              </View>
            </View>

            {resultadoImportPrecios && resultadoImportPrecios.actualizados.length > 0 && (
              <ScrollView style={styles.importResultList} nestedScrollEnabled>
                {resultadoImportPrecios.actualizados.slice(0, 12).map((r, idx) => (
                  <View
                    key={`ok-${idx}`}
                    style={[styles.importResultRow, { borderBottomColor: primaryColor + '15' }]}
                  >
                    <Ionicons name="checkmark-circle" size={16} color={primaryColor} />
                    <ThemedText style={styles.importResultRowName} numberOfLines={1}>
                      {r.matchedNombre}
                    </ThemedText>
                    <ThemedText style={[styles.importResultRowPrice, { color: primaryColor }]}>
                      S/ {r.precio.toFixed(2)}
                    </ThemedText>
                  </View>
                ))}
                {resultadoImportPrecios.actualizados.length > 12 && (
                  <ThemedText style={styles.importResultMore}>
                    +{resultadoImportPrecios.actualizados.length - 12} más
                  </ThemedText>
                )}
              </ScrollView>
            )}

            {resultadoImportPrecios && resultadoImportPrecios.noEncontrados.length > 0 && (
              <View style={[styles.importResultNote, { borderColor: '#b4530930' }]}>
                <Ionicons name="information-circle-outline" size={16} color="#b45309" />
                <ThemedText style={[styles.importResultNoteText, { color: '#b45309' }]}>
                  {resultadoImportPrecios.noEncontrados.length} línea(s) del archivo no coincidieron con ningún
                  ítem de esta cotización. Puedes agregar exámenes/perfiles extra y volver a importar.
                </ThemedText>
              </View>
            )}

            <TouchableOpacity
              style={[styles.importResultBtn, { backgroundColor: primaryColor }]}
              onPress={() => setResultadoImportPrecios(null)}
              activeOpacity={0.85}
            >
              <ThemedText style={styles.importResultBtnText}>Entendido</ThemedText>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={renombrarExtraModal != null || renombrarPedidoModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setRenombrarExtraModal(null);
          setRenombrarPedidoModal(null);
        }}
      >
        <Pressable
          style={styles.perfilChooserBackdrop}
          onPress={() => {
            setRenombrarExtraModal(null);
            setRenombrarPedidoModal(null);
          }}
        >
          <Pressable
            style={[
              styles.perfilChooserCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.perfilChooserHeader}>
              <View style={[styles.perfilChooserHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="create-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.perfilChooserTitle, { color: textColor }]}>
                  Renombrar perfil
                </ThemedText>
                <ThemedText style={[styles.perfilChooserHelp, { color: mutedText }]}>
                  Cambia el nombre con el que aparecerá en la cotización.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setRenombrarExtraModal(null);
                  setRenombrarPedidoModal(null);
                }}
                hitSlop={8}
                style={[styles.perfilChooserClose, { backgroundColor: inputSurfaceColor }]}
              >
                <Ionicons name="close" size={18} color={mutedText as string} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.perfilNuevoInput,
                { borderColor: borderSoft, color: textColor, backgroundColor: inputSurfaceColor },
              ]}
              value={renombrarExtraModal?.nombre ?? renombrarPedidoModal?.nombre ?? ''}
              onChangeText={(t) => {
                setRenombrarExtraModal((prev) => (prev ? { ...prev, nombre: t } : prev));
                setRenombrarPedidoModal((prev) => (prev ? { ...prev, nombre: t } : prev));
              }}
              placeholder="Nombre del perfil"
              placeholderTextColor={(mutedText as string) + '99'}
              autoFocus
              onSubmitEditing={() => {
                const limpio = (
                  renombrarExtraModal?.nombre ??
                  renombrarPedidoModal?.nombre ??
                  ''
                ).trim();
                if (!limpio) {
                  Alert.alert('Nombre requerido', 'Escribe un nombre para el perfil.');
                  return;
                }
                if (renombrarPedidoModal) {
                  const id = renombrarPedidoModal.pedidoItemId;
                  setPedidoDesdeApi((prev) => {
                    if (!prev) return prev;
                    return {
                      ...prev,
                      examenes: prev.examenes.map((e) =>
                        e.id === id ? { ...e, nombre: limpio, perfil_nombre: limpio } : e
                      ),
                    };
                  });
                  setRenombrarPedidoModal(null);
                  return;
                }
                if (!renombrarExtraModal) return;
                const ids = new Set(renombrarExtraModal.indices);
                const kind = renombrarExtraModal.kind;
                setItemsExtra((prev) =>
                  prev.map((it, i) => {
                    if (!ids.has(i)) return it;
                    if (kind === 'perfil-uni' || it.tipo_item === 'PERFIL') {
                      return { ...it, nombre: limpio };
                    }
                    return { ...it, perfil_origen_nombre: limpio };
                  })
                );
                setRenombrarExtraModal(null);
              }}
            />
            <View style={styles.perfilNuevoActions}>
              <TouchableOpacity
                onPress={() => {
                  setRenombrarExtraModal(null);
                  setRenombrarPedidoModal(null);
                }}
                style={[styles.perfilNuevoBtnOutline, { borderColor: borderSoft }]}
              >
                <ThemedText style={[styles.perfilNuevoBtnOutlineTxt, { color: mutedText }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const limpio = (
                    renombrarExtraModal?.nombre ??
                    renombrarPedidoModal?.nombre ??
                    ''
                  ).trim();
                  if (!limpio) {
                    Alert.alert('Nombre requerido', 'Escribe un nombre para el perfil.');
                    return;
                  }
                  if (renombrarPedidoModal) {
                    const id = renombrarPedidoModal.pedidoItemId;
                    setPedidoDesdeApi((prev) => {
                      if (!prev) return prev;
                      return {
                        ...prev,
                        examenes: prev.examenes.map((e) =>
                          e.id === id ? { ...e, nombre: limpio, perfil_nombre: limpio } : e
                        ),
                      };
                    });
                    setRenombrarPedidoModal(null);
                    return;
                  }
                  if (!renombrarExtraModal) return;
                  const ids = new Set(renombrarExtraModal.indices);
                  const kind = renombrarExtraModal.kind;
                  setItemsExtra((prev) =>
                    prev.map((it, i) => {
                      if (!ids.has(i)) return it;
                      if (kind === 'perfil-uni' || it.tipo_item === 'PERFIL') {
                        return { ...it, nombre: limpio };
                      }
                      return { ...it, perfil_origen_nombre: limpio };
                    })
                  );
                  setRenombrarExtraModal(null);
                }}
                style={[styles.perfilNuevoBtnPrimary, { backgroundColor: primaryColor }]}
              >
                <Ionicons name="checkmark-outline" size={15} color="#fff" />
                <ThemedText style={styles.perfilNuevoBtnPrimaryTxt}>Guardar</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <PerfilCondicionalesModal
        visible={condicionesPedidoItemId != null || condicionesExtraGroup != null}
        onClose={() => {
          setCondicionesPedidoItemId(null);
          setCondicionesExtraGroup(null);
        }}
        perfilNombre={
          condicionesExtraGroup?.nombre ||
          (pedido?.examenes ?? []).find((e) => e.id === condicionesPedidoItemId)?.nombre ||
          'Perfil'
        }
        tipoEmo={
          condicionesExtraGroup?.tipoEmo ??
          (pedido?.examenes ?? []).find((e) => e.id === condicionesPedidoItemId)?.tipo_emo ??
          null
        }
        value={
          condicionesExtraGroup?.value ??
          (pedido?.examenes ?? []).find((e) => e.id === condicionesPedidoItemId)?.condiciones ?? {
            codigos: [],
            nota: null,
          }
        }
        contexto="esta cotización"
        onSave={(next) => {
          if (condicionesExtraGroup) {
            const ids = new Set(condicionesExtraGroup.indices);
            const nextNorm = normalizarCondicionesItem(next);
            setItemsExtra((prev) =>
              prev.map((it, i) => {
                if (!ids.has(i)) return it;
                if (it.tipo_item === 'PERFIL') {
                  return { ...it, condiciones: nextNorm };
                }
                return { ...it, perfil_origen_condiciones: nextNorm };
              })
            );
            setCondicionesExtraGroup(null);
            return;
          }
          const itemId = condicionesPedidoItemId;
          if (itemId == null) return;
          const item = (pedido?.examenes ?? []).find((e) => e.id === itemId);
          if (!item?.perfil_id) return;
          const prevCodigos = codigosDesdeItemCotizacion(item);
          const nextNorm = normalizarCondicionesItem(next);

          const conflictoMismaFirma = (pedido?.examenes ?? []).find((e) => {
            if (e.id === itemId || e.tipo_item !== 'PERFIL' || !e.perfil_id) return false;
            if (Number(e.perfil_id) !== Number(item.perfil_id)) return false;
            if (String(e.tipo_emo) !== String(item.tipo_emo)) return false;
            return (
              clavePerfilEmoCot(e.perfil_id, e.tipo_emo, codigosDesdeItemCotizacion(e)) ===
              clavePerfilEmoCot(item.perfil_id, item.tipo_emo, nextNorm.codigos)
            );
          });
          if (conflictoMismaFirma) {
            Alert.alert(
              'Condicionales duplicadas',
              'Ya existe otra línea de este perfil con las mismas condicionales. Cada variante debe ser distinta.'
            );
            return;
          }

          const nombreNorm = String(item.perfil_nombre || item.nombre || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
          const mismoNombre = (pedido?.examenes ?? []).find((e) => {
            if (e.id === itemId || e.tipo_item !== 'PERFIL') return false;
            const n = String(e.perfil_nombre || e.nombre || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .replace(/\s+/g, ' ')
              .trim();
            return n === nombreNorm && n.length > 0;
          });

          const aplicarLocal = () => {
            setPedidoDesdeApi((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                examenes: prev.examenes.map((e) => {
                  if (e.id !== itemId) return e;
                  let snap = e.examenes_snapshot_json;
                  try {
                    const obj =
                      typeof snap === 'string'
                        ? JSON.parse(snap || '{}')
                        : snap && typeof snap === 'object'
                          ? { ...(snap as object) }
                          : {};
                    (obj as { condiciones?: unknown; condiciones_firma?: string }).condiciones =
                      nextNorm;
                    (obj as { condiciones_firma?: string }).condiciones_firma =
                      nextNorm.codigos.join(',');
                    snap = obj;
                  } catch {
                    snap = {
                      condiciones: nextNorm,
                      condiciones_firma: nextNorm.codigos.join(','),
                    };
                  }
                  return {
                    ...e,
                    condiciones: nextNorm,
                    condiciones_firma: nextNorm.codigos.join(','),
                    examenes_snapshot_json: snap,
                  };
                }),
              };
            });
            if (snapshotPedidoWizard && item.perfil_id && item.tipo_emo) {
              setSnapshotPedidoWizard((prev) =>
                prev
                  ? actualizarCondicionesPerfilEnSnapshot(prev, {
                      perfil_id: Number(item.perfil_id),
                      emo_tipo: String(item.tipo_emo),
                      codigosPrevios: prevCodigos,
                      condiciones: nextNorm,
                    })
                  : prev
              );
            }
            setCondicionesPedidoItemId(null);
          };

          if (mismoNombre) {
            Alert.alert(
              'Ya hay un perfil con ese nombre',
              `«${item.perfil_nombre || item.nombre}» ya aparece en este pedido/cotización. Puedes guardar esta línea como otra variante o cancelar.`,
              [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Guardar igual', onPress: aplicarLocal },
              ]
            );
            return;
          }
          aplicarLocal();
        }}
      />

      <Modal
        visible={agregarPerfilChooserOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAgregarPerfilChooserOpen(false)}
      >
        <Pressable
          style={styles.perfilChooserBackdrop}
          onPress={() => setAgregarPerfilChooserOpen(false)}
        >
          <Pressable
            style={[
              styles.perfilChooserCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.perfilChooserHeader}>
              <View style={[styles.perfilChooserHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="albums-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.perfilChooserTitle, { color: textColor }]}>
                  Agregar perfil
                </ThemedText>
                <ThemedText style={[styles.perfilChooserHelp, { color: mutedText }]}>
                  Elige cómo quieres añadirlo a esta cotización.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setAgregarPerfilChooserOpen(false)}
                hitSlop={8}
                style={[styles.perfilChooserClose, { backgroundColor: inputSurfaceColor }]}
              >
                <Ionicons name="close" size={18} color={mutedText as string} />
              </TouchableOpacity>
            </View>
            <View style={styles.perfilChooserOptions}>
              <TouchableOpacity
                onPress={() => {
                  setAgregarPerfilChooserOpen(false);
                  setAgregarPerfilModal({ nombre: '', tipo: null });
                }}
                style={[
                  styles.perfilChooserOption,
                  { borderColor: borderSoft, backgroundColor: inputSurfaceColor },
                ]}
                activeOpacity={0.75}
              >
                <View style={[styles.perfilChooserOptionIcon, { backgroundColor: `${primaryColor}14` }]}>
                  <Ionicons name="create-outline" size={20} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.perfilChooserOptionTitle, { color: textColor }]}>
                    Crear nuevo
                  </ThemedText>
                  <ThemedText style={[styles.perfilChooserOptionHelp, { color: mutedText }]}>
                    Nombre y tipo EMO; luego agregas exámenes.
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={mutedText as string} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setAgregarPerfilChooserOpen(false);
                  setAgregarDesdeCatalogoOpen(true);
                }}
                style={[
                  styles.perfilChooserOption,
                  { borderColor: borderSoft, backgroundColor: inputSurfaceColor },
                ]}
                activeOpacity={0.75}
              >
                <View style={[styles.perfilChooserOptionIcon, { backgroundColor: `${primaryColor}14` }]}>
                  <Ionicons name="library-outline" size={20} color={primaryColor} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.perfilChooserOptionTitle, { color: textColor }]}>
                    Desde catálogo
                  </ThemedText>
                  <ThemedText style={[styles.perfilChooserOptionHelp, { color: mutedText }]}>
                    Perfil ya existente en la base de datos.
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={mutedText as string} />
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={agregarPerfilModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => setAgregarPerfilModal(null)}
      >
        <Pressable
          style={styles.perfilChooserBackdrop}
          onPress={() => setAgregarPerfilModal(null)}
        >
          <Pressable
            style={[
              styles.perfilChooserCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.perfilChooserHeader}>
              <View style={[styles.perfilChooserHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="create-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.perfilChooserTitle, { color: textColor }]}>
                  Crear perfil nuevo
                </ThemedText>
                <ThemedText style={[styles.perfilChooserHelp, { color: mutedText }]}>
                  Nombre y tipo EMO. Luego agregas exámenes al perfil con el botón +.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => setAgregarPerfilModal(null)}
                hitSlop={8}
                style={[styles.perfilChooserClose, { backgroundColor: inputSurfaceColor }]}
              >
                <Ionicons name="close" size={18} color={mutedText as string} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.perfilNuevoInput,
                { borderColor: borderSoft, color: textColor, backgroundColor: inputSurfaceColor },
              ]}
              value={agregarPerfilModal?.nombre ?? ''}
              onChangeText={(t) =>
                setAgregarPerfilModal((prev) => (prev ? { ...prev, nombre: t } : prev))
              }
              placeholder="Nombre del perfil (p. ej. PERFIL ADMINISTRATIVO)"
              placeholderTextColor={(mutedText as string) + '99'}
              autoFocus
            />
            <View style={styles.perfilNuevoTipoRow}>
              <ThemedText style={[styles.perfilNuevoTipoLabel, { color: mutedText }]}>
                Tipo EMO
              </ThemedText>
              <View style={styles.perfilNuevoTipoChips}>
                {(['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as TipoEmo[]).map((t) => {
                  const selected = agregarPerfilModal?.tipo === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      onPress={() =>
                        setAgregarPerfilModal((prev) =>
                          prev ? { ...prev, tipo: prev.tipo === t ? null : t } : prev
                        )
                      }
                      style={[
                        styles.perfilNuevoTipoChip,
                        {
                          borderColor: selected ? primaryColor : borderSoft,
                          backgroundColor: selected ? `${primaryColor}14` : inputSurfaceColor,
                        },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.perfilNuevoTipoChipTxt,
                          { color: selected ? primaryColor : mutedText },
                        ]}
                      >
                        {t}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            <View style={styles.perfilNuevoActions}>
              <TouchableOpacity
                onPress={() => setAgregarPerfilModal(null)}
                style={[styles.perfilNuevoBtnOutline, { borderColor: borderSoft }]}
              >
                <ThemedText style={[styles.perfilNuevoBtnOutlineTxt, { color: mutedText }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  if (!agregarPerfilModal) return;
                  const limpio = agregarPerfilModal.nombre.trim();
                  if (!limpio) {
                    Alert.alert('Nombre requerido', 'Escribe un nombre para el nuevo perfil.');
                    return;
                  }
                  if (!agregarPerfilModal.tipo) {
                    Alert.alert(
                      'Tipo EMO requerido',
                      'Elige PREOC, ANUAL, RETIRO o VISITA.'
                    );
                    return;
                  }
                  const tipo = agregarPerfilModal.tipo;
                  const localKey = `nuevo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                  setItemsExtra((prev) => {
                    const next = [
                      ...prev,
                      {
                        tipo_item: 'PERFIL' as const,
                        perfil_id: null,
                        tipo_emo: tipo,
                        examen_id: null,
                        nombre: limpio,
                        cantidad: 1,
                        precio_base: 0,
                        precio_final: 0,
                        local_perfil_key: localKey,
                        condiciones: { codigos: [] as string[], nota: null },
                      },
                    ];
                    setGruposExpandidos((g) => ({
                      ...g,
                      [`perfil-lk-${localKey}-${tipo}-`]: true,
                    }));
                    return next;
                  });
                  setAgregarPerfilModal(null);
                  setAgregarPerfilChooserOpen(false);
                }}
                style={[styles.perfilNuevoBtnPrimary, { backgroundColor: primaryColor }]}
              >
                <Ionicons name="add-outline" size={15} color="#fff" />
                <ThemedText style={styles.perfilNuevoBtnPrimaryTxt}>Crear</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <AgregarExamenPerfilModal
        visible={agregarExamenAGrupo != null}
        onClose={() => setAgregarExamenAGrupo(null)}
        sedeId={sedeActivaIdEfectiva}
        empresaId={empresaElegida?.id ?? pedido?.empresa_id ?? null}
        title="Agregar examen al perfil"
        omitirExamenIds={
          agregarExamenAGrupo
            ? new Set(agregarExamenAGrupo.omitirExamenIds)
            : undefined
        }
        ocultarPrecios={desdeCliente}
        onSelect={async (sel) => {
          if (!agregarExamenAGrupo) return;
          const g = agregarExamenAGrupo;

          // Si eligen un perfil EMO completo, expandimos sus exámenes dentro de ESTE perfil.
          if (sel.tipo_item === 'PERFIL') {
            const examenesPicker = Array.isArray(sel.examenes) ? sel.examenes : [];
            const examenesNorm =
              examenesPicker.length > 0
                ? examenesPicker.map((e) => ({
                    examen_id: Number(e.examen_id),
                    nombre_examen: String(e.nombre || `Examen ${e.examen_id}`),
                    precio: Number(e.precio_base) || 0,
                  }))
                : ((await obtenerExamenesPorTipo(sel.perfil_id, sel.tipo_emo)) ?? []).map((e) => ({
                    examen_id: Number(e.examen_id),
                    nombre_examen: String(e.nombre_examen || `Examen ${e.examen_id}`),
                    precio: Number(e.precio) || 0,
                  }));
            if (examenesNorm.length === 0) {
              Alert.alert(
                'Sin exámenes',
                `El perfil «${sel.nombre}» no tiene exámenes para ${sel.tipo_emo}.`
              );
              return;
            }
            if (g.indices.length === 0 && g.perfilOrigenId != null) {
              const snapshotKey = `${g.perfilOrigenId}|${g.perfilOrigenTipoEmo ?? ''}`;
              setExamenesPorPerfilPedido((prev) => {
                const arr = [...(prev[snapshotKey] ?? [])];
                for (const e of examenesNorm) {
                  if (arr.some((x) => Number(x.examen_id) === e.examen_id)) continue;
                  arr.push({
                    examen_id: e.examen_id,
                    nombre_examen: e.nombre_examen,
                    precio_base: e.precio,
                  });
                }
                return { ...prev, [snapshotKey]: arr };
              });
              setAgregarExamenAGrupo(null);
              return;
            }
            setItemsExtra((prev) => {
              const shellIdx = g.indices.find((i) => prev[i]?.tipo_item === 'PERFIL');
              const shell = shellIdx != null ? prev[shellIdx] : null;
              const localKey =
                g.localPerfilKey ||
                shell?.local_perfil_key ||
                `nuevo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
              const nombrePerfil = shell?.nombre || g.perfilOrigenNombre || sel.nombre;
              const tipoEmo =
                (shell?.tipo_emo as TipoEmo | null) ||
                g.perfilOrigenTipoEmo ||
                sel.tipo_emo;
              const cantidad = Math.max(1, Number(shell?.cantidad) || 1);
              const condiciones = normalizarCondicionesItem(
                shell?.condiciones ?? { codigos: [], nota: null }
              );
              let next = prev.map((it, i) => {
                if (shellIdx != null && i === shellIdx) {
                  return { ...it, local_perfil_key: localKey };
                }
                return it;
              });
              const omit = new Set(g.omitirExamenIds);
              for (const e of examenesNorm) {
                if (e.examen_id <= 0 || omit.has(e.examen_id)) continue;
                if (
                  next.some(
                    (it) =>
                      it.tipo_item === 'EXAMEN' &&
                      Number(it.examen_id) === e.examen_id &&
                      (it.perfil_origen_local_key === localKey ||
                        (g.perfilOrigenId != null &&
                          Number(it.perfil_origen_id) === Number(g.perfilOrigenId)))
                  )
                ) {
                  continue;
                }
                next.push({
                  tipo_item: 'EXAMEN',
                  perfil_id: null,
                  tipo_emo: null,
                  examen_id: e.examen_id,
                  nombre: nombreExamenLegible(
                    { examen_nombre: e.nombre_examen },
                    e.examen_id
                  ),
                  cantidad,
                  precio_base: e.precio,
                  precio_final: 0,
                  perfil_origen_id: g.perfilOrigenId,
                  perfil_origen_nombre: nombrePerfil,
                  perfil_origen_tipo_emo: tipoEmo,
                  perfil_origen_condiciones: condiciones,
                  perfil_origen_local_key: localKey,
                });
              }
              return next;
            });
            setAgregarExamenAGrupo(null);
            return;
          }

          if (sel.tipo_item !== 'EXAMEN' || !sel.examen_id) {
            Alert.alert(
              'Solo exámenes',
              'Elige un examen del catálogo para añadirlo a este perfil.'
            );
            return;
          }
          const examId = Number(sel.examen_id);
          const precio = Number(sel.precio_base) || 0;
          const nombreEx =
            nombreExamenLegible({ nombre: sel.nombre }, examId) ||
            sel.nombre ||
            `Examen #${examId}`;

          // Perfil del pedido: se agrega al snapshot local del perfil.
          if (g.indices.length === 0 && g.perfilOrigenId != null) {
            const snapshotKey = `${g.perfilOrigenId}|${g.perfilOrigenTipoEmo ?? ''}`;
            setExamenesPorPerfilPedido((prev) => {
              const arr = prev[snapshotKey] ?? [];
              if (arr.some((e) => Number(e.examen_id) === examId)) return prev;
              return {
                ...prev,
                [snapshotKey]: [
                  ...arr,
                  {
                    examen_id: examId,
                    nombre_examen: nombreEx,
                    precio_base: precio,
                  },
                ],
              };
            });
            setAgregarExamenAGrupo(null);
            return;
          }

          setItemsExtra((prev) => {
            const shellIdx = g.indices.find((i) => prev[i]?.tipo_item === 'PERFIL');
            const shell = shellIdx != null ? prev[shellIdx] : null;
            const localKey =
              g.localPerfilKey ||
              shell?.local_perfil_key ||
              prev
                .filter((_, i) => g.indices.includes(i))
                .map((it) => it.perfil_origen_local_key)
                .find((k) => !!k) ||
              `nuevo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            const nombrePerfil = shell?.nombre || g.perfilOrigenNombre;
            const tipoEmo =
              ((shell?.tipo_emo as TipoEmo | null) || g.perfilOrigenTipoEmo) ?? null;
            const cantidad = Math.max(
              1,
              Number(shell?.cantidad) ||
                Math.max(1, ...g.indices.map((i) => Number(prev[i]?.cantidad) || 1))
            );
            const condiciones = normalizarCondicionesItem(
              shell?.condiciones ??
                prev[g.indices[0]]?.perfil_origen_condiciones ?? {
                  codigos: [],
                  nota: null,
                }
            );

            let next = prev.map((it, i) => {
              if (shellIdx != null && i === shellIdx && !it.local_perfil_key) {
                return { ...it, local_perfil_key: localKey };
              }
              return it;
            });

            const already = next.some(
              (it) =>
                it.tipo_item === 'EXAMEN' &&
                Number(it.examen_id) === examId &&
                (it.perfil_origen_local_key === localKey ||
                  (g.perfilOrigenId != null &&
                    Number(it.perfil_origen_id) === Number(g.perfilOrigenId)))
            );
            if (already) return next;

            next.push({
              tipo_item: 'EXAMEN',
              perfil_id: null,
              tipo_emo: null,
              examen_id: examId,
              nombre: nombreEx,
              cantidad,
              precio_base: precio,
              precio_final: 0,
              perfil_origen_id: g.perfilOrigenId,
              perfil_origen_nombre: nombrePerfil,
              perfil_origen_tipo_emo: tipoEmo,
              perfil_origen_condiciones: condiciones,
              perfil_origen_local_key: localKey,
            });
            return next;
          });
          setAgregarExamenAGrupo(null);
        }}
      />

      <PropuestaCatalogoBuscarModal
        visible={agregarDesdeCatalogoOpen}
        onClose={() => setAgregarDesdeCatalogoOpen(false)}
        mode="perfil"
        titulo="Agregar perfil del catálogo"
        mostrarFiltroTipoEmo
        empresaId={empresaIdCatalogo}
        empresaNombre={empresaNombreCatalogo}
        perfilYaEnPropuesta={perfilYaEnCotizacion}
        buscar={buscarPerfilesCatalogo}
        onSelect={async (hit) => {
          const tipoRaw = String(hit.tipo_emo || '').toUpperCase();
          const tipo = (['PREOC', 'ANUAL', 'RETIRO', 'VISITA'] as const).includes(
            tipoRaw as TipoEmo
          )
            ? (tipoRaw as TipoEmo)
            : null;
          if (!tipo) {
            Alert.alert(
              'Tipo EMO requerido',
              'Filtra por un tipo EMO o elige el tipo del perfil antes de agregarlo.'
            );
            throw new Error('tipo_emo_requerido');
          }
          const examenesBd = (await obtenerExamenesPorTipo(hit.perfil_id, tipo)) ?? [];
          if (examenesBd.length === 0) {
            Alert.alert(
              'Sin exámenes',
              `El perfil «${hit.nombre}» no tiene exámenes asignados para ${tipo}.`
            );
            throw new Error('perfil_sin_examenes');
          }
          const sel: PickerSelection = {
            tipo_item: 'PERFIL',
            perfil_id: hit.perfil_id,
            tipo_emo: tipo,
            nombre: hit.nombre,
            precio_base: examenesBd.reduce((s, e) => s + (Number(e.precio) || 0), 0),
            cantidad: 1,
            examenes: examenesBd.map((e) => ({
              examen_id: Number(e.examen_id),
              nombre: String(e.nombre_examen || `Examen ${e.examen_id}`),
              precio_base: Number(e.precio) || 0,
            })),
          };
          if (requiereAsignarPacienteAlAnadir) {
            setAgregarDesdeCatalogoOpen(false);
            setSelPendienteAsignar(sel);
            return;
          }
          try {
            await aplicarSeleccionPicker(sel, null);
          } catch (e) {
            Alert.alert(
              'Error',
              e instanceof Error ? e.message : 'No se pudo agregar el perfil'
            );
            throw e instanceof Error ? e : new Error('No se pudo agregar el perfil');
          }
        }}
      />

      <Modal
        visible={selPendienteAsignar != null}
        animationType="fade"
        transparent
        onRequestClose={() => {
          if (!asignandoAPaciente) setSelPendienteAsignar(null);
        }}
      >
        <View style={styles.asignarPacienteBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFillObject}
            onPress={() => {
              if (!asignandoAPaciente) setSelPendienteAsignar(null);
            }}
            accessibilityLabel="Cerrar"
          />
          <View
            style={[
              styles.asignarPacienteCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
          >
            <View style={styles.asignarPacienteHeader}>
              <View style={[styles.asignarPacienteHeroIcon, { backgroundColor: primaryColor + '14' }]}>
                <Ionicons name="people-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.asignarPacienteTitle, { color: textColor }]}>
                  ¿A quién se asigna?
                </ThemedText>
                <ThemedText
                  style={[styles.asignarPacienteSub, { color: mutedText }]}
                  numberOfLines={2}
                >
                  {selPendienteAsignar?.tipo_item === 'PERFIL'
                    ? selPendienteAsignar.nombre
                    : selPendienteAsignar?.nombre ?? ''}
                </ThemedText>
              </View>
              {!asignandoAPaciente ? (
                <TouchableOpacity
                  onPress={() => setSelPendienteAsignar(null)}
                  hitSlop={8}
                  style={[styles.asignarPacienteCloseBtn, { backgroundColor: primaryColor + '10' }]}
                  accessibilityLabel="Cerrar"
                >
                  <Ionicons name="close" size={18} color={mutedText} />
                </TouchableOpacity>
              ) : null}
            </View>

            <ThemedText style={[styles.asignarPacienteHint, { color: mutedText }]}>
              Elige el trabajador (o todos) para este
              {selPendienteAsignar?.tipo_item === 'PERFIL' ? ' perfil' : ' examen'}.
            </ThemedText>

            {asignandoAPaciente ? (
              <View style={styles.asignarPacienteLoading}>
                <ActivityIndicator color={primaryColor} />
                <ThemedText style={{ color: mutedText }}>Asignando…</ThemedText>
              </View>
            ) : (
              <ScrollView
                style={styles.asignarPacienteScroll}
                contentContainerStyle={styles.asignarPacienteScrollContent}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
              >
                {pacientesElegiblesPendiente.length === 0 ? (
                  <ThemedText style={[styles.asignarPacienteEmpty, { color: mutedText }]}>
                    Todos los trabajadores ya tienen este perfil.
                  </ThemedText>
                ) : (
                  <>
                    {pacientesElegiblesPendiente.length > 1 ? (
                      <TouchableOpacity
                        style={[
                          styles.asignarPacienteRow,
                          {
                            borderColor: primaryColor + '40',
                            backgroundColor: primaryColor + '10',
                          },
                        ]}
                        onPress={() => {
                          void (async () => {
                            if (!selPendienteAsignar || asignandoAPaciente) return;
                            setAsignandoAPaciente(true);
                            try {
                              await aplicarSeleccionPicker(selPendienteAsignar, 'todos');
                              setSelPendienteAsignar(null);
                            } catch (e) {
                              Alert.alert(
                                'No se pudo asignar',
                                e instanceof Error ? e.message : 'Inténtelo de nuevo.'
                              );
                            } finally {
                              setAsignandoAPaciente(false);
                            }
                          })();
                        }}
                        activeOpacity={0.8}
                      >
                        <View
                          style={[styles.asignarPacienteIcon, { backgroundColor: primaryColor + '20' }]}
                        >
                          <Ionicons name="people-outline" size={20} color={primaryColor} />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <ThemedText style={[styles.asignarPacienteNombre, { color: textColor }]}>
                            Todos los trabajadores
                          </ThemedText>
                          <ThemedText style={[styles.asignarPacienteMeta, { color: mutedText }]}>
                            {pacientesElegiblesPendiente.length} persona
                            {pacientesElegiblesPendiente.length !== 1 ? 's' : ''}
                          </ThemedText>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                      </TouchableOpacity>
                    ) : null}

                    {pacientesElegiblesPendiente.map((p) => (
                      <TouchableOpacity
                        key={p.id}
                        style={[
                          styles.asignarPacienteRow,
                          { borderColor: borderSoft, backgroundColor: primaryColor + '06' },
                        ]}
                        onPress={() => {
                          void (async () => {
                            if (!selPendienteAsignar || asignandoAPaciente) return;
                            setAsignandoAPaciente(true);
                            try {
                              await aplicarSeleccionPicker(selPendienteAsignar, p.id);
                              setSelPendienteAsignar(null);
                            } catch (e) {
                              Alert.alert(
                                'No se pudo asignar',
                                e instanceof Error ? e.message : 'Inténtelo de nuevo.'
                              );
                            } finally {
                              setAsignandoAPaciente(false);
                            }
                          })();
                        }}
                        activeOpacity={0.8}
                      >
                        <View
                          style={[styles.asignarPacienteIcon, { backgroundColor: primaryColor + '14' }]}
                        >
                          <ThemedText style={{ color: primaryColor, fontWeight: '800' }}>
                            {(p.nombre_completo || 'P').charAt(0).toUpperCase()}
                          </ThemedText>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <ThemedText
                            style={[styles.asignarPacienteNombre, { color: textColor }]}
                            numberOfLines={2}
                          >
                            {p.nombre_completo || 'Sin nombre'}
                          </ThemedText>
                          <ThemedText style={[styles.asignarPacienteMeta, { color: mutedText }]}>
                            DNI {p.dni || '—'}
                          </ThemedText>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={primaryColor} />
                      </TouchableOpacity>
                    ))}
                  </>
                )}
              </ScrollView>
            )}

            {!asignandoAPaciente ? (
              <TouchableOpacity
                onPress={() => setSelPendienteAsignar(null)}
                style={styles.asignarPacienteCancel}
                activeOpacity={0.8}
              >
                <ThemedText style={{ color: mutedText, fontWeight: '600' }}>Cancelar</ThemedText>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  pageBody: { flex: 1 },
  shellContent: { paddingTop: 18, paddingBottom: 28, gap: 14 },
  metaBar: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  metaBarHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaBarTitle: { fontSize: 13, fontWeight: '800' },
  metaBarHint: { fontSize: 11.5, fontWeight: '500' },
  metaChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaChip: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 11,
    borderWidth: 1,
  },
  metaChipStatic: {
    flexGrow: 1,
    flexBasis: '40%',
  },
  metaChipTextCol: { flex: 1, minWidth: 0 },
  metaChipLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    opacity: 0.75,
  },
  metaChipValue: { fontSize: 12.5, fontWeight: '700', marginTop: 1 },
  plantillaSteps: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  plantillaStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  plantillaStepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  plantillaStepNumTxt: { color: '#fff', fontSize: 11, fontWeight: '800' },
  plantillaStepTitle: { fontSize: 12.5, fontWeight: '800' },
  plantillaStepSub: { fontSize: 11.5, lineHeight: 15, marginTop: 2 },
  plantillaStepDivider: { height: 1, marginLeft: 32 },
  container: { flex: 1 },
  inner: {
    flex: 1,
  },
  innerDesktop: {
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
  },
  loadingScreen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    minHeight: 240,
  },
  loadingText: { fontSize: 16, fontWeight: '600' },
  retryBtnRevision: {
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
  },
  scroll: { flex: 1 },
  content: { paddingBottom: 24 },
  scrollInner: { paddingHorizontal: 0, paddingTop: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2, marginBottom: 2 },
  sectionSubtitle: { fontSize: 13, lineHeight: 18, opacity: 0.7 },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 4,
    marginBottom: 8,
  },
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
  listaAddRowInTools: { marginBottom: 0 },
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
  sectionTitleIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  contextCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 8,
    gap: 10,
  },
  contextRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  contextIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextCol: { flex: 1, minWidth: 0 },
  contextLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4, opacity: 0.55, textTransform: 'uppercase' },
  contextValue: { fontSize: 14, fontWeight: '700', marginTop: 1 },
  contextDivider: { height: StyleSheet.hairlineWidth, marginVertical: 0, opacity: 0.7 },
  protocoloHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  protocoloHintCol: { flex: 1, gap: 8 },
  protocoloHintText: { fontSize: 13, lineHeight: 18, opacity: 0.88 },
  sinCoincidenciaLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  sinCoincidenciaLinkText: { flex: 1, fontSize: 13, lineHeight: 18, color: '#9a3412', fontWeight: '600' },
  filtrosContainer: {
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderLeftWidth: 4,
    marginBottom: 20,
    gap: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  filtrosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  filtrosHeaderIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filtrosTitle: { fontSize: 15, fontWeight: '700', letterSpacing: 0.3, flex: 1 },
  filtrosChevron: { marginLeft: 4 },
  filtrosBadge: {
    minWidth: 24,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  filtrosBadgeText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  filtrosInputsRow: {
    gap: 12,
  },
  filtroInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  filtroInputIcon: { marginRight: 10 },
  filtroInput: { flex: 1, fontSize: 15, color: '#333' },
  filtroFechaSection: {
    paddingTop: 14,
    borderTopWidth: 1,
    gap: 10,
  },
  filtroFechaLabel: { fontSize: 12, fontWeight: '600', opacity: 0.75, letterSpacing: 0.5 },
  filtroFechaChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  filtroFechaChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1.5,
  },
  filtroFechaChipText: { fontSize: 13, fontWeight: '600' },
  filtroLimpiar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 10,
  },
  filtroLimpiarText: { fontSize: 14, fontWeight: '600' },
  emptyCard: {
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    gap: 12,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySubtitle: { fontSize: 14, opacity: 0.7, textAlign: 'center' },
  pedidosList: { gap: 12 },
  pedidoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
  },
  pedidoCardIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  pedidoCardContent: { flex: 1 },
  pedidoNumero: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  pedidoCliente: { fontSize: 14, opacity: 0.7 },
  btnAtras: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 18,
    alignSelf: 'flex-start',
  },
  btnAtrasText: { fontSize: 14, fontWeight: '700' },
  bulkActions: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    marginBottom: 14,
    gap: 12,
  },
  toolsCard: {
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    overflow: 'visible',
  },
  toolsCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  toolsCardHeadIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolsCardTitle: { fontSize: 14, fontWeight: '800' },
  toolsSection: {
    paddingHorizontal: 12,
    paddingVertical: 11,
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
  toolsSectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  infoHintWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  infoHintTrigger: {
    padding: 2,
  },
  infoHintBubble: {
    position: 'absolute',
    bottom: '100%',
    left: -8,
    marginBottom: 6,
    minWidth: 210,
    maxWidth: 260,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    zIndex: 200,
  },
  infoHintBubbleTxt: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '500',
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
  notaPrecios: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 8,
    marginBottom: 4,
  },
  notaPreciosTitle: { fontSize: 12.5, fontWeight: '800' },
  notaPreciosBody: { fontSize: 11.5, lineHeight: 16, fontWeight: '500' },
  notaPreciosCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 2,
  },
  notaPreciosCompactTxt: { flex: 1, fontSize: 11.5, lineHeight: 15, fontWeight: '500' },
  notaPreciosCompactLink: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  notaPreciosCompactLinkTxt: { fontSize: 11, fontWeight: '800' },
  vistaAccionesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    marginBottom: 2,
  },
  addPerfilFab: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  perfilChooserBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  perfilChooserCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 4,
  },
  perfilChooserHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  perfilChooserHeroIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilChooserTitle: { fontSize: 16, fontWeight: '800' },
  perfilChooserHelp: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  perfilChooserClose: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilChooserOptions: { marginTop: 12, gap: 8 },
  perfilChooserOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  perfilChooserOptionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilChooserOptionTitle: { fontSize: 14, fontWeight: '700' },
  perfilChooserOptionHelp: { fontSize: 12, lineHeight: 16, marginTop: 2 },
  perfilNuevoInput: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  perfilNuevoTipoRow: { marginTop: 12, gap: 8 },
  perfilNuevoTipoLabel: { fontSize: 12, fontWeight: '700' },
  perfilNuevoTipoChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  perfilNuevoTipoChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  perfilNuevoTipoChipTxt: { fontSize: 12, fontWeight: '800' },
  perfilNuevoActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  perfilNuevoBtnOutline: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1,
  },
  perfilNuevoBtnOutlineTxt: { fontSize: 13, fontWeight: '700' },
  perfilNuevoBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 11,
  },
  perfilNuevoBtnPrimaryTxt: { fontSize: 13, fontWeight: '800', color: '#fff' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 12,
  },
  asignarPacienteBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  asignarPacienteCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 10,
    maxHeight: '82%',
    zIndex: 2,
    ...Platform.select({
      web: {
        boxShadow: '0 24px 48px rgba(15, 23, 42, 0.18)',
      } as object,
      default: {
        elevation: 12,
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.22,
        shadowRadius: 24,
      },
    }),
  },
  asignarPacienteHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  asignarPacienteHeroIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  asignarPacienteCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  asignarPacienteTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  asignarPacienteSub: { fontSize: 13, fontWeight: '600', marginTop: 3 },
  asignarPacienteHint: { fontSize: 12.5, lineHeight: 17 },
  asignarPacienteLoading: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 10,
  },
  asignarPacienteScroll: { flexGrow: 0, maxHeight: 340 },
  asignarPacienteScrollContent: { gap: 8, paddingBottom: 4 },
  asignarPacienteEmpty: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
    lineHeight: 18,
  },
  asignarPacienteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  asignarPacienteIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  asignarPacienteNombre: { fontSize: 14, fontWeight: '700' },
  asignarPacienteMeta: { fontSize: 12, marginTop: 1 },
  asignarPacienteCancel: {
    alignItems: 'center',
    paddingVertical: 10,
    marginTop: 2,
  },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emptyGrupo: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 36,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyGrupoTitle: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  emptyGrupoSub: { fontSize: 12, opacity: 0.7, textAlign: 'center' },
  bulkRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  bulkAdjustRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bulkInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  bulkInput: { flex: 1, fontSize: 14, color: '#333' },
  bulkInputPrefix: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  bulkBtn: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  bulkBtnText: { fontSize: 13, fontWeight: '700', letterSpacing: 0.2 },
  bulkBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  bulkBtnPrimaryText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  bulkBtnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    minWidth: 110,
  },
  bulkBtnGhostText: { fontSize: 13, fontWeight: '700' },
  bulkActionsHint: { fontSize: 12, lineHeight: 17, opacity: 0.7 },
  toolbar: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    marginBottom: 14,
    gap: 8,
  },
  toolbarChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  buscarExamenWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  buscarExamenInput: { flex: 1, fontSize: 14, color: '#333' },
  filtroVariacionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  filtroVariacionIcon: { marginRight: 5 },
  filtroVariacionText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  examenesList: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  examenesFlatList: {
    flex: 1,
  },
  examenesFlatListContent: {
    flexGrow: 1,
  },
  examenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1.5,
  },
  examenHeaderText: { fontSize: 12, fontWeight: '700' },
  examenHeaderRight: { textAlign: 'right' },
  examenRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    rowGap: 8,
  },
  // Columnas afinadas para entrar en pantallas estrechas (≥320px).
  // Con flexWrap: el nombre puede ocupar la primera línea y cant/precio la segunda.
  examenColNombre: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 140, paddingRight: 6 },
  examenColCant: { width: 36, alignItems: 'center', justifyContent: 'center' },
  examenColIcon: { width: 22, alignItems: 'center', justifyContent: 'center', marginRight: 2 },
  examenColPrecioBaseSpacer: { width: COL_PRECIO_BASE_WIDTH, minWidth: COL_PRECIO_BASE_WIDTH, flexShrink: 0 },
  examenColPrecio: { width: 108, alignItems: 'flex-end', justifyContent: 'center', minWidth: 90, flexGrow: 1 },
  precioConIcono: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  examenNombre: { fontSize: 13, fontWeight: '600' },
  examenCantidad: { fontSize: 14, fontWeight: '600' },
  precioBaseText: { fontSize: 14, fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 8,
    fontSize: 15,
    textAlign: 'right',
  },
  inputCompact: { minWidth: 62, width: 62 },
  inputWarning: { borderColor: '#cc8800' },
  inputDanger: { borderColor: '#c53030' },
  examenEmpty: { padding: 24, alignItems: 'center' },
  examenEmptyText: { fontSize: 14, opacity: 0.7 },
  btnAgregarExtra: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  btnAgregarExtraText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  complementariaBaseCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 14,
    marginBottom: 16,
    gap: 10,
  },
  complementariaBaseHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  complementariaBaseIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  complementariaBaseTitle: { fontSize: 16, fontWeight: '800' },
  complementariaBaseSub: { fontSize: 12, opacity: 0.75, marginTop: 2 },
  complementariaBaseBlock: { gap: 4 },
  complementariaBaseLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  complementariaBaseLine: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  complementariaBaseLineName: { fontSize: 14, fontWeight: '600' },
  complementariaBaseLineMeta: { fontSize: 12, marginTop: 2 },
  itemsExtraWrap: {
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
    gap: 6,
  },
  itemsExtraTitle: { fontSize: 13, fontWeight: '700', marginBottom: 4 },
  itemExtraRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  itemExtraInfo: { flex: 1, gap: 4 },
  itemExtraHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemTipoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  itemTipoChipText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  itemExtraNombre: { fontSize: 14, fontWeight: '500' },
  itemExtraMeta: { fontSize: 12, opacity: 0.7 },
  itemExtraPrecioWrap: { alignItems: 'flex-end' },
  itemExtraQuitar: { padding: 6 },
  // ── Formato Propuestas (igual que borrador-cotizacion) ───────────────
  propSeccionHeader: {
    marginTop: 4,
    marginBottom: 2,
  },
  propSeccionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  propSeccionTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  propSeccionCount: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propSeccionCountTxt: { fontSize: 12, fontWeight: '800' },
  propSeccionHelp: { fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  propPerfilCard: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  propPerfilHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  propPerfilTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  propPerfilTitle: { fontSize: 14.5, fontWeight: '700', lineHeight: 19, flexShrink: 1 },
  propPerfilMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  propPerfilActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  propIconBtnQuiet: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propTipoBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  propTipoBadgeTxt: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  propEstadoBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  propEstadoBadgeTxt: { fontSize: 10, fontWeight: '800' },
  propItemMeta: { fontSize: 12 },
  propPerfilSubheader: {
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  propSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  propSubLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
    flexShrink: 0,
  },
  propPrecioBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: Platform.OS === 'web' ? 6 : 4,
    width: 108,
    flexShrink: 0,
  },
  propPrecioPrefix: { fontSize: 12, fontWeight: '600', marginRight: 4 },
  propPrecioVal: { fontSize: 13, fontWeight: '800' },
  propPrecioInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    padding: 0,
    minWidth: 40,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  propCondicionesTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    maxWidth: '72%',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  propCondicionesChips: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 4,
  },
  propCondicionChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  propCondicionChipTxt: { fontSize: 10, fontWeight: '800' },
  propCondicionesEmpty: { fontSize: 12, fontWeight: '600' },
  propPerfilCuerpo: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  propCuerpoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  propAddExamenFab: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  propExamenesList: { gap: 0 },
  propExamenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148,163,184,0.35)',
  },
  propExamenIcon: { marginTop: 1 },
  propExamenMain: { flex: 1, minWidth: 0 },
  propExamenTxt: { fontSize: 13, fontWeight: '600', lineHeight: 17 },
  propExamenTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  propExamenPrecioReadonly: { fontSize: 13, fontWeight: '700' },
  propExamenTrash: { padding: 4 },
  propEmptyExamenes: { fontSize: 12.5, paddingVertical: 8 },
  grupoPerfilCard: {
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: 14,
    overflow: 'hidden',
  },
  grupoPerfilHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  grupoPerfilTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  grupoPerfilHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  grupoIconBtnQuiet: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grupoPerfilSubheader: {
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  grupoPerfilSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  grupoPerfilSubLabel: { fontSize: 12, fontWeight: '600' },
  grupoPerfilSubValor: { fontSize: 13.5, fontWeight: '800' },
  grupoCondicionesTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  grupoCondicionesChips: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  grupoPerfilIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grupoPerfilNombre: { fontSize: 14.5, fontWeight: '800', letterSpacing: -0.2 },
  grupoPerfilMeta: { fontSize: 11, opacity: 0.7 },
  grupoPerfilMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  miniChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  miniChipText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  grupoPerfilSubtotal: { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  grupoPerfilQuitar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 999,
  },
  grupoPerfilQuitarText: { fontSize: 10, fontWeight: '600', color: '#94a3b8' },
  grupoPerfilEmptyExamenes: {
    paddingHorizontal: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  grupoPerfilEmptyExamenesTxt: { fontSize: 12.5, textAlign: 'center', lineHeight: 17 },
  grupoChevron: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  gruposToggleRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: -6,
  },
  gruposToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  gruposToggleText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  snapshotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  snapshotHeaderText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  snapshotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  snapshotRowText: { flex: 1, fontSize: 12, opacity: 0.75 },
  grupoExamenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  totalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    marginTop: 18,
  },
  totalCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalCardLabel: { fontSize: 13, fontWeight: '700', letterSpacing: 0.2, opacity: 0.85 },
  totalCardSubLabel: { fontSize: 11, fontWeight: '600', opacity: 0.65, marginTop: 2 },
  totalCardValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  footer: {
    padding: 16,
    paddingBottom: Platform.OS === 'ios' ? 30 : 18,
    borderTopWidth: 1,
    gap: 12,
  },
  aprobacionManagerCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  aprobacionManagerHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  aprobacionManagerIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aprobacionManagerTitle: { fontSize: 13, fontWeight: '800' },
  aprobacionManagerSub: { fontSize: 11.5, lineHeight: 16, marginTop: 3 },
  aprobacionManagerInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    minHeight: 52,
    textAlignVertical: 'top',
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  btnGhost: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  btnSecondaryText: { fontSize: 13.5, fontWeight: '700' },
  btnPrimary: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4 },
      android: { elevation: 2 },
    }),
  },
  btnPrimaryFull: {
    flex: 1,
    width: '100%',
  },
  registrandoPedidoFooter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  registrandoPedidoFooterText: { fontSize: 14, fontWeight: '600' },
  btnPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
  /** legacy aliases conservados por código antiguo dentro de la pantalla */
  btnFooterText: { fontWeight: '600', fontSize: 14, paddingVertical: 14, paddingHorizontal: 16 },
  btnCrearText: { color: '#fff', flexShrink: 1, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  alertOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  alertBox: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    width: '100%',
    maxWidth: 360,
    borderWidth: 1,
  },
  alertBoxLeft: { alignItems: 'stretch' },
  alertIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  alertTitle: { fontSize: 20, fontWeight: '700', marginBottom: 12 },
  alertText: { fontSize: 15, textAlign: 'center', marginBottom: 24, lineHeight: 22 },
  alertActions: { flexDirection: 'row', gap: 12 },
  alertBtnCancel: { paddingVertical: 12, paddingHorizontal: 24 },
  alertBtnOk: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
  empresaLoader: { padding: 20, alignItems: 'center', gap: 8 },
  empresaLoaderText: { fontSize: 14, opacity: 0.8 },
  empresaCard: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 8 },
  empresaFieldLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6, opacity: 0.85 },
  empresaSearchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 8 },
  empresaSearchInput: { flex: 1, fontSize: 15, paddingVertical: 4 },
  nuevaEmpresaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  nuevaEmpresaChipTxt: { fontSize: 12, fontWeight: '800' },
  empresaList: { maxHeight: 220, marginBottom: 4 },
  empresaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1, marginBottom: 6 },
  empresaNombre: { fontSize: 14, fontWeight: '600' },
  empresaRuc: { fontSize: 12, opacity: 0.65, marginTop: 2 },
  empresaListHint: { fontSize: 11, opacity: 0.6, textAlign: 'center', marginTop: 4 },
  sedeChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  sedeChip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1.5 },
  btnContinuarEmpresa: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, marginTop: 4 },
  btnContinuarEmpresaText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  empresaNotaPedido: { fontSize: 11, lineHeight: 16, opacity: 0.9, marginTop: 10, textAlign: 'center' },
  linkPedidosExistentes: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginBottom: 4, padding: 12, borderRadius: 12, borderWidth: 1.5 },
  linkPedidosExistentesText: { flex: 1, fontSize: 14, fontWeight: '600' },
  importResultBox: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
  },
  importResultIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  importResultTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.2, marginBottom: 2 },
  importResultSubtitle: { fontSize: 12, marginBottom: 14, textAlign: 'center' },
  importResultStatsRow: {
    flexDirection: 'row',
    gap: 10,
    alignSelf: 'stretch',
    marginBottom: 14,
  },
  importResultStat: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 2,
  },
  importResultStatValue: { fontSize: 20, fontWeight: '800', letterSpacing: -0.4 },
  importResultStatLabel: { fontSize: 11, opacity: 0.75, fontWeight: '600' },
  importResultList: {
    alignSelf: 'stretch',
    maxHeight: 200,
    marginBottom: 12,
  },
  importResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  importResultRowName: { flex: 1, fontSize: 13, fontWeight: '500' },
  importResultRowPrice: { fontSize: 13, fontWeight: '700' },
  importResultMore: { textAlign: 'center', fontSize: 12, opacity: 0.6, paddingTop: 6 },
  importResultNote: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    alignSelf: 'stretch',
    marginBottom: 14,
  },
  importResultNoteText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '500' },
  importResultBtn: {
    alignSelf: 'stretch',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  importResultBtnText: { color: '#fff', fontSize: 15, fontWeight: '700', letterSpacing: 0.2 },

  // — Bienvenida / setup (vendedor) —
  setupHero: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  setupHeroIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  setupHeroTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
  setupHeroSub: { fontSize: 13, lineHeight: 18, textAlign: 'center', maxWidth: 360 },
  setupHeroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 12,
  },
  setupHeroCtaText: { color: '#fff', fontSize: 15, fontWeight: '700', letterSpacing: 0.2 },
  condicionesPerfilRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 10,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  condicionesPerfilLabel: { fontSize: 11, fontWeight: '700' },
  condicionesPerfilChips: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    alignItems: 'center',
  },
  condicionPerfilChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  condicionPerfilChipTxt: { fontSize: 10, fontWeight: '800' },
  condicionesPerfilEmpty: { fontSize: 11, fontWeight: '600' },
  condicionesMatchAviso: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  condicionesMatchAvisoTxt: { fontSize: 12, lineHeight: 17, fontWeight: '600' },
  setupHeroCtaRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  setupHeroCtaSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
  },
  setupHeroCtaSecondaryText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  setupHeroHint: {
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: 'center',
    maxWidth: 360,
    marginTop: 6,
  },
  setupDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 4,
  },
  setupDividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  setupDividerLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase' },
  setupOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  setupOptionIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setupOptionTitle: { fontSize: 14.5, fontWeight: '700' },
  setupOptionSub: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  setupPanel: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 4,
    marginTop: -6,
  },
  pedidosFiltroCompactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  pedidosFiltroInput: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pedidosFiltroInputTxt: { flex: 1, fontSize: 13, paddingVertical: 2 },
  pedidosFiltroLimpiar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pedidosEmpty: {
    alignItems: 'center',
    paddingVertical: 18,
    gap: 6,
  },
  pedidosEmptyTxt: { fontSize: 12.5 },
  pedidoRowSlim: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  pedidoRowNum: { fontSize: 14, fontWeight: '700' },
  pedidoRowSub: { fontSize: 12, marginTop: 1 },

  sinAsignarBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  sinAsignarBannerTxt: { fontSize: 13, fontWeight: '700', lineHeight: 18 },
  sinAsignarBannerHelp: { fontSize: 11.5, lineHeight: 15, opacity: 0.85 },
  sinAsignarBannerCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  sinAsignarBannerCtaTxt: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  sedeMiniBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 8,
  },
  sedeMiniLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    opacity: 0.7,
  },
  sedeMiniValue: { fontSize: 13, fontWeight: '700', marginTop: 1 },
  sedePickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sedePickerCard: {
    width: '100%',
    maxWidth: 460,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  sedePickerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  sedePickerTitle: { fontSize: 16, fontWeight: '800' },
  sedePickerHelp: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  sedePickerCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sedePickerEmpty: { padding: 12, fontSize: 12, textAlign: 'center' },
  sedePickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  sedePickerOptionIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sedePickerOptionName: { fontSize: 13, fontWeight: '700' },
  sedePickerOptionMeta: { fontSize: 11, marginTop: 1 },
  contextValueSub: {
    fontSize: 11.5,
    marginTop: 1,
    lineHeight: 15,
  },
  contextChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  contextChipBtnTxt: {
    fontSize: 11.5,
    fontWeight: '700',
  },
});
