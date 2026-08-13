import { useState, useEffect } from 'react';
import { StyleSheet, View, TouchableOpacity, Platform, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import {
  ImportArchivoPreviewContentChrome,
  ImportArchivoPreviewFooterSlot,
  IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH,
} from '@/components/layout/ImportArchivoPreviewContentChrome';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useVentasContext } from '@/contexts/VentasContext';
import { CotizacionArchivoPreviewBody } from '@/components/cotizaciones/CotizacionArchivoPreviewBody';
import { useSedes } from '@/hooks/useSedes';
import { usePrecios } from '@/hooks/usePrecios';
import {
  extraerTextosExamenDesdeSheetsProtocolo,
  resolverItemsCotizacionDesdeProtocolo,
} from '@/lib/resolverProtocoloCotizacionItems';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';

export default function PrevisualizarImportacionCotizacionScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const footerBg = useThemeColor({}, 'cardBackground');
  const footerBorder = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const {
    cotizacionArchivoPreview,
    setCotizacionArchivoPreview,
    setPreviewCotizacionItems,
    setExamenesNoEncontrados,
    examenesNoEncontrados,
    previewCotizacionItems,
  } = useVentasContext();
  const { listarSedes } = useSedes();
  const { buscarExamenes, error: errorPrecios } = usePrecios();

  const [resolviendo, setResolviendo] = useState(false);
  const [errorResolucion, setErrorResolucion] = useState<string | null>(null);
  const [nEncontrados, setNEncontrados] = useState<number | null>(null);
  const [nPendientes, setNPendientes] = useState<number | null>(null);
  const [nTextos, setNTextos] = useState<number | null>(null);
  const [puedeContinuar, setPuedeContinuar] = useState(false);
  const [hintVincCatalogo, setHintVincCatalogo] = useState<string | null>(null);

  const volver = () => {
    setCotizacionArchivoPreview(null);
    router.back();
  };

  useEffect(() => {
    if (!cotizacionArchivoPreview) return;
    if (cotizacionArchivoPreview.kind === 'pdf') {
      setPreviewCotizacionItems(null);
      setExamenesNoEncontrados(null);
      setNEncontrados(null);
      setNPendientes(null);
      setNTextos(null);
      setPuedeContinuar(true);
      return;
    }
    let cancelled = false;
    (async () => {
      setResolviendo(true);
      setErrorResolucion(null);
      setHintVincCatalogo(null);
      try {
        const sedes = await listarSedes();
        if (cancelled) return;
        const activa = sedes.find((s) => s.activa) ?? sedes[0];
        if (!activa) {
          setErrorResolucion('No hay sede configurada. Asigne al menos una sede activa en el sistema.');
          setNEncontrados(0);
          setNPendientes(0);
          setNTextos(0);
          setPuedeContinuar(false);
          return;
        }
        const textos = extraerTextosExamenDesdeSheetsProtocolo(cotizacionArchivoPreview.sheets);
        setNTextos(textos.length);
        if (textos.length === 0) {
          setPreviewCotizacionItems([]);
          setExamenesNoEncontrados([]);
          setNEncontrados(0);
          setNPendientes(0);
          setPuedeContinuar(true);
          return;
        }
        const { items, noEncontrados } = await resolverItemsCotizacionDesdeProtocolo(
          activa.id,
          textos,
          buscarExamenes
        );
        if (cancelled) return;
        setPreviewCotizacionItems(
          items.map((it) => ({
            ...it,
            precio_base: it.precio_base,
            precio_final: it.precio_final,
          }))
        );
        setExamenesNoEncontrados(noEncontrados.map((nombre) => ({ nombre, pacientes: [] })));
        setNEncontrados(items.length);
        setNPendientes(noEncontrados.length);
        setPuedeContinuar(true);

        if (
          !cancelled &&
          items.length === 0 &&
          textos.length > 0 &&
          noEncontrados.length === textos.length
        ) {
          const probe = await buscarExamenes(activa.id, 'gluco');
          if (!cancelled) {
            setHintVincCatalogo(
              probe.length > 0
                ? `El servidor devolvió datos (prueba «gluco»: ${probe.length} resultado(s)), pero no se vinculó ningún texto del protocolo. Recargue sin caché (p. ej. Ctrl+F5 en web) o inicie Expo con npx expo start --clear por si la app usa código antiguo.`
                : `No hubo resultados en /api/precios/buscar ni con la prueba «gluco». Revise que esté logueado, que la sede sea la correcta y que EXPO_PUBLIC_API_URL apunte a su backend (npm run web / build reciente). Si el servidor no está actualizado, despliegue el último backend (búsqueda de exámenes).`
            );
          }
        } else if (!cancelled) {
          setHintVincCatalogo(null);
        }
      } catch (e: unknown) {
        if (!cancelled) {
          setErrorResolucion(e instanceof Error ? e.message : 'Error al vincular con el catálogo');
          setPuedeContinuar(false);
        }
      } finally {
        if (!cancelled) setResolviendo(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cotizacionArchivoPreview, listarSedes, buscarExamenes, setExamenesNoEncontrados, setPreviewCotizacionItems]);

  const abrirRevisarPerfiles = () => {
    router.push('/revisar-perfiles-cotizacion');
  };

  if (!cotizacionArchivoPreview) {
    return (
      <TuSaludScreenShell
        title="Vista previa"
        onBack={volver}
        maxContentWidth={IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH}
        headerSubtitle={<ThemedText>No hay datos de importación.</ThemedText>}
      >
        <ImportArchivoPreviewContentChrome>
          <ThemedText style={styles.empty}>
            Suba un archivo desde Cotizaciones o vuelva atrás. Si cerró la app, vuelva a importar el archivo.
          </ThemedText>
        </ImportArchivoPreviewContentChrome>
      </TuSaludScreenShell>
    );
  }

  const kindLabel = cotizacionArchivoPreview.kind === 'excel' ? 'Excel' : 'PDF';

  return (
    <TuSaludScreenShell
      title="Revisar archivo"
      onBack={volver}
      maxContentWidth={IMPORT_ARCHIVO_PREVIEW_MAX_WIDTH}
      headerSubtitle={
        <ThemedText style={styles.headerFile} numberOfLines={2} ellipsizeMode="middle">
          {kindLabel} · {cotizacionArchivoPreview.fileName}
        </ThemedText>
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
                style={[
                  styles.footerBtnSecondary,
                  { borderColor: primaryColor + '55' },
                ]}
                onPress={volver}
                activeOpacity={0.85}
              >
                <ThemedText style={{ color: primaryColor, fontSize: 16, fontWeight: '600' }}>Cerrar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.footerBtn,
                  { backgroundColor: !puedeContinuar || resolviendo ? '#94a3b8' : primaryColor },
                ]}
                onPress={abrirRevisarPerfiles}
                activeOpacity={0.85}
                disabled={!puedeContinuar || resolviendo}
              >
                <ThemedText lightColor="#ffffff" darkColor="#ffffff" style={styles.footerBtnText}>
                  Revisar perfiles
                </ThemedText>
                <Ionicons name="arrow-forward" size={20} color="#fff" style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            </View>
          </ImportArchivoPreviewFooterSlot>
        </View>
      }
    >
      <ImportArchivoPreviewContentChrome>
        {cotizacionArchivoPreview.kind === 'excel' && (
          <View
            style={[
              styles.summary,
              { borderColor: borderColor + 'cc', backgroundColor: colorScheme === 'light' ? primaryColor + '06' : cardBackground },
            ]}
          >
            {resolviendo && (
              <View style={styles.rowCenter}>
                <ActivityIndicator size="small" color={primaryColor} />
                <ThemedText style={styles.summaryBody}>Vinculando con el catálogo…</ThemedText>
              </View>
            )}
            {errorResolucion && !resolviendo && (
              <ThemedText style={[styles.summaryBody, { color: '#b91c1c' }]}>{errorResolucion}</ThemedText>
            )}
            {errorPrecios && !resolviendo && (
              <ThemedText style={[styles.summaryBody, { color: '#b91c1c', marginTop: 6 }]}>
                {errorPrecios}
              </ThemedText>
            )}
            {hintVincCatalogo && !resolviendo && !errorResolucion && (
              <ThemedText style={[styles.summaryBody, { color: '#92400e', marginTop: 8, opacity: 0.95 }]}>
                {hintVincCatalogo}
              </ThemedText>
            )}
            {!resolviendo && nTextos !== null && nTextos === 0 && !errorResolucion && (
              <ThemedText style={styles.summaryBody}>
                No se detectaron filas con marcas (X) en el protocolo. Aún puede continuar y armar la cotización a mano.
              </ThemedText>
            )}
            {!resolviendo && nTextos != null && nTextos > 0 && nEncontrados != null && (
              <>
                <View style={styles.summaryKpis}>
                  <ThemedText style={styles.kpiLine}>
                    <ThemedText style={{ fontWeight: '700', color: primaryColor }}>{nEncontrados}</ThemedText>
                    {'  '}
                    <ThemedText style={styles.kpiRest}>vinculados al catálogo</ThemedText>
                  </ThemedText>
                  {nPendientes != null && nPendientes > 0 && (
                    <ThemedText style={[styles.kpiPend, { color: primaryColor, opacity: 0.8 }]}>
                      {nPendientes} {nPendientes === 1 ? 'texto' : 'textos'} sin coincidencia
                    </ThemedText>
                  )}
                </View>
                {nEncontrados > 0 && (previewCotizacionItems?.length ?? 0) > 0 && (
                  <View style={styles.namePreview}>
                    {(previewCotizacionItems ?? []).slice(0, 4).map((it, idx) => (
                      <ThemedText key={`pv-${it.examen_id}-${idx}`} style={styles.nameLine} numberOfLines={1}>
                        {`${(it.nombre || `Examen #${it.examen_id}`).replace(/\s+/g, ' ').trim()}  ·  S/ ${Number(
                          it.precio_final
                        ).toFixed(2)}`}
                      </ThemedText>
                    ))}
                    {(previewCotizacionItems?.length ?? 0) > 4 && (
                      <ThemedText style={styles.nameMore}>
                        +{(previewCotizacionItems?.length ?? 0) - 4} más
                      </ThemedText>
                    )}
                  </View>
                )}
                <ThemedText style={styles.summaryHint}>
                  Siguiente paso: revisar los perfiles detectados y asignarles un precio (S/ 0 por defecto).
                  Luego elige la empresa o un pedido.
                </ThemedText>
                {nPendientes != null && nPendientes > 0 && (examenesNoEncontrados?.length ?? 0) > 0 && (
                  <TouchableOpacity
                    style={[styles.linkRow, { borderColor: borderColor }]}
                    onPress={() => router.push({ pathname: '/examenes-no-encontrados', params: { origen: 'cotizacion' } })}
                    activeOpacity={0.75}
                  >
                    <ThemedText style={[styles.linkText, { color: primaryColor }]}>
                      Revisar textos sin coincidencia ({examenesNoEncontrados!.length})
                    </ThemedText>
                    <Ionicons name="chevron-forward" size={16} color={primaryColor} style={{ opacity: 0.7 }} />
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>
        )}
        {cotizacionArchivoPreview.kind === 'pdf' && (
          <ThemedText style={styles.pdfNote}>
            Vista previa del PDF. La vinculación automática con el catálogo se hace con un Excel de protocolo (hojas con
            marcas). Aquí solo revisa el contenido extraído.
          </ThemedText>
        )}
        <CotizacionArchivoPreviewBody preview={cotizacionArchivoPreview} previewContext="cotizaciones" />
      </ImportArchivoPreviewContentChrome>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  headerFile: { fontSize: 14, opacity: 0.88, lineHeight: 20 },
  empty: { fontSize: 15, lineHeight: 22 },
  summary: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    marginBottom: 16,
  },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  summaryBody: { fontSize: 14, lineHeight: 21, opacity: 0.92 },
  summaryKpis: { gap: 4, marginBottom: 10 },
  kpiLine: { fontSize: 16, lineHeight: 22 },
  kpiRest: { fontSize: 15, opacity: 0.88 },
  kpiPend: { fontSize: 13, opacity: 0.75 },
  namePreview: { gap: 6, marginTop: 2, marginBottom: 6 },
  nameLine: { fontSize: 13, lineHeight: 18, opacity: 0.9 },
  nameMore: { fontSize: 12, opacity: 0.55, marginTop: 2 },
  summaryHint: { fontSize: 12, opacity: 0.6, marginTop: 4 },
  linkRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  linkText: { flex: 1, fontSize: 14, fontWeight: '600' },
  pdfNote: { fontSize: 14, lineHeight: 21, opacity: 0.85, marginBottom: 16 },
  footer: {
    width: '100%',
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerButtons: { flexDirection: 'row', gap: 10, width: '100%' },
  footerBtnSecondary: {
    flex: 0.4,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  footerBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
});
