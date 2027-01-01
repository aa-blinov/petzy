/**
 * Submit button with built-in loading spinner.
 *
 * Wraps a primary CTA so that:
 *  - While `loading`, the label fades out and an inline spinner replaces it.
 *  - The button is auto-disabled while loading to prevent double-submits.
 *  - `aria-busy` is set so screen readers announce the loading state.
 *
 * Visual states come from the surrounding card surface — the button
 * itself is just a 48-px-tall copper pill (--btn-height), matching the shared
 * vocabulary used elsewhere (auth login, admin-panel FAB, etc).
 */

import type { CSSProperties, MouseEventHandler, ReactNode } from 'react';
import { MdButton } from './md';

interface SpinnerButtonProps {
  /** Submitting state — shows spinner + disables the button. */
  loading: boolean;
  /** Text rendered when not loading. */
  children: ReactNode;
  /** Click handler (form submit handler in most cases). */
  onClick?: MouseEventHandler<HTMLElement>;
  /** Submit button type — defaults to "submit" for forms. */
  type?: 'button' | 'submit' | 'reset';
  /** Disabled when not loading too — e.g. invalid form. */
  disabled?: boolean;
  /** Optional variant — primary (copper) by default, secondary (outlined) when false. */
  variant?: 'primary' | 'secondary';
  /** Optional extra style passthrough. */
  style?: CSSProperties;
  /** Full-width block button. */
  block?: boolean;
}

export function SpinnerButton({
  loading,
  children,
  onClick,
  type = 'submit',
  disabled = false,
  variant = 'primary',
  style,
  block = true,
}: SpinnerButtonProps) {
  return (
    <MdButton
      variant={variant === 'primary' ? 'filled' : 'outlined'}
      size="large"
      block={block}
      type={type}
      loading={loading}
      disabled={disabled}
      onClick={onClick}
      style={style}
    >
      {children}
    </MdButton>
  );
}
