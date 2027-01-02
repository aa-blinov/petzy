// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { confirmZeroStockIntake } from '../../src/utils/zeroStockConfirm';

const mdConfirmMock = vi.fn();

vi.mock('../../src/components/md', () => ({
  mdConfirm: (...args: unknown[]) => mdConfirmMock(...args),
}));

describe('confirmZeroStockIntake', () => {
  it('shows pet, medication, dose, time, and zero-stock explanation', async () => {
    mdConfirmMock.mockResolvedValueOnce(true);
    const ok = await confirmZeroStockIntake({
      petName: 'Рекс',
      medName: 'Дронтал Плюс',
      doseText: '1 таб',
      timeText: '10:05',
      unit: 'таб',
    });
    expect(ok).toBe(true);
    expect(mdConfirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Остаток 0',
        'aria-label': 'Остаток 0',
        confirmText: 'Да, записать приём',
        cancelText: 'Отмена',
        danger: true,
        safeCancel: true,
        content: 'Рекс: вы уже дали Дронтал Плюс (1 таб)? По дневнику остаток\u00A00\u00A0таб, но приём в 10:05 запишется, а остаток можно обновить позже',
      }),
    );
  });

  it('returns false when cancelled', async () => {
    mdConfirmMock.mockResolvedValueOnce(false);
    expect(
      await confirmZeroStockIntake({
        medName: 'Синулокс',
        timeText: '09:00',
      }),
    ).toBe(false);
  });
});
