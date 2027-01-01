import React from 'react';
import { createComponent } from '@lit/react';
import { MdChipSet as MdChipSetWeb } from '@material/web/chips/chip-set.js';
import { MdFilterChip as MdFilterChipWeb } from '@material/web/chips/filter-chip.js';

export const MdChipSet = createComponent({
  tagName: 'md-chip-set',
  elementClass: MdChipSetWeb,
  react: React,
});

const MdFilterChipEl = createComponent({
  tagName: 'md-filter-chip',
  elementClass: MdFilterChipWeb,
  react: React,
});

export interface MdFilterChipProps {
  label: string;
  selected: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
  onClick?: () => void;
  onMouseDown?: React.MouseEventHandler<HTMLElement>;
}

/**
 * Controlled filter chip wrapping @material/web md-filter-chip.
 * Calling preventDefault() on click keeps React as the single source of truth for `selected`.
 */
export function MdFilterChip({
  label,
  selected,
  disabled = false,
  compact = false,
  className,
  style,
  'aria-label': ariaLabel,
  onClick,
  onMouseDown,
}: MdFilterChipProps) {
  const classes = [compact ? 'md-filter-chip--compact' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <MdFilterChipEl
      className={classes || undefined}
      style={style}
      label={label}
      aria-label={ariaLabel}
      selected={selected}
      disabled={disabled}
      onMouseDown={onMouseDown}
      onClick={(event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault();
        if (disabled) return;
        onClick?.();
      }}
    >
      {compact && <span slot="selected-icon" aria-hidden="true" />}
    </MdFilterChipEl>
  );
}
