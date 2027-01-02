import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { MOTION, prefersReducedMotion } from '../../utils/motion';

/** Downward travel that commits the dismiss, in CSS px. */
const DISMISS_AFTER_PX = 90;

/** Mouse/pen downward travel before a click inside the content region becomes a dismiss drag. */
const DRAG_START_PX = 6;

/** Default ceiling for the card's height: taller content scrolls inside instead of growing past it. */
export const DEFAULT_SHEET_MAX_HEIGHT = '85vh';

const FIRST_FOCUS_SELECTOR =
  'button:not([aria-label="Закрыть"]), md-filled-button, md-outlined-button, md-text-button, md-filled-tonal-button, md-list-item, md-filter-chip, a[href], input, [tabindex="0"]:not([aria-label="Закрыть"])';

let activeSheetCount = 0;
let previousBodyOverflow = '';

function lockBodyScroll() {
  if (activeSheetCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeSheetCount += 1;
}

function unlockBodyScroll() {
  activeSheetCount = Math.max(0, activeSheetCount - 1);
  if (activeSheetCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
}

export interface MdBottomSheetProps {
  visible: boolean;
  onClose?: () => void;
  closeOnMaskClick?: boolean;
  afterClose?: () => void;
  label?: string;
  /** Ceiling for the card's height: taller content scrolls inside instead of growing past it. */
  maxHeight?: string;
  /**
   * Drag-to-dismiss mode:
   * - 'both': drag from the handle or from scrolled-to-top content (default when closeOnMaskClick is true)
   * - 'handle': drag from the top handle only (for wheel pickers whose columns own vertical touch gestures)
   * - 'none': non-draggable, decorative handle (default when closeOnMaskClick is false)
   */
  draggable?: 'both' | 'handle' | 'none';
  /** Standard 16px horizontal + bottom safe-area content padding (default true; false for flush wheel pickers). */
  padded?: boolean;
  className?: string;
  bodyStyle?: CSSProperties;
  children: ReactNode;
}

/**
 * Unified MD3 modal bottom sheet portal with card chrome, 32x4 drag handle,
 * scroll-safe swipe-to-dismiss, Escape close, focus restore, and body scroll lock.
 */
export function MdBottomSheet({
  visible,
  onClose,
  closeOnMaskClick = true,
  afterClose,
  label,
  maxHeight = DEFAULT_SHEET_MAX_HEIGHT,
  draggable,
  padded = true,
  className,
  bodyStyle,
  children,
}: MdBottomSheetProps) {
  const dragMode = draggable ?? (closeOnMaskClick ? 'both' : 'none');

  const [rendered, setRendered] = useState(visible);
  const [prevVisible, setPrevVisible] = useState(visible);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  const dragYRef = useRef(0);
  const handleFrom = useRef<number | null>(null);
  const mouseFrom = useRef<number | null>(null);
  const mouseDragging = useRef(false);
  const afterCloseRef = useRef(afterClose);
  const onCloseRef = useRef(onClose);
  const openerRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setRendered(true);
      setDragY(0);
    }
  }

  const closing = !visible && rendered;

  useEffect(() => {
    afterCloseRef.current = afterClose;
  }, [afterClose]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const setDragOffset = (px: number) => {
    dragYRef.current = px;
    setDragY(px);
  };

  useEffect(() => {
    if (!visible) return;
    dragYRef.current = 0;
    if (!openerRef.current) {
      openerRef.current =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : null;
    }
    const focusTimer = window.setTimeout(() => {
      const card = cardRef.current;
      if (!card || card.contains(document.activeElement)) return;
      card.querySelector<HTMLElement>(FIRST_FOCUS_SELECTOR)?.focus({ preventScroll: true });
    }, MOTION.sheetFocusDelayMs);
    return () => window.clearTimeout(focusTimer);
  }, [visible]);

  useEffect(() => {
    if (visible || !rendered) return;
    const delay = prefersReducedMotion() ? 0 : MOTION.sheetCloseMs;
    const timer = window.setTimeout(() => {
      setRendered(false);
      afterCloseRef.current?.();
      if (openerRef.current?.isConnected) {
        openerRef.current.focus({ preventScroll: true });
      }
      openerRef.current = null;
    }, delay);
    return () => window.clearTimeout(timer);
  }, [visible, rendered]);

  useEffect(() => {
    if (!rendered) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [rendered]);

  useEffect(() => {
    if (!rendered || !visible || !closeOnMaskClick) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [rendered, visible, closeOnMaskClick]);

  // Non-passive touch pull-down on the content region so scrolling at scrollTop <= 0
  // transitions cleanly into dismissing the sheet instead of cancelling mid-drag.
  useEffect(() => {
    if (!visible || !rendered || dragMode !== 'both') return;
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
        if (travelled >= DISMISS_AFTER_PX) onCloseRef.current?.();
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
  }, [visible, rendered, dragMode]);

  if (!rendered) return null;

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
    if (travelled >= DISMISS_AFTER_PX) onCloseRef.current?.();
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
      if (travelled >= DISMISS_AFTER_PX) onCloseRef.current?.();
      else setDragOffset(0);
    } else {
      mouseFrom.current = null;
    }
  };

  const rootClasses = ['md-sheet', closing ? 'md-sheet--closing' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  const showClose = Boolean(padded && closeOnMaskClick && onClose);

  return createPortal(
    <div className={rootClasses} onClick={(event) => event.stopPropagation()}>
      <div
        className="md-sheet__scrim"
        aria-hidden="true"
        onClick={() => {
          if (closeOnMaskClick) onClose?.();
        }}
      />
      <div className="md-sheet__body">
        <div
          ref={cardRef}
          className="md-sheet__card"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          style={{
            maxHeight,
            transform: `translateY(${dragY}px)`,
            transition: dragging ? 'none' : 'transform var(--motion-duration-slow) var(--motion-ease-spring)',
          }}
        >
          {showClose && (
            <button
              type="button"
              className="md-sheet__close tap-feedback"
              aria-label="Закрыть"
              onClick={() => onCloseRef.current?.()}
            >
              <X size={20} strokeWidth={2} aria-hidden />
            </button>
          )}
          {dragMode !== 'none' ? (
            <div
              className="md-sheet__handle"
              onPointerDown={onHandlePointerDown}
              onPointerMove={onHandlePointerMove}
              onPointerUp={onHandlePointerUp}
              onPointerCancel={onHandlePointerUp}
              {...(showClose
                ? { 'aria-hidden': true as const }
                : {
                    role: 'button' as const,
                    tabIndex: 0,
                    'aria-label': 'Закрыть',
                    onKeyDown: (e: React.KeyboardEvent) => {
                      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
                        e.preventDefault();
                        onCloseRef.current?.();
                      }
                    },
                  })}
            >
              <div className="md-sheet__handle-bar" aria-hidden="true" />
            </div>
          ) : (
            <div className="md-sheet__handle md-sheet__handle--static" aria-hidden="true">
              <div className="md-sheet__handle-bar" />
            </div>
          )}
          <div
            ref={contentRef}
            className={padded ? 'md-sheet__content' : 'md-sheet__content md-sheet__content--flush'}
            style={bodyStyle}
            onPointerDown={dragMode === 'both' ? onContentPointerDown : undefined}
            onPointerMove={dragMode === 'both' ? onContentPointerMove : undefined}
            onPointerUp={dragMode === 'both' ? onContentPointerUp : undefined}
            onPointerCancel={dragMode === 'both' ? onContentPointerUp : undefined}
          >
            {children}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
