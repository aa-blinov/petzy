import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MdCircularProgress } from './MdProgress';

export interface MdPullToRefreshProps {
  onRefresh: () => Promise<unknown> | unknown;
  headHeight?: number;
  threshold?: number;
  children: ReactNode;
}

const MAX_PULL = 96;
const PULL_SLOP = 6;
const PULL_RESISTANCE = 0.5;

/**
 * Native touch pull-to-refresh wrapper using @material/web md-circular-progress.
 */
export function MdPullToRefresh({
  onRefresh,
  headHeight = 48,
  threshold = 56,
  children,
}: MdPullToRefreshProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onRefreshRef = useRef(onRefresh);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let armed = false;
    let pulling = false;
    let startX = 0;
    let startY = 0;

    const scrollTop = () => window.scrollY || document.documentElement.scrollTop || 0;

    const onTouchStart = (event: TouchEvent) => {
      if (
        event.touches.length !== 1 ||
        refreshingRef.current ||
        scrollTop() > 0 ||
        document.documentElement.classList.contains('keyboard-open')
      ) {
        armed = false;
        return;
      }
      if (event.target instanceof Element && event.target.closest('.md-sheet, .app-modal, md-dialog')) {
        armed = false;
        return;
      }
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      armed = true;
      pulling = false;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!armed || event.touches.length !== 1) return;
      const dy = event.touches[0].clientY - startY;
      const dx = event.touches[0].clientX - startX;
      if (!pulling) {
        if (dy <= 0 || scrollTop() > 0 || Math.abs(dx) > Math.abs(dy)) {
          armed = false;
          return;
        }
        if (dy > PULL_SLOP) {
          pulling = true;
          setDragging(true);
        }
      }
      if (pulling) {
        event.preventDefault();
        const next = Math.min(MAX_PULL, Math.max(0, dy * PULL_RESISTANCE));
        pullRef.current = next;
        setPullDistance(next);
      }
    };

    const finishPull = async (event: TouchEvent) => {
      if (!pulling) {
        armed = false;
        return;
      }
      const shouldRefresh = event.type === 'touchend' && pullRef.current >= threshold;
      armed = false;
      pulling = false;
      setDragging(false);

      if (shouldRefresh) {
        refreshingRef.current = true;
        setRefreshing(true);
        pullRef.current = headHeight;
        setPullDistance(headHeight);
        try {
          await onRefreshRef.current();
        } finally {
          refreshingRef.current = false;
          setRefreshing(false);
          pullRef.current = 0;
          setPullDistance(0);
        }
      } else {
        pullRef.current = 0;
        setPullDistance(0);
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', finishPull, { passive: true });
    el.addEventListener('touchcancel', finishPull, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', finishPull);
      el.removeEventListener('touchcancel', finishPull);
    };
  }, [headHeight, threshold]);

  const shownHeight = refreshing ? headHeight : pullDistance;
  const statusText = refreshing
    ? 'Обновляем…'
    : pullDistance >= threshold
      ? 'Отпустите для обновления'
      : 'Потяните, чтобы обновить';

  return (
    <div ref={containerRef} className="md-pull-to-refresh">
      <div
        className={`md-pull-to-refresh__head${dragging ? ' md-pull-to-refresh__head--dragging' : ''}`}
        style={{ height: shownHeight }}
        aria-hidden={!refreshing && shownHeight < 16}
      >
        {(refreshing || pullDistance > 16) && (
          <div className="md-pull-to-refresh__inner">
            <MdCircularProgress
              indeterminate={refreshing}
              value={refreshing ? undefined : Math.min(1, pullDistance / threshold)}
              className="md-pull-to-refresh__spinner"
            />
            <span className="md-pull-to-refresh__text">{statusText}</span>
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
