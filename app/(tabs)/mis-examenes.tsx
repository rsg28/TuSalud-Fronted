import { StyleSheet, View, ScrollView, Animated, TouchableOpacity, TextInput } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { Ionicons } from '@expo/vector-icons';

type ExamenCliente = {
  id: string;
  nombre: string;
  fecha: string;
  resultado: string;
  medico: string;
};

export default function MisExamenesScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  
  // Animaciones de aparición
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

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

  // Datos de exámenes del cliente (solo exámenes ya realizados)
  const [examenesCliente] = useState<ExamenCliente[]>([
    {
      id: '1',
      nombre: 'Evaluación Médico Ocupacional',
      fecha: '2024-01-15',
      resultado: 'Apto',
      medico: 'Dr. Carlos Mendoza',
    },
    {
      id: '2',
      nombre: 'Examen Periódico',
      fecha: '2024-01-20',
      resultado: 'Apto con restricciones',
      medico: 'Dr. María González',
    },
    {
      id: '3',
      nombre: 'Audiometría',
      fecha: '2024-01-10',
      resultado: 'Normal',
      medico: 'Dr. Luis Ramírez',
    },
  ]);

  const filteredExamenes = examenesCliente.filter(e =>
    e.nombre.toLowerCase().includes(searchQuery.toLowerCase()) ||
    e.medico.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const renderExamenCliente = (examen: ExamenCliente) => (
    <TouchableOpacity
      key={examen.id}
      style={styles.itemCard}
      activeOpacity={0.7}
    >
      <View style={styles.itemHeader}>
        <View style={styles.itemHeaderLeft}>
          <ThemedText style={styles.itemName}>{examen.nombre}</ThemedText>
          <ThemedText style={styles.itemSubtext}>Fecha: {examen.fecha}</ThemedText>
          <ThemedText style={styles.itemSubtext}>Médico: {examen.medico}</ThemedText>
        </View>
        <View style={[styles.resultadoBadge, { backgroundColor: primaryColor + '20' }]}>
          <ThemedText style={[styles.resultadoText, { color: primaryColor }]}>
            {examen.resultado}
          </ThemedText>
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: titleOpacity }}>
          <ThemedText type="title" style={styles.title}>
            Resultados
          </ThemedText>
        </Animated.View>

        <Animated.View style={{ opacity: contentOpacity }}>
          {/* Barra de búsqueda */}
          <View style={styles.searchContainer}>
            <Ionicons name="search-outline" size={20} color="#999" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar exámenes..."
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

          {/* Lista de exámenes */}
          <View style={styles.listContainer}>
            {filteredExamenes.length > 0 ? (
              filteredExamenes.map(renderExamenCliente)
            ) : (
              <View style={styles.emptyState}>
                <Ionicons name="medical-outline" size={48} color="#CCC" />
                <ThemedText style={styles.emptyText}>
                  {searchQuery ? 'No se encontraron exámenes' : 'No hay exámenes registrados'}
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
  listContainer: {
    gap: 12,
  },
  itemCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  itemHeaderLeft: {
    flex: 1,
  },
  itemName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  itemSubtext: {
    fontSize: 14,
    opacity: 0.7,
    marginBottom: 2,
  },
  resultadoBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  resultadoText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 16,
    opacity: 0.5,
    marginTop: 16,
  },
});
