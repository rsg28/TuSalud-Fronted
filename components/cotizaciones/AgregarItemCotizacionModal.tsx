import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import PerfilExamenPicker from '@/components/items/PerfilExamenPicker';
import type { PickerSelection } from '@/components/items/PerfilExamenPicker';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useCotizaciones } from '@/hooks/useCotizaciones';
import type { CotizacionItem } from '@/hooks/useCotizaciones';
import { usePrecios } from '@/hooks/usePrecios';
import type { ExamenBusqueda } from '@/hooks/usePrecios';
import { getTipoItem } from '@/lib/items';
import { buildExamenDePerfilSnapshot } from '@/lib/cotizacionPreview';
import type { TipoEmo } from '@/lib/items';

export type PacientePickerItem = {
  id: number;
  dni: string;
  nombre_completo: string;
  emo_perfil_id?: number | null;
  emo_tipo?: string | null;
  perfiles_aplicados?: Array<{
    emo_perfil_id: number;
    emo_tipo?: string | null;
    condiciones?: { codigos?: string[] } | null;
  }>;
};

export function pacienteTienePerfil(
  paciente: {
    emo_perfil_id?: number | null;
    emo_tipo?: string | null;
    perfiles_aplicados?: Array<{
      emo_perfil_id?: number | null;
      emo_tipo?: string | null;
      condiciones?: { codigos?: string[] } | null;
    }>;
  },
  perfilId: number,
  tipoEmo: string,
  codigos?: string[] | null
): boolean {
  const tipo = String(tipoEmo ?? '').toUpperCase();
  const firma = (codigos ?? [])
    .map((c) => String(c || '').trim().toUpperCase())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .join(',');
  const clave = `${perfilId}:${tipo}:${firma}`;
  const enLista = (paciente.perfiles_aplicados ?? []).some((p) => {
    if (!(Number(p.emo_perfil_id) > 0)) return false;
    const f = (p.condiciones?.codigos ?? [])
      .map((c) => String(c || '').trim().toUpperCase())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
      .join(',');
    return `${Number(p.emo_perfil_id)}:${String(p.emo_tipo ?? '').toUpperCase()}:${f}` === clave;
  });
  if (enLista) return true;
  if (firma) return false;
  return (
    paciente.emo_perfil_id != null &&
    Number(paciente.emo_perfil_id) === perfilId &&
    String(paciente.emo_tipo ?? '').toUpperCase() === tipo &&
    (paciente.perfiles_aplicados ?? []).length === 0
  );
}

type DestinoPaciente = 'todos' | number;

export type AsignacionPacienteInfo =
  | { tipo: 'EXAMEN'; examen_id: number; nombre: string; destino: DestinoPaciente }
  | {
      tipo: 'PERFIL';
      perfil_id: number;
      tipo_emo: string;
      nombre: string;
      precio_base: number;
      destino: DestinoPaciente;
      examenes?: Array<{ examen_id: number; nombre: string; precio_base?: number }>;
    };

type ItemPendiente =
  | { tipo: 'EXAMEN'; examen: ExamenBusqueda }
  | { tipo: 'PERFIL'; sel: Extract<PickerSelection, { tipo_item: 'PERFIL' }> };

type Props = {
  visible: boolean;
  onClose: () => void;
  cotizacionId: number;
  sedeId: number | null;
  empresaId: number | null;
  pedidoId?: number | null;
  pacientes?: PacientePickerItem[];
  items: CotizacionItem[];
  onItemsChange: (items: CotizacionItem[]) => void;
  onAsignacionPaciente?: (info: AsignacionPacienteInfo) => void | Promise<void>;
};

type PasoModal = 'buscar' | 'asignar';

