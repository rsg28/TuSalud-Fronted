import { useState, useEffect, useCallback, useRef, memo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  Platform,
  Pressable,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { useVentasContext } from '@/contexts/VentasContext';
import { useUser } from '@/contexts/UserContext';
import { useEmpresas } from '@/hooks/useEmpresas';
import { useSedes } from '@/hooks/useSedes';
import { usePrecios } from '@/hooks/usePrecios';
import { usePedidos } from '@/hooks/usePedidos';
import { useIsDesktop } from '@/hooks/use-is-web';

type EmpleadoFormData = {
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
};

const FormAgregarEmpleado = memo(function FormAgregarEmpleado({
  onAgregar,
  primaryColor,
}: {
  onAgregar: (data: EmpleadoFormData) => void;
  primaryColor: string;
}) {
  const [dni, setDni] = useState('');
  const [nombre, setNombre] = useState('');
  const [cargo, setCargo] = useState('');
  const [area, setArea] = useState('');

  const handleSubmit = () => {
    const dniTrim = dni.trim();
    if (!dniTrim) {
      Alert.alert('Error', 'El DNI es obligatorio');
      return;
    }
    onAgregar({
      dni: dniTrim,
      nombre_completo: nombre.trim() || 'Sin nombre',
      cargo: cargo.trim() || undefined,
      area: area.trim() || undefined,
    });
    setDni('');
    setNombre('');
    setCargo('');
    setArea('');
  };

  return (
    <View style={[styles.formCard, { borderColor: primaryColor + '30' }]}>
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '50' }]}
        value={dni}
        onChangeText={setDni}
        placeholder="DNI *"
        placeholderTextColor="rgba(0,0,0,0.4)"
      />
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '50' }]}
        value={nombre}
        onChangeText={setNombre}
        placeholder="Nombre completo"
        placeholderTextColor="rgba(0,0,0,0.4)"
      />
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '50' }]}
        value={cargo}
        onChangeText={setCargo}
        placeholder="Cargo (opcional)"
        placeholderTextColor="rgba(0,0,0,0.4)"
      />
      <TextInput
        style={[styles.formInput, { borderColor: primaryColor + '50' }]}
        value={area}
        onChangeText={setArea}
        placeholder="Área (opcional)"
        placeholderTextColor="rgba(0,0,0,0.4)"
      />
      <TouchableOpacity
        style={[styles.btnAgregarEmpleado, { backgroundColor: primaryColor }]}
        onPress={handleSubmit}
      >
        <Ionicons name="add" size={22} color="#fff" />
        <ThemedText style={styles.btnAgregarEmpleadoText}>Agregar empleado</ThemedText>
      </TouchableOpacity>
    </View>
  );
});

type EmpleadoPendiente = {
  dni: string;
  nombre_completo: string;
  cargo?: string;
  area?: string;
  examenes_asignados: number[];
};

