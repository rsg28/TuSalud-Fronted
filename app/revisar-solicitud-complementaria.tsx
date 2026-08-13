import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useThemeColor } from '@/hooks/use-theme-color';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';
import { useSolicitudesAgregar } from '@/hooks/useSolicitudesAgregar';
import { useUser } from '@/contexts/UserContext';

/**
 * Resuelve (o genera en servidor) la cotización complementaria y redirige a revisión.
 */
export default function RevisarSolicitudComplementariaScreen() {
  const router = useRouter();
  const { isCliente } = useUser();
  const primaryColor = useThemeColor({}, 'primary');
  const textMuted = useThemeColor({ light: '#64748b', dark: '#94a3b8' }, 'text');
  const { solicitudId: solicitudIdParam } = useLocalSearchParams<{
    solicitudId?: string;
    pedidoId?: string;
  }>();
  const solicitudId = solicitudIdParam ? parseInt(String(solicitudIdParam), 10) : NaN;

  const { resolverCotizacionComplementaria } = useSolicitudesAgregar();
  const [error, setError] = useState<string | null>(null);

  const redirigir = useCallback(
    (cotizacionId: number) => {
      router.replace({
        pathname: isCliente ? '/ver-cotizacion-cliente' : '/ver-cotizacion',
        params: {
          cotizacionId: String(cotizacionId),
          solicitudId: String(solicitudId),
        },
      });
    },
    [isCliente, router, solicitudId]
  );

  useEffect(() => {
    if (!Number.isFinite(solicitudId)) {
      setError('Parámetros de solicitud inválidos.');
      return;
    }

    let cancelado = false;

    (async () => {
      try {
        const res = await resolverCotizacionComplementaria(solicitudId);
        if (cancelado) return;

        const cotizacionId = res.cotizacion_complementaria_id;
        if (cotizacionId) {
          redirigir(cotizacionId);
          return;
        }

        setError('No se pudo obtener la cotización complementaria de esta solicitud.');
      } catch (err: unknown) {
        if (!cancelado) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar la solicitud.');
        }
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [solicitudId, resolverCotizacionComplementaria, redirigir]);

  return (
    <TuSaludScreenShell title="Revisar solicitud" onBack={() => router.back()}>
      <View style={styles.center}>
        {error ? (
          <ThemedText style={[styles.errorText, { color: '#dc2626' }]}>{error}</ThemedText>
        ) : (
          <>
            <ActivityIndicator size="large" color={primaryColor} />
            <ThemedText style={[styles.hint, { color: textMuted }]}>
              Preparando cotización complementaria…
            </ThemedText>
          </>
        )}
      </View>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    minHeight: 200,
  },
  hint: { fontSize: 14, textAlign: 'center' },
  errorText: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
