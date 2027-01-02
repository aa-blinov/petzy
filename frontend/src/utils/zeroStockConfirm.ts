import { mdConfirm } from '../components/md';

export interface ZeroStockConfirmInput {
  petName?: string | null;
  medName: string;
  doseText?: string;
  timeText: string;
  unit?: string;
}

/** Asks for a brief confirmation before logging an intake when tracked stock is already 0. */
export async function confirmZeroStockIntake({
  petName,
  medName,
  doseText,
  timeText,
  unit,
}: ZeroStockConfirmInput): Promise<boolean> {
  const lead = petName ? `${petName}: вы` : 'Вы';
  const dose = doseText ? ` (${doseText})` : '';
  const content = `${lead} уже дали ${medName}${dose}? По дневнику остаток\u00A00\u00A0${unit || 'доз'}, но приём в ${timeText} запишется, а остаток можно обновить позже`;
  return mdConfirm({
    title: 'Остаток 0',
    'aria-label': 'Остаток 0',
    content,
    confirmText: 'Да, записать приём',
    cancelText: 'Отмена',
    danger: true,
    safeCancel: true,
  });
}
