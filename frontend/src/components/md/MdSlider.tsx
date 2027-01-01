import React from 'react';
import { createComponent, type EventName } from '@lit/react';
import { MdSlider as MdSliderWeb } from '@material/web/slider/slider.js';

const MdSliderEl = createComponent({
  tagName: 'md-slider',
  elementClass: MdSliderWeb,
  react: React,
  events: {
    onInput: 'input' as EventName<Event>,
    onChange: 'change' as EventName<Event>,
  },
});

export interface MdSliderProps {
  min?: number;
  max?: number;
  step?: number;
  value: number;
  disabled?: boolean;
  'aria-label'?: string;
  onChange?: (value: number) => void;
  className?: string;
  style?: React.CSSProperties;
}

/** Thin React wrapper around official @material/web md-slider, emitting updates on both input and change. */
export function MdSlider({
  min = 0,
  max = 100,
  step = 1,
  value,
  disabled,
  'aria-label': ariaLabel,
  onChange,
  className,
  style,
}: MdSliderProps) {
  const emitValue = (event: Event) => {
    const el = event.currentTarget as MdSliderWeb;
    if (typeof el.value === 'number' && Number.isFinite(el.value)) {
      onChange?.(el.value);
    }
  };

  return (
    <MdSliderEl
      className={className}
      style={style}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      onInput={emitValue}
      onChange={emitValue}
    />
  );
}
