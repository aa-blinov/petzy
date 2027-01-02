// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextDoseWidget } from '../../src/components/NextDoseWidget';
import type { Medication, UpcomingDose } from '../../src/services/medications.service';
import { formatDate } from '../../src/utils/dateUtils';

const logIntakeAskingMock = vi.fn();
const getListMock = vi.fn();
const getUpcomingMock = vi.fn();
const mdConfirmMock = vi.fn();

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => ({ selectedPetId: 'pet-1', selectedPetName: 'Рекс' }),
}));

vi.mock('../../src/hooks/useSession', () => ({
  useSession: () => ({ username: 'demo' }),
}));

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'demo' }),
}));

vi.mock('../../src/utils/deferredDelete', () => ({
  useHiddenRecords: () => new Set<string>(),
}));

vi.mock('../../src/utils/offlineIntakes', () => ({
  usePendingIntakes: () => [],
}));

vi.mock('../../src/components/md', async () => {
  const actual = await vi.importActual<typeof import('../../src/components/md')>('../../src/components/md');
  return {
    ...actual,
    mdConfirm: (...args: unknown[]) => mdConfirmMock(...args),
  };
});

vi.mock('../../src/utils/duplicateIntake', async () => {
  const actual = await vi.importActual<typeof import('../../src/utils/duplicateIntake')>(
    '../../src/utils/duplicateIntake',
  );
  return {
    ...actual,
    logIntakeAsking: (...args: unknown[]) => logIntakeAskingMock(...args),
  };
});

vi.mock('../../src/services/medications.service', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/medications.service')>(
    '../../src/services/medications.service',
  );
  return {
    ...actual,
    medicationsService: {
      ...actual.medicationsService,
      getList: (...args: unknown[]) => getListMock(...args),
      getUpcoming: (...args: unknown[]) => getUpcomingMock(...args),
      deleteIntake: vi.fn(),
    },
    medicationsListQuery: (petId: string) => ({
      queryKey: ['medications', petId] as const,
      queryFn: () => getListMock(petId),
    }),
    upcomingDosesQuery: (petId: string) => ({
      queryKey: ['medications', 'upcoming', petId] as const,
      queryFn: () => getUpcomingMock(petId),
    }),
  };
});

const makeMed = (overrides: Partial<Medication>): Medication => ({
  _id: 'm1',
  pet_id: 'pet-1',
  name: 'Мелоксидил',
  type: 'Суспензия',
  form_factor: 'liquid',
  default_dose: 2.5,
  dose_unit: 'мл',
  schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: [] },
  as_needed: true,
  inventory_enabled: false,
  is_active: true,
  course_status: 'active',
  ...overrides,
});

