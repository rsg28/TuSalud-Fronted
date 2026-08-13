/**
 * Tipos y helpers compartidos para el modelo HÍBRIDO de items
 * (cotizacion_items / pedido_items / factura_detalle).
 *
 * Cada línea puede ser:
 *   - tipo_item = 'EXAMEN' → un examen suelto (examen_id NOT NULL)
 *   - tipo_item = 'PERFIL' → un perfil completo con tipo_emo
 *                            (perfil_id + tipo_emo NOT NULL, examen_id NULL)
 */

export type TipoItem = 'PERFIL' | 'EXAMEN';
export type TipoEmo = 'PREOC' | 'ANUAL' | 'RETIRO' | 'VISITA';

export interface ItemBase {
  /** id de fila en BD (si ya existe) */
  id?: number;
  tipo_item: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  /** nombre a mostrar (puede venir resuelto vía JOIN). */
  nombre: string;
  cantidad: number;
  /** Precio base (catálogo). 0 cuando no hay tarifa configurada. */
  precio_base: number;
  /** Precio final cotizado (puede diferir de precio_base). */
  precio_final?: number;
  /** Variación porcentual sobre precio_base. */
  variacion_pct?: number;
  /** Subtotal precalculado (precio_final * cantidad). */
  subtotal?: number;
  /** Nombres derivados (cuando vienen del backend con JOIN). */
  examen_nombre?: string | null;
  perfil_nombre?: string | null;
}

/** Normaliza el tipo del item a partir del payload (defaultea a EXAMEN). */
export function getTipoItem(it: { tipo_item?: string | null; perfil_id?: number | null }): TipoItem {
  const explicito = typeof it.tipo_item === 'string' ? it.tipo_item.toUpperCase() : null;
  if (explicito === 'PERFIL' || explicito === 'EXAMEN') return explicito;
  return it.perfil_id ? 'PERFIL' : 'EXAMEN';
}

/** Identidad única estable de un ítem (para keys de React, dedup, comparar, etc.). */
export function itemKey(it: {
  tipo_item?: string | null;
  perfil_id?: number | null;
  tipo_emo?: string | null;
  examen_id?: number | null;
  perfil_origen_id?: number | null;
  perfil_origen_tipo_emo?: string | null;
}): string {
  const tipo = getTipoItem(it);
  if (tipo === 'PERFIL') {
    return `PERFIL|${it.perfil_id ?? 0}|${(it.tipo_emo ?? '').toUpperCase()}`;
  }
  const exId = it.examen_id ?? 0;
  const origenId = it.perfil_origen_id;
  if (origenId != null && origenId > 0) {
    const tipoOrigen = (it.perfil_origen_tipo_emo ?? '').toUpperCase();
    return `EXAMEN|${exId}|${origenId}|${tipoOrigen}`;
  }
  return `EXAMEN|${exId}`;
}

/** Etiqueta amigable para el tipo EMO. */
export function labelTipoEmo(tipo: string | null | undefined): string {
  switch ((tipo || '').toUpperCase()) {
    case 'PREOC':
      return 'Pre-Ocupacional';
    case 'ANUAL':
      return 'Anual';
    case 'RETIRO':
      return 'Retiro';
    case 'VISITA':
      return 'Visita';
    default:
      return tipo || '';
  }
}

/** Etiqueta corta del tipo EMO (badge). */
export function shortTipoEmo(tipo: string | null | undefined): string {
  switch ((tipo || '').toUpperCase()) {
    case 'PREOC':
      return 'PreOc';
    case 'ANUAL':
      return 'Anual';
    case 'RETIRO':
      return 'Retiro';
    case 'VISITA':
      return 'Visita';
    default:
      return tipo || '';
  }
}

/** True si el ítem es un perfil EMO. */
export function isPerfil(it: { tipo_item?: string | null; perfil_id?: number | null }): boolean {
  return getTipoItem(it) === 'PERFIL';
}

/** Rechaza cadenas vacías o literales "null"/"undefined" que a veces vienen en JSON. */
export function nombreCandidatoValido(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  if (!t) return null;
  const low = t.toLowerCase();
  if (low === 'null' || t === 'undefined') return null;
  return t;
}

/** Nombre de examen para listados y API; siempre con fallback a Examen #id. */
export function nombreExamenLegible(
  raw: { nombre?: string | null; examen_nombre?: string | null } | null | undefined,
  examenId: number | null | undefined
): string {
  const n = nombreCandidatoValido(raw?.examen_nombre) ?? nombreCandidatoValido(raw?.nombre);
  if (n) return n;
  if (examenId != null && Number.isFinite(Number(examenId))) return `Examen #${examenId}`;
  return 'Examen';
}

/** Texto principal a mostrar en una línea de ítem. */
export function nombreMostrar(it: ItemBase): string {
  if (isPerfil(it)) {
    return (
      nombreCandidatoValido(it.perfil_nombre) ??
      nombreCandidatoValido(it.nombre) ??
      `Perfil #${it.perfil_id ?? '?'}`
    );
  }
  return nombreExamenLegible(
    { nombre: it.nombre, examen_nombre: it.examen_nombre },
    it.examen_id ?? null
  );
}

/** Construye un payload mínimo válido para POST/PUT del backend. */
export function toApiItem(it: ItemBase): {
  tipo_item: TipoItem;
  perfil_id?: number | null;
  tipo_emo?: TipoEmo | null;
  examen_id?: number | null;
  nombre: string;
  cantidad: number;
  precio_base: number;
  precio_final?: number;
} {
  const tipo = getTipoItem(it);
  if (tipo === 'PERFIL') {
    return {
      tipo_item: 'PERFIL',
      perfil_id: it.perfil_id ?? null,
      tipo_emo: (it.tipo_emo ?? null) as TipoEmo | null,
      examen_id: null,
      nombre: nombreMostrar(it),
      cantidad: Math.max(1, Number(it.cantidad) || 1),
      precio_base: Number(it.precio_base) || 0,
      precio_final: it.precio_final != null ? Number(it.precio_final) : Number(it.precio_base) || 0,
    };
  }
  return {
    tipo_item: 'EXAMEN',
    perfil_id: null,
    tipo_emo: null,
    examen_id: it.examen_id ?? null,
    nombre: nombreMostrar(it),
    cantidad: Math.max(1, Number(it.cantidad) || 1),
    precio_base: Number(it.precio_base) || 0,
    precio_final: it.precio_final != null ? Number(it.precio_final) : Number(it.precio_base) || 0,
  };
}
