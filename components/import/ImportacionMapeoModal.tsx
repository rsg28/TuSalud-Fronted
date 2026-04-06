import { useEffect, useState } from 'react';
import {
  Modal,
  View,
  ScrollView,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  Platform,
  Alert,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import {
  CAMPO_MAPEO_OPCIONES,
  validarMapeoParaImportacion,
  type CampoMapeo,
} from '@/utils/parseEmpleadosFile';

type VistaOk = {
  encabezados: string[];
  muestras: string[][];
  sugerencias: CampoMapeo[];
};

type Props = {
  visible: boolean;
  vista: VistaOk | null;
  primaryColor: string;
  onConfirm: (mapeo: Record<number, CampoMapeo>) => void;
  onCancel: () => void;
};

function truncar(s: string, max: number) {
  const t = (s || '').trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

export function ImportacionMapeoModal({ visible, vista, primaryColor, onConfirm, onCancel }: Props) {
  const [mapeo, setMapeo] = useState<Record<number, CampoMapeo>>({});
  const [columnaPicker, setColumnaPicker] = useState<number | null>(null);
  const [errorValidacion, setErrorValidacion] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !vista || vista.encabezados.length === 0) return;
    const init: Record<number, CampoMapeo> = {};
    vista.encabezados.forEach((_, j) => {
      init[j] = vista.sugerencias[j] ?? 'ignorar';
    });
    setMapeo(init);
    setColumnaPicker(null);
    setErrorValidacion(null);
  }, [visible, vista]);

  if (!vista) return null;

  const numCols = vista.encabezados.length;

  const labelFor = (c: CampoMapeo) => CAMPO_MAPEO_OPCIONES.find((o) => o.value === c)?.label ?? c;

  const handleConfirmar = () => {
    setErrorValidacion(null);
    const err = validarMapeoParaImportacion(mapeo, numCols);
    if (err) {
      setErrorValidacion(err);
      Alert.alert('Revisar mapeo', err);
      return;
    }
    onConfirm(mapeo);
  };

  return (
    <>
      <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
        <View style={styles.overlay} pointerEvents="box-none">
          {/* Fondo: no anidar el contenido dentro del mismo Pressable que cierra (en web roba el clic a Importar). */}
          <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Cerrar" />
          <View style={styles.cardSurface} pointerEvents="box-none">
            <View
              style={[
                styles.card,
                {
                  borderColor: primaryColor + '25',
                  ...(Platform.OS === 'android' ? { elevation: 8 } : {}),
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: 0.15,
                  shadowRadius: 12,
                },
              ]}
            >
              <View style={[styles.header, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
                <ThemedText style={styles.title}>Confirmar columnas del archivo</ThemedText>
                <ThemedText style={styles.subtitle}>
                  Revise o corrija el mapeo sugerido y confirme. Las columnas enteras sin uso pueden ir en «Ignorar». Es
                  normal que algunas celdas sueltas estén vacías (p. ej. un empleo sin área): esas filas se importan
                  igual.
                </ThemedText>
              </View>

              <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
                {vista.encabezados.map((header, j) => {
                  return (
                    <View key={j} style={[styles.row, { borderBottomColor: primaryColor + '18' }]}>
                      <View style={styles.rowText}>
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
              </ScrollView>

              {errorValidacion ? (
                <View style={[styles.errorBanner, { borderColor: primaryColor + '35', backgroundColor: primaryColor + '10' }]}>
                  <ThemedText style={styles.errorText}>{errorValidacion}</ThemedText>
                </View>
              ) : null}

              <View style={styles.footer}>
                <TouchableOpacity style={[styles.btnSecondary, { borderColor: primaryColor + '40' }]} onPress={onCancel}>
                  <ThemedText style={styles.btnSecondaryText}>Cancelar</ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btnPrimary, { backgroundColor: primaryColor }]}
                  onPress={handleConfirmar}
                  activeOpacity={0.85}
                >
                  <ThemedText style={styles.btnPrimaryText}>Importar</ThemedText>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={columnaPicker !== null} animationType="fade" transparent onRequestClose={() => setColumnaPicker(null)}>
        <View style={styles.overlay} pointerEvents="box-none">
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setColumnaPicker(null)} />
          <View style={styles.cardSurface} pointerEvents="box-none">
            <View style={[styles.pickerCard, { borderColor: primaryColor + '25' }]}>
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
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  cardSurface: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    zIndex: 1,
  },
  card: {
    maxHeight: '90%',
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  subtitle: { fontSize: 14, opacity: 0.85, lineHeight: 20 },
  scroll: { maxHeight: 420 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  rowText: { flex: 1, minWidth: 0 },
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
  errorBanner: {
    marginHorizontal: 14,
    marginBottom: 4,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  errorText: { fontSize: 13, lineHeight: 18 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    padding: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  btnSecondary: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnSecondaryText: { fontSize: 15, fontWeight: '600' },
  btnPrimary: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  btnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  pickerCard: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 400,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: '#fff',
    paddingBottom: 8,
  },
  pickerTitle: { fontSize: 16, fontWeight: '700', padding: 16, paddingBottom: 8 },
  optionRow: { paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  optionText: { fontSize: 15 },
  optionClose: { alignItems: 'center', paddingVertical: 14 },
});
