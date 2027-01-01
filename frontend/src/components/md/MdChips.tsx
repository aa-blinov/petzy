import React, { useLayoutEffect, useRef } from 'react';
import { createComponent } from '@lit/react';
import { MdChipSet as MdChipSetWeb } from '@material/web/chips/chip-set.js';
import { MdFilterChip as MdFilterChipWeb } from '@material/web/chips/filter-chip.js';

const FILL_SHEET_CSS =
  ':host([data-fill]){display:flex;width:100%;min-width:0}' +
  ':host([data-fill]) .primary.action{flex:1 1 auto;width:100%;justify-content:center}';

let cachedFillSheet: CSSStyleSheet | null = null;
function getFillSheet(): CSSStyleSheet | null {
  if (cachedFillSheet) return cachedFillSheet;
  if (typeof CSSStyleSheet === 'undefined') return null;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(FILL_SHEET_CSS);
    cachedFillSheet = sheet;
    return sheet;
  } catch {
    return null;
  }
}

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
  fill?: boolean;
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
  fill = false,
  className,
  style,
  'aria-label': ariaLabel,
  onClick,
  onMouseDown,
}: MdFilterChipProps) {
  const chipRef = useRef<MdFilterChipWeb | null>(null);
  const classes = [compact ? 'md-filter-chip--compact' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  useLayoutEffect(() => {
    if (!fill) return;
    const root = chipRef.current?.shadowRoot;
    if (!root || !('adoptedStyleSheets' in root)) return;
    const sheet = getFillSheet();
    if (!sheet) return;
    if (!root.adoptedStyleSheets.includes(sheet)) {
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    }
  }, [fill]);

  return (
    <MdFilterChipEl
      ref={chipRef}
      className={classes || undefined}
      style={style}
      label={label}
      aria-label={ariaLabel}
      data-fill={fill ? '' : undefined}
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
