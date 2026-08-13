/**
 * Mis archivos de cotizaciones
 *
 * Archivador personal del usuario (típicamente vendedor / manager). Sube
 * archivos de cotizaciones (PDF, Excel, imágenes, etc.), los descarga y los
 * elimina cuando ya no los necesita. El backend guarda cada archivo en
 * `${rol}/${email}/cotizaciones/${nombre}` dentro del bucket S3 del sistema.
 * NO se valida contenido: es solo respaldo.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';

import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { api, type FileUploadProgress, type MiArchivoCotizacion } from '@/services/api';
import { ChunkedFileUploadError } from '@/lib/chunkedFileUpload';
import { classifyError } from '@/lib/uploadLogger';
import {
  failureMessageWithSafety,
  stageLabelArchivo,
} from '@/lib/uploadSafety';
import { storage } from '@/services/storage';
import { useUser } from '@/contexts/UserContext';

const SCREEN_MAX_WIDTH = 960;

function formatearTamano(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatearFecha(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

type FileKind = 'pdf' | 'excel' | 'word' | 'image' | 'archive' | 'other';

function detectarTipo(nombre: string): FileKind {
  const n = nombre.toLowerCase();
  if (/\.pdf$/i.test(n)) return 'pdf';
  if (/\.(xlsx?|csv|ods)$/i.test(n)) return 'excel';
  if (/\.(docx?|odt|rtf)$/i.test(n)) return 'word';
  if (/\.(png|jpe?g|gif|webp|bmp|heic|svg)$/i.test(n)) return 'image';
  if (/\.(zip|rar|7z|tar|gz)$/i.test(n)) return 'archive';
  return 'other';
}

const KIND_META: Record<
  FileKind,
  { icon: keyof typeof Ionicons.glyphMap; color: string; label: string }
> = {
  pdf:     { icon: 'document-text', color: '#dc2626', label: 'PDF' },
  excel:   { icon: 'grid',          color: '#16a34a', label: 'Excel' },
  word:    { icon: 'document',      color: '#2563eb', label: 'Word' },
  image:   { icon: 'image',         color: '#f59e0b', label: 'Imagen' },
  archive: { icon: 'archive',       color: '#7c3aed', label: 'Archivo' },
  other:   { icon: 'document-attach', color: '#64748b', label: 'Otro' },
};

function extensionDe(nombre: string): string {
  const idx = nombre.lastIndexOf('.');
  if (idx === -1) return '';
  return nombre.slice(idx + 1).toUpperCase();
}

type Feedback = { type: 'success' | 'error'; message: string } | null;
type DeleteDialog =
  | { type: 'confirm'; archivo: MiArchivoCotizacion }
  | { type: 'error'; message: string }
  | null;

export default function MisArchivosCotizacionesScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderColor = useThemeColor({ light: '#e2e8f0', dark: '#334155' }, 'border');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const modalSheetBg = useThemeColor({ light: '#ffffff', dark: '#1e293b' }, 'cardBackground');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');
  const isDesktop = useIsDesktop();
  const { user, isVendedor, isManager, isCliente } = useUser();

  const [items, setItems] = useState<MiArchivoCotizacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [subiendo, setSubiendo] = useState(false);
  const [progresoSubida, setProgresoSubida] = useState<FileUploadProgress | null>(null);
  const [descargando, setDescargando] = useState<string | null>(null);
  const [eliminando, setEliminando] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialog>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const puedeUsar = isVendedor || isManager || isCliente;

  const stats = useMemo(() => {
    const totalBytes = items.reduce((s, i) => s + (i.tamano || 0), 0);
    return { count: items.length, totalBytes };
  }, [items]);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const token = await storage.getToken();
      const res = await api.listarMisArchivosCotizaciones(token ?? '');
      setItems(res.files);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudieron cargar los archivos';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (!puedeUsar) return;
    void cargar();
  }, [puedeUsar, cargar]);

  useFocusEffect(
    useCallback(() => {
      if (!puedeUsar) return;
      void cargar();
    }, [puedeUsar, cargar])
  );

  const handleSubir = useCallback(async () => {
    if (subiendo) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        base64: false,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      const nombre = String(asset.name || '').trim();
      if (!nombre) {
        Alert.alert('Nombre inválido', 'El archivo no tiene un nombre reconocible.');
        return;
      }
      const yaExiste = items.some((i) => i.nombre.toLowerCase() === nombre.toLowerCase());
      if (yaExiste) {
        const confirmar = await new Promise<boolean>((resolve) => {
          if (Platform.OS === 'web') {
            resolve(
              typeof window !== 'undefined' && typeof window.confirm === 'function'
                ? window.confirm(
                    `Ya existe un archivo llamado "${nombre}". ¿Sobrescribirlo con el nuevo?`
                  )
                : true
            );
            return;
          }
          Alert.alert(
            'Archivo existente',
            `Ya existe un archivo llamado "${nombre}". ¿Sobrescribirlo con el nuevo?`,
            [
              { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Sobrescribir', style: 'destructive', onPress: () => resolve(true) },
            ]
          );
        });
        if (!confirmar) return;
      }
      setSubiendo(true);
      setProgresoSubida({ phase: 'reading', message: 'Leyendo archivo…' });
      setFeedback(null);
      const token = await storage.getToken();
      await api.subirMiArchivoCotizacion(
        {
          uri: asset.uri,
          name: nombre,
          file: Platform.OS === 'web' ? (asset.file ?? null) : null,
          mimeType: asset.mimeType ?? 'application/octet-stream',
        },
        token ?? '',
        (p) => setProgresoSubida(p)
      );
      setFeedback({ type: 'success', message: `Archivo «${nombre}» guardado.` });
      await cargar();
    } catch (err) {
      // Garantía: si falla a mitad, no queda archivo a medias en S3.
      let mensaje: string;
      if (err instanceof ChunkedFileUploadError) {
        mensaje = failureMessageWithSafety(
          err.kind,
          err.message,
          stageLabelArchivo(err.stage, err.chunkIndex)
        );
      } else {
        const cls = classifyError(err);
        mensaje = failureMessageWithSafety(
          cls.kind,
          err instanceof Error ? err.message : 'No se pudo subir el archivo'
        );
      }
      setFeedback({ type: 'error', message: mensaje });
    } finally {
      setSubiendo(false);
      setProgresoSubida(null);
    }
  }, [items, cargar, subiendo]);

  const handleDescargar = useCallback(async (archivo: MiArchivoCotizacion) => {
    if (descargando) return;
    try {
      setDescargando(archivo.nombre);
      setFeedback(null);
      const token = await storage.getToken();
      const res = await api.urlDescargaMiArchivoCotizacion(archivo.nombre, token ?? '');
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(res.url, '_blank', 'noopener,noreferrer');
      } else {
        const ok = await Linking.canOpenURL(res.url);
        if (ok) await Linking.openURL(res.url);
        else throw new Error('El sistema no puede abrir el enlace de descarga.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo generar la descarga';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setDescargando(null);
    }
  }, [descargando]);

  const solicitarEliminar = useCallback((archivo: MiArchivoCotizacion) => {
    setDeleteDialog({ type: 'confirm', archivo });
  }, []);

  const ejecutarEliminar = useCallback(async () => {
    if (deleteDialog?.type !== 'confirm') return;
    const archivo = deleteDialog.archivo;
    setDeleteDialog(null);
    setEliminando(archivo.nombre);
    const snapshot = items;
    setItems((prev) => prev.filter((i) => i.nombre !== archivo.nombre));
    try {
      const token = await storage.getToken();
      await api.eliminarMiArchivoCotizacion(archivo.nombre, token ?? '');
      setFeedback({ type: 'success', message: `Archivo «${archivo.nombre}» eliminado.` });
    } catch (err) {
      setItems(snapshot);
      const msg = err instanceof Error ? err.message : 'No se pudo eliminar el archivo';
      setDeleteDialog({ type: 'error', message: msg });
    } finally {
      setEliminando(null);
    }
  }, [deleteDialog, items]);

  if (!puedeUsar) {
    return (
      <TuSaludScreenShell title="Mis archivos" onBack={() => router.back()}>
        <View style={styles.emptyWrap}>
          <Ionicons name="lock-closed-outline" size={40} color={textMuted} />
          <ThemedText style={styles.emptyText}>
            Esta sección no está disponible para tu rol.
          </ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const cardShadow = Platform.select({
    web: {
      shadowColor: '#0f172a',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.06,
      shadowRadius: 18,
    },
    ios: {
      shadowColor: '#0f172a',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 8,
    },
    android: { elevation: 2 },
    default: {},
  }) as object;

  return (
    <TuSaludScreenShell
      title="Mis archivos de cotizaciones"
      onBack={() => router.back()}
      maxContentWidth={SCREEN_MAX_WIDTH}
    >
      <View style={[styles.heroCard, { backgroundColor: cardBackground, borderColor: primaryColor + '22' }, cardShadow]}>
        <View style={[styles.heroAccent, { backgroundColor: primaryColor }]} />
        <View style={isDesktop ? styles.heroRowDesktop : styles.heroCol}>
          <View style={styles.heroLeft}>
            <View style={[styles.heroIconBubble, { backgroundColor: primaryColor + '18' }]}>
              <Ionicons name="cloud-upload" size={26} color={primaryColor} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={styles.heroTitle}>Tu archivador personal</ThemedText>
              <ThemedText style={[styles.heroBody, { color: textMuted }]}>
                Guarda PDFs, Excels u otros documentos de cotizaciones. Se almacenan
                cifrados en la nube y solo tú los ves. Si la red corporativa interrumpe
                la subida, no se guarda nada a medias: puede reintentar con el mismo archivo.
              </ThemedText>

              <View style={styles.heroMetaRow}>
                <View style={styles.heroMetaItem}>
                  <Ionicons name="mail-outline" size={13} color={textMuted} />
                  <ThemedText style={[styles.heroMetaText, { color: textMuted }]} numberOfLines={1}>
                    {user?.email ?? '—'}
                  </ThemedText>
                </View>
                <View style={styles.heroMetaSep} />
                <View style={styles.heroMetaItem}>
                  <Ionicons name="folder-outline" size={13} color={textMuted} />
                  <ThemedText style={[styles.heroMetaText, { color: textMuted }]}>
                    {stats.count} {stats.count === 1 ? 'archivo' : 'archivos'}
                    {stats.totalBytes > 0 ? ` · ${formatearTamano(stats.totalBytes)}` : ''}
                  </ThemedText>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.heroActions}>
            <TouchableOpacity
              style={[
                styles.heroPrimaryBtn,
                { backgroundColor: primaryColor, opacity: subiendo ? 0.7 : 1 },
              ]}
              onPress={handleSubir}
              activeOpacity={0.85}
              disabled={subiendo}
            >
              {subiendo ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="cloud-upload-outline" size={20} color="#fff" />
              )}
              <ThemedText style={styles.heroPrimaryBtnText}>
                {subiendo ? 'Subiendo…' : 'Subir archivo'}
              </ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.heroGhostBtn, { borderColor: primaryColor + '40' }]}
              onPress={cargar}
              activeOpacity={0.85}
              disabled={cargando}
            >
              <Ionicons name="refresh" size={16} color={primaryColor} />
              <ThemedText style={[styles.heroGhostBtnText, { color: primaryColor }]}>
                Actualizar
              </ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {feedback ? (
        <View
          style={[
            styles.feedbackBox,
            feedback.type === 'success'
              ? { borderColor: '#16a34a55', backgroundColor: '#f0fdf4' }
              : { borderColor: '#dc262655', backgroundColor: '#fef2f2' },
          ]}
        >
          <Ionicons
            name={feedback.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={18}
            color={feedback.type === 'success' ? '#15803d' : '#b91c1c'}
          />
          <ThemedText
            style={[
              styles.feedbackText,
              { color: feedback.type === 'success' ? '#15803d' : '#b91c1c' },
            ]}
          >
            {feedback.message}
          </ThemedText>
          <TouchableOpacity onPress={() => setFeedback(null)} hitSlop={8}>
            <Ionicons
              name="close"
              size={16}
              color={feedback.type === 'success' ? '#15803d' : '#b91c1c'}
            />
          </TouchableOpacity>
        </View>
      ) : null}

      {subiendo && progresoSubida ? (
        <View
          style={[
            styles.progressBox,
            progresoSubida.warning || progresoSubida.retrying
              ? { borderColor: '#d9770655', backgroundColor: '#fffbeb' }
              : { borderColor: primaryColor + '33', backgroundColor: primaryColor + '0a' },
          ]}
        >
          <View style={styles.progressHeader}>
            <ActivityIndicator
              size="small"
              color={progresoSubida.warning || progresoSubida.retrying ? '#d97706' : primaryColor}
            />
            <ThemedText
              style={[
                styles.progressText,
                {
                  color:
                    progresoSubida.warning || progresoSubida.retrying ? '#b45309' : primaryColor,
                },
              ]}
              numberOfLines={2}
            >
              {progresoSubida.message ?? 'Subiendo…'}
            </ThemedText>
          </View>
          {progresoSubida.warning ? (
            <View style={styles.progressWarnRow}>
              <Ionicons name="warning-outline" size={14} color="#b45309" />
              <ThemedText style={styles.progressWarnText}>{progresoSubida.warning}</ThemedText>
            </View>
          ) : null}
          {progresoSubida.phase === 'uploading' &&
          progresoSubida.fraction != null &&
          progresoSubida.totalChunks ? (
            <>
              <View
                style={[
                  styles.progressBarTrack,
                  {
                    backgroundColor:
                      progresoSubida.warning || progresoSubida.retrying
                        ? '#d9770622'
                        : primaryColor + '22',
                  },
                ]}
              >
                <View
                  style={[
                    styles.progressBarFill,
                    {
                      backgroundColor:
                        progresoSubida.warning || progresoSubida.retrying
                          ? '#d97706'
                          : primaryColor,
                      width: `${Math.round(progresoSubida.fraction * 100)}%`,
                    },
                  ]}
                />
              </View>
              <ThemedText style={[styles.progressDetail, { color: textMuted }]}>
                Lote {progresoSubida.chunkIndex ?? 0} de {progresoSubida.totalChunks} ·{' '}
                {Math.round(progresoSubida.fraction * 100)}%
                {progresoSubida.retrying ? ' · reintentando' : ''}
              </ThemedText>
            </>
          ) : null}
        </View>
      ) : null}

      {cargando ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={primaryColor} />
          <ThemedText style={{ marginTop: 8, opacity: 0.75, fontSize: 13 }}>
            Cargando archivos…
          </ThemedText>
        </View>
      ) : items.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { borderColor: primaryColor + '30', backgroundColor: cardBackground },
            cardShadow,
          ]}
        >
          <View style={[styles.emptyIconBubble, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="folder-open-outline" size={38} color={primaryColor} />
          </View>
          <ThemedText style={styles.emptyTitle}>Aún no tienes archivos</ThemedText>
          <ThemedText style={[styles.emptyBody, { color: textMuted }]}>
            Sube tu primera cotización desde arriba. Cada archivo queda respaldado en
            la nube y podrás descargarlo o eliminarlo cuando quieras.
          </ThemedText>
          <TouchableOpacity
            style={[styles.emptyCta, { backgroundColor: primaryColor }]}
            onPress={handleSubir}
            disabled={subiendo}
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={18} color="#fff" />
            <ThemedText style={styles.emptyCtaText}>Subir mi primer archivo</ThemedText>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={styles.listHeaderRow}>
            <ThemedText style={[styles.listHeaderText, { color: textMuted }]}>
              {items.length} {items.length === 1 ? 'archivo guardado' : 'archivos guardados'}
            </ThemedText>
            <View style={styles.listHeaderStat}>
              <Ionicons name="cloud-outline" size={12} color={textMuted} />
              <ThemedText style={[styles.listHeaderStatText, { color: textMuted }]}>
                {formatearTamano(stats.totalBytes)}
              </ThemedText>
            </View>
          </View>

          <View style={styles.filesGrid}>
            {items.map((archivo) => {
              const kind = detectarTipo(archivo.nombre);
              const meta = KIND_META[kind];
              const ext = extensionDe(archivo.nombre);
              const estaDescargando = descargando === archivo.nombre;
              const estaEliminando = eliminando === archivo.nombre;
              return (
                <View
                  key={archivo.key}
                  style={[
                    styles.fileCard,
                    { backgroundColor: cardBackground, borderColor: borderColor },
                    cardShadow,
                  ]}
                >
                  <View style={styles.fileHeader}>
                    <View
                      style={[
                        styles.fileIconBubble,
                        { backgroundColor: meta.color + '18' },
                      ]}
                    >
                      <Ionicons name={meta.icon} size={22} color={meta.color} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <ThemedText style={styles.fileName} numberOfLines={2}>
                        {archivo.nombre}
                      </ThemedText>
                      <View style={styles.fileTagsRow}>
                        <View
                          style={[
                            styles.fileTagPill,
                            { backgroundColor: meta.color + '18', borderColor: meta.color + '35' },
                          ]}
                        >
                          <ThemedText style={[styles.fileTagText, { color: meta.color }]}>
                            {ext || meta.label}
                          </ThemedText>
                        </View>
                        <View
                          style={[
                            styles.fileTagPill,
                            { backgroundColor: surfaceSubtle, borderColor: borderColor },
                          ]}
                        >
                          <ThemedText style={[styles.fileTagText, { color: textMuted }]}>
                            {formatearTamano(archivo.tamano)}
                          </ThemedText>
                        </View>
                      </View>
                      <View style={styles.fileMetaRow}>
                        <Ionicons name="time-outline" size={12} color={textMuted} />
                        <ThemedText style={[styles.fileMetaText, { color: textMuted }]} numberOfLines={1}>
                          Subido {formatearFecha(archivo.subido_at)}
                        </ThemedText>
                      </View>
                    </View>
                  </View>

                  <View style={[styles.actionsRow, { backgroundColor: surfaceSubtle, borderTopColor: borderColor }]}>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => handleDescargar(archivo)}
                      disabled={estaDescargando || estaEliminando}
                      activeOpacity={0.7}
                    >
                      {estaDescargando ? (
                        <ActivityIndicator size="small" color={primaryColor} />
                      ) : (
                        <>
                          <Ionicons name="download-outline" size={16} color={primaryColor} />
                          <ThemedText style={[styles.actionBtnText, { color: primaryColor }]}>
                            Descargar
                          </ThemedText>
                        </>
                      )}
                    </TouchableOpacity>
                    <View style={[styles.actionsDivider, { backgroundColor: borderColor }]} />
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => solicitarEliminar(archivo)}
                      disabled={estaDescargando || estaEliminando}
                      activeOpacity={0.7}
                    >
                      {estaEliminando ? (
                        <ActivityIndicator size="small" color="#dc2626" />
                      ) : (
                        <>
                          <Ionicons name="trash-outline" size={16} color="#dc2626" />
                          <ThemedText style={[styles.actionBtnText, { color: '#dc2626' }]}>
                            Eliminar
                          </ThemedText>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        </>
      )}

      <Modal
        visible={deleteDialog != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteDialog(null)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setDeleteDialog(null)}>
          <Pressable
            style={[styles.modalSheet, { backgroundColor: modalSheetBg }]}
            onPress={(e) => e.stopPropagation()}
          >
            {deleteDialog?.type === 'confirm' ? (
              <>
                <View style={[styles.modalIconBubble, { backgroundColor: '#dc262614' }]}>
                  <Ionicons name="trash" size={26} color="#dc2626" />
                </View>
                <ThemedText style={styles.modalTitle}>Eliminar archivo</ThemedText>
                <ThemedText style={[styles.modalBody, { color: textMuted }]}>
                  ¿Eliminar «{deleteDialog.archivo.nombre}» de tu archivador? Esta acción
                  no se puede deshacer.
                </ThemedText>
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.modalBtn, { borderColor }]}
                    onPress={() => setDeleteDialog(null)}
                    activeOpacity={0.7}
                  >
                    <ThemedText style={[styles.modalBtnText, { color: textColor }]}>Cancelar</ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.modalBtnDanger]}
                    onPress={ejecutarEliminar}
                    activeOpacity={0.7}
                  >
                    <ThemedText style={[styles.modalBtnText, { color: '#fff' }]}>Eliminar</ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            ) : deleteDialog?.type === 'error' ? (
              <>
                <View style={[styles.modalIconBubble, { backgroundColor: '#dc262614' }]}>
                  <Ionicons name="alert-circle" size={26} color="#dc2626" />
                </View>
                <ThemedText style={styles.modalTitle}>No se pudo eliminar</ThemedText>
                <ThemedText style={[styles.modalBody, { color: textMuted }]}>
                  {deleteDialog.message}
                </ThemedText>
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.modalBtn, { borderColor }]}
                    onPress={() => setDeleteDialog(null)}
                    activeOpacity={0.7}
                  >
                    <ThemedText style={[styles.modalBtnText, { color: textColor }]}>Cerrar</ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 16,
    position: 'relative',
  },
  heroAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
  heroRowDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    padding: 20,
    paddingTop: 22,
  },
  heroCol: {
    flexDirection: 'column',
    gap: 16,
    padding: 18,
    paddingTop: 20,
  },
  heroLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    flex: 1,
    minWidth: 0,
  },
  heroIconBubble: {
    width: 52,
    height: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
    marginBottom: 4,
    lineHeight: 24,
  },
  heroBody: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 10,
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  heroMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    minWidth: 0,
  },
  heroMetaText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  heroMetaSep: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
  },
  heroActions: {
    gap: 8,
    minWidth: 200,
  },
  heroPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  heroPrimaryBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  heroGhostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  heroGhostBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  progressBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  progressBarTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressDetail: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  progressWarnRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  progressWarnText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
    color: '#92400e',
  },
  loadingWrap: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyCard: {
    alignItems: 'center',
    padding: 32,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    gap: 10,
  },
  emptyIconBubble: {
    width: 78,
    height: 78,
    borderRadius: 39,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  emptyBody: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 380,
    marginBottom: 6,
  },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 12,
    marginTop: 4,
  },
  emptyCtaText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    gap: 8,
  },
  emptyText: {
    fontSize: 14,
    fontWeight: '600',
    opacity: 0.75,
    textAlign: 'center',
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 12,
    marginTop: 2,
  },
  listHeaderText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  listHeaderStat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  listHeaderStatText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  filesGrid: {
    gap: 12,
  },
  fileCard: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  fileHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
  },
  fileIconBubble: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  fileName: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  fileTagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  fileTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  fileTagText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  fileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
  },
  fileMetaText: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
    flexShrink: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  actionsDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 16,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  modalIconBubble: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  modalBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 10,
  },
  modalBtn: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  modalBtnDanger: {
    backgroundColor: '#dc2626',
    borderColor: '#dc2626',
  },
  modalBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
