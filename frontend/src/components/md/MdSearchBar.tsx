import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Search, X } from 'lucide-react';

export interface MdSearchBarRef {
  focus: () => void;
}

export interface MdSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  onSearch?: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
  className?: string;
}

/** MD3 pill search bar matching Petzy surface-container-high tokens. */
export const MdSearchBar = forwardRef<MdSearchBarRef, MdSearchBarProps>(function MdSearchBar(
  { value, onChange, onClear, onSearch, placeholder, 'aria-label': ariaLabel, className },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    focus() {
      inputRef.current?.focus();
    },
  }));

  const handleClear = () => {
    onChange('');
    onClear?.();
    inputRef.current?.focus();
  };

  return (
    <div className={className ? `md-search-bar ${className}` : 'md-search-bar'}>
      <Search size={18} strokeWidth={2} aria-hidden="true" className="md-search-bar__icon" />
      <input
        ref={inputRef}
        type="search"
        className="md-search-bar__input"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder ?? 'Поиск'}
        enterKeyHint="search"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onSearch?.(value);
          }
        }}
      />
      {value && (
        <button
          type="button"
          className="md-search-bar__clear"
          aria-label="Очистить поиск"
          onClick={handleClear}
        >
          <X size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
    </div>
  );
});
