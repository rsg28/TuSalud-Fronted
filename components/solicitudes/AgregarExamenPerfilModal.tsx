import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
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

import { ThemedText } from '@/components/themed-text';
import PerfilExamenPicker from '@/components/items/PerfilExamenPicker';
import type { PickerSelection } from '@/components/items/PerfilExamenPicker';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { usePrecios } from '@/hooks/usePrecios';
import type { ExamenBusqueda } from '@/hooks/usePrecios';
import { useUser } from '@/contexts/UserContext';

type Props = {
  visible: boolean;
  onClose: () => void;
  sedeId: number | null;
  empresaId?: number | null;
  numPacientes?: number;
  title?: string;
  /** Si true, no permite elegir un examen ya presente en la lista de destino. */
  omitirExamenIds?: Set<number>;
  /**
   * Oculta precios de catálogo/BD y no los propaga al seleccionar.
   * Por defecto true para rol cliente.
   */
  ocultarPrecios?: boolean;
  onSelect: (sel: PickerSelection) => void | Promise<void>;
};

export function AgregarExamenPerfilModal({
  visible,
  onClose,
  sedeId,
  empresaId,
  numPacientes,
  title = 'Agregar examen / perfil',
  omitirExamenIds,
  ocultarPrecios,
  onSelect,
}: Props) {
  const { isCliente } = useUser();
  const sinPrecios = ocultarPrecios ?? isCliente;
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const inputSurfaceColor = useThemeColor({ light: '#f8fafc', dark: '#1e293b' }, 'cardBackground');
  const colorScheme = useColorScheme();
  const isDesktop = useIsDesktop();

  const { buscarExamenes: buscarExamenesApi } = usePrecios();

  const [buscarExamen, setBuscarExamen] = useState('');
  const [resultadosBusqueda, setResultadosBusqueda] = useState<ExamenBusqueda[] | null>(null);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const [agregandoId, setAgregandoId] = useState<number | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [procesando, setProcesando] = useState(false);

  useEffect(() => {
    if (!visible) {
      setBuscarExamen('');
      setResultadosBusqueda(null);
      setAgregandoId(null);
      setPickerVisible(false);
      setProcesando(false);
    }
  }, [visible]);

  const ejecutarBusqueda = useCallback(async () => {
    const q = buscarExamen.trim();
    if (q.length < 2 || !sedeId) return;
    setLoadingBusqueda(true);
    setResultadosBusqueda([]);
    try {
      const list = await buscarExamenesApi(sedeId, q, numPacientes ?? 0);
      const seen = new Set<number>();
      const filtrados = list.filter((e) => {
        if (omitirExamenIds?.has(e.examen_id) || seen.has(e.examen_id)) return false;
        seen.add(e.examen_id);
        return true;
      });
      setResultadosBusqueda(filtrados);
    } finally {
      setLoadingBusqueda(false);
    }
  }, [buscarExamen, sedeId, buscarExamenesApi, numPacientes, omitirExamenIds]);

  const handleAgregarExamen = useCallback(
    async (examen: ExamenBusqueda) => {
      if (procesando || omitirExamenIds?.has(examen.examen_id)) return;
      setAgregandoId(examen.examen_id);
      setProcesando(true);
      try {
        await onSelect({
          tipo_item: 'EXAMEN',
          examen_id: examen.examen_id,
          nombre: examen.nombre_examen,
          precio_base: sinPrecios ? 0 : examen.precio,
          cantidad: 1,
        });
        onClose();
      } finally {
        setProcesando(false);
        setAgregandoId(null);
      }
    },
    [procesando, omitirExamenIds, onSelect, onClose, sinPrecios]
  );

  const handlePickerSelect = useCallback(
    async (sel: PickerSelection) => {
      if (procesando) return;
      setPickerVisible(false);
      setProcesando(true);
      try {
        await onSelect(sel);
        onClose();
      } finally {
        setProcesando(false);
      }
    },
    [procesando, onSelect, onClose]
  );

  const sheetHeight = Math.min(580, Dimensions.get('window').height * 0.88);

  return (
    <>
      <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Cerrar" />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: cardBackground,
                borderColor:
                  colorScheme === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.35)',
                maxWidth: isDesktop ? 560 : 440,
                height: sheetHeight,
                maxHeight: sheetHeight,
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
          >
            <View style={[styles.accent, { backgroundColor: primaryColor }]} />
            <TouchableOpacity style={styles.closeFab} onPress={onClose} hitSlop={12} accessibilityLabel="Cerrar">
              <Ionicons name="close" size={22} color={mutedText} />
            </TouchableOpacity>

            <View style={styles.body}>
              <ThemedText style={[styles.title, { color: primaryColor }]}>{title}</ThemedText>
              <ThemedText style={[styles.subtitle, { color: mutedText }]}>
                Perfil EMO completo o examen suelto del catálogo de la sede.
              </ThemedText>

              <TouchableOpacity
                style={[styles.pickerBtn, { borderColor: primaryColor, backgroundColor: primaryColor + '14' }]}
                onPress={() => setPickerVisible(true)}
                disabled={procesando}
                activeOpacity={0.75}
              >
                <Ionicons name="albums-outline" size={20} color={primaryColor} />
                <ThemedText style={[styles.pickerBtnText, { color: primaryColor }]}>Agregar perfil EMO</ThemedText>
              </TouchableOpacity>

              {!sedeId ? (
                <View style={[styles.warnBox, { backgroundColor: primaryColor + '12' }]}>
                  <ThemedText style={[styles.warnText, { color: primaryColor }]}>
                    El pedido no tiene sede asociada; no se puede buscar en el catálogo.
                  </ThemedText>
                </View>
              ) : (
                <>
                  <View style={styles.searchRow}>
                    <View
                      style={[
                        styles.searchInputWrap,
                        {
                          borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.35)' : '#e2e8f0',
                          backgroundColor: inputSurfaceColor,
                        },
                      ]}
                    >
                      <Ionicons name="search-outline" size={18} color={primaryColor} />
                      <TextInput
                        style={[styles.searchInput, { color: textColor }]}
                        placeholder="Buscar examen (mín. 2 letras)…"
                        placeholderTextColor={mutedText}
                        value={buscarExamen}
                        onChangeText={(t) => {
                          setBuscarExamen(t);
                          setResultadosBusqueda(null);
                        }}
                        autoCapitalize="none"
                        returnKeyType="search"
                        onSubmitEditing={ejecutarBusqueda}
                        editable={!procesando}
                      />
                    </View>
                    <TouchableOpacity
                      style={[styles.searchBtn, { backgroundColor: primaryColor }]}
                      onPress={ejecutarBusqueda}
                      disabled={procesando || loadingBusqueda || buscarExamen.trim().length < 2}
                    >
                      {loadingBusqueda ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Ionicons name="search" size={20} color="#fff" />
                      )}
                    </TouchableOpacity>
                  </View>

                  <ScrollView style={styles.resultsScroll} contentContainerStyle={styles.resultsContent}>
                    {procesando ? (
                      <View style={styles.centered}>
                        <ActivityIndicator size="small" color={primaryColor} />
                        <ThemedText style={{ color: mutedText, marginTop: 8 }}>Agregando…</ThemedText>
                      </View>
                    ) : resultadosBusqueda === null ? (
                      <View style={styles.centered}>
                        <Ionicons name="search-outline" size={32} color={mutedText} style={{ opacity: 0.5 }} />
                        <ThemedText style={[styles.placeholder, { color: mutedText }]}>
                          Escriba al menos 2 letras y pulse buscar.
                        </ThemedText>
                      </View>
                    ) : resultadosBusqueda.length === 0 ? (
                      <View style={styles.centered}>
                        <ThemedText style={[styles.placeholder, { color: mutedText }]}>
                          Sin resultados. Pruebe otro término.
                        </ThemedText>
                      </View>
                    ) : (
                      resultadosBusqueda.map((e) => {
                        const agregando = agregandoId === e.examen_id;
                        return (
                          <TouchableOpacity
                            key={e.examen_id}
                            style={[
                              styles.resultRow,
                              {
                                borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                                backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                              },
                            ]}
                            onPress={() => handleAgregarExamen(e)}
                            disabled={procesando || !!agregandoId}
                            activeOpacity={0.72}
                          >
                            <View style={[styles.resultIcon, { backgroundColor: primaryColor + '14' }]}>
                              <Ionicons name="flask-outline" size={20} color={primaryColor} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <ThemedText style={[styles.resultNombre, { color: textColor }]} numberOfLines={2}>
                                {e.nombre_examen}
                              </ThemedText>
                              {!sinPrecios ? (
                                <ThemedText style={[styles.resultMeta, { color: mutedText }]}>
                                  S/ {Number(e.precio).toFixed(2)}
                                </ThemedText>
                              ) : null}
                            </View>
                            {agregando ? (
                              <ActivityIndicator size="small" color={primaryColor} />
                            ) : (
                              <Ionicons name="add-circle-outline" size={24} color={primaryColor} />
                            )}
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>

      <PerfilExamenPicker
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        sedeId={sedeId}
        empresaId={empresaId}
        numPacientes={numPacientes}
        onSelect={handlePickerSelect}
        soloTab="PERFIL"
        titulo="Agregar perfil EMO"
        ocultarPrecios={sinPrecios}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 2,
  },
  accent: { height: 4, width: '100%' },
  closeFab: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 2,
    padding: 4,
  },
  body: { flex: 1, minHeight: 0, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16 },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 4, paddingRight: 28 },
  subtitle: { fontSize: 13, marginBottom: 14, lineHeight: 18 },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 14,
  },
  pickerBtnText: { fontSize: 14, fontWeight: '700' },
  warnBox: { borderRadius: 12, padding: 12, marginTop: 4 },
  warnText: { fontSize: 13, lineHeight: 18 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 15, padding: 0 },
  searchBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultsScroll: { flex: 1, minHeight: 120 },
  resultsContent: { paddingBottom: 8, gap: 8 },
  centered: { paddingVertical: 28, alignItems: 'center', gap: 8 },
  placeholder: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  resultIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultNombre: { fontSize: 14, fontWeight: '600' },
  resultMeta: { fontSize: 12, marginTop: 2 },
});
