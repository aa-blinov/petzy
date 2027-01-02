import { formatAmount } from './stock';

const DAY_NAMES_PLURAL = [
  'понедельникам',
  'вторникам',
  'средам',
  'четвергам',
  'пятницам',
  'субботам',
  'воскресеньям',
];

const DAY_NAMES_ACC = [
  'каждый понедельник',
  'каждый вторник',
  'каждую среду',
  'каждый четверг',
  'каждую пятницу',
  'каждую субботу',
  'каждое воскресенье',
];

const DAY_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** Human-readable description of selected weekday indices (0=Mon..6=Sun). */
export function formatScheduleDays(days: number[]): string {
  const unique = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (unique.length === 0) return 'Дни не выбраны';
  if (unique.length === 7) return 'Ежедневно';
  if (unique.length === 5 && unique[0] === 0 && unique[4] === 4) return 'По будням';
  if (unique.length === 2 && unique[0] === 5 && unique[1] === 6) return 'По выходным';
  if (unique.length === 1) return `По ${DAY_NAMES_PLURAL[unique[0]]}`;
  return unique.map((d) => DAY_SHORT[d]).join(', ');
}

function formatSummaryFrequency(days: number[]): string {
  const unique = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (unique.length === 0) return 'дни не выбраны';
  if (unique.length === 7) return 'каждый день';
  if (unique.length === 5 && unique[0] === 0 && unique[4] === 4) return 'по будням';
  if (unique.length === 2 && unique[0] === 5 && unique[1] === 6) return 'по выходным';
  if (unique.length === 1) return DAY_NAMES_ACC[unique[0]];
  return `по ${unique.map((d) => DAY_SHORT[d]).join(', ')}`;
}

/** One-line confirmation summary of a medication schedule for MedicationForm. */
export function formatMedicationSummary({
  dose,
  unit,
  asNeeded,
  days,
  times,
  endedOn,
}: {
  dose: number | string | null | undefined;
  unit?: string;
  asNeeded: boolean;
  days: number[];
  times: string[];
  endedOn?: string;
}): string {
  const doseNum = typeof dose === 'number' ? dose : Number(String(dose ?? '').replace(',', '.'));
  const dosePart = Number.isFinite(doseNum) && doseNum > 0 ? formatAmount(doseNum) : '1';
  const unitPart = (unit || 'шт.').trim();
  const endSuffix =
    endedOn && /^\d{4}-\d{2}-\d{2}$/.test(endedOn)
      ? `, до ${endedOn.slice(8, 10)}.${endedOn.slice(5, 7)}.${endedOn.slice(0, 4)}`
      : '';
  if (asNeeded) {
    return `Итого: по ${dosePart}\u00A0${unitPart}, по необходимости${endSuffix}`;
  }
  const freq = formatSummaryFrequency(days);
  const validTimes = [...times].filter((t) => /^\d{2}:\d{2}$/.test(t)).sort();
  if (validTimes.length === 0) {
    return `Итого: по ${dosePart}\u00A0${unitPart}, ${freq}, время не указано${endSuffix}`;
  }
  return `Итого: по ${dosePart}\u00A0${unitPart}, ${freq} в ${validTimes.join(', ')}${endSuffix}`;
}
