import { useMemo } from 'react';
import { View, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useVentasContext } from '@/contexts/VentasContext';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useIsDesktop } from '@/hooks/use-is-web';
import { normalizarListaExamenesNoEncontrados } from '@/utils/examenesNoEncontradosImport';

/**
 * Muestra textos del import (protocolo, exámenes adicionales, etc.) que no tuvieron match en el catálogo.
 * `origen=cotizacion`: flujo importación de protocolo → cotización (vendedor).
 * Sin param o `origen=pedido`: flujo pedido / empleados.
 */
export default function ExamenesNoEncontradosScreen() {
  const { origen } = useLocalSearchParams<{ origen?: string }>();
  const esCotizacion = origen === 'cotizacion';
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const isDesktop = useIsDesktop();
  const { examenesNoEncontrados } = useVentasContext();

  const lista = useMemo(
    () => normalizarListaExamenesNoEncontrados(examenesNoEncontrados),
    [examenesNoEncontrados]
  );

  return (
    <TuSaludScreenShell
      title={esCotizacion ? 'Sin coincidencias (cotización)' : 'Exámenes no encontrados'}
      onBack={() => router.back()}
      maxContentWidth={900}
      showsVerticalScrollIndicator={isDesktop}
    >
      <View
        style={[
          styles.introCard,
          { backgroundColor: cardBackground, borderColor: primaryColor + '25', borderLeftColor: primaryColor },
        ]}
      >
        <View style={styles.introHeaderRow}>
          <Ionicons name="information-circle-outline" size={22} color={primaryColor} />
          <ThemedText style={[styles.introTitle, { color: primaryColor }]}>Qué significa esta lista</ThemedText>
        </View>
        {esCotizacion ? (
          <ThemedText style={styles.subtitle}>
            Estas filas o textos salieron del protocolo importado y no se pudieron vincular a un examen en el catálogo
            actual. En TuSalud, la cotización define qué exámenes entran en la oferta; esos exámenes luego se agrupan en
            perfiles EMO, se asignan a empresas (por grupo o individual) y el cliente representante usa esos perfiles
            al crear pedidos y altas. Revise nombres en el archivo o de de alta exámenes faltantes antes de reimportar.
          </ThemedText>
        ) : (
          <ThemedText style={styles.subtitle}>
            Estas referencias venían en el archivo importado, pero no existen en el catálogo actual. Asígnelas
            manualmente desde el pedido o desde precios, según el flujo. Cuando el import incluye trabajadores, se indica a
            quién corresponde cada examen.
          </ThemedText>
        )}
      </View>

      {lista.length > 0 && (
        <ThemedText style={styles.listSectionTitle}>
          {lista.length} {lista.length === 1 ? 'texto sin coincidencia' : 'textos sin coincidencia'}
        </ThemedText>
      )}

      {lista.length === 0 ? (
        <View
          style={[
            styles.empty,
            {
              borderColor: primaryColor + '25',
              backgroundColor: cardBackground,
              borderLeftWidth: 4,
              borderLeftColor: primaryColor,
            },
          ]}
        >
          <Ionicons name="checkmark-circle-outline" size={44} color={primaryColor} />
          <ThemedText style={styles.emptyTitle}>
            {esCotizacion ? 'No hay pendientes en este contexto' : 'No hay exámenes pendientes'}
          </ThemedText>
          <ThemedText style={styles.emptyBody}>
            {esCotizacion
              ? 'Importe de nuevo un Excel de protocolo desde Cotizaciones o vuelva a la vista previa si aún está activa. Si vino desde un pedido, abra de nuevo el flujo desde Nuevo pedido.'
              : 'Vuelve a Nuevo pedido o al paso de importación e inténtalo de nuevo.'}
          </ThemedText>
        </View>
      ) : (
        <View style={styles.list}>
          {lista.map((item, idx) => (
            <View
              key={`${idx}-${item.nombre.slice(0, 64)}`}
              style={[
                styles.item,
                {
                  backgroundColor: cardBackground,
                  borderColor: primaryColor + '20',
                },
                styles.itemElevated,
              ]}
            >
              <View style={styles.itemIndexWrap}>
                <ThemedText style={[styles.itemIndex, { color: primaryColor }]}>{idx + 1}</ThemedText>
              </View>
              <View style={styles.itemContent}>
                <ThemedText style={styles.itemText}>{item.nombre}</ThemedText>
                {item.pacientes.length > 0 && (
                  <View style={styles.pacientesWrap}>
                    <ThemedText style={styles.pacientesLabel}>Trabajadores:</ThemedText>
                    {item.pacientes.map((p, pIdx) => (
                      <ThemedText key={`${pIdx}-${p.dni ?? ''}-${p.nombrePaciente}`} style={styles.pacienteLine}>
                        • {p.nombrePaciente}
                        {p.dni ? ` (DNI ${p.dni})` : ''}
                      </ThemedText>
                    ))}
                  </View>
                )}
              </View>
            </View>
          ))}
        </View>
      )}

      {esCotizacion && lista.length > 0 && (
        <TouchableOpacity
          style={[styles.cta, { borderColor: primaryColor + '44' }]}
          onPress={() => router.push('/(tabs)/ventas-cotizaciones')}
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back-circle-outline" size={22} color={primaryColor} />
          <ThemedText style={[styles.ctaText, { color: primaryColor }]}>Volver a Cotizaciones</ThemedText>
        </TouchableOpacity>
      )}
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  introCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 16,
    marginBottom: 16,
  },
  introHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  introTitle: { fontSize: 15, fontWeight: '800' },
  listSectionTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' as const, opacity: 0.65, marginBottom: 10, marginTop: 4 },
  subtitle: { fontSize: 14, opacity: 0.8, lineHeight: 22 },
  empty: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 18,
      },
      default: { elevation: 5 },
    }),
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptyBody: { fontSize: 14, opacity: 0.75, textAlign: 'center', lineHeight: 20 },
  list: { gap: 8 },
  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  itemIndexWrap: { width: 28, height: 28, borderRadius: 8, backgroundColor: '#b91c1c18', alignItems: 'center', justifyContent: 'center' },
  itemIndex: { fontSize: 12, fontWeight: '800' },
  itemContent: { flex: 1, gap: 6 },
  itemElevated: {
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.07,
        shadowRadius: 10,
      },
      default: { elevation: 3 },
    }),
  },
  itemText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  pacientesWrap: { gap: 2 },
  pacientesLabel: { fontSize: 12, fontWeight: '700', opacity: 0.65, marginTop: 2 },
  pacienteLine: { fontSize: 13, lineHeight: 18, opacity: 0.85 },
  cta: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  ctaText: { fontSize: 15, fontWeight: '600' },
});
