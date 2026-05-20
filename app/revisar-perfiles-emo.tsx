/**
 * Pantalla "Revisar perfiles EMO".
 *
 * Es un wrapper delgado sobre `RevisarPerfilesCotizacionScreen`, que ya soporta
 * el flujo EMO via prop `flow="emo"`. Mantenemos un archivo separado para que
 * Expo Router lo monte como una ruta independiente y la cabecera diga lo correcto.
 */
import RevisarPerfilesCotizacionScreen from './revisar-perfiles-cotizacion';

export default function RevisarPerfilesEmoScreen() {
  return <RevisarPerfilesCotizacionScreen flow="emo" />;
}
