import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { useSolicitudesAgregar } from '@/hooks/useSolicitudesAgregar';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import type { PedidoEmpleado } from '@/hooks/usePedidos';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { AgregarExamenPerfilModal } from '@/components/solicitudes/AgregarExamenPerfilModal';
import type { PickerSelection } from '@/components/items/PerfilExamenPicker';
import {
  tieneCotizacionPrincipalAprobada,
  MSG_SIN_PRINCIPAL_APROBADA,
} from '@/lib/cotizacionPrincipal';
import { labelTipoEmo, nombreExamenLegible } from '@/lib/items';
import {
  buildSnapshotComplementariaDesdeSolicitudLocal,
  derivarPacientesExamenesSolicitudDesdeSnapshot,
} from '@/lib/nuevoPedidoSnapshot';
import { cargarSnapshotCombinadoCotizacionesAprobadas } from '@/lib/cargarSnapshotCombinadoPedido';

type PacienteItem =
  | { type: 'existing'; id: number; dni: string; nombre_completo: string; cargo?: string; area?: string }
  | { type: 'new'; dni: string; nombre_completo: string; cargo?: string; area?: string };

type ExamenLocal = {
  examen_id: number;
  nombre: string;
  cantidad: number;
  perfil_origen_id?: number;
  perfil_origen_nombre?: string;
  perfil_origen_tipo_emo?: string;
};

type PacienteConExamenes = {
  id: number;
  dni: string;
  nombre_completo: string;
  emo_tipo?: string | null;
  emo_perfil_id?: number | null;
  perfiles_aplicados?: Array<{
    emo_perfil_id: number;
    perfil_nombre: string;
    emo_tipo?: string | null;
  }>;
  examenes: { examen_id: number; nombre: string }[];
};

type PerfilAsignadoChip = {
  key: string;
  nombre: string;
  tipo_emo?: string | null;
  pendiente?: boolean;
};

function perfilesUnicosDeExamenes(examenes: ExamenLocal[]): PerfilAsignadoChip[] {
  const map = new Map<string, PerfilAsignadoChip>();
  for (const e of examenes) {
    if (!e.perfil_origen_id) continue;
    const k = `${e.perfil_origen_id}:${(e.perfil_origen_tipo_emo ?? '').toUpperCase()}`;
    if (!map.has(k)) {
      map.set(k, {
        key: k,
        nombre: (e.perfil_origen_nombre ?? 'Perfil').trim(),
        tipo_emo: e.perfil_origen_tipo_emo ?? null,
        pendiente: true,
      });
    }
  }
  return Array.from(map.values());
}

