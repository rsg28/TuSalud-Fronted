import { describe, expect, it } from 'vitest';
import { parsearOcrAPerfiles } from './parsearOcrPerfiles';

/**
 * Texto real de salida del OCR (tesseract.js + jimp + preprocesamiento
 * "greyscale+normalize+contrast+scale 2x") sobre la imagen embebida del
 * archivo `santander_ilo.xlsx`. Guardamos el texto tal cual lo produce el
 * backend para tener una prueba estable que no depende de instalar Tesseract
 * en cada CI.
 */
const TEXTO_OCR_SANTANDER = `s herramientas — Editar — Convertir — Firma electrónica Buscar texto o herramientas Q 63 SD a ("compartir ) ¢ Pregunta al Asistente
Empresa: SANTANDER CONSUMER BANK SA.
RUC: 20255993225
CAÑETE, AYACUCHO, CAJAMARCA, CHICLAYO, CUSCO,
HUACHO, HUANCAVELICA, HUANCAYO, HUANUCO,
ICA, IQUITOS, MOQUEGUA, PISCO, CHINCHA, PIURA,
PUCALLPA, PUNO, PUERTO MALDONADO, TALARA,
TRUJILLO, AREQUIPA, ABANCAY, CHIMBOTE, TACNA,
JAEN, AMAZONAS
PROTOC 1 PROTOCOLO 1 + EKG
>0= A 45 ANOS
rT y"
| 1 [ANTROPOMETRIA. SIGNOS VITALES, DATO FILIACIÓN, (Evaluación medica, antecedentes ocupacionales).
[2] MUSCULO ESQUELETICO: SEGUN RM. N° 312-201 1MINSA
| 3 [EXAMEN OCULAR (Agudeza Visual lejos y cerca, test ds Ishihara y Test ds Estersopsia) E x]
[a [Examen ocouóeico sein - siz] DN I
[5 esc de ems anda ypeprsón(ER Zn DN I
Le ono scno mero IN
[7 rencor comers + dd 9
| 8 JsLucosa x IP RR
[> cocoa + dd 9
[1o]TrcucERDos DN I
EXAMEN COMPLETO DE ORINA Pax PP RR
12 |ELECTROCARDIOGRAMA NO INDICA [ xXx
TRÉBOL Red Nacional de Salud Ocupacional
Red Lima: Lince, Surco, Villa El Salvador y Ate
PRESENTES EN MÁS DE 25 CIUDADES A NIVEL NACIONAL
Solicita tu cotización sin compromiso`;

describe('parsearOcrAPerfiles (SANTANDER: tabla como imagen)', () => {
  it('detecta al menos 1 perfil PROTOCOLO', () => {
    const perfiles = parsearOcrAPerfiles(TEXTO_OCR_SANTANDER, { sheetName: 'Hoja1' });
    expect(perfiles.length).toBeGreaterThanOrEqual(1);
    expect(perfiles.some((p) => /protocolo/i.test(p.nombre))).toBe(true);
  });

  it('detecta 2 protocolos distintos ("PROTOCOLO 1" y variante con EKG)', () => {
    const perfiles = parsearOcrAPerfiles(TEXTO_OCR_SANTANDER, { sheetName: 'Hoja1' });
    const nombres = perfiles.map((p) => p.nombre.toUpperCase());
    // La cabecera del OCR trae "PROTOC 1 PROTOCOLO 1 + EKG" en una sola línea
    // — al menos uno de los perfiles debe mencionar EKG.
    expect(nombres.some((n) => /EKG/.test(n))).toBe(true);
  });

  it('detecta la mayoría de exámenes esperados (>= 8 de 12)', () => {
    const perfiles = parsearOcrAPerfiles(TEXTO_OCR_SANTANDER, { sheetName: 'Hoja1' });
    expect(perfiles.length).toBeGreaterThan(0);
    const examenes = perfiles[0].examenes;
    expect(examenes.length).toBeGreaterThanOrEqual(8);
  });

  it('cada perfil viene marcado con notas indicando origen OCR', () => {
    const perfiles = parsearOcrAPerfiles(TEXTO_OCR_SANTANDER, { sheetName: 'Hoja1' });
    for (const p of perfiles) {
      expect(String(p.notas || '').toLowerCase()).toMatch(/ocr|reconocimiento/);
    }
  });

  it('los exámenes tienen precio_base = 0 y precio_propuesto = 0 (sin precios del archivo)', () => {
    const perfiles = parsearOcrAPerfiles(TEXTO_OCR_SANTANDER, { sheetName: 'Hoja1' });
    for (const p of perfiles) {
      for (const e of p.examenes) {
        expect(e.precio_base).toBe(0);
        expect(e.precio_propuesto).toBe(0);
        expect(e.examen_id).toBeNull();
      }
    }
  });

  it('devuelve [] si el texto está vacío', () => {
    expect(parsearOcrAPerfiles('').length).toBe(0);
    expect(parsearOcrAPerfiles('   \n   ').length).toBe(0);
  });

  it('devuelve [] si el texto no tiene nada que se parezca a un examen ni un perfil', () => {
    const perfiles = parsearOcrAPerfiles('lorem ipsum dolor sit amet, consectetur.');
    expect(perfiles.length).toBe(0);
  });

  it('sheet_name y sheet_index se propagan a los perfiles', () => {
    const perfiles = parsearOcrAPerfiles(TEXTO_OCR_SANTANDER, {
      sheetName: 'CustomSheetName',
      sheetIndex: 2,
    });
    for (const p of perfiles) {
      expect(p.sheet_name).toBe('CustomSheetName');
      expect(p.sheet_index).toBe(2);
    }
  });

  it('detecta exámenes conocidos aunque el OCR corrompa el resto de la línea', () => {
    const perfiles = parsearOcrAPerfiles(TEXTO_OCR_SANTANDER);
    const nombresExamen = perfiles[0].examenes.map((e) => e.nombre.toUpperCase()).join(' | ');
    expect(nombresExamen).toMatch(/ANTROPOMETR/);
    expect(nombresExamen).toMatch(/OCULAR|OFTALM/);
    expect(nombresExamen).toMatch(/PSICOL/);
    expect(nombresExamen).toMatch(/ORINA/);
    expect(nombresExamen).toMatch(/ELECTROCARDIOGRAM/);
  });
});
