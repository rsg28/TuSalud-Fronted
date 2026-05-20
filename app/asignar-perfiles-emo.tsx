/**
 * Pantalla "Asignar perfiles EMO".
 *
 * Wrapper sobre `AsignarCotizacionDestinoScreen` con `flow="emo"`. Hace que el
 * componente genérico haga el camino EMO (sin pedido / sin cotización), y crea
 * los perfiles via `crearPerfil` + `guardarExamenesPorTipoReal`.
 */
import AsignarCotizacionDestinoScreen from './asignar-cotizacion-destino';

export default function AsignarPerfilesEmoScreen() {
  return <AsignarCotizacionDestinoScreen flow="emo" />;
}
