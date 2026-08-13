import type { TipoEmo } from '@/lib/items';

/**
 * Agrupa ítems extra de nueva-cotización en perfiles (catálogo / locales)
 * o «sueltos» (exámenes adicionales).
 *
 * Perfiles creados desde cero (tipo PERFIL sin perfil_id, con o sin
 * local_perfil_key) SIEMPRE van a `perfil-uni`, nunca a sueltos.
 */

export type GrupoExtraTipo = 'perfil' | 'sueltos' | 'perfil-uni';

export type ItemExtraAgrupable = {
  tipo_item?: string | null;
  perfil_id?: number | null;
  tipo_emo?: string | null;
  examen_id?: number | null;
  nombre?: string | null;
  perfil_origen_id?: number | null;
  perfil_origen_nombre?: string | null;
  perfil_origen_tipo_emo?: string | null;
  perfil_origen_condiciones?: { codigos?: string[] } | null;
  condiciones?: { codigos?: string[] } | null;
  local_perfil_key?: string | null;
  perfil_origen_local_key?: string | null;
};

export type GrupoExtraCotizacion = {
  tipo: GrupoExtraTipo;
  key: string;
  perfilId: number | null;
  tipoEmo: TipoEmo | null;
  nombre: string;
  indices: number[];
};

export type AgruparItemsExtraOpts = {
  /**
   * Plantilla / cotización manual sin pedido: no existen «exámenes adicionales».
   * Cualquier huérfano se trata como perfil-uni.
   */
  forzarPerfilPlantilla?: boolean;
  /** Claves de perfil del pedido ya cubiertas (se omiten del mapa extra). */
  clavesPerfilPedido?: Set<string>;
  /** Exámenes sueltos del pedido (se omiten si el extra es el mismo examen). */
  examenIdsPedidoStandalone?: Set<number>;
  /** Construye clave perfil+emo+condicionales (misma que clavePerfilEmoCot). */
  clavePerfilPedido?: (
    perfilId: number,
    tipoEmo: string | null | undefined,
    codigos: string[]
  ) => string;
};

function asTipoEmo(v: string | null | undefined): TipoEmo | null {
  if (!v) return null;
  const u = String(v).toUpperCase();
  if (u === 'PREOC' || u === 'ANUAL' || u === 'RETIRO' || u === 'VISITA') return u;
  return 'PREOC';
}

function codigosDe(it: ItemExtraAgrupable): string[] {
  const fromOrigen = it.perfil_origen_condiciones?.codigos;
  if (Array.isArray(fromOrigen) && fromOrigen.length > 0) {
    return fromOrigen.map((c) => String(c).trim()).filter(Boolean);
  }
  const fromCond = it.condiciones?.codigos;
  if (Array.isArray(fromCond) && fromCond.length > 0) {
    return fromCond.map((c) => String(c).trim()).filter(Boolean);
  }
  return [];
}

/**
 * Agrupa `itemsExtra` en perfiles (perfil / perfil-uni) y opcionalmente sueltos.
 */
