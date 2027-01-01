import api from './api';

/** The areas a personal access token or OAuth 2.1 connection can hold: the ones web/security.py accepts. */
export const TOKEN_SCOPES = [
  'pets:read',
  'pets:write',
  'history:read',
  'events:write',
  'medications:read',
  'medications:write',
  'medical:read',
  'medical:write',
  'documents:read',
  'documents:write',
] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

export const READ_ONLY_SCOPES: TokenScope[] = TOKEN_SCOPES.filter((scope) => scope.endsWith(':read'));

/** What each area lets a token do, as the form, consent screen, list, and MCP errors say it. */
export const SCOPE_LABELS: Record<TokenScope, string> = {
  'pets:read': 'Читать питомцев',
  'pets:write': 'Управлять питомцами и типами записей',
  'history:read': 'Читать ленту и историю',
  'events:write': 'Управлять записями в ленте',
  'medications:read': 'Читать лекарства и расписание',
  'medications:write': 'Управлять лекарствами и приёмами',
  'medical:read': 'Читать медкарту',
  'medical:write': 'Управлять медкартой и ссылками',
  'documents:read': 'Читать документы',
  'documents:write': 'Управлять документами',
};

/** The lengths a token can be made for, in days (web/personal_tokens.py takes 1 to 365). */
export const TOKEN_DAYS = [30, 90, 365] as const;

export interface PersonalToken {
  id: string;
  name: string;
  scopes: TokenScope[];
  /** The first characters of the token: the way to tell it apart in the list. */
  prefix: string;
  created_at: string;
  expires_at: string;
  /** Empty until the token is used for the first time. */
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface CreatedToken {
  id: string;
  name: string;
  scopes: TokenScope[];
  expires_at: string;
  prefix: string;
  /** The secret: shown once, the server keeps only its hash. */
  token: string;
}

export const PERSONAL_TOKENS_KEY = ['personal-tokens'] as const;

export const personalTokenService = {
  async create(body: { name: string; scopes: TokenScope[]; expires_in_days: number }): Promise<CreatedToken> {
    const response = await api.post<CreatedToken>('/me/tokens', body);
    return response.data;
  },
  async list(): Promise<PersonalToken[]> {
    const response = await api.get<{ tokens: PersonalToken[] }>('/me/tokens');
    return response.data.tokens;
  },
  async revoke(id: string): Promise<void> {
    await api.delete(`/me/tokens/${id}`);
  },
  /**
   * Takes a token out of the list for good. A token not revoked yet (working or ended) is revoked by the first call, and
   * the second takes its record out; a revoked one goes on the first call.
   */
  async remove(token: PersonalToken): Promise<void> {
    if (token.revoked_at === null) await api.delete(`/me/tokens/${token.id}`);
    await api.delete(`/me/tokens/${token.id}`);
  },
};

/** Whether a token still opens the API: not revoked, and not yet at its end. */
export const isWorking = (token: PersonalToken, now: number = Date.now()): boolean =>
  token.revoked_at === null && new Date(token.expires_at).getTime() > now;

/** A moment as the Russian reader writes it: 05.10.2026, 18:16. */
export const formatTokenTime = (iso: string): string =>
  new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
