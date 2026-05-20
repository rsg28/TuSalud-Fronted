import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
import { useSedes } from '@/hooks/useSedes';
import type { Cotizacion } from '@/constants/ventasData';
import { useIsDesktop } from '@/hooks/use-is-web';
import PerfilExamenPicker from '@/components/items/PerfilExamenPicker';
import type { PickerSelection } from '@/components/items/PerfilExamenPicker';
import ItemNombre from '@/components/items/ItemNombre';
import { itemKey, nombreCandidatoValido, nombreExamenLegible, getTipoItem, nombreMostrar } from '@/lib/items';
import type { TipoItem, TipoEmo } from '@/lib/items';
import { useProtocoloImporter } from '@/hooks/useProtocoloImporter';
import { extraerPreciosDesdeArchivo, type PrecioImportado } from '@/lib/extraerPreciosDesdeArchivo';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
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
};

function perfilBaseKey(perfilId: number | null | undefined, tipoEmo: string | null | undefined): string {
  return `${perfilId ?? ''}|${String(tipoEmo ?? '')}`;
}

const ETIQUETA_TIPO_EMO: Record<string, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Por visita',
};

function itemCotizacionToExtra(it: CotizacionItem): ItemExtra {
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
    cantidad: it.cantidad,
    precio_base: it.precio_base,
    precio_final: it.precio_final,
  };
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
  }>();
  const desdeProtocolo = params.desdeProtocolo === '1';
  const desdeCliente = params.desdeCliente === '1';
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
  const { user } = useUser();
  const { getEmpresaUsuario } = useEmpresaUsuario();
  const isDesktop = useIsDesktop();

  useEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <TouchableOpacity
          style={{ marginLeft: 12, padding: 8 }}
          onPress={() => {
            if (params.pedidoId) {
              router.replace({ pathname: '/detalle-pedido', params: { id: params.pedidoId } });
            } else {
              router.replace(desdeCliente ? '/(tabs)/cliente-cotizaciones' : '/(tabs)/ventas-cotizaciones');
            }
          }}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, desdeCliente, primaryColor, params.pedidoId]);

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
    examenesNoEncontrados,
  } = useVentasContext();
  const protocoloPedidoAplicadoRef = useRef<number | null>(null);
  const plantillaAplicadaRef = useRef<number | null>(null);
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
  const { listarPedidos, listarMisPedidos, obtenerPedido: obtenerPedidoApi, crearPedido: crearPedidoApi } = usePedidos();

  const cotizacionIdParam = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;
  const cotizacionBaseIdParam = params.cotizacionBaseId ? parseInt(params.cotizacionBaseId, 10) : null;
  const esComplementaria = !!cotizacionBaseIdParam;
  const [cotizacionExistenteApi, setCotizacionExistenteApi] = useState<Cotizacion | null>(null);
  const cotizacionExistente = cotizacionExistenteApi ?? (cotizacionIdParam ? cotizaciones.find((c) => c.id === cotizacionIdParam) : null);

  const [pedidoDesdeApi, setPedidoDesdeApi] = useState<{
    id: number;
    numero_pedido?: string;
    cliente_nombre?: string;
    empresa_id?: number | null;
    sede_id?: number | null;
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
  const [precioBaseVisible, setPrecioBaseVisible] = useState<number | null>(null);
  const [precioRawInput, setPrecioRawInput] = useState<Record<number, string>>({});
  const [empresaUsuario, setEmpresaUsuario] = useState<Empresa | null>(null);
  const [listaPedidos, setListaPedidos] = useState<PedidoListItem[]>([]);
  const [loadingInicial, setLoadingInicial] = useState(true);
  const [loadingDetallePedido, setLoadingDetallePedido] = useState(false);
  const [notasAlManager, setNotasAlManager] = useState('');
  const [enviandoAlManager, setEnviandoAlManager] = useState(false);
  const [enviandoAlCliente, setEnviandoAlCliente] = useState(false);
  /**
   * Items extras que NO vienen del pedido original: pueden ser PERFIL EMO o EXAMEN suelto.
   * Se agregan vía PerfilExamenPicker.
   */
  const [itemsExtra, setItemsExtra] = useState<ItemExtra[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [cargandoPlantilla, setCargandoPlantilla] = useState(false);
  const [plantillaOrigen, setPlantillaOrigen] = useState<{ id: number; numero: string } | null>(null);

  /** Vendedor: cotización va por empresa + sede (se crea un pedido “en espera de cotización” en backend). */
  const [todasEmpresas, setTodasEmpresas] = useState<Empresa[]>([]);
  const [sedesLista, setSedesLista] = useState<Array<{ id: number; nombre: string; activa: boolean }>>([]);
  const [busquedaEmpresa, setBusquedaEmpresa] = useState('');
  const [empresaElegida, setEmpresaElegida] = useState<Empresa | null>(null);
  const [sedeElegidaId, setSedeElegidaId] = useState<number | null>(null);
  const [cargandoEmpresasSedes, setCargandoEmpresasSedes] = useState(false);
  const [creandoPedidoPorEmpresa, setCreandoPedidoPorEmpresa] = useState(false);
  const [mostrarPedidosExistentes, setMostrarPedidosExistentes] = useState(false);

  /** Import de precios desde archivo (Excel / PDF) usando el mismo pipeline del protocolo. */
  const { cargando: importandoArchivoPrecios, elegirYParsear: elegirArchivoPrecios } = useProtocoloImporter();
  /** Para obtener los exámenes que componen un perfil EMO al añadirlo. */
  const { obtenerExamenesPorTipo } = useEmoPerfiles();
  /**
   * Cache de exámenes constituyentes de cada perfil presente en `pedido.examenes`.
   * Se llena de forma asíncrona al cargar el pedido. Key: `${perfil_id}|${tipo_emo}`.
   */
  const [examenesPorPerfilPedido, setExamenesPorPerfilPedido] = useState<
    Record<string, Array<{ examen_id: number; nombre_examen: string }>>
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
   * Estado de expansión por grupo. Por defecto los grupos están colapsados
   * para no ocupar pantalla; el usuario despliega el que quiere editar.
   * El estado guarda los grupos *expandidos*; los que no aparecen están colapsados.
   */
  const [gruposExpandidos, setGruposExpandidos] = useState<Record<string, boolean>>({});
  const toggleGrupo = useCallback((key: string) => {
    setGruposExpandidos((prev) => ({ ...prev, [key]: !prev[key] }));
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
    if (!pedidoSeleccionado || params.pedidoId) return;
    if (pedidoDesdeApi?.id === pedidoSeleccionado) return;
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
  }, [pedidoSeleccionado, params.pedidoId, pedidoDesdeApi?.id, obtenerPedidoApi, desdeCliente]);

  /** Incorpora exámenes resueltos del protocolo (import en Cotizaciones) al elegir un pedido. */
  useEffect(() => {
    if (!desdeProtocolo) return;
    if (!previewCotizacionDesdeProtocolo?.length) return;
    if (!pedidoDesdeApi?.id || pedidoDesdeApi.id !== pedidoSeleccionado) return;
    if (protocoloPedidoAplicadoRef.current === pedidoDesdeApi.id) return;
    const idsEnPedido = new Set((pedidoDesdeApi.examenes ?? []).map((e) => e.id));
    const extras: ItemExtra[] = previewCotizacionDesdeProtocolo
      .filter(
        (p) => typeof p.examen_id === 'number' && !Number.isNaN(p.examen_id) && !idsEnPedido.has(p.examen_id)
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
    const idFromParams = params.pedidoId ? parseInt(params.pedidoId, 10) : null;
    const idFromContext = !desdeCliente ? pedidoIdParaCotizar : null;
    const id = idFromParams || idFromContext;
    if (id) {
      setPedidoSeleccionado(id);
      setPrecioRawInput({});
      const pedido = pedidosBase.find((p) => p.id === id);
      if (pedido) {
        if (cotizacionExistente && cotizacionExistente.pedido_id === id) {
          // `preciosEditados` está keyed por `pedido_items.id`. Para mapear desde
          // los items de la cotización existente (que vienen con perfil_id/examen_id),
          // buscamos la fila correspondiente del pedido.
          const precios: Record<number, number> = {};
          cotizacionExistente.items.forEach((i) => {
            const it = i as { tipo_item?: string; perfil_id?: number | null; tipo_emo?: string | null; examen_id?: number | null; precio_final: number };
            const matching = pedido.examenes.find((e) => {
              if (it.tipo_item === 'PERFIL') {
                return (
                  e.tipo_item === 'PERFIL' &&
                  e.perfil_id === it.perfil_id &&
                  String(e.tipo_emo) === String(it.tipo_emo)
                );
              }
              return e.tipo_item === 'EXAMEN' && e.examen_id === it.examen_id;
            });
            if (matching) precios[matching.id] = it.precio_final;
          });
          setPreciosEditados(precios);
        } else {
          // Default 0 tanto para cliente como vendedor: el precio se asigna manualmente
          // o vía "Importar precios desde archivo".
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
    if (!params.pedidoId) return;
    const id = parseInt(params.pedidoId, 10);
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
              exclPerfil.add(perfilBaseKey(it.perfil_id, it.tipo_emo));
            }
            if (it.examen_id) exclExamen.add(Number(it.examen_id));
          }
          examenes = examenes.filter((e) => {
            if (e.tipo_item === 'PERFIL' && e.perfil_id) {
              return !exclPerfil.has(perfilBaseKey(e.perfil_id, e.tipo_emo));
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
  }, [params.pedidoId, obtenerPedidoApi, esComplementaria, cotizacionBaseDetalle]);

  useEffect(() => {
    if (!cotizacionIdParam) return;
    let cancelled = false;
    obtenerCotizacionApi(cotizacionIdParam)
      .then((cot) => {
        if (!cancelled) {
          setCotizacionExistenteApi(cot);
          const precios: Record<number, number> = {};
          (cot.items ?? []).forEach((i: { examen_id: number; precio_final: number }) => {
            precios[i.examen_id] = i.precio_final;
          });
          setPreciosEditados((prev) => ({ ...prev, ...precios }));
        }
      })
      .catch(() => {
        if (!cancelled) setCotizacionExistenteApi(null);
      });
    return () => { cancelled = true; };
  }, [cotizacionIdParam, obtenerCotizacionApi]);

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
    const perfiles: CotizacionItem[] = [];
    const examenes: CotizacionItem[] = [];
    for (const it of cotizacionBaseDetalle?.items ?? []) {
      if (it.tipo_item === 'PERFIL' && it.perfil_id) {
        pk.add(perfilBaseKey(it.perfil_id, it.tipo_emo));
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
        return perfilesBaseKeys.has(perfilBaseKey(e.perfil_id, e.tipo_emo));
      }
      if (e.examen_id != null) return examenesBaseIds.has(Number(e.examen_id));
      return false;
    },
    [esComplementaria, perfilesBaseKeys, examenesBaseIds]
  );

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

  const clienteNombreMostrar = getNombreCliente(pedido?.cliente_nombre ?? user?.nombre_completo ?? '');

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
      const updates: Record<string, Array<{ examen_id: number; nombre_examen: string }>> = {};
      for (const it of perfilesDelPedido) {
        try {
          const exs = await obtenerExamenesPorTipo(
            Number(it.perfil_id),
            it.tipo_emo as TipoEmo
          );
          if (cancelado) return;
          const k = `${it.perfil_id}|${it.tipo_emo}`;
          updates[k] = exs.map((e) => ({ examen_id: e.examen_id, nombre_examen: e.nombre_examen }));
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

  /** Mostrar pantalla de carga hasta que listado y (si aplica) detalle del pedido estén listos. Sin datos dummy. */
  const esperandoDatos =
    loadingInicial ||
    loadingDetallePedido ||
    (pedidoSeleccionado != null && pedidoDesdeApi?.id !== pedidoSeleccionado);

  /** Cancelar: si es nueva → pedido individual; si se está editando borrador → tab cotizaciones */
  const handleCancelar = () => {
    if (cotizacionExistente && cotizacionExistente.estado === 'BORRADOR') {
      goToTabCotizaciones();
    } else {
      goToDetallePedido();
    }
  };

  const buildItems = (): CotizacionItemInput[] => {
    const fromPedido: CotizacionItemInput[] = (pedido?.examenes ?? [])
      // No enviar al backend los EXAMEN del pedido que ya están cubiertos por un PERFIL del pedido.
      .filter((e) => {
        if (pedidoItemEstaEnBase(e)) return false;
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        if (tipo === 'PERFIL') return true;
        if (e.examen_id == null) return false;
        return !examenesCubiertosPorPerfilPedido.has(Number(e.examen_id));
      })
      .map((e) => {
        const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
        if (tipo === 'PERFIL') {
          return {
            tipo_item: 'PERFIL' as const,
            perfil_id: e.perfil_id ?? null,
            tipo_emo: (e.tipo_emo as TipoEmo | null) ?? null,
            examen_id: null,
            nombre: e.perfil_nombre || e.nombre || 'Perfil',
            cantidad: e.cantidad,
            precio_base: e.precio_base,
            precio_final: preciosEditados[e.id] ?? e.precio_base,
          };
        }
        return {
          tipo_item: 'EXAMEN' as const,
          examen_id: e.examen_id ?? null,
          perfil_id: null,
          tipo_emo: null,
          nombre: nombreExamenLegible({ nombre: e.nombre }, e.examen_id),
          cantidad: e.cantidad,
          precio_base: e.precio_base,
          precio_final: preciosEditados[e.id] ?? e.precio_base,
        };
      });
    const fromExtras: CotizacionItemInput[] = itemsExtra.map((it) => ({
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
    }));
    return [...fromPedido, ...fromExtras];
  };

  /** Si algún precio final se desvía más del 20% del precio base, conviene enviar al manager. */
  const requiereAprobacionManager = useMemo(() => {
    if (desdeCliente) return false;
    const fromPedido = (pedido?.examenes ?? []).some((e) => {
      const base = e.precio_base ?? 0;
      const final = preciosEditados[e.id] ?? base;
      if (base === 0) return false;
      return Math.abs((final - base) / base) > 0.2;
    });
    const fromExtras = itemsExtra.some((it) => {
      const base = it.precio_base ?? 0;
      const final = it.precio_final ?? base;
      if (base === 0) return false;
      return Math.abs((final - base) / base) > 0.2;
    });
    return fromPedido || fromExtras;
  }, [desdeCliente, pedido?.examenes, preciosEditados, itemsExtra]);

  /** Guardar cambios: crea o actualiza en la API como BORRADOR y redirige a la tab de cotizaciones */
  const handleGuardarCambios = async () => {
    if (!pedido) return;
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

  /** Enviar al manager: crea/actualiza items y marca estado ENVIADA_AL_MANAGER con notas (solo si requiereAprobacionManager). */
  const handleEnviarAlManager = async () => {
    if (!pedido || desdeCliente) return;
    const items = buildItems();
    if (items.length === 0) return;
    setEnviandoAlManager(true);
    try {
      let cotId: number | null = null;
      if (cotizacionExistente && cotizacionExistente.estado === 'BORRADOR') {
        await actualizarCotizacionApi(cotizacionExistente.id, { items });
        cotId = cotizacionExistente.id;
      } else {
        if (cotizacionBaseIdParam) {
          const cot = await crearCotizacionComplementaria({
            pedido_id: pedido.id,
            cotizacion_base_id: cotizacionBaseIdParam,
            items,
          });
          cotId = cot?.id ?? null;
        } else {
          const cot = await crearCotizacionApi({
            pedido_id: pedido.id,
            creador_tipo: 'VENDEDOR',
            items,
          });
          cotId = cot?.id ?? null;
        }
      }
      if (cotId) {
        await actualizarCotizacionApi(cotId, {
          estado: 'ENVIADA_AL_MANAGER',
          notas_manager: notasAlManager.trim() || undefined,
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
    if (!pedido || desdeCliente) return;
    const items = buildItems();
    if (items.length === 0) return;
    setEnviandoAlCliente(true);
    try {
      let cotId: number | null = null;
      if (cotizacionExistente && cotizacionExistente.estado === 'BORRADOR') {
        await actualizarCotizacionApi(cotizacionExistente.id, { items });
        cotId = cotizacionExistente.id;
      } else {
        if (cotizacionBaseIdParam) {
          const cot = await crearCotizacionComplementaria({
            pedido_id: pedido.id,
            cotizacion_base_id: cotizacionBaseIdParam,
            items,
          });
          cotId = cot?.id ?? null;
        } else {
          const cot = await crearCotizacionApi({
            pedido_id: pedido.id,
            creador_tipo: 'VENDEDOR',
            items,
          });
          cotId = cot?.id ?? null;
        }
      }
      if (cotId) {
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
        examenesCubiertosPorPerfilPedido.has(Number(e.examen_id))
      ) {
        return s;
      }
      return s + (preciosEditados[e.id] ?? e.precio_base) * e.cantidad;
    }, 0) ?? 0) +
    itemsExtra.reduce((s, it) => s + (Number(it.precio_final) || 0) * (Number(it.cantidad) || 0), 0);

  const aplicarAjusteATodos = () => {
    const pct = parseFloat(ajustePctInput.replace(',', '.'));
    if (isNaN(pct) || !pedido) return;
    const nuevos: Record<number, number> = {};
    pedido.examenes.forEach((e) => {
      const base = desdeCliente ? (preciosEditados[e.id] ?? e.precio_base) : e.precio_base;
      const nuevo = Math.max(0, base * (1 + pct / 100));
      nuevos[e.id] = Math.round(nuevo * 100) / 100;
    });
    setPreciosEditados((prev) => ({ ...prev, ...nuevos }));
    setPrecioRawInput({});
    setAjustePctInput('');
  };

  /** Carga precios desde el catálogo (precio_base por sede ya viene en pedido.examenes). */
  const cargarPreciosCatalogo = () => {
    if (!pedido) return;
    const base: Record<number, number> = {};
    pedido.examenes.forEach((e) => { base[e.id] = e.precio_base; });
    setPreciosEditados(base);
    setItemsExtra((prev) =>
      prev.map((it) => ({
        ...it,
        precio_final: Number(it.precio_base) || 0,
      }))
    );
    setPrecioRawInput({});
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
      const candidatos: Array<{
        kind: 'pedido' | 'extra';
        idx: number;
        examenId?: number;
        nombre: string;
      }> = [];
      examenesPedido.forEach((e) => {
        candidatos.push({
          kind: 'pedido',
          idx: e.id,
          examenId: e.id,
          nombre: nombreExamenLegible({ nombre: e.nombre }, e.id),
        });
      });
      itemsExtra.forEach((it, idx) => {
        candidatos.push({
          kind: 'extra',
          idx,
          nombre: it.nombre || '',
        });
      });

      const usados = new Set<string>();
      const noEncontrados: PrecioImportado[] = [];
      const actualizados: Array<{ nombre: string; precio: number; matchedNombre: string }> = [];
      const nextPrecios: Record<number, number> = {};
      const nextExtrasPrecio: Record<number, number> = {};

      for (const p of precios) {
        // Primero match estricto.
        let mejor: { c: (typeof candidatos)[number]; score: number } | null = null;
        for (const c of candidatos) {
          const key = `${c.kind}:${c.idx}`;
          if (usados.has(key)) continue;
          if (coincidenNombreExamenImport(p.texto, c.nombre)) {
            mejor = { c, score: 1 };
            break;
          }
        }
        // Fallback: mejor score >= 0.45.
        if (!mejor) {
          for (const c of candidatos) {
            const key = `${c.kind}:${c.idx}`;
            if (usados.has(key)) continue;
            const s = scoreCoincidenciaExamenImport(p.texto, c.nombre);
            if (s >= 0.45 && (!mejor || s > mejor.score)) mejor = { c, score: s };
          }
        }
        if (!mejor) {
          noEncontrados.push(p);
          continue;
        }
        const key = `${mejor.c.kind}:${mejor.c.idx}`;
        usados.add(key);
        if (mejor.c.kind === 'pedido' && mejor.c.examenId != null) {
          nextPrecios[mejor.c.examenId] = p.precio;
        } else {
          nextExtrasPrecio[mejor.c.idx] = p.precio;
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
      }
      return { actualizados, noEncontrados, totalDetectados: precios.length };
    },
    [pedido?.examenes, itemsExtra]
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

  /**
   * Separamos `pedido.examenes` en perfiles del pedido (tipo_item=PERFIL) y exámenes
   * sueltos del pedido (tipo_item=EXAMEN). Los EXAMEN que ya estén cubiertos por algún
   * PERFIL del pedido se ocultan de la lista plana para no duplicar la información
   * (el cliente puede haber pedido "perfil X" y la BD haber recibido tanto el PERFIL
   * como los exámenes individuales).
   */
  const perfilesPedido = (pedido?.examenes ?? []).filter((e) => {
    const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
    return tipo === 'PERFIL' && !pedidoItemEstaEnBase(e);
  });

  const examenesFiltrados = (pedido?.examenes ?? [])
    .filter((e) => {
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      return tipo === 'EXAMEN' && !pedidoItemEstaEnBase(e);
    })
    .filter((e) => {
      // Si el examen está cubierto por un perfil del pedido, lo ocultamos del listado plano.
      if (e.examen_id == null) return true;
      return !examenesCubiertosPorPerfilPedido.has(Number(e.examen_id));
    })
    .filter(
      (e) =>
        !buscarExamen.trim() ||
        nombreExamenLegible({ nombre: e.nombre }, e.examen_id ?? e.id)
          .toLowerCase()
          .includes(buscarExamen.trim().toLowerCase())
    )
    .filter((e) => {
      if (!soloConVariacion || desdeCliente) return true;
      const precioActual = preciosEditados[e.id] ?? e.precio_base;
      return Math.abs(precioActual - e.precio_base) > 0.001;
    });
  const ALTURA_TABLA_EXAMENES = Math.max(220, Math.min(400, Dimensions.get('window').height * 0.4));

  const renderExamenRow = ({ item: e }: { item: typeof examenesFiltrados[0] }) => {
    const precioActual = preciosEditados[e.id] ?? e.precio_base;
    const esDiferenteAlBase = Math.abs(precioActual - e.precio_base) > 0.001;
    const es20MasBarato = e.precio_base > 0 && precioActual <= e.precio_base * 0.8;
    const variacionMayor20 = e.precio_base > 0 && (precioActual - e.precio_base) / e.precio_base > 0.2;
    const iconoAlerta: 'warning' | 'information-circle-outline' = es20MasBarato ? 'warning' : esDiferenteAlBase ? 'warning' : 'information-circle-outline';
    const colorIcono = es20MasBarato ? '#c53030' : esDiferenteAlBase ? '#cc8800' : primaryColor;
    const mostrarBaseOverlay = !desdeCliente && precioBaseVisible === e.id;
    return (
      <View style={[styles.examenRow, { borderBottomColor: primaryColor + '15' }]}>
        <View style={styles.examenColNombre}>
          <ThemedText style={styles.examenNombre} numberOfLines={2}>
            {nombreExamenLegible({ nombre: e.nombre }, e.id)}
          </ThemedText>
        </View>
        <View style={styles.examenColCant}>
          <ThemedText style={styles.examenCantidad}>{e.cantidad}</ThemedText>
        </View>
        {!desdeCliente && (
          <View style={styles.examenColIcon}>
            <TouchableOpacity
              onLongPress={() => setPrecioBaseVisible(e.id)}
              onPressOut={() => setPrecioBaseVisible(null)}
              delayLongPress={300}
            >
              <Ionicons name={iconoAlerta} size={18} color={colorIcono} />
            </TouchableOpacity>
          </View>
        )}
        <View style={styles.examenColPrecio}>
          {mostrarBaseOverlay ? (
            <View
              style={[
                styles.input,
                styles.inputCompact,
                styles.precioBaseOverlay,
                { borderColor: primaryColor, backgroundColor: inputSurfaceColor },
              ]}
            >
              <ThemedText style={[styles.precioBaseText, { color: primaryColor }]}>
                {e.precio_base.toFixed(2)}
              </ThemedText>
            </View>
          ) : (
            <TextInput
              style={[
                styles.input,
                styles.inputCompact,
                { borderColor: primaryColor + '40', backgroundColor: inputSurfaceColor },
                !desdeCliente && (variacionMayor20 || es20MasBarato) && styles.inputWarning,
                !desdeCliente && es20MasBarato && styles.inputDanger,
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
          )}
        </View>
      </View>
    );
  };

  if (esperandoDatos) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
        <View style={[styles.loadingScreen, { backgroundColor: primaryColor + '08' }]}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={[styles.loadingText, { color: primaryColor }]}>Cargando...</ThemedText>
        </View>
        </View>
      </ThemedView>
    );
  }

  const headerAccent = desdeCliente ? '#0f766e' : '#7c3aed';
  const bannerTopPad = getSafeContentPaddingTop() + 16;
  const totalItemsCount =
    (pedido?.examenes?.filter((e) => {
      const tipo = e.tipo_item || (e.perfil_id ? 'PERFIL' : 'EXAMEN');
      if (
        tipo === 'EXAMEN' &&
        e.examen_id != null &&
        examenesCubiertosPorPerfilPedido.has(Number(e.examen_id))
      ) return false;
      return true;
    }).length ?? 0) + itemsExtra.length;

  const bannerNode = (
    <View style={[styles.banner, { backgroundColor: headerAccent, paddingTop: bannerTopPad }]}>
      <View style={styles.bannerTopRow}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.bannerBack}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="arrow-back" size={22} color="#ffffff" />
        </TouchableOpacity>
        <View style={styles.bannerEyebrow}>
          <Ionicons name="document-text-outline" size={13} color="#ffffff" />
          <ThemedText style={styles.bannerEyebrowText} lightColor="#ffffffcc" darkColor="#ffffffcc">
            {desdeCliente ? 'CLIENTE · NUEVA COTIZACIÓN' : 'VENTAS · NUEVA COTIZACIÓN'}
          </ThemedText>
        </View>
      </View>
      <ThemedText
        style={styles.bannerTitle}
        lightColor="#ffffff"
        darkColor="#ffffff"
        numberOfLines={2}
      >
        {cotizacionExistente && cotizacionExistente.estado === 'BORRADOR'
          ? 'Editar borrador'
          : cotizacionBaseIdParam
            ? 'Cotización complementaria'
            : 'Nueva cotización'}
      </ThemedText>
      <ThemedText
        style={styles.bannerSubtitle}
        lightColor="#ffffffcc"
        darkColor="#ffffffcc"
        numberOfLines={2}
      >
        {esComplementaria
          ? 'Cotiza solo lo que se agregó después de la cotización base (solicitudes aprobadas o ítems nuevos).'
          : desdeCliente
            ? 'Envía tu propuesta de precios al vendedor.'
            : 'Arma la oferta para tu cliente: ajusta precios, importa archivos y envía cuando esté lista.'}
      </ThemedText>
      {pedidoSeleccionado && pedido ? (
        <View style={styles.bannerStatsRow}>
          <View style={styles.bannerStatPill}>
            <Ionicons name="business-outline" size={13} color="#ffffffee" />
            <ThemedText style={styles.bannerStatLabel} lightColor="#ffffff" darkColor="#ffffff" numberOfLines={1}>
              {(pedidoDesdeApi?.cliente_nombre || pedidoContext?.cliente_nombre || clienteNombreMostrar || '—').slice(
                0,
                24
              )}
            </ThemedText>
          </View>
          <View style={styles.bannerStatPill}>
            <Ionicons name="flask-outline" size={13} color="#ffffffee" />
            <ThemedText style={styles.bannerStatValue} lightColor="#ffffff" darkColor="#ffffff">
              {totalItemsCount}
            </ThemedText>
            <ThemedText style={styles.bannerStatLabel} lightColor="#ffffffcc" darkColor="#ffffffcc">
              ítems
            </ThemedText>
          </View>
          <View style={styles.bannerStatPill}>
            <Ionicons name="cash-outline" size={13} color="#ffffffee" />
            <ThemedText style={styles.bannerStatValue} lightColor="#ffffff" darkColor="#ffffff">
              S/ {totalCotizacion.toFixed(2)}
            </ThemedText>
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {bannerNode}
        <View style={styles.scrollInner}>
        {!pedidoSeleccionado ? (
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
                    En el Excel, las columnas suelen agrupar perfiles (p. ej. Básico Oficina, Básico Sedes) bajo cada tipo
                    de EMO (Pre ocupacional, Periódico, etc.); las filas son exámenes y las X marcan lo incluido en cada
                    perfil. Lo que el sistema reconoce en el catálogo se ofrece aquí como ítems con precio; la definición
                    fina de perfiles EMO y su asignación puede hacerse a una o varias empresas del mismo grupo sin que
                    esto obligue a un pedido operativo previo.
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
                    onPress={() => {
                      setPedidoSeleccionado(p.id);
                      const precios: Record<number, number> = {};
                      p.examenes.forEach((e) => {
                        precios[e.id] = 0;
                      });
                      setPreciosEditados(precios);
                    }}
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
                <ThemedText style={styles.sectionTitle}>Cliente y precios (referencia)</ThemedText>
                <ThemedText style={styles.sectionSubtitle}>
                  Elija una empresa del grupo (o una representativa) y la sede para aplicar el catálogo. La misma oferta
                  puede replicarse u orientarse a otras empresas después.{' '}
                  <ThemedText style={{ fontWeight: '700' }}>Anclar a un pedido ya existente es opcional</ThemedText> (desplegable
                  más abajo); si no hay pedido, continúe solo con empresa y sede.
                </ThemedText>

                {cargandoEmpresasSedes ? (
                  <View style={styles.empresaLoader}>
                    <ActivityIndicator color={primaryColor} />
                    <ThemedText style={styles.empresaLoaderText}>Cargando empresas y sedes…</ThemedText>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.empresaCard,
                      { borderColor: primaryColor + '30', backgroundColor: cardBackground },
                    ]}
                  >
                    <ThemedText style={styles.empresaFieldLabel}>Buscar empresa (razón social o RUC)</ThemedText>
                    <View style={[styles.empresaSearchRow, { borderColor: primaryColor + '30' }]}>
                      <Ionicons name="search" size={18} color={primaryColor} />
                      <TextInput
                        style={styles.empresaSearchInput}
                        placeholder="Escriba para filtrar…"
                        placeholderTextColor="#999"
                        value={busquedaEmpresa}
                        onChangeText={setBusquedaEmpresa}
                      />
                    </View>
                    <TouchableOpacity
                      style={[styles.nuevaEmpresaRow, { borderColor: primaryColor + '40' }]}
                      onPress={() => router.push('/nueva-empresa')}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
                      <ThemedText style={[styles.nuevaEmpresaText, { color: primaryColor }]}>
                        Registrar empresa nueva
                      </ThemedText>
                      <Ionicons name="chevron-forward" size={18} color={primaryColor} style={{ opacity: 0.6 }} />
                    </TouchableOpacity>
                    <ScrollView style={styles.empresaList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                      {empresasFiltradas.slice(0, 80).map((e) => {
                        const sel = empresaElegida?.id === e.id;
                        return (
                          <TouchableOpacity
                            key={e.id}
                            style={[
                              styles.empresaRow,
                              { borderColor: primaryColor + (sel ? '99' : '20'), backgroundColor: sel ? primaryColor + '12' : 'transparent' },
                            ]}
                            onPress={() => {
                              setEmpresaElegida(e);
                            }}
                            activeOpacity={0.8}
                          >
                            <Ionicons name="business" size={18} color={primaryColor} />
                            <View style={{ flex: 1 }}>
                              <ThemedText style={styles.empresaNombre} numberOfLines={2}>
                                {e.razon_social || `Empresa #${e.id}`}
                              </ThemedText>
                              {e.ruc ? <ThemedText style={styles.empresaRuc}>RUC {e.ruc}</ThemedText> : null}
                            </View>
                            {sel && <Ionicons name="checkmark-circle" size={22} color={primaryColor} />}
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                    {empresasFiltradas.length > 80 && (
                      <ThemedText style={styles.empresaListHint}>Refine la búsqueda (se muestran 80 de {empresasFiltradas.length})</ThemedText>
                    )}

                    <ThemedText style={[styles.empresaFieldLabel, { marginTop: 12 }]}>Sede (precios del catálogo)</ThemedText>
                    <View style={styles.sedeChipsRow}>
                      {sedesLista.map((s) => {
                        const on = sedeElegidaId === s.id;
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
                            <ThemedText style={{ fontSize: 13, fontWeight: on ? '700' : '500' }}>{s.nombre}</ThemedText>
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
                        { backgroundColor: !empresaElegida || sedeElegidaId == null || creandoPedidoPorEmpresa ? '#94a3b8' : primaryColor },
                      ]}
                      disabled={!empresaElegida || sedeElegidaId == null || creandoPedidoPorEmpresa}
                      onPress={continuarConEmpresaYSede}
                      activeOpacity={0.9}
                    >
                      {creandoPedidoPorEmpresa ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="arrow-forward-circle" size={22} color="#fff" />
                          <ThemedText style={styles.btnContinuarEmpresaText}>
                            Continuar: crear oferta con esta empresa y sede
                          </ThemedText>
                        </>
                      )}
                    </TouchableOpacity>
                    <ThemedText style={[styles.empresaNotaPedido, { color: primaryColor + 'cc' }]}>
                      El sistema crea un pedido en «espera de cotización» para registrar la oferta; no equivale al pedido
                      operativo del cliente salvo que elija uno existente abajo.
                    </ThemedText>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.linkPedidosExistentes, { borderColor: primaryColor + '40' }]}
                  onPress={() => setMostrarPedidosExistentes((v) => !v)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="list" size={20} color={primaryColor} />
                  <ThemedText style={[styles.linkPedidosExistentesText, { color: primaryColor }]}>
                    {mostrarPedidosExistentes ? 'Ocultar' : 'Elegir un pedido ya existente' }
                  </ThemedText>
                  <Ionicons
                    name={mostrarPedidosExistentes ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={primaryColor}
                  />
                </TouchableOpacity>

                {mostrarPedidosExistentes && (
                  <>
            <ThemedText style={[styles.sectionTitle, { marginTop: 8 }]}>Pedidos en curso</ThemedText>
            <ThemedText style={styles.sectionSubtitle}>
              Opcional: use esto solo si el cliente ya generó un pedido en el sistema y la cotización debe ir ligada a ese
              número.
            </ThemedText>
            {((!desdeCliente || pedidosSinCotizacionBase.length > 5) && pedidosSinCotizacionBase.length > 0) && (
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

                <View style={[styles.filtroFechaSection, { borderTopColor: primaryColor + '15' }]}>
                    <ThemedText style={styles.filtroFechaLabel}>Rango de fechas</ThemedText>
                    <View style={styles.filtroFechaChips}>
                      {(
                        [
                          { key: 'todos', label: 'Todos' },
                          { key: 'semana', label: 'Esta semana' },
                          { key: '2semanas', label: '2 semanas' },
                          { key: '1mes', label: '1 mes' },
                          { key: '3meses', label: '3 meses' },
                        ] as const
                      ).map(({ key, label }) => (
                        <TouchableOpacity
                          key={key}
                          style={[
                            styles.filtroFechaChip,
                            { borderColor: primaryColor + '40' },
                            filtroFecha === key && { backgroundColor: primaryColor, borderColor: primaryColor },
                          ]}
                          onPress={() => setFiltroFecha(key)}
                          activeOpacity={0.7}
                        >
                          <ThemedText
                            style={[
                              styles.filtroFechaChipText,
                              { color: filtroFecha === key ? '#fff' : primaryColor },
                            ]}
                          >
                            {label}
                          </ThemedText>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                {(filtroEmpresa || filtroNumero || filtroFecha !== 'todos') && (
                  <TouchableOpacity
                    style={[styles.filtroLimpiar, { backgroundColor: primaryColor + '08', borderColor: primaryColor + '30' }]}
                    onPress={() => {
                      setFiltroEmpresa('');
                      setFiltroNumero('');
                      setFiltroFecha('todos');
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="refresh-outline" size={16} color={primaryColor} />
                    <ThemedText style={[styles.filtroLimpiarText, { color: primaryColor }]}>Limpiar filtros</ThemedText>
                  </TouchableOpacity>
                )}
                  </>
                )}
              </View>
            )}

            {pedidosSinCotizacion.length === 0 ? (
              <View style={[styles.emptyCard, { borderColor: primaryColor + '30', backgroundColor: cardBackground }]}>
                <Ionicons name="document-text-outline" size={48} color={primaryColor} />
                <ThemedText style={styles.emptyTitle}>Ningún pedido coincide con el filtro</ThemedText>
                <ThemedText style={styles.emptySubtitle}>
                  Use empresa + sede arriba o cree un pedido desde el tab Realizar pedido
                </ThemedText>
              </View>
            ) : (
              <View style={styles.pedidosList}>
                {pedidosSinCotizacion.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.pedidoCard, { borderColor: primaryColor + '40', backgroundColor: cardBackground }]}
                    onPress={() => {
                      setPedidoSeleccionado(p.id);
                      const precios: Record<number, number> = {};
                      p.examenes.forEach((e) => {
                        precios[e.id] = 0;
                      });
                      setPreciosEditados(precios);
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.pedidoCardIcon, { backgroundColor: primaryColor + '18' }]}>
                      <Ionicons name="cube-outline" size={24} color={primaryColor} />
                    </View>
                    <View style={styles.pedidoCardContent}>
                      <ThemedText style={[styles.pedidoNumero, { color: primaryColor }]}>
                        {p.numero_pedido}
                      </ThemedText>
                      <ThemedText style={styles.pedidoCliente}>{p.cliente_nombre}</ThemedText>
                    </View>
                    <Ionicons name="chevron-forward" size={22} color={primaryColor} />
                  </TouchableOpacity>
                ))}
              </View>
            )}
              </>
            )}
          </>
        )}
          </>
        ) : (
          <>
            <TouchableOpacity
              style={[
                styles.btnAtras,
                {
                  borderColor: headerAccent + '40',
                  backgroundColor: headerAccent + '0d',
                },
              ]}
              onPress={() => {
                setPedidoSeleccionado(null);
                setPreciosEditados({});
                if (!desdeCliente) {
                  setEmpresaElegida(null);
                  setMostrarPedidosExistentes(false);
                }
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="arrow-back-circle-outline" size={18} color={headerAccent} />
              <ThemedText style={[styles.btnAtrasText, { color: headerAccent }]}>
                {desdeCliente ? 'Cambiar pedido' : 'Cambiar empresa o pedido'}
              </ThemedText>
            </TouchableOpacity>

            <View
              style={[
                styles.contextCard,
                { borderColor: headerAccent + '30', backgroundColor: cardBackground },
              ]}
            >
              <View style={styles.contextRow}>
                <View style={[styles.contextIcon, { backgroundColor: headerAccent + '15' }]}>
                  <Ionicons name="business-outline" size={18} color={headerAccent} />
                </View>
                <View style={styles.contextCol}>
                  <ThemedText style={styles.contextLabel}>
                    {desdeCliente ? 'Pedido' : 'Empresa'}
                  </ThemedText>
                  <ThemedText style={styles.contextValue} numberOfLines={2}>
                    {desdeCliente
                      ? pedido?.numero_pedido ?? '—'
                      : pedidoDesdeApi?.cliente_nombre ||
                        pedidoContext?.cliente_nombre ||
                        '—'}
                  </ThemedText>
                </View>
              </View>
              <View style={[styles.contextDivider, { backgroundColor: headerAccent + '15' }]} />
              <View style={styles.contextRow}>
                <View style={[styles.contextIcon, { backgroundColor: headerAccent + '15' }]}>
                  <Ionicons
                    name={desdeCliente ? 'person-outline' : 'cube-outline'}
                    size={18}
                    color={headerAccent}
                  />
                </View>
                <View style={styles.contextCol}>
                  <ThemedText style={styles.contextLabel}>
                    {desdeCliente ? 'Cliente' : 'Pedido en sistema'}
                  </ThemedText>
                  <ThemedText style={styles.contextValue} numberOfLines={2}>
                    {desdeCliente ? clienteNombreMostrar : pedido?.numero_pedido ?? '—'}
                  </ThemedText>
                </View>
              </View>
            </View>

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
                  {esComplementaria
                    ? 'Exámenes adicionales a cotizar'
                    : desdeCliente
                      ? 'Propuesta de precios'
                      : 'Asignación de precios'}
                </ThemedText>
                <ThemedText style={styles.sectionSubtitle}>
                  {esComplementaria
                    ? 'Solo ítems nuevos respecto a la cotización base. Asigne precio a cada uno.'
                    : desdeCliente
                      ? 'Indique el precio que propone para cada examen.'
                      : 'Default S/ 0. Importa desde archivo o ajusta por % en lote.'}
                </ThemedText>
              </View>
            </View>

            {/* Herramientas: búsqueda, precios en lote, importar */}
            <View
              style={[
                styles.toolsCard,
                { borderColor: headerAccent + '22', backgroundColor: cardBackground },
              ]}
            >
              <View style={styles.toolsCardHead}>
                <View style={[styles.toolsCardHeadIcon, { backgroundColor: headerAccent + '14' }]}>
                  <Ionicons name="options-outline" size={18} color={headerAccent} />
                </View>
                <ThemedText style={[styles.toolsCardTitle, { color: textColor }]}>Herramientas</ThemedText>
              </View>

              <View style={[styles.toolsSection, { borderTopColor: borderSoft }]}>
                <View style={styles.toolsSearchHead}>
                  <ThemedText style={[styles.toolsSectionLabel, { color: mutedText }]}>
                    Buscar en la lista
                  </ThemedText>
                  {!desdeCliente ? (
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

              {!desdeCliente ? (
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
                    <ThemedText style={[styles.toolsSectionLabel, { color: mutedText }]}>
                      Importar desde archivo
                    </ThemedText>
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
              ) : null}
            </View>

            {!desdeCliente ? (
              <TouchableOpacity
                style={[
                  styles.listaAddRow,
                  {
                    borderColor: headerAccent + '45',
                    backgroundColor: headerAccent + '08',
                  },
                ]}
                onPress={() => setPickerVisible(true)}
                activeOpacity={0.85}
              >
                <View style={[styles.listaAddIcon, { backgroundColor: headerAccent + '18' }]}>
                  <Ionicons name="add" size={22} color={headerAccent} />
                </View>
                <View style={styles.listaAddTextCol}>
                  <ThemedText style={[styles.listaAddTitle, { color: textColor }]}>
                    Añadir perfil o examen
                  </ThemedText>
                  <ThemedText style={[styles.listaAddSub, { color: mutedText }]}>
                    Se sumará a la lista de abajo con los ítems del pedido
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={20} color={headerAccent} />
              </TouchableOpacity>
            ) : null}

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

            {(() => {
              // Vista unificada: agrupamos todos los ítems por perfil de origen, perfil suelto,
              // exámenes sueltos extras y los del pedido original.
              type GrupoTipo = 'pedido' | 'perfil' | 'sueltos' | 'perfil-uni';
              type GrupoExtra = {
                tipo: 'perfil' | 'sueltos' | 'perfil-uni';
                key: string;
                perfilId: number | null;
                tipoEmo: TipoEmo | null;
                nombre: string;
                indices: number[];
              };

              const mapaExtras = new Map<string, GrupoExtra>();
              itemsExtra.forEach((it, idx) => {
                let key: string;
                let nombre: string;
                let perfilId: number | null = null;
                let tipoEmo: TipoEmo | null = null;
                let tipo: GrupoExtra['tipo'] = 'sueltos';
                if (it.perfil_origen_id) {
                  perfilId = it.perfil_origen_id;
                  tipoEmo = (it.perfil_origen_tipo_emo as TipoEmo | null) ?? null;
                  key = `perfil-${perfilId}-${tipoEmo ?? ''}`;
                  nombre = it.perfil_origen_nombre || `Perfil #${perfilId}`;
                  tipo = 'perfil';
                } else if (it.tipo_item === 'PERFIL') {
                  perfilId = it.perfil_id ?? null;
                  tipoEmo = (it.tipo_emo as TipoEmo | null) ?? null;
                  key = `perfil-uni-${perfilId}-${tipoEmo ?? ''}-${idx}`;
                  nombre = it.nombre;
                  tipo = 'perfil-uni';
                } else {
                  key = 'sueltos';
                  nombre = 'Exámenes adicionales';
                  tipo = 'sueltos';
                }
                let g = mapaExtras.get(key);
                if (!g) {
                  g = { tipo, key, perfilId, tipoEmo, nombre, indices: [] };
                  mapaExtras.set(key, g);
                }
                g.indices.push(idx);
              });
              const gruposPerfiles = Array.from(mapaExtras.values()).filter(
                (g) => g.tipo === 'perfil' || g.tipo === 'perfil-uni'
              );
              const grupoSueltos = mapaExtras.get('sueltos');

              const COLOR_PEDIDO = esComplementaria ? '#ea580c' : primaryColor;
              const COLOR_PERFIL = '#7c3aed';
              const COLOR_SUELTOS = '#0ea5e9';

              const hayAlgo =
                examenesFiltrados.length > 0 || itemsExtra.length > 0;

              if (!hayAlgo) {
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
                          ? 'Apruebe solicitudes del cliente o pulse «Añadir perfil o examen» en la fila de arriba.'
                          : 'Pulse «Añadir perfil o examen» en la fila de arriba para incluir ítems.'}
                      </ThemedText>
                    )}
                  </View>
                );
              }

              const renderExtraRow = (idx: number, accent: string) => {
                const it = itemsExtra[idx];
                const esPerfilUni = it.tipo_item === 'PERFIL' && !it.perfil_origen_id;
                return (
                  <View key={`extra-${itemKey(it)}-${idx}`} style={[styles.examenRow, { borderBottomColor: accent + '15' }]}>
                    <View style={styles.examenColNombre}>
                      <ItemNombre item={it} style={styles.examenNombre} />
                      {esPerfilUni && it.tipo_emo ? (
                        <ThemedText style={styles.itemExtraMeta}>EMO {it.tipo_emo}</ThemedText>
                      ) : null}
                    </View>
                    <View style={styles.examenColCant}>
                      <ThemedText style={styles.examenCantidad}>{it.cantidad}</ThemedText>
                    </View>
                    {!desdeCliente && (
                      <TouchableOpacity
                        style={styles.examenColIcon}
                        onPress={() => setItemsExtra((prev) => prev.filter((_, i) => i !== idx))}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Ionicons name="trash-outline" size={16} color="#c53030" />
                      </TouchableOpacity>
                    )}
                    <View style={styles.examenColPrecio}>
                      {!desdeCliente ? (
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

              const renderPedidoRow = (e: typeof examenesFiltrados[0]) => {
                const accent = COLOR_PEDIDO;
                const precioActual = preciosEditados[e.id] ?? e.precio_base;
                const esDiferenteAlBase = Math.abs(precioActual - e.precio_base) > 0.001;
                const es20MasBarato = e.precio_base > 0 && precioActual <= e.precio_base * 0.8;
                const variacionMayor20 = e.precio_base > 0 && (precioActual - e.precio_base) / e.precio_base > 0.2;
                const iconoAlerta: 'warning' | 'information-circle-outline' = es20MasBarato ? 'warning' : esDiferenteAlBase ? 'warning' : 'information-circle-outline';
                const colorIcono = es20MasBarato ? '#c53030' : esDiferenteAlBase ? '#cc8800' : accent;
                const mostrarBaseOverlay = !desdeCliente && precioBaseVisible === e.id;
                return (
                  <View key={`pedido-${e.id}`} style={[styles.examenRow, { borderBottomColor: accent + '15' }]}>
                    <View style={styles.examenColNombre}>
                      <ThemedText style={styles.examenNombre} numberOfLines={2}>
                        {nombreExamenLegible({ nombre: e.nombre }, e.id)}
                      </ThemedText>
                    </View>
                    <View style={styles.examenColCant}>
                      <ThemedText style={styles.examenCantidad}>{e.cantidad}</ThemedText>
                    </View>
                    {!desdeCliente && (
                      <View style={styles.examenColIcon}>
                        <TouchableOpacity
                          onLongPress={() => setPrecioBaseVisible(e.id)}
                          onPressOut={() => setPrecioBaseVisible(null)}
                          delayLongPress={300}
                        >
                          <Ionicons name={iconoAlerta} size={18} color={colorIcono} />
                        </TouchableOpacity>
                      </View>
                    )}
                    <View style={styles.examenColPrecio}>
                      {mostrarBaseOverlay ? (
                        <View
                          style={[
                            styles.input,
                            styles.inputCompact,
                            styles.precioBaseOverlay,
                            { borderColor: accent, backgroundColor: inputSurfaceColor },
                          ]}
                        >
                          <ThemedText style={[styles.precioBaseText, { color: accent }]}>
                            {e.precio_base.toFixed(2)}
                          </ThemedText>
                        </View>
                      ) : (
                        <TextInput
                          style={[
                            styles.input,
                            styles.inputCompact,
                            { borderColor: accent + '40', backgroundColor: inputSurfaceColor },
                            !desdeCliente && (variacionMayor20 || es20MasBarato) && styles.inputWarning,
                            !desdeCliente && es20MasBarato && styles.inputDanger,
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
                children: React.ReactNode;
              }) => {
                const expandido = !!gruposExpandidos[params.groupKey];
                return (
                  <View
                    style={[
                      styles.grupoPerfilCard,
                      { borderColor: params.accent + '35', backgroundColor: cardBackground, borderLeftColor: params.accent },
                    ]}
                  >
                    <Pressable
                      onPress={() => toggleGrupo(params.groupKey)}
                      style={({ pressed }) => [
                        styles.grupoPerfilHeader,
                        pressed && { backgroundColor: params.accent + '08' },
                      ]}
                    >
                      <View style={[styles.grupoPerfilIcon, { backgroundColor: params.accent + '18' }]}>
                        <Ionicons name={params.icon} size={16} color={params.accent} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <ThemedText style={styles.grupoPerfilNombre} numberOfLines={2}>
                          {params.titulo}
                        </ThemedText>
                        <View style={styles.grupoPerfilMetaRow}>
                          {params.tipoEmo ? (
                            <View style={[styles.miniChip, { borderColor: params.accent + '55', backgroundColor: params.accent + '12' }]}>
                              <ThemedText style={[styles.miniChipText, { color: params.accent }]}>
                                EMO {params.tipoEmo}
                              </ThemedText>
                            </View>
                          ) : null}
                          <ThemedText style={styles.grupoPerfilMeta}>
                            {params.cantidad} examen{params.cantidad === 1 ? '' : 'es'}
                          </ThemedText>
                        </View>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <ThemedText style={[styles.grupoPerfilSubtotal, { color: params.accent }]}>
                          S/ {params.subtotal.toFixed(2)}
                        </ThemedText>
                        {params.onRemoveAll && !desdeCliente && (
                          <TouchableOpacity
                            onPress={params.onRemoveAll}
                            style={styles.grupoPerfilQuitar}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Ionicons name="close" size={12} color="#94a3b8" />
                            <ThemedText style={styles.grupoPerfilQuitarText}>Quitar todo</ThemedText>
                          </TouchableOpacity>
                        )}
                      </View>
                      <View style={[styles.grupoChevron, { backgroundColor: params.accent + '12' }]}>
                        <Ionicons
                          name={expandido ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color={params.accent}
                        />
                      </View>
                    </Pressable>
                    {expandido && (
                      <>
                        <View style={[styles.grupoExamenHeader, { backgroundColor: params.accent + '0c', borderBottomColor: params.accent + '20' }]}>
                          <View style={styles.examenColNombre}>
                            <ThemedText style={[styles.examenHeaderText, { color: params.accent }]}>Examen</ThemedText>
                          </View>
                          <View style={styles.examenColCant}>
                            <ThemedText style={[styles.examenHeaderText, { color: params.accent }]}>Cant.</ThemedText>
                          </View>
                          {!desdeCliente && <View style={styles.examenColIcon} />}
                          <View style={styles.examenColPrecio}>
                            <ThemedText style={[styles.examenHeaderText, styles.examenHeaderRight, { color: params.accent }]}>
                              Precio
                            </ThemedText>
                          </View>
                        </View>
                        {params.children}
                      </>
                    )}
                  </View>
                );
              };

              const subtotalPedido = examenesFiltrados.reduce(
                (acc, e) => acc + Number(preciosEditados[e.id] ?? e.precio_base) * Number(e.cantidad ?? 1),
                0
              );
              const subtotalSueltos = grupoSueltos
                ? grupoSueltos.indices.reduce(
                    (acc, i) => acc + Number(itemsExtra[i].precio_final || 0) * Number(itemsExtra[i].cantidad || 1),
                    0
                  )
                : 0;

              const todasLasKeys: string[] = [];
              if (examenesFiltrados.length > 0) todasLasKeys.push('pedido');
              perfilesPedido.forEach((p) => todasLasKeys.push(`perfil-pedido-${p.id}`));
              gruposPerfiles.forEach((g) => todasLasKeys.push(g.key));
              if (grupoSueltos && grupoSueltos.indices.length > 0) todasLasKeys.push('sueltos');
              const todosExpandidos = todasLasKeys.length > 0 && todasLasKeys.every((k) => gruposExpandidos[k]);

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
                  {examenesFiltrados.length > 0 && (
                    <React.Fragment key="grupo-pedido">
                      {renderGrupoCard({
                        groupKey: 'pedido',
                        tipo: 'pedido',
                        titulo: esComplementaria ? 'Exámenes nuevos en el pedido' : 'Exámenes del pedido',
                        accent: COLOR_PEDIDO,
                        icon: esComplementaria ? 'add-outline' : 'document-text-outline',
                        cantidad: examenesFiltrados.length,
                        subtotal: subtotalPedido,
                        children: examenesFiltrados.map(renderPedidoRow),
                      })}
                    </React.Fragment>
                  )}

                  {perfilesPedido.map((p) => {
                    const groupKey = `perfil-pedido-${p.id}`;
                    const precioActual = preciosEditados[p.id] ?? p.precio_base;
                    const snapshotKey = `${p.perfil_id}|${p.tipo_emo}`;
                    const examenesDelPerfil = examenesPorPerfilPedido[snapshotKey];
                    const tituloBase = p.perfil_nombre || p.nombre || `Perfil #${p.perfil_id}`;
                    const titulo = esComplementaria ? `Perfil nuevo · ${tituloBase}` : tituloBase;
                    return (
                      <React.Fragment key={groupKey}>
                        {renderGrupoCard({
                          groupKey,
                          tipo: 'perfil',
                          titulo,
                          accent: COLOR_PERFIL,
                          icon: 'albums-outline',
                          tipoEmo: (p.tipo_emo as TipoEmo | null) ?? null,
                          cantidad: p.cantidad,
                          subtotal: Number(precioActual) * Number(p.cantidad || 1),
                          children: (
                            <>
                              {/* Fila con el precio del perfil (1 precio por perfil completo). */}
                              <View style={[styles.examenRow, { borderBottomColor: COLOR_PERFIL + '15' }]}>
                                <View style={styles.examenColNombre}>
                                  <ThemedText style={styles.examenNombre} numberOfLines={2}>
                                    Precio del perfil
                                  </ThemedText>
                                  <ThemedText style={styles.itemExtraMeta}>
                                    Aplica a {p.cantidad} paciente{p.cantidad === 1 ? '' : 's'}
                                  </ThemedText>
                                </View>
                                <View style={styles.examenColCant}>
                                  <ThemedText style={styles.examenCantidad}>{p.cantidad}</ThemedText>
                                </View>
                                {!desdeCliente && <View style={styles.examenColIcon} />}
                                <View style={styles.examenColPrecio}>
                                  {!desdeCliente ? (
                                    <TextInput
                                      style={[
                                        styles.input,
                                        styles.inputCompact,
                                        { borderColor: COLOR_PERFIL + '40', backgroundColor: inputSurfaceColor },
                                      ]}
                                      keyboardType="decimal-pad"
                                      value={precioRawInput[p.id] ?? String(preciosEditados[p.id] ?? p.precio_base)}
                                      onChangeText={(t) => {
                                        const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
                                        const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
                                        const valid = match ? match[0] : '';
                                        if (soloNumerosYPunto !== valid) return;
                                        const num = parseFloat(valid) || 0;
                                        setPrecioRawInput((prev) => ({ ...prev, [p.id]: valid }));
                                        setPreciosEditados((prev) => ({ ...prev, [p.id]: num }));
                                      }}
                                    />
                                  ) : (
                                    <ThemedText style={styles.precioBaseText}>
                                      S/ {Number(precioActual).toFixed(2)}
                                    </ThemedText>
                                  )}
                                </View>
                              </View>
                              {/* Snapshot de exámenes incluidos (read-only). */}
                              {examenesDelPerfil === undefined ? (
                                <View style={[styles.examenRow, { borderBottomWidth: 0, justifyContent: 'center' }]}>
                                  <ActivityIndicator size="small" color={COLOR_PERFIL} />
                                </View>
                              ) : examenesDelPerfil.length > 0 ? (
                                <>
                                  <View style={[styles.snapshotHeader, { borderBottomColor: COLOR_PERFIL + '15' }]}>
                                    <Ionicons name="list-outline" size={12} color={COLOR_PERFIL} />
                                    <ThemedText style={[styles.snapshotHeaderText, { color: COLOR_PERFIL }]}>
                                      Exámenes incluidos en el perfil ({examenesDelPerfil.length})
                                    </ThemedText>
                                  </View>
                                  {examenesDelPerfil.map((ex) => (
                                    <View
                                      key={`perfil-${p.id}-ex-${ex.examen_id}`}
                                      style={styles.snapshotRow}
                                    >
                                      <Ionicons name="ellipse" size={5} color={COLOR_PERFIL} />
                                      <ThemedText style={styles.snapshotRowText} numberOfLines={2}>
                                        {ex.nombre_examen}
                                      </ThemedText>
                                    </View>
                                  ))}
                                </>
                              ) : null}
                            </>
                          ),
                        })}
                      </React.Fragment>
                    );
                  })}

                  {gruposPerfiles.map((g) => {
                    const subtotal = g.indices.reduce(
                      (acc, i) => acc + Number(itemsExtra[i].precio_final || 0) * Number(itemsExtra[i].cantidad || 1),
                      0
                    );
                    return (
                      <React.Fragment key={g.key}>
                        {renderGrupoCard({
                          groupKey: g.key,
                          tipo: g.tipo === 'perfil-uni' ? 'perfil-uni' : 'perfil',
                          titulo: esComplementaria ? `Perfil adicional · ${g.nombre}` : g.nombre,
                          accent: COLOR_PERFIL,
                          icon: 'albums-outline',
                          tipoEmo: g.tipoEmo,
                          cantidad: g.indices.length,
                          subtotal,
                          onRemoveAll: () => {
                            const ids = new Set(g.indices);
                            setItemsExtra((prev) => prev.filter((_, i) => !ids.has(i)));
                          },
                          children: g.indices.map((idx) => renderExtraRow(idx, COLOR_PERFIL)),
                        })}
                      </React.Fragment>
                    );
                  })}

                  {grupoSueltos && grupoSueltos.indices.length > 0 && (
                    <React.Fragment key="grupo-sueltos">
                      {renderGrupoCard({
                        groupKey: 'sueltos',
                        tipo: 'sueltos',
                        titulo: esComplementaria ? 'Exámenes agregados manualmente' : 'Exámenes adicionales',
                        accent: COLOR_SUELTOS,
                        icon: 'flask-outline',
                        cantidad: grupoSueltos.indices.length,
                        subtotal: subtotalSueltos,
                        children: grupoSueltos.indices.map((idx) => renderExtraRow(idx, COLOR_SUELTOS)),
                      })}
                    </React.Fragment>
                  )}
                </View>
              );
            })()}

            {!desdeCliente && (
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
                  <ThemedText style={styles.totalCardSubLabel}>
                    {esComplementaria
                      ? `${totalItemsCount} ítem${totalItemsCount === 1 ? '' : 's'} adicional${totalItemsCount === 1 ? '' : 'es'} (sin la base)`
                      : `${totalItemsCount} ítem${totalItemsCount === 1 ? '' : 's'} · ${pedido?.examenes?.length ?? 0} del pedido + ${itemsExtra.length} extra${itemsExtra.length === 1 ? '' : 's'}`}
                  </ThemedText>
                </View>
                <ThemedText style={[styles.totalCardValue, { color: headerAccent }]}>
                  S/ {totalCotizacion.toFixed(2)}
                </ThemedText>
              </View>
            )}
          </>
        )}
        </View>
      </ScrollView>

      {pedidoSeleccionado && (
        <View
          style={[
            styles.footer,
            { borderTopColor: primaryColor + '15', backgroundColor: cardBackground },
          ]}
        >
          {!desdeCliente && requiereAprobacionManager && (
            <View style={[styles.notasManagerWrap, { borderColor: primaryColor + '30' }]}>
              <ThemedText style={[styles.notasManagerLabel, { color: primaryColor }]}>Notas al manager (opcional)</ThemedText>
              <TextInput
                style={[styles.notasManagerInput, { borderColor: primaryColor + '40', backgroundColor: inputSurfaceColor }]}
                placeholder="Ej: Descuento por volumen acordado con el cliente"
                placeholderTextColor="#999"
                value={notasAlManager}
                onChangeText={setNotasAlManager}
                multiline
                numberOfLines={2}
              />
            </View>
          )}
          <View style={styles.footerRowChips}>
            <TouchableOpacity
              style={[styles.footerChip, { borderColor: primaryColor + '40' }]}
              onPress={handleCancelar}
            >
              <Ionicons name="close-circle-outline" size={20} color={primaryColor} />
              <ThemedText style={[styles.footerChipText, { color: primaryColor }]}>Cancelar</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.footerChip, { borderColor: primaryColor, backgroundColor: primaryColor + '10' }]}
              onPress={handleGuardarCambios}
              disabled={!buildItems().length}
            >
              <Ionicons name="save-outline" size={20} color={primaryColor} />
              <ThemedText style={[styles.footerChipText, { color: primaryColor }]}>Borrador</ThemedText>
            </TouchableOpacity>
          </View>
          {!desdeCliente && requiereAprobacionManager && (
            <TouchableOpacity
              style={[styles.btnEnviarManager, { backgroundColor: '#9a3412' }]}
              onPress={handleEnviarAlManager}
              disabled={enviandoAlManager || !buildItems().length}
            >
              {enviandoAlManager ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="briefcase-outline" size={20} color="#fff" />
                  <ThemedText style={styles.btnCrearText}>Enviar al manager (variación &gt; 20%)</ThemedText>
                </>
              )}
            </TouchableOpacity>
          )}
          {!desdeCliente && (
            <TouchableOpacity
              style={[
                styles.btnEnviarClienteFull,
                { backgroundColor: primaryColor },
                !buildItems().length && { opacity: 0.5 },
              ]}
              onPress={handleEnviarAlCliente}
              disabled={enviandoAlCliente || !buildItems().length}
            >
              {enviandoAlCliente ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="send" size={22} color="#fff" />
                  <ThemedText style={styles.btnCrearText}>Enviar al cliente</ThemedText>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      )}

      </View>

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

      <PerfilExamenPicker
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        empresaId={pedido?.empresa_id ?? null}
        sedeId={pedido?.sede_id ?? null}
        onSelect={async (sel: PickerSelection) => {
          if (sel.tipo_item === 'PERFIL') {
            // Expandimos el perfil a sus exámenes constituyentes para que el
            // vendedor pueda asignar precio a cada uno.
            try {
              const examenes = await obtenerExamenesPorTipo(sel.perfil_id, sel.tipo_emo);
              const idsExistentes = new Set(
                itemsExtra
                  .filter((it) => it.perfil_origen_id === sel.perfil_id && it.perfil_origen_tipo_emo === sel.tipo_emo)
                  .map((it) => it.examen_id)
              );
              const nuevos: ItemExtra[] = (examenes ?? [])
                .filter((e) => !idsExistentes.has(e.examen_id))
                .map((e) => ({
                  tipo_item: 'EXAMEN' as const,
                  perfil_id: null,
                  tipo_emo: null,
                  examen_id: e.examen_id,
                  nombre: nombreExamenLegible({ examen_nombre: e.nombre_examen }, e.examen_id),
                  cantidad: 1,
                  precio_base: Number(e.precio ?? 0),
                  precio_final: 0,
                  perfil_origen_id: sel.perfil_id,
                  perfil_origen_nombre: sel.nombre,
                  perfil_origen_tipo_emo: sel.tipo_emo,
                }));
              if (nuevos.length > 0) {
                setItemsExtra((prev) => [...prev, ...nuevos]);
                // Auto-expandir el perfil recién añadido para que el usuario lo vea.
                setGruposExpandidos((prev) => ({
                  ...prev,
                  [`perfil-${sel.perfil_id}-${sel.tipo_emo ?? ''}`]: true,
                }));
              } else if (examenes.length === 0) {
                Alert.alert(
                  'Perfil sin exámenes',
                  'Este perfil no tiene exámenes definidos para el tipo EMO seleccionado.'
                );
              }
            } catch (e) {
              Alert.alert(
                'No se pudo añadir el perfil',
                e instanceof Error ? e.message : 'Inténtelo nuevamente.'
              );
            } finally {
              setPickerVisible(false);
            }
            return;
          }

          // Examen suelto.
          const base: ItemExtra = {
            tipo_item: 'EXAMEN',
            perfil_id: null,
            tipo_emo: null,
            examen_id: sel.examen_id,
            nombre: sel.nombre,
            cantidad: sel.cantidad ?? 1,
            precio_base: Number(sel.precio_base ?? 0),
            precio_final: 0,
          };
          setItemsExtra((prev) => {
            const k = itemKey(base);
            if (prev.some((x) => itemKey(x) === k && !x.perfil_origen_id)) return prev;
            return [...prev, base];
          });
          // Auto-expandir el grupo "sueltos" para que el examen recién añadido se vea.
          setGruposExpandidos((prev) => ({ ...prev, sueltos: true }));
          setPickerVisible(false);
        }}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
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
  },
  loadingText: { fontSize: 16, fontWeight: '600' },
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
  bannerEyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bannerEyebrowText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  bannerTitle: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 34,
    marginBottom: 6,
  },
  bannerSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  bannerStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },
  bannerStatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#ffffff20',
    borderWidth: 1,
    borderColor: '#ffffff33',
  },
  bannerStatValue: { fontSize: 13, fontWeight: '800', letterSpacing: -0.2 },
  bannerStatLabel: { fontSize: 12, fontWeight: '600' },
  scroll: { flex: 1 },
  content: { paddingBottom: 24 },
  scrollInner: { paddingHorizontal: 20, paddingTop: 20 },
  sectionTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2, marginBottom: 2 },
  sectionSubtitle: { fontSize: 13, lineHeight: 19, opacity: 0.7 },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 6,
    marginBottom: 12,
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
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 18,
    gap: 12,
  },
  contextRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  contextIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextCol: { flex: 1, minWidth: 0 },
  contextLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, opacity: 0.6, textTransform: 'uppercase' },
  contextValue: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  contextDivider: { height: StyleSheet.hairlineWidth, marginVertical: 2, opacity: 0.8 },
  protocoloHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  protocoloHintCol: { flex: 1, gap: 10 },
  protocoloHintText: { fontSize: 13, lineHeight: 19, opacity: 0.9 },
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
  toolsPctRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10, marginTop: 4 },
  toolsPctInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 46,
    gap: 6,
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
    paddingHorizontal: 12,
    borderBottomWidth: 1.5,
  },
  examenHeaderText: { fontSize: 12, fontWeight: '700' },
  examenHeaderRight: { textAlign: 'right' },
  examenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  examenColNombre: { flex: 1, minWidth: 0, paddingRight: 8 },
  examenColCant: { width: 44, alignItems: 'center', justifyContent: 'center' },
  examenColIcon: { width: 24, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  examenColPrecio: { width: 92, alignItems: 'flex-end', justifyContent: 'center' },
  examenNombre: { fontSize: 13, fontWeight: '600' },
  examenCantidad: { fontSize: 14, fontWeight: '600' },
  precioBaseOverlay: {
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  precioBaseText: { fontSize: 14, fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 15,
    textAlign: 'right',
  },
  inputCompact: { minWidth: 68, width: 68 },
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
  grupoPerfilCard: {
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: 14,
    overflow: 'hidden',
  },
  grupoPerfilHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  grupoPerfilIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grupoPerfilNombre: { fontSize: 14, fontWeight: '700' },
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
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopWidth: 1,
  },
  notasManagerWrap: {
    marginBottom: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  notasManagerLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  notasManagerInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 56,
    textAlignVertical: 'top',
  },
  footerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'stretch',
  },
  btnFooter: {
    flex: 1,
    minWidth: 90,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  btnFooterIcon: {
    paddingHorizontal: 16,
  },
  btnGuardarBorrador: { borderWidth: 1.5 },
  footerRowChips: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  footerChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  footerChipText: { fontSize: 14, fontWeight: '600' },
  btnEnviarManager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 10,
  },
  btnEnviarClienteFull: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 14,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.12, shadowRadius: 6 },
      android: { elevation: 3 },
    }),
  },
  btnFooterText: { fontWeight: '600', fontSize: 14, paddingVertical: 14, paddingHorizontal: 16 },
  btnFooterLabel: { fontWeight: '600', fontSize: 14 },
  btnCrear: {},
  btnCrearText: { color: '#fff' },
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
  nuevaEmpresaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 8,
    marginBottom: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  nuevaEmpresaText: { flex: 1, fontSize: 14, fontWeight: '600' },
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
});
