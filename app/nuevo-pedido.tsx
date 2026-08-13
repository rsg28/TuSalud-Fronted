/**
 * Nuevo pedido (cliente) — wizard de 3 pasos.
 *
 *   1) Sede        ──► define precios.
 *   2) Pacientes   ──► añadir pacientes y asignarles perfiles del catálogo
 *                       (cada perfil con su propio tipo EMO). Ya no se agregan
 *                       exámenes sueltos desde esta pantalla.
 *   3) Resumen     ──► confirmar cifras. Enviar pedido (snapshot) o, opcionalmente, armar cotización.
 *
 * El estado se persiste en AsyncStorage. Si se entra con `?fromImport=1` se
 * hidrata desde `resultadoImportacionPendiente` aplicando la regla
 * «perfil gana sobre individual».
 */

import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';

import PerfilExamenPicker, { type PickerSelection } from '@/components/items/PerfilExamenPicker';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import {
  labelsCondiciones,
  avisoIncompatibilidadCondicionesPaciente,
  edadDesdeFechaNacimiento,
  normalizarCondicionesItem,
} from '@/lib/condicionesPerfil';
import { useVentasContext } from '@/contexts/VentasContext';
import { useUser } from '@/contexts/UserContext';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import { useEmpresaUsuario } from '@/hooks/useEmpresaUsuario';
import { usePrecios } from '@/hooks/usePrecios';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import { usePedidos } from '@/hooks/usePedidos';
import { useReniec } from '@/hooks/useReniec';
import { useSedes, type Sede } from '@/hooks/useSedes';
import {
  validarPacientesConReniec,
  type ReniecCacheEntry,
  type ReniecMismatch,
  type PacienteReniecObjetivo,
} from '@/lib/validarDnisReniec';
import { reemplazarDiagnosticosReniec } from '@/utils/diagnosticosImportacion';
import { agruparPreviewCotizacionItems } from '@/lib/cotizacionPreview';
import {
  catalogoDesdeMatriz,
  convertirImportacionAModelo,
} from '@/lib/nuevoPedidoImport';
import {
  asignarPedidoIdEnSnapshot,
  buildCrearPedidoPayloadDesdeSnapshot,
  cargarSnapshot,
  construirSnapshotDesdePedido,
  derivarCotizacionItemsDesdeSnapshot,
  derivarPacientesVistaDesdeSnapshot,
  derivarPreviewItemsDesdeSnapshot,
  guardarSnapshot,
  limpiarCotizacionVinculadaEnSnapshot,
  limpiarVinculosPedidoEnSnapshot,
  restaurarPreciosSuperficialesEnSnapshot,
  snapshotCorrespondeAlWizard,
  snapshotTieneExamenes,
  STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT,
} from '@/lib/nuevoPedidoSnapshot';
import {
  actualizarDatosPaciente,
  agregarPaciente,
  aplicarPerfilAPaciente,
  cargarDesdeImportacion,
  deserializar,
  eliminarPaciente,
  ESTADO_INICIAL,
  quitarExamenDePaciente,
  quitarPerfilDePaciente,
  serializar,
  STORAGE_KEY_NUEVO_PEDIDO,
  type EmoTipo,
  type NuevoPedidoState,
  type Paciente,
  type SexoPaciente,
} from '@/lib/nuevoPedidoModel';

import { nombreSedeParaUi } from '@/lib/sedeNombreUi';

