/**
 * lib/dataCache.ts
 *
 * Caché de datos liviana de dos niveles:
 *  - Memoria (Map en el módulo): sobrevive a navegaciones dentro de la app.
 *  - Disco (AsyncStorage): sobrevive a reinicios. Se hidrata bajo demanda.
 *
 * Pensada para listas relativamente pequeñas y "fríamente cargadas" como
 *   - Catálogo de precios (categorías, exámenes, perfiles por sede).
 *   - Listado de perfiles EMO.
 *   - Listado de sedes.
 *
 * Estrategia recomendada para usarla en pantallas: **stale-while-revalidate**.
 *   1) Lee `getMem(key)` y muestra los datos al instante si existen.
 *   2) Si no hay nada en memoria, hidrata desde disco y muéstralos.
 *   3) Lanza el fetch en segundo plano y, al terminar, llama a `setEntry`.
 *
 * Con esto, los retornos a una pantalla ya visitada son **inmediatos** y se
 * actualiza el contenido sin parpadeos.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_PREFIX = '@tusalud:cache:';

/** Entrada genérica del cache. */
export type CacheEntry<T> = {
  data: T;
  updatedAt: number;
};

/** Caché en memoria (sobrevive navegaciones, no reinicios). */
const memCache = new Map<string, CacheEntry<unknown>>();

/** Marcas por clave para no hidratar varias veces lo mismo desde disco. */
const hydrationInflight = new Map<string, Promise<unknown>>();

/* ───────────────────────────── lecturas ────────────────────────────────── */

/** Devuelve la entrada en memoria si existe. */
export function getMem<T>(key: string): CacheEntry<T> | null {
  const v = memCache.get(key);
  return (v as CacheEntry<T> | undefined) ?? null;
}

/**
 * Hidrata `key` desde disco si aún no está en memoria. Devuelve la entrada
 * resultante (puede ser null si no existía en disco). Operación idempotente.
 */
export async function hydrateFromDisk<T>(key: string): Promise<CacheEntry<T> | null> {
  if (memCache.has(key)) return getMem<T>(key);

  const inflight = hydrationInflight.get(key);
  if (inflight) {
    await inflight;
    return getMem<T>(key);
  }

  const promise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as CacheEntry<unknown>;
      if (parsed && typeof parsed.updatedAt === 'number') {
        memCache.set(key, parsed);
      }
      return parsed;
    } catch {
      return null;
    }
  })();
  hydrationInflight.set(key, promise);
  try {
    await promise;
  } finally {
    hydrationInflight.delete(key);
  }
  return getMem<T>(key);
}

/* ───────────────────────────── escrituras ──────────────────────────────── */

/**
 * Guarda datos en memoria y los persiste en disco en segundo plano.
 * No bloquea: la persistencia es fire-and-forget.
 */
export function setEntry<T>(key: string, data: T): CacheEntry<T> {
  const entry: CacheEntry<T> = { data, updatedAt: Date.now() };
  memCache.set(key, entry as CacheEntry<unknown>);
  // Fire-and-forget. Si falla la escritura en disco, no impacta al usuario.
  AsyncStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry)).catch(() => {});
  return entry;
}

/** Invalida una clave (memoria + disco). */
export function invalidate(key: string): void {
  memCache.delete(key);
  AsyncStorage.removeItem(STORAGE_PREFIX + key).catch(() => {});
}

/** Invalida todas las claves cuyo prefijo coincide. */
export function invalidateByPrefix(prefix: string): void {
  for (const k of Array.from(memCache.keys())) {
    if (k.startsWith(prefix)) memCache.delete(k);
  }
  AsyncStorage.getAllKeys()
    .then((keys) => {
      const target = keys.filter((k) => k.startsWith(STORAGE_PREFIX + prefix));
      if (target.length > 0) AsyncStorage.multiRemove(target).catch(() => {});
    })
    .catch(() => {});
}

/** Limpia toda la caché (memoria + disco). Útil al cerrar sesión. */
export async function clearAll(): Promise<void> {
  memCache.clear();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const target = keys.filter((k) => k.startsWith(STORAGE_PREFIX));
    if (target.length > 0) await AsyncStorage.multiRemove(target);
  } catch {
    /* ignore */
  }
}

/* ───────────────────────────── helpers ─────────────────────────────────── */

/** Determina si una entrada está más fresca que `maxAgeMs`. */
export function isFresh(entry: CacheEntry<unknown> | null, maxAgeMs: number): boolean {
  if (!entry) return false;
  return Date.now() - entry.updatedAt < maxAgeMs;
}
