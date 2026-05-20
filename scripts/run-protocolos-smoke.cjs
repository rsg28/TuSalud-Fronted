#!/usr/bin/env node
/**
 * Helper: enumera todos los archivos .xlsx/.pdf de excel-trials y lanza el
 * smoke test pasando los paths exactos (con caracteres unicode intactos).
 *
 * Resuelve el problema de PowerShell rompiendo nombres con acentos.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const TRIALS = process.env.PROTOCOLO_TRIALS_DIR
  || 'C:/Users/rgome/OneDrive/Desktop/excel-trials';

if (!fs.existsSync(TRIALS)) {
  console.error('No existe el directorio:', TRIALS);
  process.exit(2);
}

const items = fs
  .readdirSync(TRIALS)
  .filter((f) => !f.startsWith('~$'))
  .map((f) => path.join(TRIALS, f));

const xlsx = items.filter((f) => f.toLowerCase().endsWith('.xlsx'));
const pdf = items.filter((f) => f.toLowerCase().endsWith('.pdf'));

console.log(`Archivos Excel detectados: ${xlsx.length}`);
xlsx.forEach((f) => console.log('  ·', path.basename(f)));
console.log(`Archivos PDF detectados: ${pdf.length}`);
pdf.forEach((f) => console.log('  ·', path.basename(f)));

const env = {
  ...process.env,
  PROTOCOLO_XLSX_PATH: xlsx.join(';'),
  PROTOCOLO_PDF_PATH: pdf.join(';'),
};

const isWin = process.platform === 'win32';
const r = spawnSync(
  isWin ? 'npx.cmd' : 'npx',
  ['vitest', 'run', 'lib/protocolos-suite.smoke.test.ts', '--reporter=verbose'],
  { stdio: 'inherit', env, cwd: path.resolve(__dirname, '..'), shell: isWin }
);
process.exit(r.status ?? 1);
