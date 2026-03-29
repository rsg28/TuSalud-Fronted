import { useState, useEffect, useMemo, useCallback } from 'react';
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
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useNavigation } from '@react-navigation/native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import type { Pedido as PedidoApi } from '@/hooks/usePedidos';
import { useUser } from '@/contexts/UserContext';
import { useEmpresaUsuario } from '@/hooks/useEmpresaUsuario';
import type { Empresa } from '@/hooks/useEmpresas';
import type { Cotizacion } from '@/constants/ventasData';
import { useIsDesktop } from '@/hooks/use-is-web';

/** Item de lista para esta pantalla: datos del API sin examenes (se cargan al seleccionar). */
type PedidoListItem = {
  id: number;
  numero_pedido: string;
  cliente_nombre: string;
  fecha_creacion: string;
  examenes: Array<{ id: number; nombre: string; cantidad: number; precio_base: number }>;
};

/** Normaliza examenes del API (examen_id, examen_nombre) al formato del formulario (id, nombre) */
function normalizeExamenesFromApi(examenes: Array<{ examen_id: number; examen_nombre?: string; cantidad?: number; precio_base?: number }>) {
  return (examenes ?? []).map((e) => ({
    id: e.examen_id,
    nombre: e.examen_nombre ?? `Examen ${e.examen_id}`,
    cantidad: Number(e.cantidad ?? 1),
    precio_base: Number(e.precio_base ?? 0),
  }));
}

/** Fecha de referencia para el filtro. En __DEV__ usamos fecha fija (demos en feb 2025). */
const getFechaReferencia = () => (__DEV__ ? new Date(2025, 1, 4) : new Date());

