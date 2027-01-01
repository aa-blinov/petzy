import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { MdBottomSheet } from './MdBottomSheet';

const ITEM_HEIGHT = 44;

export interface MdPickerOption {
  label: ReactNode;
  value: string;
}

export interface MdPickerProps {
  columns: MdPickerOption[][];
  visible: boolean;
  value?: (string | null | undefined)[];
  title?: ReactNode;
  cancelText?: string;
  confirmText?: string;
  onSelect?: (value: (string | null)[]) => void;
  onConfirm?: (value: (string | null)[]) => void;
  onClose?: () => void;
}

function resolveValues(columns: MdPickerOption[][], raw?: (string | null | undefined)[]): (string | null)[] {
  return columns.map((col, idx) => {
    const candidate = raw?.[idx];
    if (candidate !== undefined && candidate !== null && col.some((opt) => opt.value === candidate)) {
      return candidate;
    }
    return col[0]?.value ?? null;
  });
}

function setScrollTopSafe(el: HTMLDivElement, top: number, smooth = false) {
  if (smooth && typeof el.scrollTo === 'function') {
    el.scrollTo({ top, behavior: 'smooth' });
  } else {
    el.scrollTop = top;
  }
}

/**
 * MD3 bottom-sheet wheel picker built on native CSS scroll-snap columns inside MdBottomSheet.
 */
