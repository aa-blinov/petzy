import api from './api';

export interface LoginRequest {
  username: string;
  password: string;
}

/** The tokens themselves come only as httpOnly cookies. */
export interface LoginResponse {
  message: string;
}

export interface RefreshRequest {
  refresh_token: string;
}

export interface RefreshResponse {
  message: string;
  access_token: string;
}

export interface SessionResponse {
  username: string;
  is_admin: boolean;
}

export class SessionUnauthenticatedError extends Error {
  constructor() {
    super('unauthenticated');
    this.name = 'SessionUnauthenticatedError';
  }
}

export interface RegisterRequest {
  username: string;
  password: string;
  full_name: string;
  /** For password recovery; confirmed by a letter. Required while mail works. */
  email?: string;
  /** Consent to personal data processing (/consent); required. */
  privacy_consent: boolean;
}

export interface RegistrationStatus {
  open: boolean;
  /** Letters can be sent: recovery by email works. */
  mail_enabled: boolean;
}

export interface ForgotPasswordResult {
  /** The same words for every login, asked once or again, whether or not the account exists. */
  message: string;
}

export const authService = {
  /** Creates the account; the session cookies come with the answer. */
  async register(data: RegisterRequest): Promise<void> {
    await api.post('/auth/register', data);
  },

  async registrationStatus(): Promise<RegistrationStatus> {
    const response = await api.get<RegistrationStatus>('/auth/registration');
    return response.data;
  },

  /** The same answer, whether or not the account exists. */
  async forgotPassword(login: string): Promise<ForgotPasswordResult> {
    const response = await api.post<ForgotPasswordResult>('/auth/password/forgot', { login });
    return response.data;
  },

  /** Whether the letter's link still works, asked before the form is shown.
   *  Only reads the link: it stays usable afterwards. */
  async checkResetLink(token: string): Promise<boolean> {
    const response = await api.get<{ valid: boolean }>('/auth/password/reset/check', { params: { token } });
    return response.data.valid;
  },

  /** Whether the server keeps this password in its list of the most guessed
   *  ones. The list itself stays there: only the answer comes back. */
  async isCommonPassword(password: string): Promise<boolean> {
    const response = await api.post<{ common: boolean }>('/auth/password/common', { password });
    return response.data.common;
  },

  /** Sets the new password and signs in; returns the account's login. */
  async resetPassword(token: string, password: string): Promise<string> {
    const response = await api.post<{ username: string }>('/auth/password/reset', { token, password });
    return response.data.username;
  },

  async verifyEmail(token: string): Promise<void> {
    await api.post('/auth/email/verify', { token });
  },

  async login(credentials: LoginRequest): Promise<LoginResponse> {
    const response = await api.post<LoginResponse>('/auth/login', credentials);
    return response.data;
  },

  async getSession(): Promise<SessionResponse> {
    // Non-401 probe avoids red console errors on cold unauthenticated boot.
    // Throws SessionUnauthenticatedError when signed out so callers keep the same contract.
    const response = await api.get<{ authenticated: boolean; username?: string | null; is_admin?: boolean }>(
      '/auth/session-status',
    );
    if (response.data.authenticated && response.data.username) {
      return {
        username: response.data.username,
        is_admin: Boolean(response.data.is_admin),
      };
    }
    throw new SessionUnauthenticatedError();
  },

  async refresh(refreshToken: string): Promise<RefreshResponse> {
    const response = await api.post<RefreshResponse>('/auth/refresh', { refresh_token: refreshToken });
    return response.data;
  },

  async logout(options: { everywhere?: boolean; pushEndpoint?: string } = {}): Promise<void> {
    // Tell the backend to invalidate the refresh_token row in
    // MongoDB and clear the httpOnly cookies. Without this call the
    // tokens remain valid until the TTL expires — a security issue
    // (stolen cookies stay usable after "logout") and a UX issue (a
    // re-login right after logout can re-use the old refresh_token).
    // Without `everywhere` the backend ends this device's sign-in only; with it, every device's.
    // `pushEndpoint` names this browser's reminders subscription: the server drops that row with the sign-in, even when the
    // browser could not be taken off push in time.
    const body = {
      ...(options.everywhere ? { everywhere: true } : {}),
      ...(options.pushEndpoint ? { push_endpoint: options.pushEndpoint } : {}),
    };
    await api.post('/auth/logout', Object.keys(body).length ? body : undefined, { timeout: 5_000 });
  }
};
