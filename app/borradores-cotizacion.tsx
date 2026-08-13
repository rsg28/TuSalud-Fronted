/**
 * Página dedicada: propuestas de cotización (vendedor).
 * Archivos del cliente (PDF/Excel/Word) que se parsean y luego se adjuntan a un pedido.
 * Se accede desde Cotizaciones vía el botón "Propuestas".
 */
import { useRouter } from 'expo-router';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { BorradoresCotizacionPanel } from '@/components/cotizaciones/BorradoresCotizacionSection';

export default function BorradoresCotizacionScreen() {
  const router = useRouter();

  return (
    <TuSaludScreenShell
      title="Propuestas de cotización"
      onBack={() => router.back()}
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      <BorradoresCotizacionPanel />
    </TuSaludScreenShell>
  );
}
