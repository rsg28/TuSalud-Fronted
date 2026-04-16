/**
 * Muestra la matriz de celdas de un PDF (extractor de tablas) en DevTools.
 * Compartido entre Perfiles EMO y Cotizaciones (misma lectura de PDF en backend).
 */
export function logTablaCeldasEnConsola(celdas: string[][], titulo?: string) {
  if (titulo) {
    console.log(titulo);
  }
  if (!celdas?.length) {
    console.log('(sin filas)');
    return;
  }
  const maxCols = Math.max(...celdas.map((r) => r.length), 0);
  const filasParaTable = celdas.map((row, i) => {
    const o: Record<string, string> = { fila: String(i + 1) };
    for (let j = 0; j < maxCols; j++) {
      o[`col ${j + 1}`] = row[j] ?? '';
    }
    return o;
  });
  console.table(filasParaTable);
  console.log('JSON (copiar/pegar):');
  console.log(JSON.stringify(celdas, null, 2));
}
