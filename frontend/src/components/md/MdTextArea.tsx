import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { useMdFormItem } from './mdFormContext';

export interface MdTextAreaRef {
  focus: () => void;
  blur: () => void;
  nativeElement: HTMLTextAreaElement | null;
}

export interface MdTextAreaProps {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onBlur?: React.FocusEventHandler<HTMLTextAreaElement>;
  onFocus?: React.FocusEventHandler<HTMLTextAreaElement>;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  rows?: number;
  autoSize?: boolean | { minRows?: number; maxRows?: number };
  id?: string;
  name?: string;
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-describedby'?: string;
  'aria-required'?: boolean | 'true' | 'false';
}

export const MdTextArea = forwardRef<MdTextAreaRef, MdTextAreaProps>(function MdTextArea(
  {
    value,
    defaultValue,
    onChange,
    onBlur,
    onFocus,
    placeholder,
    disabled,
    readOnly,
    maxLength,
    rows = 2,
    autoSize,
    id,
    name,
    className,
    style,
    'aria-label': ariaLabel,
    'aria-invalid': ariaInvalid,
    'aria-describedby': ariaDescribedBy,
    'aria-required': ariaRequired,
  },
  ref,
) {
  const nativeRef = useRef<HTMLTextAreaElement>(null);
  const ctx = useMdFormItem();
  const resolvedId = id ?? ctx?.inputId;

  useImperativeHandle(ref, () => ({
    focus() {
      nativeRef.current?.focus();
    },
    blur() {
      nativeRef.current?.blur();
    },
    get nativeElement() {
      return nativeRef.current;
    },
  }));

  useLayoutEffect(() => {
    if (!autoSize) return;
    const el = nativeRef.current;
    if (!el) return;
    const computed = window.getComputedStyle(el);
    const parsedLineHeight = parseFloat(computed.lineHeight);
    const lineHeight = Number.isFinite(parsedLineHeight) && parsedLineHeight > 0 ? parsedLineHeight : 22;
    const minRows = typeof autoSize === 'object' ? (autoSize.minRows ?? rows) : rows;
    const maxRows = typeof autoSize === 'object' ? autoSize.maxRows : undefined;
    const minH = minRows * lineHeight;
    const maxH = maxRows !== undefined ? maxRows * lineHeight : undefined;
    el.style.height = 'auto';
    const nextH = Math.max(minH, el.scrollHeight);
    if (maxH !== undefined && nextH > maxH) {
      el.style.height = `${maxH}px`;
      el.style.overflowY = 'auto';
    } else {
      el.style.height = `${nextH}px`;
      el.style.overflowY = 'hidden';
    }
  }, [value, autoSize, rows]);

  return (
    <div className={className ? `md-textarea ${className}` : 'md-textarea'} style={style}>
      <textarea
        ref={nativeRef}
        id={resolvedId}
        name={name}
        className="md-textarea__native"
        rows={rows}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        value={value !== undefined ? (value ?? '') : undefined}
        defaultValue={defaultValue}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-required={ariaRequired}
        onChange={(event) => onChange?.(event.target.value)}
        onBlur={onBlur}
        onFocus={onFocus}
      />
    </div>
  );
});
