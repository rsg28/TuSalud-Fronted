import React, { createContext, useContext, useState, useCallback, useMemo, ReactNode } from 'react';
import { useVentas } from '@/hooks/useVentas';
import type { ResultadoParseoEmpleados } from '@/utils/parseEmpleadosFile';
import type { DiagnosticoImportacion } from '@/utils/diagnosticosImportacion';
import type { ExamenNoEncontradoImport } from '@/utils/examenesNoEncontradosImport';
import type { ExcelSheetLog } from '@/components/ventas/VentasPedidos';
import type { PdfPerfilTabla } from '@/services/api';
import type { PerfilProtocoloPropuesto } from '@/lib/extraerPerfilesProtocoloCotizacion';
import type { PacienteFacturaVista } from '@/lib/facturaOrganizacion';

/** Vista previa del archivo subido en Cotizaciones (Excel o PDF) antes de siguientes pasos. */
export type CotizacionArchivoPreviewState =
  | {
      kind: 'excel';
      fileName: string;
      sheets: ExcelSheetLog[];
      /**
       * Cuando el Excel no tenía datos tabulares legibles pero sí contenía la
       * tabla como imagen (típicas capturas de PDF pegadas), el importer hace
       * OCR en el servidor y guarda aquí los perfiles resultantes. La pantalla
       * de previsualización y de "Revisar perfiles" los usan directamente como
       * override del extractor normal.
       */
      perfilesOcr?: PerfilProtocoloPropuesto[];
    }
  | { kind: 'pdf'; fileName: string; numpages: number; tables: PdfPerfilTabla[] };

/** Misma estructura que cotizaciones: vista previa tras subir archivo en Perfiles EMO. */
export type EmoPerfilArchivoPreviewState = CotizacionArchivoPreviewState;

/**
 * Una línea de cotización en vista previa.
 * Por defecto es EXAMEN; los campos PERFIL/EMO son opcionales para no romper
 * los flujos existentes que construyen ítems sin esa info (p. ej. archivo cliente).
 */
export interface PreviewCotizacionItem {
  examen_id: number;
  nombre: string;
  /** Texto del examen tal como viene en el protocolo/import del cliente. */
  nombre_cliente_protocolo?: string;
  cantidad: number;
  precio_base: number;
  precio_final: number;
  /** Modelo híbrido: si está presente y es 'PERFIL' la línea representa un perfil EMO. */
  tipo_item?: 'PERFIL' | 'EXAMEN';
  perfil_id?: number | null;
  tipo_emo?: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null;
  examen_nombre?: string | null;
  perfil_nombre?: string | null;
  /** Perfil EMO de origen cuando la línea EXAMEN proviene de un perfil expandido. */
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA' | null;
  /** Condicionales de la variante de perfil de origen. */
  perfil_origen_condiciones?: { codigos: string[]; nota?: string | null } | null;
  /** true si el examen fue retirado por cotización complementaria negativa (ajuste ausencia). */
  retirado_de_cotizacion?: boolean;
}

