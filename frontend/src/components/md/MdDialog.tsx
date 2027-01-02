import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createComponent, type EventName } from '@lit/react';
import { MdDialog as MdDialogWeb } from '@material/web/dialog/dialog.js';
import {
  MOTION,
  getMd3DialogCloseAnimation,
  getMd3DialogOpenAnimation,
  prefersReducedMotion,
} from '../../utils/motion';
import { MdButton, type MdButtonVariant } from './MdButton';

const MdDialogEl = createComponent({
  tagName: 'md-dialog',
  elementClass: MdDialogWeb,
  react: React,
  events: {
    onClose: 'close' as EventName<Event>,
    onClosed: 'closed' as EventName<Event>,
    onCancel: 'cancel' as EventName<Event>,
  },
});

export interface MdDialogAction {
  key?: string;
  text: ReactNode;
  variant?: MdButtonVariant;
  danger?: boolean;
  bold?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onClick?: () => void | Promise<void>;
}

export interface MdDialogProps {
  visible: boolean;
  title?: ReactNode;
  content?: ReactNode;
  actions?: (MdDialogAction | MdDialogAction[])[];
  closeOnMaskClick?: boolean;
  closeOnAction?: boolean;
  onClose?: () => void;
  afterClose?: () => void;
  'aria-label'?: string;
  className?: string;
}

/** Declarative MD3 modal dialog backed by official @material/web md-dialog. */
export function MdDialog({
  visible,
  title,
  content,
  actions,
  closeOnMaskClick = true,
  closeOnAction = false,
  onClose,
  afterClose,
  'aria-label': ariaLabel,
  className,
}: MdDialogProps) {
  const [rendered, setRendered] = useState(visible);
  const [prevVisible, setPrevVisible] = useState(visible);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const closingRef = useRef(false);
  const afterCloseFiredRef = useRef(false);
  const fallbackTimerRef = useRef<number | null>(null);
  const afterCloseRef = useRef(afterClose);

  // Assign dialog animation callbacks directly on the element instance:
  // @material/web declares them as constructor fields rather than prototype
  // properties, so @lit/react would otherwise treat them as DOM attributes.
  const setDialogRef = useCallback((node: MdDialogWeb | null) => {
    if (!node) return;
    node.getOpenAnimation = getMd3DialogOpenAnimation;
    node.getCloseAnimation = getMd3DialogCloseAnimation;
  }, []);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setRendered(true);
      busyRef.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    afterCloseRef.current = afterClose;
  }, [afterClose]);

  const finishClose = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (!closingRef.current) return;
    closingRef.current = false;
    busyRef.current = false;
    setBusy(false);
    setRendered(false);
    if (!afterCloseFiredRef.current) {
      afterCloseFiredRef.current = true;
      afterCloseRef.current?.();
    }
  }, []);

  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      afterCloseFiredRef.current = false;
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      return;
    }

    if (!rendered) return;
    closingRef.current = true;
    fallbackTimerRef.current = window.setTimeout(finishClose, MOTION.dialogCloseFallbackMs);
    return () => {
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
    };
  }, [visible, rendered, finishClose]);

  if (!rendered) return null;

  const flatActions: MdDialogAction[] = (actions ?? []).flatMap((item) =>
    Array.isArray(item) ? item : [item],
  );

  const handleAction = async (action: MdDialogAction) => {
    if (action.disabled || busyRef.current) return;
    const result = action.onClick?.();
    if (result && typeof result.then === 'function') {
      busyRef.current = true;
      setBusy(true);
      try {
        await result;
        if (closeOnAction) onClose?.();
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      return;
    }
    if (closeOnAction) onClose?.();
  };

  return createPortal(
    <div className={visible ? 'md-dialog-layer md-dialog-layer--open' : 'md-dialog-layer'} onClick={(event) => event.stopPropagation()}>
      <MdDialogEl
        ref={setDialogRef}
        className={className ? `md-dialog ${className}` : 'md-dialog'}
        open={visible}
        quick={prefersReducedMotion()}
        aria-label={ariaLabel}
        onCancel={(event) => {
          event.preventDefault();
          if (closeOnMaskClick && !busyRef.current) onClose?.();
        }}
        onClosed={() => {
          if (!visible) finishClose();
        }}
      >
        {title !== undefined && title !== null && (
          <div slot="headline" className="md-dialog__headline">
            {title}
          </div>
        )}
        {content !== undefined && content !== null && (
          <div slot="content" className="md-dialog__content">
            {content}
          </div>
        )}
        {flatActions.length > 0 && (
          <div slot="actions" className="md-dialog__actions">
            {flatActions.map((action, index) => (
              <MdButton
                key={action.key ?? String(index)}
                variant={action.variant ?? 'text'}
                danger={action.danger}
                neutral={!action.danger && !action.bold && !action.variant}
                disabled={action.disabled || busy}
                loading={action.loading}
                className="md-dialog__action"
                onClick={() => void handleAction(action)}
              >
                {action.text}
              </MdButton>
            ))}
          </div>
        )}
      </MdDialogEl>
    </div>,
    document.body,
  );
}
