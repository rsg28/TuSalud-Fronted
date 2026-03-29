/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadParseEmpleadosFile() {
  const parserPath = path.join(__dirname, '..', 'utils', 'parseEmpleadosFile.ts');
  const source = fs.readFileSync(parserPath, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2019,
    },
    reportDiagnostics: false,
  }).outputText;

  const moduleObj = { exports: {} };
  const context = {
    module: moduleObj,
    exports: moduleObj.exports,
    require,
    console,
  };
  vm.runInNewContext(output, context, { filename: 'parseEmpleadosFile.transpiled.js' });
  return moduleObj.exports;
}

function toCsvFromAoA(aoa) {
  return aoa
    .map((row) =>
      row.map((cell) => {
        const s = cell == null ? '' : String(cell).replace(/\s+/g, ' ').trim();
        if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
      }).join(',')
    )
    .join('\n');
}

function assert(condition, message) {
  if (!condition) {
    console.error('ASSERTION FAILED:', message);
    process.exit(1);
  }
}

function run() {
  const { parseEmpleadosFile } = loadParseEmpleadosFile();

  const header = [
    'N°',
    'NOMBRES Y APELLIDOS',
    'DNI',
    'PERFIL (según cotización)',
    'PREOC.',
    'ANUAL',
    'RETIRO',
    'VISITA',
    'EVALUACIONES ADICIONALES / CONDICIONALES',
  ];

  const file1 = [
    header,
    ['1', 'Juan Perez', '12345678', 'Perfil A', 'X', '', '', '', 'Hemograma Completo; Glucosa'],
    ['2', 'Maria Diaz', '22334455', 'Perfil A', 'X', '', '', '', 'Colesterol'],
  ];
  const csv1 = toCsvFromAoA(file1);
  const res1 = parseEmpleadosFile(csv1);
  console.log('file1 =>', { empleados: res1.empleados.length, mensajes: res1.mensajes });
  assert(res1.empleados.length === 2, 'file1: debe parsear 2 empleados');
  const emp1 = res1.empleados.find((e) => e.dni === '12345678');
  assert(emp1?.perfil_nombre === 'Perfil A', 'file1: perfil_nombre correcto (Juan)');
  assert(emp1?.emo_tipo === 'PREOC', 'file1: emo_tipo PREOC (Juan)');
  assert(
    (emp1?.nombres_examenes ?? []).length === 2,
    'file1: nombres_examenes 2 (separados por ;)'
  );

  const file2 = [
    header,
    ['1', 'Ana Gomez', '87654321', 'Perfil B', '', 'x', '', '', 'TGO; TGP;  \n  Colesterol'],
    ['2', 'Carlos Ruiz', '99887766', 'Perfil B', '', 'X', '', '', 'Trigliceridos'],
  ];
  const csv2 = toCsvFromAoA(file2);
  const res2 = parseEmpleadosFile(csv2);
  console.log('file2 =>', { empleados: res2.empleados.length, mensajes: res2.mensajes });
  assert(res2.empleados.length === 2, 'file2: debe parsear 2 empleados');
  const emp2 = res2.empleados.find((e) => e.dni === '87654321');
  assert(emp2?.perfil_nombre === 'Perfil B', 'file2: perfil_nombre correcto (Ana)');
  assert(emp2?.emo_tipo === 'ANUAL', 'file2: emo_tipo ANUAL (Ana)');
  assert(
    (emp2?.nombres_examenes ?? []).length === 3,
    'file2: nombres_examenes 3 (separados por ; y salto de línea)'
  );

  const file3 = [
    header,
    ['1', 'Luis Torres', '11223344', 'Perfil C', '', '', 'SI', '', 'Urea'],
    ['2', 'Elena Salas', '44556677', 'Perfil C', '', '', 'X', '', 'Sodio; Potasio'],
  ];
  const csv3 = toCsvFromAoA(file3);
  const res3 = parseEmpleadosFile(csv3);
  console.log('file3 =>', { empleados: res3.empleados.length, mensajes: res3.mensajes });
  assert(res3.empleados.length === 2, 'file3: debe parsear 2 empleados');
  const emp3 = res3.empleados.find((e) => e.dni === '11223344');
  assert(emp3?.perfil_nombre === 'Perfil C', 'file3: perfil_nombre correcto (Luis)');
  assert(emp3?.emo_tipo === 'RETIRO', 'file3: emo_tipo RETIRO (Luis)');
  assert((emp3?.nombres_examenes ?? []).length === 1, 'file3: 1 examen adicional');

  console.log('OK: parser EMO (generados) funciona como se espera.');
}

run();

