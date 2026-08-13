import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useUser } from '@/contexts/UserContext';

/**
 * Pantalla de trabajadores (y seguimiento de exámenes para staff) de un pedido.
 *
 * - Cliente: ve personas, perfiles y % de avance (sin detalle de cada examen).
 * - Manager / Vendedor: ven y editan el estado de cada examen por paciente
 *   (Completado / Ausente / No realizado / Pospuesto) y pueden agregar un motivo.
 *
 * Cuando hay exámenes en estado AUSENTE o NO_REALIZADO se muestra un banner
 * que lleva a `/ajustes-pedido` para que el manager decida si genera una
 * cotización complementaria negativa.
 */

type EstadoExamen = 'PENDIENTE' | 'COMPLETADO' | 'AUSENTE' | 'NO_REALIZADO' | 'POSPUESTO';

type ExamenItem = {
  examen_id: number;
  nombre: string;
  estado: EstadoExamen;
  completado: boolean;
  motivo: string | null;
  fecha_estado: string | null;
  fecha_completado: string | null;
  fuente_actualizacion?: 'MANUAL' | 'API_EXTERNA' | 'SISTEMA';
};

type PerfilAplicado = {
  emo_perfil_id: number;
  perfil_nombre: string;
  emo_tipo?: string | null;
};

type PacienteItem = {
  id: number;
  dni: string;
  nombre_completo: string;
  cargo?: string | null;
  area?: string | null;
  emo_tipo?: string | null;
  emo_perfil_id?: number | null;
  perfiles_aplicados?: PerfilAplicado[];
  examenes: ExamenItem[];
  examenes_completados?: number;
  examenes_ausentes?: number;
  examenes_no_realizados?: number;
  examenes_pospuestos?: number;
  examenes_pendientes?: number;
  examenes_total?: number;
};

type Resumen = {
  total_pacientes: number;
  total_examenes_asignados: number;
  total_examenes_completados: number;
  total_examenes_ausentes?: number;
  total_examenes_no_realizados?: number;
  total_examenes_pospuestos?: number;
  total_examenes_pendientes?: number;
};

type ApiResponse = {
  numero_pedido: string;
  pacientes: PacienteItem[];
  resumen?: Resumen;
};

const ESTADOS: { id: EstadoExamen; label: string; color: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'COMPLETADO', label: 'Realizado', color: '#16a34a', icon: 'checkmark-circle' },
  { id: 'AUSENTE', label: 'Ausente', color: '#dc2626', icon: 'close-circle' },
  { id: 'NO_REALIZADO', label: 'No realizado', color: '#f97316', icon: 'remove-circle' },
  { id: 'POSPUESTO', label: 'Pospuesto', color: '#7c3aed', icon: 'time' },
  { id: 'PENDIENTE', label: 'Pendiente', color: '#64748b', icon: 'ellipse-outline' },
];

const estadoMeta = (e: EstadoExamen) => ESTADOS.find((x) => x.id === e) ?? ESTADOS[4];

const ETIQUETA_TIPO_EMO: Record<string, string> = {
  PREOC: 'Preocupacional',
  ANUAL: 'Anual',
  RETIRO: 'Retiro',
  VISITA: 'Por visita',
};

