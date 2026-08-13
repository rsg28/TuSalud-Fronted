#!/usr/bin/env node
/**
 * Genera fixtures de importación en formato libre (sin logo/plantilla FOR-ADM-001).
 * Salida: scripts/fixtures/importar-pedido-formatos/
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');

const OUT_DIR = path.join(__dirname, 'fixtures', 'importar-pedido-formatos');
const CATALOGO = path.join(__dirname, 'fixtures', 'catalogo-demo.json');

function loadCatalogo() {
  if (!fs.existsSync(CATALOGO)) {
    return {
      perfiles_globales_demo: ['ADMINISTRATIVO', 'CONDUCTOR', 'MANIPULADOR DE ALIMENTOS'],
      examenes_adicionales_demo: [
        'Hemograma completo (incluye Hb y Ho)',
        'Audiometría + Otoscopía',
        'Electrocardiograma',
      ],
    };
  }
  return JSON.parse(fs.readFileSync(CATALOGO, 'utf8'));
}

async function writeLibreXlsx(outPath, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Pedido');
  const headers = [
    'DNI',
    'APELLIDOS Y NOMBRES',
    'PUESTO',
    'TIPO DE EXAMEN MEDICO',
    'PERFIL',
    'ADICIOONAL',
  ];
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  ws.columns = [
    { width: 12 },
    { width: 34 },
    { width: 22 },
    { width: 22 },
    { width: 28 },
    { width: 40 },
  ];
  await wb.xlsx.writeFile(outPath);
}

async function writeTsvLibre(outPath, rows) {
  const headers = ['DNI', 'APELLIDOS Y NOMBRES', 'PUESTO', 'TIPO EMO', 'PERFIL', 'EVALUACIONES ADICIONALES'];
  const lines = [headers.join('\t'), ...rows.map((r) => r.join('\t'))];
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
}

async function main() {
  const cat = loadCatalogo();
  const perfiles = cat.perfiles_globales_demo || ['ADMINISTRATIVO', 'CONDUCTOR', 'MANIPULADOR DE ALIMENTOS'];
  const examenes = cat.examenes_adicionales_demo || ['Audiometría + Otoscopía'];
  const pickPerfil = (exact, fallback) =>
    perfiles.find((p) => p.toUpperCase() === exact) ||
    perfiles.find((p) => p.toUpperCase().includes(fallback)) ||
    perfiles[0];
  const perfAdmin = pickPerfil('ADMINISTRATIVO', 'ADMINISTRATIVO');
  const perfManip = pickPerfil('MANIPULADOR DE ALIMENTOS', 'MANIPULADOR DE ALIMENTOS');
  const perfCond = pickPerfil('CONDUCTOR', 'CONDUCTOR');
  const exAud = examenes.find((e) => e.toLowerCase().includes('audiometr')) || examenes[0];
  const exHemo = examenes.find((e) => e.toLowerCase().includes('hemograma')) || examenes[0];
  const exEcg = examenes.find((e) => e.toLowerCase().includes('electro')) || examenes[0];

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const filasLibre = [
    ['71132568', 'VALLE PALACIOS, JUAN CARLOS', 'Operario', 'RETIRO', perfManip, exAud],
    ['76698304', 'RODRIGUEZ TORRES, MARIA', 'Administrativa', 'PRE-OCUPACIONAL', perfAdmin, exHemo],
    ['78023706', 'PEREZ LOPEZ, CARLOS', 'Conductor', 'PREOCUPACIONAL', perfCond, `${exEcg}, ${exHemo}`],
  ];

  await writeLibreXlsx(path.join(OUT_DIR, 'pedido_libre_dni_nombres.xlsx'), filasLibre);

  const filasTsv = [
    ['40001001', 'Mendoza Ruiz, Ana Lucía', 'Auxiliar administrativo', 'PREOC', perfAdmin, exHemo],
    ['40001002', 'Flores Sánchez, Juan Pablo', 'Seguridad industrial', 'ANUAL', perfCond, exAud],
    ['40001003', 'Cruz Mendoza, Henry Martín', 'Electricista', 'RETIRO', perfManip, ''],
  ];
  await writeTsvLibre(path.join(OUT_DIR, 'pedido_libre_minimo.tsv'), filasTsv);

  const filasSimpleXlsx = [
    ['DNI', 'NOMBRE COMPLETO', 'CARGO', 'EMO', 'PERFIL EMO', 'EXAMENES ADICIONALES'],
    ['10000000', 'Mendoza Ruiz, Ana Lucía', 'Auxiliar administrativo', 'PREOC', perfAdmin, exHemo],
    ['10000001', 'Flores Sánchez, Juan Pablo', 'Seguridad industrial', 'ANUAL', perfCond, exAud],
    ['10000002', 'Cruz Mendoza, Henry Martín', 'Electricista', 'RETIRO', perfManip, exEcg],
  ];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Datos');
  for (const row of filasSimpleXlsx) ws.addRow(row);
  await wb.xlsx.writeFile(path.join(OUT_DIR, 'pedido_simple_encabezado_directo.xlsx'));

  console.log('OK fixtures libres en', OUT_DIR);
  console.log('  - pedido_libre_dni_nombres.xlsx');
  console.log('  - pedido_libre_minimo.tsv');
  console.log('  - pedido_simple_encabezado_directo.xlsx');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
