/**
 * Unified message helpers.
 *
 * Every message in the app goes through here, and all but «loading» are
 * the bottom bar of utils/snackbar.ts: no mask, no box over the middle of
 * the page, nothing held up. That is also why a form that has saved can
 * leave at once: the message follows the user to the next screen.
 *
 * Before this, 41 call sites invoked Toast.show directly (four different
 * positions, five success durations), and later a centred box and a
 * separate «Отменить» bar coexisted. One place now decides how a kind of
 * message looks and how long it stays (see snackbar.ts for the times).
 *
 * «loading» is the one exception: progress with no end yet is a centred
 * spinner that blocks nothing until the caller closes it.
 */

import '@material/web/progress/circular-progress.js';
import { showSnackbar, type SnackbarHandle } from './snackbar';

export interface ToastOptions {
  /** Override the default dismiss time (ms). */
  duration?: number;
  /** Runs once the message has ended, however it ended. */
  afterClose?: () => void;
}

let activeLoadingEl: HTMLDivElement | null = null;

function openLoadingOverlay(message: string) {
  if (activeLoadingEl?.isConnected) {
    activeLoadingEl.remove();
  }
  const overlay = document.createElement('div');
  overlay.className = 'md-loading-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');

  const card = document.createElement('div');
  card.className = 'md-loading-overlay__card';

  const spinner = document.createElement('md-circular-progress');
  spinner.setAttribute('indeterminate', '');
  spinner.setAttribute('aria-hidden', 'true');

  const text = document.createElement('span');
  text.className = 'md-loading-overlay__text';
  text.textContent = message;

  card.append(spinner, text);
  overlay.append(card);
  document.body.append(overlay);
  activeLoadingEl = overlay;

  return {
    close() {
      if (overlay.isConnected) overlay.remove();
      if (activeLoadingEl === overlay) activeLoadingEl = null;
    },
  };
}

function show(tone: 'success' | 'error' | 'info', message: string, options?: ToastOptions): SnackbarHandle {
  return showSnackbar({
    message,
    tone,
    duration: options?.duration,
    ...(options?.afterClose ? { onDismiss: options.afterClose } : {}),
  });
}

export const showToast = {
  /** Confirmations: "Запись удалена", "Принято!". */
  success(message: string, options?: ToastOptions) {
    return show('success', message, options);
  },
  /** Failures and validation errors: held longer so they can be read. */
  failure(message: string, options?: ToastOptions) {
    return show('error', message, options);
  },
  /** Neutral notices. */
  info(message: string, options?: ToastOptions) {
    return show('info', message, options);
  },
  /** Indeterminate progress; the caller closes the returned handler. */
  loading(message: string) {
    return openLoadingOverlay(message);
  },
};
