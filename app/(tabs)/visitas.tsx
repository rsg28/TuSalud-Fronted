import { StyleSheet, View, ScrollView, Animated, TouchableOpacity, TextInput } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback, useMemo } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';

type Visita = {
  id: string;
  fecha: string;
  estado: 'completada' | 'pendiente' | 'cancelada';
  monto: number;
  pagado: boolean;
  examenes: string[];
};

export default function VisitasScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const isDesktop = useIsDesktop();
  
  // Animaciones de aparición
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);
  
  // Estados de búsqueda y filtro
  const [searchQuery, setSearchQuery] = useState('');
  const [filterEstado, setFilterEstado] = useState<'todos' | 'pendiente' | 'completada'>('todos');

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
        ]).start(() => {
          setHasAnimated(true);
        });
      } else {
        titleOpacity.setValue(1);
        contentOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity, contentOpacity])
  );

  // Datos de ejemplo
  const [visitas] = useState<Visita[]>([
    {
      id: '1',
      fecha: '2024-01-15',
      estado: 'completada',
      monto: 250,
      pagado: true,
      examenes: ['Triaje', 'Laboratorio', 'Rayos X'],
    },
    {
      id: '2',
      fecha: '2024-01-20',
      estado: 'completada',
      monto: 180,
      pagado: false,
      examenes: ['Electrocardiograma', 'Espirometría'],
    },
    {
      id: '3',
      fecha: '2024-01-25',
      estado: 'pendiente',
      monto: 300,
      pagado: false,
      examenes: ['Oftalmología', 'Audiometría', 'Psicología'],
    },
  ]);

  const getEstadoColor = (estado: string) => {
    switch (estado) {
      case 'completada':
        return '#4CAF50';
      case 'pendiente':
        return '#FFA500';
      case 'cancelada':
        return '#F44336';
      default:
        return '#757575';
    }
  };

  const getEstadoIcon = (estado: string) => {
    switch (estado) {
      case 'completada':
        return 'checkmark-circle';
      case 'pendiente':
        return 'time';
      case 'cancelada':
        return 'close-circle';
      default:
        return 'help-circle';
    }
  };

  const formatFecha = (fecha: string) => {
    const date = new Date(fecha);
    const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
    return date.toLocaleDateString('es-ES', options);
  };

  const handleEditarVisita = (visita: Visita) => {
    // TODO: Implementar lógica de edición
    console.log('Editar visita:', visita.id);
  };

  const handleCancelarVisita = (visita: Visita) => {
    // TODO: Implementar lógica de cancelación
    console.log('Cancelar visita:', visita.id);
  };

  // Filtrar y ordenar visitas
  const visitasFiltradasYOrdenadas = useMemo(() => {
    let visitasFiltradas = [...visitas];

    // Filtrar por búsqueda (examen o fecha)
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      visitasFiltradas = visitasFiltradas.filter(visita => {
        // Buscar en exámenes
        const matchExamen = visita.examenes.some(examen => 
          examen.toLowerCase().includes(query)
        );
        // Buscar en fecha (formato original y formateado)
        const fechaOriginal = visita.fecha.toLowerCase();
        const fechaFormateada = formatFecha(visita.fecha).toLowerCase();
        const matchFecha = fechaOriginal.includes(query) || fechaFormateada.includes(query);
        
        return matchExamen || matchFecha;
      });
    }

    // Filtrar por estado
    if (filterEstado !== 'todos') {
      visitasFiltradas = visitasFiltradas.filter(visita => 
        visita.estado === filterEstado
      );
    }

    // Ordenar: pendientes primero, luego completadas, luego canceladas
    visitasFiltradas.sort((a, b) => {
      const ordenEstado: { [key: string]: number } = {
        'pendiente': 1,
        'completada': 2,
        'cancelada': 3,
      };
      return ordenEstado[a.estado] - ordenEstado[b.estado];
    });

    return visitasFiltradas;
  }, [visitas, searchQuery, filterEstado]);

  const renderVisita = (visita: Visita) => (
    <TouchableOpacity
      key={visita.id}
      style={styles.visitaCard}
      activeOpacity={0.7}
    >
      <View style={styles.visitaHeader}>
        <View style={styles.visitaHeaderLeft}>
          <View style={styles.fechaContainer}>
            <Ionicons name="calendar-outline" size={18} color={primaryColor} style={styles.fechaIcon} />
            <ThemedText style={styles.visitaFecha}>{formatFecha(visita.fecha)}</ThemedText>
          </View>
        </View>
        <View style={[styles.estadoBadge, { backgroundColor: getEstadoColor(visita.estado) + '20' }]}>
          <Ionicons 
            name={getEstadoIcon(visita.estado) as any} 
            size={18} 
            color={getEstadoColor(visita.estado)} 
          />
        </View>
      </View>
      
      <View style={styles.examenesContainer}>
        <View style={styles.examenesList}>
          {visita.examenes.map((examen, index) => (
            <View key={index} style={[styles.examenTag, { borderColor: primaryColor + '30' }]}>
              <Ionicons name="checkmark-circle" size={14} color={primaryColor} style={styles.examenIcon} />
              <ThemedText style={styles.examenTagText}>{examen}</ThemedText>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.visitaFooter}>
        <View style={styles.montoContainer}>
          <Ionicons name="cash-outline" size={18} color="#666" />
          <View style={styles.montoInfo}>
            <ThemedText style={styles.montoLabel}>Total</ThemedText>
            <ThemedText style={styles.montoValue}>S/ {visita.monto.toLocaleString()}</ThemedText>
          </View>
        </View>
        {!visita.pagado && (
          <View style={[styles.pagoBadge, { backgroundColor: '#FFA50015', borderColor: '#FFA50030' }]}>
            <Ionicons name="alert-circle" size={18} color="#FFA500" />
          </View>
        )}
        {visita.pagado && (
          <View style={[styles.pagoBadge, { backgroundColor: '#4CAF5015', borderColor: '#4CAF5030' }]}>
            <Ionicons name="checkmark-circle" size={18} color="#4CAF50" />
          </View>
        )}
      </View>

      {visita.estado === 'pendiente' && (
        <View style={styles.accionesContainer}>
          <TouchableOpacity
            style={[styles.accionButton, styles.editarButton, { borderColor: primaryColor + '30' }]}
            onPress={() => handleEditarVisita(visita)}
            activeOpacity={0.7}
          >
            <Ionicons name="create-outline" size={16} color={primaryColor} />
            <ThemedText style={[styles.accionButtonText, { color: primaryColor }]}>Editar</ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.accionButton, styles.cancelarButton]}
            onPress={() => handleCancelarVisita(visita)}
            activeOpacity={0.7}
          >
            <Ionicons name="close-circle-outline" size={16} color="#F44336" />
            <ThemedText style={[styles.accionButtonText, { color: '#F44336' }]}>Cancelar</ThemedText>
          </TouchableOpacity>
        </View>
      )}
    </TouchableOpacity>
  );

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: titleOpacity }}>
          <ThemedText type="title" style={styles.title}>
            Visitas
          </ThemedText>
        </Animated.View>

        {/* Barra de búsqueda */}
        <Animated.View style={{ opacity: contentOpacity }}>
          <View style={styles.searchContainer}>
            <Ionicons name="search-outline" size={20} color="#999" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar por examen o fecha..."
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

          {/* Filtros de estado */}
          <View style={styles.filtersContainer}>
            {(['todos', 'pendiente', 'completada'] as const).map((estado) => (
              <TouchableOpacity
                key={estado}
                style={[
                  styles.filterButton,
                  filterEstado === estado && { backgroundColor: primaryColor, borderColor: primaryColor },
                ]}
                onPress={() => setFilterEstado(estado)}
                activeOpacity={0.7}
              >
                <ThemedText
                  style={[
                    styles.filterButtonText,
                    filterEstado === estado && { color: '#fff' },
                  ]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {estado === 'todos' ? 'Todos' : estado === 'pendiente' ? 'Pendiente' : 'Completada'}
                </ThemedText>
              </TouchableOpacity>
            ))}
          </View>
        </Animated.View>

        {/* Lista de visitas */}
        <Animated.View style={{ opacity: contentOpacity }}>
          <View style={styles.visitasList}>
            {visitasFiltradasYOrdenadas.length > 0 ? (
              visitasFiltradasYOrdenadas.map(renderVisita)
            ) : (
              <View style={styles.emptyState}>
                <Ionicons name="calendar-outline" size={48} color="#CCC" />
                <ThemedText style={styles.emptyText}>
                  {searchQuery || filterEstado !== 'todos' 
                    ? 'No se encontraron visitas con los filtros aplicados'
                    : 'No hay visitas registradas'}
                </ThemedText>
              </View>
            )}
          </View>
        </Animated.View>
      </ScrollView>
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
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: 20,
    paddingTop: 80,
    gap: 20,
    paddingBottom: 40,
  },
  title: {
    marginTop: 0,
    marginBottom: 8,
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
    marginBottom: 12,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#000',
  },
  filtersContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  filterButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 80,
  },
  filterButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
  },
  visitasList: {
    gap: 16,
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
  visitaCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E8E8E8',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  visitaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  visitaHeaderLeft: {
    flex: 1,
  },
  fechaContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  fechaIcon: {
    marginRight: 8,
  },
  visitaFecha: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1A1A1A',
    letterSpacing: 0.2,
  },
  estadoBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  examenesContainer: {
    marginBottom: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#F5F5F5',
  },
  examenesList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  examenTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F7FF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  examenIcon: {
    marginRight: 6,
  },
  examenTagText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#1A1A1A',
  },
  visitaFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#F5F5F5',
  },
  montoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  montoInfo: {
    flexDirection: 'column',
  },
  montoLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: '#999',
    marginBottom: 2,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  montoValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1A1A1A',
  },
  pagoBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  accionesContainer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#F5F5F5',
  },
  accionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
  },
  editarButton: {
    backgroundColor: '#F0F7FF',
  },
  cancelarButton: {
    backgroundColor: '#FFF5F5',
    borderColor: '#F4433630',
  },
  accionButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