function fechaInputAIso(dmy: string): string | null {
  const t = dmy.trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (!m) return null;
  const d = parseInt(m[1]!, 10);
  const mes = parseInt(m[2]!, 10);
  const a = parseInt(m[3]!, 10);
  if (mes < 1 || mes > 12) return null;
  if (d < 1 || d > 31) return null;
  if (a < 1900 || a > new Date().getFullYear()) return null;
  const date = new Date(a, mes - 1, d);
  if (date.getFullYear() !== a || date.getMonth() !== mes - 1 || date.getDate() !== d) return null;
  return `${a.toString().padStart(4, '0')}-${mes.toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
}

function formatearFechaInput(raw: string): string {
  const soloNum = raw.replace(/\D/g, '').slice(0, 8);
  const partes: string[] = [];
  if (soloNum.length > 0) partes.push(soloNum.slice(0, 2));
  if (soloNum.length > 2) partes.push(soloNum.slice(2, 4));
  if (soloNum.length > 4) partes.push(soloNum.slice(4, 8));
  return partes.join('/');
}

function isoAFechaInput(iso?: string | null): string {
  const raw = String(iso || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

type DraftPaciente = {
  dni: string;
  nombre: string;
  cargo: string;
  area: string;
  sexo: SexoPaciente | '';
  fechaNac: string;
};

const DRAFT_VACIO: DraftPaciente = {
  dni: '',
  nombre: '',
  cargo: '',
  area: '',
  sexo: '',
  fechaNac: '',
};

/* -------------------------------------------------------------------------- */
/* Paleta auxiliar                                                            */
/* -------------------------------------------------------------------------- */

const COLORS = {
  perfilBg: '#eff6ff',
  perfilBorder: '#bfdbfe',
  perfilText: '#1d4ed8',
  examPerfilBg: '#ecfeff',
  examPerfilBorder: '#a5f3fc',
  examPerfilText: '#0e7490',
  adicionalBg: '#fff7ed',
  adicionalBorder: '#fdba74',
  adicionalText: '#9a3412',
  adicionalIcon: '#ea580c',
  danger: '#dc2626',
  success: '#16a34a',
};

type ReniecEstadoPaciente = 'validando' | 'ok' | 'alerta';

function shadowStyle(level: 'sm' | 'md'): ViewStyle {
  if (Platform.OS === 'web') {
    return {
      boxShadow:
        level === 'sm'
          ? '0 1px 2px rgba(15,23,42,0.05), 0 1px 3px rgba(15,23,42,0.06)'
          : '0 4px 6px -1px rgba(15,23,42,0.08), 0 2px 4px -2px rgba(15,23,42,0.05)',
    } as ViewStyle;
  }
  return level === 'sm'
    ? { shadowColor: '#0f172a', shadowOpacity: 0.06, shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, elevation: 1 }
    : { shadowColor: '#0f172a', shadowOpacity: 0.1, shadowOffset: { width: 0, height: 4 }, shadowRadius: 8, elevation: 3 };
}

/* -------------------------------------------------------------------------- */
/* Pantalla                                                                   */
/* -------------------------------------------------------------------------- */

export default function NuevoPedidoScreen() {
  const params = useLocalSearchParams<{ fromImport?: string; paso?: string; nuevo?: string }>();
  const colorScheme = useColorScheme() ?? 'light';
  const isDesktop = useIsDesktop();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const cardBg = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({}, 'icon');
  const background = useThemeColor({}, 'background');
  const surfaceAlt = colorScheme === 'dark' ? '#0f172a' : '#f8fafc';
  const borderColor = colorScheme === 'dark' ? '#1f2937' : '#e5e7eb';
  const borderSoft = colorScheme === 'dark' ? '#1e293b' : '#f1f5f9';

  const { listarSedes } = useSedes();
  const { crearPedido, actualizarWizardSnapshotPedido } = usePedidos();
  const {
    cotizaciones,
    listarCotizaciones,
    eliminarCotizacion,
    actualizarCotizacion,
    actualizarEstado,
  } = useCotizaciones();
  const { getEmpresaUsuario } = useEmpresaUsuario();
  const { obtenerExamenesPorTipo, resolveEmoPerfil } = useEmoPerfiles();
  const { buscarExamenes, obtenerMatrizArticulos } = usePrecios();
  const {
    resultadoImportacionPendiente,
    setResultadoImportacionPendiente,
    setDatosImportadosPendientes,
    setPreviewCotizacionItems,
    setPreviewPacientesWizard,
    solicitarRefetchListaPedidosCliente,
    diagnosticosImportacion,
    setDiagnosticosImportacion,
  } = useVentasContext();
  const { isCliente } = useUser();
  const { validarDni } = useReniec();

  const hayErroresImportacion = useMemo(
    () => diagnosticosImportacion.some((d) => d.severidad === 'error'),
    [diagnosticosImportacion]
  );
  const hayAdvertenciasImportacion = useMemo(
    () => diagnosticosImportacion.some((d) => d.severidad === 'advertencia'),
    [diagnosticosImportacion]
  );

  const [state, setState] = useState<NuevoPedidoState>(ESTADO_INICIAL);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [empresaNombre, setEmpresaNombre] = useState<string | null>(null);
  const [paso, setPaso] = useState<1 | 2 | 3>(1);
  const [snapshotMeta, setSnapshotMeta] = useState<{
    pedido_id: number | null;
    cotizacion_id: number | null;
  }>({ pedido_id: null, cotizacion_id: null });
  const [desvinculandoCotizacion, setDesvinculandoCotizacion] = useState(false);
  const [confirmarDesvincularVisible, setConfirmarDesvincularVisible] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [hidratado, setHidratado] = useState(false);
  const [importHandled, setImportHandled] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [enviandoPedido, setEnviandoPedido] = useState(false);
  const [pickerVisibleParaPacienteId, setPickerVisibleParaPacienteId] = useState<string | null>(
    null
  );
  const [draft, setDraft] = useState<DraftPaciente>({ ...DRAFT_VACIO });
  const [preparandoSede, setPreparandoSede] = useState(false);
  const [validandoReniec, setValidandoReniec] = useState(false);
  const [validacionesReniecEnCurso, setValidacionesReniecEnCurso] = useState(0);
  const [reniecRevisionVersion, setReniecRevisionVersion] = useState(0);
  const [reniecEstadoPorPaciente, setReniecEstadoPorPaciente] = useState<
    Record<string, ReniecEstadoPaciente>
  >({});
  const sedePrecargadaRef = useRef(false);
  const procesandoImportRef = useRef(false);
  const reinicioPedidoNuevoRef = useRef(false);
  const vinoDeImportacionRef = useRef(false);
  const reniecImportBulkHechoRef = useRef(false);
  const reniecRestoredSweepHechoRef = useRef(false);
  const pacientesReniecRevisadosRef = useRef<Set<string>>(new Set());
  const reniecCacheRef = useRef<Map<string, ReniecCacheEntry>>(new Map());
  const reniecMismatchesRef = useRef<Map<string, ReniecMismatch>>(new Map());

  const reiniciarCachePedidoNuevo = useCallback(async () => {
    setState(ESTADO_INICIAL);
    sedePrecargadaRef.current = false;
    setPaso(1);
    setSnapshotMeta({ pedido_id: null, cotizacion_id: null });
    setImportHandled(false);
    await AsyncStorage.multiRemove([STORAGE_KEY_NUEVO_PEDIDO, STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT]);
    setPreviewCotizacionItems(null);
    setPreviewPacientesWizard(null);
    vinoDeImportacionRef.current = false;
    reniecImportBulkHechoRef.current = false;
    reniecRestoredSweepHechoRef.current = false;
    pacientesReniecRevisadosRef.current.clear();
    reniecCacheRef.current.clear();
    reniecMismatchesRef.current.clear();
    setReniecEstadoPorPaciente({});
    setReniecRevisionVersion((v) => v + 1);
  }, [setPreviewCotizacionItems, setPreviewPacientesWizard]);

  /* ---- Hidratar desde storage ---- */
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY_NUEVO_PEDIDO);
        const loaded = deserializar(raw);
        setState(loaded);
      } catch {
        /** ok */
      } finally {
        setHidratado(true);
      }
    })();
  }, []);

  /** Pedido nuevo explícito: borrar borrador y vínculos del pedido anterior. */
  useEffect(() => {
    if (!hidratado || params.nuevo !== '1' || reinicioPedidoNuevoRef.current) return;
    reinicioPedidoNuevoRef.current = true;
    void reiniciarCachePedidoNuevo();
  }, [hidratado, params.nuevo, reiniciarCachePedidoNuevo]);

  const refrescarSnapshotMeta = useCallback(async () => {
    const wizardSnap = construirSnapshotDesdePedido(state);
    const snap = await cargarSnapshot();
    if (!snap || !snapshotCorrespondeAlWizard(snap, wizardSnap)) {
      if (snap && !snapshotCorrespondeAlWizard(snap, wizardSnap)) {
        await guardarSnapshot(limpiarVinculosPedidoEnSnapshot(wizardSnap));
      }
      setSnapshotMeta({ pedido_id: null, cotizacion_id: null });
      return;
    }
    let pedido_id = snap.pedido_id ?? null;
    let cotizacion_id = snap.cotizacion_id ?? null;
    if (!cotizacion_id && pedido_id && !snap.cotizacion_desvinculada) {
      let lista = cotizaciones;
      if (!lista.length) {
        try {
          lista = await listarCotizaciones();
        } catch {
          lista = [];
        }
      }
      const cot = lista.find(
        (c) =>
          c.pedido_id === pedido_id &&
          c.creador_tipo === 'CLIENTE' &&
          c.estado === 'BORRADOR'
      );
      if (cot) {
        cotizacion_id = cot.id;
        await guardarSnapshot({ ...snap, cotizacion_id });
      }
    }
    setSnapshotMeta({ pedido_id, cotizacion_id });
  }, [cotizaciones, listarCotizaciones, state]);

  /** Volver al paso 3 tras vincular cotización desde nueva-cotizacion. */
  useEffect(() => {
    if (!hidratado || params.paso !== '3') return;
    setPaso(3);
    void refrescarSnapshotMeta();
  }, [hidratado, params.paso, refrescarSnapshotMeta]);

  useEffect(() => {
    if (!hidratado || paso !== 3) return;
    void refrescarSnapshotMeta();
  }, [hidratado, paso, refrescarSnapshotMeta]);


  /* ---- Persistir ---- */
  useEffect(() => {
    if (!hidratado) return;
    AsyncStorage.setItem(STORAGE_KEY_NUEVO_PEDIDO, serializar(state)).catch(() => undefined);
  }, [state, hidratado]);

  /* ---- Cargar sedes + empresa ---- */
  useEffect(() => {
    let activo = true;
    (async () => {
      setCargando(true);
      try {
        const [lista, emp] = await Promise.all([
          listarSedes().catch(() => [] as Sede[]),
          getEmpresaUsuario().catch(() => null),
        ]);
        if (!activo) return;
        setSedes(lista.filter((s) => s.activa));
        if (emp) {
          setEmpresaNombre(emp.razon_social ?? null);
          setState((prev) => (prev.empresa_id === emp.id ? prev : { ...prev, empresa_id: emp.id }));
        }
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => {
      activo = false;
    };
  }, [listarSedes, getEmpresaUsuario]);

  /** Tras elegir sede: guarda snapshot y precarga catálogo. No avanza de paso; el usuario pulsa Continuar. */
  const handleSeleccionarSede = useCallback(
    async (id: number) => {
      if (preparandoSede) return;
      if (id === state.sede_id && sedePrecargadaRef.current) return;

      setPreparandoSede(true);
      try {
        const nextState: NuevoPedidoState = { ...state, sede_id: id };
        setState(nextState);

        const snap = construirSnapshotDesdePedido(nextState);
        const prev = await cargarSnapshot();
        const corresponde = prev != null && snapshotCorrespondeAlWizard(prev, snap);
        let nextSnap = {
          ...snap,
          pedido_id: corresponde ? (prev?.pedido_id ?? null) : null,
          cotizacion_id: corresponde ? (prev?.cotizacion_id ?? null) : null,
          cotizacion_desvinculada: corresponde ? (prev?.cotizacion_desvinculada ?? false) : false,
        };
        if (corresponde && prev && (prev.cotizacion_id || prev.pedido_id)) {
          nextSnap = restaurarPreciosSuperficialesEnSnapshot(nextSnap, prev);
        }
        await guardarSnapshot(nextSnap);

        if (nextState.empresa_id) {
          await obtenerMatrizArticulos(
            id,
            nextState.empresa_id,
            Math.max(1, nextState.pacientes.length)
          ).catch(() => undefined);
        }
        sedePrecargadaRef.current = true;
      } finally {
        setPreparandoSede(false);
      }
    },
    [preparandoSede, state, obtenerMatrizArticulos]
  );

  /** Sede restaurada del borrador: precargar catálogo sin cambiar selección. */
  useEffect(() => {
    if (!hidratado || cargando || !state.sede_id || sedePrecargadaRef.current) return;
    void handleSeleccionarSede(state.sede_id);
  }, [hidratado, cargando, state.sede_id, handleSeleccionarSede]);

  /* ---- Handoff de importación ---- */
  useEffect(() => {
    if (!hidratado) return;
    if (importHandled) return;
    if (params.fromImport !== '1') return;
    if (!resultadoImportacionPendiente) return;
    if (!state.sede_id) return;
    if (preparandoSede) return;
    if (procesandoImportRef.current) return;

    procesandoImportRef.current = true;
    setImportLoading(true);
    (async () => {
      try {
        await guardarSnapshot(
          limpiarVinculosPedidoEnSnapshot(construirSnapshotDesdePedido(state))
        );
        setSnapshotMeta({ pedido_id: null, cotizacion_id: null });

        let catalogoLocal: ReturnType<typeof catalogoDesdeMatriz> = [];
        try {
          const matriz = await obtenerMatrizArticulos(
            state.sede_id!,
            state.empresa_id ?? undefined,
            resultadoImportacionPendiente.empleados.length
          );
          catalogoLocal = catalogoDesdeMatriz(matriz);
        } catch {
          /** sin catálogo local para import */
        }

        const { importados, noResueltos } = await convertirImportacionAModelo(
          resultadoImportacionPendiente.empleados,
          state.sede_id!,
          catalogoLocal,
          resolveEmoPerfil,
          buscarExamenes
        );
        setState((prev) => {
          const base = { ...prev, pacientes: [] };
          const { state: nuevo } = cargarDesdeImportacion(base, importados);
          return nuevo;
        });
        setResultadoImportacionPendiente(null);
        setDatosImportadosPendientes(null);
        vinoDeImportacionRef.current = true;
      } finally {
        setImportHandled(true);
        setImportLoading(false);
        procesandoImportRef.current = false;
      }
    })();
  }, [
    hidratado,
    importHandled,
    params.fromImport,
    resultadoImportacionPendiente,
    state.sede_id,
    preparandoSede,
    resolveEmoPerfil,
    buscarExamenes,
    obtenerMatrizArticulos,
    setResultadoImportacionPendiente,
    setDatosImportadosPendientes,
  ]);

  const bumpReniecRevision = useCallback(() => {
    setReniecRevisionVersion((v) => v + 1);
  }, []);

  const marcarPacientesValidandoReniec = useCallback((pacientes: PacienteReniecObjetivo[]) => {
    setReniecEstadoPorPaciente((prev) => {
      const next = { ...prev };
      for (const p of pacientes) next[p.id] = 'validando';
      return next;
    });
  }, []);

  const aplicarMismatchesReniec = useCallback(
    (mismatches: ReniecMismatch[], pacientesValidados: PacienteReniecObjetivo[]) => {
      for (const p of pacientesValidados) {
        const dig = String(p.dni || '').replace(/[^\d]/g, '');
        const mm = mismatches.find((m) => String(m.dni || '').replace(/[^\d]/g, '') === dig);
        if (mm) reniecMismatchesRef.current.set(dig, mm);
        else reniecMismatchesRef.current.delete(dig);
        pacientesReniecRevisadosRef.current.add(p.id);
      }
      setReniecEstadoPorPaciente((prev) => {
        const next = { ...prev };
        for (const p of pacientesValidados) {
          const dig = String(p.dni || '').replace(/[^\d]/g, '');
          const mm = mismatches.find((m) => String(m.dni || '').replace(/[^\d]/g, '') === dig);
          next[p.id] = mm ? 'alerta' : 'ok';
        }
        return next;
      });
      setDiagnosticosImportacion((prev) =>
        reemplazarDiagnosticosReniec(prev, Array.from(reniecMismatchesRef.current.values()))
      );
      bumpReniecRevision();
    },
    [setDiagnosticosImportacion, bumpReniecRevision]
  );

  const ejecutarRevisionReniecPacientes = useCallback(
    async (pacientesObjetivo: PacienteReniecObjetivo[]) => {
      if (pacientesObjetivo.length === 0) return;

      setValidacionesReniecEnCurso((n) => n + 1);
      setValidandoReniec(true);
      try {
        const mismatches = await validarPacientesConReniec(
          pacientesObjetivo,
          validarDni,
          reniecCacheRef.current
        );
        aplicarMismatchesReniec(mismatches, pacientesObjetivo);
      } finally {
        setValidacionesReniecEnCurso((n) => {
          const next = Math.max(0, n - 1);
          if (next === 0) setValidandoReniec(false);
          return next;
        });
      }
    },
    [validarDni, aplicarMismatchesReniec]
  );

  /** Tras importar o al abrir el paso 2 con trabajadores ya cargados: validar DNIs pendientes una vez. */
  useEffect(() => {
    if (!hidratado || paso !== 2) return;
    if (state.pacientes.length === 0) return;

    const pendientes = state.pacientes.filter(
      (p) => !pacientesReniecRevisadosRef.current.has(p.id)
    );
    if (pendientes.length === 0) return;

    if (vinoDeImportacionRef.current) {
      if (reniecImportBulkHechoRef.current) return;
      reniecImportBulkHechoRef.current = true;
      const objetivos = pendientes.map((p) => ({
        id: p.id,
        dni: p.dni,
        nombre_completo: p.nombre_completo,
      }));
      marcarPacientesValidandoReniec(objetivos);
      void ejecutarRevisionReniecPacientes(objetivos);
      return;
    }

    if (reniecRestoredSweepHechoRef.current) return;
    if (pendientes.length !== state.pacientes.length) return;

    reniecRestoredSweepHechoRef.current = true;
    const objetivos = pendientes.map((p) => ({
      id: p.id,
      dni: p.dni,
      nombre_completo: p.nombre_completo,
    }));
    marcarPacientesValidandoReniec(objetivos);
    void ejecutarRevisionReniecPacientes(objetivos);
  }, [
    hidratado,
    paso,
    state.pacientes,
    ejecutarRevisionReniecPacientes,
    marcarPacientesValidandoReniec,
  ]);

  const reniecRevisionCompleta = useMemo(() => {
    if (validandoReniec || validacionesReniecEnCurso > 0) return false;
    if (state.pacientes.length === 0) return false;
    return state.pacientes.every((p) => pacientesReniecRevisadosRef.current.has(p.id));
  }, [state.pacientes, validandoReniec, validacionesReniecEnCurso, reniecRevisionVersion]);

  /** Todos los DNI deben estar verificados (ok). Con alerta o sin revisar no se avanza. */
  const reniecTodosOk = useMemo(() => {
    if (!reniecRevisionCompleta) return false;
    return state.pacientes.every((p) => reniecEstadoPorPaciente[p.id] === 'ok');
  }, [reniecRevisionCompleta, state.pacientes, reniecEstadoPorPaciente]);

  const pacientesReniecPendientes = useMemo(
    () =>
      state.pacientes.filter((p) => {
        const est = reniecEstadoPorPaciente[p.id];
        return est !== 'ok';
      }).length,
    [state.pacientes, reniecEstadoPorPaciente]
  );

  /* ---- Acciones ---- */
  const handleAgregarPaciente = useCallback((): boolean => {
    const dni = draft.dni.replace(/\D/g, '');
    if (!/^\d{8}$/.test(dni)) {
      Alert.alert('DNI no válido', 'Ingrese 8 dígitos numéricos del DNI peruano.');
      return false;
    }
    if (!draft.nombre.trim()) {
      Alert.alert('Falta el nombre', 'Ingrese el nombre completo del trabajador.');
      return false;
    }
    const fechaIso = draft.fechaNac.trim() ? fechaInputAIso(draft.fechaNac) : null;
    if (draft.fechaNac.trim() && !fechaIso) {
      Alert.alert('Fecha inválida', 'Usa el formato DD/MM/AAAA para la fecha de nacimiento.');
      return false;
    }
    const nuevoId = `p-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const nuevo = {
      dni,
      nombre_completo: draft.nombre.trim(),
      cargo: draft.cargo,
      area: draft.area,
      sexo: (draft.sexo || null) as SexoPaciente | null,
      fecha_nacimiento: fechaIso,
    };
    const objetivo: PacienteReniecObjetivo = {
      id: nuevoId,
      dni: nuevo.dni,
      nombre_completo: nuevo.nombre_completo,
    };
    reniecRestoredSweepHechoRef.current = true;
    marcarPacientesValidandoReniec([objetivo]);
    setState((prev) => agregarPaciente(prev, { id: nuevoId, ...nuevo }));
    setDraft({ ...DRAFT_VACIO });
    void ejecutarRevisionReniecPacientes([objetivo]);
    return true;
  }, [draft, ejecutarRevisionReniecPacientes, marcarPacientesValidandoReniec]);

  const handlePickerSeleccion = useCallback(
    async (pacienteId: string, sel: PickerSelection) => {
      if (sel.tipo_item !== 'PERFIL') {
        Alert.alert(
          'Solo perfiles',
          'En el pedido solo se agregan perfiles del catálogo (no exámenes sueltos).'
        );
        return;
      }
      const examenesFuente =
        sel.examenes && sel.examenes.length > 0
          ? sel.examenes.map((ex) => ({
              examen_id: ex.examen_id,
              nombre: ex.nombre,
              precio: Number(ex.precio_base ?? 0),
            }))
          : (await obtenerExamenesPorTipo(sel.perfil_id, sel.tipo_emo)).map((ex) => ({
              examen_id: ex.examen_id,
              nombre: ex.nombre_examen,
              precio: Number(ex.precio ?? 0),
            }));
      if (examenesFuente.length === 0) {
        Alert.alert(
          'Perfil sin exámenes',
          `El perfil «${sel.nombre}» no tiene exámenes para ${sel.tipo_emo}. Elige otro tipo EMO o pide al vendedor que complete el perfil.`
        );
        return;
      }

      const condiciones = normalizarCondicionesItem(sel.condiciones ?? null);

      const paciente = state.pacientes.find((p) => p.id === pacienteId);
      const aviso =
        paciente && condiciones.codigos.length > 0
          ? avisoIncompatibilidadCondicionesPaciente(condiciones, paciente)
          : null;

      const aplicar = () => {
        setState((prev) => {
          const aplic = aplicarPerfilAPaciente(prev, pacienteId, {
            perfil_id: sel.perfil_id,
            perfil_nombre: sel.nombre,
            emo_tipo: sel.tipo_emo as EmoTipo,
            condiciones,
            examenes: examenesFuente,
          });
          if (aplic.convertidosDeIndividual > 0) {
            setTimeout(() => {
              Alert.alert(
                'Perfil aplicado',
                `Se reconvirtieron ${aplic.convertidosDeIndividual} examen(es) que estaban como individuales y ahora pertenecen al perfil «${sel.nombre}».`
              );
            }, 50);
          }
          return aplic.state;
        });
      };

      if (aviso) {
        Alert.alert('Perfil quizá no aplique', aviso, [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Asignar igual', onPress: aplicar },
        ]);
        return;
      }
      aplicar();
    },
    [obtenerExamenesPorTipo, state.pacientes]
  );

  const totalPacientes = state.pacientes.length;
  const totalExamenes = useMemo(
    () => state.pacientes.reduce((acc, p) => acc + p.examenes.length, 0),
    [state.pacientes]
  );
  const totalPerfiles = useMemo(
    () => state.pacientes.reduce((acc, p) => acc + p.perfiles.length, 0),
    [state.pacientes]
  );
  const snapshot = useMemo(() => construirSnapshotDesdePedido(state), [state]);

  const previewItemsDerivados = useMemo(
    () => derivarPreviewItemsDesdeSnapshot(snapshot),
    [snapshot]
  );
  const bloquesResumen = useMemo(() => {
    const { perfiles, extras } = agruparPreviewCotizacionItems(previewItemsDerivados);
    return perfiles.length + (extras.length > 0 ? 1 : 0);
  }, [previewItemsDerivados]);
  const sedeSeleccionada = useMemo(
    () => sedes.find((s) => s.id === state.sede_id) ?? null,
    [sedes, state.sede_id]
  );

  useEffect(() => {
    if (state.pacientes.length === 0 && !state.sede_id) return;
    if (preparandoSede) return;
    void (async () => {
      const prev = await cargarSnapshot();
      const corresponde = prev != null && snapshotCorrespondeAlWizard(prev, snapshot);
      let next: typeof snapshot = {
        ...snapshot,
        pedido_id: corresponde ? (prev?.pedido_id ?? null) : null,
        cotizacion_id: corresponde ? (prev?.cotizacion_id ?? null) : null,
        cotizacion_desvinculada: corresponde ? (prev?.cotizacion_desvinculada ?? false) : false,
      };
      if (corresponde && prev && (prev.cotizacion_id || prev.pedido_id)) {
        next = restaurarPreciosSuperficialesEnSnapshot(next, prev);
      }
      await guardarSnapshot(next);
    })().catch(() => undefined);
  }, [snapshot, state.pacientes.length, state.sede_id, preparandoSede]);

  const handleAbrirCotizacion = useCallback(async () => {
    if (!snapshotTieneExamenes(snapshot)) return;
    const snapPersistido = await cargarSnapshot();
    const snapBase =
      snapPersistido?.pacientes?.length && snapPersistido.sede_id === snapshot.sede_id
        ? snapPersistido
        : snapshot;
    await guardarSnapshot({
      ...snapBase,
      pedido_id: snapPersistido?.pedido_id ?? snapBase.pedido_id ?? null,
      cotizacion_id: snapPersistido?.cotizacion_id ?? snapBase.cotizacion_id ?? null,
    });
    setPreviewCotizacionItems(derivarPreviewItemsDesdeSnapshot(snapBase));
    setPreviewPacientesWizard(derivarPacientesVistaDesdeSnapshot(snapBase));
    const routeParams: Record<string, string> = {
      desdeCliente: '1',
      desdeNuevoPedido: '1',
    };
    if (snapPersistido?.pedido_id) routeParams.pedidoId = String(snapPersistido.pedido_id);
    if (snapPersistido?.cotizacion_id) {
      routeParams.cotizacionId = String(snapPersistido.cotizacion_id);
    }
    router.push({
      pathname: '/nueva-cotizacion',
      params: routeParams,
    });
  }, [snapshot, setPreviewCotizacionItems, setPreviewPacientesWizard]);

  const ejecutarDesvincularCotizacion = useCallback(async () => {
    setDesvinculandoCotizacion(true);
    try {
      const snap = await cargarSnapshot();
      if (!snap) return;

      let cotId = snap.cotizacion_id ?? snapshotMeta.cotizacion_id;
      if (!cotId && snap.pedido_id && !snap.cotizacion_desvinculada) {
        let lista = cotizaciones;
        if (!lista.length) {
          try {
            lista = await listarCotizaciones();
          } catch {
            lista = [];
          }
        }
        const cot = lista.find(
          (c) =>
            c.pedido_id === snap.pedido_id &&
            c.creador_tipo === 'CLIENTE' &&
            c.estado === 'BORRADOR'
        );
        cotId = cot?.id ?? null;
      }

      if (cotId) {
        try {
          await eliminarCotizacion(cotId);
          await listarCotizaciones();
        } catch {
          /** borrador quizá ya no existe */
        }
      }

      const next = limpiarCotizacionVinculadaEnSnapshot(snap);
      await guardarSnapshot(next);
      setSnapshotMeta({
        pedido_id: next.pedido_id ?? null,
        cotizacion_id: null,
      });
      solicitarRefetchListaPedidosCliente();
    } finally {
      setDesvinculandoCotizacion(false);
    }
  }, [
    cotizaciones,
    eliminarCotizacion,
    listarCotizaciones,
    snapshotMeta.cotizacion_id,
    solicitarRefetchListaPedidosCliente,
  ]);

  const handleDesvincularCotizacion = useCallback(() => {
    setConfirmarDesvincularVisible(true);
  }, []);

  const confirmarDesvincularCotizacion = useCallback(() => {
    void ejecutarDesvincularCotizacion().finally(() => {
      setConfirmarDesvincularVisible(false);
    });
  }, [ejecutarDesvincularCotizacion]);

  const handleEnviarPedido = useCallback(async () => {
    const snapPersistido = await cargarSnapshot();
    const snapBase =
      snapPersistido?.pacientes?.length && snapPersistido.sede_id === snapshot.sede_id
        ? snapPersistido
        : snapshot;
    const cotizacionId = snapBase.cotizacion_id ?? snapshotMeta.cotizacion_id ?? null;

    if (snapBase.pedido_id && cotizacionId) {
      const payloadSnap = buildCrearPedidoPayloadDesdeSnapshot(snapBase);
      if (!payloadSnap?.pacientes?.length) {
        Alert.alert(
          'Datos incompletos',
          'Confirma sede, empresa y al menos un trabajador con exámenes antes de enviar.'
        );
        return;
      }
      setEnviandoPedido(true);
      try {
        await actualizarWizardSnapshotPedido(snapBase.pedido_id, payloadSnap.pacientes);
        const items = derivarCotizacionItemsDesdeSnapshot(snapBase);
        await actualizarCotizacion(cotizacionId, { items });
        await actualizarEstado(cotizacionId, 'ENVIADA');
        solicitarRefetchListaPedidosCliente();
        await listarCotizaciones();
        setPreviewCotizacionItems(null);
        setPreviewPacientesWizard(null);
        await AsyncStorage.multiRemove([STORAGE_KEY_NUEVO_PEDIDO, STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT]);
        setState(ESTADO_INICIAL);
        setPaso(1);
        router.replace({
          pathname: '/detalle-pedido',
          params: { id: String(snapBase.pedido_id) },
        });
      } catch (err) {
        Alert.alert(
          'No se pudo enviar',
          err instanceof Error
            ? err.message
            : typeof err === 'object' && err && 'detail' in err
              ? String((err as { detail?: string }).detail)
              : 'Error al enviar pedido y cotización'
        );
      } finally {
        setEnviandoPedido(false);
      }
      return;
    }

    if (snapBase.pedido_id) {
      solicitarRefetchListaPedidosCliente();
      router.replace({
        pathname: '/detalle-pedido',
        params: { id: String(snapBase.pedido_id) },
      });
      return;
    }
    const payload = buildCrearPedidoPayloadDesdeSnapshot(snapBase);
    if (!payload) {
      Alert.alert(
        'Datos incompletos',
        'Confirma sede, empresa y al menos un trabajador con exámenes antes de enviar.'
      );
      return;
    }
    setEnviandoPedido(true);
    try {
      await guardarSnapshot(snapBase);
      const { pedido } = await crearPedido(payload);
      solicitarRefetchListaPedidosCliente();
      setPreviewCotizacionItems(null);
      setPreviewPacientesWizard(null);
      await AsyncStorage.multiRemove([STORAGE_KEY_NUEVO_PEDIDO, STORAGE_KEY_NUEVO_PEDIDO_SNAPSHOT]);
      setState(ESTADO_INICIAL);
      setPaso(1);
      router.replace({ pathname: '/detalle-pedido', params: { id: String(pedido.id) } });
    } catch (err) {
      Alert.alert(
        'No se pudo enviar',
        err instanceof Error ? err.message : 'Error al crear el pedido'
      );
    } finally {
      setEnviandoPedido(false);
    }
  }, [
    snapshot,
    snapshotMeta.cotizacion_id,
    crearPedido,
    actualizarWizardSnapshotPedido,
    actualizarCotizacion,
    actualizarEstado,
    listarCotizaciones,
    solicitarRefetchListaPedidosCliente,
    setPreviewCotizacionItems,
    setPreviewPacientesWizard,
  ]);

  const puedeIrAPaso2 =
    !!state.sede_id && !cargando && !preparandoSede;
  const puedeIrAPaso3 =
    totalPacientes > 0 && totalExamenes > 0 && reniecTodosOk;

  const ctaDeshabilitado =
    (paso === 1 && !puedeIrAPaso2) ||
    (paso === 2 &&
      (totalPacientes === 0 ||
        totalExamenes === 0 ||
        validandoReniec ||
        validacionesReniecEnCurso > 0 ||
        !reniecRevisionCompleta));
  const ctaPaso1Label = preparandoSede
    ? 'Preparando sede…'
    : cargando
      ? 'Cargando sedes…'
      : paso === 2 && (validandoReniec || validacionesReniecEnCurso > 0)
        ? 'Validando DNIs…'
        : paso === 2 && pacientesReniecPendientes > 0
          ? pacientesReniecPendientes === 1
            ? 'Hay 1 DNI por corregir'
            : `Hay ${pacientesReniecPendientes} DNIs por corregir`
        : paso === 1
          ? 'Continuar'
          : 'Revisar resumen';

  const handleContinuar = useCallback(() => {
    if (paso === 1 && puedeIrAPaso2) {
      setPaso(2);
      return;
    }
    if (paso !== 2) return;
    if (totalPacientes === 0 || totalExamenes === 0) return;
    if (!reniecTodosOk) {
      Alert.alert(
        'DNIs sin verificar',
        'Corrige los trabajadores marcados como «Revisar DNI» antes de continuar. El nombre debe coincidir con RENIEC.'
      );
      return;
    }
    setPaso(3);
  }, [paso, puedeIrAPaso2, reniecTodosOk, totalPacientes, totalExamenes]);

  return (
    <>
    <TuSaludScreenShell
      title="Nuevo pedido"
      onBack={() => router.back()}
      scrollViewProps={
        paso < 3
          ? { contentContainerStyle: { paddingBottom: 168 } }
          : undefined
      }
      footer={
        paso < 3 ? (
        <View style={[styles.footerBar, { backgroundColor: cardBg, borderColor: borderSoft }, shadowStyle('md')]}>
          <View style={styles.footerStats}>
            <FooterStat icon="people" label="Trabajadores" value={String(totalPacientes)} color={primaryColor} />
            <View style={[styles.footerDivider, { backgroundColor: borderColor }]} />
            <FooterStat icon="flask" label="Exámenes" value={String(totalExamenes)} color="#0891b2" />
            <View style={[styles.footerDivider, { backgroundColor: borderColor }]} />
            <FooterStat
              icon="layers"
              label="Bloques"
              value={String(bloquesResumen)}
              color={primaryColor}
            />
          </View>
          <Pressable
            onPress={handleContinuar}
            style={({ pressed }) => [
              styles.btnPrimaryLg,
              {
                backgroundColor: ctaDeshabilitado ? `${primaryColor}55` : primaryColor,
                opacity: pressed ? 0.92 : 1,
              },
            ]}
            disabled={ctaDeshabilitado}
          >
            <ThemedText style={styles.btnPrimaryLgText}>
              {ctaPaso1Label}
            </ThemedText>
            {paso === 1 && (preparandoSede || cargando) ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Ionicons name="arrow-forward" size={17} color="white" />
            )}
          </Pressable>
        </View>
        ) : undefined
      }
    >
      {/* Etiqueta empresa — encima del stepper */}
      {empresaNombre ? (
        <View style={styles.empresaEtiquetaWrap}>
          <Ionicons name="business-outline" size={11} color={mutedText} />
          <ThemedText style={[styles.empresaEtiquetaText, { color: mutedText }]} numberOfLines={1}>
            {empresaNombre}
          </ThemedText>
        </View>
      ) : null}

      {/* Stepper al inicio del scroll (no sticky; el header del shell ya ocupa su propio espacio) */}
      <View style={[styles.stepperWrap, { backgroundColor: background, borderColor: borderSoft }]}>
        <Stepper
          paso={paso}
          setPaso={setPaso}
          puedeIrAPaso2={puedeIrAPaso2}
          puedeIrAPaso3={puedeIrAPaso3}
          isDesktop={isDesktop}
        />
      </View>

      <View style={[styles.container, isDesktop && styles.containerDesktop]}>
        {/* Loading overlay de importación */}
        {importLoading && (
          <View style={[styles.importLoading, { backgroundColor: `${primaryColor}10`, borderColor: `${primaryColor}30` }]}>
            <ActivityIndicator color={primaryColor} />
            <ThemedText style={[styles.importLoadingText, { color: primaryColor }]}>
              Cargando trabajadores del archivo…
            </ThemedText>
          </View>
        )}

        {paso === 1 && (
          <PasoSede
            sedes={sedes}
            cargando={cargando}
            preparandoSede={preparandoSede}
            sedeId={state.sede_id}
            onSelect={handleSeleccionarSede}
            primaryColor={primaryColor}
            accentColor={accentColor}
            cardBg={cardBg}
            borderColor={borderColor}
            borderSoft={borderSoft}
            textColor={textColor}
            mutedText={mutedText}
            isDesktop={isDesktop}
          />
        )}

        {paso === 2 && (
          <PasoPacientes
            state={state}
            sedeSeleccionada={sedeSeleccionada}
            draft={draft}
            setDraft={setDraft}
            onAgregarPaciente={handleAgregarPaciente}
            validandoReniec={validandoReniec}
            reniecEstadoPorPaciente={reniecEstadoPorPaciente}
            onEliminarPaciente={(id) => {
              pacientesReniecRevisadosRef.current.delete(id);
              setReniecEstadoPorPaciente((prev) => {
                const next = { ...prev };
                delete next[id];
                return next;
              });
              const p = state.pacientes.find((x) => x.id === id);
              if (p) {
                const dig = String(p.dni || '').replace(/[^\d]/g, '');
                if (dig) reniecMismatchesRef.current.delete(dig);
                setDiagnosticosImportacion((prev) =>
                  reemplazarDiagnosticosReniec(
                    prev,
                    Array.from(reniecMismatchesRef.current.values())
                  )
                );
              }
              bumpReniecRevision();
              setState((prev) => eliminarPaciente(prev, id));
            }}
            onAbrirPicker={(id) => {
              setPickerVisibleParaPacienteId(id);
            }}
            onQuitarExamen={(pid, exId) =>
              setState((prev) => quitarExamenDePaciente(prev, pid, exId))
            }
            onQuitarPerfil={(pid, perfilId, emoTipo, codigos) =>
              setState((prev) => quitarPerfilDePaciente(prev, pid, perfilId, emoTipo, codigos))
            }
            onActualizarDatosPaciente={(pid, patch) => {
              const prevPac = state.pacientes.find((x) => x.id === pid);
              const dniCambia =
                patch.dni != null &&
                prevPac != null &&
                String(patch.dni).replace(/\D/g, '') !== String(prevPac.dni || '').replace(/\D/g, '');
              const nombreCambia =
                patch.nombre_completo != null &&
                prevPac != null &&
                patch.nombre_completo.trim() !== prevPac.nombre_completo.trim();

              if (dniCambia && prevPac) {
                const oldDig = String(prevPac.dni || '').replace(/\D/g, '');
                if (oldDig) reniecMismatchesRef.current.delete(oldDig);
              }

              setState((prev) => actualizarDatosPaciente(prev, pid, patch));

              if ((dniCambia || nombreCambia) && prevPac) {
                const nuevoDni = (
                  patch.dni != null ? String(patch.dni) : prevPac.dni
                ).replace(/\D/g, '');
                const nuevoNombre =
                  patch.nombre_completo != null
                    ? patch.nombre_completo.trim()
                    : prevPac.nombre_completo;
                if (/^\d{8}$/.test(nuevoDni) && nuevoNombre) {
                  pacientesReniecRevisadosRef.current.delete(pid);
                  const objetivo: PacienteReniecObjetivo = {
                    id: pid,
                    dni: nuevoDni,
                    nombre_completo: nuevoNombre,
                  };
                  marcarPacientesValidandoReniec([objetivo]);
                  bumpReniecRevision();
                  void ejecutarRevisionReniecPacientes([objetivo]);
                }
              }
            }}
            primaryColor={primaryColor}
            accentColor={accentColor}
            cardBg={cardBg}
            borderColor={borderColor}
            borderSoft={borderSoft}
            surfaceAlt={surfaceAlt}
            textColor={textColor}
            mutedText={mutedText}
            background={background}
            totalExamenes={totalExamenes}
            totalPerfiles={totalPerfiles}
            ocultarExamenesDePerfil={isCliente}
          />
        )}

        {paso === 3 && (
          <PasoResumen
            snapshot={snapshot}
            cotizacionVinculada={snapshotMeta.cotizacion_id != null}
            cardBg={cardBg}
            borderColor={borderColor}
            borderSoft={borderSoft}
            textColor={textColor}
            mutedText={mutedText}
            primaryColor={primaryColor}
            enviandoPedido={enviandoPedido}
            desvinculandoCotizacion={desvinculandoCotizacion}
            onEnviarPedido={handleEnviarPedido}
            onAbrirCotizacion={handleAbrirCotizacion}
            onDesvincularCotizacion={handleDesvincularCotizacion}
          />
        )}
      </View>

      <PerfilExamenPicker
        visible={pickerVisibleParaPacienteId != null}
        onClose={() => setPickerVisibleParaPacienteId(null)}
        sedeId={state.sede_id}
        empresaId={state.empresa_id}
        soloTab="PERFIL"
        numPacientes={totalPacientes}
        ocultarPrecios={isCliente}
        ocultarDetalleExamenesPerfil={isCliente}
        onSelect={async (sel) => {
          const pid = pickerVisibleParaPacienteId;
          if (!pid) return;
          setPickerVisibleParaPacienteId(null);
          await handlePickerSeleccion(pid, sel);
        }}
      />

      <ConfirmarDesvincularCotizacionModal
        visible={confirmarDesvincularVisible}
        procesando={desvinculandoCotizacion}
        onClose={() => {
          if (!desvinculandoCotizacion) setConfirmarDesvincularVisible(false);
        }}
        onConfirm={confirmarDesvincularCotizacion}
        cardBg={cardBg}
        borderColor={borderColor}
        textColor={textColor}
        mutedText={mutedText}
      />

    </TuSaludScreenShell>

    {/* Chip flotante de irregularidades — visible en paso 2, esquina inferior derecha */}
    {paso === 2 && (hayErroresImportacion || hayAdvertenciasImportacion) && (
      <View
        style={[
          styles.diagFloating,
          Platform.OS === 'web' ? ({ position: 'fixed' } as object) : null,
        ]}
      >
        <DiagnosticosImportacionBanner
          hayErrores={hayErroresImportacion}
          hayAdvertencias={hayAdvertenciasImportacion}
        />
      </View>
    )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Stepper                                                                    */
/* -------------------------------------------------------------------------- */

function Stepper({
  paso,
  setPaso,
  puedeIrAPaso2,
  puedeIrAPaso3,
}: {
  paso: 1 | 2 | 3;
  setPaso: (p: 1 | 2 | 3) => void;
  puedeIrAPaso2: boolean;
  puedeIrAPaso3: boolean;
  isDesktop?: boolean;
}) {
  const primary = useThemeColor({}, 'primary');
  const muted = useThemeColor({}, 'icon');
  const text = useThemeColor({}, 'text');
  const stepBg = useThemeColor({}, 'background');
  const colorScheme = useColorScheme() ?? 'light';
  const trackBg = colorScheme === 'dark' ? '#1f2937' : '#e5e7eb';
  const items: Array<{
    n: 1 | 2 | 3;
    label: string;
    sub: string;
    enabled: boolean;
  }> = [
    { n: 1, label: 'Sede', sub: 'Lugar de atención', enabled: true },
    { n: 2, label: 'Trabajadores', sub: 'Exámenes y perfiles', enabled: puedeIrAPaso2 },
    { n: 3, label: 'Resumen', sub: 'Confirmar datos', enabled: puedeIrAPaso3 },
  ];

  return (
    <View style={styles.stepper}>
      <View style={styles.stepperColumnsRow}>
        <View style={styles.stepperLinesBackdrop} pointerEvents="none">
          <View
            style={[
              styles.stepperLineSegment,
              { backgroundColor: paso >= 2 ? primary : trackBg },
            ]}
          />
          <View
            style={[
              styles.stepperLineSegment,
              { backgroundColor: paso >= 3 ? primary : trackBg },
            ]}
          />
        </View>

        {items.map((it) => {
          const activo = it.n === paso;
          const completado = it.n < paso;
          const color = activo || completado ? primary : muted;
          return (
            <View key={it.n} style={styles.stepperCol}>
              <Pressable
                onPress={() => it.enabled && setPaso(it.n)}
                disabled={!it.enabled}
                style={({ pressed }) => [
                  styles.stepperDotPressable,
                  { opacity: !it.enabled ? 0.45 : pressed ? 0.8 : 1 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Paso ${it.n}: ${it.label}`}
              >
                <View
                  style={[
                    styles.stepperDot,
                    {
                      borderColor: color,
                      backgroundColor: activo || completado ? primary : stepBg,
                    },
                  ]}
                >
                  {completado ? (
                    <Ionicons name="checkmark" size={15} color="white" />
                  ) : (
                    <ThemedText
                      style={{
                        fontSize: 12,
                        fontWeight: '800',
                        color: activo ? 'white' : muted,
                      }}
                    >
                      {it.n}
                    </ThemedText>
                  )}
                </View>
              </Pressable>
              <ThemedText
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[
                  styles.stepperLabel,
                  { color: activo ? primary : completado ? text : muted },
                ]}
              >
                {it.label}
              </ThemedText>
              <ThemedText
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[styles.stepperSub, { color: muted }]}
              >
                {it.sub}
              </ThemedText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Paso 1 — Sede                                                              */
/* -------------------------------------------------------------------------- */

function PasoSede({
  sedes,
  cargando,
  preparandoSede,
  sedeId,
  onSelect,
  primaryColor,
  accentColor,
  cardBg,
  borderColor,
  borderSoft,
  textColor,
  mutedText,
  isDesktop,
}: {
  sedes: Sede[];
  cargando: boolean;
  preparandoSede: boolean;
  sedeId: number | null;
  onSelect: (id: number) => void;
  primaryColor: string;
  accentColor: string;
  cardBg: string;
  borderColor: string;
  borderSoft: string;
  textColor: string;
  mutedText: string;
  isDesktop: boolean;
}) {
  return (
    <View style={styles.section}>
      <View
        style={[
          styles.sedePanelCard,
          { backgroundColor: cardBg, borderColor: `${primaryColor}28` },
          shadowStyle('sm'),
        ]}
      >
        {/* Cabecera — pregunta */}
        <View style={[styles.sedePanelHeader, { borderBottomColor: `${primaryColor}14` }]}>
          <View style={[styles.heroIcon, { backgroundColor: primaryColor }]}>
            <Ionicons name="location" size={20} color="white" />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={[styles.heroTitle, { color: textColor }]}>
              ¿En qué sede se atenderán?
            </ThemedText>
            <ThemedText style={[styles.heroSub, { color: mutedText }]}>
              Los precios dependen de la sede que elijas.
            </ThemedText>
          </View>
        </View>

        {/* Opciones */}
        <View style={styles.sedePanelBody}>
          {cargando ? (
            <View style={styles.loaderBlock}>
              <ActivityIndicator color={primaryColor} />
            </View>
          ) : sedes.length === 0 ? (
            <EmptyCard
              icon="alert-circle-outline"
              title="No hay sedes disponibles"
              subtitle="Contacta a administración para habilitar al menos una sede."
              borderColor={borderColor}
              mutedText={mutedText}
            />
          ) : (
            <View style={[styles.sedeGrid, isDesktop && styles.sedeGridDesktop]}>
              {sedes.map((s) => {
                const sel = s.id === sedeId;
                const deshabilitada = preparandoSede;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => !deshabilitada && onSelect(s.id)}
                    disabled={deshabilitada}
                    style={({ pressed }) => [
                      styles.sedeCard,
                      {
                        backgroundColor: sel ? `${primaryColor}0e` : `${primaryColor}05`,
                        borderColor: sel ? primaryColor : borderSoft,
                        borderWidth: sel ? 2 : 1,
                        transform: [{ scale: pressed ? 0.99 : 1 }],
                        opacity: deshabilitada ? 0.65 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.sedeBadge,
                        { backgroundColor: sel ? primaryColor : `${primaryColor}12` },
                      ]}
                    >
                      <Ionicons
                        name={sel ? 'checkmark' : 'business'}
                        size={20}
                        color={sel ? 'white' : primaryColor}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={[styles.sedeNombre, { color: textColor }]} numberOfLines={2}>
                        {nombreSedeParaUi(s.nombre)}
                      </ThemedText>
                      {s.direccion ? (
                        <View style={styles.sedeDirRow}>
                          <Ionicons name="navigate-outline" size={12} color={mutedText} />
                          <ThemedText style={[styles.sedeDir, { color: mutedText }]} numberOfLines={2}>
                            {s.direccion}
                          </ThemedText>
                        </View>
                      ) : null}
                    </View>
                    {sel ? (
                      <View style={[styles.sedeSelTag, { backgroundColor: accentColor }]}>
                        <Ionicons name="checkmark" size={11} color="#1f2937" />
                        <ThemedText style={styles.sedeSelTagText}>Seleccionada</ThemedText>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          )}

          {preparandoSede && sedeId != null ? (
            <View style={[styles.sedePreparandoBanner, { backgroundColor: `${primaryColor}10`, borderColor: `${primaryColor}35` }]}>
              <ActivityIndicator size="small" color={primaryColor} />
              <ThemedText style={[styles.sedePreparandoText, { color: primaryColor }]}>
                Cargando catálogo de la sede…
              </ThemedText>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Paso 2 — Pacientes                                                         */
/* -------------------------------------------------------------------------- */

function PasoPacientes({
  state,
  sedeSeleccionada,
  draft,
  setDraft,
  onAgregarPaciente,
  onEliminarPaciente,
  onAbrirPicker,
  onQuitarExamen,
  onQuitarPerfil,
  onActualizarDatosPaciente,
  primaryColor,
  accentColor,
  cardBg,
  borderColor,
  borderSoft,
  surfaceAlt,
  textColor,
  mutedText,
  background,
  totalExamenes,
  totalPerfiles,
  validandoReniec = false,
  reniecEstadoPorPaciente = {},
  ocultarExamenesDePerfil = false,
}: {
  state: NuevoPedidoState;
  sedeSeleccionada: Sede | null;
  draft: DraftPaciente;
  setDraft: (v: DraftPaciente) => void;
  onAgregarPaciente: () => boolean;
  validandoReniec?: boolean;
  reniecEstadoPorPaciente?: Record<string, ReniecEstadoPaciente>;
  onEliminarPaciente: (id: string) => void;
  onAbrirPicker: (pacienteId: string) => void;
  onQuitarExamen: (pacienteId: string, examenId: number) => void;
  onQuitarPerfil: (
    pacienteId: string,
    perfilId: number,
    emoTipo: EmoTipo,
    codigos?: string[] | null
  ) => void;
  onActualizarDatosPaciente: (
    pacienteId: string,
    patch: {
      dni?: string;
      nombre_completo?: string;
      cargo?: string;
      area?: string;
      sexo?: SexoPaciente | null;
      fecha_nacimiento?: string | null;
    }
  ) => void;
  primaryColor: string;
  accentColor: string;
  cardBg: string;
  borderColor: string;
  borderSoft: string;
  surfaceAlt: string;
  textColor: string;
  mutedText: string;
  background: string;
  totalExamenes: number;
  totalPerfiles: number;
  ocultarExamenesDePerfil?: boolean;
}) {
  const [formAbierto, setFormAbierto] = useState(false);
  const totalExamenesVisibles = ocultarExamenesDePerfil
    ? state.pacientes.reduce(
        (acc, p) => acc + p.examenes.filter((e) => e.origen.tipo === 'individual').length,
        0
      )
    : totalExamenes;

  const handleAgregarYColapsar = () => {
    if (onAgregarPaciente()) setFormAbierto(false);
  };

  return (
    <View style={styles.section}>
      {validandoReniec ? (
        <View style={[styles.reniecValidandoStrip, { borderColor: `${primaryColor}35`, backgroundColor: `${primaryColor}08` }]}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={[styles.reniecValidandoText, { color: mutedText }]}>
            Validando DNIs con RENIEC…
          </ThemedText>
        </View>
      ) : null}
      {/* Sede elegida en paso 1 — solo lectura, distinto del formulario de acción */}
      <View style={[styles.sedeContextStrip, { backgroundColor: `${primaryColor}07`, borderColor: `${primaryColor}22` }]}>
        <View style={[styles.sedeContextAccent, { backgroundColor: primaryColor }]} />
        <View style={styles.sedeContextBody}>
          <View style={styles.sedeContextMain}>
            <ThemedText style={[styles.sedeContextEyebrow, { color: mutedText }]}>Sede del pedido</ThemedText>
            <View style={styles.sedeContextNameRow}>
              <Ionicons name="location-sharp" size={15} color={primaryColor} />
              <ThemedText style={[styles.sedeContextName, { color: textColor }]} numberOfLines={2}>
                {sedeSeleccionada ? nombreSedeParaUi(sedeSeleccionada.nombre) : 'Sin seleccionar'}
              </ThemedText>
            </View>
            {sedeSeleccionada?.direccion ? (
              <ThemedText style={[styles.sedeContextAddress, { color: mutedText }]} numberOfLines={1}>
                {sedeSeleccionada.direccion}
              </ThemedText>
            ) : null}
          </View>
          <View style={[styles.sedeContextStats, { borderColor: `${primaryColor}18` }]}>
            <ContextStat color={primaryColor} icon="people" valor={state.pacientes.length} label="trabajadores" />
            <ContextStat color="#0891b2" icon="flask" valor={totalExamenesVisibles} label="exámenes" />
            <ContextStat color="#7c3aed" icon="layers" valor={totalPerfiles} label="perfiles" />
          </View>
        </View>
      </View>

      {/* Formulario agregar paciente (colapsable, cerrado por defecto) */}
      <View
        style={[
          styles.formCard,
          styles.formCardAction,
          {
            backgroundColor: cardBg,
            borderColor: formAbierto ? primaryColor : `${primaryColor}35`,
            borderStyle: formAbierto ? 'solid' : 'dashed',
          },
          formAbierto ? shadowStyle('sm') : shadowStyle('md'),
        ]}
      >
        <Pressable
          onPress={() => setFormAbierto((v) => !v)}
          style={({ pressed }) => [
            styles.formCardHead,
            !formAbierto && styles.formCardHeadCollapsed,
            { opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <View style={[styles.formCardIcon, { backgroundColor: primaryColor }]}>
            <Ionicons name="person-add" size={17} color="white" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <ThemedText style={[styles.formCardTitle, { color: textColor }]}>Agregar trabajador</ThemedText>
            <ThemedText style={[styles.formCardHint, { color: mutedText }]}>
              {formAbierto
                ? 'DNI y nombre son obligatorios'
                : 'Toca para ingresar DNI, nombre y datos opcionales'}
            </ThemedText>
          </View>
          <View style={[styles.formCardChevron, { backgroundColor: `${primaryColor}10` }]}>
            <Ionicons
              name={formAbierto ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={primaryColor}
            />
          </View>
        </Pressable>
        {formAbierto && (
          <View style={styles.formBody}>
            <View style={styles.formRow}>
              <Input
                label="DNI"
                placeholder="8 dígitos"
                value={draft.dni}
                onChangeText={(v) => setDraft({ ...draft, dni: v.replace(/\D/g, '').slice(0, 8) })}
                keyboardType="number-pad"
                background={background}
                borderColor={borderColor}
                textColor={textColor}
                mutedText={mutedText}
                icon="card"
                primaryColor={primaryColor}
                width={132}
              />
              <Input
                label="Nombre completo"
                placeholder="Juan Pérez García"
                value={draft.nombre}
                onChangeText={(v) => setDraft({ ...draft, nombre: v })}
                background={background}
                borderColor={borderColor}
                textColor={textColor}
                mutedText={mutedText}
                icon="person"
                primaryColor={primaryColor}
                flex={1}
              />
            </View>

            <View style={[styles.formOptionalBlock, { backgroundColor: surfaceAlt, borderColor: borderSoft }]}>
              <View style={styles.formOptionalHead}>
                <ThemedText style={[styles.formOptionalTitle, { color: mutedText }]}>
                  Opcional
                </ThemedText>
                <ThemedText style={[styles.formOptionalHint, { color: mutedText }]}>
                  Ayuda a avisar si un perfil no aplica
                </ThemedText>
              </View>

              <View style={styles.formRow}>
                <Input
                  label="Cargo"
                  placeholder="Ej. Operario"
                  value={draft.cargo}
                  onChangeText={(v) => setDraft({ ...draft, cargo: v })}
                  background={cardBg}
                  borderColor={borderColor}
                  textColor={textColor}
                  mutedText={mutedText}
                  icon="briefcase"
                  primaryColor={primaryColor}
                  flex={1}
                />
                <Input
                  label="Área"
                  placeholder="Ej. Producción"
                  value={draft.area}
                  onChangeText={(v) => setDraft({ ...draft, area: v })}
                  background={cardBg}
                  borderColor={borderColor}
                  textColor={textColor}
                  mutedText={mutedText}
                  icon="grid"
                  primaryColor={primaryColor}
                  flex={1}
                />
              </View>

              <View style={styles.formRow}>
                <Input
                  label="Fecha de nacimiento"
                  placeholder="DD/MM/AAAA"
                  value={draft.fechaNac}
                  onChangeText={(v) => setDraft({ ...draft, fechaNac: formatearFechaInput(v) })}
                  keyboardType="number-pad"
                  background={cardBg}
                  borderColor={borderColor}
                  textColor={textColor}
                  mutedText={mutedText}
                  icon="calendar"
                  primaryColor={primaryColor}
                  width={168}
                />
                <View style={styles.sexoFieldBlock}>
                  <ThemedText style={[styles.inputLabel, { color: mutedText }]}>Sexo</ThemedText>
                  <View style={styles.sexoDraftChips}>
                    {(
                      [
                        { v: '' as const, label: 'N/D', icon: 'remove-outline' as const },
                        { v: 'HOMBRE' as const, label: 'Hombre', icon: 'male-outline' as const },
                        { v: 'MUJER' as const, label: 'Mujer', icon: 'female-outline' as const },
                      ] as const
                    ).map((opt) => {
                      const activo = draft.sexo === opt.v;
                      return (
                        <Pressable
                          key={opt.label}
                          onPress={() => setDraft({ ...draft, sexo: opt.v })}
                          style={({ pressed }) => [
                            styles.sexoDraftChip,
                            {
                              borderColor: activo ? primaryColor : borderColor,
                              backgroundColor: activo ? `${primaryColor}14` : cardBg,
                              opacity: pressed ? 0.88 : 1,
                            },
                          ]}
                        >
                          <Ionicons
                            name={opt.icon}
                            size={13}
                            color={activo ? primaryColor : mutedText}
                          />
                          <ThemedText
                            style={[
                              styles.sexoDraftChipTxt,
                              { color: activo ? primaryColor : textColor },
                            ]}
                          >
                            {opt.label}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>
            </View>

            <Pressable
              onPress={handleAgregarYColapsar}
              style={({ pressed }) => [
                styles.btnPrimary,
                {
                  backgroundColor: primaryColor,
                  opacity: pressed ? 0.92 : 1,
                  transform: [{ scale: pressed ? 0.99 : 1 }],
                },
              ]}
            >
              <Ionicons name="person-add" size={17} color="white" />
              <ThemedText style={styles.btnPrimaryText}>Agregar trabajador</ThemedText>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.pacientesListSection}>
        <View style={styles.pacientesListHeader}>
          <View style={[styles.pacientesListDivider, { backgroundColor: borderSoft }]} />
          <ThemedText style={[styles.pacientesListTitle, { color: mutedText }]}>
            {state.pacientes.length > 0
              ? `Trabajadores (${state.pacientes.length})`
              : 'Trabajadores agregados'}
          </ThemedText>
          <View style={[styles.pacientesListDivider, { backgroundColor: borderSoft }]} />
        </View>

      {/* Lista pacientes */}
      {state.pacientes.length === 0 ? (
        <EmptyCard
          icon="people-outline"
          title="Sin trabajadores todavía"
          subtitle="Empieza completando el formulario de arriba para añadir el primer trabajador."
          borderColor={borderColor}
          mutedText={mutedText}
        />
      ) : (
        <View style={{ gap: 12 }}>
          {state.pacientes.map((p, idx) => (
            <PacienteCard
              key={p.id}
              paciente={p}
              indice={idx + 1}
              reniecEstado={reniecEstadoPorPaciente[p.id]}
              onEliminar={() => onEliminarPaciente(p.id)}
              onAbrirPicker={() => onAbrirPicker(p.id)}
              onQuitarExamen={(exId) => onQuitarExamen(p.id, exId)}
              onQuitarPerfil={(perfilId, emoTipo, codigos) =>
                onQuitarPerfil(p.id, perfilId, emoTipo, codigos)
              }
              onActualizarDatos={(patch) => onActualizarDatosPaciente(p.id, patch)}
              primaryColor={primaryColor}
              accentColor={accentColor}
              cardBg={cardBg}
              borderColor={borderColor}
              borderSoft={borderSoft}
              surfaceAlt={surfaceAlt}
              textColor={textColor}
              mutedText={mutedText}
              ocultarExamenesDePerfil={ocultarExamenesDePerfil}
            />
          ))}
        </View>
      )}
      </View>
    </View>
  );
}

function ReniecEstadoBadge({ estado }: { estado: ReniecEstadoPaciente }) {
  if (estado === 'validando') {
    return (
      <View style={styles.reniecEstadoBadge}>
        <ActivityIndicator size={10} color="#64748b" />
        <ThemedText style={[styles.reniecEstadoText, { color: '#64748b' }]}>
          Validando DNI…
        </ThemedText>
      </View>
    );
  }
  if (estado === 'ok') {
    return (
      <View style={styles.reniecEstadoBadge}>
        <Ionicons name="checkmark-circle" size={12} color={COLORS.success} />
        <ThemedText style={[styles.reniecEstadoText, { color: COLORS.success }]}>
          DNI verificado
        </ThemedText>
      </View>
    );
  }
  return (
    <View style={styles.reniecEstadoBadge}>
      <Ionicons name="warning" size={12} color="#d97706" />
      <ThemedText style={[styles.reniecEstadoText, { color: '#d97706' }]}>
        Revisar DNI
      </ThemedText>
    </View>
  );
}

function PacienteCard({
  paciente,
  indice,
  reniecEstado,
  onEliminar,
  onAbrirPicker,
  onQuitarExamen,
  onQuitarPerfil,
  onActualizarDatos,
  primaryColor,
  accentColor: _accentColor,
  cardBg,
  borderColor,
  borderSoft,
  surfaceAlt,
  textColor,
  mutedText,
  ocultarExamenesDePerfil = false,
}: {
  paciente: Paciente;
  indice: number;
  reniecEstado?: ReniecEstadoPaciente;
  onEliminar: () => void;
  onAbrirPicker: () => void;
  onQuitarExamen: (exId: number) => void;
  onQuitarPerfil: (perfilId: number, emoTipo: EmoTipo, codigos?: string[] | null) => void;
  onActualizarDatos: (patch: {
    dni?: string;
    nombre_completo?: string;
    cargo?: string;
    area?: string;
    sexo?: SexoPaciente | null;
    fecha_nacimiento?: string | null;
  }) => void;
  primaryColor: string;
  accentColor: string;
  cardBg: string;
  borderColor: string;
  borderSoft: string;
  surfaceAlt: string;
  textColor: string;
  mutedText: string;
  ocultarExamenesDePerfil?: boolean;
}) {
  const [expandido, setExpandido] = useState(false);
  const [editandoDatos, setEditandoDatos] = useState(false);
  const [editDni, setEditDni] = useState(paciente.dni);
  const [editNombre, setEditNombre] = useState(paciente.nombre_completo);
  const [editCargo, setEditCargo] = useState(paciente.cargo ?? '');
  const [editArea, setEditArea] = useState(paciente.area ?? '');
  const [fechaDraft, setFechaDraft] = useState(() => isoAFechaInput(paciente.fecha_nacimiento));
  const examenesIndiv = paciente.examenes.filter((e) => e.origen.tipo === 'individual');
  const totalEx = ocultarExamenesDePerfil ? examenesIndiv.length : paciente.examenes.length;
  const edad = edadDesdeFechaNacimiento(paciente.fecha_nacimiento);

  useEffect(() => {
    if (!expandido) setEditandoDatos(false);
  }, [expandido]);

  useEffect(() => {
    setEditDni(paciente.dni);
    setEditNombre(paciente.nombre_completo);
    setEditCargo(paciente.cargo ?? '');
    setEditArea(paciente.area ?? '');
    setFechaDraft(isoAFechaInput(paciente.fecha_nacimiento));
  }, [
    paciente.dni,
    paciente.nombre_completo,
    paciente.cargo,
    paciente.area,
    paciente.fecha_nacimiento,
  ]);

  const dirtyDatos =
    editDni.replace(/\D/g, '') !== String(paciente.dni || '').replace(/\D/g, '') ||
    editNombre.trim() !== paciente.nombre_completo.trim() ||
    editCargo.trim() !== (paciente.cargo ?? '').trim() ||
    editArea.trim() !== (paciente.area ?? '').trim() ||
    fechaDraft.trim() !== isoAFechaInput(paciente.fecha_nacimiento).trim();

  const guardarDatos = () => {
    const dni = editDni.replace(/\D/g, '');
    if (!/^\d{8}$/.test(dni)) {
      Alert.alert('DNI no válido', 'Ingrese 8 dígitos numéricos del DNI peruano.');
      setEditDni(paciente.dni);
      return;
    }
    if (!editNombre.trim()) {
      Alert.alert('Falta el nombre', 'Ingrese el nombre completo del trabajador.');
      setEditNombre(paciente.nombre_completo);
      return;
    }
    let fechaIso: string | null = null;
    if (fechaDraft.trim()) {
      fechaIso = fechaInputAIso(fechaDraft);
      if (!fechaIso) {
        Alert.alert('Fecha inválida', 'Usa el formato DD/MM/AAAA.');
        setFechaDraft(isoAFechaInput(paciente.fecha_nacimiento));
        return;
      }
    }
    onActualizarDatos({
      dni,
      nombre_completo: editNombre.trim(),
      cargo: editCargo,
      area: editArea,
      fecha_nacimiento: fechaIso,
    });
    setEditandoDatos(false);
  };

  const descartarDatos = () => {
    setEditDni(paciente.dni);
    setEditNombre(paciente.nombre_completo);
    setEditCargo(paciente.cargo ?? '');
    setEditArea(paciente.area ?? '');
    setFechaDraft(isoAFechaInput(paciente.fecha_nacimiento));
  };

  return (
    <View style={[styles.pacienteCard, { backgroundColor: cardBg, borderColor: borderSoft }, shadowStyle('sm')]}>
      {/* 1) Header */}
      <Pressable
        onPress={() => setExpandido((v) => !v)}
        style={({ pressed }) => [styles.pacienteHead, { opacity: pressed ? 0.95 : 1 }]}
      >
        <View style={[styles.pacienteAvatar, { backgroundColor: `${primaryColor}15` }]}>
          <ThemedText style={[styles.pacienteAvatarText, { color: primaryColor }]}>
            {String(indice).padStart(2, '0')}
          </ThemedText>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ThemedText style={[styles.pacienteNombre, { color: textColor }]} numberOfLines={1}>
            {paciente.nombre_completo}
          </ThemedText>
          <View style={styles.pacienteMetaRow}>
            <ThemedText style={[styles.pacienteMeta, { color: mutedText }]} numberOfLines={1}>
              DNI {paciente.dni}
            </ThemedText>
            {reniecEstado ? <ReniecEstadoBadge estado={reniecEstado} /> : null}
          </View>
        </View>
        <View style={styles.pacienteHeadRight}>
          <View style={[styles.pacienteCountPill, { backgroundColor: `${primaryColor}12` }]}>
            <Ionicons name="layers-outline" size={11} color={primaryColor} />
            <ThemedText style={[styles.pacienteCountText, { color: primaryColor }]}>
              {paciente.perfiles.length}
            </ThemedText>
          </View>
          {!ocultarExamenesDePerfil && totalEx > 0 ? (
            <View style={[styles.pacienteCountPill, { backgroundColor: surfaceAlt }]}>
              <Ionicons name="flask" size={11} color={mutedText} />
              <ThemedText style={[styles.pacienteCountText, { color: mutedText }]}>
                {totalEx}
              </ThemedText>
            </View>
          ) : null}
          <Pressable onPress={onEliminar} hitSlop={6} style={styles.iconBtn}>
            <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
          </Pressable>
          <Ionicons name={expandido ? 'chevron-up' : 'chevron-down'} size={18} color={mutedText} />
        </View>
      </Pressable>

      {expandido ? (
        <View style={[styles.pacienteBody, { borderTopColor: borderSoft }]}>
          {/* 2) Subheader */}
          <View style={styles.pacienteSubhead}>
            <View style={styles.pacienteSubheadMeta}>
              {paciente.sexo ? (
                <View
                  style={[
                    styles.pacienteInfoChip,
                    { borderColor: borderSoft, backgroundColor: surfaceAlt },
                  ]}
                >
                  <ThemedText style={[styles.pacienteInfoChipTxt, { color: mutedText }]}>
                    {paciente.sexo === 'MUJER' ? 'Mujer' : 'Hombre'}
                  </ThemedText>
                </View>
              ) : null}
              {edad != null ? (
                <View
                  style={[
                    styles.pacienteInfoChip,
                    { borderColor: borderSoft, backgroundColor: surfaceAlt },
                  ]}
                >
                  <ThemedText style={[styles.pacienteInfoChipTxt, { color: mutedText }]}>
                    {edad} años
                  </ThemedText>
                </View>
              ) : null}
              {paciente.cargo ? (
                <View
                  style={[
                    styles.pacienteInfoChip,
                    { borderColor: borderSoft, backgroundColor: surfaceAlt },
                  ]}
                >
                  <ThemedText
                    style={[styles.pacienteInfoChipTxt, { color: mutedText }]}
                    numberOfLines={1}
                  >
                    {paciente.cargo}
                  </ThemedText>
                </View>
              ) : null}
              {paciente.area ? (
                <View
                  style={[
                    styles.pacienteInfoChip,
                    { borderColor: borderSoft, backgroundColor: surfaceAlt },
                  ]}
                >
                  <ThemedText
                    style={[styles.pacienteInfoChipTxt, { color: mutedText }]}
                    numberOfLines={1}
                  >
                    {paciente.area}
                  </ThemedText>
                </View>
              ) : null}
              {!paciente.sexo && edad == null && !paciente.cargo && !paciente.area ? (
                <ThemedText style={[styles.pacienteSubheadEmpty, { color: mutedText }]}>
                  Sin datos opcionales
                </ThemedText>
              ) : null}
            </View>
            <Pressable
              onPress={() => {
                if (editandoDatos && dirtyDatos) {
                  Alert.alert(
                    'Cambios sin guardar',
                    'Tienes cambios en los datos del trabajador.',
                    [
                      { text: 'Seguir editando', style: 'cancel' },
                      {
                        text: 'Descartar',
                        style: 'destructive',
                        onPress: () => {
                          descartarDatos();
                          setEditandoDatos(false);
                        },
                      },
                    ]
                  );
                  return;
                }
                setEditandoDatos((v) => !v);
              }}
              style={({ pressed }) => [
                styles.editarDatosBtn,
                {
                  borderColor: editandoDatos ? primaryColor : borderSoft,
                  backgroundColor: editandoDatos ? `${primaryColor}12` : surfaceAlt,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
              hitSlop={6}
            >
              <Ionicons
                name={editandoDatos ? 'close-outline' : 'create-outline'}
                size={14}
                color={editandoDatos ? primaryColor : mutedText}
              />
              <ThemedText
                style={[
                  styles.editarDatosBtnTxt,
                  { color: editandoDatos ? primaryColor : mutedText },
                ]}
              >
                {editandoDatos ? 'Cerrar' : 'Editar'}
              </ThemedText>
            </Pressable>
          </View>

          {editandoDatos ? (
            <View
              style={[
                styles.datosPacienteEditor,
                { backgroundColor: surfaceAlt, borderColor: borderSoft },
              ]}
            >
                <View style={styles.formRow}>
                  <View style={[styles.editField, { width: 120 }]}>
                    <ThemedText style={[styles.inputLabel, { color: mutedText }]}>DNI</ThemedText>
                    <TextInput
                      value={editDni}
                      onChangeText={(v) => setEditDni(v.replace(/\D/g, '').slice(0, 8))}
                      placeholder="8 dígitos"
                      placeholderTextColor={mutedText}
                      keyboardType="number-pad"
                      style={[
                        styles.fechaPacienteInput,
                        { color: textColor, borderColor, backgroundColor: cardBg },
                      ]}
                    />
                  </View>
                  <View style={[styles.editField, { flex: 1, minWidth: 160 }]}>
                    <ThemedText style={[styles.inputLabel, { color: mutedText }]}>Nombre</ThemedText>
                    <TextInput
                      value={editNombre}
                      onChangeText={setEditNombre}
                      placeholder="Nombre completo"
                      placeholderTextColor={mutedText}
                      style={[
                        styles.fechaPacienteInput,
                        { color: textColor, borderColor, backgroundColor: cardBg },
                      ]}
                    />
                  </View>
                </View>

                <View style={styles.formRow}>
                  <View style={[styles.editField, { flex: 1, minWidth: 120 }]}>
                    <ThemedText style={[styles.inputLabel, { color: mutedText }]}>Cargo</ThemedText>
                    <TextInput
                      value={editCargo}
                      onChangeText={setEditCargo}
                      placeholder="Opcional"
                      placeholderTextColor={mutedText}
                      style={[
                        styles.fechaPacienteInput,
                        { color: textColor, borderColor, backgroundColor: cardBg },
                      ]}
                    />
                  </View>
                  <View style={[styles.editField, { flex: 1, minWidth: 120 }]}>
                    <ThemedText style={[styles.inputLabel, { color: mutedText }]}>Área</ThemedText>
                    <TextInput
                      value={editArea}
                      onChangeText={setEditArea}
                      placeholder="Opcional"
                      placeholderTextColor={mutedText}
                      style={[
                        styles.fechaPacienteInput,
                        { color: textColor, borderColor, backgroundColor: cardBg },
                      ]}
                    />
                  </View>
                </View>

                <View style={styles.formRow}>
                  <View style={[styles.editField, { width: 160 }]}>
                    <ThemedText style={[styles.inputLabel, { color: mutedText }]}>
                      Fecha de nacimiento
                    </ThemedText>
                    <TextInput
                      value={fechaDraft}
                      onChangeText={(v) => setFechaDraft(formatearFechaInput(v))}
                      placeholder="DD/MM/AAAA"
                      placeholderTextColor={mutedText}
                      keyboardType="number-pad"
                      style={[
                        styles.fechaPacienteInput,
                        { color: textColor, borderColor, backgroundColor: cardBg },
                      ]}
                    />
                  </View>
                  <View style={[styles.editField, { flex: 1, minWidth: 180 }]}>
                    <ThemedText style={[styles.inputLabel, { color: mutedText }]}>Sexo</ThemedText>
                    <View style={styles.sexoDraftChips}>
                      {(
                        [
                          { v: null as SexoPaciente | null, label: 'N/D' },
                          { v: 'HOMBRE' as SexoPaciente, label: 'Hombre' },
                          { v: 'MUJER' as SexoPaciente, label: 'Mujer' },
                        ] as const
                      ).map((opt) => {
                        const activo = (paciente.sexo ?? null) === opt.v;
                        return (
                          <Pressable
                            key={opt.label}
                            onPress={() => onActualizarDatos({ sexo: opt.v })}
                            style={[
                              styles.sexoDraftChip,
                              {
                                borderColor: activo ? primaryColor : borderColor,
                                backgroundColor: activo ? `${primaryColor}14` : cardBg,
                              },
                            ]}
                          >
                            <ThemedText
                              style={[
                                styles.sexoDraftChipTxt,
                                { color: activo ? primaryColor : textColor },
                              ]}
                            >
                              {opt.label}
                            </ThemedText>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>

                {dirtyDatos ? (
                  <View style={styles.datosPacienteActions}>
                    <Pressable
                      onPress={descartarDatos}
                      style={({ pressed }) => [
                        styles.datosPacienteBtnGhost,
                        {
                          borderColor,
                          backgroundColor: cardBg,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <ThemedText style={[styles.datosPacienteBtnGhostTxt, { color: mutedText }]}>
                        Descartar
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        guardarDatos();
                      }}
                      style={({ pressed }) => [
                        styles.datosPacienteBtnSave,
                        { backgroundColor: primaryColor, opacity: pressed ? 0.92 : 1 },
                      ]}
                    >
                      <Ionicons name="checkmark" size={15} color="#fff" />
                      <ThemedText style={styles.datosPacienteBtnSaveTxt}>Guardar cambios</ThemedText>
                    </Pressable>
                  </View>
                ) : null}
            </View>
          ) : null}

          {/* 3) Lista de perfiles */}
          <View style={[styles.perfilesSeccion, { borderTopColor: borderSoft }]}>
            <View style={styles.perfilesSeccionHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.perfilesSeccionTitulo, { color: textColor }]}>
                  Perfiles
                </ThemedText>
                <ThemedText style={[styles.perfilesSeccionHelp, { color: mutedText }]}>
                  Del catálogo. Condicionales solo lectura.
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={onAbrirPicker}
                style={[styles.addPerfilFab, { backgroundColor: primaryColor }]}
                accessibilityLabel="Agregar perfil del catálogo"
                hitSlop={8}
              >
                <Ionicons name="add" size={22} color="#fff" />
              </TouchableOpacity>
            </View>

          {paciente.perfiles.length === 0 && examenesIndiv.length === 0 ? (
            <View style={[styles.sinExamenes, { borderColor }]}>
              <Ionicons name="information-circle-outline" size={16} color={mutedText} />
              <ThemedText style={[styles.sinExamenesText, { color: mutedText }]}>
                Aún no hay perfiles. Usa el + para agregar uno del catálogo.
              </ThemedText>
            </View>
          ) : null}

          <View style={styles.perfilesLista}>
            {paciente.perfiles.map((pr) => {
              const codigos = pr.condiciones?.codigos ?? [];
              const perfilKey = `${pr.perfil_id}:${pr.emo_tipo}:${codigos.join(',')}`;
              const examenesDeEstePerfil = paciente.examenes.filter((ex) => {
                if (ex.origen.tipo !== 'perfil') return false;
                const firma = ex.origen.condiciones_firma ?? '';
                const cods = firma ? firma.split(',').filter(Boolean) : [];
                return (
                  ex.origen.perfil_id === pr.perfil_id &&
                  ex.origen.emo_tipo === pr.emo_tipo &&
                  cods.join(',') === codigos.join(',')
                );
              });
              return (
                <View
                  key={perfilKey}
                  style={[
                    styles.perfilAsignadoCard,
                    { backgroundColor: cardBg, borderColor: borderSoft },
                  ]}
                >
                  <View style={styles.perfilAsignadoHeader}>
                    <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                      <View style={styles.perfilAsignadoTitleRow}>
                        <ThemedText
                          style={[styles.perfilAsignadoTitle, { color: textColor }]}
                          numberOfLines={2}
                        >
                          {pr.perfil_nombre}
                        </ThemedText>
                        <View
                          style={[
                            styles.perfilTipoBadge,
                            {
                              backgroundColor: `${primaryColor}12`,
                              borderColor: `${primaryColor}35`,
                            },
                          ]}
                        >
                          <ThemedText style={[styles.perfilTipoBadgeTxt, { color: primaryColor }]}>
                            {pr.emo_tipo}
                          </ThemedText>
                        </View>
                      </View>
                      {codigos.length > 0 ? (
                        <View style={styles.perfilCondTags}>
                          {labelsCondiciones(codigos).map((lb) => (
                            <View
                              key={lb}
                              style={[
                                styles.perfilCondTag,
                                {
                                  borderColor: `${primaryColor}35`,
                                  backgroundColor: `${primaryColor}12`,
                                },
                              ]}
                            >
                              <ThemedText
                                style={[styles.perfilCondTagTxt, { color: primaryColor }]}
                              >
                                {lb}
                              </ThemedText>
                            </View>
                          ))}
                          {pr.condiciones?.nota ? (
                            <View
                              style={[
                                styles.perfilCondTag,
                                {
                                  borderColor: borderSoft,
                                  backgroundColor: surfaceAlt,
                                },
                              ]}
                            >
                              <ThemedText
                                style={[styles.perfilCondTagTxt, { color: mutedText }]}
                                numberOfLines={1}
                              >
                                {pr.condiciones.nota}
                              </ThemedText>
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                      {!ocultarExamenesDePerfil ? (
                        <ThemedText style={[styles.perfilAsignadoMeta, { color: mutedText }]}>
                          {examenesDeEstePerfil.length} examen
                          {examenesDeEstePerfil.length === 1 ? '' : 'es'}
                        </ThemedText>
                      ) : null}
                    </View>
                    <TouchableOpacity
                      onPress={() => onQuitarPerfil(pr.perfil_id, pr.emo_tipo, codigos)}
                      hitSlop={10}
                      style={[
                        styles.perfilIconBtnQuiet,
                        {
                          backgroundColor: '#fef2f2',
                          borderWidth: 1,
                          borderColor: '#fecaca',
                        },
                      ]}
                      accessibilityLabel="Quitar perfil"
                    >
                      <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
                    </TouchableOpacity>
                  </View>

                  {!ocultarExamenesDePerfil ? (
                    <View style={[styles.perfilAsignadoSubheader, { borderTopColor: borderSoft }]}>
                      {examenesDeEstePerfil.length > 0 ? (
                        <View style={styles.chipsWrap}>
                          {examenesDeEstePerfil.map((e) => (
                            <View
                              key={e.examen_id}
                              style={[
                                styles.examChip,
                                {
                                  backgroundColor: COLORS.examPerfilBg,
                                  borderColor: COLORS.examPerfilBorder,
                                },
                              ]}
                            >
                              <ThemedText
                                style={[styles.examChipText, { color: COLORS.examPerfilText }]}
                              >
                                {e.nombre}
                              </ThemedText>
                            </View>
                          ))}
                        </View>
                      ) : (
                        <ThemedText style={[styles.sinExamenesText, { color: mutedText }]}>
                          Sin exámenes resueltos para este perfil.
                        </ThemedText>
                      )}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>

          {/* Solo si quedaron individuales de una importación previa */}
          {examenesIndiv.length > 0 ? (
            <View style={[styles.bloque, { marginTop: 4 }]}>
              <BloqueHeader
                icon="add-circle"
                color={COLORS.adicionalIcon}
                titulo="Exámenes adicionales"
                count={examenesIndiv.length}
                textColor={textColor}
              />
              <View style={styles.chipsWrap}>
                {examenesIndiv.map((e) => (
                  <View
                    key={e.examen_id}
                    style={[
                      styles.examChip,
                      { backgroundColor: COLORS.adicionalBg, borderColor: COLORS.adicionalBorder },
                    ]}
                  >
                    <ThemedText style={[styles.examChipText, { color: COLORS.adicionalText }]}>
                      {e.nombre}
                    </ThemedText>
                    <Pressable
                      onPress={() => onQuitarExamen(e.examen_id)}
                      hitSlop={6}
                      style={styles.chipCloseBtn}
                    >
                      <Ionicons name="close" size={11} color={COLORS.adicionalText} />
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function PasoResumen({
  snapshot,
  cotizacionVinculada,
  cardBg,
  borderColor,
  borderSoft,
  textColor,
  mutedText,
  primaryColor,
  enviandoPedido,
  desvinculandoCotizacion,
  onEnviarPedido,
  onAbrirCotizacion,
  onDesvincularCotizacion,
}: {
  snapshot: ReturnType<typeof construirSnapshotDesdePedido>;
  cotizacionVinculada: boolean;
  cardBg: string;
  borderColor: string;
  borderSoft: string;
  textColor: string;
  mutedText: string;
  primaryColor: string;
  enviandoPedido: boolean;
  desvinculandoCotizacion: boolean;
  onEnviarPedido: () => void;
  onAbrirCotizacion: () => void;
  onDesvincularCotizacion: () => void;
}) {
  const puedeActuar = snapshotTieneExamenes(snapshot) && !enviandoPedido && !desvinculandoCotizacion;

  if (!snapshotTieneExamenes(snapshot)) {
    return (
      <View style={styles.section}>
        <EmptyCard
          icon="document-text-outline"
          title="Nada que enviar todavía"
          subtitle="Vuelve al paso anterior y agrega perfiles del catálogo a los trabajadores."
          borderColor={borderColor}
          mutedText={mutedText}
        />
      </View>
    );
  }

  return (
    <View style={[styles.section, styles.paso3Section]}>
      <View
        style={[
          styles.paso3Card,
          { backgroundColor: cardBg, borderColor: borderSoft },
          shadowStyle('md'),
        ]}
      >
        <View style={[styles.paso3IconWrap, { backgroundColor: `${primaryColor}12` }]}>
          <Ionicons name="git-branch-outline" size={26} color={primaryColor} />
        </View>
        <ThemedText style={[styles.paso3Title, { color: textColor }]}>¿Qué deseas hacer?</ThemedText>

        {cotizacionVinculada ? (
          <View
            style={[
              styles.paso3VinculadoBanner,
              { backgroundColor: '#16a34a12', borderColor: '#16a34a40' },
            ]}
          >
            <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
            <ThemedText style={[styles.paso3VinculadoBannerText, { color: '#15803d' }]}>
              Cotización vinculada al pedido
            </ThemedText>
          </View>
        ) : null}

        <Pressable
          onPress={onEnviarPedido}
          disabled={!puedeActuar}
          style={({ pressed, hovered }) => [
            styles.paso3Option,
            styles.paso3OptionPressable,
            {
              borderColor: pressed || hovered ? primaryColor : borderSoft,
              backgroundColor: pressed || hovered ? `${primaryColor}0c` : cardBg,
              opacity: puedeActuar ? 1 : 0.55,
            },
          ]}
        >
          <View style={[styles.paso3OptionIcon, { backgroundColor: `${primaryColor}14` }]}>
            {enviandoPedido ? (
              <ActivityIndicator color={primaryColor} size="small" />
            ) : (
              <Ionicons name="paper-plane-outline" size={18} color={primaryColor} />
            )}
          </View>
          <View style={styles.paso3OptionBody}>
            <ThemedText style={[styles.paso3OptionLabel, { color: textColor }]}>Enviar pedido</ThemedText>
            <ThemedText style={[styles.paso3OptionHint, { color: mutedText }]}>
              {cotizacionVinculada
                ? 'Registra el pedido y envía la cotización con precios al vendedor.'
                : 'Registra el pedido con el snapshot: cada persona, su perfil y sus exámenes exactos, sin cotización.'}
            </ThemedText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={primaryColor} style={styles.paso3OptionChevron} />
        </Pressable>

        <Pressable
          onPress={onAbrirCotizacion}
          disabled={!puedeActuar}
          style={({ pressed, hovered }) => [
            styles.paso3Option,
            styles.paso3OptionPressable,
            {
              borderColor: pressed || hovered ? primaryColor : borderSoft,
              backgroundColor: pressed || hovered ? `${primaryColor}08` : cardBg,
              opacity: puedeActuar ? 1 : 0.55,
            },
          ]}
        >
          <View
            style={[
              styles.paso3OptionIcon,
              {
                backgroundColor: cotizacionVinculada ? `${primaryColor}14` : `${primaryColor}0a`,
              },
            ]}
          >
            <Ionicons
              name={cotizacionVinculada ? 'create-outline' : 'document-text-outline'}
              size={18}
              color={primaryColor}
            />
          </View>
          <View style={styles.paso3OptionBody}>
            <ThemedText style={[styles.paso3OptionLabel, { color: textColor }]}>
              {cotizacionVinculada ? (
                'Revisar cotización'
              ) : (
                <>
                  Armar cotización{' '}
                  <ThemedText style={[styles.paso3OptionalTag, { color: mutedText }]}>
                    (opcional)
                  </ThemedText>
                </>
              )}
            </ThemedText>
            <ThemedText style={[styles.paso3OptionHint, { color: mutedText }]}>
              {cotizacionVinculada
                ? 'Abre la cotización vinculada para ajustar precios o actualizarla.'
                : 'Propone precios al vendedor y luego vincula la cotización al pedido.'}
            </ThemedText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={primaryColor} style={styles.paso3OptionChevron} />
        </Pressable>

        {cotizacionVinculada ? (
          <TouchableOpacity
            style={[
              styles.paso3DesvincularBtn,
              { borderColor: '#dc262640', opacity: desvinculandoCotizacion ? 0.6 : 1 },
            ]}
            onPress={onDesvincularCotizacion}
            disabled={desvinculandoCotizacion}
            activeOpacity={0.85}
          >
            {desvinculandoCotizacion ? (
              <ActivityIndicator size="small" color="#dc2626" />
            ) : (
              <>
                <Ionicons name="unlink-outline" size={18} color="#dc2626" />
                <ThemedText style={styles.paso3DesvincularBtnText}>Desvincular cotización</ThemedText>
              </>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Subcomponentes                                                             */
/* -------------------------------------------------------------------------- */

function HeroCard({
  icon,
  iconBg,
  title,
  subtitle,
  primaryColor,
  textColor,
  mutedText,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconBg: string;
  title: string;
  subtitle: string;
  primaryColor: string;
  textColor: string;
  mutedText: string;
}) {
  return (
    <View
      style={[
        styles.heroCard,
        {
          backgroundColor: `${primaryColor}08`,
          borderColor: `${primaryColor}25`,
        },
      ]}
    >
      <View style={[styles.heroIcon, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={22} color="white" />
      </View>
      <View style={{ flex: 1 }}>
        <ThemedText style={[styles.heroTitle, { color: textColor }]}>{title}</ThemedText>
        <ThemedText style={[styles.heroSub, { color: mutedText }]}>{subtitle}</ThemedText>
      </View>
    </View>
  );
}

function EmptyCard({
  icon,
  title,
  subtitle,
  borderColor,
  mutedText,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  borderColor: string;
  mutedText: string;
}) {
  return (
    <View style={[styles.emptyCard, { borderColor }]}>
      <Ionicons name={icon} size={34} color={mutedText} />
      <ThemedText style={[styles.emptyTitle, { color: mutedText }]}>{title}</ThemedText>
      <ThemedText style={[styles.emptySub, { color: mutedText }]}>{subtitle}</ThemedText>
    </View>
  );
}

function FooterStat({
  icon,
  label,
  value,
  color,
  highlight,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  color: string;
  highlight?: boolean;
}) {
  const muted = useThemeColor({}, 'icon');
  const text = useThemeColor({}, 'text');
  return (
    <View style={styles.footerStat}>
      <View style={[styles.footerStatIcon, { backgroundColor: `${color}15` }]}>
        <Ionicons name={icon} size={13} color={color} />
      </View>
      <View>
        <ThemedText style={[styles.footerStatLabel, { color: muted }]}>{label}</ThemedText>
        <ThemedText
          style={[
            styles.footerStatValue,
            { color: highlight ? color : text, fontWeight: highlight ? '800' : '700' },
          ]}
          numberOfLines={1}
        >
          {value}
        </ThemedText>
      </View>
    </View>
  );
}

function DiagnosticosImportacionBanner({
  hayErrores,
  hayAdvertencias,
}: {
  hayErrores: boolean;
  hayAdvertencias: boolean;
}) {
  const barColor = hayErrores ? '#dc2626' : '#d97706';
  const iconName: keyof typeof Ionicons.glyphMap = hayErrores ? 'alert-circle' : 'warning-outline';

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => router.push('/diagnosticos-importacion')}
      style={[styles.diagChip, { borderColor: barColor }]}
    >
      <Ionicons name={iconName} size={13} color={barColor} />
      <ThemedText style={[styles.diagChipText, { color: barColor }]}>
        Irregularidades detectadas.
      </ThemedText>
      <Ionicons name="chevron-forward" size={12} color={barColor} />
    </TouchableOpacity>
  );
}

function ContextStat({
  color,
  icon,
  valor,
  label,
}: {
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
  valor: number;
  label: string;
}) {
  const muted = useThemeColor({}, 'icon');
  const text = useThemeColor({}, 'text');
  return (
    <View style={styles.contextStat}>
      <View style={[styles.contextStatIcon, { backgroundColor: `${color}15` }]}>
        <Ionicons name={icon} size={13} color={color} />
      </View>
      <ThemedText style={[styles.contextStatValue, { color: text }]}>{valor}</ThemedText>
      <ThemedText style={[styles.contextStatLabel, { color: muted }]}>{label}</ThemedText>
    </View>
  );
}

function BloqueHeader({
  icon,
  color,
  titulo,
  count,
  textColor,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  titulo: string;
  count: number;
  textColor: string;
}) {
  return (
    <View style={styles.bloqueHeader}>
      <Ionicons name={icon} size={13} color={color} />
      <ThemedText style={[styles.bloqueTitulo, { color: textColor }]}>{titulo}</ThemedText>
      <View style={[styles.bloqueCount, { backgroundColor: `${color}20` }]}>
        <ThemedText style={[styles.bloqueCountText, { color }]}>{count}</ThemedText>
      </View>
    </View>
  );
}

function Input({
  label,
  placeholder,
  value,
  onChangeText,
  keyboardType,
  background,
  borderColor,
  textColor,
  mutedText,
  icon,
  primaryColor,
  flex,
  width,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (v: string) => void;
  keyboardType?: 'default' | 'number-pad';
  background: string;
  borderColor: string;
  textColor: string;
  mutedText: string;
  icon: keyof typeof Ionicons.glyphMap;
  primaryColor: string;
  flex?: number;
  width?: number;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.inputBlock, flex ? { flex } : undefined, width ? { width } : undefined]}>
      <ThemedText style={[styles.inputLabel, { color: mutedText }]}>{label}</ThemedText>
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: background,
            borderColor: focused ? primaryColor : borderColor,
            borderWidth: focused ? 1.5 : 1,
          },
        ]}
      >
        <Ionicons name={icon} size={14} color={focused ? primaryColor : mutedText} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={mutedText}
          keyboardType={keyboardType ?? 'default'}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: textColor }]}
        />
      </View>
    </View>
  );
}

function ConfirmarDesvincularCotizacionModal({
  visible,
  procesando,
  onClose,
  onConfirm,
  cardBg,
  borderColor,
  textColor,
  mutedText,
}: {
  visible: boolean;
  procesando: boolean;
  onClose: () => void;
  onConfirm: () => void;
  cardBg: string;
  borderColor: string;
  textColor: string;
  mutedText: string;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable
          style={[styles.modalCard, { backgroundColor: cardBg, borderColor }, shadowStyle('md')]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.modalHeader}>
            <View style={[styles.modalIcon, { backgroundColor: '#fef2f2' }]}>
              <Ionicons name="unlink-outline" size={22} color={COLORS.danger} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                Desvincular cotización
              </ThemedText>
              <ThemedText style={[styles.modalSub, { color: mutedText }]}>
                Esta acción no se puede deshacer
              </ThemedText>
            </View>
          </View>
          <ThemedText style={[styles.modalAlertText, { color: mutedText, marginBottom: 18 }]}>
            La cotización dejará de estar asociada a este borrador. El pedido registrado permanece
            en el sistema.
          </ThemedText>
          <View style={styles.modalConfirmActions}>
            <Pressable
              style={[styles.modalConfirmBtnGhost, { borderColor }]}
              onPress={onClose}
              disabled={procesando}
            >
              <ThemedText style={{ color: mutedText, fontWeight: '600' }}>Cancelar</ThemedText>
            </Pressable>
            <Pressable
              style={[styles.modalConfirmBtnDanger, procesando && { opacity: 0.65 }]}
              onPress={onConfirm}
              disabled={procesando}
            >
              {procesando ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <ThemedText style={{ color: '#fff', fontWeight: '700' }}>Desvincular</ThemedText>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}


/* -------------------------------------------------------------------------- */
/* Styles                                                                     */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  empresaEtiquetaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
  },
  empresaEtiquetaText: {
    fontSize: 11,
    fontWeight: '500',
  },

  /* Stepper */
  stepperWrap: {
    paddingTop: 6,
    paddingBottom: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    marginBottom: 4,
  },
  stepper: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  stepperColumnsRow: {
    flexDirection: 'row',
    width: '100%',
    position: 'relative',
  },
  stepperLinesBackdrop: {
    position: 'absolute',
    left: '16.666%',
    right: '16.666%',
    top: 13,
    height: 2,
    flexDirection: 'row',
    zIndex: 0,
  },
  stepperLineSegment: {
    flex: 1,
    height: 2,
    borderRadius: 1,
  },
  stepperCol: {
    flex: 1,
    alignItems: 'center',
    minWidth: 0,
    paddingHorizontal: 2,
    zIndex: 1,
  },
  stepperDotPressable: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  stepperDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.15,
    width: '100%',
  },
  stepperSub: {
    fontSize: 10.5,
    marginTop: 2,
    textAlign: 'center',
    width: '100%',
    opacity: 0.88,
  },

  /* Container */
  container: { paddingTop: 4, paddingBottom: 20 },
  containerDesktop: { maxWidth: 1000, width: '100%', alignSelf: 'center' },

  section: { gap: 12 },

  /* Import loading */
  importLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  importLoadingText: { fontSize: 13, fontWeight: '600' },

  /* Hero */
  heroCard: {
    flexDirection: 'row',
    gap: 14,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { fontSize: 16.5, fontWeight: '700' },
  heroSub: { fontSize: 12.5, lineHeight: 17, marginTop: 3 },

  /* Empty */
  emptyCard: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 14, fontWeight: '700' },
  emptySub: { fontSize: 12.5, textAlign: 'center', maxWidth: 320 },

  /* Loader */
  loaderBlock: { paddingVertical: 32, alignItems: 'center' },

  /* Sede — panel unificado */
  sedePanelCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  sedePanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderBottomWidth: 1,
  },
  sedePanelBody: {
    padding: 14,
    gap: 10,
  },

  /* Sede — opciones */
  sedeGrid: { gap: 10 },
  sedeGridDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  sedeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 14,
    minWidth: 280,
    flexGrow: 1,
    flexBasis: '45%',
  },
  sedeBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sedeNombre: { fontSize: 15, fontWeight: '700' },
  sedeDirRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  sedeDir: { fontSize: 12, flex: 1, minWidth: 0 },
  sedeSelTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  sedeSelTagText: { fontSize: 10, color: '#1f2937', fontWeight: '700' },
  sedePreparandoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  sedePreparandoText: { fontSize: 13, fontWeight: '600', flex: 1 },

  reniecValidandoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  reniecValidandoText: { fontSize: 13, fontWeight: '600', flex: 1 },

  /* Sede context (paso 2 — solo lectura) */
  sedeContextStrip: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 16,
  },
  sedeContextAccent: { width: 4, alignSelf: 'stretch' },
  sedeContextBody: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  sedeContextMain: { gap: 4 },
  sedeContextEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  sedeContextNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sedeContextName: { fontSize: 15, fontWeight: '700', flex: 1 },
  sedeContextAddress: { fontSize: 12, marginLeft: 21 },
  sedeContextStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contextStat: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  contextStatIcon: {
    width: 22,
    height: 22,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextStatValue: { fontSize: 14, fontWeight: '800' },
  contextStatLabel: { fontSize: 11.5 },

  diagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 0,
  },
  diagChipText: { fontSize: 12.5, fontWeight: '600' },
  diagFloating: {
    position: 'absolute',
    bottom: 80,
    right: 16,
    zIndex: 50,
  },

  pacientesListSection: { marginTop: 20, gap: 14 },
  pacientesListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pacientesListDivider: { flex: 1, height: StyleSheet.hairlineWidth },
  pacientesListTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },

  /* Form */
  formCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 16,
  },
  formCardAction: { marginBottom: 4 },
  formCardHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  formCardHeadCollapsed: { marginBottom: 0 },
  formCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formCardTitle: { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.2 },
  formCardHint: { fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  formCardChevron: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formBody: { gap: 14 },
  formRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'flex-start',
  },
  formOptionalBlock: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 12,
  },
  formOptionalHead: { gap: 2 },
  formOptionalTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  formOptionalHint: { fontSize: 11.5, lineHeight: 15 },
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  inputBlock: { flexGrow: 1, flexBasis: 140, minWidth: 0 },
  inputLabel: { fontSize: 11, fontWeight: '700', marginBottom: 5, letterSpacing: 0.3 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 11,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  input: { flex: 1, fontSize: 14, paddingVertical: 9, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) } as any,
  sexoFieldBlock: { flex: 1, minWidth: 200 },
  sexoDraftRow: { marginTop: 12, gap: 8 },
  sexoDraftLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.2 },
  sexoDraftChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  sexoDraftChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
    minHeight: 42,
  },
  sexoDraftChipTxt: { fontSize: 12.5, fontWeight: '700' },

  /* Paciente card */
  pacienteCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  pacienteHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  pacienteAvatar: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pacienteAvatarText: { fontSize: 13, fontWeight: '800' },
  pacienteNombre: { fontSize: 14.5, fontWeight: '700' },
  pacienteMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
  pacienteMeta: { fontSize: 11.5 },
  reniecEstadoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  reniecEstadoText: { fontSize: 10.5, fontWeight: '600' },
  pacienteHeadRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pacienteCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  pacienteCountText: { fontSize: 11, fontWeight: '700' },
  iconBtn: { padding: 4 },
  pacienteBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    gap: 12,
  },
  pacienteSubhead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pacienteSubheadMeta: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
    minWidth: 0,
  },
  pacienteSubheadEmpty: { fontSize: 11.5, fontStyle: 'italic' },
  pacienteInfoChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: '100%',
  },
  pacienteInfoChipTxt: { fontSize: 11, fontWeight: '600' },
  editarDatosBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    flexShrink: 0,
  },
  editarDatosBtnTxt: { fontSize: 12, fontWeight: '700' },
  datosPacienteEditor: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  editField: { minWidth: 0 },
  datosPacienteActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  datosPacienteBtnGhost: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  datosPacienteBtnGhostTxt: { fontSize: 12.5, fontWeight: '700' },
  datosPacienteBtnSave: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  datosPacienteBtnSaveTxt: { color: '#fff', fontSize: 12.5, fontWeight: '800' },
  fechaPacienteInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 10 : 9,
    fontSize: 13,
    fontWeight: '600',
  },
  perfilesSeccion: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 10,
  },
  perfilesSeccionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  perfilesSeccionTitulo: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  perfilesSeccionHelp: { fontSize: 11.5, lineHeight: 15, marginTop: 2 },
  addPerfilFab: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  perfilesLista: { gap: 10 },
  perfilAsignadoCard: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  perfilAsignadoHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  perfilAsignadoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  perfilAsignadoTitle: { fontSize: 14.5, fontWeight: '700', lineHeight: 19, flexShrink: 1 },
  perfilAsignadoMeta: { fontSize: 11.5, fontWeight: '600' },
  perfilCondTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  perfilCondTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
    maxWidth: '100%',
  },
  perfilCondTagTxt: { fontSize: 10.5, fontWeight: '800' },
  perfilTipoBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  perfilTipoBadgeTxt: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  perfilIconBtnQuiet: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perfilAsignadoSubheader: {
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },

  bloque: { gap: 6 },
  bloqueHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bloqueTitulo: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  bloqueCount: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999 },
  bloqueCountText: { fontSize: 11, fontWeight: '800' },

  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  perfilChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  perfilChipText: { fontSize: 12, fontWeight: '700' },
  perfilChipBadge: {
    backgroundColor: COLORS.perfilText,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  perfilChipBadgeText: { fontSize: 9.5, color: 'white', fontWeight: '800', letterSpacing: 0.3 },
  condicionesRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  condicionesLabel: { fontSize: 11, fontWeight: '700' },
  condicionesChips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignItems: 'center' },
  condicionChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  condicionChipTxt: { fontSize: 10, fontWeight: '800' },
  condicionesEmpty: { fontSize: 11, fontWeight: '600' },
  examChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  examChipText: { fontSize: 12, fontWeight: '600' },
  chipCloseBtn: { marginLeft: 2, padding: 1 },

  sinExamenes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  sinExamenesText: { fontSize: 12 },

  paso3Section: { paddingTop: 8, paddingBottom: 24 },
  paso3Card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
    gap: 16,
    maxWidth: 520,
    alignSelf: 'center',
    width: '100%',
  },
  paso3IconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  paso3Title: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  paso3Option: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  paso3OptionPressable: {
    ...(Platform.OS === 'web' ? { cursor: 'pointer' as const } : {}),
  },
  paso3OptionChevron: { flexShrink: 0, opacity: 0.85 },
  paso3OptionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  paso3OptionBody: { flex: 1, gap: 4 },
  paso3OptionLabel: { fontSize: 15, fontWeight: '700' },
  paso3OptionalTag: { fontSize: 13, fontWeight: '600' },
  paso3OptionHint: { fontSize: 13, lineHeight: 19 },
  paso3VinculadoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 4,
    width: '100%',
  },
  paso3VinculadoBannerText: { fontSize: 13, fontWeight: '700' },
  paso3DesvincularBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    width: '100%',
  },
  paso3DesvincularBtnText: { fontSize: 13, fontWeight: '700', color: '#dc2626' },

  /* Cotización */
  cotResumen: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  cotResumenHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  cotResumenIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cotResumenTitle: { fontSize: 15, fontWeight: '700' },
  cotResumenSub: { fontSize: 12, marginTop: 2 },
  cotResumenStats: { flexDirection: 'row', gap: 8 },
  cotStatCell: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 10,
    alignItems: 'center',
  },
  cotStatNum: { fontSize: 18, fontWeight: '800' },
  cotStatLabel: { fontSize: 11, marginTop: 2, fontWeight: '600' },

  cotCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cotHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
  },
  cotBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cotTitulo: { fontSize: 14, fontWeight: '700' },
  cotEmoTag: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  cotEmoTagText: { fontSize: 9.5, color: 'white', fontWeight: '800', letterSpacing: 0.3 },
  cotSub: { fontSize: 11.5, fontWeight: '600' },
  cotSubtotal: { fontSize: 14, fontWeight: '800' },
  cotLinea: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cotLineaNombre: { fontSize: 13, fontWeight: '600' },
  cotLineaUnit: { fontSize: 11, marginTop: 1 },
  cotLineaRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cantPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
  cantPillText: { fontSize: 11.5, fontWeight: '800' },
  cotLineaPrecio: { fontSize: 13.5, fontWeight: '800', minWidth: 78, textAlign: 'right' },
  resumenOrigenMeta: { fontSize: 11, marginTop: 3, opacity: 0.75 },
  armarCotCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  armarCotHint: { flex: 1, fontSize: 12.5, lineHeight: 18 },
  btnArmarCotInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 4,
  },

  totalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 18,
    borderRadius: 14,
    marginTop: 4,
  },
  totalLabel: { fontSize: 14, color: 'rgba(255,255,255,0.9)', fontWeight: '700' },
  totalSub: { fontSize: 11.5, color: 'rgba(255,255,255,0.7)', marginTop: 2 },
  totalValor: { fontSize: 24, fontWeight: '800', color: 'white' },

  /* Buttons */
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  btnPrimaryText: { color: 'white', fontWeight: '800', fontSize: 14, letterSpacing: -0.1 },
  btnPrimaryLg: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    paddingHorizontal: 22,
    borderRadius: 12,
    minHeight: 46,
  },
  btnPrimaryLgText: { color: 'white', fontWeight: '700', fontSize: 14.5 },
  footerCtaRow: { gap: 8, flex: 1, minWidth: 0 },
  btnFooterMain: { width: '100%' },
  btnSecondaryLg: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    width: '100%',
  },
  btnSecondaryLgText: { fontSize: 14, fontWeight: '700' },

  /* Footer */
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 12,
    borderTopWidth: 1,
    flexWrap: 'wrap',
  },
  footerStats: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 200, flexWrap: 'wrap' },
  footerStat: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  footerStatIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerStatLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  footerStatValue: { fontSize: 13.5 },
  footerDivider: { width: 1, height: 26 },

  /* Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  modalIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  modalSub: { fontSize: 12.5, marginTop: 2 },
  modalAlertText: { flex: 1, fontSize: 12.5, lineHeight: 17 },
  modalConfirmActions: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  modalConfirmBtnGhost: {
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1,
  },
  modalConfirmBtnDanger: {
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 10,
    backgroundColor: '#dc2626',
    minWidth: 120,
    alignItems: 'center',
  },
});
