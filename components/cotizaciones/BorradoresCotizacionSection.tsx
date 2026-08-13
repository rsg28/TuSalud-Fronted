/**
 * Panel de propuestas de cotización (lista + subir + acciones).
 *
 * Cada propuesta puede asignarse a una empresa. El listado permite filtrar
 * por empresa (todas / sin empresa / empresa específica) y descargar en
 * bloque todas las propuestas filtradas en un único Excel con formato GF
 * (una hoja por propuesta).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useBorradoresCotizacion } from '@/hooks/useBorradoresCotizacion';
import { useProtocoloImporter, type ImporterAsset } from '@/hooks/useProtocoloImporter';
import { type Empresa } from '@/hooks/useEmpresas';
import type { BorradorCotizacionResumen } from '@/services/api';
import { ChunkedBorradorUploadError } from '@/lib/chunkedBorradorUpload';
import { failureMessageWithSafety, stageLabelArchivo } from '@/lib/uploadSafety';
import { agregarBorradorAlWorkbookGf } from '@/lib/exportarBorradorGf';
import { getTuSaludLogoBase64ForExcel } from '@/lib/assetLogo';
import { EmpresaPickerModal } from '@/components/cotizaciones/EmpresaPickerModal';
import { storage } from '@/services/storage';
import ExcelJS from 'exceljs';

type AvisoFlash = { mensaje: string };
type FiltroEmpresa = 'TODAS' | 'SIN_EMPRESA' | number;
type Estado = 'listo' | 'incompleto' | 'sin_items';
type PendienteNombre = {
  preview: import('@/hooks/useProtocoloImporter').ArchivoProtocoloPreview;
  asset: ImporterAsset;
  nombre: string;
};

function humanBytes(n: number): string {
  if (!n || n <= 0) return '0 B';
  const kb = n / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(kb / 1024 >= 100 ? 0 : 1)} MB`;
}

function humanFecha(iso: string | undefined | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday)
    return `Hoy ${d.getHours().toString().padStart(2, '0')}:${d
      .getMinutes()
      .toString()
      .padStart(2, '0')}`;
  return d.toLocaleDateString();
}

function estadoDe(b: BorradorCotizacionResumen): Estado {
  const total = (b.resumen?.perfiles_total || 0) + (b.resumen?.examenes_total || 0);
  if (total === 0) return 'sin_items';
  if (b.resumen?.puede_adjuntar) return 'listo';
  return 'incompleto';
}

function sanitizarNombreArchivo(base: string): string {
  return (base || 'propuestas')
    .replace(/\.(xlsx|xls|docx|doc|pdf)$/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80) || 'propuestas';
}

export function BorradoresCotizacionPanel() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const surfaceRaised = useThemeColor({ light: '#ffffff', dark: '#131b25' }, 'cardBackground');

  const {
    borradores,
    cargando,
    error,
    subiendo,
    progreso,
    recargar,
    eliminar,
    urlDescarga,
    obtenerDetalle,
    asignarEmpresa,
    subirBorradorDesdePreview,
    resetProgreso,
  } = useBorradoresCotizacion();
  const { elegirYParsear, cargando: cargandoImporter, progresoSubida: progresoImporter } =
    useProtocoloImporter();

  const [avisoFlash, setAvisoFlash] = useState<AvisoFlash | null>(null);
  const [eliminarTarget, setEliminarTarget] = useState<BorradorCotizacionResumen | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const avisoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [busqueda, setBusqueda] = useState('');
  const [filtroEmpresa, setFiltroEmpresa] = useState<FiltroEmpresa>('TODAS');

  const [asignarTarget, setAsignarTarget] = useState<BorradorCotizacionResumen | null>(null);
  const [descargandoBulk, setDescargandoBulk] = useState(false);
  const [pendienteNombre, setPendienteNombre] = useState<PendienteNombre | null>(null);
  const [confirmandoNombre, setConfirmandoNombre] = useState(false);

  const limpiarAviso = () => {
    if (avisoTimerRef.current) {
      clearTimeout(avisoTimerRef.current);
      avisoTimerRef.current = null;
    }
    setAvisoFlash(null);
  };

  const mostrarAviso = (mensaje: string) => {
    if (avisoTimerRef.current) clearTimeout(avisoTimerRef.current);
    setAvisoFlash({ mensaje });
    avisoTimerRef.current = setTimeout(() => {
      setAvisoFlash(null);
      avisoTimerRef.current = null;
    }, 2200);
  };

  useEffect(() => {
    recargar().catch(() => {});
    return () => {
      if (avisoTimerRef.current) clearTimeout(avisoTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const abrirDetalle = (brdId: string) => {
    router.push({ pathname: '/borrador-cotizacion', params: { id: brdId } });
  };

  const handleSubir = async () => {
    limpiarAviso();
    const assetBox: { current: ImporterAsset | null } = { current: null };
    const preview = await elegirYParsear({
      context: 'cotizacion',
      onAsset: (a) => {
        assetBox.current = a;
      },
    });
    const asset = assetBox.current;
    if (!preview || !asset) return;
    const sugerido = String(asset.name || preview.fileName || 'Propuesta')
      .replace(/\.(xlsx|xls|docx|doc|pdf)$/i, '')
      .trim();
    setPendienteNombre({
      preview,
      asset,
      nombre: sugerido || 'Propuesta',
    });
  };

  const confirmarSubidaConNombre = async () => {
    if (!pendienteNombre || confirmandoNombre) return;
    const nombre = pendienteNombre.nombre.trim();
    if (!nombre) {
      Alert.alert('Nombre requerido', 'Escribe un nombre para guardar esta cotización/propuesta.');
      return;
    }
    setConfirmandoNombre(true);
    /** Límite total de análisis + subida (evita colgarse en archivos difíciles). */
    const SUBIR_PROPUESTA_TIMEOUT_MS = 15_000;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        subirBorradorDesdePreview({
          preview: pendienteNombre.preview,
          asset: pendienteNombre.asset,
          nombreCotizacion: nombre,
        }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(
              new Error(
                'La lectura/subida superó 15 segundos. Intenta de nuevo o usa un archivo más liviano.'
              )
            );
          }, SUBIR_PROPUESTA_TIMEOUT_MS);
        }),
      ]);
      setPendienteNombre(null);
      mostrarAviso('Propuesta subida exitosamente');
    } catch (e) {
      const err = e instanceof Error ? e : new Error('No se pudo subir la propuesta');
      let titulo = 'No se pudo subir la propuesta';
      let cuerpo = err.message;
      if (/15 segundos|superó 15/i.test(err.message)) {
        titulo = 'Tiempo agotado';
        cuerpo = err.message;
      } else if (err instanceof ChunkedBorradorUploadError) {
        titulo =
          err.kind === 'firewall'
            ? 'La red bloquea la subida'
            : err.kind === 'network'
              ? 'Sin conexión estable'
              : err.kind === 'timeout'
                ? 'La subida tardó demasiado'
                : 'No se pudo subir la propuesta';
        cuerpo = failureMessageWithSafety(
          err.kind,
          err.message,
          stageLabelArchivo(err.stage, err.chunkIndex)
        );
      }
      Alert.alert(titulo, cuerpo);
    } finally {
      if (timeoutId != null) clearTimeout(timeoutId);
      setConfirmandoNombre(false);
      resetProgreso();
    }
  };

  const handleEliminar = (b: BorradorCotizacionResumen) => setEliminarTarget(b);

  const confirmarEliminar = async () => {
    if (!eliminarTarget || eliminando) return;
    if (!eliminarTarget.id) {
      Alert.alert('Error', 'Esta propuesta no tiene un identificador válido.');
      return;
    }
    setEliminando(true);
    try {
      await eliminar(eliminarTarget.id);
      setEliminarTarget(null);
      mostrarAviso('Propuesta eliminada');
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo eliminar.');
    } finally {
      setEliminando(false);
    }
  };

  const handleDescargar = async (b: BorradorCotizacionResumen) => {
    try {
      const url = await urlDescarga(b.id);
      if (Platform.OS === 'web') window.open(url, '_blank');
      else await Linking.openURL(url);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo obtener la URL.');
    }
  };

  const abrirAsignar = (b: BorradorCotizacionResumen) => {
    setAsignarTarget(b);
  };

  const cerrarAsignar = () => setAsignarTarget(null);

  const confirmarAsignarEmpresa = async (empresa: Empresa | null) => {
    if (!asignarTarget) return;
    const brdId = asignarTarget.id;
    try {
      await asignarEmpresa(brdId, {
        empresa_id: empresa?.id ?? null,
        empresa_nombre: empresa?.razon_social ?? null,
        empresa_ruc: empresa?.ruc ?? null,
      });
      setAsignarTarget(null);
      mostrarAviso(
        empresa ? `Empresa asignada: ${empresa.razon_social}` : 'Empresa desvinculada'
      );
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo asignar la empresa.');
      throw e;
    }
  };

  const busquedaTrim = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => {
    return borradores.filter((b) => {
      if (busquedaTrim) {
        const hay = `${b.nombre_archivo ?? ''} ${b.empresa_nombre ?? ''}`.toLowerCase();
        if (!hay.includes(busquedaTrim)) return false;
      }
      if (filtroEmpresa === 'SIN_EMPRESA') {
        if (b.empresa_id) return false;
      } else if (filtroEmpresa !== 'TODAS') {
        if (b.empresa_id !== filtroEmpresa) return false;
      }
      return true;
    });
  }, [borradores, busquedaTrim, filtroEmpresa]);

  const stats = useMemo(() => {
    const t = borradores.length;
    let listos = 0;
    let conEmpresa = 0;
    const empresasSet = new Set<number>();
    for (const b of borradores) {
      if (b.resumen?.puede_adjuntar) listos++;
      if (b.empresa_id) {
        conEmpresa++;
        empresasSet.add(b.empresa_id);
      }
    }
    return { total: t, listos, conEmpresa, empresas: empresasSet.size };
  }, [borradores]);

  // Empresas presentes en los borradores: chips del filtro (sin catálogo completo).
  const empresasEnBorradores = useMemo(() => {
    const map = new Map<number, { nombre: string; count: number }>();
    for (const b of borradores) {
      if (b.empresa_id && b.empresa_nombre) {
        const prev = map.get(b.empresa_id);
        if (prev) prev.count += 1;
        else map.set(b.empresa_id, { nombre: b.empresa_nombre, count: 1 });
      }
    }
    return Array.from(map.entries())
      .map(([id, v]) => ({ id, nombre: v.nombre, count: v.count }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [borradores]);

  const sinEmpresaCount = useMemo(
    () => borradores.filter((b) => !b.empresa_id).length,
    [borradores]
  );

  const filtroEmpresaLabel = useMemo(() => {
    if (filtroEmpresa === 'TODAS') return 'Todas';
    if (filtroEmpresa === 'SIN_EMPRESA') return 'Sin empresa';
    const match = empresasEnBorradores.find((e) => e.id === filtroEmpresa);
    return match?.nombre || 'Empresa';
  }, [filtroEmpresa, empresasEnBorradores]);

  const [busquedaEmpresaFiltro, setBusquedaEmpresaFiltro] = useState('');
  const empresasFiltroVisibles = useMemo(() => {
    const q = busquedaEmpresaFiltro.trim().toLowerCase();
    if (!q) return empresasEnBorradores;
    return empresasEnBorradores.filter((e) => e.nombre.toLowerCase().includes(q));
  }, [empresasEnBorradores, busquedaEmpresaFiltro]);

  const puedeDescargarBulk = filtrados.length > 0 && Platform.OS === 'web';
  const bulkLabel = useMemo(() => {
    const n = filtrados.length;
    if (filtroEmpresa === 'TODAS') return `Descargar GF Consultor (${n})`;
    if (filtroEmpresa === 'SIN_EMPRESA') return `Descargar sin empresa (${n})`;
    return `GF Consultor · ${filtroEmpresaLabel} (${n})`;
  }, [filtrados.length, filtroEmpresa, filtroEmpresaLabel]);

  const handleDescargarBulk = async () => {
    if (!puedeDescargarBulk || descargandoBulk) return;
    if (Platform.OS !== 'web') {
      Alert.alert(
        'Disponible en web',
        'La descarga consolidada en formato GF está disponible solo en la versión web.'
      );
      return;
    }
    setDescargandoBulk(true);
    try {
      const logoBase64 = getTuSaludLogoBase64ForExcel();
      const token = await storage.getToken();
      const wb = new ExcelJS.Workbook();
      wb.creator = 'TuSalud';
      wb.created = new Date();
      for (const b of filtrados) {
        try {
          const detalle = await obtenerDetalle(b.id);
          await agregarBorradorAlWorkbookGf(wb, detalle, {
            logoBase64,
            empresaRuc: detalle.empresa_ruc || b.empresa_ruc || null,
            sheetName:
              b.empresa_nombre?.trim() ||
              detalle.nombre_archivo ||
              b.nombre_archivo ||
              b.id,
            token: token || null,
          });
        } catch (err) {
          console.warn('[borradores][bulk] Falló propuesta', b.id, err);
        }
      }
      if (wb.worksheets.length === 0) {
        Alert.alert(
          'Sin propuestas',
          'Ninguna propuesta pudo agregarse al Excel. Revisa que tengan ítems válidos.'
        );
        return;
      }
      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const contexto =
        filtroEmpresa === 'TODAS'
          ? 'todas'
          : filtroEmpresa === 'SIN_EMPRESA'
            ? 'sin_empresa'
            : sanitizarNombreArchivo(filtroEmpresaLabel);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `propuestas_gf_${contexto}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      mostrarAviso(`Descargadas ${wb.worksheets.length} propuestas en un Excel`);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'No se pudo generar el Excel.');
    } finally {
      setDescargandoBulk(false);
    }
  };

  const subiendoAlgo = subiendo || cargandoImporter;

  return (
    <View style={styles.root}>
      {/* Encabezado descriptivo */}
      <View
        style={[
          styles.heroCard,
          { backgroundColor: surfaceRaised, borderColor: borderSoft },
        ]}
      >
        <View style={styles.heroCopy}>
          <ThemedText style={styles.heroTitle}>Propuestas de cotización</ThemedText>
          <ThemedText style={[styles.heroText, { color: textMuted }]}>
            Sube un PDF, Excel o Word con la propuesta del cliente. Se guarda en tu
            carpeta personal y se compara con la base de datos. Cuando todo esté
            vinculado, la adjuntas a un pedido.
          </ThemedText>
        </View>
        <View style={styles.heroActions}>
          <TouchableOpacity
            style={[
              styles.btnSubir,
              { backgroundColor: primaryColor, opacity: subiendoAlgo ? 0.6 : 1 },
            ]}
            onPress={handleSubir}
            disabled={subiendoAlgo}
            activeOpacity={0.85}
          >
            {subiendoAlgo ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Ionicons name="cloud-upload-outline" size={18} color="#fff" />
            )}
            <ThemedText style={styles.btnSubirText}>
              {subiendoAlgo ? 'Procesando…' : 'Subir propuesta'}
            </ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.btnManual,
              { borderColor: primaryColor + '55', backgroundColor: primaryColor + '10' },
            ]}
            onPress={() => router.push('/nueva-cotizacion')}
            activeOpacity={0.85}
          >
            <Ionicons name="create-outline" size={18} color={primaryColor} />
            <ThemedText style={[styles.btnManualText, { color: primaryColor }]}>
              Cotización manual
            </ThemedText>
          </TouchableOpacity>
        </View>
      </View>

      {/* Stat cards */}
      <View style={styles.statsRow}>
        <StatCard
          label="Total"
          value={String(stats.total)}
          icon="folder-open-outline"
          color={primaryColor as string}
          bg={surfaceRaised as string}
          border={borderSoft as string}
        />
        <StatCard
          label="Listas"
          value={String(stats.listos)}
          icon="checkmark-done-outline"
          color="#16a34a"
          bg={surfaceRaised as string}
          border={borderSoft as string}
        />
        <StatCard
          label="Con empresa"
          value={`${stats.conEmpresa}`}
          hint={`${stats.empresas} empresa${stats.empresas === 1 ? '' : 's'}`}
          icon="business-outline"
          color="#0ea5e9"
          bg={surfaceRaised as string}
          border={borderSoft as string}
        />
      </View>

      {subiendoAlgo && (
        <View
          style={[
            styles.progresoBanner,
            {
              backgroundColor:
                progreso.fase === 'subiendo' && progreso.retrying
                  ? '#f59e0b18'
                  : primaryColor + '10',
              borderColor:
                progreso.fase === 'subiendo' && progreso.retrying
                  ? '#f59e0b'
                  : primaryColor + '40',
            },
          ]}
        >
          <ActivityIndicator size="small" color={primaryColor} />
          <View style={styles.progresoTexts}>
            <ThemedText style={[styles.progresoTitulo, { color: primaryColor }]}>
              {progresoImporter?.message ||
                (progreso.fase !== 'inicial' && 'mensaje' in progreso
                  ? progreso.mensaje
                  : 'Procesando…')}
            </ThemedText>
            {progreso.fase === 'subiendo' && progreso.warning ? (
              <ThemedText style={styles.progresoWarn}>{progreso.warning}</ThemedText>
            ) : null}
          </View>
        </View>
      )}

      {!subiendoAlgo && avisoFlash ? (
        <View
          style={[
            styles.exitoBanner,
            { backgroundColor: '#16a34a12', borderColor: '#16a34a40' },
          ]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
          <ThemedText style={styles.exitoTitulo}>{avisoFlash.mensaje}</ThemedText>
        </View>
      ) : null}

      {/* Filtros: búsqueda + empresa */}
      <View
        style={[
          styles.filtrosCard,
          { backgroundColor: surfaceRaised, borderColor: borderSoft },
        ]}
      >
        <View style={[styles.searchBox, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
          <Ionicons name="search" size={16} color={textMuted as string} />
          <TextInput
            value={busqueda}
            onChangeText={setBusqueda}
            placeholder="Buscar por nombre de propuesta…"
            placeholderTextColor={textMuted as string}
            style={{ flex: 1, color: textColor as string, fontSize: 14 }}
          />
          {busqueda ? (
            <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={textMuted as string} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.empresaFiltroBlock}>
          <View style={styles.empresaFiltroHead}>
            <Ionicons name="business-outline" size={15} color={textMuted as string} />
            <ThemedText style={[styles.empresaFiltroLabel, { color: textMuted }]}>
              Filtrar por empresa
            </ThemedText>
            {filtroEmpresa !== 'TODAS' ? (
              <TouchableOpacity
                onPress={() => setFiltroEmpresa('TODAS')}
                hitSlop={8}
                style={styles.limpiarFiltro}
              >
                <ThemedText style={[styles.limpiarFiltroTxt, { color: primaryColor }]}>
                  Ver todas
                </ThemedText>
              </TouchableOpacity>
            ) : null}
          </View>

          {empresasEnBorradores.length >= 6 ? (
            <View
              style={[
                styles.empresaSearchMini,
                { borderColor: borderSoft, backgroundColor: surfaceSubtle },
              ]}
            >
              <Ionicons name="search" size={13} color={textMuted as string} />
              <TextInput
                value={busquedaEmpresaFiltro}
                onChangeText={setBusquedaEmpresaFiltro}
                placeholder="Escribe el nombre de la empresa…"
                placeholderTextColor={textMuted as string}
                style={{ flex: 1, color: textColor as string, fontSize: 13 }}
              />
              {busquedaEmpresaFiltro ? (
                <TouchableOpacity onPress={() => setBusquedaEmpresaFiltro('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={15} color={textMuted as string} />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            <FiltroChip
              label="Todas"
              count={borradores.length}
              active={filtroEmpresa === 'TODAS'}
              onPress={() => setFiltroEmpresa('TODAS')}
              primary={primaryColor as string}
              border={borderSoft as string}
              muted={textMuted as string}
              subtle={surfaceSubtle as string}
            />
            {sinEmpresaCount > 0 ? (
              <FiltroChip
                label="Sin empresa"
                count={sinEmpresaCount}
                active={filtroEmpresa === 'SIN_EMPRESA'}
                onPress={() => setFiltroEmpresa('SIN_EMPRESA')}
                primary={primaryColor as string}
                border={borderSoft as string}
                muted={textMuted as string}
                subtle={surfaceSubtle as string}
              />
            ) : null}
            {empresasFiltroVisibles.map((e) => (
              <FiltroChip
                key={e.id}
                label={e.nombre}
                count={e.count}
                active={filtroEmpresa === e.id}
                onPress={() => setFiltroEmpresa(e.id)}
                primary={primaryColor as string}
                border={borderSoft as string}
                muted={textMuted as string}
                subtle={surfaceSubtle as string}
              />
            ))}
          </ScrollView>

          {busquedaEmpresaFiltro.trim() && empresasFiltroVisibles.length === 0 ? (
            <ThemedText style={[styles.empresaVacia, { color: textMuted }]}>
              No hay empresas con ese nombre
            </ThemedText>
          ) : null}
        </View>

        <View style={styles.filtrosActions}>
          <TouchableOpacity
            onPress={handleDescargarBulk}
            disabled={!puedeDescargarBulk || descargandoBulk}
            activeOpacity={0.85}
            style={[
              styles.btnBulk,
              {
                backgroundColor: puedeDescargarBulk ? primaryColor : primaryColor + '40',
                opacity: descargandoBulk ? 0.7 : 1,
                flex: 1,
              },
            ]}
          >
            {descargandoBulk ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="download-outline" size={16} color="#fff" />
            )}
            <ThemedText style={styles.btnBulkText} numberOfLines={1}>
              {descargandoBulk ? 'Generando…' : bulkLabel}
            </ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => recargar().catch(() => {})}
            hitSlop={8}
            style={[styles.refreshBtn, { borderColor: borderSoft }]}
          >
            <Ionicons name="refresh-outline" size={18} color={primaryColor} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Contador arriba del listado */}
      <View style={styles.listHead}>
        <ThemedText style={[styles.listTitle, { color: textMuted }]}>
          {filtrados.length === borradores.length
            ? `${borradores.length} ${borradores.length === 1 ? 'propuesta' : 'propuestas'}`
            : `${filtrados.length} de ${borradores.length}`}
          {filtroEmpresa !== 'TODAS' ? ` · ${filtroEmpresaLabel}` : ''}
        </ThemedText>
      </View>

      {cargando && borradores.length === 0 && (
        <View style={styles.centered}>
          <ActivityIndicator color={primaryColor} />
        </View>
      )}

      {error && (
        <View style={[styles.errorBox, { borderColor: '#dc262640' }]}>
          <Ionicons name="alert-circle" size={16} color="#dc2626" />
          <ThemedText style={styles.errorText}>{error}</ThemedText>
          <TouchableOpacity onPress={recargar} style={styles.retryLink}>
            <ThemedText style={[styles.retryLinkText, { color: primaryColor }]}>
              Reintentar
            </ThemedText>
          </TouchableOpacity>
        </View>
      )}

      {!cargando && filtrados.length === 0 && !error && (
        <View
          style={[
            styles.emptyBox,
            { borderColor: borderSoft, backgroundColor: surfaceRaised },
          ]}
        >
          <View
            style={[
              styles.emptyIconWrap,
              { backgroundColor: primaryColor + '15' },
            ]}
          >
            <Ionicons
              name={
                borradores.length === 0 ? 'document-attach-outline' : 'search-outline'
              }
              size={26}
              color={primaryColor}
            />
          </View>
          <ThemedText style={styles.emptyTitle}>
            {borradores.length === 0 ? 'No hay propuestas' : 'Sin resultados'}
          </ThemedText>
          <ThemedText style={[styles.emptyText, { color: textMuted }]}>
            {borradores.length === 0
              ? 'Aún no has subido ninguna propuesta. Toca “Subir propuesta” para comenzar.'
              : 'Ajusta la búsqueda o el filtro para ver otras propuestas.'}
          </ThemedText>
        </View>
      )}

      {filtrados.map((b) => {
        const estado = estadoDe(b);
        const color =
          estado === 'listo' ? '#16a34a' : estado === 'incompleto' ? '#f59e0b' : '#94a3b8';
        const label =
          estado === 'listo'
            ? 'Lista para usar en pedidos'
            : estado === 'incompleto'
              ? 'Requiere revisión'
              : 'Sin ítems detectados';
        const empresaTxt = b.empresa_nombre?.trim();
        return (
          <View
            key={b.id}
            style={[
              styles.card,
              {
                backgroundColor: surfaceRaised,
                borderColor: borderSoft,
                borderLeftColor: color,
              },
            ]}
          >
            <TouchableOpacity
              style={styles.cardMain}
              onPress={() => abrirDetalle(b.id)}
              activeOpacity={0.75}
            >
              <View style={styles.cardHeader}>
                <View
                  style={[
                    styles.cardIconWrap,
                    { backgroundColor: primaryColor + '15' },
                  ]}
                >
                  <Ionicons
                    name={
                      b.mime_type?.includes('pdf')
                        ? 'document-text-outline'
                        : b.mime_type?.includes('word')
                          ? 'document-outline'
                          : 'grid-outline'
                    }
                    size={16}
                    color={primaryColor}
                  />
                </View>
                <ThemedText style={styles.cardNombre} numberOfLines={2}>
                  {b.nombre_archivo}
                </ThemedText>
                <View style={[styles.badge, { backgroundColor: color + '20' }]}>
                  <View style={[styles.badgeDot, { backgroundColor: color }]} />
                  <ThemedText style={[styles.badgeText, { color }]}>{label}</ThemedText>
                </View>
              </View>

              <View style={styles.cardBody}>
                <TouchableOpacity
                  onPress={(e) => {
                    e.stopPropagation?.();
                    abrirAsignar(b);
                  }}
                  activeOpacity={0.8}
                  style={[
                    styles.empresaChip,
                    {
                      borderColor: empresaTxt ? '#0ea5e955' : borderSoft,
                      backgroundColor: empresaTxt ? '#0ea5e912' : (surfaceSubtle as string),
                    },
                  ]}
                >
                  <Ionicons
                    name={empresaTxt ? 'business' : 'business-outline'}
                    size={13}
                    color={empresaTxt ? '#0ea5e9' : (textMuted as string)}
                  />
                  <ThemedText
                    style={[
                      styles.empresaChipTxt,
                      { color: empresaTxt ? '#0369a1' : (textMuted as string) },
                    ]}
                    numberOfLines={1}
                  >
                    {empresaTxt || 'Asignar empresa'}
                  </ThemedText>
                  <Ionicons
                    name="chevron-forward"
                    size={12}
                    color={empresaTxt ? '#0ea5e9' : (textMuted as string)}
                  />
                </TouchableOpacity>

                <View style={styles.metaRow}>
                  <View style={styles.metaChip}>
                    <Ionicons name="apps-outline" size={11} color={textMuted as string} />
                    <ThemedText style={[styles.metaTxt, { color: textMuted }]}>
                      {b.resumen?.perfiles_matched ?? 0}/{b.resumen?.perfiles_total ?? 0} perfiles
                    </ThemedText>
                  </View>
                  <View style={styles.metaChip}>
                    <Ionicons name="flask-outline" size={11} color={textMuted as string} />
                    <ThemedText style={[styles.metaTxt, { color: textMuted }]}>
                      {b.resumen?.examenes_matched ?? 0}/{b.resumen?.examenes_total ?? 0} exs
                    </ThemedText>
                  </View>
                  <View style={styles.metaChip}>
                    <Ionicons name="time-outline" size={11} color={textMuted as string} />
                    <ThemedText style={[styles.metaTxt, { color: textMuted }]}>
                      {humanFecha(b.updated_at || b.subido_at)}
                    </ThemedText>
                  </View>
                  {b.tamano_bytes > 0 ? (
                    <View style={styles.metaChip}>
                      <Ionicons
                        name="document-outline"
                        size={11}
                        color={textMuted as string}
                      />
                      <ThemedText style={[styles.metaTxt, { color: textMuted }]}>
                        {humanBytes(b.tamano_bytes)}
                      </ThemedText>
                    </View>
                  ) : null}
                </View>
              </View>
            </TouchableOpacity>
            <View style={styles.acciones}>
              <TouchableOpacity
                onPress={() => abrirDetalle(b.id)}
                style={[styles.btnAccion, { borderColor: primaryColor + '55' }]}
              >
                <Ionicons name="eye-outline" size={14} color={primaryColor} />
                <ThemedText style={[styles.btnAccionText, { color: primaryColor }]}>
                  Ver
                </ThemedText>
              </TouchableOpacity>
              {b.tamano_bytes > 0 ? (
                <TouchableOpacity
                  onPress={() => handleDescargar(b)}
                  style={[styles.btnAccion, { borderColor: borderSoft }]}
                >
                  <Ionicons
                    name="download-outline"
                    size={14}
                    color={textMuted as string}
                  />
                  <ThemedText style={[styles.btnAccionText, { color: textMuted }]}>
                    Original
                  </ThemedText>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => handleEliminar(b)}
                style={[styles.btnAccion, { borderColor: '#dc262640' }]}
              >
                <Ionicons name="trash-outline" size={14} color="#dc2626" />
                <ThemedText style={[styles.btnAccionText, { color: '#dc2626' }]}>
                  Eliminar
                </ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}

      {/* Modal eliminar */}
      <Modal
        visible={eliminarTarget != null}
        transparent
        animationType="fade"
        onRequestClose={() => (eliminando ? null : setEliminarTarget(null))}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => (eliminando ? null : setEliminarTarget(null))}
        >
          <Pressable
            style={[
              styles.modalCard,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Eliminar propuesta</ThemedText>
              <TouchableOpacity
                onPress={() => setEliminarTarget(null)}
                disabled={eliminando}
                style={[styles.modalCloseBtn, { backgroundColor: surfaceSubtle }]}
              >
                <Ionicons name="close" size={16} color={textMuted as string} />
              </TouchableOpacity>
            </View>
            <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
              ¿Eliminar “{eliminarTarget?.nombre_archivo}”? Se borrará el archivo y su
              análisis. Esta acción no se puede deshacer.
            </ThemedText>
            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                onPress={() => setEliminarTarget(null)}
                disabled={eliminando}
                style={[styles.btnAccion, { borderColor: borderSoft }]}
              >
                <ThemedText style={[styles.btnAccionText, { color: textMuted }]}>
                  Cancelar
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void confirmarEliminar()}
                disabled={eliminando}
                style={[
                  styles.btnAccion,
                  { borderColor: '#dc262640', backgroundColor: '#dc262610' },
                ]}
              >
                {eliminando ? (
                  <ActivityIndicator size="small" color="#dc2626" />
                ) : (
                  <Ionicons name="trash-outline" size={14} color="#dc2626" />
                )}
                <ThemedText style={[styles.btnAccionText, { color: '#dc2626' }]}>
                  Eliminar
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={pendienteNombre != null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!confirmandoNombre) setPendienteNombre(null);
        }}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            if (!confirmandoNombre) setPendienteNombre(null);
          }}
        >
          <Pressable
            style={[
              styles.modalCard,
              {
                backgroundColor: cardBackground,
                borderColor: borderSoft,
                shadowColor: '#0f172a',
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeroIcon, { backgroundColor: primaryColor + '18' }]}>
                <Ionicons name="pricetag-outline" size={22} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.modalTitle, { color: textColor }]}>
                  Nombre de la cotización
                </ThemedText>
                <ThemedText style={[styles.modalHelp, { color: textMuted }]}>
                  Así se guardará en Propuestas. Puedes editar el nombre sugerido del archivo.
                </ThemedText>
              </View>
            </View>
            <TextInput
              style={[
                styles.nombreInput,
                {
                  borderColor: borderSoft,
                  color: textColor as string,
                  backgroundColor: surfaceSubtle,
                },
              ]}
              value={pendienteNombre?.nombre ?? ''}
              onChangeText={(t) =>
                setPendienteNombre((prev) => (prev ? { ...prev, nombre: t } : prev))
              }
              placeholder="Ej. Propuesta Premier Motors 2026"
              placeholderTextColor={(textMuted as string) + '99'}
              autoFocus
              editable={!confirmandoNombre}
            />
            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                onPress={() => setPendienteNombre(null)}
                disabled={confirmandoNombre}
                style={[styles.btnModalOutline, { borderColor: borderSoft }]}
              >
                <ThemedText style={{ color: textMuted, fontWeight: '600' }}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void confirmarSubidaConNombre()}
                disabled={confirmandoNombre}
                style={[
                  styles.btnModalPrimary,
                  { backgroundColor: primaryColor, opacity: confirmandoNombre ? 0.7 : 1 },
                ]}
              >
                {confirmandoNombre ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="cloud-upload-outline" size={16} color="#fff" />
                )}
                <ThemedText style={{ color: '#fff', fontWeight: '700' }}>
                  {confirmandoNombre ? 'Subiendo…' : 'Guardar y subir'}
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <EmpresaPickerModal
        visible={asignarTarget != null}
        currentEmpresaId={asignarTarget?.empresa_id ?? null}
        subtitulo={asignarTarget?.nombre_archivo}
        onClose={cerrarAsignar}
        onSelect={confirmarAsignarEmpresa}
      />
    </View>
  );
}

/** @deprecated Usar BorradoresCotizacionPanel + página /borradores-cotizacion */
export const BorradoresCotizacionSection = BorradoresCotizacionPanel;

// ─────────────────────────────────────────────────────────────────────────
// Subcomponentes locales (evitan repetición y ayudan a la legibilidad).
// ─────────────────────────────────────────────────────────────────────────
function StatCard({
  label,
  value,
  hint,
  icon,
  color,
  bg,
  border,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  bg: string;
  border: string;
}) {
  return (
    <View
      style={[
        styles.statCard,
        { backgroundColor: bg, borderColor: border },
      ]}
    >
      <View style={[styles.statIconWrap, { backgroundColor: color + '18' }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <ThemedText style={styles.statValue}>{value}</ThemedText>
        <ThemedText style={styles.statLabel}>{label}</ThemedText>
        {hint ? (
          <ThemedText style={styles.statHint}>{hint}</ThemedText>
        ) : null}
      </View>
    </View>
  );
}

function FiltroChip({
  label,
  count,
  active,
  onPress,
  primary,
  border,
  muted,
  subtle,
}: {
  label: string;
  count?: number;
  active: boolean;
  onPress: () => void;
  primary: string;
  border: string;
  muted: string;
  subtle: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={[
        styles.filtroChip,
        {
          borderColor: active ? primary : border,
          backgroundColor: active ? primary : subtle,
        },
      ]}
    >
      <ThemedText
        style={[
          styles.filtroChipLabel,
          { color: active ? '#fff' : muted },
        ]}
        numberOfLines={1}
      >
        {label}
      </ThemedText>
      {count != null ? (
        <View
          style={[
            styles.filtroChipCount,
            { backgroundColor: active ? 'rgba(255,255,255,0.22)' : border },
          ]}
        >
          <ThemedText
            style={[
              styles.filtroChipCountTxt,
              { color: active ? '#fff' : muted },
            ]}
          >
            {count}
          </ThemedText>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

// ─── Estilos ────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { gap: 14 },
  heroCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  heroCopy: { flex: 1, minWidth: 240, gap: 4 },
  heroTitle: { fontSize: 18, fontWeight: '800' },
  heroText: { fontSize: 13, lineHeight: 19 },
  heroActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  btnSubir: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    minWidth: 160,
  },
  btnSubirText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  btnManual: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  btnManualText: { fontSize: 14, fontWeight: '700' },

  statsRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  statCard: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  statIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { fontSize: 20, fontWeight: '800', lineHeight: 22 },
  statLabel: { fontSize: 11.5, fontWeight: '600', opacity: 0.75, marginTop: 1 },
  statHint: { fontSize: 10.5, opacity: 0.6, marginTop: 1 },

  progresoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  progresoTexts: { flex: 1 },
  progresoTitulo: { fontSize: 12, fontWeight: '700' },
  progresoWarn: { fontSize: 11, color: '#b45309', marginTop: 2 },
  exitoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  exitoTitulo: { flex: 1, fontSize: 13, fontWeight: '700', color: '#15803d' },

  filtrosCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
  },
  empresaFiltroBlock: { gap: 10 },
  empresaFiltroHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  empresaFiltroLabel: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
  },
  limpiarFiltro: { paddingHorizontal: 4, paddingVertical: 2 },
  limpiarFiltroTxt: { fontSize: 12, fontWeight: '700' },
  empresaSearchMini: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  filtroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 220,
  },
  filtroChipLabel: { fontSize: 13, fontWeight: '600', maxWidth: 160 },
  filtroChipCount: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  filtroChipCountTxt: { fontSize: 11, fontWeight: '700' },
  empresaVacia: { fontSize: 12, paddingLeft: 2 },
  filtrosActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btnBulk: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 12,
  },
  btnBulkText: { color: '#fff', fontSize: 13, fontWeight: '700', maxWidth: 280 },
  refreshBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
  },

  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  listTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  centered: { padding: 24, alignItems: 'center' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  errorText: { flex: 1, fontSize: 12, color: '#dc2626' },
  retryLink: { paddingHorizontal: 6, paddingVertical: 4 },
  retryLinkText: { fontSize: 12, fontWeight: '600' },
  emptyBox: {
    padding: 28,
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 18, maxWidth: 380 },

  card: {
    borderWidth: 1,
    borderLeftWidth: 3,
    borderRadius: 14,
    padding: 14,
    gap: 12,
  },
  cardMain: { gap: 10 },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  cardIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardNombre: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    minWidth: 140,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 10.5, fontWeight: '700' },

  cardBody: { gap: 8 },
  empresaChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: '100%',
  },
  empresaChipTxt: {
    fontSize: 12,
    fontWeight: '600',
    maxWidth: 260,
  },
  metaRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
  },
  metaTxt: { fontSize: 11, fontWeight: '500' },

  acciones: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  btnAccion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  btnAccionText: { fontSize: 11.5, fontWeight: '600' },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  modalHelp: { fontSize: 12.5, lineHeight: 18 },
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalActionsRow: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  modalHeroIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nombreInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
  },
  btnModalOutline: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnModalPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
});