export function MdPicker({
  columns,
  visible,
  value,
  title,
  cancelText = 'Отмена',
  confirmText = 'Готово',
  onSelect,
  onConfirm,
  onClose,
}: MdPickerProps) {
  const [prevVisible, setPrevVisible] = useState(visible);
  const [draft, setDraft] = useState<(string | null)[]>(() => resolveValues(columns, value));
  const columnRefs = useRef<(HTMLDivElement | null)[]>([]);
  const syncingRefs = useRef<boolean[]>([]);
  const scrollTimers = useRef<(number | null)[]>([]);
  const wasVisibleRef = useRef(false);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setDraft(resolveValues(columns, value));
    }
  }

  const currentValues = useMemo(() => resolveValues(columns, draft), [columns, draft]);

  const markSyncing = (colIdx: number) => {
    syncingRefs.current[colIdx] = true;
    requestAnimationFrame(() => {
      syncingRefs.current[colIdx] = false;
    });
  };

  useLayoutEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!visible) return;

    columns.forEach((col, colIdx) => {
      const el = columnRefs.current[colIdx];
      if (!el || col.length === 0) return;
      const activeIdx = Math.max(
        0,
        col.findIndex((opt) => opt.value === currentValues[colIdx]),
      );
      if (justOpened) {
        markSyncing(colIdx);
        setScrollTopSafe(el, activeIdx * ITEM_HEIGHT, false);
        return;
      }
      const scrolledIdx = Math.round(el.scrollTop / ITEM_HEIGHT);
      const clampedByColumns = draft[colIdx] !== currentValues[colIdx];
      if (scrolledIdx >= col.length || clampedByColumns) {
        markSyncing(colIdx);
        setScrollTopSafe(el, activeIdx * ITEM_HEIGHT, false);
      }
    });
  }, [visible, columns, currentValues, draft]);

  useEffect(() => {
    const timers = scrollTimers.current;
    return () => {
      timers.forEach((timer) => {
        if (timer !== null) window.clearTimeout(timer);
      });
    };
  }, []);

  const commitColumnIndex = (colIdx: number, itemIdx: number, scrollBehavior: 'none' | 'instant' | 'smooth') => {
    const col = columns[colIdx];
    if (!col || col.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(col.length - 1, itemIdx));
    const nextValue = col[clampedIdx].value;
    const nextValues = currentValues.slice();
    nextValues[colIdx] = nextValue;

    const el = columnRefs.current[colIdx];
    if (el && scrollBehavior !== 'none') {
      markSyncing(colIdx);
      setScrollTopSafe(el, clampedIdx * ITEM_HEIGHT, scrollBehavior === 'smooth');
    }

    if (nextValue !== currentValues[colIdx]) {
      setDraft(nextValues);
      onSelect?.(nextValues);
    }
  };

  const handleScroll = (colIdx: number) => {
    if (syncingRefs.current[colIdx]) return;
    const el = columnRefs.current[colIdx];
    const col = columns[colIdx];
    if (!el || !col || col.length === 0) return;

    const idx = Math.max(0, Math.min(col.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT)));
    if (col[idx]?.value !== currentValues[colIdx]) {
      commitColumnIndex(colIdx, idx, 'none');
    }

    const prevTimer = scrollTimers.current[colIdx];
    if (prevTimer !== null && prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }
    scrollTimers.current[colIdx] = window.setTimeout(() => {
      const node = columnRefs.current[colIdx];
      if (!node || syncingRefs.current[colIdx]) return;
      const snappedIdx = Math.max(0, Math.min(col.length - 1, Math.round(node.scrollTop / ITEM_HEIGHT)));
      const targetTop = snappedIdx * ITEM_HEIGHT;
      if (Math.abs(node.scrollTop - targetTop) > 1) {
        markSyncing(colIdx);
        setScrollTopSafe(node, targetTop, true);
      }
    }, 120);
  };

  const handleKeyDown = (colIdx: number, event: KeyboardEvent<HTMLDivElement>) => {
    const col = columns[colIdx];
    if (!col || col.length === 0) return;
    const activeIdx = Math.max(
      0,
      col.findIndex((opt) => opt.value === currentValues[colIdx]),
    );
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      commitColumnIndex(colIdx, activeIdx + 1, 'smooth');
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      commitColumnIndex(colIdx, activeIdx - 1, 'smooth');
    } else if (event.key === 'Home') {
      event.preventDefault();
      commitColumnIndex(colIdx, 0, 'smooth');
    } else if (event.key === 'End') {
      event.preventDefault();
      commitColumnIndex(colIdx, col.length - 1, 'smooth');
    } else if (event.key === 'Enter') {
      event.preventDefault();
      handleConfirm();
    }
  };

  const handleConfirm = () => {
    const finalValues = columns.map((col, colIdx) => {
      if (col.length === 0) return null;
      const el = columnRefs.current[colIdx];
      if (el && el.scrollHeight > el.clientHeight) {
        const idx = Math.max(0, Math.min(col.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT)));
        return col[idx].value;
      }
      return currentValues[colIdx];
    });
    onConfirm?.(finalValues);
    onClose?.();
  };

  return (
    <MdBottomSheet
      visible={visible}
      onClose={onClose}
      draggable="handle"
      padded={false}
      label={typeof title === 'string' && title ? title : 'Выбор'}
      className="md-picker-sheet"
    >
      <div className="md-picker__header">
        <button type="button" className="md-picker__action md-picker__action--cancel tap-feedback" onClick={onClose}>
          {cancelText}
        </button>
        {title && <div className="md-picker__title">{title}</div>}
        <button type="button" className="md-picker__action md-picker__action--confirm tap-feedback" onClick={handleConfirm}>
          {confirmText}
        </button>
      </div>
      <div className="md-picker__view">
        <div className="md-picker__indicator" aria-hidden="true" />
        <div className="md-picker__columns">
          {columns.map((col, colIdx) => (
            <div
              key={colIdx}
              ref={(node) => {
                columnRefs.current[colIdx] = node;
              }}
              className="md-picker__column"
              role="listbox"
              tabIndex={0}
              onScroll={() => handleScroll(colIdx)}
              onKeyDown={(event) => handleKeyDown(colIdx, event)}
            >
              <div className="md-picker__spacer" aria-hidden="true" />
              {col.map((opt, itemIdx) => {
                const active = opt.value === currentValues[colIdx];
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`md-picker__item${active ? ' md-picker__item--active' : ''}`}
                    onClick={() => commitColumnIndex(colIdx, itemIdx, 'smooth')}
                  >
                    {opt.label}
                  </button>
                );
              })}
              <div className="md-picker__spacer" aria-hidden="true" />
            </div>
          ))}
        </div>
        <div className="md-picker__mask" aria-hidden="true" />
      </div>
    </MdBottomSheet>
  );
}

