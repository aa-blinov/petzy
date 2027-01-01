import React from 'react';
import { createComponent } from '@lit/react';
import { MdIconButton as MdIconButtonWeb } from '@material/web/iconbutton/icon-button.js';

const MdIconButtonEl = createComponent({
  tagName: 'md-icon-button',
  elementClass: MdIconButtonWeb,
  react: React,
});

export interface MdIconButtonProps {
  danger?: boolean;
  disabled?: boolean;
  'aria-label': string;
  onClick?: React.MouseEventHandler<HTMLElement>;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/** Thin React wrapper around official @material/web md-icon-button. */
export function MdIconButton({
  danger = false,
  disabled = false,
  'aria-label': ariaLabel,
  onClick,
  className,
  style,
  children,
}: MdIconButtonProps) {
  const classes = ['md-icon-button', danger ? 'md-icon-button--danger' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <MdIconButtonEl
      className={classes}
      style={style}
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {children}
    </MdIconButtonEl>
  );
}
