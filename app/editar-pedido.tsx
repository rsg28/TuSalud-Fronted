import { useState, useEffect, useLayoutEffect, useCallback, useRef, memo, Fragment, useMemo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  FlatList,
  TextInput,
  Alert,
  Platform,
  Pressable,
  Modal,
  ActivityIndicator,
  BackHandler,
  Dimensions,
  type ScrollViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useUser } from '@/contexts/UserContext';
import { useEmpresas } from '@/hooks/useEmpresas';
import { useSedes } from '@/hooks/useSedes';
import { usePrecios } from '@/hooks/usePrecios';
import { usePedidos } from '@/hooks/usePedidos';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Notification } from '@/components/notification';
import { TuSaludScreenShell, TUSALUD_SHELL_MAX_WIDTH } from '@/components/layout/TuSaludScreenShell';
import { useReniec } from '@/hooks/useReniec';
import {
  parseEmpleadosFile,
  pareceDni,
  claveDniParaDedupImport,
  normalizarParaComparacion,
  normalizarTextoExamenImport,
  normalizarNombrePerfilEmoImport,
  crearVistaPreviaImportacion,
  type ResultadoParseoEmpleados,
  type CampoMapeo,
} from '@/utils/parseEmpleadosFile';
import {
  crearDiagnostico,
  diagnosticosDesdeResultadoParseo,
  diagnosticosDesdeLineasNombrePerfilBd,
  type AlertaNombrePerfilBdItem,
  diagnosticosDesdePerfilesSinExamenes,
  diagnosticosDesdeFallosResolucionPerfil,
  type FalloResolucionPerfilItem,
  diagnosticosDesdeLineasModalMasivo,
  diagnosticoPerfilModalNombreDistinto,
  diagnosticosDesdeReniecDniNoCoincide,
  diagnosticosDesdeExamenesAdicionalesNoEncontrados,
  contarPacientesSinErrorFuerteImport,
} from '@/utils/diagnosticosImportacion';
import { ImportacionMapeoModal } from '@/components/import/ImportacionMapeoModal';
import { useEmoPerfiles, type EmoPerfilConExamenes, type EmoTipo } from '@/hooks/useEmoPerfiles';
import PerfilExamenPicker from '@/components/items/PerfilExamenPicker';
import type { PickerSelection } from '@/components/items/PerfilExamenPicker';
import { labelTipoEmo, getTipoItem, toApiItem, shortTipoEmo } from '@/lib/items';
import { candidatosBusquedaExamenDesdeTexto, elegirExamenCatalogoParaImport } from '@/lib/resolverExamenesAdicionalesImport';
type EmpleadoFormData = {
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
};

const FormAgregarEmpleado = memo(function FormAgregarEmpleado({
  onAgregar,
  primaryColor,
  formSurfaceColor,
  inputSurfaceColor,
}: {
  onAgregar: (data: EmpleadoFormData) => void;
  primaryColor: string;
  formSurfaceColor: string;
  inputSurfaceColor: string;
}) {
  const [dni, setDni] = useState('');
  const [nombre, setNombre] = useState('');
  const [cargo, setCargo] = useState('');
  const [area, setArea] = useState('');

  const handleSubmit = () => {
    const dniTrim = dni.trim();
    if (!dniTrim) {
      Alert.alert('Error', 'El DNI es obligatorio');
      return;
    }
    const dniLimpio = dniTrim.replace(/\D/g, '');
    if (!/^\d{8}$/.test(dniLimpio)) {
      Alert.alert(
        'DNI no válido',
        'Ingrese 8 dígitos numéricos del documento (DNI peruano). Puede escribirlos con o sin guiones o espacios.'
      );
      return;
    }
    onAgregar({
      dni: dniLimpio,
      nombre_completo: nombre.trim() || 'Sin nombre',
      cargo: cargo.trim() || undefined,
      area: area.trim() || undefined,
    });
    setDni('');
    setNombre('');
    setCargo('');
    setArea('');
  };

  return (
    <View style={[styles.formCard, { borderColor: primaryColor + '28', backgroundColor: formSurfaceColor }]}>
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '40', backgroundColor: inputSurfaceColor }]}
        value={dni}
        onChangeText={setDni}
        placeholder="DNI * (8 dígitos)"
        placeholderTextColor="rgba(0,0,0,0.4)"
        keyboardType="number-pad"
        maxLength={12}
      />
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '40', backgroundColor: inputSurfaceColor }]}
        value={nombre}
        onChangeText={setNombre}
        placeholder="Nombre completo"
        placeholderTextColor="rgba(0,0,0,0.4)"
      />
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '40', backgroundColor: inputSurfaceColor }]}
        value={cargo}
        onChangeText={setCargo}
        placeholder="Cargo (opcional)"
        placeholderTextColor="rgba(0,0,0,0.4)"
      />
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '40', backgroundColor: inputSurfaceColor }]}
        value={area}
        onChangeText={setArea}
        placeholder="Área (opcional)"
        placeholderTextColor="rgba(0,0,0,0.4)"
      />
      <TouchableOpacity
        style={[styles.btnAgregarEmpleado, { backgroundColor: primaryColor }, styles.btnAgregarEmpleadoElevated]}
        onPress={handleSubmit}
      >
        <Ionicons name="add" size={22} color="#fff" />
        <ThemedText style={styles.btnAgregarEmpleadoText}>Agregar empleado</ThemedText>
      </TouchableOpacity>
    </View>
  );
});

type EmpleadoPendiente = {
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  /** Nombre del perfil EMO leído desde el archivo (formato EMO). */
  perfil_nombre?: string;
  /** Tipo EMO marcado leído desde el archivo (formato EMO). */
  emo_tipo?: EmoTipo;
  /** ID del perfil EMO resuelto en BD (se asigna cuando hay sede). */
  emo_perfil_id?: number | null;
  /**
   * Perfiles del catálogo aplicados a este paciente (puede haber varios + exámenes adicionales).
   * `emo_perfil_id` / `perfil_nombre` / `emo_tipo` reflejan el último aplicado (compat. con código legacy).
   */
  perfiles_aplicados?: Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: EmoTipo }>;
  examenes_asignados: number[];
  /** Nombres de exámenes del archivo importado (se resuelven a IDs cuando hay sede) */
  nombres_examenes?: string[];
  /** Cotización propia de la empresa: precio por examen (del archivo importado) */
  precios_por_examen?: { nombre: string; precio: number }[];
  /** Precio total sugerido por la empresa para esta fila (del archivo importado) */
  precio_total_sugerido?: number;
  /** Importación EMO: el archivo tenía más de una columna de tipo marcada; el usuario debe confirmar un solo tipo. */
  emo_multiples_tipos_marcados?: boolean;
};

/** Añade un perfil resuelto al historial del paciente sin duplicar (mismo id + tipo EMO). */
function mergePerfilAplicado(
  actual: EmpleadoPendiente['perfiles_aplicados'] | undefined,
  entrada: { emo_perfil_id: number; perfil_nombre: string; emo_tipo: EmoTipo }
): NonNullable<EmpleadoPendiente['perfiles_aplicados']> {
  const list = [...(actual ?? [])];
  const k = `${entrada.emo_perfil_id}:${entrada.emo_tipo}`;
  if (!list.some((x) => `${x.emo_perfil_id}:${x.emo_tipo}` === k)) {
    list.push(entrada);
  }
  return list;
}

/** Lista de perfiles de catálogo de un paciente (array + campos legacy si faltan en el array). */
function perfilesCatalogoDeEmpleado(emp: EmpleadoPendiente): Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: EmoTipo }> {
  const base = [...(emp.perfiles_aplicados ?? [])];
  if (
    emp.emo_perfil_id != null &&
    emp.emo_tipo &&
    !base.some((x) => x.emo_perfil_id === emp.emo_perfil_id && x.emo_tipo === emp.emo_tipo)
  ) {
    base.push({
      emo_perfil_id: emp.emo_perfil_id,
      perfil_nombre: emp.perfil_nombre ?? `Perfil ${emp.emo_perfil_id}`,
      emo_tipo: emp.emo_tipo,
    });
  }
  return base;
}

/** Misma lógica que el backend (`normalizarNombrePerfil`) para validar coincidencia exacta al resolver. */
function normalizarNombrePerfilEMO(s: string): string {
  let t = String(s || '').trim().replace(/\s+/g, ' ');
  const MAP: Record<string, string> = {
    á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ñ: 'n',
    Á: 'a', É: 'e', Í: 'i', Ó: 'o', Ú: 'u', Ñ: 'n',
  };
  for (const [k, v] of Object.entries(MAP)) {
    t = t.split(k).join(v);
  }
  return t.toLowerCase();
}

const TIPOS_EMO: EmoTipo[] = ['PREOC', 'ANUAL', 'RETIRO', 'VISITA'];

/* @refresh reset: al recargar (Fast Refresh) el asistente vuelve al paso inicial en «Nuevo pedido». */

