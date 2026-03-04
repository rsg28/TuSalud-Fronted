import { StyleSheet, View, ScrollView, Animated, TouchableOpacity, TextInput, Modal } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Ionicons } from '@expo/vector-icons';

type UserRole = 'manager' | 'vendedor' | 'cliente';

type Usuario = {
  id: string;
  nombre: string;
  apellidos: string;
  email: string;
  fechaCreacion: string;
  rol: UserRole;
};

export default function GestionUsuariosScreen() {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const backgroundColor = useThemeColor({}, 'background');
  const textColor = useThemeColor({}, 'text');
  const borderColor = useThemeColor({}, 'border');
  const colorScheme = useColorScheme();
  
  // Estados de filtros
  const [filtroEmail, setFiltroEmail] = useState('');
  const [filtroNombre, setFiltroNombre] = useState('');
  const [filtroFechaReciente, setFiltroFechaReciente] = useState(false);
  
  // Estado para usuarios (simulado)
  const [usuarios, setUsuarios] = useState<Usuario[]>([
    {
      id: '1',
      nombre: 'Juan',
      apellidos: 'Pérez',
      email: 'juan.perez@tusalud.com',
      fechaCreacion: new Date().toISOString().split('T')[0],
      rol: 'vendedor',
    },
    {
      id: '2',
      nombre: 'María',
      apellidos: 'González',
      email: 'maria.gonzalez@tusalud.com',
      fechaCreacion: new Date().toISOString().split('T')[0],
      rol: 'vendedor',
    },
    {
      id: '3',
      nombre: 'Carlos',
      apellidos: 'Rodríguez',
      email: 'carlos.rodriguez@tusalud.com',
      fechaCreacion: '2024-01-15',
      rol: 'cliente',
    },
    {
      id: '4',
      nombre: 'Ana',
      apellidos: 'Martínez',
      email: 'ana.martinez@tusalud.com',
      fechaCreacion: '2024-01-10',
      rol: 'manager',
    },
    {
      id: '5',
      nombre: 'Luis',
      apellidos: 'Sánchez',
      email: 'luis.sanchez@tusalud.com',
      fechaCreacion: new Date().toISOString().split('T')[0],
      rol: 'vendedor',
    },
  ]);
  
  // Estado para menú desplegable
  const [menuAbierto, setMenuAbierto] = useState<string | null>(null);
  
  // Animaciones
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const filtersOpacity = useRef(new Animated.Value(0)).current;
  const resultsOpacity = useRef(new Animated.Value(0)).current;
  const [hasAnimated, setHasAnimated] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!hasAnimated) {
        titleOpacity.setValue(0);
        filtersOpacity.setValue(0);
        resultsOpacity.setValue(0);

        Animated.sequence([
          Animated.timing(titleOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(filtersOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
          Animated.timing(resultsOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }),
        ]).start(() => {
          setHasAnimated(true);
        });
      } else {
        titleOpacity.setValue(1);
        filtersOpacity.setValue(1);
        resultsOpacity.setValue(1);
      }
    }, [hasAnimated, titleOpacity, filtersOpacity, resultsOpacity])
  );

  // Filtrar usuarios
  const usuariosFiltrados = usuarios.filter((usuario) => {
    const emailMatch = !filtroEmail || usuario.email.toLowerCase().includes(filtroEmail.toLowerCase());
    const nombreMatch = !filtroNombre || 
      `${usuario.nombre} ${usuario.apellidos}`.toLowerCase().includes(filtroNombre.toLowerCase());
    
    let fechaMatch = true;
    if (filtroFechaReciente) {
      const hoy = new Date().toISOString().split('T')[0];
      fechaMatch = usuario.fechaCreacion === hoy;
    }
    
    return emailMatch && nombreMatch && fechaMatch;
  });

  // Cambiar rol de usuario
  const cambiarRol = (usuarioId: string, nuevoRol: UserRole) => {
    setUsuarios(usuarios.map(u => 
      u.id === usuarioId ? { ...u, rol: nuevoRol } : u
    ));
    setMenuAbierto(null);
    // TODO: Llamar al backend para actualizar el rol
    console.log(`Cambiando rol de usuario ${usuarioId} a ${nuevoRol}`);
  };

  // Obtener icono y color según rol
  const getRolInfo = (rol: UserRole) => {
    switch (rol) {
      case 'manager':
        return { icon: 'briefcase', color: '#FF6B6B', label: 'Manager' };
      case 'vendedor':
        return { icon: 'person', color: '#4ECDC4', label: 'Vendedor' };
      case 'cliente':
        return { icon: 'people', color: '#96CEB4', label: 'Cliente' };
      default:
        return { icon: 'person', color: '#999', label: 'Usuario' };
    }
  };

  return (
    <ThemedView style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        <Animated.View style={{ opacity: titleOpacity }}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color={primaryColor} />
            </TouchableOpacity>
            <ThemedText type="title" style={styles.title}>
              Gestión de Usuarios
            </ThemedText>
          </View>
        </Animated.View>

        <Animated.View style={[styles.filtersContainer, { opacity: filtersOpacity }]}>
          <ThemedText style={styles.filtersTitle}>Filtros de Búsqueda</ThemedText>
          
          <View style={styles.inputContainer}>
            <ThemedText style={styles.label}>Email</ThemedText>
            <TextInput
              style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
              placeholder="Buscar por email..."
              placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
              value={filtroEmail}
              onChangeText={setFiltroEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>

          <View style={styles.inputContainer}>
            <ThemedText style={styles.label}>Nombre</ThemedText>
            <TextInput
              style={[styles.input, { borderColor, backgroundColor: backgroundColor, color: textColor }]}
              placeholder="Buscar por nombre..."
              placeholderTextColor={colorScheme === 'dark' ? '#888' : '#999'}
              value={filtroNombre}
              onChangeText={setFiltroNombre}
              autoCapitalize="words"
            />
          </View>

          <TouchableOpacity
            style={[
              styles.checkboxContainer,
              filtroFechaReciente && { backgroundColor: primaryColor + '20', borderColor: primaryColor }
            ]}
            onPress={() => setFiltroFechaReciente(!filtroFechaReciente)}
            activeOpacity={0.7}
          >
            <View style={[
              styles.checkbox,
              filtroFechaReciente && { backgroundColor: primaryColor, borderColor: primaryColor }
            ]}>
              {filtroFechaReciente && (
                <Ionicons name="checkmark" size={16} color="#fff" />
              )}
            </View>
            <ThemedText style={styles.checkboxLabel}>Fecha de creación reciente (hoy)</ThemedText>
          </TouchableOpacity>
        </Animated.View>

        <Animated.View style={[styles.resultsContainer, { opacity: resultsOpacity }]}>
          <ThemedText style={styles.resultsTitle}>
            Resultados ({usuariosFiltrados.length})
          </ThemedText>
          
          {usuariosFiltrados.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="search-outline" size={48} color="#999" />
              <ThemedText style={styles.emptyText}>
                No se encontraron usuarios con los filtros aplicados
              </ThemedText>
            </View>
          ) : (
            <View style={styles.cardsContainer}>
              {usuariosFiltrados.map((usuario) => {
                const rolInfo = getRolInfo(usuario.rol);
                const isMenuOpen = menuAbierto === usuario.id;
                
                return (
                  <View key={usuario.id} style={styles.card}>
                    <View style={styles.cardContent}>
                      <View style={[styles.avatar, { backgroundColor: rolInfo.color + '20' }]}>
                        <Ionicons name={rolInfo.icon as any} size={24} color={rolInfo.color} />
                      </View>
                      <View style={styles.cardInfo}>
                        <ThemedText style={styles.cardName}>
                          {usuario.nombre} {usuario.apellidos}
                        </ThemedText>
                        <ThemedText style={styles.cardEmail}>{usuario.email}</ThemedText>
                        <View style={styles.cardMeta}>
                          <View style={[styles.rolBadge, { backgroundColor: rolInfo.color + '20' }]}>
                            <Ionicons name={rolInfo.icon as any} size={14} color={rolInfo.color} />
                            <ThemedText style={[styles.rolText, { color: rolInfo.color }]}>
                              {rolInfo.label}
                            </ThemedText>
                          </View>
                          <ThemedText style={styles.fechaText}>
                            {new Date(usuario.fechaCreacion).toLocaleDateString('es-ES')}
                          </ThemedText>
                        </View>
                      </View>
                    </View>
                    
                    <View style={styles.menuContainer}>
                      <TouchableOpacity
                        style={styles.menuButton}
                        onPress={() => setMenuAbierto(isMenuOpen ? null : usuario.id)}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="ellipsis-vertical" size={20} color={primaryColor} />
                      </TouchableOpacity>
                      
                      {isMenuOpen && (
                        <View style={[styles.dropdown, { borderColor, backgroundColor: backgroundColor }]}>
                          <ThemedText style={styles.dropdownTitle}>Asignar Rol</ThemedText>
                          {(['manager', 'vendedor', 'cliente'] as UserRole[]).map((rol) => {
                            const info = getRolInfo(rol);
                            const isCurrentRol = usuario.rol === rol;
                            
                            return (
                              <TouchableOpacity
                                key={rol}
                                style={[
                                  styles.dropdownItem,
                                  isCurrentRol && { backgroundColor: primaryColor + '10' }
                                ]}
                                onPress={() => cambiarRol(usuario.id, rol)}
                                disabled={isCurrentRol}
                                activeOpacity={0.7}
                              >
                                <Ionicons name={info.icon as any} size={18} color={info.color} />
                                <ThemedText style={[
                                  styles.dropdownItemText,
                                  isCurrentRol && { color: primaryColor, fontWeight: '600' }
                                ]}>
                                  {info.label}
                                </ThemedText>
                                {isCurrentRol && (
                                  <Ionicons name="checkmark" size={18} color={primaryColor} />
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </Animated.View>
      </ScrollView>
      
      {/* Overlay para cerrar menú al tocar fuera */}
      {menuAbierto && (
        <TouchableOpacity
          style={styles.overlay}
          activeOpacity={1}
          onPress={() => setMenuAbierto(null)}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: 20,
    paddingTop: 60,
    paddingBottom: 40,
    gap: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  backButton: {
    marginRight: 12,
    padding: 4,
  },
  title: {
    flex: 1,
  },
  filtersContainer: {
    gap: 16,
  },
  filtersTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  inputContainer: {
    gap: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
  },
  input: {
    height: 48,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 15,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E0E0E0',
    gap: 12,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#999',
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxLabel: {
    fontSize: 14,
    flex: 1,
  },
  resultsContainer: {
    gap: 16,
  },
  resultsTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 60,
    gap: 16,
  },
  emptyText: {
    fontSize: 14,
    opacity: 0.7,
    textAlign: 'center',
  },
  cardsContainer: {
    gap: 12,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cardContent: {
    flexDirection: 'row',
    flex: 1,
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardInfo: {
    flex: 1,
    gap: 4,
  },
  cardName: {
    fontSize: 16,
    fontWeight: '600',
  },
  cardEmail: {
    fontSize: 14,
    opacity: 0.7,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
  },
  rolBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  rolText: {
    fontSize: 12,
    fontWeight: '600',
  },
  fechaText: {
    fontSize: 12,
    opacity: 0.6,
  },
  menuContainer: {
    position: 'relative',
  },
  menuButton: {
    padding: 8,
  },
  dropdown: {
    position: 'absolute',
    top: 40,
    right: 0,
    minWidth: 180,
    borderRadius: 12,
    borderWidth: 1,
    padding: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
    zIndex: 1000,
  },
  dropdownTitle: {
    fontSize: 12,
    fontWeight: '600',
    opacity: 0.7,
    marginBottom: 8,
    paddingHorizontal: 8,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 8,
    marginBottom: 4,
  },
  dropdownItemText: {
    fontSize: 14,
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
    zIndex: 999,
  },
});