function showAlert(title: string, message: string) {
  if (Platform.OS === 'web') {
    // eslint-disable-next-line no-alert
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

/**
 * Recalcula los contadores agregados de un paciente a partir de su lista de
 * exámenes. Evita tener que refetch toda la pantalla cuando solo cambió un
 * examen — mantenemos los totales (pendientes, completados, ausentes, …)
 * consistentes con lo que el backend devolvería.
 */
function recalcContadoresPaciente(p: PacienteItem): PacienteItem {
  const stats = p.examenes.reduce(
    (acc, e) => {
      acc.total += 1;
      switch (e.estado) {
        case 'COMPLETADO':
          acc.completados += 1;
          break;
        case 'AUSENTE':
          acc.ausentes += 1;
          break;
        case 'NO_REALIZADO':
          acc.no_realizados += 1;
          break;
        case 'POSPUESTO':
          acc.pospuestos += 1;
          break;
        case 'PENDIENTE':
        default:
          acc.pendientes += 1;
      }
      return acc;
    },
    { total: 0, completados: 0, ausentes: 0, no_realizados: 0, pospuestos: 0, pendientes: 0 }
  );
  return {
    ...p,
    examenes_total: stats.total,
    examenes_completados: stats.completados,
    examenes_ausentes: stats.ausentes,
    examenes_no_realizados: stats.no_realizados,
    examenes_pospuestos: stats.pospuestos,
    examenes_pendientes: stats.pendientes,
  };
}

/**
 * Recalcula el resumen global (la card de arriba con barra de progreso)
 * sumando los contadores de todos los pacientes locales. Igual que arriba,
 * evita el round-trip al backend.
 */
function recalcResumen(pacientes: PacienteItem[], total_pacientes: number): Resumen {
  return pacientes.reduce<Resumen>(
    (acc, p) => {
      acc.total_examenes_asignados += p.examenes_total ?? p.examenes.length;
      acc.total_examenes_completados += p.examenes_completados ?? 0;
      acc.total_examenes_ausentes = (acc.total_examenes_ausentes ?? 0) + (p.examenes_ausentes ?? 0);
      acc.total_examenes_no_realizados =
        (acc.total_examenes_no_realizados ?? 0) + (p.examenes_no_realizados ?? 0);
      acc.total_examenes_pospuestos =
        (acc.total_examenes_pospuestos ?? 0) + (p.examenes_pospuestos ?? 0);
      acc.total_examenes_pendientes =
        (acc.total_examenes_pendientes ?? 0) + (p.examenes_pendientes ?? 0);
      return acc;
    },
    {
      total_pacientes,
      total_examenes_asignados: 0,
      total_examenes_completados: 0,
      total_examenes_ausentes: 0,
      total_examenes_no_realizados: 0,
      total_examenes_pospuestos: 0,
      total_examenes_pendientes: 0,
    }
  );
}

export default function PacientesExamenesPedidoScreen() {
  const params = useLocalSearchParams<{ id?: string; pedido_id?: string }>();
  const router = useRouter();
  const { isManager, isVendedor } = useUser();
  const puedeEditar = isManager || isVendedor;

  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const borderSoft = useThemeColor({ light: '#e5e7eb', dark: '#27313b' }, 'border');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const surfaceSubtle = useThemeColor({ light: '#f8fafc', dark: '#101820' }, 'cardBackground');

  const idRaw = params.id ?? params.pedido_id;
  const idStr = Array.isArray(idRaw) ? idRaw[0] : idRaw;
  const pedidoId = idStr != null && idStr !== '' ? parseInt(String(idStr), 10) : null;
  const pedidoIdValid =
    Number.isInteger(pedidoId) && (pedidoId as number) > 0 ? (pedidoId as number) : null;

  const [numeroPedido, setNumeroPedido] = useState('');
  const [pacientes, setPacientes] = useState<PacienteItem[]>([]);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const [pacientesExamenesExpanded, setPacientesExamenesExpanded] = useState<Set<number>>(() => new Set());
  const listaExamenesAbiertaPorBusquedaRef = useRef(false);

  /** Estado del modal de edición (manager/vendedor). */
  const [editando, setEditando] = useState<{
    paciente: PacienteItem;
    examen: ExamenItem;
  } | null>(null);
  const [motivoBorrador, setMotivoBorrador] = useState('');
  const [guardando, setGuardando] = useState(false);

  /**
   * Estado del modal de confirmación de "marcar paciente ausente".
   * Reemplaza al `Alert.alert` nativo para tener un popup consistente con
   * el resto de la app (mismo look en web y en mobile).
   */
  const [confirmAusente, setConfirmAusente] = useState<PacienteItem | null>(null);
  const [marcandoAusente, setMarcandoAusente] = useState(false);

  const toggleExamenesPaciente = useCallback((pacienteDbId: number) => {
    setPacientesExamenesExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(pacienteDbId)) next.delete(pacienteDbId);
      else next.add(pacienteDbId);
      return next;
    });
  }, []);

  const cargarDatos = useCallback(async () => {
    if (!pedidoIdValid) return;
    setLoading(true);
    setError(null);
    try {
      const token = await storage.getToken();
      if (!token) {
        setError('Debes iniciar sesión');
        return;
      }
      const data = await api.request<ApiResponse>(
        `/api/pedidos/${pedidoIdValid}/pacientes-examenes`,
        { token }
      );
      setNumeroPedido(data.numero_pedido ?? '');
      setPacientes(Array.isArray(data.pacientes) ? data.pacientes : []);
      setResumen(data.resumen ?? null);
      setPacientesExamenesExpanded(new Set());
    } catch (err: any) {
      setError(err?.message ?? 'Error al cargar');
    } finally {
      setLoading(false);
    }
  }, [pedidoIdValid]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  const filtrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    if (!q) return pacientes;
    return pacientes.filter(
      (p) =>
        (p.nombre_completo ?? '').toLowerCase().includes(q) ||
        (p.dni ?? '').toLowerCase().includes(q) ||
        (p.cargo ?? '').toLowerCase().includes(q) ||
        (p.area ?? '').toLowerCase().includes(q)
    );
  }, [pacientes, buscar]);

  useEffect(() => {
    // El cliente no ve la lista de exámenes; no tiene sentido abrirla por búsqueda.
    if (!puedeEditar) return;
    const q = buscar.trim().length > 0;
    if (!q) {
      listaExamenesAbiertaPorBusquedaRef.current = false;
      return;
    }
    if (filtrados.length === 1 && !listaExamenesAbiertaPorBusquedaRef.current) {
      const only = filtrados[0];
      listaExamenesAbiertaPorBusquedaRef.current = true;
      setPacientesExamenesExpanded(new Set([only.id]));
      return;
    }
    if (filtrados.length !== 1) {
      listaExamenesAbiertaPorBusquedaRef.current = false;
    }
  }, [buscar, filtrados, puedeEditar]);

  const irADetallePedido = useCallback(() => {
    if (!pedidoIdValid) return;
    router.push({
      pathname: '/detalle-pedido',
      params: { id: String(pedidoIdValid) },
    } as Href);
  }, [router, pedidoIdValid]);

  const handleVolver = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    if (pedidoIdValid) {
      router.replace({
        pathname: '/detalle-pedido',
        params: { id: String(pedidoIdValid) },
      } as Href);
      return;
    }
    router.replace('/(tabs)/cliente-pacientes' as Href);
  }, [router, pedidoIdValid]);

  // ----------- Acciones de tracking -----------

  const aplicarEstadoExamen = useCallback(
    async (pacienteId: number, examenId: number, estado: EstadoExamen, motivo: string | null) => {
      const token = await storage.getToken();
      if (!token) return;
      await api.request(`/api/pacientes/${pacienteId}/examen`, {
        method: 'PUT',
        token,
        body: { examen_id: examenId, estado, motivo: motivo || undefined },
      });
    },
    []
  );

  const aplicarEstadoMasivo = useCallback(
    async (pacienteId: number, estado: EstadoExamen, motivo: string | null) => {
      const token = await storage.getToken();
      if (!token) return;
      await api.request(`/api/pacientes/${pacienteId}/estado-masivo`, {
        method: 'POST',
        token,
        body: { estado, motivo: motivo || undefined },
      });
    },
    []
  );

  const abrirEdicion = useCallback((paciente: PacienteItem, examen: ExamenItem) => {
    setEditando({ paciente, examen });
    setMotivoBorrador(examen.motivo ?? '');
  }, []);

  const cerrarEdicion = useCallback(() => {
    if (guardando) return;
    setEditando(null);
    setMotivoBorrador('');
  }, [guardando]);

  /**
   * Cambia el estado de UN examen aplicando un optimistic update.
   *
   * Estrategia:
   *   1. Snapshot del paciente actual por si la API falla y hay que revertir.
   *   2. Mutación local inmediata (UI responde al instante).
   *   3. Llamada al backend en background.
   *   4. Si falla → rollback al snapshot + mensaje de error.
   *   5. Si ok → recalculamos contadores y resumen (sin tocar BD).
   *
   * Nada de `cargarDatos()` post-acción. Eso era lo que causaba el "flicker
   * de toda la pantalla" cada vez que se cambiaba un estado.
   */
  const guardarEstado = useCallback(
    async (nuevoEstado: EstadoExamen) => {
      if (!editando) return;
      const { paciente, examen } = editando;
      const motivoFinal = motivoBorrador.trim() || null;
      const motivoApi = motivoFinal === null ? undefined : motivoFinal;
      const snapshotExamen: ExamenItem = { ...examen };

      setPacientes((prev) => {
        const next = prev.map((p) => {
          if (p.id !== paciente.id) return p;
          const examenesActualizados = p.examenes.map((e) =>
            e.examen_id === examen.examen_id
              ? {
                  ...e,
                  estado: nuevoEstado,
                  completado: nuevoEstado === 'COMPLETADO',
                  motivo: motivoFinal,
                  fecha_estado: new Date().toISOString(),
                  fuente_actualizacion: 'MANUAL' as const,
                }
              : e
          );
          return recalcContadoresPaciente({ ...p, examenes: examenesActualizados });
        });
        setResumen((prevResumen) =>
          prevResumen ? recalcResumen(next, prevResumen.total_pacientes) : prevResumen
        );
        return next;
      });
      setEditando(null);
      setMotivoBorrador('');
      setGuardando(true);

      try {
        await aplicarEstadoExamen(paciente.id, examen.examen_id, nuevoEstado, motivoApi ?? null);
      } catch (err: any) {
        setPacientes((prev) => {
          const next = prev.map((p) => {
            if (p.id !== paciente.id) return p;
            const examenesRollback = p.examenes.map((e) =>
              e.examen_id === examen.examen_id ? snapshotExamen : e
            );
            return recalcContadoresPaciente({ ...p, examenes: examenesRollback });
          });
          setResumen((prevResumen) =>
            prevResumen ? recalcResumen(next, prevResumen.total_pacientes) : prevResumen
          );
          return next;
        });
        showAlert('Error', err?.message ?? 'No se pudo guardar. Intenta de nuevo.');
      } finally {
        setGuardando(false);
      }
    },
    [editando, motivoBorrador, aplicarEstadoExamen]
  );

  /**
   * Confirma el marcado masivo del modal. Misma estrategia que arriba:
   * snapshot → mutación local → backend → reconcile/rollback.
   * El backend solo afecta exámenes PENDIENTE; replicamos esa regla local.
   */
  const confirmarMarcarAusente = useCallback(async () => {
    const paciente = confirmAusente;
    if (!paciente) return;
    const snapshotPaciente: PacienteItem = {
      ...paciente,
      examenes: paciente.examenes.map((e) => ({ ...e })),
    };

    setPacientes((prev) => {
      const next = prev.map((p) => {
        if (p.id !== paciente.id) return p;
        const examenesActualizados = p.examenes.map((e) =>
          e.estado === 'PENDIENTE'
            ? {
                ...e,
                estado: 'AUSENTE' as const,
                completado: false,
                motivo: 'Trabajador no se presentó',
                fecha_estado: new Date().toISOString(),
                fuente_actualizacion: 'MANUAL' as const,
              }
            : e
        );
        return recalcContadoresPaciente({ ...p, examenes: examenesActualizados });
      });
      setResumen((prevResumen) =>
        prevResumen ? recalcResumen(next, prevResumen.total_pacientes) : prevResumen
      );
      return next;
    });
    setMarcandoAusente(true);
    setConfirmAusente(null);
    try {
      await aplicarEstadoMasivo(paciente.id, 'AUSENTE', 'Trabajador no se presentó');
    } catch (err: any) {
      setPacientes((prev) => {
        const next = prev.map((p) => (p.id === paciente.id ? snapshotPaciente : p));
        setResumen((prevResumen) =>
          prevResumen ? recalcResumen(next, prevResumen.total_pacientes) : prevResumen
        );
        return next;
      });
      showAlert('Error', err?.message ?? 'No se pudo actualizar.');
    } finally {
      setMarcandoAusente(false);
    }
  }, [confirmAusente, aplicarEstadoMasivo]);

  /** Solo abre el popup; la mutación queda en `confirmarMarcarAusente`. */
  const marcarPacienteAusente = useCallback((paciente: PacienteItem) => {
    setConfirmAusente(paciente);
  }, []);

  const screenTitle = puedeEditar ? 'Trabajadores y exámenes' : 'Trabajadores';

  if (!pedidoIdValid) {
    return (
      <TuSaludScreenShell title={screenTitle} onBack={handleVolver}>
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.errMsg}>Pedido no válido</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  const progresoPct =
    resumen && resumen.total_examenes_asignados > 0
      ? Math.round((100 * resumen.total_examenes_completados) / resumen.total_examenes_asignados)
      : 0;

  const totalNoRealizados =
    (resumen?.total_examenes_ausentes ?? 0) + (resumen?.total_examenes_no_realizados ?? 0);
  const totalPendientes =
    resumen?.total_examenes_pendientes ??
    Math.max(
      0,
      (resumen?.total_examenes_asignados ?? 0) -
        (resumen?.total_examenes_completados ?? 0) -
        totalNoRealizados -
        (resumen?.total_examenes_pospuestos ?? 0)
    );
  const totalTrabajadores = resumen?.total_pacientes ?? pacientes.length;
  const conPerfil = pacientes.filter((p) => (p.perfiles_aplicados?.length ?? 0) > 0).length;

  const headerSubtitle =
    numeroPedido && pedidoIdValid ? (
      <TouchableOpacity
        style={styles.subtitleRow}
        onPress={irADetallePedido}
        activeOpacity={0.7}
        accessibilityLabel="Ver detalle del pedido"
      >
        <Ionicons name="document-text-outline" size={14} color={primaryColor} />
        <ThemedText
          style={[styles.subtitleText, { color: primaryColor, textDecorationLine: 'underline' }]}
          numberOfLines={1}
        >
          {numeroPedido}
        </ThemedText>
        <Ionicons name="open-outline" size={12} color={primaryColor} />
      </TouchableOpacity>
    ) : numeroPedido ? (
      <View style={styles.subtitleRow}>
        <Ionicons name="document-text-outline" size={14} color={primaryColor} />
        <ThemedText style={[styles.subtitleText, { color: primaryColor }]} numberOfLines={1}>
          {numeroPedido}
        </ThemedText>
      </View>
    ) : null;

  if (loading) {
    return (
      <TuSaludScreenShell title={screenTitle} onBack={handleVolver} headerSubtitle={headerSubtitle}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={primaryColor} />
          <ThemedText style={styles.loadingText}>Cargando información…</ThemedText>
        </View>
      </TuSaludScreenShell>
    );
  }

  if (error) {
    return (
      <TuSaludScreenShell title={screenTitle} onBack={handleVolver} headerSubtitle={headerSubtitle}>
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color="#dc2626" />
          <ThemedText style={styles.errMsg}>{error}</ThemedText>
          <TouchableOpacity style={[styles.retryBtn, { borderColor: primaryColor }]} onPress={cargarDatos}>
            <ThemedText style={[styles.retryText, { color: primaryColor }]}>Reintentar</ThemedText>
          </TouchableOpacity>
        </View>
      </TuSaludScreenShell>
    );
  }

  return (
    <TuSaludScreenShell title={screenTitle} onBack={handleVolver} headerSubtitle={headerSubtitle}>
      {/* HERO: cliente ve % de avance (sin detalle de exámenes); staff ve seguimiento completo */}
      {!puedeEditar ? (
        <View style={[styles.card, styles.heroCliente, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <View style={[styles.heroClienteGlow, { backgroundColor: primaryColor + '12' }]} />
          <View style={styles.progressHeader}>
            <View style={[styles.progressIconWrap, { backgroundColor: primaryColor + '18' }]}>
              <Ionicons name="trending-up" size={22} color={primaryColor} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={styles.progressTitle}>Avance del pedido</ThemedText>
              <ThemedText style={[styles.progressSub, { color: textMuted }]}>
                {resumen && resumen.total_examenes_asignados > 0
                  ? `${resumen.total_examenes_completados} de ${resumen.total_examenes_asignados} exámenes completados`
                  : 'Aún no hay exámenes asignados a este pedido'}
              </ThemedText>
            </View>
            <View
              style={[
                styles.progressPct,
                {
                  backgroundColor:
                    progresoPct >= 100 ? '#16a34a18' : primaryColor + '15',
                },
              ]}
            >
              <ThemedText
                style={[
                  styles.progressPctText,
                  { color: progresoPct >= 100 ? '#16a34a' : primaryColor },
                ]}
              >
                {progresoPct}%
              </ThemedText>
            </View>
          </View>
          {resumen && resumen.total_examenes_asignados > 0 ? (
            <View style={[styles.progressBarTrack, { backgroundColor: primaryColor + '20' }]}>
              <View
                style={[
                  styles.progressBarFill,
                  {
                    width: `${progresoPct}%`,
                    backgroundColor: progresoPct >= 100 ? '#16a34a' : primaryColor,
                  },
                ]}
              />
            </View>
          ) : null}
          <View style={styles.statsRow}>
            <StatChip
              icon="person-outline"
              value={String(totalTrabajadores)}
              label="Personas"
              color={primaryColor}
              surface={surfaceSubtle}
              border={borderSoft}
              muted={textMuted}
            />
            <StatChip
              icon="layers-outline"
              value={String(conPerfil)}
              label="Con perfil"
              color="#0d9488"
              surface={surfaceSubtle}
              border={borderSoft}
              muted={textMuted}
            />
            {resumen && resumen.total_examenes_asignados > 0 ? (
              <StatChip
                icon="checkmark-circle-outline"
                value={`${progresoPct}%`}
                label="Completado"
                color="#16a34a"
                surface={surfaceSubtle}
                border={borderSoft}
                muted={textMuted}
              />
            ) : null}
          </View>
        </View>
      ) : resumen && resumen.total_examenes_asignados > 0 ? (
        <View style={[styles.card, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
          <View style={styles.progressHeader}>
            <View style={[styles.progressIconWrap, { backgroundColor: primaryColor + '18' }]}>
              <Ionicons name="trending-up" size={20} color={primaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.progressTitle}>Progreso del pedido</ThemedText>
              <ThemedText style={[styles.progressSub, { color: textMuted }]}>
                {resumen.total_examenes_completados} de {resumen.total_examenes_asignados} exámenes realizados
              </ThemedText>
            </View>
            <View style={[styles.progressPct, { backgroundColor: primaryColor + '15' }]}>
              <ThemedText style={[styles.progressPctText, { color: primaryColor }]}>{progresoPct}%</ThemedText>
            </View>
          </View>
          <View style={[styles.progressBarTrack, { backgroundColor: primaryColor + '20' }]}>
            <View style={[styles.progressBarFill, { width: `${progresoPct}%`, backgroundColor: primaryColor }]} />
          </View>
          <View style={styles.statsRow}>
            <StatChip icon="people-outline" value={String(resumen.total_pacientes)} label="Trabajadores" color={primaryColor} surface={surfaceSubtle} border={borderSoft} muted={textMuted} />
            <StatChip icon="checkmark-circle-outline" value={String(resumen.total_examenes_completados)} label="Realizados" color="#16a34a" surface={surfaceSubtle} border={borderSoft} muted={textMuted} />
            <StatChip icon="hourglass-outline" value={String(totalPendientes)} label="Pendientes" color="#f59e0b" surface={surfaceSubtle} border={borderSoft} muted={textMuted} />
            {totalNoRealizados > 0 ? (
              <StatChip icon="close-circle-outline" value={String(totalNoRealizados)} label="No realizados" color="#dc2626" surface={surfaceSubtle} border={borderSoft} muted={textMuted} />
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Ajuste de cotización por exámenes no realizados */}
      {puedeEditar && totalNoRealizados > 0 ? (
        <View style={[styles.ajusteCard, { backgroundColor: cardBackground, borderColor: '#f9731655' }]}>
          <View style={styles.ajusteCardHeader}>
            <View style={[styles.ajusteCardIcon, { backgroundColor: '#f9731618' }]}>
              <Ionicons name="calculator-outline" size={20} color="#ea580c" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={styles.ajusteCardTitle}>
                {totalNoRealizados} examen{totalNoRealizados === 1 ? '' : 'es'} sin realizar
              </ThemedText>
              <ThemedText style={[styles.ajusteCardSub, { color: textMuted }]}>
                Puede generar una cotización complementaria negativa con el monto a descontar.
              </ThemedText>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.ajusteCardBtn, { backgroundColor: primaryColor }]}
            onPress={() =>
              router.push({
                pathname: '/ajustes-pedido' as Href,
                params: { id: String(pedidoIdValid) },
              } as Href)
            }
            activeOpacity={0.85}
          >
            <Ionicons name="document-text-outline" size={18} color="#fff" />
            <ThemedText style={styles.ajusteCardBtnText}>Actualizar cotización</ThemedText>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Buscador */}
      <View style={[styles.searchRow, { backgroundColor: cardBackground, borderColor: borderSoft }]}>
        <Ionicons name="search" size={18} color={textMuted as string} />
        <TextInput
          style={[styles.searchInput, { color: textColor as string }]}
          placeholder={
            puedeEditar
              ? 'Buscar por nombre, DNI, cargo o área…'
              : 'Buscar persona por nombre, DNI, cargo o área…'
          }
          placeholderTextColor={textMuted as string}
          value={buscar}
          onChangeText={setBuscar}
          autoCapitalize="none"
        />
        {buscar.length > 0 ? (
          <TouchableOpacity onPress={() => setBuscar('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={textMuted as string} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Lista de pacientes */}
      {filtrados.length === 0 ? (
        <View style={[styles.empty, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
          <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '15' }]}>
            <Ionicons name="people-outline" size={32} color={primaryColor} />
          </View>
          <ThemedText style={styles.emptyTitle}>
            {pacientes.length === 0 ? 'Sin trabajadores en este pedido' : 'Ningún resultado'}
          </ThemedText>
          <ThemedText style={[styles.emptyDesc, { color: textMuted }]}>
            {pacientes.length === 0 ? 'Aún no hay empleados indicados en este pedido.' : 'Pruebe otro término de búsqueda.'}
          </ThemedText>
        </View>
      ) : (
        <View style={styles.pacientesList}>
          {filtrados.map((p, idx) => {
            const perfiles = p.perfiles_aplicados ?? [];
            const tienePerfil = perfiles.length > 0;
            const inicial = (p.nombre_completo || 'P').charAt(0).toUpperCase();

            if (!puedeEditar) {
              const total =
                p.examenes_total ?? (Array.isArray(p.examenes) ? p.examenes.length : 0);
              const completados =
                p.examenes_completados ??
                (Array.isArray(p.examenes)
                  ? p.examenes.filter((e) => e.estado === 'COMPLETADO').length
                  : 0);
              const pctPersona = total > 0 ? Math.round((100 * completados) / total) : 0;
              const personaCompleta = total > 0 && completados === total;
              const acentoColor = personaCompleta ? '#16a34a' : primaryColor;

              return (
                <View
                  key={p.id}
                  style={[
                    styles.personaCard,
                    {
                      backgroundColor: cardBackground,
                      borderColor: borderSoft,
                    },
                  ]}
                >
                  <View style={[styles.personaAccent, { backgroundColor: acentoColor }]} />
                  <View style={styles.personaBody}>
                    <View style={styles.personaTop}>
                      <View style={[styles.personaAvatar, { backgroundColor: acentoColor + '16' }]}>
                        <ThemedText style={[styles.personaAvatarLetter, { color: acentoColor }]}>
                          {inicial}
                        </ThemedText>
                        <View style={[styles.personaAvatarBadge, { backgroundColor: acentoColor }]}>
                          <Ionicons
                            name={personaCompleta ? 'checkmark' : 'person'}
                            size={9}
                            color="#fff"
                          />
                        </View>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <ThemedText style={[styles.personaIndex, { color: textMuted }]}>
                          Persona {String(idx + 1).padStart(2, '0')}
                        </ThemedText>
                        <ThemedText style={styles.personaNombre} numberOfLines={2}>
                          {p.nombre_completo || 'Sin nombre'}
                        </ThemedText>
                        <View style={styles.pacienteMetaRow}>
                          {p.dni ? (
                            <ThemedText style={[styles.pacienteMeta, { color: textMuted }]}>
                              DNI {p.dni}
                            </ThemedText>
                          ) : null}
                          {p.cargo || p.area ? (
                            <ThemedText style={[styles.pacienteMeta, { color: textMuted }]} numberOfLines={1}>
                              {p.dni ? '  ·  ' : ''}
                              {[p.cargo, p.area].filter(Boolean).join(' · ')}
                            </ThemedText>
                          ) : null}
                        </View>
                      </View>
                      {total > 0 ? (
                        <View
                          style={[
                            styles.badge,
                            {
                              backgroundColor: personaCompleta ? '#16a34a' : primaryColor + '18',
                            },
                          ]}
                        >
                          <ThemedText
                            style={[
                              styles.badgeText,
                              { color: personaCompleta ? '#fff' : primaryColor },
                            ]}
                          >
                            {pctPersona}%
                          </ThemedText>
                        </View>
                      ) : null}
                    </View>

                    {total > 0 ? (
                      <View style={styles.personaAvanceBlock}>
                        <View style={styles.personaAvanceLabels}>
                          <ThemedText style={[styles.personaAvanceLabel, { color: textMuted }]}>
                            Avance de exámenes
                          </ThemedText>
                          <ThemedText
                            style={[
                              styles.personaAvancePct,
                              { color: personaCompleta ? '#16a34a' : primaryColor },
                            ]}
                          >
                            {completados}/{total}
                          </ThemedText>
                        </View>
                        <View style={[styles.miniBarTrack, { backgroundColor: borderSoft, marginBottom: 0 }]}>
                          <View
                            style={[
                              styles.miniBarFill,
                              {
                                width: `${pctPersona}%`,
                                backgroundColor: personaCompleta ? '#16a34a' : primaryColor,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.personaPerfilesBox,
                        {
                          backgroundColor: surfaceSubtle,
                          borderColor: borderSoft,
                        },
                      ]}
                    >
                      <View style={styles.personaPerfilesHead}>
                        <Ionicons name="layers-outline" size={14} color={primaryColor} />
                        <ThemedText style={[styles.personaPerfilesLabel, { color: textMuted }]}>
                          {tienePerfil
                            ? perfiles.length === 1
                              ? 'Perfil asignado'
                              : `${perfiles.length} perfiles asignados`
                            : 'Sin perfil asignado'}
                        </ThemedText>
                      </View>
                      {tienePerfil ? (
                        <View style={styles.perfilesRow}>
                          {perfiles.map((perfil) => {
                            const tipoLabel = perfil.emo_tipo
                              ? ETIQUETA_TIPO_EMO[perfil.emo_tipo] ?? perfil.emo_tipo
                              : null;
                            return (
                              <View
                                key={`${p.id}-${perfil.emo_perfil_id}`}
                                style={[
                                  styles.perfilChipCliente,
                                  { backgroundColor: primaryColor + '12', borderColor: primaryColor + '28' },
                                ]}
                              >
                                <ThemedText
                                  style={[styles.perfilChipTextCliente, { color: primaryColor }]}
                                  numberOfLines={1}
                                >
                                  {perfil.perfil_nombre || `Perfil #${perfil.emo_perfil_id}`}
                                </ThemedText>
                                {tipoLabel ? (
                                  <View style={[styles.perfilTipoPill, { backgroundColor: primaryColor }]}>
                                    <ThemedText style={styles.perfilTipoPillText}>{tipoLabel}</ThemedText>
                                  </View>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      ) : (
                        <ThemedText style={[styles.personaSinPerfil, { color: textMuted }]}>
                          El perfil EMO se confirmará con su proveedor de salud.
                        </ThemedText>
                      )}
                    </View>
                  </View>
                </View>
              );
            }

            const total = p.examenes_total ?? p.examenes?.length ?? 0;
            const completados =
              p.examenes_completados ??
              (Array.isArray(p.examenes) ? p.examenes.filter((e) => e.estado === 'COMPLETADO').length : 0);
            const completo = total > 0 && completados === total;
            const pct = total > 0 ? Math.round((100 * completados) / total) : 0;
            const tienePendientes =
              (p.examenes_pendientes ?? p.examenes.filter((e) => e.estado === 'PENDIENTE').length) > 0;

            return (
              <View
                key={p.id}
                style={[
                  styles.pacienteCard,
                  {
                    backgroundColor: cardBackground,
                    borderColor: borderSoft,
                    borderLeftColor: completo ? '#16a34a' : primaryColor,
                  },
                ]}
              >
                <View style={styles.pacienteHeader}>
                  <View style={[styles.avatar, { backgroundColor: primaryColor + '18' }]}>
                    <ThemedText style={[styles.avatarText, { color: primaryColor }]}>
                      {inicial}
                    </ThemedText>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={styles.pacienteNombre} numberOfLines={1}>
                      {p.nombre_completo || 'Sin nombre'}
                    </ThemedText>
                    <View style={styles.pacienteMetaRow}>
                      {p.dni ? (
                        <ThemedText style={[styles.pacienteMeta, { color: textMuted }]}>DNI {p.dni}</ThemedText>
                      ) : null}
                      {p.cargo || p.area ? (
                        <ThemedText style={[styles.pacienteMeta, { color: textMuted }]} numberOfLines={1}>
                          {p.dni ? '·  ' : ''}
                          {[p.cargo, p.area].filter(Boolean).join(' · ')}
                        </ThemedText>
                      ) : null}
                    </View>
                    {tienePerfil ? (
                      <View style={styles.perfilesRow}>
                        {perfiles.map((perfil) => {
                          const tipoLabel = perfil.emo_tipo
                            ? ETIQUETA_TIPO_EMO[perfil.emo_tipo] ?? perfil.emo_tipo
                            : null;
                          return (
                            <View
                              key={`${p.id}-${perfil.emo_perfil_id}`}
                              style={[
                                styles.perfilChip,
                                { backgroundColor: primaryColor + '14', borderColor: primaryColor + '35' },
                              ]}
                            >
                              <Ionicons name="layers-outline" size={11} color={primaryColor} />
                              <ThemedText style={[styles.perfilChipText, { color: primaryColor }]} numberOfLines={1}>
                                {perfil.perfil_nombre || `Perfil #${perfil.emo_perfil_id}`}
                                {tipoLabel ? ` · ${tipoLabel}` : ''}
                              </ThemedText>
                            </View>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                  {total > 0 ? (
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: completo ? '#16a34a' : primaryColor + '20' },
                      ]}
                    >
                      <ThemedText style={[styles.badgeText, { color: completo ? '#fff' : primaryColor }]}>
                        {completados}/{total}
                      </ThemedText>
                    </View>
                  ) : null}
                </View>

                {total > 0 ? (
                  <View style={[styles.miniBarTrack, { backgroundColor: borderSoft }]}>
                    <View
                      style={[
                        styles.miniBarFill,
                        {
                          width: `${pct}%`,
                          backgroundColor: completo ? '#16a34a' : primaryColor,
                        },
                      ]}
                    />
                  </View>
                ) : null}

                {tienePendientes ? (
                  <TouchableOpacity
                    onPress={() => marcarPacienteAusente(p)}
                    style={[styles.btnPacienteAusente, { borderColor: '#dc2626' }]}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="person-remove" size={14} color="#dc2626" />
                    <ThemedText style={[styles.btnPacienteAusenteText, { color: '#dc2626' }]}>
                      Marcar trabajador ausente
                    </ThemedText>
                  </TouchableOpacity>
                ) : null}

                <View style={styles.examenesBlock}>
                  {total > 0 ? (
                    <>
                      <TouchableOpacity
                        style={[
                          styles.examenesToggleRow,
                          { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                        ]}
                        onPress={() => toggleExamenesPaciente(p.id)}
                        activeOpacity={0.76}
                      >
                        <View style={styles.examenesToggleTextCol}>
                          <ThemedText style={[styles.examenesToggleTitle, { color: primaryColor }]}>
                            Exámenes ({p.examenes?.length ?? total})
                          </ThemedText>
                          <ThemedText style={[styles.examenesToggleSub, { color: textMuted }]}>
                            {completados}/{total} realizados —{' '}
                            {pacientesExamenesExpanded.has(p.id)
                              ? 'Pulse para ocultar'
                              : 'Pulse para ver el detalle'}
                          </ThemedText>
                        </View>
                        <Ionicons
                          name={pacientesExamenesExpanded.has(p.id) ? 'chevron-up' : 'chevron-down'}
                          size={22}
                          color={primaryColor}
                        />
                      </TouchableOpacity>
                      {pacientesExamenesExpanded.has(p.id) &&
                      Array.isArray(p.examenes) &&
                      p.examenes.length > 0 ? (
                        <View style={styles.examenesListaDesplegable}>
                          {p.examenes.map((e, i) => {
                            const meta = estadoMeta(e.estado);
                            const filaContent = (
                              <>
                                <Ionicons name={meta.icon} size={18} color={meta.color} />
                                <View style={{ flex: 1, minWidth: 0 }}>
                                  <ThemedText style={styles.examenNombre} numberOfLines={2}>
                                    {e.nombre ?? `Examen ${e.examen_id}`}
                                  </ThemedText>
                                  {e.motivo ? (
                                    <ThemedText
                                      style={[styles.examenMotivo, { color: textMuted }]}
                                      numberOfLines={2}
                                    >
                                      {e.motivo}
                                    </ThemedText>
                                  ) : null}
                                </View>
                                <View style={[styles.estadoPill, { backgroundColor: meta.color + '20' }]}>
                                  <ThemedText style={[styles.estadoPillText, { color: meta.color }]}>
                                    {meta.label}
                                  </ThemedText>
                                </View>
                                <Ionicons name="pencil" size={14} color={textMuted as string} />
                              </>
                            );
                            return (
                              <TouchableOpacity
                                key={`${e.examen_id}-${i}`}
                                style={styles.examenRow}
                                onPress={() => abrirEdicion(p, e)}
                                activeOpacity={0.7}
                              >
                                {filaContent}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <ThemedText style={[styles.examenesTitle, { color: textMuted }]}>
                        Exámenes ({p.examenes?.length ?? 0})
                      </ThemedText>
                      <ThemedText style={[styles.sinExamenes, { color: textMuted }]}>
                        Sin exámenes asignados
                      </ThemedText>
                    </>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Modal de edición de estado */}
      <Modal visible={!!editando} transparent animationType="fade" onRequestClose={cerrarEdicion}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: cardBackground }]}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>Estado del examen</ThemedText>
              <TouchableOpacity onPress={cerrarEdicion} hitSlop={8}>
                <Ionicons name="close" size={22} color={textMuted as string} />
              </TouchableOpacity>
            </View>
            {editando ? (
              <>
                <ThemedText style={[styles.modalExamen, { color: textColor }]} numberOfLines={2}>
                  {editando.examen.nombre}
                </ThemedText>
                <ThemedText style={[styles.modalSub, { color: textMuted }]}>
                  Trabajador: {editando.paciente.nombre_completo}
                </ThemedText>

                <ThemedText style={[styles.modalLabel, { color: textMuted }]}>Cambiar estado</ThemedText>
                <View style={styles.estadosGrid}>
                  {ESTADOS.map((s) => (
                    <TouchableOpacity
                      key={s.id}
                      disabled={guardando}
                      onPress={() => guardarEstado(s.id)}
                      style={[
                        styles.estadoBtn,
                        {
                          backgroundColor: s.color + '15',
                          borderColor: s.color,
                          opacity: editando.examen.estado === s.id ? 1 : 0.85,
                        },
                      ]}
                      activeOpacity={0.7}
                    >
                      <Ionicons name={s.icon} size={18} color={s.color} />
                      <ThemedText style={[styles.estadoBtnText, { color: s.color }]}>{s.label}</ThemedText>
                    </TouchableOpacity>
                  ))}
                </View>

                <ThemedText style={[styles.modalLabel, { color: textMuted }]}>
                  Motivo (opcional, hasta 500 caracteres)
                </ThemedText>
                <TextInput
                  style={[styles.modalInput, { color: textColor, borderColor: borderSoft }]}
                  value={motivoBorrador}
                  onChangeText={setMotivoBorrador}
                  placeholder="Ej. Trabajador faltó por enfermedad"
                  placeholderTextColor={textMuted as string}
                  multiline
                  maxLength={500}
                  editable={!guardando}
                />

                {guardando ? (
                  <View style={styles.modalLoading}>
                    <ActivityIndicator color={primaryColor} />
                    <ThemedText style={[styles.modalLoadingText, { color: textMuted }]}>Guardando…</ThemedText>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/*
        Popup elegante para confirmar "marcar paciente ausente".
        Reemplaza el Alert.alert nativo. Mismo look en web y en mobile.
      */}
      <Modal
        visible={!!confirmAusente}
        transparent
        animationType="fade"
        onRequestClose={() => (marcandoAusente ? null : setConfirmAusente(null))}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: cardBackground }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconRow}>
                <View style={[styles.modalIconBubble, { backgroundColor: '#dc262615' }]}>
                  <Ionicons name="alert-circle" size={22} color="#dc2626" />
                </View>
                <ThemedText style={styles.modalTitle}>Marcar trabajador como ausente</ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => (marcandoAusente ? null : setConfirmAusente(null))}
                hitSlop={8}
                disabled={marcandoAusente}
              >
                <Ionicons name="close" size={22} color={textMuted as string} />
              </TouchableOpacity>
            </View>

            {confirmAusente ? (
              <>
                <ThemedText style={[styles.modalSub, { color: textColor }]}>
                  Se marcarán como <ThemedText style={{ fontWeight: '800', color: '#dc2626' }}>AUSENTE</ThemedText>{' '}
                  todos los exámenes pendientes de:
                </ThemedText>
                <View
                  style={[
                    styles.modalCalloutBox,
                    { borderColor: borderSoft, backgroundColor: surfaceSubtle },
                  ]}
                >
                  <ThemedText style={[styles.modalExamen, { color: textColor }]} numberOfLines={2}>
                    {confirmAusente.nombre_completo}
                  </ThemedText>
                  <ThemedText style={[styles.modalSub, { color: textMuted }]}>
                    DNI {confirmAusente.dni} ·{' '}
                    {confirmAusente.examenes_pendientes ?? 0} examen
                    {(confirmAusente.examenes_pendientes ?? 0) === 1 ? '' : 'es'} pendiente
                    {(confirmAusente.examenes_pendientes ?? 0) === 1 ? '' : 's'}
                  </ThemedText>
                </View>

                <View style={styles.modalActionsRow}>
                  <TouchableOpacity
                    style={[styles.modalBtnGhost, { borderColor: borderSoft }]}
                    onPress={() => setConfirmAusente(null)}
                    disabled={marcandoAusente}
                    activeOpacity={0.85}
                  >
                    <ThemedText style={[styles.modalBtnGhostText, { color: textMuted }]}>
                      Cancelar
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalBtnDanger, marcandoAusente && { opacity: 0.6 }]}
                    onPress={confirmarMarcarAusente}
                    disabled={marcandoAusente}
                    activeOpacity={0.85}
                  >
                    {marcandoAusente ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Ionicons name="close-circle-outline" size={16} color="#fff" />
                    )}
                    <ThemedText style={styles.modalBtnDangerText}>
                      {marcandoAusente ? 'Aplicando…' : 'Confirmar ausencia'}
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

    </TuSaludScreenShell>
  );
}

function StatChip({
  icon,
  value,
  label,
  color,
  surface,
  border,
  muted,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  value: string;
  label: string;
  color: string;
  surface: string;
  border: string;
  muted: string;
}) {
  return (
    <View style={[styles.statChip, { backgroundColor: surface, borderColor: border }]}>
      <Ionicons name={icon} size={16} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <ThemedText style={styles.statChipValue}>{value}</ThemedText>
        <ThemedText style={[styles.statChipLabel, { color: muted }]}>{label}</ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, paddingVertical: 60, paddingHorizontal: 24 },
  errMsg: { fontSize: 15, textAlign: 'center', opacity: 0.9 },
  loadingText: { fontSize: 14, opacity: 0.8 },
  retryBtn: { marginTop: 4, paddingVertical: 10, paddingHorizontal: 22, borderRadius: 999, borderWidth: 1.5 },
  retryText: { fontWeight: '700', fontSize: 14 },

  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subtitleText: { fontSize: 13, fontWeight: '700' },

  card: { borderRadius: 14, padding: 16, borderWidth: 1, marginBottom: 14 },

  progressHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  progressIconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  progressTitle: { fontSize: 14, fontWeight: '700' },
  progressSub: { fontSize: 12, marginTop: 2 },
  progressPct: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  progressPctText: { fontSize: 14, fontWeight: '800' },
  progressBarTrack: { height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 12 },
  progressBarFill: { height: '100%', borderRadius: 4 },
  statsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  statChip: { flex: 1, minWidth: 120, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1 },
  statChipValue: { fontSize: 16, fontWeight: '800' },
  statChipLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },

  ajusteCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    gap: 12,
  },
  ajusteCardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  ajusteCardIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  ajusteCardTitle: { fontSize: 14, fontWeight: '800' },
  ajusteCardSub: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  ajusteCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  ajusteCardBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 14 },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 4 },

  empty: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 24, borderRadius: 14, borderWidth: 1, gap: 8 },
  emptyIconWrap: { width: 60, height: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptyDesc: { fontSize: 13, textAlign: 'center', lineHeight: 18 },

  pacientesList: { gap: 12 },
  pacienteCard: { borderRadius: 14, padding: 16, borderWidth: 1, borderLeftWidth: 4 },
  pacienteHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '800' },
  pacienteNombre: { fontSize: 15, fontWeight: '700' },
  pacienteMetaRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  pacienteMeta: { fontSize: 12 },
  perfilesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  perfilChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  perfilChipText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '800' },

  heroCliente: { overflow: 'hidden', position: 'relative' },
  heroClienteGlow: {
    position: 'absolute',
    top: -28,
    right: -20,
    width: 120,
    height: 120,
    borderRadius: 60,
  },

  personaCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  personaAccent: { width: 4 },
  personaBody: { flex: 1, padding: 16, gap: 14 },
  personaTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  personaAvatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  personaAvatarLetter: { fontSize: 20, fontWeight: '800' },
  personaAvatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  personaIndex: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  personaNombre: { fontSize: 16, fontWeight: '800', lineHeight: 21 },
  personaAvanceBlock: { gap: 6 },
  personaAvanceLabels: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  personaAvanceLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  personaAvancePct: { fontSize: 12, fontWeight: '800' },
  personaPerfilesBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  personaPerfilesHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  personaPerfilesLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  personaSinPerfil: { fontSize: 13, lineHeight: 18 },
  perfilChipCliente: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  perfilChipTextCliente: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  perfilTipoPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  perfilTipoPillText: { fontSize: 10, fontWeight: '800', color: '#fff' },

  miniBarTrack: { height: 4, borderRadius: 2, overflow: 'hidden', marginBottom: 12 },
  miniBarFill: { height: '100%', borderRadius: 2 },

  btnPacienteAusente: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1.2,
    marginBottom: 10,
  },
  btnPacienteAusenteText: { fontSize: 12, fontWeight: '700' },

  examenesBlock: { marginTop: 4 },
  examenesToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1 },
  examenesToggleTextCol: { flex: 1, minWidth: 0 },
  examenesToggleTitle: { fontSize: 13, fontWeight: '800' },
  examenesToggleSub: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  examenesListaDesplegable: { marginTop: 10 },
  examenesTitle: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 8 },
  examenRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' },
  examenNombre: { fontSize: 13, flexShrink: 1 },
  examenMotivo: { fontSize: 11, marginTop: 2, fontStyle: 'italic' },
  estadoPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, flexShrink: 0 },
  estadoPillText: { fontSize: 11, fontWeight: '800' },
  sinExamenes: { fontSize: 13, fontStyle: 'italic' },

  /* Modal */
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.6)', justifyContent: 'center', alignItems: 'center', padding: 12 },
  modalCard: { width: '100%', maxWidth: 480, borderRadius: 18, padding: 18 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalExamen: { fontSize: 16, fontWeight: '700' },
  modalSub: { fontSize: 13, marginTop: 4, marginBottom: 16 },
  modalLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  estadosGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  estadoBtn: { flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1.5 },
  estadoBtnText: { fontSize: 13, fontWeight: '800' },
  modalInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, minHeight: 70, fontSize: 13, textAlignVertical: 'top' },
  modalLoading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 14 },
  modalLoadingText: { fontSize: 13 },

  modalIconRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  modalIconBubble: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCalloutBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 18,
    gap: 4,
  },
  modalActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4, flexWrap: 'wrap' },
  modalBtnGhost: {
    flex: 1,
    minWidth: 110,
    height: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnGhostText: { fontSize: 14, fontWeight: '700' },
  modalBtnDanger: {
    flex: 1.4,
    minWidth: 140,
    height: 44,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#dc2626',
  },
  modalBtnDangerText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