export function AgregarItemCotizacionModal({
  visible,
  onClose,
  cotizacionId,
  sedeId,
  empresaId,
  pedidoId = null,
  pacientes = [],
  items,
  onItemsChange,
  onAsignacionPaciente,
}: Props) {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const inputSurfaceColor = useThemeColor({ light: '#f8fafc', dark: '#1e293b' }, 'cardBackground');
  const colorScheme = useColorScheme();
  const isDesktop = useIsDesktop();

  const { actualizarCotizacion } = useCotizaciones();
  const { buscarExamenes: buscarExamenesApi } = usePrecios();

  const [paso, setPaso] = useState<PasoModal>('buscar');
  const [buscarExamen, setBuscarExamen] = useState('');
  const [resultadosBusqueda, setResultadosBusqueda] = useState<ExamenBusqueda[] | null>(null);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const [agregandoId, setAgregandoId] = useState<number | null>(null);
  const [itemPendiente, setItemPendiente] = useState<ItemPendiente | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const hayPacientes = pacientes.length > 0;
  const requiereAsignacion = hayPacientes && !!pedidoId;

  useEffect(() => {
    if (!visible) {
      setPaso('buscar');
      setBuscarExamen('');
      setResultadosBusqueda(null);
      setAgregandoId(null);
      setItemPendiente(null);
      setPickerVisible(false);
    }
  }, [visible]);

  const nombreItemPendiente = useMemo(() => {
    if (!itemPendiente) return '';
    return itemPendiente.tipo === 'EXAMEN'
      ? itemPendiente.examen.nombre_examen
      : itemPendiente.sel.nombre;
  }, [itemPendiente]);

  const pacientesElegiblesPerfil = useMemo(() => {
    if (itemPendiente?.tipo !== 'PERFIL') return pacientes;
    const { perfil_id, tipo_emo } = itemPendiente.sel;
    return pacientes.filter((p) => !pacienteTienePerfil(p, perfil_id, tipo_emo));
  }, [itemPendiente, pacientes]);

  const pacientesEnPasoAsignar = useMemo(() => {
    if (itemPendiente?.tipo === 'PERFIL') return pacientesElegiblesPerfil;
    return pacientes;
  }, [itemPendiente, pacientes, pacientesElegiblesPerfil]);

  const mergeExamenEnItems = useCallback(
    (examen: ExamenBusqueda, multiplicador: number): CotizacionItem[] => {
      const existente = items.find(
        (i) => getTipoItem(i) === 'EXAMEN' && Number(i.examen_id) === examen.examen_id
      );
      if (existente) {
        return items.map((i) =>
          i === existente
            ? {
                ...i,
                cantidad: Math.max(1, Number(i.cantidad) || 1) + multiplicador,
              }
            : i
        );
      }
      const nuevo: CotizacionItem = {
        tipo_item: 'EXAMEN',
        examen_id: examen.examen_id,
        perfil_id: null,
        tipo_emo: null,
        nombre: examen.nombre_examen,
        cantidad: multiplicador,
        precio_base: examen.precio,
        precio_final: examen.precio,
      };
      return [...items, nuevo];
    },
    [items]
  );

  const mergePerfilEnItems = useCallback(
    (sel: Extract<PickerSelection, { tipo_item: 'PERFIL' }>, multiplicador: number): CotizacionItem[] => {
      const examenesSel = Array.isArray(sel.examenes) ? sel.examenes : [];
      // Expandir a líneas EXAMEN con perfil_origen (como en nueva-cotizacion) para que
      // aparezcan agrupados en Perfiles / Personas sin esperar un reload.
      if (examenesSel.length > 0) {
        let next = [...items];
        for (const e of examenesSel) {
          const examenId = Number(e.examen_id);
          if (!Number.isFinite(examenId) || examenId <= 0) continue;
          const precio = Number(e.precio_base) || 0;
          const idx = next.findIndex(
            (i) =>
              getTipoItem(i) === 'EXAMEN' &&
              Number(i.examen_id) === examenId &&
              Number(i.perfil_origen_id) === Number(sel.perfil_id) &&
              String(i.perfil_origen_tipo_emo ?? '').toUpperCase() ===
                String(sel.tipo_emo ?? '').toUpperCase()
          );
          if (idx >= 0) {
            const prev = next[idx];
            next[idx] = {
              ...prev,
              cantidad: Math.max(1, Number(prev.cantidad) || 1) + multiplicador,
            };
            continue;
          }
          next.push({
            tipo_item: 'EXAMEN',
            perfil_id: null,
            tipo_emo: null,
            examen_id: examenId,
            nombre: e.nombre || `Examen ${examenId}`,
            cantidad: multiplicador,
            precio_base: precio,
            precio_final: precio,
            perfil_origen_id: sel.perfil_id,
            perfil_origen_nombre: sel.nombre,
            perfil_origen_tipo_emo: sel.tipo_emo,
          });
        }
        return next;
      }

      const existente = items.find(
        (i) =>
          getTipoItem(i) === 'PERFIL' &&
          Number(i.perfil_id) === sel.perfil_id &&
          String(i.tipo_emo ?? '').toUpperCase() === String(sel.tipo_emo ?? '').toUpperCase()
      );
      if (existente) {
        return items.map((i) =>
          i === existente
            ? {
                ...i,
                cantidad: Math.max(1, Number(i.cantidad) || 1) + multiplicador,
              }
            : i
        );
      }
      const nuevo: CotizacionItem = {
        tipo_item: 'PERFIL',
        perfil_id: sel.perfil_id,
        tipo_emo: sel.tipo_emo,
        examen_id: null,
        nombre: sel.nombre,
        cantidad: multiplicador,
        precio_base: sel.precio_base,
        precio_final: sel.precio_base,
      };
      return [...items, nuevo];
    },
    [items]
  );

  const persistirItems = useCallback(
    async (nuevos: CotizacionItem[], asignacion?: AsignacionPacienteInfo) => {
      setGuardando(true);
      try {
        await actualizarCotizacion(cotizacionId, {
          items: nuevos.map((i) => {
            const origenId = i.perfil_origen_id != null ? Number(i.perfil_origen_id) : 0;
            const snap =
              getTipoItem(i) === 'EXAMEN' && origenId > 0
                ? buildExamenDePerfilSnapshot({
                    perfil_origen_id: origenId,
                    perfil_origen_nombre: i.perfil_origen_nombre ?? null,
                    perfil_origen_tipo_emo: (i.perfil_origen_tipo_emo as TipoEmo | null) ?? null,
                    examen_id: i.examen_id ?? null,
                    nombre: i.nombre,
                  })
                : null;
            return {
              tipo_item: getTipoItem(i),
              perfil_id: i.perfil_id ?? null,
              tipo_emo: i.tipo_emo ?? null,
              examen_id: i.examen_id ?? null,
              nombre: i.nombre,
              cantidad: i.cantidad,
              precio_base: i.precio_base,
              precio_final: i.precio_final,
              perfil_origen_id: i.perfil_origen_id ?? null,
              perfil_origen_nombre: i.perfil_origen_nombre ?? null,
              perfil_origen_tipo_emo: i.perfil_origen_tipo_emo ?? null,
              ...(snap ? { examenes_snapshot_json: snap } : {}),
            };
          }),
        });
        if (asignacion && onAsignacionPaciente) {
          try {
            await onAsignacionPaciente(asignacion);
          } catch (e) {
            Alert.alert(
              'Ítem añadido a la cotización',
              e instanceof Error
                ? `No se pudo asignar al trabajador: ${e.message}`
                : 'No se pudo asignar al trabajador del pedido.'
            );
            onItemsChange(nuevos);
            onClose();
            return;
          }
        }
        onItemsChange(nuevos);
        onClose();
      } catch (e) {
        Alert.alert(
          'Error',
          e instanceof Error ? e.message : 'No se pudo guardar el ítem.'
        );
      } finally {
        setGuardando(false);
        setAgregandoId(null);
        setItemPendiente(null);
        setPaso('buscar');
      }
    },
    [cotizacionId, actualizarCotizacion, onItemsChange, onClose, onAsignacionPaciente]
  );

  const resolverMultiplicador = useCallback(
    (pendiente: ItemPendiente, destino: DestinoPaciente): number => {
      if (pendiente.tipo === 'EXAMEN') {
        return destino === 'todos' ? pacientes.length : 1;
      }
      const { perfil_id, tipo_emo } = pendiente.sel;
      if (destino === 'todos') {
        return pacientes.filter((p) => !pacienteTienePerfil(p, perfil_id, tipo_emo)).length;
      }
      const pac = pacientes.find((p) => p.id === destino);
      if (!pac || pacienteTienePerfil(pac, perfil_id, tipo_emo)) return 0;
      return 1;
    },
    [pacientes]
  );

  const confirmarConDestino = useCallback(
    async (pendiente: ItemPendiente, destino: DestinoPaciente) => {
      if (guardando) return;
      const multiplicador = resolverMultiplicador(pendiente, destino);
      if (pendiente.tipo === 'PERFIL' && multiplicador <= 0) {
        Alert.alert(
          'Perfil ya asignado',
          destino === 'todos'
            ? 'Todos los trabajadores del pedido ya tienen este perfil.'
            : 'Este trabajador ya tiene asignado ese perfil EMO.'
        );
        return;
      }
      if (pendiente.tipo === 'EXAMEN') {
        setAgregandoId(pendiente.examen.examen_id);
        const nuevos = mergeExamenEnItems(pendiente.examen, multiplicador);
        await persistirItems(
          nuevos,
          requiereAsignacion
            ? {
                tipo: 'EXAMEN',
                examen_id: pendiente.examen.examen_id,
                nombre: pendiente.examen.nombre_examen,
                destino,
              }
            : undefined
        );
        return;
      }
      setAgregandoId(pendiente.sel.perfil_id);
      const examenesSel = Array.isArray(pendiente.sel.examenes) ? pendiente.sel.examenes : [];
      if (examenesSel.length === 0) {
        Alert.alert(
          'Perfil incompleto',
          'Este perfil no trae exámenes con nombre. No se puede congelar en el snapshot.'
        );
        return;
      }
      const nuevos = mergePerfilEnItems(pendiente.sel, multiplicador);
      await persistirItems(
        nuevos,
        requiereAsignacion
          ? {
              tipo: 'PERFIL',
              perfil_id: pendiente.sel.perfil_id,
              tipo_emo: pendiente.sel.tipo_emo,
              nombre: pendiente.sel.nombre,
              precio_base: pendiente.sel.precio_base,
              destino,
              examenes: examenesSel.map((e) => ({
                examen_id: Number(e.examen_id),
                nombre: String(e.nombre || `Examen ${e.examen_id}`),
                precio_base: Number(e.precio_base) || 0,
              })),
            }
          : undefined
      );
    },
    [
      guardando,
      resolverMultiplicador,
      mergeExamenEnItems,
      mergePerfilEnItems,
      persistirItems,
      requiereAsignacion,
    ]
  );

  const ejecutarBusqueda = useCallback(async () => {
    const q = buscarExamen.trim();
    if (q.length < 2 || !sedeId) return;
    setLoadingBusqueda(true);
    setResultadosBusqueda([]);
    try {
      const list = await buscarExamenesApi(sedeId, q);
      const seen = new Set<number>();
      const sinRepetidos = list.filter((e) => {
        if (seen.has(e.examen_id)) return false;
        seen.add(e.examen_id);
        return true;
      });
      setResultadosBusqueda(sinRepetidos);
    } finally {
      setLoadingBusqueda(false);
    }
  }, [buscarExamen, sedeId, buscarExamenesApi]);

  const handleSeleccionarExamen = useCallback(
    (examen: ExamenBusqueda) => {
      if (guardando) return;
      if (requiereAsignacion) {
        setItemPendiente({ tipo: 'EXAMEN', examen });
        setPaso('asignar');
        return;
      }
      if (!hayPacientes) {
        Alert.alert(
          'Sin trabajadores',
          'El pedido no tiene trabajadores cargados. El examen se agregará a la cotización sin asignación individual.'
        );
      }
      void confirmarConDestino({ tipo: 'EXAMEN', examen }, 'todos');
    },
    [guardando, requiereAsignacion, hayPacientes, confirmarConDestino]
  );

  const handlePickerSelect = useCallback(
    async (sel: PickerSelection) => {
      if (guardando) return;
      setPickerVisible(false);
      if (sel.tipo_item === 'EXAMEN') {
        const examen: ExamenBusqueda = {
          examen_id: sel.examen_id,
          nombre_examen: sel.nombre,
          precio: sel.precio_base,
        };
        if (requiereAsignacion) {
          setItemPendiente({ tipo: 'EXAMEN', examen });
          setPaso('asignar');
          return;
        }
        const nuevos = mergeExamenEnItems(examen, Math.max(1, sel.cantidad));
        await persistirItems(nuevos);
        return;
      }
      if (requiereAsignacion) {
        const elegibles = pacientes.filter(
          (p) => !pacienteTienePerfil(p, sel.perfil_id, sel.tipo_emo)
        );
        if (elegibles.length === 0) {
          Alert.alert(
            'Perfil ya asignado',
            'Todos los trabajadores del pedido ya tienen este perfil EMO.'
          );
          return;
        }
        setItemPendiente({ tipo: 'PERFIL', sel });
        setPaso('asignar');
        return;
      }
      const nuevos = mergePerfilEnItems(sel, Math.max(1, sel.cantidad));
      await persistirItems(nuevos);
    },
    [guardando, persistirItems, requiereAsignacion, mergeExamenEnItems, mergePerfilEnItems, pacientes]
  );

  const volverABuscar = useCallback(() => {
    setPaso('buscar');
    setItemPendiente(null);
    setAgregandoId(null);
  }, []);

  const sheetHeight = Math.min(580, Dimensions.get('window').height * 0.88);

  return (
    <>
      <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Cerrar" />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: cardBackground,
                borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.35)',
                maxWidth: isDesktop ? 560 : 440,
                height: sheetHeight,
                maxHeight: sheetHeight,
                ...(Platform.OS === 'ios'
                  ? {
                      shadowColor: '#0f172a',
                      shadowOffset: { width: 0, height: 12 },
                      shadowOpacity: 0.2,
                      shadowRadius: 24,
                    }
                  : {}),
                ...(Platform.OS === 'android' ? { elevation: 14 } : {}),
              },
            ]}
          >
            <View style={[styles.accent, { backgroundColor: primaryColor }]} />
            <TouchableOpacity style={styles.closeFab} onPress={onClose} hitSlop={12} accessibilityLabel="Cerrar">
              <Ionicons name="close" size={22} color={mutedText} />
            </TouchableOpacity>

            <View style={styles.body}>
              {paso === 'asignar' && itemPendiente ? (
                <>
                  <TouchableOpacity
                    style={styles.backLink}
                    onPress={volverABuscar}
                    disabled={guardando}
                    hitSlop={8}
                  >
                    <Ionicons name="arrow-back" size={18} color={primaryColor} />
                    <ThemedText style={[styles.backLinkText, { color: primaryColor }]}>
                      Volver
                    </ThemedText>
                  </TouchableOpacity>
                  <ThemedText style={[styles.title, { color: textColor }]}>
                    ¿A quién se asigna?
                  </ThemedText>
                  <ThemedText style={[styles.subtitle, { color: mutedText }]} numberOfLines={2}>
                    {nombreItemPendiente}
                  </ThemedText>
                  <ThemedText style={[styles.asignarHint, { color: mutedText }]}>
                    {itemPendiente.tipo === 'PERFIL'
                      ? 'Elige el trabajador (o todos). No se puede asignar el mismo perfil dos veces a una persona.'
                      : 'Elige el trabajador del pedido. La cantidad será 1 por persona seleccionada.'}
                  </ThemedText>

                  <ScrollView style={styles.pacientesScroll} contentContainerStyle={styles.pacientesContent}>
                    {guardando ? (
                      <View style={styles.centered}>
                        <ActivityIndicator size="small" color={primaryColor} />
                        <ThemedText style={{ color: mutedText, marginTop: 8 }}>Guardando…</ThemedText>
                      </View>
                    ) : pacientesEnPasoAsignar.length === 0 ? (
                      <View style={styles.centered}>
                        <ThemedText style={[styles.placeholder, { color: mutedText }]}>
                          Todos los trabajadores ya tienen este perfil asignado.
                        </ThemedText>
                      </View>
                    ) : (
                      <>
                        {pacientesEnPasoAsignar.length > 1 ? (
                          <TouchableOpacity
                            style={[
                              styles.pacienteRow,
                              {
                                borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                                backgroundColor: primaryColor + '10',
                              },
                            ]}
                            onPress={() => confirmarConDestino(itemPendiente, 'todos')}
                            disabled={guardando}
                            activeOpacity={0.72}
                          >
                            <View style={[styles.pacienteIcon, { backgroundColor: primaryColor + '20' }]}>
                              <Ionicons name="people-outline" size={20} color={primaryColor} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <ThemedText style={[styles.pacienteNombre, { color: textColor }]}>
                                {itemPendiente.tipo === 'PERFIL'
                                  ? 'Todos los trabajadores elegibles'
                                  : 'Todos los trabajadores'}
                              </ThemedText>
                              <ThemedText style={[styles.pacienteMeta, { color: mutedText }]}>
                                {pacientesEnPasoAsignar.length} persona
                                {pacientesEnPasoAsignar.length !== 1 ? 's' : ''} · cantidad{' '}
                                {pacientesEnPasoAsignar.length}
                              </ThemedText>
                            </View>
                            <Ionicons name="chevron-forward" size={20} color={primaryColor} />
                          </TouchableOpacity>
                        ) : null}

                        {pacientesEnPasoAsignar.map((p) => (
                          <TouchableOpacity
                            key={p.id}
                            style={[
                              styles.pacienteRow,
                              {
                                borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                                backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                              },
                            ]}
                            onPress={() => confirmarConDestino(itemPendiente, p.id)}
                            disabled={guardando}
                            activeOpacity={0.72}
                          >
                            <View style={[styles.pacienteIcon, { backgroundColor: primaryColor + '14' }]}>
                              <ThemedText style={[styles.pacienteAvatarText, { color: primaryColor }]}>
                                {(p.nombre_completo || 'P').charAt(0).toUpperCase()}
                              </ThemedText>
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <ThemedText style={[styles.pacienteNombre, { color: textColor }]} numberOfLines={2}>
                                {p.nombre_completo || 'Sin nombre'}
                              </ThemedText>
                              <ThemedText style={[styles.pacienteMeta, { color: mutedText }]}>
                                DNI {p.dni || '—'}
                              </ThemedText>
                            </View>
                            <Ionicons name="chevron-forward" size={20} color={primaryColor} />
                          </TouchableOpacity>
                        ))}
                      </>
                    )}
                  </ScrollView>
                </>
              ) : (
                <>
                  <ThemedText style={[styles.title, { color: primaryColor }]}>Agregar examen / perfil</ThemedText>
                  <ThemedText style={[styles.subtitle, { color: mutedText }]}>
                    Perfil EMO completo o examen suelto del catálogo de la sede.
                    {requiereAsignacion
                      ? ' Tras elegir examen o perfil, indicará el trabajador al que se asigna.'
                      : ''}
                  </ThemedText>

                  <TouchableOpacity
                    style={[styles.pickerBtn, { borderColor: primaryColor, backgroundColor: primaryColor + '14' }]}
                    onPress={() => setPickerVisible(true)}
                    disabled={guardando}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="albums-outline" size={20} color={primaryColor} />
                    <ThemedText style={[styles.pickerBtnText, { color: primaryColor }]}>Agregar perfil EMO</ThemedText>
                  </TouchableOpacity>

                  {!sedeId ? (
                    <View style={[styles.warnBox, { backgroundColor: primaryColor + '12' }]}>
                      <ThemedText style={[styles.warnText, { color: primaryColor }]}>
                        La cotización no tiene sede asociada; no se puede buscar en el catálogo.
                      </ThemedText>
                    </View>
                  ) : (
                    <>
                      <View style={styles.searchRow}>
                        <View
                          style={[
                            styles.searchInputWrap,
                            {
                              borderColor: colorScheme === 'dark' ? 'rgba(148,163,184,0.35)' : '#e2e8f0',
                              backgroundColor: inputSurfaceColor,
                            },
                          ]}
                        >
                          <Ionicons name="search-outline" size={18} color={primaryColor} />
                          <TextInput
                            style={[styles.searchInput, { color: textColor }]}
                            placeholder="Buscar examen (mín. 2 letras)…"
                            placeholderTextColor={mutedText}
                            value={buscarExamen}
                            onChangeText={(t) => {
                              setBuscarExamen(t);
                              setResultadosBusqueda(null);
                            }}
                            autoCapitalize="none"
                            returnKeyType="search"
                            onSubmitEditing={ejecutarBusqueda}
                            editable={!guardando}
                          />
                        </View>
                        <TouchableOpacity
                          style={[styles.searchBtn, { backgroundColor: primaryColor }]}
                          onPress={ejecutarBusqueda}
                          disabled={guardando || loadingBusqueda || buscarExamen.trim().length < 2}
                        >
                          {loadingBusqueda ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <Ionicons name="search" size={20} color="#fff" />
                          )}
                        </TouchableOpacity>
                      </View>

                      <ScrollView style={styles.resultsScroll} contentContainerStyle={styles.resultsContent}>
                        {guardando ? (
                          <View style={styles.centered}>
                            <ActivityIndicator size="small" color={primaryColor} />
                            <ThemedText style={{ color: mutedText, marginTop: 8 }}>Guardando…</ThemedText>
                          </View>
                        ) : resultadosBusqueda === null ? (
                          <View style={styles.centered}>
                            <Ionicons name="search-outline" size={32} color={mutedText} style={{ opacity: 0.5 }} />
                            <ThemedText style={[styles.placeholder, { color: mutedText }]}>
                              Escriba al menos 2 letras y pulse buscar.
                            </ThemedText>
                          </View>
                        ) : resultadosBusqueda.length === 0 ? (
                          <View style={styles.centered}>
                            <ThemedText style={[styles.placeholder, { color: mutedText }]}>
                              Sin resultados. Pruebe otro término.
                            </ThemedText>
                          </View>
                        ) : (
                          resultadosBusqueda.map((e) => {
                            const agregando = agregandoId === e.examen_id;
                            return (
                              <TouchableOpacity
                                key={e.examen_id}
                                style={[
                                  styles.resultRow,
                                  {
                                    borderColor: colorScheme === 'dark' ? 'rgba(51,65,85,0.65)' : '#e2e8f0',
                                    backgroundColor: colorScheme === 'dark' ? '#0f172a55' : '#fff',
                                  },
                                ]}
                                onPress={() => handleSeleccionarExamen(e)}
                                disabled={guardando || !!agregandoId}
                                activeOpacity={0.72}
                              >
                                <View style={[styles.resultIcon, { backgroundColor: primaryColor + '14' }]}>
                                  <Ionicons name="flask-outline" size={20} color={primaryColor} />
                                </View>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                  <ThemedText style={[styles.resultNombre, { color: textColor }]} numberOfLines={2}>
                                    {e.nombre_examen}
                                  </ThemedText>
                                  <ThemedText style={[styles.resultMeta, { color: mutedText }]}>
                                    S/ {Number(e.precio).toFixed(2)}
                                  </ThemedText>
                                </View>
                                {agregando ? (
                                  <ActivityIndicator size="small" color={primaryColor} />
                                ) : (
                                  <Ionicons name="chevron-forward" size={24} color={primaryColor} />
                                )}
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </ScrollView>
                    </>
                  )}
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>

      <PerfilExamenPicker
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        sedeId={sedeId}
        empresaId={empresaId}
        onSelect={handlePickerSelect}
        soloTab="PERFIL"
        titulo="Agregar perfil EMO"
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 2,
  },
  accent: { height: 4, width: '100%' },
  closeFab: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 2,
    padding: 4,
  },
  body: { flex: 1, minHeight: 0, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16 },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
    alignSelf: 'flex-start',
  },
  backLinkText: { fontSize: 13, fontWeight: '600' },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 4, paddingRight: 28 },
  subtitle: { fontSize: 13, marginBottom: 14, lineHeight: 18 },
  asignarHint: { fontSize: 12, lineHeight: 17, marginBottom: 12 },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 14,
  },
  pickerBtnText: { fontSize: 14, fontWeight: '700' },
  warnBox: { borderRadius: 12, padding: 12, marginTop: 4 },
  warnText: { fontSize: 13, lineHeight: 18 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 15, padding: 0 },
  searchBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultsScroll: { flex: 1, minHeight: 120 },
  resultsContent: { paddingBottom: 8, gap: 8 },
  pacientesScroll: { flex: 1, minHeight: 120 },
  pacientesContent: { paddingBottom: 8, gap: 8 },
  centered: { paddingVertical: 28, alignItems: 'center', gap: 8 },
  placeholder: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  resultIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultNombre: { fontSize: 14, fontWeight: '600' },
  resultMeta: { fontSize: 12, marginTop: 2 },
  pacienteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  pacienteIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pacienteAvatarText: { fontSize: 16, fontWeight: '800' },
  pacienteNombre: { fontSize: 14, fontWeight: '600' },
  pacienteMeta: { fontSize: 12, marginTop: 2 },
});
