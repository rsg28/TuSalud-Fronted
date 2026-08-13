import { useCallback, useRef, useState } from 'react';
import { AppDialog, type AppDialogVariant } from '@/components/ui/AppDialog';

type DialogConfig = {
  mode: 'alert' | 'confirm';
  title: string;
  message: string;
  variant?: AppDialogVariant;
  confirmLabel?: string;
  cancelLabel?: string;
};

type AlertOptions = {
  variant?: AppDialogVariant;
  confirmLabel?: string;
};

type ConfirmOptions = {
  variant?: AppDialogVariant;
  confirmLabel?: string;
  cancelLabel?: string;
};

/**
 * Diálogos modales (alert / confirm) unificados para web y móvil.
 * Renderiza `<DialogHost />` una vez en el árbol del componente.
 */
export function useAppDialog() {
  const [config, setConfig] = useState<DialogConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const resolveRef = useRef<((value: boolean) => void) | null>(null);

  const close = useCallback((result: boolean) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setConfig(null);
    setLoading(false);
    resolve?.(result);
  }, []);

  const showAlert = useCallback(
    (title: string, message: string, opts?: AlertOptions) =>
      new Promise<void>((resolve) => {
        resolveRef.current = (ok) => {
          if (ok) resolve();
        };
        setConfig({
          mode: 'alert',
          title,
          message,
          variant: opts?.variant ?? 'info',
          confirmLabel: opts?.confirmLabel ?? 'Aceptar',
        });
      }),
    []
  );

  const showConfirm = useCallback(
    (title: string, message: string, opts?: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolveRef.current = resolve;
        setConfig({
          mode: 'confirm',
          title,
          message,
          variant: opts?.variant ?? 'warning',
          confirmLabel: opts?.confirmLabel ?? 'Confirmar',
          cancelLabel: opts?.cancelLabel ?? 'Cancelar',
        });
      }),
    []
  );

  const DialogHost = useCallback(() => {
    if (!config) return null;
    return (
      <AppDialog
        visible
        mode={config.mode}
        title={config.title}
        message={config.message}
        variant={config.variant}
        confirmLabel={config.confirmLabel}
        cancelLabel={config.cancelLabel}
        loading={loading}
        onConfirm={() => close(true)}
        onCancel={() => close(false)}
        onRequestClose={() => close(false)}
      />
    );
  }, [config, loading, close]);

  return { showAlert, showConfirm, DialogHost, setDialogLoading: setLoading };
}
