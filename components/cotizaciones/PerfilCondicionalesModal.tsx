/**
 * Modal para asignar condicionales a UN ítem de perfil
 * (propuesta / cotización / pedido). No mezcla entre perfiles.
 */
import { useEffect, useMemo, useState } from 'react';
import {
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
import { useThemeColor } from '@/hooks/use-theme-color';
import {
  condicionalesDelGrupo,
  normalizarCondicionesItem,
  parseRangoEdadDesdeCodigos,
  rangoEdadEsValido,
  setEdadEnCodigos,
  toggleCodigoCondicional,
  type CondicionesItemPerfil,
  type EdadCondicionalOp,
} from '@/lib/condicionesPerfil';

type Props = {
  visible: boolean;
  onClose: () => void;
  perfilNombre: string;
  tipoEmo?: string | null;
  value: CondicionesItemPerfil | null | undefined;
  onSave: (next: CondicionesItemPerfil) => void;
  contexto?: string;
};

export function PerfilCondicionalesModal({
  visible,
  onClose,
  perfilNombre,
  tipoEmo,
  value,
  onSave,
}: Props) {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const [codigos, setCodigos] = useState<string[]>([]);
  const [nota, setNota] = useState('');
  const [edadGe, setEdadGe] = useState('');
  const [edadLe, setEdadLe] = useState('');

  useEffect(() => {
    if (!visible) return;
    const n = normalizarCondicionesItem(value);
    setCodigos(n.codigos.filter((c) => c !== 'OTRO'));
    setNota(n.nota || '');
    const rango = parseRangoEdadDesdeCodigos(n.codigos);
    setEdadGe(rango.ge != null ? String(rango.ge) : '');
    setEdadLe(rango.le != null ? String(rango.le) : '');
  }, [visible, value]);

  const geNum = edadGe.trim() === '' ? null : Number(edadGe);
  const leNum = edadLe.trim() === '' ? null : Number(edadLe);
  const geOk = geNum == null || (Number.isFinite(geNum) && geNum >= 1 && geNum <= 120);
  const leOk = leNum == null || (Number.isFinite(leNum) && leNum >= 1 && leNum <= 120);
  const rangoOk = rangoEdadEsValido(
    geOk && geNum != null ? geNum : null,
    leOk && leNum != null ? leNum : null
  );
  const edadError =
    geNum != null && leNum != null && Number.isFinite(geNum) && Number.isFinite(leNum) && geNum >= leNum
      ? 'El mínimo debe ser menor que el máximo'
      : !geOk || !leOk
        ? 'Edad entre 1 y 120'
        : null;

  const clinicos = useMemo(() => condicionalesDelGrupo('clinico'), []);

  const setEdadCampo = (op: EdadCondicionalOp, raw: string) => {
    const digits = raw.replace(/[^\d]/g, '').slice(0, 3);
    if (op === 'GE') setEdadGe(digits);
    else setEdadLe(digits);
    const n = digits === '' ? null : Number(digits);
    setCodigos((prev) =>
      setEdadEnCodigos(prev, op, Number.isFinite(n as number) ? (n as number) : null)
    );
  };

  const toggleSexo = (code: 'MUJER' | 'HOMBRE') => {
    setCodigos((prev) => toggleCodigoCondicional(prev, code));
  };

  const toggleClinico = (code: string) => {
    setCodigos((prev) => toggleCodigoCondicional(prev, code));
  };

  const handleSave = () => {
    if (!rangoOk) return;
    let nextCodigos = [...codigos].filter((c) => !c.startsWith('EDAD_') && c !== 'OTRO');
    nextCodigos = setEdadEnCodigos(
      nextCodigos,
      'GE',
      geOk && geNum != null ? geNum : null
    );
    nextCodigos = setEdadEnCodigos(
      nextCodigos,
      'LE',
      leOk && leNum != null ? leNum : null
    );
    const notaTrim = nota.trim();
    if (notaTrim) nextCodigos = [...nextCodigos, 'OTRO'];
    onSave(
      normalizarCondicionesItem({
        codigos: nextCodigos,
        nota: notaTrim || null,
      })
    );
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.card,
            {
              backgroundColor: cardBackground,
              borderColor: borderSoft,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          {/* Header (fijo; no se recorta con el scroll) */}
          <View style={[styles.headerBar, { borderBottomColor: borderSoft }]}>
            <View style={[styles.headerIcon, { backgroundColor: `${primaryColor}14` }]}>
              <Ionicons name="funnel-outline" size={18} color={primaryColor} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={[styles.title, { color: textColor }]}>
                Condicionales
              </ThemedText>
              <ThemedText style={[styles.subtitle, { color: textMuted }]} numberOfLines={1}>
                {perfilNombre}
                {tipoEmo ? ` · ${tipoEmo}` : ''}
              </ThemedText>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={10}
              style={[styles.closeBtn, { backgroundColor: surfaceSubtle }]}            >
              <Ionicons name="close" size={16} color={textMuted as string} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
            bounces={false}
          >
            {/* Sexo */}
            <View style={styles.bloque}>
              <ThemedText style={[styles.bloqueTitulo, { color: textMuted }]}>
                Sexo
              </ThemedText>
              <View style={styles.filaDos}>
                {(['MUJER', 'HOMBRE'] as const).map((code) => {
                  const selected = codigos.includes(code);
                  return (
                    <TouchableOpacity
                      key={code}
                      onPress={() => toggleSexo(code)}
                      activeOpacity={0.75}
                      style={[
                        styles.tile,
                        {
                          borderColor: selected ? primaryColor : borderSoft,
                          backgroundColor: selected ? `${primaryColor}12` : surfaceSubtle,
                        },
                      ]}
                    >
                      <Ionicons
                        name={code === 'MUJER' ? 'female' : 'male'}
                        size={16}
                        color={selected ? primaryColor : (textMuted as string)}
                      />
                      <ThemedText
                        style={[
                          styles.tileTxt,
                          { color: selected ? primaryColor : textColor },
                        ]}
                      >
                        {code === 'MUJER' ? 'Mujer' : 'Hombre'}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Edad: lado a lado */}
            <View style={styles.bloque}>
              <ThemedText style={[styles.bloqueTitulo, { color: textMuted }]}>
                Edad
              </ThemedText>
              <View style={styles.filaDos}>
                <View
                  style={[
                    styles.edadCard,
                    {
                      borderColor:
                        edadGe && !rangoOk ? '#ef4444' : edadGe ? primaryColor : borderSoft,
                      backgroundColor: edadGe ? `${primaryColor}08` : surfaceSubtle,
                    },
                  ]}
                >
                  <ThemedText style={[styles.edadLabel, { color: textMuted }]}>
                    Mayores de
                  </ThemedText>
                  <View style={styles.edadInputRow}>
                    <TextInput
                      style={[styles.edadInput, { color: textColor, borderColor: borderSoft, backgroundColor: cardBackground }]}
                      value={edadGe}
                      onChangeText={(t) => setEdadCampo('GE', t)}
                      keyboardType="number-pad"
                      placeholder="—"
                      placeholderTextColor={(textMuted as string) + '70'}
                      maxLength={3}
                    />
                    <ThemedText style={[styles.edadUnit, { color: textMuted }]}>años</ThemedText>
                  </View>
                </View>

                <View
                  style={[
                    styles.edadCard,
                    {
                      borderColor:
                        edadLe && !rangoOk ? '#ef4444' : edadLe ? primaryColor : borderSoft,
                      backgroundColor: edadLe ? `${primaryColor}08` : surfaceSubtle,
                    },
                  ]}
                >
                  <ThemedText style={[styles.edadLabel, { color: textMuted }]}>
                    Menores de
                  </ThemedText>
                  <View style={styles.edadInputRow}>
                    <TextInput
                      style={[styles.edadInput, { color: textColor, borderColor: borderSoft, backgroundColor: cardBackground }]}
                      value={edadLe}
                      onChangeText={(t) => setEdadCampo('LE', t)}
                      keyboardType="number-pad"
                      placeholder="—"
                      placeholderTextColor={(textMuted as string) + '70'}
                      maxLength={3}
                    />
                    <ThemedText style={[styles.edadUnit, { color: textMuted }]}>años</ThemedText>
                  </View>
                </View>
              </View>
              {edadError ? (
                <ThemedText style={styles.edadError}>{edadError}</ThemedText>
              ) : null}
            </View>

            {/* Clínico */}
            <View style={styles.bloque}>
              <ThemedText style={[styles.bloqueTitulo, { color: textMuted }]}>
                Clínico
              </ThemedText>
              <View style={styles.chipsWrap}>
                {clinicos.map((opt) => {
                  const selected = codigos.includes(opt.codigo);
                  return (
                    <TouchableOpacity
                      key={opt.codigo}
                      onPress={() => toggleClinico(opt.codigo)}
                      activeOpacity={0.75}
                      style={[
                        styles.chip,
                        {
                          borderColor: selected ? primaryColor : borderSoft,
                          backgroundColor: selected ? `${primaryColor}12` : surfaceSubtle,
                        },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.chipTxt,
                          { color: selected ? primaryColor : textColor },
                        ]}
                      >
                        {opt.label}
                      </ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Otro: solo campo de texto */}
            <View style={styles.bloque}>
              <ThemedText style={[styles.bloqueTitulo, { color: textMuted }]}>
                Otro
              </ThemedText>
              <TextInput
                style={[
                  styles.otroInput,
                  {
                    borderColor: nota.trim() ? primaryColor : borderSoft,
                    color: textColor,
                    backgroundColor: surfaceSubtle,
                  },
                ]}
                value={nota}
                onChangeText={setNota}
                placeholder="Escribe una condicional libre…"
                placeholderTextColor={(textMuted as string) + '90'}
                maxLength={240}
              />
            </View>
          </ScrollView>

          <View style={[styles.actions, { borderTopColor: borderSoft }]}>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.btnGhost, { borderColor: borderSoft }]}
              accessibilityLabel="Cancelar"
            >
              <ThemedText style={[styles.btnGhostTxt, { color: textMuted }]}>
                Cancelar
              </ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSave}
              disabled={!rangoOk}
              accessibilityLabel="Guardar condicionales"
              style={[
                styles.btnSave,
                {
                  backgroundColor: rangoOk ? primaryColor : `${primaryColor}55`,
                  opacity: rangoOk ? 1 : 0.7,
                },
              ]}
            >
              <Ionicons name="save-outline" size={16} color="#fff" />
              <ThemedText style={styles.btnSaveTxt}>Guardar</ThemedText>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    maxHeight: Platform.OS === 'web' ? ('88vh' as unknown as number) : '90%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'column',
    ...Platform.select({
      web: {
        boxShadow: '0 20px 50px rgba(15, 23, 42, 0.2)',
        display: 'flex',
      } as object,
      default: { elevation: 12 },
    }),
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  subtitle: { fontSize: 11.5, marginTop: 1 },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 0,
    ...Platform.select({
      web: { overflowY: 'auto' } as object,
      default: {},
    }),
  },
  scrollContent: { gap: 18, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  bloque: { gap: 8 },
  bloqueTitulo: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  filaDos: { flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1.5,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  tileTxt: { fontSize: 13, fontWeight: '700' },
  edadCard: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 6,
  },
  edadLabel: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
  edadInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  edadInput: {
    width: 52,
    height: 34,
    borderWidth: 1,
    borderRadius: 8,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
    padding: 0,
  },
  edadUnit: { fontSize: 11, fontWeight: '600' },
  edadError: {
    fontSize: 11,
    fontWeight: '600',
    color: '#dc2626',
    marginTop: 2,
  },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1.5,
  },
  chipTxt: { fontSize: 12, fontWeight: '700' },
  otroInput: {
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'web' ? 11 : 10,
    fontSize: 13,
    fontWeight: '500',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  btnGhost: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnGhostTxt: { fontSize: 13, fontWeight: '700' },
  btnSave: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 10,
    minWidth: 120,
    justifyContent: 'center',
  },
  btnSaveTxt: { color: '#fff', fontSize: 13, fontWeight: '800' },
});
