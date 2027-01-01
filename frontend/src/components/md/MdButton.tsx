import React from 'react';
import { createComponent } from '@lit/react';
import { MdFilledButton } from '@material/web/button/filled-button.js';
import { MdOutlinedButton } from '@material/web/button/outlined-button.js';
import { MdTextButton } from '@material/web/button/text-button.js';
import { MdFilledTonalButton } from '@material/web/button/filled-tonal-button.js';
import { MdCircularProgress } from './MdProgress';

const FilledButtonEl = createComponent({
  tagName: 'md-filled-button',
  elementClass: MdFilledButton,
  react: React,
});

const OutlinedButtonEl = createComponent({
  tagName: 'md-outlined-button',
  elementClass: MdOutlinedButton,
  react: React,
});

const TextButtonEl = createComponent({
  tagName: 'md-text-button',
  elementClass: MdTextButton,
  react: React,
});

const TonalButtonEl = createComponent({
  tagName: 'md-filled-tonal-button',
  elementClass: MdFilledTonalButton,
  react: React,
});

export type MdButtonVariant = 'filled' | 'outlined' | 'text' | 'tonal';
export type MdButtonSize = 'mini' | 'small' | 'normal' | 'large';

export interface MdButtonProps {
  variant?: MdButtonVariant;
  danger?: boolean;
  neutral?: boolean;
  block?: boolean;
  size?: MdButtonSize;
  loading?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  id?: string;
  form?: string;
  icon?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  onClick?: React.MouseEventHandler<HTMLElement>;
  onMouseDown?: React.MouseEventHandler<HTMLElement>;
  'data-enter-submit'?: boolean | string;
  'aria-label'?: string;
  'aria-expanded'?: boolean;
  'aria-haspopup'?: 'dialog' | 'menu' | 'listbox' | 'true' | 'false';
  children: React.ReactNode;
}

/** Thin React wrapper around official @material/web buttons with Petzy size, block, danger, neutral, icon, and loading support. */
export function MdButton({
  variant = 'filled',
  danger = false,
  neutral = false,
  block = false,
  size = 'normal',
  loading = false,
  disabled = false,
  type = 'button',
  id,
  form,
  icon,
  className,
  style,
  onClick,
  onMouseDown,
  'data-enter-submit': dataEnterSubmit,
  'aria-label': ariaLabel,
  'aria-expanded': ariaExpanded,
  'aria-haspopup': ariaHasPopup,
  children,
}: MdButtonProps) {
  const classes = [
    'md-button',
    block ? 'md-button--block' : '',
    size !== 'normal' ? `md-button--${size}` : '',
    danger ? 'md-button--danger' : '',
    neutral ? 'md-button--neutral' : '',
    loading ? 'md-button--loading' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const formAttrRef = React.useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      if (form) node.setAttribute('form', form);
      else node.removeAttribute('form');
    },
    [form],
  );

  const shared = {
    ref: formAttrRef,
    id,
    className: classes,
    style,
    type,
    disabled: disabled || loading,
    onClick,
    onMouseDown,
    'aria-busy': loading || undefined,
    'aria-label': ariaLabel,
    'aria-expanded': ariaExpanded,
    'aria-haspopup': ariaHasPopup,
    ...(dataEnterSubmit !== undefined
      ? { 'data-enter-submit': dataEnterSubmit === false ? undefined : '' }
      : {}),
  };

  const content = (
    <>
      {loading ? (
        <MdCircularProgress
          indeterminate
          aria-hidden="true"
          className="md-button__spinner"
          slot="icon"
        />
      ) : icon ? (
        <span slot="icon" aria-hidden="true" className="md-button__icon">
          {icon}
        </span>
      ) : null}
      {children}
    </>
  );

  if (variant === 'outlined') return <OutlinedButtonEl {...shared}>{content}</OutlinedButtonEl>;
  if (variant === 'text') return <TextButtonEl {...shared}>{content}</TextButtonEl>;
  if (variant === 'tonal') return <TonalButtonEl {...shared}>{content}</TonalButtonEl>;
  return <FilledButtonEl {...shared}>{content}</FilledButtonEl>;
}
