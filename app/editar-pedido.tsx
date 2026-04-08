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
} from 'react-native';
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
  normalizarNombrePerfilEmoImport,
  crearVistaPreviaImportacion,
  type ResultadoParseoEmpleados,
  type CampoMapeo,
} from '@/utils/parseEmpleadosFile';
import {
  crearDiagnostico,
  diagnosticosDesdeResultadoParseo,
  diagnosticosDesdeLineasNombrePerfilBd,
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
    onAgregar({
      dni: dniTrim,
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
        placeholder="DNI *"
        placeholderTextColor="rgba(0,0,0,0.4)"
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
  const { resolveEmoPerfil, listarPerfilesFiltrados } = useEmoPerfiles();
  const isDesktop = useIsDesktop();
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
  const [modalModoAgregarExamen, setModalModoAgregarExamen] = useState<
    | null
    | { scope: 'empleado'; index: number }
    | { scope: 'todos' }
  >(null);
  const [modalAgregarPorPerfil, setModalAgregarPorPerfil] = useState<
    | null
    | { scope: 'empleado'; index: number }
    | { scope: 'todos' }
  >(null);
  const [perfilDraft, setPerfilDraft] = useState('');
  const [perfilModalSugerencias, setPerfilModalSugerencias] = useState<EmoPerfilConExamenes[]>([]);
  const [perfilModalBuscando, setPerfilModalBuscando] = useState(false);
  const [resolviendoEmoPorPerfil, setResolviendoEmoPorPerfil] = useState(false);
  /** Controla que primero se resuelva el set base EMO antes de resolver exámenes adicionales del archivo. */
  const [emoBaseResolucionCompleta, setEmoBaseResolucionCompleta] = useState(true);
  const resolverEmoPerfilBaseRef = useRef(false);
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
    const next: Record<string, string> = { verPacientes: '' };
    if (pedidoId) next.id = String(pedidoId);
    router.setParams(next);
    requestAnimationFrame(() => {
      setLoadingVolverNuevoPedido(true);
    });
  }, [pedidoId]);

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
      console.log('[Import] Resultado del parser:', { empleadosCount: resultado.empleados.length, mensajes: resultado.mensajes });
      if (resultado.empleados.length === 0) {
        console.log('[Import] 0 empleados -> mostrar error y volver');
        const mensajeCompleto =
          (resultado.mensajes.length > 0 ? resultado.mensajes.join(' ') : '') ||
          'El archivo no tiene un formato válido o no contiene datos de empleados reconocibles (columnas como DNI, Nombre, Cargo, Área). Por favor use un archivo .csv, .txt, .xlsx o .pdf con encabezados y filas de datos correctos.';
        setErrorImportacion(mensajeCompleto);
        Alert.alert(
          'Error al importar',
          mensajeCompleto,
          [{ text: 'Entendido', onPress: volverTrasErrorImportacion }]
        );
        return;
      }

      setErrorImportacion(null);
      console.log('[Import] Importación OK, asignando', resultado.empleados.length, 'empleados');
      console.log('[Import][debug] ========== Pacientes (normalizados para estado) ==========');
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
      empleadosConExamenes.forEach((e, idx) => {
        console.log(`[Import][debug] Paciente ${idx + 1}/${empleadosConExamenes.length}`, {
          nombre_completo: e.nombre_completo,
          dni: e.dni,
          perfil_nombre: e.perfil_nombre ?? null,
          emo_tipo: e.emo_tipo ?? null,
          nombres_examenes: e.nombres_examenes ?? null,
          cargo: e.cargo ?? null,
          area: e.area ?? null,
          emo_perfil_id: e.emo_perfil_id ?? null,
          examenes_asignados: e.examenes_asignados?.length ?? 0,
        });
      });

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
      });

      console.log('[Import][debug] ========== Confirmar mapeo (parser) ==========');
      console.log('[Import][debug] Parser: total filas empleados', resultado.empleados.length);
      resultado.empleados.forEach((e, idx) => {
        console.log(`[Import][debug] Paciente ${idx + 1}/${resultado.empleados.length} (raw parser)`, {
          nombre_completo: e.nombre_completo,
          dni: e.dni,
          perfil_nombre: e.perfil_nombre ?? null,
          emo_tipo: e.emo_tipo ?? null,
          nombres_examenes: e.nombres_examenes ?? null,
          cargo: e.cargo ?? null,
          area: e.area ?? null,
        });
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
      const lineasAlertaNombreBd = new Set<string>();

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
          if (res.coincidencia_laxa || res.coincidencia_parcial || res.texto_distinto_de_bd) {
            const bd = res.nombre_perfil_bd ?? '—';
            const sufijo = res.coincidencia_laxa
              ? ' [sin espacios]'
              : res.coincidencia_parcial
                ? ' [coincidencia parcial]'
                : '';
            const linea = `• «${payload.perfilNombre}» → «${bd}» (${payload.emoTipo})${sufijo}`;
            lineasAlertaNombreBd.add(linea);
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

      const alertasNombreArr = Array.from(lineasAlertaNombreBd);
      if (alertasNombreArr.length > 0) {
        agregarDiagnosticosImportacion(diagnosticosDesdeLineasNombrePerfilBd(alertasNombreArr));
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
            };
          }
          const data = examIdsByKey.get(key);
          if (!data) return emp;
          const idsSet = new Set<number>([...emp.examenes_asignados, ...data.examenIds]);
          const nombreCanonico = data.nombre_perfil_bd?.trim() || perfilNombre;
          return {
            ...emp,
            perfil_nombre: nombreCanonico,
            emo_perfil_id: data.perfil_id ?? null,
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
  // solo se asignan si `buscarExamenes` (GET /api/precios/buscar por sede) devuelve coincidencia exacta normalizada.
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
      const noEncontrados = new Set<string>();
      const nombreAExamenId: Record<string, number> = {};
      const examenInfo: Record<number, { id: number; nombre: string; precio: number }> = {};

      for (const nombreArchivo of nombresUnicos) {
        if (!nombreArchivo || nombreArchivo.length < 2) continue;
        const buscados = await buscarExamenes(sedeId, nombreArchivo);
        const claveArchivo = normalizarParaComparacion(nombreArchivo);
        let encontrado = false;
        for (const ex of buscados) {
          if (normalizarParaComparacion(ex.nombre_examen) === claveArchivo) {
            nombreAExamenId[nombreArchivo] = ex.examen_id;
            examenInfo[ex.examen_id] = { id: ex.examen_id, nombre: ex.nombre_examen, precio: ex.precio };
            encontrado = true;
            break;
          }
        }
        if (!encontrado) noEncontrados.add(nombreArchivo);
      }

      setExamenesConocidos((prev) => ({ ...prev, ...examenInfo }));
      const listaNoEncontrados = Array.from(noEncontrados).sort();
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
            const id = nombreAExamenId[nom.trim()];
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
      const k = claveDniParaDedupImport(data.dni);
      setEmpleadosPendientes((prev) => {
        if (k && prev.some((e) => claveDniParaDedupImport(e.dni) === k)) {
          Alert.alert(
            'DNI duplicado',
            `Ya hay un paciente en la lista con el mismo documento (${data.dni.trim()}). No se añadió la fila repetida.`
          );
          return prev;
        }
        return [
          ...prev,
          {
            dni: data.dni,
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

  const abrirModalExamen = (index: number) => {
    if (requiereSedeYEmpresaParaExamenes) {
      alertaSedeEmpresaParaExamenes();
      return;
    }
    setModalModoAgregarExamen({ scope: 'empleado', index });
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
    const { examen_id, nombre_examen, precio } = examen;
    setExamenesConocidos((prev) => ({ ...prev, [examen_id]: { id: examen_id, nombre: nombre_examen, precio } }));
    setEmpleadosPendientes((prev) => {
      const next = [...prev];
      const ids = new Set(next[modalExamenParaIndex!].examenes_asignados);
      ids.add(examen_id);
      next[modalExamenParaIndex!] = { ...next[modalExamenParaIndex!], examenes_asignados: Array.from(ids) };
      return next;
    });
    setResultadosBusqueda([]);
    setQueryBusqueda('');
    queryBusquedaRef.current = '';
    cerrarModalExamen();
  }, [modalExamenParaIndex]);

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
    setModalModoAgregarExamen({ scope: 'todos' });
  };

  /**
   * Bloquea los chips PREOC/ANUAL/… solo si ya hay exámenes y además hay perfil (catálogo o texto de importación).
   * Sin exámenes asignados el tipo EMO puede cambiarse aunque venga perfil del Excel o resolución previa.
   */
  const tipoEmoBloqueadoPorPerfil = (index: number) => {
    const emp = empleadosPendientes[index];
    if (!emp) return false;
    if ((emp.examenes_asignados?.length ?? 0) === 0) return false;
    return emp?.emo_perfil_id != null || Boolean(emp?.perfil_nombre && emp?.emo_tipo);
  };

  /** Todos ya enlazados a un perfil del catálogo (emo_perfil_id); «Por perfil masivo» no aplica. */
  const perfilYaDefinidoParaTodos = () => {
    if (empleadosPendientes.length === 0) return false;
    return empleadosPendientes.every((emp) => emp?.emo_perfil_id != null);
  };

  /** Fila aún sin enlace a catálogo: hace falta tipo EMO antes de aplicar perfil masivo. */
  const faltaEmoParaPerfilTodos = () =>
    empleadosPendientes.some((emp) => emp.emo_perfil_id == null && !emp?.emo_tipo);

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

  const cerrarModalModoAgregarExamen = () => setModalModoAgregarExamen(null);

  const seleccionarModoAgregarIndividual = () => {
    const payload = modalModoAgregarExamen;
    if (!payload) return;
    setModalModoAgregarExamen(null);
    if (payload.scope === 'empleado') abrirModalExamenIndividual(payload.index);
    else abrirModalExamenIndividualATodos();
  };

  const seleccionarModoAgregarPorPerfil = () => {
    const payload = modalModoAgregarExamen;
    if (!payload) return;
    setModalModoAgregarExamen(null);
    setPerfilDraft('');
    setModalAgregarPorPerfil(payload);
  };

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
    /** Nombre en BD (evita desajustes); el botón solo se habilita con match exacto en catálogo. */
    const perfilNombreResolucion = perfilModalNombreExacto?.nombre?.trim() || perfilNombre;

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
          Alert.alert('Falta tipo EMO', 'Selecciona el tipo de EMO del paciente en la lista de Ver pacientes.');
          return;
        }
        const res = await resolveEmoPerfil({ perfilNombre: perfilNombreResolucion, emoTipo: tipo, sedeId });
        const examenes = res.examenes ?? [];
        if (examenes.length === 0) {
          const nom = empleadosPendientes[idx]?.nombre_completo ?? '';
          agregarDiagnosticosImportacion(
            diagnosticosDesdePerfilesSinExamenes([
              { perfilNombre: perfilNombreResolucion, emoTipo: tipo, pacientes: nom ? [nom] : [] },
            ])
          );
          return;
        }
        const diagBd = diagnosticoPerfilModalNombreDistinto(res, perfilNombreResolucion);
        if (diagBd) agregarDiagnosticosImportacion([diagBd]);
        const examIds = examenes.map((x) => x.examen_id);
        mergeExamenesConocidos(examenes);
        const nombreCanonico = res.nombre_perfil_bd?.trim() || perfilNombreResolucion;

        // No usar tipoEmoBloqueadoPorPerfil aquí: importación puede traer perfil_nombre+emo_tipo sin exámenes resueltos;
        // el usuario debe poder aplicar el catálogo desde este modal.
        setEmpleadosPendientes((prev) =>
          prev.map((emp, i) => {
            if (i !== idx) return emp;
            const ids = new Set<number>([...(emp.examenes_asignados ?? []), ...examIds]);
            return {
              ...emp,
              perfil_nombre: nombreCanonico,
              emo_tipo: tipo,
              emo_perfil_id: res.perfil_id ?? null,
              examenes_asignados: Array.from(ids),
            };
          })
        );
      } else {
        for (const emp of empleadosPendientes) {
          if (emp.emo_perfil_id != null) continue;
          if (!emp.emo_tipo) {
            Alert.alert(
              'Falta tipo EMO',
              'Todos los pacientes pendientes de enlace al catálogo deben tener un tipo de EMO en la lista de Ver pacientes.'
            );
            return;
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

        for (let i = 0; i < acumulado.length; i++) {
          const emp = acumulado[i];
          if (emp.emo_perfil_id != null) continue;
          const tipo = emp.emo_tipo!;
          const res = await resolveEmoPerfil({ perfilNombre: perfilNombreResolucion, emoTipo: tipo, sedeId });
          const examenes = res.examenes ?? [];
          if (examenes.length === 0) {
            const key = `${perfilNombreResolucion}|||${tipo}`;
            if (!sinExamenesMap.has(key)) {
              sinExamenesMap.set(key, {
                perfilNombre: perfilNombreResolucion,
                emoTipo: tipo,
                pacientes: [],
              });
            }
            sinExamenesMap.get(key)!.pacientes.push(emp.nombre_completo);
            continue;
          }
          resueltoPorIndice[i] = { res, examenes };
        }

        if (sinExamenesMap.size > 0) {
          agregarDiagnosticosImportacion(
            diagnosticosDesdePerfilesSinExamenes(Array.from(sinExamenesMap.values()))
          );
          return;
        }

        for (let i = 0; i < acumulado.length; i++) {
          const bundle = resueltoPorIndice[i];
          if (!bundle) continue;
          const emp = acumulado[i];
          const { res, examenes } = bundle;
          const tipo = emp.emo_tipo!;
          if (res.coincidencia_laxa || res.texto_distinto_de_bd) {
            const bd = res.nombre_perfil_bd ?? '—';
            lineasNombreDistintoBd.add(
              `• (${tipo}) «${perfilNombreResolucion}» → «${bd}»${res.coincidencia_laxa ? ' [sin espacios]' : ''}`
            );
          }
          const examIds = examenes.map((x) => x.examen_id);
          mergeExamenesConocidos(examenes);
          const ids = new Set<number>([...(emp.examenes_asignados ?? []), ...examIds]);
          const nombreCanonico = res.nombre_perfil_bd?.trim() || perfilNombreResolucion;
          acumulado[i] = {
            ...emp,
            perfil_nombre: nombreCanonico,
            emo_tipo: tipo,
            emo_perfil_id: res.perfil_id ?? null,
            examenes_asignados: Array.from(ids),
          };
        }
        if (lineasNombreDistintoBd.size > 0) {
          agregarDiagnosticosImportacion(diagnosticosDesdeLineasModalMasivo(Array.from(lineasNombreDistintoBd)));
        }
        setEmpleadosPendientes(acumulado);
      }

      setModalAgregarPorPerfil(null);
      setPerfilDraft('');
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

  const abrirPantallaAsignarExamenes = () => {
    if (requiereSedeYEmpresaParaExamenes) {
      alertaSedeEmpresaParaExamenes();
      return;
    }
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
        /** Quitar enlace al perfil del catálogo al editar los exámenes (ya no aplica el paquete resuelto). */
        const quitarPerfilCatalogo = emp.emo_perfil_id != null;
        next[empleadoIndex] = {
          ...emp,
          examenes_asignados: filtered,
          ...(quitarPerfilCatalogo ? { emo_perfil_id: null, perfil_nombre: undefined } : {}),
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
    const sinExamenes = empleadosPendientes.filter((e) => e.examenes_asignados.length === 0);
    if (sinExamenes.length > 0) faltan.push('• Por lo menos un paciente sin examen (paso 3)');
    const items = empleadosPendientes.length > 0 ? agregarExamenesDesdePacientes(empleadosPendientes) : [];
    if (items.length === 0 && empleadosPendientes.length > 0) faltan.push('• Al menos un examen asignado en total');

    if (faltan.length > 0) {
      Alert.alert(
        'Datos incompletos',
        'Para crear el pedido faltan:\n\n' + faltan.join('\n') + '\n\nComplete los datos e intente de nuevo.'
      );
      return;
    }

    setCreando(true);
    try {
      const examenes = items.map((i) => ({ examen_id: i.id, cantidad: i.cantidad }));
      const empleados = empleadosPendientes.map((e) => ({
        dni: e.dni,
        nombre_completo: e.nombre_completo,
        cargo: e.cargo,
        area: e.area,
        examenes: e.examenes_asignados,
        emo_tipo: e.emo_tipo ?? null,
        emo_perfil_id: e.emo_perfil_id ?? null,
      }));
      const payload: {
        empresa_id: number;
        sede_id: number;
        total_empleados: number;
        examenes: { examen_id: number; cantidad: number }[];
        empleados: {
          dni: string;
          nombre_completo: string;
          cargo?: string;
          area?: string;
          examenes: number[];
          emo_tipo?: EmoTipo | null;
          emo_perfil_id?: number | null;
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
      console.log('[TuSalud:pedidos] CREAR → envío POST /api/pedidos', {
        isCliente,
        userIdSesion: user?.id ?? null,
        payload: {
          empresa_id: payload.empresa_id,
          sede_id: payload.sede_id,
          examenes: payload.examenes.length,
          empleados: payload.empleados.length,
          cliente_usuario_id: payload.cliente_usuario_id ?? null,
        },
      });
      const res = await crearPedido(payload);
      const id = res.pedido?.id ?? 0;
      setPedidoActualId(id);
      const p = res.pedido;
      console.log('[TuSalud:pedidos] CREAR ← respuesta OK', {
        pedido_id: id,
        numero_pedido: p?.numero_pedido ?? null,
        estado: p?.estado ?? null,
        cliente_usuario_id_en_pedido: p?.cliente_usuario_id ?? null,
        empresa_id: p?.empresa_id ?? null,
        sede_id: p?.sede_id ?? null,
        mensaje: res.message ?? null,
      });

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
                examen_id: it.examen_id,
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
    return idsCount === 0 && nombresCount === 0;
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
          const list = await listarPerfilesFiltrados({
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
  }, [perfilDraft, modalAgregarPorPerfil, empleadosPendientes, listarPerfilesFiltrados]);

  const perfilModalNombreExacto = useMemo(() => {
    if (perfilModalBuscando) return null;
    const t = perfilDraft.trim();
    if (t.length < 2 || perfilModalSugerencias.length === 0) return null;
    const norm = normalizarNombrePerfilEMO(t);
    return perfilModalSugerencias.find((p) => normalizarNombrePerfilEMO(p.nombre) === norm) ?? null;
  }, [perfilDraft, perfilModalSugerencias, perfilModalBuscando]);

  const puedeAplicarPerfilEMO = useMemo(() => {
    const t = perfilDraft.trim();
    if (t.length < 2) return false;
    if (perfilModalBuscando) return false;
    if (perfilModalNombreExacto == null) return false;
    if (modalAgregarPorPerfil?.scope === 'empleado') {
      const tipo = empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo;
      if (!tipo) return false;
    }
    return true;
  }, [perfilDraft, perfilModalBuscando, perfilModalNombreExacto, modalAgregarPorPerfil, empleadosPendientes]);

  const cerrarModalPerfilEmo = useCallback(() => {
    setModalAgregarPorPerfil(null);
    setPerfilDraft('');
  }, []);

  const handleAnadirCotizacion = () => {
    console.log('[NuevoPedido] Generar cotización click', {
      pedidoActualId,
      itemsExamenesTotales: itemsExamenesTotales.length,
    });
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

  const crearPedidoDisabled =
    creando ||
    !empresaId ||
    !sedeId ||
    empleadosPendientes.length === 0 ||
    resolviendoExamenesArchivo ||
    resolviendoEmoPorPerfil ||
    (empleadosPendientes.some((e) => Boolean(e.perfil_nombre && e.emo_tipo)) && !emoBaseResolucionCompleta) ||
    empleadosSinExamenesCount > 0 ||
    (empleadosPendientes.length > 0 && itemsExamenesTotales.length === 0);

  const sectionCardSurface = { backgroundColor: cardBackground };
  const sectionCardAccent = { borderLeftWidth: 4, borderLeftColor: primaryColor };
  const formWellSurface =
    colorScheme === 'light' ? `${primaryColor}14` : 'rgba(15, 23, 42, 0.4)';

  const flowEmpresaOk = !!empresaId && !!sedeId;
  const flowPacientesOk = empleadosPendientes.length > 0;
  const flowFinalizarOk = !crearPedidoDisabled;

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
        {isNuevo && (
          <View
            style={[
              styles.pedidoFlowStrip,
              sectionCardSurface,
              { borderColor: primaryColor + '22' },
            ]}
          >
            {[
              { key: 'e', n: 1, label: 'Empresa y sede', ok: flowEmpresaOk },
              { key: 'p', n: 2, label: 'Pacientes', ok: flowPacientesOk },
              { key: 'f', n: 3, label: 'Finalizar', ok: flowFinalizarOk },
            ].map((step, i, arr) => (
              <Fragment key={step.key}>
                <View style={styles.pedidoFlowItem}>
                  <View
                    style={[
                      styles.pedidoFlowDot,
                      { borderColor: primaryColor },
                      step.ok && { backgroundColor: primaryColor },
                    ]}
                  >
                    {step.ok ? (
                      <Ionicons name="checkmark" size={15} color="#fff" />
                    ) : (
                      <ThemedText style={[styles.pedidoFlowDotText, { color: primaryColor }]}>{step.n}</ThemedText>
                    )}
                  </View>
                  <ThemedText
                    style={[styles.pedidoFlowLabel, { opacity: step.ok ? 0.95 : 0.55 }]}
                    numberOfLines={2}
                  >
                    {step.label}
                  </ThemedText>
                </View>
                {i < arr.length - 1 ? (
                  <View style={[styles.pedidoFlowLine, { backgroundColor: primaryColor + (step.ok ? '50' : '22') }]} />
                ) : null}
              </Fragment>
            ))}
          </View>
        )}
        {!isNuevo && (
          <View
            style={[
              styles.pedidoEditHint,
              sectionCardSurface,
              { borderColor: primaryColor + '22' },
            ]}
          >
            <Ionicons name="information-circle-outline" size={22} color={primaryColor} />
            <ThemedText style={styles.pedidoEditHintText}>
              Revise pacientes y exámenes en «Ver pacientes». Luego guarde el pedido o genere la cotización.
            </ThemedText>
          </View>
        )}
        <View style={[styles.pedidoLayoutRow, isDesktop && styles.pedidoLayoutRowDesktop]}>
          <View style={styles.pedidoMainColumn}>
        {isNuevo && (
          <View
            style={[
              styles.sectionCard,
              sectionCardSurface,
              sectionCardAccent,
              { borderColor: primaryColor + '25' },
              { zIndex: sedeDropdownOpen ? 100 : 50 },
            ]}
          >
            <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>1. Empresa y sede</ThemedText>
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

        <View style={[styles.sectionCard, sectionCardSurface, sectionCardAccent, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>
            {isNuevo ? '2. Pacientes' : '1. Pacientes'} ({empleadosPendientes.length})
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
          {empleadosPendientes.length > 0 && (
            <>
              <TouchableOpacity
                style={[
                  styles.btnAplicarATodos,
                  styles.btnAsignarExamenes,
                  styles.pedidoVerPacientesCta,
                  requiereSedeYEmpresaParaExamenes
                    ? styles.btnAsignarExamenesDisabled
                    : styles.btnOutlineRaised,
                  !requiereSedeYEmpresaParaExamenes && {
                    borderColor: primaryColor,
                    backgroundColor: `${primaryColor}0D`,
                  },
                ]}
                onPress={abrirPantallaAsignarExamenes}
              >
                <Ionicons
                  name="create-outline"
                  size={20}
                  color={requiereSedeYEmpresaParaExamenes ? '#9ca3af' : primaryColor}
                />
                <ThemedText
                  style={[
                    styles.btnAplicarATodosText,
                    { color: requiereSedeYEmpresaParaExamenes ? '#9ca3af' : primaryColor },
                  ]}
                >
                  Ver pacientes
                </ThemedText>
              </TouchableOpacity>
              {requiereSedeYEmpresaParaExamenes && (
                <ThemedText style={styles.mensajeAsignarExamenesDisabled}>
                  Seleccione empresa y sede arriba para poder asignar exámenes y abrir la lista completa.
                </ThemedText>
              )}
            </>
          )}
          <ScrollView style={styles.empleadosListScroll} showsVerticalScrollIndicator={false}>
            {empleadosPendientes.slice(-5).map((emp, idx) => {
              const startIndex = Math.max(0, empleadosPendientes.length - 5);
              const globalIndex = startIndex + idx;
              // Solo contamos exámenes que existen en el catálogo (IDs resueltos)
              const totalExamenes = emp.examenes_asignados.length;
              return (
                <View
                  key={`${emp.dni ?? globalIndex}-${globalIndex}-${totalExamenes}`}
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
                    {/* No mostramos lista de exámenes en la tarjeta para reducir ruido visual */}
                  </View>
                  <View style={styles.empleadoRowActions}>
                    <TouchableOpacity
                      style={[
                        styles.btnEmpleadoIcon,
                        { borderColor: requiereSedeYEmpresaParaExamenes ? '#d1d5db' : primaryColor },
                        requiereSedeYEmpresaParaExamenes && { backgroundColor: '#f9fafb' },
                      ]}
                      onPress={
                        requiereSedeYEmpresaParaExamenes
                          ? alertaSedeEmpresaParaExamenes
                          : () => abrirModalExamenesDetalle(globalIndex)
                      }
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons
                        name="list-outline"
                        size={22}
                        color={requiereSedeYEmpresaParaExamenes ? '#9ca3af' : primaryColor}
                      />
                      <View
                        style={[
                          styles.badgeCount,
                          {
                            backgroundColor: requiereSedeYEmpresaParaExamenes
                              ? '#9ca3af'
                              : primaryColor,
                          },
                        ]}
                      >
                        <ThemedText style={styles.badgeCountText}>{totalExamenes}</ThemedText>
                      </View>
                    </TouchableOpacity>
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

        {examenesNoEncontrados.length > 0 && (
          <View style={[styles.bannerNoEncontrados, { borderColor: '#e74c3c', backgroundColor: '#fef2f2' }]}>
            <Ionicons name="warning-outline" size={22} color="#b91c1c" />
            <View style={styles.bannerNoEncontradosText}>
              <ThemedText style={[styles.bannerNoEncontradosTitle, { color: '#b91c1c' }]}>
                Exámenes del archivo no encontrados en la base de datos
              </ThemedText>
              <ThemedText style={styles.bannerNoEncontradosBody}>
                Asigne manualmente desde Ver pacientes: {examenesNoEncontrados.slice(0, 5).join(', ')}
                {examenesNoEncontrados.length > 5 ? ` (+${examenesNoEncontrados.length - 5} más)` : ''}
              </ThemedText>
              {examenesNoEncontrados.length > 0 && (
                <TouchableOpacity
                  style={styles.bannerNoEncontradosLink}
                  onPress={() => router.push('/examenes-no-encontrados' as Href)}
                >
                  <ThemedText style={styles.bannerNoEncontradosLinkText}>Ver más</ThemedText>
                  <Ionicons name="chevron-forward" size={18} color="#b91c1c" />
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

          </View>

          <View style={[styles.pedidoSideColumn, isDesktop && styles.pedidoSideColumnDesktop]}>
        <View style={[styles.sectionCard, sectionCardSurface, sectionCardAccent, styles.pedidoFinalizarCard, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>
            {isNuevo ? '3. Finalizar' : '2. Finalizar'}
          </ThemedText>
          <ThemedText style={styles.sectionCardSubtitle}>
            Guarde el pedido cuando empresa, sede, pacientes y exámenes estén listos. La cotización es opcional.
          </ThemedText>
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
                <ThemedText style={styles.btnCrearPedidoText}>Crear pedido</ThemedText>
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
          </View>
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
      >
        <ThemedView
          style={[
            styles.asignarScreen,
            colorScheme === 'light' && { backgroundColor: '#f1f5f9' },
          ]}
        >
          <View style={[styles.asignarInner, isDesktop && styles.asignarInnerDesktop]}>
            <View style={styles.asignarBody}>
            <View
              style={[
                styles.asignarHintCard,
                { borderColor: primaryColor + '28', backgroundColor: primaryColor + '0D' },
              ]}
            >
              <Ionicons name="information-circle-outline" size={22} color={primaryColor} />
              <ThemedText style={styles.asignarHintCardText}>
                Elija PREOC, ANUAL, RETIRO o VISITA en cada fila antes de usar «Por perfil» al añadir exámenes.
              </ThemedText>
            </View>
            <View
              style={[
                styles.asignarToolbarPanel,
                colorScheme === 'light' && styles.asignarToolbarPanelLight,
                {
                  borderColor: primaryColor + '20',
                  backgroundColor: colorScheme === 'light' ? '#ffffff' : cardBackground,
                },
              ]}
            >
              <View style={[styles.asignarToolbar, isDesktop && styles.asignarToolbarDesktop]}>
                <View style={[styles.searchRow, isDesktop && styles.asignarSearchRowDesktop, styles.asignarSearchRowInPanel]}>
                  <View
                    style={[
                      styles.searchContainer,
                      styles.asignarSearchContainer,
                      { borderColor: primaryColor + '35', flex: 1 },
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
                  </View>
                </View>
                <TouchableOpacity
                  style={[
                    styles.btnAnadirTodosVerPacientes,
                    { backgroundColor: primaryColor },
                    isDesktop ? { marginBottom: 0 } : { alignSelf: 'stretch' },
                    !isDesktop && styles.btnAnadirTodosVerPacientesMobile,
                  ]}
                  onPress={abrirModalExamenATodos}
                  activeOpacity={0.88}
                  accessibilityRole="button"
                  accessibilityLabel="Añadir examen a todos los pacientes"
                >
                  <Ionicons name="people-outline" size={20} color="#fff" />
                  <ThemedText style={styles.btnAnadirTodosVerPacientesText}>Añadir a todos</ThemedText>
                </TouchableOpacity>
              </View>
            </View>
            <FlatList
              style={styles.asignarEmpleadosScroll}
              contentContainerStyle={styles.asignarEmpleadosScrollContent}
              showsVerticalScrollIndicator={false}
              data={verPacientesMontarLista ? pacientesFiltradosVerPacientes : []}
              extraData={{ empleadosPendientes, examenesConocidos, filtroEmpleado }}
              keyExtractor={(item) => `asignar-emp-${item.idx}`}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={12}
              maxToRenderPerBatch={16}
              windowSize={8}
              removeClippedSubviews={Platform.OS === 'android'}
              ListHeaderComponent={
                !verPacientesMontarLista && empleadosPendientes.length > 0 ? (
                  <View style={{ minHeight: 160 }} />
                ) : null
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
                    <View style={[styles.asignarEmptyIconWrap, { backgroundColor: primaryColor + '12' }]}>
                      <Ionicons name="people-outline" size={36} color={primaryColor} />
                    </View>
                    <ThemedText style={styles.asignarEmptyTitle}>No hay pacientes en el pedido</ThemedText>
                    <ThemedText style={styles.asignarEmptySubtitle}>
                      Agregue personas desde la pantalla anterior y vuelva a abrir «Ver pacientes».
                    </ThemedText>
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
                  return (
                <View
                  style={[
                    styles.empleadoCardAsignar,
                    sectionCardSurface,
                    styles.empleadoCardAsignarShadow,
                    { borderColor: primaryColor + '20' },
                  ]}
                >
                  <View style={[styles.asignarCardAccent, { backgroundColor: primaryColor }]} />
                  <View style={styles.asignarCardBody}>
                  <View style={styles.empleadoRowTopAsignar}>
                  <View style={styles.empleadoInfo}>
                    <ThemedText style={styles.asignarPacienteNombre}>{emp.nombre_completo || 'Sin nombre'}</ThemedText>
                    <View style={styles.asignarPacienteMetaRow}>
                      <ThemedText style={styles.asignarPacienteDni}>DNI {emp.dni}</ThemedText>
                      {emp.examenes_asignados.length > 0 ? (
                        <View style={[styles.asignarExamenPill, { backgroundColor: primaryColor + '14' }]}>
                          <ThemedText style={[styles.asignarExamenPillText, { color: primaryColor }]}>
                            {emp.examenes_asignados.length} examen
                            {emp.examenes_asignados.length !== 1 ? 'es' : ''}
                          </ThemedText>
                        </View>
                      ) : (
                        <View style={styles.asignarExamenPillMuted}>
                          <ThemedText style={styles.asignarExamenPillMutedText}>Sin exámenes</ThemedText>
                        </View>
                      )}
                    </View>
                    {(emp.cargo || emp.area) && (
                      <ThemedText style={styles.empleadoCargoArea}>
                        {[emp.cargo, emp.area].filter(Boolean).join(' · ')}
                      </ThemedText>
                    )}
                  </View>
                  <View style={styles.asignarAccionesGroup}>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIconAsignar, { borderColor: primaryColor + '50', backgroundColor: primaryColor + '0C' }]}
                      onPress={() => abrirModalExamen(idx)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Añadir examen a este paciente"
                    >
                      <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.btnEmpleadoIconAsignar,
                        {
                          borderColor: requiereSedeYEmpresaParaExamenes ? '#e2e8f0' : primaryColor + '50',
                          backgroundColor: requiereSedeYEmpresaParaExamenes ? '#f8fafc' : primaryColor + '0C',
                        },
                      ]}
                      onPress={
                        requiereSedeYEmpresaParaExamenes
                          ? alertaSedeEmpresaParaExamenes
                          : () => abrirModalExamenesDetalle(idx)
                      }
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Ver lista de exámenes"
                    >
                      <Ionicons
                        name="list-outline"
                        size={22}
                        color={requiereSedeYEmpresaParaExamenes ? '#94a3b8' : primaryColor}
                      />
                      <View
                        style={[
                          styles.badgeCountAsignar,
                          {
                            backgroundColor: requiereSedeYEmpresaParaExamenes ? '#94a3b8' : primaryColor,
                          },
                        ]}
                      >
                        <ThemedText style={styles.badgeCountAsignarText}>
                          {emp.examenes_asignados.length}
                        </ThemedText>
                      </View>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIconAsignar, styles.btnEmpleadoIconPeligro]}
                      onPress={() => eliminarEmpleado(idx)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Quitar paciente del pedido"
                    >
                      <Ionicons name="trash-outline" size={21} color="#dc2626" />
                    </TouchableOpacity>
                  </View>
                  </View>
                  <View style={[styles.emoTipoRowPaciente, { borderTopColor: primaryColor + '14' }]}>
                    <ThemedText style={[styles.emoTipoRowPacienteLabel, { color: primaryColor }]}>
                      Tipo de EMO
                    </ThemedText>
                    <View style={styles.emoTipoRowPacienteChips}>
                      {TIPOS_EMO.map((t) => {
                        const active = emp.emo_tipo === t;
                        return (
                          <TouchableOpacity
                            key={t}
                            style={[
                              styles.emoTipoChipPaciente,
                              { borderColor: active ? primaryColor : '#e2e8f0' },
                              active && { backgroundColor: primaryColor + '18' },
                              perfilBloqueado && { opacity: 0.5 },
                            ]}
                            onPress={() => !perfilBloqueado && setEmoTipoEmpleado(idx, t)}
                            disabled={perfilBloqueado}
                            activeOpacity={0.85}
                          >
                            <ThemedText
                              style={{
                                fontWeight: '700',
                                fontSize: 12,
                                letterSpacing: 0.3,
                                color: active ? primaryColor : '#64748b',
                              }}
                            >
                              {t}
                            </ThemedText>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {perfilBloqueado ? (
                      <ThemedText style={styles.emoTipoRowPacienteHint}>
                        Hay exámenes y perfil asociado: quite exámenes (o el enlace al perfil) para poder cambiar el tipo
                        EMO.
                      </ThemedText>
                    ) : null}
                    {!perfilBloqueado && emp.emo_multiples_tipos_marcados ? (
                      <ThemedText style={[styles.emoTipoRowPacienteHint, { color: '#b45309' }]}>
                        El archivo marcó más de un tipo EMO en esta fila; deje solo uno (el actual es el sugerido).
                      </ThemedText>
                    ) : null}
                  </View>
                  {idsEx.length > 0 ? (
                    <View style={[styles.asignarExamenesAsignadosBlock, { borderTopColor: primaryColor + '14' }]}>
                      <ThemedText style={[styles.asignarExamenesAsignadosLabel, { color: primaryColor }]}>
                        Exámenes asignados ({idsEx.length})
                      </ThemedText>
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
                    </View>
                  ) : null}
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

      {/* Modal: elegir modo de agregar exámenes */}
      <Modal
        visible={modalModoAgregarExamen !== null}
        animationType="fade"
        transparent
        onRequestClose={cerrarModalModoAgregarExamen}
      >
        <Pressable style={styles.modalOverlayCentered} onPress={cerrarModalModoAgregarExamen}>
          <Pressable
            style={[
              styles.modalContent,
              styles.modalContentCentered,
              isDesktop && styles.modalContentCenteredDesktop,
              {
                borderColor: primaryColor + '25',
                backgroundColor: '#fff',
                ...(Platform.OS === 'android' ? { elevation: 8 } : {}),
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.15,
                shadowRadius: 12,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {modalModoAgregarExamen ? (
              <>
                <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center', marginBottom: 10 }]}>
                  Agregar exámenes
                </ThemedText>
                <ThemedText style={{ fontSize: 15, opacity: 0.8, textAlign: 'center', marginBottom: 20, lineHeight: 22 }}>
                  Elige cómo deseas agregar.
                </ThemedText>

                {modalModoAgregarExamen.scope === 'empleado' ? (
                  (() => {
                    const idx = modalModoAgregarExamen.index;
                    const perfilCatalogoEnlazado = empleadosPendientes[idx]?.emo_perfil_id != null;
                    const faltaEmo = !empleadosPendientes[idx]?.emo_tipo;
                    const disabledPorPerfil = perfilCatalogoEnlazado || faltaEmo;
                    const mensajeRojo = faltaEmo
                      ? 'Selecciona el tipo de EMO del paciente en la lista antes de usar «Por perfil».'
                      : perfilCatalogoEnlazado
                        ? 'Este paciente ya está enlazado a un perfil del catálogo. Use «Individual» para sumar exámenes.'
                        : null;
                    return (
                      <>
                        {mensajeRojo ? (
                          <ThemedText style={styles.modalAyudaRoja}>{mensajeRojo}</ThemedText>
                        ) : null}
                        <TouchableOpacity
                          style={[
                            styles.modalBtnOkWide,
                            { backgroundColor: primaryColor + '10', borderColor: primaryColor + '40', marginBottom: 14 },
                            disabledPorPerfil && styles.modalBtnDisabled,
                          ]}
                          disabled={disabledPorPerfil}
                          onPress={seleccionarModoAgregarPorPerfil}
                        >
                          <Ionicons name="layers-outline" size={20} color={disabledPorPerfil ? '#9ca3af' : primaryColor} />
                          <ThemedText style={{ color: disabledPorPerfil ? '#9ca3af' : primaryColor, fontWeight: '700', fontSize: 16 }}>
                            Por perfil
                          </ThemedText>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.modalBtnOkWide, { backgroundColor: primaryColor, borderColor: primaryColor }]}
                          onPress={seleccionarModoAgregarIndividual}
                        >
                          <Ionicons name="search-outline" size={20} color="#fff" />
                          <ThemedText style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Individual</ThemedText>
                        </TouchableOpacity>
                      </>
                    );
                  })()
                ) : (
                  (() => {
                    const yaTodos = perfilYaDefinidoParaTodos();
                    const faltaEmoAlguno = faltaEmoParaPerfilTodos();
                    const disabledPorPerfil = yaTodos || faltaEmoAlguno;
                    const mensajeRojo = faltaEmoAlguno
                      ? 'Los pacientes pendientes de enlace al catálogo deben tener tipo EMO en la lista antes de usar «Por perfil».'
                      : yaTodos
                        ? 'Todos los pacientes ya están enlazados al catálogo.'
                        : null;
                    return (
                      <>
                        {mensajeRojo ? (
                          <ThemedText style={styles.modalAyudaRoja}>{mensajeRojo}</ThemedText>
                        ) : null}
                        <TouchableOpacity
                          style={[
                            styles.modalBtnOkWide,
                            { backgroundColor: primaryColor + '10', borderColor: primaryColor + '40', marginBottom: 14 },
                            disabledPorPerfil && styles.modalBtnDisabled,
                          ]}
                          disabled={disabledPorPerfil}
                          onPress={seleccionarModoAgregarPorPerfil}
                        >
                          <Ionicons name="layers-outline" size={20} color={disabledPorPerfil ? '#9ca3af' : primaryColor} />
                          <ThemedText style={{ color: disabledPorPerfil ? '#9ca3af' : primaryColor, fontWeight: '700', fontSize: 16 }}>
                            Por perfil (a los sin perfil)
                          </ThemedText>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.modalBtnOkWide, { backgroundColor: primaryColor, borderColor: primaryColor }]}
                          onPress={seleccionarModoAgregarIndividual}
                        >
                          <Ionicons name="search-outline" size={20} color="#fff" />
                          <ThemedText style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Individual</ThemedText>
                        </TouchableOpacity>
                      </>
                    );
                  })()
                )}
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: ingresar perfil EMO para agregar exámenes */}
      <Modal
        visible={modalAgregarPorPerfil !== null}
        animationType="fade"
        transparent
        onRequestClose={cerrarModalPerfilEmo}
      >
        <Pressable style={styles.modalOverlayCentered} onPress={cerrarModalPerfilEmo}>
          <Pressable
            style={[
              styles.modalContent,
              styles.modalContentCentered,
              isDesktop && styles.modalContentCenteredDesktop,
              {
                borderColor: primaryColor + '25',
                backgroundColor: '#fff',
                ...(Platform.OS === 'android' ? { elevation: 8 } : {}),
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.15,
                shadowRadius: 12,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center', marginBottom: 14 }]}>
              Perfil EMO
            </ThemedText>

            <TextInput
              style={styles.emoPerfilInput}
              placeholder="Nombre exacto del perfil EMO"
              placeholderTextColor="#94a3b8"
              value={perfilDraft}
              onChangeText={setPerfilDraft}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!resolviendoEmoPorPerfil}
            />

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

            {perfilDraft.trim().length >= 2 && !perfilModalBuscando && perfilModalSugerencias.length === 0 ? (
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
                      onPress={() => setPerfilDraft(p.nombre)}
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

            {perfilModalNombreExacto ? (
              <View style={[styles.emoPerfilOkBox, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '0D' }]}>
                <Ionicons name="checkmark-circle" size={20} color={primaryColor} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ThemedText style={[styles.emoPerfilFeedbackOk, { color: primaryColor }]}>
                    Perfil «{perfilModalNombreExacto.nombre}» encontrado.
                  </ThemedText>
                  {modalAgregarPorPerfil?.scope === 'empleado' ? (
                    empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo ? (
                      <ThemedText style={styles.emoPerfilOkExamenes}>
                        Exámenes definidos para {empleadosPendientes[modalAgregarPorPerfil.index].emo_tipo}:{' '}
                        {perfilModalNombreExacto.examenes_por_tipo?.[
                          empleadosPendientes[modalAgregarPorPerfil.index].emo_tipo!
                        ]?.length ?? 0}{' '}
                        (los que tengan precio en la sede se aplicarán al guardar).
                      </ThemedText>
                    ) : (
                      <ThemedText style={[styles.emoPerfilOkExamenes, { color: '#b45309' }]}>
                        Elija el tipo EMO del paciente en la lista de Ver pacientes para poder aplicar.
                      </ThemedText>
                    )
                  ) : (
                    <ThemedText style={styles.emoPerfilOkExamenes}>
                      Se usará el tipo EMO de cada fila para tomar los exámenes de este perfil.
                    </ThemedText>
                  )}
                </View>
              </View>
            ) : null}

            <ThemedText style={styles.emoPerfilDesdeLista}>
              {modalAgregarPorPerfil?.scope === 'empleado'
                ? `Tipo de EMO usado: ${empleadosPendientes[modalAgregarPorPerfil.index]?.emo_tipo ?? '—'} (elija en la lista de Ver pacientes).`
                : 'Se usará el tipo EMO de cada fila en la lista de Ver pacientes.'}
            </ThemedText>

            <TouchableOpacity
              style={[
                styles.emoApplyBtn,
                { backgroundColor: primaryColor },
                (!puedeAplicarPerfilEMO || resolviendoEmoPorPerfil) && styles.emoApplyBtnDisabled,
              ]}
              disabled={!puedeAplicarPerfilEMO || resolviendoEmoPorPerfil}
              onPress={aplicarPerfilEmoAPacientes}
              activeOpacity={0.85}
            >
              {resolviendoEmoPorPerfil ? <ActivityIndicator size="small" color="#fff" /> : null}
              <ThemedText style={{ color: '#fff', fontWeight: '700', marginLeft: 8 }}>
                {modalAgregarPorPerfil?.scope === 'empleado' ? 'Agregar al paciente' : 'Agregar a los sin perfil'}
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.emoCancelBtn, { borderColor: primaryColor + '40' }]}
              onPress={cerrarModalPerfilEmo}
              disabled={resolviendoEmoPorPerfil}
            >
              <ThemedText style={{ color: primaryColor, fontWeight: '700' }}>Cancelar</ThemedText>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalExamenParaIndex !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlayCentered} onPress={cerrarModalExamen}>
          <Pressable style={[styles.modalContent, styles.modalContentCentered, isDesktop && styles.modalContentCenteredDesktop, { borderColor: primaryColor + '25', backgroundColor: '#fff', ...(Platform.OS === 'android' ? { elevation: 8 } : {}), shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12 }]} onPress={(e) => e.stopPropagation()}>
            <View style={[styles.modalHeaderBar, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
              <View style={styles.modalHeader}>
                <View style={styles.modalTitleWrap}>
                  <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center' }]}>
                    Añadir examen a {modalExamenParaIndex !== null ? empleadosPendientes[modalExamenParaIndex]?.nombre_completo : ''}
                  </ThemedText>
                </View>
                <TouchableOpacity style={styles.modalCloseBtn} onPress={cerrarModalExamen} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close" size={24} color="#6b7280" />
                </TouchableOpacity>
              </View>
            </View>
            {!sedeId ? (
              <View style={[styles.modalMessage, { backgroundColor: primaryColor + '10', borderRadius: 12, marginTop: 8 }]}>
                <ThemedText style={[styles.modalMessageText, { color: primaryColor }]}>Seleccione empresa y sede en el paso 1.</ThemedText>
              </View>
            ) : cargandoModalBuscarExamen ? (
              <View style={{ paddingVertical: 44, paddingHorizontal: 20, alignItems: 'center', gap: 14 }}>
                <ActivityIndicator size="large" color={primaryColor} />
                <ThemedText style={{ fontSize: 15, opacity: 0.88, textAlign: 'center' }}>
                  Cargando catálogo de exámenes…
                </ThemedText>
              </View>
            ) : (
              <>
                <View style={styles.searchRow}>
                  <View style={[styles.searchContainer, { borderColor: primaryColor + '40', flex: 1 }]}>
                    <TextInput
                      style={styles.searchInput}
                      value={queryBusqueda}
                      onChangeText={handleQueryChange}
                      blurOnSubmit={false}
                      onSubmitEditing={() => {}}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.searchBtn, { backgroundColor: primaryColor }]}
                    onPress={ejecutarBusqueda}
                    disabled={loadingBusqueda || queryBusqueda.trim().length < 2}
                  >
                    {loadingBusqueda ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="search" size={22} color="#fff" />}
                  </TouchableOpacity>
                </View>
                <ScrollView style={[styles.modalExamenesScroll, isDesktop && styles.modalExamenesScrollDesktop]}>
                  {resultadosBusqueda.map((examen) => (
                    <TouchableOpacity
                      key={examen.examen_id}
                      style={[styles.examenRow, { borderColor: primaryColor + '40' }]}
                      onPress={() => seleccionarExamenParaEmpleado(examen)}
                    >
                      <View style={styles.examenInfo}>
                        <ThemedText style={styles.examenNombre}>{examen.nombre_examen}</ThemedText>
                        <ThemedText style={styles.examenMeta}>{(examen.examen_principal || '')} • S/ {Number(examen.precio).toFixed(2)}</ThemedText>
                      </View>
                      <Ionicons name="add-circle-outline" size={24} color={primaryColor} />
                    </TouchableOpacity>
                  ))}
                  {resultadosBusqueda.length === 0 && !loadingBusqueda && (
                    <View style={styles.emptySearchBox}>
                      <Ionicons name="search-outline" size={32} color="#94a3b8" style={{ marginBottom: 10 }} />
                      <ThemedText style={styles.emptySearchText}>
                        {busquedaRealizada && queryBusqueda.trim().length >= 2
                          ? 'No se encontraron exámenes. Intente con otro término.'
                          : 'Escribe al menos 2 letras y presiona el ícono de buscar.'}
                      </ThemedText>
                    </View>
                  )}
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalExamenATodos} animationType="fade" transparent>
        <Pressable style={styles.modalOverlayCentered} onPress={cerrarModalExamenATodos}>
          <Pressable style={[styles.modalContent, styles.modalContentCentered, isDesktop && styles.modalContentCenteredDesktop, { borderColor: primaryColor + '25', backgroundColor: '#fff', ...(Platform.OS === 'android' ? { elevation: 8 } : {}), shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12 }]} onPress={(e) => e.stopPropagation()}>
            <View style={[styles.modalHeaderBar, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
              <View style={styles.modalHeader}>
                <View style={styles.modalTitleWrap}>
                  <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center' }]}>Añadir examen a todos los empleados</ThemedText>
                </View>
                <TouchableOpacity style={styles.modalCloseBtn} onPress={cerrarModalExamenATodos} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close" size={24} color="#6b7280" />
                </TouchableOpacity>
              </View>
            </View>
            {!sedeId ? (
              <View style={[styles.modalMessage, { backgroundColor: primaryColor + '10', borderRadius: 12, marginTop: 8 }]}>
                <ThemedText style={[styles.modalMessageText, { color: primaryColor }]}>Seleccione empresa y sede en el paso 1.</ThemedText>
              </View>
            ) : cargandoModalBuscarExamen ? (
              <View style={{ paddingVertical: 44, paddingHorizontal: 20, alignItems: 'center', gap: 14 }}>
                <ActivityIndicator size="large" color={primaryColor} />
                <ThemedText style={{ fontSize: 15, opacity: 0.88, textAlign: 'center' }}>
                  Cargando catálogo de exámenes…
                </ThemedText>
              </View>
            ) : (
              <>
                <View style={styles.searchRow}>
                  <View style={[styles.searchContainer, { borderColor: primaryColor + '40', flex: 1 }]}>
                    <TextInput
                      style={styles.searchInput}
                      value={queryBusqueda}
                      onChangeText={handleQueryChange}
                      blurOnSubmit={false}
                      onSubmitEditing={() => {}}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.searchBtn, { backgroundColor: primaryColor }]}
                    onPress={ejecutarBusqueda}
                    disabled={loadingBusqueda || queryBusqueda.trim().length < 2}
                  >
                    {loadingBusqueda ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="search" size={22} color="#fff" />}
                  </TouchableOpacity>
                </View>
                <ScrollView style={[styles.modalExamenesScroll, isDesktop && styles.modalExamenesScrollDesktop]}>
                  {resultadosBusqueda.map((examen) => (
                    <TouchableOpacity
                      key={examen.examen_id}
                      style={[styles.examenRow, { borderColor: primaryColor + '40' }]}
                      onPress={() => seleccionarExamenParaTodos(examen)}
                    >
                      <View style={styles.examenInfo}>
                        <ThemedText style={styles.examenNombre}>{examen.nombre_examen}</ThemedText>
                        <ThemedText style={styles.examenMeta}>{(examen.examen_principal || '')} • S/ {Number(examen.precio).toFixed(2)}</ThemedText>
                      </View>
                      <Ionicons name="add-circle-outline" size={24} color={primaryColor} />
                    </TouchableOpacity>
                  ))}
                  {resultadosBusqueda.length === 0 && !loadingBusqueda && (
                    <View style={styles.emptySearchBox}>
                      <Ionicons name="search-outline" size={32} color="#94a3b8" style={{ marginBottom: 10 }} />
                      <ThemedText style={styles.emptySearchText}>
                        {busquedaRealizada && queryBusqueda.trim().length >= 2
                          ? 'No se encontraron exámenes. Intente con otro término.'
                          : 'Escribe al menos 2 letras y presiona el ícono de buscar.'}
                      </ThemedText>
                    </View>
                  )}
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: detalle de exámenes del empleado */}
      <Modal visible={modalExamenesEmpleadoIndex !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlayCentered} onPress={cerrarModalExamenesEmpleado}>
          <Pressable style={[styles.modalContent, styles.modalContentCentered, isDesktop && styles.modalContentCenteredDesktop, { borderColor: primaryColor + '25', backgroundColor: '#fff', ...(Platform.OS === 'android' ? { elevation: 8 } : {}), shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12 }]} onPress={(e) => e.stopPropagation()}>
            {modalExamenesEmpleadoIndex !== null && (() => {
              const emp = empleadosPendientes[modalExamenesEmpleadoIndex];
              if (!emp) return null;
              return (
                <>
                  <View style={[styles.modalHeaderBar, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
                    <View style={styles.modalHeader}>
                      <View style={styles.modalTitleWrap}>
                        <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center' }]}>Exámenes de {emp.nombre_completo || 'Sin nombre'}</ThemedText>
                      </View>
                      <TouchableOpacity style={styles.modalCloseBtn} onPress={cerrarModalExamenesEmpleado} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                        <Ionicons name="close" size={24} color="#6b7280" />
                      </TouchableOpacity>
                    </View>
                  </View>
                  {cargandoModalListaExamenes ? (
                    <View style={{ paddingVertical: 44, paddingHorizontal: 20, alignItems: 'center', gap: 14 }}>
                      <ActivityIndicator size="large" color={primaryColor} />
                      <ThemedText style={{ fontSize: 15, opacity: 0.88, textAlign: 'center' }}>
                        Cargando catálogo de exámenes…
                      </ThemedText>
                    </View>
                  ) : (
                  <ScrollView style={[styles.modalExamenesScroll, isDesktop && styles.modalExamenesScrollDesktop]}>
                    {(() => {
                      const nombresArchivo =
                        (emp as { nombres_examenes?: string[] }).nombres_examenes ?? [];
                      const tieneIds = emp.examenes_asignados.length > 0;
                      const total = Math.max(emp.examenes_asignados.length, nombresArchivo.length);

                      if (total === 0) {
                        return (
                          <View style={styles.emptySearchBox}>
                            <ThemedText style={styles.emptySearchText}>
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
                              style={[styles.examenRow, { borderColor: primaryColor + '40' }]}
                            >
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
                                        : { backgroundColor: 'rgba(0,0,0,0.06)' },
                                    ]}
                                  >
                                    <ThemedText
                                      style={[
                                        styles.badgeParaTodosText,
                                        { color: esParaTodos ? primaryColor : '#666' },
                                      ]}
                                    >
                                      {esParaTodos ? 'Para todos' : 'Solo para este'}
                                    </ThemedText>
                                  </View>
                                </View>
                              </View>
                              <TouchableOpacity
                                style={[styles.btnEmpleadoIcon, { borderColor: '#e74c3c' }]}
                                onPress={() =>
                                  eliminarExamenDeEmpleado(modalExamenesEmpleadoIndex, exId)
                                }
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                              >
                                <Ionicons name="trash-outline" size={20} color="#e74c3c" />
                              </TouchableOpacity>
                            </View>
                          );
                        });
                      }

                      // No hay IDs aún pero sí nombres provenientes del archivo:
                      // no se muestran como exámenes asignados; se considera que no tiene exámenes del catálogo.
                      return (
                        <View style={styles.emptySearchBox}>
                          <ThemedText style={styles.emptySearchText}>
                            Sin exámenes asignados del catálogo. Revise “Exámenes no encontrados”.
                          </ThemedText>
                        </View>
                      );
                    })()}
                  </ScrollView>
                  )}
                </>
              );
            })()}
          </Pressable>
        </Pressable>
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
  asignarEmpleadosScroll: { flexGrow: 1, marginTop: 4 },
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
  asignarExamenPillMuted: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: '#f1f5f9',
  },
  asignarExamenPillMutedText: { fontSize: 12, fontWeight: '600', color: '#64748b' },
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
    marginTop: 4,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  emoTipoRowPacienteLabel: { fontSize: 12, fontWeight: '700', marginBottom: 10, letterSpacing: 0.2 },
  emoTipoRowPacienteChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  emoTipoChipPaciente: {
    minHeight: 40,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  emoTipoRowPacienteHint: { fontSize: 12, opacity: 0.68, marginTop: 10, lineHeight: 17 },
  asignarEmptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 28,
    marginTop: 8,
    borderRadius: 18,
    borderWidth: 1,
  },
  asignarEmptyIconWrap: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  asignarEmptyTitle: { fontSize: 17, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  asignarEmptySubtitle: {
    fontSize: 14,
    opacity: 0.68,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 300,
  },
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
  asignarScreen: { flex: 1 },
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
  asignarBody: { flex: 1, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 32 },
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
  asignarToolbarPanel: {
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 18,
  },
  asignarToolbarPanelLight: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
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
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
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
    justifyContent: 'space-between',
    paddingVertical: 18,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    marginBottom: 12,
    backgroundColor: '#fafafa',
  },
  examenInfo: { flex: 1, minWidth: 0 },
  examenNombre: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  examenMeta: { fontSize: 13, opacity: 0.75 },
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
    borderRadius: 12,
    paddingVertical: 15,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoApplyBtnDisabled: { opacity: 0.6 },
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
