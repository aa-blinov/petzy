import { isValidElement, type ReactNode } from 'react';
import { MdFilterChip } from './md';
import './ChoiceChips.css';

function extractLabel(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractLabel).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractLabel(node.props.children);
  return '';
}

/** A row of choices to tap instead of type: the suggestions under a field, a «как обычно / изменилось» answer, the
    clinics of the profile. Labelled as a group, so that a screen reader says what the row is for. */
export function ChoiceChips({ label, flush = false, children }: { label: string; /** No space above: the row is the whole content of its field. */ flush?: boolean; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className={`choice-chips${flush ? ' choice-chips--flush' : ''}`}>
      {children}
    </div>
  );
}

/** One choice backed by official @material/web md-filter-chip. */
export function ChoiceChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <MdFilterChip
      className="choice-chip"
      label={extractLabel(children)}
      selected={pressed}
      // A chip does not take the cursor from a field that has it: the field would be left, say so about what is still empty,
      // and the message would push the chip from under the finger before the tap lands.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    />
  );
}
