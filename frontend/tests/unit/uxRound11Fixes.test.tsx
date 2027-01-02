// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Register } from '../../src/pages/Register';
import { PetSummaryCard } from '../../src/components/PetSummaryCard';
import { authService } from '../../src/services/auth.service';
import { beginSignOut, resetSessionExpired } from '../../src/services/api';
import { canPrefetchAuthData } from '../../src/hooks/useSession';
import { closeSnackbar, getSnackbar, showSnackbar } from '../../src/utils/snackbar';
import { clearAnnouncements } from '../../src/utils/announce';

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ register: vi.fn(), username: null }),
}));

describe('UX Round 11 regression fixes', () => {
  afterEach(() => {
    resetSessionExpired();
    const open = getSnackbar();
    if (open) closeSnackbar(open.id);
    clearAnnouncements();
    cleanup();
    vi.restoreAllMocks();
  });

  it('replaces a previous non-delete snackbar immediately on deleteWithUndo and restores on undo', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const deferred = await import('../../src/utils/deferredDelete');
    const snackbar = await import('../../src/utils/snackbar');

    const box: { current: ReadonlySet<string> } = { current: new Set() };
    function Probe() {
      box.current = deferred.useHiddenRecords();
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() => {
      root.render(createElement(Probe));
    });

    act(() => {
      snackbar.showSnackbar({ message: 'Запись «Кормление» добавлена', tone: 'success' });
      deferred.deleteWithUndo({ id: 'e9', path: '/events/e9', message: 'Запись удалена', onDeleted: () => {} });
    });

    expect(snackbar.getSnackbar()?.message).toBe('Запись удалена');
    expect(box.current.has('e9')).toBe(true);

    const bar = snackbar.getSnackbar();
    await act(async () => {
      await snackbar.runSnackbarAction(bar!.id);
    });
    expect(box.current.has('e9')).toBe(false);
    vi.useRealTimers();
  });

  it('dismisses stale transient snackbars when Register mounts', () => {
    vi.spyOn(authService, 'registrationStatus').mockResolvedValue({ open: true, mail_enabled: true });
    showSnackbar({ message: 'Аккаунт удалён', tone: 'success' });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: '/register', element: <Register /> }], { initialEntries: ['/register'] });

    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(getSnackbar()).toBeNull();
  });

  it('blocks protected data prefetch while signing out or deleting the account', () => {
    expect(canPrefetchAuthData(false, true, true)).toBe(true);
    beginSignOut();
    expect(canPrefetchAuthData(false, true, true)).toBe(false);
    resetSessionExpired();
    expect(canPrefetchAuthData(false, true, true)).toBe(true);
  });

  it('gives «Добавить возраст и породу» a 44px minimum height in PetSummaryCard', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PetSummaryCard pet={{ _id: 'p1', name: 'Пиксель', species: 'cat', current_user_is_owner: true }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const btn = [...document.querySelectorAll('button.touch-target')].find((el) =>
      el.textContent?.includes('Добавить возраст и породу'),
    ) as HTMLButtonElement | undefined;
    expect(btn).toBeTruthy();
    expect(btn?.style.minHeight).toBe('var(--touch-min)');
  });

  it('sets 44px height on DatePickerField actions, unclipped menu button, and 14px overdue banner', () => {
    const dpCss = readFileSync(resolve(__dirname, '../../src/components/DatePickerField.css'), 'utf8');
    expect(dpCss).toContain('--md-text-button-container-height: 44px;');
    expect(dpCss).toContain('--md-filled-tonal-button-container-height: 44px;');

    const globals = readFileSync(resolve(__dirname, '../../src/styles/globals.css'), 'utf8');
    const menuRule = globals.indexOf('.flat-list .swipeable-row--menu-visible .swipeable-row__menu {');
    expect(globals.slice(menuRule, menuRule + 120)).toContain('right: 0;');
    const bannerRule = globals.indexOf('.feed-overdue-banner {');
    expect(globals.slice(bannerRule, bannerRule + 400)).toContain('font-size: var(--text-sm);');
  });
});
