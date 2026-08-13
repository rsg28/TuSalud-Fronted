/** Paso del wizard de nuevo pedido a restaurar al volver de «Revisar cotización». */
let pasoWizardRestore: 1 | 2 | 3 | 4 | null = null;

export function guardarPasoWizardAlAbrirPreview(paso: 1 | 2 | 3 | 4): void {
  pasoWizardRestore = paso;
}

export function consumirPasoWizardRestore(): 1 | 2 | 3 | 4 | null {
  const paso = pasoWizardRestore;
  pasoWizardRestore = null;
  return paso;
}
