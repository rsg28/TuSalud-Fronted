import { useState, useCallback, useMemo } from 'react';
import {
  PEDIDOS_DUMMY,
  COTIZACIONES_DUMMY,
  FACTURAS_DUMMY,
  HISTORIAL_DUMMY,
  PACIENTES_EMPRESA_DUMMY,
  PRECIOS_BASE,
  CLIENTES,
  type Pedido,
  type Cotizacion,
  type Factura,
  type HistorialItem,
  type PacienteEmpresa,
  type EstadoPedido,
} from '@/constants/ventasData';

export function useVentas() {
  const [pedidos, setPedidos] = useState<Pedido[]>(PEDIDOS_DUMMY);
  const [cotizaciones, setCotizaciones] = useState<Cotizacion[]>(COTIZACIONES_DUMMY);
  const [facturas, setFacturas] = useState<Factura[]>(FACTURAS_DUMMY);
  const [historial, setHistorial] = useState<Record<number, HistorialItem[]>>(HISTORIAL_DUMMY);
  const [pacientesEmpresa, setPacientesEmpresa] = useState<PacienteEmpresa[]>(PACIENTES_EMPRESA_DUMMY);

  const getPedido = useCallback((id: number) => pedidos.find((p) => p.id === id), [pedidos]);
  const getCotizacion = useCallback((id: number) => cotizaciones.find((c) => c.id === id), [cotizaciones]);
  const getHistorial = useCallback((pedidoId: number) => historial[pedidoId] || [], [historial]);

  const crearCotizacion = useCallback(
    (pedidoId: number, items: { examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }[], creadorTipo: 'VENDEDOR' | 'CLIENTE' = 'VENDEDOR') => {
      const pedido = pedidos.find((p) => p.id === pedidoId);
      if (!pedido) return null;
      const total = items.reduce((s, i) => s + i.precio_final * i.cantidad, 0);
      const nueva: Cotizacion = {
        id: cotizaciones.length + 1,
        numero_cotizacion: `COT-2025-${String(cotizaciones.length + 1).padStart(6, '0')}`,
        pedido_id: pedidoId,
        pedido_numero: pedido.numero_pedido,
        cliente_nombre: pedido.cliente_nombre,
        fecha: new Date().toISOString().split('T')[0],
        estado: 'BORRADOR',
        items: items.map((i) => ({
          ...i,
          variacion_pct: i.precio_base !== 0 ? ((i.precio_final - i.precio_base) / i.precio_base) * 100 : 0,
        })),
        total,
        creador_tipo: creadorTipo,
      };
      setCotizaciones((prev) => [...prev, nueva]);
      return nueva;
    },
    [pedidos, cotizaciones.length]
  );

  const crearCotizacionCliente = useCallback(
    (pedidoId: number, items: { examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }[]) => {
      return crearCotizacion(pedidoId, items, 'CLIENTE');
    },
    [crearCotizacion]
  );

  const crearCotizacionComplementaria = useCallback(
    (
      pedidoId: number,
      cotizacionBaseId: number,
      items: { examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }[],
      creadorTipo: 'VENDEDOR' | 'CLIENTE' = 'VENDEDOR'
    ) => {
      const pedido = pedidos.find((p) => p.id === pedidoId);
      const cotBase = cotizaciones.find((c) => c.id === cotizacionBaseId);
      if (!pedido || !cotBase || cotBase.es_complementaria) return null;
      const total = items.reduce((s, i) => s + i.precio_final * i.cantidad, 0);
      const numComplementarias = cotizaciones.filter((c) => c.cotizacion_base_id === cotizacionBaseId).length;
      const sufijo = numComplementarias > 0 ? `-AD${String(numComplementarias + 1).padStart(2, '0')}` : '-AD';
      const nueva: Cotizacion = {
        id: cotizaciones.length + 1,
        numero_cotizacion: `${cotBase.numero_cotizacion}${sufijo}`,
        pedido_id: pedidoId,
        pedido_numero: pedido.numero_pedido,
        cliente_nombre: pedido.cliente_nombre,
        fecha: new Date().toISOString().split('T')[0],
        estado: 'BORRADOR',
        items: items.map((i) => ({
          ...i,
          variacion_pct: i.precio_base !== 0 ? ((i.precio_final - i.precio_base) / i.precio_base) * 100 : 0,
        })),
        total,
        creador_tipo: creadorTipo,
        cotizacion_base_id: cotizacionBaseId,
        es_complementaria: true,
      };
      setCotizaciones((prev) => [...prev, nueva]);
      return nueva;
    },
    [pedidos, cotizaciones]
  );

  const getTotalFacturable = useCallback(
    (pedidoId: number) => {
      const pedido = pedidos.find((p) => p.id === pedidoId);
      if (!pedido || !pedido.cotizacion_id) return 0;
      const cotPrincipal = cotizaciones.find(
        (c) => c.id === pedido.cotizacion_id && !c.es_complementaria && c.estado === 'APROBADA'
      );
      if (!cotPrincipal) return 0;
      const complementarias = cotizaciones.filter(
        (c) => c.cotizacion_base_id === cotPrincipal.id && c.estado === 'APROBADA'
      );
      return cotPrincipal.total + complementarias.reduce((s, c) => s + c.total, 0);
    },
    [pedidos, cotizaciones]
  );

  const getCotizacionBasePorPedido = useCallback(
    (pedidoId: number) => {
      const pedido = pedidos.find((p) => p.id === pedidoId);
      if (!pedido || !pedido.cotizacion_id) return null;
      return cotizaciones.find((c) => c.id === pedido.cotizacion_id && !c.es_complementaria) ?? null;
    },
    [pedidos, cotizaciones]
  );

  const enviarCotizacion = useCallback((cotizacionId: number) => {
    setCotizaciones((prev) =>
      prev.map((c) => (c.id === cotizacionId ? { ...c, estado: 'ENVIADA' as const } : c))
    );
    const cot = cotizaciones.find((c) => c.id === cotizacionId);
    if (cot && !cot.es_complementaria) {
      setPedidos((prev) =>
        prev.map((p) =>
          p.id === cot.pedido_id ? { ...p, estado: 'FALTA_APROBAR_COTIZACION' as EstadoPedido } : p
        )
      );
    }
  }, [cotizaciones]);

  /** Marca la cotización como enviada al manager (estado ENVIADA_AL_MANAGER) y actualiza el pedido. */
  const enviarAlManager = useCallback((cotizacionId: number) => {
    setCotizaciones((prev) =>
      prev.map((c) => (c.id === cotizacionId ? { ...c, estado: 'ENVIADA_AL_MANAGER' as const } : c))
    );
    const cot = cotizaciones.find((c) => c.id === cotizacionId);
    if (cot && !cot.es_complementaria) {
      setPedidos((prev) =>
        prev.map((p) =>
          p.id === cot.pedido_id ? { ...p, estado: 'FALTA_APROBAR_COTIZACION' as EstadoPedido } : p
        )
      );
    }
  }, [cotizaciones]);

  const solicitarRevisionManager = useCallback((cotizacionId: number) => {
    setCotizaciones((prev) =>
      prev.map((c) =>
        c.id === cotizacionId ? { ...c, solicitud_manager_pendiente: true } : c
      )
    );
  }, []);

  const revisarSolicitudManager = useCallback((cotizacionId: number) => {
    setCotizaciones((prev) =>
      prev.map((c) =>
        c.id === cotizacionId ? { ...c, solicitud_manager_pendiente: false } : c
      )
    );
  }, []);

  const actualizarCotizacion = useCallback(
    (cotizacionId: number, items: { examen_id: number; nombre: string; cantidad: number; precio_base: number; precio_final: number }[]) => {
      const total = items.reduce((s, i) => s + i.precio_final * i.cantidad, 0);
      setCotizaciones((prev) =>
        prev.map((c) =>
          c.id === cotizacionId
            ? {
                ...c,
                items: items.map((i) => ({
                  ...i,
                  variacion_pct: i.precio_base !== 0 ? ((i.precio_final - i.precio_base) / i.precio_base) * 100 : 0,
                })),
                total,
              }
            : c
        )
      );
    },
    []
  );

  const aprobarCotizacionCliente = useCallback((cotizacionId: number) => {
    setCotizaciones((prev) =>
      prev.map((c) => (c.id === cotizacionId ? { ...c, estado: 'APROBADA' as const } : c))
    );
    const cot = cotizaciones.find((c) => c.id === cotizacionId);
    if (cot) {
      setPedidos((prev) =>
        prev.map((p) =>
          p.id === cot.pedido_id
            ? {
                ...p,
                estado: 'COTIZACION_APROBADA' as EstadoPedido,
                cotizacion_id: cot.id,
                cotizacion_numero: cot.numero_cotizacion,
              }
            : p
        )
      );
    }
  }, [cotizaciones]);

  const rechazarCotizacionCliente = useCallback((cotizacionId: number, mensaje?: string) => {
    setCotizaciones((prev) =>
      prev.map((c) =>
        c.id === cotizacionId ? { ...c, estado: 'RECHAZADA' as const, mensaje_rechazo: mensaje } : c
      )
    );
    const cot = cotizaciones.find((c) => c.id === cotizacionId);
    if (cot && !cot.es_complementaria) {
      setPedidos((prev) =>
        prev.map((p) =>
          p.id === cot.pedido_id ? { ...p, estado: 'COTIZACION_RECHAZADA' as EstadoPedido } : p
        )
      );
    }
  }, [cotizaciones]);

  const crearFactura = useCallback(
    (pedidoId: number, total: number) => {
      const pedido = pedidos.find((p) => p.id === pedidoId);
      if (!pedido) return null;
      const nueva: Factura = {
        id: facturas.length + 1,
        numero_factura: `FAC-2025-${String(pedidoId).padStart(6, '0')}`,
        pedido_id: pedidoId,
        pedido_numero: pedido.numero_pedido,
        cotizacion_numero: pedido.cotizacion_numero || `COT-2025-${String(pedidoId).padStart(6, '0')}`,
        cliente_nombre: pedido.cliente_nombre,
        fecha: new Date().toISOString().split('T')[0],
        estado: 'PENDIENTE',
        total,
      };
      setFacturas((prev) => [...prev, nueva]);
      setPedidos((prev) =>
        prev.map((p) =>
          p.id === pedidoId
            ? {
                ...p,
                estado: 'FALTA_PAGO_FACTURA' as EstadoPedido,
                factura_id: nueva.id,
                factura_numero: nueva.numero_factura,
              }
            : p
        )
      );
      return nueva;
    },
    [pedidos, facturas.length]
  );

  const agregarHistorial = useCallback((pedidoId: number, item: Omit<HistorialItem, 'id'>) => {
    setHistorial((prev) => {
      const arr = prev[pedidoId] || [];
      const nuevo = { ...item, id: arr.length + 1 };
      return { ...prev, [pedidoId]: [...arr, nuevo] };
    });
  }, []);

  const getPacientesPorPedido = useCallback(
    (pedidoId: number) => pacientesEmpresa.filter((p) => p.pedido_id === pedidoId),
    [pacientesEmpresa]
  );

  const crearPedidoCliente = useCallback(
    (clienteId: number, clienteNombre: string, totalEmpleados: number, examenes: { id: number; nombre: string; cantidad: number; precio_base: number }[]) => {
      const nuevo: Pedido = {
        id: pedidos.length + 1,
        numero_pedido: `PED-2025-${String(pedidos.length + 1).padStart(6, '0')}`,
        cliente_id: clienteId,
        cliente_nombre: clienteNombre,
        fecha_creacion: new Date().toISOString().split('T')[0],
        estado: 'PENDIENTE',
        total_empleados: totalEmpleados,
        examenes,
      };
      setPedidos((prev) => [...prev, nuevo]);
      return nuevo;
    },
    [pedidos]
  );

  const actualizarPedido = useCallback(
    (pedidoId: number, totalEmpleados: number, examenes: { id: number; nombre: string; cantidad: number; precio_base: number }[]) => {
      setPedidos((prev) =>
        prev.map((p) =>
          p.id === pedidoId ? { ...p, total_empleados: totalEmpleados, examenes } : p
        )
      );
    },
    []
  );

  const finalizarPedidoCliente = useCallback((pedidoId: number) => {
    setPedidos((prev) =>
      prev.map((p) =>
        p.id === pedidoId && p.estado === 'PENDIENTE'
          ? { ...p, estado: 'LISTO_PARA_COTIZACION' as EstadoPedido }
          : p
      )
    );
  }, []);

  const agregarPacientes = useCallback(
    (pedidoId: number, pacientes: { dni: string; nombre_completo: string; cargo?: string; area?: string; examenes_asignados: number[] }[]) => {
      const nuevos = pacientes.map((pa, i) => ({
        id: pacientesEmpresa.length + i + 1,
        pedido_id: pedidoId,
        ...pa,
        examenes_completados: [] as number[],
      }));
      setPacientesEmpresa((prev) => [...prev, ...nuevos]);
      return nuevos.length;
    },
    [pacientesEmpresa.length]
  );

  const reemplazarPacientes = useCallback(
    (pedidoId: number, pacientes: { dni: string; nombre_completo: string; cargo?: string; area?: string; examenes_asignados: number[] }[]) => {
      setPacientesEmpresa((prev) => {
        const otros = prev.filter((p) => p.pedido_id !== pedidoId);
        const maxId = otros.length > 0 ? Math.max(...otros.map((p) => p.id)) : 0;
        const nuevos = pacientes.map((pa, i) => ({
          id: maxId + i + 1,
          pedido_id: pedidoId,
          ...pa,
          examenes_completados: [] as number[],
        }));
        return [...otros, ...nuevos];
      });
      return pacientes.length;
    },
    []
  );

  const marcarExamenCompletado = useCallback((pacienteId: number, examenId: number) => {
    setPacientesEmpresa((prev) =>
      prev.map((p) =>
        p.id === pacienteId
          ? {
              ...p,
              examenes_completados: p.examenes_completados.includes(examenId)
                ? p.examenes_completados.filter((e) => e !== examenId)
                : [...p.examenes_completados, examenId],
            }
          : p
      )
    );
  }, []);

  return useMemo(
    () => ({
      pedidos,
      cotizaciones,
      facturas,
      pacientesEmpresa,
      preciosBase: PRECIOS_BASE,
      clientes: CLIENTES,
      getPedido,
      getCotizacion,
      getHistorial,
      getPacientesPorPedido,
      crearCotizacion,
      crearCotizacionCliente,
      crearCotizacionComplementaria,
      getTotalFacturable,
      getCotizacionBasePorPedido,
      actualizarCotizacion,
      enviarCotizacion,
      enviarAlManager,
      solicitarRevisionManager,
      revisarSolicitudManager,
      aprobarCotizacionCliente,
      rechazarCotizacionCliente,
      crearFactura,
      agregarHistorial,
      crearPedidoCliente,
      actualizarPedido,
      finalizarPedidoCliente,
      agregarPacientes,
      reemplazarPacientes,
      marcarExamenCompletado,
    }),
    [
      pedidos,
      cotizaciones,
      facturas,
      historial,
      pacientesEmpresa,
      getPedido,
      getCotizacion,
      getHistorial,
      getPacientesPorPedido,
      crearCotizacion,
      crearCotizacionCliente,
      crearCotizacionComplementaria,
      getTotalFacturable,
      getCotizacionBasePorPedido,
      actualizarCotizacion,
      enviarCotizacion,
      enviarAlManager,
      solicitarRevisionManager,
      revisarSolicitudManager,
      aprobarCotizacionCliente,
      rechazarCotizacionCliente,
      crearFactura,
      agregarHistorial,
      crearPedidoCliente,
      actualizarPedido,
      finalizarPedidoCliente,
      agregarPacientes,
      reemplazarPacientes,
      marcarExamenCompletado,
    ]
  );
}
