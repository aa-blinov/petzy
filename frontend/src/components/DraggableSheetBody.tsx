/**
 * Sheet contents that follow a downward drag and dismiss past a
 * threshold. Shared by every bottom sheet in the app (QuickAddSheet,
 * HistoryFilterSheet, ...) so the drag feel is identical everywhere.
 *
 * antd's own `closeOnSwipe` only reacts to @use-gesture's `swipe` flag,
 * which is velocity-gated: a quick flick closed the sheet, a deliberate
 * drag did not, and the sheet never followed the pointer to hint that
 * the gesture wasn't landing. With a cursor people drag slowly, so the
 * handle looked grabbable and did nothing at all.
 *
 * This component — not antd's `.adm-popup-body` — owns the sheet's
 * visible card: background, rounded top corners, height bounds. It
 * used to be the other way round (the card look lived on `bodyStyle`,
 * this component was just a transparent, undecorated wrapper around
 * the handle + content), which meant dragging translated the handle
 * and content while the actual card background stayed put underneath
 * — the handle visibly pulled away from its own card instead of
 * carrying it along. antd's body is now just an invisible slot sized
 * to hold this card (for its own open/close slide animation); this
 * component is the one thing that moves as a single rigid block when
 * dragged, background included.
 *
 * `visible` resets the drag offset — but only when the sheet is
 * (re)opening, not when it closes. This used to be done by the parent
 * keying this component on `visible` itself, which remounted it (and
 * so snapped dragY back to 0) the instant a swipe-dismiss flipped
 * `visible` to false — i.e. at the exact moment antd's own closing
 * animation started. The content would jump back to rest and then
 * antd's slide-down would play on top of that, reading as the sheet
 * animating twice. Resetting only on the closed→open edge (below,
 * during render — React's sanctioned way to adjust state from a prop
 * change without an extra effect-triggered render) means a
 * swipe-dismiss keeps animating from wherever the finger left it.
 *
 * Content taller than the sheet's own max height (HistoryFilterSheet,
 * once there are enough event types) scrolls inside this component's
 * own content region instead of overflowing past the card's bounds.
 * Dragging from inside that scrolled content only dismisses the sheet
 * once it's scrolled back to the top and the finger keeps pulling
 * down — same as a native bottom sheet — so an ordinary scroll gesture
 * doesn't fight the close gesture, and a mid-scroll pull can't yank
 * the sheet shut.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Downward travel that commits the dismiss, in CSS px. */
const DISMISS_AFTER_PX = 90;

/** Mouse/pen downward travel before a click inside the content region becomes a dismiss drag. */
const DRAG_START_PX = 6;

/** The card's ceiling when the sheet names none. Without one a long list grew past the screen: its foot was cut
    off, the content region never scrolled, and pulling the list back up read as pulling the sheet shut. */
export const DEFAULT_SHEET_MAX_HEIGHT = '85vh';

