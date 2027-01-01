import type { CSSProperties } from 'react';
import { MdCircularProgress } from './md';

interface LoadingSpinnerProps {
  fullscreen?: boolean;
  /** Skip the 250 ms anti-flash delay when the wait is known to be blocking. */
  immediate?: boolean;
}

export function LoadingSpinner({ fullscreen = true, immediate = false }: LoadingSpinnerProps) {
  const containerStyle: CSSProperties = fullscreen ? {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100dvh',
    width: '100%',
    gap: '16px',
    // `background` (not backgroundColor) preserves multi-layer pet scene gradients and patterns.
    background: 'var(--pet-scene-bg, var(--app-page-background))',
    position: 'fixed',
    top: 0,
    left: 0,
    // Below BottomTabBar (100), Fab (200), and Navbar (1000) so navigation stays visible while loading.
    zIndex: 50
  } : {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '32px',
    width: '100%',
    gap: '12px',
  };

  const delayed = fullscreen && !immediate;

  return (
    <div className={delayed ? 'loading-spinner--delayed' : undefined} style={containerStyle} role="status">
      <MdCircularProgress
        indeterminate
        aria-hidden="true"
        style={{
          '--md-circular-progress-size': '40px',
          '--md-circular-progress-active-indicator-color': 'var(--app-primary-fill)',
        } as CSSProperties}
      />
      <p style={{ fontSize: 'var(--text-md)', color: 'var(--app-text-secondary)' }}>Загружаем…</p>
    </div>
  );
}
