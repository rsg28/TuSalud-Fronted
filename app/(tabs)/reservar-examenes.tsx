import { StyleSheet, View, ScrollView, Animated, TouchableOpacity, TextInput } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Notification } from '@/components/notification';
import { useRef, useState, useCallback, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

type Examen = {
  id: number;
  descripcion: string;
  especialidad: string;
  precio: number;
  lugares?: string[];
};

export default function ReservarExamenesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const accentColor = useThemeColor({}, 'accent');
  const [hasAnimated, setHasAnimated] = useState(false);
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;

  // Estados
  const [searchQuery, setSearchQuery] = useState('');
  const [filterEspecialidad, setFilterEspecialidad] = useState<string>('todos');
  const [selectedExamenes, setSelectedExamenes] = useState<number[]>([]);
  const [showNotification, setShowNotification] = useState(false);
  const [notificationData, setNotificationData] = useState({ fecha: '', hora: '' });

  // Mostrar notificación cuando se confirma una reserva
  useEffect(() => {
    if (params.reservaConfirmada === 'true') {
      setNotificationData({
        fecha: params.fechaReserva as string || '',
        hora: params.horaReserva as string || '',
      });
      setShowNotification(true);
      // Limpiar los parámetros
      router.setParams({ reservaConfirmada: '', fechaReserva: '', horaReserva: '' });
    }
  }, [params.reservaConfirmada]);

  // Datos de ejemplo - exámenes disponibles
  const [examenes] = useState<Examen[]>([
    {
      id: 138,
      descripcion: 'Calcio en orina',
      especialidad: 'LABORATORIO',
      precio: 9.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
    {
      id: 142,
      descripcion: 'Ganmaglutamil transpeptidasa (GGTP)',
      especialidad: 'LABORATORIO',
      precio: 9.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
    {
      id: 152,
      descripcion: 'Fibrinógeno',
      especialidad: 'LABORATORIO',
      precio: 9.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
    {
      id: 157,
      descripcion: 'RPR/VDRL',
      especialidad: 'LABORATORIO',
      precio: 9.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
    {
      id: 160,
      descripcion: 'Hemograma Completo',
      especialidad: 'LABORATORIO',
      precio: 25.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
    {
      id: 165,
      descripcion: 'Electrocardiograma',
      especialidad: 'CARDIOLOGÍA',
      precio: 35.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
    {
      id: 170,
      descripcion: 'Radiografía de Tórax',
      especialidad: 'RADIOLOGÍA',
      precio: 45.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
    {
      id: 175,
      descripcion: 'Ecografía Abdominal',
      especialidad: 'RADIOLOGÍA',
      precio: 60.00,
      lugares: ['Sede Arequipa', 'Sede de Ilo'],
    },
  ]);

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        titleOpacity.setValue(0);
        contentOpacity.setValue(0);
        Animated.sequence([
          Animated.timing(titleOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(contentOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
        ]).start(() => setHasAnimated(true));
      } else {
        titleOpacity.setValue(1);
        contentOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity, contentOpacity])
  );

  // Obtener especialidades únicas
  const especialidades = ['todos', ...Array.from(new Set(examenes.map(e => e.especialidad)))];

  // Filtrar exámenes
  const examenesFiltrados = examenes.filter(examen => {
    const matchSearch = !searchQuery ||
      examen.descripcion.toLowerCase().includes(searchQuery.toLowerCase()) ||
      examen.especialidad.toLowerCase().includes(searchQuery.toLowerCase()) ||
      examen.id.toString().includes(searchQuery);

    const matchEspecialidad = filterEspecialidad === 'todos' || examen.especialidad === filterEspecialidad;

    return matchSearch && matchEspecialidad;
  });

  const toggleExamen = (examenId: number) => {
    setSelectedExamenes(prev =>
      prev.includes(examenId)
        ? prev.filter(id => id !== examenId)
        : [...prev, examenId]
    );
  };

  const handleReservar = () => {
    if (selectedExamenes.length === 0) {
      alert('Por favor selecciona al menos un examen');
      return;
    }
    
    // Obtener exámenes seleccionados y navegar a la página de confirmación
    const examenesSeleccionados = examenes.filter(e => selectedExamenes.includes(e.id));
    
    router.push({
      pathname: '/confirmar-reserva',
      params: {
        examenes: JSON.stringify(examenesSeleccionados),
      },
    });
    
    // Limpiar selección después de navegar
    setSelectedExamenes([]);
  };

  const formatPrice = (price: number) => {
    return `S/. ${price.toFixed(2)}`;
  };

  const formatEspecialidad = (esp: string) => {
    if (esp === 'todos') return 'Todos';
    return esp.charAt(0).toUpperCase() + esp.slice(1).toLowerCase();
  };

  const examenesSeleccionados = examenes.filter(e => selectedExamenes.includes(e.id));

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: titleOpacity }}>
          <ThemedText type="title" style={styles.title}>
            Reservar Exámenes
          </ThemedText>
          <ThemedText style={styles.subtitle}>
            Selecciona los exámenes que deseas reservar
          </ThemedText>
        </Animated.View>

        <Animated.View style={{ opacity: contentOpacity }}>
          {/* Barra de búsqueda */}
          <View style={styles.searchContainer}>
            <Ionicons name="search-outline" size={20} color="#999" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar examen..."
              placeholderTextColor="#999"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={20} color="#999" />
              </TouchableOpacity>
            )}
          </View>

          {/* Filtros de especialidad */}
          <View style={styles.filtersSection}>
            <ThemedText style={styles.filtersLabel}>Especialidad</ThemedText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersContainer} contentContainerStyle={styles.filtersContent}>
              {especialidades.map((especialidad) => {
                const isSelected = filterEspecialidad === especialidad;
                return (
                  <TouchableOpacity
                    key={especialidad}
                    style={[
                      styles.filterChip,
                      isSelected && { backgroundColor: primaryColor },
                    ]}
                    onPress={() => setFilterEspecialidad(especialidad)}
                    activeOpacity={0.7}
                  >
                    <ThemedText
                      style={[
                        styles.filterChipText,
                        isSelected && { color: '#fff', fontWeight: '600' },
                      ]}
                    >
                      {formatEspecialidad(especialidad)}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Lista de exámenes */}
          <View style={styles.listContainer}>
            {examenesFiltrados.length > 0 ? (
              examenesFiltrados.map((examen) => {
                const isSelected = selectedExamenes.includes(examen.id);
                return (
                  <TouchableOpacity
                    key={examen.id}
                    style={[
                      styles.examenCard,
                      isSelected && { borderColor: primaryColor, borderWidth: 2, backgroundColor: primaryColor + '10' },
                    ]}
                    onPress={() => toggleExamen(examen.id)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.cardHeader}>
                      <TouchableOpacity
                        style={styles.checkboxContainer}
                        onPress={() => toggleExamen(examen.id)}
                        activeOpacity={1}
                      >
                        <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                          {isSelected && <Ionicons name="checkmark" size={16} color="#fff" />}
                        </View>
                      </TouchableOpacity>
                      <View style={[styles.iconContainer, { backgroundColor: primaryColor + '20' }]}>
                        <Ionicons name="flask-outline" size={24} color={primaryColor} />
                      </View>
                      <View style={styles.cardContent}>
                        <ThemedText style={styles.examenId}>ID: {examen.id}</ThemedText>
                        <ThemedText style={styles.examenDescripcion}>{examen.descripcion}</ThemedText>
                        <View style={styles.examenMeta}>
                          <View style={styles.especialidadBadge}>
                            <Ionicons name="medical-outline" size={14} color="#666" />
                            <ThemedText style={styles.especialidadText}>{examen.especialidad}</ThemedText>
                          </View>
                          <View style={styles.precioContainer}>
                            <ThemedText style={[styles.precioText, { color: primaryColor }]}>
                              {formatPrice(examen.precio)}
                            </ThemedText>
                          </View>
                        </View>
                        {examen.lugares && examen.lugares.length > 0 && (
                          <View style={styles.lugaresContainer}>
                            <Ionicons name="location-outline" size={14} color="#999" />
                            <ThemedText style={styles.lugaresText}>
                              {examen.lugares.length} {examen.lugares.length === 1 ? 'lugar disponible' : 'lugares disponibles'}
                            </ThemedText>
                          </View>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })
            ) : (
              <View style={styles.emptyState}>
                <Ionicons name="search-outline" size={48} color="#CCC" />
                <ThemedText style={styles.emptyText}>
                  {searchQuery || filterEspecialidad !== 'todos'
                    ? 'No se encontraron exámenes con los filtros aplicados'
                    : 'No hay exámenes disponibles'}
                </ThemedText>
              </View>
            )}
          </View>
        </Animated.View>
      </ScrollView>

      {/* Botón flotante para reservar */}
      {selectedExamenes.length > 0 && (
        <TouchableOpacity
          style={[styles.floatingButton, { backgroundColor: primaryColor }]}
          onPress={handleReservar}
          activeOpacity={0.8}
        >
          <Ionicons name="calendar" size={24} color="#fff" />
          <ThemedText style={styles.floatingButtonText}>
            Reservar ({selectedExamenes.length})
          </ThemedText>
        </TouchableOpacity>
      )}

      {/* Notificación de reserva confirmada */}
      {showNotification && (
        <View style={styles.notificationContainer}>
          <Notification
            type="success"
            message="Reserva confirmada"
            subText={`${notificationData.fecha} a las ${notificationData.hora}`}
            visible={showNotification}
            autoHide={true}
            duration={3000}
            onClose={() => setShowNotification(false)}
          />
        </View>
      )}
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  inner: { flex: 1 },
  innerDesktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  notificationContainer: {
    position: 'absolute',
    top: 60,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 1000,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: 20,
    paddingTop: 80,
    gap: 20,
    paddingBottom: 100, // Espacio para el botón flotante
  },
  title: {
    marginTop: 0,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    opacity: 0.7,
    marginBottom: 16,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 16,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#000',
  },
  filtersSection: {
    marginBottom: 20,
  },
  filtersLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#666',
    marginBottom: 10,
  },
  filtersContainer: {
    flexGrow: 0,
  },
  filtersContent: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 24,
    backgroundColor: '#F5F5F5',
  },
  filterChipText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#555',
  },
  listContainer: {
    gap: 12,
  },
  examenCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  checkboxContainer: {
    paddingTop: 2,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#999',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  checkboxSelected: {
    backgroundColor: '#4CAF50',
    borderColor: '#4CAF50',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardContent: {
    flex: 1,
  },
  examenId: {
    fontSize: 12,
    opacity: 0.6,
    marginBottom: 4,
  },
  examenDescripcion: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  examenMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  especialidadBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F5F5F5',
  },
  especialidadText: {
    fontSize: 12,
    color: '#666',
    fontWeight: '500',
  },
  precioContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  precioText: {
    fontSize: 16,
    fontWeight: '700',
  },
  lugaresContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  lugaresText: {
    fontSize: 12,
    opacity: 0.7,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    gap: 16,
  },
  emptyText: {
    fontSize: 14,
    opacity: 0.7,
    textAlign: 'center',
  },
  floatingButton: {
    position: 'absolute',
    bottom: 20,
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  floatingButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});
