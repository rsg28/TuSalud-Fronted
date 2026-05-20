/**
 * Pantalla «Revisar cotización»
 * ------------------------------
 * Vista previa editable que se adjuntará al pedido. Diseño plano y compacto:
 * cada línea expone solo lo esencial (nombre, cantidad, precio unitario,
 * subtotal). Soporta el modelo HÍBRIDO (PERFIL / EXAMEN) introducido en
 * backend mostrando un badge sutil para perfiles EMO.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useVentasContext } from '@/contexts/VentasContext';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import ItemNombre from '@/components/items/ItemNombre';
import { isPerfil, itemKey } from '@/lib/items';

const fmt = (n: number) => `S/ ${(Number.isFinite(n) ? n : 0).toFixed(2)}`;

export default function VerCotizacionPreviewScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const wellBg = useThemeColor({ light: '#f8fafc', dark: 'rgba(15,23,42,0.45)' }, 'cardBackground');
  const inputBg = useThemeColor({ light: '#ffffff', dark: 'rgba(15,23,42,0.55)' }, 'cardBackground');

  const { previewCotizacionItems, setPreviewCotizacionItems, setIncluirCotizacionDelArchivo } =
    useVentasContext();

  const [items, setItems] = useState<PreviewCotizacionItem[]>(previewCotizacionItems ?? []);

  useEffect(() => {
    setItems(previewCotizacionItems ?? []);
  }, [previewCotizacionItems]);

  const commit = useCallback(
    (next: PreviewCotizacionItem[]) => {
      setItems(next);
      setPreviewCotizacionItems(next);
    },
    [setPreviewCotizacionItems]
  );

  /** Resumen mínimo: líneas, unidades, total. */
  const resumen = useMemo(() => {
    let unidades = 0;
    let total = 0;
    let totalBase = 0;
    let sinPrecio = 0;
    items.forEach((it) => {
      const cant = Math.max(0, Number(it.cantidad) || 0);
      const pFinal = Math.max(0, Number(it.precio_final) || 0);
      const pBase = Math.max(0, Number(it.precio_base) || 0);
      unidades += cant;
      total += pFinal * cant;
      totalBase += pBase * cant;
      if (pFinal <= 0) sinPrecio += 1;
    });
    return { unidades, total, totalBase, sinPrecio };
  }, [items]);

  const updateItem = useCallback(
    (idx: number, patch: Partial<PreviewCotizacionItem>) => {
      commit(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    },
    [items, commit]
  );

  const restablecerPrecios = useCallback(() => {
    commit(items.map((it) => ({ ...it, precio_final: Number(it.precio_base) || 0 })));
  }, [items, commit]);

  const adjuntar = useCallback(() => {
    if (items.length === 0) return;
    setPreviewCotizacionItems(items);
    setIncluirCotizacionDelArchivo(true);
    router.back();
  }, [items, setPreviewCotizacionItems, setIncluirCotizacionDelArchivo]);

  const hayItems = items.length > 0;
  const hayBase = resumen.totalBase > 0 && resumen.totalBase !== resumen.total;

  return (
    <TuSaludScreenShell
      title="Revisar cotización"
      onBack={() => router.back()}
      headerSubtitle={
        <ThemedText style={[styles.subtitle, { color: mutedText }]}>
          Ajusta cantidad y precio antes de enviar la cotización.
        </ThemedText>
      }
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{ showsVerticalScrollIndicator: true }}
      footer={
        <View
          style={[
            styles.footer,
            { borderTopColor: primaryColor + '22', backgroundColor: cardBackground },
          ]}
        >
          <View style={styles.footerRow}>
            <View style={styles.footerTotalBlock}>
              <ThemedText style={[styles.footerTotalLabel, { color: mutedText }]}>Total</ThemedText>
              <ThemedText style={[styles.footerTotalValue, { color: primaryColor }]}>
                {fmt(resumen.total)}
              </ThemedText>
            </View>
            <TouchableOpacity
              style={[
                styles.btnPrimary,
                {
                  backgroundColor: hayItems ? primaryColor : primaryColor + '55',
                },
                hayItems && styles.btnPrimaryElevated,
              ]}
              disabled={!hayItems}
              onPress={adjuntar}
              activeOpacity={0.85}
            >
              <Ionicons name="checkmark-done-outline" size={20} color="#fff" />
              <ThemedText style={styles.btnPrimaryText}>Adjuntar al pedido</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      }
    >
      {/* Resumen compacto en una sola fila */}
      {hayItems ? (
        <View
          style={[
            styles.summaryStrip,
            {
              borderColor: primaryColor + '22',
              backgroundColor: wellBg,
            },
          ]}
        >
          <View style={styles.summaryItem}>
            <ThemedText style={[styles.summaryNumber, { color: textColor }]}>
              {items.length}
            </ThemedText>
            <ThemedText style={[styles.summaryLabel, { color: mutedText }]}>
              {items.length === 1 ? 'línea' : 'líneas'}
            </ThemedText>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: primaryColor + '18' }]} />
          <View style={styles.summaryItem}>
            <ThemedText style={[styles.summaryNumber, { color: textColor }]}>
              {resumen.unidades}
            </ThemedText>
            <ThemedText style={[styles.summaryLabel, { color: mutedText }]}>unid.</ThemedText>
          </View>
          {resumen.sinPrecio > 0 ? (
            <>
              <View style={[styles.summaryDivider, { backgroundColor: primaryColor + '18' }]} />
              <View style={styles.summaryItem}>
                <ThemedText style={[styles.summaryNumber, { color: '#b45309' }]}>
                  {resumen.sinPrecio}
                </ThemedText>
                <ThemedText style={[styles.summaryLabel, { color: mutedText }]}>
                  sin precio
                </ThemedText>
              </View>
            </>
          ) : null}
        </View>
      ) : null}

      {/* Toolbar mínima: título + restablecer */}
      {hayItems ? (
        <View style={styles.toolbar}>
          <ThemedText style={[styles.sectionTitle, { color: textColor }]}>Ítems</ThemedText>
          {hayBase ? (
            <TouchableOpacity
              style={[
                styles.toolbarBtn,
                { borderColor: primaryColor + '40', backgroundColor: primaryColor + '0E' },
              ]}
              onPress={restablecerPrecios}
              activeOpacity={0.78}
              accessibilityLabel="Restablecer precios del catálogo"
            >
              <Ionicons name="refresh-outline" size={14} color={primaryColor} />
              <ThemedText style={[styles.toolbarBtnText, { color: primaryColor }]}>
                Restablecer
              </ThemedText>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* Lista de líneas o vacío */}
      {!hayItems ? (
        <View
          style={[
            styles.emptyCard,
            { borderColor: primaryColor + '25', backgroundColor: cardBackground },
          ]}
        >
          <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="document-text-outline" size={30} color={primaryColor} />
          </View>
          <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Sin ítems</ThemedText>
          <ThemedText style={[styles.emptyBody, { color: mutedText }]}>
            Vuelva al pedido y asigne exámenes o perfiles.
          </ThemedText>
          <TouchableOpacity
            style={[styles.btnGhost, { borderColor: primaryColor + '50' }]}
            onPress={() => router.back()}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={15} color={primaryColor} />
            <ThemedText style={[styles.btnGhostText, { color: primaryColor }]}>
              Volver al pedido
            </ThemedText>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.itemsList}>
          {items.map((it, idx) => {
            const cant = Math.max(0, Number(it.cantidad) || 0);
            const pBase = Math.max(0, Number(it.precio_base) || 0);
            const pFinal = Math.max(0, Number(it.precio_final) || 0);
            const subtotal = pFinal * cant;
            const perfil = isPerfil(it);
            const sinPrecio = pFinal <= 0;
            const borderHl = sinPrecio
              ? '#f59e0b66'
              : pBase > 0 && pFinal !== pBase
                ? primaryColor + '40'
                : primaryColor + '1F';
            return (
              <View
                key={`${itemKey(it)}-${idx}`}
                style={[
                  styles.lineCard,
                  { borderColor: borderHl, backgroundColor: cardBackground },
                ]}
              >
                {/* Fila superior: nombre + subtotal */}
                <View style={styles.lineTopRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ItemNombre item={it} numberOfLines={2} size="md" />
                  </View>
                  <ThemedText style={[styles.lineSubtotal, { color: primaryColor }]}>
                    {fmt(subtotal)}
                  </ThemedText>
                </View>

                {/* Fila inferior: cantidad + precio */}
                <View style={[styles.lineControls, { backgroundColor: wellBg }]}>
                  <View style={styles.qtyRow}>
                    <Pressable
                      onPress={() => updateItem(idx, { cantidad: Math.max(1, cant - 1) })}
                      disabled={cant <= 1}
                      accessibilityLabel="Disminuir cantidad"
                      style={({ pressed }) => [
                        styles.qtyBtn,
                        {
                          borderColor: primaryColor + '38',
                          backgroundColor: cardBackground,
                          opacity: cant <= 1 ? 0.4 : pressed ? 0.7 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="remove" size={15} color={primaryColor} />
                    </Pressable>
                    <TextInput
                      style={[
                        styles.qtyInput,
                        {
                          borderColor: primaryColor + '30',
                          backgroundColor: inputBg,
                          color: textColor,
                        },
                      ]}
                      keyboardType="number-pad"
                      value={String(cant)}
                      onChangeText={(t) => {
                        const n = Math.max(0, parseInt(t.replace(/\D/g, ''), 10) || 0);
                        updateItem(idx, { cantidad: n });
                      }}
                      onBlur={() => {
                        if (cant === 0) updateItem(idx, { cantidad: 1 });
                      }}
                      accessibilityLabel="Cantidad"
                    />
                    <Pressable
                      onPress={() => updateItem(idx, { cantidad: cant + 1 })}
                      accessibilityLabel="Aumentar cantidad"
                      style={({ pressed }) => [
                        styles.qtyBtn,
                        {
                          borderColor: primaryColor + '38',
                          backgroundColor: cardBackground,
                          opacity: pressed ? 0.7 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="add" size={15} color={primaryColor} />
                    </Pressable>
                  </View>

                  <View
                    style={[
                      styles.precioWrap,
                      {
                        borderColor: sinPrecio
                          ? '#f59e0b66'
                          : pBase > 0 && pFinal !== pBase
                            ? primaryColor + '55'
                            : primaryColor + '2C',
                        backgroundColor: inputBg,
                      },
                    ]}
                  >
                    <ThemedText style={[styles.precioPrefix, { color: mutedText }]}>S/</ThemedText>
                    <TextInput
                      style={[styles.precioInput, { color: textColor }]}
                      keyboardType="decimal-pad"
                      value={pFinal.toFixed(2)}
                      onChangeText={(t) => {
                        const cleaned = t.replace(',', '.').replace(/[^\d.]/g, '');
                        const match = cleaned.match(/^\d*\.?\d{0,2}/);
                        const valid = match ? match[0] : '';
                        const num = parseFloat(valid || '0') || 0;
                        updateItem(idx, { precio_final: num });
                      }}
                      selectTextOnFocus
                      accessibilityLabel="Precio unitario"
                    />
                  </View>
                </View>

                {/* Pista compacta solo cuando aporta info: precio base o sin precio */}
                {sinPrecio ? (
                  <ThemedText style={styles.lineHintWarn}>Falta precio</ThemedText>
                ) : pBase > 0 && pBase !== pFinal ? (
                  <ThemedText style={[styles.lineHint, { color: mutedText }]}>
                    Base S/ {pBase.toFixed(2)} · unitario actual {pFinal.toFixed(2)}
                  </ThemedText>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <View style={{ height: 8 }} />
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 13, lineHeight: 19, marginTop: 0 },
  scrollContent: { paddingTop: 12, paddingBottom: 36 },

  /** Tira de resumen compacta (alternativa a las 3 statCards anteriores). */
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  summaryItem: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  summaryNumber: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  summaryLabel: { fontSize: 12, fontWeight: '600' },
  summaryDivider: { width: 1, height: 22 },

  /** Toolbar compacta. */
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  toolbarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  toolbarBtnText: { fontSize: 12, fontWeight: '700' },

  /** Card vacío. */
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', marginBottom: 4 },
  emptyBody: { fontSize: 13, textAlign: 'center', marginBottom: 14 },
  btnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
  },
  btnGhostText: { fontSize: 13, fontWeight: '700' },

  /** Lista de líneas (compactas). */
  itemsList: { gap: 10 },
  lineCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  lineTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  lineSubtotal: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  lineControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    flexWrap: 'wrap',
  },
  lineHint: { fontSize: 11, fontWeight: '600' },
  lineHintWarn: { fontSize: 11, fontWeight: '700', color: '#b45309' },

  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyBtn: {
    width: 28,
    height: 28,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    minWidth: 38,
    paddingVertical: Platform.OS === 'ios' ? 4 : 0,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderRadius: 7,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
  },

  precioWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 6 : 2,
    borderWidth: 1.5,
    borderRadius: 8,
    minWidth: 110,
  },
  precioPrefix: { fontSize: 13, fontWeight: '700' },
  precioInput: {
    flex: 1,
    minWidth: 60,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
    paddingVertical: 0,
  },

  /** Footer. */
  footer: {
    padding: 14,
    paddingBottom: Platform.OS === 'ios' ? 26 : 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  footerTotalBlock: { flexShrink: 1 },
  footerTotalLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    marginBottom: 1,
  },
  footerTotalValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },

  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  btnPrimaryElevated: {
    shadowColor: '#0c4a6e',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 5,
  },
  btnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
