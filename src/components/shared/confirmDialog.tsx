import React from 'react';
import { createRoot } from 'react-dom/client';
import { ConfirmModal } from '@/components/shared/AppModal';
import { toast } from '@/hooks/use-toast';

export interface ConfirmDialogOptions {
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

/**
 * Promise-based replacement for window.confirm() that renders the app's ConfirmModal.
 * Usage: `if (!(await confirmDialog('Delete this?'))) return;`
 */
export function confirmDialog(message: string | ConfirmDialogOptions, extra: ConfirmDialogOptions = {}): Promise<boolean> {
  const opts: ConfirmDialogOptions = typeof message === 'string' ? { title: message, ...extra } : { ...message, ...extra };
  if (typeof document === 'undefined') return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const host = document.createElement('div');
    // Sit above antd modals (z-index 1000) as well as the app's own z-50 overlays.
    host.style.position = 'relative';
    host.style.zIndex = '1100';
    document.body.appendChild(host);
    const root = createRoot(host);
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
      // Unmount after the click handler finishes.
      setTimeout(() => {
        root.unmount();
        host.remove();
      }, 0);
    };
    root.render(
      <ConfirmModal
        open
        title={opts.title ?? 'Are you sure?'}
        description={opts.description}
        confirmLabel={opts.confirmLabel}
        cancelLabel={opts.cancelLabel}
        onConfirm={() => finish(true)}
        onCancel={() => finish(false)}
      />,
    );
  });
}

/** Drop-in replacement for window.alert(): shows the app's toast instead of a native dialog. */
export function notifyToast(message: string): void {
  const isError = /fail|error|exceed|limit|too large|invalid/i.test(message);
  toast({ description: message, variant: isError ? 'destructive' : 'default' });
}

export default confirmDialog;