export interface MdDatePickerProps {
  visible: boolean;
  min: Date;
  max: Date;
  value?: Date;
  defaultValue?: Date;
  title?: string;
  cancelText?: string;
  confirmText?: string;
  renderLabel?: (type: 'year' | 'month' | 'day', value: number) => string;
  onConfirm?: (date: Date) => void;
  onClose?: () => void;
}

function dayStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function clampDate(date: Date, min: Date, max: Date): Date {
  const target = dayStart(date).getTime();
  const minTime = dayStart(min).getTime();
  const maxTime = dayStart(max).getTime();
  if (target < minTime) return dayStart(min);
  if (target > maxTime) return dayStart(max);
  return dayStart(date);
}

function toParts(date: Date): [string, string, string] {
  return [String(date.getDate()), String(date.getMonth() + 1), String(date.getFullYear())];
}

/**
 * MD3 date wheel picker built on MdPicker with dynamic day/month/year bounds.
 */
export function MdDatePicker({
  visible,
  min,
  max,
  value,
  defaultValue,
  title,
  cancelText = 'Отмена',
  confirmText = 'Готово',
  renderLabel,
  onConfirm,
  onClose,
}: MdDatePickerProps) {
  const [prevVisible, setPrevVisible] = useState(visible);
  const [parts, setParts] = useState<[string, string, string]>(() =>
    toParts(clampDate(value ?? defaultValue ?? max, min, max)),
  );

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setParts(toParts(clampDate(value ?? defaultValue ?? max, min, max)));
    }
  }

  const columns = useMemo(() => {
    const minY = min.getFullYear();
    const maxY = max.getFullYear();
    const selectedY = Math.max(minY, Math.min(maxY, Number(parts[2]) || maxY));

    const minM = selectedY === minY ? min.getMonth() + 1 : 1;
    const maxM = selectedY === maxY ? max.getMonth() + 1 : 12;
    const selectedM = Math.max(minM, Math.min(maxM, Number(parts[1]) || maxM));

    const maxDayInMonth = new Date(selectedY, selectedM, 0).getDate();
    const minD = selectedY === minY && selectedM === min.getMonth() + 1 ? min.getDate() : 1;
    const maxD =
      selectedY === maxY && selectedM === max.getMonth() + 1 ? Math.min(max.getDate(), maxDayInMonth) : maxDayInMonth;

    const years = Array.from({ length: maxY - minY + 1 }, (_, i) => {
      const y = minY + i;
      return { value: String(y), label: renderLabel ? renderLabel('year', y) : String(y) };
    });
    const months = Array.from({ length: maxM - minM + 1 }, (_, i) => {
      const m = minM + i;
      return { value: String(m), label: renderLabel ? renderLabel('month', m) : String(m) };
    });
    const days = Array.from({ length: maxD - minD + 1 }, (_, i) => {
      const d = minD + i;
      return { value: String(d), label: renderLabel ? renderLabel('day', d) : String(d) };
    });

    return [days, months, years];
  }, [min, max, parts, renderLabel]);

  return (
    <MdPicker
      visible={visible}
      columns={columns}
      value={parts}
      title={title}
      cancelText={cancelText}
      confirmText={confirmText}
      onClose={onClose}
      onSelect={(val) => {
        const nextY = Number(val[2] ?? parts[2]);
        const nextM = Number(val[1] ?? parts[1]);
        const nextD = Number(val[0] ?? parts[0]);
        setParts(toParts(clampDate(new Date(nextY, nextM - 1, nextD), min, max)));
      }}
      onConfirm={(val) => {
        const y = Number(val[2] ?? parts[2]);
        const m = Number(val[1] ?? parts[1]);
        const rawD = Number(val[0] ?? parts[0]);
        const maxDay = new Date(y, m, 0).getDate();
        onConfirm?.(clampDate(new Date(y, m - 1, Math.min(rawD, maxDay)), min, max));
      }}
    />
  );
}
