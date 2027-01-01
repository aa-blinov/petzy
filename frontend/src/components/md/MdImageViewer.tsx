import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { hapticFeedback } from '../../utils/haptic';

export interface MdImageViewerProps {
  image: string;
  visible: boolean;
  onClose: () => void;
  afterClose?: () => void;
  topLeft?: ReactNode;
  alt?: string;
}

/**
 * Full-screen image viewer modal with Escape key, close button, optional top-left action, and double-tap zoom.
 */
export function MdImageViewer({
  image,
  visible,
  onClose,
  afterClose,
  topLeft,
  alt = '',
}: MdImageViewerProps) {
  const [zoomed, setZoomed] = useState(false);
  const [prevVisible, setPrevVisible] = useState(visible);
  const wasVisibleRef = useRef(visible);
  const afterCloseRef = useRef(afterClose);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (!visible) setZoomed(false);
  }

  useEffect(() => {
    afterCloseRef.current = afterClose;
  }, [afterClose]);

  useEffect(() => {
    if (wasVisibleRef.current && !visible) {
      afterCloseRef.current?.();
    }
    wasVisibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [visible, onClose]);

  if (!visible) return null;

  return createPortal(
    <div
      className="md-image-viewer app-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Просмотр фото"
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="md-image-viewer__bar">
        <div
          className="md-image-viewer__slot"
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          {topLeft}
        </div>
        <button
          type="button"
          className="md-image-viewer__close touch-target"
          aria-label="Закрыть"
          onClick={(event) => {
            event.stopPropagation();
            hapticFeedback('light');
            onClose();
          }}
        >
          <X size={20} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </div>
      <div className="md-image-viewer__stage">
        {image && (
          <img
            src={image}
            alt={alt}
            className="md-image-viewer__img"
            data-zoomed={zoomed ? 'true' : undefined}
            onClick={(event) => {
              event.stopPropagation();
              if (zoomed) setZoomed(false);
              else onClose();
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              setZoomed((current) => !current);
            }}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
