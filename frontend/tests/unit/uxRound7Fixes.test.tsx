// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  clearOnboardingState,
  dismissOnboarding,
  hadPets,
  isOnboardingDismissed,
  rememberHavingPets,
} from '../../src/utils/onboarding';
import { Register } from '../../src/pages/Register';
import { MdSelector } from '../../src/components/md/MdSelector';
import { authService } from '../../src/services/auth.service';

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ register: vi.fn(), username: null }),
}));

describe('UX Round 7 regression fixes', () => {
  beforeEach(() => {
    const jsdomStorage = (window as unknown as { _localStorage?: Storage })._localStorage;
    if (jsdomStorage) {
      vi.stubGlobal('localStorage', jsdomStorage);
    }
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('clears both hadPets and onboardingDismissed flags for a deleted or re-registered user', () => {
    rememberHavingPets('ux_artem');
    dismissOnboarding('ux_artem', 'browse');
    expect(hadPets('ux_artem')).toBe(true);
    expect(isOnboardingDismissed('ux_artem')).toBe(true);

    clearOnboardingState('ux_artem');

    expect(hadPets('ux_artem')).toBe(false);
    expect(isOnboardingDismissed('ux_artem')).toBe(false);
  });

  it('renders /consent and /privacy as separate links outside the consent checkbox label', () => {
    vi.spyOn(authService, 'registrationStatus').mockResolvedValue({ open: true, mail_enabled: true });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const router = createMemoryRouter([{ path: '/register', element: <Register /> }], { initialEntries: ['/register'] });
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Даю согласие на обработку/)).toBeTruthy();
    const consentLink = document.querySelector('a[href="/consent"]');
    const privacyLink = document.querySelector('a[href="/privacy"]');
    expect(consentLink).toBeTruthy();
    expect(privacyLink).toBeTruthy();
    expect(consentLink?.closest('label')).toBeNull();
    expect(privacyLink?.closest('label')).toBeNull();
  });

  it('sets data-fill on compact day chips when MdSelector uses columns', () => {
    render(
      <MdSelector
        aria-label="Дни недели"
        columns={7}
        multiple
        value={[0]}
        onChange={vi.fn()}
        options={[
          { label: 'Пн', value: 0 },
          { label: 'Вт', value: 1 },
          { label: 'Ср', value: 2 },
          { label: 'Чт', value: 3 },
          { label: 'Пт', value: 4 },
          { label: 'Сб', value: 5 },
          { label: 'Вс', value: 6 },
        ]}
      />,
    );

    const chips = [...document.querySelectorAll('md-filter-chip.md-filter-chip--compact')];
    expect(chips.length).toBe(7);
    expect(chips.every((chip) => chip.hasAttribute('data-fill'))).toBe(true);
  });
});
