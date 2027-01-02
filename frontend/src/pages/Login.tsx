import { useState } from 'react';
import { showToast } from '../utils/toast';
import { returnPath } from '../utils/returnTo';
import { resumePetFor } from '../utils/sessionDraft';
import { getApiErrorMessage } from '../utils/apiError';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { MdButton, MdForm, MdFormItem, MdInput } from '../components/md';
import { isAxiosError } from 'axios';
import { AuthShell } from '../components/AuthShell';
import { dismissTransientSnackbar } from '../utils/snackbar';
import { FieldError } from '../components/FieldError';
import { retryNote, useRetryLock } from '../utils/authForms';

export function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // useSession() forces isAuthenticated to false on this page (the login
  // screen must not fire the authenticated session probe), so it can't
  // tell us whether the visitor is actually already signed in. `username`
  // is the one signal still available here: with the probe disabled it
  // falls back to the last-known-signed-in name kept in localStorage — set
  // on login, cleared on logout or a real 401. A bookmark or the back
  // button landing here with that name still present means the httpOnly
  // cookies are very likely still good, so send them straight to the
  // dashboard instead of making them look at (and possibly resubmit) the
  // login form. If the cookies actually did expire, ProtectedRoute's own
  // probe on "/" finds out and bounces back here — this is an optimistic
  // redirect, not a claim that the session is confirmed valid.
  const { login, username: storedUsername } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const target = returnPath(location.state);
  // A 429 locks the form for as long as the server says: the button is
  // closed rather than counting a refusal nobody can see.
  const { left: retryLeft, lock: lockAfterRefusal } = useRetryLock();
  const locked = retryLeft > 0;
  const retryText = retryNote(retryLeft);

  if (storedUsername) {
    return <Navigate to={target} replace />;
  }

  // An empty field is said under the field, not in a toast that is gone by
  // the time the eye goes back to the form (the rule on the sign-up and the
  // reset screens).
  const usernameError = username.trim() ? null : 'Введите логин';
  const passwordError = password ? null : 'Введите пароль';

  const handleSubmit = async () => {
    setSubmitted(true);
    if (usernameError || passwordError) return;

    setIsLoading(true);
    try {
      // login() clears the query cache and releases the interceptor's
      // sign-out latch, so the protected pages mount against an empty
      // cache and re-probe the (now valid) session. The old 100 ms
      // sleep waited for cookies that the browser had already applied
      // when the response headers arrived.
      await login({ username: username.trim(), password });
      // The pet the person had chosen goes back, when they are returning to a screen that needs one
      // (a sign-in without a screen to return to is a plain one: nothing to resume).
      if (target !== '/') resumePetFor(username.trim());
      navigate(target, { replace: true });
    } catch (err) {
      let errorMessage = 'Не удалось войти. Проверьте соединение или логин и пароль';
      if (isAxiosError<{ error?: string; message?: string }>(err)) {
        const status = err.response?.status;
        const data = err.response?.data;
        if (status === 422) errorMessage = data?.error || data?.message || 'Проверьте введённые данные';
        else if (status === 401) errorMessage = data?.error || data?.message || 'Неверный логин или пароль';
        else if (status === 429) {
          lockAfterRefusal(err);
          errorMessage = data?.error || data?.message || 'Слишком много попыток. Попробуйте позже';
        }
        // The same words for the same trouble as everywhere in the app (utils/apiError.ts).
        else if (!err.response) errorMessage = getApiErrorMessage(err, errorMessage);
        else errorMessage = data?.error || data?.message || err.message || errorMessage;
      } else if (err instanceof Error && err.message) {
        errorMessage = err.message;
      }

      showToast.failure(errorMessage);
      console.error('Login error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title="Вход"
      subtitle="Дневник здоровья питомца: кормления, вес, лекарства и медкарта"
      footer={
        <>
          <MdButton
            block
            size="large"
            loading={isLoading}
            disabled={isLoading || locked}
            type="button"
            data-enter-submit
            onClick={() => void handleSubmit()}
          >
            {isLoading ? 'Входим…' : locked ? `Ещё ${retryLeft} с` : 'Войти'}
          </MdButton>
          {retryText && (
            <p role="status" style={{ margin: 0, fontSize: 'var(--text-xs)', lineHeight: 1.4, textAlign: 'center', color: 'var(--app-text-secondary)' }}>
              {retryText}
            </p>
          )}
          {/* Someone who has never used Petzy lands here first: the way
              in for them is a button, not small print under the form.
              Sign-up may be closed: /register says so itself, better
              than a button that silently isn't there. */}
          <MdButton
            block
            size="large"
            variant="outlined"
            type="button"
            disabled={isLoading}
            onClick={() => {
              dismissTransientSnackbar();
              navigate('/register');
            }}
          >
            Создать аккаунт
          </MdButton>
        </>
      }
    >
          {target !== '/' && (
            <p role="status" style={{ margin: '0 0 var(--spacing-md)', fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--app-text-secondary)' }}>
              Войдите, и вы вернётесь на тот же экран, где были
            </p>
          )}
          <MdForm
            layout="vertical"
            onFinish={handleSubmit}
          >
            <MdFormItem
              className="md-form-item--reserved-error"
              label={
                <span style={{ color: 'var(--app-text-primary)', fontWeight: 500 }}>
                  Логин
                </span>
              }
              name="username"
              description={submitted && usernameError ? <FieldError message={usernameError} /> : <span aria-hidden="true" />}
            >
              {/* An example, not an instruction: the error under the field already says «Введите логин», and
                  the two together read as the same sentence twice. The example also leaves the line a height,
                  so an empty field shows a caret instead of a gap. */}
              <MdInput
                placeholder="например, vera"
                value={username}
                onChange={(val) => setUsername(val)}
                disabled={isLoading}
                clearable
                autoComplete="username"
              />
            </MdFormItem>
            <MdFormItem
              className="md-form-item--reserved-error"
              label={
                <span style={{ color: 'var(--app-text-primary)', fontWeight: 500 }}>
                  Пароль
                </span>
              }
              name="password"
              description={submitted && passwordError ? <FieldError message={passwordError} /> : <span aria-hidden="true" />}
            >
              {/* No placeholder here: the label says «Пароль», and the error under the field says what to do. */}
              <MdInput
                type="password"
                placeholder={undefined}
                value={password}
                onChange={(val) => setPassword(val)}
                disabled={isLoading}
                clearable
                autoComplete="current-password"
              />
            </MdFormItem>
          </MdForm>
          <p style={{ margin: 'var(--spacing-sm) 0 0', fontSize: 'var(--text-sm)', textAlign: 'right' }}>
            <Link to="/forgot-password" className="tap-link" style={{ color: 'var(--app-accent-deep)', fontWeight: 500, textDecoration: 'none' }}>
              Забыли пароль?
            </Link>
          </p>
    </AuthShell>
  );
}
