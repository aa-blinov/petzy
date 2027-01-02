// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthShell } from '../../src/components/AuthShell';
import { MdBottomSheet } from '../../src/components/md/MdBottomSheet';
import { Navbar } from '../../src/components/Navbar';
import { formatMedicationSummary, formatScheduleDays } from '../../src/utils/medicationSchedule';

const mockUsePet = vi.fn();
const mockUsePetAlerts = vi.fn();

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => mockUsePet(),
}));

vi.mock('../../src/hooks/usePetAlerts', async () => {
  const actual = await vi.importActual<typeof import('../../src/hooks/usePetAlerts')>('../../src/hooks/usePetAlerts');
  return {
    ...actual,
    usePetAlerts: (...args: unknown[]) => mockUsePetAlerts(...args),
  };
});

afterEach(() => {
  cleanup();
});

describe('medicationSchedule helpers', () => {
  it('formats weekday sets into concise Russian phrases', () => {
    expect(formatScheduleDays([0, 1, 2, 3, 4, 5, 6])).toBe('Ежедневно');
    expect(formatScheduleDays([0, 1, 2, 3, 4])).toBe('По будням');
    expect(formatScheduleDays([5, 6])).toBe('По выходным');
    expect(formatScheduleDays([5])).toBe('По субботам');
    expect(formatScheduleDays([0, 2, 4])).toBe('Пн, Ср, Пт');
    expect(formatScheduleDays([])).toBe('Дни не выбраны');
  });

  it('builds live confirmation summaries for scheduled and as-needed courses', () => {
    expect(
      formatMedicationSummary({ dose: 1, unit: 'таб', asNeeded: false, days: [5], times: ['10:00'] }),
    ).toBe('Итого: по 1\u00A0таб, каждую субботу в 10:00');
    expect(
      formatMedicationSummary({ dose: '2,5', unit: 'мл', asNeeded: false, days: [0, 1, 2, 3, 4, 5, 6], times: ['08:00', '20:00'] }),
    ).toBe('Итого: по 2,5\u00A0мл, каждый день в 08:00, 20:00');
    expect(
      formatMedicationSummary({ dose: 1, unit: 'капс', asNeeded: true, days: [0], times: [] }),
    ).toBe('Итого: по 1\u00A0капс, по необходимости');
    expect(
      formatMedicationSummary({ dose: 1, unit: 'таб', asNeeded: false, days: [0, 1, 2, 3, 4, 5, 6], times: ['09:00'], endedOn: '2027-01-15' }),
    ).toBe('Итого: по 1\u00A0таб, каждый день в 09:00, до 15.01.2027');
  });
});

describe('MdBottomSheet visible close button', () => {
  it('renders an explicit close button that calls onClose', () => {
    const onClose = vi.fn();
    render(
      <MdBottomSheet visible label="Тестовая шторка" onClose={onClose}>
        <p>Контент</p>
      </MdBottomSheet>,
    );

    const closeBtn = screen.getByRole('button', { name: 'Закрыть' });
    expect(closeBtn.className).toContain('md-sheet__close');
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('AuthShell subtitle', () => {
  it('renders a product tagline under the wordmark', () => {
    render(
      <MemoryRouter>
        <AuthShell title="Вход" subtitle="Дневник здоровья питомца">
          <div>Форма</div>
        </AuthShell>
      </MemoryRouter>,
    );

    expect(screen.getByText('Дневник здоровья питомца')).toBeTruthy();
  });
});

describe('Navbar pet switcher alerts', () => {
  it('keeps the top bar clean and shows overdue alert text for another pet inside the switcher sheet', () => {
    mockUsePet.mockReturnValue({
      pets: [
        { _id: 'p1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true },
        { _id: 'p2', name: 'Мурзик', species: 'cat', owner: 'demo', current_user_is_owner: true },
      ],
      selectedPetId: 'p1',
      selectedPetName: 'Рекс',
      getSelectedPet: { _id: 'p1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true },
      selectPet: vi.fn(),
      isFetched: true,
    });
    mockUsePetAlerts.mockReturnValue(
      new Map([['p2', { vaccination: false, parasite: true, medication: false }]]),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Navbar />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const switcher = screen.getByRole('button', { name: 'Рекс, сменить питомца' });
    expect(switcher.querySelector('.app-navbar__pet-dot')).toBeNull();
    expect(switcher.querySelector('.app-navbar__pet-other')).toBeNull();
    expect(container.querySelector('.app-navbar__other-alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /Мурзик/ })).toBeNull();

    fireEvent.click(switcher);
    expect(screen.getByText('Выбрать питомца')).toBeTruthy();
    expect(screen.getByText('Мурзик')).toBeTruthy();
    expect(screen.getByText('Просрочена обработка')).toBeTruthy();
  });

  it('does not render any top-bar alert pill when multiple other pets have overdue items', () => {
    mockUsePet.mockReturnValue({
      pets: [
        { _id: 'p1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true },
        { _id: 'p2', name: 'Мурзик', species: 'cat', owner: 'demo', current_user_is_owner: true },
        { _id: 'p3', name: 'Барсик', species: 'cat', owner: 'demo', current_user_is_owner: true },
      ],
      selectedPetId: 'p1',
      selectedPetName: 'Рекс',
      getSelectedPet: { _id: 'p1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true },
      selectPet: vi.fn(),
      isFetched: true,
    });
    mockUsePetAlerts.mockReturnValue(
      new Map([
        ['p2', { vaccination: false, parasite: true, medication: false }],
        ['p3', { vaccination: true, parasite: false, medication: false }],
      ]),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Navbar />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(container.querySelector('.app-navbar__other-alert')).toBeNull();
    expect(screen.queryByText('Ещё 2')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Рекс, сменить питомца' }));
    expect(screen.getByText('Просрочена обработка')).toBeTruthy();
    expect(screen.getByText('Просрочена прививка')).toBeTruthy();
  });
});
