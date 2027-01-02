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
  const what = [petName, medName, doseText].filter(Boolean).join(', ');
  const content = `${what}, в ${timeText}. Остаток 0 ${unit || 'доз'}, приём запишется`;
  return mdConfirm({
    title: 'Остаток 0',
    'aria-label': 'Остаток 0',
    content,
    confirmText: 'Отметить приём',
    cancelText: 'Отмена',
  });
}
