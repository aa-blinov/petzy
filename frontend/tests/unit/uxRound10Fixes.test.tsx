// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextDoseWidget } from '../../src/components/NextDoseWidget';
import { medicationsService, type Medication, type UpcomingDose } from '../../src/services/medications.service';
import { formatDate } from '../../src/utils/dateUtils';
import { clearAnnouncements } from '../../src/utils/announce';
import { closeSnackbar, dismissTransientSnackbar, getSnackbar, showSnackbar } from '../../src/utils/snackbar';

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => ({
    pets: [{ _id: 'pet1', name: 'Рекс', species: 'dog' }],
    selectedPetId: 'pet1',
    selectedPetName: 'Рекс',
    getSelectedPet: { _id: 'pet1', name: 'Рекс', species: 'dog' },
    selectPet: vi.fn(),
  }),
}));

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'elena' }),
}));

vi.mock('../../src/hooks/useSession', () => ({
  useSession: () => ({ username: 'elena' }),
}));

describe('UX Round 10 regression fixes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
  });

  afterEach(() => {
    const open = getSnackbar();
    if (open) closeSnackbar(open.id);
    clearAnnouncements();
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('clears the screen-reader live region when a snackbar times out', () => {
    showSnackbar({ message: 'Аккаунт удалён', tone: 'success', duration: 1000 });
    const region = document.querySelector('[role="status"]');
    expect(region?.textContent).toBe('Аккаунт удалён');

    vi.advanceTimersByTime(1000);
    expect(getSnackbar()).toBeNull();
    expect(region?.textContent).toBe('');
  });

  it('clears stale announcements in dismissTransientSnackbar even when no snackbar is open', () => {
    showSnackbar({ message: 'Старое сообщение', tone: 'info', duration: 500 });
    const region = document.querySelector('[role="status"]');
    vi.advanceTimersByTime(500);
    if (region) region.textContent = 'Аккаунт удалён';

    dismissTransientSnackbar();
    expect(region?.textContent).toBe('');
  });

  it('adds vertical spacing between DatePickerField quick chips and action row to prevent .touch overlap', () => {
    const css = readFileSync(resolve(__dirname, '../../src/components/DatePickerField.css'), 'utf8');
    const chipActions = css.indexOf('.datefield__chips + .datefield__actions');
    const pairActions = css.indexOf('.datepair .datefield__chips + .datefield__actions');
    expect(chipActions).toBeGreaterThan(-1);
    expect(pairActions).toBeGreaterThan(-1);
    expect(css.slice(chipActions)).toContain('padding-top: var(--spacing-sm);');
    expect(css.slice(pairActions)).toContain('padding-top: var(--spacing-sm);');
  });

  it('uses 14px (--text-sm) on secondary medication actions in MedicationsList.css', () => {
    const css = readFileSync(resolve(__dirname, '../../src/pages/MedicationsList.css'), 'utf8');
    const rule = css.indexOf('.med-card__aside {');
    expect(rule).toBeGreaterThan(-1);
    expect(css.slice(rule, rule + 400)).toContain('font-size: var(--text-sm);');
  });

  it('keeps dose amount and unit together with a non-breaking space in NextDoseWidget', async () => {
    vi.useRealTimers();
    const today = formatDate(new Date());
    const dose: UpcomingDose = {
      medication_id: 'med1',
      name: 'Дронтал Плюс',
      date: today,
      time: '10:00',
      is_overdue: false,
    };
    const med: Medication = {
      _id: 'med1',
      pet_id: 'pet1',
      name: 'Дронтал Плюс',
      type: 'tablet',
      dosage: '1 таб',
      default_dose: 1,
      dose_unit: 'таб',
      schedule: { days: [0, 1, 2, 3, 4, 5, 6], times: ['10:00'] },
      is_active: true,
      username: 'elena',
      created_at: '2027-01-01T10:00:00Z',
    };
    vi.spyOn(medicationsService, 'getUpcoming').mockResolvedValue([dose]);
    vi.spyOn(medicationsService, 'getList').mockResolvedValue([med]);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <NextDoseWidget />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const btn = await screen.findByText(/Отметить приём сейчас/);
    expect(btn.textContent).toContain('1\u00A0таб');
  });
});
