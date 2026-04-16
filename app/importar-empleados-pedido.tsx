import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';
import { router } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import { useVentasContext } from '@/contexts/VentasContext';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useThemeColor } from '@/hooks/use-theme-color';
import { contentPaddingWeb } from '@/constants/layout';
import {
  CAMPO_MAPEO_OPCIONES,
  crearVistaPreviaImportacion,
  parseEmpleadosFile,
  pareceDni,
  validarMapeoParaImportacion,
  normalizarParaComparacion,
  claveDniParaDedupImport,
  type CampoMapeo,
  type ResultadoParseoEmpleados,
  type VistaPreviaImportacion,
} from '@/utils/parseEmpleadosFile';

import {
  diagnosticosDesdeResultadoParseo,
  diagnosticosDesdeReniecDniNoCoincide,
  diagnosticosPerfilesEmoNoEnCatalogo,
  diagnosticosPerfilSinExamenesParaTipoEmoEnImportacion,
  type DiagnosticoImportacion,
} from '@/utils/diagnosticosImportacion';
import { useReniec } from '@/hooks/useReniec';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import { takeImportacionHandoffContenido } from '@/utils/importacionHandoff';
import { normalizePdfTextoEmbebidoParaImportacion } from '@/utils/pdfTextoEmbebido';

const IMPORT_SHELL_MAX = 1280;

