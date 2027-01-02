import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { MdBottomSheet, MdSearchBar, type MdSearchBarRef } from './md';

import { LoadingSpinner } from './LoadingSpinner';
import './ProductPickerSheet.css';

export interface ProductGroup {
  key: string;
  label: string;
  /** What it covers, when the label does not say. */
  detail?: string;
  items: string[];
}

const norm = (text: string) => text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const compact = (text: string) => norm(text).replace(/[\s-]+/g, '');
const matchesText = (candidate: string, q: string, cq: string) =>
  norm(candidate).includes(q) || (cq.length >= 2 && compact(candidate).includes(cq));

/**
 * One list to search, for a vaccine or a treatment: a field to type in, the names that fit below it, grouped by what they are
 * against; a name that is not on the list is used as it was typed. What the pet had before comes first. It is a dropdown with
 * a search, not a row of chips: the person writes the name, the list only helps.
 */
export function ProductPickerSheet({
  visible,
  title,
  placeholder,
  groups,
  earlier,
  warningFor,
  loading = false,
  failed = false,
  onRetry,
  onClose,
  onPick,
}: {
  visible: boolean;
  title: string;
  placeholder: string;
  groups: ProductGroup[];
  /** The names this pet already has, newest first. */
  earlier: string[];
  /** Optional inline warning (for example, an allergy conflict) shown under a matching name. */
  warningFor?: (name: string) => string | null;
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  onClose: () => void;
  /** `group` is the key of the group a listed name is in, null for a name typed by hand. */
  onPick: (name: string, group: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  const search = useRef<MdSearchBarRef>(null);
  const q = norm(query);
  const cq = compact(query);

  // The cursor is in the field when the sheet has come up: the list is for whoever does not want to type it all.
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => search.current?.focus(), 300);
    return () => window.clearTimeout(timer);
  }, [visible]);

  const shownEarlier = useMemo(() => earlier.filter((name) => !q || matchesText(name, q, cq)), [earlier, q, cq]);
  const shown = useMemo(
    () =>
      groups
        .map((g) => {
          const groupMatches = !!q && (matchesText(g.label, q, cq) || matchesText(g.detail ?? '', q, cq));
          return { ...g, items: q && !groupMatches ? g.items.filter((name) => matchesText(name, q, cq)) : g.items };
        })
        .filter((g) => g.items.length > 0),
    [groups, q, cq],
  );
  const exact = [...earlier, ...groups.flatMap((g) => g.items)].some(
    (name) => norm(name) === q || (cq.length >= 2 && compact(name) === cq),
  );
  const found = shownEarlier.length + shown.reduce((n, g) => n + g.items.length, 0);

  const finish = () => setQuery('');
  const close = () => {
    finish();
    onClose();
  };
  const pick = (name: string, group: string | null) => {
    finish();
    onPick(name, group);
  };
  // Enter takes the one name that fits, else what was typed.
  const enter = () => {
    const typed = query.trim();
    if (!typed) return;
    const only = shown.length === 1 && shown[0].items.length === 1 && shownEarlier.length === 0 ? { name: shown[0].items[0], group: shown[0].key } : null;
    if (only) pick(only.name, only.group);
    else pick(typed, null);
  };

  return (
    <MdBottomSheet visible={visible} onClose={close} maxHeight="85vh" label={title} className="prodpick-sheet">
      <h2 className="md-sheet__title">{title}</h2>
        <div className="prodpick__search">
          <MdSearchBar ref={search} placeholder={placeholder} value={query} onChange={setQuery} onClear={() => setQuery('')} onSearch={enter} aria-label={title} />
        </div>

        {failed && (
          <p className="prodpick__note">
            Список не загрузился. Название можно вписать.{' '}
            {onRetry && (
              <button type="button" className="prodpick__link" onClick={onRetry}>
                Повторить
              </button>
            )}
          </p>
        )}
        {loading && !failed && <LoadingSpinner fullscreen={false} />}

        {shownEarlier.length > 0 && (
          <section className="prodpick__group" aria-label="Ранее">
            <h3 className="prodpick__group-title">Ранее у питомца</h3>
            <ul className="prodpick__list">
              {shownEarlier.map((name) => {
                const warning = warningFor?.(name);
                return (
                  <li key={name}>
                    <button type="button" className="prodpick__row tap-feedback" onClick={() => pick(name, null)}>
                      <span>{name}</span>
                      {warning && (
                        <span className="prodpick__warning">
                          <AlertTriangle size={14} strokeWidth={2.2} aria-hidden />
                          <span>{warning}</span>
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {shown.map((group) => (
          <section key={group.key} className="prodpick__group" aria-label={group.label}>
            <h3 className="prodpick__group-title">
              {group.label}
              {group.detail && <span className="prodpick__detail">{group.detail}</span>}
            </h3>
            <ul className="prodpick__list">
              {group.items.map((name) => {
                const warning = warningFor?.(name);
                return (
                  <li key={`${group.key}-${name}`}>
                    <button type="button" className="prodpick__row tap-feedback" onClick={() => pick(name, group.key)}>
                      <span>{name}</span>
                      {warning && (
                        <span className="prodpick__warning">
                          <AlertTriangle size={14} strokeWidth={2.2} aria-hidden />
                          <span>{warning}</span>
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {q && found === 0 && !loading && <p className="prodpick__note">В списке такого нет</p>}

        {q && !exact && (() => {
          const typed = query.trim();
          const warning = warningFor?.(typed);
          return (
            <button type="button" className="prodpick__row prodpick__row--own tap-feedback" onClick={() => pick(typed, null)}>
              <span>Использовать «{typed}»</span>
              {warning && (
                <span className="prodpick__warning prodpick__warning--center">
                  <AlertTriangle size={14} strokeWidth={2.2} aria-hidden />
                  <span>{warning}</span>
                </span>
              )}
            </button>
          );
        })()}
    </MdBottomSheet>
  );
}
