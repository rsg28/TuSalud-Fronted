import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ThemedView } from '@/components/themed-view';

/**
 * Ruta legacy: redirige a nueva-cotizacion (misma UI que cotización normal).
 */
export default function AgregarExamenesAdicionalesScreen() {
  const params = useLocalSearchParams<{
    pedidoId: string;
    cotizacionBaseId: string;
    cotizacionId?: string;
    desdeCliente?: string;
  }>();

  useEffect(() => {
    const pedidoId = params.pedidoId;
    const cotizacionBaseId = params.cotizacionBaseId;
    if (!pedidoId || !cotizacionBaseId) {
      router.back();
      return;
    }
    const next: Record<string, string> = {
      pedidoId: String(pedidoId),
      cotizacionBaseId: String(cotizacionBaseId),
    };
    if (params.cotizacionId) next.cotizacionId = String(params.cotizacionId);
    if (params.desdeCliente === '1') next.desdeCliente = '1';
    router.replace({ pathname: '/nueva-cotizacion', params: next });
  }, [params.pedidoId, params.cotizacionBaseId, params.cotizacionId, params.desdeCliente]);

  return (
    <ThemedView style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator size="large" />
    </ThemedView>
  );
}
