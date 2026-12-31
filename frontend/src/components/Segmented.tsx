import { Check } from 'lucide-react';
import './Segmented.css';

/** M3 Connected Segmented Button: exclusive choices in one pill track, chosen segment tinted with a leading check icon. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            className="segmented__item"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
          >
            {selected && <Check size={16} strokeWidth={2.4} aria-hidden className="segmented__check" />}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
