export type PedidoExamenPrecio = {
  id: number;
  tipo_item?: string | null;
  perfil_id?: number | null;
  tipo_emo?: string | null;
  examen_id?: number | null;
  precio_base: number;
};

export type ExamenPerfilSnap = {
  examen_id: number;
  precio_base?: number;
};

export type ItemExtraPrecio = {
  precio_base?: number;
  precio_final?: number;
  examen_id?: number | null;
};

function tipoItem(e: PedidoExamenPrecio): 'PERFIL' | 'EXAMEN' {
  const explicito = e.tipo_item ? String(e.tipo_item).toUpperCase() : null;
  if (explicito === 'PERFIL' || explicito === 'EXAMEN') return explicito;
  return e.perfil_id ? 'PERFIL' : 'EXAMEN';
}

/**
 * Calcula precios finales al pulsar «Usar precios de BD» en nueva cotización.
 * Propaga el precio base del catálogo a exámenes sueltos y a cada examen dentro de perfiles.
 */
export function computeAplicarPreciosBd(opts: {
  examenes: PedidoExamenPrecio[];
  examenesPorPerfilPedido: Record<string, ExamenPerfilSnap[]>;
  itemsExtra: ItemExtraPrecio[];
  pedidoItemEstaEnBase: (e: PedidoExamenPrecio) => boolean;
  examenesCubiertosPorPerfil?: Set<number>;
  resolverPrecioBdExamen?: (examenId: number) => number;
}): {
  preciosEditados: Record<number, number>;
  preciosExamenesPerfilPedido: Record<number, Record<number, number>>;
  itemsExtra: ItemExtraPrecio[];
} {
  const {
    examenes,
    examenesPorPerfilPedido,
    itemsExtra,
    pedidoItemEstaEnBase,
    examenesCubiertosPorPerfil,
    resolverPrecioBdExamen,
  } = opts;

  const precioBdPorExamenId = new Map<number, number>();

  const resolver = (examenId: number, fallback = 0): number => {
    if (precioBdPorExamenId.has(examenId)) {
      return precioBdPorExamenId.get(examenId)!;
    }
    const fromFn = resolverPrecioBdExamen?.(examenId);
    if (fromFn != null && Number.isFinite(fromFn)) {
      precioBdPorExamenId.set(examenId, fromFn);
      return fromFn;
    }
    return fallback;
  };

  for (const arr of Object.values(examenesPorPerfilPedido)) {
    for (const ex of arr) {
      const id = Number(ex.examen_id);
      if (!id) continue;
      const p = Number(ex.precio_base);
      if (Number.isFinite(p) && p >= 0) {
        precioBdPorExamenId.set(id, p);
      }
    }
  }

  for (const e of examenes) {
    if (pedidoItemEstaEnBase(e)) continue;
    if (tipoItem(e) !== 'EXAMEN' || e.examen_id == null) continue;
    const examenId = Number(e.examen_id);
    if (examenesCubiertosPorPerfil?.has(examenId)) continue;
    const p = Number(e.precio_base);
    if (Number.isFinite(p) && p >= 0) {
      precioBdPorExamenId.set(examenId, p);
    }
  }

  for (const it of itemsExtra) {
    if (it.examen_id == null) continue;
    const examenId = Number(it.examen_id);
    const p = Number(it.precio_base);
    if (Number.isFinite(p) && p > 0) {
      precioBdPorExamenId.set(examenId, p);
    }
  }

  const preciosEditados: Record<number, number> = {};
  const preciosExamenesPerfilPedido: Record<number, Record<number, number>> = {};

  for (const e of examenes) {
    if (pedidoItemEstaEnBase(e)) continue;
    const tipo = tipoItem(e);

    if (tipo === 'PERFIL' && e.perfil_id != null && e.tipo_emo != null) {
      const snapshotKey = `${e.perfil_id}|${String(e.tipo_emo).toUpperCase()}`;
      const snap = examenesPorPerfilPedido[snapshotKey];
      if (snap && snap.length > 0) {
        const inner: Record<number, number> = {};
        for (const ex of snap) {
          const examenId = Number(ex.examen_id);
          if (!examenId) continue;
          inner[examenId] = resolver(
            examenId,
            Number(ex.precio_base) || 0
          );
        }
        preciosExamenesPerfilPedido[e.id] = inner;
      } else {
        preciosEditados[e.id] = Number(e.precio_base) || 0;
      }
      continue;
    }

    if (tipo === 'EXAMEN' && e.examen_id != null) {
      const examenId = Number(e.examen_id);
      if (examenesCubiertosPorPerfil?.has(examenId)) continue;
      preciosEditados[e.id] = resolver(examenId, Number(e.precio_base) || 0);
    }
  }

  // Propagar: mismo examen_id → mismo precio BD en todos los perfiles que lo contengan.
  for (const [examenId, precio] of precioBdPorExamenId) {
    for (const e of examenes) {
      if (pedidoItemEstaEnBase(e)) continue;
      if (tipoItem(e) !== 'PERFIL' || e.perfil_id == null || e.tipo_emo == null) continue;
      const snapshotKey = `${e.perfil_id}|${String(e.tipo_emo).toUpperCase()}`;
      const snap = examenesPorPerfilPedido[snapshotKey];
      if (!snap?.some((ex) => Number(ex.examen_id) === examenId)) continue;
      if (!preciosExamenesPerfilPedido[e.id]) {
        preciosExamenesPerfilPedido[e.id] = {};
      }
      preciosExamenesPerfilPedido[e.id][examenId] = precio;
    }
    for (const e of examenes) {
      if (pedidoItemEstaEnBase(e)) continue;
      if (tipoItem(e) === 'EXAMEN' && Number(e.examen_id) === examenId) {
        if (!examenesCubiertosPorPerfil?.has(examenId)) {
          preciosEditados[e.id] = precio;
        }
      }
    }
  }

  const itemsExtraOut = itemsExtra.map((it) => {
    const examenId = it.examen_id != null ? Number(it.examen_id) : null;
    let precioFinal = Number(it.precio_base) || 0;
    if (examenId != null) {
      const fromResolver = resolverPrecioBdExamen?.(examenId);
      if (fromResolver != null && Number.isFinite(fromResolver) && fromResolver > 0) {
        precioFinal = fromResolver;
      } else {
        precioFinal = resolver(examenId, precioFinal);
      }
    }
    return { ...it, precio_final: precioFinal };
  });

  return { preciosEditados, preciosExamenesPerfilPedido, itemsExtra: itemsExtraOut };
}
