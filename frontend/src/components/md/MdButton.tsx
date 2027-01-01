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

export interface MdButtonProps {
  variant?: MdButtonVariant;
  danger?: boolean;
  block?: boolean;
  size?: 'normal' | 'large';
  loading?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
  style?: React.CSSProperties;
  onClick?: React.MouseEventHandler<HTMLElement>;
  'data-enter-submit'?: boolean | string;
  'aria-label'?: string;
  children: React.ReactNode;
}

/** Thin React wrapper around official @material/web buttons with Petzy size, block, danger, and loading support. */
export function MdButton({
  variant = 'filled',
  danger = false,
  block = false,
  size = 'normal',
  loading = false,
  disabled = false,
  type = 'button',
  className,
  style,
  onClick,
  'data-enter-submit': dataEnterSubmit,
  'aria-label': ariaLabel,
  children,
}: MdButtonProps) {
  const classes = [
    'md-button',
    block ? 'md-button--block' : '',
    size === 'large' ? 'md-button--large' : '',
    danger ? 'md-button--danger' : '',
    loading ? 'md-button--loading' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const shared = {
    className: classes,
    style,
    type,
    disabled: disabled || loading,
    onClick,
    'aria-busy': loading || undefined,
    'aria-label': ariaLabel,
    ...(dataEnterSubmit !== undefined
      ? { 'data-enter-submit': dataEnterSubmit === false ? undefined : '' }
      : {}),
  };

  const content = (
    <>
      {loading && (
        <MdCircularProgress
          indeterminate
          aria-hidden="true"
          className="md-button__spinner"
          slot="icon"
        />
      )}
      {children}
    </>
  );

  if (variant === 'outlined') return <OutlinedButtonEl {...shared}>{content}</OutlinedButtonEl>;
  if (variant === 'text') return <TextButtonEl {...shared}>{content}</TextButtonEl>;
  if (variant === 'tonal') return <TonalButtonEl {...shared}>{content}</TonalButtonEl>;
  return <FilledButtonEl {...shared}>{content}</FilledButtonEl>;
}
