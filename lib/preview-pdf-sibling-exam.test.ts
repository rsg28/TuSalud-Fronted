import { describe, expect, it } from 'vitest';
import {
  computeDataVerticalMergeFlags,
  findPreviewDescriptionColumns,
  normalizeProtocolPreviewDataRows,
} from '@/lib/previewPdfProtocolDataRows';

describe('normalizeProtocolPreviewDataRows (PDF paso 1)', () => {
  it('no propaga Oftalmológico Básico por merge de Excel en filas 1)–4)', () => {
    const rows = [
      ['', '', 'Oftalmológico Básico', 'Oftalmológico Básico', 'X', 'X'],
      ['', '', 'Oftalmológico Básico', '1) Tonometría ocular.', 'X', ''],
      ['', '', 'Oftalmológico Básico', '2) Fondo de ojo sin dilatación.', 'X', ''],
      ['', '', 'Oftalmológico Básico', '3) Test de deslumbramiento.', 'X', ''],
      ['', '', 'Oftalmológico Básico', '4) Campimetría por confrontación.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    expect(out[0]![catCol]).toMatch(/Oftalmológico Básico/i);
    expect(out[1]![catCol] ?? '').not.toMatch(/Básico/i);
    expect(out[2]![catCol] ?? '').not.toMatch(/Básico/i);
  });

  it('con Básico propagado, Completo es el único bloque vertical de 1)–4)', () => {
    const rows = [
      ['', '', 'Oftalmológico Básico', 'Oftalmológico Básico', 'X', 'X'],
      ['', '', 'Oftalmológico Básico', 'Oftalmológica Completo', '1) Tonometría ocular.', 'X', ''],
      ['', '', 'Oftalmológico Básico', '', '2) Fondo de ojo sin dilatación.', 'X', ''],
      ['', '', 'Oftalmológico Básico', '', '3) Test de deslumbramiento.', 'X', ''],
      ['', '', 'Oftalmológico Básico', '', '4) Campimetría por confrontación.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    expect(out[1]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[2]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[3]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[4]![catCol]).toMatch(/Oftalmológica Completo/i);
    const merge = computeDataVerticalMergeFlags(out, '#eef');
    const basicoMerge = merge.some((f, ri) =>
      (out[ri]?.[catCol] ?? '').match(/Básico/i) && f.verticalLabelCols?.size
    );
    expect(basicoMerge).toBe(false);
    expect(merge.some((f) => f.verticalLabelCols?.size)).toBe(true);
  });

  it('Oftalmológico Básico queda como examen suelto (no agrupa 1) 2) 3) 4))', () => {
    const rows = [
      ['', '', 'Oftalmológico Básico', 'Oftalmológico Básico', 'X', 'X'],
      ['', '', 'Oftalmológica Completo', '1) Tonometría ocular.', 'X', ''],
      ['', '', '', '2) Fondo de ojo sin dilatación.', 'X', ''],
      ['', '', '', '3) Test de deslumbramiento.', 'X', ''],
      ['', '', '', '4) Campimetría por confrontación.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    expect(out[0]![catCol]).toMatch(/Oftalmológico Básico/i);
    expect(out[1]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[2]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[3]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[4]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[0]![catCol]).not.toMatch(/Completo/i);
  });

  it('elimina fila puente del merge (sin texto en descripción) entre 2) y 3)', () => {
    const rows = [
      ['', '', 'Oftalmológica Completo', '1) Tonometría.', 'X', ''],
      ['', '', '', '2) Fondo de ojo.', 'X', ''],
      ['', '', '', '', 'X', ''],
      ['', '', '', '3) Test.', 'X', ''],
      ['', '', '', '4) Campimetría.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    expect(out.length).toBe(4);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    expect(out[0]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[3]![catCol]).toMatch(/Oftalmológica Completo/i);
    const itemCol = findPreviewDescriptionColumns(out).find((c) => c !== catCol)!;
    expect(out[0]![itemCol]).toMatch(/^1\)/);
    expect(out[1]![itemCol]).toMatch(/^2\)/);
    expect(out[2]![itemCol]).toMatch(/^3\)/);
    expect(out[3]![itemCol]).toMatch(/^4\)/);
  });

  it('elimina fila puente Transaltisa con sheetRowNumber + merge respetado (col ancla vacía)', () => {
    // Caso real: el parser Excel respeta los merges → las filas esclavas de
    // "Oftalmológica Completo" tienen vacía la celda ancla. La fila puente
    // queda con todas las columnas vacías excepto las marcas X.
    // 9 columnas reales del archivo Transaltisa.
    const rows = [
      ['1', '', '', 'Anexo 16 (Evaluación clínica)', 'X', 'X', 'X', '', ''],
      ['2', '', '', 'Anexo 16 A', 'X', 'X', 'X', '', ''],
      ['3', '', '', 'Oftalmológico Básico', 'X', 'X', 'X', '', ''],
      ['4', '', 'Oftalmológica Completo', '1) Tonometría ocular (D/C glaucoma).', 'X', '', 'X', '', ''],
      ['5', '', '', '2) Fondo de ojo sin dilatación.', 'X', '', 'X', '', ''],
      ['6', '', '', '', 'X', '', 'X', '', ''],
      ['7', '', '', '3) Test de deslumbramiento.', 'X', '', 'X', '', ''],
      ['8', '', '', '4) Campimetría por confrontación.', 'X', '', 'X', '', ''],
      ['9', '', '', 'Musculoesquelético completo', 'X', 'X', 'X', '', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    expect(out.length).toBe(8);
    const subCol = findPreviewDescriptionColumns(out).find((c) =>
      out.some((r) => /^[1-4]\)/.test((r[c] ?? '').trim()))
    )!;
    expect(out[3]![subCol]).toMatch(/^1\)/);
    expect(out[4]![subCol]).toMatch(/^2\)/);
    expect(out[5]![subCol]).toMatch(/^3\)/);
    expect(out[6]![subCol]).toMatch(/^4\)/);
  });

  it('elimina fila puente cuando el merge propaga el texto en la columna ancla', () => {
    const rows = [
      ['', '', 'Oftalmológica Completo', '1) Tonometría.', 'X', ''],
      ['', '', 'Oftalmológica Completo', '2) Fondo de ojo.', 'X', ''],
      ['', '', 'Oftalmológica Completo', '', 'X', ''],
      ['', '', 'Oftalmológica Completo', '3) Test.', 'X', ''],
      ['', '', 'Oftalmológica Completo', '4) Campimetría.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    expect(out.length).toBe(4);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    const itemCol = findPreviewDescriptionColumns(out).find((c) => c !== catCol)!;
    expect(out[0]![itemCol]).toMatch(/^1\)/);
    expect(out[1]![itemCol]).toMatch(/^2\)/);
    expect(out[2]![itemCol]).toMatch(/^3\)/);
    expect(out[3]![itemCol]).toMatch(/^4\)/);
    for (let i = 0; i < 4; i++) {
      expect(out[i]![catCol]).toMatch(/Oftalmológica Completo/i);
    }
  });

  it('elimina fila puente aunque la columna de sub-examen tenga pocas celdas de texto', () => {
    const rows = [
      ['', '', 'Oftalmológica Completo', '1) Tonometría.', 'X', ''],
      ['', '', '', '', 'X', ''],
      ['', '', '', '2) Fondo de ojo.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    expect(out.length).toBe(2);
    const itemCol = findPreviewDescriptionColumns(out).find((c) =>
      out.some((r) => /^1\)|^2\)/.test((r[c] ?? '').trim()))
    )!;
    expect(out[0]![itemCol]).toMatch(/^1\)/);
    expect(out[1]![itemCol]).toMatch(/^2\)/);
  });

  it('detecta bloque vertical por columna merge (ancla + filas vacías a la derecha con ítems)', () => {
    const rows = [
      ['', '', 'Oftalmológico Básico', 'Oftalmológico Básico', 'X', 'X'],
      ['', '', 'Oftalmológica Completo', '1) Tonometría ocular.', 'X', ''],
      ['', '', '', '2) Fondo de ojo sin dilatación.', 'X', ''],
      ['', '', '', '3) Test de deslumbramiento.', 'X', ''],
      ['', '', '', '4) Campimetría por confrontación.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    for (let i = 1; i <= 4; i++) {
      expect(out[i]![catCol]).toMatch(/Oftalmológica Completo/i);
    }
  });

  it('une 1)–4) aunque haya fila vacía entre 2) y 3) (espaciado dentro del merge)', () => {
    const rows = [
      ['', '', 'Oftalmológico Básico', 'Oftalmológico Básico', 'X', 'X'],
      ['', '', '', '1) Tonometría ocular.', 'X', ''],
      ['', '', '', '2) Fondo de ojo sin dilatación.', 'X', ''],
      ['', '', '', '', 'X', ''],
      ['', '', 'Oftalmológica Completo', '3) Test de deslumbramiento.', 'X', ''],
      ['', '', '', '4) Campimetría por confrontación.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    // La fila puente sin texto en descripción se colapsa con el merge.
    expect(out.length).toBe(5);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    expect(out[0]![catCol]).toMatch(/Oftalmológico Básico/i);
    for (let i = 1; i <= 4; i++) {
      expect(out[i]![catCol]).toMatch(/Oftalmológica Completo/i);
    }
    const merge = computeDataVerticalMergeFlags(out, '#eef');
    const anchorIdx = merge.findIndex((f) => f.verticalLabelCols?.size);
    expect(anchorIdx).toBeGreaterThanOrEqual(1);
  });

  it('coloca Oftalmológica Completo a la izquierda de sub-exámenes 3) y 4) (PDF Transaltisa)', () => {
    const rows = [
      ['', '', 'Oftalmológica Completo', 'X', 'X'],
      ['', '', '3) Test de deslumbramiento.', 'X', ''],
      ['', '', '4) Campimetría por confrontación.', 'X', ''],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    const catCol = findPreviewDescriptionColumns(out)[0]!;
    expect(out[0]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[1]![catCol]).toMatch(/Oftalmológica Completo/i);
    expect(out[2]![catCol]).toMatch(/Oftalmológica Completo/i);
    const itemCol = findPreviewDescriptionColumns(out).find((c) => c !== catCol)!;
    expect(out[1]![itemCol]).toMatch(/^3\)/);
    expect(out[2]![itemCol]).toMatch(/^4\)/);
    const merge = computeDataVerticalMergeFlags(out, '#eef');
    const anchor = merge.findIndex((f) => f.verticalLabelCols?.size);
    expect(anchor).toBeGreaterThanOrEqual(0);
  });

  it('conserva subfila bajo el mismo N° (p. ej. Astenopia tras Oftalmológica)', () => {
    const rows = [
      ['', '3', 'EvaluaciónOftalmológica (Agudeza Visual cerca, lejos y Tes de Ishihara)', 'X', 'X'],
      [
        '',
        '3',
        'EvaluaciónOftalmológica (Agudeza Visual cerca, lejos y Tes de Ishihara)',
        'Evaluación de Astenopia Ocupacional',
        'X',
        'X',
      ],
      ['', '4', 'EXAMEN PSICOLÓGICO (SEGÚN - RM-312)', 'X', 'X'],
    ];
    const out = normalizeProtocolPreviewDataRows(rows);
    const flat = out.map((r) => r.join(' ')).join('\n');
    expect(flat).toMatch(/Astenopia/i);
    expect(flat).toMatch(/Oftalmológica|Oftalmologica/i);
  });
});