export default function EditarPedidoScreen() {
  const params = useLocalSearchParams<{ id?: string; verPacientes?: string }>();
  const pedidoId = params.id ? parseInt(params.id, 10) : null;
  const isNuevo = !pedidoId;
  const panelVerPacientes = String(params.verPacientes ?? '') === '1';
  /** Si no está enfocada, no consumir `datosImportadosPendientes`: la pantalla de revisar importación lo necesita. */
  const isFocused = useIsFocused();

  const colorScheme = useColorScheme() ?? 'light';
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const headerSurface = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const inputSurfaceColor = useThemeColor({ light: '#ffffff' }, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderMuted = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const { user, isCliente } = useUser();
  const {
    datosImportadosPendientes,
    setDatosImportadosPendientes,
    resultadoImportacionPendiente,
    setResultadoImportacionPendiente,
    incluirCotizacionDelArchivo,
    setIncluirCotizacionDelArchivo,
    previewCotizacionItems,
    setPreviewCotizacionItems,
    setExamenesNoEncontrados: setExamenesNoEncontradosCtx,
    solicitarRefetchListaPedidosCliente,
    diagnosticosImportacion,
    setDiagnosticosImportacion,
    agregarDiagnosticosImportacion,
    limpiarDiagnosticosImportacion,
    ignorarErroresImportacion,
    setIgnorarErroresImportacion,
    validarReniecAlAplicarImportacion,
    setValidarReniecAlAplicarImportacion,
  } = useVentasContext();
  const { getMisEmpresas } = useEmpresas();
  const { listarSedes } = useSedes();
  const { buscarExamenes, obtenerMatrizArticulos } = usePrecios();
  const { crearPedido, obtenerPedido } = usePedidos();
  const { crearCotizacion: crearCotizacionApi, actualizarEstado: actualizarEstadoCotizacion } = useCotizaciones();
  const {
    resolveEmoPerfil,
    listarPerfilesFiltrados,
    listarVisiblesParaEmpresa,
    obtenerExamenesPorTipo,
  } = useEmoPerfiles();
  const isDesktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const { validarDni } = useReniec();

  const [empresas, setEmpresas] = useState<Array<{ id: number; razon_social?: string }>>([]);
  const [sedes, setSedes] = useState<Array<{ id: number; nombre: string }>>([]);
  const [empresaId, setEmpresaId] = useState<number | null>(null);
  const [sedeId, setSedeId] = useState<number | null>(null);
  const [examenesConocidos, setExamenesConocidos] = useState<Record<number, { id: number; nombre: string; precio: number }>>({});
  const [loadingSedes, setLoadingSedes] = useState(false);
  const [creando, setCreando] = useState(false);

  const [pedidoDetalle, setPedidoDetalle] = useState<{ numero_pedido?: string } | null>(null);
  const [empleadosPendientes, setEmpleadosPendientes] = useState<EmpleadoPendiente[]>([]);
  const [pedidoActualId, setPedidoActualId] = useState<number | null>(pedidoId);
  const [sedeDropdownOpen, setSedeDropdownOpen] = useState(false);
  const [modalExamenParaIndex, setModalExamenParaIndex] = useState<number | null>(null);
  const [modalExamenATodos, setModalExamenATodos] = useState(false);
  const [examenesParaTodos, setExamenesParaTodos] = useState<number[]>([]);
  const [modalExamenesEmpleadoIndex, setModalExamenesEmpleadoIndex] = useState<number | null>(null);
  /** Precarga catálogo (matriz) al abrir el modal de lista de exámenes del paciente. */
  const [cargandoModalListaExamenes, setCargandoModalListaExamenes] = useState(false);
  /** Precarga catálogo al abrir «Añadir examen» (búsqueda). */
  const [cargandoModalBuscarExamen, setCargandoModalBuscarExamen] = useState(false);
  const [resolviendoExamenesArchivo, setResolviendoExamenesArchivo] = useState(false);
  const [modalAgregarPorPerfil, setModalAgregarPorPerfil] = useState<
    | null
    | { scope: 'empleado'; index: number }
    | { scope: 'todos' }
  >(null);
  const [perfilDraft, setPerfilDraft] = useState('');
  /** Perfil elegido en el picker: evita depender solo de la búsqueda (puede devolver [] con filtro tipo_emo). */
  const [perfilCatalogoPick, setPerfilCatalogoPick] = useState<{
    perfil_id: number;
    nombre: string;
    tipo_emo: EmoTipo;
  } | null>(null);
  const [perfilModalSugerencias, setPerfilModalSugerencias] = useState<EmoPerfilConExamenes[]>([]);
  const [perfilModalBuscando, setPerfilModalBuscando] = useState(false);
  /** Picker compartido para seleccionar un PERFIL del catálogo y rellenar `perfilDraft`. */
  const [perfilPickerVisible, setPerfilPickerVisible] = useState(false);
  const [resolviendoEmoPorPerfil, setResolviendoEmoPorPerfil] = useState(false);
  /** Controla que primero se resuelva el set base EMO antes de resolver exámenes adicionales del archivo. */
  const [emoBaseResolucionCompleta, setEmoBaseResolucionCompleta] = useState(true);
  const resolverEmoPerfilBaseRef = useRef(false);
  /** Detecta paso de «editar pedido X» a «nuevo pedido» en la misma instancia y reinicia el wizard al paso 1. */
  const prevPedidoIdParaWizardRef = useRef<number | null | undefined>(undefined);
  const reniecVerificacionRunIdRef = useRef(0);
  const prevSedeIdParaEmoRef = useRef<number | null>(null);
  const [queryBusqueda, setQueryBusqueda] = useState('');
  const queryBusquedaRef = useRef('');
  const [resultadosBusqueda, setResultadosBusqueda] = useState<Array<{ examen_id: number; nombre_examen: string; examen_principal?: string; precio: number }>>([]);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const [busquedaRealizada, setBusquedaRealizada] = useState(false);
  const [filtroEmpleado, setFiltroEmpleado] = useState('');
  /** GET del pedido existente (pacientes, exámenes); la lista no está lista hasta que sea false. */
  const [loadingPedidoDetalle, setLoadingPedidoDetalle] = useState(() => Boolean(pedidoId && !isNuevo));
  /** Pantalla «Ver pacientes»: overlay mientras no se ha pintado la lista completa. */
  const [loadingVerPacientes, setLoadingVerPacientes] = useState(false);
  /** Evita montar cientos de filas en el mismo frame que el shell: primero pantalla vacía, luego lista. */
  const [verPacientesMontarLista, setVerPacientesMontarLista] = useState(false);
  /** Fila cuyo menú desplegable de tipo EMO está abierto (solo una a la vez). */
  const [emoTipoMenuOpenIdx, setEmoTipoMenuOpenIdx] = useState<number | null>(null);
  /** En «Ver pacientes», lista de chips de exámenes por fila — colapsada por defecto para no saturar la pantalla. */
  const [vpExamenesExpandedIdx, setVpExamenesExpandedIdx] = useState<Set<number>>(() => new Set());
  /** Pulsa un contador para programar la aplicación automática del perfil EMO tras seleccionarlo
   * en el picker (la aplicación corre cuando el estado de `perfilDraft` / `perfilCatalogoPick`
   * y `empleadosPendientes` ya está consolidado en el siguiente render).
   */
  const [autoAplicarPerfilTick, setAutoAplicarPerfilTick] = useState(0);
  /** Mensaje breve tras aplicar perfil EMO (visible en «Ver pacientes»). */
  const [bannerPerfilExito, setBannerPerfilExito] = useState<string | null>(null);
  /** Tras volver de «Ver pacientes» a Nuevo pedido: overlay hasta que la vista principal esté lista. */
  const [loadingVolverNuevoPedido, setLoadingVolverNuevoPedido] = useState(false);
  /** Exámenes del archivo que no se encontraron en la base de datos (para informar al usuario) */
  const [examenesNoEncontrados, setExamenesNoEncontrados] = useState<string[]>([]);
  /** Error al importar archivo (sin columnas/datos válidos); se muestra en pantalla y con Alert */
  const [errorImportacion, setErrorImportacion] = useState<string | null>(null);
  /** Notificación verde de éxito al importar archivo correctamente */
  const [notificacionImportacionExito, setNotificacionImportacionExito] = useState<string | null>(null);
  /** Filas del último parseo vs pacientes que quedaron en lista (p. ej. tras «ignorar errores»). */
  const [resumenFilasImportacion, setResumenFilasImportacion] = useState<{
    totalFilas: number;
    pacientesEnLista: number;
  } | null>(null);
  /** Mostrar modal "¿Agregar cotización al pedido?" cuando el archivo trae precios (visible en web donde Alert puede no mostrarse) */
  const [mostrarAlertaCotizacionDetectada, setMostrarAlertaCotizacionDetectada] = useState(false);
  /** Confirmación al volver desde «Nuevo pedido» (Alert no funciona en web). */
  const [modalConfirmarSalirPedido, setModalConfirmarSalirPedido] = useState(false);
  /** Vista previa de importación (encabezados + muestras) antes de confirmar mapeo de columnas */
  const [vistaPreviaImport, setVistaPreviaImport] = useState<
    | null
    | {
        encabezados: string[];
        muestras: string[][];
        sugerencias: CampoMapeo[];
        filaEncabezadoEnLineasNoVacias: number;
        fusionarEncabezadoConSiguiente?: boolean;
        colIndicesOrden: number[] | null;
      }
  >(null);
  const [contenidoImportPendiente, setContenidoImportPendiente] = useState<string | null>(null);

  /** Evita cierres obsoletos al pulsar Importar (web / batching). */
  const importMapeoRef = useRef<{
    contenido: string | null;
    vista: {
      encabezados: string[];
      muestras: string[][];
      sugerencias: CampoMapeo[];
      filaEncabezadoEnLineasNoVacias: number;
      fusionarEncabezadoConSiguiente?: boolean;
      colIndicesOrden: number[] | null;
    } | null;
  }>({ contenido: null, vista: null });
  useEffect(() => {
    importMapeoRef.current = {
      contenido: contenidoImportPendiente,
      vista: vistaPreviaImport,
    };
  }, [contenidoImportPendiente, vistaPreviaImport]);

  // En "Nuevo pedido", este flag viene del contexto y puede quedar "pegado" de una sesión anterior.
  // Lo reseteamos al entrar a esta pantalla; si luego se importa un archivo con cotización, el efecto de importación lo volverá a setear.
  useEffect(() => {
    if (isNuevo) setIncluirCotizacionDelArchivo(false);
  }, [isNuevo, setIncluirCotizacionDelArchivo]);

  // Evita mostrar diagnósticos viejos cuando se abre un pedido existente.
  useEffect(() => {
    if (!isNuevo) {
      limpiarDiagnosticosImportacion();
      setResumenFilasImportacion(null);
    }
  }, [isNuevo, limpiarDiagnosticosImportacion]);

  const handleQueryChange = useCallback((text: string) => {
    setQueryBusqueda(text);
    queryBusquedaRef.current = text;
    if (text.trim().length < 2) {
      setBusquedaRealizada(false);
      setResultadosBusqueda([]);
    }
  }, []);

  /** Al abrir modales de exámenes: el modal se muestra ya; dentro, carga hasta tener matriz de precios/sede. */
  useEffect(() => {
    const listOpen = modalExamenesEmpleadoIndex !== null;
    const addOpen = modalExamenParaIndex !== null;
    const addTodosOpen = modalExamenATodos;
    if (!listOpen && !addOpen && !addTodosOpen) {
      setCargandoModalListaExamenes(false);
      setCargandoModalBuscarExamen(false);
      return;
    }
    if (!sedeId) {
      setCargandoModalListaExamenes(false);
      setCargandoModalBuscarExamen(false);
      return;
    }
    if (listOpen) setCargandoModalListaExamenes(true);
    if (addOpen || addTodosOpen) setCargandoModalBuscarExamen(true);
    let cancelled = false;
    void (async () => {
      try {
        const matriz = await obtenerMatrizArticulos(sedeId, empresaId ?? undefined);
        if (cancelled) return;
        setExamenesConocidos((prev) => {
          const next = { ...prev };
          for (const arr of Object.values(matriz.matriz || {})) {
            for (const a of arr) {
              next[a.examen_id] = {
                id: a.examen_id,
                nombre: a.nombre_examen,
                precio: Number(a.precio_aplicable ?? a.precio_lista) || 0,
              };
            }
          }
          return next;
        });
      } catch {
        // Sin matriz igual se puede buscar por término
      } finally {
        if (!cancelled) {
          if (listOpen) setCargandoModalListaExamenes(false);
          if (addOpen || addTodosOpen) setCargandoModalBuscarExamen(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      setCargandoModalListaExamenes(false);
      setCargandoModalBuscarExamen(false);
    };
  }, [
    modalExamenesEmpleadoIndex,
    modalExamenParaIndex,
    modalExamenATodos,
    sedeId,
    empresaId,
    obtenerMatrizArticulos,
  ]);

  /** Tab «Realizar pedido» (cliente): destino al salir de «Nuevo pedido». */
  const irARealizarPedidoTab = useCallback(() => {
    router.replace('/(tabs)/cliente-pacientes' as Href);
  }, []);

  const cerrarVerPacientes = useCallback(() => {
    setBannerPerfilExito(null);
    /** Siempre volver al paso 3 del asistente para revisar resumen y usar «Siguiente» hacia el paso 4. */
    setPasoActual(3);
    const next: Record<string, string> = { verPacientes: '' };
    if (pedidoId) next.id = String(pedidoId);
    router.setParams(next);
    requestAnimationFrame(() => {
      setLoadingVolverNuevoPedido(true);
    });
  }, [pedidoId]);

  /** Desplegar / ocultar la lista visual de exámenes en la tarjeta del paciente (Ver pacientes). */
  const toggleVpExamenesLista = useCallback((empIdx: number) => {
    setVpExamenesExpandedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(empIdx)) next.delete(empIdx);
      else next.add(empIdx);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!bannerPerfilExito) return;
    const t = setTimeout(() => setBannerPerfilExito(null), 8000);
    return () => clearTimeout(t);
  }, [bannerPerfilExito]);

  /** Tras volver a Nuevo pedido: quitar overlay en el siguiente pintado (sin InteractionManager: evita demoras largas). */
  useEffect(() => {
    if (!loadingVolverNuevoPedido || panelVerPacientes) return;
    let cancelled = false;
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      if (cancelled) return;
      id2 = requestAnimationFrame(() => {
        if (!cancelled) setLoadingVolverNuevoPedido(false);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id1);
      cancelAnimationFrame(id2);
    };
  }, [loadingVolverNuevoPedido, panelVerPacientes]);

  const datosListosParaListaVerPacientes =
    !pedidoId || isNuevo || !loadingPedidoDetalle;

  /**
   * Abrir «Ver pacientes»: 1) shell vacío (sin map pesado), 2) overlay de carga, 3) montar lista cuando haya datos.
   * Pedido existente: espera a loadingPedidoDetalle antes de montar filas.
   */
  useEffect(() => {
    if (!panelVerPacientes) {
      setVerPacientesMontarLista(false);
      setLoadingVerPacientes(false);
      setEmoTipoMenuOpenIdx(null);
      setVpExamenesExpandedIdx(new Set());
      return;
    }
    setVerPacientesMontarLista(false);
    let cancelled = false;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      if (cancelled) return;
      setLoadingVerPacientes(true);
      raf2 = requestAnimationFrame(() => {
        if (cancelled) return;
        if (!datosListosParaListaVerPacientes) return;
        setVerPacientesMontarLista(true);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [panelVerPacientes, datosListosParaListaVerPacientes]);

  /** Quitar overlay tras pintar la lista (o estado vacío). */
  useEffect(() => {
    if (!panelVerPacientes) return;
    if (!datosListosParaListaVerPacientes) return;
    if (!verPacientesMontarLista) return;
    let cancelled = false;
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      if (cancelled) return;
      id2 = requestAnimationFrame(() => {
        if (!cancelled) setLoadingVerPacientes(false);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id1);
      cancelAnimationFrame(id2);
    };
  }, [panelVerPacientes, datosListosParaListaVerPacientes, verPacientesMontarLista]);

  useEffect(() => {
    if (!panelVerPacientes || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cerrarVerPacientes();
      return true;
    });
    return () => sub.remove();
  }, [panelVerPacientes, cerrarVerPacientes]);

  const volverTrasErrorImportacion = useCallback(() => {
    setErrorImportacion(null);
    if (isNuevo) {
      irARealizarPedidoTab();
    } else {
      router.back();
    }
  }, [isNuevo, irARealizarPedidoTab]);

  const aplicarResultadoImportacion = useCallback(
    (resultado: ResultadoParseoEmpleados) => {
      if (resultado.empleados.length === 0) {
        const mensajeCompleto =
          (resultado.mensajes.length > 0 ? resultado.mensajes.join(' ') : '') ||
          'El archivo no tiene un formato válido o no contiene datos de empleados reconocibles (columnas como DNI, Nombre, Cargo, Área). Por favor use un archivo .csv, .txt o .xlsx con encabezados y filas de datos correctos.';
        setErrorImportacion(mensajeCompleto);
        Alert.alert(
          'Error al importar',
          mensajeCompleto,
          [{ text: 'Entendido', onPress: volverTrasErrorImportacion }]
        );
        return;
      }

      setErrorImportacion(null);
      let empleadosConExamenes: EmpleadoPendiente[] = resultado.empleados.map((e) => ({
        dni: e.dni,
        nombre_completo: e.nombre_completo,
        cargo: e.cargo,
        area: e.area,
        examenes_asignados: [],
        ...(e.perfil_nombre
          ? { perfil_nombre: normalizarNombrePerfilEmoImport(String(e.perfil_nombre)) }
          : {}),
        ...(e.emo_tipo ? { emo_tipo: String(e.emo_tipo).toUpperCase() as EmoTipo } : {}),
        ...(e.emo_multiples_tipos_marcados ? { emo_multiples_tipos_marcados: true } : {}),
        emo_perfil_id: null,
        ...(e.nombres_examenes?.length ? { nombres_examenes: e.nombres_examenes } : {}),
        ...(e.precios_por_examen?.length ? { precios_por_examen: e.precios_por_examen } : {}),
        ...(e.precio_total_sugerido != null ? { precio_total_sugerido: e.precio_total_sugerido } : {}),
      }));

      // Ignorar filas con errores (cuando el usuario lo confirma) eliminando del set base por DNI.
      // Filas sin DNI reconocible: mismo criterio que el parser (pareceDni: 7–9 dígitos), no exigir
      // exactamente 8: extraerDni puede dejar 7 u 9 y el paciente válido quedaría fuera por error.
      // Las claves de diagnóstico pueden ser 8 u 9 dígitos; se comparan también los primeros 8.
      if (ignorarErroresImportacion) {
        const digitOnly = (s: string) => String(s || '').replace(/[^\d]/g, '');
        const agregarClavesDni = (set: Set<string>, dig: string) => {
          if (!dig) return;
          set.add(dig);
          if (dig.length >= 8) set.add(dig.slice(0, 8));
        };
        const dnisConError = new Set<string>();
        for (const diag of diagnosticosImportacion) {
          if (diag.severidad !== 'error') continue;
          if (diag.categoria !== 'reniec_dni_no_coincide' && diag.categoria !== 'perfil_sin_emo_tipo') continue;
          agregarClavesDni(dnisConError, digitOnly(String(diag.dni ?? '')));
        }
        empleadosConExamenes = empleadosConExamenes.filter((e) => {
          const raw = String(e.dni ?? '');
          const dniDig = digitOnly(raw);
          if (!dniDig || !pareceDni(raw)) return false;
          const claves = dniDig.length >= 8 ? [dniDig, dniDig.slice(0, 8)] : [dniDig];
          return !claves.some((k) => dnisConError.has(k));
        });
        setIgnorarErroresImportacion(false);
      }

      setEmpleadosPendientes(empleadosConExamenes);
      setResumenFilasImportacion({
        totalFilas: resultado.empleados.length,
        pacientesEnLista: empleadosConExamenes.length,
      });
      setExamenesConocidos({});
      setExamenesNoEncontrados([]);
      setExamenesNoEncontradosCtx(null);
      const diagsParser = diagnosticosDesdeResultadoParseo(resultado);
      setDiagnosticosImportacion(diagsParser);

      // Verificación RENIEC por DNI (2do nivel de diagnóstico), opcional según «Revisar importación».
      const ejecutarReniec = validarReniecAlAplicarImportacion;
      setValidarReniecAlAplicarImportacion(true);

      if (!ejecutarReniec) {
        resolverEmoPerfilBaseRef.current = false;
        const tieneEmoPerfil = empleadosConExamenes.some((e) => e.perfil_nombre && e.emo_tipo);
        setEmoBaseResolucionCompleta(!tieneEmoPerfil);
        const nListos = contarPacientesSinErrorFuerteImport(empleadosConExamenes, [
          ...diagnosticosImportacion,
          ...diagsParser,
        ]);
        setNotificacionImportacionExito(`Se importaron ${nListos} paciente(s) correctamente.`);
        const tieneCotizacion = empleadosConExamenes.some(
          (e) => e.precio_total_sugerido != null || (e.precios_por_examen?.length ?? 0) > 0
        );
        if (tieneCotizacion) {
          setMostrarAlertaCotizacionDetectada(true);
        } else {
          setIncluirCotizacionDelArchivo(false);
        }
        return;
      }

      const runId = (reniecVerificacionRunIdRef.current += 1);
      void (async () => {
        const dniSoloDigitos = (dni: string) => String(dni || '').replace(/[^\d]/g, '');
        const normalizarNombreParaReniec = (s: string) =>
          normalizarParaComparacion(s.replace(/[^\wáéíóúñÁÉÍÓÚÑ\s]/g, ' '));
        const tokensDe = (s: string) => normalizarNombreParaReniec(s).split(' ').filter(Boolean);

        // Para el caso “no se parece en nada” usamos una similitud simple por tokens:
        // coincidencia de palabras / tamaño del mayor conjunto.
        const similitudTokens = (a: string, b: string) => {
          const ta = tokensDe(a);
          const tb = tokensDe(b);
          if (ta.length === 0 || tb.length === 0) return 0;
          const setA = new Set(ta);
          const setB = new Set(tb);
          let inter = 0;
          for (const t of setA) if (setB.has(t)) inter++;
          return inter / Math.max(setA.size, setB.size, 1);
        };

        const mismatches: Array<{
          dni: string;
          nombreArchivo: string;
          nombreReniec: string;
          codigoVerificacion?: string | null;
          okReniec: boolean;
          motivo?: 'formato_dni' | 'reniec_sin_respuesta' | 'nombre_no_coincide';
        }> = [];

        const dnisValidos = new Set<string>();
        for (const emp of empleadosConExamenes) {
          const dniOriginal = (emp.dni || '').trim();
          const dniDigit = dniSoloDigitos(dniOriginal);
          const dniToUse = dniDigit || dniOriginal;

          if (!dniToUse || dniDigit.length !== 8) {
            mismatches.push({
              dni: dniToUse,
              nombreArchivo: emp.nombre_completo,
              nombreReniec: '—',
              codigoVerificacion: null,
              okReniec: false,
              motivo: 'formato_dni',
            });
            continue;
          }
          dnisValidos.add(dniDigit);
        }

        const dnisUnicos = Array.from(dnisValidos);
        const cache = new Map<
          string,
          Awaited<ReturnType<typeof validarDni>> & { nombreCompletoReniec?: string }
        >();

        const limit = Math.min(6, Math.max(1, dnisUnicos.length));
        let cursor = 0;
        const worker = async () => {
          while (cursor < dnisUnicos.length) {
            const idx = cursor++;
            const dni = dnisUnicos[idx];
            try {
              const resp = await validarDni(dni);
              const ren = resp?.reniec;
              const nombreCompletoReniec =
                ren?.nombre_completo ||
                (ren?.nombres && ren?.apellido_paterno && ren?.apellido_materno
                  ? `${ren.nombres} ${ren.apellido_paterno} ${ren.apellido_materno}`
                  : '');
              cache.set(dni, { ...resp, nombreCompletoReniec });
            } catch (e) {
              cache.set(dni, { ok: false, reniec: null, error: e instanceof Error ? e.message : String(e) });
            }
          }
        };

        await Promise.all(new Array(limit).fill(0).map(() => worker()));
        if (reniecVerificacionRunIdRef.current !== runId) return; // importación reemplazada

        for (const emp of empleadosConExamenes) {
          const dniDigit = dniSoloDigitos((emp.dni || '').trim());
          if (!dniDigit || dniDigit.length !== 8) continue;

          const ren = cache.get(dniDigit);
          const reniecNombre = ren?.nombreCompletoReniec || '';

          if (!ren?.ok || !reniecNombre) {
            mismatches.push({
              dni: dniDigit,
              nombreArchivo: emp.nombre_completo,
              nombreReniec: reniecNombre || '—',
              codigoVerificacion: ren?.reniec?.codigo_verificacion ?? null,
              okReniec: false,
              motivo: 'reniec_sin_respuesta',
            });
            continue;
          }

          const sim = similitudTokens(emp.nombre_completo, reniecNombre);
          if (sim < 0.4) {
            mismatches.push({
              dni: dniDigit,
              nombreArchivo: emp.nombre_completo,
              nombreReniec: reniecNombre,
              codigoVerificacion: ren?.reniec?.codigo_verificacion ?? null,
              okReniec: true,
              motivo: 'nombre_no_coincide',
            });
          }
        }

        const reniecDiags =
          mismatches.length > 0 ? diagnosticosDesdeReniecDniNoCoincide(mismatches) : [];
        if (mismatches.length > 0) {
          agregarDiagnosticosImportacion(reniecDiags);
        }
        const nListos = contarPacientesSinErrorFuerteImport(empleadosConExamenes, [
          ...diagsParser,
          ...reniecDiags,
        ]);
        setNotificacionImportacionExito(`Se importaron ${nListos} paciente(s) correctamente.`);
      })();

      resolverEmoPerfilBaseRef.current = false;
      const tieneEmoPerfil = empleadosConExamenes.some((e) => e.perfil_nombre && e.emo_tipo);
      setEmoBaseResolucionCompleta(!tieneEmoPerfil);
      const tieneCotizacion = empleadosConExamenes.some(
        (e) => e.precio_total_sugerido != null || (e.precios_por_examen?.length ?? 0) > 0
      );
      if (tieneCotizacion) {
        setMostrarAlertaCotizacionDetectada(true);
      } else {
        setIncluirCotizacionDelArchivo(false);
      }
    },
    [
      diagnosticosImportacion,
      ignorarErroresImportacion,
      setIgnorarErroresImportacion,
      setDiagnosticosImportacion,
      agregarDiagnosticosImportacion,
      setExamenesNoEncontradosCtx,
      setIncluirCotizacionDelArchivo,
      setValidarReniecAlAplicarImportacion,
      validarReniecAlAplicarImportacion,
      validarDni,
      volverTrasErrorImportacion,
    ]
  );

  const confirmarMapeoImportacion = useCallback(
    (mapeo: Record<number, CampoMapeo>) => {
      const { contenido, vista } = importMapeoRef.current;
      if (!contenido || !vista) return;
      const resultado = parseEmpleadosFile(contenido, {
        mapeoPorColumna: mapeo,
        filaEncabezadoEnLineasNoVacias: vista.filaEncabezadoEnLineasNoVacias,
        fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente,
        encabezadosVistaPrevia: vista.encabezados,
        colIndicesOrdenVistaPrevia: vista.colIndicesOrden ?? null,
      });

      setVistaPreviaImport(null);
      setContenidoImportPendiente(null);

      setValidarReniecAlAplicarImportacion(true);
      aplicarResultadoImportacion(resultado);
    },
    [aplicarResultadoImportacion, setValidarReniecAlAplicarImportacion]
  );

  const cancelarMapeoImportacion = useCallback(() => {
    setVistaPreviaImport(null);
    setContenidoImportPendiente(null);
    if (isNuevo) {
      irARealizarPedidoTab();
    } else {
      router.back();
    }
  }, [isNuevo, irARealizarPedidoTab]);

  // Cargar mis empresas (del usuario) y sedes al montar (solo para nuevo pedido)
  useEffect(() => {
    if (!isNuevo) return;
    let cancelled = false;
    (async () => {
      try {
        const [empList, sedesList] = await Promise.all([getMisEmpresas(), listarSedes()]);
        if (!cancelled) {
          setEmpresas(empList ?? []);
          setSedes(sedesList ?? []);
          // Empresa: usar la primera (o principal) asociada al usuario
          if (empList?.length) setEmpresaId(empList[0].id);
        }
      } catch {
        if (!cancelled) {
          setEmpresas([]);
          setSedes([]);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [isNuevo, getMisEmpresas, listarSedes]);

  // Edición: cargar pedido existente
  useEffect(() => {
    if (!pedidoId || isNuevo) {
      setLoadingPedidoDetalle(false);
      return;
    }
    let cancelled = false;
    setLoadingPedidoDetalle(true);
    obtenerPedido(pedidoId)
      .then((p) => {
        if (cancelled) return;
        setPedidoDetalle({ numero_pedido: p.numero_pedido });
        setEmpresaId(p.empresa_id);
        setSedeId(p.sede_id);
        if (p.examenes && Array.isArray(p.examenes)) {
          const conocidos: Record<number, { id: number; nombre: string; precio: number }> = {};
          (p.examenes as Array<{ examen_id: number; examen_nombre?: string; precio_base?: number }>).forEach((ex) => {
            conocidos[ex.examen_id] = { id: ex.examen_id, nombre: ex.examen_nombre ?? `Examen ${ex.examen_id}`, precio: Number(ex.precio_base) || 0 };
          });
          setExamenesConocidos((prev) => ({ ...prev, ...conocidos }));
        }
        if (p.pacientes && Array.isArray(p.pacientes) && p.pacientes.length > 0) {
          setEmpleadosPendientes(
            (p.pacientes as Array<{ dni: string; nombre_completo: string; cargo?: string; area?: string; examenes_asignados?: number[] }>).map((pac) => ({
              dni: pac.dni,
              nombre_completo: pac.nombre_completo,
              cargo: pac.cargo,
              area: pac.area,
              examenes_asignados: [...(pac.examenes_asignados ?? [])],
            }))
          );
        } else {
          setEmpleadosPendientes([]);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPedidoDetalle(false);
      });
    return () => { cancelled = true; };
  }, [pedidoId, isNuevo, obtenerPedido]);

  useEffect(() => {
    if (!isFocused) return;
    if (datosImportadosPendientes) {
      const contenido = datosImportadosPendientes;
      setDatosImportadosPendientes(null);
      if (!contenido || contenido.trim().length === 0) {
        const mensaje = 'El archivo está vacío o no tiene contenido. Use un archivo con datos de empleados (columnas como DNI, Nombre, Cargo, Área).';
        setErrorImportacion(mensaje);
        Alert.alert('Error al importar', mensaje, [
          { text: 'Entendido', onPress: volverTrasErrorImportacion },
        ]);
        return;
      }
      const preview = crearVistaPreviaImportacion(contenido);
      if (!preview.ok) {
        const mensajeCompleto = preview.mensaje;
        setErrorImportacion(mensajeCompleto);
        Alert.alert('Error al importar', mensajeCompleto, [
          { text: 'Entendido', onPress: volverTrasErrorImportacion },
        ]);
        return;
      }
      setContenidoImportPendiente(contenido);
      setVistaPreviaImport({
        encabezados: preview.encabezados,
        muestras: preview.muestras,
        sugerencias: preview.sugerencias,
        filaEncabezadoEnLineasNoVacias: preview.filaEncabezadoEnLineasNoVacias,
        fusionarEncabezadoConSiguiente: preview.fusionarEncabezadoConSiguiente,
        colIndicesOrden: preview.colIndicesOrden,
      });
    }
  }, [isFocused, datosImportadosPendientes, setDatosImportadosPendientes, volverTrasErrorImportacion]);

  /**
   * Importación ya parseada en «Revisar importación».
   * Solo la instancia enfocada de Nuevo pedido debe consumir el handoff: si hay otra pantalla `editar-pedido`
   * montada debajo en el stack, no debe vaciar el contexto ni el usuario vería la vista rápida sin pacientes.
   * useLayoutEffect evita un frame en blanco antes de `setEmpleadosPendientes`.
   */
  useLayoutEffect(() => {
    if (!isFocused || !resultadoImportacionPendiente) return;
    const r = resultadoImportacionPendiente;
    setResultadoImportacionPendiente(null);
    aplicarResultadoImportacion(r);
  }, [isFocused, resultadoImportacionPendiente, setResultadoImportacionPendiente, aplicarResultadoImportacion]);

  // Resolver exámenes base a partir de (perfilNombre + emoTipo) cuando el archivo viene en formato EMO.
  useEffect(() => {
    const tieneEmoPerfil = empleadosPendientes.some((e) => Boolean(e.perfil_nombre && e.emo_tipo));
    if (!sedeId || !tieneEmoPerfil || emoBaseResolucionCompleta) return;
    if (resolverEmoPerfilBaseRef.current) return;

    let cancelado = false;
    resolverEmoPerfilBaseRef.current = true;
    setEmoBaseResolucionCompleta(false);
    setResolviendoExamenesArchivo(true);

    (async () => {
      const keys = new Map<string, { perfilNombre: string; emoTipo: EmoTipo }>();
      empleadosPendientes.forEach((e) => {
        if (!e.perfil_nombre || !e.emo_tipo) return;
        const perfilNombre = normalizarNombrePerfilEmoImport(String(e.perfil_nombre));
        const emoTipo = String(e.emo_tipo).trim().toUpperCase() as EmoTipo;
        if (!perfilNombre || !emoTipo) return;
        const key = `${perfilNombre}|||${emoTipo}`;
        if (!keys.has(key)) keys.set(key, { perfilNombre, emoTipo });
      });

      const fallosResolucion: FalloResolucionPerfilItem[] = [];
      const examIdsByKey = new Map<
        string,
        { perfil_id: number | null; examenIds: number[]; nombre_perfil_bd?: string }
      >();
      const examInfoUpdate: Record<number, { id: number; nombre: string; precio: number }> = {};
      const alertasNombreBd: AlertaNombrePerfilBdItem[] = [];

      for (const [_key, payload] of keys.entries()) {
        if (cancelado) return;
        try {
          const res = await resolveEmoPerfil({
            perfilNombre: payload.perfilNombre,
            emoTipo: payload.emoTipo,
            sedeId: sedeId!,
          });
          if (cancelado) return;
          const key = `${payload.perfilNombre}|||${payload.emoTipo}`;
          const examenIds = (res.examenes ?? []).map((x) => x.examen_id);
          examIdsByKey.set(key, {
            perfil_id: res.perfil_id ?? null,
            examenIds,
            nombre_perfil_bd: res.nombre_perfil_bd,
          });
          (res.examenes ?? []).forEach((x) => {
            examInfoUpdate[x.examen_id] = {
              id: x.examen_id,
              nombre: x.nombre_examen,
              precio: x.precio ?? 0,
            };
          });
          const soloCoincidenciaCompacta =
            Boolean(res.coincidencia_laxa) && !res.coincidencia_parcial;
          if (
            !soloCoincidenciaCompacta &&
            (res.coincidencia_laxa || res.coincidencia_parcial || res.texto_distinto_de_bd)
          ) {
            const bd = res.nombre_perfil_bd ?? '—';
            const sufijo = res.coincidencia_parcial
              ? ' [coincidencia parcial]'
              : res.coincidencia_laxa
                ? ' [sin espacios]'
                : '';
            const linea = `• «${payload.perfilNombre}» → «${bd}» (${payload.emoTipo})${sufijo}`;
            const keyFallo = key;
            const seenPac = new Set<string>();
            const afectados: { nombrePaciente: string; dni?: string }[] = [];
            for (const e of empleadosPendientes) {
              if (!e.perfil_nombre || !e.emo_tipo) continue;
              const pn = normalizarNombrePerfilEmoImport(String(e.perfil_nombre));
              const et = String(e.emo_tipo).trim().toUpperCase() as EmoTipo;
              if (`${pn}|||${et}` !== keyFallo) continue;
              const rk = `${String(e.dni ?? '').trim()}|${String(e.nombre_completo).trim()}`;
              if (seenPac.has(rk)) continue;
              seenPac.add(rk);
              afectados.push({ nombrePaciente: e.nombre_completo, dni: e.dni });
            }
            alertasNombreBd.push({ linea, afectados });
          }
        } catch (err: unknown) {
          if (cancelado) return;
          const msg = err instanceof Error ? err.message : String(err);
          const keyFallo = `${payload.perfilNombre}|||${payload.emoTipo}`;
          const pacientes = empleadosPendientes
            .filter((e) => {
              if (!e.perfil_nombre || !e.emo_tipo) return false;
              const pn = normalizarNombrePerfilEmoImport(String(e.perfil_nombre));
              const et = String(e.emo_tipo).trim().toUpperCase() as EmoTipo;
              return `${pn}|||${et}` === keyFallo;
            })
            .map((e) => e.nombre_completo);
          fallosResolucion.push({
            perfilNombre: payload.perfilNombre,
            emoTipo: payload.emoTipo,
            errorMsg: msg || undefined,
            pacientes,
          });
        }
      }

      if (cancelado) return;

      if (fallosResolucion.length > 0) {
        setErrorImportacion(null);
        agregarDiagnosticosImportacion(diagnosticosDesdeFallosResolucionPerfil(fallosResolucion));
      }

      /** Claves perfil+EMO que no resolvieron: solo esos pacientes quedan sin exámenes de catálogo; el resto sigue el flujo normal. */
      const clavesPerfilResolucionFallida = new Set(
        fallosResolucion.map(
          (f) =>
            `${normalizarNombrePerfilEmoImport(String(f.perfilNombre))}|||${String(f.emoTipo).trim().toUpperCase()}`
        )
      );

      if (cancelado) return;

      if (alertasNombreBd.length > 0) {
        agregarDiagnosticosImportacion(diagnosticosDesdeLineasNombrePerfilBd(alertasNombreBd));
      }

      const sinExamenesPorClave = new Map<
        string,
        { perfilNombre: string; emoTipo: string; pacientes: string[] }
      >();
      for (const [_k, payload] of keys.entries()) {
        const key = `${payload.perfilNombre}|||${payload.emoTipo}`;
        if (clavesPerfilResolucionFallida.has(key)) continue;
        const ids = examIdsByKey.get(key)?.examenIds ?? [];
        if (ids.length > 0) continue;
        const pacientes = empleadosPendientes
          .filter((e) => {
            if (!e.perfil_nombre || !e.emo_tipo) return false;
            const pn = normalizarNombrePerfilEmoImport(String(e.perfil_nombre));
            const et = String(e.emo_tipo).trim().toUpperCase() as EmoTipo;
            return `${pn}|||${et}` === key;
          })
          .map((e) => e.nombre_completo);
        sinExamenesPorClave.set(key, {
          perfilNombre: payload.perfilNombre,
          emoTipo: payload.emoTipo,
          pacientes,
        });
      }
      if (sinExamenesPorClave.size > 0) {
        agregarDiagnosticosImportacion(
          diagnosticosDesdePerfilesSinExamenes(Array.from(sinExamenesPorClave.values()))
        );
      }

      if (cancelado) return;

      setExamenesConocidos((prev) => ({ ...prev, ...examInfoUpdate }));
      setEmpleadosPendientes((prev) =>
        prev.map((emp) => {
          if (!emp.perfil_nombre || !emp.emo_tipo) return emp;
          const perfilNombre = normalizarNombrePerfilEmoImport(String(emp.perfil_nombre));
          const emoTipo = String(emp.emo_tipo).trim().toUpperCase() as EmoTipo;
          const key = `${perfilNombre}|||${emoTipo}`;
          if (clavesPerfilResolucionFallida.has(key)) {
            return {
              ...emp,
              examenes_asignados: [],
              emo_perfil_id: null,
              perfiles_aplicados: [],
            };
          }
          const data = examIdsByKey.get(key);
          if (!data) return emp;
          const idsSet = new Set<number>([...emp.examenes_asignados, ...data.examenIds]);
          const nombreCanonico = data.nombre_perfil_bd?.trim() || perfilNombre;
          const perfilEntrada =
            data.perfil_id != null
              ? { emo_perfil_id: data.perfil_id, perfil_nombre: nombreCanonico, emo_tipo: emoTipo }
              : null;
          return {
            ...emp,
            perfil_nombre: nombreCanonico,
            emo_perfil_id: data.perfil_id ?? null,
            perfiles_aplicados: perfilEntrada
              ? mergePerfilAplicado(emp.perfiles_aplicados, perfilEntrada)
              : emp.perfiles_aplicados,
            examenes_asignados: Array.from(idsSet),
          };
        })
      );

      setEmoBaseResolucionCompleta(true);
    })()
      .catch(() => {
        if (!cancelado) {
          setErrorImportacion(null);
          agregarDiagnosticosImportacion([
            crearDiagnostico({
              severidad: 'error',
              categoria: 'import_parser',
              titulo: 'Error al resolver exámenes base EMO del archivo',
              detalle:
                'Ocurrió un fallo al resolver los perfiles EMO. Revise los detalles en «Importación y validación» o vuelva a intentar.',
            }),
          ]);
          setEmoBaseResolucionCompleta(true);
        }
      })
      .finally(() => {
        if (!cancelado) {
          resolverEmoPerfilBaseRef.current = false;
          setResolviendoExamenesArchivo(false);
        }
      });

    return () => {
      cancelado = true;
      resolverEmoPerfilBaseRef.current = false;
    };
  }, [sedeId, empleadosPendientes, emoBaseResolucionCompleta, resolveEmoPerfil, agregarDiagnosticosImportacion]);

  /** Al cambiar de sede, volver a intentar resolver perfil+EMO (precios y catálogo pueden variar). */
  useEffect(() => {
    if (sedeId == null) {
      prevSedeIdParaEmoRef.current = null;
      return;
    }
    const anterior = prevSedeIdParaEmoRef.current;
    prevSedeIdParaEmoRef.current = sedeId;
    if (anterior != null && anterior !== sedeId) {
      resolverEmoPerfilBaseRef.current = false;
      setEmoBaseResolucionCompleta(false);
    }
  }, [sedeId]);

  // Exámenes por nombre (columnas «examen» o «evaluaciones adicionales / condicionales» del import):
  // se asignan si el catálogo (GET /api/precios/buscar) devuelve candidatos y `coincidenNombreExamenImport` confirma.
  const resolverNombresExamenesRef = useRef(false);
  useEffect(() => {
    const tienePendientes = empleadosPendientes.some((e) => e.nombres_examenes?.length);
    const tieneEmoPerfil = empleadosPendientes.some((e) => Boolean(e.perfil_nombre && e.emo_tipo));
    if (!sedeId || !tienePendientes || resolverNombresExamenesRef.current) return;
    if (tieneEmoPerfil && !emoBaseResolucionCompleta) return;

    resolverNombresExamenesRef.current = true;
    setResolviendoExamenesArchivo(true);
    const nombresUnicos = new Set<string>();
    empleadosPendientes.forEach((e) => e.nombres_examenes?.forEach((n: string) => nombresUnicos.add(n.trim())));

    (async () => {
      const noEncontradosPorClave = new Map<string, string>();
      const claveAExamenId: Record<string, number> = {};
      const examenInfo: Record<number, { id: number; nombre: string; precio: number }> = {};

      for (const nombreArchivo of nombresUnicos) {
        if (!nombreArchivo || nombreArchivo.length < 2) continue;
        const clave = normalizarTextoExamenImport(nombreArchivo);
        const queries = candidatosBusquedaExamenDesdeTexto(nombreArchivo);
        if (queries.length === 0) {
          if (!noEncontradosPorClave.has(clave)) noEncontradosPorClave.set(clave, nombreArchivo);
          continue;
        }

        let exMatch: { examen_id: number; nombre_examen: string; precio: number } | null = null;
        for (const q of queries) {
          const buscados = await buscarExamenes(sedeId, q);
          exMatch = elegirExamenCatalogoParaImport(nombreArchivo, buscados);
          if (exMatch) break;
        }

        if (exMatch) {
          claveAExamenId[clave] = exMatch.examen_id;
          examenInfo[exMatch.examen_id] = {
            id: exMatch.examen_id,
            nombre: exMatch.nombre_examen,
            precio: exMatch.precio,
          };
        } else if (!noEncontradosPorClave.has(clave)) {
          noEncontradosPorClave.set(clave, nombreArchivo);
        }
      }

      setExamenesConocidos((prev) => ({ ...prev, ...examenInfo }));
      const listaNoEncontrados = Array.from(noEncontradosPorClave.values()).sort();
      setExamenesNoEncontrados(listaNoEncontrados);
      setExamenesNoEncontradosCtx(listaNoEncontrados.length > 0 ? listaNoEncontrados : null);

      // 2do nivel (diagnósticos): registrar como errores cuando un examen adicional del archivo
      // no coincide con ningún examen en la BD (normalización por mayúsculas/minúsculas y espacios).
      setDiagnosticosImportacion((prev) => prev.filter((d) => d.categoria !== 'examen_adicional_no_encontrado'));
      if (listaNoEncontrados.length > 0) {
        agregarDiagnosticosImportacion(diagnosticosDesdeExamenesAdicionalesNoEncontrados(listaNoEncontrados));
      }

      if (listaNoEncontrados.length > 0) {
        const visibles = listaNoEncontrados.slice(0, 5);
        const restantes = Math.max(0, listaNoEncontrados.length - visibles.length);
        Alert.alert(
          'Exámenes no encontrados en la base de datos',
          `Los siguientes exámenes del archivo no están en nuestro catálogo:\n\n• ${visibles.join('\n• ')}${
            restantes > 0 ? `\n\n(+ ${restantes} más. Revise la lista completa en "Ver más".)` : ''
          }\n\nAsigne exámenes manualmente desde "Ver pacientes".`
        );
      }

      setEmpleadosPendientes((prev) =>
        prev.map((emp: EmpleadoPendiente) => {
          if (!emp.nombres_examenes?.length) return emp;
          const ids = new Set(emp.examenes_asignados);
          emp.nombres_examenes.forEach((nom: string) => {
            const id = claveAExamenId[normalizarTextoExamenImport(nom)];
            if (id != null) ids.add(id);
          });
          const { nombres_examenes: _noUsar, ...rest } = emp;
          return { ...rest, examenes_asignados: Array.from(ids) };
        })
      );
    })()
      .catch(() => {
        // el hook de precios ya maneja errores; solo aseguramos que el loader se oculte
      })
      .finally(() => {
        resolverNombresExamenesRef.current = false;
        setResolviendoExamenesArchivo(false);
      });
  }, [sedeId, empleadosPendientes, buscarExamenes, emoBaseResolucionCompleta]);

  const handleAgregarEmpleado = useCallback(
    (data: EmpleadoFormData) => {
      const dniLimpio = String(data.dni ?? '').replace(/\D/g, '');
      if (!/^\d{8}$/.test(dniLimpio)) {
        Alert.alert(
          'DNI no válido',
          'Ingrese 8 dígitos numéricos del documento (DNI peruano). Puede escribirlos con o sin guiones o espacios.'
        );
        return;
      }
      const k = claveDniParaDedupImport(dniLimpio);
      setEmpleadosPendientes((prev) => {
        if (k && prev.some((e) => claveDniParaDedupImport(e.dni) === k)) {
          Alert.alert(
            'DNI duplicado',
            `Ya hay un paciente en la lista con el mismo documento (${dniLimpio}). No se añadió la fila repetida.`
          );
          return prev;
        }
        return [
          ...prev,
          {
            dni: dniLimpio,
            nombre_completo: data.nombre_completo,
            cargo: data.cargo,
            area: data.area,
            examenes_asignados: [],
          },
        ];
      });
    },
    []
  );

  const eliminarEmpleado = (index: number) => {
    setEmpleadosPendientes((prev) => prev.filter((_, i) => i !== index));
  };

  const agregarExamenesDesdePacientes = (
    empleados: EmpleadoPendiente[]
  ): { id: number; nombre: string; cantidad: number; precio_base: number }[] => {
    const contador: Record<number, number> = {};
    empleados.forEach((emp) => {
      emp.examenes_asignados.forEach((exId) => {
        contador[exId] = (contador[exId] || 0) + 1;
      });
    });
    return Object.entries(contador).map(([exIdStr, cantidad]) => {
      const id = Number(exIdStr);
      const ex = examenesConocidos[id];
      return ex ? { id: ex.id, nombre: ex.nombre, cantidad, precio_base: ex.precio } : { id, nombre: `Examen ${id}`, cantidad, precio_base: 0 };
    });
  };

  /** Ítems de cotización agregados desde empleados (con precios del archivo si existen). Para POST cotización y modal Revisar. */
  const itemsCotizacionDelArchivo = useCallback((): {
    examen_id: number;
    nombre: string;
    cantidad: number;
    precio_base: number;
    precio_final: number;
  }[] => {
    const base = agregarExamenesDesdePacientes(empleadosPendientes);
    return base.map((b) => {
      let precioFinal = b.precio_base;
      const empConPrecio = empleadosPendientes.find(
        (e) =>
          e.examenes_asignados.includes(b.id) &&
          ((e.precios_por_examen?.length ?? 0) > 0 || e.precio_total_sugerido != null)
      );
      if (empConPrecio?.precios_por_examen?.length) {
        const nombreExamen = examenesConocidos[b.id]?.nombre ?? b.nombre;
        const item = empConPrecio.precios_por_examen.find(
          (p) => normalizarParaComparacion(p.nombre) === normalizarParaComparacion(nombreExamen)
        );
        if (item) precioFinal = item.precio;
      } else if (empConPrecio?.precio_total_sugerido != null && empConPrecio.examenes_asignados.length === 1) {
        precioFinal = empConPrecio.precio_total_sugerido;
      } else if (empConPrecio?.precio_total_sugerido != null && empConPrecio.examenes_asignados.length > 1) {
        precioFinal = empConPrecio.precio_total_sugerido / empConPrecio.examenes_asignados.length;
      }
      return {
        examen_id: b.id,
        nombre: b.nombre,
        cantidad: b.cantidad,
        precio_base: b.precio_base,
        precio_final: precioFinal,
      };
    });
  }, [empleadosPendientes, examenesConocidos, agregarExamenesDesdePacientes]);

  const requiereSedeYEmpresaParaExamenes = !empresaId || !sedeId;
  const alertaSedeEmpresaParaExamenes = () => {
    Alert.alert(
      'Seleccione empresa y sede',
      'Para poder añadir o asignar exámenes del catálogo debe completar el paso 1: elegir la empresa y la sede donde se realizarán los exámenes.',
      [{ text: 'Entendido' }]
    );
  };

  const abrirModalExamenesDetalle = useCallback((index: number) => {
    setCargandoModalListaExamenes(true);
    setModalExamenesEmpleadoIndex(index);
  }, []);

  const cerrarModalExamenesEmpleado = useCallback(() => {
    setModalExamenesEmpleadoIndex(null);
    setCargandoModalListaExamenes(false);
  }, []);

  const abrirModalExamenIndividual = (index: number) => {
    setQueryBusqueda('');
    queryBusquedaRef.current = '';
    setResultadosBusqueda([]);
    setBusquedaRealizada(false);
    setCargandoModalBuscarExamen(true);
    setModalExamenParaIndex(index);
  };

  /** Atajo: abre directamente el modal "Por perfil" para un paciente (sin pasar por el selector de modo). */
  const abrirAsignarPerfilParaEmpleado = (index: number) => {
    if (requiereSedeYEmpresaParaExamenes) {
      alertaSedeEmpresaParaExamenes();
      return;
    }
    setPerfilDraft('');
    setPerfilCatalogoPick(null);
    setModalAgregarPorPerfil({ scope: 'empleado', index });
    /** Abrir de inmediato el catálogo visual (`PerfilExamenPicker`); el modal inferior queda para confirmación / texto manual si cierra el catálogo. */
    setTimeout(() => setPerfilPickerVisible(true), 0);
  };

  /** Atajo: abre directamente el modal "Por perfil" en modo masivo. */
  const abrirAsignarPerfilATodos = () => {
    if (requiereSedeYEmpresaParaExamenes) {
      alertaSedeEmpresaParaExamenes();
      return;
    }
    setPerfilDraft('');
    setPerfilCatalogoPick(null);
    setModalAgregarPorPerfil({ scope: 'todos' });
    setTimeout(() => setPerfilPickerVisible(true), 0);
  };

  /** Confirma antes de quitar un paciente del pedido. */
  const eliminarEmpleadoConfirmacion = (index: number) => {
    const emp = empleadosPendientes[index];
    if (!emp) return;
    const nombre = emp.nombre_completo || `DNI ${emp.dni}`;
    if (Platform.OS === 'web') {
      // En web, Alert.alert no tiene botones; usamos confirm()
      // eslint-disable-next-line no-alert
      const ok = typeof window !== 'undefined' && window.confirm(`¿Quitar a ${nombre} del pedido?`);
      if (ok) eliminarEmpleado(index);
      return;
    }
    Alert.alert(
      '¿Quitar paciente?',
      `Se quitará a ${nombre} del pedido. Sus exámenes asignados se eliminarán de este pedido.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Quitar', style: 'destructive', onPress: () => eliminarEmpleado(index) },
      ]
    );
  };

  const cerrarModalExamen = () => {
    setModalExamenParaIndex(null);
    setResultadosBusqueda([]);
    setCargandoModalBuscarExamen(false);
  };

  const ejecutarBusqueda = useCallback(async () => {
    const q = (queryBusquedaRef.current || '').trim();
    if (!sedeId || q.length < 2) return;
    setLoadingBusqueda(true);
    setBusquedaRealizada(true);
    try {
      const list = await buscarExamenes(sedeId, q);
      const seen = new Set<number>();
      const unicos = list.filter((ex) => {
        if (seen.has(ex.examen_id)) return false;
        seen.add(ex.examen_id);
        return true;
      });
      setResultadosBusqueda(unicos);
    } finally {
      setLoadingBusqueda(false);
    }
  }, [sedeId, buscarExamenes]);

  const seleccionarExamenParaEmpleado = useCallback((examen: { examen_id: number; nombre_examen: string; examen_principal?: string; precio: number }) => {
    if (modalExamenParaIndex === null) return;
    const idx = modalExamenParaIndex;
    const { examen_id, nombre_examen, precio } = examen;
    const nomPaciente =
      empleadosPendientes[idx]?.nombre_completo?.trim() || empleadosPendientes[idx]?.dni || 'el paciente';
    setExamenesConocidos((prev) => ({ ...prev, [examen_id]: { id: examen_id, nombre: nombre_examen, precio } }));
    setEmpleadosPendientes((prev) => {
      const next = [...prev];
      const ids = new Set(next[idx].examenes_asignados);
      ids.add(examen_id);
      next[idx] = { ...next[idx], examenes_asignados: Array.from(ids) };
      return next;
    });
    setResultadosBusqueda([]);
    setQueryBusqueda('');
    queryBusquedaRef.current = '';
    cerrarModalExamen();
    const msgEx = `Examen «${nombre_examen}» añadido a ${nomPaciente}.`;
    if (panelVerPacientes) setBannerPerfilExito(msgEx);
    else Alert.alert('Examen añadido', msgEx);
  }, [modalExamenParaIndex, empleadosPendientes, panelVerPacientes]);

  const abrirModalExamenIndividualATodos = () => {
    setQueryBusqueda('');
    queryBusquedaRef.current = '';
    setResultadosBusqueda([]);
    setBusquedaRealizada(false);
    setCargandoModalBuscarExamen(true);
    setModalExamenATodos(true);
  };

  const abrirModalExamenATodos = () => {
    if (requiereSedeYEmpresaParaExamenes) {
      alertaSedeEmpresaParaExamenes();
      return;
    }
    abrirModalExamenIndividualATodos();
  };

  /**
   * Bloquea los chips PREOC/ANUAL/… solo si ya hay exámenes y además hay perfil (catálogo o texto de importación).
   * Sin exámenes asignados el tipo EMO puede cambiarse aunque venga perfil del Excel o resolución previa.
   */
  const tipoEmoBloqueadoPorPerfil = (index: number) => {
    const emp = empleadosPendientes[index];
    if (!emp) return false;
    if ((emp.examenes_asignados?.length ?? 0) === 0) return false;
    return (
      perfilesCatalogoDeEmpleado(emp).length > 0 || Boolean(emp?.perfil_nombre && emp?.emo_tipo)
    );
  };

  const setEmoTipoEmpleado = useCallback(
    (index: number, tipo: EmoTipo) => {
    const dniSeleccionado = empleadosPendientes[index]?.dni;
    setEmpleadosPendientes((prev) =>
      prev.map((e, i) => {
        if (i !== index) return e;
        return {
          ...e,
          emo_tipo: tipo,
          emo_multiples_tipos_marcados: false,
          emo_perfil_id: null,
          perfil_nombre: undefined,
          perfiles_aplicados: [],
        };
      })
    );
    if (dniSeleccionado) {
      setDiagnosticosImportacion((prev) =>
        prev.filter((d) => !(d.categoria === 'perfil_sin_emo_tipo' && d.dni === dniSeleccionado))
      );
    }
    },
    [empleadosPendientes, setDiagnosticosImportacion]
  );

  const onPerfilDraftChange = useCallback((text: string) => {
    setPerfilDraft(text);
    setPerfilCatalogoPick((prev) => {
      if (!prev) return null;
      if (normalizarNombrePerfilEMO(prev.nombre) !== normalizarNombrePerfilEMO(text)) return null;
      return prev;
    });
  }, []);

  const aplicarPerfilEmoAPacientes = async () => {
    if (!modalAgregarPorPerfil) return;
    if (!sedeId) {
      Alert.alert('Falta sede', 'Selecciona la sede en el paso 1.');
      return;
    }
    const perfilNombre = perfilDraft.trim();
    if (!perfilNombre) {
      Alert.alert('Perfil requerido', 'Ingresa el nombre del perfil EMO.');
      return;
    }
    const pickCoincide =
      perfilCatalogoPick &&
      normalizarNombrePerfilEMO(perfilCatalogoPick.nombre) === normalizarNombrePerfilEMO(perfilNombre);
    /** Nombre canónico: prioriza lo elegido en el catálogo (picker) sobre la búsqueda en tiempo real. */
    const perfilNombreResolucion = pickCoincide
      ? perfilCatalogoPick!.nombre.trim()
      : perfilModalNombreExacto?.nombre?.trim() || perfilNombre;

    setResolviendoEmoPorPerfil(true);
    try {
      const mergeExamenesConocidos = (
        examenes: Array<{ examen_id: number; nombre_examen: string; precio?: number | null }>
      ) => {
        setExamenesConocidos((prev) => {
          const next = { ...prev };
          examenes.forEach((x) => {
            next[x.examen_id] = { id: x.examen_id, nombre: x.nombre_examen, precio: x.precio ?? 0 };
          });
          return next;
        });
      };

      if (modalAgregarPorPerfil.scope === 'empleado') {
        const idx = modalAgregarPorPerfil.index;
        const tipo = empleadosPendientes[idx]?.emo_tipo;
        if (!tipo) {
          Alert.alert('Falta tipo EMO', 'Selecciona el tipo de EMO del paciente en la lista o elígelo al buscar el perfil en el catálogo.');
          return;
        }
        const res = await resolveEmoPerfil({ perfilNombre: perfilNombreResolucion, emoTipo: tipo, sedeId });
        let examenes = res.examenes ?? [];
        if (examenes.length === 0 && res.perfil_id) {
          try {
            const alt = await obtenerExamenesPorTipo(res.perfil_id, tipo);
            examenes = alt.map((x) => ({
              examen_id: x.examen_id,
              nombre_examen: x.nombre_examen,
              precio: x.precio ?? 0,
            }));
          } catch {
            /* vacío */
          }
        }
        const nombreCanonico = res.nombre_perfil_bd?.trim() || perfilNombreResolucion;
        const nomPac =
          empleadosPendientes[idx]?.nombre_completo?.trim() ||
          empleadosPendientes[idx]?.dni ||
          'el paciente';
        const diagBd = diagnosticoPerfilModalNombreDistinto(res, perfilNombreResolucion);
        if (diagBd) agregarDiagnosticosImportacion([diagBd]);

        if (examenes.length === 0) {
          agregarDiagnosticosImportacion(
            diagnosticosDesdePerfilesSinExamenes([
              { perfilNombre: perfilNombreResolucion, emoTipo: tipo, pacientes: [nomPac] },
            ])
          );
          setEmpleadosPendientes((prev) =>
            prev.map((emp, i) => {
              if (i !== idx) return emp;
              const perfilEntrada =
                res.perfil_id != null
                  ? { emo_perfil_id: res.perfil_id, perfil_nombre: nombreCanonico, emo_tipo: tipo }
                  : null;
              return {
                ...emp,
                perfil_nombre: nombreCanonico,
                emo_tipo: tipo,
                emo_perfil_id: res.perfil_id ?? null,
                perfiles_aplicados: perfilEntrada
                  ? mergePerfilAplicado(emp.perfiles_aplicados, perfilEntrada)
                  : emp.perfiles_aplicados,
              };
            })
          );
          const msgSin =
            `«${nombreCanonico}» quedó asignado a ${nomPac} (${labelTipoEmo(tipo)}), pero no hay exámenes en el catálogo para esa combinación. Use «Añadir» para exámenes sueltos o revise el perfil en administración.`;
          Alert.alert('Perfil enlazado', msgSin);
        } else {
          const examIds = examenes.map((x) => x.examen_id);
          mergeExamenesConocidos(examenes);
          setEmpleadosPendientes((prev) =>
            prev.map((emp, i) => {
              if (i !== idx) return emp;
              const ids = new Set<number>([...(emp.examenes_asignados ?? []), ...examIds]);
              const perfilEntrada =
                res.perfil_id != null
                  ? { emo_perfil_id: res.perfil_id, perfil_nombre: nombreCanonico, emo_tipo: tipo }
                  : null;
              return {
                ...emp,
                perfil_nombre: nombreCanonico,
                emo_tipo: tipo,
                emo_perfil_id: res.perfil_id ?? null,
                perfiles_aplicados: perfilEntrada
                  ? mergePerfilAplicado(emp.perfiles_aplicados, perfilEntrada)
                  : emp.perfiles_aplicados,
                examenes_asignados: Array.from(ids),
              };
            })
          );
          const msgOk = `Perfil «${nombreCanonico}» aplicado a ${nomPac}: ${examenes.length} examen${examenes.length === 1 ? '' : 'es'} (${labelTipoEmo(tipo)}).`;
          if (panelVerPacientes) setBannerPerfilExito(msgOk);
          else Alert.alert('Perfil aplicado', msgOk);
        }
      } else {
        /**
         * Aplicación masiva: el perfil del catálogo viene con un tipo EMO fijo (elegido
         * por el usuario en el picker). La regla de compatibilidad para cada paciente es:
         *   - Sin tipo EMO previo  → hereda el del perfil (ya se hizo en `onSelect`).
         *   - Mismo tipo EMO       → recibe el perfil.
         *   - Tipo EMO distinto    → se omite y se informa al usuario.
         * Si no hay perfil del catálogo (búsqueda por texto sin pick), caemos al
         * comportamiento legacy: cada paciente debe tener tipo EMO y se resuelve con él.
         */
        const tipoPerfilElegido: EmoTipo | null =
          (perfilCatalogoPick?.tipo_emo as EmoTipo | undefined) ?? null;

        if (!tipoPerfilElegido) {
          for (const emp of empleadosPendientes) {
            if (!emp.emo_tipo) {
              Alert.alert(
                'Falta tipo EMO',
                'Todos los pacientes deben tener un tipo de EMO en la lista para aplicar un perfil masivo (o elija el perfil desde el catálogo para fijar el tipo).'
              );
              return;
            }
          }
        }

        let acumulado: EmpleadoPendiente[] = [...empleadosPendientes];
        const lineasNombreDistintoBd = new Set<string>();

        type ResueltoOk = {
          res: Awaited<ReturnType<typeof resolveEmoPerfil>>;
          examenes: NonNullable<Awaited<ReturnType<typeof resolveEmoPerfil>>['examenes']>;
        };
        const resueltoPorIndice: (ResueltoOk | null)[] = new Array(acumulado.length).fill(null);
        const sinExamenesMap = new Map<
          string,
          { perfilNombre: string; emoTipo: string; pacientes: string[] }
        >();
        const saltadosPorTipoDistinto: Array<{ nombre: string; tipoPaciente: EmoTipo }> = [];

        for (let i = 0; i < acumulado.length; i++) {
          const emp = acumulado[i];
          /**
           * Compatibilidad por tipo EMO: si el perfil elegido tiene un tipo fijo y el
           * paciente ya tenía OTRO tipo, se omite (no podemos cambiarle el tipo a la
           * fuerza porque podría haber exámenes ya asignados para ese otro tipo).
           */
          if (
            tipoPerfilElegido &&
            emp.emo_tipo &&
            emp.emo_tipo !== tipoPerfilElegido
          ) {
            saltadosPorTipoDistinto.push({
              nombre: emp.nombre_completo || emp.dni || `Fila ${i + 1}`,
              tipoPaciente: emp.emo_tipo as EmoTipo,
            });
            continue;
          }
          const tipo = (emp.emo_tipo ?? tipoPerfilElegido) as EmoTipo;
          const res = await resolveEmoPerfil({ perfilNombre: perfilNombreResolucion, emoTipo: tipo, sedeId });
          let examenes = res.examenes ?? [];
          if (examenes.length === 0 && res.perfil_id) {
            try {
              const alt = await obtenerExamenesPorTipo(res.perfil_id, tipo);
              examenes = alt.map((x) => ({
                examen_id: x.examen_id,
                nombre_examen: x.nombre_examen,
                precio: x.precio ?? 0,
              }));
            } catch {
              /* vacío */
            }
          }
          if (
            res.perfil_id != null &&
            perfilesCatalogoDeEmpleado(emp).some(
              (x) => x.emo_perfil_id === res.perfil_id && x.emo_tipo === tipo
            )
          ) {
            continue;
          }
          if (examenes.length === 0) {
            const key = `${perfilNombreResolucion}|||${tipo}`;
            if (!sinExamenesMap.has(key)) {
              sinExamenesMap.set(key, {
                perfilNombre: perfilNombreResolucion,
                emoTipo: tipo,
                pacientes: [],
              });
            }
            sinExamenesMap.get(key)!.pacientes.push(emp.nombre_completo || emp.dni || `Fila ${i + 1}`);
            continue;
          }
          resueltoPorIndice[i] = { res, examenes };
        }

        if (sinExamenesMap.size > 0) {
          agregarDiagnosticosImportacion(
            diagnosticosDesdePerfilesSinExamenes(Array.from(sinExamenesMap.values()))
          );
        }

        let filasAplicadas = 0;
        let totalExamenesMasivo = 0;
        for (let i = 0; i < acumulado.length; i++) {
          const bundle = resueltoPorIndice[i];
          if (!bundle) continue;
          const emp = acumulado[i];
          const { res, examenes } = bundle;
          /**
           * Tipo EMO efectivo del paciente al aplicar: si no tenía y el perfil viene del
           * catálogo, hereda el tipo del perfil (caso "sin tipo previo").
           */
          const tipo: EmoTipo = (emp.emo_tipo ?? tipoPerfilElegido) as EmoTipo;
          const soloCompacto = Boolean(res.coincidencia_laxa) && !res.coincidencia_parcial;
          if (
            !soloCompacto &&
            (res.coincidencia_laxa || res.coincidencia_parcial || res.texto_distinto_de_bd)
          ) {
            const bd = res.nombre_perfil_bd ?? '—';
            const sufijo = res.coincidencia_parcial
              ? ' [coincidencia parcial]'
              : res.coincidencia_laxa
                ? ' [sin espacios]'
                : '';
            lineasNombreDistintoBd.add(`• (${tipo}) «${perfilNombreResolucion}» → «${bd}»${sufijo}`);
          }
          const examIds = examenes.map((x) => x.examen_id);
          mergeExamenesConocidos(examenes);
          const ids = new Set<number>([...(emp.examenes_asignados ?? []), ...examIds]);
          const nombreCanonico = res.nombre_perfil_bd?.trim() || perfilNombreResolucion;
          const perfilEntrada =
            res.perfil_id != null
              ? { emo_perfil_id: res.perfil_id, perfil_nombre: nombreCanonico, emo_tipo: tipo }
              : null;
          acumulado[i] = {
            ...emp,
            perfil_nombre: nombreCanonico,
            emo_tipo: tipo,
            emo_perfil_id: res.perfil_id ?? null,
            perfiles_aplicados: perfilEntrada
              ? mergePerfilAplicado(emp.perfiles_aplicados, perfilEntrada)
              : emp.perfiles_aplicados,
            examenes_asignados: Array.from(ids),
          };
          filasAplicadas += 1;
          totalExamenesMasivo += examenes.length;
        }
        if (lineasNombreDistintoBd.size > 0) {
          agregarDiagnosticosImportacion(diagnosticosDesdeLineasModalMasivo(Array.from(lineasNombreDistintoBd)));
        }
        setEmpleadosPendientes(acumulado);
        const omitidos = saltadosPorTipoDistinto.length;
        const sufijoOmitidos =
          omitidos > 0
            ? ` Se omitieron ${omitidos} paciente${omitidos === 1 ? '' : 's'} con tipo EMO distinto a ${labelTipoEmo(
                tipoPerfilElegido as EmoTipo
              )}.`
            : '';
        if (filasAplicadas > 0) {
          const msgMasivo =
            sinExamenesMap.size > 0
              ? `Perfil aplicado a ${filasAplicadas} paciente(s) (${totalExamenesMasivo} exámenes).${sufijoOmitidos} Otros no tenían exámenes en catálogo para su tipo EMO — revise diagnósticos.`
              : `Perfil «${perfilNombreResolucion}» aplicado a ${filasAplicadas} paciente(s): ${totalExamenesMasivo} exámenes en total.${sufijoOmitidos}`;
          if (panelVerPacientes) setBannerPerfilExito(msgMasivo);
          else Alert.alert('Perfil aplicado', msgMasivo);
        } else if (omitidos > 0 && sinExamenesMap.size === 0) {
          /**
           * Caso especial: el único motivo por el que nadie recibió el perfil es que todos
           * los pacientes tienen un tipo EMO distinto al del perfil.
           */
          const msg = `Ningún paciente recibió el perfil porque todos tenían un tipo EMO distinto a ${labelTipoEmo(
            tipoPerfilElegido as EmoTipo
          )}. Cambie el tipo EMO de los pacientes correspondientes o elija un perfil compatible.`;
          if (panelVerPacientes) setBannerPerfilExito(msg);
          else Alert.alert('Tipo EMO incompatible', msg);
        } else if (sinExamenesMap.size > 0) {
          Alert.alert(
            'Sin exámenes en catálogo',
            `Ningún paciente recibió exámenes: para el tipo EMO de cada fila no hay exámenes configurados en este perfil, o el nombre no coincide.${sufijoOmitidos} Compruebe tipos EMO y el nombre del perfil.`
          );
        } else {
          Alert.alert(
            'Sin cambios',
            `Ningún paciente recibió el perfil: puede que todos ya tuvieran este mismo perfil y tipo EMO, o que el nombre no coincida con el catálogo para ningún tipo de la lista.${sufijoOmitidos}`
          );
        }
      }

      setModalAgregarPorPerfil(null);
      setPerfilDraft('');
      setPerfilCatalogoPick(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const tipoInfo =
        modalAgregarPorPerfil.scope === 'empleado'
          ? ` (${empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo ?? 'EMO'})`
          : ' (aplicación masiva)';
      agregarDiagnosticosImportacion([
        crearDiagnostico({
          severidad: 'advertencia',
          categoria: 'perfil_no_en_catalogo',
          titulo: 'Perfil EMO no encontrado en la base de datos',
          detalle: `No se pudo resolver «${perfilNombreResolucion}»${tipoInfo}${msg ? `: ${msg}` : ''}`,
        }),
      ]);
      Alert.alert('Perfil EMO no identificado', msg);
    } finally {
      setResolviendoEmoPorPerfil(false);
    }
  };

  /**
   * Disparador de auto-aplicación tras elegir un perfil en el picker.
   * Corre tras el render con los estados ya consolidados (perfilDraft / perfilCatalogoPick /
   * empleadosPendientes), de modo que `aplicarPerfilEmoAPacientes` lea los valores frescos.
   */
  useEffect(() => {
    if (autoAplicarPerfilTick === 0) return;
    aplicarPerfilEmoAPacientes();
    // Deps acotadas a propósito: solo el tick controla el disparo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAplicarPerfilTick]);

  const abrirPantallaAsignarExamenes = () => {
    if (requiereSedeYEmpresaParaExamenes) {
      alertaSedeEmpresaParaExamenes();
      return;
    }
    setPasoActual(3);
    const p: Record<string, string> = { verPacientes: '1' };
    if (pedidoId) p.id = String(pedidoId);
    router.setParams(p);
  };

  const cerrarModalExamenATodos = () => {
    setModalExamenATodos(false);
    setResultadosBusqueda([]);
    setBusquedaRealizada(false);
    setCargandoModalBuscarExamen(false);
  };

  const seleccionarExamenParaTodos = useCallback((examen: { examen_id: number; nombre_examen: string; examen_principal?: string; precio: number }) => {
    const { examen_id, nombre_examen, precio } = examen;
    setExamenesConocidos((prev) => ({ ...prev, [examen_id]: { id: examen_id, nombre: nombre_examen, precio } }));
    setExamenesParaTodos((prev) => (prev.includes(examen_id) ? prev : [...prev, examen_id]));
    setEmpleadosPendientes((prev) =>
      prev.map((emp) => {
        const ids = new Set(emp.examenes_asignados);
        ids.add(examen_id);
        return { ...emp, examenes_asignados: Array.from(ids) };
      })
    );
    Alert.alert('Listo', `"${nombre_examen}" añadido a los ${empleadosPendientes.length} empleados.`);
    cerrarModalExamenATodos();
  }, [empleadosPendientes.length]);

  const eliminarExamenDeEmpleado = useCallback(
    (empleadoIndex: number, examenId: number) => {
      setEmpleadosPendientes((prev) => {
        const next = [...prev];
        const emp = next[empleadoIndex];
        if (!emp) return prev;
        const filtered = emp.examenes_asignados.filter((id) => id !== examenId);
        next[empleadoIndex] = {
          ...emp,
          examenes_asignados: filtered,
        };
        setExamenesParaTodos((current) =>
          current.filter((id) => next.every((e) => e.examenes_asignados.includes(id)))
        );
        return next;
      });
    },
    [setEmpleadosPendientes, setExamenesParaTodos]
  );

  const cancelarSalirPedido = useCallback(() => {
    setModalConfirmarSalirPedido(false);
  }, []);

  const confirmarSalirPedido = useCallback(() => {
    setModalConfirmarSalirPedido(false);
    irARealizarPedidoTab();
  }, [irARealizarPedidoTab]);

  const handleVolver = useCallback(() => {
    if (isNuevo) {
      setModalConfirmarSalirPedido(true);
    } else {
      router.back();
    }
  }, [isNuevo]);

  const handleCrearPedido = async () => {
    const sinConfirmarEmoMultiple = empleadosPendientes.filter((e) => e.emo_multiples_tipos_marcados);
    if (sinConfirmarEmoMultiple.length > 0) {
      Alert.alert(
        'Confirme el tipo de EMO',
        `Hay ${sinConfirmarEmoMultiple.length} paciente(s) con más de un tipo EMO marcado en el archivo importado. Debe quedar un solo tipo por paciente.\n\nAbra «Ver pacientes» y pulse el tipo correcto (o el mismo de nuevo) para confirmar.`
      );
      return;
    }
    const faltan: string[] = [];
    if (!empresaId || !sedeId) faltan.push('• Empresa y sede (paso 1)');
    if (empleadosPendientes.length === 0) faltan.push('• Al menos un empleado (paso 2)');
    const sinExamenes = empleadosPendientes.filter(
      (e) =>
        e.examenes_asignados.length === 0 &&
        perfilesCatalogoDeEmpleado(e).length === 0 &&
        !e.perfil_nombre?.trim()
    );
    if (sinExamenes.length > 0) faltan.push('• Por lo menos un paciente sin examen ni perfil (paso 3)');
    const itemsExamenesAgg =
      empleadosPendientes.length > 0 ? agregarExamenesDesdePacientes(empleadosPendientes) : [];
    const tieneAlgunPerfil = empleadosPendientes.some((e) => perfilesCatalogoDeEmpleado(e).length > 0);
    if (itemsExamenesAgg.length === 0 && !tieneAlgunPerfil && empleadosPendientes.length > 0) {
      faltan.push('• Al menos un examen o perfil asignado en total');
    }

    if (faltan.length > 0) {
      Alert.alert(
        'Datos incompletos',
        'Para crear el pedido faltan:\n\n' + faltan.join('\n') + '\n\nComplete los datos e intente de nuevo.'
      );
      return;
    }

    setCreando(true);
    try {
      const countsPerfil = new Map<
        string,
        { perfil_id: number; tipo_emo: EmoTipo; nombre: string; cantidad: number }
      >();
      for (const e of empleadosPendientes) {
        for (const p of perfilesCatalogoDeEmpleado(e)) {
          const key = `${p.emo_perfil_id}|${p.emo_tipo}`;
          const cur = countsPerfil.get(key) ?? {
            perfil_id: p.emo_perfil_id,
            tipo_emo: p.emo_tipo,
            nombre: p.perfil_nombre,
            cantidad: 0,
          };
          cur.cantidad += 1;
          cur.nombre = p.perfil_nombre;
          countsPerfil.set(key, cur);
        }
      }
      const lineasPerfil = Array.from(countsPerfil.values()).map((v) => ({
        tipo_item: 'PERFIL' as const,
        perfil_id: v.perfil_id,
        tipo_emo: v.tipo_emo,
        nombre: v.nombre,
        cantidad: v.cantidad,
        precio_base: 0,
      }));
      const lineasExamen = itemsExamenesAgg.map((i) => ({
        tipo_item: 'EXAMEN' as const,
        examen_id: i.id,
        nombre: i.nombre,
        cantidad: i.cantidad,
        precio_base: i.precio_base ?? 0,
      }));
      const examenes = [...lineasPerfil, ...lineasExamen].map((raw) =>
        toApiItem({
          tipo_item: getTipoItem(raw),
          perfil_id: 'perfil_id' in raw ? raw.perfil_id : null,
          tipo_emo: 'tipo_emo' in raw ? raw.tipo_emo : null,
          examen_id: 'examen_id' in raw ? raw.examen_id : null,
          nombre: raw.nombre,
          cantidad: raw.cantidad,
          precio_base: raw.precio_base,
        })
      );
      const empleados = empleadosPendientes.map((e) => ({
        dni: e.dni,
        nombre_completo: e.nombre_completo,
        cargo: e.cargo,
        area: e.area,
        examenes: e.examenes_asignados,
        emo_tipo: e.emo_tipo ?? null,
        emo_perfil_id: e.emo_perfil_id ?? null,
        perfiles_aplicados: perfilesCatalogoDeEmpleado(e).map((p) => ({
          emo_perfil_id: p.emo_perfil_id,
          perfil_nombre: p.perfil_nombre,
          emo_tipo: p.emo_tipo,
        })),
      }));
      const payload: {
        empresa_id: number;
        sede_id: number;
        total_empleados: number;
        examenes: ReturnType<typeof toApiItem>[];
        empleados: {
          dni: string;
          nombre_completo: string;
          cargo?: string;
          area?: string;
          examenes: number[];
          emo_tipo?: EmoTipo | null;
          emo_perfil_id?: number | null;
          perfiles_aplicados?: Array<{ emo_perfil_id: number; perfil_nombre: string; emo_tipo: EmoTipo }>;
        }[];
        cliente_usuario_id?: number;
      } = {
        empresa_id: empresaId!,
        sede_id: sedeId!,
        total_empleados: empleadosPendientes.length,
        examenes,
        empleados,
      };
      if (isCliente && user) {
        const uid = typeof user.id === 'number' ? user.id : parseInt(String(user.id), 10);
        if (Number.isFinite(uid) && uid > 0) {
          payload.cliente_usuario_id = uid;
        }
      }
      const res = await crearPedido(payload);
      const id = res.pedido?.id ?? 0;
      setPedidoActualId(id);

      let cotizacionEnviada = false;
      if (incluirCotizacionDelArchivo) {
        try {
          const itemsCot =
            previewCotizacionItems && previewCotizacionItems.length > 0
              ? previewCotizacionItems
              : itemsCotizacionDelArchivo();
          if (itemsCot.length > 0) {
            const cot = await crearCotizacionApi({
              pedido_id: id,
              items: itemsCot.map((it) => ({
                tipo_item: (it as { tipo_item?: string }).tipo_item ?? (it.examen_id ? 'EXAMEN' : 'PERFIL'),
                examen_id: it.examen_id,
                perfil_id: (it as { perfil_id?: number }).perfil_id,
                tipo_emo: (it as { tipo_emo?: string }).tipo_emo,
                nombre: it.nombre,
                cantidad: it.cantidad,
                precio_base: it.precio_base,
                precio_final: it.precio_final,
              })),
              creador_tipo: 'CLIENTE',
            });
            if (cot?.id) {
              await actualizarEstadoCotizacion(cot.id, 'ENVIADA');
              cotizacionEnviada = true;
            }
          }
          setIncluirCotizacionDelArchivo(false);
        } catch (cotErr: unknown) {
          const cotMsg = cotErr instanceof Error ? cotErr.message : 'Error al crear la cotización';
          Alert.alert('Aviso', `Pedido creado correctamente. No se pudo enviar la cotización: ${cotMsg}. Puede añadirla después desde el detalle del pedido.`);
          setIncluirCotizacionDelArchivo(false);
        }
      }

      if (isCliente) {
        solicitarRefetchListaPedidosCliente();
      }
      router.replace('/(tabs)/cliente-pacientes');
      if (cotizacionEnviada) {
        Alert.alert(
          'Pedido y cotización creados',
          'El pedido se guardó correctamente y la cotización del archivo fue enviada al vendedor para revisión. El vendedor podrá verificar y hacer cambios si desea.'
        );
      } else {
        Alert.alert(
          'Pedido creado',
          'El pedido se guardó correctamente. ¿Desea crear una cotización ahora? (opcional)',
          [
            { text: 'No' },
            { text: 'Ir a cotización', onPress: () => router.push({ pathname: '/nueva-cotizacion', params: { pedidoId: String(id) } }) },
          ]
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al crear el pedido';
      Alert.alert('Error', msg);
    } finally {
      setCreando(false);
    }
  };

  const responderCotizacionDetectada = (incluir: boolean) => {
    setMostrarAlertaCotizacionDetectada(false);
    setIncluirCotizacionDelArchivo(incluir);
    if (!incluir) {
      setEmpleadosPendientes((prev) =>
        prev.map((emp) => ({
          ...emp,
          precios_por_examen: undefined,
          precio_total_sugerido: undefined,
        }))
      );
    }
  };

  const empleadosSinExamenesCount = empleadosPendientes.filter((e) => {
    const idsCount = e.examenes_asignados?.length ?? 0;
    const nombresCount = (e as { nombres_examenes?: unknown[] }).nombres_examenes?.length ?? 0;
    const tienePerfiles = perfilesCatalogoDeEmpleado(e).length > 0 || Boolean(e.perfil_nombre?.trim());
    return idsCount === 0 && nombresCount === 0 && !tienePerfiles;
  }).length;

  const itemsExamenesTotales =
    empleadosPendientes.length > 0 ? agregarExamenesDesdePacientes(empleadosPendientes) : [];

  const pacientesFiltradosVerPacientes = useMemo(() => {
    const q = filtroEmpleado.trim().toLowerCase();
    return empleadosPendientes
      .map((emp, idx) => ({ emp, idx }))
      .filter(({ emp }) => {
        if (!q) return true;
        return (
          (emp.nombre_completo || '').toLowerCase().includes(q) ||
          (emp.dni || '').toLowerCase().includes(q)
        );
      });
  }, [empleadosPendientes, filtroEmpleado]);

  /** Stats agregadas para el panel "Ver pacientes". */
  const verPacientesStats = useMemo(() => {
    const total = empleadosPendientes.length;
    let conPerfil = 0;
    let conTipoEmo = 0;
    let sinExamenes = 0;
    let totalExamenes = 0;
    let sumaPrecios = 0;
    let conPrecio = 0;
    for (const e of empleadosPendientes) {
      if (perfilesCatalogoDeEmpleado(e).length > 0 || (e.perfil_nombre?.trim() ?? '')) conPerfil += 1;
      if (e.emo_tipo) conTipoEmo += 1;
      const n = e.examenes_asignados?.length ?? 0;
      if (n === 0) sinExamenes += 1;
      totalExamenes += n;
      if (typeof e.precio_total_sugerido === 'number') {
        sumaPrecios += e.precio_total_sugerido;
        conPrecio += 1;
      }
    }
    return { total, conPerfil, conTipoEmo, sinExamenes, totalExamenes, sumaPrecios, conPrecio };
  }, [empleadosPendientes]);

  /** ScrollView interno del FlatList «Ver pacientes»: barra visible (web CSS + iOS/Android). */
  const renderVerPacientesScrollComponent = useCallback(
    (props: ScrollViewProps) => {
      const webClass =
        Platform.OS === 'web'
          ? `ver-pacientes-scroll-inner${colorScheme === 'dark' ? ' ver-pacientes-scroll-inner--dark' : ''}`
          : undefined;
      return (
        <ScrollView
          {...props}
          showsVerticalScrollIndicator
          persistentScrollbar={Platform.OS === 'android'}
          indicatorStyle={colorScheme === 'dark' ? 'white' : 'black'}
          {...(webClass != null ? ({ className: webClass } as object) : {})}
        />
      );
    },
    [colorScheme]
  );

  useEffect(() => {
    if (!modalAgregarPorPerfil) {
      setPerfilModalSugerencias([]);
      setPerfilModalBuscando(false);
      return;
    }
    const t = perfilDraft.trim();
    if (t.length < 2) {
      setPerfilModalSugerencias([]);
      setPerfilModalBuscando(false);
      return;
    }
    /** En «un paciente»: solo perfiles que tengan mapeo en BD para el mismo tipo EMO que el paciente (p. ej. PREOC). */
    const tipoEmoParaBusqueda =
      modalAgregarPorPerfil.scope === 'empleado'
        ? empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo
        : undefined;

    setPerfilModalBuscando(true);
    const id = setTimeout(() => {
      void (async () => {
        try {
          // Si ya hay una empresa elegida en el pedido, restringimos el catálogo
          // a los perfiles visibles para esa empresa (globales + privados asignados
          // directamente o vía sus grupos). Caso contrario, mantenemos el listado
          // global por compatibilidad.
          const list = empresaId
            ? await listarVisiblesParaEmpresa(empresaId, {
                q: t,
                silent: true,
                ...(tipoEmoParaBusqueda ? { tipo: tipoEmoParaBusqueda } : {}),
              })
            : await listarPerfilesFiltrados({
                q: t,
                silent: true,
                ...(tipoEmoParaBusqueda ? { tipo: tipoEmoParaBusqueda } : {}),
              });
          setPerfilModalSugerencias(list);
        } catch {
          setPerfilModalSugerencias([]);
        } finally {
          setPerfilModalBuscando(false);
        }
      })();
    }, 400);
    return () => clearTimeout(id);
  }, [
    perfilDraft,
    modalAgregarPorPerfil,
    empleadosPendientes,
    empresaId,
    listarPerfilesFiltrados,
    listarVisiblesParaEmpresa,
  ]);

  const perfilModalNombreExacto = useMemo(() => {
    if (perfilModalBuscando) return null;
    const t = perfilDraft.trim();
    if (t.length < 2 || perfilModalSugerencias.length === 0) return null;
    const norm = normalizarNombrePerfilEMO(t);
    return perfilModalSugerencias.find((p) => normalizarNombrePerfilEMO(p.nombre) === norm) ?? null;
  }, [perfilDraft, perfilModalSugerencias, perfilModalBuscando]);

  const perfilPickActivo = useMemo(() => {
    if (!perfilCatalogoPick) return false;
    return (
      normalizarNombrePerfilEMO(perfilCatalogoPick.nombre) === normalizarNombrePerfilEMO(perfilDraft.trim())
    );
  }, [perfilCatalogoPick, perfilDraft]);

  /**
   * null = aún no se puede validar (p. ej. falta tipo EMO en el paciente).
   * true = el catálogo trae al menos un examen del perfil para el tipo EMO (o para algún tipo en «todos»).
   * false = nombre encontrado pero sin exámenes para ese criterio.
   */
  const perfilCatalogoDisponibleParaTipoEmo = useMemo(() => {
    if (!perfilModalNombreExacto || !modalAgregarPorPerfil) return null;
    /**
     * Elección explícita en «Buscar en el catálogo»: el listado del modal de texto puede usar
     * otro endpoint (`visibles-para-empresa`) y traer `examenes_por_tipo` vacío aunque el picker
     * ya mostró el perfil con precios/exámenes vía `listarPerfilesFiltrados`. No mostrar falso «sin exámenes».
     */
    if (
      perfilPickActivo &&
      perfilCatalogoPick &&
      perfilCatalogoPick.perfil_id === perfilModalNombreExacto.id
    ) {
      return true;
    }
    const perfil = perfilModalNombreExacto;
    if (modalAgregarPorPerfil.scope === 'empleado') {
      const tipo = empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo;
      if (!tipo) return null;
      return (perfil.examenes_por_tipo?.[tipo]?.length ?? 0) > 0;
    }
    const map = perfil.examenes_por_tipo;
    if (!map) return false;
    return Object.values(map).some((arr) => (arr?.length ?? 0) > 0);
  }, [perfilModalNombreExacto, modalAgregarPorPerfil, empleadosPendientes, perfilPickActivo, perfilCatalogoPick]);

  const puedeAplicarPerfilEMO = useMemo(() => {
    const t = perfilDraft.trim();
    if (t.length < 2) return false;
    if (perfilModalBuscando && !perfilPickActivo) return false;
    if (!perfilPickActivo && perfilModalNombreExacto == null) return false;
    if (modalAgregarPorPerfil?.scope === 'empleado') {
      const tipo = empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo;
      if (!tipo) return false;
    }
    return true;
  }, [
    perfilDraft,
    perfilModalBuscando,
    perfilModalNombreExacto,
    perfilPickActivo,
    modalAgregarPorPerfil,
    empleadosPendientes,
  ]);

  const cerrarModalPerfilEmo = useCallback(() => {
    setPerfilPickerVisible(false);
    setModalAgregarPorPerfil(null);
    setPerfilDraft('');
    setPerfilCatalogoPick(null);
  }, []);

  const handleAnadirCotizacion = () => {
    if (itemsExamenesTotales.length === 0) {
      Alert.alert(
        'Sin exámenes para cotizar',
        'Para generar una cotización debe haber al menos un examen asignado en el pedido.'
      );
      return;
    }
    // Caso 1: aún no existe pedido → usar pantalla de preview como editor de precios
    if (!pedidoActualId) {
      // Partimos de los exámenes del pedido, pero con precios iniciales en 0
      const itemsBase = itemsCotizacionDelArchivo().map((it) => ({
        ...it,
        precio_final: 0,
      }));
      if (itemsBase.length === 0) {
        Alert.alert(
          'Sin exámenes para cotizar',
          'Para generar una cotización debe haber al menos un examen asignado en el pedido.'
        );
        return;
      }
      setPreviewCotizacionItems(itemsBase);
      router.push('/ver-cotizacion-preview');
      return;
    }

    // Caso 2: pedido ya existe → ir al flujo estándar de nueva cotización
    router.push({
      pathname: '/nueva-cotizacion',
      params: { pedidoId: String(pedidoActualId), desdeCliente: '1' },
    });
  };

  const cotizacionEnArchivoDisponible = empleadosPendientes.some(
    (e) => e.precio_total_sugerido != null || (e.precios_por_examen?.length ?? 0) > 0
  );

  const hayItemsPerfiles = empleadosPendientes.some((e) => perfilesCatalogoDeEmpleado(e).length > 0);

  const crearPedidoDisabled =
    creando ||
    !empresaId ||
    !sedeId ||
    empleadosPendientes.length === 0 ||
    resolviendoExamenesArchivo ||
    resolviendoEmoPorPerfil ||
    (empleadosPendientes.some((e) => Boolean(e.perfil_nombre && e.emo_tipo)) && !emoBaseResolucionCompleta) ||
    empleadosSinExamenesCount > 0 ||
    (empleadosPendientes.length > 0 && itemsExamenesTotales.length === 0 && !hayItemsPerfiles);

  const sectionCardSurface = { backgroundColor: cardBackground };
  const sectionCardAccent = { borderLeftWidth: 4, borderLeftColor: primaryColor };
  const formWellSurface =
    colorScheme === 'light' ? `${primaryColor}14` : 'rgba(15, 23, 42, 0.4)';

  const flowEmpresaOk = !!empresaId && !!sedeId;
  const flowPacientesOk = empleadosPendientes.length > 0;
  const flowExamenesOk =
    flowPacientesOk &&
    empleadosSinExamenesCount === 0 &&
    itemsExamenesTotales.length > 0;
  const flowFinalizarOk = !crearPedidoDisabled;

  /** Paso actual del wizard (1..4). En modo edición arranca en 2 (sin paso de empresa). */
  const [pasoActual, setPasoActual] = useState<1 | 2 | 3 | 4>(isNuevo ? 1 : 2);
  useLayoutEffect(() => {
    const prev = prevPedidoIdParaWizardRef.current;
    prevPedidoIdParaWizardRef.current = pedidoId;
    if (!isNuevo || pedidoId != null) return;
    if (prev !== undefined && prev !== null) {
      setPasoActual(1);
    }
  }, [pedidoId, isNuevo]);
  /** Definición de pasos del wizard. */
  const wizardSteps = useMemo(
    () => {
      const steps: Array<{ n: 1 | 2 | 3 | 4; label: string; sub: string; ok: boolean; available: boolean }> = [];
      if (isNuevo) {
        steps.push({ n: 1, label: 'Empresa & sede', sub: 'Selecciona dónde', ok: flowEmpresaOk, available: true });
      }
      steps.push({
        n: 2,
        label: 'Pacientes',
        sub: 'Agrega empleados',
        ok: flowPacientesOk,
        available: isNuevo ? flowEmpresaOk : true,
      });
      steps.push({
        n: 3,
        label: 'Perfil & Exámenes',
        sub: 'Asigna EMO',
        ok: flowExamenesOk,
        available: flowPacientesOk,
      });
      steps.push({
        n: 4,
        label: 'Revisar & ' + (isNuevo ? 'Crear' : 'Guardar'),
        sub: 'Confirma',
        ok: flowFinalizarOk,
        available: flowExamenesOk,
      });
      return steps;
    },
    [isNuevo, flowEmpresaOk, flowPacientesOk, flowExamenesOk, flowFinalizarOk]
  );

  const irAPaso = useCallback(
    (n: 1 | 2 | 3 | 4) => {
      const target = wizardSteps.find((s) => s.n === n);
      if (!target) return;
      if (!target.available) return;
      setPasoActual(n);
    },
    [wizardSteps]
  );
  const pasoMin = isNuevo ? 1 : 2;
  const pasoSiguiente = useCallback(() => {
    setPasoActual((p) => (p < 4 ? ((p + 1) as 1 | 2 | 3 | 4) : p));
  }, []);
  const pasoAnterior = useCallback(() => {
    setPasoActual((p) => (p > pasoMin ? ((p - 1) as 1 | 2 | 3 | 4) : p));
  }, [pasoMin]);
  const puedeAvanzar = (() => {
    if (pasoActual === 1) return flowEmpresaOk;
    if (pasoActual === 2) return flowPacientesOk;
    if (pasoActual === 3) return flowExamenesOk;
    return false;
  })();

  /** Texto bajo «Siguiente» en paso 3 (sin duplicar el aviso ámbar de pacientes sin examen). */
  const mensajeAvancePaso3 = useMemo(() => {
    if (pasoActual !== 3 || puedeAvanzar) return null;
    if (!empresaId || !sedeId) {
      return null;
    }
    if (empleadosPendientes.length === 0) {
      return 'Agregue al menos un paciente en el paso 2.';
    }
    if (empleadosSinExamenesCount > 0) {
      return null;
    }
    if (itemsExamenesTotales.length === 0) {
      return 'Aún no hay líneas de examen en el pedido. Revise «Configurar pacientes» o importe de nuevo.';
    }
    return null;
  }, [
    pasoActual,
    puedeAvanzar,
    empresaId,
    sedeId,
    empleadosPendientes.length,
    empleadosSinExamenesCount,
    itemsExamenesTotales.length,
  ]);

  const conteosDiagsImportacion = useMemo(() => {
    let advertencia = 0;
    let info = 0;
    let error = 0;
    for (const d of diagnosticosImportacion) {
      if (d.severidad === 'advertencia') advertencia += 1;
      else if (d.severidad === 'info') info += 1;
      else if (d.severidad === 'error') error += 1;
    }
    return { advertencia, info, error };
  }, [diagnosticosImportacion]);

  const filasNoIncluidasImport = resumenFilasImportacion
    ? Math.max(0, resumenFilasImportacion.totalFilas - resumenFilasImportacion.pacientesEnLista)
    : 0;

  const mostrarBannerResumenImportacion = useMemo(() => {
    if (!isNuevo) return false;
    return diagnosticosImportacion.length > 0 || filasNoIncluidasImport > 0;
  }, [isNuevo, diagnosticosImportacion.length, filasNoIncluidasImport]);

  const tituloBannerResumenImport = useMemo(() => {
    const { advertencia, info, error } = conteosDiagsImportacion;
    const suaves = advertencia > 0 || info > 0;
    if (error > 0) return suaves ? 'Importación con errores y avisos' : 'Importación con errores';
    if (suaves) return 'Importación con advertencias';
    if (filasNoIncluidasImport > 0) return 'Parte del archivo no se incluyó';
    return 'Resumen de importación';
  }, [conteosDiagsImportacion, filasNoIncluidasImport]);

  return (
    <ThemedView
      style={styles.container}
      lightColor={colorScheme === 'light' ? 'transparent' : undefined}
    >
      {notificacionImportacionExito && (
        <View style={styles.notificacionExitoWrapper} pointerEvents="box-none">
          <Notification
            type="success"
            message={notificacionImportacionExito}
            visible
            autoHide
            duration={5000}
            onClose={() => setNotificacionImportacionExito(null)}
          />
        </View>
      )}

      <ImportacionMapeoModal
        visible={vistaPreviaImport != null}
        vista={vistaPreviaImport}
        primaryColor={primaryColor}
        onConfirm={confirmarMapeoImportacion}
        onCancel={cancelarMapeoImportacion}
      />

      {/* Modal: cotización detectada en el archivo (visible en web donde Alert puede no mostrarse) */}
      <Modal visible={mostrarAlertaCotizacionDetectada} animationType="fade" transparent>
        <Pressable style={styles.modalOverlayCentered} onPress={() => {}}>
          <View
            style={[
              styles.modalContent,
              styles.modalContentCentered,
              isDesktop && styles.modalContentCenteredDesktop,
              { borderColor: primaryColor + '40', backgroundColor: '#fff' },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <ThemedText style={[styles.modalTitle, { color: primaryColor, marginBottom: 14 }]}>
              Cotización detectada
            </ThemedText>
            <ThemedText style={{ fontSize: 15, lineHeight: 23, marginBottom: 22, opacity: 0.9 }}>
              Se ha detectado una cotización en el archivo (precios por examen o monto total). ¿Desea agregarla al pedido? El vendedor podrá revisarla.
            </ThemedText>
            <View style={{ flexDirection: 'row', gap: 14, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <TouchableOpacity
                style={[styles.bannerErrorImportacionBtn, { backgroundColor: '#6b7280', paddingVertical: 12, paddingHorizontal: 22 }]}
                onPress={() => responderCotizacionDetectada(false)}
              >
                <ThemedText style={styles.bannerErrorImportacionBtnText}>No</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.bannerErrorImportacionBtn, { backgroundColor: primaryColor, paddingVertical: 12, paddingHorizontal: 22 }]}
                onPress={() => responderCotizacionDetectada(true)}
              >
                <ThemedText style={styles.bannerErrorImportacionBtnText}>Sí</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={modalConfirmarSalirPedido}
        animationType="fade"
        transparent
        onRequestClose={cancelarSalirPedido}
      >
        <Pressable style={styles.confirmSalirOverlay} onPress={cancelarSalirPedido}>
          <Pressable
            style={[
              styles.confirmSalirCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderMuted,
                ...(Platform.OS === 'android' ? { elevation: 16 } : {}),
                shadowColor: '#0f172a',
                shadowOffset: { width: 0, height: 12 },
                shadowOpacity: colorScheme === 'light' ? 0.14 : 0.45,
                shadowRadius: 28,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.confirmSalirHeader, { borderBottomColor: borderMuted }]}>
              <View style={styles.confirmSalirHeaderLeft}>
                <View style={[styles.confirmSalirIconBadge, { backgroundColor: primaryColor + '18' }]}>
                  <Ionicons name="warning-outline" size={22} color={primaryColor} />
                </View>
                <View style={styles.confirmSalirTitleBlock}>
                  <ThemedText style={[styles.confirmSalirTitle, { color: textColor }]}>¿Salir del pedido?</ThemedText>
                  <ThemedText style={[styles.confirmSalirSubtitle, { color: mutedText }]}>
                    Borrador sin guardar
                  </ThemedText>
                </View>
              </View>
              <TouchableOpacity
                style={[styles.confirmSalirCloseBtn, { backgroundColor: borderMuted + '66' }]}
                onPress={cancelarSalirPedido}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Cerrar"
              >
                <Ionicons name="close" size={22} color={mutedText} />
              </TouchableOpacity>
            </View>

            <View
              style={[
                styles.confirmSalirMessageBox,
                {
                  backgroundColor:
                    colorScheme === 'light' ? primaryColor + '0d' : 'rgba(148, 163, 184, 0.12)',
                  borderColor: primaryColor + '22',
                },
              ]}
            >
              <ThemedText style={[styles.confirmSalirMessage, { color: textColor }]}>
                Si sale ahora, se descartará este pedido: pacientes importados, sede elegida y exámenes del borrador no se
                guardarán.
              </ThemedText>
            </View>

            <View
              style={[
                styles.confirmSalirActions,
                isDesktop ? styles.confirmSalirActionsDesktop : styles.confirmSalirActionsMobile,
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.confirmSalirBtnOutline,
                  { borderColor: borderMuted, backgroundColor: colorScheme === 'light' ? '#f8fafc' : 'rgba(30, 41, 59, 0.5)' },
                  isDesktop && { flex: 1, minWidth: 140 },
                ]}
                onPress={cancelarSalirPedido}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Seguir editando el pedido"
              >
                <ThemedText style={[styles.confirmSalirBtnOutlineText, { color: textColor }]}>Seguir editando</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmSalirBtnDanger, isDesktop && { flex: 1, minWidth: 140 }]}
                onPress={confirmarSalirPedido}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel="Salir y cancelar el pedido"
              >
                <ThemedText style={styles.confirmSalirBtnDangerText}>Salir y cancelar</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {!panelVerPacientes && (
      <View
        style={{ flex: 1, minHeight: 0, width: '100%', alignSelf: 'stretch', position: 'relative' }}
        pointerEvents="box-none"
      >
      <View style={styles.pageColumn}>
        {colorScheme === 'light' ? (
          <LinearGradient
            colors={['#d8e6f2', '#eef4f9', '#f4f7fa']}
            locations={[0, 0.45, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
        ) : null}
        <LinearGradient
          colors={colorScheme === 'light' ? ['#ffffff', '#f2f8fc'] : [headerSurface, headerSurface]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={[
            styles.headerBleed,
            { borderBottomColor: primaryColor + '22' },
            colorScheme === 'light' && styles.headerShadowLight,
          ]}
        >
          <View style={[styles.headerInnerRow, isDesktop && styles.headerInnerRowDesktop]}>
            <TouchableOpacity
              onPress={handleVolver}
              style={[styles.btnBack, { backgroundColor: `${primaryColor}18` }]}
              activeOpacity={0.75}
            >
              <Ionicons name="arrow-back" size={24} color={primaryColor} />
            </TouchableOpacity>
            <ThemedText type="title" style={styles.title}>
              {isNuevo ? 'Nuevo pedido' : `Editar ${pedidoDetalle?.numero_pedido ?? pedidoId ?? ''}`}
            </ThemedText>
          </View>
        </LinearGradient>

        <View style={[styles.scrollAreaWrap, isDesktop && styles.innerDesktop]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, isDesktop && styles.contentDesktop]}
        showsVerticalScrollIndicator={false}
      >
        {errorImportacion && (
          <View style={[styles.bannerErrorImportacion, { borderColor: '#b91c1c', backgroundColor: '#fef2f2' }]}>
            <Ionicons name="alert-circle" size={28} color="#b91c1c" />
            <View style={styles.bannerErrorImportacionText}>
              <ThemedText style={[styles.bannerNoEncontradosTitle, { color: '#b91c1c' }]}>Error al importar</ThemedText>
              <ThemedText style={styles.bannerErrorImportacionBody}>{errorImportacion}</ThemedText>
              <TouchableOpacity
                style={[styles.bannerErrorImportacionBtn, { backgroundColor: '#b91c1c' }]}
                onPress={volverTrasErrorImportacion}
              >
                <ThemedText style={styles.bannerErrorImportacionBtnText}>Volver</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        )}
        {mostrarBannerResumenImportacion ? (
          <View
            style={[
              styles.bannerResumenImportacion,
              {
                borderColor:
                  conteosDiagsImportacion.error > 0
                    ? colorScheme === 'light'
                      ? '#f97316'
                      : '#fb923c'
                    : colorScheme === 'light'
                      ? '#fbbf24'
                      : '#d97706',
                backgroundColor:
                  conteosDiagsImportacion.error > 0
                    ? colorScheme === 'light'
                      ? '#fffbeb'
                      : 'rgba(251, 146, 60, 0.14)'
                    : colorScheme === 'light'
                      ? '#fffbeb'
                      : 'rgba(251, 191, 36, 0.12)',
                borderLeftWidth: 4,
                borderLeftColor:
                  conteosDiagsImportacion.error > 0
                    ? colorScheme === 'light'
                      ? '#ea580c'
                      : '#f97316'
                    : colorScheme === 'light'
                      ? '#d97706'
                      : '#fbbf24',
              },
            ]}
          >
            <View style={styles.bannerResumenImportacionHeader}>
              <View
                style={[
                  styles.bannerResumenImportacionIconWrap,
                  {
                    backgroundColor:
                      conteosDiagsImportacion.error > 0
                        ? colorScheme === 'light'
                          ? '#ffedd5'
                          : 'rgba(249, 115, 22, 0.25)'
                        : colorScheme === 'light'
                          ? '#fef3c7'
                          : 'rgba(251, 191, 36, 0.22)',
                  },
                ]}
              >
                <Ionicons
                  name={conteosDiagsImportacion.error > 0 ? 'alert-circle' : 'information-circle-outline'}
                  size={28}
                  color={conteosDiagsImportacion.error > 0 ? '#c2410c' : '#b45309'}
                />
              </View>
              <View style={styles.bannerResumenImportacionHeaderText}>
                <ThemedText
                  style={[
                    styles.bannerResumenImportacionTitulo,
                    {
                      color:
                        conteosDiagsImportacion.error > 0
                          ? colorScheme === 'light'
                            ? '#9a3412'
                            : '#fdba74'
                          : colorScheme === 'light'
                            ? '#92400e'
                            : '#fcd34d',
                    },
                  ]}
                >
                  {tituloBannerResumenImport}
                </ThemedText>
                <ThemedText style={[styles.bannerResumenImportacionSubtitulo, { color: textColor, opacity: 0.82 }]}>
                  Revise el detalle de cada incidencia y corrija en «Ver pacientes» cuando corresponda.
                </ThemedText>
              </View>
            </View>

            <View style={styles.bannerResumenImportacionChipsRow}>
              {conteosDiagsImportacion.error > 0 ? (
                <View
                  style={[
                    styles.bannerResumenImportChip,
                    colorScheme === 'light'
                      ? { backgroundColor: '#fee2e2', borderColor: '#fecaca' }
                      : { backgroundColor: 'rgba(239, 68, 68, 0.2)', borderColor: 'rgba(248, 113, 113, 0.45)' },
                  ]}
                >
                  <Ionicons name="close-circle" size={16} color={colorScheme === 'light' ? '#b91c1c' : '#fca5a5'} />
                  <ThemedText
                    style={[
                      styles.bannerResumenImportChipText,
                      { color: colorScheme === 'light' ? '#991b1b' : '#fecaca' },
                    ]}
                  >
                    {conteosDiagsImportacion.error} error{conteosDiagsImportacion.error !== 1 ? 'es' : ''}
                  </ThemedText>
                </View>
              ) : null}
              {conteosDiagsImportacion.advertencia > 0 ? (
                <View
                  style={[
                    styles.bannerResumenImportChip,
                    colorScheme === 'light'
                      ? { backgroundColor: '#fef3c7', borderColor: '#fde68a' }
                      : { backgroundColor: 'rgba(245, 158, 11, 0.2)', borderColor: 'rgba(251, 191, 36, 0.45)' },
                  ]}
                >
                  <Ionicons name="warning" size={16} color={colorScheme === 'light' ? '#b45309' : '#fcd34d'} />
                  <ThemedText
                    style={[
                      styles.bannerResumenImportChipText,
                      { color: colorScheme === 'light' ? '#92400e' : '#fde68a' },
                    ]}
                  >
                    {conteosDiagsImportacion.advertencia} advertencia
                    {conteosDiagsImportacion.advertencia !== 1 ? 's' : ''}
                  </ThemedText>
                </View>
              ) : null}
              {conteosDiagsImportacion.info > 0 ? (
                <View
                  style={[
                    styles.bannerResumenImportChip,
                    colorScheme === 'light'
                      ? { backgroundColor: '#e0f2fe', borderColor: '#bae6fd' }
                      : { backgroundColor: 'rgba(14, 165, 233, 0.18)', borderColor: 'rgba(56, 189, 248, 0.4)' },
                  ]}
                >
                  <Ionicons name="document-text-outline" size={16} color={colorScheme === 'light' ? '#0369a1' : '#7dd3fc'} />
                  <ThemedText
                    style={[
                      styles.bannerResumenImportChipText,
                      { color: colorScheme === 'light' ? '#0c4a6e' : '#bae6fd' },
                    ]}
                  >
                    {conteosDiagsImportacion.info} aviso{conteosDiagsImportacion.info !== 1 ? 's' : ''} del archivo
                  </ThemedText>
                </View>
              ) : null}
              {filasNoIncluidasImport > 0 ? (
                <View
                  style={[
                    styles.bannerResumenImportChip,
                    colorScheme === 'light'
                      ? { backgroundColor: '#f1f5f9', borderColor: '#e2e8f0' }
                      : { backgroundColor: 'rgba(148, 163, 184, 0.2)', borderColor: 'rgba(148, 163, 184, 0.4)' },
                  ]}
                >
                  <Ionicons name="remove-circle-outline" size={16} color={colorScheme === 'light' ? '#475569' : '#cbd5e1'} />
                  <ThemedText
                    style={[
                      styles.bannerResumenImportChipText,
                      { color: colorScheme === 'light' ? '#334155' : '#e2e8f0' },
                    ]}
                  >
                    {filasNoIncluidasImport} fila{filasNoIncluidasImport !== 1 ? 's' : ''} no incluida
                    {filasNoIncluidasImport !== 1 ? 's' : ''}
                  </ThemedText>
                </View>
              ) : null}
            </View>

            {diagnosticosImportacion.length > 0 ? (
              <TouchableOpacity
                style={[
                  styles.bannerResumenImportacionCta,
                  {
                    borderColor: primaryColor + (colorScheme === 'light' ? '55' : '66'),
                    backgroundColor: primaryColor + (colorScheme === 'light' ? '12' : '22'),
                  },
                ]}
                onPress={() => router.push('/diagnosticos-importacion' as Href)}
                activeOpacity={0.75}
              >
                <Ionicons name="list-outline" size={20} color={primaryColor} />
                <ThemedText style={[styles.bannerResumenImportacionCtaText, { color: primaryColor }]}>
                  Ver detalle de incidencias
                </ThemedText>
                <Ionicons name="chevron-forward" size={20} color={primaryColor} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {/* === WIZARD STEPPER === */}
        <View
          style={[
            styles.wizardStripWrap,
            sectionCardSurface,
            { borderColor: primaryColor + '22' },
          ]}
        >
          {wizardSteps.map((step, i, arr) => {
            const activo = pasoActual === step.n;
            const completo = step.ok;
            const clickable = step.available;
            return (
              <Fragment key={`step-${step.n}`}>
                <TouchableOpacity
                  style={styles.wizardItem}
                  onPress={() => irAPaso(step.n)}
                  disabled={!clickable}
                  activeOpacity={0.85}
                >
                  <View
                    style={[
                      styles.wizardDot,
                      { borderColor: primaryColor + '50' },
                      activo && { borderColor: primaryColor, backgroundColor: primaryColor + '14' },
                      completo && !activo && { borderColor: primaryColor, backgroundColor: primaryColor },
                    ]}
                  >
                    {completo && !activo ? (
                      <Ionicons name="checkmark" size={16} color="#fff" />
                    ) : (
                      <ThemedText
                        style={[
                          styles.wizardDotText,
                          { color: activo || completo ? primaryColor : mutedText },
                          activo && { fontWeight: '800' },
                        ]}
                      >
                        {step.n}
                      </ThemedText>
                    )}
                  </View>
                  <View style={styles.wizardItemLabels}>
                    <ThemedText
                      style={[
                        styles.wizardItemLabel,
                        { opacity: activo ? 1 : completo ? 0.9 : 0.55 },
                        activo && { color: primaryColor, fontWeight: '700' },
                      ]}
                      numberOfLines={1}
                    >
                      {step.label}
                    </ThemedText>
                    <ThemedText style={styles.wizardItemSub} numberOfLines={1}>
                      {step.sub}
                    </ThemedText>
                  </View>
                </TouchableOpacity>
                {i < arr.length - 1 ? (
                  <View
                    style={[
                      styles.wizardLine,
                      { backgroundColor: primaryColor + (step.ok ? '60' : '20') },
                    ]}
                  />
                ) : null}
              </Fragment>
            );
          })}
        </View>
        <View style={styles.wizardBody}>
        {/* === PASO 1: Empresa & sede === */}
        {pasoActual === 1 && isNuevo && (
          <View
            style={[
              styles.sectionCard,
              sectionCardSurface,
              sectionCardAccent,
              { borderColor: primaryColor + '25' },
              { zIndex: sedeDropdownOpen ? 100 : 50 },
            ]}
          >
            <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>Empresa y sede</ThemedText>
            <ThemedText style={styles.sectionCardSubtitle}>
              La empresa es la asociada a tu usuario. Elige la sede donde se realizarán los exámenes.
            </ThemedText>
            {loadingSedes ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={primaryColor} />
                <ThemedText style={styles.loadingText}>Cargando...</ThemedText>
              </View>
            ) : empresas.length === 0 ? (
              <View style={styles.modalMessage}>
                <ThemedText style={styles.modalMessageText}>Añade una empresa en tu perfil.</ThemedText>
              </View>
            ) : (
              <View
                style={[
                  styles.empresaSedeBox,
                  styles.empresaSedeElevated,
                  { borderColor: primaryColor + '22', backgroundColor: primaryColor + '08' },
                ]}
              >
                <ThemedText style={[styles.empresaSedeLabel, { color: primaryColor }]}>Empresa</ThemedText>
                <View style={styles.empresaReadOnlyRow}>
                  <ThemedText style={styles.empresaReadOnlyText} numberOfLines={2}>
                    {empresas.find((e) => e.id === empresaId)?.razon_social ?? (empresaId != null ? `Empresa ${empresaId}` : '')}
                  </ThemedText>
                </View>
                <ThemedText style={[styles.empresaSedeLabel, { color: primaryColor }]}>Sede</ThemedText>
                <View style={[styles.sedeDropdownContainer, sedeDropdownOpen && { zIndex: 5000001 }]}>
                  <TouchableOpacity
                    style={[
                      styles.sedeDropdownTrigger,
                      styles.sedeDropdownTriggerRaised,
                      {
                        borderColor: primaryColor + '45',
                        backgroundColor: inputSurfaceColor,
                      },
                    ]}
                    onPress={() => setSedeDropdownOpen((v) => !v)}
                    activeOpacity={0.7}
                  >
                    <ThemedText style={[styles.sedeDropdownTriggerText, !sedeId && styles.sedeDropdownPlaceholder]}>
                      {sedeId ? (sedes.find((s) => s.id === sedeId)?.nombre ?? `Sede ${sedeId}`) : 'Seleccione sede'}
                    </ThemedText>
                    <Ionicons name={sedeDropdownOpen ? 'chevron-up' : 'chevron-down'} size={20} color={primaryColor} />
                  </TouchableOpacity>
                  {sedeDropdownOpen && (
                    <View style={[styles.sedeDropdownList, { borderColor: primaryColor + '20', backgroundColor: '#fff' }]}>
                      {sedes.map((s) => (
                        <TouchableOpacity
                          key={s.id}
                          style={[
                            styles.sedeDropdownItem,
                            sedeId === s.id && { backgroundColor: primaryColor + '12', borderColor: primaryColor + '40' },
                          ]}
                          onPress={() => {
                            setSedeId(s.id);
                            setSedeDropdownOpen(false);
                          }}
                        >
                          <ThemedText
                            style={[
                              styles.sedeDropdownItemText,
                              sedeId === s.id && { color: primaryColor, fontWeight: '600' },
                            ]}
                          >
                            {s.nombre}
                          </ThemedText>
                          {sedeId === s.id && <Ionicons name="checkmark-circle" size={20} color={primaryColor} />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            )}
          </View>
        )}

        {/* === PASO 2: Empleados === */}
        {pasoActual === 2 && (
        <View style={[styles.sectionCard, sectionCardSurface, sectionCardAccent, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>
            Pacientes ({empleadosPendientes.length})
          </ThemedText>
          <ThemedText style={styles.sectionCardSubtitle}>
            Agregue personas con el formulario. Los exámenes y el tipo EMO se gestionan en «Ver pacientes»; abajo hay un resumen de los últimos agregados.
          </ThemedText>
          <FormAgregarEmpleado
            onAgregar={handleAgregarEmpleado}
            primaryColor={primaryColor}
            formSurfaceColor={formWellSurface}
            inputSurfaceColor={inputSurfaceColor}
          />
          <View style={[styles.pedidoSectionDivider, { backgroundColor: primaryColor + '18' }]} />
          <View style={styles.pedidoSubsectionHeader}>
            <ThemedText style={[styles.pedidoSubsectionTitle, { color: primaryColor }]}>Vista rápida</ThemedText>
            <ThemedText style={styles.pedidoSubsectionMeta}>Últimos 5 en el pedido</ThemedText>
          </View>
          <ScrollView style={styles.empleadosListScroll} showsVerticalScrollIndicator={false}>
            {empleadosPendientes.slice(-5).map((emp, idx) => {
              const startIndex = Math.max(0, empleadosPendientes.length - 5);
              const globalIndex = startIndex + idx;
              return (
                <View
                  key={`${emp.dni ?? globalIndex}-${globalIndex}`}
                  style={[
                    styles.empleadoRow,
                    sectionCardSurface,
                    styles.empleadoRowElevated,
                    { borderColor: primaryColor + '22' },
                  ]}
                >
                  <View style={styles.empleadoInfo}>
                    <ThemedText style={styles.empleadoNombre}>{emp.nombre_completo || 'Sin nombre'}</ThemedText>
                    <ThemedText style={styles.empleadoDni}>DNI: {emp.dni}</ThemedText>
                    {(emp.cargo || emp.area) && (
                      <ThemedText style={styles.empleadoCargoArea}>
                        {[emp.cargo, emp.area].filter(Boolean).join(' • ')}
                      </ThemedText>
                    )}
                  </View>
                  <View style={styles.empleadoRowActions}>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIcon, { borderColor: '#e74c3c' }]}
                      onPress={() => eliminarEmpleado(globalIndex)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons name="trash-outline" size={22} color="#e74c3c" />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
            {empleadosPendientes.length > 5 && (
              <View style={styles.empleadosMasRow}>
                <ThemedText style={styles.empleadosMasText}>
                  {empleadosPendientes.length - 5} empleado
                  {empleadosPendientes.length - 5 !== 1 ? 's' : ''} más
                </ThemedText>
              </View>
            )}
            {empleadosPendientes.length === 0 && (
              <View style={styles.emptyList}>
                <ThemedText style={styles.emptyListText}>No hay empleados. Use el formulario arriba.</ThemedText>
              </View>
            )}
          </ScrollView>
        </View>
        )}

        {/* === PASO 3: Perfil EMO + Exámenes === */}
        {pasoActual === 3 && (
          <View
            style={[
              styles.sectionCard,
              sectionCardSurface,
              sectionCardAccent,
              { borderColor: primaryColor + '25' },
            ]}
          >
            <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>
              Perfil EMO & Exámenes
            </ThemedText>
            <ThemedText style={[styles.sectionCardSubtitle, styles.paso3Subtitle]}>
              Asigna a cada paciente su tipo EMO, perfil y exámenes adicionales. Puedes aplicar masivamente desde la
              pantalla de pacientes.
            </ThemedText>

            <ThemedText style={[styles.paso3Eyebrow, { color: primaryColor }]}>Resumen del pedido</ThemedText>
            <View
              style={[
                styles.paso3StatsWell,
                {
                  borderColor: primaryColor + '22',
                  backgroundColor: colorScheme === 'dark' ? 'rgba(15,23,42,0.45)' : primaryColor + '0A',
                },
              ]}
            >
              <View style={styles.paso3StatsGrid}>
                <View style={[styles.paso3StatCard, { borderColor: primaryColor + '28', backgroundColor: cardBackground }]}>
                  <Ionicons name="people-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.paso3StatValue, { color: primaryColor }]}>
                    {empleadosPendientes.length}
                  </ThemedText>
                  <ThemedText style={[styles.paso3StatLabel, { color: mutedText }]}>Pacientes</ThemedText>
                </View>
                <View
                  style={[
                    styles.paso3StatCard,
                    {
                      borderColor: empleadosSinExamenesCount === 0 ? '#10b98140' : '#f59e0b55',
                      backgroundColor: cardBackground,
                    },
                  ]}
                >
                  <Ionicons
                    name={empleadosSinExamenesCount === 0 ? 'checkmark-done-outline' : 'alert-circle-outline'}
                    size={20}
                    color={empleadosSinExamenesCount === 0 ? '#059669' : '#b45309'}
                  />
                  <ThemedText
                    style={[
                      styles.paso3StatValue,
                      { color: empleadosSinExamenesCount === 0 ? '#059669' : '#b45309' },
                    ]}
                  >
                    {empleadosPendientes.length - empleadosSinExamenesCount}/{empleadosPendientes.length}
                  </ThemedText>
                  <ThemedText style={[styles.paso3StatLabel, { color: mutedText }]}>Con exámenes</ThemedText>
                </View>
                <View style={[styles.paso3StatCard, { borderColor: primaryColor + '28', backgroundColor: cardBackground }]}>
                  <Ionicons name="medkit-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.paso3StatValue, { color: primaryColor }]}>
                    {itemsExamenesTotales.length}
                  </ThemedText>
                  <ThemedText style={[styles.paso3StatLabel, { color: mutedText }]}>Exámenes totales</ThemedText>
                </View>
              </View>
            </View>

            <ThemedText style={[styles.paso3Eyebrow, { color: primaryColor, marginTop: 20 }]}>Acción</ThemedText>
            <View style={styles.paso3ActionBlock}>
              <TouchableOpacity
                style={[
                  styles.btnAplicarATodos,
                  styles.btnAsignarExamenes,
                  styles.pedidoVerPacientesCta,
                  styles.btnPrimaryElevated,
                  requiereSedeYEmpresaParaExamenes
                    ? styles.btnAsignarExamenesDisabled
                    : { borderColor: primaryColor, backgroundColor: primaryColor },
                ]}
                onPress={
                  requiereSedeYEmpresaParaExamenes
                    ? alertaSedeEmpresaParaExamenes
                    : abrirPantallaAsignarExamenes
                }
              >
                <Ionicons
                  name="create-outline"
                  size={22}
                  color={requiereSedeYEmpresaParaExamenes ? '#9ca3af' : '#fff'}
                />
                <ThemedText
                  style={[
                    styles.btnAplicarATodosText,
                    {
                      color: requiereSedeYEmpresaParaExamenes ? '#9ca3af' : '#fff',
                      fontWeight: '700',
                    },
                  ]}
                >
                  Configurar pacientes
                </ThemedText>
              </TouchableOpacity>

              {requiereSedeYEmpresaParaExamenes ? (
                <View style={[styles.paso3Callout, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '0D' }]}>
                  <Ionicons name="information-circle-outline" size={20} color={primaryColor} />
                  <ThemedText style={[styles.paso3CalloutText, { color: textColor }]}>
                    Elija empresa y sede en el paso 1 para abrir la pantalla de pacientes y asignar exámenes.
                  </ThemedText>
                </View>
              ) : empleadosSinExamenesCount > 0 ? (
                <View
                  style={[
                    styles.paso3Callout,
                    {
                      borderColor: colorScheme === 'dark' ? '#f59e0b66' : '#f59e0b55',
                      backgroundColor: colorScheme === 'dark' ? 'rgba(251, 191, 36, 0.12)' : '#fffbeb',
                    },
                  ]}
                >
                  <Ionicons name="alert-circle-outline" size={20} color="#b45309" />
                  <ThemedText
                    style={[
                      styles.paso3CalloutText,
                      { color: colorScheme === 'dark' ? '#fde68a' : '#92400e' },
                    ]}
                  >
                    Hay {empleadosSinExamenesCount} paciente
                    {empleadosSinExamenesCount === 1 ? '' : 's'} sin exámenes. Pulse «Configurar pacientes», complete la
                    lista y vuelva aquí para avanzar al paso 4.
                  </ThemedText>
                </View>
              ) : null}
            </View>

            <View style={[styles.pedidoSectionDivider, { backgroundColor: primaryColor + '18', marginTop: 4 }]} />
            <View style={styles.pedidoSubsectionHeader}>
              <ThemedText style={[styles.pedidoSubsectionTitle, { color: primaryColor }]}>Pacientes en el pedido</ThemedText>
              <ThemedText style={styles.pedidoSubsectionMeta}>
                {empleadosPendientes.length === 0
                  ? 'Nadie en la lista'
                  : `${empleadosPendientes.length} persona${empleadosPendientes.length === 1 ? '' : 's'}`}
              </ThemedText>
            </View>
            <ScrollView style={styles.empleadosListScroll} showsVerticalScrollIndicator>
              {empleadosPendientes.map((emp, globalIndex) => (
                <View
                  key={`paso3-${emp.dni ?? 'x'}-${globalIndex}`}
                  style={[
                    styles.empleadoRow,
                    sectionCardSurface,
                    styles.empleadoRowElevated,
                    { borderColor: primaryColor + '22' },
                  ]}
                >
                  <View style={styles.empleadoInfo}>
                    <ThemedText style={styles.empleadoNombre}>{emp.nombre_completo || 'Sin nombre'}</ThemedText>
                    <ThemedText style={styles.empleadoDni}>DNI: {emp.dni}</ThemedText>
                    {(emp.cargo || emp.area) && (
                      <ThemedText style={styles.empleadoCargoArea}>
                        {[emp.cargo, emp.area].filter(Boolean).join(' • ')}
                      </ThemedText>
                    )}
                  </View>
                  <View style={styles.empleadoRowActions}>
                    <TouchableOpacity
                      style={[
                        styles.btnEmpleadoIcon,
                        {
                          borderColor: requiereSedeYEmpresaParaExamenes ? '#e2e8f0' : primaryColor + '55',
                          backgroundColor: requiereSedeYEmpresaParaExamenes ? '#f8fafc' : primaryColor + '12',
                        },
                      ]}
                      onPress={
                        requiereSedeYEmpresaParaExamenes
                          ? alertaSedeEmpresaParaExamenes
                          : () => abrirModalExamenesDetalle(globalIndex)
                      }
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Ver exámenes de ${emp.nombre_completo || emp.dni}`}
                    >
                      <Ionicons
                        name="list-outline"
                        size={22}
                        color={requiereSedeYEmpresaParaExamenes ? '#94a3b8' : primaryColor}
                      />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIcon, { borderColor: '#e74c3c' }]}
                      onPress={() => eliminarEmpleado(globalIndex)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Quitar a ${emp.nombre_completo || emp.dni} del pedido`}
                    >
                      <Ionicons name="trash-outline" size={22} color="#e74c3c" />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
              {empleadosPendientes.length === 0 ? (
                <View style={styles.emptyList}>
                  <ThemedText style={styles.emptyListText}>
                    No hay pacientes. Vuelva al paso 2 o importe desde archivo.
                  </ThemedText>
                </View>
              ) : null}
            </ScrollView>

            {examenesNoEncontrados.length > 0 && (
              <View style={[styles.bannerNoEncontrados, { borderColor: '#e74c3c', backgroundColor: '#fef2f2' }]}>
                <Ionicons name="warning-outline" size={22} color="#b91c1c" />
                <View style={styles.bannerNoEncontradosText}>
                  <ThemedText style={[styles.bannerNoEncontradosTitle, { color: '#b91c1c' }]}>
                    Exámenes del archivo no encontrados en la base de datos
                  </ThemedText>
                  <ThemedText style={styles.bannerNoEncontradosBody}>
                    Asigne manualmente: {examenesNoEncontrados.slice(0, 5).join(', ')}
                    {examenesNoEncontrados.length > 5 ? ` (+${examenesNoEncontrados.length - 5} más)` : ''}
                  </ThemedText>
                  <TouchableOpacity
                    style={styles.bannerNoEncontradosLink}
                    onPress={() => router.push('/examenes-no-encontrados' as Href)}
                  >
                    <ThemedText style={styles.bannerNoEncontradosLinkText}>Ver más</ThemedText>
                    <Ionicons name="chevron-forward" size={18} color="#b91c1c" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={[styles.paso3NavFooter, { borderTopColor: primaryColor + '18' }]}>
              <View style={styles.wizardNavInline}>
                <TouchableOpacity
                  style={[
                    styles.wizardNavBtn,
                    styles.wizardNavBtnGhost,
                    { borderColor: primaryColor + '40' },
                    pasoActual <= pasoMin && styles.wizardNavBtnDisabled,
                  ]}
                  onPress={pasoAnterior}
                  disabled={pasoActual <= pasoMin}
                >
                  <Ionicons
                    name="chevron-back"
                    size={20}
                    color={pasoActual <= pasoMin ? '#9ca3af' : primaryColor}
                  />
                  <ThemedText
                    style={[
                      styles.wizardNavBtnText,
                      { color: pasoActual <= pasoMin ? '#9ca3af' : primaryColor },
                    ]}
                  >
                    Anterior
                  </ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.wizardNavBtn,
                    { backgroundColor: puedeAvanzar ? primaryColor : primaryColor + '55' },
                    puedeAvanzar && styles.btnPrimaryElevated,
                  ]}
                  onPress={pasoSiguiente}
                  disabled={!puedeAvanzar}
                >
                  <ThemedText style={[styles.wizardNavBtnText, { color: '#fff' }]}>Siguiente</ThemedText>
                  <Ionicons name="chevron-forward" size={20} color="#fff" />
                </TouchableOpacity>
              </View>
              {mensajeAvancePaso3 ? (
                <ThemedText style={[styles.paso3NavFootnote, { color: mutedText }]}>{mensajeAvancePaso3}</ThemedText>
              ) : null}
            </View>
          </View>
        )}

        {/* === PASO 4: Revisar & confirmar === */}
        {pasoActual === 4 && (
          <View
            style={[
              styles.sectionCard,
              sectionCardSurface,
              sectionCardAccent,
              styles.pedidoFinalizarCard,
              { borderColor: primaryColor + '25' },
            ]}
          >
          <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>
            Revisar y {isNuevo ? 'crear' : 'guardar'}
          </ThemedText>
          <ThemedText style={styles.sectionCardSubtitle}>
            Verifica los datos del pedido. La cotización es opcional y puede generarse luego.
          </ThemedText>

          <View style={styles.resumenList}>
            <View style={[styles.resumenRow, { borderBottomColor: primaryColor + '12' }]}>
              <Ionicons name="business-outline" size={18} color={primaryColor} />
              <ThemedText style={styles.resumenLabel}>Empresa</ThemedText>
              <ThemedText style={styles.resumenValue} numberOfLines={1}>
                {empresas.find((e) => e.id === empresaId)?.razon_social ?? '—'}
              </ThemedText>
            </View>
            <View style={[styles.resumenRow, { borderBottomColor: primaryColor + '12' }]}>
              <Ionicons name="location-outline" size={18} color={primaryColor} />
              <ThemedText style={styles.resumenLabel}>Sede</ThemedText>
              <ThemedText style={styles.resumenValue} numberOfLines={1}>
                {sedes.find((s) => s.id === sedeId)?.nombre ?? '—'}
              </ThemedText>
            </View>
            <View style={[styles.resumenRow, { borderBottomColor: primaryColor + '12' }]}>
              <Ionicons name="people-outline" size={18} color={primaryColor} />
              <ThemedText style={styles.resumenLabel}>Pacientes</ThemedText>
              <ThemedText style={styles.resumenValue}>{empleadosPendientes.length}</ThemedText>
            </View>
            <View style={[styles.resumenRow, { borderBottomColor: primaryColor + '12' }]}>
              <Ionicons name="medkit-outline" size={18} color={primaryColor} />
              <ThemedText style={styles.resumenLabel}>Exámenes totales</ThemedText>
              <ThemedText style={styles.resumenValue}>{itemsExamenesTotales.length}</ThemedText>
            </View>
          </View>

          {incluirCotizacionDelArchivo && cotizacionEnArchivoDisponible && (
            <ThemedText style={styles.etiquetaCotizacionAdjunta}>
              Cotización adjuntada desde el archivo importado.
            </ThemedText>
          )}
          {(() => {
            if (!crearPedidoDisabled || creando) return null;

            const faltan: string[] = [];
            if (!empresaId) faltan.push('empresa');
            if (!sedeId) faltan.push('sede');
            // Solo mostramos faltantes relacionados a exámenes cuando ya se eligieron empresa y sede.
            const tieneEmpresaYSede = !!empresaId && !!sedeId;
            if (empleadosPendientes.length === 0) faltan.push('empleados');
            if (tieneEmpresaYSede) {
              if (empleadosSinExamenesCount > 0) {
                faltan.push('por lo menos un paciente sin examen');
              }
              if (empleadosPendientes.length > 0 && itemsExamenesTotales.length === 0) {
                faltan.push('al menos un examen en total');
              }
            }

            return (
              <ThemedText style={styles.mensajeFaltantesCrearPedido}>
                Falta: {faltan.join(' · ')}.
              </ThemedText>
            );
          })()}
          <TouchableOpacity
            style={[
              styles.btnCrearPedido,
              { backgroundColor: primaryColor },
              !crearPedidoDisabled && styles.btnPrimaryElevated,
              crearPedidoDisabled && styles.btnCrearPedidoDisabled,
            ]}
            onPress={handleCrearPedido}
            disabled={crearPedidoDisabled}
          >
            {creando ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="checkmark-done-outline" size={22} color="#fff" />
                <ThemedText style={styles.btnCrearPedidoText}>
                  {isNuevo ? 'Crear pedido' : 'Guardar cambios'}
                </ThemedText>
              </>
            )}
          </TouchableOpacity>
          {incluirCotizacionDelArchivo && cotizacionEnArchivoDisponible ? (
            <TouchableOpacity
              style={[styles.btnAnadirCotizacion, { borderColor: primaryColor, backgroundColor: primaryColor + '08' }]}
              onPress={() => {
                setPreviewCotizacionItems(itemsCotizacionDelArchivo());
                router.push('/ver-cotizacion-preview');
              }}
            >
              <Ionicons name="document-text-outline" size={22} color={primaryColor} />
              <ThemedText style={[styles.btnAnadirCotizacionText, { color: primaryColor }]}>Revisar cotización</ThemedText>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.btnAnadirCotizacion,
                { borderColor: primaryColor, backgroundColor: primaryColor + '08' },
                itemsExamenesTotales.length === 0 && styles.btnCrearPedidoDisabled,
              ]}
              onPress={() => handleAnadirCotizacion()}
            >
              <Ionicons name="document-text-outline" size={22} color={primaryColor} />
              <ThemedText style={[styles.btnAnadirCotizacionText, { color: primaryColor }]}>Generar cotización</ThemedText>
            </TouchableOpacity>
          )}
          </View>
        )}

        {/* === BARRA DE NAVEGACIÓN DEL WIZARD (pasos 1 y 2; paso 3 lleva la barra dentro de la tarjeta) === */}
        {pasoActual !== 4 && pasoActual !== 3 && (
          <View style={styles.wizardNav}>
            <TouchableOpacity
              style={[
                styles.wizardNavBtn,
                styles.wizardNavBtnGhost,
                { borderColor: primaryColor + '40' },
                pasoActual <= pasoMin && styles.wizardNavBtnDisabled,
              ]}
              onPress={pasoAnterior}
              disabled={pasoActual <= pasoMin}
            >
              <Ionicons
                name="chevron-back"
                size={20}
                color={pasoActual <= pasoMin ? '#9ca3af' : primaryColor}
              />
              <ThemedText
                style={[
                  styles.wizardNavBtnText,
                  { color: pasoActual <= pasoMin ? '#9ca3af' : primaryColor },
                ]}
              >
                Anterior
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.wizardNavBtn,
                { backgroundColor: puedeAvanzar ? primaryColor : primaryColor + '55' },
                puedeAvanzar && styles.btnPrimaryElevated,
              ]}
              onPress={pasoSiguiente}
              disabled={!puedeAvanzar}
            >
              <ThemedText style={[styles.wizardNavBtnText, { color: '#fff' }]}>
                Siguiente
              </ThemedText>
              <Ionicons name="chevron-forward" size={20} color="#fff" />
            </TouchableOpacity>
          </View>
        )}

        {pasoActual === 4 && (
          <View style={styles.wizardNav}>
            <TouchableOpacity
              style={[
                styles.wizardNavBtn,
                styles.wizardNavBtnGhost,
                { borderColor: primaryColor + '40' },
              ]}
              onPress={pasoAnterior}
            >
              <Ionicons name="chevron-back" size={20} color={primaryColor} />
              <ThemedText style={[styles.wizardNavBtnText, { color: primaryColor }]}>
                Volver
              </ThemedText>
            </TouchableOpacity>
          </View>
        )}
        </View>
      </ScrollView>
        </View>
      </View>
      {loadingVolverNuevoPedido && (
        <View
          style={[
            StyleSheet.absoluteFillObject,
            {
              backgroundColor: 'rgba(15, 23, 42, 0.55)',
              zIndex: 9999,
              elevation: 9999,
              justifyContent: 'center',
              alignItems: 'center',
            },
          ]}
          pointerEvents="auto"
        >
          <View style={[styles.verPacientesLoadingCard, { borderColor: primaryColor + '30', backgroundColor: cardBackground }]}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={{ marginTop: 14, fontSize: 15, fontWeight: '600', textAlign: 'center' }}>
              Cargando pedido…
            </ThemedText>
          </View>
        </View>
      )}
      </View>
      )}

      {panelVerPacientes && (
      <View
        style={{ flex: 1, minHeight: 0, width: '100%', alignSelf: 'stretch', position: 'relative' }}
        pointerEvents="box-none"
      >
      <TuSaludScreenShell
        title="Ver pacientes"
        onBack={cerrarVerPacientes}
        maxContentWidth={TUSALUD_SHELL_MAX_WIDTH}
        scroll={false}
        headerSubtitle={
          <ThemedText style={{ opacity: 0.85, fontSize: 14, lineHeight: 20 }}>
            Exámenes y tipo EMO por persona · {empleadosPendientes.length} en el pedido
          </ThemedText>
        }
        footer={
          <View
            style={[
              styles.vpFooterBar,
              {
                borderTopColor: primaryColor + '22',
                backgroundColor: cardBackground,
                paddingBottom: Math.max(insets.bottom, 14),
              },
            ]}
          >
            <TouchableOpacity
              style={[styles.vpFooterPrimaryBtn, { backgroundColor: primaryColor }]}
              onPress={cerrarVerPacientes}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel="Terminar asignación de exámenes y volver al paso 3 del pedido"
            >
              <Ionicons name="checkmark-done-outline" size={22} color="#fff" />
              <ThemedText style={styles.vpFooterPrimaryBtnText}>Listo: volver al paso 3</ThemedText>
            </TouchableOpacity>
            <ThemedText style={[styles.vpFooterHint, { color: mutedText }]}>
              Use el botón «Siguiente» del asistente en el paso 3 para ir a revisar y confirmar (paso 4).
            </ThemedText>
          </View>
        }
      >
        <ThemedView
          style={[
            styles.asignarScreen,
            {
              borderTopLeftRadius: 12,
              borderTopRightRadius: 12,
            },
            colorScheme === 'light' && { backgroundColor: '#f1f5f9' },
          ]}
        >
          <View style={[styles.asignarInner, isDesktop && styles.asignarInnerDesktop]}>
            <View style={styles.asignarBody}>
            <FlatList
              style={styles.asignarEmpleadosScroll}
              contentContainerStyle={[
                styles.asignarEmpleadosScrollContent,
                { paddingTop: 0, paddingBottom: 28 + Math.max(insets.bottom, 16) + 96 },
              ]}
              renderScrollComponent={renderVerPacientesScrollComponent}
              data={verPacientesMontarLista ? pacientesFiltradosVerPacientes : []}
              extraData={{
                empleadosPendientes,
                examenesConocidos,
                filtroEmpleado,
                bannerPerfilExito,
                emoTipoMenuOpenIdx,
                vpExamenesExpandedIdx,
              }}
              keyExtractor={(item) => `asignar-emp-${item.idx}`}
              keyboardShouldPersistTaps="handled"
              onScrollBeginDrag={() => setEmoTipoMenuOpenIdx(null)}
              initialNumToRender={12}
              maxToRenderPerBatch={16}
              windowSize={8}
              removeClippedSubviews={Platform.OS === 'android'}
              ListHeaderComponent={
                <View style={styles.vpListHeaderRoot}>
                  {bannerPerfilExito ? (
                    <View
                      style={[
                        styles.vpBannerExito,
                        { borderColor: '#10b98155', backgroundColor: '#ecfdf5' },
                      ]}
                    >
                      <Ionicons name="checkmark-circle" size={22} color="#059669" />
                      <ThemedText style={styles.vpBannerExitoText}>{bannerPerfilExito}</ThemedText>
                      <TouchableOpacity
                        onPress={() => setBannerPerfilExito(null)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        accessibilityLabel="Cerrar aviso"
                      >
                        <Ionicons name="close-circle" size={22} color="#047857" />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                  {/**
                   * Tarjeta principal:
                   *   - Cabecera con eyebrow + título.
                   *   - Tiles de métricas (icono en círculo + número grande + etiqueta).
                   *   - Search + acciones masivas separadas por línea sutil.
                   */}
                  <View
                    style={[
                      styles.vpMainSheet,
                      colorScheme === 'light' && styles.vpMainSheetLight,
                      {
                        borderColor: primaryColor + '20',
                        backgroundColor: cardBackground,
                      },
                    ]}
                  >
                    <View style={styles.vpSheetHeader}>
                      <View>
                        <ThemedText style={[styles.vpSheetEyebrow, { color: primaryColor }]}>
                          RESUMEN DEL PEDIDO
                        </ThemedText>
                        <ThemedText style={[styles.vpSheetTitle, { color: textColor }]}>
                          Pacientes y exámenes
                        </ThemedText>
                      </View>
                    </View>

                    <View style={styles.vpStatsTilesRow}>
                      {[
                        {
                          key: 'total',
                          icon: 'people-outline' as const,
                          value: String(verPacientesStats.total),
                          label: 'Pacientes',
                          color: primaryColor,
                        },
                        {
                          key: 'conPerfil',
                          icon: 'ribbon-outline' as const,
                          value: `${verPacientesStats.conPerfil}/${verPacientesStats.total}`,
                          label: 'Con perfil',
                          color:
                            verPacientesStats.total > 0 &&
                            verPacientesStats.conPerfil === verPacientesStats.total
                              ? '#059669'
                              : primaryColor,
                        },
                        {
                          key: 'sinEx',
                          icon: (verPacientesStats.sinExamenes === 0
                            ? 'checkmark-done-outline'
                            : 'alert-circle-outline') as 'checkmark-done-outline' | 'alert-circle-outline',
                          value: String(verPacientesStats.sinExamenes),
                          label: 'Sin exámenes',
                          color: verPacientesStats.sinExamenes === 0 ? '#059669' : '#b45309',
                        },
                        {
                          key: 'totalEx',
                          icon: 'medkit-outline' as const,
                          value: String(verPacientesStats.totalExamenes),
                          label: 'Exámenes',
                          color: primaryColor,
                        },
                      ].map((stat) => (
                        <View
                          key={stat.key}
                          style={[
                            styles.vpStatTile,
                            {
                              borderColor: stat.color + '24',
                              backgroundColor: stat.color + '0C',
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.vpStatTileIconWrap,
                              { backgroundColor: stat.color + '1A' },
                            ]}
                          >
                            <Ionicons name={stat.icon} size={18} color={stat.color} />
                          </View>
                          <ThemedText
                            style={[styles.vpStatTileValue, { color: stat.color }]}
                            numberOfLines={1}
                          >
                            {stat.value}
                          </ThemedText>
                          <ThemedText
                            style={[styles.vpStatTileLabel, { color: mutedText }]}
                            numberOfLines={1}
                          >
                            {stat.label}
                          </ThemedText>
                        </View>
                      ))}
                    </View>

                    <View style={[styles.vpSheetToolbar, { borderTopColor: primaryColor + '14' }]}>
                      <View
                        style={[
                          styles.searchContainer,
                          styles.asignarSearchContainer,
                          {
                            borderColor: primaryColor + '28',
                            backgroundColor: colorScheme === 'light' ? '#f8fafc' : undefined,
                          },
                        ]}
                      >
                        <Ionicons name="search" size={20} color={primaryColor} />
                        <TextInput
                          style={[styles.asignarSearchInput, { color: textColor }]}
                          placeholder="Buscar por nombre o DNI"
                          placeholderTextColor={colorScheme === 'dark' ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.38)'}
                          value={filtroEmpleado}
                          onChangeText={setFiltroEmpleado}
                          autoCapitalize="none"
                        />
                        {filtroEmpleado.length > 0 ? (
                          <TouchableOpacity
                            onPress={() => setFiltroEmpleado('')}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Ionicons name="close-circle" size={20} color={mutedText} />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                      {empleadosPendientes.length > 0 && (
                        <View style={[styles.vpMassActionsRow, isDesktop && styles.vpMassActionsRowDesktop]}>
                          <TouchableOpacity
                            style={[
                              styles.vpMassActionBtn,
                              {
                                borderColor: primaryColor + '40',
                                backgroundColor: primaryColor + '0C',
                              },
                            ]}
                            onPress={abrirAsignarPerfilATodos}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel="Asignar perfil EMO a los pacientes sin perfil"
                          >
                            <Ionicons name="ribbon-outline" size={18} color={primaryColor} />
                            <ThemedText style={[styles.vpMassActionBtnText, { color: primaryColor }]}>
                              Perfil a todos
                            </ThemedText>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.vpMassActionBtn, { backgroundColor: primaryColor, borderColor: primaryColor }]}
                            onPress={abrirModalExamenATodos}
                            activeOpacity={0.88}
                            accessibilityRole="button"
                            accessibilityLabel="Añadir examen a todos los pacientes"
                          >
                            <Ionicons name="add-circle-outline" size={18} color="#fff" />
                            <ThemedText style={[styles.vpMassActionBtnText, { color: '#fff' }]}>
                              Examen a todos
                            </ThemedText>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </View>
                </View>
              }
              ListEmptyComponent={
                !verPacientesMontarLista
                  ? null
                  : empleadosPendientes.length === 0
                    ? (
                  <View
                    style={[
                      styles.asignarEmptyState,
                      { borderColor: primaryColor + '22', backgroundColor: cardBackground },
                    ]}
                  >
                    <View style={[styles.asignarEmptyIconWrap, { backgroundColor: primaryColor + '14' }]}>
                      <Ionicons name="people-outline" size={28} color={primaryColor} />
                    </View>
                    <ThemedText style={[styles.asignarEmptyTitle, { color: textColor }]}>
                      No hay pacientes en el pedido
                    </ThemedText>
                    <ThemedText style={[styles.asignarEmptySubtitle, { color: mutedText }]}>
                      Agregue personas desde la pantalla anterior y vuelva a abrir «Ver pacientes».
                    </ThemedText>
                    <TouchableOpacity
                      style={[
                        styles.asignarEmptyCta,
                        { borderColor: primaryColor + '45', backgroundColor: primaryColor + '0E' },
                      ]}
                      onPress={cerrarVerPacientes}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel="Volver al paso 3"
                    >
                      <Ionicons name="arrow-back" size={16} color={primaryColor} />
                      <ThemedText style={[styles.asignarEmptyCtaText, { color: primaryColor }]}>
                        Volver al paso 3
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                    )
                    : empleadosPendientes.length > 0 &&
                        filtroEmpleado.trim().length > 0 &&
                        pacientesFiltradosVerPacientes.length === 0
                      ? (
                  <View
                    style={[
                      styles.asignarBusquedaVacia,
                      { borderColor: primaryColor + '28', backgroundColor: primaryColor + '0C' },
                    ]}
                  >
                    <Ionicons name="search-outline" size={28} color={primaryColor} style={{ marginBottom: 10 }} />
                    <ThemedText style={styles.asignarBusquedaVaciaTitle}>Ningún paciente coincide</ThemedText>
                    <ThemedText style={styles.asignarBusquedaVaciaBody}>
                      No hay resultados para «{filtroEmpleado.trim()}». Revise el nombre o el DNI, o borre el texto del
                      buscador para ver toda la lista.
                    </ThemedText>
                    <TouchableOpacity
                      style={[styles.asignarBusquedaVaciaBtn, { borderColor: primaryColor + '40' }]}
                      onPress={() => setFiltroEmpleado('')}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="close-circle-outline" size={20} color={primaryColor} />
                      <ThemedText style={[styles.asignarBusquedaVaciaBtnText, { color: primaryColor }]}>
                        Limpiar búsqueda
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                        )
                      : null
              }
              renderItem={({ item: { emp, idx } }) => {
                  const perfilBloqueado = tipoEmoBloqueadoPorPerfil(idx);
                  const idsEx = emp.examenes_asignados ?? [];
                  const maxNombres = 8;
                  const nombresEx = idsEx
                    .map((exId) => examenesConocidos[exId]?.nombre ?? `Examen ${exId}`)
                    .filter(Boolean);
                  const nombresVis = nombresEx.slice(0, maxNombres);
                  const nombresRest = Math.max(0, nombresEx.length - nombresVis.length);
                  const perfilesCat = perfilesCatalogoDeEmpleado(emp);
                  const soloTextoPerfil =
                    perfilesCat.length === 0 && Boolean((emp.perfil_nombre || '').trim());
                  const perfilAsignado = perfilesCat.length > 0 || soloTextoPerfil;
                  const initials = (emp.nombre_completo || emp.dni || '?')
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((s) => s[0])
                    .join('')
                    .toUpperCase();
                  return (
                <View
                  style={[
                    styles.empleadoCardAsignar,
                    sectionCardSurface,
                    styles.empleadoCardAsignarShadow,
                    { borderColor: primaryColor + '20' },
                    /**
                     * Al desplegar el menú de tipo EMO, esta tarjeta debe quedar por encima de las
                     * siguientes para que el panel flotante (posicionado absoluto) se superponga
                     * en vez de quedar tapado.
                     */
                    emoTipoMenuOpenIdx === idx && styles.empleadoCardAsignarFloating,
                  ]}
                >
                  <View style={[styles.asignarCardAccent, { backgroundColor: primaryColor }]} />
                  <View style={styles.asignarCardBody}>
                  <View style={styles.vpCardTopRow}>
                    {/* Avatar con iniciales */}
                    <View style={[styles.vpAvatar, { backgroundColor: primaryColor + '18', borderColor: primaryColor + '30' }]}>
                      <ThemedText style={[styles.vpAvatarText, { color: primaryColor }]}>
                        {initials}
                      </ThemedText>
                    </View>
                    {/* Info principal */}
                    <View style={styles.vpCardMainInfo}>
                      <ThemedText style={styles.asignarPacienteNombre} numberOfLines={1}>
                        {emp.nombre_completo || 'Sin nombre'}
                      </ThemedText>
                      <View style={styles.asignarPacienteMetaRow}>
                        <View style={styles.vpDniChip}>
                          <Ionicons name="card-outline" size={12} color={mutedText} />
                          <ThemedText style={styles.asignarPacienteDni}>{emp.dni}</ThemedText>
                        </View>
                        {emp.emo_tipo ? (
                          <View style={[styles.vpEmoBadge, { backgroundColor: primaryColor + '18', borderColor: primaryColor + '40' }]}>
                            <ThemedText style={[styles.vpEmoBadgeText, { color: primaryColor }]}>
                              {emp.emo_tipo}
                            </ThemedText>
                          </View>
                        ) : (
                          <View style={[styles.vpEmoBadge, styles.vpEmoBadgeMissing]}>
                            <Ionicons name="alert-circle-outline" size={12} color="#b45309" />
                            <ThemedText style={[styles.vpEmoBadgeText, { color: '#b45309' }]}>
                              Sin tipo EMO
                            </ThemedText>
                          </View>
                        )}
                        {idsEx.length > 0 ? (
                          <View style={[styles.asignarExamenPill, { backgroundColor: primaryColor + '14' }]}>
                            <ThemedText style={[styles.asignarExamenPillText, { color: primaryColor }]}>
                              {idsEx.length} examen{idsEx.length !== 1 ? 'es' : ''}
                            </ThemedText>
                          </View>
                        ) : null}
                        {typeof emp.precio_total_sugerido === 'number' && emp.precio_total_sugerido > 0 ? (
                          <View style={[styles.vpPrecioPill, { borderColor: '#10b98140', backgroundColor: '#10b98114' }]}>
                            <Ionicons name="pricetag-outline" size={12} color="#059669" />
                            <ThemedText style={[styles.vpPrecioPillText, { color: '#059669' }]}>
                              S/ {emp.precio_total_sugerido.toFixed(2)}
                            </ThemedText>
                          </View>
                        ) : null}
                      </View>
                      {(emp.cargo || emp.area) && (
                        <ThemedText style={styles.empleadoCargoArea} numberOfLines={1}>
                          {[emp.cargo, emp.area].filter(Boolean).join(' · ')}
                        </ThemedText>
                      )}
                    </View>
                    {/* Botón eliminar (con confirmación) */}
                    <TouchableOpacity
                      style={[styles.vpRemoveBtn, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}
                      onPress={() => eliminarEmpleadoConfirmacion(idx)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Quitar paciente del pedido"
                    >
                      <Ionicons name="trash-outline" size={18} color="#dc2626" />
                    </TouchableOpacity>
                  </View>

                  {/**
                   * Tipo de EMO: menú desplegable en la tarjeta (no modal).
                   * El panel está posicionado de forma absoluta para flotar SOBRE la sección
                   * de perfil/exámenes inferior, sin empujarlas hacia abajo cuando se abre.
                   */}
                  <View
                    style={[
                      styles.emoTipoRowPaciente,
                      { borderTopColor: primaryColor + '14' },
                      emoTipoMenuOpenIdx === idx && styles.emoTipoRowPacienteOpen,
                    ]}
                  >
                    <View style={styles.vpPerfilHeader}>
                      <Ionicons name="pulse-outline" size={16} color={primaryColor} />
                      <ThemedText style={[styles.emoTipoRowPacienteLabel, { color: primaryColor, marginBottom: 0 }]}>
                        Tipo de EMO
                      </ThemedText>
                    </View>
                    <View style={styles.emoTipoDropdownAnchor}>
                      <TouchableOpacity
                        style={[
                          styles.emoTipoDropdownTrigger,
                          {
                            borderColor: perfilBloqueado ? '#cbd5e1' : primaryColor + '38',
                            backgroundColor: colorScheme === 'dark' ? cardBackground : '#ffffff',
                            opacity: perfilBloqueado ? 0.55 : 1,
                          },
                        ]}
                        onPress={() => {
                          if (perfilBloqueado) return;
                          setEmoTipoMenuOpenIdx((prev) => (prev === idx ? null : idx));
                        }}
                        disabled={perfilBloqueado}
                        activeOpacity={0.82}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: emoTipoMenuOpenIdx === idx }}
                        accessibilityLabel="Tipo de EMO"
                      >
                        <ThemedText
                          style={[
                            styles.emoTipoDropdownTriggerText,
                            { color: emp.emo_tipo ? textColor : mutedText },
                          ]}
                          numberOfLines={1}
                        >
                          {emp.emo_tipo ?? 'Seleccionar tipo de EMO'}
                        </ThemedText>
                        <Ionicons
                          name={emoTipoMenuOpenIdx === idx ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color={perfilBloqueado ? '#94a3b8' : primaryColor}
                        />
                      </TouchableOpacity>
                      {emoTipoMenuOpenIdx === idx && !perfilBloqueado ? (
                        <View
                          style={[
                            styles.emoTipoDropdownPanel,
                            {
                              borderColor: primaryColor + '35',
                              backgroundColor: colorScheme === 'dark' ? cardBackground : '#ffffff',
                            },
                          ]}
                          pointerEvents="auto"
                        >
                          {TIPOS_EMO.map((t, tipoIdx) => {
                            const selected = emp.emo_tipo === t;
                            return (
                              <Pressable
                                key={t}
                                style={({ pressed }) => [
                                  styles.emoTipoDropdownOption,
                                  tipoIdx < TIPOS_EMO.length - 1 && {
                                    borderBottomWidth: StyleSheet.hairlineWidth,
                                    borderBottomColor: primaryColor + '18',
                                  },
                                  selected && { backgroundColor: primaryColor + '12' },
                                  pressed && { backgroundColor: primaryColor + '08' },
                                ]}
                                onPress={() => {
                                  setEmoTipoEmpleado(idx, t);
                                  setEmoTipoMenuOpenIdx(null);
                                }}
                                accessibilityRole="menuitem"
                                accessibilityState={{ selected }}
                              >
                                <ThemedText
                                  style={[
                                    styles.emoTipoDropdownOptionText,
                                    { color: selected ? primaryColor : textColor },
                                  ]}
                                >
                                  {t}
                                </ThemedText>
                                {selected ? (
                                  <Ionicons name="checkmark-circle" size={18} color={primaryColor} />
                                ) : (
                                  <View style={{ width: 18 }} />
                                )}
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                    {perfilBloqueado ? (
                      <ThemedText style={styles.emoTipoRowPacienteHint}>
                        Para cambiar el tipo EMO, primero quite los exámenes o el perfil asociado.
                      </ThemedText>
                    ) : null}
                    {!perfilBloqueado && emp.emo_multiples_tipos_marcados ? (
                      <ThemedText style={[styles.emoTipoRowPacienteHint, { color: '#b45309' }]}>
                        El archivo marcó más de un tipo EMO. Confirme uno solo.
                      </ThemedText>
                    ) : null}
                  </View>

                  {/* Perfil EMO: cabecera + Añadir pequeño (misma idea que Exámenes) */}
                  <View style={[styles.vpPerfilRow, { borderTopColor: primaryColor + '14' }]}>
                    <View style={styles.vpExamenesHeader}>
                      <View style={styles.vpPerfilHeader}>
                        <Ionicons name="ribbon-outline" size={16} color={primaryColor} />
                        <ThemedText style={[styles.vpPerfilLabel, { color: primaryColor }]}>
                          Perfil(es) EMO
                        </ThemedText>
                      </View>
                      <TouchableOpacity
                        style={[
                          styles.vpPerfilAddBtn,
                          { borderColor: primaryColor + '40', backgroundColor: primaryColor + '0C' },
                        ]}
                        onPress={() => abrirAsignarPerfilParaEmpleado(idx)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Añadir perfil del catálogo"
                        activeOpacity={0.85}
                      >
                        <Ionicons name="add" size={14} color={primaryColor} />
                        <ThemedText style={[styles.vpPerfilAddBtnText, { color: primaryColor }]}>Añadir</ThemedText>
                      </TouchableOpacity>
                    </View>
                    {perfilAsignado ? (
                      <View style={styles.vpPerfilChipsWrap}>
                        {perfilesCat.map((p) => (
                          <View
                            key={`${p.emo_perfil_id}-${p.emo_tipo}`}
                            style={[
                              styles.vpPerfilChip,
                              {
                                borderColor: '#10b98140',
                                backgroundColor: '#10b98112',
                              },
                            ]}
                          >
                            <Ionicons name="checkmark-circle" size={14} color="#059669" />
                            <ThemedText
                              style={[styles.vpPerfilChipText, { color: '#059669' }]}
                              numberOfLines={1}
                            >
                              {p.perfil_nombre}
                            </ThemedText>
                            <ThemedText style={[styles.vpPerfilChipText, { color: '#059669', fontSize: 11 }]}>
                              ({shortTipoEmo(p.emo_tipo)})
                            </ThemedText>
                          </View>
                        ))}
                        {soloTextoPerfil ? (
                          <View
                            style={[
                              styles.vpPerfilChip,
                              {
                                borderColor: '#f5970040',
                                backgroundColor: '#f5970012',
                              },
                            ]}
                          >
                            <Ionicons name="document-text-outline" size={14} color="#b45309" />
                            <ThemedText
                              style={[styles.vpPerfilChipText, { color: '#b45309' }]}
                              numberOfLines={1}
                            >
                              {emp.perfil_nombre}
                            </ThemedText>
                            <ThemedText style={[styles.vpPerfilChipText, { color: '#b45309', fontWeight: '500', fontSize: 11 }]}>
                              (sin enlace catálogo)
                            </ThemedText>
                          </View>
                        ) : null}
                      </View>
                    ) : (
                      <ThemedText style={[styles.vpPerfilEmptyHint, { color: mutedText }]}>
                        Sin perfil del catálogo.
                      </ThemedText>
                    )}
                  </View>

                  {/* Exámenes asignados */}
                  <View style={[styles.asignarExamenesAsignadosBlock, { borderTopColor: primaryColor + '14' }]}>
                    <View style={styles.vpExamenesHeader}>
                      <TouchableOpacity
                        style={[
                          styles.vpExamenesTituloToggle,
                          idsEx.length === 0 ? { opacity: 0.88 } : null,
                        ]}
                        onPress={() => idsEx.length > 0 && toggleVpExamenesLista(idx)}
                        disabled={idsEx.length === 0}
                        activeOpacity={idsEx.length > 0 ? 0.76 : 1}
                        accessibilityRole="button"
                        accessibilityLabel={`Exámenes asignados, ${idsEx.length}`}
                        accessibilityState={{ expanded: vpExamenesExpandedIdx.has(idx) }}
                      >
                        <View style={styles.vpPerfilHeader}>
                          <Ionicons name="medkit-outline" size={16} color={primaryColor} />
                          <ThemedText style={[styles.asignarExamenesAsignadosLabel, { color: primaryColor, marginBottom: 0 }]}>
                            Exámenes ({idsEx.length})
                          </ThemedText>
                        </View>
                        {idsEx.length > 0 ? (
                          <Ionicons
                            name={vpExamenesExpandedIdx.has(idx) ? 'chevron-up' : 'chevron-down'}
                            size={18}
                            color={primaryColor}
                          />
                        ) : (
                          <View style={{ width: 18 }} />
                        )}
                      </TouchableOpacity>
                      <View style={styles.vpExamenesActions}>
                        <TouchableOpacity
                          style={[styles.vpExamenActionBtn, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '0C' }]}
                          onPress={() => {
                            if (requiereSedeYEmpresaParaExamenes) {
                              alertaSedeEmpresaParaExamenes();
                              return;
                            }
                            abrirModalExamenIndividual(idx);
                          }}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          accessibilityRole="button"
                          accessibilityLabel="Añadir examen a este paciente"
                        >
                          <Ionicons name="add" size={16} color={primaryColor} />
                          <ThemedText style={[styles.vpExamenActionBtnText, { color: primaryColor }]}>
                            Añadir
                          </ThemedText>
                        </TouchableOpacity>
                        {idsEx.length > 0 ? (
                          <TouchableOpacity
                            style={[
                              styles.vpExamenActionBtn,
                              {
                                borderColor: requiereSedeYEmpresaParaExamenes ? '#e2e8f0' : primaryColor + '40',
                                backgroundColor: requiereSedeYEmpresaParaExamenes ? '#f8fafc' : primaryColor + '0C',
                              },
                            ]}
                            onPress={
                              requiereSedeYEmpresaParaExamenes
                                ? alertaSedeEmpresaParaExamenes
                                : () => abrirModalExamenesDetalle(idx)
                            }
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel="Ver lista de exámenes"
                          >
                            <Ionicons
                              name="list-outline"
                              size={16}
                              color={requiereSedeYEmpresaParaExamenes ? '#94a3b8' : primaryColor}
                            />
                            <ThemedText
                              style={[
                                styles.vpExamenActionBtnText,
                                { color: requiereSedeYEmpresaParaExamenes ? '#94a3b8' : primaryColor },
                              ]}
                            >
                              Ver lista
                            </ThemedText>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                    {idsEx.length === 0 ? (
                      <ThemedText style={[styles.vpPerfilEmptyHint, { color: mutedText }]}>
                        Sin exámenes del catálogo.
                      </ThemedText>
                    ) : vpExamenesExpandedIdx.has(idx) ? (
                      <View style={styles.asignarExamenesAsignadosChips}>
                        {nombresVis.map((nombre, i) => (
                          <View
                            key={`${idx}-${idsEx[i]}`}
                            style={[styles.asignarExamenNombreChip, { borderColor: primaryColor + '25' }]}
                          >
                            <ThemedText style={styles.asignarExamenNombreChipText} numberOfLines={2}>
                              {nombre}
                            </ThemedText>
                          </View>
                        ))}
                        {nombresRest > 0 ? (
                          <View style={[styles.asignarExamenNombreChip, styles.asignarExamenNombreChipMore]}>
                            <ThemedText style={[styles.asignarExamenNombreChipText, { fontWeight: '800' }]}>
                              +{nombresRest} más
                            </ThemedText>
                          </View>
                        ) : null}
                      </View>
                    ) : (
                      <ThemedText style={[styles.vpPerfilEmptyHint, { color: mutedText }]}>
                        Toque «Exámenes» para ver los nombres. «Añadir» y «Ver lista» siguen disponibles aquí mismo.
                      </ThemedText>
                    )}
                  </View>
                  </View>
                </View>
                  );
              }}
            />
          </View>
          </View>
        </ThemedView>
      </TuSaludScreenShell>
      {loadingVerPacientes && (
        <View
          style={[
            StyleSheet.absoluteFillObject,
            {
              backgroundColor: 'rgba(15, 23, 42, 0.55)',
              zIndex: 9999,
              elevation: 9999,
              justifyContent: 'center',
              alignItems: 'center',
            },
          ]}
          pointerEvents="auto"
        >
          <View style={[styles.verPacientesLoadingCard, { borderColor: primaryColor + '30', backgroundColor: cardBackground }]}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={{ marginTop: 14, fontSize: 15, fontWeight: '600', textAlign: 'center' }}>
              Cargando pacientes…
            </ThemedText>
          </View>
        </View>
      )}
      </View>
      )}

      {/* Modal: ingresar perfil EMO para agregar exámenes */}
      <Modal
        visible={modalAgregarPorPerfil !== null}
        animationType="fade"
        transparent
        onRequestClose={cerrarModalPerfilEmo}
      >
        <View style={styles.modalBackdropPremium}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={cerrarModalPerfilEmo}
            accessibilityLabel="Cerrar"
            accessibilityRole="button"
          />
          <View
            style={[
              styles.modalSheetPremium,
              {
                borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.35)',
                backgroundColor: cardBackground,
                maxWidth: isDesktop ? 520 : 440,
                maxHeight: Math.min(640, Dimensions.get('window').height * 0.9),
                ...(Platform.OS === 'ios'
                  ? { shadowColor: '#0f172a', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.2, shadowRadius: 28 }
                  : {}),
                ...(Platform.OS === 'android' ? { elevation: 14 } : {}),
              },
            ]}
            pointerEvents="box-none"
          >
            <View style={[styles.modalSheetAccent, { backgroundColor: primaryColor }]} />
            <TouchableOpacity
              style={styles.modalSheetCloseFab}
              onPress={cerrarModalPerfilEmo}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Cerrar"
              disabled={resolviendoEmoPorPerfil}
            >
              <Ionicons name="close" size={22} color={mutedText} />
            </TouchableOpacity>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
              nestedScrollEnabled={Platform.OS === 'android'}
              contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 18, paddingBottom: 24 }}
            >
            <ThemedText style={[styles.modalSheetTitle, { color: primaryColor }]}>
              Asignar perfil del catálogo
            </ThemedText>
            {modalAgregarPorPerfil?.scope === 'empleado' && empleadosPendientes[modalAgregarPorPerfil.index] ? (
              <ThemedText style={styles.modalSheetSubtitleCenter}>
                {empleadosPendientes[modalAgregarPorPerfil.index].nombre_completo?.trim() ||
                  `DNI ${empleadosPendientes[modalAgregarPorPerfil.index].dni}`}
              </ThemedText>
            ) : modalAgregarPorPerfil?.scope === 'todos' ? (
              <ThemedText style={styles.modalSheetSubtitleCenter}>
                Se aplica a todos los pacientes con tipo EMO en la lista; si alguno ya tenía este mismo perfil y tipo, no se duplica.
              </ThemedText>
            ) : null}

            <TextInput
              style={[styles.emoPerfilInput, { backgroundColor: colorScheme === 'dark' ? '#1e293b' : '#f8fafc', color: textColor }]}
              placeholder="Nombre del perfil (o use «Buscar en catálogo»)"
              placeholderTextColor="#94a3b8"
              value={perfilDraft}
              onChangeText={onPerfilDraftChange}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!resolviendoEmoPorPerfil}
            />

            <TouchableOpacity
              style={[styles.btnBuscarCatalogoPerfil, { borderColor: primaryColor + '50', backgroundColor: primaryColor + '0D' }]}
              onPress={() => setPerfilPickerVisible(true)}
              disabled={resolviendoEmoPorPerfil}
              activeOpacity={0.85}
            >
              <Ionicons name="library-outline" size={16} color={primaryColor} />
              <ThemedText style={[styles.btnBuscarCatalogoPerfilText, { color: primaryColor }]}>
                Buscar en el catálogo
              </ThemedText>
            </TouchableOpacity>

            {perfilDraft.trim().length > 0 && perfilDraft.trim().length < 2 ? (
              <ThemedText style={styles.emoPerfilFeedbackHint}>
                Escriba al menos 2 caracteres; comprobaremos si el perfil existe en el catálogo.
              </ThemedText>
            ) : null}

            {perfilDraft.trim().length >= 2 && perfilModalBuscando ? (
              <View style={styles.emoPerfilFeedbackRow}>
                <ActivityIndicator size="small" color={primaryColor} />
                <ThemedText style={[styles.emoPerfilFeedbackHint, { marginBottom: 0 }]}>Buscando perfiles…</ThemedText>
              </View>
            ) : null}

            {perfilDraft.trim().length >= 2 &&
            !perfilModalBuscando &&
            perfilModalSugerencias.length === 0 &&
            !perfilPickActivo ? (
              <ThemedText style={styles.emoPerfilFeedbackError}>
                No existe ningún perfil que coincida con «{perfilDraft.trim()}». Revise el nombre o créelo en
                administración (Perfiles EMO).
              </ThemedText>
            ) : null}

            {perfilDraft.trim().length >= 2 &&
            !perfilModalBuscando &&
            perfilModalSugerencias.length > 0 &&
            perfilModalNombreExacto == null ? (
              <View style={styles.emoPerfilSugerenciasBox}>
                <ThemedText style={styles.emoPerfilFeedbackWarn}>
                  No hay un perfil con ese nombre exacto. Toque un nombre para usarlo:
                </ThemedText>
                <View style={styles.emoPerfilSugerenciasChips}>
                  {perfilModalSugerencias.slice(0, 8).map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.emoPerfilSugerenciaChip, { borderColor: primaryColor + '40' }]}
                      onPress={() => {
                        setPerfilDraft(p.nombre);
                        if (modalAgregarPorPerfil?.scope === 'empleado') {
                          const tipo = empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo;
                          if (tipo) {
                            setPerfilCatalogoPick({ perfil_id: p.id, nombre: p.nombre, tipo_emo: tipo });
                          } else {
                            setPerfilCatalogoPick(null);
                          }
                        } else {
                          setPerfilCatalogoPick(null);
                        }
                      }}
                      activeOpacity={0.85}
                    >
                      <ThemedText style={[styles.emoPerfilSugerenciaChipText, { color: primaryColor }]} numberOfLines={2}>
                        {p.nombre}
                      </ThemedText>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}

            {perfilPickActivo && !perfilModalNombreExacto ? (
              <View style={[styles.emoPerfilOkBox, { borderColor: '#10b98155', backgroundColor: '#10b98112' }]}>
                <Ionicons name="checkmark-circle" size={20} color="#059669" />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.emoPerfilFeedbackOk, { color: '#047857' }]}>
                    Perfil «{perfilCatalogoPick?.nombre}» (catálogo). Pulse el botón inferior para cargar los exámenes.
                  </ThemedText>
                </View>
              </View>
            ) : null}

            {perfilModalNombreExacto ? (() => {
              const disp = perfilCatalogoDisponibleParaTipoEmo;
              const ok = disp === true;
              const warn = disp === false;
              const borderColor = ok ? '#10b98155' : warn ? '#f59e0b55' : primaryColor + '35';
              const bgColor = ok
                ? '#10b98112'
                : warn
                  ? colorScheme === 'dark'
                    ? 'rgba(245, 158, 11, 0.14)'
                    : '#fef3c7'
                  : primaryColor + '0D';
              const iconColor = ok ? '#059669' : warn ? '#d97706' : primaryColor;
              const titleColor = ok ? '#047857' : warn ? '#b45309' : primaryColor;
              const iconName = warn ? 'alert-circle' : 'checkmark-circle';
              const empIdx = modalAgregarPorPerfil?.scope === 'empleado' ? modalAgregarPorPerfil.index : null;
              const tipoPaciente =
                empIdx != null ? empleadosPendientes[empIdx]?.emo_tipo : undefined;
              return (
                <View style={[styles.emoPerfilOkBox, { borderColor, backgroundColor: bgColor }]}>
                  <Ionicons name={iconName} size={20} color={iconColor} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={[styles.emoPerfilFeedbackOk, { color: titleColor }]}>
                      Perfil «{perfilModalNombreExacto.nombre}» encontrado.
                    </ThemedText>
                    {modalAgregarPorPerfil?.scope === 'empleado' && !tipoPaciente ? (
                      <ThemedText style={[styles.emoPerfilOkExamenes, { color: '#b45309' }]}>
                        Elija el tipo EMO en la lista del paciente o al abrir «Buscar en catálogo» (tipo del perfil).
                      </ThemedText>
                    ) : null}
                    {modalAgregarPorPerfil?.scope === 'empleado' && tipoPaciente && warn ? (
                      <ThemedText style={[styles.emoPerfilOkExamenes, { color: '#b45309' }]}>
                        Sin exámenes en catálogo para {tipoPaciente} en este perfil.
                      </ThemedText>
                    ) : null}
                    {modalAgregarPorPerfil?.scope === 'todos' && warn ? (
                      <ThemedText style={[styles.emoPerfilOkExamenes, { color: '#b45309' }]}>
                        Este perfil no tiene exámenes asociados por tipo EMO en el catálogo.
                      </ThemedText>
                    ) : null}
                  </View>
                </View>
              );
            })() : null}

            <ThemedText style={styles.emoPerfilDesdeLista}>
              {modalAgregarPorPerfil?.scope === 'empleado'
                ? `Tipo EMO para resolver exámenes: ${
                    empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo
                      ? labelTipoEmo(empleadosPendientes[modalAgregarPorPerfil.index]!.emo_tipo!)
                      : '—'
                  }.`
                : 'Cada fila debe tener tipo EMO en la lista; con eso se cargan los exámenes del perfil.'}
            </ThemedText>

            <TouchableOpacity
              style={[
                styles.emoApplyBtn,
                {
                  backgroundColor:
                    puedeAplicarPerfilEMO && !resolviendoEmoPorPerfil ? primaryColor : '#94a3b8',
                },
              ]}
              disabled={!puedeAplicarPerfilEMO || resolviendoEmoPorPerfil}
              onPress={aplicarPerfilEmoAPacientes}
              activeOpacity={0.85}
            >
              {resolviendoEmoPorPerfil ? <ActivityIndicator size="small" color="#fff" /> : null}
              <ThemedText style={{ color: '#fff', fontWeight: '700', marginLeft: 8 }}>
                {modalAgregarPorPerfil?.scope === 'empleado'
                  ? 'Aplicar perfil y exámenes'
                  : 'Aplicar a todos'}
              </ThemedText>
            </TouchableOpacity>

            {(() => {
              if (puedeAplicarPerfilEMO || resolviendoEmoPorPerfil) return null;
              let msg = '';
              if (perfilDraft.trim().length < 2) {
                msg = 'Escriba al menos 2 caracteres o use «Buscar en el catálogo».';
              } else if (perfilModalBuscando && !perfilPickActivo) {
                msg = 'Espere a que termine la búsqueda…';
              } else if (
                modalAgregarPorPerfil?.scope === 'empleado' &&
                !empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo
              ) {
                msg =
                  'Seleccione el tipo EMO del paciente en la lista (o elija el perfil en el catálogo para sincronizarlo).';
              } else if (!perfilPickActivo && perfilModalNombreExacto == null) {
                msg = 'Elija un nombre de la lista o un perfil exacto del buscador.';
              }
              if (!msg) return null;
              return (
                <ThemedText style={[styles.emoPerfilFeedbackHint, { textAlign: 'center', marginTop: 8 }]}>{msg}</ThemedText>
              );
            })()}

            <TouchableOpacity
              style={[styles.emoCancelBtn, { borderColor: primaryColor + '40', backgroundColor: colorScheme === 'dark' ? '#33415530' : '#f8fafc' }]}
              onPress={cerrarModalPerfilEmo}
              disabled={resolviendoEmoPorPerfil}
            >
              <ThemedText style={{ color: primaryColor, fontWeight: '700' }}>Cancelar</ThemedText>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <PerfilExamenPicker
        visible={perfilPickerVisible}
        onClose={() => setPerfilPickerVisible(false)}
        empresaId={empresaId ?? null}
        sedeId={sedeId ?? null}
        soloTab="PERFIL"
        titulo="Seleccionar perfil EMO"
        /**
         * Al abrir desde un paciente con tipo EMO ya asignado, el picker queda fijo en ese tipo
         * para que no se elija un perfil incompatible (p. ej. ANUAL para un paciente PREOC).
         */
        tipoEmoFijo={
          modalAgregarPorPerfil?.scope === 'empleado'
            ? (empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo as EmoTipo | undefined)
            : undefined
        }
        onSelect={(sel: PickerSelection) => {
          if (sel.tipo_item === 'PERFIL') {
            const pickedTipo = sel.tipo_emo as EmoTipo;
            setPerfilCatalogoPick({
              perfil_id: sel.perfil_id,
              nombre: sel.nombre,
              tipo_emo: pickedTipo,
            });
            setPerfilDraft(sel.nombre);
            /**
             * Sincroniza el tipo EMO de los pacientes:
             *   - scope='empleado': el paciente toma el tipo del perfil elegido.
             *   - scope='todos': los pacientes que aún no tengan tipo EMO heredan el del
             *     perfil para que «Aplicar a todos» pueda resolver exámenes sin error.
             */
            setEmpleadosPendientes((prev) => {
              if (modalAgregarPorPerfil?.scope === 'empleado') {
                const ix = modalAgregarPorPerfil.index;
                return prev.map((e, i) =>
                  i === ix ? { ...e, emo_tipo: pickedTipo, emo_multiples_tipos_marcados: false } : e
                );
              }
              if (modalAgregarPorPerfil?.scope === 'todos') {
                return prev.map((e) =>
                  e.emo_tipo ? e : { ...e, emo_tipo: pickedTipo, emo_multiples_tipos_marcados: false }
                );
              }
              return prev;
            });
            /**
             * Auto-aplicación: en el siguiente render (con el estado actualizado) un useEffect
             * dispara `aplicarPerfilEmoAPacientes`, evitando que el usuario tenga que pulsar
             * dos veces para confirmar (picker → "Aplicar a todos").
             */
            setAutoAplicarPerfilTick((n) => n + 1);
          }
          setPerfilPickerVisible(false);
        }}
      />

      <Modal visible={modalExamenParaIndex !== null} animationType="fade" transparent>
        <View style={styles.modalBackdropPremium}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={cerrarModalExamen}
            accessibilityLabel="Cerrar"
            accessibilityRole="button"
          />
          <View
            style={[
              styles.modalSheetPremium,
              {
                backgroundColor: cardBackground,
                borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.35)',
                maxWidth: isDesktop ? 560 : 440,
                height: Math.min(580, Dimensions.get('window').height * 0.88),
                maxHeight: Math.min(580, Dimensions.get('window').height * 0.88),
                ...(Platform.OS === 'ios'
                  ? {
                      shadowColor: '#0f172a',
                      shadowOffset: { width: 0, height: 12 },
                      shadowOpacity: 0.2,
                      shadowRadius: 24,
                    }
                  : {}),
                ...(Platform.OS === 'android' ? { elevation: 14 } : {}),
              },
            ]}
            pointerEvents="box-none"
          >
            <View style={[styles.modalSheetAccent, { backgroundColor: primaryColor }]} />
            <TouchableOpacity
              style={styles.modalSheetCloseFab}
              onPress={cerrarModalExamen}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Cerrar"
            >
              <Ionicons name="close" size={22} color={mutedText} />
            </TouchableOpacity>
            <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 }}>
              <ThemedText style={[styles.modalSheetTitle, { color: primaryColor }]} numberOfLines={2}>
                Añadir examen a{' '}
                {modalExamenParaIndex !== null ? empleadosPendientes[modalExamenParaIndex]?.nombre_completo : ''}
              </ThemedText>
              <ThemedText style={[styles.modalSheetSubtitleCenter, { color: mutedText }]}>
                Busque por nombre o código. Pulse buscar o Intro.
              </ThemedText>
              {!sedeId ? (
                <View style={[styles.modalMessage, { backgroundColor: primaryColor + '12', borderRadius: 14, marginTop: 4 }]}>
                  <ThemedText style={[styles.modalMessageText, { color: primaryColor }]}>
                    Seleccione empresa y sede en el paso 1.
                  </ThemedText>
                </View>
              ) : cargandoModalBuscarExamen ? (
                <View style={{ paddingVertical: 40, paddingHorizontal: 16, alignItems: 'center', gap: 14, flex: 1, justifyContent: 'center' }}>
                  <ActivityIndicator size="large" color={primaryColor} />
                  <ThemedText style={{ fontSize: 15, opacity: 0.88, textAlign: 'center', color: mutedText }}>
                    Cargando catálogo de exámenes…
                  </ThemedText>
                </View>
              ) : (
                <>
                  <View style={styles.searchRow}>
                    <View
                      style={[
                        styles.searchContainer,
                        {
                          borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.35)' : '#e2e8f0',
                          flex: 1,
                          backgroundColor: colorScheme === 'dark' ? '#1e293b' : '#f8fafc',
                        },
                      ]}
                    >
                      <Ionicons name="search-outline" size={20} color={primaryColor} style={{ marginRight: 8 }} />
                      <TextInput
                        style={[styles.searchInput, { color: textColor }]}
                        value={queryBusqueda}
                        onChangeText={handleQueryChange}
                        placeholder="Ej. hemograma, audiometría…"
                        placeholderTextColor={mutedText}
                        blurOnSubmit={false}
                        returnKeyType="search"
                        onSubmitEditing={() => ejecutarBusqueda()}
                      />
                    </View>
                    <TouchableOpacity
                      style={[styles.searchBtn, { backgroundColor: primaryColor, borderRadius: 14 }]}
                      onPress={ejecutarBusqueda}
                      disabled={loadingBusqueda || queryBusqueda.trim().length < 2}
                    >
                      {loadingBusqueda ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Ionicons name="search" size={22} color="#fff" />
                      )}
                    </TouchableOpacity>
                  </View>
                  <ScrollView
                    style={{ flex: 1, minHeight: 120 }}
                    contentContainerStyle={{ paddingBottom: 12 }}
                    showsVerticalScrollIndicator
                  >
                    {resultadosBusqueda.map((examen) => (
                      <TouchableOpacity
                        key={examen.examen_id}
                        style={[
                          styles.examenRow,
                          {
                            borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                            backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                          },
                        ]}
                        onPress={() => seleccionarExamenParaEmpleado(examen)}
                        activeOpacity={0.72}
                      >
                        <View style={[styles.examenRowIconWrap, { backgroundColor: primaryColor + '14' }]}>
                          <Ionicons name="flask-outline" size={22} color={primaryColor} />
                        </View>
                        <View style={styles.examenInfo}>
                          <ThemedText style={styles.examenNombre}>{examen.nombre_examen}</ThemedText>
                          <ThemedText style={[styles.examenMeta, { color: mutedText }]}>
                            {(examen.examen_principal || '')} • S/ {Number(examen.precio).toFixed(2)}
                          </ThemedText>
                        </View>
                        <Ionicons name="chevron-forward-circle" size={28} color={primaryColor} />
                      </TouchableOpacity>
                    ))}
                    {resultadosBusqueda.length === 0 && !loadingBusqueda && (
                      <View style={styles.emptySearchBox}>
                        <Ionicons name="search-outline" size={36} color={mutedText} style={{ marginBottom: 12 }} />
                        <ThemedText style={[styles.emptySearchText, { color: mutedText }]}>
                          {busquedaRealizada && queryBusqueda.trim().length >= 2
                            ? 'No se encontraron exámenes. Intente con otro término.'
                            : 'Escriba al menos 2 letras y pulse el botón de buscar.'}
                        </ThemedText>
                      </View>
                    )}
                  </ScrollView>
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={modalExamenATodos} animationType="fade" transparent>
        <View style={styles.modalBackdropPremium}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={cerrarModalExamenATodos}
            accessibilityLabel="Cerrar"
            accessibilityRole="button"
          />
          <View
            style={[
              styles.modalSheetPremium,
              {
                backgroundColor: cardBackground,
                borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.35)',
                maxWidth: isDesktop ? 560 : 440,
                height: Math.min(580, Dimensions.get('window').height * 0.88),
                maxHeight: Math.min(580, Dimensions.get('window').height * 0.88),
                ...(Platform.OS === 'ios'
                  ? {
                      shadowColor: '#0f172a',
                      shadowOffset: { width: 0, height: 12 },
                      shadowOpacity: 0.2,
                      shadowRadius: 24,
                    }
                  : {}),
                ...(Platform.OS === 'android' ? { elevation: 14 } : {}),
              },
            ]}
            pointerEvents="box-none"
          >
            <View style={[styles.modalSheetAccent, { backgroundColor: primaryColor }]} />
            <TouchableOpacity
              style={styles.modalSheetCloseFab}
              onPress={cerrarModalExamenATodos}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Cerrar"
            >
              <Ionicons name="close" size={22} color={mutedText} />
            </TouchableOpacity>
            <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 }}>
              <ThemedText style={[styles.modalSheetTitle, { color: primaryColor }]} numberOfLines={2}>
                Añadir examen a todos los pacientes
              </ThemedText>
              <ThemedText style={[styles.modalSheetSubtitleCenter, { color: mutedText }]}>
                Busque por nombre o código. El examen se añadirá a todos los pacientes del pedido.
              </ThemedText>
              {!sedeId ? (
                <View style={[styles.modalMessage, { backgroundColor: primaryColor + '12', borderRadius: 14, marginTop: 4 }]}>
                  <ThemedText style={[styles.modalMessageText, { color: primaryColor }]}>
                    Seleccione empresa y sede en el paso 1.
                  </ThemedText>
                </View>
              ) : cargandoModalBuscarExamen ? (
                <View style={{ paddingVertical: 40, paddingHorizontal: 16, alignItems: 'center', gap: 14, flex: 1, justifyContent: 'center' }}>
                  <ActivityIndicator size="large" color={primaryColor} />
                  <ThemedText style={{ fontSize: 15, opacity: 0.88, textAlign: 'center', color: mutedText }}>
                    Cargando catálogo de exámenes…
                  </ThemedText>
                </View>
              ) : (
                <>
                  <View style={styles.searchRow}>
                    <View
                      style={[
                        styles.searchContainer,
                        {
                          borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.35)' : '#e2e8f0',
                          flex: 1,
                          backgroundColor: colorScheme === 'dark' ? '#1e293b' : '#f8fafc',
                        },
                      ]}
                    >
                      <Ionicons name="search-outline" size={20} color={primaryColor} style={{ marginRight: 8 }} />
                      <TextInput
                        style={[styles.searchInput, { color: textColor }]}
                        value={queryBusqueda}
                        onChangeText={handleQueryChange}
                        placeholder="Ej. hemograma, audiometría…"
                        placeholderTextColor={mutedText}
                        blurOnSubmit={false}
                        returnKeyType="search"
                        onSubmitEditing={() => ejecutarBusqueda()}
                      />
                    </View>
                    <TouchableOpacity
                      style={[styles.searchBtn, { backgroundColor: primaryColor, borderRadius: 14 }]}
                      onPress={ejecutarBusqueda}
                      disabled={loadingBusqueda || queryBusqueda.trim().length < 2}
                    >
                      {loadingBusqueda ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Ionicons name="search" size={22} color="#fff" />
                      )}
                    </TouchableOpacity>
                  </View>
                  <ScrollView
                    style={{ flex: 1, minHeight: 120 }}
                    contentContainerStyle={{ paddingBottom: 12 }}
                    showsVerticalScrollIndicator
                  >
                    {resultadosBusqueda.map((examen) => (
                      <TouchableOpacity
                        key={examen.examen_id}
                        style={[
                          styles.examenRow,
                          {
                            borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                            backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                          },
                        ]}
                        onPress={() => seleccionarExamenParaTodos(examen)}
                        activeOpacity={0.72}
                      >
                        <View style={[styles.examenRowIconWrap, { backgroundColor: primaryColor + '14' }]}>
                          <Ionicons name="people-outline" size={22} color={primaryColor} />
                        </View>
                        <View style={styles.examenInfo}>
                          <ThemedText style={styles.examenNombre}>{examen.nombre_examen}</ThemedText>
                          <ThemedText style={[styles.examenMeta, { color: mutedText }]}>
                            {(examen.examen_principal || '')} • S/ {Number(examen.precio).toFixed(2)}
                          </ThemedText>
                        </View>
                        <Ionicons name="chevron-forward-circle" size={28} color={primaryColor} />
                      </TouchableOpacity>
                    ))}
                    {resultadosBusqueda.length === 0 && !loadingBusqueda && (
                      <View style={styles.emptySearchBox}>
                        <Ionicons name="search-outline" size={36} color={mutedText} style={{ marginBottom: 12 }} />
                        <ThemedText style={[styles.emptySearchText, { color: mutedText }]}>
                          {busquedaRealizada && queryBusqueda.trim().length >= 2
                            ? 'No se encontraron exámenes. Intente con otro término.'
                            : 'Escriba al menos 2 letras y pulse el botón de buscar.'}
                        </ThemedText>
                      </View>
                    )}
                  </ScrollView>
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: detalle de exámenes del empleado */}
      <Modal visible={modalExamenesEmpleadoIndex !== null} animationType="fade" transparent>
        <View style={styles.modalBackdropPremium}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={cerrarModalExamenesEmpleado}
            accessibilityLabel="Cerrar"
            accessibilityRole="button"
          />
          <View
            style={[
              styles.modalSheetPremium,
              {
                backgroundColor: cardBackground,
                borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.35)',
                maxWidth: isDesktop ? 560 : 440,
                height: Math.min(560, Dimensions.get('window').height * 0.85),
                maxHeight: Math.min(560, Dimensions.get('window').height * 0.85),
                ...(Platform.OS === 'ios'
                  ? {
                      shadowColor: '#0f172a',
                      shadowOffset: { width: 0, height: 12 },
                      shadowOpacity: 0.2,
                      shadowRadius: 24,
                    }
                  : {}),
                ...(Platform.OS === 'android' ? { elevation: 14 } : {}),
              },
            ]}
            pointerEvents="box-none"
          >
            <View style={[styles.modalSheetAccent, { backgroundColor: primaryColor }]} />
            <TouchableOpacity
              style={styles.modalSheetCloseFab}
              onPress={cerrarModalExamenesEmpleado}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Cerrar"
            >
              <Ionicons name="close" size={22} color={mutedText} />
            </TouchableOpacity>
            {modalExamenesEmpleadoIndex !== null && (() => {
              const emp = empleadosPendientes[modalExamenesEmpleadoIndex];
              if (!emp) return null;
              return (
                <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 }}>
                  <ThemedText style={[styles.modalSheetTitle, { color: primaryColor }]} numberOfLines={2}>
                    Exámenes de {emp.nombre_completo || 'Sin nombre'}
                  </ThemedText>
                  <ThemedText style={[styles.modalSheetSubtitleCenter, { color: mutedText }]}>
                    Lista asignada a este paciente. Puede quitar exámenes con la papelera.
                  </ThemedText>
                  {cargandoModalListaExamenes ? (
                    <View style={{ paddingVertical: 40, paddingHorizontal: 16, alignItems: 'center', gap: 14, flex: 1, justifyContent: 'center' }}>
                      <ActivityIndicator size="large" color={primaryColor} />
                      <ThemedText style={{ fontSize: 15, opacity: 0.88, textAlign: 'center', color: mutedText }}>
                        Cargando catálogo de exámenes…
                      </ThemedText>
                    </View>
                  ) : (
                  <ScrollView style={{ flex: 1, minHeight: 120 }} contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator>
                    {(() => {
                      const nombresArchivo =
                        (emp as { nombres_examenes?: string[] }).nombres_examenes ?? [];
                      const tieneIds = emp.examenes_asignados.length > 0;
                      const total = Math.max(emp.examenes_asignados.length, nombresArchivo.length);

                      if (total === 0) {
                        return (
                          <View style={styles.emptySearchBox}>
                            <Ionicons name="document-text-outline" size={36} color={mutedText} style={{ marginBottom: 12 }} />
                            <ThemedText style={[styles.emptySearchText, { color: mutedText }]}>
                              Sin exámenes asignados.
                            </ThemedText>
                          </View>
                        );
                      }

                      if (tieneIds) {
                        return emp.examenes_asignados.map((exId) => {
                          const info = examenesConocidos[exId];
                          const esParaTodos = examenesParaTodos.includes(exId);
                          return (
                            <View
                              key={exId}
                              style={[
                                styles.examenRow,
                                {
                                  borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                                  backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                                },
                              ]}
                            >
                              <View style={[styles.examenRowIconWrap, { backgroundColor: primaryColor + '14' }]}>
                                <Ionicons name="clipboard-outline" size={22} color={primaryColor} />
                              </View>
                              <View style={styles.examenInfo}>
                                <ThemedText style={styles.examenNombre}>
                                  {info?.nombre ?? `Examen ${exId}`}
                                </ThemedText>
                                <View
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    marginTop: 4,
                                    gap: 8,
                                  }}
                                >
                                  <View
                                    style={[
                                      styles.badgeParaTodos,
                                      esParaTodos
                                        ? { backgroundColor: primaryColor + '25' }
                                        : {
                                            backgroundColor:
                                              colorScheme === 'dark' ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.06)',
                                          },
                                    ]}
                                  >
                                    <ThemedText
                                      style={[
                                        styles.badgeParaTodosText,
                                        { color: esParaTodos ? primaryColor : mutedText },
                                      ]}
                                    >
                                      {esParaTodos ? 'Para todos' : 'Solo para este'}
                                    </ThemedText>
                                  </View>
                                </View>
                              </View>
                              <TouchableOpacity
                                style={[styles.btnEmpleadoIcon, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}
                                onPress={() =>
                                  eliminarExamenDeEmpleado(modalExamenesEmpleadoIndex, exId)
                                }
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                              >
                                <Ionicons name="trash-outline" size={20} color="#dc2626" />
                              </TouchableOpacity>
                            </View>
                          );
                        });
                      }

                      // No hay IDs aún pero sí nombres provenientes del archivo:
                      // no se muestran como exámenes asignados; se considera que no tiene exámenes del catálogo.
                      return (
                        <View style={styles.emptySearchBox}>
                          <Ionicons name="alert-circle-outline" size={36} color={mutedText} style={{ marginBottom: 12 }} />
                          <ThemedText style={[styles.emptySearchText, { color: mutedText }]}>
                            Sin exámenes asignados del catálogo. Revise “Exámenes no encontrados”.
                          </ThemedText>
                        </View>
                      );
                    })()}
                  </ScrollView>
                  )}
                </View>
              );
            })()}
          </View>
        </View>
      </Modal>

      {resolviendoExamenesArchivo && (
        <View style={styles.overlayResolviendo}>
          <View style={styles.overlayResolviendoBox}>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.overlayResolviendoTitle}>
              Analizando archivo de empleados
            </ThemedText>
            <ThemedText style={styles.overlayResolviendoBody}>
              Buscando exámenes en el catálogo y preparando el pedido...
            </ThemedText>
          </View>
        </View>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  notificacionExitoWrapper: {
    position: Platform.select({ web: 'fixed' as const, default: 'absolute' as const }),
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  inner: {
    flex: 1,
  },
  pageColumn: {
    flex: 1,
    width: '100%',
    alignSelf: 'stretch',
    position: 'relative',
  },
  innerDesktop: {
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
  },
  /** Barra de título a todo el ancho (el contenido del scroll sigue en innerDesktop). */
  headerBleed: {
    width: '100%',
    alignSelf: 'stretch',
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  headerInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  headerInnerRowDesktop: {
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
  },
  scrollAreaWrap: {
    flex: 1,
    width: '100%',
  },
  headerShadowLight: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 5,
  },
  /** Botón volver: hit area circular (no cuadrado redondeado). */
  btnBack: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: { fontSize: 22, flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 32, paddingTop: 16 },
  /** En escritorio web el scroll puede repartir ancho entre columna principal y «Finalizar». */
  contentDesktop: {
    alignItems: 'stretch',
    paddingHorizontal: 24,
  },
  pedidoFlowStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 20,
  },
  pedidoFlowItem: { alignItems: 'center', width: 88, maxWidth: '32%' },
  pedidoFlowDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pedidoFlowDotText: { fontSize: 14, fontWeight: '700' },
  pedidoFlowLabel: { fontSize: 11, fontWeight: '600', textAlign: 'center', marginTop: 6, lineHeight: 14 },
  pedidoFlowLine: {
    width: 28,
    height: 3,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 22,
    opacity: 0.9,
  },
  pedidoEditHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 20,
  },
  pedidoEditHintText: { flex: 1, fontSize: 14, lineHeight: 21, opacity: 0.88 },

  // ===== Wizard =====
  wizardStripWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 20,
  },
  wizardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    paddingHorizontal: 4,
    flexShrink: 1,
  },
  wizardDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wizardDotText: { fontSize: 14, fontWeight: '700' },
  wizardItemLabels: { flexShrink: 1 },
  wizardItemLabel: { fontSize: 13, fontWeight: '600', lineHeight: 16 },
  wizardItemSub: { fontSize: 11, opacity: 0.55, marginTop: 1 },
  wizardLine: {
    flexGrow: 1,
    minWidth: 16,
    height: 2,
    borderRadius: 1,
    marginHorizontal: 4,
    alignSelf: 'center',
  },
  wizardBody: { width: '100%' },
  wizardNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 18,
    marginBottom: 8,
  },
  wizardNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 12,
    minWidth: 140,
    flex: 1,
    maxWidth: 240,
  },
  wizardNavBtnGhost: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
  },
  wizardNavBtnDisabled: { opacity: 0.5 },
  wizardNavBtnText: { fontSize: 15, fontWeight: '700' },
  /** Navegación Anterior / Siguiente dentro del bloque del paso 3 (no duplicar con la barra global). */
  wizardNavInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 0,
    marginBottom: 0,
  },

  /** Paso 3 wizard: jerarquía visual (resumen → acción → navegación). */
  paso3Subtitle: { marginBottom: 14 },
  paso3Eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  paso3StatsWell: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  paso3StatsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  paso3StatCard: {
    flexGrow: 1,
    flexBasis: '28%',
    minWidth: 104,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  paso3StatValue: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  paso3StatLabel: { fontSize: 11, fontWeight: '700', textAlign: 'center', lineHeight: 14 },
  paso3ActionBlock: { gap: 12, marginBottom: 4 },
  paso3Callout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  paso3CalloutText: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  paso3NavFooter: {
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  paso3NavFootnote: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 12,
    paddingHorizontal: 6,
  },
  wizardHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 12,
  },
  wizardHintText: { flex: 1, fontSize: 13, fontWeight: '600' },

  // ===== Stats grid (legacy name; paso 3 usa paso3Stats*) =====
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginVertical: 14,
  },
  statCard: {
    flexGrow: 1,
    minWidth: 110,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    gap: 4,
  },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 12, opacity: 0.7, fontWeight: '600' },

  // ===== Resumen list (paso 4) =====
  resumenList: { marginTop: 12, marginBottom: 4 },
  resumenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  resumenLabel: { flex: 1, fontSize: 14, fontWeight: '600', opacity: 0.7 },
  resumenValue: { fontSize: 14, fontWeight: '700', maxWidth: '55%', textAlign: 'right' },

  pedidoLayoutRow: { width: '100%' },
  pedidoLayoutRowDesktop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
  },
  pedidoMainColumn: { flex: 1, minWidth: 0, width: '100%' },
  pedidoSideColumn: { width: '100%' },
  pedidoSideColumnDesktop: {
    width: 360,
    flexShrink: 0,
    alignSelf: 'flex-start',
  },
  pedidoSectionDivider: { height: 1, width: '100%', marginVertical: 20 },
  pedidoSubsectionHeader: { marginBottom: 12, gap: 4 },
  pedidoSubsectionTitle: { fontSize: 15, fontWeight: '700' },
  pedidoSubsectionMeta: { fontSize: 13, opacity: 0.65 },
  pedidoFinalizarCard: { marginBottom: 0 },
  pedidoVerPacientesCta: { alignSelf: 'stretch', width: '100%', justifyContent: 'center' },
  empleadosListScroll: { maxHeight: 320 },
  asignarEmpleadosScroll: { flexGrow: 1, marginTop: 0, backgroundColor: 'transparent' },
  asignarEmpleadosScrollContent: { paddingBottom: 40, flexGrow: 1 },
  empleadosMasRow: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  empleadosMasText: { fontSize: 13, opacity: 0.7, textAlign: 'center' },
  empleadoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  empleadoRowElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.09,
    shadowRadius: 10,
    elevation: 4,
  },
  empleadoCardAsignar: {
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 16,
    overflow: 'hidden',
  },
  empleadoCardAsignarShadow: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 18,
    elevation: 4,
  },
  /**
   * Estado «dropdown EMO abierto»: la tarjeta deja de clipear el contenido (para que el
   * panel flotante pueda dibujarse fuera de sus límites) y se eleva sobre las tarjetas
   * siguientes para no quedar tapada visualmente.
   */
  empleadoCardAsignarFloating: {
    overflow: 'visible',
    zIndex: 50,
    ...(Platform.OS === 'android' ? { elevation: 20 } : {}),
  },
  asignarCardAccent: { height: 4, width: '100%' },
  asignarCardBody: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
  empleadoRowTopAsignar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  asignarPacienteNombre: { fontSize: 17, fontWeight: '700', marginBottom: 8, letterSpacing: -0.2 },
  asignarPacienteMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  asignarPacienteDni: { fontSize: 13, fontWeight: '600', opacity: 0.72 },
  asignarExamenPill: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  asignarExamenPillText: { fontSize: 12, fontWeight: '700' },
  asignarAccionesGroup: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  btnEmpleadoIconAsignar: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  btnEmpleadoIconPeligro: {
    borderColor: '#fecaca',
    backgroundColor: '#fff5f5',
  },
  badgeCountAsignar: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: '#fff',
  },
  badgeCountAsignarText: { fontSize: 10, fontWeight: '800', color: '#fff' },
  emoTipoRowPaciente: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 8,
  },
  /**
   * Cuando se abre el dropdown, esta fila se eleva sobre el contenido inferior dentro
   * de la propia tarjeta (gracias a zIndex en web; en RN nativo elevation lo refuerza).
   */
  emoTipoRowPacienteOpen: {
    zIndex: 50,
    ...(Platform.OS === 'android' ? { elevation: 24 } : {}),
  },
  emoTipoRowPacienteLabel: { fontSize: 12, fontWeight: '700', marginBottom: 10, letterSpacing: 0.2 },
  /** Ancla del menú: position:'relative' permite que el panel se posicione absolutamente. */
  emoTipoDropdownAnchor: {
    position: 'relative',
    zIndex: 50,
  },
  emoTipoDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    gap: 10,
  },
  emoTipoDropdownTriggerText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  /**
   * Panel posicionado de forma absoluta: flota inmediatamente debajo del trigger sin
   * ocupar espacio en el flujo del layout. zIndex/elevation altos para superponerse
   * a hermanos posteriores (tanto en web como en Android).
   */
  emoTipoDropdownPanel: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 4,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 100,
    elevation: 16,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
  },
  emoTipoDropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 10,
  },
  emoTipoDropdownOptionText: { fontSize: 14, fontWeight: '600', flex: 1 },
  emoTipoRowPacienteHint: { fontSize: 12, opacity: 0.68, marginTop: 10, lineHeight: 17 },
  asignarEmptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 22,
    marginTop: 6,
    borderRadius: 12,
    borderWidth: 1,
    alignSelf: 'stretch',
  },
  asignarEmptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  asignarEmptyTitle: { fontSize: 16, fontWeight: '800', marginBottom: 6, textAlign: 'center', letterSpacing: -0.2 },
  asignarEmptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 320,
    marginBottom: 16,
  },
  asignarEmptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
  },
  asignarEmptyCtaText: { fontSize: 13, fontWeight: '700' },
  asignarBusquedaVacia: {
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 24,
    paddingHorizontal: 20,
    alignItems: 'center',
    marginBottom: 16,
  },
  asignarBusquedaVaciaTitle: { fontSize: 17, fontWeight: '800', marginBottom: 8, textAlign: 'center' },
  asignarBusquedaVaciaBody: {
    fontSize: 14,
    lineHeight: 21,
    opacity: 0.82,
    textAlign: 'center',
    marginBottom: 16,
    maxWidth: 340,
  },
  asignarBusquedaVaciaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1.5,
    backgroundColor: '#fff',
  },
  asignarBusquedaVaciaBtnText: { fontSize: 15, fontWeight: '700' },
  asignarExamenesAsignadosBlock: {
    marginTop: 4,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  asignarExamenesAsignadosLabel: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.2,
    marginBottom: 10,
  },
  asignarExamenesAsignadosChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  asignarExamenNombreChip: {
    maxWidth: '100%',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: '#f8fafc',
  },
  asignarExamenNombreChipMore: { backgroundColor: '#fff' },
  asignarExamenNombreChipText: { fontSize: 12, fontWeight: '600', color: '#334155', lineHeight: 16 },
  modalAyudaRoja: {
    fontSize: 13,
    color: '#b91c1c',
    textAlign: 'center',
    marginBottom: 14,
    lineHeight: 19,
  },
  emoPerfilDesdeLista: { fontSize: 14, opacity: 0.8, marginTop: 6, marginBottom: 18, lineHeight: 21 },
  empleadoInfo: { flex: 1 },
  empleadoRowActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  empleadoNombre: { fontSize: 16, fontWeight: '600', marginBottom: 4 },
  empleadoDni: { fontSize: 13, opacity: 0.7, marginBottom: 2 },
  empleadoExamenes: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  empleadoExamenesDelArchivo: { fontSize: 12, opacity: 0.9, marginTop: 2 },
  badgeParaTodos: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeParaTodosText: { fontSize: 12, fontWeight: '600' },
  btnEmpleadoIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  badgeCount: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeCountText: { fontSize: 10, fontWeight: '700', color: '#fff' },
  /**
   * Contenedor del cuerpo en «Ver pacientes»: `marginTop` deja ver el fondo de la página
   * entre el header del shell (gradiente) y el bloque gris de la lista.
   */
  asignarScreen: { flex: 1, marginTop: 32 },
  asignarInner: {
    flex: 1,
  },
  asignarInnerDesktop: {
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
  },
  asignarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  asignarHeaderLight: {
    backgroundColor: '#ffffff',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  asignarHeaderTitles: { flex: 1, minWidth: 0 },
  asignarTitleMain: { fontSize: 22, fontWeight: '800', letterSpacing: -0.35 },
  asignarTitleSub: { fontSize: 13, opacity: 0.62, marginTop: 4, lineHeight: 18 },
  asignarBody: { flex: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 32 },
  asignarHintCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
  },
  asignarHintCardText: { flex: 1, fontSize: 13, lineHeight: 20, opacity: 0.88 },

  /** Cabecera de la lista: ocupa el ancho útil dentro del cuerpo (sin negativos que se recorten en web). */
  vpListHeaderRoot: {
    alignSelf: 'stretch',
    paddingTop: 0,
    paddingBottom: 4,
  },

  // ===== Ver pacientes: tarjeta única (cabecera + tiles + búsqueda + acciones) =====
  vpMainSheet: {
    alignSelf: 'stretch',
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 14,
  },
  vpMainSheetLight: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  /** Cabecera de la hoja (eyebrow + título). */
  vpSheetHeader: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
  },
  vpSheetEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  vpSheetTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  /** Tiles individuales con icono en círculo + valor grande + etiqueta. */
  vpStatsTilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 14,
  },
  vpStatTile: {
    flexGrow: 1,
    flexBasis: 110,
    minWidth: 110,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    gap: 4,
  },
  vpStatTileIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  vpStatTileValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  vpStatTileLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  vpSheetToolbar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 10,
  },

  vpBannerExito: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
  },
  vpBannerExitoText: { flex: 1, fontSize: 14, lineHeight: 20, color: '#065f46', fontWeight: '600' },

  // ===== Ver pacientes: toolbar =====
  vpMassActionsRow: {
    flexDirection: 'column',
    gap: 8,
    marginTop: 4,
  },
  vpMassActionsRowDesktop: { flexDirection: 'row' },
  vpMassActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    flex: 1,
  },
  vpMassActionBtnText: { fontSize: 14, fontWeight: '700' },

  /** Barra fija inferior en «Ver pacientes» (TuSaludScreenShell footer). */
  vpFooterBar: {
    width: '100%',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  vpFooterPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 14,
  },
  vpFooterPrimaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  vpFooterHint: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 10,
    paddingHorizontal: 8,
    opacity: 0.88,
  },

  // ===== Ver pacientes: card =====
  vpCardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  vpAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vpAvatarText: { fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },
  vpCardMainInfo: { flex: 1, minWidth: 0 },
  vpDniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(100, 116, 139, 0.10)',
  },
  vpEmoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  vpEmoBadgeText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  vpEmoBadgeMissing: {
    borderColor: '#f5970040',
    backgroundColor: '#f5970012',
    borderWidth: 1,
  },
  vpPrecioPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  vpPrecioPillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  vpRemoveBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vpPerfilRow: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    gap: 8,
  },
  vpPerfilHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  vpPerfilLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  vpPerfilAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 7,
    borderWidth: 1,
  },
  vpPerfilAddBtnText: { fontSize: 11, fontWeight: '700' },
  vpPerfilEmptyHint: {
    fontSize: 12,
    lineHeight: 17,
    fontStyle: 'italic',
    opacity: 0.75,
  },
  vpPerfilChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    width: '100%',
  },
  vpPerfilChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignSelf: 'flex-start',
    flexShrink: 1,
    maxWidth: '100%',
  },
  vpPerfilChipText: { fontSize: 13, fontWeight: '700' },
  vpExamenesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  vpExamenesTituloToggle: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 2,
    paddingRight: 4,
  },
  vpExamenesActions: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  vpExamenActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  vpExamenActionBtnText: { fontSize: 12, fontWeight: '700' },

  asignarToolbar: { width: '100%', gap: 12 },
  asignarToolbarDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 14,
  },
  asignarSearchRowDesktop: { flex: 1, marginBottom: 0, minWidth: 220 },
  asignarSearchRowInPanel: { marginBottom: 0 },
  asignarSearchContainer: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  asignarSearchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 4,
  },
  btnAnadirTodosVerPacientes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  btnAnadirTodosVerPacientesMobile: { marginTop: 4 },
  btnAnadirTodosVerPacientesText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  btnAnadirTodosToolbar: { justifyContent: 'center' },
  btnAplicarATodos: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
    alignSelf: 'center',
  },
  btnAsignarExamenes: { minWidth: 220, justifyContent: 'center' },
  btnAsignarExamenesDisabled: {
    borderColor: '#d1d5db',
    backgroundColor: '#f3f4f6',
    opacity: 0.9,
  },
  mensajeAsignarExamenesDisabled: {
    color: '#b91c1c',
    fontSize: 13,
    marginTop: -6,
    marginBottom: 12,
    textAlign: 'center',
  },
  btnAplicarATodosText: { fontSize: 14, fontWeight: '600' },
  bannerNoEncontrados: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 20,
  },
  bannerNoEncontradosText: { flex: 1 },
  bannerNoEncontradosTitle: { fontSize: 14, fontWeight: '700', marginBottom: 4 },
  bannerNoEncontradosBody: { fontSize: 13, opacity: 0.9 },
  bannerErrorImportacion: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 20,
  },
  bannerErrorImportacionText: { flex: 1 },
  bannerErrorImportacionBody: { fontSize: 14, opacity: 0.95, marginBottom: 12, lineHeight: 20 },
  bannerErrorImportacionBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8, alignSelf: 'flex-start' },
  bannerErrorImportacionBtnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  sectionCard: {
    position: 'relative',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    marginBottom: 20,
    overflow: 'visible',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.11,
    shadowRadius: 22,
    elevation: 6,
  },
  sectionCardTitle: { fontSize: 17, fontWeight: '700', marginBottom: 6, letterSpacing: 0.2 },
  sectionCardSubtitle: { fontSize: 14, opacity: 0.75, marginBottom: 16, lineHeight: 20 },
  etiquetaCotizacionAdjunta: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    backgroundColor: '#fef9c3',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  bannerResumenImportacion: {
    width: '100%',
    alignSelf: 'stretch',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 18,
    paddingHorizontal: 18,
    marginBottom: 16,
    gap: 14,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 14,
    elevation: 4,
  },
  bannerResumenImportacionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  bannerResumenImportacionIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerResumenImportacionHeaderText: {
    flex: 1,
    minWidth: 0,
    paddingTop: 2,
  },
  bannerResumenImportacionTitulo: {
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 25,
    letterSpacing: 0.2,
  },
  bannerResumenImportacionSubtitulo: {
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
  },
  bannerResumenImportacionChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  bannerResumenImportChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
  },
  bannerResumenImportChipText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.15,
  },
  bannerResumenImportacionCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  bannerResumenImportacionCtaText: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  fieldLabel: { fontSize: 14, fontWeight: '600', marginBottom: 8, opacity: 0.9 },
  empresaSedeBox: {
    borderRadius: 12,
    borderWidth: 1.5,
    padding: 16,
    overflow: 'visible',
  },
  empresaSedeElevated: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  empresaSedeLabel: { fontSize: 15, fontWeight: '700', marginBottom: 10 },
  empresaReadOnlyRow: { marginBottom: 16 },
  empresaReadOnlyText: { fontSize: 15, opacity: 0.9 },
  sedeDropdownContainer: {
    marginTop: 4,
    position: 'relative',
    zIndex: 5000000,
  },
  sedeDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  sedeDropdownTriggerRaised: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  sedeDropdownTriggerText: { fontSize: 16 },
  sedeDropdownPlaceholder: { opacity: 0.5 },
  sedeDropdownList: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 4,
    maxHeight: 220,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 9999,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 12,
  },
  dropdownListOpaque: {
    backgroundColor: '#ffffff',
  },
  sedeDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 8,
  },
  sedeDropdownItemText: { fontSize: 16 },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 18,
  },
  chipWrapLast: { marginBottom: 0 },
  chip: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#e0e0e0',
    minWidth: 120,
    maxWidth: 280,
  },
  chipText: { fontSize: 14 },
  btnCrearPedido: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  btnPrimaryElevated: {
    shadowColor: '#0c4a6e',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 6,
  },
  btnOutlineRaised: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 6,
    elevation: 3,
  },
  mensajeFaltantesCrearPedido: {
    color: '#b91c1c',
    fontSize: 13,
    marginBottom: 10,
  },
  btnCrearPedidoDisabled: {
    opacity: 0.5,
  },
  bannerNoEncontradosLink: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 2,
  },
  bannerNoEncontradosLinkText: {
    color: '#b91c1c',
    fontWeight: '700',
    fontSize: 14,
  },
  btnCrearPedidoText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  stepCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    marginBottom: 24,
  },
  stepIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  stepLabel: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  formCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  formInput: {
    borderWidth: 1.5,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 10,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  btnAgregarEmpleado: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 11,
    marginTop: 6,
  },
  btnAgregarEmpleadoElevated: {
    shadowColor: '#0c4a6e',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 5,
  },
  btnAgregarEmpleadoText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  btnImportar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    marginBottom: 20,
  },
  btnImportarText: { fontWeight: '600', fontSize: 15 },
  empleadosListLabel: { fontSize: 15, fontWeight: '600', marginBottom: 10 },
  empleadoRowPaso1: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  empleadoCargoArea: { fontSize: 12, opacity: 0.65, marginTop: 2 },
  emptyList: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  emptyListText: { fontSize: 14, opacity: 0.6 },
  lineaAgregar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    marginTop: 8,
    marginBottom: 24,
  },
  lineaAgregarText: { fontSize: 15, fontWeight: '600' },
  modalMessage: { paddingVertical: 24, alignItems: 'center', gap: 16 },
  modalMessageText: { fontSize: 15, opacity: 0.85, textAlign: 'center', paddingHorizontal: 16 },
  emptySearchBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 28,
    marginTop: 10,
    marginHorizontal: 4,
  },
  emptySearchText: {
    fontSize: 15,
    textAlign: 'center',
    color: '#64748b',
    lineHeight: 24,
  },
  btnAnadirCotizacion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  btnAnadirCotizacionText: { fontSize: 16, fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 18,
  },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  sectionSubtitle: { fontSize: 14, opacity: 0.7, marginBottom: 20 },
  sedesGrid: { gap: 14, marginBottom: 20 },
  sedeCardSelect: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  sedeCardIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sedeCardNombre: { flex: 1, fontSize: 16, fontWeight: '700' },
  sedeCardCount: { fontSize: 13, opacity: 0.6 },
  btnVolverSede: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 0,
    marginBottom: 12,
    alignSelf: 'flex-start',
  },
  btnVolverSedeText: { fontSize: 15, fontWeight: '600' },
  sedeActualBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    marginBottom: 16,
  },
  sedeActualNombre: { fontSize: 16, fontWeight: '700' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  searchBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 6,
    color: '#1e293b',
  },
  examenesListCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    maxHeight: 340,
  },
  examenesScroll: { maxHeight: 316 },
  examenesEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 12,
  },
  examenesEmptyText: { fontSize: 15, opacity: 0.6, textAlign: 'center' },
  examenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  examenRowIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  examenInfo: { flex: 1, minWidth: 0 },
  examenNombre: { fontSize: 15, fontWeight: '700', marginBottom: 4, letterSpacing: -0.2 },
  examenMeta: { fontSize: 13, fontWeight: '500' },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#ccc',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 12,
  },
  resumenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    marginBottom: 20,
  },
  resumenText: { fontSize: 15, fontWeight: '600' },
  helpText: { fontSize: 14, opacity: 0.8, marginBottom: 16, lineHeight: 20 },
  textArea: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 16,
    minHeight: 200,
    textAlignVertical: 'top',
    fontSize: 15,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopWidth: 1,
  },
  btnAtras: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  btnCrear: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  btnCrearText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
  },
  modalOverlayCentered: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  /** Fondo modal (tocar fuera cierra sin interferir con botones internos). */
  modalBackdropPremium: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 24,
  },
  modalSheetPremium: {
    width: '100%',
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
  },
  modalSheetAccent: {
    height: 4,
    width: '100%',
  },
  modalSheetCloseFab: {
    position: 'absolute',
    right: 10,
    top: 10,
    zIndex: 4,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSheetTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: 8,
  },
  modalSheetSubtitle: {
    fontSize: 15,
    opacity: 0.82,
    lineHeight: 22,
    marginBottom: 18,
    textAlign: 'left',
  },
  modalSheetSubtitleCenter: {
    fontSize: 14,
    opacity: 0.82,
    lineHeight: 21,
    marginBottom: 16,
    textAlign: 'center',
  },
  confirmSalirOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  confirmSalirCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  confirmSalirHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  confirmSalirHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
    minWidth: 0,
  },
  confirmSalirIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmSalirTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  confirmSalirTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  confirmSalirSubtitle: {
    fontSize: 13,
    marginTop: 2,
    fontWeight: '500',
  },
  confirmSalirCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmSalirMessageBox: {
    marginHorizontal: 16,
    marginTop: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  confirmSalirMessage: {
    fontSize: 15,
    lineHeight: 22,
    opacity: 0.95,
  },
  confirmSalirActions: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 18,
    gap: 10,
  },
  confirmSalirActionsMobile: {
    flexDirection: 'column',
  },
  confirmSalirActionsDesktop: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  confirmSalirBtnOutline: {
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmSalirBtnOutlineText: {
    fontSize: 15,
    fontWeight: '600',
  },
  confirmSalirBtnDanger: {
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmSalirBtnDangerText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    maxHeight: '90%',
    padding: 24,
    overflow: 'hidden',
  },
  modalContentCentered: {
    width: '100%',
    maxWidth: 560,
    borderRadius: 20,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    minHeight: 200,
  },
  modalContentCenteredDesktop: {
    maxWidth: 860,
    maxHeight: '92%',
    minHeight: 320,
  },
  modalHeaderBar: {
    paddingTop: 20,
    paddingBottom: 16,
    paddingLeft: 22,
    paddingRight: 8,
    marginHorizontal: -24,
    marginTop: -24,
    marginBottom: 18,
    borderBottomWidth: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 0,
    position: 'relative',
    paddingRight: 32,
  },
  modalTitleWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 19, fontWeight: '700' },
  modalCloseBtn: {
    position: 'absolute',
    right: 0,
    top: 0,
    padding: 4,
  },
  modalExamenesScroll: {
    flexGrow: 0,
    maxHeight: 440,
    minHeight: 200,
    marginBottom: 10,
  },
  modalExamenesScrollDesktop: {
    maxHeight: 580,
    minHeight: 280,
  },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, borderWidth: 1 },
  modalBtnOk: { paddingVertical: 10, paddingHorizontal: 24, borderRadius: 10 },
  confirmOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  confirmBox: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    width: '100%',
    maxWidth: 360,
    borderWidth: 1,
  },
  confirmIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  confirmTitle: { fontSize: 20, fontWeight: '700', marginBottom: 12 },
  confirmText: { fontSize: 15, textAlign: 'center', marginBottom: 24, lineHeight: 22 },
  confirmActions: { flexDirection: 'row', gap: 12 },
  confirmCancel: { paddingVertical: 12, paddingHorizontal: 24 },
  confirmOk: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
  verPacientesLoadingCard: {
    paddingVertical: 24,
    paddingHorizontal: 28,
    borderRadius: 16,
    borderWidth: 1,
    maxWidth: 320,
    width: '88%',
    alignItems: 'center',
  },
  overlayResolviendo: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15,23,42,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  overlayResolviendoBox: {
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingVertical: 24,
    paddingHorizontal: 24,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  overlayResolviendoTitle: {
    marginTop: 16,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  overlayResolviendoBody: {
    marginTop: 8,
    fontSize: 14,
    textAlign: 'center',
    color: '#6b7280',
    lineHeight: 20,
  },
  modalBtnOkWide: {
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
  },
  modalBtnDisabled: { opacity: 0.6 },
  emoPerfilInput: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 10,
    backgroundColor: '#f8fafc',
    color: '#1e293b',
    fontSize: 16,
  },
  btnBuscarCatalogoPerfil: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 10,
    marginBottom: 12,
  },
  btnBuscarCatalogoPerfilText: { fontSize: 13, fontWeight: '600' },
  emoPerfilFeedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  emoPerfilFeedbackHint: {
    fontSize: 13,
    opacity: 0.72,
    lineHeight: 19,
    marginBottom: 12,
  },
  emoPerfilFeedbackError: {
    fontSize: 13,
    color: '#b91c1c',
    lineHeight: 20,
    marginBottom: 12,
    fontWeight: '600',
  },
  emoPerfilFeedbackWarn: {
    fontSize: 13,
    color: '#a16207',
    lineHeight: 19,
    marginBottom: 10,
    fontWeight: '600',
  },
  emoPerfilSugerenciasBox: { marginBottom: 12 },
  emoPerfilSugerenciasChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  emoPerfilSugerenciaChip: {
    maxWidth: '100%',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    backgroundColor: '#fff',
  },
  emoPerfilSugerenciaChipText: { fontSize: 13, fontWeight: '700' },
  emoPerfilOkBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  emoPerfilFeedbackOk: { fontSize: 14, fontWeight: '800', marginBottom: 4 },
  emoPerfilOkExamenes: { fontSize: 12, opacity: 0.82, lineHeight: 18 },
  emoTipoChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderColor: '#e5e7eb',
    backgroundColor: '#fff',
  },
  emoApplyBtn: {
    marginTop: 6,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoCancelBtn: {
    borderRadius: 12,
    paddingVertical: 15,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    marginTop: 14,
  },
});
