import { normalizarTextoExamenImport } from '@/utils/parseEmpleadosFile';

export type ExamenNoEncontradoImport = {
  nombre: string;
  pacientes: Array<{ dni?: string; nombrePaciente: string }>;
};

export function normalizarListaExamenesNoEncontrados(
  list: ExamenNoEncontradoImport[] | string[] | null | undefined
): ExamenNoEncontradoImport[] {
  if (!list?.length) return [];
  return list
    .map((item) =>
      typeof item === 'string'
        ? { nombre: String(item).trim(), pacientes: [] }
        : {
            nombre: String(item.nombre).trim(),
            pacientes: item.pacientes ?? [],
          }
    )
    .filter((x) => x.nombre);
}

type EmpleadoConNombresExamenes = {
  dni?: string;
  nombre_completo?: string;
  nombres_examenes?: string[];
};

/** Agrupa exámenes no resueltos con los pacientes del import que los tenían asignados. */
export function buildExamenesNoEncontradosConPacientes(
  empleados: EmpleadoConNombresExamenes[],
  noEncontradosPorClave: Map<string, string>
): ExamenNoEncontradoImport[] {
  const byClave = new Map<string, ExamenNoEncontradoImport>();
  for (const emp of empleados) {
    for (const nom of emp.nombres_examenes ?? []) {
      const clave = normalizarTextoExamenImport(nom);
      if (!noEncontradosPorClave.has(clave)) continue;
      const nombreCanon = noEncontradosPorClave.get(clave)!;
      if (!byClave.has(clave)) {
        byClave.set(clave, { nombre: nombreCanon, pacientes: [] });
      }
      const entry = byClave.get(clave)!;
      const dni = String(emp.dni ?? '').trim();
      const nombrePaciente = String(emp.nombre_completo ?? '').trim() || 'Sin nombre';
      const pacKey = `${dni}|${nombrePaciente}`;
      if (!entry.pacientes.some((p) => `${p.dni ?? ''}|${p.nombrePaciente}` === pacKey)) {
        entry.pacientes.push({ dni: dni || undefined, nombrePaciente });
      }
    }
  }
  return Array.from(byClave.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
}

function formatPacienteCorto(p: { dni?: string; nombrePaciente: string }): string {
  const dn = p.dni ? ` (DNI ${p.dni})` : '';
  return `${p.nombrePaciente}${dn}`;
}

export function formatExamenesNoEncontradosAlerta(
  items: ExamenNoEncontradoImport[],
  maxItems = 5
): string {
  const slice = items.slice(0, maxItems);
  const lines = slice.map((item) => {
    if (item.pacientes.length === 0) return `• ${item.nombre}`;
    const pacs = item.pacientes.map((p) => `  - ${formatPacienteCorto(p)}`).join('\n');
    return `• ${item.nombre}\n${pacs}`;
  });
  const restantes = Math.max(0, items.length - slice.length);
  const suffix =
    restantes > 0 ? `\n\n(+ ${restantes} más. Revise la lista completa en "Ver más".)` : '';
  return `${lines.join('\n\n')}${suffix}\n\nAsigne exámenes manualmente desde "Trabajadores y exámenes".`;
}

export function formatExamenesNoEncontradosBanner(
  items: ExamenNoEncontradoImport[],
  maxExams = 3
): string {
  const slice = items.slice(0, maxExams);
  const lines = slice.map((item) => {
    if (item.pacientes.length === 0) return item.nombre;
    const pacs = item.pacientes.map(formatPacienteCorto).join(', ');
    return `${item.nombre} → ${pacs}`;
  });
  const restantes = Math.max(0, items.length - slice.length);
  const suffix = restantes > 0 ? ` (+${restantes} más)` : '';
  return `Asigne manualmente: ${lines.join(' · ')}${suffix}`;
}
