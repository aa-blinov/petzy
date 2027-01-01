import React, { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { MdFormContext, MdFormItemContext, useMdFormLayout, type MdFormLayout } from './mdFormContext';

export interface MdFormProps {
  layout?: MdFormLayout;
  /** Accepted for API compatibility with previous form mode prop; MD3 forms are always flat. */
  mode?: 'default' | 'card';
  onFinish?: () => void;
  footer?: ReactNode;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

export function MdForm({
  layout = 'vertical',
  onFinish,
  footer,
  className,
  style,
  children,
}: MdFormProps) {
  const classes = ['md-form', `md-form--${layout}`, className ?? ''].filter(Boolean).join(' ');
  return (
    <MdFormContext.Provider value={{ layout }}>
      <form
        className={classes}
        style={style}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onFinish?.();
        }}
      >
        <div className="md-form__body">{children}</div>
        {footer && <div className="md-form__footer">{footer}</div>}
      </form>
    </MdFormContext.Provider>
  );
}

export interface MdFormHeaderProps {
  id?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

export function MdFormHeader({ id, className, style, children }: MdFormHeaderProps) {
  return (
    <div id={id} className={className ? `md-form-header ${className}` : 'md-form-header'} style={style}>
      {children}
    </div>
  );
}

export interface MdFormItemProps {
  label?: ReactNode;
  required?: boolean;
  layout?: MdFormLayout;
  clickable?: boolean;
  arrow?: boolean | ReactNode;
  disabled?: boolean;
  extra?: ReactNode;
  description?: ReactNode;
  /** Kept for compatibility with existing field markup. */
  name?: string;
  onClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

const EDITABLE_SELECTOR = 'input:not([type="hidden"]):not([readonly]), textarea:not([readonly]), select';

export function MdFormItem({
  label,
  required,
  layout,
  clickable,
  arrow,
  disabled,
  extra,
  description,
  onClick,
  className,
  style,
  children,
}: MdFormItemProps) {
  const inheritedLayout = useMdFormLayout();
  const resolvedLayout = layout ?? inheritedLayout;
  const autoId = useId();
  const itemRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLLabelElement>(null);
  const hasChildren = children !== undefined && children !== null && children !== false;
  const isInteractive = Boolean(clickable || onClick) && !disabled;

  useLayoutEffect(() => {
    const item = itemRef.current;
    if (!item) return;
    const editable = item.querySelector<HTMLElement>(EDITABLE_SELECTOR);
    if (editable) {
      if (!editable.id) editable.id = autoId;
      if (labelRef.current) labelRef.current.htmlFor = editable.id;
      if (required) editable.setAttribute('aria-required', 'true');
      item.removeAttribute('role');
      item.removeAttribute('tabindex');
      item.removeAttribute('aria-disabled');
    } else {
      labelRef.current?.removeAttribute('for');
      if (clickable || Boolean(onClick)) {
        item.setAttribute('role', 'button');
        item.setAttribute('tabindex', disabled ? '-1' : '0');
        if (disabled) item.setAttribute('aria-disabled', 'true');
        else item.removeAttribute('aria-disabled');
      } else {
        item.removeAttribute('role');
        item.removeAttribute('tabindex');
        item.removeAttribute('aria-disabled');
      }
    }
  }, [autoId, clickable, onClick, disabled, required, hasChildren]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      event.target === event.currentTarget &&
      (event.key === 'Enter' || event.key === ' ') &&
      !disabled &&
      event.currentTarget.getAttribute('role') === 'button'
    ) {
      event.preventDefault();
      onClick?.(event as unknown as React.MouseEvent<HTMLDivElement>);
    }
  };

  const classes = [
    'md-form-item',
    `md-form-item--${resolvedLayout}`,
    !hasChildren ? 'md-form-item--no-control' : '',
    isInteractive ? 'md-form-item--clickable' : '',
    arrow ? 'md-form-item--arrow' : '',
    disabled ? 'md-form-item--disabled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const labelNode =
    label !== undefined && label !== null ? (
      <label ref={labelRef} className="md-form-item__label">
        {label}
        {required && (
          <span className="md-form-item__req" aria-hidden="true">
            {'\u00A0'}*
          </span>
        )}
      </label>
    ) : null;

  return (
    <MdFormItemContext.Provider value={{ inputId: autoId }}>
      <div
        ref={itemRef}
        className={classes}
        style={style}
        onClick={disabled ? undefined : onClick}
        onKeyDown={handleKeyDown}
      >
        <div
          className="md-form-item__field"
          onClick={(event) => {
            if (disabled || onClick) return;
            const target = event.target as HTMLElement;
            if (target.closest('input, textarea, select, button, a, label')) return;
            itemRef.current?.querySelector<HTMLElement>(EDITABLE_SELECTOR)?.focus();
          }}
        >
          <div className="md-form-item__row">
            {resolvedLayout === 'vertical' ? (
              <div className="md-form-item__main">
                {labelNode}
                {hasChildren && <div className="md-form-item__control">{children}</div>}
              </div>
            ) : (
              <>
                {labelNode}
                {hasChildren && <div className="md-form-item__control">{children}</div>}
              </>
            )}
            {extra !== undefined && extra !== null && <div className="md-form-item__extra">{extra}</div>}
            {arrow === true ? (
              <ChevronRight size={18} strokeWidth={2} aria-hidden className="md-form-item__arrow" />
            ) : arrow ? (
              <span className="md-form-item__arrow">{arrow}</span>
            ) : null}
          </div>
        </div>
        {description !== undefined && description !== null && (
          <div className="md-form-item__description">{description}</div>
        )}
      </div>
    </MdFormItemContext.Provider>
  );
}
