import { candidatosBusquedaExamenDesdeTexto, elegirExamenCatalogoParaImport } from '../lib/resolverExamenesAdicionalesImport';
import { coincidenNombreExamenImport } from '../utils/parseEmpleadosFile';

const archivo = 'EXAMEN OFTALMOLOGICO';
console.log('Candidatos:', candidatosBusquedaExamenDesdeTexto(archivo));

const catalogo = [
  { examen_id: 654, nombre_examen: 'EXAMEN OFTALMOLOGICO', precio: 10 },
  { examen_id: 691, nombre_examen: 'EXAMEN OFTALMOLOGICO BASICO', precio: 10 },
  { examen_id: 503, nombre_examen: 'EXAMEN OFTALMOLOGICO BASICO VISION LEJOS Y CERCA', precio: 10 },
];
console.log('Elegido con catálogo completo:', elegirExamenCatalogoParaImport(archivo, catalogo)?.nombre_examen);
console.log(
  'Elegido sin id 654:',
  elegirExamenCatalogoParaImport(
    archivo,
    catalogo.filter((x) => x.examen_id !== 654)
  )?.nombre_examen ?? 'null'
);
console.log('Coincide exacto:', coincidenNombreExamenImport(archivo, 'EXAMEN OFTALMOLOGICO'));

const activos = [
  { examen_id: 1542, nombre_examen: 'EXAMEN OFTALMOLOGICA', precio: 1 },
  { examen_id: 623, nombre_examen: 'ANTECEDENTES OFTALMOLOGICOS', precio: 1 },
  { examen_id: 541, nombre_examen: 'Evaluación Oftalmológica completa (AG VISUAL DE CERCA Y LEJOS + ISHIHARA + ESTEREOPSIS)', precio: 1 },
  { examen_id: 1789, nombre_examen: 'EXAMEN FISICO OFTALMOLOGIA', precio: 1 },
];
console.log('Elegir solo activos v2:', elegirExamenCatalogoParaImport(archivo, activos)?.nombre_examen ?? 'null');
console.log('Coincide EXAMEN OFTALMOLOGICA:', coincidenNombreExamenImport(archivo, 'EXAMEN OFTALMOLOGICA'));