export function DraggableSheetBody({
  visible,
  onClose,
  children,
  maxHeight = DEFAULT_SHEET_MAX_HEIGHT,
  label,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  /** What the sheet is, for a screen reader: it is a dialog. */
  label?: string;
  /** Ceiling for the card's height: taller content scrolls inside instead of growing past it. */
  maxHeight?: string;
}) {
  const [dragY, setDragY] = useState(0);
  const dragYRef = useRef(0);
  const onCloseRef = useRef(onClose);
  // State, not a ref: the render below picks its transition from this,
  // and a ref read during render neither triggers an update nor is safe
  // under concurrent rendering.
  const [dragging, setDragging] = useState(false);
  const handleFrom = useRef<number | null>(null);
  const mouseFrom = useRef<number | null>(null);
  const mouseDragging = useRef(false);
  // The scrollable content region for the drag in progress, if any.
  const contentRef = useRef<HTMLDivElement>(null);

  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const setDragOffset = (px: number) => {
    dragYRef.current = px;
    setDragY(px);
  };

  // Opened: the keyboard goes into it (the first thing to choose), and Escape closes it. A sheet that left focus on the
  // button that opened it made Tab walk the page behind.
  useEffect(() => {
    if (!visible) return;
    dragYRef.current = 0;
    const focusTimer = window.setTimeout(() => {
      cardRef.current?.querySelector<HTMLElement>('button:not([aria-label="Закрыть"]), md-filled-button, md-outlined-button, md-text-button, md-filled-tonal-button, md-list-item, md-filter-chip, a[href], input, [tabindex="0"]:not([aria-label="Закрыть"])')?.focus({ preventScroll: true });
    }, 250);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
    };
  }, [visible, onClose]);

  // Non-passive touch pull-down on the content region: touchmove with passive: false lets us
  // cancel native panning at scrollTop <= 0 instead of receiving pointercancel mid-drag.
  useEffect(() => {
    if (!visible) return;
    const el = contentRef.current;
    if (!el) return;

    let startY: number | null = null;
    let startX = 0;
    let startedAtTop = false;
    let pulling = false;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        startY = null;
        startedAtTop = false;
        pulling = false;
        return;
      }
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startedAtTop = el.scrollTop <= 0;
      pulling = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startY === null || e.touches.length !== 1) return;
      const delta = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (el.scrollTop > 0) {
        startedAtTop = false;
        if (!pulling) return;
      }
      if (!pulling) {
        if (startedAtTop && el.scrollTop <= 0 && delta > 2 && Math.abs(delta) >= Math.abs(dx)) {
          pulling = true;
          if (e.cancelable) e.preventDefault();
          setDragging(true);
          dragYRef.current = delta;
          setDragY(delta);
        } else if (delta < -2) {
          startedAtTop = false;
        }
      } else {
        if (e.cancelable) e.preventDefault();
        const next = Math.max(0, delta);
        dragYRef.current = next;
        setDragY(next);
      }
    };

    const onTouchEnd = () => {
      if (pulling) {
        const travelled = dragYRef.current;
        pulling = false;
        startY = null;
        startedAtTop = false;
        setDragging(false);
        if (travelled >= DISMISS_AFTER_PX) onCloseRef.current();
        else {
          dragYRef.current = 0;
          setDragY(0);
        }
      } else {
        startY = null;
        startedAtTop = false;
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [visible]);

  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setDragY(0);
  }

  const onHandlePointerDown = (e: React.PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    handleFrom.current = e.clientY;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture unsupported — plain tracking still works */
    }
  };

  const onHandlePointerMove = (e: React.PointerEvent) => {
    if (handleFrom.current === null) return;
    setDragOffset(Math.max(0, e.clientY - handleFrom.current));
  };

  const onHandlePointerUp = () => {
    if (handleFrom.current === null) return;
    const travelled = dragYRef.current;
    handleFrom.current = null;
    setDragging(false);
    if (travelled >= DISMISS_AFTER_PX) onClose();
    else setDragOffset(0);
  };

  const onContentPointerDown = (e: React.PointerEvent) => {
    if (!e.isPrimary || e.pointerType === 'touch' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((contentRef.current?.scrollTop ?? 0) <= 0) {
      mouseFrom.current = e.clientY;
      mouseDragging.current = false;
    }
  };

  const onContentPointerMove = (e: React.PointerEvent) => {
    if (mouseFrom.current === null) return;
    const delta = e.clientY - mouseFrom.current;
    const atTop = (contentRef.current?.scrollTop ?? 0) <= 0;
    if (!mouseDragging.current) {
      if (!atTop || delta < 0) {
        mouseFrom.current = null;
        return;
      }
      if (delta >= DRAG_START_PX) {
        mouseDragging.current = true;
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* capture unsupported — plain tracking still works */
        }
        setDragOffset(delta);
      }
    } else {
      setDragOffset(Math.max(0, delta));
    }
  };

  const onContentPointerUp = () => {
    if (mouseDragging.current) {
      const travelled = dragYRef.current;
      mouseFrom.current = null;
      mouseDragging.current = false;
      setDragging(false);
      if (travelled >= DISMISS_AFTER_PX) onClose();
      else setDragOffset(0);
    } else {
      mouseFrom.current = null;
    }
  };

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      style={{
        display: 'flex',
        flexDirection: 'column',
        maxHeight,
        // The card itself — M3 modal bottom sheet (28px top corners, tonal surface-container-low).
        backgroundColor: 'var(--md-sys-color-surface-container-low)',
        borderTopLeftRadius: 'var(--md-sys-shape-corner-extra-large)',
        borderTopRightRadius: 'var(--md-sys-shape-corner-extra-large)',
        boxShadow: 'var(--md-sys-elevation-2)',
        // Clips scrolled content to the rounded corners instead of it
        // showing square behind them.
        overflow: 'hidden',
        transform: `translateY(${dragY}px)`,
        transition: dragging
          ? 'none'
          : `transform var(--motion-duration-slow) var(--motion-ease-spring)`,
      }}
    >
      {/* Grab strip — the handle plus the space around it, so the target
          is a comfortable size rather than a 4 px bar. Always a drag
          surface regardless of scroll position, same as a native sheet's
          handle. */}
      <div
        onPointerDown={onHandlePointerDown}
        onPointerMove={onHandlePointerMove}
        onPointerUp={onHandlePointerUp}
        onPointerCancel={onHandlePointerUp}
        role="button"
        tabIndex={0}
        aria-label="Закрыть"
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
        style={{
          flexShrink: 0,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          // A 44 px target for a finger; the bar stays where it was (8 + 28 / 2 = 44 / 2).
          height: 44,
          marginTop: 0,
          cursor: 'grab',
          touchAction: 'none',
        }}
      >
        <div
          style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: 'var(--md-sys-color-on-surface-variant)', opacity: 0.4 }}
          aria-hidden
        />
      </div>

      {/* Scrolls in place once content is taller than the card's own
          max height, instead of spilling past its rounded corners. */}
      <div
        ref={contentRef}
        onPointerDown={onContentPointerDown}
        onPointerMove={onContentPointerMove}
        onPointerUp={onContentPointerUp}
        onPointerCancel={onContentPointerUp}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          // Stop an over-scroll at the top/bottom from chaining into
          // the page behind the sheet once this can't scroll further.
          overscrollBehavior: 'contain',
          touchAction: 'pan-y',
          padding: 'var(--spacing-md) var(--spacing-md) calc(var(--safe-area-bottom) + 24px)',
        }}
      >
        {children}
      </div>
    </div>
  );
}
