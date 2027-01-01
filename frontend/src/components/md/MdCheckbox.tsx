import React, { useId } from 'react';
import { createComponent, type EventName } from '@lit/react';
import { MdCheckbox as MdCheckboxWeb } from '@material/web/checkbox/checkbox.js';

const MdCheckboxEl = createComponent({
  tagName: 'md-checkbox',
  elementClass: MdCheckboxWeb,
  react: React,
  events: {
    onChange: 'change' as EventName<Event>,
  },
});

export interface MdCheckboxProps {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  indeterminate?: boolean;
  required?: boolean;
  'aria-label'?: string;
  onChange?: (checked: boolean) => void;
  className?: string;
}

export function MdCheckbox({
  id,
  checked,
  disabled,
  indeterminate,
  required,
  'aria-label': ariaLabel,
  onChange,
  className,
}: MdCheckboxProps) {
  return (
    <MdCheckboxEl
      id={id}
      className={className}
      checked={checked}
      disabled={disabled}
      indeterminate={indeterminate}
      required={required}
      aria-label={ariaLabel}
      onChange={(event) => {
        const el = event.currentTarget as MdCheckboxWeb;
        onChange?.(Boolean(el.checked));
      }}
    />
  );
}

export interface MdCheckboxFieldProps extends Omit<MdCheckboxProps, 'aria-label'> {
  children: React.ReactNode;
}

/** Checkbox paired with an associated label that supports embedded links without blocking clicks. */
export function MdCheckboxField({
  id,
  children,
  className,
  ...checkboxProps
}: MdCheckboxFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <div className={className ? `md-checkbox-row ${className}` : 'md-checkbox-row'}>
      <MdCheckbox id={fieldId} {...checkboxProps} />
      <label className="md-checkbox-row__label" htmlFor={fieldId}>
        {children}
      </label>
    </div>
  );
}