export default function EditarPedidoScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const pedidoId = params.id ? parseInt(params.id, 10) : null;
  const isNuevo = !pedidoId;

  const primaryColor = useThemeColor({}, 'primary');
  const accentColor = useThemeColor({}, 'accent');
  const { user } = useUser();
  const { datosImportadosPendientes, setDatosImportadosPendientes } = useVentasContext();
  const { getMisEmpresas } = useEmpresas();
  const { listarSedes } = useSedes();
  const { buscarExamenes } = usePrecios();
  const { crearPedido, obtenerPedido } = usePedidos();
  const isDesktop = useIsDesktop();

  const [empresas, setEmpresas] = useState<Array<{ id: number; razon_social?: string }>>([]);
  const [sedes, setSedes] = useState<Array<{ id: number; nombre: string }>>([]);
  const [empresaId, setEmpresaId] = useState<number | null>(null);
  const [sedeId, setSedeId] = useState<number | null>(null);
  const [examenesConocidos, setExamenesConocidos] = useState<Record<number, { id: number; nombre: string; precio: number }>>({});
  const [loadingSedes, setLoadingSedes] = useState(false);
  const [creando, setCreando] = useState(false);

  const [pedidoDetalle, setPedidoDetalle] = useState<{ numero_pedido?: string } | null>(null);
  const [empleadosPendientes, setEmpleadosPendientes] = useState<EmpleadoPendiente[]>([]);
  const [pedidoActualId, setPedidoActualId] = useState<number | null>(pedidoId);
  const [sedeDropdownOpen, setSedeDropdownOpen] = useState(false);
  const [modalExamenParaIndex, setModalExamenParaIndex] = useState<number | null>(null);
  const [modalExamenATodos, setModalExamenATodos] = useState(false);
  const [examenesParaTodos, setExamenesParaTodos] = useState<number[]>([]);
  const [modalExamenesEmpleadoIndex, setModalExamenesEmpleadoIndex] = useState<number | null>(null);
  const [queryBusqueda, setQueryBusqueda] = useState('');
  const queryBusquedaRef = useRef('');
  const [resultadosBusqueda, setResultadosBusqueda] = useState<Array<{ examen_id: number; nombre_examen: string; examen_principal?: string; precio: number }>>([]);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const [busquedaRealizada, setBusquedaRealizada] = useState(false);
  const [filtroEmpleado, setFiltroEmpleado] = useState('');
  const [pantallaAsignarExamenesVisible, setPantallaAsignarExamenesVisible] = useState(false);

  const handleQueryChange = useCallback((text: string) => {
    setQueryBusqueda(text);
    queryBusquedaRef.current = text;
    if (text.trim().length < 2) {
      setBusquedaRealizada(false);
      setResultadosBusqueda([]);
    }
  }, []);

  // Cargar mis empresas (del usuario) y sedes al montar (solo para nuevo pedido)
  useEffect(() => {
    if (!isNuevo) return;
    let cancelled = false;
    (async () => {
      try {
        const [empList, sedesList] = await Promise.all([getMisEmpresas(), listarSedes()]);
        if (!cancelled) {
          setEmpresas(empList ?? []);
          setSedes(sedesList ?? []);
          // Empresa: usar la primera (o principal) asociada al usuario
          if (empList?.length) setEmpresaId(empList[0].id);
        }
      } catch {
        if (!cancelled) {
          setEmpresas([]);
          setSedes([]);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [isNuevo, getMisEmpresas, listarSedes]);

  // Edición: cargar pedido existente
  useEffect(() => {
    if (!pedidoId || isNuevo) return;
    let cancelled = false;
    obtenerPedido(pedidoId)
      .then((p) => {
        if (cancelled) return;
        setPedidoDetalle({ numero_pedido: p.numero_pedido });
        setEmpresaId(p.empresa_id);
        setSedeId(p.sede_id);
        if (p.examenes && Array.isArray(p.examenes)) {
          const conocidos: Record<number, { id: number; nombre: string; precio: number }> = {};
          (p.examenes as Array<{ examen_id: number; examen_nombre?: string; precio_base?: number }>).forEach((ex) => {
            conocidos[ex.examen_id] = { id: ex.examen_id, nombre: ex.examen_nombre ?? `Examen ${ex.examen_id}`, precio: Number(ex.precio_base) || 0 };
          });
          setExamenesConocidos((prev) => ({ ...prev, ...conocidos }));
        }
        if (p.pacientes && Array.isArray(p.pacientes) && p.pacientes.length > 0) {
          setEmpleadosPendientes(
            (p.pacientes as Array<{ dni: string; nombre_completo: string; cargo?: string; area?: string; examenes_asignados?: number[] }>).map((pac) => ({
              dni: pac.dni,
              nombre_completo: pac.nombre_completo,
              cargo: pac.cargo,
              area: pac.area,
              examenes_asignados: [...(pac.examenes_asignados ?? [])],
            }))
          );
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [pedidoId, isNuevo, obtenerPedido]);

  useEffect(() => {
    if (datosImportadosPendientes) {
      const parsed = parsearLineasPacientes(datosImportadosPendientes);
      setEmpleadosPendientes(parsed);
      setDatosImportadosPendientes(null);
    }
  }, [datosImportadosPendientes]);

  const handleAgregarEmpleado = useCallback((data: EmpleadoFormData) => {
    setEmpleadosPendientes((prev) => [
      ...prev,
      {
        dni: data.dni,
        nombre_completo: data.nombre_completo,
        cargo: data.cargo,
        area: data.area,
        examenes_asignados: [],
      },
    ]);
  }, []);

  const eliminarEmpleado = (index: number) => {
    setEmpleadosPendientes((prev) => prev.filter((_, i) => i !== index));
  };

  const parsearLineasPacientes = (texto: string): EmpleadoPendiente[] => {
    const lineas = texto.trim().split('\n').filter((l) => l.trim());
    return lineas.map((linea) => {
      const partes = linea.split(/[\t,;]+/).map((p) => p.trim());
      return {
        dni: partes[0] || '',
        nombre_completo: partes[1] || partes[0] || 'Sin nombre',
        cargo: partes[2],
        area: partes[3],
        examenes_asignados: [] as number[],
      };
    });
  };

  const agregarExamenesDesdePacientes = (
    empleados: EmpleadoPendiente[]
  ): { id: number; nombre: string; cantidad: number; precio_base: number }[] => {
    const contador: Record<number, number> = {};
    empleados.forEach((emp) => {
      emp.examenes_asignados.forEach((exId) => {
        contador[exId] = (contador[exId] || 0) + 1;
      });
    });
    return Object.entries(contador).map(([exIdStr, cantidad]) => {
      const id = Number(exIdStr);
      const ex = examenesConocidos[id];
      return ex ? { id: ex.id, nombre: ex.nombre, cantidad, precio_base: ex.precio } : { id, nombre: `Examen ${id}`, cantidad, precio_base: 0 };
    });
  };

  const abrirModalExamen = (index: number) => {
    setQueryBusqueda('');
    queryBusquedaRef.current = '';
    setResultadosBusqueda([]);
    setModalExamenParaIndex(index);
  };

  const cerrarModalExamen = () => {
    setModalExamenParaIndex(null);
    setResultadosBusqueda([]);
  };

  const ejecutarBusqueda = useCallback(async () => {
    const q = (queryBusquedaRef.current || '').trim();
    if (!sedeId || q.length < 2) return;
    setLoadingBusqueda(true);
    setBusquedaRealizada(true);
    try {
      const list = await buscarExamenes(sedeId, q);
      const seen = new Set<number>();
      const unicos = list.filter((ex) => {
        if (seen.has(ex.examen_id)) return false;
        seen.add(ex.examen_id);
        return true;
      });
      setResultadosBusqueda(unicos);
    } finally {
      setLoadingBusqueda(false);
    }
  }, [sedeId, buscarExamenes]);

  const seleccionarExamenParaEmpleado = useCallback((examen: { examen_id: number; nombre_examen: string; examen_principal?: string; precio: number }) => {
    if (modalExamenParaIndex === null) return;
    const { examen_id, nombre_examen, precio } = examen;
    setExamenesConocidos((prev) => ({ ...prev, [examen_id]: { id: examen_id, nombre: nombre_examen, precio } }));
    setEmpleadosPendientes((prev) => {
      const next = [...prev];
      const ids = new Set(next[modalExamenParaIndex!].examenes_asignados);
      ids.add(examen_id);
      next[modalExamenParaIndex!] = { ...next[modalExamenParaIndex!], examenes_asignados: Array.from(ids) };
      return next;
    });
    setResultadosBusqueda([]);
    setQueryBusqueda('');
    queryBusquedaRef.current = '';
    cerrarModalExamen();
  }, [modalExamenParaIndex]);

  const abrirModalExamenATodos = () => {
    setQueryBusqueda('');
    queryBusquedaRef.current = '';
    setResultadosBusqueda([]);
    setBusquedaRealizada(false);
    setModalExamenATodos(true);
  };

  const cerrarModalExamenATodos = () => {
    setModalExamenATodos(false);
    setResultadosBusqueda([]);
    setBusquedaRealizada(false);
  };

  const seleccionarExamenParaTodos = useCallback((examen: { examen_id: number; nombre_examen: string; examen_principal?: string; precio: number }) => {
    const { examen_id, nombre_examen, precio } = examen;
    setExamenesConocidos((prev) => ({ ...prev, [examen_id]: { id: examen_id, nombre: nombre_examen, precio } }));
    setExamenesParaTodos((prev) => (prev.includes(examen_id) ? prev : [...prev, examen_id]));
    setEmpleadosPendientes((prev) =>
      prev.map((emp) => {
        const ids = new Set(emp.examenes_asignados);
        ids.add(examen_id);
        return { ...emp, examenes_asignados: Array.from(ids) };
      })
    );
    Alert.alert('Listo', `"${nombre_examen}" añadido a los ${empleadosPendientes.length} empleados.`);
    cerrarModalExamenATodos();
  }, [empleadosPendientes.length]);

  const eliminarExamenDeEmpleado = useCallback(
    (empleadoIndex: number, examenId: number) => {
      setEmpleadosPendientes((prev) => {
        const next = [...prev];
        if (!next[empleadoIndex]) return prev;
        next[empleadoIndex] = {
          ...next[empleadoIndex],
          examenes_asignados: next[empleadoIndex].examenes_asignados.filter((id) => id !== examenId),
        };
        // Recalcular qué exámenes siguen estando en todos los empleados
        setExamenesParaTodos((current) =>
          current.filter((id) => next.every((emp) => emp.examenes_asignados.includes(id)))
        );
        return next;
      });
    },
    [setEmpleadosPendientes, setExamenesParaTodos]
  );

  const handleVolver = () => {
    router.back();
  };

  const handleCrearPedido = async () => {
    const faltan: string[] = [];
    if (!empresaId || !sedeId) faltan.push('• Empresa y sede (paso 1)');
    if (empleadosPendientes.length === 0) faltan.push('• Al menos un empleado (paso 2)');
    const sinExamenes = empleadosPendientes.filter((e) => e.examenes_asignados.length === 0);
    if (sinExamenes.length > 0) faltan.push(`• Exámenes asignados a cada empleado (${sinExamenes.length} empleado(s) sin exámenes en paso 3)`);
    const items = empleadosPendientes.length > 0 ? agregarExamenesDesdePacientes(empleadosPendientes) : [];
    if (items.length === 0 && empleadosPendientes.length > 0) faltan.push('• Al menos un examen asignado en total');

    if (faltan.length > 0) {
      Alert.alert(
        'Datos incompletos',
        'Para crear el pedido faltan:\n\n' + faltan.join('\n') + '\n\nComplete los datos e intente de nuevo.'
      );
      return;
    }

    setCreando(true);
    try {
      const examenes = items.map((i) => ({ examen_id: i.id, cantidad: i.cantidad }));
      const empleados = empleadosPendientes.map((e) => ({
        dni: e.dni,
        nombre_completo: e.nombre_completo,
        cargo: e.cargo,
        area: e.area,
        examenes: e.examenes_asignados,
      }));
      const payload: {
        empresa_id: number;
        sede_id: number;
        total_empleados: number;
        examenes: { examen_id: number; cantidad: number }[];
        empleados: { dni: string; nombre_completo: string; cargo?: string; area?: string; examenes: number[] }[];
        cliente_usuario_id?: number;
      } = {
        empresa_id: empresaId!,
        sede_id: sedeId!,
        total_empleados: empleadosPendientes.length,
        examenes,
        empleados,
      };
      if (user && (user as { rol?: string }).rol === 'cliente') {
        payload.cliente_usuario_id = user.id;
      }
      const res = await crearPedido(payload);
      const id = res.pedido?.id ?? 0;
      setPedidoActualId(id);
      router.replace('/(tabs)/cliente-pacientes');
      Alert.alert(
        'Pedido creado',
        'El pedido se guardó correctamente. ¿Desea crear una cotización ahora? (opcional)',
        [
          { text: 'No' },
          { text: 'Ir a cotización', onPress: () => router.push({ pathname: '/nueva-cotizacion', params: { pedidoId: String(id) } }) },
        ]
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al crear el pedido';
      Alert.alert('Error', msg);
    } finally {
      setCreando(false);
    }
  };

  const handleAnadirCotizacion = () => {
    if (pedidoActualId) {
      router.replace({ pathname: '/nueva-cotizacion', params: { pedidoId: String(pedidoActualId) } });
      return;
    }
    Alert.alert('Crear pedido primero', 'Use el botón "Crear pedido" para guardar. Luego podrá añadir una cotización (opcional).');
  };

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
      <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
        <TouchableOpacity onPress={handleVolver} style={styles.btnBack}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          {isNuevo ? 'Nuevo pedido' : `Editar ${pedidoDetalle?.numero_pedido ?? pedidoId ?? ''}`}
        </ThemedText>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {isNuevo && (
          <View style={[styles.sectionCard, { borderColor: primaryColor + '25' }, { zIndex: sedeDropdownOpen ? 100 : 50 }]}>
            <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>1. Empresa y sede</ThemedText>
            <ThemedText style={styles.sectionCardSubtitle}>
              La empresa es la asociada a tu usuario. Elige la sede donde se realizarán los exámenes.
            </ThemedText>
            {loadingSedes ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={primaryColor} />
                <ThemedText style={styles.loadingText}>Cargando...</ThemedText>
              </View>
            ) : empresas.length === 0 ? (
              <View style={styles.modalMessage}>
                <ThemedText style={styles.modalMessageText}>Añade una empresa en tu perfil.</ThemedText>
              </View>
            ) : (
              <View style={[styles.empresaSedeBox, { borderColor: primaryColor + '20', backgroundColor: primaryColor + '06' }]}>
                <ThemedText style={[styles.empresaSedeLabel, { color: primaryColor }]}>Empresa</ThemedText>
                <View style={styles.empresaReadOnlyRow}>
                  <ThemedText style={styles.empresaReadOnlyText} numberOfLines={2}>
                    {empresas.find((e) => e.id === empresaId)?.razon_social ?? (empresaId != null ? `Empresa ${empresaId}` : '')}
                  </ThemedText>
                </View>
                <ThemedText style={[styles.empresaSedeLabel, { color: primaryColor }]}>Sede</ThemedText>
                <View style={[styles.sedeDropdownContainer, sedeDropdownOpen && { zIndex: 5000001 }]}>
                  <TouchableOpacity
                    style={[styles.sedeDropdownTrigger, { borderColor: primaryColor + '50' }]}
                    onPress={() => setSedeDropdownOpen((v) => !v)}
                    activeOpacity={0.7}
                  >
                    <ThemedText style={[styles.sedeDropdownTriggerText, !sedeId && styles.sedeDropdownPlaceholder]}>
                      {sedeId ? (sedes.find((s) => s.id === sedeId)?.nombre ?? `Sede ${sedeId}`) : 'Seleccione sede'}
                    </ThemedText>
                    <Ionicons name={sedeDropdownOpen ? 'chevron-up' : 'chevron-down'} size={20} color={primaryColor} />
                  </TouchableOpacity>
                  {sedeDropdownOpen && (
                    <View style={[styles.sedeDropdownList, { borderColor: primaryColor + '20', backgroundColor: '#fff' }]}>
                      {sedes.map((s) => (
                        <TouchableOpacity
                          key={s.id}
                          style={[
                            styles.sedeDropdownItem,
                            sedeId === s.id && { backgroundColor: primaryColor + '12', borderColor: primaryColor + '40' },
                          ]}
                          onPress={() => {
                            setSedeId(s.id);
                            setSedeDropdownOpen(false);
                          }}
                        >
                          <ThemedText
                            style={[
                              styles.sedeDropdownItemText,
                              sedeId === s.id && { color: primaryColor, fontWeight: '600' },
                            ]}
                          >
                            {s.nombre}
                          </ThemedText>
                          {sedeId === s.id && <Ionicons name="checkmark-circle" size={20} color={primaryColor} />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            )}
          </View>
        )}

        <View style={[styles.sectionCard, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>2. Agregar empleados</ThemedText>
          <ThemedText style={styles.sectionCardSubtitle}>
            Complete los datos y pulse "Agregar empleado".
          </ThemedText>
          <FormAgregarEmpleado onAgregar={handleAgregarEmpleado} primaryColor={primaryColor} />
        </View>

        <View style={[styles.sectionCard, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>
            3. Empleados ({empleadosPendientes.length})
          </ThemedText>
          <ThemedText style={styles.sectionCardSubtitle}>
            Se muestran los últimos 5 empleados agregados. Usa el botón para asignar exámenes.
          </ThemedText>
          {empleadosPendientes.length > 0 && (
            <TouchableOpacity
              style={[styles.btnAplicarATodos, styles.btnAsignarExamenes, { borderColor: primaryColor }]}
              onPress={() => setPantallaAsignarExamenesVisible(true)}
            >
              <Ionicons name="create-outline" size={20} color={primaryColor} />
              <ThemedText style={[styles.btnAplicarATodosText, { color: primaryColor }]}>
                Asignar exámenes
              </ThemedText>
            </TouchableOpacity>
          )}
          <ScrollView style={styles.empleadosListScroll} showsVerticalScrollIndicator={false}>
            {empleadosPendientes.slice(-5).map((emp, idx) => {
              const globalIndex = empleadosPendientes.length - 5 + idx;
              return (
                <View key={emp.dni || globalIndex} style={[styles.empleadoRow, { borderColor: primaryColor + '25' }]}>
                  <View style={styles.empleadoInfo}>
                    <ThemedText style={styles.empleadoNombre}>{emp.nombre_completo || 'Sin nombre'}</ThemedText>
                    <ThemedText style={styles.empleadoDni}>DNI: {emp.dni}</ThemedText>
                    {(emp.cargo || emp.area) && (
                      <ThemedText style={styles.empleadoCargoArea}>
                        {[emp.cargo, emp.area].filter(Boolean).join(' • ')}
                      </ThemedText>
                    )}
                    {emp.examenes_asignados.length > 0 && (
                      <ThemedText style={[styles.empleadoExamenes, { color: primaryColor }]}>
                        {emp.examenes_asignados.length} examen{emp.examenes_asignados.length !== 1 ? 'es' : ''}
                      </ThemedText>
                    )}
                  </View>
                  <View style={styles.empleadoRowActions}>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIcon, { borderColor: '#e74c3c' }]}
                      onPress={() => eliminarEmpleado(globalIndex)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons name="trash-outline" size={22} color="#e74c3c" />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
            {empleadosPendientes.length > 5 && (
              <View style={styles.empleadosMasRow}>
                <ThemedText style={styles.empleadosMasText}>
                  {empleadosPendientes.length - 5} empleado
                  {empleadosPendientes.length - 5 !== 1 ? 's' : ''} más
                </ThemedText>
              </View>
            )}
            {empleadosPendientes.length === 0 && (
              <View style={styles.emptyList}>
                <ThemedText style={styles.emptyListText}>No hay empleados. Use el formulario arriba.</ThemedText>
              </View>
            )}
          </ScrollView>
        </View>

        <View style={[styles.sectionCard, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.sectionCardTitle, { color: primaryColor }]}>4. Crear pedido y cotización (opcional)</ThemedText>
          <ThemedText style={styles.sectionCardSubtitle}>
            Con empleados y exámenes listos, guarde el pedido. La cotización es opcional y puede crearla después.
          </ThemedText>
          <TouchableOpacity
            style={[
              styles.btnCrearPedido,
              { backgroundColor: primaryColor },
              (creando || !empresaId || !sedeId || empleadosPendientes.length === 0 || empleadosPendientes.some((e) => e.examenes_asignados.length === 0)) && styles.btnCrearPedidoDisabled,
            ]}
            onPress={handleCrearPedido}
            disabled={
              creando ||
              !empresaId ||
              !sedeId ||
              empleadosPendientes.length === 0 ||
              empleadosPendientes.some((e) => e.examenes_asignados.length === 0)
            }
          >
            {creando ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="checkmark-done-outline" size={22} color="#fff" />
                <ThemedText style={styles.btnCrearPedidoText}>Crear pedido</ThemedText>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btnAnadirCotizacion, { borderColor: primaryColor, backgroundColor: primaryColor + '08' }]}
            onPress={handleAnadirCotizacion}
          >
            <Ionicons name="document-text-outline" size={22} color={primaryColor} />
            <ThemedText style={[styles.btnAnadirCotizacionText, { color: primaryColor }]}>Añadir cotización (opcional)</ThemedText>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Pantalla completa: asignar exámenes a empleados */}
      <Modal visible={pantallaAsignarExamenesVisible} animationType="slide">
        <ThemedView style={styles.asignarScreen}>
          <View style={[styles.asignarInner, isDesktop && styles.asignarInnerDesktop]}>
            <View style={[styles.asignarHeader, { borderBottomColor: primaryColor + '20' }]}>
              <TouchableOpacity onPress={() => setPantallaAsignarExamenesVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="arrow-back" size={24} color={primaryColor} />
              </TouchableOpacity>
              <ThemedText type="title" style={styles.asignarTitle}>
                Asignar exámenes
              </ThemedText>
            </View>
            <View style={styles.asignarBody}>
            <ThemedText style={styles.asignarSubtitle}>
              Gestiona los exámenes de todos los empleados del pedido.
            </ThemedText>
            <View style={styles.searchRow}>
              <View style={[styles.searchContainer, { borderColor: primaryColor + '30', flex: 1 }]}>
                <Ionicons name="search" size={18} color={primaryColor} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Buscar por nombre o DNI"
                  placeholderTextColor="rgba(0,0,0,0.35)"
                  value={filtroEmpleado}
                  onChangeText={setFiltroEmpleado}
                  autoCapitalize="none"
                />
              </View>
            </View>
            <TouchableOpacity
              style={[styles.btnAplicarATodos, { borderColor: primaryColor, marginBottom: 12 }]}
              onPress={abrirModalExamenATodos}
            >
              <Ionicons name="add-circle-outline" size={20} color={primaryColor} />
              <ThemedText style={[styles.btnAplicarATodosText, { color: primaryColor }]}>
                Añadir examen a todos
              </ThemedText>
            </TouchableOpacity>
            <ScrollView style={styles.asignarEmpleadosScroll} showsVerticalScrollIndicator={false}>
              {empleadosPendientes
                .filter((emp) => {
                  const q = filtroEmpleado.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (emp.nombre_completo || '').toLowerCase().includes(q) ||
                    (emp.dni || '').toLowerCase().includes(q)
                  );
                })
                .map((emp, idx) => (
                <View key={emp.dni || idx} style={[styles.empleadoRow, { borderColor: primaryColor + '25' }]}>
                  <View style={styles.empleadoInfo}>
                    <ThemedText style={styles.empleadoNombre}>{emp.nombre_completo || 'Sin nombre'}</ThemedText>
                    <ThemedText style={styles.empleadoDni}>DNI: {emp.dni}</ThemedText>
                    {(emp.cargo || emp.area) && (
                      <ThemedText style={styles.empleadoCargoArea}>
                        {[emp.cargo, emp.area].filter(Boolean).join(' • ')}
                      </ThemedText>
                    )}
                    {emp.examenes_asignados.length > 0 && (
                      <ThemedText style={[styles.empleadoExamenes, { color: primaryColor }]}>
                        {emp.examenes_asignados.length} examen
                        {emp.examenes_asignados.length !== 1 ? 'es' : ''}
                      </ThemedText>
                    )}
                  </View>
                  <View style={styles.empleadoRowActions}>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIcon, { borderColor: primaryColor }]}
                      onPress={() => abrirModalExamen(idx)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIcon, { borderColor: primaryColor }]}
                      onPress={() => setModalExamenesEmpleadoIndex(idx)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons name="list-outline" size={22} color={primaryColor} />
                      {emp.examenes_asignados.length > 0 && (
                        <View style={[styles.badgeCount, { backgroundColor: primaryColor }]}>
                          <ThemedText style={styles.badgeCountText}>{emp.examenes_asignados.length}</ThemedText>
                        </View>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.btnEmpleadoIcon, { borderColor: '#e74c3c' }]}
                      onPress={() => eliminarEmpleado(idx)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons name="trash-outline" size={22} color="#e74c3c" />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
              {empleadosPendientes.length === 0 && (
                <View style={styles.emptyList}>
                  <ThemedText style={styles.emptyListText}>No hay empleados. Use el formulario en la pantalla anterior.</ThemedText>
                </View>
              )}
            </ScrollView>
          </View>
          </View>
        </ThemedView>
      </Modal>

      <Modal visible={modalExamenParaIndex !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlayCentered} onPress={cerrarModalExamen}>
          <Pressable style={[styles.modalContent, styles.modalContentCentered, { borderColor: primaryColor + '25', backgroundColor: '#fff', ...(Platform.OS === 'android' ? { elevation: 8 } : {}), shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12 }]} onPress={(e) => e.stopPropagation()}>
            <View style={[styles.modalHeaderBar, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
              <View style={styles.modalHeader}>
                <View style={styles.modalTitleWrap}>
                  <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center' }]}>
                    Añadir examen a {modalExamenParaIndex !== null ? empleadosPendientes[modalExamenParaIndex]?.nombre_completo : ''}
                  </ThemedText>
                </View>
                <TouchableOpacity style={styles.modalCloseBtn} onPress={cerrarModalExamen} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close" size={24} color="#6b7280" />
                </TouchableOpacity>
              </View>
            </View>
            {!sedeId ? (
              <View style={[styles.modalMessage, { backgroundColor: primaryColor + '10', borderRadius: 12, marginTop: 8 }]}>
                <ThemedText style={[styles.modalMessageText, { color: primaryColor }]}>Seleccione empresa y sede en el paso 1.</ThemedText>
              </View>
            ) : (
              <>
                <View style={styles.searchRow}>
                  <View style={[styles.searchContainer, { borderColor: primaryColor + '40', flex: 1 }]}>
                    <TextInput
                      style={styles.searchInput}
                      value={queryBusqueda}
                      onChangeText={handleQueryChange}
                      blurOnSubmit={false}
                      onSubmitEditing={() => {}}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.searchBtn, { backgroundColor: primaryColor }]}
                    onPress={ejecutarBusqueda}
                    disabled={loadingBusqueda || queryBusqueda.trim().length < 2}
                  >
                    {loadingBusqueda ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="search" size={22} color="#fff" />}
                  </TouchableOpacity>
                </View>
                <ScrollView style={styles.modalExamenesScroll}>
                  {resultadosBusqueda.map((examen) => (
                    <TouchableOpacity
                      key={examen.examen_id}
                      style={[styles.examenRow, { borderColor: primaryColor + '40' }]}
                      onPress={() => seleccionarExamenParaEmpleado(examen)}
                    >
                      <View style={styles.examenInfo}>
                        <ThemedText style={styles.examenNombre}>{examen.nombre_examen}</ThemedText>
                        <ThemedText style={styles.examenMeta}>{(examen.examen_principal || '')} • S/ {Number(examen.precio).toFixed(2)}</ThemedText>
                      </View>
                      <Ionicons name="add-circle-outline" size={24} color={primaryColor} />
                    </TouchableOpacity>
                  ))}
                  {resultadosBusqueda.length === 0 && !loadingBusqueda && (
                    <View style={styles.emptySearchBox}>
                      <Ionicons name="search-outline" size={32} color="#94a3b8" style={{ marginBottom: 10 }} />
                      <ThemedText style={styles.emptySearchText}>
                        {busquedaRealizada && queryBusqueda.trim().length >= 2
                          ? 'No se encontraron exámenes. Intente con otro término.'
                          : 'Escribe al menos 2 letras y presiona el ícono de buscar.'}
                      </ThemedText>
                    </View>
                  )}
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={modalExamenATodos} animationType="fade" transparent>
        <Pressable style={styles.modalOverlayCentered} onPress={cerrarModalExamenATodos}>
          <Pressable style={[styles.modalContent, styles.modalContentCentered, { borderColor: primaryColor + '25', backgroundColor: '#fff', ...(Platform.OS === 'android' ? { elevation: 8 } : {}), shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12 }]} onPress={(e) => e.stopPropagation()}>
            <View style={[styles.modalHeaderBar, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
              <View style={styles.modalHeader}>
                <View style={styles.modalTitleWrap}>
                  <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center' }]}>Añadir examen a todos los empleados</ThemedText>
                </View>
                <TouchableOpacity style={styles.modalCloseBtn} onPress={cerrarModalExamenATodos} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close" size={24} color="#6b7280" />
                </TouchableOpacity>
              </View>
            </View>
            {!sedeId ? (
              <View style={[styles.modalMessage, { backgroundColor: primaryColor + '10', borderRadius: 12, marginTop: 8 }]}>
                <ThemedText style={[styles.modalMessageText, { color: primaryColor }]}>Seleccione empresa y sede en el paso 1.</ThemedText>
              </View>
            ) : (
              <>
                <View style={styles.searchRow}>
                  <View style={[styles.searchContainer, { borderColor: primaryColor + '40', flex: 1 }]}>
                    <TextInput
                      style={styles.searchInput}
                      value={queryBusqueda}
                      onChangeText={handleQueryChange}
                      blurOnSubmit={false}
                      onSubmitEditing={() => {}}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.searchBtn, { backgroundColor: primaryColor }]}
                    onPress={ejecutarBusqueda}
                    disabled={loadingBusqueda || queryBusqueda.trim().length < 2}
                  >
                    {loadingBusqueda ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="search" size={22} color="#fff" />}
                  </TouchableOpacity>
                </View>
                <ScrollView style={styles.modalExamenesScroll}>
                  {resultadosBusqueda.map((examen) => (
                    <TouchableOpacity
                      key={examen.examen_id}
                      style={[styles.examenRow, { borderColor: primaryColor + '40' }]}
                      onPress={() => seleccionarExamenParaTodos(examen)}
                    >
                      <View style={styles.examenInfo}>
                        <ThemedText style={styles.examenNombre}>{examen.nombre_examen}</ThemedText>
                        <ThemedText style={styles.examenMeta}>{(examen.examen_principal || '')} • S/ {Number(examen.precio).toFixed(2)}</ThemedText>
                      </View>
                      <Ionicons name="add-circle-outline" size={24} color={primaryColor} />
                    </TouchableOpacity>
                  ))}
                  {resultadosBusqueda.length === 0 && !loadingBusqueda && (
                    <View style={styles.emptySearchBox}>
                      <Ionicons name="search-outline" size={32} color="#94a3b8" style={{ marginBottom: 10 }} />
                      <ThemedText style={styles.emptySearchText}>
                        {busquedaRealizada && queryBusqueda.trim().length >= 2
                          ? 'No se encontraron exámenes. Intente con otro término.'
                          : 'Escribe al menos 2 letras y presiona el ícono de buscar.'}
                      </ThemedText>
                    </View>
                  )}
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: detalle de exámenes del empleado */}
      <Modal visible={modalExamenesEmpleadoIndex !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlayCentered} onPress={() => setModalExamenesEmpleadoIndex(null)}>
          <Pressable style={[styles.modalContent, styles.modalContentCentered, { borderColor: primaryColor + '25', backgroundColor: '#fff', ...(Platform.OS === 'android' ? { elevation: 8 } : {}), shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12 }]} onPress={(e) => e.stopPropagation()}>
            {modalExamenesEmpleadoIndex !== null && (() => {
              const emp = empleadosPendientes[modalExamenesEmpleadoIndex];
              if (!emp) return null;
              return (
                <>
                  <View style={[styles.modalHeaderBar, { backgroundColor: primaryColor + '12', borderBottomColor: primaryColor + '25' }]}>
                    <View style={styles.modalHeader}>
                      <View style={styles.modalTitleWrap}>
                        <ThemedText style={[styles.modalTitle, { color: primaryColor, textAlign: 'center' }]}>Exámenes de {emp.nombre_completo || 'Sin nombre'}</ThemedText>
                      </View>
                      <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setModalExamenesEmpleadoIndex(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                        <Ionicons name="close" size={24} color="#6b7280" />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <ScrollView style={styles.modalExamenesScroll}>
                    {emp.examenes_asignados.length === 0 ? (
                      <View style={styles.emptySearchBox}>
                        <ThemedText style={styles.emptySearchText}>Sin exámenes asignados.</ThemedText>
                      </View>
                    ) : (
                      emp.examenes_asignados.map((exId) => {
                        const info = examenesConocidos[exId];
                        const esParaTodos = examenesParaTodos.includes(exId);
                        return (
                          <View key={exId} style={[styles.examenRow, { borderColor: primaryColor + '40' }]}>
                            <View style={styles.examenInfo}>
                              <ThemedText style={styles.examenNombre}>{info?.nombre ?? `Examen ${exId}`}</ThemedText>
                              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 8 }}>
                                <View style={[styles.badgeParaTodos, esParaTodos ? { backgroundColor: primaryColor + '25' } : { backgroundColor: 'rgba(0,0,0,0.06)' }]}>
                                  <ThemedText style={[styles.badgeParaTodosText, { color: esParaTodos ? primaryColor : '#666' }]}>
                                    {esParaTodos ? 'Para todos' : 'Solo para este'}
                                  </ThemedText>
                                </View>
                              </View>
                            </View>
                            <TouchableOpacity
                              style={[styles.btnEmpleadoIcon, { borderColor: '#e74c3c' }]}
                              onPress={() => eliminarExamenDeEmpleado(modalExamenesEmpleadoIndex, exId)}
                              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            >
                              <Ionicons name="trash-outline" size={20} color="#e74c3c" />
                            </TouchableOpacity>
                          </View>
                        );
                      })
                    )}
                  </ScrollView>
                </>
              );
            })()}
          </Pressable>
        </Pressable>
      </Modal>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: {
    flex: 1,
  },
  innerDesktop: {
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  btnBack: { padding: 8, marginRight: 8 },
  title: { fontSize: 22, flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24, paddingTop: 20 },
  empleadosListScroll: { maxHeight: 280 },
  asignarEmpleadosScroll: { flexGrow: 1, marginTop: 8 },
  empleadosMasRow: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  empleadosMasText: { fontSize: 13, opacity: 0.7, textAlign: 'center' },
  empleadoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  empleadoInfo: { flex: 1 },
  empleadoRowActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  empleadoNombre: { fontSize: 16, fontWeight: '600', marginBottom: 4 },
  empleadoDni: { fontSize: 13, opacity: 0.7, marginBottom: 2 },
  empleadoExamenes: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  badgeParaTodos: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeParaTodosText: { fontSize: 12, fontWeight: '600' },
  btnEmpleadoIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  badgeCount: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeCountText: { fontSize: 10, fontWeight: '700', color: '#fff' },
  asignarScreen: { flex: 1 },
  asignarInner: {
    flex: 1,
  },
  asignarInnerDesktop: {
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
  },
  asignarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  asignarTitle: { flex: 1 },
  asignarBody: { flex: 1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24 },
  asignarSubtitle: { fontSize: 13, opacity: 0.75, marginBottom: 12 },
  btnAplicarATodos: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
    alignSelf: 'center',
  },
  btnAsignarExamenes: { minWidth: 220, justifyContent: 'center' },
  btnAplicarATodosText: { fontSize: 14, fontWeight: '600' },
  sectionCard: {
    position: 'relative',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    marginBottom: 20,
    overflow: 'visible',
  },
  sectionCardTitle: { fontSize: 17, fontWeight: '700', marginBottom: 6 },
  sectionCardSubtitle: { fontSize: 14, opacity: 0.75, marginBottom: 16, lineHeight: 20 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  fieldLabel: { fontSize: 14, fontWeight: '600', marginBottom: 8, opacity: 0.9 },
  empresaSedeBox: {
    borderRadius: 12,
    borderWidth: 1.5,
    padding: 16,
    overflow: 'visible',
  },
  empresaSedeLabel: { fontSize: 15, fontWeight: '700', marginBottom: 10 },
  empresaReadOnlyRow: { marginBottom: 16 },
  empresaReadOnlyText: { fontSize: 15, opacity: 0.9 },
  sedeDropdownContainer: {
    marginTop: 4,
    position: 'relative',
    zIndex: 5000000,
  },
  sedeDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  sedeDropdownTriggerText: { fontSize: 16 },
  sedeDropdownPlaceholder: { opacity: 0.5 },
  sedeDropdownList: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 4,
    maxHeight: 220,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 9999,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 12,
  },
  dropdownListOpaque: {
    backgroundColor: '#ffffff',
  },
  sedeDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 8,
  },
  sedeDropdownItemText: { fontSize: 16 },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 18,
  },
  chipWrapLast: { marginBottom: 0 },
  chip: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#e0e0e0',
    minWidth: 120,
    maxWidth: 280,
  },
  chipText: { fontSize: 14 },
  btnCrearPedido: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  btnCrearPedidoDisabled: {
    opacity: 0.5,
  },
  btnCrearPedidoText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  stepCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    marginBottom: 24,
  },
  stepIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  stepLabel: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  formCard: {
    backgroundColor: 'rgba(0,0,0,0.02)',
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
  },
  formInput: {
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 10,
  },
  btnAgregarEmpleado: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 4,
  },
  btnAgregarEmpleadoText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  btnImportar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    marginBottom: 20,
  },
  btnImportarText: { fontWeight: '600', fontSize: 15 },
  empleadosListLabel: { fontSize: 15, fontWeight: '600', marginBottom: 10 },
  empleadoRowPaso1: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  empleadoCargoArea: { fontSize: 12, opacity: 0.65, marginTop: 2 },
  emptyList: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  emptyListText: { fontSize: 14, opacity: 0.6 },
  lineaAgregar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    marginTop: 8,
    marginBottom: 24,
  },
  lineaAgregarText: { fontSize: 15, fontWeight: '600' },
  modalMessage: { paddingVertical: 24, alignItems: 'center', gap: 16 },
  modalMessageText: { fontSize: 15, opacity: 0.85, textAlign: 'center', paddingHorizontal: 16 },
  emptySearchBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 24,
    marginTop: 8,
    marginHorizontal: 4,
  },
  emptySearchText: {
    fontSize: 14,
    textAlign: 'center',
    color: '#64748b',
    lineHeight: 22,
  },
  btnAnadirCotizacion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  btnAnadirCotizacionText: { fontSize: 16, fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 18,
  },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  sectionSubtitle: { fontSize: 14, opacity: 0.7, marginBottom: 20 },
  sedesGrid: { gap: 14, marginBottom: 20 },
  sedeCardSelect: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  sedeCardIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sedeCardNombre: { flex: 1, fontSize: 16, fontWeight: '700' },
  sedeCardCount: { fontSize: 13, opacity: 0.6 },
  btnVolverSede: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 0,
    marginBottom: 12,
    alignSelf: 'flex-start',
  },
  btnVolverSedeText: { fontSize: 15, fontWeight: '600' },
  sedeActualBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    marginBottom: 16,
  },
  sedeActualNombre: { fontSize: 16, fontWeight: '700' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  searchBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 6,
    color: '#1e293b',
  },
  examenesListCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    maxHeight: 340,
  },
  examenesScroll: { maxHeight: 316 },
  examenesEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 12,
  },
  examenesEmptyText: { fontSize: 15, opacity: 0.6, textAlign: 'center' },
  examenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    marginBottom: 10,
    backgroundColor: '#fafafa',
  },
  examenInfo: { flex: 1, minWidth: 0 },
  examenNombre: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  examenMeta: { fontSize: 13, opacity: 0.75 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#ccc',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 12,
  },
  resumenChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    marginBottom: 20,
  },
  resumenText: { fontSize: 15, fontWeight: '600' },
  helpText: { fontSize: 14, opacity: 0.8, marginBottom: 16, lineHeight: 20 },
  textArea: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 16,
    minHeight: 200,
    textAlignVertical: 'top',
    fontSize: 15,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    borderTopWidth: 1,
  },
  btnAtras: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  btnCrear: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  btnCrearText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
  },
  modalOverlayCentered: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    maxHeight: '85%',
    padding: 20,
    overflow: 'hidden',
  },
  modalContentCentered: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 20,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
  },
  modalHeaderBar: {
    paddingTop: 18,
    paddingBottom: 14,
    paddingLeft: 20,
    paddingRight: 6,
    marginHorizontal: -20,
    marginTop: -20,
    marginBottom: 16,
    borderBottomWidth: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 0,
    position: 'relative',
    paddingRight: 32,
  },
  modalTitleWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  modalCloseBtn: {
    position: 'absolute',
    right: 0,
    top: 0,
    padding: 4,
  },
  modalExamenesScroll: { maxHeight: 320, marginBottom: 8 },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, borderWidth: 1 },
  modalBtnOk: { paddingVertical: 10, paddingHorizontal: 24, borderRadius: 10 },
  confirmOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  confirmBox: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    width: '100%',
    maxWidth: 360,
    borderWidth: 1,
  },
  confirmIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  confirmTitle: { fontSize: 20, fontWeight: '700', marginBottom: 12 },
  confirmText: { fontSize: 15, textAlign: 'center', marginBottom: 24, lineHeight: 22 },
  confirmActions: { flexDirection: 'row', gap: 12 },
  confirmCancel: { paddingVertical: 12, paddingHorizontal: 24 },
  confirmOk: { paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
});
