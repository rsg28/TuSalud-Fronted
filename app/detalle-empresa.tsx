import { StyleSheet, View, ScrollView, Animated, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

type EmpresaDetalle = {
  id: string;
  codigo?: string;
  ruc?: string;
  razon_social?: string;
  tipo_persona?: 'Persona Natural' | 'Juridica' | 'No Domiciliado';
  tipo_documento?: 'DNI' | 'PASAPORTE';
  dni?: string;
  ap_paterno?: string;
  ap_materno?: string;
  nombres_completos?: string;
  direccion?: string;
  celular?: string;
  contacto?: string;
  email?: string;
  actividad_empresa?: string;
  ubigeo?: string;
  ciudad?: string;
  condicion?: string;
  estado?: string;
  nombre_responsable_pagos?: string;
  telefono_responsable_pagos?: string;
  correo_responsable_pagos?: string;
  direccion_oficina_pagos?: string;
  fecha_presentacion_facturas?: string;
  created_at?: string;
  updated_at?: string;
};

export default function DetalleEmpresaScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const primaryColor = useThemeColor({}, 'primary');
  const [hasAnimated, setHasAnimated] = useState(false);
  const titleOpacity = useRef(new Animated.Value(0)).current;

  // Datos de la empresa (en producción vendrían del backend)
  const empresa: EmpresaDetalle = {
    id: params.id as string || '1',
    codigo: 'EMP-001',
    ruc: params.ruc as string || '20123456789',
    razon_social: params.nombre as string || 'Empresa ABC S.A.',
    tipo_persona: 'Juridica',
    tipo_documento: 'DNI',
    dni: '',
    ap_paterno: '',
    ap_materno: '',
    nombres_completos: '',
    direccion: 'Av. Principal 456, Lima',
    celular: '987654321',
    contacto: params.contacto as string || 'Juan Pérez',
    email: 'contacto@empresaabc.com',
    actividad_empresa: 'Servicios de Salud Ocupacional',
    ubigeo: '150131',
    ciudad: 'Lima',
    condicion: 'Activo',
    estado: 'Activa',
    nombre_responsable_pagos: 'María López',
    telefono_responsable_pagos: '987654322',
    correo_responsable_pagos: 'pagos@empresaabc.com',
    direccion_oficina_pagos: 'Av. Principal 456, Oficina 201',
    fecha_presentacion_facturas: '2024-01-15',
  };

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        titleOpacity.setValue(0);
        Animated.timing(titleOpacity, { toValue: 1, duration: 300, useNativeDriver: true }).start(() => setHasAnimated(true));
      } else {
        titleOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity])
  );

  const InfoRow = ({ label, value, icon, isLast }: { label: string; value?: string | number; icon?: keyof typeof Ionicons.glyphMap; isLast?: boolean }) => {
    if (!value) return null;
    return (
      <View style={[styles.infoRow, isLast && styles.infoRowLast]}>
        {icon && <Ionicons name={icon} size={18} color={primaryColor} style={styles.infoIcon} />}
        <View style={styles.infoContent}>
          <ThemedText style={styles.infoLabel}>{label}</ThemedText>
          <ThemedText style={styles.infoValue}>{value}</ThemedText>
        </View>
      </View>
    );
  };

  const InfoSection = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <View style={styles.section}>
      <ThemedText type="subtitle" style={styles.sectionTitle}>{title}</ThemedText>
      <View style={styles.sectionContent}>{children}</View>
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: titleOpacity }}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color={primaryColor} />
            </TouchableOpacity>
          </View>
          <View style={styles.profileHeader}>
            <View style={[styles.avatarContainer, { backgroundColor: primaryColor + '20' }]}>
              <Ionicons name="business" size={40} color={primaryColor} />
            </View>
            <View style={styles.profileInfo}>
              <ThemedText type="title" style={styles.title}>
                {empresa.razon_social || 'Empresa'}
              </ThemedText>
              <ThemedText style={styles.subtitle}>
                {empresa.ruc ? `RUC: ${empresa.ruc}` : 'Sin RUC'}
              </ThemedText>
            </View>
          </View>
        </Animated.View>

        <View>
          <InfoSection title="Información General">
            <InfoRow label="Código" value={empresa.codigo} icon="barcode" />
            <InfoRow label="RUC" value={empresa.ruc} icon="card" />
            <InfoRow label="Razón Social" value={empresa.razon_social} icon="business" />
            <InfoRow label="Tipo de Persona" value={empresa.tipo_persona} icon="people" />
            <InfoRow label="Estado" value={empresa.estado} icon="checkmark-circle" />
            <InfoRow label="Condición" value={empresa.condicion} icon="information-circle" />
            <InfoRow label="Actividad de la Empresa" value={empresa.actividad_empresa} icon="briefcase" isLast />
          </InfoSection>

          {(empresa.tipo_persona === 'Persona Natural' || empresa.dni || empresa.nombres_completos) && (
            <InfoSection title="Datos del Representante">
              <InfoRow label="Tipo de Documento" value={empresa.tipo_documento} icon="document-text" />
              <InfoRow label="DNI" value={empresa.dni} icon="card" />
              <InfoRow label="Apellido Paterno" value={empresa.ap_paterno} />
              <InfoRow label="Apellido Materno" value={empresa.ap_materno} />
              <InfoRow label="Nombres Completos" value={empresa.nombres_completos} icon="person" isLast />
            </InfoSection>
          )}

          <InfoSection title="Información de Contacto">
            <InfoRow label="Dirección" value={empresa.direccion} icon="location" />
            <InfoRow label="Ciudad" value={empresa.ciudad} icon="map" />
            <InfoRow label="Ubigeo" value={empresa.ubigeo} />
            <InfoRow label="Celular" value={empresa.celular} icon="call" />
            <InfoRow label="Contacto" value={empresa.contacto} icon="person" />
            <InfoRow label="Email" value={empresa.email} icon="mail" isLast />
          </InfoSection>

          <InfoSection title="Información de Cobranzas">
            <InfoRow label="Responsable de Pagos" value={empresa.nombre_responsable_pagos} icon="person-circle" />
            <InfoRow label="Teléfono Responsable" value={empresa.telefono_responsable_pagos} icon="call" />
            <InfoRow label="Correo Responsable" value={empresa.correo_responsable_pagos} icon="mail" />
            <InfoRow label="Dirección Oficina de Pagos" value={empresa.direccion_oficina_pagos} icon="location" />
            <InfoRow label="Fecha Presentación Facturas" value={empresa.fecha_presentacion_facturas} icon="calendar" isLast />
          </InfoSection>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollView: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: 20, paddingTop: 20, paddingBottom: 40 },
  header: { marginBottom: 20 },
  backButton: { padding: 8, marginLeft: -8 },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#E8E8E8',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  avatarContainer: {
    width: 70,
    height: 70,
    borderRadius: 35,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  profileInfo: { flex: 1 },
  title: { fontSize: 22, fontWeight: '700', marginBottom: 4 },
  subtitle: { fontSize: 14, opacity: 0.7 },
  section: { marginBottom: 20 },
  sectionTitle: { 
    fontSize: 16, 
    fontWeight: '700', 
    marginBottom: 12,
    color: '#1A1A1A',
    paddingHorizontal: 4,
  },
  sectionContent: { 
    backgroundColor: '#fff', 
    borderRadius: 16, 
    padding: 20, 
    borderWidth: 1,
    borderColor: '#E8E8E8',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  infoRow: { 
    flexDirection: 'row', 
    alignItems: 'flex-start', 
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F5F5',
  },
  infoRowLast: {
    borderBottomWidth: 0,
  },
  infoIcon: { marginRight: 12, marginTop: 2 },
  infoContent: { flex: 1 },
  infoLabel: { 
    fontSize: 11, 
    opacity: 0.6, 
    marginBottom: 6,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  infoValue: { 
    fontSize: 15, 
    fontWeight: '500',
    color: '#1A1A1A',
    lineHeight: 22,
  },
});
