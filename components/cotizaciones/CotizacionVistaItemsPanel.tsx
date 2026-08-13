import { Fragment, useCallback, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { PersonasPedidoPanel } from '@/components/pedidos/PersonasPedidoPanel';
import type { PreviewCotizacionItem } from '@/contexts/VentasContext';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';
import {
  textoResumenListaOrigen,
  type GrupoPerfilCotizacion,
  type ModoVistaCotizacion,
  type ResumenPerfilOrigenLista,
} from '@/lib/cotizacionPreview';
import { labelTipoEmo } from '@/lib/items';
import {
  CeldaPrecioBase,
  estadoIconoPrecioBd,
  HeaderPrecioBase,
} from '@/components/cotizaciones/PrecioBaseColumn';
import { examenFilaCompactStyles as compactS } from '@/components/cotizaciones/examenFilaCompactStyles';
import { useIsDesktop } from '@/hooks/use-is-web';

const COLOR_PERFIL = '#7c3aed';
const COLOR_ADICIONAL = '#ea580c';

export type CotizacionListaRow = {
  examenId: number;
  nombre: string;
  cantidad: number;
  precio_final: number;
  listaOrigenResumen: ResumenPerfilOrigenLista[];
};

type Props = {
  modoVista: ModoVistaCotizacion;
  hayItems: boolean;
  readOnly: boolean;
  puedeEditarPrecios: boolean;
  mostrarReferenciaBd: boolean;
  headerAccent: string;
  cardBackground: string;
  textColor: string;
  mutedText: string;
  borderSoft: string;
  inputSurfaceColor: string;
  pacientes: PacienteFacturaVista[];
  loadingPacientes: boolean;
  personasExpandidas: Set<number>;
  onTogglePersona: (id: number) => void;
  getPrecioExamen: (examenId: number) => number;
  getPrecioBase: (examenId: number) => number;
  precioRawPorExamen: Record<number, string>;
  onPrecioChange: (examenId: number, t: string) => void;
  itemsListaFiltrados: CotizacionListaRow[];
  buscarTexto: string;
  soloVariacion: boolean;
  previewItems: PreviewCotizacionItem[];
  previewPasaFiltro: (idx: number) => boolean;
  gruposPerfil: GrupoPerfilCotizacion[];
  indicesExtras: number[];
  gruposExpandidos: Record<string, boolean>;
  onToggleGrupo: (key: string) => void;
  estadoGruposCargando: boolean;
  usarVistaPorGrupos: boolean;
  emptyReadOnlyMsg: string;
  emptyEditableMsg: string;
  /**
   * Regla nueva: cuando es `false` (cliente sin permiso de ver detalle), se
   * ocultan los precios por examen individual. Se conservan los subtotales por
   * perfil (visibles en la cabecera del grupo). Default `true` para no romper
   * llamadores existentes (vendedor / paso 3 del wizard).
   */
  mostrarPreciosIndividuales?: boolean;
  /** Permite quitar perfiles/exámenes (borra de la cotización local). */
  puedeEliminar?: boolean;
  onEliminarExamen?: (examenId: number, meta?: { perfilId?: number | null; tipoEmo?: string | null }) => void;
  onEliminarGrupoPerfil?: (perfilId: number, tipoEmo: string | null) => void;
  onEliminarExtras?: () => void;
};

export function CotizacionVistaItemsPanel({
  modoVista,
  hayItems,
  readOnly,
  puedeEditarPrecios,
  mostrarReferenciaBd,
  headerAccent,
  cardBackground,
  textColor,
  mutedText,
  borderSoft,
  inputSurfaceColor,
  pacientes,
  loadingPacientes,
  personasExpandidas,
  onTogglePersona,
  getPrecioExamen,
  getPrecioBase,
  precioRawPorExamen,
  onPrecioChange,
  itemsListaFiltrados,
  buscarTexto,
  soloVariacion,
  previewItems,
  previewPasaFiltro,
  gruposPerfil,
  indicesExtras,
  gruposExpandidos,
  onToggleGrupo,
  estadoGruposCargando,
  usarVistaPorGrupos,
  emptyReadOnlyMsg,
  emptyEditableMsg,
  mostrarPreciosIndividuales = true,
  puedeEliminar = false,
  onEliminarExamen,
  onEliminarGrupoPerfil,
  onEliminarExtras,
}: Props) {
  const compact = !useIsDesktop();

  const renderPrecioCell = useCallback(
    (opts: {
      exId: number;
      precioActual: number;
      baseBd: number;
      accent: string;
      editable: boolean;
    }) => {
      const { variacionMayor20, es20MasBarato } =
        estadoIconoPrecioBd(opts.precioActual, opts.baseBd, opts.accent);
      if (opts.editable && !readOnly && opts.exId > 0) {
        return (
          <TextInput
            style={[
              styles.input,
              compact ? compactS.inputFull : styles.inputCompact,
              { borderColor: opts.accent + '40', backgroundColor: inputSurfaceColor },
              mostrarReferenciaBd &&
                (variacionMayor20 || es20MasBarato) &&
                styles.inputWarning,
              mostrarReferenciaBd && es20MasBarato && styles.inputDanger,
            ]}
            keyboardType="decimal-pad"
            value={precioRawPorExamen[opts.exId] ?? String(opts.precioActual)}
            onChangeText={(t) => onPrecioChange(opts.exId, t)}
          />
        );
      }
      return (
        <ThemedText style={styles.precioBaseText}>S/ {opts.precioActual.toFixed(2)}</ThemedText>
      );
    },
    [
      compact,
      inputSurfaceColor,
      mostrarReferenciaBd,
      onPrecioChange,
      precioRawPorExamen,
      readOnly,
    ]
  );

  const renderExamenRow = useCallback(
    (it: PreviewCotizacionItem, idx: number, accent: string) => {
      const exId = Number(it.examen_id);
      const precioActual = exId > 0 ? getPrecioExamen(exId) : Number(it.precio_final) || 0;
      const baseBd = exId > 0 ? getPrecioBase(exId) : Number(it.precio_base) || 0;
      const nombre = (
        <ThemedText style={styles.examenNombre} numberOfLines={compact ? 3 : 2}>
          {it.nombre}
        </ThemedText>
      );
      const precioNode = renderPrecioCell({
        exId,
        precioActual,
        baseBd,
        accent,
        editable: puedeEditarPrecios,
      });
      const deleteNode =
        puedeEliminar && !readOnly && onEliminarExamen && exId > 0 ? (
          <TouchableOpacity
            onPress={() =>
              onEliminarExamen(exId, {
                perfilId: it.perfil_origen_id ?? it.perfil_id ?? null,
                tipoEmo: it.perfil_origen_tipo_emo ?? it.tipo_emo ?? null,
              })
            }
            hitSlop={8}
            style={[styles.deleteBtnRow, { backgroundColor: '#dc262610' }]}
            accessibilityLabel="Eliminar examen"
          >
            <Ionicons name="trash-outline" size={15} color="#dc2626" />
          </TouchableOpacity>
        ) : null;

      if (compact) {
        return (
          <View
            key={`preview-row-${idx}-${exId}`}
            style={[compactS.row, { borderBottomColor: accent + '15' }]}
          >
            <View style={[compactS.nombreBlock, { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>{nombre}</View>
              {deleteNode}
            </View>
            <View style={compactS.controlsRow}>
              <View style={compactS.field}>
                <ThemedText style={compactS.fieldLabel}>Cant.</ThemedText>
                <ThemedText style={compactS.cantValue}>{it.cantidad}</ThemedText>
              </View>
              {mostrarReferenciaBd ? (
                <View style={compactS.field}>
                  <ThemedText style={compactS.fieldLabel}>P. base</ThemedText>
                  <CeldaPrecioBase
                    precioBase={baseBd}
                    precioActual={precioActual}
                    accent={accent}
                    compact
                  />
                </View>
              ) : null}
              <View style={compactS.fieldPrecio}>
                <ThemedText style={compactS.fieldLabel}>Precio</ThemedText>
                {precioNode}
              </View>
            </View>
          </View>
        );
      }

      return (
        <View
          key={`preview-row-${idx}-${exId}`}
          style={[styles.examenRow, { borderBottomColor: accent + '15' }]}
        >
          <View style={styles.examenColNombre}>{nombre}</View>
          <View style={styles.examenColCant}>
            <ThemedText style={styles.examenCantidad}>{it.cantidad}</ThemedText>
          </View>
          {mostrarReferenciaBd ? (
            <CeldaPrecioBase
              precioBase={baseBd}
              precioActual={precioActual}
              accent={accent}
            />
          ) : null}
          <View style={styles.examenColPrecio}>{precioNode}</View>
          {deleteNode}
        </View>
      );
    },
    [
      compact,
      getPrecioBase,
      getPrecioExamen,
      mostrarReferenciaBd,
      puedeEditarPrecios,
      puedeEliminar,
      onEliminarExamen,
      readOnly,
      renderPrecioCell,
    ]
  );

  const renderGrupoCard = useCallback(
    (params: {
      groupKey: string;
      titulo: string;
      accent: string;
      icon: keyof typeof Ionicons.glyphMap;
      tipoEmo?: string | null;
      tiposEmo?: string[];
      cantidad: number;
      subtotal: number;
      perfilId?: number | null;
      onEliminar?: () => void;
      children: ReactNode;
    }) => {
      const expandido = gruposExpandidos[params.groupKey] === true;
      const chipsTipo =
        params.tiposEmo && params.tiposEmo.length > 0
          ? params.tiposEmo
          : params.tipoEmo
            ? [params.tipoEmo]
            : [];
      const puedeBorrarGrupo =
        puedeEliminar &&
        !readOnly &&
        ((params.groupKey === 'extras' && onEliminarExtras) ||
          Boolean(params.onEliminar) ||
          (params.perfilId != null &&
            Number(params.perfilId) > 0 &&
            onEliminarGrupoPerfil));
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
            onPress={() => onToggleGrupo(params.groupKey)}
            style={({ pressed }) => [
              styles.grupoPerfilHeader,
              pressed && { backgroundColor: params.accent + '08' },
            ]}
          >
            <View style={[styles.grupoPerfilIcon, { backgroundColor: params.accent + '18' }]}>
              <Ionicons name={params.icon} size={16} color={params.accent} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <ThemedText style={[styles.grupoPerfilNombre, { color: textColor }]} numberOfLines={2}>
                {params.titulo}
              </ThemedText>
              <View style={styles.grupoPerfilMetaRow}>
                {chipsTipo.map((t) => (
                  <View
                    key={`${params.groupKey}-tipo-${t}`}
                    style={[
                      styles.miniChip,
                      { borderColor: params.accent + '55', backgroundColor: params.accent + '12' },
                    ]}
                  >
                    <ThemedText style={[styles.miniChipText, { color: params.accent }]}>
                      {labelTipoEmo(t as never)}
                    </ThemedText>
                  </View>
                ))}
                <ThemedText style={[styles.grupoPerfilMeta, { color: mutedText }]}>
                  {params.cantidad} examen{params.cantidad === 1 ? '' : 'es'}
                </ThemedText>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <ThemedText style={[styles.grupoPerfilSubtotal, { color: params.accent }]}>
                S/ {params.subtotal.toFixed(2)}
              </ThemedText>
            </View>
            {puedeBorrarGrupo ? (
              <TouchableOpacity
                onPress={(e) => {
                  e?.stopPropagation?.();
                  if (params.groupKey === 'extras') {
                    onEliminarExtras?.();
                    return;
                  }
                  if (params.onEliminar) {
                    params.onEliminar();
                    return;
                  }
                  if (params.perfilId != null) {
                    onEliminarGrupoPerfil?.(Number(params.perfilId), params.tipoEmo ?? null);
                  }
                }}
                hitSlop={8}
                style={[styles.deleteBtn, { backgroundColor: '#dc262612' }]}
                accessibilityLabel="Eliminar perfil"
              >
                <Ionicons name="trash-outline" size={16} color="#dc2626" />
              </TouchableOpacity>
            ) : null}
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
              {!compact ? (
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
                  {mostrarReferenciaBd ? <HeaderPrecioBase accent={params.accent} /> : null}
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
                  {puedeEliminar && !readOnly ? <View style={styles.examenColAccion} /> : null}
                </View>
              ) : null}
              <View style={styles.grupoExamenes}>{params.children}</View>
            </>
          ) : null}
        </View>
      );
    },
    [
      cardBackground,
      compact,
      gruposExpandidos,
      mutedText,
      mostrarReferenciaBd,
      onToggleGrupo,
      textColor,
      puedeEliminar,
      readOnly,
      onEliminarExtras,
      onEliminarGrupoPerfil,
    ]
  );

  if (!hayItems) {
    return (
      <View style={[styles.emptyGrupo, { borderColor: headerAccent + '25', backgroundColor: cardBackground }]}>
        <Ionicons name="list-outline" size={32} color={headerAccent + '70'} />
        <ThemedText style={[styles.emptyGrupoTitle, { color: textColor }]}>
          {readOnly ? emptyReadOnlyMsg : emptyEditableMsg}
        </ThemedText>
      </View>
    );
  }

  if (modoVista === 'PERSONAS') {
    return (
      <PersonasPedidoPanel
        pacientes={pacientes}
        loading={loadingPacientes}
        expandidas={personasExpandidas}
        onToggle={onTogglePersona}
        editablePrecios={puedeEditarPrecios}
        verPreciosCotizacion={mostrarReferenciaBd}
        mostrarReferenciaBd={mostrarReferenciaBd}
        mostrarOrigenExamen={mostrarReferenciaBd}
        getPrecioExamen={getPrecioExamen}
        getPrecioBase={getPrecioBase}
        precioRawPorExamen={precioRawPorExamen}
        onPrecioChange={onPrecioChange}
        inputSurfaceColor={inputSurfaceColor}
        primaryColor={headerAccent}
        mostrarPreciosIndividuales={mostrarPreciosIndividuales}
      />
    );
  }

  if (modoVista === 'PLANA') {
    if (itemsListaFiltrados.length === 0) {
      return (
        <View style={[styles.emptyGrupo, { borderColor: headerAccent + '25', backgroundColor: cardBackground }]}>
          <Ionicons name="search-outline" size={32} color={headerAccent + '70'} />
          <ThemedText style={[styles.emptyGrupoTitle, { color: textColor }]}>
            {buscarTexto.trim()
              ? 'Ningún examen coincide con la búsqueda'
              : soloVariacion
                ? 'Ningún examen tiene variación de precio'
                : 'Sin exámenes para mostrar'}
          </ThemedText>
        </View>
      );
    }

    return (
      <View
        style={[
          styles.grupoPerfilCard,
          {
            borderColor: headerAccent + '35',
            backgroundColor: cardBackground,
            borderLeftColor: headerAccent,
          },
        ]}
      >
        {!compact ? (
          <View
            style={[
              styles.grupoExamenHeader,
              { backgroundColor: headerAccent + '0c', borderBottomColor: headerAccent + '20' },
            ]}
          >
            <View style={styles.examenColNombre}>
              <ThemedText style={[styles.examenHeaderText, { color: headerAccent }]}>Examen</ThemedText>
            </View>
            <View style={styles.examenColCant}>
              <ThemedText style={[styles.examenHeaderText, { color: headerAccent }]}>Cant.</ThemedText>
            </View>
            {mostrarReferenciaBd ? <HeaderPrecioBase accent={headerAccent} /> : null}
            <View style={styles.examenColPrecio}>
              <ThemedText
                style={[styles.examenHeaderText, styles.examenHeaderRight, { color: headerAccent }]}
              >
                Precio
              </ThemedText>
            </View>
          </View>
        ) : null}
        {itemsListaFiltrados.map((row) => {
          const baseBd = getPrecioBase(row.examenId);
          const origenTexto = textoResumenListaOrigen(row.listaOrigenResumen);
          const esSoloAdicional = origenTexto === 'Adicional';
          const precioNode = renderPrecioCell({
            exId: row.examenId,
            precioActual: row.precio_final,
            baseBd,
            accent: headerAccent,
            editable: puedeEditarPrecios,
          });
          const meta = (
            <ThemedText
              style={[
                styles.itemExtraMeta,
                { color: esSoloAdicional ? COLOR_ADICIONAL : mutedText },
              ]}
              numberOfLines={2}
            >
              {origenTexto}
            </ThemedText>
          );

          if (compact) {
            return (
              <View
                key={`lista-${row.examenId}`}
                style={[compactS.row, { borderBottomColor: headerAccent + '15' }]}
              >
                <View
                  style={[
                    compactS.nombreBlock,
                    { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ThemedText style={[styles.examenNombre, { color: textColor }]} numberOfLines={3}>
                      {row.nombre}
                    </ThemedText>
                    {meta}
                  </View>
                  {puedeEliminar && !readOnly && onEliminarExamen ? (
                    <TouchableOpacity
                      onPress={() => onEliminarExamen(row.examenId)}
                      hitSlop={8}
                      style={[styles.deleteBtnRow, { backgroundColor: '#dc262610' }]}
                      accessibilityLabel="Eliminar examen"
                    >
                      <Ionicons name="trash-outline" size={15} color="#dc2626" />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <View style={compactS.controlsRow}>
                  <View style={compactS.field}>
                    <ThemedText style={compactS.fieldLabel}>Cant.</ThemedText>
                    <ThemedText style={[compactS.cantValue, { color: textColor }]}>
                      {row.cantidad}
                    </ThemedText>
                  </View>
                  {mostrarReferenciaBd ? (
                    <View style={compactS.field}>
                      <ThemedText style={compactS.fieldLabel}>P. base</ThemedText>
                      <CeldaPrecioBase
                        precioBase={baseBd}
                        precioActual={getPrecioExamen(row.examenId)}
                        accent={headerAccent}
                        compact
                      />
                    </View>
                  ) : null}
                  <View style={compactS.fieldPrecio}>
                    <ThemedText style={compactS.fieldLabel}>Precio</ThemedText>
                    {precioNode}
                  </View>
                </View>
              </View>
            );
          }

          return (
            <View
              key={`lista-${row.examenId}`}
              style={[styles.examenRow, { borderBottomColor: headerAccent + '15' }]}
            >
              <View style={styles.examenColNombre}>
                <ThemedText style={[styles.examenNombre, { color: textColor }]} numberOfLines={2}>
                  {row.nombre}
                </ThemedText>
                {meta}
              </View>
              <View style={styles.examenColCant}>
                <ThemedText style={[styles.examenCantidad, { color: textColor }]}>
                  {row.cantidad}
                </ThemedText>
              </View>
              {mostrarReferenciaBd ? (
                <CeldaPrecioBase
                  precioBase={baseBd}
                  precioActual={getPrecioExamen(row.examenId)}
                  accent={headerAccent}
                />
              ) : null}
              <View style={styles.examenColPrecio}>{precioNode}</View>
              {puedeEliminar && !readOnly && onEliminarExamen ? (
                <TouchableOpacity
                  onPress={() => onEliminarExamen(row.examenId)}
                  hitSlop={8}
                  style={[styles.deleteBtnRow, { backgroundColor: '#dc262610' }]}
                  accessibilityLabel="Eliminar examen"
                >
                  <Ionicons name="trash-outline" size={15} color="#dc2626" />
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  }

  if (estadoGruposCargando) {
    return (
      <View style={[styles.emptyGrupo, { borderColor: borderSoft, backgroundColor: cardBackground }]}>
        <ActivityIndicator size="small" color={headerAccent} />
        <ThemedText style={[styles.emptyGrupoTitle, { color: mutedText }]}>
          Organizando ítems por perfil…
        </ThemedText>
      </View>
    );
  }

  const extrasVisibles = indicesExtras.filter((idx) => previewPasaFiltro(idx));

  if (!usarVistaPorGrupos && extrasVisibles.length === 0) {
    return (
      <View style={[styles.emptyGrupo, { borderColor: headerAccent + '25', backgroundColor: cardBackground }]}>
        <Ionicons name="layers-outline" size={32} color={headerAccent + '70'} />
        <ThemedText style={[styles.emptyGrupoTitle, { color: textColor }]}>
          {buscarTexto.trim()
            ? 'Ningún examen coincide con la búsqueda'
            : 'Sin perfiles identificados en esta cotización'}
        </ThemedText>
      </View>
    );
  }
  const hayGrupos =
    gruposPerfil.some((g) =>
      (g.indicesExamenes.length > 0 ? g.indicesExamenes : g.indices).some((idx) =>
        previewPasaFiltro(idx)
      )
    ) || extrasVisibles.length > 0;

  if (!hayGrupos) {
    return (
      <View style={[styles.emptyGrupo, { borderColor: headerAccent + '25', backgroundColor: cardBackground }]}>
        <Ionicons name="search-outline" size={32} color={headerAccent + '70'} />
        <ThemedText style={[styles.emptyGrupoTitle, { color: textColor }]}>
          {buscarTexto.trim()
            ? 'Ningún examen coincide con la búsqueda'
            : soloVariacion
              ? 'Ningún examen tiene variación de precio'
              : 'Sin exámenes para mostrar'}
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {gruposPerfil.map((grupo) => {
        const variantes =
          grupo.variantes?.length > 0
            ? grupo.variantes
            : [
                {
                  key: grupo.key,
                  perfilId: grupo.perfilId,
                  tipoEmo: grupo.tipoEmo,
                  indicesPerfil: grupo.indicesPerfil,
                  indicesExamenes: grupo.indicesExamenes,
                  indices: grupo.indices,
                },
              ];
        const bloques = variantes
          .map((v) => {
            const indicesVisibles =
              v.indicesExamenes.length > 0 ? v.indicesExamenes : v.indices;
            const filtrados = indicesVisibles.filter((idx) => previewPasaFiltro(idx));
            return { v, filtrados };
          })
          .filter((b) => b.filtrados.length > 0);
        if (bloques.length === 0) return null;

        const filtradosTodos = bloques.flatMap((b) => b.filtrados);
        const subtotal = filtradosTodos.reduce((acc, idx) => {
          const it = previewItems[idx]!;
          const exId = Number(it.examen_id);
          const p = exId > 0 ? getPrecioExamen(exId) : Number(it.precio_final) || 0;
          return acc + p * (Number(it.cantidad) || 0);
        }, 0);
        const unidades = filtradosTodos.reduce(
          (acc, idx) => acc + (Number(previewItems[idx]?.cantidad) || 0),
          0
        );
        const tiposChips =
          grupo.tiposEmo?.length > 0
            ? grupo.tiposEmo
            : bloques.map((b) => b.v.tipoEmo).filter(Boolean) as string[];

        return (
          <Fragment key={grupo.key}>
            {renderGrupoCard({
              groupKey: grupo.key,
              titulo: grupo.nombre,
              accent: COLOR_PERFIL,
              icon: 'albums-outline',
              tiposEmo: tiposChips,
              tipoEmo: tiposChips.length === 1 ? tiposChips[0] : null,
              cantidad: unidades,
              subtotal,
              perfilId: grupo.perfilId,
              onEliminar:
                onEliminarGrupoPerfil &&
                puedeEliminar &&
                !readOnly
                  ? () => {
                      for (const { v } of bloques) {
                        if (v.perfilId != null && Number(v.perfilId) > 0) {
                          onEliminarGrupoPerfil(Number(v.perfilId), v.tipoEmo ?? null);
                        }
                      }
                    }
                  : undefined,
              children: bloques.map(({ v, filtrados }, bi) => (
                <View key={v.key} style={bi > 0 ? { marginTop: 8 } : undefined}>
                  {bloques.length > 1 && v.tipoEmo ? (
                    <View
                      style={[
                        styles.varianteTipoHeader,
                        { borderBottomColor: COLOR_PERFIL + '25' },
                      ]}
                    >
                      <ThemedText style={[styles.varianteTipoTxt, { color: COLOR_PERFIL }]}>
                        {labelTipoEmo(v.tipoEmo as never)}
                      </ThemedText>
                    </View>
                  ) : null}
                  {filtrados.map((idx) =>
                    renderExamenRow(previewItems[idx]!, idx, COLOR_PERFIL)
                  )}
                </View>
              )),
            })}
          </Fragment>
        );
      })}
      {extrasVisibles.length > 0 ? (
        <Fragment key="extras">
          {renderGrupoCard({
            groupKey: 'extras',
            titulo: 'Exámenes adicionales',
            accent: COLOR_ADICIONAL,
            icon: 'flask-outline',
            cantidad: extrasVisibles.reduce(
              (acc, idx) => acc + (Number(previewItems[idx]?.cantidad) || 0),
              0
            ),
            subtotal: extrasVisibles.reduce((acc, idx) => {
              const it = previewItems[idx]!;
              const exId = Number(it.examen_id);
              const p = exId > 0 ? getPrecioExamen(exId) : Number(it.precio_final) || 0;
              return acc + p * (Number(it.cantidad) || 0);
            }, 0),
            children: extrasVisibles.map((idx) =>
              renderExamenRow(previewItems[idx]!, idx, COLOR_ADICIONAL)
            ),
          })}
        </Fragment>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  emptyGrupo: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  emptyGrupoTitle: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  grupoPerfilCard: {
    borderWidth: 1,
    borderLeftWidth: 4,
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 0,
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
  grupoPerfilMeta: { fontSize: 11 },
  grupoPerfilMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  miniChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  miniChipText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  varianteTipoHeader: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 2,
  },
  varianteTipoTxt: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  grupoPerfilSubtotal: { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  grupoChevron: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  grupoExamenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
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
    gap: 8,
  },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnRow: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  examenNombre: { fontSize: 13, fontWeight: '600' },
  examenCantidad: { fontSize: 14, fontWeight: '600' },
  itemExtraMeta: { fontSize: 12, marginTop: 2 },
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
});
