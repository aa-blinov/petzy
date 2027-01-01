import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const CLOSE_MS = 200;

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

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

export interface MdBottomSheetProps {
  visible: boolean;
  onClose?: () => void;
  closeOnMaskClick?: boolean;
  afterClose?: () => void;
  label?: string;
  /** Render MD3 bottom-sheet card surface directly (for sheets without DraggableSheetBody). */
  surface?: boolean;
  className?: string;
  bodyStyle?: CSSProperties;
  children: ReactNode;
}

/** Modal bottom sheet portal replacing antd-mobile Popup. */
export function MdBottomSheet({
  visible,
  onClose,
  closeOnMaskClick = true,
  afterClose,
  label,
  surface = false,
  className,
  bodyStyle,
  children,
}: MdBottomSheetProps) {
  const [rendered, setRendered] = useState(visible);
  const [prevVisible, setPrevVisible] = useState(visible);
  const afterCloseRef = useRef(afterClose);
  const onCloseRef = useRef(onClose);
  const openerRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setRendered(true);
    }
  }

  const closing = !visible && rendered;

  useEffect(() => {
    afterCloseRef.current = afterClose;
  }, [afterClose]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!visible) return;
    if (!openerRef.current) {
      openerRef.current =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : null;
    }
  }, [visible]);

  useEffect(() => {
    if (visible || !rendered) return;
    const delay = prefersReducedMotion() ? 0 : CLOSE_MS;
    const timer = window.setTimeout(() => {
      setRendered(false);
      afterCloseRef.current?.();
      if (surface && openerRef.current?.isConnected) {
        openerRef.current.focus({ preventScroll: true });
      }
      openerRef.current = null;
    }, delay);
    return () => window.clearTimeout(timer);
  }, [visible, rendered, surface]);

  useEffect(() => {
    if (!rendered) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [rendered]);

  useEffect(() => {
    if (!rendered || !visible || !surface || !closeOnMaskClick) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [rendered, visible, surface, closeOnMaskClick]);

  if (!rendered) return null;

  const rootClasses = ['md-sheet', closing ? 'md-sheet--closing' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  const bodyClasses = ['md-sheet__body', surface ? 'md-sheet__body--surface' : '']
    .filter(Boolean)
    .join(' ');

  return createPortal(
    <div className={rootClasses} onClick={(event) => event.stopPropagation()}>
      <div
        className="md-sheet__scrim"
        aria-hidden="true"
        onClick={() => {
          if (closeOnMaskClick) onClose?.();
        }}
      />
      <div
        ref={bodyRef}
        className={bodyClasses}
        style={bodyStyle}
        role={surface ? 'dialog' : undefined}
        aria-modal={surface ? 'true' : undefined}
        aria-label={surface ? label : undefined}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
