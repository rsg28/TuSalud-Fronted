/**
 * Réplica de la lógica de coincidencia de nombres de `emoPerfilesController.resolve`
 * (sin consultar tipo EMO ni exámenes) para validar en cliente contra `GET /api/emo-perfiles`.
 */

const NORMALIZE_MAP: Record<string, string> = {
  á: 'a',
  é: 'e',
  í: 'i',
  ó: 'o',
  ú: 'u',
  ñ: 'n',
  Á: 'a',
  É: 'e',
  Í: 'i',
  Ó: 'o',
  Ú: 'u',
  Ñ: 'n',
};

export type PerfilNombreRow = { id: number; nombre: string };

export function normalizarNombrePerfilMatch(s: string): string {
  let t = String(s || '').trim();
  t = t.replace(/\u00a0/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');
  t = t.replace(/\s+/g, ' ');
  Object.entries(NORMALIZE_MAP).forEach(([k, v]) => {
    t = t.split(k).join(v);
  });
  return t.toLowerCase();
}

function normalizarNombrePerfilCompactoMatch(s: string): string {
  return normalizarNombrePerfilMatch(s).replace(/\s/g, '');
}

/** Fila del catálogo que correspondería al texto del archivo (mismas reglas que el backend), o null. */
export function perfilResueltoDesdeCatalogo(
  perfiles: PerfilNombreRow[],
  perfilNombreRaw: string
): PerfilNombreRow | null {
  const perfilNombreNorm = normalizarNombrePerfilMatch(perfilNombreRaw);
  const perfilNombreCompact = normalizarNombrePerfilCompactoMatch(perfilNombreRaw);
  let match = perfiles.find((p) => normalizarNombrePerfilMatch(p.nombre) === perfilNombreNorm);
  if (!match && perfilNombreCompact.length >= 2) {
    match = perfiles.find((p) => normalizarNombrePerfilCompactoMatch(p.nombre) === perfilNombreCompact);
  }
  if (!match && perfilNombreNorm.length >= 3) {
    const porContieneArchivo = perfiles.filter((p) =>
      normalizarNombrePerfilMatch(p.nombre).includes(perfilNombreNorm)
    );
    if (porContieneArchivo.length === 1) {
      match = porContieneArchivo[0];
    } else if (porContieneArchivo.length > 1) {
      porContieneArchivo.sort(
        (a, b) => normalizarNombrePerfilMatch(a.nombre).length - normalizarNombrePerfilMatch(b.nombre).length
      );
      match = porContieneArchivo[0];
    }
  }
  if (!match && perfilNombreNorm.length >= 5) {
    match = perfiles.find((p) => {
      const pn = normalizarNombrePerfilMatch(p.nombre);
      return pn.length >= 5 && perfilNombreNorm.includes(pn);
    });
  }
  return match ?? null;
}

/** True si el texto del archivo resolvería a algún perfil del catálogo (mismas reglas que el backend). */
export function perfilNombreResuelveEnCatalogo(perfiles: PerfilNombreRow[], perfilNombreRaw: string): boolean {
  return perfilResueltoDesdeCatalogo(perfiles, perfilNombreRaw) != null;
}
