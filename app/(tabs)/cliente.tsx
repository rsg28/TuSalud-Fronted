import { useState } from 'react';
import { StyleSheet, View, TouchableOpacity, Platform } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { TuSaludTabScaffold } from '@/components/layout/TuSaludTabScaffold';
import { TuSaludTabScreenHeader } from '@/components/layout/TuSaludTabScreenHeader';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { Notification } from '@/components/notification';
import { ClientePacientes } from '@/components/cliente/ClientePacientes';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { ClientePagos } from '@/components/cliente/ClientePagos';
import { ClienteRevision } from '@/components/cliente/ClienteRevision';

type TabCliente = 'pacientes' | 'cotizaciones' | 'pagos' | 'revision';

export default function ClienteScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const surfaceSubtle = useThemeColor({ light: '#f1f5f9', dark: '#101820' }, 'cardBackground');
  const borderSoft = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');
  const [activeTab, setActiveTab] = useState<TabCliente>('pacientes');
  const [importError, setImportError] = useState<string | null>(null);

  const tabs: { key: TabCliente; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'pacientes', label: 'Trabajadores', icon: 'people-outline' },
    { key: 'cotizaciones', label: 'Cotizaciones', icon: 'document-text-outline' },
    { key: 'pagos', label: 'Pagos', icon: 'receipt-outline' },
    { key: 'revision', label: 'Revisión', icon: 'clipboard-outline' },
  ];

  return (
    <TuSaludTabScaffold maxContentWidth={960}>
      {importError && (
        <View style={styles.importErrorNotification} pointerEvents="box-none">
          <Notification
            type="error"
            message={importError}
            visible
            autoHide
            duration={5000}
            onClose={() => setImportError(null)}
          />
        </View>
      )}
      <TuSaludTabScreenHeader title="Mi empresa" subtitle="Empleados, cotizaciones y pagos" />

      <View
        style={[
          styles.tabsRow,
          { borderColor: borderSoft, backgroundColor: surfaceSubtle },
        ]}
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[
                styles.tab,
                active && { backgroundColor: primaryColor, borderColor: primaryColor },
              ]}
              onPress={() => setActiveTab(tab.key)}
              activeOpacity={0.85}
            >
              <Ionicons
                name={tab.icon}
                size={16}
                color={active ? '#fff' : primaryColor}
              />
              <ThemedText
                style={[
                  styles.tabText,
                  active ? styles.tabTextActive : { color: primaryColor },
                ]}
                numberOfLines={1}
              >
                {tab.label}
              </ThemedText>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.content}>
        {activeTab === 'pacientes' && <ClientePacientes onImportError={setImportError} embedded />}
        {activeTab === 'cotizaciones' && <CotizacionesView rol="cliente" />}
        {activeTab === 'pagos' && <ClientePagos embedded />}
        {activeTab === 'revision' && <ClienteRevision />}
      </View>
    </TuSaludTabScaffold>
  );
}

const styles = StyleSheet.create({
  importErrorNotification: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    ...Platform.select({
      web: { cursor: 'pointer' as const },
      default: {},
    }),
  },
  tabText: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
  tabTextActive: { color: '#fff' },
  content: { flex: 1, paddingHorizontal: 20 },
});
