import type { DialogAnimation } from '@material/web/dialog/internal/animations.js';

/**
 * Material Design 3 (v0.192) motion system tokens.
 * Mirrors the `--md-sys-motion-*` custom properties in `styles/globals.css`.
 */
export const MD3_DURATION = {
  short1: 50,
  short2: 100,
  short3: 150,
  short4: 200,
  medium1: 250,
  medium2: 300,
  medium3: 350,
  medium4: 400,
  long1: 450,
  long2: 500,
  long3: 550,
  long4: 600,
  extraLong1: 700,
  extraLong2: 800,
  extraLong3: 900,
  extraLong4: 1000,
} as const;

export const MD3_EASING = {
  linear: 'cubic-bezier(0, 0, 1, 1)',
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  standardDecelerate: 'cubic-bezier(0, 0, 0, 1)',
  standardAccelerate: 'cubic-bezier(0.3, 0, 1, 1)',
  emphasized: 'cubic-bezier(0.2, 0, 0, 1)',
  emphasizedDecelerate: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
  emphasizedAccelerate: 'cubic-bezier(0.3, 0, 0.8, 0.15)',
  /** Gesture release settle only (swipeable row or dragged sheet returning to rest). */
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
} as const;

/** Semantic motion timings shared between JS timers and CSS tokens. */
export const MOTION = {
  sheetOpenMs: MD3_DURATION.medium2,
  sheetCloseMs: MD3_DURATION.short4,
  sheetFocusDelayMs: MD3_DURATION.medium1,
  dialogOpenMs: MD3_DURATION.medium1,
  dialogCloseMs: MD3_DURATION.short3,
  dialogCloseFallbackMs: MD3_DURATION.short3 * 2,
  snackbarEnterMs: MD3_DURATION.medium1,
} as const;

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

export const MD3_DIALOG_OPEN_ANIMATION: DialogAnimation = {
  dialog: [
    [
      [
        { opacity: 0, transform: 'translateY(-12px) scale(0.94)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ],
      { duration: MD3_DURATION.medium1, easing: MD3_EASING.emphasizedDecelerate },
    ],
  ],
  scrim: [
    [
      [{ opacity: 0 }, { opacity: 0.32 }],
      { duration: MD3_DURATION.short4, easing: MD3_EASING.linear },
    ],
  ],
};

export const MD3_DIALOG_CLOSE_ANIMATION: DialogAnimation = {
  dialog: [
    [
      [
        { opacity: 1, transform: 'translateY(0) scale(1)' },
        { opacity: 0, transform: 'translateY(-8px) scale(0.96)' },
      ],
      { duration: MD3_DURATION.short3, easing: MD3_EASING.emphasizedAccelerate, fill: 'forwards' },
    ],
  ],
  scrim: [
    [
      [{ opacity: 0.32 }, { opacity: 0 }],
      { duration: MD3_DURATION.short3, easing: MD3_EASING.linear, fill: 'forwards' },
    ],
  ],
};

export const getMd3DialogOpenAnimation = (): DialogAnimation => MD3_DIALOG_OPEN_ANIMATION;
export const getMd3DialogCloseAnimation = (): DialogAnimation => MD3_DIALOG_CLOSE_ANIMATION;