type VentasContextType = ReturnType<typeof useVentas> & {
  pedidoIdParaCotizar: number | null;
  setPedidoIdParaCotizar: (id: number | null) => void;
  pedidoIdParaFacturar: number | null;
  setPedidoIdParaFacturar: (id: number | null) => void;
  pedidoIdParaVer: number | null;
  setPedidoIdParaVer: (id: number | null) => void;
  /** Al abrir la tab Cotizaciones desde detalle pedido: filtro "Todas" + texto de búsqueda (ej. numero_pedido) */
  cotizacionesFiltroDesdePedido: { buscar: string } | null;
  setCotizacionesFiltroDesdePedido: (v: { buscar: string } | null) => void;
  notificacionCotizacionAprobada: { pedidoNumero: string } | null;
  mostrarNotificacionAprobacion: (pedidoNumero: string) => void;
  cerrarNotificacionAprobacion: () => void;
  notificacionFacturaCreada: boolean;
  mostrarNotificacionFacturaCreada: () => void;
  cerrarNotificacionFacturaCreada: () => void;
  datosImportadosPendientes: string | null;
  setDatosImportadosPendientes: (datos: string | null) => void;
  /** Tras validar en «importar-empleados-pedido»: se aplica al entrar a editar-pedido (sin modal de mapeo). */
  resultadoImportacionPendiente: ResultadoParseoEmpleados | null;
  setResultadoImportacionPendiente: (r: ResultadoParseoEmpleados | null) => void;
  /** Si el archivo importado contenía cotización y el usuario eligió agregarla al pedido */
  incluirCotizacionDelArchivo: boolean;
  setIncluirCotizacionDelArchivo: (v: boolean) => void;
  /**
   * Ítems de la cotización para la pantalla "Revisar cotización" (vista previa).
   *
   * Modelo HÍBRIDO: cada línea puede ser EXAMEN suelto o PERFIL EMO.
   * Para compatibilidad con flujos legacy (cliente / archivo importado) los campos
   * de PERFIL son opcionales: si no vienen, se trata la línea como EXAMEN.
   */
  previewCotizacionItems: Array<PreviewCotizacionItem> | null;
  setPreviewCotizacionItems: (v: Array<PreviewCotizacionItem> | null) => void;
  /** Pacientes del wizard para «Personas» en revisar cotización antes de crear el pedido. */
  previewPacientesWizard: PacienteFacturaVista[] | null;
  setPreviewPacientesWizard: (v: PacienteFacturaVista[] | null) => void;
  /** Exámenes del archivo que no se encontraron (para pantalla "Ver más") */
  examenesNoEncontrados: ExamenNoEncontradoImport[] | null;
  setExamenesNoEncontrados: (v: ExamenNoEncontradoImport[] | null) => void;
  /**
   * Tras crear un pedido como cliente, el tab «Realizar pedido» puede no recibir focus de nuevo;
   * incrementar este contador fuerza un GET en ClientePacientes.
   */
  pedidosClienteListaVersion: number;
  solicitarRefetchListaPedidosCliente: () => void;
  /**
   * Contador que incrementa al pulsar «Nuevo pedido» con estado limpio.
   * `editar-pedido` escucha cambios para resetear banners/modales locales.
   */
  wizardPedidoResetId: number;
  /** Limpia importación/cotización pendiente y dispara reset del wizard en `editar-pedido`. */
  resetWizardPedidoState: () => void;
  /** Incidencias de importación / validación (resumen en banner + pantalla de detalle). */
  diagnosticosImportacion: DiagnosticoImportacion[];
  setDiagnosticosImportacion: (v: DiagnosticoImportacion[] | ((prev: DiagnosticoImportacion[]) => DiagnosticoImportacion[])) => void;
  agregarDiagnosticosImportacion: (items: DiagnosticoImportacion[]) => void;
  limpiarDiagnosticosImportacion: () => void;
  /**
   * Cuando el usuario decide "ignorar errores" al continuar,
   * el flujo de `editar-pedido` puede omitir filas (p. ej. por DNI) que tengan errores.
   */
  ignorarErroresImportacion: boolean;
  setIgnorarErroresImportacion: (v: boolean) => void;
  /**
   * Si es true, al aplicar una importación se consulta RENIEC (DNI vs nombre).
   * En «Revisar importación» se actualiza según el interruptor; en importación desde el modal de `editar-pedido` queda en true.
   */
  validarReniecAlAplicarImportacion: boolean;
  setValidarReniecAlAplicarImportacion: (v: boolean) => void;
  /**
   * Tras activar «Validar DNI con RENIEC» en Revisar importación, el interruptor queda fijado en sí
   * para ese archivo (no se puede apagar hasta subir otro archivo; entonces se llama a `reiniciarReniecImportacionParaNuevoArchivo`).
   */
  validarReniecImportacionBloqueado: boolean;
  activarBloqueoValidarReniecImportacion: () => void;
  /** Al cargar un archivo nuevo en Revisar importación: apaga el bloqueo y el flag de aplicar RENIEC. */
  reiniciarReniecImportacionParaNuevoArchivo: () => void;
  /** Tras subir archivo en la tab Cotizaciones (vendedor): datos parseados para pantalla de revisión. */
  cotizacionArchivoPreview: CotizacionArchivoPreviewState | null;
  setCotizacionArchivoPreview: (v: CotizacionArchivoPreviewState | null) => void;
  /** Tras subir archivo en Perfiles EMO: datos parseados para pantalla de revisión. */
  emoPerfilArchivoPreview: EmoPerfilArchivoPreviewState | null;
  setEmoPerfilArchivoPreview: (v: EmoPerfilArchivoPreviewState | null) => void;
  /**
   * Perfiles detectados en import EMO (sin cotización). Se editan en revisar-perfiles-emo
   * y se persisten en asignar-perfiles-emo.
   */
  emoPerfilPerfilesPropuestos: Array<PerfilProtocoloPropuesto> | null;
  setEmoPerfilPerfilesPropuestos: (
    v:
      | Array<PerfilProtocoloPropuesto>
      | null
      | ((prev: Array<PerfilProtocoloPropuesto> | null) => Array<PerfilProtocoloPropuesto> | null)
  ) => void;
  /**
   * Perfiles propuestos extraídos del Excel de protocolo (paso 1 del flujo cotización).
   * Los precios se guardan a nivel examen (`examen.precio_propuesto`, default 0).
   * Se consume en el paso de asignar empresa/pedido.
   */
  cotizacionPerfilesPropuestos: Array<PerfilProtocoloPropuesto> | null;
  setCotizacionPerfilesPropuestos: (
    v:
      | Array<PerfilProtocoloPropuesto>
      | null
      | ((prev: Array<PerfilProtocoloPropuesto> | null) =>
          | Array<PerfilProtocoloPropuesto>
          | null)
  ) => void;
};

