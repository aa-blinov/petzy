// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Register } from '../../src/pages/Register';

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ register: vi.fn(), username: null }),
}));

vi.mock('../../src/hooks/useUnsavedChangesGuard', () => ({
  useUnsavedChangesGuard: () => ({ dialog: null, release: vi.fn() }),
}));

vi.mock('../../src/services/auth.service', () => ({
  authService: {
    registrationStatus: vi.fn().mockResolvedValue({ open: true, mail_enabled: true }),
    checkCommonPassword: vi.fn().mockResolvedValue(false),
  },
}));

describe('Register empty password validation', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows errors for empty password and repeat fields on submit', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Register />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const submit = await screen.findByText('Создать аккаунт');
    await waitFor(() => {
      expect(submit.hasAttribute('disabled')).toBe(false);
    });
    fireEvent.click(submit);

    expect(await screen.findByText('Придумайте пароль')).toBeTruthy();
    expect(screen.getByText('Повторите пароль')).toBeTruthy();
  });
});