export function agruparItemsExtraCotizacion(
  items: ItemExtraAgrupable[],
  opts: AgruparItemsExtraOpts = {}
): {
  gruposPerfiles: GrupoExtraCotizacion[];
  grupoSueltos: GrupoExtraCotizacion | undefined;
  mapa: Map<string, GrupoExtraCotizacion>;
} {
  const forzarPerfilPlantilla = opts.forzarPerfilPlantilla === true;
  const clavesPerfilPedido = opts.clavesPerfilPedido ?? new Set<string>();
  const examenIdsPedidoStandalone = opts.examenIdsPedidoStandalone ?? new Set<number>();
  const clavePerfilPedido =
    opts.clavePerfilPedido ??
    ((perfilId: number, tipoEmo: string | null | undefined, codigos: string[]) =>
      `${perfilId}|${tipoEmo ?? ''}|${codigos.join(',')}`);

  const mapa = new Map<string, GrupoExtraCotizacion>();

  items.forEach((it, idx) => {
    if (it.perfil_origen_id) {
      const kPerfil = clavePerfilPedido(
        it.perfil_origen_id,
        it.perfil_origen_tipo_emo,
        it.perfil_origen_condiciones?.codigos ?? codigosDe(it)
      );
      if (clavesPerfilPedido.has(kPerfil)) return;
    }
    if (
      String(it.tipo_item || '').toUpperCase() === 'EXAMEN' &&
      !it.perfil_origen_id &&
      it.examen_id != null &&
      examenIdsPedidoStandalone.has(Number(it.examen_id))
    ) {
      return;
    }

    let key: string;
    let nombre: string;
    let perfilId: number | null = null;
    let tipoEmo: TipoEmo | null = null;
    let tipo: GrupoExtraTipo = 'sueltos';
    const tipoItem = String(it.tipo_item || '').toUpperCase();
    const localKey =
      (it.local_perfil_key || it.perfil_origen_local_key || '').trim() || null;

    if (localKey) {
      perfilId =
        tipoItem === 'PERFIL' ? (it.perfil_id ?? null) : (it.perfil_origen_id ?? null);
      tipoEmo =
        tipoItem === 'PERFIL'
          ? asTipoEmo(it.tipo_emo)
          : asTipoEmo(it.perfil_origen_tipo_emo);
      const condKey = (
        tipoItem === 'PERFIL'
          ? codigosDe(it)
          : (it.perfil_origen_condiciones?.codigos ?? codigosDe(it))
      ).join(',');
      key = `perfil-lk-${localKey}-${tipoEmo ?? ''}-${condKey}`;
      nombre =
        tipoItem === 'PERFIL'
          ? String(it.nombre || 'Perfil')
          : String(it.perfil_origen_nombre || it.nombre || 'Perfil');
      tipo = perfilId != null && perfilId > 0 ? 'perfil' : 'perfil-uni';
    } else if (it.perfil_origen_id) {
      perfilId = it.perfil_origen_id;
      tipoEmo = asTipoEmo(it.perfil_origen_tipo_emo);
      const condKey = (it.perfil_origen_condiciones?.codigos ?? []).join(',');
      key = `perfil-${perfilId}-${tipoEmo ?? ''}-${condKey}`;
      nombre = String(it.perfil_origen_nombre || `Perfil #${perfilId}`);
      tipo = 'perfil';
    } else if (
      tipoItem === 'EXAMEN' &&
      it.perfil_origen_nombre &&
      it.perfil_origen_tipo_emo
    ) {
      perfilId = null;
      tipoEmo = asTipoEmo(it.perfil_origen_tipo_emo);
      const condKey = (it.perfil_origen_condiciones?.codigos ?? []).join(',');
      const nomKey = String(it.perfil_origen_nombre).trim().toLowerCase();
      key = `perfil-local-${nomKey}-${tipoEmo ?? ''}-${condKey}`;
      nombre = String(it.perfil_origen_nombre);
      tipo = 'perfil';
    } else if (
      tipoItem === 'PERFIL' ||
      (tipoItem === 'EXAMEN' &&
        (it.examen_id == null || Number(it.examen_id) <= 0))
    ) {
      perfilId = it.perfil_id ?? null;
      tipoEmo = asTipoEmo(it.tipo_emo) ?? 'PREOC';
      const condKey = codigosDe(it).join(',');
      key = `perfil-uni-${perfilId ?? 'x'}-${tipoEmo ?? ''}-${condKey}-${idx}`;
      nombre = String(it.nombre || 'Perfil');
      tipo = 'perfil-uni';
    } else if (forzarPerfilPlantilla) {
      perfilId = null;
      tipoEmo = asTipoEmo(it.tipo_emo) ?? 'PREOC';
      key = `perfil-wrap-${Number(it.examen_id) || idx}`;
      nombre = String(it.nombre || 'Perfil');
      tipo = 'perfil-uni';
    } else {
      key = 'sueltos';
      nombre = 'Exámenes adicionales';
      tipo = 'sueltos';
    }

    let g = mapa.get(key);
    if (!g) {
      g = { tipo, key, perfilId, tipoEmo, nombre, indices: [] };
      mapa.set(key, g);
    }
    g.indices.push(idx);
  });

  const gruposPerfiles = Array.from(mapa.values()).filter(
    (g) => g.tipo === 'perfil' || g.tipo === 'perfil-uni'
  );
  const grupoSueltos = mapa.get('sueltos');

  return { gruposPerfiles, grupoSueltos, mapa };
}
