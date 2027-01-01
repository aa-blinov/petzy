import api from './api';
import type { TokenScope } from './personalTokens.service';

export interface OAuthAuthorizeInfo {
  client_id: string;
  client_name: string;
  redirect_uri: string;
  redirect_host: string;
  requested_scopes: TokenScope[];
  offline_access: boolean;
  resource: string;
  username: string;
}

export interface OAuthAuthorizeDecision {
  client_id: string;
  redirect_uri: string;
  response_type?: string;
  code_challenge: string;
  code_challenge_method: string;
  resource?: string;
  scope?: string;
  state?: string;
  decision: 'approve' | 'deny';
  scopes?: TokenScope[];
}

export interface OAuthGrant {
  id: string;
  client_id: string;
  client_name: string;
  scopes: TokenScope[];
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export const OAUTH_GRANTS_KEY = ['oauth-grants'] as const;

export const oauthService = {
  async inspectAuthorize(search: string): Promise<OAuthAuthorizeInfo> {
    const query = search.startsWith('?') ? search : `?${search}`;
    const response = await api.get<OAuthAuthorizeInfo>(`/oauth/authorize${query}`);
    return response.data;
  },
  async decideAuthorize(body: OAuthAuthorizeDecision): Promise<{ redirect_to: string }> {
    const response = await api.post<{ redirect_to: string }>('/oauth/authorize', body);
    return response.data;
  },
  async listGrants(): Promise<OAuthGrant[]> {
    const response = await api.get<{ grants: OAuthGrant[] }>('/me/oauth/grants');
    return response.data.grants;
  },
  async revokeGrant(id: string): Promise<void> {
    await api.delete(`/me/oauth/grants/${id}`);
  },
  async removeGrant(grant: OAuthGrant): Promise<void> {
    if (grant.revoked_at === null) await api.delete(`/me/oauth/grants/${grant.id}`);
    await api.delete(`/me/oauth/grants/${grant.id}`);
  },
};
