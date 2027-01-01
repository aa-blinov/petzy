import React from 'react';
import { createComponent, type EventName } from '@lit/react';
import { MdSwitch as MdSwitchWeb } from '@material/web/switch/switch.js';

const MdSwitchEl = createComponent({
  tagName: 'md-switch',
  elementClass: MdSwitchWeb,
  react: React,
  events: {
    onChange: 'change' as EventName<Event>,
  },
});

export interface MdSwitchProps {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  icons?: boolean;
  'aria-label'?: string;
  onChange?: (checked: boolean) => void;
  className?: string;
}

/** Thin React wrapper around official @material/web md-switch, mapping checked to selected. */
export function MdSwitch({
  id,
  checked,
  disabled,
  icons = true,
  'aria-label': ariaLabel,
  onChange,
  className,
}: MdSwitchProps) {
  return (
    <MdSwitchEl
      id={id}
      className={className}
      selected={checked}
      disabled={disabled}
      icons={icons}
      aria-label={ariaLabel}
      onChange={(event) => {
        const el = event.currentTarget as MdSwitchWeb;
        onChange?.(Boolean(el.selected));
      }}
    />
  );
}
