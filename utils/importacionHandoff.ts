/**
 * Entrega síncrona del texto del archivo a «importar-empleados-pedido».
 * Evita la carrera entre `setDatosImportadosPendientes` + `router.push` (la pantalla
 * puede montar antes de que React haya re-renderizado el contexto).
 */
let contenidoPendiente: string | null = null;

export function setImportacionHandoffContenido(contenido: string): void {
  contenidoPendiente = contenido;
}

export function takeImportacionHandoffContenido(): string | null {
  const v = contenidoPendiente;
  contenidoPendiente = null;
  return v;
}
