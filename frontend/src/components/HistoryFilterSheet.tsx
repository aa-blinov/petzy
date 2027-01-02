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

import { useState } from 'react';
import { MdBottomSheet, MdSearchBar } from './md';
import { Check, ListFilter } from 'lucide-react';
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
  const [query, setQuery] = useState('');
  const showSearch = options.length > 10;
  const needle = query.trim().toLowerCase();
  const visibleOptions = showSearch && needle
    ? options.filter((o) => o.id === 'all' || o.label.toLowerCase().includes(needle))
    : options;

  const close = () => {
    setQuery('');
    onClose();
  };

  return (
    <MdBottomSheet
      visible={visible}
      onClose={close}
      maxHeight="75vh"
      label="Фильтр по типу записи"
    >
      <h2 className="md-sheet__title">
        Фильтр записей
      </h2>

      {showSearch && (
        <div style={{ marginBottom: 'var(--spacing-sm)' }}>
          <MdSearchBar
            placeholder="Найти тип записи"
            value={query}
            onChange={setQuery}
            onClear={() => setQuery('')}
          />
        </div>
      )}

      <div className="filter-list">
        {visibleOptions.map((option) => {
          const active = option.id === activeId;
          const bg = pastelColorMap[option.color] ?? 'var(--tile-blue)';
          const Icon = option.Icon;
          return (
            <button
              key={option.id}
              type="button"
              className={`filter-list__row tap-feedback${active ? ' filter-list__row--active' : ''}`}
              onClick={() => {
                hapticFeedback('light');
                onSelect(option.id);
                close();
              }}
              aria-pressed={active}
            >
              <span
                className="filter-list__icon"
                style={{ background: option.id === 'all' ? 'var(--md-sys-color-surface-container-highest)' : bg }}
                aria-hidden
              >
                {option.id === 'all' ? (
                  <ListFilter size={16} strokeWidth={2} style={{ display: 'block' }} />
                ) : (
                  Icon && <Icon size={16} strokeWidth={2} style={{ display: 'block' }} />
                )}
              </span>
              <span className="filter-list__label">{option.label}</span>
              {active && (
                <span className="filter-list__check" aria-hidden>
                  <Check size={18} strokeWidth={2.5} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </MdBottomSheet>
  );
}