const VentasContext = createContext<VentasContextType | undefined>(undefined);

export function VentasProvider({ children }: { children: ReactNode }) {
  const ventas = useVentas();
  const [pedidoIdParaCotizar, setPedidoIdParaCotizar] = useState<number | null>(null);
  const [pedidoIdParaFacturar, setPedidoIdParaFacturar] = useState<number | null>(null);
  const [pedidoIdParaVer, setPedidoIdParaVer] = useState<number | null>(null);
  const [cotizacionesFiltroDesdePedido, setCotizacionesFiltroDesdePedido] = useState<{ buscar: string } | null>(null);
  const [notificacionCotizacionAprobada, setNotificacionCotizacionAprobada] = useState<{
    pedidoNumero: string;
  } | null>(null);
  const [notificacionFacturaCreada, setNotificacionFacturaCreada] = useState(false);
  const [datosImportadosPendientes, setDatosImportadosPendientes] = useState<string | null>(null);
  const [resultadoImportacionPendiente, setResultadoImportacionPendiente] =
    useState<ResultadoParseoEmpleados | null>(null);
  const [incluirCotizacionDelArchivo, setIncluirCotizacionDelArchivo] = useState(false);
  const [previewCotizacionItems, setPreviewCotizacionItems] = useState<
    Array<PreviewCotizacionItem> | null
  >(null);
  const [previewPacientesWizard, setPreviewPacientesWizard] = useState<PacienteFacturaVista[] | null>(
    null
  );
  const [examenesNoEncontrados, setExamenesNoEncontrados] = useState<ExamenNoEncontradoImport[] | null>(null);
  const [pedidosClienteListaVersion, setPedidosClienteListaVersion] = useState(0);
  const [wizardPedidoResetId, setWizardPedidoResetId] = useState(0);
  const [diagnosticosImportacion, setDiagnosticosImportacion] = useState<DiagnosticoImportacion[]>([]);
  const [ignorarErroresImportacion, setIgnorarErroresImportacion] = useState(false);
  const [validarReniecAlAplicarImportacion, setValidarReniecAlAplicarImportacion] = useState(false);
  const [validarReniecImportacionBloqueado, setValidarReniecImportacionBloqueado] = useState(false);

  const activarBloqueoValidarReniecImportacion = useCallback(() => {
    setValidarReniecImportacionBloqueado(true);
    setValidarReniecAlAplicarImportacion(true);
  }, []);

  const reiniciarReniecImportacionParaNuevoArchivo = useCallback(() => {
    setValidarReniecImportacionBloqueado(false);
    setValidarReniecAlAplicarImportacion(false);
  }, []);

  const [cotizacionArchivoPreview, setCotizacionArchivoPreview] = useState<CotizacionArchivoPreviewState | null>(null);
  const [emoPerfilArchivoPreview, setEmoPerfilArchivoPreview] = useState<EmoPerfilArchivoPreviewState | null>(null);
  const [emoPerfilPerfilesPropuestos, setEmoPerfilPerfilesPropuestos] = useState<
    Array<PerfilProtocoloPropuesto> | null
  >(null);
  const [cotizacionPerfilesPropuestos, setCotizacionPerfilesPropuestos] = useState<
    Array<PerfilProtocoloPropuesto> | null
  >(null);

  const agregarDiagnosticosImportacion = useCallback((items: DiagnosticoImportacion[]) => {
    if (items.length === 0) return;
    setDiagnosticosImportacion((prev) => [...prev, ...items]);
  }, []);

  const limpiarDiagnosticosImportacion = useCallback(() => {
    setDiagnosticosImportacion([]);
  }, []);

  const solicitarRefetchListaPedidosCliente = useCallback(() => {
    setPedidosClienteListaVersion((n) => n + 1);
  }, []);

  const resetWizardPedidoState = useCallback(() => {
    setDatosImportadosPendientes(null);
    setResultadoImportacionPendiente(null);
    setIncluirCotizacionDelArchivo(false);
    setPreviewCotizacionItems(null);
    setPreviewPacientesWizard(null);
    setExamenesNoEncontrados(null);
    setDiagnosticosImportacion([]);
    setIgnorarErroresImportacion(false);
    reiniciarReniecImportacionParaNuevoArchivo();
    setWizardPedidoResetId((n) => n + 1);
  }, [reiniciarReniecImportacionParaNuevoArchivo]);

  const mostrarNotificacionAprobacion = useCallback((pedidoNumero: string) => {
    setNotificacionCotizacionAprobada({ pedidoNumero });
  }, []);

  const cerrarNotificacionAprobacion = useCallback(() => {
    setNotificacionCotizacionAprobada(null);
  }, []);

  const mostrarNotificacionFacturaCreada = useCallback(() => {
    setNotificacionFacturaCreada(true);
  }, []);

  const cerrarNotificacionFacturaCreada = useCallback(() => {
    setNotificacionFacturaCreada(false);
  }, []);

  const aprobarCotizacionClienteConNotif = useCallback(
    (cotizacionId: number) => {
      const cot = ventas.cotizaciones.find((c) => c.id === cotizacionId);
      ventas.aprobarCotizacionCliente(cotizacionId);
      if (cot) {
        mostrarNotificacionAprobacion(cot.pedido_numero);
      }
    },
    [ventas, mostrarNotificacionAprobacion]
  );

  const value = useMemo(
    () => ({
      ...ventas,
      aprobarCotizacionCliente: aprobarCotizacionClienteConNotif,
      pedidoIdParaCotizar,
      setPedidoIdParaCotizar,
      pedidoIdParaFacturar,
      setPedidoIdParaFacturar,
      pedidoIdParaVer,
      setPedidoIdParaVer,
      cotizacionesFiltroDesdePedido,
      setCotizacionesFiltroDesdePedido,
      notificacionCotizacionAprobada,
      mostrarNotificacionAprobacion,
      cerrarNotificacionAprobacion,
      notificacionFacturaCreada,
      mostrarNotificacionFacturaCreada,
      cerrarNotificacionFacturaCreada,
      datosImportadosPendientes,
      setDatosImportadosPendientes,
      resultadoImportacionPendiente,
      setResultadoImportacionPendiente,
      incluirCotizacionDelArchivo,
      setIncluirCotizacionDelArchivo,
      previewCotizacionItems,
      setPreviewCotizacionItems,
      previewPacientesWizard,
      setPreviewPacientesWizard,
      examenesNoEncontrados,
      setExamenesNoEncontrados,
      pedidosClienteListaVersion,
      solicitarRefetchListaPedidosCliente,
      wizardPedidoResetId,
      resetWizardPedidoState,
      diagnosticosImportacion,
      setDiagnosticosImportacion,
      agregarDiagnosticosImportacion,
      limpiarDiagnosticosImportacion,
      ignorarErroresImportacion,
      setIgnorarErroresImportacion,
      validarReniecAlAplicarImportacion,
      setValidarReniecAlAplicarImportacion,
      validarReniecImportacionBloqueado,
      activarBloqueoValidarReniecImportacion,
      reiniciarReniecImportacionParaNuevoArchivo,
      cotizacionArchivoPreview,
      setCotizacionArchivoPreview,
      emoPerfilArchivoPreview,
      setEmoPerfilArchivoPreview,
      emoPerfilPerfilesPropuestos,
      setEmoPerfilPerfilesPropuestos,
      cotizacionPerfilesPropuestos,
      setCotizacionPerfilesPropuestos,
    }),
    [
      ventas,
      aprobarCotizacionClienteConNotif,
      pedidoIdParaCotizar,
      pedidoIdParaFacturar,
      pedidoIdParaVer,
      cotizacionesFiltroDesdePedido,
      notificacionCotizacionAprobada,
      mostrarNotificacionAprobacion,
      cerrarNotificacionAprobacion,
      notificacionFacturaCreada,
      mostrarNotificacionFacturaCreada,
      cerrarNotificacionFacturaCreada,
      datosImportadosPendientes,
      resultadoImportacionPendiente,
      incluirCotizacionDelArchivo,
      previewCotizacionItems,
      previewPacientesWizard,
      examenesNoEncontrados,
      pedidosClienteListaVersion,
      wizardPedidoResetId,
      resetWizardPedidoState,
      diagnosticosImportacion,
      ignorarErroresImportacion,
      validarReniecAlAplicarImportacion,
      validarReniecImportacionBloqueado,
      cotizacionArchivoPreview,
      emoPerfilArchivoPreview,
      emoPerfilPerfilesPropuestos,
      cotizacionPerfilesPropuestos,
      agregarDiagnosticosImportacion,
      limpiarDiagnosticosImportacion,
      solicitarRefetchListaPedidosCliente,
      activarBloqueoValidarReniecImportacion,
      reiniciarReniecImportacionParaNuevoArchivo,
    ]
  );

  return <VentasContext.Provider value={value}>{children}</VentasContext.Provider>;
}

export function useVentasContext() {
  const ctx = useContext(VentasContext);
  if (!ctx) throw new Error('useVentasContext must be used within VentasProvider');
  return ctx;
}
