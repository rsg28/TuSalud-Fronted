import { StyleSheet, View, ScrollView, TouchableOpacity } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useState } from 'react';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

type Examen = {
  id: number;
  descripcion: string;
  especialidad: string;
  precio: number;
  lugares?: string[];
};

export default function ConfirmarReservaScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const primaryColor = useThemeColor({}, 'primary');

  // Obtener exámenes de los parámetros
  const examenesData = params.examenes ? JSON.parse(params.examenes as string) : [];
  const [examenesSeleccionados] = useState<Examen[]>(examenesData);

  // Estados para la reserva
  const [selectedFecha, setSelectedFecha] = useState<Date>(new Date());
  const [selectedHora, setSelectedHora] = useState<string>('');
  const [selectedLugar, setSelectedLugar] = useState<string>('');
  const [showCalendar, setShowCalendar] = useState(false);
  const [showHourPicker, setShowHourPicker] = useState(false);

  const horasDisponibles = [
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
    '11:00', '11:30', '12:00', '14:00', '14:30', '15:00',
    '15:30', '16:00', '16:30', '17:00',
  ];

  // Obtener lugares comunes de los exámenes seleccionados
  const lugaresComunes = examenesSeleccionados.reduce((acc, examen) => {
    if (examen.lugares) {
      return acc.length === 0
        ? examen.lugares
        : acc.filter(lugar => examen.lugares?.includes(lugar));
    }
    return acc;
  }, [] as string[]);

  const formatPrice = (price: number) => {
    return `S/. ${price.toFixed(2)}`;
  };

  const totalPrecio = examenesSeleccionados.reduce((sum, e) => sum + e.precio, 0);

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const days: (Date | null)[] = [];
    
    // Agregar días vacíos al inicio
    for (let i = 0; i < firstDay.getDay(); i++) {
      days.push(null);
    }
    
    // Agregar los días del mes
    for (let i = 1; i <= lastDay.getDate(); i++) {
      days.push(new Date(year, month, i));
    }
    
    return days;
  };

  const selectDate = (date: Date) => {
    setSelectedFecha(date);
    setShowCalendar(false);
  };

  const handleConfirmarReserva = () => {
    if (!selectedHora || !selectedLugar) {
      alert('Por favor selecciona fecha, hora y lugar');
      return;
    }

    // Navegar de vuelta con parámetro de confirmación
    router.replace({
      pathname: '/(tabs)/reservar-examenes',
      params: {
        reservaConfirmada: 'true',
        fechaReserva: selectedFecha.toLocaleDateString('es-PE'),
        horaReserva: selectedHora,
      },
    });
  };

  if (examenesSeleccionados.length === 0) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.emptyContainer}>
          <Ionicons name="alert-circle-outline" size={48} color="#CCC" />
          <ThemedText style={styles.emptyText}>No hay exámenes seleccionados</ThemedText>
          <TouchableOpacity
            style={[styles.backButton, { borderColor: primaryColor }]}
            onPress={() => router.back()}
          >
            <ThemedText style={[styles.backButtonText, { color: primaryColor }]}>Volver</ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.content}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.headerBackButton}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </TouchableOpacity>
          <ThemedText type="title" style={styles.title}>
            Confirmar Reserva
          </ThemedText>
        </View>

        {/* Lista de exámenes seleccionados */}
        <View style={styles.section}>
          <ThemedText style={styles.sectionTitle}>
            {examenesSeleccionados.length} {examenesSeleccionados.length === 1 ? 'Examen Seleccionado' : 'Exámenes Seleccionados'}
          </ThemedText>
          {examenesSeleccionados.map((examen) => (
            <View key={examen.id} style={styles.examenCard}>
              <View style={styles.examenContent}>
                <ThemedText style={styles.examenId}>ID: {examen.id}</ThemedText>
                <ThemedText style={styles.examenDescripcion}>{examen.descripcion}</ThemedText>
                <ThemedText style={styles.examenEspecialidad}>{examen.especialidad}</ThemedText>
              </View>
              <ThemedText style={[styles.examenPrecio, { color: primaryColor }]}>
                {formatPrice(examen.precio)}
              </ThemedText>
            </View>
          ))}
          <View style={styles.totalContainer}>
            <ThemedText style={styles.totalLabel}>Total:</ThemedText>
            <ThemedText style={[styles.totalAmount, { color: primaryColor }]}>
              {formatPrice(totalPrecio)}
            </ThemedText>
          </View>
        </View>

        {/* Selección de Fecha */}
        <View style={styles.section}>
          <ThemedText style={styles.sectionTitle}>Fecha de Reserva</ThemedText>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() => setShowCalendar(!showCalendar)}
            activeOpacity={0.7}
          >
            <Ionicons name="calendar-outline" size={20} color={primaryColor} />
            <ThemedText style={styles.dateButtonText}>
              {selectedFecha.toLocaleDateString('es-PE', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </ThemedText>
            <Ionicons name="chevron-down" size={20} color="#999" />
          </TouchableOpacity>
        </View>

        {/* Calendario */}
        {showCalendar && (
          <View style={styles.calendarContainer}>
            <View style={styles.calendarHeader}>
              <TouchableOpacity
                onPress={() => {
                  const newDate = new Date(selectedFecha);
                  newDate.setMonth(newDate.getMonth() - 1);
                  setSelectedFecha(newDate);
                }}
              >
                <Ionicons name="chevron-back" size={24} color={primaryColor} />
              </TouchableOpacity>
              <ThemedText style={styles.calendarMonth}>
                {selectedFecha.toLocaleDateString('es-PE', { month: 'long', year: 'numeric' })}
              </ThemedText>
              <TouchableOpacity
                onPress={() => {
                  const newDate = new Date(selectedFecha);
                  newDate.setMonth(newDate.getMonth() + 1);
                  setSelectedFecha(newDate);
                }}
              >
                <Ionicons name="chevron-forward" size={24} color={primaryColor} />
              </TouchableOpacity>
            </View>
            <View style={styles.calendarGrid}>
              {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map(day => (
                <View key={day} style={styles.calendarDayHeader}>
                  <ThemedText style={styles.calendarDayHeaderText}>{day}</ThemedText>
                </View>
              ))}
              {getDaysInMonth(selectedFecha).map((date, index) => {
                if (!date) {
                  return <View key={`empty-${index}`} style={styles.calendarDay} />;
                }
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const isPast = date < today;
                const isSelected = date.toDateString() === selectedFecha.toDateString();
                return (
                  <TouchableOpacity
                    key={date.toISOString()}
                    style={[
                      styles.calendarDay,
                      isSelected && styles.calendarDaySelected,
                      isPast && styles.calendarDayDisabled,
                    ]}
                    onPress={() => !isPast && selectDate(date)}
                    disabled={isPast}
                  >
                    <ThemedText
                      style={[
                        styles.calendarDayText,
                        isSelected && styles.calendarDayTextSelected,
                        isPast && styles.calendarDayTextDisabled,
                      ]}
                    >
                      {date.getDate()}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Selección de Hora */}
        <View style={styles.section}>
          <ThemedText style={styles.sectionTitle}>Hora</ThemedText>
          <TouchableOpacity
            style={[styles.hourButton, !selectedHora && styles.hourButtonEmpty]}
            onPress={() => setShowHourPicker(!showHourPicker)}
            activeOpacity={0.7}
          >
            <Ionicons name="time-outline" size={20} color={primaryColor} />
            <ThemedText style={styles.hourButtonText}>
              {selectedHora || 'Seleccionar hora'}
            </ThemedText>
            <Ionicons name="chevron-down" size={20} color="#999" />
          </TouchableOpacity>
          {showHourPicker && (
            <View style={styles.hoursGrid}>
              {horasDisponibles.map((hora) => (
                <TouchableOpacity
                  key={hora}
                  style={[
                    styles.hourOption,
                    selectedHora === hora && { backgroundColor: primaryColor + '20', borderColor: primaryColor },
                  ]}
                  onPress={() => {
                    setSelectedHora(hora);
                    setShowHourPicker(false);
                  }}
                  activeOpacity={0.7}
                >
                  <ThemedText
                    style={[
                      styles.hourOptionText,
                      selectedHora === hora && { color: primaryColor, fontWeight: '600' },
                    ]}
                  >
                    {hora}
                  </ThemedText>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {/* Selección de Lugar */}
        {lugaresComunes.length > 0 && (
          <View style={styles.section}>
            <ThemedText style={styles.sectionTitle}>Lugar</ThemedText>
            {lugaresComunes.map((lugar) => (
              <TouchableOpacity
                key={lugar}
                style={[
                  styles.lugarOption,
                  selectedLugar === lugar && { backgroundColor: primaryColor + '20', borderColor: primaryColor },
                ]}
                onPress={() => setSelectedLugar(lugar)}
                activeOpacity={0.7}
              >
                <View style={[styles.radioCircle, selectedLugar === lugar && styles.radioCircleActive]}>
                  {selectedLugar === lugar && <View style={styles.radioInner} />}
                </View>
                <Ionicons name="location" size={20} color={selectedLugar === lugar ? primaryColor : '#999'} />
                <ThemedText style={[styles.lugarOptionText, selectedLugar === lugar && { color: primaryColor, fontWeight: '600' }]}>
                  {lugar}
                </ThemedText>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Botón de Confirmar */}
        {/* Botón de Confirmar */}
        <TouchableOpacity
          style={[styles.confirmButton, { backgroundColor: primaryColor }]}
          onPress={handleConfirmarReserva}
          activeOpacity={0.8}
        >
          <Ionicons name="checkmark-circle" size={20} color="#fff" />
          <ThemedText style={styles.confirmButtonText}>Confirmar Reserva</ThemedText>
        </TouchableOpacity>
      </ScrollView>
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
    paddingTop: 50,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  headerBackButton: {
    padding: 8,
    marginLeft: -8,
    marginRight: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
    color: '#1A1A1A',
  },
  examenCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  examenContent: {
    flex: 1,
  },
  examenId: {
    fontSize: 11,
    opacity: 0.5,
    marginBottom: 4,
  },
  examenDescripcion: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
  },
  examenEspecialidad: {
    fontSize: 12,
    opacity: 0.7,
  },
  examenPrecio: {
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 12,
  },
  totalContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 16,
    marginTop: 8,
    borderTopWidth: 2,
    borderTopColor: '#E8E8E8',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: '700',
  },
  totalAmount: {
    fontSize: 24,
    fontWeight: '700',
  },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  dateButtonText: {
    flex: 1,
    fontSize: 15,
    textTransform: 'capitalize',
  },
  calendarContainer: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  calendarMonth: {
    fontSize: 16,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarDayHeader: {
    width: '14.28%',
    alignItems: 'center',
    paddingVertical: 8,
  },
  calendarDayHeaderText: {
    fontSize: 12,
    fontWeight: '600',
    opacity: 0.5,
  },
  calendarDay: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarDaySelected: {
    backgroundColor: '#4CAF50',
    borderRadius: 20,
  },
  calendarDayDisabled: {
    opacity: 0.3,
  },
  calendarDayText: {
    fontSize: 14,
  },
  calendarDayTextSelected: {
    color: '#fff',
    fontWeight: '600',
  },
  calendarDayTextDisabled: {
    color: '#999',
  },
  hourButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  hourButtonEmpty: {
    borderStyle: 'dashed',
  },
  hourButtonText: {
    flex: 1,
    fontSize: 15,
  },
  hoursGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  hourOption: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    backgroundColor: '#fff',
  },
  hourOptionText: {
    fontSize: 14,
  },
  lugarOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  lugarOptionText: {
    fontSize: 15,
    flex: 1,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#E0E0E0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleActive: {
    borderColor: '#4CAF50',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#4CAF50',
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    gap: 8,
    marginTop: 8,
  },
  confirmButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    gap: 16,
  },
  emptyText: {
    fontSize: 16,
    opacity: 0.6,
  },
  backButton: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    borderWidth: 2,
    marginTop: 16,
  },
  backButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
});
