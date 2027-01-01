import { useState, type ReactNode } from 'react';
import { Dialog } from 'antd-mobile';
import { MdButton } from './md';
import { hapticFeedback } from '../utils/haptic';

interface FormDangerButtonProps {
  /** Button and confirm action text: "Удалить", "Деактивировать". */
  label: string;
  confirmTitle: string;
  confirmContent: ReactNode;
  /** Does the work and leaves the form (toast, navigation). Throwing
      keeps the form open; the caller has shown why. */
  onConfirm: () => Promise<void>;
  disabled?: boolean;
}

/**
 * The destructive action at the foot of an edit form. Cards open their
 * edit form on tap, so this is where delete lives for anyone who never
 * swipes; it asks the same question the swipe does. An outline button set
 * apart from the buttons that close the form.
 */
export function FormDangerButton({ label, confirmTitle, confirmContent, onConfirm, disabled }: FormDangerButtonProps) {
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [pending, setPending] = useState(false);

  const confirm = async () => {
    setPending(true);
    try {
      await onConfirm();
      setConfirmVisible(false);
    } catch {
      setConfirmVisible(false);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      {/* An outline, not a solid red block: the screen's one filled button is «Сохранить», and a filled red one right under
          «Отмена» was as loud as it. It stands apart from the pair (24px, not the 12px between buttons) so a thumb aiming
          at «Отмена» does not land on it. */}
      <MdButton
        block
        size="large"
        variant="outlined"
        danger
        className="form-danger"
        disabled={disabled || pending}
        onClick={() => {
          hapticFeedback('medium');
          setConfirmVisible(true);
        }}
      >
        {label}
      </MdButton>
      <Dialog
        visible={confirmVisible}
        title={confirmTitle}
        aria-label={confirmTitle}
        content={confirmContent}
        onClose={() => setConfirmVisible(false)}
        getContainer={() => document.body}
        actions={[
          { key: 'confirm', text: label, danger: true, disabled: pending, onClick: confirm },
          { key: 'cancel', text: 'Отмена', onClick: () => setConfirmVisible(false) },
        ]}
      />
    </>
  );
}
