import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { useVentas } from '@/hooks/useVentas';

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
  /** Si el archivo importado contenía cotización y el usuario eligió agregarla al pedido */
  incluirCotizacionDelArchivo: boolean;
  setIncluirCotizacionDelArchivo: (v: boolean) => void;
  /** Ítems de la cotización del archivo para la pantalla "Revisar cotización" (vista previa) */
  previewCotizacionItems: Array<{ examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }> | null;
  setPreviewCotizacionItems: (v: Array<{ examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }> | null) => void;
  /** Exámenes del archivo que no se encontraron (para pantalla "Ver más") */
  examenesNoEncontrados: string[] | null;
  setExamenesNoEncontrados: (v: string[] | null) => void;
  /**
   * Tras crear un pedido como cliente, el tab «Realizar pedido» puede no recibir focus de nuevo;
   * incrementar este contador fuerza un GET en ClientePacientes.
   */
  pedidosClienteListaVersion: number;
  solicitarRefetchListaPedidosCliente: () => void;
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
  const [incluirCotizacionDelArchivo, setIncluirCotizacionDelArchivo] = useState(false);
  const [previewCotizacionItems, setPreviewCotizacionItems] = useState<
    Array<{ examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }> | null
  >(null);
  const [examenesNoEncontrados, setExamenesNoEncontrados] = useState<string[] | null>(null);
  const [pedidosClienteListaVersion, setPedidosClienteListaVersion] = useState(0);

  const solicitarRefetchListaPedidosCliente = useCallback(() => {
    setPedidosClienteListaVersion((n) => n + 1);
  }, []);

  const mostrarNotificacionAprobacion = (pedidoNumero: string) => {
    setNotificacionCotizacionAprobada({ pedidoNumero });
  };

  const cerrarNotificacionAprobacion = () => {
    setNotificacionCotizacionAprobada(null);
  };

  const mostrarNotificacionFacturaCreada = () => {
    setNotificacionFacturaCreada(true);
  };

  const cerrarNotificacionFacturaCreada = () => {
    setNotificacionFacturaCreada(false);
  };

  const aprobarCotizacionClienteConNotif = (cotizacionId: number) => {
    const cot = ventas.cotizaciones.find((c) => c.id === cotizacionId);
    ventas.aprobarCotizacionCliente(cotizacionId);
    if (cot) {
      mostrarNotificacionAprobacion(cot.pedido_numero);
    }
  };

  return (
    <VentasContext.Provider
      value={{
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
        incluirCotizacionDelArchivo,
        setIncluirCotizacionDelArchivo,
        previewCotizacionItems,
        setPreviewCotizacionItems,
        examenesNoEncontrados,
        setExamenesNoEncontrados,
        pedidosClienteListaVersion,
        solicitarRefetchListaPedidosCliente,
      }}
    >
      {children}
    </VentasContext.Provider>
  );
}

export function useVentasContext() {
  const ctx = useContext(VentasContext);
  if (!ctx) throw new Error('useVentasContext must be used within VentasProvider');
  return ctx;
}
