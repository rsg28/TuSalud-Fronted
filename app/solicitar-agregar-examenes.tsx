import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  Platform,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { usePedidos } from '@/hooks/usePedidos';
import { usePrecios } from '@/hooks/usePrecios';
import { useSolicitudesAgregar } from '@/hooks/useSolicitudesAgregar';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { PedidoEmpleado } from '@/hooks/usePedidos';
import { useIsDesktop } from '@/hooks/use-is-web';

type PacienteItem =
  | { type: 'existing'; id: number; dni: string; nombre_completo: string; cargo?: string; area?: string }
  | { type: 'new'; dni: string; nombre_completo: string; cargo?: string; area?: string };

type ExamenLocal = { examen_id: number; nombre: string; cantidad: number };

type PacienteConExamenes = {
  id: number;
  dni: string;
  nombre_completo: string;
  examenes: { examen_id: number; nombre: string }[];
};

export default function SolicitarAgregarExamenesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');
  const isDesktop = useIsDesktop();
  const pedidoId = id ? parseInt(id, 10) : null;
  const { obtenerPedido } = usePedidos();
  const { buscarExamenes } = usePrecios();
  const { crear } = useSolicitudesAgregar();

  const [pedido, setPedido] = useState<{ sede_id: number; pacientes?: PedidoEmpleado[] } | null>(null);
  const [pacientesExamenesApi, setPacientesExamenesApi] = useState<PacienteConExamenes[]>([]);
  const [loading, setLoading] = useState(true);
  const [pacientes, setPacientes] = useState<PacienteItem[]>([]);
  const [examenesParaTodos, setExamenesParaTodos] = useState<ExamenLocal[]>([]);
  const [examenesPorPaciente, setExamenesPorPaciente] = useState<Record<number, ExamenLocal[]>>({});
  const [filtroNombre, setFiltroNombre] = useState('');
  const [nuevoPaciente, setNuevoPaciente] = useState({ dni: '', nombre_completo: '', cargo: '', area: '' });
  const [mensajeCliente, setMensajeCliente] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviadoOk, setEnviadoOk] = useState(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [modalAddExamen, setModalAddExamen] = useState<'todos' | number | null>(null);
  const [queryBusqueda, setQueryBusqueda] = useState('');
  const [resultadosBusqueda, setResultadosBusqueda] = useState<Array<{ examen_id: number; nombre_examen: string; precio?: number }>>([]);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const [busquedaRealizada, setBusquedaRealizada] = useState(false);

  const [modalListaExamenesIndex, setModalListaExamenesIndex] = useState<number | null>(null);
  const [modalAgregarPaciente, setModalAgregarPaciente] = useState(false);

  useEffect(() => {
    if (!pedidoId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      obtenerPedido(pedidoId),
      storage.getToken().then((token) =>
        token
          ? api.request<{ pacientes: PacienteConExamenes[] }>(`/api/pedidos/${pedidoId}/pacientes-examenes`, { token })
          : { pacientes: [] }
      ),
    ])
      .then(([data, res]) => {
        if (cancelled) return;
        const d = data as any;
        setPedido({ sede_id: d.sede_id, pacientes: d.pacientes ?? [] });
        setPacientesExamenesApi((res as any).pacientes ?? []);
        const existing: PacienteItem[] = (d.pacientes ?? []).map((p: PedidoEmpleado) => ({
          type: 'existing',
          id: p.id,
          dni: p.dni ?? '',
          nombre_completo: p.nombre_completo ?? '',
          cargo: p.cargo ?? undefined,
          area: p.area ?? undefined,
        }));
        setPacientes(existing);
      })
      .catch(() => {
        if (!cancelled) setPedido(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true };
  }, [pedidoId, obtenerPedido]);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  const ejecutarBusqueda = useCallback(async () => {
    if (!pedido?.sede_id || queryBusqueda.trim().length < 2) return;
    setLoadingBusqueda(true);
    setBusquedaRealizada(true);
    try {
      const res = await buscarExamenes(pedido.sede_id, queryBusqueda.trim());
      setResultadosBusqueda(res.map((e) => ({ examen_id: e.examen_id, nombre_examen: e.nombre_examen, precio: e.precio })));
    } finally {
      setLoadingBusqueda(false);
    }
  }, [pedido?.sede_id, queryBusqueda, buscarExamenes]);

  const agregarExamenLocal = useCallback(
    (examen_id: number, nombre: string, para: 'todos' | number) => {
      const item: ExamenLocal = { examen_id, nombre, cantidad: 1 };
      if (para === 'todos') {
        setExamenesParaTodos((prev) => {
          const i = prev.findIndex((e) => e.examen_id === examen_id);
          if (i >= 0) return prev.map((e, j) => (j === i ? { ...e, cantidad: e.cantidad + 1 } : e));
          return [...prev, item];
        });
      } else {
        setExamenesPorPaciente((prev) => {
          const list = prev[para] ?? [];
          const i = list.findIndex((e) => e.examen_id === examen_id);
          const newList = i >= 0 ? list.map((e, j) => (j === i ? { ...e, cantidad: e.cantidad + 1 } : e)) : [...list, item];
          return { ...prev, [para]: newList };
        });
      }
      setModalAddExamen(null);
      setResultadosBusqueda([]);
      setQueryBusqueda('');
    },
    []
  );

  const quitarExamenLocal = useCallback((para: 'todos' | number, examen_id: number) => {
    if (para === 'todos') {
      setExamenesParaTodos((prev) => prev.filter((e) => e.examen_id !== examen_id));
    } else {
      setExamenesPorPaciente((prev) => {
        const list = (prev[para] ?? []).filter((e) => e.examen_id !== examen_id);
        if (list.length === 0) {
          const next = { ...prev };
          delete next[para];
          return next;
        }
        return { ...prev, [para]: list };
      });
    }
  }, []);

  const agregarPacienteNuevo = useCallback(() => {
    const dni = nuevoPaciente.dni.trim();
    const nombre = nuevoPaciente.nombre_completo.trim();
    if (!dni) {
      Alert.alert('Error', 'El DNI es obligatorio');
      return;
    }
    setPacientes((prev) => [
      ...prev,
      {
        type: 'new',
        dni,
        nombre_completo: nombre || 'Sin nombre',
        cargo: nuevoPaciente.cargo.trim() || undefined,
        area: nuevoPaciente.area.trim() || undefined,
      },
    ]);
    setNuevoPaciente({ dni: '', nombre_completo: '', cargo: '', area: '' });
    setModalAgregarPaciente(false);
  }, [nuevoPaciente]);

  const eliminarPaciente = useCallback((idx: number) => {
    const p = pacientes[idx];
    if (p?.type !== 'new') return;
    setPacientes((prev) => prev.filter((_, i) => i !== idx));
    setExamenesPorPaciente((prev) => {
      const next: Record<number, ExamenLocal[]> = {};
      Object.entries(prev).forEach(([k, list]) => {
        const i = Number(k);
        if (i < idx) next[i] = list;
        if (i > idx) next[i - 1] = list;
      });
      return next;
    });
  }, [pacientes]);

  const tieneAlMenosUnExamen =
    examenesParaTodos.length > 0 || Object.keys(examenesPorPaciente).length > 0;

  const hayPacientesNuevos = pacientes.some((p) => p.type === 'new');

  const todosLosNuevosConAlMenosUnExamen =
    !hayPacientesNuevos ||
    pacientes.every(
      (p, idx) =>
        p.type !== 'new' ||
        examenesParaTodos.length > 0 ||
        (examenesPorPaciente[idx]?.length ?? 0) > 0
    );

  const handleEnviar = useCallback(async () => {
    if (!pedidoId) return;
    const totalExamenes = examenesParaTodos.length + Object.values(examenesPorPaciente).reduce((s, arr) => s + arr.length, 0);
    if (totalExamenes === 0) {
      Alert.alert('Datos incompletos', 'Agregue al menos un examen (para todos o por paciente).');
      return;
    }
    if (hayPacientesNuevos && !todosLosNuevosConAlMenosUnExamen) {
      Alert.alert(
        'Datos incompletos',
        'Cada paciente nuevo debe tener al menos un examen. Use "Añadir examen a todos" o agregue exámenes a cada uno.'
      );
      return;
    }
    const pacientesPayload = pacientes.map((p) =>
      p.type === 'existing'
        ? { pedido_paciente_id: p.id }
        : { dni: p.dni, nombre_completo: p.nombre_completo, cargo: p.cargo, area: p.area }
    );
    const examenesPayload: Array<{ examen_id: number; cantidad: number; paciente_index?: number }> = [];
    examenesParaTodos.forEach((e) => examenesPayload.push({ examen_id: e.examen_id, cantidad: e.cantidad }));
    pacientes.forEach((_, idx) => {
      (examenesPorPaciente[idx] ?? []).forEach((e) => examenesPayload.push({ examen_id: e.examen_id, cantidad: e.cantidad, paciente_index: idx }));
    });
    setEnviando(true);
    setEnviadoOk(false);
    try {
      await crear({
        pedido_id: pedidoId,
        mensaje_cliente: mensajeCliente.trim() || undefined,
        pacientes: pacientesPayload,
        examenes: examenesPayload,
      });
      setEnviadoOk(true);
      redirectTimerRef.current = setTimeout(() => {
        router.replace({ pathname: '/detalle-pedido', params: { id: String(pedidoId) } });
      }, 2000);
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'No se pudo enviar la solicitud');
    } finally {
      setEnviando(false);
    }
  }, [pedidoId, pacientes, examenesParaTodos, examenesPorPaciente, mensajeCliente, hayPacientesNuevos, todosLosNuevosConAlMenosUnExamen, crear, router]);

  const pacientesFiltrados = pacientes.filter((p) => {
    const q = filtroNombre.trim().toLowerCase();
    if (!q) return true;
    return (p.nombre_completo || '').toLowerCase().includes(q) || (p.dni || '').toLowerCase().includes(q);
  });

  const getExamenesYaAsignados = useCallback(
    (pacienteIndex: number) => {
      const p = pacientes[pacienteIndex];
      if (!p || p.type === 'new') return [];
      const apiP = pacientesExamenesApi.find((x) => x.id === p.id);
      return apiP?.examenes ?? [];
    },
    [pacientes, pacientesExamenesApi]
  );

  const getCountAAgregarParaPaciente = useCallback(
    (pacienteIndex: number) => {
      const paraTodos = examenesParaTodos.length;
      const porPaciente = (examenesPorPaciente[pacienteIndex] ?? []).length;
      return paraTodos + porPaciente;
    },
    [examenesParaTodos, examenesPorPaciente]
  );

  const puedeEnviar = tieneAlMenosUnExamen && todosLosNuevosConAlMenosUnExamen;

  if (loading || !pedido) {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
          <Pressable onPress={() => router.back()} style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </Pressable>
          <ThemedText type="title" style={styles.title}>Solicitar agregar exámenes</ThemedText>
        </View>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando...</ThemedText>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      {enviadoOk && (
        <Modal visible={true} animationType="fade" transparent>
          <View style={styles.successOverlay}>
            <View style={[styles.successBox, { borderColor: primaryColor + '40', backgroundColor: '#fff' }]}>
              <Ionicons name="checkmark-circle" size={56} color="#16a34a" />
              <ThemedText style={styles.successTitle}>Solicitud enviada</ThemedText>
              <ThemedText style={styles.successMessage}>La solicitud fue enviada correctamente. El vendedor la revisará. Redirigiendo al pedido...</ThemedText>
              <ActivityIndicator size="small" color={primaryColor} style={{ marginTop: 16 }} />
            </View>
          </View>
        </Modal>
      )}

      <View style={[styles.inner, isDesktop && styles.innerDesktop]}>
        <View style={[styles.header, { borderBottomColor: primaryColor + '20' }]}>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <Ionicons name="arrow-back" size={24} color={primaryColor} />
          </Pressable>
          <ThemedText type="title" style={styles.title}>
            Solicitar agregar exámenes
          </ThemedText>
        </View>
        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={styles.bodyContent}
          showsVerticalScrollIndicator={true}
          keyboardShouldPersistTaps="handled"
        >
        <ThemedText style={styles.subtitle}>
          Agregue pacientes (opcional) y exámenes a solicitar. Los cambios se envían al vendedor para aprobación.
        </ThemedText>

        <View style={[styles.searchRow, { borderColor: primaryColor + '30' }]}>
          <Ionicons name="search" size={18} color={primaryColor} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar por nombre o DNI"
            placeholderTextColor="rgba(0,0,0,0.35)"
            value={filtroNombre}
            onChangeText={setFiltroNombre}
          />
        </View>

        <Pressable
          style={({ pressed }) => [styles.btnAplicarATodos, { borderColor: primaryColor }, pressed && styles.pressed]}
          onPress={() => setModalAddExamen('todos')}
        >
          <Ionicons name="add-circle-outline" size={20} color={primaryColor} />
          <ThemedText style={[styles.btnAplicarATodosText, { color: primaryColor }]}>Añadir examen a todos</ThemedText>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.btnAgregarPacientePopup, { borderColor: primaryColor }, pressed && styles.pressed]}
          onPress={() => setModalAgregarPaciente(true)}
        >
          <Ionicons name="person-add-outline" size={20} color={primaryColor} />
          <ThemedText style={[styles.btnAgregarPacientePopupText, { color: primaryColor }]}>Agregar paciente nuevo</ThemedText>
        </Pressable>

        <ThemedText style={styles.listLabel}>Pacientes ({pacientes.length})</ThemedText>
        {pacientesFiltrados.map((p) => {
          const globalIdx = pacientes.findIndex((x) => x === p);
          const countAgregar = getCountAAgregarParaPaciente(globalIdx);
          return (
            <View key={p.type === 'existing' ? p.id : `new-${p.dni}-${globalIdx}`} style={[styles.empleadoRow, { borderColor: primaryColor + '25' }]}>
              <View style={styles.empleadoInfo}>
                <ThemedText style={styles.empleadoNombre}>{p.nombre_completo || 'Sin nombre'}</ThemedText>
                <ThemedText style={styles.empleadoDni}>DNI: {p.dni}</ThemedText>
                {(p.cargo || p.area) && (
                  <ThemedText style={styles.empleadoCargoArea}>{[p.cargo, p.area].filter(Boolean).join(' • ')}</ThemedText>
                )}
                {p.type === 'new' && <ThemedText style={styles.empleadoNuevoBadge}>(nuevo)</ThemedText>}
                {countAgregar > 0 && (
                  <ThemedText style={[styles.empleadoExamenes, { color: primaryColor }]}>{countAgregar} examen{countAgregar !== 1 ? 'es' : ''} a agregar</ThemedText>
                )}
              </View>
              <View style={styles.empleadoRowActions}>
                <Pressable style={({ pressed }) => [styles.btnIcon, { borderColor: primaryColor }, pressed && styles.pressed]} onPress={() => setModalAddExamen(globalIdx)}>
                  <Ionicons name="add-circle-outline" size={22} color={primaryColor} />
                </Pressable>
                <Pressable style={({ pressed }) => [styles.btnIcon, { borderColor: primaryColor }, pressed && styles.pressed]} onPress={() => setModalListaExamenesIndex(globalIdx)}>
                  <Ionicons name="list-outline" size={22} color={primaryColor} />
                  {countAgregar > 0 && (
                    <View style={[styles.badgeCount, { backgroundColor: primaryColor }]}>
                      <ThemedText style={styles.badgeCountText}>{countAgregar}</ThemedText>
                    </View>
                  )}
                </Pressable>
                {p.type === 'new' && (
                  <Pressable style={({ pressed }) => [styles.btnIcon, { borderColor: '#e74c3c' }, pressed && styles.pressed]} onPress={() => eliminarPaciente(globalIdx)}>
                    <Ionicons name="trash-outline" size={22} color="#e74c3c" />
                  </Pressable>
                )}
              </View>
            </View>
          );
        })}
        {pacientes.length === 0 && (
          <View style={styles.emptyList}>
            <ThemedText style={styles.emptyListText}>No hay pacientes. Pulse "Agregar paciente nuevo" o use los del pedido (si ya los tiene).</ThemedText>
          </View>
        )}

        <View style={[styles.mensajeWrap, { borderColor: primaryColor + '25' }]}>
          <ThemedText style={[styles.mensajeLabel, { color: primaryColor }]}>Mensaje (opcional)</ThemedText>
          <TextInput style={[styles.mensajeInput, { borderColor: primaryColor + '40' }]} placeholder="Ej: Necesitamos estos exámenes por requerimiento del área." placeholderTextColor="#999" value={mensajeCliente} onChangeText={setMensajeCliente} multiline numberOfLines={2} />
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.btnEnviar,
            { backgroundColor: primaryColor },
            (enviando || !puedeEnviar) && styles.btnDisabled,
            pressed && !enviando && { opacity: 0.9 },
          ]}
          onPress={handleEnviar}
          disabled={enviando || !puedeEnviar}
        >
          {enviando ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="send" size={22} color="#fff" />
          )}
          <ThemedText style={styles.btnEnviarText}>
            {enviando ? 'Enviando...' : 'Enviar solicitud'}
          </ThemedText>
        </Pressable>
      </ScrollView>
      </View>

      {/* Modal: agregar paciente nuevo */}
      <Modal visible={modalAgregarPaciente} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalAgregarPaciente(false)}>
          <Pressable style={[styles.modalBox, styles.modalBoxPaciente, { borderColor: primaryColor + '30' }]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Agregar paciente nuevo</ThemedText>
              <Pressable onPress={() => setModalAgregarPaciente(false)} style={({ pressed }) => pressed && { opacity: 0.7 }}>
                <Ionicons name="close" size={24} color="#666" />
              </Pressable>
            </View>
            <TextInput style={[styles.formInputModal, { borderColor: primaryColor + '50' }]} placeholder="DNI *" placeholderTextColor="rgba(0,0,0,0.4)" value={nuevoPaciente.dni} onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, dni: t }))} />
            <TextInput style={[styles.formInputModal, { borderColor: primaryColor + '50' }]} placeholder="Nombre completo" placeholderTextColor="rgba(0,0,0,0.4)" value={nuevoPaciente.nombre_completo} onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, nombre_completo: t }))} />
            <TextInput style={[styles.formInputModal, { borderColor: primaryColor + '50' }]} placeholder="Cargo (opcional)" placeholderTextColor="rgba(0,0,0,0.4)" value={nuevoPaciente.cargo} onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, cargo: t }))} />
            <TextInput style={[styles.formInputModal, { borderColor: primaryColor + '50' }]} placeholder="Área (opcional)" placeholderTextColor="rgba(0,0,0,0.4)" value={nuevoPaciente.area} onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, area: t }))} />
            <View style={styles.modalPacienteActions}>
              <Pressable style={({ pressed }) => [styles.modalBtnCancel, pressed && { opacity: 0.7 }]} onPress={() => setModalAgregarPaciente(false)}>
                <ThemedText style={styles.modalBtnCancelText}>Cancelar</ThemedText>
              </Pressable>
              <Pressable style={({ pressed }) => [styles.btnAgregarPaciente, { backgroundColor: primaryColor }, pressed && { opacity: 0.8 }]} onPress={agregarPacienteNuevo}>
                <Ionicons name="add" size={20} color="#fff" />
                <ThemedText style={styles.btnAgregarPacienteText}>Agregar</ThemedText>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: añadir examen (a todos o a un paciente) */}
      <Modal visible={modalAddExamen !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalAddExamen(null)}>
          <Pressable style={[styles.modalBox, { borderColor: primaryColor + '30' }]} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>
                {modalAddExamen === 'todos' ? 'Añadir examen a todos' : `Añadir examen a ${typeof modalAddExamen === 'number' ? pacientes[modalAddExamen]?.nombre_completo ?? 'paciente' : 'paciente'}`}
              </ThemedText>
              <Pressable onPress={() => setModalAddExamen(null)} style={({ pressed }) => pressed && { opacity: 0.7 }}>
                <Ionicons name="close" size={24} color="#666" />
              </Pressable>
            </View>
            {!pedido?.sede_id ? (
              <ThemedText style={styles.modalMsg}>No hay sede asociada al pedido.</ThemedText>
            ) : (
              <>
                <View style={[styles.searchRowModal, { borderColor: primaryColor + '40' }]}>
                  <TextInput style={styles.searchInputModal} value={queryBusqueda} onChangeText={setQueryBusqueda} placeholder="Escribe al menos 2 letras y presiona buscar" placeholderTextColor="rgba(0,0,0,0.35)" />
                  <Pressable style={[styles.searchBtn, { backgroundColor: primaryColor }]} onPress={ejecutarBusqueda} disabled={loadingBusqueda || queryBusqueda.trim().length < 2}>
                    {loadingBusqueda ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="search" size={22} color="#fff" />}
                  </Pressable>
                </View>
                <ScrollView style={styles.modalExamenesScroll}>
                  {resultadosBusqueda.map((examen) => (
                    <Pressable key={examen.examen_id} style={[styles.examenRow, { borderColor: primaryColor + '40' }]} onPress={() => agregarExamenLocal(examen.examen_id, examen.nombre_examen, modalAddExamen!)}>
                      <View style={styles.examenInfo}>
                        <ThemedText style={styles.examenNombre}>{examen.nombre_examen}</ThemedText>
                        {examen.precio != null && <ThemedText style={styles.examenMeta}>S/ {Number(examen.precio).toFixed(2)}</ThemedText>}
                      </View>
                      <Ionicons name="add-circle-outline" size={24} color={primaryColor} />
                    </Pressable>
                  ))}
                  {resultadosBusqueda.length === 0 && !loadingBusqueda && (
                    <ThemedText style={styles.emptySearchText}>
                      {busquedaRealizada && queryBusqueda.trim().length >= 2 ? 'No se encontraron exámenes. Intente con otro término.' : 'Escribe al menos 2 letras y presiona el ícono de buscar.'}
                    </ThemedText>
                  )}
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: lista exámenes del paciente (ya asignados + a agregar) */}
      <Modal visible={modalListaExamenesIndex !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalListaExamenesIndex(null)}>
          <Pressable style={[styles.modalBox, { borderColor: primaryColor + '30' }]} onPress={(e) => e.stopPropagation()}>
            {modalListaExamenesIndex !== null && (() => {
              const p = pacientes[modalListaExamenesIndex];
              if (!p) return null;
              const yaAsignados = getExamenesYaAsignados(modalListaExamenesIndex);
              const paraTodos = examenesParaTodos;
              const porPaciente = examenesPorPaciente[modalListaExamenesIndex] ?? [];
              const hayAAgregar = paraTodos.length > 0 || porPaciente.length > 0;
              return (
                <>
                  <View style={styles.modalHeader}>
                    <ThemedText style={styles.modalTitle}>Exámenes de {p.nombre_completo || 'Sin nombre'}</ThemedText>
                    <Pressable onPress={() => setModalListaExamenesIndex(null)} style={({ pressed }) => pressed && { opacity: 0.7 }}>
                      <Ionicons name="close" size={24} color="#666" />
                    </Pressable>
                  </View>
                  <ScrollView style={styles.modalExamenesScroll}>
                    {yaAsignados.length > 0 && (
                      <>
                        <ThemedText style={[styles.seccionLabel, { color: primaryColor }]}>Ya asignados en el pedido</ThemedText>
                        {yaAsignados.map((e) => (
                          <View key={e.examen_id} style={[styles.examenRow, { borderColor: primaryColor + '30' }]}>
                            <View style={styles.examenInfo}>
                              <ThemedText style={styles.examenNombre}>{e.nombre}</ThemedText>
                            </View>
                          </View>
                        ))}
                      </>
                    )}
                    {paraTodos.length > 0 && (
                      <>
                        <ThemedText style={[styles.seccionLabel, { color: primaryColor }]}>A agregar (para todos)</ThemedText>
                        {paraTodos.map((e) => (
                          <View key={`todos-${e.examen_id}`} style={[styles.examenRow, { borderColor: primaryColor + '40' }]}>
                            <View style={styles.examenInfo}>
                              <ThemedText style={styles.examenNombre}>{e.nombre}</ThemedText>
                              <ThemedText style={styles.examenMeta}>x{e.cantidad}</ThemedText>
                            </View>
                            <Pressable style={[styles.btnIcon, { borderColor: '#e74c3c' }]} onPress={() => quitarExamenLocal('todos', e.examen_id)}>
                              <Ionicons name="trash-outline" size={20} color="#e74c3c" />
                            </Pressable>
                          </View>
                        ))}
                      </>
                    )}
                    {porPaciente.length > 0 && (
                      <>
                        <ThemedText style={[styles.seccionLabel, { color: primaryColor }]}>A agregar (solo este paciente)</ThemedText>
                        {porPaciente.map((e) => (
                          <View key={`pac-${e.examen_id}`} style={[styles.examenRow, { borderColor: primaryColor + '40' }]}>
                            <View style={styles.examenInfo}>
                              <ThemedText style={styles.examenNombre}>{e.nombre}</ThemedText>
                              <ThemedText style={styles.examenMeta}>x{e.cantidad}</ThemedText>
                            </View>
                            <Pressable style={[styles.btnIcon, { borderColor: '#e74c3c' }]} onPress={() => quitarExamenLocal(modalListaExamenesIndex, e.examen_id)}>
                              <Ionicons name="trash-outline" size={20} color="#e74c3c" />
                            </Pressable>
                          </View>
                        ))}
                      </>
                    )}
                    {yaAsignados.length === 0 && !hayAAgregar && <ThemedText style={styles.emptySearchText}>Sin exámenes. Use el botón + para agregar.</ThemedText>}
                  </ScrollView>
                </>
              );
            })()}
          </Pressable>
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  innerDesktop: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 56 : 48,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 8, marginRight: 8 },
  pressed: { opacity: 0.7 },
  title: { flex: 1, fontSize: 18 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  bodyScroll: { flex: 1 },
  bodyContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
    maxWidth: 960,
    alignSelf: 'center',
    width: '100%',
  },
  subtitle: { fontSize: 13, opacity: 0.85, marginBottom: 12 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 12,
    backgroundColor: '#fff',
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 4 },
  btnAplicarATodos: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  btnAplicarATodosText: { fontSize: 14, fontWeight: '600' },
  btnAgregarPacientePopup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 16,
  },
  btnAgregarPacientePopupText: { fontSize: 14, fontWeight: '600' },
  listLabel: { fontSize: 15, fontWeight: '600', marginBottom: 10 },
  btnAgregarPaciente: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10 },
  btnAgregarPacienteText: { color: '#fff', fontWeight: '600', fontSize: 15 },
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
  empleadoCargoArea: { fontSize: 12, opacity: 0.65, marginTop: 2 },
  empleadoNuevoBadge: { fontSize: 11, opacity: 0.7, fontStyle: 'italic', marginTop: 2 },
  empleadoExamenes: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  btnIcon: {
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
  emptyList: { paddingVertical: 24, alignItems: 'center', marginBottom: 16 },
  emptyListText: { fontSize: 14, opacity: 0.6, textAlign: 'center' },
  mensajeWrap: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 16 },
  modalBoxPaciente: { maxHeight: '90%' },
  formInputModal: { borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginBottom: 12 },
  modalPacienteActions: { flexDirection: 'row', gap: 12, marginTop: 8, justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 12, paddingHorizontal: 20 },
  modalBtnCancelText: { fontSize: 15, fontWeight: '600', opacity: 0.8 },
  mensajeLabel: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  mensajeInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, minHeight: 60, textAlignVertical: 'top' },
  btnEnviar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, borderRadius: 12 },
  btnDisabled: { opacity: 0.5 },
  btnEnviarText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  successOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  successBox: { backgroundColor: '#fff', borderRadius: 16, padding: 28, width: '100%', maxWidth: 340, alignItems: 'center', borderWidth: 1 },
  successTitle: { fontSize: 20, fontWeight: '700', marginTop: 12 },
  successMessage: { fontSize: 14, opacity: 0.9, textAlign: 'center', marginTop: 8, paddingHorizontal: 8 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalBox: { backgroundColor: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 400, maxHeight: '80%', borderWidth: 1 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  modalTitle: { fontSize: 17, fontWeight: '700', flex: 1 },
  modalMsg: { fontSize: 14, opacity: 0.8, paddingVertical: 16 },
  searchRowModal: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, marginBottom: 12 },
  searchInputModal: { flex: 1, fontSize: 16, paddingVertical: 12 },
  searchBtn: { width: 48, height: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  modalExamenesScroll: { maxHeight: 320 },
  examenRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 10, borderWidth: 1, marginBottom: 8 },
  examenInfo: { flex: 1 },
  examenNombre: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  examenMeta: { fontSize: 13, opacity: 0.7 },
  emptySearchText: { fontSize: 14, opacity: 0.7, textAlign: 'center', paddingVertical: 20 },
  seccionLabel: { fontSize: 13, fontWeight: '700', marginTop: 8, marginBottom: 8 },
});
