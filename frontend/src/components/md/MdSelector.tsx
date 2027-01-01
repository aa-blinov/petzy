import type { CSSProperties } from 'react';
import { MdFilterChip } from './MdChips';

export interface MdSelectorOption<T extends string | number> {
  label: string;
  ariaLabel?: string;
  value: T;
}

export interface MdSelectorProps<T extends string | number> {
  options: MdSelectorOption<T>[];
  value: T[];
  onChange: (value: T[]) => void;
  multiple?: boolean;
  columns?: number;
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
}

/** Drop-in replacement for antd-mobile Selector built on @material/web md-filter-chip. */
export function MdSelector<T extends string | number>({
  options,
  value,
  onChange,
  multiple = false,
  columns,
  className,
  style,
  'aria-label': ariaLabel,
}: MdSelectorProps<T>) {
  const compact = Boolean(columns && columns >= 4);
  const classes = [
    'md-selector',
    compact ? 'selector-chips--compact' : '',
    columns ? 'md-selector--grid' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const gridStyle: CSSProperties = columns
    ? {
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        ...style,
      }
    : { ...style };

  const toggle = (optionValue: T) => {
    if (multiple) {
      const next = value.includes(optionValue)
        ? value.filter((item) => item !== optionValue)
        : [...value, optionValue];
      onChange(next);
      return;
    }
    onChange(value.includes(optionValue) ? [] : [optionValue]);
  };

  return (
    <div role="group" aria-label={ariaLabel} className={classes} style={gridStyle}>
      {options.map((option) => (
        <MdFilterChip
          key={String(option.value)}
          label={option.label}
          aria-label={option.ariaLabel}
          selected={value.includes(option.value)}
          compact={compact}
          fill={Boolean(columns && !compact)}
          onClick={() => toggle(option.value)}
        />
      ))}
    </div>
  );
}
