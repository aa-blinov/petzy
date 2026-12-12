import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { authService } from '../services/auth.service';

/**
 * The sign-in and sign-up forms share two things: the server's password
 * rules, checked here so a mistake shows under the field rather than after a
 * round trip, and the wait a rate limit puts on the submit button.
 */

/** The error code web/auth.py `password_problem` would answer with, as words
 *  for the field. An empty password isn't a mistake yet, so nothing is said
 *  about it. The list of the most guessed passwords stays on the server and
 *  is asked about separately (useCommonPassword): it is a dictionary, not a
 *  rule, and the server's refusal remains even when the ask fails. */
export function passwordProblem(password: string, username = ''): string | null {
  if (!password) return null;
  if (password.length < 8) return 'Не короче 8 символов';
  // bcrypt hashes the first 72 bytes only, the rest is silently cut off. The bound is in
  // bytes and stays that way for the check; what the person is told is the server's own
  // wording, because "72 байта" is a fact about the hash, not about a password they chose.
  if (new TextEncoder().encode(password).length > 72) return 'Пароль слишком длинный';
  if (username && password.toLowerCase() === username.toLowerCase()) {
    return 'Пароль не должен совпадать с логином';
  }
  if (new Set(password).size < 3) return 'Нужно хотя бы три разных символа';
  return null;
}

/** What the field says when the server keeps the password in its list of the
 *  most guessed ones. The list never comes to the screen, only this. */
export const COMMON_PASSWORD_NOTE = 'Это один из самых частых паролей, придумайте другой';

/** How long the typing has to pause before the server is asked about the
 *  password: long enough not to go out on every letter, short enough to
 *  answer while the person is still at the field. */
const COMMON_CHECK_AFTER_MS = 600;

/** The last value of `value`, once it has stopped changing. */
function useSettled(value: string, delay: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** Whether the server keeps this password among the most guessed ones (POST
 *  /api/auth/password/common). Asked only once the typed password passes the
 *  local rules (`ruleError` null) and the typing pauses; a failed ask says
 *  nothing, because the server still refuses the password on submit. Every
 *  form that sets a password asks: registration, a reset link, a change in
 *  Settings and the admin's account form. */
export function useCommonPassword(password: string, ruleError: string | null): boolean {
  const settledPassword = useSettled(password, COMMON_CHECK_AFTER_MS);
  const commonCheck = useQuery({
    queryKey: ['common-password', settledPassword],
    queryFn: () => authService.isCommonPassword(settledPassword),
    enabled: settledPassword === password && !!password && !ruleError,
    staleTime: Infinity,
    retry: false,
  });
  return commonCheck.data === true;
}

/** How long the server asked to wait after a 429 (web/app.py puts it in the
 *  body as `retry_after`); 0 for anything else. */
export function retryAfterSeconds(err: unknown): number {
  if (!isAxiosError<{ retry_after?: number }>(err) || err.response?.status !== 429) return 0;
  const seconds = Number(err.response?.data?.retry_after);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

/** The wait the server asked for, counted down, so a form can say it instead
 *  of letting a person spend the next attempts on the same refused button.
 *  `lock(err)` takes the failed request and reports whether it locked. */
export function useRetryLock() {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!until) return;
    const tick = () => {
      const rest = Math.max(0, Math.ceil(until - Date.now() / 1000));
      setLeft(rest);
      if (rest === 0) setUntil(0);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until]);

  return {
    /** Seconds still to wait, 0 when the form is open. */
    left,
    lock: (err: unknown) => {
      const seconds = retryAfterSeconds(err);
      if (seconds) setUntil(Date.now() / 1000 + seconds);
      return seconds;
    },
  };
}

/** What a locked form says instead of a button that would be refused. */
export function retryNote(left: number): string | null {
  if (left <= 0) return null;
  return `Слишком много попыток с этого адреса. Повторите через ${left} с`;
}
