import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OAuthAuthorize } from '../../src/pages/OAuthAuthorize';
import { AssistantAccess } from '../../src/pages/AssistantAccess';
import { oauthService } from '../../src/services/oauth.service';
import { personalTokenService, TOKEN_SCOPES } from '../../src/services/personalTokens.service';

vi.mock('../../src/services/oauth.service', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/oauth.service')>('../../src/services/oauth.service');
  return {
    ...actual,
    oauthService: {
      inspectAuthorize: vi.fn(),
      decideAuthorize: vi.fn(),
      listGrants: vi.fn(),
      revokeGrant: vi.fn(),
      removeGrant: vi.fn(),
    },
  };
});

vi.mock('../../src/services/personalTokens.service', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/personalTokens.service')>(
    '../../src/services/personalTokens.service',
  );
  return {
    ...actual,
    personalTokenService: {
      create: vi.fn(),
      list: vi.fn(),
      revoke: vi.fn(),
      remove: vi.fn(),
    },
  };
});

function renderWithQuery(ui: React.ReactElement, initialEntry = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/oauth/authorize" element={ui} />
          <Route path="/settings/assistants" element={ui} />
          <Route path="/" element={<div>Главная</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('OAuthAuthorize', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows client name, requested scopes, quick buttons, and approves with selected scopes', async () => {
    vi.mocked(oauthService.inspectAuthorize).mockResolvedValue({
      client_id: 'ptz_cid_1',
      client_name: 'Claude Code',
      redirect_uri: 'http://127.0.0.1:43210/callback',
      redirect_host: '127.0.0.1:43210',
      requested_scopes: ['pets:read', 'medical:read'],
      offline_access: true,
      resource: 'http://localhost:3001/mcp',
      username: 'demo',
    });
    vi.mocked(oauthService.decideAuthorize).mockResolvedValue({
      redirect_to: 'http://127.0.0.1:43210/callback?code=ptz_code_1&state=s1',
    });
    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign: assignSpy },
    });

    const query =
      '?client_id=ptz_cid_1&redirect_uri=http%3A%2F%2F127.0.0.1%3A43210%2Fcallback&response_type=code&code_challenge=abc&code_challenge_method=S256&state=s1';
    renderWithQuery(<OAuthAuthorize />, `/oauth/authorize${query}`);

    expect(await screen.findByText('Claude Code')).toBeTruthy();
    expect(screen.getByText('Аккаунт: demo')).toBeTruthy();
    expect(screen.getByText('Сможет автоматически обновлять доступ')).toBeTruthy();

    fireEvent.click(screen.getByText('Выбрать все'));
    fireEvent.click(screen.getByText('Разрешить доступ'));

    await waitFor(() => {
      expect(oauthService.decideAuthorize).toHaveBeenCalledWith(
        expect.objectContaining({
          decision: 'approve',
          scopes: [...TOKEN_SCOPES],
        }),
      );
      expect(assignSpy).toHaveBeenCalledWith('http://127.0.0.1:43210/callback?code=ptz_code_1&state=s1');
    });
  });

  it('sends deny decision and supports read-only selection', async () => {
    vi.mocked(oauthService.inspectAuthorize).mockResolvedValue({
      client_id: 'ptz_cid_1',
      client_name: 'Cursor',
      redirect_uri: 'http://127.0.0.1:43210/callback',
      redirect_host: '127.0.0.1:43210',
      requested_scopes: [...TOKEN_SCOPES],
      offline_access: false,
      resource: 'http://localhost:3001/mcp',
      username: 'demo',
    });
    vi.mocked(oauthService.decideAuthorize).mockResolvedValue({
      redirect_to: 'http://127.0.0.1:43210/callback?error=access_denied',
    });
    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign: assignSpy },
    });

    renderWithQuery(<OAuthAuthorize />, '/oauth/authorize?client_id=ptz_cid_1');
    await screen.findByText('Cursor');
    fireEvent.click(screen.getByText('Только чтение'));
    fireEvent.click(screen.getByText('Отклонить'));

    await waitFor(() => {
      expect(oauthService.decideAuthorize).toHaveBeenCalledWith(expect.objectContaining({ decision: 'deny' }));
      expect(assignSpy).toHaveBeenCalledWith('http://127.0.0.1:43210/callback?error=access_denied');
    });
  });

  it('shows error without redirect when authorize request is invalid', async () => {
    vi.mocked(oauthService.inspectAuthorize).mockRejectedValue({
      isAxiosError: true,
      response: { data: { error: 'Неизвестный клиент' } },
    });

    renderWithQuery(<OAuthAuthorize />, '/oauth/authorize?client_id=bad');
    expect(await screen.findByText('Не удалось подключить')).toBeTruthy();
    expect(screen.getByText('На главную')).toBeTruthy();
  });
});

describe('AssistantAccess', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders both OAuth grants and personal tokens', async () => {
    vi.mocked(oauthService.listGrants).mockResolvedValue([
      {
        id: 'g1',
        client_id: 'ptz_cid_1',
        client_name: 'Claude Desktop',
        scopes: ['pets:read', 'medical:read'],
        created_at: '2026-10-01T10:00:00Z',
        last_used_at: null,
        revoked_at: null,
      },
    ]);
    vi.mocked(personalTokenService.list).mockResolvedValue([
      {
        id: 't1',
        name: 'Скрипт веса',
        scopes: ['pets:read', 'events:write'],
        prefix: 'ptz_abcd',
        created_at: '2026-10-01T10:00:00Z',
        expires_at: '2099-10-01T10:00:00Z',
        last_used_at: null,
        revoked_at: null,
      },
    ]);

    renderWithQuery(<AssistantAccess />, '/settings/assistants');
    expect(await screen.findByText('Подключённые ассистенты')).toBeTruthy();
    expect(screen.getByText('Claude Desktop')).toBeTruthy();
    expect(screen.getByText('Личные токены')).toBeTruthy();
    expect(screen.getByText('Скрипт веса')).toBeTruthy();
  });
});
