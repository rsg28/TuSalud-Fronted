import { StyleSheet, View, ScrollView, Animated, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

type PacienteDetalle = {
  id: string;
  tipo_documento?: string;
  dni?: string;
  apellido_paterno?: string;
  apellido_materno?: string;
  nombre?: string;
  sexo?: string;
  fecha_nacimiento?: string;
  edad?: number;
  estado_civil?: string;
  seguro_vida?: string;
  estudios_academicos?: string;
  profesion?: string;
  correo_electronico?: string;
  celular?: string;
  telefono_fijo?: string;
  codigo_trabajador?: string;
  centro_costo?: string;
  departamento?: string;
  provincia?: string;
  distrito?: string;
  nacionalidad?: string;
  ubigeo?: string;
  direccion?: string;
  empresa?: string;
};

export default function DetallePacienteScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const primaryColor = useThemeColor({}, 'primary');
  const [hasAnimated, setHasAnimated] = useState(false);
  const titleOpacity = useRef(new Animated.Value(0)).current;

  // Datos del paciente (en producción vendrían del backend)
  const paciente: PacienteDetalle = {
    id: params.id as string || '1',
    tipo_documento: 'DNI',
    dni: params.dni as string || '12345678',
    apellido_paterno: 'Pérez',
    apellido_materno: 'González',
    nombre: 'Juan',
    sexo: 'Masculino',
    fecha_nacimiento: '1990-05-15',
    edad: 34,
    estado_civil: 'Soltero',
    seguro_vida: 'Si',
    estudios_academicos: 'Universitario',
    profesion: 'Ingeniero',
    correo_electronico: 'juan.perez@email.com',
    celular: '987654321',
    telefono_fijo: '012345678',
    codigo_trabajador: 'TRAB-001',
    centro_costo: 'CC-001',
    departamento: 'Lima',
    provincia: 'Lima',
    distrito: 'San Isidro',
    nacionalidad: 'Peruana',
    ubigeo: '150131',
    direccion: 'Av. Principal 123',
    empresa: params.empresa as string || 'Empresa ABC S.A.',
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

  const nombreCompleto = `${paciente.nombre || ''} ${paciente.apellido_paterno || ''} ${paciente.apellido_materno || ''}`.trim();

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
              <Ionicons name="person" size={40} color={primaryColor} />
            </View>
            <View style={styles.profileInfo}>
              <ThemedText type="title" style={styles.title}>
                {nombreCompleto || 'Paciente'}
              </ThemedText>
              <ThemedText style={styles.subtitle}>
                {paciente.dni ? `DNI: ${paciente.dni}` : 'Sin DNI'}
              </ThemedText>
            </View>
          </View>
        </Animated.View>

        <View>
          <InfoSection title="Información Personal">
            <InfoRow label="Tipo de Documento" value={paciente.tipo_documento} icon="document-text" />
            <InfoRow label="DNI" value={paciente.dni} icon="card" />
            <InfoRow label="Sexo" value={paciente.sexo} icon="person" />
            <InfoRow label="Fecha de Nacimiento" value={paciente.fecha_nacimiento} icon="calendar" />
            <InfoRow label="Edad" value={paciente.edad?.toString()} icon="time" />
            <InfoRow label="Estado Civil" value={paciente.estado_civil} icon="heart" />
            <InfoRow label="Nacionalidad" value={paciente.nacionalidad} icon="flag" isLast />
          </InfoSection>

          <InfoSection title="Información de Contacto">
            <InfoRow label="Correo Electrónico" value={paciente.correo_electronico} icon="mail" />
            <InfoRow label="Celular" value={paciente.celular} icon="call" />
            <InfoRow label="Teléfono Fijo" value={paciente.telefono_fijo} icon="phone-portrait" />
            <InfoRow label="Dirección" value={paciente.direccion} icon="location" />
            <InfoRow label="Departamento" value={paciente.departamento} icon="map" />
            <InfoRow label="Provincia" value={paciente.provincia} />
            <InfoRow label="Distrito" value={paciente.distrito} />
            <InfoRow label="Ubigeo" value={paciente.ubigeo} isLast />
          </InfoSection>

          <InfoSection title="Información Laboral">
            <InfoRow label="Empresa" value={paciente.empresa} icon="business" />
            <InfoRow label="Código de Trabajador" value={paciente.codigo_trabajador} icon="id-card" />
            <InfoRow label="Centro de Costo" value={paciente.centro_costo} icon="calculator" />
            <InfoRow label="Profesión" value={paciente.profesion} icon="briefcase" />
            <InfoRow label="Estudios Académicos" value={paciente.estudios_academicos} icon="school" />
            <InfoRow label="Seguro de Vida" value={paciente.seguro_vida} icon="shield-checkmark" isLast />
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
