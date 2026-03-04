import React, { createContext, useContext, useState, ReactNode } from 'react';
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
