/**
 * Estilos compartidos para filas de examen en cotización (vista desktop vs móvil).
 * Diseño only: no cambia comportamiento de inputs ni datos.
 */
import { StyleSheet } from 'react-native';

export const examenFilaCompactStyles = StyleSheet.create({
  row: {
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  nombreBlock: {
    width: '100%',
    minWidth: 0,
    paddingRight: 0,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  field: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  fieldPrecio: {
    flex: 1.4,
    minWidth: 0,
    gap: 4,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: '#64748b',
  },
  cantValue: {
    fontSize: 14,
    fontWeight: '600',
  },
  precioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputFull: {
    width: '100%',
    minWidth: 0,
    flex: 1,
  },
  /** Oculta la cabecera tabular (Examen | Cant. | Precio) en móvil. */
  headerHidden: {
    display: 'none',
  },
});
