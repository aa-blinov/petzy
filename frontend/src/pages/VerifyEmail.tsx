import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { authService } from '../services/auth.service';
import { AuthShell } from '../components/AuthShell';
import { MdButton, MdCircularProgress } from '../components/md';

type State = 'checking' | 'done' | 'dead' | 'spent' | 'taken' | 'failed' | 'refused';

/** The link from «Petzy: подтвердите почту». Works without being signed
 *  in: the letter may be opened on another device. */
export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  // A link with nothing in it was never a link: saying «устарела» about it
  // sends a person looking for a letter that was never opened.
  const [state, setState] = useState<State>(token ? 'checking' : 'spent');
  const once = useRef(false);

  // What the link says once the server has looked at it.
const ask = useCallback(
    () =>
      authService.verifyEmail(token).then(
        () => 'done' as State,
        (err) => {
          const status = isAxiosError(err) ? err.response?.status : undefined;
          if (status === 429) return 'refused' as State;
          const code = isAxiosError<{ code?: string }>(err) ? err.response?.data?.code : undefined;
          return code === 'account_link_invalid' ? 'dead' : code === 'account_email_taken' ? 'taken' : 'failed';
        },
      ),
    [token],
  );

  useEffect(() => {
    // Once on its own: the token is spent on the first try (StrictMode runs effects twice).
    if (!token || once.current) return;
    once.current = true;
    void ask().then(setState);
  }, [ask, token]);

  const retry = () => {
    once.current = true;
    setState('checking');
    void ask().then(setState);
  };

  const text: Record<State, string> = {
    checking: 'Подтверждаем почту…',
    done: 'Почта подтверждена. Если забудете пароль, ссылка для нового придёт на неё',
    // How long the link lives is said with the reason it failed, so a person
    // who opens the letter tomorrow understands why it worked today and
    // doesn't today.
    dead: 'Ссылка устарела или уже использована. Она работает сутки. Отправить новое письмо можно в Настройках, в разделе «Почта»',
    spent: 'В ссылке нет кода подтверждения. Откройте её из письма целиком, а не из переписки, или отправьте письмо ещё раз в Настройках, в разделе «Почта»',
    taken: 'Эта почта уже подтверждена в другом аккаунте Petzy. Укажите другую в Настройках',
    failed: 'Не удалось подтвердить почту. Проверьте соединение и попробуйте ещё раз',
    // The server allows thirty confirmations an hour. That is not a dead
    // connection, and saying so sends the person to switch off Wi-Fi for
    // nothing.
    refused: 'Слишком много попыток подтверждения с этого адреса. Попробуйте позже',
  };

  // The words name the way out, so each state offers it: the letter is often opened on a device
  // that has no session, and a single link to `/` lands such a person on the sign-in screen
  // instead of the settings section the sentence told them about.
  const links: Record<State, { to: string; label: string }[]> = {
    checking: [],
    done: [
      { to: '/', label: 'Открыть Petzy' },
      // The address was just confirmed: the section that shows it, and the
      // one place a letter can be asked for again, is one tap away instead of
      // a hunt through the settings.
      { to: '/settings/email', label: 'Настройки, Почта' },
    ],
    dead: [
      { to: '/', label: 'Открыть Petzy' },
      { to: '/settings/email', label: 'Настройки, Почта' },
      { to: '/login', label: 'Войти' },
    ],
    spent: [
      { to: '/', label: 'Открыть Petzy' },
      { to: '/settings/email', label: 'Настройки, Почта' },
      { to: '/login', label: 'Войти' },
    ],
    taken: [
      { to: '/', label: 'Открыть Petzy' },
      { to: '/settings/email', label: 'Настройки, Почта' },
      { to: '/login', label: 'Войти' },
    ],
    failed: [{ to: '/', label: 'Открыть Petzy' }],
    refused: [{ to: '/', label: 'Открыть Petzy' }],
  };

  const linkStyle = { color: 'var(--app-accent-deep)', fontWeight: 500 };

  const hasFooter = state !== 'checking' && (state === 'failed' || links[state].length > 0);

  return (
    <AuthShell
      title="Подтверждение почты"
      footer={
        hasFooter ? (
          <>
            {state === 'failed' && (
              <MdButton variant="outlined" block size="large" onClick={retry}>
                Повторить
              </MdButton>
            )}
            {links[state].length > 0 && (
              <div style={{ display: 'grid', gap: 'var(--spacing-sm)', textAlign: 'center' }}>
                {links[state].map(({ to, label }) => (
                  <Link key={to} to={to} className="tap-link" style={linkStyle}>
                    {label}
                  </Link>
                ))}
              </div>
            )}
          </>
        ) : undefined
      }
    >
      <div style={{ textAlign: 'center' }}>
        {state === 'checking' && (
          <MdCircularProgress
            indeterminate
            aria-hidden="true"
            style={{
              margin: '0 auto var(--spacing-md)',
              display: 'block',
              '--md-circular-progress-size': '32px',
              '--md-circular-progress-active-indicator-color': 'var(--app-primary-fill)',
            } as CSSProperties}
          />
        )}
        <p style={{ margin: 0, lineHeight: 1.5, color: 'var(--app-text-primary)' }} role="status">
          {text[state]}
        </p>
      </div>
    </AuthShell>
  );
}
