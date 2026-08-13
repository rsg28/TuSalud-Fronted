import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { processLoadedExcelWorkbook } from '../lib/excelSheetLogsCore';
import { extraerPerfilesProtocoloCotizacion } from '../lib/extraerPerfilesProtocoloCotizacion';
import { docxBufferToExcelWorkbook } from '../lib/docxToExcelWorkbook';
import {
  inferirCondicionesDesdePerfil,
  labelsCondiciones,
} from '../lib/condicionesPerfil';

const DIR = 'C:/Users/rgome/Downloads/cot_pres';

async function sheetsFromFile(filePath: string) {
  const buf = fs.readFileSync(filePath);
  const lower = filePath.toLowerCase();
  let wb: ExcelJS.Workbook;
  if (lower.endsWith('.docx')) {
    wb = await docxBufferToExcelWorkbook(buf);
  } else {
    wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(buf) as never);
  }
  return processLoadedExcelWorkbook(wb, { forCotizacionPreview: true });
}

async function main() {
  const files = fs
    .readdirSync(DIR)
    .filter((f) => /\.(xlsx|docx)$/i.test(f))
    .sort();

  for (const f of files) {
    const full = path.join(DIR, f);
    console.log('\n====', f);
    try {
      const sheets = await sheetsFromFile(full);
      const perfiles = extraerPerfilesProtocoloCotizacion(sheets);
      console.log(`hojas=${sheets.length} perfiles=${perfiles.length}`);

      const conCond: Array<{ nombre: string; tipo: string | null; cond: string }> = [];
      for (const p of perfiles) {
        const c = inferirCondicionesDesdePerfil(
          p.nombre,
          p.notas ?? null,
          p.examenes.map((ex) => ex.nombre || ex.texto_origen || '')
        );
        if (c.codigos.length === 0 && !c.nota) continue;
        const label = [
          ...labelsCondiciones(c.codigos),
          c.nota ? `nota:${c.nota}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        conCond.push({
          nombre: p.nombre,
          tipo: p.tipo_emo,
          cond: label,
        });
      }
      console.log(`con_condicionales_inferidas=${conCond.length}`);
      for (const row of conCond.slice(0, 30)) {
        console.log(`  [${row.tipo ?? '-'}] ${row.nombre} → ${row.cond}`);
      }
      if (conCond.length > 30) console.log(`  … +${conCond.length - 30} más`);
    } catch (e) {
      console.log('ERROR:', e instanceof Error ? e.message : e);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
