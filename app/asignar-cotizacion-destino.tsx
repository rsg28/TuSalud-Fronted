import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  TextInput,
  Alert,
  ScrollView,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useVentasContext } from '@/contexts/VentasContext';
import { useEmpresas, type Empresa } from '@/hooks/useEmpresas';
import { useGruposEmpresariales, type GrupoEmpresarial } from '@/hooks/useGruposEmpresariales';
import { useSedes, type Sede } from '@/hooks/useSedes';
import { usePedidos, type Pedido } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { useEmoPerfiles, type EmoTipo } from '@/hooks/useEmoPerfiles';
import type { CotizacionItemInput } from '@/hooks/useCotizaciones';
import type { PerfilProtocoloPropuesto } from '@/lib/extraerPerfilesProtocoloCotizacion';
import { invalidateByPrefix } from '@/lib/dataCache';

type PerfilEstado = PerfilProtocoloPropuesto;
/**
 * Modos de destino:
 *  - empresas: una empresa concreta (single-select).
 *  - grupos:   un grupo empresarial (todas sus empresas reciben cotización).
 *  - pedido:   un pedido existente (sin crear pedido nuevo).
 *  - global:   solo crea los perfiles como GLOBAL (disponibles para todas las empresas);
 *              no genera pedido ni cotización.
 */
type Modo = 'empresas' | 'grupos' | 'pedido' | 'global';

const SCREEN_MAX_WIDTH = 880;
const MAX_EMPRESAS_MOSTRADAS = 5;

/**
 * Items EXAMEN agregados desde los perfiles (fallback cuando un perfil no se
 * pudo persistir como `emo_perfiles` real, por ej. nombre duplicado).
 */
function perfilesAItemsExamenes(perfiles: PerfilEstado[]): CotizacionItemInput[] {
  const acumulado = new Map<
    number,
    {
      examen_id: number;
      nombre: string;
      nombre_cliente_protocolo?: string;
      cantidad: number;
      precio_base: number;
      precio_final: number;
    }
  >();
  for (const p of perfiles) {
    const examenesValidos = p.examenes.filter((e) => e.examen_id != null);
    if (examenesValidos.length === 0) continue;
    examenesValidos.forEach((e) => {
      const id = e.examen_id as number;
      const textoOrigen = (e.texto_origen ?? '').replace(/\s+/g, ' ').trim();
      const existente = acumulado.get(id);
      if (existente) {
        existente.cantidad += 1;
        existente.precio_final = Math.max(0, Number(e.precio_propuesto) || 0);
      } else {
        acumulado.set(id, {
          examen_id: id,
          nombre: e.nombre,
          nombre_cliente_protocolo: textoOrigen || undefined,
          cantidad: 1,
          precio_base: Number(e.precio_base) || 0,
          precio_final: Math.max(0, Number(e.precio_propuesto) || 0),
        });
      }
    });
  }
  return [...acumulado.values()].map((row) => ({
    tipo_item: 'EXAMEN' as const,
    perfil_id: null,
    tipo_emo: null,
    examen_id: row.examen_id,
    nombre: row.nombre,
    nombre_cliente_protocolo: row.nombre_cliente_protocolo,
    cantidad: row.cantidad,
    precio_base: Math.round(row.precio_base * 100) / 100,
    precio_final: Math.round(row.precio_final * 100) / 100,
  }));
}

/** Normaliza el tipo_emo del archivo a un EmoTipo válido para la BD. */
function normalizarTipoEmo(raw: string | null | undefined): EmoTipo | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'PREOC' || s === 'PREOCUPACIONAL' || s === 'INGRESO') return 'PREOC';
  if (s === 'ANUAL' || s === 'PERIODICO' || s === 'PERIÓDICO') return 'ANUAL';
  if (s === 'RETIRO') return 'RETIRO';
  if (s === 'VISITA') return 'VISITA';
  return null;
}

type AsignarDestinoFlow = 'cotizacion' | 'emo';

