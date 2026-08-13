import { esCotizacionComplementaria, type CotizacionRef } from '@/lib/cotizacionPrincipal';
import {
  buildSnapshotComplementariaNegativaDesdeItems,
  combinarSnapshotsEnOrden,
  parseSnapshotCotizacionWizard,
  reconstruirSnapshotDesdePedidoPacientes,
  type NuevoPedidoSnapshot,
  type PacientePedidoSnapshotRaw,
} from '@/lib/nuevoPedidoSnapshot';
import { api } from '@/services/api';
import { storage } from '@/services/storage';

type CotizacionPedidoRef = CotizacionRef & {
  id?: number;
  total?: number | null;
  creador_tipo?: string | null;
  wizard_snapshot_json?: unknown;
};

function ordenarCotizacionesAprobadas(cotizaciones: CotizacionPedidoRef[]): CotizacionPedidoRef[] {
  return cotizaciones
    .filter((c) => String(c.estado ?? '').toUpperCase() === 'APROBADA')
    .sort((a, b) => {
      const aComp = esCotizacionComplementaria(a) ? 1 : 0;
      const bComp = esCotizacionComplementaria(b) ? 1 : 0;
      if (aComp !== bComp) return aComp - bComp;
      return Number(a.id ?? 0) - Number(b.id ?? 0);
    });
}

async function reconstruirDesdePacientesExamenes(
  pedidoId: number,
  meta: { empresa_id: number | null; sede_id: number | null }
): Promise<NuevoPedidoSnapshot | null> {
  const token = await storage.getToken();
  if (!token) return null;
  try {
    const data = await api.request<{ pacientes?: PacientePedidoSnapshotRaw[] }>(
      `/api/pedidos/${pedidoId}/pacientes-examenes`,
      { token }
    );
    return reconstruirSnapshotDesdePedidoPacientes(meta, data.pacientes ?? []);
  } catch {
    return null;
  }
}

async function cargarSnapshotDeCotizacion(
  cot: CotizacionPedidoRef,
  meta: { pedido_id: number; empresa_id: number | null; sede_id: number | null }
): Promise<NuevoPedidoSnapshot | null> {
  let snap = parseSnapshotCotizacionWizard(cot.wizard_snapshot_json);
  if (snap) return snap;

  const cotId = Number(cot.id);
  if (!Number.isFinite(cotId) || cotId <= 0) return null;

  const token = await storage.getToken();
  if (!token) return null;

  try {
    const res = await api.request<{
      cotizacion?: CotizacionPedidoRef & { wizard_snapshot_json?: unknown };
      items?: Array<{
        examen_id?: number | null;
        nombre?: string | null;
        precio_final?: number | null;
        cantidad?: number | null;
      }>;
    }>(`/api/cotizaciones/${cotId}`, { token });

    snap = parseSnapshotCotizacionWizard(res.cotizacion?.wizard_snapshot_json);
    if (snap) return snap;

    if (esCotizacionComplementaria(cot)) {
      const total = Number(res.cotizacion?.total ?? cot.total ?? 0);
      if (Number.isFinite(total) && total < 0) {
        return buildSnapshotComplementariaNegativaDesdeItems(res.items ?? [], meta);
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Combina snapshots de cotizaciones APROBADA (principal + complementarias) en orden cronológico.
 * Si la principal no tiene snapshot wizard, usa el estado actual del pedido (ya incluye complementarias aplicadas).
 */
export async function cargarSnapshotCombinadoCotizacionesAprobadas(params: {
  pedidoId: number;
  empresa_id: number | null;
  sede_id: number | null;
  cotizaciones: CotizacionPedidoRef[];
}): Promise<NuevoPedidoSnapshot | null> {
  const meta = {
    pedido_id: params.pedidoId,
    empresa_id: params.empresa_id,
    sede_id: params.sede_id,
  };

  const aprobadas = ordenarCotizacionesAprobadas(params.cotizaciones ?? []);
  if (!aprobadas.length) {
    return reconstruirDesdePacientesExamenes(params.pedidoId, meta);
  }

  const principal = aprobadas.find((c) => !esCotizacionComplementaria(c));
  const complementarias = aprobadas.filter((c) => esCotizacionComplementaria(c));

  let mainSnap: NuevoPedidoSnapshot | null = null;
  if (principal) {
    mainSnap = await cargarSnapshotDeCotizacion(principal, meta);
  }

  if (!mainSnap) {
    return reconstruirDesdePacientesExamenes(params.pedidoId, meta);
  }

  const compSnaps: NuevoPedidoSnapshot[] = [];
  for (const c of complementarias) {
    const snap = await cargarSnapshotDeCotizacion(c, meta);
    if (snap) compSnaps.push(snap);
  }

  if (!compSnaps.length) return mainSnap;

  return (
    combinarSnapshotsEnOrden([mainSnap, ...compSnaps], meta) ??
    mainSnap
  );
}
