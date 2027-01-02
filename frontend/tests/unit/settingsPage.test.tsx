// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Settings } from '../../src/pages/Settings';
import { accountService, type Account } from '../../src/services/account.service';
import type { Pet } from '../../src/services/pets.service';

const mockUsePet = vi.fn();
const mockUseAdmin = vi.fn();

vi.mock('../../src/hooks/usePet', () => ({
  usePet: () => mockUsePet(),
}));

vi.mock('../../src/hooks/useTheme', () => ({
  useTheme: () => ({ theme: 'light', setTheme: vi.fn() }),
}));

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'demo', logout: vi.fn() }),
}));

vi.mock('../../src/hooks/useAdmin', () => ({
  useAdmin: () => mockUseAdmin(),
}));

vi.mock('../../src/utils/pushNotifications', () => ({
  initialPushState: () => 'off',
  getPushSubscriptionState: vi.fn().mockResolvedValue('off'),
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

const REX: Pet = {
  _id: 'pet-1',
  name: 'Рекс',
  species: 'dog',
  owner: 'demo',
  current_user_is_owner: true,
};

const SHARED_PET: Pet = {
  _id: 'pet-2',
  name: 'Мурзик',
  species: 'cat',
  owner: 'anna',
  current_user_is_owner: false,
};

const ACCOUNT: Account = {
  username: 'demo',
  full_name: 'Анна',
  email: 'anna@example.com',
  email_verified: true,
  pending_email: '',
  mail_enabled: true,
  privacy_consent_needed: false,
};

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/settings']}>
        <Settings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePet.mockReturnValue({
      pets: [REX],
      selectedPetId: REX._id,
      selectedPetName: REX.name,
      getSelectedPet: REX,
      isLoading: false,
    });
    mockUseAdmin.mockReturnValue({ isAdmin: false });
    vi.mocked(accountService.get).mockResolvedValue(ACCOUNT);
  });

  afterEach(() => {
    cleanup();
  });

  it('groups global pet settings separately from selected pet settings and renders clear descriptions', async () => {
    renderSettings();

    const mainHeading = screen.getByRole('heading', { name: 'Питомцы и напоминания' });
    const mainSection = mainHeading.closest('section')!;
    expect(within(mainSection).getByText('Мои питомцы')).toBeTruthy();
    expect(within(mainSection).getByText('Ссылки на медкарту')).toBeTruthy();
    expect(within(mainSection).getByText('Напоминания')).toBeTruthy();
    expect(within(mainSection).queryByText('Тема оформления')).toBeNull();

    const appearanceHeading = screen.getByRole('heading', { name: 'Внешний вид' });
    const appearanceSection = appearanceHeading.closest('section')!;
    expect(within(appearanceSection).getByText('Тема оформления')).toBeTruthy();

    const petHeading = screen.getByRole('heading', { name: 'Питомец' });
    const petSection = petHeading.closest('section')!;
    expect(within(petSection).getByText('Рекс')).toBeTruthy();
    expect(within(petSection).getByText('Данные для врача')).toBeTruthy();
    expect(within(petSection).getByText('Анкета медкарты: аллергии, хроника, чип и клиники')).toBeTruthy();
    expect(within(petSection).getByText('Кнопки в меню «+»')).toBeTruthy();
    expect(within(petSection).getByText('Что показывать в меню «Записать» и в каком порядке')).toBeTruthy();
    expect(within(petSection).getByText('Свои типы записей')).toBeTruthy();
    expect(within(petSection).getByText('Создать свой вид записи с нужными полями')).toBeTruthy();
    expect(within(petSection).getByText('Значения по умолчанию')).toBeTruthy();
    expect(within(petSection).getByText('Запомненные значения в формах: корм, порции и другое')).toBeTruthy();
    expect(within(petSection).queryByText('Ссылки на медкарту')).toBeNull();
    expect(within(petSection).getByText('Экспорт записей')).toBeTruthy();
    expect(within(petSection).getByText('Оформление питомца')).toBeTruthy();

    expect(screen.queryByText('Доступ для ассистентов')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Дополнительно (доступ для ассистентов)' }));
    expect(screen.getByText('Доступ для ассистентов')).toBeTruthy();
    expect(screen.getByText('Подключить внешнего ИИ-помощника')).toBeTruthy();

    expect(screen.getByText('Только на этом устройстве')).toBeTruthy();
    expect(screen.getByText('Закрыть вход на других телефонах и в браузерах')).toBeTruthy();
    expect(screen.getByText('Сохраняется на этом устройстве')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('Анна. Логин: demo')).toBeTruthy();
    });
  });

  it('shows loading text for account rows while /me/account is pending', () => {
    vi.mocked(accountService.get).mockReturnValue(new Promise(() => {}));
    renderSettings();

    expect(screen.getAllByText('Загружаем…').length).toBeGreaterThanOrEqual(2);
  });

  it('disables pet event editing for shared pet non-owners', () => {
    mockUsePet.mockReturnValue({
      pets: [SHARED_PET],
      selectedPetId: SHARED_PET._id,
      selectedPetName: SHARED_PET.name,
      getSelectedPet: SHARED_PET,
      isLoading: false,
    });
    renderSettings();

    const rowLabel = screen.getByText('Кнопки в меню «+»');
    expect(rowLabel.closest('button')).toBeNull();
    expect(screen.getByText('Меняет только владелец питомца')).toBeTruthy();
  });

  it('renders version as a quiet footer outside «О приложении» with build and server info', async () => {
    renderSettings();

    const aboutHeading = screen.getByRole('heading', { name: 'О приложении' });
    const aboutSection = aboutHeading.closest('section')!;
    expect(within(aboutSection).queryByText('Версия')).toBeNull();

    const footer = await screen.findByText(/сервер 230fe5d/);
    expect(footer.closest('footer')?.className).toBe('settings-version');
    expect(within(footer.closest('footer')!).getByText('Версия')).toBeTruthy();
    expect(footer.textContent).toBe('Приложение: локальная сборка, сервер 230fe5d');
  });
});
