import type { ReniecValidacionRespuesta } from '@/hooks/useReniec';
import { normalizarParaComparacion } from '@/utils/parseEmpleadosFile';

export type PacienteReniecInput = {
  dni: string;
  nombre_completo: string;
};

export type PacienteReniecObjetivo = PacienteReniecInput & {
  id: string;
};

export type ReniecMismatch = {
  dni: string;
  nombreArchivo: string;
  nombreReniec: string;
  codigoVerificacion?: string | null;
  okReniec: boolean;
  motivo?: 'formato_dni' | 'reniec_sin_respuesta' | 'nombre_no_coincide';
};

export type ReniecCacheEntry = ReniecValidacionRespuesta & { nombreCompletoReniec?: string };

export type ValidarDniFn = (dni: string) => Promise<ReniecValidacionRespuesta>;

function digitOnly(s: string): string {
  return String(s || '').replace(/[^\d]/g, '');
}

function normalizarNombreParaReniec(s: string): string {
  return normalizarParaComparacion(s.replace(/[^\wáéíóúñÁÉÍÓÚÑ\s]/g, ' '));
}

function tokensDe(s: string): string[] {
  return normalizarNombreParaReniec(s).split(' ').filter(Boolean);
}

function similitudTokens(a: string, b: string): number {
  const ta = tokensDe(a);
  const tb = tokensDe(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter++;
  return inter / Math.max(setA.size, setB.size, 1);
}

function nombreCompletoDesdeReniec(ren: ReniecValidacionRespuesta['reniec']): string {
  if (!ren) return '';
  if (ren.nombre_completo) return String(ren.nombre_completo).trim();
  if (ren.nombres && ren.apellido_paterno && ren.apellido_materno) {
    return `${ren.nombres} ${ren.apellido_paterno} ${ren.apellido_materno}`.trim();
  }
  return '';
}

async function consultarReniec(
  dni: string,
  validarDni: ValidarDniFn,
  cache: Map<string, ReniecCacheEntry>
): Promise<ReniecCacheEntry> {
  const cached = cache.get(dni);
  if (cached) return cached;
  try {
    const resp = await validarDni(dni);
    const entry: ReniecCacheEntry = {
      ...resp,
      nombreCompletoReniec: nombreCompletoDesdeReniec(resp.reniec),
    };
    cache.set(dni, entry);
    return entry;
  } catch (e) {
    const entry: ReniecCacheEntry = {
      ok: false,
      reniec: null,
      error: e instanceof Error ? e.message : String(e),
    };
    cache.set(dni, entry);
    return entry;
  }
}

function evaluarPaciente(
  paciente: PacienteReniecInput,
  ren: ReniecCacheEntry | undefined
): ReniecMismatch | null {
  const dniOriginal = String(paciente.dni || '').trim();
  const dniDig = digitOnly(dniOriginal);
  if (!dniOriginal) return null;

  if (dniDig.length !== 8) {
    return {
      dni: dniDig || dniOriginal,
      nombreArchivo: paciente.nombre_completo,
      nombreReniec: '—',
      codigoVerificacion: null,
      okReniec: false,
      motivo: 'formato_dni',
    };
  }

  const reniecNombre = ren?.nombreCompletoReniec || '';
  if (!ren?.ok || !reniecNombre) {
    return {
      dni: dniDig,
      nombreArchivo: paciente.nombre_completo,
      nombreReniec: reniecNombre || '—',
      codigoVerificacion: ren?.reniec?.codigo_verificacion ?? null,
      okReniec: false,
      motivo: 'reniec_sin_respuesta',
    };
  }

  if (similitudTokens(paciente.nombre_completo, reniecNombre) < 0.4) {
    return {
      dni: dniDig,
      nombreArchivo: paciente.nombre_completo,
      nombreReniec: reniecNombre,
      codigoVerificacion: ren?.reniec?.codigo_verificacion ?? null,
      okReniec: true,
      motivo: 'nombre_no_coincide',
    };
  }

  return null;
}

/**
 * Consulta RENIEC (con caché por DNI) y devuelve solo los pacientes con incidencia.
 */
export async function validarPacientesConReniec(
  pacientes: PacienteReniecInput[],
  validarDni: ValidarDniFn,
  cache: Map<string, ReniecCacheEntry>
): Promise<ReniecMismatch[]> {
  const dnisPendientes = new Set<string>();
  for (const p of pacientes) {
    const dniDig = digitOnly(String(p.dni || '').trim());
    if (dniDig.length === 8) dnisPendientes.add(dniDig);
  }

  const lista = Array.from(dnisPendientes).filter((d) => !cache.has(d));
  if (lista.length > 0) {
    const limit = Math.min(6, Math.max(1, lista.length));
    let cursor = 0;
    const worker = async () => {
      while (cursor < lista.length) {
        const idx = cursor++;
        await consultarReniec(lista[idx], validarDni, cache);
      }
    };
    await Promise.all(new Array(limit).fill(0).map(() => worker()));
  }

  const mismatches: ReniecMismatch[] = [];
  for (const p of pacientes) {
    const dniDig = digitOnly(String(p.dni || '').trim());
    const mismatch = evaluarPaciente(p, dniDig.length === 8 ? cache.get(dniDig) : undefined);
    if (mismatch) mismatches.push(mismatch);
  }
  return mismatches;
}
