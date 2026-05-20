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
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { usePedidos } from '@/hooks/usePedidos';
import { usePrecios } from '@/hooks/usePrecios';
import { useSolicitudesAgregar } from '@/hooks/useSolicitudesAgregar';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { PedidoEmpleado } from '@/hooks/usePedidos';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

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
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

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
  const [resultadosBusqueda, setResultadosBusqueda] = useState<
    Array<{ examen_id: number; nombre_examen: string; precio?: number }>
  >([]);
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
          ? api.request<{ pacientes: PacienteConExamenes[] }>(
              `/api/pedidos/${pedidoId}/pacientes-examenes`,
              { token }
            )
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
    return () => {
      cancelled = true;
    };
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
      setResultadosBusqueda(
        res.map((e) => ({
          examen_id: e.examen_id,
          nombre_examen: e.nombre_examen,
          precio: e.precio,
        }))
      );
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
          if (i >= 0)
            return prev.map((e, j) => (j === i ? { ...e, cantidad: e.cantidad + 1 } : e));
          return [...prev, item];
        });
      } else {
        setExamenesPorPaciente((prev) => {
          const list = prev[para] ?? [];
          const i = list.findIndex((e) => e.examen_id === examen_id);
          const newList =
            i >= 0
              ? list.map((e, j) => (j === i ? { ...e, cantidad: e.cantidad + 1 } : e))
              : [...list, item];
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

  const eliminarPaciente = useCallback(
    (idx: number) => {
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
    },
    [pacientes]
  );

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

  const totalExamenesACrear =
    examenesParaTodos.length +
    Object.values(examenesPorPaciente).reduce((s, arr) => s + arr.length, 0);

  const handleEnviar = useCallback(async () => {
    if (!pedidoId) return;
    if (totalExamenesACrear === 0) {
      Alert.alert(
        'Datos incompletos',
        'Agregue al menos un examen (para todos o por paciente).'
      );
      return;
    }
    if (hayPacientesNuevos && !todosLosNuevosConAlMenosUnExamen) {
      Alert.alert(
        'Datos incompletos',
        'Cada paciente nuevo debe tener al menos un examen. Use "Añadir a todos" o agregue exámenes a cada uno.'
      );
      return;
    }
    const pacientesPayload = pacientes.map((p) =>
      p.type === 'existing'
        ? { pedido_paciente_id: p.id }
        : {
            dni: p.dni,
            nombre_completo: p.nombre_completo,
            cargo: p.cargo,
            area: p.area,
          }
    );
    const examenesPayload: Array<{
      examen_id: number;
      cantidad: number;
      paciente_index?: number;
    }> = [];
    examenesParaTodos.forEach((e) =>
      examenesPayload.push({ examen_id: e.examen_id, cantidad: e.cantidad })
    );
    pacientes.forEach((_, idx) => {
      (examenesPorPaciente[idx] ?? []).forEach((e) =>
        examenesPayload.push({
          examen_id: e.examen_id,
          cantidad: e.cantidad,
          paciente_index: idx,
        })
      );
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
        router.replace({
          pathname: '/detalle-pedido',
          params: { id: String(pedidoId) },
        });
      }, 2000);
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'No se pudo enviar la solicitud');
    } finally {
      setEnviando(false);
    }
  }, [
    pedidoId,
    pacientes,
    examenesParaTodos,
    examenesPorPaciente,
    mensajeCliente,
    hayPacientesNuevos,
    todosLosNuevosConAlMenosUnExamen,
    totalExamenesACrear,
    crear,
    router,
  ]);

  const pacientesFiltrados = pacientes.filter((p) => {
    const q = filtroNombre.trim().toLowerCase();
    if (!q) return true;
    return (
      (p.nombre_completo || '').toLowerCase().includes(q) ||
      (p.dni || '').toLowerCase().includes(q)
    );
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
      <TuSaludScreenShell title="Solicitar exámenes" onBack={() => router.back()}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const headerSubtitle = (
    <ThemedText style={[styles.subtitle, { color: textMuted }]}>
      Agregue pacientes (opcional) y exámenes. Los cambios se envían al vendedor para aprobación.
    </ThemedText>
  );

  const footer = (
    <View style={[styles.footer, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
      <View style={styles.footerInfo}>
        <ThemedText style={[styles.footerLabel, { color: textMuted }]}>
          Exámenes a solicitar
        </ThemedText>
        <ThemedText style={[styles.footerValue, { color: primaryColor }]}>
          {totalExamenesACrear}
        </ThemedText>
      </View>
      <Pressable
        style={({ pressed }) => [
          styles.btnEnviar,
          { backgroundColor: primaryColor },
          (enviando || !puedeEnviar) && styles.btnDisabled,
          pressed && !enviando && { opacity: 0.92 },
        ]}
        onPress={handleEnviar}
        disabled={enviando || !puedeEnviar}
      >
        {enviando ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Ionicons name="send" size={20} color="#fff" />
        )}
        <ThemedText style={styles.btnEnviarText}>
          {enviando ? 'Enviando…' : 'Enviar solicitud'}
        </ThemedText>
      </Pressable>
    </View>
  );

  return (
    <>
      <TuSaludScreenShell
        title="Solicitar exámenes"
        onBack={() => router.back()}
        headerSubtitle={headerSubtitle}
        footer={footer}
        keyboardAvoiding
      >
        {/* Toolbar: búsqueda + acciones rápidas */}
        <View
          style={[
            styles.toolbarCard,
            { backgroundColor: cardBackground, borderColor: borderSoft },
          ]}
        >
          <View style={[styles.searchRow, { borderColor: borderSoft, backgroundColor: surfaceSubtle }]}>
            <Ionicons name="search" size={18} color={textMuted as string} />
            <TextInput
              style={[styles.searchInput, { color: textColor as string }]}
              placeholder="Buscar paciente por nombre o DNI"
              placeholderTextColor={textMuted as string}
              value={filtroNombre}
              onChangeText={setFiltroNombre}
            />
            {filtroNombre.length > 0 ? (
              <TouchableOpacity onPress={() => setFiltroNombre('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={textMuted as string} />
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={styles.toolbarActions}>
            <Pressable
              style={({ pressed }) => [
                styles.toolbarBtn,
                { borderColor: primaryColor + '60', backgroundColor: primaryColor + '12' },
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => setModalAddExamen('todos')}
            >
              <Ionicons name="duplicate-outline" size={18} color={primaryColor} />
              <ThemedText style={[styles.toolbarBtnText, { color: primaryColor }]}>
                Añadir a todos
              </ThemedText>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.toolbarBtn,
                { borderColor: primaryColor + '60', backgroundColor: primaryColor + '12' },
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => setModalAgregarPaciente(true)}
            >
              <Ionicons name="person-add-outline" size={18} color={primaryColor} />
              <ThemedText style={[styles.toolbarBtnText, { color: primaryColor }]}>
                Nuevo paciente
              </ThemedText>
            </Pressable>
          </View>

          {examenesParaTodos.length > 0 ? (
            <View style={[styles.aTodosChips, { borderTopColor: borderSoft }]}>
              <View style={styles.aTodosHeaderRow}>
                <Ionicons name="layers-outline" size={14} color={primaryColor} />
                <ThemedText style={[styles.aTodosTitle, { color: primaryColor }]}>
                  Exámenes para todos ({examenesParaTodos.length})
                </ThemedText>
              </View>
              <View style={styles.chipsWrap}>
                {examenesParaTodos.map((e) => (
                  <View
                    key={`todos-${e.examen_id}`}
                    style={[styles.chip, { borderColor: primaryColor + '50', backgroundColor: surfaceSubtle }]}
                  >
                    <ThemedText style={styles.chipText} numberOfLines={1}>
                      {e.nombre}
                    </ThemedText>
                    <TouchableOpacity
                      onPress={() => quitarExamenLocal('todos', e.examen_id)}
                      hitSlop={6}
                    >
                      <Ionicons name="close" size={14} color="#dc2626" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </View>

        {/* Lista de pacientes */}
        <View style={styles.listSectionHeader}>
          <ThemedText style={styles.listLabel}>
            Pacientes ({pacientes.length})
          </ThemedText>
          {pacientesFiltrados.length !== pacientes.length ? (
            <ThemedText style={[styles.listLabelMuted, { color: textMuted }]}>
              {pacientesFiltrados.length} mostrados
            </ThemedText>
          ) : null}
        </View>

        {pacientes.length === 0 ? (
          <View
            style={[
              styles.empty,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
          >
            <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons name="people-outline" size={28} color={primaryColor} />
            </View>
            <ThemedText style={styles.emptyTitle}>Sin pacientes</ThemedText>
            <ThemedText style={[styles.emptyDesc, { color: textMuted }]}>
              Use "Nuevo paciente" para añadir uno, o continúe sólo con exámenes para los del pedido.
            </ThemedText>
          </View>
        ) : (
          <View style={styles.pacientesList}>
            {pacientesFiltrados.map((p) => {
              const globalIdx = pacientes.findIndex((x) => x === p);
              const countAgregar = getCountAAgregarParaPaciente(globalIdx);
              const isNew = p.type === 'new';
              return (
                <View
                  key={p.type === 'existing' ? p.id : `new-${p.dni}-${globalIdx}`}
                  style={[
                    styles.pacienteCard,
                    {
                      backgroundColor: cardBackground,
                      borderColor: borderSoft,
                      borderLeftColor: isNew ? '#f59e0b' : primaryColor,
                    },
                  ]}
                >
                  <View style={[styles.avatar, { backgroundColor: primaryColor + '18' }]}>
                    <ThemedText style={[styles.avatarText, { color: primaryColor }]}>
                      {(p.nombre_completo || 'P').charAt(0).toUpperCase()}
                    </ThemedText>
                  </View>
                  <View style={styles.pacienteInfo}>
                    <View style={styles.pacienteTopRow}>
                      <ThemedText style={styles.pacienteNombre} numberOfLines={1}>
                        {p.nombre_completo || 'Sin nombre'}
                      </ThemedText>
                      {isNew ? (
                        <View style={[styles.newBadge, { backgroundColor: '#f59e0b' }]}>
                          <ThemedText style={styles.newBadgeText}>Nuevo</ThemedText>
                        </View>
                      ) : null}
                    </View>
                    <ThemedText style={[styles.pacienteMeta, { color: textMuted }]} numberOfLines={1}>
                      DNI {p.dni}
                      {p.cargo || p.area ? `  ·  ${[p.cargo, p.area].filter(Boolean).join(' · ')}` : ''}
                    </ThemedText>
                    {countAgregar > 0 ? (
                      <View style={styles.examCountRow}>
                        <Ionicons name="add-circle" size={14} color={primaryColor} />
                        <ThemedText style={[styles.examCount, { color: primaryColor }]}>
                          {countAgregar} examen{countAgregar !== 1 ? 'es' : ''} a agregar
                        </ThemedText>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.pacienteActions}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.iconBtn,
                        { borderColor: primaryColor, backgroundColor: primaryColor + '12' },
                        pressed && { opacity: 0.8 },
                      ]}
                      onPress={() => setModalAddExamen(globalIdx)}
                      accessibilityLabel="Agregar examen"
                    >
                      <Ionicons name="add" size={20} color={primaryColor} />
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.iconBtn,
                        { borderColor: primaryColor, backgroundColor: primaryColor + '12' },
                        pressed && { opacity: 0.8 },
                      ]}
                      onPress={() => setModalListaExamenesIndex(globalIdx)}
                      accessibilityLabel="Ver exámenes"
                    >
                      <Ionicons name="list-outline" size={20} color={primaryColor} />
                      {countAgregar > 0 ? (
                        <View style={[styles.iconBadge, { backgroundColor: primaryColor }]}>
                          <ThemedText style={styles.iconBadgeText}>{countAgregar}</ThemedText>
                        </View>
                      ) : null}
                    </Pressable>
                    {isNew ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.iconBtn,
                          { borderColor: '#dc2626', backgroundColor: '#fee2e2' },
                          pressed && { opacity: 0.8 },
                        ]}
                        onPress={() => eliminarPaciente(globalIdx)}
                        accessibilityLabel="Eliminar paciente"
                      >
                        <Ionicons name="trash-outline" size={18} color="#dc2626" />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Mensaje opcional */}
        <View
          style={[
            styles.mensajeCard,
            { backgroundColor: cardBackground, borderColor: borderSoft },
          ]}
        >
          <View style={styles.sectionTitleRow}>
            <Ionicons name="chatbubble-ellipses-outline" size={18} color={primaryColor} />
            <ThemedText style={styles.sectionTitleText}>Mensaje al vendedor</ThemedText>
            <ThemedText style={[styles.sectionTitleHint, { color: textMuted }]}>
              opcional
            </ThemedText>
          </View>
          <TextInput
            style={[
              styles.mensajeInput,
              {
                borderColor: borderSoft,
                color: textColor as string,
                backgroundColor: surfaceSubtle,
              },
            ]}
            placeholder="Ej: Necesitamos estos exámenes por requerimiento del área."
            placeholderTextColor={textMuted as string}
            value={mensajeCliente}
            onChangeText={setMensajeCliente}
            multiline
            numberOfLines={3}
          />
        </View>
      </TuSaludScreenShell>

      {/* Modal éxito */}
      {enviadoOk ? (
        <Modal visible animationType="fade" transparent>
          <View style={styles.modalOverlay}>
            <View
              style={[
                styles.successBox,
                { borderColor: primaryColor + '40', backgroundColor: cardBackground },
              ]}
            >
              <Ionicons name="checkmark-circle" size={56} color="#16a34a" />
              <ThemedText style={styles.successTitle}>Solicitud enviada</ThemedText>
              <ThemedText style={[styles.successMessage, { color: textMuted }]}>
                La solicitud fue enviada al vendedor. Redirigiendo al pedido…
              </ThemedText>
              <ActivityIndicator size="small" color={primaryColor} style={{ marginTop: 14 }} />
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Modal: agregar paciente nuevo */}
      <Modal visible={modalAgregarPaciente} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalAgregarPaciente(false)}>
          <Pressable
            style={[
              styles.modalBox,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Agregar paciente nuevo</ThemedText>
              <Pressable
                onPress={() => setModalAgregarPaciente(false)}
                style={({ pressed }) => pressed && { opacity: 0.7 }}
                hitSlop={8}
              >
                <Ionicons name="close" size={22} color={textMuted as string} />
              </Pressable>
            </View>
            <TextInput
              style={[styles.formInputModal, { borderColor: borderSoft, color: textColor as string }]}
              placeholder="DNI *"
              placeholderTextColor={textMuted as string}
              value={nuevoPaciente.dni}
              onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, dni: t }))}
            />
            <TextInput
              style={[styles.formInputModal, { borderColor: borderSoft, color: textColor as string }]}
              placeholder="Nombre completo"
              placeholderTextColor={textMuted as string}
              value={nuevoPaciente.nombre_completo}
              onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, nombre_completo: t }))}
            />
            <TextInput
              style={[styles.formInputModal, { borderColor: borderSoft, color: textColor as string }]}
              placeholder="Cargo (opcional)"
              placeholderTextColor={textMuted as string}
              value={nuevoPaciente.cargo}
              onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, cargo: t }))}
            />
            <TextInput
              style={[styles.formInputModal, { borderColor: borderSoft, color: textColor as string }]}
              placeholder="Área (opcional)"
              placeholderTextColor={textMuted as string}
              value={nuevoPaciente.area}
              onChangeText={(t) => setNuevoPaciente((p) => ({ ...p, area: t }))}
            />
            <View style={styles.modalActions}>
              <Pressable
                style={({ pressed }) => [styles.modalBtnCancel, pressed && { opacity: 0.7 }]}
                onPress={() => setModalAgregarPaciente(false)}
              >
                <ThemedText style={styles.modalBtnCancelText}>Cancelar</ThemedText>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.btnAgregarPaciente,
                  { backgroundColor: primaryColor },
                  pressed && { opacity: 0.85 },
                ]}
                onPress={agregarPacienteNuevo}
              >
                <Ionicons name="add" size={18} color="#fff" />
                <ThemedText style={styles.btnAgregarPacienteText}>Agregar</ThemedText>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: añadir examen (a todos o a un paciente) */}
      <Modal visible={modalAddExamen !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalAddExamen(null)}>
          <Pressable
            style={[
              styles.modalBox,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>
                {modalAddExamen === 'todos'
                  ? 'Añadir examen a todos'
                  : `Añadir examen a ${
                      typeof modalAddExamen === 'number'
                        ? (pacientes[modalAddExamen]?.nombre_completo ?? 'paciente')
                        : 'paciente'
                    }`}
              </ThemedText>
              <Pressable
                onPress={() => setModalAddExamen(null)}
                style={({ pressed }) => pressed && { opacity: 0.7 }}
                hitSlop={8}
              >
                <Ionicons name="close" size={22} color={textMuted as string} />
              </Pressable>
            </View>
            {!pedido?.sede_id ? (
              <ThemedText style={[styles.modalMsg, { color: textMuted }]}>
                No hay sede asociada al pedido.
              </ThemedText>
            ) : (
              <>
                <View
                  style={[
                    styles.searchRowModal,
                    { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                  ]}
                >
                  <TextInput
                    style={[styles.searchInputModal, { color: textColor as string }]}
                    value={queryBusqueda}
                    onChangeText={setQueryBusqueda}
                    placeholder="Escribe al menos 2 letras y busca"
                    placeholderTextColor={textMuted as string}
                    onSubmitEditing={ejecutarBusqueda}
                    returnKeyType="search"
                  />
                  <Pressable
                    style={[styles.searchBtn, { backgroundColor: primaryColor }]}
                    onPress={ejecutarBusqueda}
                    disabled={loadingBusqueda || queryBusqueda.trim().length < 2}
                  >
                    {loadingBusqueda ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Ionicons name="search" size={20} color="#fff" />
                    )}
                  </Pressable>
                </View>
                <ScrollView style={styles.modalExamenesScroll}>
                  {resultadosBusqueda.map((examen) => (
                    <Pressable
                      key={examen.examen_id}
                      style={({ pressed }) => [
                        styles.examenRow,
                        { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() =>
                        agregarExamenLocal(examen.examen_id, examen.nombre_examen, modalAddExamen!)
                      }
                    >
                      <View style={styles.examenInfo}>
                        <ThemedText style={styles.examenNombre} numberOfLines={2}>
                          {examen.nombre_examen}
                        </ThemedText>
                        {examen.precio != null ? (
                          <ThemedText style={[styles.examenMeta, { color: textMuted }]}>
                            S/ {Number(examen.precio).toFixed(2)}
                          </ThemedText>
                        ) : null}
                      </View>
                      <View style={[styles.miniBtnAdd, { backgroundColor: primaryColor }]}>
                        <Ionicons name="add" size={18} color="#fff" />
                      </View>
                    </Pressable>
                  ))}
                  {resultadosBusqueda.length === 0 && !loadingBusqueda ? (
                    <ThemedText style={[styles.emptySearchText, { color: textMuted }]}>
                      {busquedaRealizada && queryBusqueda.trim().length >= 2
                        ? 'No se encontraron exámenes. Intente con otro término.'
                        : 'Escribe al menos 2 letras y presiona el ícono de buscar.'}
                    </ThemedText>
                  ) : null}
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: lista exámenes del paciente */}
      <Modal visible={modalListaExamenesIndex !== null} animationType="fade" transparent>
        <Pressable style={styles.modalOverlay} onPress={() => setModalListaExamenesIndex(null)}>
          <Pressable
            style={[
              styles.modalBox,
              { backgroundColor: cardBackground, borderColor: borderSoft },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {modalListaExamenesIndex !== null &&
              (() => {
                const p = pacientes[modalListaExamenesIndex];
                if (!p) return null;
                const yaAsignados = getExamenesYaAsignados(modalListaExamenesIndex);
                const paraTodos = examenesParaTodos;
                const porPaciente = examenesPorPaciente[modalListaExamenesIndex] ?? [];
                const hayAAgregar = paraTodos.length > 0 || porPaciente.length > 0;
                return (
                  <>
                    <View style={styles.modalHeader}>
                      <ThemedText style={styles.modalTitle} numberOfLines={1}>
                        {p.nombre_completo || 'Sin nombre'}
                      </ThemedText>
                      <Pressable
                        onPress={() => setModalListaExamenesIndex(null)}
                        style={({ pressed }) => pressed && { opacity: 0.7 }}
                        hitSlop={8}
                      >
                        <Ionicons name="close" size={22} color={textMuted as string} />
                      </Pressable>
                    </View>
                    <ScrollView style={styles.modalExamenesScroll}>
                      {yaAsignados.length > 0 ? (
                        <>
                          <ThemedText style={[styles.seccionLabel, { color: textMuted }]}>
                            Ya asignados en el pedido
                          </ThemedText>
                          {yaAsignados.map((e) => (
                            <View
                              key={`asig-${e.examen_id}`}
                              style={[
                                styles.examenRow,
                                {
                                  borderColor: borderSoft,
                                  backgroundColor: surfaceSubtle,
                                  opacity: 0.85,
                                },
                              ]}
                            >
                              <View style={styles.examenInfo}>
                                <ThemedText style={styles.examenNombre}>{e.nombre}</ThemedText>
                              </View>
                              <Ionicons
                                name="lock-closed-outline"
                                size={16}
                                color={textMuted as string}
                              />
                            </View>
                          ))}
                        </>
                      ) : null}
                      {paraTodos.length > 0 ? (
                        <>
                          <ThemedText style={[styles.seccionLabel, { color: primaryColor }]}>
                            A agregar · para todos
                          </ThemedText>
                          {paraTodos.map((e) => (
                            <View
                              key={`todos-${e.examen_id}`}
                              style={[
                                styles.examenRow,
                                { borderColor: primaryColor + '50', backgroundColor: surfaceSubtle },
                              ]}
                            >
                              <View style={styles.examenInfo}>
                                <ThemedText style={styles.examenNombre}>{e.nombre}</ThemedText>
                                <ThemedText style={[styles.examenMeta, { color: textMuted }]}>
                                  x{e.cantidad}
                                </ThemedText>
                              </View>
                              <Pressable
                                style={[styles.iconBtnSmall, { borderColor: '#dc2626' }]}
                                onPress={() => quitarExamenLocal('todos', e.examen_id)}
                              >
                                <Ionicons name="trash-outline" size={16} color="#dc2626" />
                              </Pressable>
                            </View>
                          ))}
                        </>
                      ) : null}
                      {porPaciente.length > 0 ? (
                        <>
                          <ThemedText style={[styles.seccionLabel, { color: primaryColor }]}>
                            A agregar · solo este paciente
                          </ThemedText>
                          {porPaciente.map((e) => (
                            <View
                              key={`pac-${e.examen_id}`}
                              style={[
                                styles.examenRow,
                                { borderColor: primaryColor + '50', backgroundColor: surfaceSubtle },
                              ]}
                            >
                              <View style={styles.examenInfo}>
                                <ThemedText style={styles.examenNombre}>{e.nombre}</ThemedText>
                                <ThemedText style={[styles.examenMeta, { color: textMuted }]}>
                                  x{e.cantidad}
                                </ThemedText>
                              </View>
                              <Pressable
                                style={[styles.iconBtnSmall, { borderColor: '#dc2626' }]}
                                onPress={() =>
                                  quitarExamenLocal(modalListaExamenesIndex, e.examen_id)
                                }
                              >
                                <Ionicons name="trash-outline" size={16} color="#dc2626" />
                              </Pressable>
                            </View>
                          ))}
                        </>
                      ) : null}
                      {yaAsignados.length === 0 && !hayAAgregar ? (
                        <ThemedText style={[styles.emptySearchText, { color: textMuted }]}>
                          Sin exámenes. Use el botón + para agregar.
                        </ThemedText>
                      ) : null}
                    </ScrollView>
                  </>
                );
              })()}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 60,
  },
  loadingText: { fontSize: 14, opacity: 0.8 },

  subtitle: { fontSize: 13, lineHeight: 18 },

  /* Toolbar */
  toolbarCard: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    marginBottom: 14,
    gap: 10,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 2 },
  toolbarActions: { flexDirection: 'row', gap: 8 },
  toolbarBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  toolbarBtnText: { fontSize: 13, fontWeight: '700' },
  aTodosChips: {
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 6,
  },
  aTodosHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  aTodosTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 200,
  },
  chipText: { fontSize: 12, fontWeight: '600', maxWidth: 150 },

  /* List header */
  listSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  listLabel: { fontSize: 14, fontWeight: '700' },
  listLabelMuted: { fontSize: 12 },

  /* Empty */
  empty: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 24,
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
    marginBottom: 14,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  emptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 18 },

  /* Paciente card */
  pacientesList: { gap: 10, marginBottom: 14 },
  pacienteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 16, fontWeight: '800' },
  pacienteInfo: { flex: 1, minWidth: 0 },
  pacienteTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pacienteNombre: { fontSize: 15, fontWeight: '700', flex: 1, minWidth: 0 },
  newBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  newBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  pacienteMeta: { fontSize: 12, marginTop: 2 },
  examCountRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  examCount: { fontSize: 12, fontWeight: '700' },
  pacienteActions: { flexDirection: 'row', gap: 6 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iconBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  iconBadgeText: { fontSize: 10, fontWeight: '800', color: '#fff' },

  /* Mensaje */
  mensajeCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  sectionTitleText: { fontSize: 14, fontWeight: '700' },
  sectionTitleHint: { fontSize: 12, marginLeft: 'auto' },
  mensajeInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 70,
    textAlignVertical: 'top',
  },

  /* Footer */
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  footerInfo: { flex: 1 },
  footerLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  footerValue: { fontSize: 22, fontWeight: '800', marginTop: 2 },
  btnEnviar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  btnDisabled: { opacity: 0.5 },
  btnEnviarText: { color: '#fff', fontWeight: '700', fontSize: 15 },

  /* Modal common */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    borderRadius: 16,
    padding: 20,
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    borderWidth: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 8,
  },
  modalTitle: { fontSize: 17, fontWeight: '700', flex: 1, minWidth: 0 },
  modalMsg: { fontSize: 14, paddingVertical: 16 },
  modalActions: { flexDirection: 'row', gap: 12, marginTop: 4, justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 12, paddingHorizontal: 18 },
  modalBtnCancelText: { fontSize: 14, fontWeight: '600', opacity: 0.8 },
  formInputModal: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: 10,
  },
  btnAgregarPaciente: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
  },
  btnAgregarPacienteText: { color: '#fff', fontWeight: '700', fontSize: 14 },

  searchRowModal: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
    gap: 8,
  },
  searchInputModal: { flex: 1, fontSize: 15, paddingVertical: 12 },
  searchBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalExamenesScroll: { maxHeight: 360 },
  examenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
    gap: 10,
  },
  examenInfo: { flex: 1, minWidth: 0 },
  examenNombre: { fontSize: 14, fontWeight: '600' },
  examenMeta: { fontSize: 12, marginTop: 2 },
  miniBtnAdd: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnSmall: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySearchText: { fontSize: 14, textAlign: 'center', paddingVertical: 20 },
  seccionLabel: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 8, marginBottom: 8 },

  /* Success */
  successBox: {
    borderRadius: 16,
    padding: 28,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    borderWidth: 1,
  },
  successTitle: { fontSize: 19, fontWeight: '700', marginTop: 12 },
  successMessage: { fontSize: 14, textAlign: 'center', marginTop: 6, paddingHorizontal: 8, lineHeight: 19 },
});