export default function NuevaCotizacionScreen() {
  const params = useLocalSearchParams<{ pedidoId?: string; desdeCliente?: string; cotizacionId?: string; cotizacionBaseId?: string }>();
  const desdeCliente = params.desdeCliente === '1';
  const primaryColor = useThemeColor({}, 'primary');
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

  const { pedidoIdParaCotizar, setPedidoIdParaCotizar } = useVentasContext();
  const {
    cotizaciones,
    listarCotizaciones,
    crearCotizacion: crearCotizacionApi,
    crearCotizacionComplementaria,
    actualizarCotizacion: actualizarCotizacionApi,
    obtenerCotizacion: obtenerCotizacionApi,
  } = useCotizaciones();
  const { listarPedidos, listarMisPedidos, obtenerPedido: obtenerPedidoApi } = usePedidos();

  const cotizacionIdParam = params.cotizacionId ? parseInt(params.cotizacionId, 10) : null;
  const cotizacionBaseIdParam = params.cotizacionBaseId ? parseInt(params.cotizacionBaseId, 10) : null;
  const [cotizacionExistenteApi, setCotizacionExistenteApi] = useState<Cotizacion | null>(null);
  const cotizacionExistente = cotizacionExistenteApi ?? (cotizacionIdParam ? cotizaciones.find((c) => c.id === cotizacionIdParam) : null);

  const [pedidoDesdeApi, setPedidoDesdeApi] = useState<{
    id: number;
    numero_pedido?: string;
    cliente_nombre?: string;
    examenes: Array<{ id: number; nombre: string; cantidad: number; precio_base: number }>;
  } | null>(null);
  const [examenesBaseComplementaria, setExamenesBaseComplementaria] = useState<number[]>([]);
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

  /** Mapear respuesta API a formato de lista (sin examenes; se cargan al seleccionar). */
  const mapApiPedidoToListItem = useCallback((p: PedidoApi): PedidoListItem => ({
    id: p.id,
    numero_pedido: p.numero_pedido ?? '',
    cliente_nombre: (p.empresa_nombre ?? '').trim(),
    fecha_creacion: (p.fecha_creacion ?? '').split('T')[0] || '',
    examenes: [],
  }), []);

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
          examenes,
        });
        setPreciosEditados((prev) => {
          const next = { ...prev };
          examenes.forEach((e) => {
            if (next[e.id] === undefined) next[e.id] = e.precio_base;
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
  }, [pedidoSeleccionado, params.pedidoId, pedidoDesdeApi?.id, obtenerPedidoApi]);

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
          const precios: Record<number, number> = {};
          cotizacionExistente.items.forEach((i) => {
            precios[i.examen_id] = i.precio_final;
          });
          setPreciosEditados(precios);
        } else if (desdeCliente) {
          const precios: Record<number, number> = {};
          pedido.examenes.forEach((e) => {
            precios[e.id] = 0;
          });
          setPreciosEditados(precios);
        } else {
          const precios: Record<number, number> = {};
          pedido.examenes.forEach((e) => {
            precios[e.id] = e.precio_base;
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
        // En complementarias, solo mostrar exámenes que no están en la cotización base
        if (cotizacionBaseIdParam && examenesBaseComplementaria.length > 0) {
          const excl = new Set(examenesBaseComplementaria);
          examenes = examenes.filter((e) => !excl.has(e.id));
        }
        setPedidoDesdeApi({
          id: res.id,
          numero_pedido: res.numero_pedido,
          // El backend devuelve empresa_nombre (JOIN empresas). Esto es lo que mostramos como "Cliente" en la cotización.
          cliente_nombre: String(res.empresa_nombre ?? '').trim(),
          examenes,
        });
        // Inicializar precios base solo para exámenes que aún no tengan precio asignado,
        // para no sobreescribir valores que vengan de una cotización existente.
        setPreciosEditados((prev) => {
          const next = { ...prev };
          examenes.forEach((e) => {
            if (next[e.id] === undefined) {
              next[e.id] = e.precio_base;
            }
          });
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setPedidoDesdeApi(null);
      });
    return () => { cancelled = true; };
  }, [params.pedidoId, obtenerPedidoApi, cotizacionBaseIdParam, examenesBaseComplementaria]);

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

  // Si venimos a crear una complementaria, cargamos la cotización base para saber qué exámenes ya están cotizados
  useEffect(() => {
    if (!cotizacionBaseIdParam) return;
    let cancelled = false;
    obtenerCotizacionApi(cotizacionBaseIdParam)
      .then((cot) => {
        if (!cancelled) {
          const ids = (cot.items ?? []).map((i: { examen_id: number }) => i.examen_id);
          setExamenesBaseComplementaria(ids);
        }
      })
      .catch(() => {
        if (!cancelled) setExamenesBaseComplementaria([]);
      });
    return () => { cancelled = true; };
  }, [cotizacionBaseIdParam, obtenerCotizacionApi]);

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

  /** Mostrar pantalla de carga hasta que listado y (si aplica) detalle del pedido estén listos. Sin datos dummy. */
  const esperandoDatos =
    loadingInicial || (pedidoSeleccionado != null && pedidoDesdeApi?.id !== pedidoSeleccionado);

  /** Cancelar: si es nueva → pedido individual; si se está editando borrador → tab cotizaciones */
  const handleCancelar = () => {
    if (cotizacionExistente && cotizacionExistente.estado === 'BORRADOR') {
      goToTabCotizaciones();
    } else {
      goToDetallePedido();
    }
  };

  const buildItems = () => {
    if (!pedido?.examenes) return [];
    return pedido.examenes.map((e) => ({
      examen_id: e.id,
      nombre: e.nombre,
      cantidad: e.cantidad,
      precio_base: e.precio_base,
      precio_final: preciosEditados[e.id] ?? e.precio_base,
    }));
  };

  /** Si algún precio final se desvía más del 20% del precio base, el vendedor debe enviar al manager. */
  const requiereAprobacionManager = useMemo(() => {
    if (!pedido?.examenes) return false;
    return pedido.examenes.some((e) => {
      const base = e.precio_base ?? 0;
      const final = preciosEditados[e.id] ?? base;
      if (base === 0) return false; // Sin base no hay variación porcentual → no exigir manager
      const variacion = Math.abs(final - base) / base;
      return variacion > 0.2;
    });
  }, [pedido?.examenes, preciosEditados]);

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

  const totalCotizacion = pedido?.examenes.reduce(
    (s, e) => s + (preciosEditados[e.id] ?? e.precio_base) * e.cantidad,
    0
  ) ?? 0;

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

  const restaurarPreciosBase = () => {
    if (!pedido) return;
    const base: Record<number, number> = {};
    pedido.examenes.forEach((e) => { base[e.id] = e.precio_base; });
    setPreciosEditados(base);
    setPrecioRawInput({});
  };

  const examenesFiltrados = (pedido?.examenes ?? [])
    .filter((e) => !buscarExamen.trim() || e.nombre.toLowerCase().includes(buscarExamen.trim().toLowerCase()))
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
          <ThemedText style={styles.examenNombre} numberOfLines={2}>{e.nombre}</ThemedText>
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
            <View style={[styles.input, styles.inputCompact, styles.precioBaseOverlay, { borderColor: primaryColor }]}>
              <ThemedText style={[styles.precioBaseText, { color: primaryColor }]}>
                {e.precio_base.toFixed(2)}
              </ThemedText>
            </View>
          ) : (
            <TextInput
              style={[
                styles.input,
                styles.inputCompact,
                { borderColor: primaryColor + '40' },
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

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>Nueva cotización</ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {!pedidoSeleccionado ? (
          <>
            <ThemedText style={styles.sectionTitle}>Seleccione un pedido</ThemedText>
            <ThemedText style={styles.sectionSubtitle}>
              {desdeCliente
                ? 'Elija el pedido para enviar su propuesta de cotización'
                : 'Elija el pedido para el cual desea crear la cotización'}
            </ThemedText>

            {/* Filtros: solo para vendedor o cuando hay muchos pedidos */}
            {(!desdeCliente || pedidosSinCotizacionBase.length > 5) && pedidosSinCotizacionBase.length > 0 && (
              <View style={[styles.filtrosContainer, { borderColor: primaryColor + '20', borderLeftColor: primaryColor }]}>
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

                {!desdeCliente && (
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
                )}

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
              <View style={[styles.emptyCard, { borderColor: primaryColor + '30' }]}>
                <Ionicons name="document-text-outline" size={48} color={primaryColor} />
                <ThemedText style={styles.emptyTitle}>No hay pedidos disponibles</ThemedText>
                <ThemedText style={styles.emptySubtitle}>
                  {desdeCliente
                    ? 'Todos tus pedidos ya tienen una cotización enviada o no están disponibles'
                    : 'Todos los pedidos ya tienen cotización o están rechazados'}
                </ThemedText>
              </View>
            ) : (
              <View style={styles.pedidosList}>
                {pedidosSinCotizacion.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.pedidoCard, { borderColor: primaryColor + '40' }]}
                    onPress={() => {
                      setPedidoSeleccionado(p.id);
                      const precios: Record<number, number> = {};
                      p.examenes.forEach((e) => {
                        precios[e.id] = e.precio_base;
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
            <TouchableOpacity
              style={[styles.btnAtras, { borderColor: primaryColor }]}
              onPress={() => {
                setPedidoSeleccionado(null);
                setPreciosEditados({});
              }}
            >
              <Ionicons name="arrow-back" size={18} color={primaryColor} />
              <ThemedText style={[styles.btnAtrasText, { color: primaryColor }]}>Cambiar pedido</ThemedText>
            </TouchableOpacity>

            <View style={[styles.infoCard, { borderColor: primaryColor + '25' }]}>
              <ThemedText style={[styles.infoLabel, { color: primaryColor }]}>Pedido</ThemedText>
              <ThemedText style={styles.infoValue}>{pedido?.numero_pedido}</ThemedText>
              <ThemedText style={styles.infoLabel}>Cliente</ThemedText>
              <ThemedText style={styles.infoValue}>{clienteNombreMostrar}</ThemedText>
            </View>

            <ThemedText style={styles.sectionTitle}>
              {desdeCliente ? 'Propuesta de precios' : 'Ajustar precios'}
            </ThemedText>
            <ThemedText style={styles.sectionSubtitle}>
              {desdeCliente
                ? 'Indique el precio que propone para cada examen.'
                : examenesFiltrados.length > 10
                  ? `${examenesFiltrados.length} exámenes. Use la búsqueda y acciones rápidas.`
                  : 'Modifique los precios. Use las acciones rápidas para aplicar cambios a todos.'}
            </ThemedText>

            {/* Acciones masivas */}
            <View style={[styles.bulkActions, { borderColor: primaryColor + '25' }]}>
              <ThemedText style={styles.bulkActionsLabel}>
                {desdeCliente ? 'Aplicar ajuste % a todos' : 'Aplicar a todos'}
              </ThemedText>
              <View style={styles.bulkActionsRow}>
                <View style={[styles.bulkInputWrap, { borderColor: primaryColor + '30' }]}>
                  <TextInput
                    style={styles.bulkInput}
                    placeholder="Ej: -10 o +5"
                    placeholderTextColor="#999"
                    keyboardType="numeric"
                    value={ajustePctInput}
                    onChangeText={setAjustePctInput}
                  />
                  <ThemedText style={styles.bulkInputSuffix}>%</ThemedText>
                </View>
                <TouchableOpacity
                  style={[styles.bulkBtn, { backgroundColor: primaryColor + '20', borderColor: primaryColor }]}
                  onPress={aplicarAjusteATodos}
                >
                  <ThemedText style={[styles.bulkBtnText, { color: primaryColor }]}>Aplicar</ThemedText>
                </TouchableOpacity>
                {!desdeCliente && (
                  <TouchableOpacity
                    style={[styles.bulkBtn, { borderColor: primaryColor + '50' }]}
                    onPress={restaurarPreciosBase}
                  >
                    <ThemedText style={[styles.bulkBtnText, { color: primaryColor }]}>Restaurar base</ThemedText>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Búsqueda siempre visible cuando hay pedido (útil con cientos de exámenes) */}
            <View style={[styles.buscarExamenWrap, { borderColor: primaryColor + '25' }]}>
              <Ionicons name="search" size={18} color={primaryColor} />
              <TextInput
                style={styles.buscarExamenInput}
                placeholder="Buscar examen..."
                placeholderTextColor="#999"
                value={buscarExamen}
                onChangeText={setBuscarExamen}
              />
            </View>

            {/* Filtro: solo exámenes con variación de precio - solo vendedor */}
            {!desdeCliente && (
              <TouchableOpacity
                style={[
                  styles.filtroVariacionChip,
                  { borderColor: primaryColor + '40' },
                  soloConVariacion && { backgroundColor: primaryColor, borderColor: primaryColor },
                ]}
                onPress={() => setSoloConVariacion((v) => !v)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name="pricetag"
                  size={16}
                  color={soloConVariacion ? '#fff' : primaryColor}
                  style={styles.filtroVariacionIcon}
                />
                <ThemedText
                  style={[
                    styles.filtroVariacionText,
                    { color: soloConVariacion ? '#fff' : primaryColor },
                  ]}
                >
                  Solo con variación de precio
                </ThemedText>
              </TouchableOpacity>
            )}

            <View style={[styles.examenesList, { borderColor: primaryColor + '20', height: ALTURA_TABLA_EXAMENES }]}>
              <View style={[styles.examenHeader, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '30' }]}>
                <View style={styles.examenColNombre}><ThemedText style={[styles.examenHeaderText, { color: primaryColor }]}>Examen</ThemedText></View>
                <View style={styles.examenColCant}><ThemedText style={[styles.examenHeaderText, { color: primaryColor }]}>Cant.</ThemedText></View>
                {!desdeCliente && <View style={styles.examenColIcon} />}
                <View style={styles.examenColPrecio}><ThemedText style={[styles.examenHeaderText, styles.examenHeaderRight, { color: primaryColor }]}>Precio</ThemedText></View>
              </View>
              {examenesFiltrados.length === 0 ? (
                <View style={styles.examenEmpty}>
                  <ThemedText style={styles.examenEmptyText}>
                    {buscarExamen.trim()
                      ? 'Ningún examen coincide con la búsqueda'
                      : soloConVariacion
                        ? 'Ningún examen tiene variación de precio'
                        : 'Sin exámenes'}
                  </ThemedText>
                </View>
              ) : (
                <FlatList
                  data={examenesFiltrados}
                  renderItem={renderExamenRow}
                  keyExtractor={(e) => String(e.id)}
                  extraData={{ preciosEditados, precioRawInput, desdeCliente, precioBaseVisible }}
                  style={styles.examenesFlatList}
                  contentContainerStyle={examenesFiltrados.length < 5 ? styles.examenesFlatListContent : undefined}
                  showsVerticalScrollIndicator={true}
                  initialNumToRender={12}
                  maxToRenderPerBatch={15}
                  windowSize={10}
                  removeClippedSubviews={Platform.OS === 'android'}
                />
              )}
            </View>

            {!desdeCliente && (
              <View style={[styles.totalRow, { borderTopColor: primaryColor + '30' }]}>
                <ThemedText style={styles.totalLabel}>Total cotización</ThemedText>
                <ThemedText style={[styles.totalValue, { color: primaryColor }]}>
                  S/ {totalCotizacion.toFixed(2)}
                </ThemedText>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {pedidoSeleccionado && (
        <View style={[styles.footer, { borderTopColor: primaryColor + '15' }]}>
          {!desdeCliente && requiereAprobacionManager && (
            <View style={[styles.notasManagerWrap, { borderColor: primaryColor + '30' }]}>
              <ThemedText style={[styles.notasManagerLabel, { color: primaryColor }]}>Notas al manager (opcional)</ThemedText>
              <TextInput
                style={[styles.notasManagerInput, { borderColor: primaryColor + '40' }]}
                placeholder="Ej: Descuento por volumen acordado con el cliente"
                placeholderTextColor="#999"
                value={notasAlManager}
                onChangeText={setNotasAlManager}
                multiline
                numberOfLines={2}
              />
            </View>
          )}
          <View style={styles.footerActions}>
            <TouchableOpacity
              style={[
                styles.btnFooter,
                styles.btnFooterIcon,
                styles.btnGuardarBorrador,
                { borderColor: primaryColor, backgroundColor: primaryColor + '08' },
              ]}
              onPress={handleCancelar}
            >
              <Ionicons name="close-circle-outline" size={26} color={primaryColor} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnFooter, styles.btnFooterIcon, styles.btnGuardarBorrador, { borderColor: primaryColor }]}
              onPress={handleGuardarCambios}
            >
              <Ionicons name="save-outline" size={26} color={primaryColor} />
            </TouchableOpacity>
            {!desdeCliente && requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnFooterText, styles.btnCrear, { backgroundColor: primaryColor }]}
                onPress={handleEnviarAlManager}
                disabled={enviandoAlManager}
              >
                {enviandoAlManager ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="person" size={20} color="#fff" />
                    <ThemedText style={styles.btnCrearText}>Enviar al manager</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
            {!desdeCliente && !requiereAprobacionManager && (
              <TouchableOpacity
                style={[styles.btnFooter, styles.btnFooterText, styles.btnCrear, { backgroundColor: primaryColor }]}
                onPress={handleEnviarAlCliente}
                disabled={enviandoAlCliente}
              >
                {enviandoAlCliente ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="send" size={20} color="#fff" />
                    <ThemedText style={styles.btnCrearText}>Enviar al cliente</ThemedText>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 8, marginRight: 8 },
  title: { fontSize: 22, flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24, paddingTop: 20 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  sectionSubtitle: { fontSize: 14, opacity: 0.7, marginBottom: 20 },
  filtrosContainer: {
    backgroundColor: '#fff',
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
    backgroundColor: '#fff',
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
    backgroundColor: '#fff',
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
    marginBottom: 20,
    alignSelf: 'flex-start',
  },
  btnAtrasText: { fontSize: 15, fontWeight: '600' },
  infoCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    marginBottom: 24,
  },
  infoLabel: { fontSize: 12, fontWeight: '600', opacity: 0.7, marginBottom: 4 },
  infoValue: { fontSize: 16, fontWeight: '600', marginBottom: 12 },
  bulkActions: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    marginBottom: 16,
    gap: 10,
  },
  bulkActionsLabel: { fontSize: 13, fontWeight: '600', opacity: 0.85 },
  bulkActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  bulkInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 100,
  },
  bulkInput: { flex: 1, fontSize: 15, color: '#333' },
  bulkInputSuffix: { fontSize: 14, fontWeight: '600', opacity: 0.7, marginLeft: 4 },
  bulkBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  bulkBtnText: { fontSize: 14, fontWeight: '600' },
  buscarExamenWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  buscarExamenInput: { flex: 1, fontSize: 15, color: '#333' },
  filtroVariacionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  filtroVariacionIcon: { marginRight: 6 },
  filtroVariacionText: { fontSize: 13, fontWeight: '600' },
  examenesList: {
    backgroundColor: '#fff',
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
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 20,
    marginTop: 20,
    borderTopWidth: 1,
  },
  totalLabel: { fontSize: 18, fontWeight: '700' },
  totalValue: { fontSize: 22, fontWeight: '700' },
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
  btnEnviarManager: { borderWidth: 1.5 },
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
});
