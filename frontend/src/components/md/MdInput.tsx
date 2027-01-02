import React, { forwardRef, useImperativeHandle, useRef, useState, type CSSProperties } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import { useMdFormItem } from './mdFormContext';

export interface MdInputRef {
  focus: () => void;
  blur: () => void;
  nativeElement: HTMLInputElement | null;
}

export interface MdInputProps {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onEnterPress?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  clearable?: boolean;
  type?: React.HTMLInputTypeAttribute;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  enterKeyHint?: React.InputHTMLAttributes<HTMLInputElement>['enterKeyHint'];
  autoComplete?: string;
  autoCapitalize?: string;
  autoCorrect?: string;
  autoFocus?: boolean;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  id?: string;
  name?: string;
  className?: string;
  style?: CSSProperties | (CSSProperties & Record<`--${string}`, string | number | undefined>);
  'aria-label'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-describedby'?: string;
  'aria-required'?: boolean | 'true' | 'false';
}

export const MdInput = forwardRef<MdInputRef, MdInputProps>(function MdInput(
  {
    value,
    defaultValue,
    onChange,
    onBlur,
    onFocus,
    onEnterPress,
    onKeyDown,
    clearable,
    type = 'text',
    inputMode,
    enterKeyHint,
    autoComplete,
    autoCapitalize,
    autoCorrect,
    autoFocus,
    placeholder,
    disabled,
    readOnly,
    maxLength,
    min,
    max,
    step,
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
  const nativeRef = useRef<HTMLInputElement>(null);
  const ctx = useMdFormItem();
  const resolvedId = id ?? ctx?.inputId;
  const [uncontrolledEmpty, setUncontrolledEmpty] = useState(!defaultValue);
  const [passwordVisible, setPasswordVisible] = useState(false);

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

  const isPassword = type === 'password';
  const resolvedType = isPassword && passwordVisible ? 'text' : type;
  const isEmpty = value !== undefined ? value === '' : uncontrolledEmpty;
  const isBlank = !placeholder && isEmpty;
  const showClear = Boolean(clearable && !disabled && !readOnly && value);
  const showPasswordToggle = isPassword && !disabled && !readOnly;
  const rootClass = ['md-input', isBlank ? 'md-input--blank' : '', className ?? ''].filter(Boolean).join(' ');

  return (
    <div className={rootClass} style={style}>
      <input
        ref={nativeRef}
        id={resolvedId}
        name={name}
        className="md-input__native"
        type={resolvedType}
        inputMode={inputMode}
        enterKeyHint={enterKeyHint}
        autoComplete={autoComplete}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        autoFocus={autoFocus}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        min={min}
        max={max}
        step={step}
        value={value !== undefined ? (value ?? '') : undefined}
        defaultValue={defaultValue}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-required={ariaRequired}
        onChange={(event) => {
          if (value === undefined) setUncontrolledEmpty(event.target.value === '');
          onChange?.(event.target.value);
        }}
        onBlur={onBlur}
        onFocus={onFocus}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            onEnterPress?.(event);
          }
        }}
      />
      {showClear && (
        <button
          type="button"
          className="md-input__clear"
          tabIndex={-1}
          aria-label="Очистить"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange?.('');
            nativeRef.current?.focus();
          }}
        >
          <X size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
      {showPasswordToggle && (
        <button
          type="button"
          className="md-input__toggle"
          aria-label={passwordVisible ? 'Скрыть пароль' : 'Показать пароль'}
          aria-pressed={passwordVisible}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setPasswordVisible((prev) => !prev)}
        >
          {passwordVisible ? (
            <EyeOff size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Eye size={18} strokeWidth={2} aria-hidden="true" />
          )}
        </button>
      )}
    </div>
  );
});
