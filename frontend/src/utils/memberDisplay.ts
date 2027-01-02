/** Returns the trimmed display name for a member when known, otherwise falls back to login. */
export function memberDisplayName(
  username: string | null | undefined,
  memberNames?: Record<string, string> | null,
): string {
  const login = (username ?? '').trim();
  if (!login) return '';
  const display = memberNames?.[login]?.trim();
  return display || login;
}

/** Formats a person as «Имя (логин)» when the display name differs from the login. */
export function memberLabelWithLogin(username: string, fullName?: string | null): string {
  const login = username.trim();
  const name = fullName?.trim();
  if (name && name !== login) return `${name} (${login})`;
  return login;
}

/** Returns «Вы» for the current signed-in user, otherwise the member's display name or login. */
export function actorLabel(
  username: string | null | undefined,
  currentUsername: string | null | undefined,
  memberNames?: Record<string, string> | null,
): string {
  const login = (username ?? '').trim();
  if (!login) return '';
  if (currentUsername && login === currentUsername) return 'Вы';
  return memberDisplayName(login, memberNames);
}
