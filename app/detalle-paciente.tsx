import { StyleSheet, View, Animated } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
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
  const cardBackground = useThemeColor({}, 'cardBackground');
  const borderSoft = useThemeColor({ light: '#E8E8E8' }, 'border');
  const [hasAnimated, setHasAnimated] = useState(false);
  const titleOpacity = useRef(new Animated.Value(0)).current;

  const paciente: PacienteDetalle = {
    id: (params.id as string) || '1',
    tipo_documento: 'DNI',
    dni: (params.dni as string) || '12345678',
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
    empresa: (params.empresa as string) || 'Empresa ABC S.A.',
  };

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        titleOpacity.setValue(0);
        Animated.timing(titleOpacity, { toValue: 1, duration: 300, useNativeDriver: true }).start(() =>
          setHasAnimated(true)
        );
      } else {
        titleOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity])
  );

  const InfoRow = ({
    label,
    value,
    icon,
    isLast,
  }: {
    label: string;
    value?: string | number;
    icon?: keyof typeof Ionicons.glyphMap;
    isLast?: boolean;
  }) => {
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
      <ThemedText type="subtitle" style={[styles.sectionTitle, { color: primaryColor }]}>
        {title}
      </ThemedText>
      <View
        style={[
          styles.sectionContent,
          {
            backgroundColor: cardBackground,
            borderColor: borderSoft,
            borderLeftWidth: 4,
            borderLeftColor: primaryColor,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );

  const nombreCompleto =
    `${paciente.nombre || ''} ${paciente.apellido_paterno || ''} ${paciente.apellido_materno || ''}`.trim();
  const dniLine = paciente.dni ? `${paciente.tipo_documento ?? 'Doc.'}: ${paciente.dni}` : 'Sin documento';

  return (
    <TuSaludScreenShell
      title={nombreCompleto || 'Trabajador'}
      headerSubtitle={<ThemedText style={styles.headerDoc}>{dniLine}</ThemedText>}
      onBack={() => router.back()}
    >
      <Animated.View style={{ opacity: titleOpacity }}>
        <View
          style={[
            styles.profileHeader,
            {
              backgroundColor: cardBackground,
              borderColor: primaryColor + '22',
              borderLeftWidth: 4,
              borderLeftColor: primaryColor,
            },
          ]}
        >
          <View style={[styles.avatarContainer, { backgroundColor: primaryColor + '20' }]}>
            <Ionicons name="person" size={40} color={primaryColor} />
          </View>
        </View>
      </Animated.View>

      <View>
        <InfoSection title="Información personal">
          <InfoRow label="Tipo de documento" value={paciente.tipo_documento} icon="document-text" />
          <InfoRow label="DNI" value={paciente.dni} icon="card" />
          <InfoRow label="Sexo" value={paciente.sexo} icon="person" />
          <InfoRow label="Fecha de nacimiento" value={paciente.fecha_nacimiento} icon="calendar" />
          <InfoRow label="Edad" value={paciente.edad?.toString()} icon="time" />
          <InfoRow label="Estado civil" value={paciente.estado_civil} icon="heart" />
          <InfoRow label="Nacionalidad" value={paciente.nacionalidad} icon="flag" isLast />
        </InfoSection>

        <InfoSection title="Información de contacto">
          <InfoRow label="Correo electrónico" value={paciente.correo_electronico} icon="mail" />
          <InfoRow label="Celular" value={paciente.celular} icon="call" />
          <InfoRow label="Teléfono fijo" value={paciente.telefono_fijo} icon="phone-portrait" />
          <InfoRow label="Dirección" value={paciente.direccion} icon="location" />
          <InfoRow label="Departamento" value={paciente.departamento} icon="map" />
          <InfoRow label="Provincia" value={paciente.provincia} />
          <InfoRow label="Distrito" value={paciente.distrito} />
          <InfoRow label="Ubigeo" value={paciente.ubigeo} isLast />
        </InfoSection>

        <InfoSection title="Información laboral">
          <InfoRow label="Empresa" value={paciente.empresa} icon="business" />
          <InfoRow label="Código de trabajador" value={paciente.codigo_trabajador} icon="id-card" />
          <InfoRow label="Centro de costo" value={paciente.centro_costo} icon="calculator" />
          <InfoRow label="Profesión" value={paciente.profesion} icon="briefcase" />
          <InfoRow label="Estudios académicos" value={paciente.estudios_academicos} icon="school" />
          <InfoRow label="Seguro de vida" value={paciente.seguro_vida} icon="shield-checkmark" isLast />
        </InfoSection>
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  headerDoc: { fontSize: 14, opacity: 0.75 },
  profileHeader: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    paddingVertical: 24,
    paddingHorizontal: 20,
    marginBottom: 24,
    borderWidth: 1,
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
  },
  section: { marginBottom: 20 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  sectionContent: {
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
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
    lineHeight: 22,
  },
});
