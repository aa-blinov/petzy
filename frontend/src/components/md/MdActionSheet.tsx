import { useEffect, useRef } from 'react';
import { MdBottomSheet } from './MdBottomSheet';
import { MdButton } from './MdButton';
import { MdList, MdListItem } from './MdList';

export interface MdActionSheetItem {
  key: string;
  text: string;
  danger?: boolean;
  onClick?: () => void;
}

export interface MdActionSheetProps {
  visible: boolean;
  actions: MdActionSheetItem[];
  cancelText?: string;
  onClose: () => void;
  afterClose?: () => void;
}

/** MD3 action sheet built on MdBottomSheet, MdList, MdListItem, and MdButton. */
export function MdActionSheet({
  visible,
  actions,
  cancelText = 'Отмена',
  onClose,
  afterClose,
}: MdActionSheetProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!visible) return;
    const raf = window.requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>('.md-action-sheet__item')?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [visible]);

  return (
    <MdBottomSheet
      visible={visible}
      surface
      label="Действия"
      className="md-action-sheet"
      onClose={onClose}
      afterClose={afterClose}
    >
      <div ref={listRef}>
        <MdList>
          {actions.map((action) => (
            <MdListItem
              key={action.key}
              type="button"
              className={
                action.danger
                  ? 'md-action-sheet__item md-action-sheet__item--danger'
                  : 'md-action-sheet__item'
              }
              onClick={() => {
                onClose();
                action.onClick?.();
              }}
            >
              <span slot="headline">{action.text}</span>
            </MdListItem>
          ))}
        </MdList>
      </div>
      <div className="md-action-sheet__cancel">
        <MdButton variant="text" neutral block size="large" onClick={onClose}>
          {cancelText}
        </MdButton>
      </div>
    </MdBottomSheet>
  );
}
