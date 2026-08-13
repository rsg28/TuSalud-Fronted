import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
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
  obtenerFilasVistaPreviaImportacion,
  parseEmpleadosFile,
  pareceDni,
  validarMapeoParaImportacion,
  claveDniParaDedupImport,
  type CampoMapeo,
  type ResultadoParseoEmpleados,
  type VistaPreviaImportacion,
} from '@/utils/parseEmpleadosFile';

import {
  diagnosticosDesdeResultadoParseo,
  diagnosticosPerfilesEmoNoEnCatalogo,
  diagnosticosPerfilSinExamenesParaTipoEmoEnImportacion,
  diagnosticosAdicionalesIncluidosEnPerfil,
  type DiagnosticoImportacion,
} from '@/utils/diagnosticosImportacion';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import { takeImportacionHandoffContenido } from '@/utils/importacionHandoff';
import { normalizePdfTextoEmbebidoParaImportacion } from '@/utils/pdfTextoEmbebido';

const IMPORT_SHELL_MAX = 1280;
const FILAS_PREVIEW_INICIAL = 10;
const FILAS_PREVIEW_PASO = 10;
/** Ancho mínimo por columna en la vista previa (permite scroll horizontal). */
const COL_PREVIEW_MIN_WIDTH = 152;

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
    reiniciarReniecImportacionParaNuevoArchivo,
  } = useVentasContext();

  const diagnosticosRef = useRef<DiagnosticoImportacion[]>(diagnosticosImportacion);
  useEffect(() => {
    diagnosticosRef.current = diagnosticosImportacion;
  }, [diagnosticosImportacion]);

  const { listarPerfiles, listarPerfilesFiltrados, obtenerExamenesPorTipo } = useEmoPerfiles();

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
  const [mapeoExpandido, setMapeoExpandido] = useState(false);
  const [filasPreviewVisibles, setFilasPreviewVisibles] = useState(FILAS_PREVIEW_INICIAL);

  const ultimoResultadoRef = useRef<ResultadoParseoEmpleados | null>(null);
  const validacionEjecutadaRef = useRef(false);
  useEffect(() => {
    validacionEjecutadaRef.current = validacionEjecutada;
  }, [validacionEjecutada]);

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
      setVista(null);
      setErrorPreview(null);
      setValidacionEjecutada(false);
      setMostrarBannerErrores(false);
      setDiagnosticosImportacion([]);
      ultimoResultadoRef.current = null;
      autoAnalisisHechoRef.current = false;
      setAutoAnalisisIniciado(false);
      return;
    }
    reiniciarReniecImportacionParaNuevoArchivo();
    const preview = crearVistaPreviaImportacion(contenidoParaImport, {
      contenidoPdfYaNormalizado: true,
    });
    if (!preview.ok) {
      setVista(null);
      setErrorPreview(preview.mensaje);
      setMapeo({});
      setValidacionEjecutada(false);
      setMostrarBannerErrores(false);
      setDiagnosticosImportacion([]);
      ultimoResultadoRef.current = null;
      autoAnalisisHechoRef.current = false;
      setAutoAnalisisIniciado(false);
      return;
    }
    setErrorPreview(null);
    setVista(preview);
    setValidacionEjecutada(false);
    setMostrarBannerErrores(false);
    setDiagnosticosImportacion([]);
    ultimoResultadoRef.current = null;
    autoAnalisisHechoRef.current = false;
    setAutoAnalisisIniciado(false);
    const init: Record<number, CampoMapeo> = {};
    preview.encabezados.forEach((_, j) => {
      init[j] = preview.sugerencias[j] ?? 'ignorar';
    });
    setMapeo(init);
    setErrorValidacion(null);
    setMapeoExpandido(false);
    setFilasPreviewVisibles(FILAS_PREVIEW_INICIAL);
  }, [contenidoParaImport, reiniciarReniecImportacionParaNuevoArchivo, setDiagnosticosImportacion]);

  const todasFilasPreview = useMemo(() => {
    if (!vista || !contenidoParaImport) return [];
    return obtenerFilasVistaPreviaImportacion(contenidoParaImport, vista, {
      contenidoPdfYaNormalizado: true,
    });
  }, [vista, contenidoParaImport]);

  const filasPreviewMostradas = useMemo(
    () => todasFilasPreview.slice(0, filasPreviewVisibles),
    [todasFilasPreview, filasPreviewVisibles]
  );

  const hayMasFilasPreview = filasPreviewVisibles < todasFilasPreview.length;

  const tablaAnchoMinimo = useMemo(() => {
    if (!vista) return 0;
    return Math.max(vista.encabezados.length * COL_PREVIEW_MIN_WIDTH, 320);
  }, [vista]);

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

  /** Cantidad de documentos distintos en las filas de vista previa (misma lógica que al importar: sin duplicados). */
  const dniUnicosEnMuestra = useMemo(() => {
    if (!vista) return 0;
    const filas = todasFilasPreview.length > 0 ? todasFilasPreview : vista.muestras;
    const seen = new Set<string>();
    if (dniColIndex >= 0) {
      for (const row of filas) {
        const cell = row[dniColIndex] ?? '';
        if (!pareceDni(cell)) continue;
        const k = claveDniParaDedupImport(cell);
        if (k) seen.add(k);
      }
    } else {
      for (const row of filas) {
        for (const cell of row) {
          if (!pareceDni(cell)) continue;
          const k = claveDniParaDedupImport(cell);
          if (k) seen.add(k);
        }
      }
    }
    return seen.size;
  }, [vista, dniColIndex, todasFilasPreview]);

  const handleVolver = useCallback(() => {
    if (contenido) setDatosImportadosPendientes(contenido);
    router.back();
  }, [contenido, setDatosImportadosPendientes]);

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

    ultimoResultadoRef.current = resultado;
    setAnalizandoArchivo(true);
    try {
      const baseDiags = diagnosticosDesdeResultadoParseo(resultado, { omitirRevisionDni: true });
      let catalogoPerfilDiags: DiagnosticoImportacion[] = [];
      let sinMapaTipoEmoDiags: DiagnosticoImportacion[] = [];
      let adicionalesEnPerfilDiags: DiagnosticoImportacion[] = [];
      try {
        const perfilesBd = await listarPerfiles();
        catalogoPerfilDiags = diagnosticosPerfilesEmoNoEnCatalogo(resultado, perfilesBd);
        sinMapaTipoEmoDiags = await diagnosticosPerfilSinExamenesParaTipoEmoEnImportacion(
          resultado,
          perfilesBd,
          listarPerfilesFiltrados
        );
        adicionalesEnPerfilDiags = await diagnosticosAdicionalesIncluidosEnPerfil(
          resultado,
          perfilesBd,
          obtenerExamenesPorTipo
        );
      } catch {
        // Sin sesión o red: se omite la comprobación del catálogo; no bloquea la importación.
      }
      const allDiags: DiagnosticoImportacion[] = [
        ...baseDiags,
        ...catalogoPerfilDiags,
        ...sinMapaTipoEmoDiags,
        ...adicionalesEnPerfilDiags,
      ];

      setDiagnosticosImportacion(allDiags);
      diagnosticosRef.current = allDiags;
      setResultadoImportacionPendiente(resultado);

      const tieneErrores = allDiags.some((d) => d.severidad === 'error');
      setValidacionEjecutada(true);
      setMostrarBannerErrores(tieneErrores);
      setValidarReniecAlAplicarImportacion(false);
    } finally {
      setAnalizandoArchivo(false);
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
    listarPerfiles,
    listarPerfilesFiltrados,
    obtenerExamenesPorTipo,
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
      <View
        key={colIdx}
        style={[
          styles.celdaPreviewWrap,
          { width: COL_PREVIEW_MIN_WIDTH, minWidth: COL_PREVIEW_MIN_WIDTH },
        ]}
      >
        <ThemedText
          style={[styles.celdaPreview, esDni && { color: primaryColor, fontWeight: '700' }]}
        >
          {(text || '').trim() || '—'}
        </ThemedText>
      </View>
    );
  };

  const resumenMapeo = useMemo(() => {
    if (!vista) return { total: 0, asignadas: 0 };
    const total = vista.encabezados.length;
    const asignadas = vista.encabezados.filter((_, j) => (mapeo[j] ?? 'ignorar') !== 'ignorar').length;
    return { total, asignadas };
  }, [vista, mapeo]);

  const renderMapeoBloque = () => {
    if (!vista) return null;
    return (
      <View style={[styles.cardBlock, { borderColor: primaryColor + '22', backgroundColor: cardBackground }]}>
        <Pressable
          onPress={() => setMapeoExpandido((v) => !v)}
          style={({ pressed }) => [styles.mapeoHeadPressable, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityState={{ expanded: mapeoExpandido }}
        >
          <View style={styles.cardTitleRow}>
            <View style={[styles.mapeoIconWrap, { backgroundColor: primaryColor + '12' }]}>
              <Ionicons name="swap-horizontal-outline" size={18} color={primaryColor} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={styles.cardTitle}>Mapeo de columnas</ThemedText>
              {!mapeoExpandido ? (
                <ThemedText style={[styles.mapeoResumen, { color: mutedText }]}>
                  {resumenMapeo.asignadas} de {resumenMapeo.total} columna{resumenMapeo.total === 1 ? '' : 's'} asignada{resumenMapeo.asignadas === 1 ? '' : 's'}
                </ThemedText>
              ) : null}
            </View>
            <Ionicons
              name={mapeoExpandido ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={primaryColor}
            />
          </View>
        </Pressable>
        {mapeoExpandido ? (
          <>
            <ThemedText style={[styles.cardHint, { color: mutedText }]}>
              Toque cada fila para asignar qué representa la columna en su archivo.
            </ThemedText>
            {vista.encabezados.map((header, j) => (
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
            ))}
          </>
        ) : null}
      </View>
    );
  };

  const resumenChipsYBanners = () => (
    <>
      <View
        style={[
          styles.resumenArchivoCard,
          { borderColor: primaryColor + '28', backgroundColor: cardBackground },
        ]}
      >
        <View style={styles.resumenArchivoTitleRow}>
          <View style={[styles.resumenArchivoIconWrap, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="document-text-outline" size={18} color={primaryColor} />
          </View>
          <ThemedText style={[styles.resumenArchivoTitleText, { color: textColor }]}>Archivo cargado</ThemedText>
        </View>
        <View style={[styles.resumenArchivoGrid, !isDesktop && styles.resumenArchivoGridMobile]}>
          <View style={styles.resumenStatCell}>
            <View style={[styles.resumenStatIcon, { backgroundColor: primaryColor + '10' }]}>
              <Ionicons name="list-outline" size={16} color={primaryColor} />
            </View>
            <ThemedText style={[styles.resumenStatValue, { color: primaryColor }]}>{lineasConTexto}</ThemedText>
            <ThemedText style={[styles.resumenStatLabel, { color: mutedText }]}>Líneas con texto</ThemedText>
          </View>
          {!isDesktop ? (
            <View style={[styles.resumenStatRuleH, { backgroundColor: borderMuted }]} />
          ) : (
            <View style={[styles.resumenStatRuleV, { backgroundColor: borderMuted }]} />
          )}
          <View style={styles.resumenStatCell}>
            <View style={[styles.resumenStatIcon, { backgroundColor: primaryColor + '10' }]}>
              <Ionicons name="grid-outline" size={16} color={primaryColor} />
            </View>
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
            <View style={[styles.resumenStatIcon, { backgroundColor: primaryColor + '10' }]}>
              <Ionicons name="people-outline" size={16} color={primaryColor} />
            </View>
            <ThemedText style={[styles.resumenStatValue, { color: primaryColor }]}>{dniUnicosEnMuestra}</ThemedText>
            <ThemedText style={[styles.resumenStatLabel, { color: mutedText }]}>Trabajadores detectados</ThemedText>
          </View>
        </View>
      </View>

      {/* Al subir el archivo no se validan DNIs; eso se revisa después en el pedido. */}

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
              Validando filas del archivo (mapeo, perfiles y exámenes). Los DNIs se revisan después.
            </ThemedText>
          </View>
        </View>
      ) : null}

      {mostrarBannerErrores &&
      diagnosticosImportacion.some(
        (d) => d.severidad === 'error' && d.categoria !== 'reniec_dni_no_coincide'
      ) ? (
        (() => {
          // En esta pantalla ocultamos los desajustes RENIEC (DNI vs nombre): el resumen aparece
          // consolidado en el paso 2 de «Nuevo pedido».
          const visibles = diagnosticosImportacion.filter(
            (d) => d.categoria !== 'reniec_dni_no_coincide'
          );
          const errores = visibles.filter((d) => d.severidad === 'error');
          const advertencias = visibles.filter((d) => d.severidad === 'advertencia');
          const infos = visibles.filter((d) => d.severidad === 'info');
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
      !diagnosticosImportacion.some(
        (d) => d.severidad === 'error' && d.categoria !== 'reniec_dni_no_coincide'
      ) ? (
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
                ? 'Hay avisos informativos o advertencias menores. Revise el detalle si desea ver adicionales ya cubiertos por el perfil u otras incidencias. Puede continuar al pedido con el botón inferior.'
                : 'No se detectaron incidencias en el archivo. Puede continuar al pedido cuando lo desee.'}
            </ThemedText>
            {diagnosticosImportacion.length > 0 ? (
              <TouchableOpacity
                style={[styles.bannerReniecErrorBtn, { backgroundColor: '#15803d' }]}
                onPress={() => router.push('/diagnosticos-importacion')}
              >
                <ThemedText style={styles.bannerReniecErrorBtnText}>Ver detalles</ThemedText>
              </TouchableOpacity>
            ) : null}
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
        <View style={styles.tablaTituloRow}>
          <Ionicons name="eye-outline" size={18} color={mutedText} style={{ marginRight: 6 }} />
          <ThemedText style={styles.tablaTitulo}>Vista previa</ThemedText>
        </View>
        <ThemedText style={[styles.tablaSub, { color: mutedText }]}>
          {filasPreviewMostradas.length} de {todasFilasPreview.length} fila
          {todasFilasPreview.length === 1 ? '' : 's'} detectadas
          {vista && vista.encabezados.length > 0
            ? ' · deslice horizontalmente para ver todas las columnas'
            : ''}
          {todasFilasPreview.length > filasPreviewMostradas.length ? ' · use el botón inferior para más filas' : ''}.
        </ThemedText>
      </View>
    ) : null;

  const pieVistaPreviaFilas = () => {
    if (!vista || todasFilasPreview.length === 0) return null;
    if (!hayMasFilasPreview) {
      return (
        <View style={styles.masFilasPie}>
          <ThemedText style={[styles.masFilasPieTexto, { color: mutedText }]}>
            Se muestran todas las filas ({todasFilasPreview.length}).
          </ThemedText>
        </View>
      );
    }
    const restantes = todasFilasPreview.length - filasPreviewVisibles;
    const cantidad = Math.min(FILAS_PREVIEW_PASO, restantes);
    return (
      <View style={styles.masFilasPie}>
        <TouchableOpacity
          style={[styles.masFilasBtn, { borderColor: primaryColor + '45', backgroundColor: primaryColor + '10' }]}
          onPress={() => setFilasPreviewVisibles((n) => n + FILAS_PREVIEW_PASO)}
          activeOpacity={0.85}
        >
          <Ionicons name="add-circle-outline" size={18} color={primaryColor} />
          <ThemedText style={[styles.masFilasBtnText, { color: primaryColor }]}>
            Mostrar {cantidad} más ({restantes} restante{restantes === 1 ? '' : 's'})
          </ThemedText>
        </TouchableOpacity>
      </View>
    );
  };

  const filaEncabezadosTabla = () =>
    vista ? (
      <View style={[styles.tablaHeaderRow, { backgroundColor: primaryColor + '12', borderColor: primaryColor + '25' }]}>
        {vista.encabezados.map((h, j) => (
          <View
            key={j}
            style={[
              styles.headerCeldaWrap,
              { width: COL_PREVIEW_MIN_WIDTH, minWidth: COL_PREVIEW_MIN_WIDTH },
            ]}
          >
            <ThemedText style={styles.headerCelda}>{h || `Col ${j + 1}`}</ThemedText>
          </View>
        ))}
      </View>
    ) : null;

  const renderTablaPreviewConScroll = () => {
    if (!vista) return null;
    return (
      <View style={styles.tablaScrollOuter}>
        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator
          keyboardShouldPersistTaps="handled"
          style={styles.tablaHScroll}
          contentContainerStyle={styles.tablaHScrollContent}
          {...(Platform.OS === 'web' ? { persistentScrollbar: true as const } : {})}
        >
          <View style={[styles.tablaInner, { minWidth: tablaAnchoMinimo, borderColor: primaryColor + '25' }]}>
            {filaEncabezadosTabla()}
            {filasPreviewMostradas.length === 0 ? (
              <View style={[styles.filaTablaVacia, { borderBottomColor: borderMuted + '99' }]}>
                <ThemedText style={{ color: mutedText, padding: 16 }}>
                  Sin filas de ejemplo en el archivo.
                </ThemedText>
              </View>
            ) : (
              filasPreviewMostradas.map((item, index) => (
                <View
                  key={`fila-preview-${index}`}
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
              ))
            )}
          </View>
        </ScrollView>
      </View>
    );
  };

  const listaHeaderImportacion = () => (
    <>
      {resumenChipsYBanners()}
      {tituloVistaPrevia()}
      {renderTablaPreviewConScroll()}
      {pieVistaPreviaFilas()}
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
              setValidarReniecAlAplicarImportacion(false);
              router.replace('/nuevo-pedido?fromImport=1');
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
    <ScrollView
      style={styles.flatList}
      contentContainerStyle={[
        styles.flatListContent,
        isDesktop ? { paddingHorizontal: contentPaddingWeb } : null,
      ]}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator
    >
      {listaHeaderImportacion()}
    </ScrollView>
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
            </ThemedText>
          </View>
        </View>
      )}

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
                  setValidarReniecAlAplicarImportacion(false);
                  setPopupContinuarConErroresVisible(false);
                  router.replace('/nuevo-pedido?fromImport=1');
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
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    marginBottom: 14,
  },
  resumenArchivoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  resumenArchivoIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumenArchivoTitleText: {
    fontSize: 16,
    fontWeight: '700',
  },
  resumenArchivoGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  resumenArchivoGridMobile: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  resumenStatCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    minWidth: 0,
    gap: 4,
  },
  resumenStatIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  resumenStatValue: {
    fontSize: 26,
    fontWeight: '800',
    lineHeight: 30,
  },
  resumenStatLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 15,
  },
  resumenStatHint: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 15,
    opacity: 0.85,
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
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  mapeoHeadPressable: {
    marginBottom: 2,
  },
  mapeoIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 0 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  mapeoResumen: { fontSize: 12, marginTop: 3, lineHeight: 16 },
  cardHint: { fontSize: 13, lineHeight: 19, marginBottom: 12, marginTop: 10 },
  masFilasPie: {
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  masFilasPieTexto: { fontSize: 13, textAlign: 'center' },
  masFilasBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
  },
  masFilasBtnText: { fontSize: 14, fontWeight: '700' },
  rowMapeo: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
    flexWrap: 'wrap',
  },
  rowMapeoText: { flex: 1, minWidth: 120 },
  colHeader: { fontSize: 14, fontWeight: '600' },
  pickerBtn: {
    flexShrink: 0,
    flexGrow: 1,
    maxWidth: '100%',
    minWidth: 140,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  pickerBtnText: { fontSize: 13, textAlign: 'right' },
  tablaTituloWrap: { marginBottom: 10, marginTop: 8 },
  tablaTituloRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  tablaTitulo: { fontSize: 16, fontWeight: '700' },
  tablaSub: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  tablaScrollOuter: {
    marginBottom: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  tablaHScroll: {
    flexGrow: 0,
  },
  tablaHScrollContent: {
    flexGrow: 1,
  },
  tablaInner: {
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  tablaHeaderRow: {
    flexDirection: 'row',
    flexShrink: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  headerCeldaWrap: {
    flexShrink: 0,
    paddingHorizontal: 8,
  },
  headerCelda: {
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 15,
  },
  flatList: { flex: 1 },
  flatListContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
  filaTabla: {
    flexDirection: 'row',
    flexShrink: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  filaTablaVacia: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  celdaPreviewWrap: {
    flexShrink: 0,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  celdaPreview: {
    fontSize: 12,
    lineHeight: 17,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    zIndex: 20,
    elevation: 20,
  },
  btnSecondary: {
    flexGrow: 1,
    flexBasis: 120,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  btnSecondaryText: { fontSize: 15, fontWeight: '600' },
  btnPrimary: {
    flexGrow: 1,
    flexBasis: 180,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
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
    paddingHorizontal: 12,
    paddingVertical: 20,
  },
  /** Fondo más oscuro detrás del aviso de RENIEC. */
  popupOverlayOscuro: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 20,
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
