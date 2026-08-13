import { useState, useEffect, useCallback, useRef } from 'react';
import { StyleSheet, View, TouchableOpacity, Platform, ActivityIndicator, InteractionManager } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import {
  ImportArchivoPreviewContentChrome,
  ImportArchivoPreviewFooterSlot,
  IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH,
} from '@/components/layout/ImportArchivoPreviewContentChrome';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useVentasContext } from '@/contexts/VentasContext';
import type { EmoPerfilArchivoPreviewState } from '@/contexts/VentasContext';
import { CotizacionArchivoPreviewBody } from '@/components/cotizaciones/CotizacionArchivoPreviewBody';
import { PerfilesOcultosInfoBubble } from '@/components/import/PerfilesOcultosInfoBubble';
import {
  extraerPerfilesProtocoloCotizacion,
  extraerPerfilesProtocoloDesdePdfTablas,
  type PerfilProtocoloPropuesto,
} from '@/lib/extraerPerfilesProtocoloCotizacion';

/** Resumen ligero para el paso 1 (solo vista previa del archivo). */
type Stats = {
  nPerfiles: number;
  nExamenes: number;
  hojasOTablas: number;
};

function computeStats(perfiles: PerfilProtocoloPropuesto[], hojasOTablas: number): Stats {
  let nExamenes = 0;
  for (const p of perfiles) {
    nExamenes += p.examenes.length;
  }
  return {
    nPerfiles: perfiles.length,
    nExamenes,
    hojasOTablas,
  };
}

function emptyStats(hojasOTablas: number): Stats {
  return {
    nPerfiles: 0,
    nExamenes: 0,
    hojasOTablas,
  };
}

/**
 * Umbral de celdas a partir del cual la vista cruda congela la UI demasiado.
 * El render usa N×View+Text por celda con ScrollView horizontal + LinearGradient,
 * lo que en RN/web bloquea el hilo varios segundos con 300+ celdas.
 * Si lo superamos, mostramos un mensaje en vez de la tabla.
 */
const RAW_PREVIEW_MAX_CELLS = 500;

function totalCeldasPreview(preview: EmoPerfilArchivoPreviewState | null): number {
  if (!preview) return 0;
  if (preview.kind === 'pdf') {
    let total = 0;
    for (const t of preview.tables ?? []) {
      total += Math.max(1, Number(t?.filas) || 0) * Math.max(1, Number(t?.columnas) || 0);
    }
    return total;
  }
  if (preview.kind === 'excel') {
    let total = 0;
    for (const s of preview.sheets ?? []) {
      const cols = Array.isArray(s?.headers) ? s.headers.length : 0;
      const rows = Array.isArray(s?.tableRows) ? s.tableRows.length : 0;
      total += Math.max(1, cols) * Math.max(1, rows);
    }
    return total;
  }
  return 0;
}

export default function PrevisualizarImportacionEmoPerfilScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme() ?? 'light';
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const footerBg = useThemeColor({}, 'cardBackground');
  const footerBorder = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');

  const { emoPerfilArchivoPreview, setEmoPerfilArchivoPreview } = useVentasContext();

  const [stats, setStats] = useState<Stats | null>(null);
  const [extrayendo, setExtrayendo] = useState(false);
  const [errorExtraccion, setErrorExtraccion] = useState<string | null>(null);
  const [navegando, setNavegando] = useState(false);
  const [mostrarDetalle, setMostrarDetalle] = useState(false);
  /** Diferido para que el botón responda al instante y luego se monte la tabla pesada. */
  const [renderDetalle, setRenderDetalle] = useState(false);
  const [montandoDetalle, setMontandoDetalle] = useState(false);
  const volverPendingRef = useRef(false);

  /**
   * El render de la vista cruda (15 columnas × N filas con ScrollView horizontal
   * + LinearGradient) congela la UI ~1-2 s sincrónicamente. Diferimos el montaje
   * con InteractionManager para que el toggle se sienta instantáneo y un mini
   * spinner avise al usuario que está cargando.
   */
  useEffect(() => {
    if (!mostrarDetalle) {
      setRenderDetalle(false);
      setMontandoDetalle(false);
      return;
    }
    setMontandoDetalle(true);
    const task = InteractionManager.runAfterInteractions(() => {
      setRenderDetalle(true);
      setMontandoDetalle(false);
    });
    return () => {
      task.cancel?.();
    };
  }, [mostrarDetalle]);

  /** Volver rápido: navegar primero, limpiar preview después (evita bloquear el hilo UI). */
  const volver = useCallback(() => {
    if (volverPendingRef.current) return;
    volverPendingRef.current = true;
    router.replace('/emo-perfiles');
    InteractionManager.runAfterInteractions(() => {
      setEmoPerfilArchivoPreview(null);
      volverPendingRef.current = false;
    });
  }, [router, setEmoPerfilArchivoPreview]);

  useEffect(() => {
    if (!emoPerfilArchivoPreview) return;
    let cancelled = false;
    setExtrayendo(true);
    setErrorExtraccion(null);
    const hojas =
      emoPerfilArchivoPreview.kind === 'excel'
        ? emoPerfilArchivoPreview.sheets.length
        : emoPerfilArchivoPreview.tables.length;
    const task = InteractionManager.runAfterInteractions(() => {
      try {
        let perfiles: PerfilProtocoloPropuesto[];
        if (
          emoPerfilArchivoPreview.kind === 'excel' &&
          Array.isArray(emoPerfilArchivoPreview.perfilesOcr) &&
          emoPerfilArchivoPreview.perfilesOcr.length > 0
        ) {
          // Override: el archivo tenía la tabla como imagen y se leyó con OCR.
          perfiles = emoPerfilArchivoPreview.perfilesOcr;
        } else if (emoPerfilArchivoPreview.kind === 'excel') {
          perfiles = extraerPerfilesProtocoloCotizacion(emoPerfilArchivoPreview.sheets);
        } else {
          perfiles = extraerPerfilesProtocoloDesdePdfTablas(emoPerfilArchivoPreview.tables);
        }
        if (!cancelled) setStats(computeStats(perfiles, hojas));
      } catch (e: unknown) {
        if (!cancelled) {
          setErrorExtraccion(e instanceof Error ? e.message : 'No se pudo leer el archivo');
          setStats(emptyStats(hojas));
        }
      } finally {
        if (!cancelled) setExtrayendo(false);
      }
    });
    return () => {
      cancelled = true;
      task.cancel?.();
    };
  }, [emoPerfilArchivoPreview]);

  const abrirRevisarPerfiles = useCallback(() => {
    if (navegando) return;
    setNavegando(true);
    router.push('/revisar-perfiles-emo');
    setTimeout(() => setNavegando(false), 400);
  }, [router, navegando]);

  if (!emoPerfilArchivoPreview) {
    return (
      <TuSaludScreenShell
        title="Vista previa"
        onBack={volver}
        maxContentWidth={IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH}
        headerSubtitle={<ThemedText>No hay datos de importación.</ThemedText>}
      >
        <ImportArchivoPreviewContentChrome>
          <ThemedText style={styles.empty}>
            Suba un archivo desde Perfiles EMO o vuelva atrás.
          </ThemedText>
        </ImportArchivoPreviewContentChrome>
      </TuSaludScreenShell>
    );
  }

  const esPdf = emoPerfilArchivoPreview.kind === 'pdf';
  const kindLabel = esPdf ? 'PDF' : 'Excel';
  const fileIcon: keyof typeof Ionicons.glyphMap = esPdf ? 'document-text' : 'grid';
  const fileTone = esPdf ? '#dc2626' : '#16a34a';
  const puedeContinuar = !extrayendo && (stats?.nPerfiles ?? 0) > 0;
  const totalCeldas = totalCeldasPreview(emoPerfilArchivoPreview);
  const archivoMuyGrandeParaVista = totalCeldas > RAW_PREVIEW_MAX_CELLS;

  return (
    <TuSaludScreenShell
      title="Revisar Archivo"
      onBack={volver}
      maxContentWidth={IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH}
      headerSubtitle={
        <View style={styles.headerSubtitleRow}>
          <ThemedText style={[styles.subtitleHint, { color: textMuted, flex: 1 }]}>
            Paso 1 de 3 · Verifique los datos detectados antes de continuar.
          </ThemedText>
          <PerfilesOcultosInfoBubble color={primaryColor} />
        </View>
      }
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
          <ImportArchivoPreviewFooterSlot>
            <View style={styles.footerButtons}>
              <TouchableOpacity
                style={[styles.footerBtnSecondary, { borderColor: primaryColor + '55' }]}
                onPress={volver}
                activeOpacity={0.85}
              >
                <Ionicons name="close-outline" size={18} color={primaryColor} />
                <ThemedText style={{ color: primaryColor, fontSize: 15, fontWeight: '700', marginLeft: 6 }}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.footerBtn,
                  {
                    backgroundColor:
                      !puedeContinuar || navegando ? '#94a3b8' : primaryColor,
                  },
                ]}
                onPress={abrirRevisarPerfiles}
                activeOpacity={0.85}
                disabled={!puedeContinuar || navegando}
              >
                {navegando ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <ThemedText lightColor="#ffffff" darkColor="#ffffff" style={styles.footerBtnText}>
                      Revisar perfiles
                    </ThemedText>
                    <Ionicons name="arrow-forward" size={20} color="#fff" style={{ marginLeft: 6 }} />
                  </>
                )}
              </TouchableOpacity>
            </View>
          </ImportArchivoPreviewFooterSlot>
        </View>
      }
    >
      {/* Hero del archivo */}
      <View
        style={[
          styles.heroCard,
          {
            backgroundColor: cardBackground,
            borderColor: borderColor + 'cc',
            borderLeftColor: fileTone,
          },
          colorScheme === 'light' ? styles.heroShadow : null,
        ]}
      >
        <View style={[styles.heroIconWrap, { backgroundColor: fileTone + '15' }]}>
          <Ionicons name={fileIcon} size={28} color={fileTone} />
        </View>
        <View style={styles.heroInfo}>
          <View style={styles.heroTagsRow}>
            <View style={[styles.kindBadge, { backgroundColor: fileTone + '14', borderColor: fileTone + '55' }]}>
              <ThemedText style={[styles.kindBadgeText, { color: fileTone }]}>{kindLabel}</ThemedText>
            </View>
            <ThemedText style={[styles.heroMeta, { color: textMuted }]}>
              {esPdf
                ? `${stats?.hojasOTablas ?? 0} tabla${(stats?.hojasOTablas ?? 0) !== 1 ? 's' : ''} detectada${(stats?.hojasOTablas ?? 0) !== 1 ? 's' : ''}`
                : `${stats?.hojasOTablas ?? 0} hoja${(stats?.hojasOTablas ?? 0) !== 1 ? 's' : ''}`}
            </ThemedText>
          </View>
          <ThemedText style={styles.heroFileName} numberOfLines={2}>
            {emoPerfilArchivoPreview.fileName}
          </ThemedText>
        </View>
      </View>

      {/* Stats tiles */}
      <View style={styles.statsRow}>
        <StatTile
          icon="layers-outline"
          label="Perfiles"
          value={extrayendo ? '…' : String(stats?.nPerfiles ?? 0)}
          tone={primaryColor}
          loading={extrayendo}
        />
        <StatTile
          icon="flask-outline"
          label="Exámenes"
          value={extrayendo ? '…' : String(stats?.nExamenes ?? 0)}
          tone="#16a34a"
          loading={extrayendo}
        />
        <StatTile
          icon={esPdf ? 'document-text-outline' : 'grid-outline'}
          label={esPdf ? 'Tablas' : 'Hojas'}
          value={String(stats?.hojasOTablas ?? 0)}
          tone="#8b5cf6"
        />
      </View>

      {/* Aviso "sin precios" */}
      <View style={[styles.infoCallout, { borderColor: primaryColor + '40', backgroundColor: primaryColor + '0c' }]}>
        <Ionicons name="information-circle" size={18} color={primaryColor} />
        <ThemedText style={[styles.infoCalloutText, { color: primaryColor }]}>
          Para Perfiles EMO no se importan precios. En el siguiente paso podrá editar nombres, tipo y exámenes.
        </ThemedText>
      </View>

      {/* Aviso cuando la tabla se leyó con OCR (imagen en el xlsx) */}
      {emoPerfilArchivoPreview.kind === 'excel' &&
      Array.isArray(emoPerfilArchivoPreview.perfilesOcr) &&
      emoPerfilArchivoPreview.perfilesOcr.length > 0 ? (
        <View
          style={[
            styles.infoCallout,
            { borderColor: '#8b5cf6' + '55', backgroundColor: '#8b5cf6' + '10' },
          ]}
        >
          <Ionicons name="sparkles-outline" size={18} color="#7c3aed" />
          <ThemedText style={[styles.infoCalloutText, { color: '#5b21b6' }]}>
            El archivo tenía la tabla como imagen. Se leyó con reconocimiento óptico (OCR):
            revise cuidadosamente los nombres y exámenes en el siguiente paso, ya que el OCR
            puede tener errores en textos borrosos o pequeños.
          </ThemedText>
        </View>
      ) : null}

      {/* Errores y advertencias */}
      {errorExtraccion ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={18} color="#dc2626" />
          <ThemedText style={styles.errorText}>{errorExtraccion}</ThemedText>
        </View>
      ) : null}
      {!extrayendo && (stats?.nPerfiles ?? 0) === 0 ? (
        <View style={[styles.warnBox, { borderColor: '#f59e0b55', backgroundColor: '#fffbeb' }]}>
          <Ionicons name="warning-outline" size={20} color="#b45309" />
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.warnTitle}>No detectamos perfiles automáticamente</ThemedText>
            <ThemedText style={styles.warnText}>
              Esto suele pasar cuando el archivo es una foto o escaneo (todo su contenido está como
              imagen) o cuando su estructura no coincide con los patrones conocidos. Aún así puede
              continuar y crear los perfiles a mano desde «Revisar perfiles».
            </ThemedText>
          </View>
        </View>
      ) : null}

      {/* Detalle del archivo (colapsable) */}
      <TouchableOpacity
        style={[styles.toggleDetalle, { borderColor: borderColor + 'cc', backgroundColor: cardBackground }]}
        onPress={() => setMostrarDetalle((v) => !v)}
        activeOpacity={0.85}
      >
        <Ionicons name="eye-outline" size={18} color={primaryColor} />
        <ThemedText style={[styles.toggleDetalleText, { color: primaryColor }]}>
          {mostrarDetalle ? 'Ocultar vista cruda del archivo' : 'Ver vista cruda del archivo (avanzado)'}
        </ThemedText>
        <Ionicons
          name={mostrarDetalle ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={primaryColor}
          style={{ marginLeft: 'auto' as never }}
        />
      </TouchableOpacity>

      {mostrarDetalle ? (
        archivoMuyGrandeParaVista ? (
          <View
            style={[
              styles.archivoGrandeBox,
              { borderColor: '#f59e0b55', backgroundColor: '#fffbeb' },
            ]}
          >
            <Ionicons name="information-circle" size={22} color="#b45309" />
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.archivoGrandeTitle}>
                Archivo muy grande para mostrar
              </ThemedText>
              <ThemedText style={styles.archivoGrandeText}>
                La vista cruda tiene {totalCeldas.toLocaleString('es-PE')} celdas y
                congelaría la pantalla. Continúa con «Revisar perfiles»: los datos
                ya fueron leídos correctamente del archivo.
              </ThemedText>
            </View>
          </View>
        ) : renderDetalle ? (
          <ImportArchivoPreviewContentChrome>
            <CotizacionArchivoPreviewBody preview={emoPerfilArchivoPreview} previewContext="emo-perfiles" />
          </ImportArchivoPreviewContentChrome>
        ) : (
          <View style={styles.detalleLoading}>
            <ActivityIndicator size="small" color={primaryColor} />
            <ThemedText style={[styles.detalleLoadingText, { color: textMuted }]}>
              {montandoDetalle ? 'Preparando vista cruda…' : 'Cargando…'}
            </ThemedText>
          </View>
        )
      ) : null}
    </TuSaludScreenShell>
  );
}

