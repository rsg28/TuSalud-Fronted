/**
 * Tests del detector de tipo EMO desde encabezados de columnas de protocolos.
 *
 * Garantiza que las variantes morfológicas comunes (VISITANTE/VISITANTES,
 * PRE OCUPACIONAL/PREINGRESO, PERIODICO/ANUAL, RETIRO/EGRESO) se reconocen
 * correctamente. La intención NO es enumerar nombres de clientes; cada caso
 * representa una variante real observada en archivos de protocolo.
 */
import { describe, expect, it } from 'vitest';
import { detectarTipoEmoDesdeHeader } from './protocoloSeccionesNumeradas';

describe('detectarTipoEmoDesdeHeader — variantes morfológicas', () => {
  it.each([
    ['PRE OCUPACIONAL', 'PREOC'],
    ['Pre-Ocupacional', 'PREOC'],
    ['PREINGRESO', 'PREOC'],
    ['PRE INGRESO', 'PREOC'],
    ['De Ingreso', 'PREOC'],
    ['EMPO', 'PREOC'],
  ])('"%s" → PREOC', (header, esperado) => {
    expect(detectarTipoEmoDesdeHeader(header).tipo).toBe(esperado);
  });

  it.each([
    ['PERIODICO', 'ANUAL'],
    ['Periódico', 'ANUAL'],
    ['ANUAL', 'ANUAL'],
    ['EMO ANUAL', 'ANUAL'],
    ['Cada 2 años', 'ANUAL'],
    ['REINCORPORACION', 'ANUAL'],
    ['Reincorporación', 'ANUAL'],
  ])('"%s" → ANUAL', (header, esperado) => {
    expect(detectarTipoEmoDesdeHeader(header).tipo).toBe(esperado);
  });

  it.each([
    ['RETIRO', 'RETIRO'],
    ['Retiro', 'RETIRO'],
    ['EGRESO', 'RETIRO'],
    ['EMR', 'RETIRO'],
    ['EMO RETIRO', 'RETIRO'],
  ])('"%s" → RETIRO', (header, esperado) => {
    expect(detectarTipoEmoDesdeHeader(header).tipo).toBe(esperado);
  });

  it.each([
    ['VISITA', 'VISITA'],
    ['Visitas', 'VISITA'],
    // Caso observado en protocolo real (SIA INVER): la columna se llama
    // "VISITANTES (1)" y antes se mapeaba como "OTRO" por usar `\bvisita\b`.
    ['VISITANTE', 'VISITA'],
    ['VISITANTES', 'VISITA'],
    ['VISITANTES (1)', 'VISITA'],
    ['EVENTO', 'VISITA'],
  ])('"%s" → VISITA', (header, esperado) => {
    expect(detectarTipoEmoDesdeHeader(header).tipo).toBe(esperado);
  });

  it.each([
    'ADMINISTRATIVO',
    'OPERATIVOS',
    'OFICINA CENTRAL',
    'BÁSICO OFICINA',
    'PROTOCOLO HITACHI',
    'CONDUCTOR',
    'SOLDADOR',
  ])('"%s" no se confunde con ningún tipo EMO (queda null)', (header) => {
    expect(detectarTipoEmoDesdeHeader(header).tipo).toBeNull();
  });
});