function renderWidget() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <NextDoseWidget />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('NextDoseWidget active medications block', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logIntakeAskingMock.mockResolvedValue({ id: 'int-1', ran_out: false, queued: false });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders nothing when there are no active courses and no upcoming doses', async () => {
    getUpcomingMock.mockResolvedValue([]);
    getListMock.mockResolvedValue([]);

    const { container } = renderWidget();
    await waitFor(() => {
      expect(getListMock).toHaveBeenCalled();
    });
    expect(container.textContent).toBe('');
  });

  it('shows «Препараты» with quick «Отметить приём» and «Обновить остаток» when no scheduled dose is due today', async () => {
    getUpcomingMock.mockResolvedValue([]);
    getListMock.mockResolvedValue([
      makeMed({ _id: 'm1', name: 'Мелоксидил', as_needed: true }),
      makeMed({
        _id: 'm2',
        name: 'Дронтал Плюс',
        form_factor: 'tablet',
        default_dose: 1,
        dose_unit: 'таб',
        inventory_enabled: true,
        inventory_current: 0,
      }),
    ]);

    renderWidget();

    expect(await screen.findByText('Препараты')).toBeTruthy();
    expect(screen.getByText('Мелоксидил')).toBeTruthy();
    expect(screen.getByText('По 2,5 мл, по необходимости')).toBeTruthy();
    expect(screen.getByText('Дронтал Плюс')).toBeTruthy();
    expect(screen.getByText('По 1 таб, остаток 0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Обновить остаток' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Отметить приём: Мелоксидил' }));
    await waitFor(() => {
      expect(logIntakeAskingMock).toHaveBeenCalledWith(
        'm1',
        'Мелоксидил',
        expect.objectContaining({ date: expect.any(String), time: expect.any(String) }),
        'Рекс',
        'demo',
      );
    });
  });

  it('shows a compact «Другие» row beneath the due dose card with last intake date without duplicating the due course', async () => {
    const today = formatDate(new Date());
    const dueDose: UpcomingDose = {
      medication_id: 'm-due',
      name: 'Синулокс',
      type: 'Таблетка',
      time: '10:00',
      date: today,
      is_overdue: true,
      inventory_warning: false,
    };
    getUpcomingMock.mockResolvedValue([dueDose]);
    getListMock.mockResolvedValue([
      makeMed({
        _id: 'm-due',
        name: 'Синулокс',
        default_dose: 1,
        dose_unit: 'таб',
        as_needed: false,
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: ['10:00'] },
        scheduled_today: true,
        open_slots_today: ['10:00'],
      }),
      makeMed({
        _id: 'm-other',
        name: 'Мелоксидил',
        as_needed: true,
        last_taken_at: '2026-12-27 12:00',
      }),
    ]);

    renderWidget();

    expect(await screen.findByText(/Пора дать лекарство/)).toBeTruthy();
    expect(screen.getByText('Синулокс')).toBeTruthy();
    expect(screen.getByText('Сегодня ещё не отмечено')).toBeTruthy();
    expect(screen.getByText('Отметить приём сейчас (1 таб)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Другое время или доза' })).toBeTruthy();
    expect(screen.getByText('Мелоксидил, по необходимости')).toBeTruthy();
    expect(screen.getByText('Все лекарства (2)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Отметить приём: Синулокс' })).toBeNull();
  });

  it('shows «сегодня не отмечено» for a scheduled second active medication with no intakes today', async () => {
    const today = formatDate(new Date());
    getUpcomingMock.mockResolvedValue([
      {
        medication_id: 'm-due',
        name: 'Синулокс',
        type: 'Таблетка',
        time: '10:00',
        date: today,
        is_overdue: false,
        inventory_warning: false,
      },
    ]);
    getListMock.mockResolvedValue([
      makeMed({
        _id: 'm-due',
        name: 'Синулокс',
        default_dose: 1,
        dose_unit: 'таб',
        as_needed: false,
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: ['10:00'] },
        scheduled_today: true,
        open_slots_today: ['10:00'],
      }),
      makeMed({
        _id: 'm-other',
        name: 'Витамины',
        as_needed: false,
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: ['20:00'] },
        intakes_today: 0,
      }),
    ]);

    renderWidget();

    expect(await screen.findByText('Витамины (сегодня не отмечено)')).toBeTruthy();
  });

  it('shows time and family member when the second active medication was already given today', async () => {
    const today = formatDate(new Date());
    getUpcomingMock.mockResolvedValue([
      {
        medication_id: 'm-due',
        name: 'Синулокс',
        type: 'Таблетка',
        time: '10:00',
        date: today,
        is_overdue: false,
        inventory_warning: false,
      },
    ]);
    getListMock.mockResolvedValue([
      makeMed({
        _id: 'm-due',
        name: 'Синулокс',
        default_dose: 1,
        dose_unit: 'таб',
        as_needed: false,
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: ['10:00'] },
        scheduled_today: true,
        open_slots_today: ['10:00'],
      }),
      makeMed({
        _id: 'm-other',
        name: 'Мелоксидил',
        as_needed: true,
        intakes_today: 1,
        last_taken_at: `${today}T14:10:00`,
        last_taken_by: 'Иван',
      }),
    ]);

    renderWidget();

    expect(await screen.findByText('Мелоксидил (сегодня в 14:10, Иван)')).toBeTruthy();
  });

  it('reports out-of-stock calmly on the due dose card when inventory_current is 0', async () => {
    const today = formatDate(new Date());
    getUpcomingMock.mockResolvedValue([
      {
        medication_id: 'm-empty',
        name: 'Дронтал Плюс',
        type: 'Таблетка',
        time: '10:00',
        date: today,
        is_overdue: false,
        inventory_warning: true,
      },
    ]);
    getListMock.mockResolvedValue([
      makeMed({
        _id: 'm-empty',
        name: 'Дронтал Плюс',
        as_needed: false,
        default_dose: 1,
        dose_unit: 'таб',
        schedule: { days: [5], times: ['10:00'] },
        inventory_enabled: true,
        inventory_current: 0,
      }),
    ]);

    renderWidget();

    expect(await screen.findByText('По дневнику осталось 0 таб')).toBeTruthy();
    expect(screen.getByText(/Приём по расписанию/)).toBeTruthy();
    expect(screen.queryByText(/Пора дать лекарство/)).toBeNull();
    expect(screen.queryByText('Приём запишется с подтверждением')).toBeNull();
    expect(screen.queryByText(/при нуле в учёте/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Обновить остаток' })).toBeTruthy();
    const markBtn = screen.getByText('Отметить приём сейчас (1 таб)').closest('md-filled-tonal-button');
    expect(markBtn).toBeTruthy();

    mdConfirmMock.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByText('Отметить приём сейчас (1 таб)'));
    await waitFor(() => {
      expect(mdConfirmMock).toHaveBeenCalledTimes(1);
    });
    expect(logIntakeAskingMock).not.toHaveBeenCalled();

    mdConfirmMock.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByText('Отметить приём сейчас (1 таб)'));
    await waitFor(() => {
      expect(logIntakeAskingMock).toHaveBeenCalledTimes(1);
    });
  });

  it('shows calm last-intake status instead of «Сегодня не отмечено» before the scheduled slot is due', async () => {
    const future = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const futureDate = formatDate(future);
    const futureTime = `${String(future.getHours()).padStart(2, '0')}:${String(future.getMinutes()).padStart(2, '0')}`;
    getUpcomingMock.mockResolvedValue([
      {
        medication_id: 'm-future',
        name: 'Дронтал Плюс',
        type: 'Таблетка',
        time: futureTime,
        date: futureDate,
        is_overdue: false,
        inventory_warning: false,
      },
    ]);
    getListMock.mockResolvedValue([
      makeMed({
        _id: 'm-future',
        name: 'Дронтал Плюс',
        as_needed: false,
        default_dose: 1,
        dose_unit: 'таб',
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: [futureTime] },
        intakes_today: 0,
        last_taken_at: '2026-12-31T05:00:00Z',
      }),
    ]);

    renderWidget();

    expect(await screen.findByText(/Следующий приём/)).toBeTruthy();
    expect(screen.queryByText(/Сегодня не отмечено/)).toBeNull();
    expect(screen.getByText(/^Прошлый раз: 31\.12\.2026 в \d{2}:\d{2}$/)).toBeTruthy();
  });

  it('shows «Скоро приём» and tonal button when a slot is within 30 minutes ahead', async () => {
    const soon = new Date(Date.now() + 15 * 60 * 1000);
    const soonDate = formatDate(soon);
    const soonTime = `${String(soon.getHours()).padStart(2, '0')}:${String(soon.getMinutes()).padStart(2, '0')}`;
    getUpcomingMock.mockResolvedValue([
      {
        medication_id: 'm-soon',
        name: 'Дронтал Плюс',
        type: 'Таблетка',
        time: soonTime,
        date: soonDate,
        is_overdue: false,
        inventory_warning: false,
      },
    ]);
    getListMock.mockResolvedValue([
      makeMed({
        _id: 'm-soon',
        name: 'Дронтал Плюс',
        as_needed: false,
        default_dose: 1,
        dose_unit: 'таб',
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: [soonTime] },
        intakes_today: 0,
      }),
    ]);

    renderWidget();

    expect(await screen.findByText(/Скоро приём/)).toBeTruthy();
    expect(screen.queryByText(/Пора дать лекарство/)).toBeNull();
    expect(screen.getByText('Отметить приём сейчас (1 таб)').closest('md-filled-tonal-button')).toBeTruthy();
  });
});
