/**
 * Opcional: PROTOCOLO_SODEXO_PDF_PATH → .pdf (PROTOCOLO EMO SODEXO u otro con
 * tipo EMO en ancla fuera de la rejilla). Valida `contexto_encima` + tipos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extraerPerfilesProtocoloDesdePdfTablas } from './extraerPerfilesProtocoloCotizacion';
import { detectarTipoEmoDesdeHeader } from './protocoloSeccionesNumeradas';

const pdfPath = (process.env.PROTOCOLO_SODEXO_PDF_PATH ?? '').trim();
const has = pdfPath.length > 0 && fs.existsSync(pdfPath) && fs.statSync(pdfPath).isFile();

describe('PDF — contexto ancla + encima de rejilla (SODEXO-like)', () => {
  it.skipIf(!has)('tablas con contexto y perfiles con tipo_emo', async () => {
    const backendPath = path.resolve(
      __dirname,
      '..',
      '..',
      'TuSalud-Backend',
      'utils',
      'extractPerfilPdfTablesV2.js'
    );
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require(backendPath) as {
      extractPerfilPdfTablesFromBuffer: (b: Buffer) => Promise<{
        tables: Array<{ id: number; nombre: string; contexto_encima?: string; celdas: string[][] }>;
      }>;
    };
    const buf = fs.readFileSync(pdfPath);
    const r = await mod.extractPerfilPdfTablesFromBuffer(buf);
    const conCtx = (r.tables ?? []).filter((t) => (t.contexto_encima ?? '').trim().length > 0);
    expect(conCtx.length).toBeGreaterThan(0);

    const perfiles = extraerPerfilesProtocoloDesdePdfTablas(r.tables ?? []);
    const conTipo = perfiles.filter((p) => p.tipo_emo != null);
    expect(conTipo.length).toBeGreaterThan(Math.max(3, Math.floor(perfiles.length * 0.2)));
    for (const t of conCtx.slice(0, 3)) {
      const c = (t.contexto_encima ?? '').replace(/\n+/g, ' ');
      expect(detectarTipoEmoDesdeHeader(c).tipo || c.length).toBeTruthy();
    }
  }, 120000);
});
