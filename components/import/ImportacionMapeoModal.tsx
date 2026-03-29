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

  useEffect(() => {
    if (!visible || !vista || vista.encabezados.length === 0) return;
    const init: Record<number, CampoMapeo> = {};
    vista.encabezados.forEach((_, j) => {
      init[j] = vista.sugerencias[j] ?? 'ignorar';
    });
    setMapeo(init);
    setColumnaPicker(null);
  }, [visible, vista]);

  if (!vista) return null;

  const numCols = vista.encabezados.length;

  const labelFor = (c: CampoMapeo) => CAMPO_MAPEO_OPCIONES.find((o) => o.value === c)?.label ?? c;

  const handleConfirmar = () => {
    const err = validarMapeoParaImportacion(mapeo, numCols);
    if (err) {
      Alert.alert('Revisar mapeo', err);
      return;
    }
    onConfirm(mapeo);
  };

  return (
    <>
      <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
        <Pressable style={styles.overlay} onPress={onCancel}>
          <Pressable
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
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.header, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
              <ThemedText style={styles.title}>Confirmar columnas del archivo</ThemedText>
              <ThemedText style={styles.subtitle}>
                Revise o corrija el mapeo sugerido. Luego confirme para importar los empleados.
              </ThemedText>
            </View>

            <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
              {vista.encabezados.map((header, j) => {
                const muestra = vista.muestras
                  .slice(0, 3)
                  .map((row) => truncar(row[j] ?? '', 40))
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <View key={j} style={[styles.row, { borderBottomColor: primaryColor + '18' }]}>
                    <View style={styles.rowText}>
                      <ThemedText style={styles.colHeader}>{truncar(header || `Columna ${j + 1}`, 48)}</ThemedText>
                      {muestra ? (
                        <ThemedText style={styles.muestra} numberOfLines={2}>
                          {muestra}
                        </ThemedText>
                      ) : null}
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

            <View style={styles.footer}>
              <TouchableOpacity style={[styles.btnSecondary, { borderColor: primaryColor + '40' }]} onPress={onCancel}>
                <ThemedText style={styles.btnSecondaryText}>Cancelar</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnPrimary, { backgroundColor: primaryColor }]}
                onPress={handleConfirmar}
              >
                <ThemedText style={styles.btnPrimaryText}>Importar</ThemedText>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={columnaPicker !== null} animationType="fade" transparent onRequestClose={() => setColumnaPicker(null)}>
        <Pressable style={styles.overlay} onPress={() => setColumnaPicker(null)}>
          <Pressable
            style={[styles.pickerCard, { borderColor: primaryColor + '25' }]}
            onPress={(e) => e.stopPropagation()}
          >
            <ThemedText style={styles.pickerTitle}>Campo para la columna</ThemedText>
            <ScrollView style={{ maxHeight: 360 }}>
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
          </Pressable>
        </Pressable>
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
  muestra: { fontSize: 12, opacity: 0.65, marginTop: 4 },
  pickerBtn: {
    flexShrink: 0,
    maxWidth: '46%',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  pickerBtnText: { fontSize: 13, textAlign: 'right' },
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