/** En web, `Alert.alert` a menudo no muestra diálogos; usamos APIs del navegador. */
function alertMessage(title: string, message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

function confirmEliminarGrupo(message: string): Promise<boolean> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return Promise.resolve(
      window.confirm(`${message}\n\nEsto no borra empresas, solo el grupo.`)
    );
  }
  return new Promise((resolve) => {
    Alert.alert(
      'Eliminar grupo',
      `${message}\n\nEsto no borra empresas, solo el grupo.`,
      [
        { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Eliminar', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}

export default function AsignarCotizacionDestinoScreen({
  flow = 'cotizacion',
}: {
  flow?: AsignarDestinoFlow;
}) {
  const flowEmo = flow === 'emo';
  const router = useRouter();
  const colorScheme = useColorScheme();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const inputSurfaceColor = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textColor = useThemeColor({}, 'text');
  const footerBg = useThemeColor({}, 'cardBackground');
  const footerBorder = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');

  const {
    cotizacionPerfilesPropuestos,
    setCotizacionPerfilesPropuestos,
    setCotizacionArchivoPreview,
    emoPerfilPerfilesPropuestos,
    setEmoPerfilPerfilesPropuestos,
    setEmoPerfilArchivoPreview,
    setPreviewCotizacionItems,
    setExamenesNoEncontrados,
  } = useVentasContext();

  const { getAllEmpresas } = useEmpresas();
  const { listarGrupos, crearGrupo, actualizarGrupo, eliminarGrupo, setEmpresasDeGrupo } = useGruposEmpresariales();
  const { listarSedes } = useSedes();
  const { listarPedidos, crearPedido } = usePedidos();
  const { crearCotizacion } = useCotizaciones();
  const {
    crearPerfil,
    guardarExamenesPorTipoReal,
    listarPerfiles,
    actualizarVisibilidad,
    obtenerExamenesPorTipo,
  } = useEmoPerfiles();

  const [modo, setModo] = useState<Modo>('empresas');
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [gruposLista, setGruposLista] = useState<GrupoEmpresarial[]>([]);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [cargando, setCargando] = useState(true);

  const [busquedaEmp, setBusquedaEmp] = useState('');
  const [busquedaGr, setBusquedaGr] = useState('');
  const [busquedaPed, setBusquedaPed] = useState('');
  const [busquedaEmpGrupo, setBusquedaEmpGrupo] = useState('');

  /** Single-select: la cotización va a UNA empresa. Para varias, usar Grupos. */
  const [empresaSeleccionada, setEmpresaSeleccionada] = useState<number | null>(null);
  const [grupoSeleccionado, setGrupoSeleccionado] = useState<number | null>(null);
  const [sedeId, setSedeId] = useState<number | null>(null);
  const [pedidoId, setPedidoId] = useState<number | null>(null);

  const [creando, setCreando] = useState(false);
  const [errorAsignar, setErrorAsignar] = useState<string | null>(null);

  // Crear grupo inline (tab Grupos)
  const [nuevoGrupoNombre, setNuevoGrupoNombre] = useState('');
  const [creandoGrupo, setCreandoGrupo] = useState(false);
  const [guardandoGrupoEmpresas, setGuardandoGrupoEmpresas] = useState(false);
  const [empresaIdsGrupoDraft, setEmpresaIdsGrupoDraft] = useState<number[]>([]);
  const [renombrandoGrupo, setRenombrandoGrupo] = useState(false);
  const [renombrarValor, setRenombrarValor] = useState('');
  const [guardandoNombreGrupo, setGuardandoNombreGrupo] = useState(false);
  const [eliminandoGrupo, setEliminandoGrupo] = useState(false);

  const perfiles: PerfilEstado[] = useMemo(
    () => (flowEmo ? emoPerfilPerfilesPropuestos : cotizacionPerfilesPropuestos) ?? [],
    [flowEmo, emoPerfilPerfilesPropuestos, cotizacionPerfilesPropuestos]
  );
  const itemsExamenes = useMemo(() => perfilesAItemsExamenes(perfiles), [perfiles]);
  const examenesVinculados = useMemo(
    () => perfiles.reduce((s, p) => s + p.examenes.filter((e) => e.examen_id != null).length, 0),
    [perfiles]
  );
  const totalItems = flowEmo ? examenesVinculados : itemsExamenes.length;

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    try {
      const [em, gr, sd, pe] = await Promise.all([
        getAllEmpresas().catch(() => [] as Empresa[]),
        listarGrupos({ with_empresas: true }).catch(() => [] as GrupoEmpresarial[]),
        listarSedes().catch(() => [] as Sede[]),
        listarPedidos({ limit: 100 }).catch(() => ({ pedidos: [] as Pedido[], page: 1, limit: 100 })),
      ]);
      setEmpresas(Array.isArray(em) ? em : []);
      setGruposLista(Array.isArray(gr) ? gr : []);
      setSedes(sd);
      const sActiva = sd.find((s) => s.activa) ?? sd[0];
      setSedeId((prev) => prev ?? (sActiva ? sActiva.id : null));
      setPedidos((pe.pedidos ?? []).filter((p) => p.estado !== 'CANCELADO'));
    } finally {
      setCargando(false);
    }
  }, [getAllEmpresas, listarGrupos, listarSedes, listarPedidos]);

  useEffect(() => {
    cargarTodo();
  }, [cargarTodo]);

  useFocusEffect(
    useCallback(() => {
      Promise.all([
        getAllEmpresas().catch(() => [] as Empresa[]),
        listarGrupos({ with_empresas: true }).catch(() => [] as GrupoEmpresarial[]),
      ]).then(([em, gr]) => {
        setEmpresas(Array.isArray(em) ? em : []);
        setGruposLista(Array.isArray(gr) ? gr : []);
      });
    }, [getAllEmpresas, listarGrupos])
  );

  const empresasFiltradas = useMemo(() => {
    const q = busquedaEmp.trim().toLowerCase();
    if (!q) return empresas;
    return empresas.filter((e) => {
      const nombre = (e.razon_social ?? e.nombres_completos ?? '').toLowerCase();
      const ruc = (e.ruc ?? '').toLowerCase();
      const grupos = (e.grupos ?? []).map((g) => g.nombre.toLowerCase()).join(' ');
      return nombre.includes(q) || ruc.includes(q) || grupos.includes(q);
    });
  }, [busquedaEmp, empresas]);

  const empresasFiltradasTop = useMemo(
    () => empresasFiltradas.slice(0, MAX_EMPRESAS_MOSTRADAS),
    [empresasFiltradas]
  );

  const gruposFiltrados = useMemo(() => {
    const q = busquedaGr.trim().toLowerCase();
    if (!q) return gruposLista;
    return gruposLista.filter((g) => g.nombre.toLowerCase().includes(q));
  }, [busquedaGr, gruposLista]);

  const pedidosFiltrados = useMemo(() => {
    const q = busquedaPed.trim().toLowerCase();
    if (!q) return pedidos;
    return pedidos.filter((p) => {
      const num = (p.numero_pedido ?? '').toLowerCase();
      const emp = (p.empresa_nombre ?? '').toLowerCase();
      return num.includes(q) || emp.includes(q);
    });
  }, [busquedaPed, pedidos]);

  const totalPropuesto = useMemo(() => {
    const seen = new Map<number, number>();
    perfiles.forEach((p) =>
      p.examenes.forEach((ex) => {
        if (ex.examen_id == null) return;
        seen.set(ex.examen_id, Math.max(0, Number(ex.precio_propuesto) || 0));
      })
    );
    return [...seen.values()].reduce((s, n) => s + n, 0);
  }, [perfiles]);

  const grupoActual = useMemo(
    () => (grupoSeleccionado != null ? gruposLista.find((g) => g.id === grupoSeleccionado) ?? null : null),
    [grupoSeleccionado, gruposLista]
  );

  useEffect(() => {
    if (!grupoActual) {
      setEmpresaIdsGrupoDraft([]);
      return;
    }
    setEmpresaIdsGrupoDraft((grupoActual.empresas ?? []).map((e) => e.id));
    setRenombrandoGrupo(false);
  }, [grupoActual]);

  const empresasFiltradasParaGrupo = useMemo(() => {
    const q = busquedaEmpGrupo.trim().toLowerCase();
    if (!q) return empresas;
    return empresas.filter((e) => {
      const nombre = (e.razon_social ?? e.nombres_completos ?? '').toLowerCase();
      const ruc = (e.ruc ?? '').toLowerCase();
      return nombre.includes(q) || ruc.includes(q);
    });
  }, [busquedaEmpGrupo, empresas]);

  /** Empresas que finalmente recibirán pedido + cotización. */
  const empresasDestino = useMemo(() => {
    if (modo === 'empresas') return empresaSeleccionada != null ? [empresaSeleccionada] : [];
    if (modo === 'grupos') return (grupoActual?.empresas ?? []).map((e) => e.id);
    return [];
  }, [modo, empresaSeleccionada, grupoActual]);

  const limpiarYIrACotizaciones = () => {
    setCotizacionPerfilesPropuestos(null);
    setCotizacionArchivoPreview(null);
    setPreviewCotizacionItems(null);
    setExamenesNoEncontrados(null);
    router.replace('/(tabs)/ventas-cotizaciones');
  };

  const limpiarYIrAEmoPerfiles = () => {
    setEmoPerfilPerfilesPropuestos(null);
    setEmoPerfilArchivoPreview(null);
    try {
      invalidateByPrefix('emo:perfiles:');
    } catch {
      /* best-effort */
    }
    router.replace('/emo-perfiles');
  };

  const handleCrearGrupoInline = useCallback(async () => {
    const nombre = nuevoGrupoNombre.trim();
    if (!nombre) return;
    setCreandoGrupo(true);
    try {
      const grupo = await crearGrupo({ nombre });
      setGruposLista((prev) => [...prev, grupo].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setGrupoSeleccionado(grupo.id);
      setEmpresaIdsGrupoDraft([]);
      setNuevoGrupoNombre('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo crear el grupo';
      Alert.alert('Error', msg);
    } finally {
      setCreandoGrupo(false);
    }
  }, [nuevoGrupoNombre, crearGrupo]);

  const handleGuardarEmpresasDelGrupo = useCallback(async () => {
    if (grupoSeleccionado == null) return;
    setGuardandoGrupoEmpresas(true);
    try {
      await setEmpresasDeGrupo(grupoSeleccionado, empresaIdsGrupoDraft);
      const gruposActualizados = await listarGrupos({ with_empresas: true }).catch(() => []);
      if (Array.isArray(gruposActualizados)) {
        setGruposLista(gruposActualizados);
      }
      setErrorAsignar(null);
      setGrupoSeleccionado(null);
      Alert.alert('Listo', 'Empresas del grupo actualizadas.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo guardar las empresas del grupo';
      Alert.alert('Error', msg);
    } finally {
      setGuardandoGrupoEmpresas(false);
    }
  }, [grupoSeleccionado, empresaIdsGrupoDraft, setEmpresasDeGrupo, listarGrupos]);

  const handleEditarNombreGrupo = useCallback(() => {
    if (!grupoActual) return;
    setRenombrarValor(grupoActual.nombre);
    setRenombrandoGrupo(true);
  }, [grupoActual]);

  const handleGuardarNombreGrupo = useCallback(async () => {
    if (grupoSeleccionado == null) return;
    const nuevo = renombrarValor.trim();
    if (!nuevo) return;
    if (grupoActual && nuevo === grupoActual.nombre) {
      setRenombrandoGrupo(false);
      return;
    }
    setGuardandoNombreGrupo(true);
    try {
      const actualizado = await actualizarGrupo(grupoSeleccionado, { nombre: nuevo });
      setGruposLista((prev) =>
        prev
          .map((g) => (g.id === grupoSeleccionado ? { ...g, nombre: actualizado.nombre } : g))
          .sort((a, b) => a.nombre.localeCompare(b.nombre))
      );
      setRenombrandoGrupo(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo renombrar el grupo';
      Alert.alert('Error', msg);
    } finally {
      setGuardandoNombreGrupo(false);
    }
  }, [grupoSeleccionado, grupoActual, renombrarValor, actualizarGrupo]);

  const handleEliminarGrupo = useCallback(async () => {
    if (grupoSeleccionado == null || !grupoActual) return;
    const nombreGrupo = grupoActual.nombre;
    const idToDelete = grupoSeleccionado;
    const ok = await confirmEliminarGrupo(`¿Seguro que quieres eliminar el grupo "${nombreGrupo}"?`);
    if (!ok) return;

    setEliminandoGrupo(true);
    try {
      await eliminarGrupo(idToDelete);
      const [gr, em] = await Promise.all([
        listarGrupos({ with_empresas: true }).catch(() => [] as GrupoEmpresarial[]),
        getAllEmpresas().catch(() => [] as Empresa[]),
      ]);
      if (Array.isArray(gr)) setGruposLista(gr);
      if (Array.isArray(em)) setEmpresas(em);
      setGrupoSeleccionado(null);
      setEmpresaIdsGrupoDraft([]);
      setRenombrandoGrupo(false);
      alertMessage('Listo', `Se eliminó el grupo "${nombreGrupo}".`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo eliminar el grupo';
      alertMessage('Error', msg);
    } finally {
      setEliminandoGrupo(false);
    }
  }, [grupoSeleccionado, grupoActual, eliminarGrupo, listarGrupos, getAllEmpresas]);

  /**
   * Resumen de la persistencia de perfiles propuestos.
   *
   * Permite al usuario ver, además del éxito, qué perfiles no se pudieron
   * crear y por qué (útil cuando un archivo trae muchos perfiles y sólo
   * algunos llegan al catálogo).
   */
  type PersistirPerfilesResumen = {
    creados: number;
    /**
     * Perfiles que ya existían y se actualizaron con la asignación del flujo
     * actual (empresa/grupo seleccionados en Paso 3) + exámenes del tipo EMO.
     */
    reasignados: number;
    /** Perfiles sin tipo EMO asignable (PREOC/ANUAL/RETIRO/VISITA). */
    sinTipoEmo: string[];
    /** Perfiles cuyos exámenes no se pudieron resolver al catálogo. */
    sinExamenesEnCatalogo: string[];
    /**
     * Perfiles con nombre que ya existía y NO pudieron actualizarse
     * (por ejemplo si la búsqueda por nombre falla o la API rechaza).
     */
    duplicados: string[];
  };

  /** Normaliza un nombre de perfil para comparación case/accents/space-insensitive. */
  function normalizarNombrePerfil(s: string): string {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  /**
   * En flujo EMO guardamos una instancia por tipo EMO para evitar que un mismo
   * perfil mezcle variantes (PREOC/ANUAL/RETIRO/VISITA) dentro del mismo ID.
   * Cuando el archivo no aporta un tipo claro (tablas tipo ADICIONALES,
   * CONDICIONAL, etc.), usamos el sufijo "(OTROS)" para listarlos en su pestaña.
   * Para OTROS añadimos el `sheet_name` como contexto: dentro de un mismo
   * archivo puede haber varias tablas que produzcan perfiles con el mismo
   * nombre (p. ej. "OPERATIVO" en ADICIONALES y en CONDICIONAL); usar el
   * banner de la tabla los diferencia visualmente y reduce las colisiones de
   * nombre en la BD.
   */
  function nombrePerfilPersistencia(p: PerfilEstado, tipo: EmoTipo | null): string {
    if (!flowEmo) return p.nombre;
    if (tipo) return `${p.nombre} (${tipo})`;
    const base = (p.nombre || '').trim();
    const sheet = (p.sheet_name || '').trim();
    if (sheet && sheet.toLowerCase() !== base.toLowerCase()) {
      return `${base} · ${sheet} (OTROS)`;
    }
    return `${base} (OTROS)`;
  }
  /** Tipo EMO con el que se guardan los exámenes (BD solo acepta los 4 estándar). */
  const TIPO_FALLBACK_OTROS: EmoTipo = 'PREOC';

  /**
   * Persiste cada perfil propuesto como `emo_perfiles` real.
   *
   * - Si `visibilidad === 'GLOBAL'` y no hay asignaciones: el perfil queda
   *   disponible para todas las empresas (no crea pedido/cotización aguas arriba).
   * - Si hay empresas o grupos asignados, se fuerza PRIVADO y se asigna.
   * - Si el nombre ya existe (HTTP 409) y la operación incluye asignaciones
   *   (PRIVADO + empresa/grupo), se REEMPLAZA la asignación del perfil con la
   *   selección del flujo actual (single empresa o grupo elegido), para evitar
   *   arrastrar empresas/grupos viejos.
   * - En ese caso, los exámenes del tipo EMO se guardan por UNION (merge)
   *   entre lo existente y lo nuevo del archivo, para no perder exámenes
   *   cuando un mismo perfil aparece repartido en varias tablas/secciones.
   *
   * Devuelve los items tipo PERFIL para la cotización + un resumen con los
   * perfiles persistidos / reasignados / no resolubles.
   */
  async function persistirPerfilesPropuestos(opts: {
    visibilidad: 'GLOBAL' | 'PRIVADO';
    empresaIds: number[];
    grupoIds: number[];
  }): Promise<{ items: CotizacionItemInput[]; resumen: PersistirPerfilesResumen }> {
    const items: CotizacionItemInput[] = [];
    const fallbackExamenes: PerfilEstado[] = [];
    const resumen: PersistirPerfilesResumen = {
      creados: 0,
      reasignados: 0,
      sinTipoEmo: [],
      sinExamenesEnCatalogo: [],
      duplicados: [],
    };

    // Cargamos perfiles existentes para poder fusionar asignaciones cuando
    // exista un perfil con el mismo nombre (caso típico al re-subir un
    // archivo). Si la lectura falla, seguimos: el catch tratará el 409
    // como duplicado puro (comportamiento previo).
    let existentesPorNombre = new Map<
      string,
      {
        id: number;
      }
    >();
    try {
      const existentes = await listarPerfiles();
      existentesPorNombre = new Map(
        existentes.map((e) => [
          normalizarNombrePerfil(e.nombre),
          {
            id: e.id,
          },
        ])
      );
    } catch {
      /* Si falla la lectura, seguimos con creación pura. */
    }

    for (const p of perfiles) {
      const tipoEmoDetectado = normalizarTipoEmo(p.tipo_emo);
      // En flujo EMO permitimos perfiles "Otros" (tipo=null): se persisten con
      // sufijo (OTROS) y los exámenes se guardan en un tipo de respaldo (PREOC)
      // para no perder datos. Fuera del flujo EMO (cotización) seguimos
      // exigiendo tipo válido para no romper la lógica de items PERFIL.
      const tipoEmo: EmoTipo | null = tipoEmoDetectado;
      const tipoEmoParaExamenes: EmoTipo = tipoEmoDetectado ?? TIPO_FALLBACK_OTROS;
      if (!flowEmo && !tipoEmoDetectado) {
        resumen.sinTipoEmo.push(p.nombre);
        fallbackExamenes.push(p);
        continue;
      }
      const examenesValidos = p.examenes.filter((e) => e.examen_id != null);
      if (examenesValidos.length === 0) {
        resumen.sinExamenesEnCatalogo.push(p.nombre);
        continue;
      }

      const precioPerfil = examenesValidos.reduce(
        (s, ex) => s + Math.max(0, Number(ex.precio_propuesto) || 0),
        0
      );
      const precioBase = examenesValidos.reduce(
        (s, ex) => s + (Number(ex.precio_base) || 0),
        0
      );
      const examenesNombreCliente = examenesValidos
        .map((e) => ({
          examen_id: e.examen_id as number,
          nombre_cliente: (e.texto_origen ?? '').replace(/\s+/g, ' ').trim(),
        }))
        .filter((x) => x.nombre_cliente.length > 0);
      const examenesIds = examenesValidos.map((e) => e.examen_id as number);
      const nombrePersistidoBase = nombrePerfilPersistencia(p, tipoEmo);

      const pushItemPerfil = (perfilId: number) => {
        if (!tipoEmo) return;
        items.push({
          tipo_item: 'PERFIL',
          perfil_id: perfilId,
          tipo_emo: tipoEmo,
          examen_id: null,
          nombre: p.nombre,
          cantidad: 1,
          precio_base: Math.round(precioBase * 100) / 100,
          precio_final: Math.round(precioPerfil * 100) / 100,
          ...(examenesNombreCliente.length > 0
            ? { examenes_nombre_cliente: examenesNombreCliente }
            : {}),
        });
      };

      const intentarCrear = async (nombreFinal: string) => {
        const perfilCreado = await crearPerfil({
          nombre: nombreFinal,
          visibilidad: opts.visibilidad,
          empresa_ids: opts.visibilidad === 'PRIVADO' ? opts.empresaIds : [],
          grupo_ids: opts.visibilidad === 'PRIVADO' ? opts.grupoIds : [],
        });
        await guardarExamenesPorTipoReal(perfilCreado.id, tipoEmoParaExamenes, examenesIds);
        return perfilCreado.id;
      };

      try {
        const nuevoId = await intentarCrear(nombrePersistidoBase);
        existentesPorNombre.set(normalizarNombrePerfil(nombrePersistidoBase), { id: nuevoId });
        resumen.creados += 1;
        pushItemPerfil(nuevoId);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        const yaExiste = /Ya existe|409|duplicad/i.test(msg);
        if (!yaExiste) {
          throw err;
        }

        // Caso OTROS: el usuario quiere conservar instancias distintas aunque
        // se repitan nombres (cada tabla del PDF genera su propio perfil con
        // un id de BD diferente). Reintentamos con sufijo numérico hasta crear.
        if (!tipoEmo) {
          let creado = false;
          for (let intento = 2; intento <= 20 && !creado; intento++) {
            const candidato = `${nombrePersistidoBase} (${intento})`;
            if (existentesPorNombre.has(normalizarNombrePerfil(candidato))) continue;
            try {
              const nuevoId = await intentarCrear(candidato);
              existentesPorNombre.set(normalizarNombrePerfil(candidato), { id: nuevoId });
              resumen.creados += 1;
              pushItemPerfil(nuevoId);
              creado = true;
            } catch (e2: unknown) {
              const m2 = e2 instanceof Error ? e2.message : '';
              if (!/Ya existe|409|duplicad/i.test(m2)) throw e2;
              // Si el sufijo también existe, seguimos incrementando.
            }
          }
          if (!creado) {
            resumen.duplicados.push(p.nombre);
            fallbackExamenes.push(p);
          }
          continue;
        }

        // Caso PREOC/ANUAL/RETIRO/VISITA: fusionamos con el perfil existente
        // (mismo nombre) para no duplicar perfiles con el mismo tipo EMO.
        const existente = existentesPorNombre.get(normalizarNombrePerfil(nombrePersistidoBase));
        const haySolicitudPrivada =
          opts.visibilidad === 'PRIVADO' &&
          (opts.empresaIds.length > 0 || opts.grupoIds.length > 0);

        if (!existente) {
          resumen.duplicados.push(p.nombre);
          fallbackExamenes.push(p);
          continue;
        }

        try {
          if (haySolicitudPrivada) {
            await actualizarVisibilidad(existente.id, {
              visibilidad: 'PRIVADO',
              empresa_ids: opts.empresaIds,
              grupo_ids: opts.grupoIds,
            });
          }
          // Merge (UNION) de IDs existentes + nuevos para no perder exámenes
          // cuando un mismo perfil aparece repartido en varias tablas/secciones.
          const existentesTipo = await obtenerExamenesPorTipo(existente.id, tipoEmoParaExamenes).catch(() => []);
          const idsExistentesTipo = (existentesTipo ?? [])
            .map((ex) => Number(ex.examen_id))
            .filter((id) => Number.isInteger(id) && id > 0);
          const idsMerge = Array.from(new Set<number>([...idsExistentesTipo, ...examenesIds]));
          await guardarExamenesPorTipoReal(existente.id, tipoEmoParaExamenes, idsMerge);
          resumen.reasignados += 1;
          pushItemPerfil(existente.id);
        } catch {
          resumen.duplicados.push(p.nombre);
          fallbackExamenes.push(p);
        }
      }
    }

    if (fallbackExamenes.length > 0) {
      items.push(...perfilesAItemsExamenes(fallbackExamenes));
    }

    // Invalidamos la caché del listado de Perfiles EMO para que al volver
    // a esa pantalla la lista se rehidrate con los perfiles recién creados
    // o reasignados (visibilidad/empresas/grupos actualizados).
    if (resumen.creados > 0 || resumen.reasignados > 0) {
      try {
        invalidateByPrefix('emo:perfiles:');
      } catch {
        /* best-effort */
      }
    }

    return { items, resumen };
  }

  /** Construye un mensaje legible con el resumen de persistencia. */
  function formatearResumenEmo(resumen: PersistirPerfilesResumen): string {
    const partes: string[] = [];
    const truncar = (lista: string[], max: number) =>
      lista.length <= max
        ? lista.join(', ')
        : `${lista.slice(0, max).join(', ')}, +${lista.length - max} más`;
    partes.push(
      `Se creó${resumen.creados !== 1 ? 'aron' : ''} ${resumen.creados} perfil${resumen.creados !== 1 ? 'es' : ''}.`
    );
    if (resumen.reasignados > 0) {
      partes.push(
        `Se actualizó${resumen.reasignados !== 1 ? 'aron' : ''} ${resumen.reasignados} perfil${resumen.reasignados !== 1 ? 'es' : ''} existente${resumen.reasignados !== 1 ? 's' : ''} con la nueva asignación.`
      );
    }
    if (resumen.duplicados.length > 0) {
      partes.push(
        `Ya existían y no se pudieron actualizar (${resumen.duplicados.length}): ${truncar(resumen.duplicados, 3)}.`
      );
    }
    if (resumen.sinExamenesEnCatalogo.length > 0) {
      partes.push(
        `Sin exámenes del catálogo (${resumen.sinExamenesEnCatalogo.length}): ${truncar(resumen.sinExamenesEnCatalogo, 3)}.`
      );
    }
    if (resumen.sinTipoEmo.length > 0) {
      partes.push(
        `Sin tipo EMO asignable (${resumen.sinTipoEmo.length}): ${truncar(resumen.sinTipoEmo, 3)}. Editá el tipo desde "Revisar perfiles".`
      );
    }
    return partes.join('\n');
  }

  const crearTodasLasCotizaciones = async () => {
    setErrorAsignar(null);

    if (perfiles.length === 0) {
      setErrorAsignar('Vuelve atrás y revisa los perfiles antes de continuar.');
      return;
    }
    if (totalItems === 0) {
      setErrorAsignar(
        'Los perfiles detectados no tienen exámenes vinculados al catálogo. Revisa el archivo o sube uno con coincidencias.'
      );
      return;
    }

    setCreando(true);
    try {
      if (flowEmo && modo === 'pedido') {
        setErrorAsignar('En perfiles EMO use empresa, grupo o catálogo global.');
        return;
      }

      if (flowEmo && modo === 'global') {
        const { items: created, resumen } = await persistirPerfilesPropuestos({
          visibilidad: 'GLOBAL',
          empresaIds: [],
          grupoIds: [],
        });
        if (created.length === 0) {
          setErrorAsignar(
            resumen.duplicados.length + resumen.sinExamenesEnCatalogo.length + resumen.sinTipoEmo.length > 0
              ? `No se creó ningún perfil global. Detalle:\n${formatearResumenEmo(resumen)}`
              : 'No se pudo crear ningún perfil global. Revisa los nombres (¿duplicados?).'
          );
          return;
        }
        Alert.alert('Perfiles globales', formatearResumenEmo(resumen));
        limpiarYIrAEmoPerfiles();
        return;
      }

      if (flowEmo && (modo === 'empresas' || modo === 'grupos')) {
        const ids = empresasDestino;
        if (modo === 'empresas' && empresaSeleccionada == null) {
          setErrorAsignar('Selecciona una empresa.');
          return;
        }
        if (modo === 'grupos' && (grupoSeleccionado == null || ids.length === 0)) {
          setErrorAsignar('Selecciona un grupo con empresas asignadas.');
          return;
        }
        const empresaIdsAsignar = modo === 'empresas' ? ids : [];
        const grupoIdsAsignar = modo === 'grupos' && grupoSeleccionado != null ? [grupoSeleccionado] : [];
        const { items: created, resumen } = await persistirPerfilesPropuestos({
          visibilidad: 'PRIVADO',
          empresaIds: empresaIdsAsignar,
          grupoIds: grupoIdsAsignar,
        });
        if (created.length === 0) {
          setErrorAsignar(
            resumen.duplicados.length + resumen.sinExamenesEnCatalogo.length + resumen.sinTipoEmo.length > 0
              ? `No se creó ningún perfil. Detalle:\n${formatearResumenEmo(resumen)}`
              : 'No se pudo crear ningún perfil. Revisa nombres duplicados o exámenes sin catálogo.'
          );
          return;
        }
        const titulo =
          resumen.creados > 0
            ? resumen.reasignados > 0
              ? 'Perfiles creados y actualizados'
              : 'Perfiles creados'
            : 'Perfiles actualizados';
        Alert.alert(titulo, formatearResumenEmo(resumen));
        limpiarYIrAEmoPerfiles();
        return;
      }

      if (modo === 'pedido') {
        if (pedidoId == null) {
          setErrorAsignar('Selecciona un pedido existente.');
          return;
        }
        await crearCotizacion({
          pedido_id: pedidoId,
          creador_tipo: 'VENDEDOR',
          items: itemsExamenes,
        });
        limpiarYIrACotizaciones();
        return;
      }

      // Modo GLOBAL: solo crea los perfiles como disponibles para todas las
      // empresas. NO crea pedido/cotización; ese flujo se hace luego desde
      // "Cotizaciones" o "Perfiles EMO" si se desea.
      if (modo === 'global') {
        const { items: created, resumen } = await persistirPerfilesPropuestos({
          visibilidad: 'GLOBAL',
          empresaIds: [],
          grupoIds: [],
        });
        if (created.length === 0) {
          setErrorAsignar(
            resumen.duplicados.length + resumen.sinExamenesEnCatalogo.length + resumen.sinTipoEmo.length > 0
              ? `No se creó ningún perfil global. Detalle:\n${formatearResumenEmo(resumen)}`
              : 'No se pudo crear ningún perfil global. Revisa los nombres (¿duplicados?).'
          );
          return;
        }
        Alert.alert('Perfiles globales creados', formatearResumenEmo(resumen));
        limpiarYIrACotizaciones();
        return;
      }

      const ids = empresasDestino;
      if (ids.length === 0 || sedeId == null) {
        setErrorAsignar(
          modo === 'empresas'
            ? 'Selecciona una empresa y una sede.'
            : 'Selecciona un grupo (con empresas miembros) y una sede.'
        );
        return;
      }

      const empresaIdsAsignar = modo === 'empresas' ? ids : [];
      const grupoIdsAsignar = modo === 'grupos' && grupoSeleccionado != null ? [grupoSeleccionado] : [];

      const { items: itemsPerfil } = await persistirPerfilesPropuestos({
        visibilidad: 'PRIVADO',
        empresaIds: empresaIdsAsignar,
        grupoIds: grupoIdsAsignar,
      });
      const itemsParaCotizacion = itemsPerfil.length > 0 ? itemsPerfil : itemsExamenes;

      const errores: string[] = [];
      let creadas = 0;
      for (const empresaId of ids) {
        try {
          const { pedido } = await crearPedido({
            empresa_id: empresaId,
            sede_id: sedeId,
            total_empleados: 0,
          });
          await crearCotizacion({
            pedido_id: pedido.id,
            creador_tipo: 'VENDEDOR',
            items: itemsParaCotizacion,
          });
          creadas += 1;
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : 'error desconocido';
          const empNombre =
            empresas.find((x) => x.id === empresaId)?.razon_social ?? `Empresa #${empresaId}`;
          errores.push(`${empNombre}: ${msg}`);
        }
      }
      if (errores.length > 0) {
        setErrorAsignar(
          `Creadas: ${creadas} · Con error: ${errores.length}\n${errores.slice(0, 3).join('\n')}`
        );
        if (creadas === 0) return;
      }
      limpiarYIrACotizaciones();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'No se pudo crear la cotización';
      setErrorAsignar(msg);
      Alert.alert('Error', msg);
    } finally {
      setCreando(false);
    }
  };

  /** Razón por la que el botón está disabled (string vacío = está OK). */
  const razonDisabled = useMemo(() => {
    if (creando) return 'Procesando…';
    if (perfiles.length === 0) return 'No hay perfiles cargados.';
    if (totalItems === 0) return 'Los perfiles no tienen exámenes vinculados al catálogo.';
    if (modo === 'empresas') {
      if (empresaSeleccionada == null) return 'Selecciona una empresa.';
      if (!flowEmo && sedeId == null) return 'Selecciona una sede.';
    } else if (modo === 'grupos') {
      if (grupoSeleccionado == null) return 'Selecciona un grupo.';
      if (empresasDestino.length === 0) return 'El grupo seleccionado no tiene empresas asignadas.';
      if (!flowEmo && sedeId == null) return 'Selecciona una sede.';
    } else if (modo === 'pedido') {
      if (pedidoId == null) return 'Selecciona un pedido existente.';
    }
    // modo === 'global' no requiere nada extra; basta con tener perfiles válidos.
    return '';
  }, [creando, perfiles.length, totalItems, modo, empresaSeleccionada, grupoSeleccionado, empresasDestino.length, sedeId, pedidoId]);

  const puedeContinuar = razonDisabled === '';

  const headerSubtitle = (
    <ThemedText style={styles.headerSubtitle}>
      {flowEmo
        ? 'Paso 3 de 3 · Elija a quién pertenecen estos perfiles (empresa, grupo o catálogo global).'
        : 'Paso 3 de 3 · Elija a quién facturar la cotización (empresa, grupo, pedido existente o catálogo global).'}
    </ThemedText>
  );

  /** Iniciales de un nombre para avatar (max 2 chars). */
  const inicialesEmpresa = (nombre: string): string => {
    const words = nombre.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  };

  const renderGroupEditor = () => {
    if (grupoSeleccionado == null) return null;
    return (
      <View style={[styles.groupEditorInline, { borderColor: primaryColor + '55', backgroundColor: primaryColor + '08' }]}>
        <View style={styles.groupEditorHeaderRow}>
          {renombrandoGrupo ? (
            <View style={[styles.searchWrap, { flex: 1, marginBottom: 0, backgroundColor: inputSurfaceColor, borderColor }]}>
              <Ionicons name="create-outline" size={16} color={textColor + '99'} />
              <TextInput
                style={[styles.searchInput, { color: textColor }]}
                value={renombrarValor}
                onChangeText={setRenombrarValor}
                placeholder="Nuevo nombre del grupo"
                placeholderTextColor={textColor + '88'}
                autoFocus
              />
              <Pressable
                onPress={handleGuardarNombreGrupo}
                disabled={!renombrarValor.trim() || guardandoNombreGrupo}
                style={({ pressed }) => [
                  styles.iconBtn,
                  {
                    backgroundColor:
                      !renombrarValor.trim() || guardandoNombreGrupo
                        ? primaryColor + '55'
                        : primaryColor,
                  },
                  pressed && { opacity: 0.85 },
                ]}
              >
                {guardandoNombreGrupo ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="checkmark" size={16} color="#fff" />
                )}
              </Pressable>
              <Pressable
                onPress={() => setRenombrandoGrupo(false)}
                style={({ pressed }) => [
                  styles.iconBtn,
                  { backgroundColor: 'transparent', borderWidth: 1, borderColor },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="close" size={16} color={textColor} />
              </Pressable>
            </View>
          ) : (
            <>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.groupEditorSubtitle}>Editar empresas miembros</ThemedText>
              </View>
              <View style={styles.groupEditorActions}>
                <Pressable
                  onPress={handleEditarNombreGrupo}
                  accessibilityLabel="Renombrar grupo"
                  style={({ pressed }) => [
                    styles.iconBtnGhost,
                    { borderColor: primaryColor + '55' },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="create-outline" size={16} color={primaryColor} />
                </Pressable>
                <Pressable
                  onPress={(e) => {
                    e?.stopPropagation?.();
                    void handleEliminarGrupo();
                  }}
                  disabled={eliminandoGrupo}
                  accessibilityLabel="Eliminar grupo"
                  style={({ pressed }) => [
                    styles.iconBtnGhost,
                    { borderColor: '#dc2626' + '55' },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  {eliminandoGrupo ? (
                    <ActivityIndicator size="small" color="#dc2626" />
                  ) : (
                    <Ionicons name="trash-outline" size={16} color="#dc2626" />
                  )}
                </Pressable>
              </View>
            </>
          )}
        </View>
        <View style={[styles.searchWrap, { backgroundColor: inputSurfaceColor, borderColor, marginTop: 8 }]}>
          <Ionicons name="search" size={16} color={textColor + '99'} />
          <TextInput
            value={busquedaEmpGrupo}
            onChangeText={setBusquedaEmpGrupo}
            placeholder="Buscar empresa para agregar al grupo…"
            placeholderTextColor={textColor + '88'}
            style={[styles.searchInput, { color: textColor }]}
          />
        </View>
        <View style={styles.groupEditorList}>
          {empresasFiltradasParaGrupo.slice(0, 12).map((e) => {
            const nombre = e.razon_social ?? e.nombres_completos ?? `Empresa #${e.id}`;
            const on = empresaIdsGrupoDraft.includes(e.id);
            return (
              <TouchableOpacity
                key={`grupo-empresa-${e.id}`}
                style={[
                  styles.groupEditorRow,
                  {
                    borderColor: on ? primaryColor : borderColor,
                    backgroundColor: on ? primaryColor + '12' : cardBackground,
                  },
                ]}
                onPress={() =>
                  setEmpresaIdsGrupoDraft((prev) =>
                    prev.includes(e.id) ? prev.filter((id) => id !== e.id) : [...prev, e.id]
                  )
                }
                activeOpacity={0.8}
              >
                <View
                  style={[
                    styles.checkbox,
                    {
                      borderRadius: 999,
                      backgroundColor: on ? primaryColor : 'transparent',
                      borderColor: on ? primaryColor : borderColor,
                    },
                  ]}
                >
                  {on && <Ionicons name="checkmark" size={14} color="#fff" />}
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.empresaNombre} numberOfLines={1}>
                    {nombre}
                  </ThemedText>
                  {e.ruc ? <ThemedText style={styles.empresaRuc}>RUC {e.ruc}</ThemedText> : null}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
        <Pressable
          onPress={handleGuardarEmpresasDelGrupo}
          disabled={guardandoGrupoEmpresas}
          style={({ pressed }) => [
            styles.saveGroupBtn,
            { backgroundColor: guardandoGrupoEmpresas ? primaryColor + '55' : primaryColor },
            pressed && { opacity: 0.85 },
          ]}
        >
          {guardandoGrupoEmpresas ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <ThemedText style={styles.saveGroupBtnText}>Guardar empresas en grupo</ThemedText>
          )}
        </Pressable>
      </View>
    );
  };

  const ctaText = (() => {
    if (flowEmo) {
      if (modo === 'global') {
        return perfiles.length > 1 ? `Crear ${perfiles.length} perfiles globales` : 'Crear perfil global';
      }
      if (modo === 'grupos') return 'Crear y asignar al grupo';
      return 'Crear y asignar a empresa';
    }
    if (modo === 'global') {
      return perfiles.length > 1 ? `Publicar ${perfiles.length} perfiles globales` : 'Publicar perfil global';
    }
    if (modo === 'pedido') return 'Crear cotización';
    if (modo === 'grupos' && empresasDestino.length > 1) {
      return `Crear ${empresasDestino.length} cotizaciones`;
    }
    return 'Crear cotización';
  })();

  return (
    <TuSaludScreenShell
      title={flowEmo ? 'Asignar perfiles EMO' : 'Asignar destino'}
      onBack={() => router.back()}
      maxContentWidth={SCREEN_MAX_WIDTH}
      headerSubtitle={headerSubtitle}
      footer={
        <View
          style={[
            styles.footer,
            {
              borderTopColor: footerBorder,
              backgroundColor: footerBg,
              ...Platform.select({
                ios: {
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: -3 },
                  shadowOpacity: 0.06,
                  shadowRadius: 8,
                },
                android: { elevation: 8 },
                default: {},
              }),
            },
          ]}
        >
          {!puedeContinuar && razonDisabled ? (
            <ThemedText style={[styles.disabledHint, { color: '#b45309' }]}>
              {razonDisabled}
            </ThemedText>
          ) : null}
          {errorAsignar ? (
            <View style={[styles.errorBox, { borderColor: '#b91c1c', backgroundColor: '#fef2f2' }]}>
              <Ionicons name="alert-circle-outline" size={18} color="#b91c1c" />
              <ThemedText style={styles.errorBoxText}>{errorAsignar}</ThemedText>
            </View>
          ) : null}
          <View style={styles.footerInline}>
            <TouchableOpacity
              style={[styles.footerBtnSecondary, { borderColor: primaryColor + '55' }]}
              onPress={() => router.back()}
              activeOpacity={0.85}
              disabled={creando}
            >
              <Ionicons name="arrow-back" size={18} color={primaryColor} />
              <ThemedText style={{ color: primaryColor, fontSize: 15, fontWeight: '700', marginLeft: 6 }}>
                Atrás
              </ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.footerBtn,
                { backgroundColor: !puedeContinuar ? '#94a3b8' : primaryColor },
              ]}
              onPress={crearTodasLasCotizaciones}
              activeOpacity={0.85}
              disabled={!puedeContinuar}
            >
              {creando ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <ThemedText lightColor="#fff" darkColor="#fff" style={styles.footerBtnText}>
                    {ctaText}
                  </ThemedText>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      }
    >
      {/* Stats hero del paso 3 */}
      <View style={styles.statsHeroRow}>
        <View
          style={[
            styles.statHeroTile,
            { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: primaryColor },
          ]}
        >
          <View style={[styles.statHeroIcon, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="layers-outline" size={18} color={primaryColor} />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.statHeroLabel}>Perfiles</ThemedText>
            <ThemedText style={[styles.statHeroValue, { color: primaryColor }]}>{perfiles.length}</ThemedText>
          </View>
        </View>
        <View
          style={[
            styles.statHeroTile,
            { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: '#16a34a' },
          ]}
        >
          <View style={[styles.statHeroIcon, { backgroundColor: '#16a34a14' }]}>
            <Ionicons name="flask-outline" size={18} color="#16a34a" />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.statHeroLabel}>Exámenes</ThemedText>
            <ThemedText style={[styles.statHeroValue, { color: '#16a34a' }]}>{totalItems}</ThemedText>
          </View>
        </View>
        {!flowEmo ? (
          <View
            style={[
              styles.statHeroTile,
              { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: '#8b5cf6' },
            ]}
          >
            <View style={[styles.statHeroIcon, { backgroundColor: '#8b5cf614' }]}>
              <Ionicons name="cash-outline" size={18} color="#8b5cf6" />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.statHeroLabel}>Total</ThemedText>
              <ThemedText style={[styles.statHeroValue, { color: '#8b5cf6' }]}>
                S/ {totalPropuesto.toFixed(2)}
              </ThemedText>
            </View>
          </View>
        ) : null}
      </View>

      {/* Selector de destino */}
      <ThemedText style={styles.modoSwitchLabel}>¿A quién se asignan?</ThemedText>
      <View
        style={[
          styles.modoSwitch,
          { backgroundColor: colorScheme === 'light' ? primaryColor + '10' : cardBackground, borderColor },
        ]}
      >
        {(
          [
            { id: 'empresas', label: 'Empresa', icon: 'business-outline' },
            { id: 'grupos', label: 'Grupo', icon: 'people-outline' },
            { id: 'global', label: 'Todas', icon: 'earth-outline' },
            ...(flowEmo
              ? []
              : [{ id: 'pedido', label: 'Pedido', icon: 'document-text-outline' as const }]),
          ] as Array<{ id: Modo; label: string; icon: keyof typeof Ionicons.glyphMap }>
        ).map((opt) => {
          const on = modo === opt.id;
          return (
            <TouchableOpacity
              key={opt.id}
              style={[styles.modoBtn, on && { backgroundColor: primaryColor }]}
              onPress={() => {
                setModo(opt.id);
                setErrorAsignar(null);
              }}
              activeOpacity={0.85}
            >
              <Ionicons name={opt.icon} size={13} color={on ? '#fff' : primaryColor} />
              <ThemedText style={[styles.modoBtnText, { color: on ? '#fff' : primaryColor }]}>
                {opt.label}
              </ThemedText>
            </TouchableOpacity>
          );
        })}
      </View>

      {cargando ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={{ marginTop: 8, opacity: 0.8 }}>Cargando…</ThemedText>
        </View>
      ) : modo === 'empresas' ? (
        <View>
          {!flowEmo ? (
          <View style={styles.sedeRow}>
            <ThemedText style={styles.sedeLabel}>Sede del catálogo:</ThemedText>
            <View style={styles.sedeChips}>
              {sedes.map((s) => {
                const on = sedeId === s.id;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[
                      styles.sedeChip,
                      {
                        backgroundColor: on ? primaryColor : 'transparent',
                        borderColor: on ? primaryColor : borderColor,
                      },
                    ]}
                    onPress={() => setSedeId(s.id)}
                    activeOpacity={0.8}
                  >
                    <ThemedText style={[styles.sedeChipText, { color: on ? '#fff' : textColor }]}>
                      {s.nombre}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          ) : null}

          <View style={[styles.searchWrap, { backgroundColor: inputSurfaceColor, borderColor: borderColor }]}>
            <Ionicons name="search" size={16} color={textColor + '99'} />
            <TextInput
              value={busquedaEmp}
              onChangeText={setBusquedaEmp}
              placeholder="Buscar empresa por nombre, RUC o grupo…"
              placeholderTextColor={textColor + '88'}
              style={[styles.searchInput, { color: textColor }]}
            />
          </View>

          <TouchableOpacity
            style={[styles.linkRow, { borderColor }]}
            onPress={() => router.push('/nueva-empresa')}
            activeOpacity={0.75}
          >
            <Ionicons name="add-circle-outline" size={18} color={primaryColor} />
            <ThemedText style={[styles.linkRowText, { color: primaryColor }]}>
              Registrar empresa nueva
            </ThemedText>
            <Ionicons name="chevron-forward" size={16} color={primaryColor} style={{ opacity: 0.7 }} />
          </TouchableOpacity>

          {!flowEmo ? (
            <ThemedText style={styles.previewHint}>
              Si quieres asignar la cotización a varias empresas a la vez, usa el tab «Grupo».
            </ThemedText>
          ) : (
            <ThemedText style={styles.previewHint}>
              Para varias empresas relacionadas, use el tab «Grupo».
            </ThemedText>
          )}
          <ThemedText style={styles.previewHint}>
            Mostrando {Math.min(empresasFiltradas.length, MAX_EMPRESAS_MOSTRADAS)} de {empresasFiltradas.length}{' '}
            empresa{empresasFiltradas.length !== 1 ? 's' : ''}. Escribe para refinar.
          </ThemedText>

          <View style={styles.empresasList}>
            {empresasFiltradasTop.map((e) => {
              const on = empresaSeleccionada === e.id;
              const nombre = e.razon_social ?? e.nombres_completos ?? `Empresa #${e.id}`;
              const initials = inicialesEmpresa(nombre);
              return (
                <TouchableOpacity
                  key={e.id}
                  style={[
                    styles.empresaRow,
                    {
                      backgroundColor: cardBackground,
                      borderColor: on ? primaryColor : borderColor,
                      borderLeftColor: on ? primaryColor : 'transparent',
                    },
                  ]}
                  onPress={() => {
                    setEmpresaSeleccionada(e.id);
                    setErrorAsignar(null);
                  }}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.avatarWrap,
                      { backgroundColor: on ? primaryColor : primaryColor + '14', borderColor: on ? primaryColor : primaryColor + '40' },
                    ]}
                  >
                    <ThemedText style={[styles.avatarText, { color: on ? '#fff' : primaryColor }]}>
                      {initials}
                    </ThemedText>
                  </View>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.empresaNombre} numberOfLines={2}>
                      {nombre}
                    </ThemedText>
                    {e.ruc ? <ThemedText style={styles.empresaRuc}>RUC {e.ruc}</ThemedText> : null}
                    {e.grupos && e.grupos.length > 0 ? (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.gruposChipsWrap}
                      >
                        {e.grupos.map((g) => (
                          <View
                            key={g.id}
                            style={[styles.miniChip, { borderColor: primaryColor + '55', backgroundColor: primaryColor + '10' }]}
                          >
                            <ThemedText style={[styles.miniChipText, { color: primaryColor }]}>{g.nombre}</ThemedText>
                          </View>
                        ))}
                      </ScrollView>
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.checkbox,
                      {
                        borderRadius: 999,
                        backgroundColor: on ? primaryColor : 'transparent',
                        borderColor: on ? primaryColor : borderColor,
                      },
                    ]}
                  >
                    {on && <Ionicons name="checkmark" size={14} color="#fff" />}
                  </View>
                </TouchableOpacity>
              );
            })}
            {empresasFiltradas.length === 0 && (
              <View style={styles.emptyState}>
                <Ionicons name="business-outline" size={32} color={textColor + '55'} />
                <ThemedText style={styles.emptyMsg}>
                  No hay empresas que coincidan con la búsqueda.
                </ThemedText>
              </View>
            )}
          </View>
        </View>
      ) : modo === 'grupos' ? (
        <View style={{ gap: 12 }}>
          {!flowEmo ? (
            <View style={styles.sedeRow}>
              <ThemedText style={styles.sedeLabel}>Sede del catálogo:</ThemedText>
              <View style={styles.sedeChips}>
                {sedes.map((s) => {
                  const on = sedeId === s.id;
                  return (
                    <TouchableOpacity
                      key={s.id}
                      style={[
                        styles.sedeChip,
                        {
                          backgroundColor: on ? primaryColor : 'transparent',
                          borderColor: on ? primaryColor : borderColor,
                        },
                      ]}
                      onPress={() => setSedeId(s.id)}
                      activeOpacity={0.8}
                    >
                      <ThemedText style={[styles.sedeChipText, { color: on ? '#fff' : textColor }]}>
                        {s.nombre}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View
            style={[
              styles.section,
              { borderColor: primaryColor + '22', backgroundColor: cardBackground },
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Ionicons name="information-circle-outline" size={16} color={primaryColor} />
              <ThemedText style={[styles.sectionHint, { color: primaryColor }]}>
                Los perfiles se crearán como privados del grupo; cada empresa miembro recibirá su propia cotización.
              </ThemedText>
            </View>
          </View>

          <View
            style={[
              styles.section,
              { borderColor, backgroundColor: cardBackground },
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Ionicons name="add-circle-outline" size={16} color={primaryColor} />
              <ThemedText style={styles.sectionTitle}>Crear nuevo grupo</ThemedText>
            </View>
            <View style={[styles.inlineCreateRow, { borderColor, marginTop: 4, marginBottom: 0 }]}>
              <TextInput
                style={[styles.inlineCreateInput, { color: textColor }]}
                value={nuevoGrupoNombre}
                onChangeText={setNuevoGrupoNombre}
                placeholder="Ej. Madre, Padre, Sedes Costa…"
                placeholderTextColor={textColor + '88'}
              />
              <Pressable
                onPress={handleCrearGrupoInline}
                disabled={!nuevoGrupoNombre.trim() || creandoGrupo}
                style={({ pressed }) => [
                  styles.inlineCreateBtn,
                  {
                    backgroundColor:
                      !nuevoGrupoNombre.trim() || creandoGrupo ? primaryColor + '55' : primaryColor,
                  },
                  pressed && { opacity: 0.85 },
                ]}
              >
                {creandoGrupo ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <ThemedText style={styles.inlineCreateBtnText}>Crear</ThemedText>
                )}
              </Pressable>
            </View>
          </View>

          <View
            style={[
              styles.section,
              { borderColor, backgroundColor: cardBackground },
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Ionicons name="people-outline" size={16} color={primaryColor} />
              <ThemedText style={styles.sectionTitle}>Tus grupos</ThemedText>
              <ThemedText
                style={[
                  styles.sectionCounter,
                  { backgroundColor: primaryColor + '14', color: primaryColor },
                ]}
              >
                {gruposFiltrados.length}/{gruposLista.length}
              </ThemedText>
            </View>
            <View
              style={[
                styles.searchWrap,
                { backgroundColor: inputSurfaceColor, borderColor, marginTop: 4, marginBottom: 10 },
              ]}
            >
              <Ionicons name="search" size={16} color={textColor + '99'} />
              <TextInput
                value={busquedaGr}
                onChangeText={setBusquedaGr}
                placeholder="Buscar grupo empresarial…"
                placeholderTextColor={textColor + '88'}
                style={[styles.searchInput, { color: textColor }]}
              />
            </View>

            {gruposFiltrados.length === 0 ? (
              <ThemedText style={styles.emptyMsg}>
                {gruposLista.length === 0
                  ? 'Aún no hay grupos empresariales. Crea uno arriba.'
                  : 'Ningún grupo coincide con la búsqueda.'}
              </ThemedText>
            ) : (
              <View style={{ gap: 8 }}>
                {gruposFiltrados.map((g) => {
                  const on = grupoSeleccionado === g.id;
                  const nEmpresas = g.empresas?.length ?? g.empresas_count ?? 0;
                  return (
                    <View key={g.id} style={{ gap: 8 }}>
                      <TouchableOpacity
                        style={[
                          styles.empresaRow,
                          {
                            backgroundColor: cardBackground,
                            borderColor: on ? primaryColor : borderColor,
                            borderLeftColor: on ? primaryColor : 'transparent',
                          },
                        ]}
                        onPress={() => {
                          if (on) {
                            setGrupoSeleccionado(null);
                          } else {
                            setGrupoSeleccionado(g.id);
                            setErrorAsignar(null);
                          }
                        }}
                        activeOpacity={0.8}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            {
                              borderRadius: 999,
                              backgroundColor: on ? primaryColor : 'transparent',
                              borderColor: on ? primaryColor : borderColor,
                            },
                          ]}
                        >
                          {on && <Ionicons name="checkmark" size={14} color="#fff" />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <ThemedText style={styles.empresaNombre} numberOfLines={2}>
                            {g.nombre}
                          </ThemedText>
                          <ThemedText style={styles.empresaRuc}>
                            {nEmpresas} empresa{nEmpresas !== 1 ? 's' : ''}
                          </ThemedText>
                          {g.empresas && g.empresas.length > 0 ? (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gruposChipsWrap}>
                              {g.empresas.slice(0, 6).map((e) => (
                                <View
                                  key={e.id}
                                  style={[styles.miniChip, { borderColor, backgroundColor: 'transparent' }]}
                                >
                                  <ThemedText style={[styles.miniChipText, { color: textColor }]}>{e.razon_social}</ThemedText>
                                </View>
                              ))}
                              {g.empresas.length > 6 ? (
                                <View style={[styles.miniChip, { borderColor, backgroundColor: 'transparent' }]}>
                                  <ThemedText style={[styles.miniChipText, { color: textColor + '88' }]}>
                                    +{g.empresas.length - 6}
                                  </ThemedText>
                                </View>
                              ) : null}
                            </ScrollView>
                          ) : null}
                        </View>
                        <Ionicons
                          name={on ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color={textColor + '88'}
                        />
                      </TouchableOpacity>

                      {on ? renderGroupEditor() : null}
                    </View>
                  );
                })}
              </View>
            )}
          </View>

        </View>
      ) : modo === 'global' ? (
        <View style={{ gap: 12 }}>
          {/* Aviso explicativo del modo Global */}
          <View
            style={[
              styles.section,
              { borderColor: '#16a34a55', backgroundColor: '#16a34a10' },
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Ionicons name="earth-outline" size={18} color="#16a34a" />
              <ThemedText style={[styles.sectionTitle, { color: '#15803d' }]}>
                Disponible para todas las empresas
              </ThemedText>
            </View>
            <ThemedText style={[styles.sectionHint, { color: '#15803d', marginTop: 6 }]}>
              Los perfiles se crean como GLOBAL: cualquier empresa los podrá usar al armar un pedido.
              No se generará pedido ni cotización en este paso; podrás cotizarlos luego.
            </ThemedText>
          </View>

          {/* Resumen de perfiles que se publicarán */}
          <View
            style={[
              styles.section,
              { borderColor, backgroundColor: cardBackground },
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Ionicons name="medkit-outline" size={16} color={primaryColor} />
              <ThemedText style={styles.sectionTitle}>Perfiles a publicar</ThemedText>
              <ThemedText
                style={[
                  styles.sectionCounter,
                  { backgroundColor: primaryColor + '14', color: primaryColor },
                ]}
              >
                {perfiles.length}
              </ThemedText>
            </View>
            {perfiles.length === 0 ? (
              <ThemedText style={[styles.emptyMsg, { marginTop: 8 }]}>
                No hay perfiles cargados. Vuelve atrás para revisar el archivo.
              </ThemedText>
            ) : (
              <View style={{ marginTop: 8, gap: 6 }}>
                {perfiles.slice(0, 8).map((p, idx) => {
                  const tipo = normalizarTipoEmo(p.tipo_emo) ?? 'OTRO';
                  return (
                    <View
                      key={`gp-${idx}-${p.nombre}`}
                      style={[styles.empresaRow, { backgroundColor: 'transparent', borderColor }]}
                    >
                      <View style={[styles.checkbox, { borderRadius: 6, borderColor: primaryColor + '60', backgroundColor: primaryColor + '12' }]}>
                        <Ionicons name="medkit-outline" size={12} color={primaryColor} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <ThemedText style={styles.empresaNombre} numberOfLines={1}>{p.nombre}</ThemedText>
                        <ThemedText style={styles.empresaRuc}>
                          {tipo} · {p.examenes.filter((e) => e.examen_id != null).length} exámenes vinculados
                        </ThemedText>
                      </View>
                    </View>
                  );
                })}
                {perfiles.length > 8 ? (
                  <ThemedText style={[styles.emptyMsg, { textAlign: 'left' }]}>
                    +{perfiles.length - 8} perfiles más…
                  </ThemedText>
                ) : null}
              </View>
            )}
          </View>
        </View>
      ) : (
        <View>
          <View style={[styles.searchWrap, { backgroundColor: inputSurfaceColor, borderColor: borderColor }]}>
            <Ionicons name="search" size={16} color={textColor + '99'} />
            <TextInput
              value={busquedaPed}
              onChangeText={setBusquedaPed}
              placeholder="Buscar pedido por número o empresa…"
              placeholderTextColor={textColor + '88'}
              style={[styles.searchInput, { color: textColor }]}
            />
          </View>

          <View style={styles.empresasList}>
            {pedidosFiltrados.map((p) => {
              const on = pedidoId === p.id;
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[
                    styles.empresaRow,
                    {
                      backgroundColor: cardBackground,
                      borderColor: on ? primaryColor : borderColor,
                      borderLeftColor: on ? primaryColor : 'transparent',
                    },
                  ]}
                  onPress={() => {
                    setPedidoId(p.id);
                    setErrorAsignar(null);
                  }}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.avatarWrap,
                      {
                        backgroundColor: on ? primaryColor : primaryColor + '14',
                        borderColor: on ? primaryColor : primaryColor + '40',
                      },
                    ]}
                  >
                    <Ionicons
                      name="document-text-outline"
                      size={18}
                      color={on ? '#fff' : primaryColor}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.empresaNombre} numberOfLines={1}>
                      {p.numero_pedido}
                    </ThemedText>
                    <ThemedText style={styles.empresaRuc} numberOfLines={1}>
                      {p.empresa_nombre ?? `Empresa #${p.empresa_id}`}
                      {p.sede_nombre ? `  ·  ${p.sede_nombre}` : ''}
                    </ThemedText>
                  </View>
                  <View
                    style={[
                      styles.checkbox,
                      {
                        backgroundColor: on ? primaryColor : 'transparent',
                        borderColor: on ? primaryColor : borderColor,
                        borderRadius: 999,
                      },
                    ]}
                  >
                    {on && <Ionicons name="checkmark" size={14} color="#fff" />}
                  </View>
                </TouchableOpacity>
              );
            })}
            {pedidosFiltrados.length === 0 && (
              <ThemedText style={styles.emptyMsg}>No hay pedidos que coincidan con la búsqueda.</ThemedText>
            )}
          </View>
        </View>
      )}
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  headerSubtitle: { fontSize: 13, opacity: 0.85, lineHeight: 19 },

  /* Stats hero */
  statsHeroRow: { flexDirection: 'row', gap: 12, marginBottom: 20, flexWrap: 'wrap' },
  statHeroTile: {
    flex: 1,
    minWidth: 148,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderTopWidth: 3,
    minHeight: 72,
    ...Platform.select({
      web: { boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' } as object,
      default: { shadowColor: '#0f172a', shadowOpacity: 0.04, shadowOffset: { width: 0, height: 1 }, shadowRadius: 2, elevation: 1 },
    }),
  },
  statHeroIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statHeroLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    opacity: 0.65,
  },
  statHeroValue: { fontSize: 20, fontWeight: '800', marginTop: 3, letterSpacing: -0.3 },

  modoSwitchLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    opacity: 0.6,
    marginBottom: 10,
  },
  modoSwitch: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 6,
    marginBottom: 20,
    gap: 4,
  },
  modoBtn: {
    flex: 1,
    flexDirection: 'row',
    paddingVertical: 12,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  modoBtnText: { fontSize: 13, fontWeight: '700', letterSpacing: 0.1 },

  /* Empresa avatar */
  avatarWrap: {
    width: 40,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.4 },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    gap: 10,
  },
  loadingWrap: { paddingVertical: 36, alignItems: 'center', justifyContent: 'center' },
  sedeRow: { marginBottom: 14 },
  sedeLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 8,
    opacity: 0.6,
  },
  sedeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sedeChip: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sedeChipText: { fontSize: 13, fontWeight: '600' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 12,
  },
  linkRowText: { flex: 1, fontSize: 14, fontWeight: '600' },
  previewHint: { fontSize: 12, opacity: 0.7, marginBottom: 10, lineHeight: 17 },
  empresasList: { gap: 10, marginBottom: 16 },
  empresaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
    ...Platform.select({
      web: { boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)' } as object,
      default: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 4,
        elevation: 1,
      },
    }),
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empresaNombre: { fontSize: 14.5, fontWeight: '700', lineHeight: 20, letterSpacing: -0.1 },
  empresaRuc: { fontSize: 12, opacity: 0.65, marginTop: 3, fontWeight: '500' },
  gruposChipsWrap: { marginTop: 8 },
  miniChip: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginRight: 6,
  },
  miniChipText: { fontSize: 11, fontWeight: '600' },
  emptyMsg: { fontSize: 14, opacity: 0.7, paddingVertical: 16, textAlign: 'center' },
  inlineCreateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
  },
  inlineCreateInput: { flex: 1, fontSize: 14, paddingVertical: 6 },
  inlineCreateBtn: {
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineCreateBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  section: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    padding: 16,
    ...Platform.select({
      web: { boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)' } as object,
      default: {},
    }),
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionTitle: { fontSize: 14, fontWeight: '700', flex: 1, letterSpacing: -0.1 },
  sectionCounter: {
    fontSize: 11,
    opacity: 0.7,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  sectionHint: { fontSize: 12.5, fontWeight: '600', flex: 1, lineHeight: 18 },
  groupEditorCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  groupEditorInline: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 14,
    marginLeft: 16,
    marginBottom: 4,
  },
  groupEditorSubtitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase', opacity: 0.65 },
  groupEditorTitle: { fontSize: 14, fontWeight: '700' },
  groupEditorHint: { fontSize: 12.5, opacity: 0.7, marginTop: 6, marginBottom: 10, lineHeight: 18 },
  groupEditorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  groupEditorActions: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  iconBtnGhost: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  groupEditorList: { gap: 8, marginBottom: 10 },
  groupEditorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  saveGroupBtn: {
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveGroupBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  disabledHint: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 16,
    paddingBottom: 8,
    textAlign: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  errorBoxText: { flex: 1, fontSize: 12, color: '#b91c1c', lineHeight: 17 },
  footer: {
    width: '100%',
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerInline: { flexDirection: 'row', gap: 10, width: '100%', paddingHorizontal: 16 },
  footerBtnSecondary: {
    flex: 0.4,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  footerBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
});
