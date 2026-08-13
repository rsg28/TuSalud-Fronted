/**
 * Pantalla «Revisar cotización»
 * ------------------------------
 * Vista previa editable que se adjuntará al pedido.
 *
 * Diseño alineado con «Nueva cotización»:
 *   - Vista Lista / Perfiles con tabla Examen · Cant. · Precio.
 *   - Perfiles EMO en tarjetas colapsables; bloque «Exámenes adicionales» aparte.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useIsDesktop } from '@/hooks/use-is-web';
import { useVentasContext } from '@/contexts/VentasContext';
import { useUser } from '@/contexts/UserContext';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { itemKey, labelTipoEmo, nombreMostrar } from '@/lib/items';
import type { ItemBase } from '@/lib/items';
import { useProtocoloImporter } from '@/hooks/useProtocoloImporter';
import { useEmoPerfiles } from '@/hooks/useEmoPerfiles';
import {
  agregarItemsListaPorExamenId,
  agruparPreviewCotizacionItems,
  enriquecerPacientesConExamenesAdicionales,
  estadisticasListaCotizacion,
  pacientesAlineadosConPreviewItems,
  resumenPerfilesOrigenParaExamen,
  textoResumenListaOrigen,
  type ModoVistaCotizacion,
} from '@/lib/cotizacionPreview';
import { CotizacionVistaModoChips } from '@/components/cotizaciones/CotizacionVistaModoChips';
import {
  CeldaPrecioBase,
  estadoIconoPrecioBd,
  HeaderPrecioBase,
  IconoVariacionPrecio,
} from '@/components/cotizaciones/PrecioBaseColumn';
import { PersonasPedidoPanel } from '@/components/pedidos/PersonasPedidoPanel';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import { api } from '@/services/api';
import { storage } from '@/services/storage';
import {
  extraerPreciosDesdeArchivo,
  type PrecioImportado,
} from '@/lib/extraerPreciosDesdeArchivo';
import {
  coincidenNombreExamenImport,
  scoreCoincidenciaExamenImport,
} from '@/utils/parseEmpleadosFile';

const fmt = (n: number) => `S/ ${(Number.isFinite(n) ? n : 0).toFixed(2)}`;

const COLOR_PERFIL = '#7c3aed';
const COLOR_ADICIONAL = '#ea580c';

type ResultadoImport = {
  fileName: string;
  totalDetectados: number;
  actualizados: number;
  noEncontrados: number;
};

export default function VerCotizacionPreviewScreen() {
  const primaryColor = useThemeColor({}, 'primary');
  const cardBackground = useThemeColor({}, 'cardBackground');
  const textColor = useThemeColor({}, 'text');
  const mutedText = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const inputBg = useThemeColor({ light: '#ffffff', dark: 'rgba(15,23,42,0.55)' }, 'cardBackground');
  const dividerColor = useThemeColor({ light: '#e2e8f0', dark: '#27313b' }, 'border');

  const {
    previewCotizacionItems,
    setPreviewCotizacionItems,
    setIncluirCotizacionDelArchivo,
    incluirCotizacionDelArchivo,
    pedidoIdParaCotizar,
    previewPacientesWizard,
  } = useVentasContext();
  const { isCliente } = useUser();
  const mostrarSeccionVendedor = !isCliente;

  const [items, setItems] = useState<PreviewCotizacionItem[]>(previewCotizacionItems ?? []);
  const [modoVista, setModoVista] = useState<ModoVistaCotizacion>('PERFILES');
  const [gruposExpandidos, setGruposExpandidos] = useState<Record<string, boolean>>({});
  const [pacientes, setPacientes] = useState<PacienteFacturaVista[]>([]);
  const [loadingPacientes, setLoadingPacientes] = useState(false);
  const [personasExpandidas, setPersonasExpandidas] = useState<Set<number>>(() => new Set());
  const [resultadoImport, setResultadoImport] = useState<ResultadoImport | null>(null);
  /**
   * Texto en vivo en inputs de precio (indexado por `itemKey`) para no perder
   * el cursor al tipear decimales.
   */
  const [precioRaw, setPrecioRaw] = useState<Record<string, string>>({});
  /** Texto en vivo en vista Personas (misma clave que `nueva-cotizacion`: examen_id). */
  const [precioRawPorExamenId, setPrecioRawPorExamenId] = useState<Record<number, string>>({});

  const { cargando: importando, elegirYParsear } = useProtocoloImporter();
  const { obtenerExamenesPorTipo } = useEmoPerfiles();
  const compact = !useIsDesktop();

  useEffect(() => {
    setItems(previewCotizacionItems ?? []);
  }, [previewCotizacionItems]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingPacientes(true);
      try {
        let raw: PacienteFacturaVista[] = [];
        if (pedidoIdParaCotizar) {
          const token = await storage.getToken();
          if (!token) return;
          const data = await api.request<{ pacientes?: PacienteFacturaVista[] }>(
            `/api/pedidos/${pedidoIdParaCotizar}/pacientes-examenes`,
            { token }
          );
          raw = Array.isArray(data.pacientes) ? data.pacientes : [];
        } else if (previewPacientesWizard?.length) {
          raw = previewPacientesWizard;
        }
        const enriched = await enriquecerPacientesConExamenesAdicionales(raw, obtenerExamenesPorTipo);
        if (!cancelled) setPacientes(enriched);
      } catch {
        if (!cancelled) setPacientes([]);
      } finally {
        if (!cancelled) setLoadingPacientes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pedidoIdParaCotizar, previewPacientesWizard, obtenerExamenesPorTipo]);

  const pacientesParaVista = useMemo(
    () => pacientesAlineadosConPreviewItems(pacientes, items),
    [pacientes, items]
  );

  const { gruposPerfil, indicesExtras } = useMemo(() => {
    const r = agruparPreviewCotizacionItems(items);
    return { gruposPerfil: r.perfiles, indicesExtras: r.extras };
  }, [items]);

  /** Lista plana: totales por examen (mismo examen en varios perfiles → una fila). */
  const itemsListaAgregados = useMemo(
    () =>
      agregarItemsListaPorExamenId(items).map((row) => ({
        item: row,
        listaOrigenResumen: resumenPerfilesOrigenParaExamen(items, Number(row.examen_id)),
      })),
    [items]
  );

  const statsLista = useMemo(() => estadisticasListaCotizacion(items), [items]);

  useEffect(() => {
    if (!items.length) return;
    const { perfiles, extras } = agruparPreviewCotizacionItems(items);
    const keys: Record<string, boolean> = {};
    for (const g of perfiles) keys[g.key] = false;
    if (extras.length > 0) keys['sueltos-preview'] = false;
    setGruposExpandidos((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(keys)) {
        if (next[k] === undefined) next[k] = false;
      }
      return next;
    });
  }, [items]);

  const todasLasKeysGrupos = useMemo(() => {
    const keys = gruposPerfil.map((g) => g.key);
    if (indicesExtras.length > 0) keys.push('sueltos-preview');
    return keys;
  }, [gruposPerfil, indicesExtras]);

  const todosGruposExpandidos =
    todasLasKeysGrupos.length > 0 && todasLasKeysGrupos.every((k) => gruposExpandidos[k]);

  const toggleGrupo = useCallback((key: string) => {
    setGruposExpandidos((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const togglePersonaExpand = useCallback((id: number) => {
    setPersonasExpandidas((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const commit = useCallback(
    (next: PreviewCotizacionItem[]) => {
      setItems(next);
      setPreviewCotizacionItems(next);
    },
    [setPreviewCotizacionItems]
  );

  /** Precio vigente de un examen (mismo valor en Personas, Perfiles y Lista plana). */
  const getPrecioGlobalPorExamenId = useCallback(
    (examenId: number): number => {
      const it = items.find((i) => Number(i.examen_id) === examenId);
      return it ? Number(it.precio_final) || 0 : 0;
    },
    [items]
  );

  const getPrecioBasePorExamenId = useCallback(
    (examenId: number): number => {
      const it = items.find((i) => Number(i.examen_id) === examenId);
      return it ? Number(it.precio_base) || 0 : 0;
    },
    [items]
  );

  /** Al editar en Personas, el precio se replica en todas las líneas con ese examen_id. */
  const aplicarPrecioGlobalPorExamenId = useCallback(
    (examenId: number, num: number, raw: string) => {
      const next = items.map((it) =>
        Number(it.examen_id) === examenId ? { ...it, precio_final: num } : it
      );
      commit(next);
      setPrecioRaw((prev) => {
        const out = { ...prev };
        for (const it of next) {
          if (Number(it.examen_id) === examenId) {
            out[itemKey(it)] = raw;
          }
        }
        return out;
      });
      setPrecioRawPorExamenId((prev) => ({ ...prev, [examenId]: raw }));
    },
    [items, commit]
  );

  const handlePrecioExamenGlobalChange = useCallback(
    (examenId: number, t: string) => {
      const soloNumerosYPunto = t.replace(',', '.').replace(/[^\d.]/g, '');
      const match = soloNumerosYPunto.match(/^\d*\.?\d{0,2}/);
      const valid = match ? match[0] : '';
      if (soloNumerosYPunto !== valid) return;
      const num = parseFloat(valid) || 0;
      aplicarPrecioGlobalPorExamenId(examenId, num, valid);
    },
    [aplicarPrecioGlobalPorExamenId]
  );

  /** Resumen mínimo: líneas, unidades, total. */
  const resumen = useMemo(() => {
    let unidades = 0;
    let total = 0;
    let totalBase = 0;
    let sinPrecio = 0;
    items.forEach((it) => {
      const cant = Math.max(0, Number(it.cantidad) || 0);
      const pFinal = Math.max(0, Number(it.precio_final) || 0);
      const pBase = Math.max(0, Number(it.precio_base) || 0);
      unidades += cant;
      total += pFinal * cant;
      totalBase += pBase * cant;
      if (pFinal <= 0) sinPrecio += 1;
    });
    return { unidades, total, totalBase, sinPrecio };
  }, [items]);

  const updateItem = useCallback(
    (idx: number, patch: Partial<PreviewCotizacionItem>) => {
      commit(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    },
    [items, commit]
  );

  const restablecerPrecios = useCallback(() => {
    commit(items.map((it) => ({ ...it, precio_final: Number(it.precio_base) || 0 })));
  }, [items, commit]);

  const adjuntar = useCallback(() => {
    if (items.length === 0) return;
    setPreviewCotizacionItems(items);
    setIncluirCotizacionDelArchivo(true);
    router.back();
  }, [items, setPreviewCotizacionItems, setIncluirCotizacionDelArchivo]);

  const quitarDelPedido = useCallback(() => {
    setIncluirCotizacionDelArchivo(false);
    router.back();
  }, [setIncluirCotizacionDelArchivo]);

  /**
   * Aplica precios extraídos desde un archivo. Hace match por nombre estricto
   * y, si no hay coincidencia exacta, usa el mejor score (>= 0.45) entre los
   * ítems actuales. Nunca duplica ni elimina líneas.
   */
  const aplicarPreciosImportados = useCallback(
    (precios: PrecioImportado[]): { actualizados: number; noEncontrados: number } => {
      const nombrePorIdx = items.map((it) =>
        nombreMostrar({
          tipo_item: it.tipo_item,
          perfil_id: it.perfil_id ?? null,
          tipo_emo: it.tipo_emo ?? null,
          examen_id: it.examen_id ?? null,
          nombre: it.nombre,
          cantidad: it.cantidad,
          precio_base: it.precio_base,
        } as ItemBase)
      );

      const usados = new Set<number>();
      const actualizaciones: Array<{ idx: number; precio: number }> = [];
      const noEncontrados: PrecioImportado[] = [];

      for (const p of precios) {
        let mejor: { idx: number; score: number } | null = null;
        for (let i = 0; i < items.length; i++) {
          if (usados.has(i)) continue;
          if (coincidenNombreExamenImport(p.texto, nombrePorIdx[i])) {
            mejor = { idx: i, score: 1 };
            break;
          }
        }
        if (!mejor) {
          for (let i = 0; i < items.length; i++) {
            if (usados.has(i)) continue;
            const s = scoreCoincidenciaExamenImport(p.texto, nombrePorIdx[i]);
            if (s >= 0.45 && (!mejor || s > mejor.score)) mejor = { idx: i, score: s };
          }
        }
        if (!mejor) {
          noEncontrados.push(p);
          continue;
        }
        usados.add(mejor.idx);
        actualizaciones.push({ idx: mejor.idx, precio: p.precio });
      }

      if (actualizaciones.length > 0) {
        const next = items.map((it, i) => {
          const u = actualizaciones.find((a) => a.idx === i);
          return u ? { ...it, precio_final: u.precio } : it;
        });
        commit(next);
      }

      return { actualizados: actualizaciones.length, noEncontrados: noEncontrados.length };
    },
    [items, commit]
  );

  const handleSubirArchivo = useCallback(async () => {
    if (items.length === 0 || importando) return;
    const preview = await elegirYParsear({ context: 'cotizacion' });
    if (!preview) return;
    const precios = extraerPreciosDesdeArchivo(preview);
    if (precios.length === 0) {
      setResultadoImport({
        fileName: preview.fileName,
        totalDetectados: 0,
        actualizados: 0,
        noEncontrados: 0,
      });
      return;
    }
    const { actualizados, noEncontrados } = aplicarPreciosImportados(precios);
    setResultadoImport({
      fileName: preview.fileName,
      totalDetectados: precios.length,
      actualizados,
      noEncontrados,
    });
  }, [items.length, importando, elegirYParsear, aplicarPreciosImportados]);

  const hayItems = items.length > 0;
  const hayBase =
    mostrarSeccionVendedor && resumen.totalBase > 0 && resumen.totalBase !== resumen.total;

  const renderTablaExamenRow = (
    it: PreviewCotizacionItem,
    idx: number,
    accent: string,
    opciones?: {
      origenTexto?: string;
      esAdicional?: boolean;
      rowKey?: string;
    }
  ) => {
    const cant = Math.max(0, Number(it.cantidad) || 0);
    const exId = Number(it.examen_id);
    const precioActual =
      exId > 0 ? getPrecioGlobalPorExamenId(exId) : Math.max(0, Number(it.precio_final) || 0);
    const baseBd = exId > 0 ? getPrecioBasePorExamenId(exId) : Math.max(0, Number(it.precio_base) || 0);
    const { icono: iconoAlerta, colorIcono, variacionMayor20, es20MasBarato } = estadoIconoPrecioBd(
      precioActual,
      baseBd,
      accent
    );
    const origenTexto = opciones?.origenTexto;
    const esAdicional = opciones?.esAdicional ?? false;

    return (
      <View
        key={opciones?.rowKey ?? `row-${idx}-${exId}-${it.perfil_origen_id ?? 'x'}`}
        style={[styles.examenRow, { borderBottomColor: accent + '15' }]}
      >
        <View style={styles.examenColNombre}>
          <ThemedText style={styles.examenNombre} numberOfLines={2}>
            {it.nombre}
          </ThemedText>
          {origenTexto ? (
            <ThemedText
              style={[
                styles.itemExtraMeta,
                esAdicional && { color: COLOR_ADICIONAL },
              ]}
              numberOfLines={2}
            >
              {origenTexto}
            </ThemedText>
          ) : null}
          {esAdicional && !origenTexto ? (
            <View
              style={[
                styles.miniChip,
                {
                  alignSelf: 'flex-start',
                  marginTop: 4,
                  borderColor: COLOR_ADICIONAL + '55',
                  backgroundColor: COLOR_ADICIONAL + '12',
                },
              ]}
            >
              <ThemedText style={[styles.miniChipText, { color: COLOR_ADICIONAL }]}>
                Adicional
              </ThemedText>
            </View>
          ) : null}
        </View>
        <View style={styles.examenColCant}>
          <ThemedText style={styles.examenCantidad}>{cant}</ThemedText>
        </View>
        {mostrarSeccionVendedor ? <CeldaPrecioBase precioBase={baseBd} accent={accent} /> : null}
        <View style={styles.examenColPrecio}>
          <View style={styles.precioConIcono}>
            {mostrarSeccionVendedor ? (
              <IconoVariacionPrecio icono={iconoAlerta} colorIcono={colorIcono} />
            ) : null}
            <TextInput
              style={[
                styles.input,
                styles.inputCompact,
                { borderColor: accent + '40', backgroundColor: inputBg },
                mostrarSeccionVendedor &&
                  (variacionMayor20 || es20MasBarato) &&
                  styles.inputWarning,
                mostrarSeccionVendedor && es20MasBarato && styles.inputDanger,
              ]}
              keyboardType="decimal-pad"
              value={
                exId > 0
                  ? (precioRawPorExamenId[exId] ?? (precioActual > 0 ? precioActual.toFixed(2) : ''))
                  : (precioRaw[itemKey(it)] ?? (precioActual > 0 ? precioActual.toFixed(2) : ''))
              }
              onChangeText={(t) => {
                const cleaned = t.replace(',', '.').replace(/[^\d.]/g, '');
                const match = cleaned.match(/^\d*\.?\d{0,2}/);
                const valid = match ? match[0] : '';
                if (cleaned !== valid) return;
                const num = parseFloat(valid || '0') || 0;
                if (exId > 0) {
                  handlePrecioExamenGlobalChange(exId, valid);
                } else {
                  const k = itemKey(it);
                  setPrecioRaw((prev) => ({ ...prev, [k]: valid }));
                  updateItem(idx, { precio_final: num });
                }
              }}
              onBlur={() => {
                if (exId <= 0) {
                  const k = itemKey(it);
                  setPrecioRaw((prev) => {
                    const { [k]: _drop, ...rest } = prev;
                    return rest;
                  });
                }
              }}
              selectTextOnFocus
            />
          </View>
        </View>
      </View>
    );
  };

  const renderGrupoCard = (params: {
    groupKey: string;
    titulo: string;
    accent: string;
    icon: keyof typeof Ionicons.glyphMap;
    tipoEmo?: string | null;
    cantidad: number;
    subtotal: number;
    children: ReactNode;
  }) => {
    const expandido = !!gruposExpandidos[params.groupKey];
    return (
      <View
        style={[
          styles.grupoPerfilCard,
          {
            borderColor: params.accent + '35',
            backgroundColor: cardBackground,
            borderLeftColor: params.accent,
          },
        ]}
      >
        <Pressable
          onPress={() => toggleGrupo(params.groupKey)}
          style={({ pressed }) => [
            styles.grupoPerfilHeader,
            pressed && { backgroundColor: params.accent + '08' },
          ]}
        >
          <View style={[styles.grupoPerfilIcon, { backgroundColor: params.accent + '18' }]}>
            <Ionicons name={params.icon} size={16} color={params.accent} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <ThemedText style={styles.grupoPerfilNombre} numberOfLines={2}>
              {params.titulo}
            </ThemedText>
            <View style={styles.grupoPerfilMetaRow}>
              {params.tipoEmo ? (
                <View
                  style={[
                    styles.miniChip,
                    { borderColor: params.accent + '55', backgroundColor: params.accent + '12' },
                  ]}
                >
                  <ThemedText style={[styles.miniChipText, { color: params.accent }]}>
                    EMO {labelTipoEmo(params.tipoEmo)}
                  </ThemedText>
                </View>
              ) : null}
              <ThemedText style={[styles.grupoPerfilMeta, { color: mutedText }]}>
                {params.cantidad} examen{params.cantidad === 1 ? '' : 'es'}
              </ThemedText>
            </View>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <ThemedText style={[styles.grupoPerfilSubtotal, { color: params.accent }]}>
              {fmt(params.subtotal)}
            </ThemedText>
          </View>
          <View style={[styles.grupoChevron, { backgroundColor: params.accent + '12' }]}>
            <Ionicons
              name={expandido ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={params.accent}
            />
          </View>
        </Pressable>
        {expandido ? (
          <>
            <View
              style={[
                styles.grupoExamenHeader,
                { backgroundColor: params.accent + '0c', borderBottomColor: params.accent + '20' },
              ]}
            >
              <View style={styles.examenColNombre}>
                <ThemedText style={[styles.examenHeaderText, { color: params.accent }]}>
                  Examen
                </ThemedText>
              </View>
              <View style={styles.examenColCant}>
                <ThemedText style={[styles.examenHeaderText, { color: params.accent }]}>
                  Cant.
                </ThemedText>
              </View>
              {mostrarSeccionVendedor ? <HeaderPrecioBase accent={params.accent} /> : null}
              <View style={styles.examenColPrecio}>
                <ThemedText
                  style={[
                    styles.examenHeaderText,
                    styles.examenHeaderRight,
                    { color: params.accent },
                  ]}
                >
                  Precio
                </ThemedText>
              </View>
            </View>
            {params.children}
          </>
        ) : null}
      </View>
    );
  };

  const renderTablaListaCard = (accent: string, children: ReactNode) => (
    <View
      style={[
        styles.grupoPerfilCard,
        {
          borderColor: accent + '35',
          backgroundColor: cardBackground,
          borderLeftColor: accent,
        },
      ]}
    >
      <View
        style={[
          styles.grupoExamenHeader,
          { backgroundColor: accent + '0c', borderBottomColor: accent + '20' },
        ]}
      >
        <View style={styles.examenColNombre}>
          <ThemedText style={[styles.examenHeaderText, { color: accent }]}>Examen</ThemedText>
        </View>
        <View style={styles.examenColCant}>
          <ThemedText style={[styles.examenHeaderText, { color: accent }]}>Cant.</ThemedText>
        </View>
        {mostrarSeccionVendedor ? <HeaderPrecioBase accent={accent} /> : null}
        <View style={styles.examenColPrecio}>
          <ThemedText
            style={[styles.examenHeaderText, styles.examenHeaderRight, { color: accent }]}
          >
            Precio
          </ThemedText>
        </View>
      </View>
      {children}
    </View>
  );

  return (
    <TuSaludScreenShell
      title="Revisar cotización"
      onBack={() => router.back()}
      headerSubtitle={
        <ThemedText style={[styles.subtitle, { color: mutedText }]}>
          {incluirCotizacionDelArchivo
            ? 'Cotización adjunta al pedido. Ajuste precios y vuelva a adjuntar, o quítela del pedido.'
            : 'Ajusta cantidad y precio. Solo se incluirá al pedido al pulsar «Adjuntar al pedido».'}
        </ThemedText>
      }
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{ showsVerticalScrollIndicator: true }}
      footer={
        <View
          style={[
            styles.footer,
            { borderTopColor: primaryColor + '22', backgroundColor: cardBackground },
          ]}
        >
          <View style={[styles.footerRow, compact && styles.footerRowStack]}>
            <View style={styles.footerTotalBlock}>
              <ThemedText style={[styles.footerTotalLabel, { color: mutedText }]}>Total</ThemedText>
              <ThemedText style={[styles.footerTotalValue, { color: primaryColor }]}>
                {fmt(resumen.total)}
              </ThemedText>
            </View>
            <View style={[styles.footerActions, compact && styles.footerActionsStack]}>
              {incluirCotizacionDelArchivo ? (
                <TouchableOpacity
                  style={[
                    styles.btnSecondary,
                    compact && styles.btnSecondaryStack,
                    { borderColor: '#b91c1c55' },
                  ]}
                  onPress={quitarDelPedido}
                  activeOpacity={0.85}
                >
                  <Ionicons name="close-circle-outline" size={18} color="#b91c1c" />
                  <ThemedText style={styles.btnSecondaryText}>Quitar del pedido</ThemedText>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[
                  styles.btnPrimary,
                  compact && styles.btnPrimaryStack,
                  {
                    backgroundColor: hayItems ? primaryColor : primaryColor + '55',
                  },
                  hayItems && styles.btnPrimaryElevated,
                ]}
                disabled={!hayItems}
                onPress={adjuntar}
                activeOpacity={0.85}
              >
                <Ionicons name="checkmark-done-outline" size={20} color="#fff" />
                <ThemedText style={styles.btnPrimaryText}>
                  {incluirCotizacionDelArchivo ? 'Actualizar adjuntación' : 'Adjuntar al pedido'}
                </ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      }
    >
      {/*
       * Panel de resumen (4 stats horizontales): orden visual claro y consistente.
       * No se muestra cuando aún no hay líneas (se sustituye por el estado vacío).
       */}
      {hayItems ? (
        <View
          style={[
            styles.summaryCard,
            { borderColor: primaryColor + '22', backgroundColor: cardBackground },
          ]}
        >
          <View style={styles.summaryStatsRow}>
            <View style={styles.summaryStat}>
              <ThemedText style={[styles.summaryValue, { color: textColor }]}>
                {statsLista.examenesUnicos}
              </ThemedText>
              <ThemedText style={[styles.summaryLabel, { color: mutedText }]}>
                {statsLista.examenesUnicos === 1 ? 'examen' : 'exámenes'}
              </ThemedText>
            </View>
            <View style={[styles.summaryDivider, { backgroundColor: dividerColor }]} />
            <View style={styles.summaryStat}>
              <ThemedText style={[styles.summaryValue, { color: textColor }]}>
                {statsLista.unidades}
              </ThemedText>
              <ThemedText style={[styles.summaryLabel, { color: mutedText }]}>unidades</ThemedText>
            </View>
            <View style={[styles.summaryDivider, { backgroundColor: dividerColor }]} />
            <View style={styles.summaryStat}>
              <ThemedText style={[styles.summaryValue, { color: '#b45309' }]}>
                {resumen.sinPrecio}
              </ThemedText>
              <ThemedText style={[styles.summaryLabel, { color: mutedText }]}>sin precio</ThemedText>
            </View>
            <View style={[styles.summaryDivider, { backgroundColor: dividerColor }]} />
            <View style={styles.summaryStat}>
              <ThemedText style={[styles.summaryValue, { color: primaryColor }]}>
                {fmt(resumen.total)}
              </ThemedText>
              <ThemedText style={[styles.summaryLabel, { color: mutedText }]}>total</ThemedText>
            </View>
          </View>
        </View>
      ) : null}

      {/*
       * Barra de acciones: subir archivo (extracción de precios automática) +
       * restablecer precios. Solo visible cuando hay líneas (acciones aplican
       * sobre la lista existente).
       */}
      {hayItems ? (
        <View
          style={[
            styles.actionsCard,
            { borderColor: primaryColor + '22', backgroundColor: cardBackground },
          ]}
        >
          <View style={styles.actionsHeader}>
            <View style={[styles.actionsHeaderIcon, { backgroundColor: primaryColor + '14' }]}>
              <Ionicons name="cloud-upload-outline" size={18} color={primaryColor} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ThemedText style={[styles.actionsTitle, { color: textColor }]}>
                Asignar precios desde archivo
              </ThemedText>
              <ThemedText style={[styles.actionsHint, { color: mutedText }]}>
                Sube un PDF o Excel con la lista de precios y se aplicarán por nombre a los
                ítems de la cotización.
              </ThemedText>
            </View>
          </View>
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={[
                styles.btnImport,
                {
                  backgroundColor: primaryColor,
                  opacity: importando ? 0.78 : 1,
                },
              ]}
              onPress={handleSubirArchivo}
              disabled={importando}
              activeOpacity={0.85}
            >
              {importando ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="document-attach-outline" size={18} color="#fff" />
              )}
              <ThemedText style={styles.btnImportText}>
                {importando ? 'Procesando…' : 'Subir archivo de precios'}
              </ThemedText>
            </TouchableOpacity>
            {hayBase ? (
              <TouchableOpacity
                style={[
                  styles.btnGhostInline,
                  { borderColor: primaryColor + '40', backgroundColor: primaryColor + '0E' },
                ]}
                onPress={restablecerPrecios}
                activeOpacity={0.8}
                accessibilityLabel="Restablecer precios del catálogo"
              >
                <Ionicons name="refresh-outline" size={15} color={primaryColor} />
                <ThemedText style={[styles.btnGhostInlineText, { color: primaryColor }]}>
                  Restablecer
                </ThemedText>
              </TouchableOpacity>
            ) : null}
          </View>
          {resultadoImport ? (
            <View
              style={[
                styles.importResult,
                {
                  borderColor: primaryColor + '30',
                  backgroundColor: primaryColor + '0C',
                },
              ]}
            >
              <Ionicons
                name={
                  resultadoImport.totalDetectados === 0
                    ? 'alert-circle-outline'
                    : 'checkmark-circle-outline'
                }
                size={16}
                color={resultadoImport.totalDetectados === 0 ? '#b45309' : '#059669'}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <ThemedText
                  style={[styles.importResultTitle, { color: textColor }]}
                  numberOfLines={1}
                >
                  {resultadoImport.fileName}
                </ThemedText>
                {resultadoImport.totalDetectados === 0 ? (
                  <ThemedText style={[styles.importResultBody, { color: mutedText }]}>
                    No se detectaron precios en el archivo.
                  </ThemedText>
                ) : (
                  <ThemedText style={[styles.importResultBody, { color: mutedText }]}>
                    {resultadoImport.actualizados} actualizado
                    {resultadoImport.actualizados === 1 ? '' : 's'} ·{' '}
                    {resultadoImport.noEncontrados} sin coincidencia ·{' '}
                    {resultadoImport.totalDetectados} detectado
                    {resultadoImport.totalDetectados === 1 ? '' : 's'}
                  </ThemedText>
                )}
              </View>
              <TouchableOpacity
                onPress={() => setResultadoImport(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Cerrar mensaje"
              >
                <Ionicons name="close" size={16} color={mutedText} />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {hayItems ? <CotizacionVistaModoChips value={modoVista} onChange={setModoVista} /> : null}

      {/* Encabezado de sección de ítems. */}
      {hayItems ? (
        <View style={styles.sectionHead}>
          <ThemedText style={[styles.sectionTitle, { color: textColor }]}>Ítems</ThemedText>
          <ThemedText style={[styles.sectionCount, { color: mutedText }]}>
            {statsLista.unidades}{' '}
            {statsLista.unidades === 1 ? 'examen' : 'exámenes'}
          </ThemedText>
        </View>
      ) : null}

      {/* Lista de líneas o estado vacío. */}
      {!hayItems ? (
        <View
          style={[
            styles.emptyCard,
            { borderColor: primaryColor + '25', backgroundColor: cardBackground },
          ]}
        >
          <View style={[styles.emptyIconWrap, { backgroundColor: primaryColor + '14' }]}>
            <Ionicons name="document-text-outline" size={30} color={primaryColor} />
          </View>
          <ThemedText style={[styles.emptyTitle, { color: textColor }]}>Sin ítems</ThemedText>
          <ThemedText style={[styles.emptyBody, { color: mutedText }]}>
            Vuelve al pedido y asigna exámenes o perfiles EMO antes de revisar la cotización.
          </ThemedText>
          <TouchableOpacity
            style={[styles.btnGhost, { borderColor: primaryColor + '50' }]}
            onPress={() => router.back()}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={15} color={primaryColor} />
            <ThemedText style={[styles.btnGhostText, { color: primaryColor }]}>
              Volver al pedido
            </ThemedText>
          </TouchableOpacity>
        </View>
      ) : modoVista === 'PERSONAS' ? (
        <PersonasPedidoPanel
          pacientes={pacientesParaVista}
          loading={loadingPacientes}
          expandidas={personasExpandidas}
          onToggle={togglePersonaExpand}
          mostrarOrigenExamen
          editablePrecios
          verPreciosCotizacion={mostrarSeccionVendedor}
          mostrarReferenciaBd={mostrarSeccionVendedor}
          getPrecioExamen={getPrecioGlobalPorExamenId}
          getPrecioBase={mostrarSeccionVendedor ? getPrecioBasePorExamenId : undefined}
          precioRawPorExamen={precioRawPorExamenId}
          onPrecioChange={handlePrecioExamenGlobalChange}
          inputSurfaceColor={inputBg}
          primaryColor={primaryColor}
        />
      ) : modoVista === 'PLANA' ? (
        renderTablaListaCard(
          primaryColor,
          itemsListaAgregados.map(({ item, listaOrigenResumen }, idx) => {
            const origenTexto = textoResumenListaOrigen(listaOrigenResumen);
            const exId = Number(item.examen_id);
            return renderTablaExamenRow(
              item,
              idx,
              primaryColor,
              {
                origenTexto,
                esAdicional: origenTexto === 'Adicional',
                rowKey: `lista-${exId}`,
              }
            );
          })
        )
      ) : (
        <View style={{ gap: 14 }}>
          {todasLasKeysGrupos.length > 1 ? (
            <View style={styles.gruposToggleRow}>
              <TouchableOpacity
                onPress={() => {
                  if (todosGruposExpandidos) {
                    setGruposExpandidos({});
                  } else {
                    const next: Record<string, boolean> = {};
                    todasLasKeysGrupos.forEach((k) => {
                      next[k] = true;
                    });
                    setGruposExpandidos(next);
                  }
                }}
                style={[styles.gruposToggleBtn, { borderColor: primaryColor + '40' }]}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={todosGruposExpandidos ? 'contract-outline' : 'expand-outline'}
                  size={14}
                  color={primaryColor}
                />
                <ThemedText style={[styles.gruposToggleText, { color: primaryColor }]}>
                  {todosGruposExpandidos ? 'Colapsar todo' : 'Expandir todo'}
                </ThemedText>
              </TouchableOpacity>
            </View>
          ) : null}

          {gruposPerfil.map((grupo) => {
            const subtotal = grupo.indices.reduce((s, i) => {
              const it = items[i];
              if (!it) return s;
              const exId = Number(it.examen_id);
              const p = exId > 0 ? getPrecioGlobalPorExamenId(exId) : Number(it.precio_final) || 0;
              return s + p * (Number(it.cantidad) || 0);
            }, 0);
            const unidades = grupo.indices.reduce(
              (acc, i) => acc + (Number(items[i]?.cantidad) || 0),
              0
            );
            return (
              <View key={grupo.key}>
                {renderGrupoCard({
                  groupKey: grupo.key,
                  titulo: grupo.nombre,
                  accent: COLOR_PERFIL,
                  icon: 'albums-outline',
                  tipoEmo: grupo.tipoEmo,
                  cantidad: unidades,
                  subtotal,
                  children: grupo.indices.map((idx) =>
                    renderTablaExamenRow(items[idx], idx, COLOR_PERFIL, {
                      rowKey: `perfil-${grupo.key}-${idx}`,
                    })
                  ),
                })}
              </View>
            );
          })}

          {indicesExtras.length > 0 ? (
            <View key="sueltos-preview">
              {renderGrupoCard({
                groupKey: 'sueltos-preview',
                titulo: 'Exámenes adicionales',
                accent: COLOR_ADICIONAL,
                icon: 'flask-outline',
                cantidad: indicesExtras.reduce(
                  (acc, idx) => acc + (Number(items[idx]?.cantidad) || 0),
                  0
                ),
                subtotal: indicesExtras.reduce((acc, idx) => {
                  const it = items[idx];
                  if (!it) return acc;
                  const exId = Number(it.examen_id);
                  const p = exId > 0 ? getPrecioGlobalPorExamenId(exId) : Number(it.precio_final) || 0;
                  return acc + p * (Number(it.cantidad) || 0);
                }, 0),
                children: indicesExtras.map((idx) =>
                  renderTablaExamenRow(items[idx], idx, COLOR_ADICIONAL, {
                    esAdicional: true,
                    rowKey: `adicional-${idx}`,
                  })
                ),
              })}
            </View>
          ) : null}
        </View>
      )}

      <View style={{ height: 12 }} />
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 13, lineHeight: 19, marginTop: 0 },
  scrollContent: { paddingTop: 12, paddingBottom: 36, gap: 12 },

  /** Resumen superior (4 stats horizontales). */
  summaryCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  summaryStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryStat: { flex: 1, alignItems: 'center', gap: 4 },
  summaryValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  summaryLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  summaryDivider: { width: 1, height: 30 },

  /** Card de acciones. */
  actionsCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 12,
  },
  actionsHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  actionsHeaderIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsTitle: { fontSize: 14, fontWeight: '800', letterSpacing: -0.2 },
  actionsHint: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  btnImport: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    flexShrink: 1,
  },
  btnImportText: { color: '#fff', fontSize: 13, fontWeight: '800', letterSpacing: -0.1 },
  btnGhostInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  btnGhostInlineText: { fontSize: 12, fontWeight: '700' },

  importResult: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
  },
  importResultTitle: { fontSize: 12.5, fontWeight: '800' },
  importResultBody: { fontSize: 12, fontWeight: '500', marginTop: 1 },

  /** Encabezado sección ítems. */
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  sectionCount: { fontSize: 12, fontWeight: '700' },

  /** Card vacío. */
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 22,
    borderRadius: 14,
    borderWidth: 1,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginBottom: 4 },
  emptyBody: { fontSize: 13, textAlign: 'center', marginBottom: 16, maxWidth: 360 },
  btnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
  },
  btnGhostText: { fontSize: 13, fontWeight: '700' },

  grupoPerfilCard: {
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: 14,
    overflow: 'hidden',
  },
  grupoPerfilHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  grupoPerfilIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grupoPerfilNombre: { fontSize: 14, fontWeight: '700' },
  grupoPerfilMeta: { fontSize: 11, opacity: 0.7 },
  grupoPerfilMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  miniChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  miniChipText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  grupoPerfilSubtotal: { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  grupoChevron: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  gruposToggleRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: -6,
  },
  gruposToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  gruposToggleText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  grupoExamenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1.5,
  },
  examenHeaderText: { fontSize: 12, fontWeight: '700' },
  examenHeaderRight: { textAlign: 'right' },
  examenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
  },
  examenColNombre: { flex: 1, minWidth: 0, paddingRight: 6 },
  examenColCant: { width: 36, alignItems: 'center', justifyContent: 'center' },
  examenColPrecio: { width: 108, alignItems: 'flex-end', justifyContent: 'center', minWidth: 108 },
  precioConIcono: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  examenNombre: { fontSize: 13, fontWeight: '600' },
  examenCantidad: { fontSize: 14, fontWeight: '600' },
  itemExtraMeta: { fontSize: 11, lineHeight: 15, opacity: 0.72, marginTop: 4 },
  precioBaseText: { fontSize: 14, fontWeight: '600' },
  input: {
    borderWidth: 1.5,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 8,
    fontSize: 15,
    textAlign: 'right',
  },
  inputCompact: { minWidth: 62, width: 62 },
  inputWarning: { borderColor: '#cc8800' },
  inputDanger: { borderColor: '#c53030' },

  /** Footer. */
  footer: {
    padding: 14,
    paddingBottom: Platform.OS === 'ios' ? 26 : 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  footerRowStack: { flexDirection: 'column', alignItems: 'stretch' },
  footerTotalBlock: { flexShrink: 1 },
  footerTotalLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    marginBottom: 1,
  },
  footerTotalValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  footerActionsStack: { flexDirection: 'column', alignItems: 'stretch', width: '100%' },

  btnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  btnSecondaryStack: { width: '100%' },
  btnSecondaryText: { color: '#b91c1c', fontSize: 14, fontWeight: '700' },

  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  btnPrimaryStack: { width: '100%' },
  btnPrimaryElevated: {
    shadowColor: '#0c4a6e',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 5,
  },
  btnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
