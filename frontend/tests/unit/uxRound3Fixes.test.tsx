// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MdDialog } from '../../src/components/md/MdDialog';
import { mdConfirm } from '../../src/components/md/mdConfirm';
import { BottomTabBar } from '../../src/components/BottomTabBar';
import { useSession } from '../../src/hooks/useSession';
import { CardDocument } from '../../src/pages/MedicalCardDocument';
import { Settings } from '../../src/pages/Settings';
import { accountService } from '../../src/services/account.service';
import { authService, SessionUnauthenticatedError } from '../../src/services/auth.service';
import type { MedicalCard } from '../../src/services/medicalCard.service';
import { getPushSubscriptionState } from '../../src/utils/pushNotifications';

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => ({
    pets: [{ _id: 'pet-1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true }],
    selectedPetId: 'pet-1',
    selectedPetName: 'Рекс',
    getSelectedPet: { _id: 'pet-1', name: 'Рекс', species: 'dog', owner: 'demo', current_user_is_owner: true },
    isLoading: false,
  }),
}));

vi.mock('../../src/hooks/useTheme', () => ({
  useTheme: () => ({ theme: 'system', setTheme: vi.fn() }),
}));

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'demo', logout: vi.fn() }),
}));

vi.mock('../../src/hooks/useAdmin', () => ({
  useAdmin: () => ({ isAdmin: false }),
}));

vi.mock('../../src/utils/pushNotifications', () => ({
  initialPushState: () => 'denied',
  getPushSubscriptionState: vi.fn(),
  needsHomeScreenForPush: () => false,
  subscribeToPush: vi.fn(),
  unsubscribeFromPush: vi.fn(),
}));

vi.mock('../../src/services/account.service', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/account.service')>(
    '../../src/services/account.service',
  );
  return {
    ...actual,
    accountService: {
      ...actual.accountService,
      get: vi.fn(),
    },
  };
});

vi.mock('../../src/services/medicalCard.service', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/medicalCard.service')>(
    '../../src/services/medicalCard.service',
  );
  return {
    ...actual,
    medicalCardService: {
      ...actual.medicalCardService,
      alerts: vi.fn().mockResolvedValue({ vaccination: false, parasite: false, medication: false }),
    },
  };
});

vi.mock('../../src/services/api', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/api')>('../../src/services/api');
  return {
    ...actual,
    serverVersionQuery: () => ({
      queryKey: ['server-version'],
      queryFn: async () => ({ commit: '230fe5d000', short: '230fe5d', known: true }),
    }),
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPushSubscriptionState).mockResolvedValue('denied');
  vi.mocked(accountService.get).mockResolvedValue({
    username: 'demo',
    full_name: 'Анна',
    email: 'anna@example.com',
    email_verified: true,
    pending_email: '',
    mail_enabled: true,
    privacy_consent_needed: false,
  });
});

afterEach(() => {
  cleanup();
});

describe('Round 3 UX fixes', () => {
  it('renders tonal safe cancel and quiet danger confirm when safeCancel is enabled', async () => {
    const promise = mdConfirm({
      title: 'Возможная аллергия',
      content: 'Проверить',
      confirmText: 'Всё равно добавить',
      cancelText: 'Отмена',
      danger: true,
      safeCancel: true,
    });

    const cancel = await screen.findByText('Отмена');
    const confirm = screen.getByText('Всё равно добавить');
    expect(cancel.closest('md-filled-tonal-button')).toBeTruthy();
    const confirmEl = confirm.closest('md-text-button');
    expect(confirmEl).toBeTruthy();
    expect(confirmEl?.className).toContain('md-button--danger');

    fireEvent.click(cancel);
    await expect(promise).resolves.toBe(false);
  });

  it('shows «Проверить снова» in Settings when pushState is denied and rechecks state on click', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const recheck = await screen.findByRole('button', { name: 'Проверить снова' });
    expect(screen.getByText('Системная')).toBeTruthy();
    const callsBefore = vi.mocked(getPushSubscriptionState).mock.calls.length;

    vi.mocked(getPushSubscriptionState).mockResolvedValueOnce('off');
    fireEvent.click(recheck);

    await waitFor(() => {
      expect(vi.mocked(getPushSubscriptionState).mock.calls.length).toBe(callsBefore + 1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Проверить снова' })).toBeNull();
    });
  });

  it('highlights the tab passed via location.state.fromTab in BottomTabBar', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[{ pathname: '/users/ux_partner', state: { fromTab: 'feed', fromLabel: 'Лента' } }]}>
          <BottomTabBar />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('link', { name: 'Лента' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Настройки' }).getAttribute('aria-current')).toBeNull();
  });

  it('tells the user PDF and doctor link are already unlocked when readiness has at least 2 of 5 items', () => {
    const card: MedicalCard = {
      visit_prep: null,
      pet: { name: 'Пиксель', species: 'cat', breed: null, birth_date: null, age_text: null, gender: null, neutered_text: null, health_notes: null },
      profile: { allergies: [], allergies_none_known: false, conditions: [], clinics: [] },
      weight: { latest: { date: '2027-01-01', value: 4.2 }, series: [{ date: '2027-01-01', value: 4.2 }] },
      records: { vaccination: [], parasite: [], visit: [], procedure: [] },
      record_counts: { vaccination: 1, parasite: 0, visit: 0, procedure: 0 },
      medications: [],
      past_courses: [],
      past_courses_total: 0,
      vaccinations: [],
      documents: [],
      generated_at: '2027-01-02T10:00:00',
      can_edit: true,
    };

    render(
      <MemoryRouter>
        <CardDocument card={card} petId="pet-1" owner navigate={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByText('В «Показать врачу» уже можно создать ссылку или скачать PDF')).toBeTruthy();
    expect(screen.getByText(/Для полноты добавьте:/)).toBeTruthy();
    expect(screen.queryByText(/Чтобы открыть «Показать врачу»/)).toBeNull();
  });

  it('adds md-dialog-layer--open scrim modifier when MdDialog is visible', () => {
    render(<MdDialog visible title="Проверка" content="Тест" />);
    const layer = document.querySelector('.md-dialog-layer');
    expect(layer?.classList.contains('md-dialog-layer--open')).toBe(true);
  });

  it('treats SessionUnauthenticatedError from session-status probe as signed out without 401', async () => {
    const spy = vi.spyOn(authService, 'getSession').mockRejectedValueOnce(new SessionUnauthenticatedError());
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>{children}</MemoryRouter>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => {
      expect(result.current.isAuthenticated).toBe(false);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