function StatTile({
  icon,
  label,
  value,
  tone,
  loading,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  tone: string;
  loading?: boolean;
}) {
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  return (
    <View
      style={[
        styles.statTile,
        { backgroundColor: cardBackground, borderColor: borderColor + 'cc', borderTopColor: tone },
      ]}
    >
      <View style={[styles.statIconWrap, { backgroundColor: tone + '14' }]}>
        <Ionicons name={icon} size={18} color={tone} />
      </View>
      <View style={{ flex: 1 }}>
        <ThemedText style={[styles.statLabel, { color: textMuted }]}>{label}</ThemedText>
        {loading ? (
          <ActivityIndicator size="small" color={tone} style={{ alignSelf: 'flex-start', marginTop: 4 }} />
        ) : (
          <ThemedText style={[styles.statValue, { color: tone }]}>{value}</ThemedText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerSubtitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    overflow: 'visible',
    zIndex: 50,
  },
  subtitleHint: { fontSize: 13, lineHeight: 19 },
  empty: { fontSize: 15, lineHeight: 22 },

  /* Hero */
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 5,
    marginBottom: 14,
  },
  heroShadow: {
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  heroIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInfo: { flex: 1, gap: 4 },
  heroTagsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  kindBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  kindBadgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  heroMeta: { fontSize: 12, fontWeight: '600' },
  heroFileName: { fontSize: 16, fontWeight: '800', lineHeight: 22 },

  /* Stats */
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  statTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderTopWidth: 4,
    minHeight: 64,
  },
  statIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  statValue: { fontSize: 22, fontWeight: '800', marginTop: 2 },

  /* Callouts */
  infoCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  infoCalloutText: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fee2e2',
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  errorText: { color: '#991b1b', flex: 1, fontSize: 13, fontWeight: '700' },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  warnTitle: { fontSize: 13, fontWeight: '800', color: '#92400e', marginBottom: 2 },
  warnText: { flex: 1, fontSize: 13, lineHeight: 18, color: '#92400e' },

  /* Toggle detalle */
  toggleDetalle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  toggleDetalleText: { fontSize: 13, fontWeight: '700' },
  detalleLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 16,
    marginBottom: 12,
  },
  detalleLoadingText: { fontSize: 13, fontWeight: '600' },
  archivoGrandeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  archivoGrandeTitle: { fontSize: 13, fontWeight: '800', color: '#92400e', marginBottom: 4 },
  archivoGrandeText: { fontSize: 13, lineHeight: 19, color: '#92400e' },

  /* Footer */
  footer: {
    width: '100%',
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerButtons: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    alignItems: 'stretch',
  },
  footerBtnSecondary: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    borderWidth: 1.5,
    minHeight: 50,
  },
  footerBtn: {
    flex: 1.4,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    minHeight: 50,
  },
  footerBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
});
