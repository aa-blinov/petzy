// @vitest-environment jsdom
import { transferableAbortController } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProtectedRoute } from '../../src/components/ProtectedRoute';
import { AuthShell } from '../../src/components/AuthShell';
import { MedicalShareSheet } from '../../src/components/MedicalShareSheet';
import { PetSummaryCard } from '../../src/components/PetSummaryCard';
import { useUnsavedChangesGuard } from '../../src/hooks/useUnsavedChangesGuard';
import { medicalShareService } from '../../src/services/medicalShare.service';
import { announce, clearAnnouncements } from '../../src/utils/announce';
import { closeSnackbar, dismissTransientSnackbar, getSnackbar, showSnackbar } from '../../src/utils/snackbar';

class NodeAbortController {
  #inner = transferableAbortController();
  get signal() {
    return this.#inner.signal;
  }
  abort(reason?: unknown) {
    this.#inner.abort(reason);
  }
}
globalThis.AbortController = NodeAbortController as unknown as typeof AbortController;

vi.mock('../../src/hooks/useSession', () => ({
  useSession: () => ({ isAuthenticated: false, isFetching: false, probeError: null, retryProbe: vi.fn() }),
  canPrefetchAuthData: () => false,
}));

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ username: 'marina' }),
}));

describe('UX Round 9 regression fixes', () => {
  beforeEach(() => {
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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('redirects cold protected deep-links to /login with stable location state', async () => {
    function LoginProbe() {
      const location = useLocation();
      return <div data-testid="login-probe">{JSON.stringify(location.state)}</div>;
    }

    const router = createMemoryRouter(
      [
        {
          path: '/medications',
          element: (
            <ProtectedRoute>
              <div>Secret</div>
            </ProtectedRoute>
          ),
        },
        { path: '/login', element: <LoginProbe /> },
      ],
      { initialEntries: ['/medications'] },
    );

    render(<RouterProvider router={router} />);
    expect((await screen.findByTestId('login-probe')).textContent).toBe('{"from":"/medications"}');
  });

  it('clears screen-reader live regions when dismissing a passive snackbar', () => {
    announce('Аккаунт удалён', 'polite');
    const region = document.querySelector('[role="status"]');
    expect(region?.textContent).toBe('Аккаунт удалён');

    showSnackbar({ message: 'Аккаунт удалён', tone: 'success' });
    dismissTransientSnackbar();
    expect(getSnackbar()).toBeNull();
    expect(region?.textContent).toBe('');
  });

  it('adds breathing room above the AuthShell privacy link so hitboxes do not overlap', () => {
    render(
      <MemoryRouter>
        <AuthShell title="Вход" footer={<button type="button">Создать аккаунт</button>}>
          <div>form</div>
        </AuthShell>
      </MemoryRouter>,
    );

    const p = screen.getByText('Политика конфиденциальности').closest('p');
    expect(p?.style.margin).toBe('var(--spacing-lg) 0 0');
    expect(p?.style.paddingTop).toBe('var(--spacing-2xs)');
  });

  it('hides the duplicate share list row for the newly created link in MedicalShareSheet', async () => {
    vi.spyOn(medicalShareService, 'list').mockResolvedValue([
      {
        id: 's1',
        expires_at: '2027-01-09T12:00:00Z',
        created_at: '2027-01-02T12:00:00Z',
        username: 'marina',
        include_documents: false,
      },
    ]);
    vi.spyOn(medicalShareService, 'create').mockResolvedValue({
      path: '/share/medical/token-123',
      share: {
        id: 's1',
        expires_at: '2027-01-09T12:00:00Z',
        created_at: '2027-01-02T12:00:00Z',
        username: 'marina',
        include_documents: false,
      },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <MedicalShareSheet visible petId="pet1" petName="Рекс" onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByText('Создать ссылку'));
    expect(await screen.findByText('Отозвать ссылку')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Действующие ссылки' })).toBeNull();
  });

  it('emphasizes the safe «Остаться» action with tonal variant in useUnsavedChangesGuard', async () => {
    function DirtyPage() {
      const { dialog } = useUnsavedChangesGuard(true);
      return (
        <div>
          <button type="button" onClick={() => void router.navigate('/other')}>
            Leave
          </button>
          {dialog}
        </div>
      );
    }

    const router = createMemoryRouter(
      [
        { path: '/form', element: <DirtyPage /> },
        { path: '/other', element: <div>Other</div> },
      ],
      { initialEntries: ['/form'] },
    );

    render(<RouterProvider router={router} />);
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    const stayBtn = await screen.findByText('Остаться');
    expect(stayBtn.closest('md-filled-tonal-button')).toBeTruthy();
  });

  it('moves pet-summary__meta font-size to CSS so 320px breakpoint takes effect', () => {
    render(
      <MemoryRouter>
        <PetSummaryCard
          pet={{
            _id: 'p1',
            name: 'Мурзик',
            species: 'cat',
            breed: 'британская короткошёрстная',
            gender: 'male',
          }}
        />
      </MemoryRouter>,
    );

    const meta = document.querySelector('.pet-summary__meta') as HTMLElement | null;
    expect(meta).toBeTruthy();
    expect(meta?.style.fontSize).toBe('');
  });
});