/** En web, `Alert.alert` a veces no muestra nada; `window.alert` sí. */
function alertImportacion(titulo: string, mensaje: string) {
  if (Platform.OS === 'web') {
    window.alert(`${titulo}\n\n${mensaje}`);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

function truncar(s: string, max: number) {
  const t = (s || '').trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

type VistaOk = Extract<VistaPreviaImportacion, { ok: true }>;

export default function ImportarEmpleadosPedidoScreen() {
  const insets = useSafeAreaInsets();
  const isDesktop = useIsDesktop();

  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderMuted = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceAlt = useThemeColor({ light: '#f8fafc', dark: '#0f172a' }, 'surfaceAlt');
  const textColor = useThemeColor({}, 'text');

  const {
    datosImportadosPendientes,
    setDatosImportadosPendientes,
    setResultadoImportacionPendiente,
    diagnosticosImportacion,
    setDiagnosticosImportacion,
    setIgnorarErroresImportacion,
    setValidarReniecAlAplicarImportacion,
    validarReniecImportacionBloqueado,
    activarBloqueoValidarReniecImportacion,
    reiniciarReniecImportacionParaNuevoArchivo,
  } = useVentasContext();

  const diagnosticosRef = useRef<DiagnosticoImportacion[]>(diagnosticosImportacion);
  useEffect(() => {
    diagnosticosRef.current = diagnosticosImportacion;
  }, [diagnosticosImportacion]);

  const { validarDni } = useReniec();
  const { listarPerfiles, listarPerfilesFiltrados } = useEmoPerfiles();

  const [contenido, setContenido] = useState<string | null>(null);
  /** Una sola pasada por `normalizePdfTextoEmbebidoParaImportacion`: misma base para vista previa y parseo (PDF EMO / Hochschild). */
  const contenidoParaImport = useMemo(() => {
    if (!contenido?.trim()) return null;
    return normalizePdfTextoEmbebidoParaImportacion(contenido.replace(/^\uFEFF/, '').trim());
  }, [contenido]);
  const [vista, setVista] = useState<VistaOk | null>(null);
  const [errorPreview, setErrorPreview] = useState<string | null>(null);
  const [mapeo, setMapeo] = useState<Record<number, CampoMapeo>>({});
  const [columnaPicker, setColumnaPicker] = useState<number | null>(null);
  const [errorValidacion, setErrorValidacion] = useState<string | null>(null);
  const [analizandoArchivo, setAnalizandoArchivo] = useState(false);
  const [validacionEjecutada, setValidacionEjecutada] = useState(false);
  const [mostrarBannerErrores, setMostrarBannerErrores] = useState(false);
  const [autoAnalisisIniciado, setAutoAnalisisIniciado] = useState(false);
  const autoAnalisisHechoRef = useRef(false);
  const [popupContinuarConErroresVisible, setPopupContinuarConErroresVisible] = useState(false);
  const [modalAdvertenciaReniecVisible, setModalAdvertenciaReniecVisible] = useState(false);
  /** Opcional: consulta RENIEC (más lenta con muchas filas). Por defecto desactivada para acelerar el análisis. */
  const [validarConReniec, setValidarConReniec] = useState(false);
  const validarConReniecRef = useRef(false);
  const [analisisIncluyeReniec, setAnalisisIncluyeReniec] = useState(false);

  const ultimoResultadoRef = useRef<ResultadoParseoEmpleados | null>(null);
  const reniecCacheRef = useRef<
    Map<string, Awaited<ReturnType<typeof validarDni>> & { nombreCompletoReniec?: string }>
  >(new Map());
  const reniecIncrementalRunIdRef = useRef(0);
  const reniecIncrementalBusyRef = useRef(false);
  const validacionEjecutadaRef = useRef(false);
  const bloqueadoReniecRef = useRef(validarReniecImportacionBloqueado);
  useEffect(() => {
    bloqueadoReniecRef.current = validarReniecImportacionBloqueado;
  }, [validarReniecImportacionBloqueado]);

  useEffect(() => {
    validarConReniecRef.current = validarConReniec;
  }, [validarConReniec]);

  useEffect(() => {
    validacionEjecutadaRef.current = validacionEjecutada;
  }, [validacionEjecutada]);

  useFocusEffect(
    useCallback(() => {
      if (validarReniecImportacionBloqueado) {
        setValidarConReniec(true);
      } else {
        setValidarConReniec(false);
      }
    }, [validarReniecImportacionBloqueado])
  );

  /** Handoff síncrono (ver `importacionHandoff.ts`): no depende del commit del contexto. */
  useFocusEffect(
    useCallback(() => {
      const h = takeImportacionHandoffContenido();
      if (h) {
        setContenido(h);
        setDatosImportadosPendientes(null);
      }
    }, [setDatosImportadosPendientes])
  );

  useEffect(() => {
    if (!datosImportadosPendientes) return;
    setContenido(datosImportadosPendientes);
    setDatosImportadosPendientes(null);
  }, [datosImportadosPendientes, setDatosImportadosPendientes]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (contenido === null && !datosImportadosPendientes) {
        router.replace('/(tabs)/cliente-pacientes');
      }
    }, 600);
    return () => clearTimeout(t);
  }, [contenido, datosImportadosPendientes]);

  useEffect(() => {
    if (!contenidoParaImport?.trim()) {
      reiniciarReniecImportacionParaNuevoArchivo();
      setValidarConReniec(false);
      setVista(null);
      setErrorPreview(null);
      setValidacionEjecutada(false);
      setMostrarBannerErrores(false);
      setDiagnosticosImportacion([]);
      ultimoResultadoRef.current = null;
      reniecCacheRef.current.clear();
      autoAnalisisHechoRef.current = false;
      setAutoAnalisisIniciado(false);
      return;
    }
    reiniciarReniecImportacionParaNuevoArchivo();
    const preview = crearVistaPreviaImportacion(contenidoParaImport, {
      contenidoPdfYaNormalizado: true,
    });
    if (!preview.ok) {
      setValidarConReniec(false);
      setVista(null);
      setErrorPreview(preview.mensaje);
      setMapeo({});
      setValidacionEjecutada(false);
      setMostrarBannerErrores(false);
      setDiagnosticosImportacion([]);
      ultimoResultadoRef.current = null;
      reniecCacheRef.current.clear();
      autoAnalisisHechoRef.current = false;
      setAutoAnalisisIniciado(false);
      return;
    }
    setErrorPreview(null);
    setVista(preview);
    setValidacionEjecutada(false);
    setMostrarBannerErrores(false);
    setValidarConReniec(false);
    setDiagnosticosImportacion([]);
    ultimoResultadoRef.current = null;
    reniecCacheRef.current.clear();
    autoAnalisisHechoRef.current = false;
    setAutoAnalisisIniciado(false);
    const init: Record<number, CampoMapeo> = {};
    preview.encabezados.forEach((_, j) => {
      init[j] = preview.sugerencias[j] ?? 'ignorar';
    });
    setMapeo(init);
    setErrorValidacion(null);
  }, [contenidoParaImport, reiniciarReniecImportacionParaNuevoArchivo, setDiagnosticosImportacion]);

  const labelFor = useCallback(
    (c: CampoMapeo) => CAMPO_MAPEO_OPCIONES.find((o) => o.value === c)?.label ?? c,
    []
  );

  const lineasConTexto = useMemo(() => {
    if (!contenidoParaImport) return 0;
    return contenidoParaImport.split(/\r?\n/).filter((l) => l.trim()).length;
  }, [contenidoParaImport]);

  const dniColIndex = useMemo(() => {
    if (!vista) return -1;
    for (let j = 0; j < vista.encabezados.length; j++) {
      if (mapeo[j] === 'dni') return j;
    }
    return -1;
  }, [vista, mapeo]);

  /** Cantidad de documentos distintos en las filas de muestra (misma lógica que al importar: sin duplicados). */
  const dniUnicosEnMuestra = useMemo(() => {
    if (!vista) return 0;
    const seen = new Set<string>();
    if (dniColIndex >= 0) {
      for (const row of vista.muestras) {
        const cell = row[dniColIndex] ?? '';
        if (!pareceDni(cell)) continue;
        const k = claveDniParaDedupImport(cell);
        if (k) seen.add(k);
      }
    } else {
      for (const row of vista.muestras) {
        for (const cell of row) {
          if (!pareceDni(cell)) continue;
          const k = claveDniParaDedupImport(cell);
          if (k) seen.add(k);
        }
      }
    }
    return seen.size;
  }, [vista, dniColIndex]);

  const handleVolver = useCallback(() => {
    if (contenido) setDatosImportadosPendientes(contenido);
    router.back();
  }, [contenido, setDatosImportadosPendientes]);

  /** Solo consulta RENIEC para DNI aún no cacheados; fusiona diagnósticos sin re-parsear el archivo. */
  const ejecutarReniecIncremental = useCallback(async (): Promise<boolean> => {
    const resultado = ultimoResultadoRef.current;
    if (!resultado?.empleados?.length) return false;
    if (reniecIncrementalBusyRef.current) return false;

    const runId = (reniecIncrementalRunIdRef.current += 1);
    reniecIncrementalBusyRef.current = true;
    setAnalisisIncluyeReniec(true);
    setAnalizandoArchivo(true);

    const digitOnly = (s: string) => String(s || '').replace(/[^\d]/g, '');
    const normalizarNombreParaReniec = (s: string) =>
      normalizarParaComparacion(s.replace(/[^\wáéíóúñÁÉÍÓÚÑ\s]/g, ' '));
    const tokensDe = (s: string) => normalizarNombreParaReniec(s).split(' ').filter(Boolean);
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

    try {
      const cache = reniecCacheRef.current;
      const validosSet = new Set<string>();
      for (const emp of resultado.empleados) {
        const dniOriginal = String(emp.dni || '').trim();
        const dniDig = digitOnly(dniOriginal);
        if (!dniOriginal) continue;
        if (dniDig.length === 8) validosSet.add(dniDig);
      }
      const dnisPendientes = Array.from(validosSet).filter((d) => !cache.has(d));

      if (dnisPendientes.length > 0) {
        const limit = Math.min(6, Math.max(1, dnisPendientes.length));
        let cursor = 0;
        const worker = async () => {
          while (cursor < dnisPendientes.length) {
            if (reniecIncrementalRunIdRef.current !== runId) return;
            const idx = cursor++;
            const dni = dnisPendientes[idx];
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
              cache.set(dni, {
                ok: false,
                reniec: null,
                error: e instanceof Error ? e.message : String(e),
              });
            }
          }
        };
        await Promise.all(new Array(limit).fill(0).map(() => worker()));
      }

      if (reniecIncrementalRunIdRef.current !== runId) return false;

      const mismatches: Array<{
        dni: string;
        nombreArchivo: string;
        nombreReniec: string;
        codigoVerificacion?: string | null;
        okReniec: boolean;
        motivo?: 'formato_dni' | 'reniec_sin_respuesta' | 'nombre_no_coincide';
      }> = [];

      for (const emp of resultado.empleados) {
        const dniOriginal = String(emp.dni || '').trim();
        const dniDig = digitOnly(dniOriginal);
        if (!dniOriginal) continue;
        if (dniDig.length !== 8) {
          mismatches.push({
            dni: dniDig || dniOriginal,
            nombreArchivo: emp.nombre_completo,
            nombreReniec: '—',
            codigoVerificacion: null,
            okReniec: false,
            motivo: 'formato_dni',
          });
          continue;
        }
        const ren = cache.get(dniDig);
        const reniecNombre = ren?.nombreCompletoReniec || '';

        if (!ren?.ok || !reniecNombre) {
          mismatches.push({
            dni: dniDig,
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
            dni: dniDig,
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

      const prev = diagnosticosRef.current;
      const rest = prev.filter((d) => d.categoria !== 'reniec_dni_no_coincide');
      const next = [...rest, ...reniecDiags];
      diagnosticosRef.current = next;
      setDiagnosticosImportacion(next);
      const tieneError = next.some((d) => d.severidad === 'error');
      setMostrarBannerErrores(tieneError);
      return tieneError;
    } finally {
      reniecIncrementalBusyRef.current = false;
      setAnalizandoArchivo(false);
      setAnalisisIncluyeReniec(false);
    }
  }, [setDiagnosticosImportacion, validarDni]);

  const handleImportar = useCallback(async () => {
    if (!contenidoParaImport || !vista) return;
    if (analizandoArchivo) {
      alertImportacion('Espere', 'El análisis anterior sigue en curso. Espere unos segundos o recargue la página.');
      return;
    }
    setErrorValidacion(null);
    setIgnorarErroresImportacion(false);

    const err = validarMapeoParaImportacion(mapeo, vista.encabezados.length);
    if (err) {
      setErrorValidacion(err);
      alertImportacion('Revisar mapeo', err);
      return;
    }

    const resultado = parseEmpleadosFile(contenidoParaImport, {
      mapeoPorColumna: mapeo,
      filaEncabezadoEnLineasNoVacias: vista.filaEncabezadoEnLineasNoVacias,
      fusionarEncabezadoConSiguiente: vista.fusionarEncabezadoConSiguiente,
      encabezadosVistaPrevia: vista.encabezados,
      colIndicesOrdenVistaPrevia: vista.colIndicesOrden ?? null,
      contenidoPdfYaNormalizado: true,
    });

    if (resultado.empleados.length === 0) {
      const msg =
        resultado.mensajes.join(' ') ||
        'No se pudieron obtener filas de empleados con el mapeo actual. Ajuste las columnas e intente de nuevo.';
      setErrorValidacion(msg);
      alertImportacion('Sin filas válidas', msg);
      return;
    }

    reniecCacheRef.current.clear();
    ultimoResultadoRef.current = resultado;
    setAnalisisIncluyeReniec(false);
    setAnalizandoArchivo(true);
    let ejecutoReniecEnTry = false;
    let huboErroresParser = false;
    try {
      const baseDiags = diagnosticosDesdeResultadoParseo(resultado);
      let catalogoPerfilDiags: DiagnosticoImportacion[] = [];
      let sinMapaTipoEmoDiags: DiagnosticoImportacion[] = [];
      try {
        const perfilesBd = await listarPerfiles();
        catalogoPerfilDiags = diagnosticosPerfilesEmoNoEnCatalogo(resultado, perfilesBd);
        sinMapaTipoEmoDiags = await diagnosticosPerfilSinExamenesParaTipoEmoEnImportacion(
          resultado,
          perfilesBd,
          listarPerfilesFiltrados
        );
      } catch {
        // Sin sesión o red: se omite la comprobación del catálogo; no bloquea la importación.
      }
      const allDiags: DiagnosticoImportacion[] = [...baseDiags, ...catalogoPerfilDiags, ...sinMapaTipoEmoDiags];

      setDiagnosticosImportacion(allDiags);
      diagnosticosRef.current = allDiags;
      setResultadoImportacionPendiente(resultado);

      const tieneErrores = allDiags.some((d) => d.severidad === 'error');
      huboErroresParser = tieneErrores;
      if (tieneErrores) {
        setValidacionEjecutada(true);
        setMostrarBannerErrores(true);
      } else {
        if (validarConReniecRef.current) {
          ejecutoReniecEnTry = true;
          const errTrasReniec = await ejecutarReniecIncremental();
          if (errTrasReniec) {
            huboErroresParser = true;
            setValidacionEjecutada(true);
            setMostrarBannerErrores(true);
          } else {
            setValidacionEjecutada(true);
            setMostrarBannerErrores(false);
            setValidarReniecAlAplicarImportacion(
              bloqueadoReniecRef.current || validarConReniecRef.current
            );
            // Quedarse en «Revisar importación»; el usuario continúa al pedido con el botón del pie.
          }
        } else {
          setValidacionEjecutada(true);
          setMostrarBannerErrores(false);
          setValidarReniecAlAplicarImportacion(
            bloqueadoReniecRef.current || validarConReniecRef.current
          );
          // Igual: no saltar a editar-pedido hasta que el usuario pulse «Continuar al pedido».
        }
      }
    } finally {
      setAnalizandoArchivo(false);
      if (
        (bloqueadoReniecRef.current || validarConReniecRef.current) &&
        ultimoResultadoRef.current &&
        huboErroresParser &&
        !ejecutoReniecEnTry
      ) {
        queueMicrotask(() => void ejecutarReniecIncremental());
      }
    }
  }, [
    contenidoParaImport,
    vista,
    mapeo,
    analizandoArchivo,
    setResultadoImportacionPendiente,
    setDiagnosticosImportacion,
    setIgnorarErroresImportacion,
    setValidarReniecAlAplicarImportacion,
    ejecutarReniecIncremental,
    listarPerfiles,
    listarPerfilesFiltrados,
  ]);

  // Auto-ejecuta la validación apenas ya existe vista + mapeo inicial,
  // para que el banner de errores aparezca antes de cualquier click (sin RENIEC; eso es aparte).
  useEffect(() => {
    if (!contenidoParaImport || !vista) return;
    if (!Object.keys(mapeo).length) return;
    if (autoAnalisisHechoRef.current) return;

    const t = setTimeout(() => {
      if (autoAnalisisHechoRef.current) return;
      autoAnalisisHechoRef.current = true;
      setAutoAnalisisIniciado(true);
      void handleImportar();
    }, 0);
    return () => clearTimeout(t);
  }, [contenidoParaImport, vista, mapeo, handleImportar]);

  const renderCeldaPreview = (text: string, colIdx: number) => {
    const esDni = dniColIndex === colIdx && pareceDni(text);
    return (
      <ThemedText
        key={colIdx}
        style={[styles.celdaPreview, esDni && { color: primaryColor, fontWeight: '700' }]}
        numberOfLines={1}
      >
        {truncar(text, 40)}
      </ThemedText>
    );
  };

  const renderFilaTabla = useCallback(
    ({ item, index }: { item: string[]; index: number }) => {
      if (!vista) return null;
      return (
        <View
          style={[
            styles.filaTabla,
            {
              borderBottomColor: borderMuted + '99',
              backgroundColor: index % 2 === 0 ? cardBackground : surfaceAlt,
            },
          ]}
        >
          {vista.encabezados.map((_, j) => renderCeldaPreview(item[j] ?? '', j))}
        </View>
      );
    },
    [vista, borderMuted, cardBackground, surfaceAlt, dniColIndex, primaryColor]
  );

  const renderMapeoBloque = () => {
    if (!vista) return null;
    return (
      <View style={[styles.cardBlock, { borderColor: primaryColor + '22', backgroundColor: cardBackground }]}>
        <View style={styles.cardTitleRow}>
          <Ionicons name="swap-horizontal-outline" size={22} color={primaryColor} />
          <ThemedText style={styles.cardTitle}>Mapeo de columnas</ThemedText>
        </View>
        <ThemedText style={[styles.cardHint, { color: mutedText }]}>
          Toque cada fila para asignar qué representa la columna en su archivo.
        </ThemedText>
        {vista.encabezados.map((header, j) => {
          return (
            <View key={j} style={[styles.rowMapeo, { borderBottomColor: primaryColor + '14' }]}>
              <View style={styles.rowMapeoText}>
                <ThemedText style={styles.colHeader}>{truncar(header || `Columna ${j + 1}`, 48)}</ThemedText>
              </View>
              <TouchableOpacity
                style={[styles.pickerBtn, { borderColor: primaryColor + '45' }]}
                onPress={() => setColumnaPicker(j)}
                activeOpacity={0.7}
              >
                <ThemedText style={styles.pickerBtnText} numberOfLines={2}>
                  {labelFor(mapeo[j] ?? 'ignorar')}
                </ThemedText>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
    );
  };

  const bloqueIntroInformacion = () => (
    <View style={[styles.introInfoCard, { borderColor: primaryColor + '24', backgroundColor: cardBackground }]}>
      <View style={styles.introInfoTitleRow}>
        <Ionicons name="information-circle-outline" size={22} color={primaryColor} />
        <ThemedText style={[styles.introInfoTitle, { color: textColor }]}>Información</ThemedText>
      </View>
      <ThemedText style={[styles.introInfoPara, { color: mutedText }]}>
        Confirme el mapeo de columnas y revise las primeras filas antes de cargar los pacientes en el pedido. El texto del
        archivo pasa primero por una normalización (PDF EMO / listados tipo tabla): la vista previa y la validación usan la
        misma tabla generada; perfiles con varias palabras o con número (p. ej. «prueba 1») y DNI pegados se corrigen al
        importar según las reglas del formato EMO.
      </ThemedText>
      <ThemedText style={[styles.introInfoPara, { color: mutedText }]}>
        Aquí se valida el archivo, el mapeo y el catálogo de perfiles y tipos EMO. Más adelante, en «Nuevo pedido»,
        indicará la sede del pedido; allí se terminarán de analizar los datos (precios por sede, exámenes activos para
        esa sede y el resto de validaciones que dependan de la sede).
      </ThemedText>
      <ThemedText style={[styles.introInfoParaLast, { color: mutedText }]}>
        La validación con RENIEC es opcional hasta que la active: tras confirmar el aviso, el interruptor queda encendido
        y no se puede apagar para este archivo; al subir un archivo nuevo vuelve a estar desactivado.
      </ThemedText>
    </View>
  );

  const resumenChipsYBanners = () => (
    <>
      {bloqueIntroInformacion()}
      <View
        style={[
          styles.resumenArchivoCard,
          { borderColor: primaryColor + '22', backgroundColor: cardBackground },
        ]}
      >
        <ThemedText style={[styles.resumenArchivoTitle, { color: mutedText }]}>Resumen del archivo</ThemedText>
        <View style={[styles.resumenArchivoGrid, !isDesktop && styles.resumenArchivoGridMobile]}>
          <View style={styles.resumenStatCell}>
            <ThemedText style={[styles.resumenStatValue, { color: primaryColor }]}>{lineasConTexto}</ThemedText>
            <ThemedText style={[styles.resumenStatLabel, { color: mutedText }]}>Líneas con texto</ThemedText>
          </View>
          {!isDesktop ? (
            <View style={[styles.resumenStatRuleH, { backgroundColor: borderMuted }]} />
          ) : (
            <View style={[styles.resumenStatRuleV, { backgroundColor: borderMuted }]} />
          )}
          <View style={styles.resumenStatCell}>
            <ThemedText style={[styles.resumenStatValue, { color: primaryColor }]}>
              {vista?.encabezados.length ?? '—'}
            </ThemedText>
            <ThemedText style={[styles.resumenStatLabel, { color: mutedText }]}>Columnas detectadas</ThemedText>
          </View>
          {!isDesktop ? (
            <View style={[styles.resumenStatRuleH, { backgroundColor: borderMuted }]} />
          ) : (
            <View style={[styles.resumenStatRuleV, { backgroundColor: borderMuted }]} />
          )}
          <View style={styles.resumenStatCell}>
            <ThemedText style={[styles.resumenStatValue, { color: primaryColor }]}>{dniUnicosEnMuestra}</ThemedText>
            <ThemedText style={[styles.resumenStatLabel, { color: mutedText }]}>DNI únicos en muestra</ThemedText>
            <ThemedText style={[styles.resumenStatHint, { color: mutedText }]}>
              {dniColIndex >= 0 ? 'Según la columna mapeada como DNI' : 'Conteo en todas las celdas de la muestra'}
            </ThemedText>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.reniecOptionCard,
          {
            borderColor: primaryColor + '28',
            backgroundColor: cardBackground,
            opacity: analizandoArchivo ? 0.55 : 1,
          },
        ]}
      >
        <View style={styles.reniecOptionRow}>
          <Switch
            value={validarConReniec || validarReniecImportacionBloqueado}
            onValueChange={(v) => {
              if (validarReniecImportacionBloqueado) return;
              if (!v) return;
              if (!validacionEjecutadaRef.current || !ultimoResultadoRef.current) {
                Alert.alert(
                  'Análisis pendiente',
                  'Espere a que termine el análisis del archivo antes de activar la validación con RENIEC.'
                );
                return;
              }
              setModalAdvertenciaReniecVisible(true);
            }}
            disabled={analizandoArchivo || validarReniecImportacionBloqueado}
            trackColor={{ false: borderMuted, true: primaryColor + '55' }}
            thumbColor={validarConReniec || validarReniecImportacionBloqueado ? primaryColor : '#f4f4f5'}
          />
          <View style={styles.reniecOptionTextWrap}>
            <ThemedText style={styles.reniecOptionTitle}>Validar DNI con RENIEC</ThemedText>
            {validarReniecImportacionBloqueado ? (
              <ThemedText style={[styles.reniecOptionHint, { color: mutedText }]}>
                Quedó activado para este archivo: no se puede desactivar hasta que suba un archivo nuevo.
              </ThemedText>
            ) : null}
          </View>
        </View>
      </View>

      {analizandoArchivo ? (
        <View
          style={[
            styles.bannerReniecError,
            { borderColor: '#93c5fd', backgroundColor: '#eff6ff' },
          ]}
        >
          <Ionicons name="hourglass" size={28} color="#2563eb" />
          <View style={styles.bannerReniecErrorText}>
            <ThemedText style={[styles.bannerReniecErrorTitle, { color: '#2563eb' }]}>
              Analizando archivo
            </ThemedText>
            <ThemedText style={styles.bannerReniecErrorBody}>
              {analisisIncluyeReniec
                ? 'Consultando RENIEC solo para los DNI pendientes; puede demorar según la cantidad.'
                : 'Validando filas del archivo (parseo y reglas del archivo, sin RENIEC).'}
            </ThemedText>
          </View>
        </View>
      ) : null}

      {mostrarBannerErrores &&
      diagnosticosImportacion.some((d) => d.severidad === 'error') ? (
        (() => {
          const errores = diagnosticosImportacion.filter((d) => d.severidad === 'error');
          const advertencias = diagnosticosImportacion.filter((d) => d.severidad === 'advertencia');
          const infos = diagnosticosImportacion.filter((d) => d.severidad === 'info');
          const errN = errores.length;
          const textoErrores =
            errN === 0 ? '' : errN === 1 ? '1 error detectado' : `${errN} errores detectados`;
          const extras: string[] = [];
          if (advertencias.length > 0) {
            extras.push(
              advertencias.length === 1 ? '1 advertencia' : `${advertencias.length} advertencias`
            );
          }
          if (infos.length > 0) {
            extras.push(infos.length === 1 ? '1 aviso del archivo' : `${infos.length} avisos del archivo`);
          }
          const cuerpoBanner =
            extras.length > 0
              ? `${textoErrores}. Además: ${extras.join(' y ')}. Revisa el detalle antes de continuar.`
              : `${textoErrores}. Revisa el detalle antes de continuar.`;
          return (
            <View
              style={[
                styles.bannerReniecError,
                { borderColor: '#b91c1c', backgroundColor: '#fef2f2' },
              ]}
            >
              <Ionicons name="alert-circle" size={28} color="#b91c1c" />
              <View style={styles.bannerReniecErrorText}>
                <ThemedText style={styles.bannerReniecErrorTitle}>Importación con errores</ThemedText>
                <ThemedText style={styles.bannerReniecErrorBody}>{cuerpoBanner}</ThemedText>
                <TouchableOpacity
                  style={[styles.bannerReniecErrorBtn, { backgroundColor: '#b91c1c' }]}
                  onPress={() => router.push('/diagnosticos-importacion')}
                >
                  <ThemedText style={styles.bannerReniecErrorBtnText}>Ver detalles</ThemedText>
                </TouchableOpacity>
              </View>
            </View>
          );
        })()
      ) : null}

      {validacionEjecutada &&
      !analizandoArchivo &&
      !diagnosticosImportacion.some((d) => d.severidad === 'error') ? (
        <View
          style={[
            styles.bannerReniecError,
            { borderColor: '#86efac', backgroundColor: '#f0fdf4' },
          ]}
        >
          <Ionicons name="checkmark-circle" size={28} color="#15803d" />
          <View style={styles.bannerReniecErrorText}>
            <ThemedText style={[styles.bannerReniecErrorTitle, { color: '#166534' }]}>
              Validación lista
            </ThemedText>
            <ThemedText style={[styles.bannerReniecErrorBody, { color: '#14532d' }]}>
              {diagnosticosImportacion.length > 0
                ? 'Revise el detalle de importación y validación (avisos informativos o advertencias) antes de continuar al pedido.'
                : 'No se detectaron incidencias en el archivo. Puede continuar al pedido cuando lo desee.'}
            </ThemedText>
            <TouchableOpacity
              style={[styles.bannerReniecErrorBtn, { backgroundColor: '#15803d' }]}
              onPress={() => router.push('/diagnosticos-importacion')}
            >
              <ThemedText style={styles.bannerReniecErrorBtnText}>Importación y validación</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {errorPreview ? (
        <View style={[styles.bannerError, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
          <ThemedText style={styles.bannerErrorText}>{errorPreview}</ThemedText>
        </View>
      ) : null}

      {errorValidacion ? (
        <View style={[styles.bannerWarn, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '10' }]}>
          <ThemedText style={styles.bannerWarnText}>{errorValidacion}</ThemedText>
        </View>
      ) : null}

      {renderMapeoBloque()}
    </>
  );

  const tituloVistaPrevia = () =>
    vista ? (
      <View style={styles.tablaTituloWrap}>
        <ThemedText style={styles.tablaTitulo}>Vista previa de filas</ThemedText>
        <ThemedText style={[styles.tablaSub, { color: mutedText }]}>
          Tras normalizar el archivo: en PDF tipo EMO/Hochschild, Perfil y DNI ya muestran la corrección cuando el número del
          perfil (p. ej. el «1» de «prueba 1») venía pegado al DNI — mismo contenido que se usa al validar e importar.
        </ThemedText>
      </View>
    ) : null;

  const filaEncabezadosTabla = () =>
    vista ? (
      <View style={[styles.tablaHeaderRow, { backgroundColor: primaryColor + '12', borderColor: primaryColor + '25' }]}>
        {vista.encabezados.map((h, j) => (
          <ThemedText key={j} style={styles.headerCelda} numberOfLines={2}>
            {truncar(h || `Col ${j + 1}`, 14)}
          </ThemedText>
        ))}
      </View>
    ) : null;

  const listaHeaderImportacion = () => (
    <>
      {resumenChipsYBanners()}
      {tituloVistaPrevia()}
      {filaEncabezadosTabla()}
    </>
  );

  const footerPadBottom = Platform.OS === 'web' ? 16 : Math.max(insets.bottom, 12);

  const footerWebShadow: ViewStyle | null =
    Platform.OS === 'web' ? { boxShadow: '0 -4px 20px rgba(15,23,42,0.08)' } : null;

  const footer = (
    <View
      style={[
        styles.footer,
        {
          borderTopColor: borderMuted,
          backgroundColor: cardBackground,
          paddingBottom: footerPadBottom,
        },
        footerWebShadow,
      ]}
    >
      <TouchableOpacity
        style={[styles.btnSecondary, { borderColor: primaryColor + '40' }]}
        onPress={handleVolver}
      >
        <ThemedText style={[styles.btnSecondaryText, { color: primaryColor }]}>Cancelar</ThemedText>
      </TouchableOpacity>

      {validacionEjecutada ? (
        <TouchableOpacity
          style={[styles.btnPrimary, { backgroundColor: primaryColor }]}
          onPress={() => {
            if (analizandoArchivo) return;
            const tieneErrores = diagnosticosImportacion.some((d) => d.severidad === 'error');
            if (!tieneErrores) {
              setIgnorarErroresImportacion(false);
              setValidarReniecAlAplicarImportacion(
                bloqueadoReniecRef.current || validarConReniecRef.current
              );
              router.replace('/editar-pedido');
              return;
            }
            setPopupContinuarConErroresVisible(true);
          }}
          activeOpacity={0.85}
        >
          <Ionicons name="arrow-forward" size={20} color="#fff" style={{ marginRight: 8 }} />
          <ThemedText style={styles.btnPrimaryText}>Continuar al pedido</ThemedText>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          style={[styles.btnPrimary, { backgroundColor: primaryColor, opacity: vista && !analizandoArchivo ? 1 : 0.5 }]}
          onPress={handleImportar}
          disabled={!vista || analizandoArchivo}
          activeOpacity={0.85}
        >
          <Ionicons name="checkmark-circle-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
          <ThemedText style={styles.btnPrimaryText}>Validar e importar</ThemedText>
        </TouchableOpacity>
      )}
    </View>
  );

  if (errorPreview && !vista) {
    return (
      <TuSaludScreenShell
        title="Revisar importación"
        onBack={handleVolver}
        maxContentWidth={IMPORT_SHELL_MAX}
        footer={footer}
        scroll
        contentContainerStyle={{ paddingTop: 8 }}
      >
        <View style={[styles.bannerError, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}>
          <ThemedText style={styles.bannerErrorText}>
            No se pudo interpretar el archivo. Corrija el formato o elija otro archivo.
            {'\n\n'}
            {errorPreview}
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const tablaLista = vista ? (
    <FlatList
      data={vista.muestras}
      keyExtractor={(_, i) => `fila-${i}`}
      renderItem={renderFilaTabla}
      ListHeaderComponent={listaHeaderImportacion}
      ListEmptyComponent={
        <ThemedText style={{ color: mutedText, padding: 16 }}>Sin filas de ejemplo en el archivo.</ThemedText>
      }
      style={styles.flatList}
      contentContainerStyle={[
        styles.flatListContent,
        isDesktop ? { paddingHorizontal: contentPaddingWeb } : null,
      ]}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator
    />
  ) : null;

  return (
    <>
      <TuSaludScreenShell
        title="Revisar importación"
        onBack={handleVolver}
        maxContentWidth={IMPORT_SHELL_MAX}
        scroll={false}
        footer={footer}
      >
        <View style={{ flex: 1, minHeight: 0 }}>{tablaLista}</View>
      </TuSaludScreenShell>

      {analizandoArchivo && (
        <View style={styles.loadingOverlay} pointerEvents="auto">
          <View
            style={[
              styles.loadingCard,
              { borderColor: primaryColor + '25', backgroundColor: cardBackground },
            ]}
          >
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={styles.loadingText}>
              Analizando archivo, por favor espere…
              {analisisIncluyeReniec ? '\n(Incluye validación RENIEC.)' : ''}
            </ThemedText>
          </View>
        </View>
      )}

      <Modal
        visible={modalAdvertenciaReniecVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalAdvertenciaReniecVisible(false)}
      >
        <View style={styles.popupOverlayOscuro} pointerEvents="box-none">
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setModalAdvertenciaReniecVisible(false)} />
          <View style={[styles.popupCard, { borderColor: primaryColor + '40', backgroundColor: cardBackground }]}>
            <ThemedText style={[styles.popupTitle, { color: primaryColor }]}>Validación RENIEC</ThemedText>
            <ThemedText style={styles.popupBody}>
              Se consultará el servicio RENIEC por cada DNI pendiente. Con muchas filas esto puede demorar un poco.
            </ThemedText>
            <View style={styles.popupButtonsRow}>
              <TouchableOpacity
                style={[styles.popupBtn, { backgroundColor: '#6b7280' }]}
                onPress={() => setModalAdvertenciaReniecVisible(false)}
              >
                <ThemedText style={styles.popupBtnText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.popupBtn, { backgroundColor: primaryColor }]}
                onPress={() => {
                  setModalAdvertenciaReniecVisible(false);
                  setValidarConReniec(true);
                  activarBloqueoValidarReniecImportacion();
                  if (validacionEjecutadaRef.current && ultimoResultadoRef.current) {
                    queueMicrotask(() => void ejecutarReniecIncremental());
                  }
                }}
              >
                <ThemedText style={styles.popupBtnText}>Continuar</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={popupContinuarConErroresVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPopupContinuarConErroresVisible(false)}
      >
        <View style={styles.popupOverlay} pointerEvents="box-none">
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPopupContinuarConErroresVisible(false)} />
          <View style={[styles.popupCard, { borderColor: primaryColor + '40', backgroundColor: cardBackground }]}>
            <ThemedText style={[styles.popupTitle, { color: primaryColor }]}>Continuar con errores</ThemedText>
            <ThemedText style={styles.popupBody}>
              Se detectaron filas con errores. Si continúas, todas las filas con errores serán ignoradas.
            </ThemedText>
            <View style={styles.popupButtonsRow}>
              <TouchableOpacity
                style={[styles.popupBtn, { backgroundColor: '#6b7280' }]}
                onPress={() => setPopupContinuarConErroresVisible(false)}
              >
                <ThemedText style={styles.popupBtnText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.popupBtn, { backgroundColor: primaryColor }]}
                onPress={() => {
                  setIgnorarErroresImportacion(true);
                  setValidarReniecAlAplicarImportacion(
                    bloqueadoReniecRef.current || validarConReniecRef.current
                  );
                  setPopupContinuarConErroresVisible(false);
                  router.replace('/editar-pedido');
                }}
              >
                <ThemedText style={styles.popupBtnText}>Ignorar y continuar</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={columnaPicker !== null} animationType="fade" transparent onRequestClose={() => setColumnaPicker(null)}>
        <View style={styles.overlay} pointerEvents="box-none">
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setColumnaPicker(null)} />
          <View style={styles.cardSurface} pointerEvents="box-none">
            <View style={[styles.pickerCard, { borderColor: primaryColor + '25', backgroundColor: cardBackground }]}>
              <ThemedText style={styles.pickerTitle}>Campo para la columna</ThemedText>
              <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
                {CAMPO_MAPEO_OPCIONES.map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.optionRow, { borderBottomColor: primaryColor + '12' }]}
                    onPress={() => {
                      if (columnaPicker !== null) {
                        setMapeo((prev) => ({ ...prev, [columnaPicker]: opt.value }));
                      }
                      setColumnaPicker(null);
                    }}
                  >
                    <ThemedText style={styles.optionText}>{opt.label}</ThemedText>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TouchableOpacity style={styles.optionClose} onPress={() => setColumnaPicker(null)}>
                <ThemedText style={{ color: primaryColor, fontWeight: '600' }}>Cerrar</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  resumenArchivoCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  resumenArchivoTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  resumenArchivoGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 8,
  },
  resumenArchivoGridMobile: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  resumenStatCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    minWidth: 0,
  },
  resumenStatValue: {
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 28,
  },
  resumenStatLabel: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 16,
  },
  resumenStatHint: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 15,
    opacity: 0.9,
    paddingHorizontal: 4,
  },
  resumenStatRuleV: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginVertical: 4,
  },
  resumenStatRuleH: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
    marginVertical: 4,
  },
  introInfoCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
  },
  introInfoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  introInfoTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  introInfoPara: {
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 12,
  },
  introInfoParaLast: {
    fontSize: 14,
    lineHeight: 21,
  },
  reniecOptionCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  reniecOptionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  reniecOptionTextWrap: { flex: 1, minWidth: 0 },
  reniecOptionTitle: { fontSize: 15, fontWeight: '700' },
  reniecOptionHint: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  bannerError: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  bannerErrorText: { fontSize: 14, lineHeight: 20, color: '#991b1b' },
  bannerWarn: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  bannerWarnText: { fontSize: 14, lineHeight: 20 },
  cardBlock: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
  },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  cardHint: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  rowMapeo: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  rowMapeoText: { flex: 1, minWidth: 0 },
  colHeader: { fontSize: 14, fontWeight: '600' },
  pickerBtn: {
    flexShrink: 0,
    maxWidth: '46%',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  pickerBtnText: { fontSize: 13, textAlign: 'right' },
  tablaTituloWrap: { marginBottom: 10, marginTop: 4 },
  tablaTitulo: { fontSize: 17, fontWeight: '700' },
  tablaSub: { fontSize: 13, marginTop: 4 },
  tablaHeaderRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderBottomWidth: 0,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    gap: 6,
  },
  headerCelda: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    minWidth: 0,
  },
  flatList: { flex: 1 },
  flatListContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
  filaTabla: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    paddingHorizontal: 8,
    gap: 6,
  },
  celdaPreview: {
    flex: 1,
    fontSize: 12,
    minWidth: 0,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    zIndex: 20,
    elevation: 20,
  },
  btnSecondary: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnSecondaryText: { fontSize: 15, fontWeight: '600' },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  btnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    // Para que el mensaje "Analizando archivo..." se note y el contenido de detrás quede menos visible.
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  loadingCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center',
  },
  loadingText: { marginTop: 10, fontSize: 14, opacity: 0.9, textAlign: 'center', lineHeight: 20 },
  bannerReniecError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 14,
  },
  bannerReniecErrorText: { flex: 1 },
  bannerReniecErrorTitle: { fontSize: 14, fontWeight: '700', marginBottom: 4, color: '#b91c1c' },
  popupOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  /** Fondo más oscuro detrás del aviso de RENIEC. */
  popupOverlayOscuro: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  popupCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  popupTitle: { fontSize: 16, fontWeight: '800', marginBottom: 8 },
  popupBody: { fontSize: 14, opacity: 0.92, lineHeight: 20, marginBottom: 14 },
  popupButtonsRow: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' },
  popupBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, alignSelf: 'flex-start' },
  popupBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  bannerReniecErrorBody: { fontSize: 13, opacity: 0.9, marginBottom: 12, lineHeight: 18 },
  bannerReniecErrorBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, alignSelf: 'flex-start' },
  bannerReniecErrorBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  cardSurface: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    zIndex: 1,
  },
  pickerCard: {
    alignSelf: 'center',
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingBottom: 8,
  },
  pickerTitle: { fontSize: 16, fontWeight: '700', padding: 16, paddingBottom: 8 },
  optionRow: { paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  optionText: { fontSize: 15 },
  optionClose: { alignItems: 'center', paddingVertical: 14 },
});
