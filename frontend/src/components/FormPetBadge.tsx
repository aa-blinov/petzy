import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { MdBottomSheet } from './md';
import { PetImage } from './PetImage';
import { usePet } from '../hooks/usePet';
import { alertText, usePetAlerts } from '../hooks/usePetAlerts';
import { getSpecies, speciesLabel } from '../utils/species';
import { petAccentAttr, petLookOf } from '../utils/petLook';
import { hapticFeedback } from '../utils/haptic';
import type { Pet } from '../services/pets.service';

export function FormPetBadge({
  pet,
  fallbackName,
  canSwitch = false,
  inlinePicker = false,
  className = 'safe-area-padding form-pet-byline',
  onSelect,
}: {
  pet?: Pet | null;
  fallbackName?: string | null;
  canSwitch?: boolean;
  inlinePicker?: boolean;
  className?: string;
  onSelect?: (pet: Pet) => void;
}) {
  const { pets, selectedPetId } = usePet();
  const [open, setOpen] = useState(false);
  const interactive = canSwitch && pets.length >= 2 && Boolean(onSelect);
  const alerts = usePetAlerts(pets, interactive);
  const shownName = pet?.name || fallbackName;
  if (!shownName) return null;

  const SpeciesIcon = getSpecies(pet?.species).icon;
  const activeId = pet?._id ?? selectedPetId;

  const avatar = (
    <span className="form-pet-pill__avatar" aria-hidden>
      {pet?.photo_url ? (
        <PetImage
          src={pet.photo_url}
          alt=""
          size={22}
          species={pet.species}
          style={{ width: 22, height: 22, borderRadius: 'var(--radius-round)' }}
        />
      ) : (
        <SpeciesIcon size={13} strokeWidth={2} />
      )}
    </span>
  );

  const pick = (next: Pet) => {
    hapticFeedback('light');
    setOpen(false);
    if (next._id !== activeId) onSelect?.(next);
  };

  const rows = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-xs)' }}>
      {pets.map((item) => {
        const selected = item._id === activeId;
        const ItemIcon = getSpecies(item.species).icon;
        const overdue = alertText(alerts.get(item._id));
        return (
          <button
            key={item._id}
            type="button"
            className={`app-navbar__pet-row tap-feedback${selected ? ' app-navbar__pet-row--selected' : ''}`}
            onClick={() => pick(item)}
            aria-label={`Выбрать питомца ${item.name}`}
            aria-pressed={selected}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
              {item.photo_url ? (
                <PetImage
                  src={item.photo_url}
                  alt={item.name}
                  size={40}
                  species={item.species}
                  style={{ width: 40, height: 40, borderRadius: 'var(--radius-md)', flexShrink: 0 }}
                />
              ) : (
                <div
                  {...petAccentAttr(petLookOf(item))}
                  style={{
                    width: 40,
                    height: 40,
                    flexShrink: 0,
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--app-accent-soft)',
                    color: 'var(--app-accent-deep)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ItemIcon size={20} strokeWidth={1.8} aria-hidden />
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span className="clamp-2" style={{ fontSize: 'var(--text-md)', fontWeight: 500, color: 'var(--md-sys-color-on-surface)' }}>
                  {item.name}
                </span>
                <span className="truncate" style={{ fontSize: 'var(--text-xs)', color: 'var(--md-sys-color-on-surface-variant)' }}>
                  {item.breed || speciesLabel(item.species) || 'Питомец'}
                </span>
                {overdue && (
                  <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--app-danger-text)' }}>
                    {overdue}
                  </span>
                )}
              </div>
            </div>
            {selected && <Check size={18} strokeWidth={2.4} style={{ color: 'var(--app-accent-deep)', flexShrink: 0, marginLeft: 8 }} aria-hidden />}
          </button>
        );
      })}
    </div>
  );

  return (
    <p className={className}>
      {interactive ? (
        <button
          type="button"
          className="form-pet-pill tap-feedback"
          aria-label={`Питомец: ${shownName}, сменить питомца`}
          aria-expanded={inlinePicker ? open : undefined}
          onClick={() => {
            hapticFeedback('light');
            setOpen((v) => !v);
          }}
        >
          {avatar}
          <span>
            Питомец: <strong className="pet-name" style={{ color: 'var(--app-text-primary)' }}>{shownName}</strong>
          </span>
          <ChevronDown size={14} strokeWidth={2.2} aria-hidden style={{ flexShrink: 0 }} />
        </button>
      ) : (
        <span className="form-pet-pill form-pet-pill--static">
          {avatar}
          <span>
            Питомец: <strong className="pet-name" style={{ color: 'var(--app-text-primary)' }}>{shownName}</strong>
          </span>
        </span>
      )}
      {interactive && inlinePicker && open && (
        <span className="form-pet-pill__inline-list">{rows}</span>
      )}
      {interactive && !inlinePicker && (
        <MdBottomSheet visible={open} onClose={() => setOpen(false)} label="Выбрать питомца">
          <h2 className="md-sheet__title">Выбрать питомца</h2>
          <p className="md-sheet__subtitle">Нажмите на питомца, чтобы переключиться</p>
          {rows}
        </MdBottomSheet>
      )}
    </p>
  );
}
