import { createElement } from 'react';
import { MdBottomSheet, MdButton } from './md';

import type { Pet } from '../services/pets.service';
import { useEventTypes } from '../hooks/useEventTypes';
import { defaultTilesFor, getSpecies } from '../utils/species';

/**
 * What a person sees right after adding a pet: it is theirs now, here is what its «+» starts with, and the two things worth doing
 * next. The same turn as the end of the first-pet onboarding, shorter, for the second pet and the third.
 */
export function PetAddedSheet({
  visible,
  pet,
  onClose,
  onRecord,
  onLook,
}: {
  visible: boolean;
  pet: Pet | null;
  onClose: () => void;
  /** Straight to the first record: the pet's first event, with its form. */
  onRecord: (eventKey: string, eventLabel: string) => void;
  onLook: () => void;
}) {
  const { eventTypesByKey } = useEventTypes();
  if (!pet) return null;
  const species = getSpecies(pet.species);
  const starter = defaultTilesFor(pet.species).order;
  const labels = starter.map((key) => eventTypesByKey[key]?.label).filter((l): l is string => !!l);
  const first = starter[0];
  const firstLabel = eventTypesByKey[first]?.label ?? 'запись';

  return (
    <MdBottomSheet visible={visible} onClose={onClose} maxHeight="85vh" label={`${pet.name} добавлен`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-md)', margin: '4px 4px var(--spacing-md)' }}>
          <span
            aria-hidden
            style={{ width: 56, height: 56, flexShrink: 0, borderRadius: 'var(--md-sys-shape-corner-large)', background: species.gradient, color: 'var(--app-text-on-dark)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {createElement(species.icon, { size: 30, strokeWidth: 2 })}
          </span>
          <h2 style={{ margin: 0, fontSize: '1.25rem', lineHeight: 1.2, color: 'var(--app-text-primary)', overflowWrap: 'anywhere' }}>
            {pet.name} теперь в Petzy
          </h2>
        </div>

        <p style={{ margin: '0 4px var(--spacing-lg)', color: 'var(--app-text-secondary)', lineHeight: 1.5 }}>
          В окне «+» уже есть: {labels.join(', ').toLowerCase()}. Остальное добавляется в «Типы записей питомца», когда понадобится
        </p>

        <MdButton
          variant="filled"
          block
          size="large"
          onClick={() => onRecord(first, firstLabel)}
        >
          Записать: {firstLabel.toLowerCase()}
        </MdButton>
        <MdButton
          variant="outlined"
          neutral
          block
          size="large"
          onClick={onLook}
          style={{ marginTop: 'var(--spacing-md)' }}
        >
          Оформить карточку
        </MdButton>
        <MdButton
          variant="text"
          neutral
          block
          onClick={onClose}
          style={{ margin: 'var(--spacing-sm) 0 var(--spacing-md)' }}
        >
          Закрыть
        </MdButton>
    </MdBottomSheet>
  );
}
