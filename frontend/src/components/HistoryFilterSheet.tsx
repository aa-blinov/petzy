/**
 * Bottom sheet for picking the History screen's type filter.
 *
 * Replaces the old horizontally-scrolling chip rail: with more than a
 * handful of event types the rail needed a swipe just to see what was
 * even available, and nothing on screen hinted that it scrolled. This
 * mirrors QuickAddSheet's grid-of-tiles look (same component people
 * already know from the dashboard's "+" button) instead of introducing
 * a third pattern, but adds a checkmark on the active tile since a
 * filter — unlike "what do you want to add" — has a current selection
 * to show.
 */

import { MdBottomSheet } from './md';
import { Check } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { pastelColorMap } from '../utils/constants';
import { hapticFeedback } from '../utils/haptic';
import './AddSheet.css';

export interface HistoryFilterOption {
  id: string;
  label: string;
  color: string;
  Icon: LucideIcon | null;
}

interface HistoryFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  options: HistoryFilterOption[];
  activeId: string;
  onSelect: (id: string) => void;
}

export function HistoryFilterSheet({ visible, onClose, options, activeId, onSelect }: HistoryFilterSheetProps) {
  return (
    <MdBottomSheet
      visible={visible}
      onClose={onClose}
      maxHeight="75vh"
      label="Фильтр по типу записи"
    >
      <h2 className="md-sheet__title">
        Показать записи
      </h2>

      <div className="addsheet__grid">
        {options.map((option) => {
          const active = option.id === activeId;
          const bg = pastelColorMap[option.color] ?? 'var(--tile-blue)';
          const Icon = option.Icon;
          return (
            <button
              key={option.id}
              type="button"
              className={`addsheet__tile tap-feedback${active ? ' addsheet__tile--active' : ''}`}
              onClick={() => {
                hapticFeedback('light');
                onSelect(option.id);
                onClose();
              }}
              aria-pressed={active}
              style={{ background: bg }}
            >
              {Icon && (
                <span className="addsheet__icon" aria-hidden>
                  <Icon size={20} strokeWidth={2} style={{ display: 'block' }} />
                </span>
              )}
              <span className="addsheet__text" style={{ flex: 1 }}>
                <span className="addsheet__label">{option.label}</span>
              </span>
              {active && (
                <span className="addsheet__check" aria-hidden>
                  <Check size={12} strokeWidth={3} style={{ color: bg }} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </MdBottomSheet>
  );
}
