// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Help } from '../../src/pages/Help';
import { ProductPickerSheet } from '../../src/components/ProductPickerSheet';
import { MedicationDetailSheet } from '../../src/components/MedicationDetailSheet';
import { PushOffNotice } from '../../src/components/PushOffNotice';
import * as md from '../../src/components/md';
import { confirmZeroStockIntake } from '../../src/utils/zeroStockConfirm';
import type { Medication } from '../../src/services/medications.service';

vi.mock('../../src/utils/pushNotifications', () => ({
  getPushSubscriptionState: vi.fn(() => Promise.resolve('denied')),
  initialPushState: () => 'denied',
  needsHomeScreenForPush: () => false,
  rememberPushState: vi.fn(),
  subscribeToPush: vi.fn(),
}));

describe('UX Round 12 regression fixes', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('filters Help search «по ошибке» without matching the preposition «по»', () => {
    render(
      <MemoryRouter initialEntries={['/help']}>
        <Help />
      </MemoryRouter>,
    );

    const input = screen.getByLabelText('Поиск по справке');
    fireEvent.change(input, { target: { value: 'по ошибке' } });

    expect(screen.getByText('Найдено: 1')).toBeTruthy();
    const marks = [...document.querySelectorAll('mark')].map((el) => el.textContent?.toLowerCase());
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((text) => text !== 'по')).toBe(true);
  });

  it('matches «Синулокс 50мг» in ProductPickerSheet when typing «Синулокс 50 мг»', () => {
    render(
      <ProductPickerSheet
        visible
        title="Название лекарства"
        placeholder="Поиск"
        groups={[{ key: 'abx', label: 'Антибиотики', items: ['Синулокс 50мг', 'Амоксиклав'] }]}
        earlier={[]}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />,
    );

    const search = screen.getByPlaceholderText('Поиск');
    fireEvent.change(search, { target: { value: 'Синулокс 50 мг' } });

    expect(screen.getByText('Синулокс 50мг')).toBeTruthy();
    expect(screen.queryByText('В списке такого нет')).toBeNull();
  });

  it('uses non-breaking spaces in MedicationDetailSheet and zeroStockConfirm', async () => {
    const med: Medication = {
      _id: 'm1',
      pet_id: 'p1',
      name: 'Дронтал Плюс',
      type: 'Таблетка',
      dosage: '1 таб',
      default_dose: 1,
      dose_unit: 'таб',
      schedule: { days: [1, 2, 3, 4, 5, 6, 7], times: ['08:00'] },
      inventory_enabled: true,
      inventory_current: 0,
      is_active: true,
    };

    render(
      <MemoryRouter>
        <MedicationDetailSheet
          medication={med}
          pet={{ _id: 'p1', name: 'Бим', species: 'dog', current_user_is_owner: true }}
          currentUsername="ux_marina"
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(document.body.textContent).toContain('по 1\u00A0таб');
    expect(document.body.textContent).toContain('0\u00A0таб');

    const confirmSpy = vi.spyOn(md, 'mdConfirm').mockResolvedValue(false);
    await confirmZeroStockIntake({
      petName: 'Бим',
      medName: 'Дронтал Плюс',
      doseText: '1\u00A0таб',
      timeText: '17:31',
      unit: 'таб',
    });
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0].content).toContain('остаток\u00A00\u00A0таб');
  });

  it('renders «Для других устройств» at var(--text-sm) inside PushOffNotice', async () => {
    render(<PushOffNotice />);
    fireEvent.click(await screen.findByText('Как включить'));
    const toggle = (await screen.findByText('Для других устройств')).closest('button') as HTMLButtonElement;
    expect(toggle.style.fontSize).toBe('var(--text-sm)');
  });

  it('includes CSS fixes for unclipped input actions, dialog action gap, and legal links', () => {
    const globals = readFileSync(resolve(__dirname, '../../src/styles/globals.css'), 'utf8');
    expect(globals).toContain('.md-form-item__control:has(.md-input) {\n    overflow: visible;\n}');
    expect(globals).toMatch(/\.md-dialog__actions\s*\{[^}]*gap:\s*var\(--spacing-sm\);/);
    expect(globals).toContain(".legal-page__body a:not([href^='#']) {");
  });
});