function PacientePerfilChips({
  perfiles,
  primaryColor,
  textColor,
  textMuted,
  surfaceSubtle,
}: {
  perfiles: PerfilAsignadoChip[];
  primaryColor: string;
  textColor: string;
  textMuted: string;
  surfaceSubtle: string;
}) {
  if (perfiles.length === 0) return null;
  return (
    <View style={styles.pacientePerfilesRow}>
      {perfiles.map((pr) => (
        <View
          key={pr.key}
          style={[
            styles.pacientePerfilChip,
            pr.pendiente
              ? { borderColor: primaryColor + '55', backgroundColor: primaryColor + '12' }
              : {
                  borderColor: (textMuted as string) + '40',
                  backgroundColor: surfaceSubtle,
                },
          ]}
        >
          <ThemedText
            style={[styles.pacientePerfilNombre, { color: textColor }]}
            numberOfLines={1}
          >
            {pr.nombre}
          </ThemedText>
          {pr.tipo_emo ? (
            <ThemedText style={[styles.pacientePerfilTipo, { color: primaryColor }]}>
              {labelTipoEmo(pr.tipo_emo)}
            </ThemedText>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function ExamenOrigenTags({
  examen,
  primaryColor,
  textMuted,
}: {
  examen: ExamenLocal;
  primaryColor: string;
  textMuted: string;
}) {
  const tienePerfil = Boolean(examen.perfil_origen_nombre?.trim());
  const tipoEmo = examen.perfil_origen_tipo_emo?.trim();

  return (
    <View style={styles.examenTagsRow}>
      {tienePerfil ? (
        <View
          style={[
            styles.examenTag,
            { borderColor: primaryColor + '40', backgroundColor: primaryColor + '10' },
          ]}
        >
          <ThemedText
            style={[styles.examenTagPerfil, { color: primaryColor }]}
            numberOfLines={1}
          >
            {examen.perfil_origen_nombre}
          </ThemedText>
        </View>
      ) : (
        <View style={[styles.examenTag, styles.examenTagAdicional]}>
          <ThemedText style={styles.examenTagAdicionalText}>Adicional</ThemedText>
        </View>
      )}
      {tipoEmo ? (
        <View
          style={[
            styles.examenTag,
            { borderColor: primaryColor + '40', backgroundColor: primaryColor + '08' },
          ]}
        >
          <ThemedText style={[styles.examenTagTipo, { color: primaryColor }]}>
            {labelTipoEmo(tipoEmo)}
          </ThemedText>
        </View>
      ) : null}
      <ThemedText style={[styles.examenCantidad, { color: textMuted }]}>x{examen.cantidad}</ThemedText>
    </View>
  );
}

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
  const { crear } = useSolicitudesAgregar();
  const { obtenerExamenesPorTipo } = useEmoPerfiles();

  const [pedido, setPedido] = useState<{
    sede_id: number;
    empresa_id?: number;
    total_empleados?: number;
    pacientes?: PedidoEmpleado[];
  } | null>(null);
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
  const [principalAprobada, setPrincipalAprobada] = useState(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [modalAddExamen, setModalAddExamen] = useState<'todos' | number | null>(null);

  const [modalListaExamenesIndex, setModalListaExamenesIndex] = useState<number | null>(null);
  const [modalAgregarPaciente, setModalAgregarPaciente] = useState(false);

  useEffect(() => {
    if (!pedidoId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    obtenerPedido(pedidoId)
      .then(async (data) => {
        if (cancelled) return;
        const d = data as any;
        const pacientesPedido: PedidoEmpleado[] = d.pacientes ?? [];
        const cotizaciones = d.cotizaciones ?? [];

        setPedido({
          sede_id: d.sede_id,
          empresa_id: d.empresa_id,
          total_empleados: d.total_empleados,
          pacientes: pacientesPedido,
        });
        setPrincipalAprobada(tieneCotizacionPrincipalAprobada(cotizaciones));

        const snapshotCombinado = await cargarSnapshotCombinadoCotizacionesAprobadas({
          pedidoId,
          empresa_id: d.empresa_id ?? null,
          sede_id: d.sede_id ?? null,
          cotizaciones,
        });

        if (cancelled) return;

        if (snapshotCombinado && pacientesPedido.length > 0) {
          setPacientesExamenesApi(
            derivarPacientesExamenesSolicitudDesdeSnapshot(snapshotCombinado, pacientesPedido)
          );
        } else {
          const token = await storage.getToken();
          const res = token
            ? await api.request<{ pacientes: PacienteConExamenes[] }>(
                `/api/pedidos/${pedidoId}/pacientes-examenes`,
                { token }
              )
            : { pacientes: [] };
          if (!cancelled) setPacientesExamenesApi(res.pacientes ?? []);
        }

        const existing: PacienteItem[] = pacientesPedido.map((p: PedidoEmpleado) => ({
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

  const agregarExamenLocal = useCallback(
    (
      examen_id: number,
      nombre: string,
      para: 'todos' | number,
      meta?: Pick<
        ExamenLocal,
        'perfil_origen_id' | 'perfil_origen_nombre' | 'perfil_origen_tipo_emo'
      >
    ) => {
      const item: ExamenLocal = { examen_id, nombre, cantidad: 1, ...meta };
      if (para === 'todos') {
        setExamenesParaTodos((prev) => {
          const i = prev.findIndex((e) => e.examen_id === examen_id);
          if (i >= 0) {
            return prev.map((e, j) =>
              j === i
                ? {
                    ...e,
                    cantidad: e.cantidad + 1,
                    perfil_origen_id: e.perfil_origen_id ?? meta?.perfil_origen_id,
                    perfil_origen_nombre: e.perfil_origen_nombre ?? meta?.perfil_origen_nombre,
                    perfil_origen_tipo_emo:
                      e.perfil_origen_tipo_emo ?? meta?.perfil_origen_tipo_emo,
                  }
                : e
            );
          }
          return [...prev, item];
        });
      } else {
        setExamenesPorPaciente((prev) => {
          const list = prev[para] ?? [];
          const i = list.findIndex((e) => e.examen_id === examen_id);
          const newList =
            i >= 0
              ? list.map((e, j) =>
                  j === i
                    ? {
                        ...e,
                        cantidad: e.cantidad + 1,
                        perfil_origen_id: e.perfil_origen_id ?? meta?.perfil_origen_id,
                        perfil_origen_nombre: e.perfil_origen_nombre ?? meta?.perfil_origen_nombre,
                        perfil_origen_tipo_emo:
                          e.perfil_origen_tipo_emo ?? meta?.perfil_origen_tipo_emo,
                      }
                    : e
                )
              : [...list, item];
          return { ...prev, [para]: newList };
        });
      }
    },
    []
  );

  const handleModalSelect = useCallback(
    async (sel: PickerSelection) => {
      if (modalAddExamen === null) return;
      const dest = modalAddExamen;
      if (sel.tipo_item === 'EXAMEN') {
        agregarExamenLocal(sel.examen_id, sel.nombre, dest);
        return;
      }
      const examenes = await obtenerExamenesPorTipo(sel.perfil_id, sel.tipo_emo);
      if (examenes.length === 0) {
        Alert.alert('Perfil vacío', 'Este perfil no tiene exámenes configurados.');
        return;
      }
      for (const ex of examenes) {
        const nombre = nombreExamenLegible({ examen_nombre: ex.nombre_examen }, ex.examen_id);
        agregarExamenLocal(ex.examen_id, nombre, dest, {
          perfil_origen_id: sel.perfil_id,
          perfil_origen_nombre: sel.nombre,
          perfil_origen_tipo_emo: sel.tipo_emo,
        });
      }
    },
    [modalAddExamen, agregarExamenLocal, obtenerExamenesPorTipo]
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
      {
        type: 'new',
        dni,
        nombre_completo: nombre || 'Sin nombre',
        cargo: nuevoPaciente.cargo.trim() || undefined,
        area: nuevoPaciente.area.trim() || undefined,
      },
      ...prev,
    ]);
    setExamenesPorPaciente((prev) => {
      const next: Record<number, ExamenLocal[]> = {};
      Object.entries(prev).forEach(([k, list]) => {
        next[Number(k) + 1] = list;
      });
      return next;
    });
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
        'Agregue al menos un examen (para todos o por trabajador).'
      );
      return;
    }
    if (hayPacientesNuevos && !todosLosNuevosConAlMenosUnExamen) {
      Alert.alert(
        'Datos incompletos',
        'Cada trabajador nuevo debe tener al menos un examen. Use "Añadir a todos" o agregue exámenes a cada uno.'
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
      perfil_origen_id?: number;
      perfil_origen_nombre?: string;
      perfil_origen_tipo_emo?: string;
    }> = [];
    const pushExamen = (e: ExamenLocal, paciente_index?: number) => {
      const row: (typeof examenesPayload)[number] = {
        examen_id: e.examen_id,
        cantidad: e.cantidad,
      };
      if (paciente_index != null) row.paciente_index = paciente_index;
      if (e.perfil_origen_id != null) row.perfil_origen_id = e.perfil_origen_id;
      if (e.perfil_origen_nombre) row.perfil_origen_nombre = e.perfil_origen_nombre;
      if (e.perfil_origen_tipo_emo) row.perfil_origen_tipo_emo = e.perfil_origen_tipo_emo;
      examenesPayload.push(row);
    };
    examenesParaTodos.forEach((e) => pushExamen(e));
    pacientes.forEach((_, idx) => {
      (examenesPorPaciente[idx] ?? []).forEach((e) => pushExamen(e, idx));
    });
    setEnviando(true);
    setEnviadoOk(false);
    try {
      const wizardSnapshot = pedido
        ? buildSnapshotComplementariaDesdeSolicitudLocal({
            pedido_id: pedidoId,
            empresa_id: pedido.empresa_id ?? null,
            sede_id: pedido.sede_id ?? null,
            pacientes,
            examenesParaTodos,
            examenesPorPaciente,
            pacientesPedidoTodos: pacientesExamenesApi.map((p) => ({
              dni: p.dni,
              nombre_completo: p.nombre_completo,
              cargo: null,
              area: null,
            })),
          })
        : null;
      await crear({
        pedido_id: pedidoId,
        mensaje_cliente: mensajeCliente.trim() || undefined,
        pacientes: pacientesPayload,
        examenes: examenesPayload,
        wizard_snapshot: wizardSnapshot ?? undefined,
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
    pedido,
    pacientesExamenesApi,
    crear,
    router,
  ]);

  const pacientesFiltrados = useMemo(() => {
    const q = filtroNombre.trim().toLowerCase();
    const filtered = pacientes.filter((p) => {
      if (!q) return true;
      return (
        (p.nombre_completo || '').toLowerCase().includes(q) ||
        (p.dni || '').toLowerCase().includes(q)
      );
    });
    const nuevos = filtered.filter((p) => p.type === 'new');
    const existentes = filtered.filter((p) => p.type !== 'new');
    return [...nuevos, ...existentes];
  }, [pacientes, filtroNombre]);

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

  const resumenPacientes = useMemo(() => {
    return pacientes.map((p, idx) => {
      const examenesAgregar = [
        ...examenesParaTodos,
        ...(examenesPorPaciente[idx] ?? []),
      ];
      const perfilesAgregar = perfilesUnicosDeExamenes(examenesAgregar);
      const adicionalesAgregar = examenesAgregar.filter((e) => !e.perfil_origen_id).length;

      let perfilesPedido: PerfilAsignadoChip[] = [];
      if (p.type === 'existing') {
        const apiP = pacientesExamenesApi.find((x) => x.id === p.id);
        perfilesPedido = (apiP?.perfiles_aplicados ?? []).map((pr) => ({
          key: `ped-${pr.emo_perfil_id}-${pr.emo_tipo ?? ''}`,
          nombre: (pr.perfil_nombre ?? 'Perfil').trim(),
          tipo_emo: pr.emo_tipo ?? null,
          pendiente: false,
        }));
        if (perfilesPedido.length === 0 && apiP?.emo_tipo) {
          perfilesPedido = [
            {
              key: `ped-emo-${apiP.emo_tipo}`,
              nombre: 'Perfil asignado',
              tipo_emo: apiP.emo_tipo,
              pendiente: false,
            },
          ];
        }
      }

      return { perfilesPedido, perfilesAgregar, adicionalesAgregar };
    });
  }, [pacientes, pacientesExamenesApi, examenesParaTodos, examenesPorPaciente]);

  const puedeEnviar = tieneAlMenosUnExamen && todosLosNuevosConAlMenosUnExamen;

  const pacientesNuevosCount = pacientes.filter((p) => p.type === 'new').length;
  const perfilesAAgregarUnicos = useMemo(() => {
    const set = new Set<string>();
    const acumular = (list: ExamenLocal[]) => {
      for (const e of list) {
        if (!e.perfil_origen_id) continue;
        set.add(`${e.perfil_origen_id}:${(e.perfil_origen_tipo_emo ?? '').toUpperCase()}`);
      }
    };
    acumular(examenesParaTodos);
    Object.values(examenesPorPaciente).forEach(acumular);
    return set.size;
  }, [examenesParaTodos, examenesPorPaciente]);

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

  if (!principalAprobada) {
    return (
      <TuSaludScreenShell title="Solicitar exámenes" onBack={() => router.back()}>
        <View style={styles.blockedWrap}>
          <View
            style={[
              styles.blockedBox,
              { borderColor: '#f59e0b40', backgroundColor: cardBackground },
            ]}
          >
            <View style={[styles.blockedIconWrap, { backgroundColor: '#f59e0b18' }]}>
              <Ionicons name="lock-closed" size={28} color="#b45309" />
            </View>
            <ThemedText style={[styles.blockedTitle, { color: textColor }]}>
              Cotización principal pendiente
            </ThemedText>
            <ThemedText style={[styles.blockedText, { color: textMuted }]}>
              {MSG_SIN_PRINCIPAL_APROBADA}
            </ThemedText>
          </View>
        </View>
      </TuSaludScreenShell>
    );
  }

  const headerSubtitle = (
    <View style={styles.headerPillsRow}>
      <View style={styles.headerPill}>
        <Ionicons name="people-outline" size={13} color="#ffffffee" />
        <ThemedText style={styles.headerPillValue} lightColor="#fff" darkColor="#fff">
          {pedido.total_empleados ?? pacientes.filter((p) => p.type === 'existing').length}
        </ThemedText>
        <ThemedText style={styles.headerPillLabel} lightColor="#ffffffcc" darkColor="#ffffffcc">
          en el pedido
        </ThemedText>
      </View>
      {pacientesNuevosCount > 0 ? (
        <View style={[styles.headerPill, { backgroundColor: '#f59e0b88' }]}>
          <Ionicons name="person-add-outline" size={13} color="#fff" />
          <ThemedText style={styles.headerPillValue} lightColor="#fff" darkColor="#fff">
            {pacientesNuevosCount}
          </ThemedText>
          <ThemedText style={styles.headerPillLabel} lightColor="#ffffffdd" darkColor="#ffffffdd">
            nuevo{pacientesNuevosCount !== 1 ? 's' : ''}
          </ThemedText>
        </View>
      ) : null}
      <View style={styles.headerPill}>
        <Ionicons name="flask-outline" size={13} color="#ffffffee" />
        <ThemedText style={styles.headerPillValue} lightColor="#fff" darkColor="#fff">
          {totalExamenesACrear}
        </ThemedText>
        <ThemedText style={styles.headerPillLabel} lightColor="#ffffffcc" darkColor="#ffffffcc">
          a solicitar
        </ThemedText>
      </View>
    </View>
  );

  const footer = (
    <View style={[styles.footer, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
      <View style={[styles.footerAccent, { backgroundColor: primaryColor }]} />
      <View style={styles.footerInfo}>
        <ThemedText style={[styles.footerLabel, { color: textMuted }]}>
          Exámenes a solicitar
        </ThemedText>
        <View style={styles.footerValueRow}>
          <ThemedText style={[styles.footerValue, { color: primaryColor }]}>
            {totalExamenesACrear}
          </ThemedText>
          {perfilesAAgregarUnicos > 0 ? (
            <ThemedText style={[styles.footerValueSub, { color: textMuted }]}>
              · {perfilesAAgregarUnicos} perfil{perfilesAAgregarUnicos !== 1 ? 'es' : ''}
            </ThemedText>
          ) : null}
        </View>
      </View>
      <Pressable
        style={({ pressed }) => [
          styles.btnEnviar,
          { backgroundColor: primaryColor },
          (enviando || !puedeEnviar) && styles.btnDisabled,
          pressed && !enviando && { opacity: 0.92, transform: [{ scale: 0.98 }] },
        ]}
        onPress={handleEnviar}
        disabled={enviando || !puedeEnviar}
      >
        {enviando ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Ionicons name="send" size={18} color="#fff" />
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
        {/* Acciones rápidas */}
        <View
          style={[
            styles.toolbarCard,
            { backgroundColor: cardBackground, borderColor: borderSoft },
          ]}
        >
          <View style={styles.sectionTitleRow}>
            <View style={[styles.sectionTitleIcon, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons name="flash-outline" size={15} color={primaryColor} />
            </View>
            <ThemedText style={[styles.sectionTitleText, { color: textColor }]}>
              Acciones rápidas
            </ThemedText>
          </View>
          <View style={styles.toolbarActions}>
            <Pressable
              style={({ pressed }) => [
                styles.toolbarBtn,
                { borderColor: primaryColor + '40', backgroundColor: primaryColor + '0c' },
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => setModalAddExamen('todos')}
            >
              <View style={[styles.toolbarBtnIcon, { backgroundColor: primaryColor + '18' }]}>
                <Ionicons name="duplicate-outline" size={16} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.toolbarBtnText, { color: primaryColor }]} numberOfLines={1}>
                  Examen / perfil a todos
                </ThemedText>
                <ThemedText style={[styles.toolbarBtnSub, { color: textMuted }]} numberOfLines={1}>
                  Aplica a cada trabajador
                </ThemedText>
              </View>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.toolbarBtn,
                { borderColor: '#f59e0b50', backgroundColor: '#f59e0b0c' },
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => setModalAgregarPaciente(true)}
            >
              <View style={[styles.toolbarBtnIcon, { backgroundColor: '#f59e0b22' }]}>
                <Ionicons name="person-add-outline" size={16} color="#b45309" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.toolbarBtnText, { color: '#b45309' }]} numberOfLines={1}>
                  Nuevo trabajador
                </ThemedText>
                <ThemedText style={[styles.toolbarBtnSub, { color: textMuted }]} numberOfLines={1}>
                  No estaba en el pedido
                </ThemedText>
              </View>
            </Pressable>
          </View>
        </View>

        {/* Exámenes "para todos" — tarjeta destacada cuando hay items */}
        {examenesParaTodos.length > 0 ? (
          <View
            style={[
              styles.paraTodosCard,
              { backgroundColor: primaryColor + '08', borderColor: primaryColor + '40' },
            ]}
          >
            <View style={styles.sectionTitleRow}>
              <View style={[styles.sectionTitleIcon, { backgroundColor: primaryColor + '22' }]}>
                <Ionicons name="layers-outline" size={15} color={primaryColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText style={[styles.sectionTitleText, { color: primaryColor }]}>
                  Para todos los trabajadores
                </ThemedText>
                <ThemedText style={[styles.toolbarBtnSub, { color: textMuted }]}>
                  {examenesParaTodos.length} examen{examenesParaTodos.length !== 1 ? 'es' : ''} se solicitarán a cada trabajador
                </ThemedText>
              </View>
            </View>
            <View style={styles.chipsWrap}>
              {examenesParaTodos.map((e) => (
                <View
                  key={`todos-${e.examen_id}`}
                  style={[
                    styles.chip,
                    {
                      borderColor: primaryColor + '50',
                      backgroundColor: cardBackground,
                    },
                  ]}
                >
                  <View style={styles.chipBody}>
                    <ThemedText style={[styles.chipText, { color: textColor }]} numberOfLines={1}>
                      {e.nombre}
                    </ThemedText>
                    <ExamenOrigenTags
                      examen={e}
                      primaryColor={primaryColor}
                      textMuted={textMuted as string}
                    />
                  </View>
                  <TouchableOpacity
                    onPress={() => quitarExamenLocal('todos', e.examen_id)}
                    hitSlop={6}
                    style={styles.chipCloseBtn}
                  >
                    <Ionicons name="close" size={14} color="#dc2626" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* Buscador de pacientes */}
        <View
          style={[
            styles.searchRow,
            {
              borderColor: borderSoft,
              backgroundColor: cardBackground,
            },
          ]}
        >
          <Ionicons name="search" size={18} color={textMuted as string} />
          <TextInput
            style={[styles.searchInput, { color: textColor as string }]}
            placeholder="Buscar trabajador por nombre o DNI"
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

        {/* Lista de pacientes */}
        <View style={styles.listSectionHeader}>
          <View style={styles.sectionTitleRow}>
            <View style={[styles.sectionTitleIcon, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons name="people-outline" size={15} color={primaryColor} />
            </View>
            <ThemedText style={[styles.sectionTitleText, { color: textColor }]}>
              Trabajadores
            </ThemedText>
            <View style={[styles.sectionCountChip, { backgroundColor: primaryColor + '15' }]}>
              <ThemedText style={[styles.sectionCountText, { color: primaryColor }]}>
                {pacientes.length}
              </ThemedText>
            </View>
          </View>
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
            <ThemedText style={styles.emptyTitle}>Sin trabajadores</ThemedText>
            <ThemedText style={[styles.emptyDesc, { color: textMuted }]}>
              Use "Nuevo trabajador" para añadir uno, o continúe sólo con exámenes para los del pedido.
            </ThemedText>
          </View>
        ) : (
          <View style={styles.pacientesList}>
            {pacientesFiltrados.map((p) => {
              const globalIdx = pacientes.findIndex((x) => x === p);
              const countAgregar = getCountAAgregarParaPaciente(globalIdx);
              const resumen = resumenPacientes[globalIdx];
              const isNew = p.type === 'new';
              return (
                <View
                  key={p.type === 'existing' ? p.id : `new-${p.dni}-${globalIdx}`}
                  style={[
                    styles.pacienteCard,
                    {
                      backgroundColor: cardBackground,
                      borderColor: countAgregar > 0 ? primaryColor + '40' : borderSoft,
                      borderLeftColor: isNew ? '#f59e0b' : primaryColor,
                    },
                  ]}
                >
                  <View style={styles.pacienteHeaderRow}>
                    <View
                      style={[
                        styles.avatar,
                        {
                          backgroundColor: isNew ? '#fef3c7' : primaryColor + '15',
                          borderColor: isNew ? '#f59e0b40' : primaryColor + '30',
                        },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.avatarText,
                          { color: isNew ? '#b45309' : primaryColor },
                        ]}
                      >
                        {(p.nombre_completo || 'P').charAt(0).toUpperCase()}
                      </ThemedText>
                    </View>
                    <View style={styles.pacienteInfo}>
                      <View style={styles.pacienteTopRow}>
                        <ThemedText style={[styles.pacienteNombre, { color: textColor }]} numberOfLines={1}>
                          {p.nombre_completo || 'Sin nombre'}
                        </ThemedText>
                        {isNew ? (
                          <View style={[styles.newBadge, { backgroundColor: '#f59e0b' }]}>
                            <Ionicons name="sparkles-outline" size={10} color="#fff" />
                            <ThemedText style={styles.newBadgeText}>Nuevo</ThemedText>
                          </View>
                        ) : null}
                      </View>
                      <ThemedText style={[styles.pacienteMeta, { color: textMuted }]} numberOfLines={1}>
                        DNI {p.dni}
                        {p.cargo || p.area ? `  ·  ${[p.cargo, p.area].filter(Boolean).join(' · ')}` : ''}
                      </ThemedText>
                    </View>
                    {countAgregar > 0 ? (
                      <View style={[styles.countPill, { backgroundColor: primaryColor }]}>
                        <Ionicons name="add" size={12} color="#fff" />
                        <ThemedText style={styles.countPillText}>{countAgregar}</ThemedText>
                      </View>
                    ) : null}
                  </View>

                  {(resumen?.perfilesPedido.length ||
                    resumen?.perfilesAgregar.length ||
                    resumen?.adicionalesAgregar) ? (
                    <View
                      style={[
                        styles.pacienteResumen,
                        { borderTopColor: borderSoft },
                      ]}
                    >
                      {resumen?.perfilesPedido.length ? (
                        <View style={styles.pacientePerfilesBlock}>
                          <ThemedText style={[styles.pacientePerfilesLabel, { color: textMuted }]}>
                            Perfiles asignados
                          </ThemedText>
                          <PacientePerfilChips
                            perfiles={resumen.perfilesPedido}
                            primaryColor={primaryColor}
                            textColor={textColor as string}
                            textMuted={textMuted as string}
                            surfaceSubtle={surfaceSubtle as string}
                          />
                        </View>
                      ) : null}
                      {resumen?.perfilesAgregar.length || resumen?.adicionalesAgregar ? (
                        <View style={styles.pacientePerfilesBlock}>
                          <View style={styles.aAgregarLabelRow}>
                            <Ionicons name="add-circle" size={12} color={primaryColor} />
                            <ThemedText style={[styles.pacientePerfilesLabel, { color: primaryColor }]}>
                              A agregar
                            </ThemedText>
                          </View>
                          {resumen.perfilesAgregar.length > 0 ? (
                            <PacientePerfilChips
                              perfiles={resumen.perfilesAgregar}
                              primaryColor={primaryColor}
                              textColor={textColor as string}
                              textMuted={textMuted as string}
                              surfaceSubtle={surfaceSubtle as string}
                            />
                          ) : null}
                          {resumen.adicionalesAgregar > 0 ? (
                            <View style={styles.pacientePerfilesRow}>
                              <View style={[styles.pacienteAdicionalChip, styles.examenTagAdicional]}>
                                <ThemedText style={styles.examenTagAdicionalText}>
                                  {resumen.adicionalesAgregar} adicional
                                  {resumen.adicionalesAgregar !== 1 ? 'es' : ''}
                                </ThemedText>
                              </View>
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  <View style={[styles.pacienteActionsRow, { borderTopColor: borderSoft }]}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.actionBtnFull,
                        { borderColor: primaryColor + '50', backgroundColor: primaryColor + '0c' },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() => setModalAddExamen(globalIdx)}
                      accessibilityLabel="Agregar examen o perfil"
                    >
                      <Ionicons name="add-circle-outline" size={16} color={primaryColor} />
                      <ThemedText style={[styles.actionBtnText, { color: primaryColor }]}>
                        Agregar
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.actionBtnFull,
                        { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                        pressed && { opacity: 0.85 },
                      ]}
                      onPress={() => setModalListaExamenesIndex(globalIdx)}
                      accessibilityLabel="Ver exámenes"
                    >
                      <Ionicons name="list-outline" size={16} color={textColor as string} />
                      <ThemedText style={[styles.actionBtnText, { color: textColor }]}>
                        Ver detalle
                      </ThemedText>
                      {countAgregar > 0 ? (
                        <View style={[styles.actionBadge, { backgroundColor: primaryColor }]}>
                          <ThemedText style={styles.actionBadgeText}>{countAgregar}</ThemedText>
                        </View>
                      ) : null}
                    </Pressable>
                    {isNew ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.iconBtn,
                          { borderColor: '#fecaca', backgroundColor: '#fef2f2' },
                          pressed && { opacity: 0.8 },
                        ]}
                        onPress={() => eliminarPaciente(globalIdx)}
                        accessibilityLabel="Eliminar trabajador"
                      >
                        <Ionicons name="trash-outline" size={16} color="#dc2626" />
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
            <View style={[styles.sectionTitleIcon, { backgroundColor: primaryColor + '15' }]}>
              <Ionicons name="chatbubble-ellipses-outline" size={15} color={primaryColor} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={[styles.sectionTitleText, { color: textColor }]}>
                Mensaje al vendedor
              </ThemedText>
              <ThemedText style={[styles.toolbarBtnSub, { color: textMuted }]}>
                Opcional · contexto para revisar más rápido
              </ThemedText>
            </View>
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
              <ThemedText style={styles.modalTitle}>Agregar trabajador nuevo</ThemedText>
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

      <AgregarExamenPerfilModal
        visible={modalAddExamen !== null}
        onClose={() => setModalAddExamen(null)}
        sedeId={pedido?.sede_id ?? null}
        empresaId={pedido?.empresa_id ?? null}
        numPacientes={pedido?.total_empleados ?? pacientes.length}
        title={
          modalAddExamen === 'todos'
            ? 'Añadir examen o perfil a todos'
            : typeof modalAddExamen === 'number'
              ? `Añadir a ${pacientes[modalAddExamen]?.nombre_completo ?? 'trabajador'}`
              : 'Agregar examen / perfil'
        }
        onSelect={handleModalSelect}
      />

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
                                <ExamenOrigenTags
                                  examen={e}
                                  primaryColor={primaryColor}
                                  textMuted={textMuted as string}
                                />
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
                            A agregar · solo este trabajador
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
                                <ExamenOrigenTags
                                  examen={e}
                                  primaryColor={primaryColor}
                                  textMuted={textMuted as string}
                                />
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
  blockedWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    minHeight: 320,
  },
  blockedBox: {
    padding: 24,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: 12,
    maxWidth: 440,
    width: '100%',
    alignItems: 'center',
  },
  blockedIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  blockedTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  blockedText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },

  subtitle: { fontSize: 13, lineHeight: 18 },

  /* Header pills */
  headerPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingBottom: 2,
  },
  headerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: '#ffffff22',
  },
  headerPillValue: { fontSize: 13, fontWeight: '800' },
  headerPillLabel: { fontSize: 11.5, fontWeight: '600' },

  /* Toolbar */
  toolbarCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    marginBottom: 12,
    gap: 12,
  },
  paraTodosCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    marginBottom: 12,
    gap: 12,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 2 },
  toolbarActions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  toolbarBtn: {
    flex: 1,
    minWidth: 160,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  toolbarBtnIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbarBtnText: { fontSize: 13.5, fontWeight: '800' },
  toolbarBtnSub: { fontSize: 11, marginTop: 2, fontWeight: '500' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: 280,
  },
  chipBody: { flex: 1, minWidth: 0, gap: 4 },
  chipText: { fontSize: 12.5, fontWeight: '700' },
  chipCloseBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fef2f2',
  },

  /* Section header */
  sectionTitleIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCountChip: {
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
  },
  sectionCountText: { fontSize: 12, fontWeight: '800' },

  /* List header */
  listSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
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
  pacientesList: { gap: 12, marginBottom: 14 },
  pacienteCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    gap: 12,
  },
  pacienteHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  avatarText: { fontSize: 17, fontWeight: '800' },
  pacienteInfo: { flex: 1, minWidth: 0 },
  pacienteTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pacienteNombre: { fontSize: 15, fontWeight: '700', flex: 1, minWidth: 0 },
  newBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  newBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  pacienteMeta: { fontSize: 12, marginTop: 3 },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    minWidth: 32,
    justifyContent: 'center',
  },
  countPillText: { color: '#fff', fontSize: 12, fontWeight: '800' },

  pacienteResumen: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 10,
  },
  pacientePerfilesBlock: { gap: 5 },
  aAgregarLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pacientePerfilesLabel: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  pacientePerfilesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pacientePerfilChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
    maxWidth: '100%',
    gap: 1,
  },
  pacientePerfilNombre: { fontSize: 11.5, fontWeight: '700' },
  pacientePerfilTipo: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  pacienteAdicionalChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },

  pacienteActionsRow: {
    flexDirection: 'row',
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 10,
  },
  actionBtnFull: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    minWidth: 90,
  },
  actionBtnText: { fontSize: 13, fontWeight: '700' },
  actionBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    marginLeft: 2,
  },
  actionBadgeText: { fontSize: 10.5, fontWeight: '800', color: '#fff' },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    flexShrink: 0,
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
    gap: 10,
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
    paddingVertical: 14,
    borderTopWidth: 1,
    position: 'relative',
  },
  footerAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
  },
  footerInfo: { flex: 1 },
  footerLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  footerValueRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 2 },
  footerValue: { fontSize: 24, fontWeight: '800', lineHeight: 26 },
  footerValueSub: { fontSize: 12, fontWeight: '700', marginBottom: 3 },
  btnEnviar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 20,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  btnDisabled: { opacity: 0.5 },
  btnEnviarText: { color: '#fff', fontWeight: '800', fontSize: 14.5, letterSpacing: 0.2 },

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
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4, justifyContent: 'flex-end', flexWrap: 'wrap' },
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
  examenInfo: { flex: 1, minWidth: 0, gap: 6 },
  examenNombre: { fontSize: 14, fontWeight: '600' },
  examenTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  examenTag: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 3,
    paddingHorizontal: 8,
    maxWidth: '100%',
  },
  examenTagPerfil: { fontSize: 10, fontWeight: '700' },
  examenTagTipo: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  examenTagAdicional: {
    borderColor: '#f59e0b55',
    backgroundColor: '#fff7ed',
  },
  examenTagAdicionalText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ea580c',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  examenCantidad: { fontSize: 11, fontWeight: '700' },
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
