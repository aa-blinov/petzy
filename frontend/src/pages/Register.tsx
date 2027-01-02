import { useLayoutEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MdButton, MdCheckboxField, MdForm, MdFormItem, MdInput } from '../components/md';
import { useAuth } from '../hooks/useAuth';
import { authService } from '../services/auth.service';
import { AuthShell } from '../components/AuthShell';
import { dismissTransientSnackbar } from '../utils/snackbar';
import { showToast } from '../utils/toast';
import { getApiErrorMessage } from '../utils/apiError';
import { FieldError } from '../components/FieldError';
import { useTouched } from '../hooks/useTouched';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { COMMON_PASSWORD_NOTE, passwordProblem, useCommonPassword } from '../utils/authForms';

/** The server's own rule (web/auth.py USERNAME_RE), checked here first so
 *  the mistake shows under the field rather than after a round trip. */
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

const labelStyle = { color: 'var(--app-text-primary)', fontWeight: 500 } as const;
const legalLinkStyle = { color: 'var(--app-accent-deep)', fontWeight: 500, fontSize: 'var(--text-sm)', display: 'inline-flex', alignItems: 'center', minHeight: 'var(--touch-min)' } as const;
const hintStyle = { fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)', lineHeight: 1.4 } as const;

export function Register() {
  const { register, username: storedUsername } = useAuth();
  const navigate = useNavigate();
  useLayoutEffect(() => {
    dismissTransientSnackbar();
  }, []);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const { touch, shows } = useTouched(submitted);
  const [isLoading, setIsLoading] = useState(false);
  // Five typed fields are five words of effort, and leaving the screen used
  // to throw them away without a word, unlike every other form here.
  const { dialog: leaveDialog, release: releaseLeave } = useUnsavedChangesGuard(
    !!username || !!fullName || !!email || !!password || !!repeat,
  );

  const status = useQuery({ queryKey: ['registration-status'], queryFn: () => authService.registrationStatus() });
  const passwordRuleError = passwordProblem(password, username);
  const commonPassword = useCommonPassword(password, passwordRuleError);
  // Whether an address is asked for is the server's word, but it can't be
  // known for a moment: sending before it arrives meant a form with no mail
  // field answered 422. The field shows right away and goes only if the
  // server says letters are off; until the answer comes the form waits.
  const statusKnown = status.isSuccess;
  const askEmail = status.data?.mail_enabled !== false;

  // Already signed in on this device (see Login for the same check).
  if (storedUsername) return <Navigate to="/" replace />;

  const usernameError =
    username.length === 0
      ? 'Придумайте логин'
      : !USERNAME_RE.test(username)
        ? 'От 3 до 30 символов: латинские буквы, цифры, точка, дефис или подчёркивание, начиная с буквы или цифры'
        : null;
  const nameError = fullName.trim() ? null : 'Напишите имя';
  const emailError = !askEmail
    ? null
    : !email.trim()
      ? 'Укажите почту'
      : !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.trim())
        ? 'Проверьте адрес почты'
        : null;
  const passwordError =
    password.length === 0
      ? 'Придумайте пароль'
      : commonPassword
        ? COMMON_PASSWORD_NOTE
        : passwordRuleError;
  const repeatError =
    repeat.length === 0
      ? 'Повторите пароль'
      : repeat !== password
        ? 'Пароли не совпадают'
        : null;
  const consentError = consent ? null : 'Без согласия аккаунт не создать';

  const handleSubmit = async () => {
    setSubmitted(true);
    if (usernameError || nameError || emailError || passwordError || repeatError || consentError) return;
    if (!statusKnown) return;
    setIsLoading(true);
    try {
      await register({
        username,
        password,
        full_name: fullName.trim(),
        email: askEmail ? email.trim() : undefined,
        privacy_consent: consent,
      });
      // A new account has no pets yet: the feed sends it to an invitation
      // waiting for it, or to onboarding. The account exists now, so the
      // way out no longer asks.
      releaseLeave();
      navigate('/', { replace: true });
    } catch (err) {
      showToast.failure(getApiErrorMessage(err, 'Не удалось создать аккаунт. Проверьте соединение'));
    } finally {
      setIsLoading(false);
    }
  };

  if (status.data?.open === false) {
    return (
      <AuthShell title="Новый аккаунт">
        <p style={{ margin: 0, textAlign: 'center', color: 'var(--app-text-primary)', lineHeight: 1.5 }}>
          Регистрация сейчас закрыта. Попросите администратора Petzy создать вам аккаунт
        </p>
        <div style={{ textAlign: 'center', marginTop: 'var(--spacing-lg)' }}>
          <Link to="/login" className="tap-link" style={{ color: 'var(--app-accent-deep)', fontWeight: 500 }}>
            Войти
          </Link>
        </div>
      </AuthShell>
    );
  }

  /** Under the field: the rule's error once a submit was tried, else the hint. */
  const below = (name: string, error: string | null, hint?: string) =>
    shows(name) && error ? <FieldError message={error} /> : hint ? <span style={hintStyle}>{hint}</span> : undefined;

  return (
    <AuthShell
      title="Новый аккаунт"
      subtitle="Дневник здоровья питомца: кормления, вес, лекарства и медкарта"
      align="top"
      hidePrivacyLink
      footer={
        <>
          <MdButton
            block
            size="large"
            loading={isLoading}
            disabled={isLoading || !statusKnown || status.isError}
            type="button"
            data-enter-submit
            onClick={() => void handleSubmit()}
          >
            Создать аккаунт
          </MdButton>
          {status.isError && (
            <MdButton
              block
              size="large"
              variant="outlined"
              type="button"
              disabled={isLoading}
              onClick={() => {
                void status.refetch();
              }}
            >
              Повторить
            </MdButton>
          )}
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', textAlign: 'center', color: 'var(--app-text-secondary)' }}>
            Уже есть аккаунт?{' '}
            <Link to="/login" className="tap-link" style={{ color: 'var(--app-accent-deep)', fontWeight: 500 }}>
              Войти
            </Link>
          </p>
        </>
      }
    >
      {status.isError && (
        <p style={{ margin: '0 0 var(--spacing-md)', fontSize: 'var(--text-sm)', lineHeight: 1.5, textAlign: 'center', color: 'var(--app-text-secondary)' }}>
          Не удалось узнать, можно ли создать аккаунт. Проверьте соединение и попробуйте ещё раз
        </p>
      )}
      <MdForm layout="vertical" onFinish={handleSubmit}>
        <MdFormItem
          label={<span style={labelStyle}>Логин</span>}
          required
          description={below('username', usernameError, 'Латинские буквы и цифры для входа')}
        >
          <MdInput
            placeholder="например, vera"
            onBlur={touch('username')}
            value={username}
            // Logins are lowercase: typed capitals simply become small letters.
            onChange={(val) => setUsername(val.trim().toLowerCase())}
            disabled={isLoading}
            clearable
            autoComplete="username"
          />
        </MdFormItem>
        <MdFormItem
          label={<span style={labelStyle}>Как к вам обращаться</span>}
          required
          description={below('name', nameError, 'Видно рядом с вашими записями')}
        >
          <MdInput
            placeholder="Имя"
            onBlur={touch('name')}
            maxLength={100}
            value={fullName}
            onChange={setFullName}
            disabled={isLoading}
            clearable
            autoComplete="name"
          />
        </MdFormItem>
        {askEmail && (
          <MdFormItem
            label={<span style={labelStyle}>Почта</span>}
            required
            description={below('email', emailError, 'Чтобы восстановить пароль')}
          >
            <MdInput
              type="email"
              placeholder="name@example.com"
              onBlur={touch('email')}
              maxLength={254}
              value={email}
              onChange={setEmail}
              disabled={isLoading}
              clearable
              autoComplete="email"
            />
          </MdFormItem>
        )}
        <MdFormItem
          label={<span style={labelStyle}>Пароль</span>}
          required
          // The server's answer about a guessed password shows right away:
          // it isn't a guess, the list is the server's.
          description={commonPassword
            ? <FieldError message={COMMON_PASSWORD_NOTE} />
            : below('password', passwordError, 'От 8 символов, минимум 3 разных символа (например, kotik2026)')}
        >
          <MdInput
            type="password"
            placeholder="Придумайте пароль"
            onBlur={touch('password')}
            value={password}
            onChange={setPassword}
            disabled={isLoading}
            clearable
            autoComplete="new-password"
          />
        </MdFormItem>
        <MdFormItem label={<span style={labelStyle}>Пароль ещё раз</span>} required description={below('repeat', repeatError)}>
          <MdInput
            type="password"
            placeholder="Повторите пароль"
            onBlur={touch('repeat')}
            value={repeat}
            onChange={setRepeat}
            disabled={isLoading}
            clearable
            autoComplete="new-password"
          />
        </MdFormItem>
        <MdFormItem
          className="form-item--plain"
          description={(submitted && consentError ? <FieldError message={consentError} /> : undefined)}
        >
          {/* The texts open in a new tab: following them here would lose the form.
              Said out loud as well as shown, so a screen reader hears where the
              link goes before it is followed. */}
          <MdCheckboxField
            checked={consent}
            onChange={setConsent}
            disabled={isLoading}
          >
            <span style={{ color: 'var(--app-text-primary)' }}>
              Даю согласие на обработку персональных данных на условиях политики конфиденциальности
            </span>
          </MdCheckboxField>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', paddingLeft: '36px', marginTop: 'var(--spacing-2xs)' }}>
            <a
              href="/consent"
              target="_blank"
              rel="noopener"
              style={legalLinkStyle}
              aria-label="Согласие на обработку персональных данных, откроется в новой вкладке"
            >
              Согласие на обработку персональных данных
            </a>
            <a
              href="/privacy"
              target="_blank"
              rel="noopener"
              style={legalLinkStyle}
              aria-label="Политика конфиденциальности, откроется в новой вкладке"
            >
              Политика конфиденциальности
            </a>
          </div>
        </MdFormItem>
      </MdForm>
      {leaveDialog}
    </AuthShell>
  );
}
