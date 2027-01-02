import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MOTION } from '../../utils/motion';
import { MdDialog } from './MdDialog';

export interface MdConfirmOptions {
  title?: ReactNode;
  content?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  safeCancel?: boolean;
  'aria-label'?: string;
}

/** Imperative confirmation dialog returning a Promise<boolean>, replacing Dialog.confirm. */
export function mdConfirm(options: MdConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let settled = false;
    let cleaned = false;
    let cleanupTimer: number | null = null;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (cleanupTimer !== null) {
        window.clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
      root.unmount();
      host.remove();
    };

    const renderDialog = (open: boolean) => {
      root.render(
        <MdDialog
          visible={open}
          title={options.title}
          content={options.content}
          aria-label={options['aria-label'] ?? (typeof options.title === 'string' ? options.title : undefined)}
          onClose={() => finish(false)}
          afterClose={cleanup}
          actions={
            options.safeCancel
              ? [
                  {
                    key: 'confirm',
                    text: options.confirmText ?? 'ОК',
                    variant: 'text',
                    danger: options.danger,
                    bold: false,
                    onClick: () => finish(true),
                  },
                  {
                    key: 'cancel',
                    text: options.cancelText ?? 'Отмена',
                    variant: 'tonal',
                    bold: true,
                    onClick: () => finish(false),
                  },
                ]
              : [
                  {
                    key: 'confirm',
                    text: options.confirmText ?? 'ОК',
                    danger: options.danger,
                    bold: !options.danger,
                    onClick: () => finish(true),
                  },
                  {
                    key: 'cancel',
                    text: options.cancelText ?? 'Отмена',
                    onClick: () => finish(false),
                  },
                ]
          }
        />,
      );
    };

    const finish = (result: boolean) => {
      if (settled) return;
      settled = true;
      renderDialog(false);
      cleanupTimer = window.setTimeout(cleanup, MOTION.dialogCloseFallbackMs + 100);
      resolve(result);
    };

    renderDialog(true);
  });
}
