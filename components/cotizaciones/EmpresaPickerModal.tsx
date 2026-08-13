/**
 * Modal reutilizable para seleccionar (o desasignar) la empresa asociada a
 * una propuesta / borrador. Carga el catálogo perezosamente con
 * `useEmpresas().getAllEmpresas()`, tiene un buscador local y muestra un
 * botón secundario para desvincular la empresa si ya había una asignada.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { useEmpresas, type Empresa } from '@/hooks/useEmpresas';

type EmpresaSeleccion = { empresa_id: number | null; empresa_nombre: string | null };

type Props = {
  visible: boolean;
  currentEmpresaId?: number | null;
  subtitulo?: string;
  onClose: () => void;
  onSelect: (empresa: Empresa | null) => Promise<void> | void;
  /** Se muestra en el header por accesibilidad. */
  title?: string;
  /**
   * Si se pasa, el chip «+ Nueva» lo invoca (p. ej. cerrar modal y navegar).
   * Por defecto navega a `/nueva-empresa`.
   */
  onNuevaEmpresa?: () => void;
  /** Oculta el acceso a registrar empresa nueva. Default: visible. */
  showNuevaEmpresa?: boolean;
};

export function EmpresaPickerModal({
  visible,
  currentEmpresaId,
  subtitulo,
  onClose,
  onSelect,
  title = 'Asignar empresa',
  onNuevaEmpresa,
  showNuevaEmpresa = true,
}: Props) {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const { getAllEmpresas } = useEmpresas();
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(false);
  const [guardandoId, setGuardandoId] = useState<number | null>(null);

  useEffect(() => {
    if (!visible) return;
    if (empresas.length > 0) return;
    let cancelled = false;
    setCargando(true);
    getAllEmpresas()
      .then((list) => {
        if (!cancelled) setEmpresas(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCargando(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return empresas.slice(0, 200);
    return empresas
      .filter((e) => `${e.razon_social ?? ''} ${e.ruc ?? ''}`.toLowerCase().includes(q))
      .slice(0, 200);
  }, [empresas, busqueda]);

  const handleSelect = async (empresa: Empresa | null) => {
    setGuardandoId(empresa?.id ?? -1);
    try {
      await onSelect(empresa);
    } finally {
      setGuardandoId(null);
    }
  };

  const handleClose = () => {
    if (guardandoId != null) return;
    setBusqueda('');
    onClose();
  };

  const handleNuevaEmpresa = () => {
    if (guardandoId != null) return;
    if (onNuevaEmpresa) {
      onNuevaEmpresa();
      return;
    }
    setBusqueda('');
    onClose();
    router.push('/nueva-empresa');
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
      // Encima de otros Modales abiertos (p. ej. «Copiar a otro tipo» en web).
      {...(Platform.OS === 'web' ? ({ style: { zIndex: 100000 } } as object) : null)}
    >
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable
          style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.title}>{title}</ThemedText>
              {subtitulo ? (
                <ThemedText style={[styles.help, { color: textMuted }]} numberOfLines={2}>
                  {subtitulo}
                </ThemedText>
              ) : null}
            </View>
            <TouchableOpacity
              onPress={handleClose}
              disabled={guardandoId != null}
              style={[styles.closeBtn, { backgroundColor: surfaceSubtle }]}
            >
              <Ionicons name="close" size={16} color={textMuted as string} />
            </TouchableOpacity>
          </View>

          <View style={styles.searchRow}>
            <View
              style={[
                styles.searchBox,
                { borderColor: borderSoft, backgroundColor: surfaceSubtle, flex: 1 },
              ]}
            >
              <Ionicons name="search" size={15} color={textMuted as string} />
              <TextInput
                value={busqueda}
                onChangeText={setBusqueda}
                placeholder="Buscar por nombre o RUC…"
                placeholderTextColor={textMuted as string}
                style={{ flex: 1, color: textColor as string, fontSize: 13, padding: 0 }}
                editable={guardandoId == null}
              />
              {busqueda ? (
                <TouchableOpacity onPress={() => setBusqueda('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={16} color={textMuted as string} />
                </TouchableOpacity>
              ) : null}
            </View>
            {showNuevaEmpresa ? (
              <TouchableOpacity
                onPress={handleNuevaEmpresa}
                disabled={guardandoId != null}
                style={[
                  styles.nuevaChip,
                  {
                    borderColor: primaryColor + '55',
                    backgroundColor: primaryColor + '12',
                    opacity: guardandoId != null ? 0.55 : 1,
                  },
                ]}
                activeOpacity={0.8}
                accessibilityLabel="Registrar empresa nueva"
              >
                <Ionicons name="add" size={15} color={primaryColor} />
                <ThemedText style={[styles.nuevaChipTxt, { color: primaryColor }]}>Nueva</ThemedText>
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView
            style={{ maxHeight: 320 }}
            contentContainerStyle={{ gap: 6, paddingVertical: 4 }}
            nestedScrollEnabled
          >
            {cargando && empresas.length === 0 ? (
              <View style={{ padding: 20, alignItems: 'center' }}>
                <ActivityIndicator color={primaryColor} />
              </View>
            ) : filtradas.length === 0 ? (
              <ThemedText style={[styles.emptyTxt, { color: textMuted }]}>
                Sin resultados
              </ThemedText>
            ) : (
              filtradas.map((e) => {
                const isCurrent = currentEmpresaId === e.id;
                const loading = guardandoId === e.id;
                return (
                  <TouchableOpacity
                    key={e.id}
                    onPress={() => void handleSelect(e)}
                    disabled={guardandoId != null}
                    style={[
                      styles.option,
                      {
                        borderColor: isCurrent ? primaryColor + '80' : borderSoft,
                        backgroundColor: isCurrent
                          ? primaryColor + '10'
                          : (surfaceSubtle as string),
                        opacity: guardandoId != null && !loading ? 0.6 : 1,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <ThemedText style={styles.optionName} numberOfLines={1}>
                        {e.razon_social || `Empresa #${e.id}`}
                      </ThemedText>
                      {e.ruc ? (
                        <ThemedText style={[styles.optionMeta, { color: textMuted }]}>
                          RUC {e.ruc}
                        </ThemedText>
                      ) : null}
                    </View>
                    {loading ? (
                      <ActivityIndicator size="small" color={primaryColor} />
                    ) : isCurrent ? (
                      <Ionicons name="checkmark-circle" size={18} color={primaryColor} />
                    ) : (
                      <Ionicons name="chevron-forward" size={14} color={textMuted as string} />
                    )}
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>

          {currentEmpresaId ? (
            <TouchableOpacity
              onPress={() => void handleSelect(null)}
              disabled={guardandoId != null}
              style={[
                styles.desasignarBtn,
                { borderColor: '#dc262640', backgroundColor: '#dc262610' },
              ]}
            >
              {guardandoId === -1 ? (
                <ActivityIndicator size="small" color="#dc2626" />
              ) : (
                <Ionicons name="unlink-outline" size={14} color="#dc2626" />
              )}
              <ThemedText style={styles.desasignarTxt}>Quitar empresa</ThemedText>
            </TouchableOpacity>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export type { EmpresaSeleccion };

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { fontSize: 16, fontWeight: '800' },
  help: { fontSize: 12.5, lineHeight: 18, marginTop: 2 },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  nuevaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  nuevaChipTxt: { fontSize: 12, fontWeight: '800' },
  emptyTxt: {
    padding: 12,
    fontSize: 12,
    textAlign: 'center',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  optionName: { fontSize: 13, fontWeight: '700' },
  optionMeta: { fontSize: 11 },
  desasignarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  desasignarTxt: { color: '#dc2626', fontSize: 11.5, fontWeight: '600' },
});
