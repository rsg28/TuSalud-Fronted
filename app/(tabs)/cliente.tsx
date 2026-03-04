import { useState } from 'react';
import { StyleSheet, View, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { getSafeContentPaddingTop } from '@/constants/layout';
import { useIsDesktop } from '@/hooks/use-is-web';
import { ClientePacientes } from '@/components/cliente/ClientePacientes';
import { CotizacionesView } from '@/components/cotizaciones/CotizacionesView';
import { ClientePagos } from '@/components/cliente/ClientePagos';
import { ClienteRevision } from '@/components/cliente/ClienteRevision';

type TabCliente = 'pacientes' | 'cotizaciones' | 'pagos' | 'revision';

export default function ClienteScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const [activeTab, setActiveTab] = useState<TabCliente>('pacientes');

  const tabs: { key: TabCliente; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'pacientes', label: 'Pacientes', icon: 'people-outline' },
    { key: 'cotizaciones', label: 'Cotizaciones', icon: 'document-text-outline' },
    { key: 'pagos', label: 'Pagos', icon: 'receipt-outline' },
    { key: 'revision', label: 'Revisión', icon: 'clipboard-outline' },
  ];

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={styles.header}>
        <ThemedText type="title" style={styles.title}>
          Mi Empresa
        </ThemedText>
        <ThemedText style={styles.subtitle}>
          Gestiona empleados, cotizaciones y pagos
        </ThemedText>
      </View>

      <View style={[styles.tabsRow, { borderColor: primaryColor + '30' }]}>
        {tabs.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[
              styles.tab,
              activeTab === tab.key && { backgroundColor: primaryColor, borderColor: primaryColor },
            ]}
            onPress={() => setActiveTab(tab.key)}
            activeOpacity={0.8}
          >
            <Ionicons
              name={tab.icon}
              size={18}
              color={activeTab === tab.key ? '#fff' : primaryColor}
            />
            <ThemedText
              style={[
                styles.tabText,
                activeTab === tab.key && styles.tabTextActive,
                activeTab === tab.key && { color: '#fff' },
                activeTab !== tab.key && { color: primaryColor },
              ]}
            >
              {tab.label}
            </ThemedText>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.content}>
        {activeTab === 'pacientes' && <ClientePacientes />}
        {activeTab === 'cotizaciones' && <CotizacionesView rol="cliente" />}
        {activeTab === 'pagos' && <ClientePagos />}
        {activeTab === 'revision' && <ClienteRevision />}
      </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  header: { paddingHorizontal: 20, paddingTop: getSafeContentPaddingTop(), paddingBottom: 16 },
  title: { marginBottom: 4 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  tabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    backgroundColor: '#f8f8f8',
  },
  tab: {
    flex: 1,
    minWidth: '45%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    margin: 2,
  },
  tabText: { fontSize: 12, fontWeight: '600' },
  tabTextActive: { color: '#fff' },
  content: { flex: 1, paddingHorizontal: 20 },
});
