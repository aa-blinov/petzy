import { useEffect } from 'react';
import { showToast } from '../utils/toast';
import { getApiErrorMessage } from '../utils/apiError';
import { useNavigate, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { goBack } from '../utils/navigation';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { Form, Input } from 'antd-mobile';
import { MdButton } from '../components/md';
import { ShieldAlert, UserRound } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { usersService, type User, type UserCreate, type UserUpdate } from '../services/users.service';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { SpinnerButton } from '../components/SpinnerButton';
import { FieldError } from '../components/FieldError';
import { onInvalidSubmit } from '../utils/formErrors';
import { FormDangerButton } from '../components/FormDangerButton';
import { LoadError } from '../components/LoadError';
import { COMMON_PASSWORD_NOTE, passwordProblem, useCommonPassword } from '../utils/authForms';
import { useAuth } from '../hooks/useAuth';
import { useAdmin } from '../hooks/useAdmin';
import { EmptyState } from '../components/EmptyState';

// The server's own rule (web/auth.py USERNAME_RE), checked here first so the mistake shows under the field
// rather than after a round trip. The same rule as at registration: a login is what people share pets by.
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

/** The password rules the server applies (web/auth.py password_problem), in one line under the field. A
    password of one letter passed this form and was refused by the server, with no word about why. */
const PASSWORD_RULES = 'Не короче 8 символов, не из трёх одинаковых, не простой и не равный логину';

// A new user needs a password; an edit leaves it blank to keep the old one.
// The rules themselves are the shared ones (utils/authForms, the same
// password_problem the server applies), plus the most-guessed list asked
// about in the component: this form used to keep its own shorter copy, and
// «password1» walked through it.
const buildUserSchema = (isEditing: boolean) => z
  .object({
    username: z
      .string()
      .min(1, 'Введите логин')
      .regex(USERNAME_RE, 'От 3 до 30 символов: латинские буквы, цифры, точка, дефис или подчёркивание, начиная с буквы или цифры'),
    password: z.string().optional(),
    full_name: z.string().optional(),
    email: z.string().email('Проверьте почту, например name@mail.ru').optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    const password = data.password ?? '';
    if (isEditing && !password.trim()) return; // the old password stays
    const problem = passwordProblem(password, data.username);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: problem });
  });

type UserFormData = z.infer<ReturnType<typeof buildUserSchema>>;

export function UserForm() {
  const navigate = useNavigate();
  const { username } = useParams<{ username: string }>();
  const isEditing = !!username;
  const queryClient = useQueryClient();
  const { username: currentUsername } = useAuth();
  // This screen manages accounts, so it is for admins only. The router opens it for anyone signed in, and
  // the server refuses every request with a bare error code; here the person is told why and sent back.
  const { isAdmin, isLoading: adminLoading } = useAdmin();

  const { control, handleSubmit, reset, setError, formState: { isSubmitting, isDirty } } = useForm<UserFormData>({
    // onInvalidSubmit scrolls to and focuses the first error in page order;
    // RHF's own focus picked the first registered ref instead.
    // Validated when a field is left, and after that as it changes: an error
    // shows as soon as it is known, not only after «Сохранить».
    mode: 'onTouched',
    shouldFocusError: false,
    resolver: zodResolver(buildUserSchema(isEditing)),
    defaultValues: {
      username: '',
      password: '',
      full_name: '',
      email: '',
    }
  });

  const watchedPassword = useWatch({ control, name: 'password' }) ?? '';
  const watchedUsername = useWatch({ control, name: 'username' }) ?? '';
  const commonPassword = useCommonPassword(watchedPassword, passwordProblem(watchedPassword, watchedUsername));

  // Fetch the one account being edited. It used to fetch the whole list and pick the person out of it: on a long
  // list the person was simply not in the answer (the admin list is now paged), and the screen said «Такого
  // пользователя нет» about someone who exists.
  const { data: user, isLoading: isLoadingUser, isError: userFailed, error: userError, refetch: refetchUser } = useQuery({
    queryKey: ['user', username],
    queryFn: () => usersService.getUser(username!),
    enabled: isEditing && !!username,
    retry: false,
    initialData: (): User | undefined => {
      if (!isEditing || !username) return undefined;
      const pages = queryClient.getQueriesData<{ users?: User[] }>({ queryKey: ['users'] });
      for (const [, data] of pages) {
        const hit = data?.users?.find((u) => u.username === username);
        if (hit) return hit;
      }
      return undefined;
    },
    initialDataUpdatedAt: () => {
      if (!username) return undefined;
      const pages = queryClient.getQueriesData<{ users?: User[] }>({ queryKey: ['users'] });
      for (const [key, data] of pages) {
        if (data?.users?.some((u) => u.username === username)) {
          return queryClient.getQueryState(key)?.dataUpdatedAt;
        }
      }
      return undefined;
    },
  });

  const { dialog: leaveDialog, release } = useUnsavedChangesGuard(isDirty);

  // Load user data into form when editing
  useEffect(() => {
    if (user) {
      reset({
        username: user.username,
        password: '',
        full_name: user.full_name || '',
        email: user.email || '',
      });
    } else if (!isEditing) {
      reset({
        username: '',
        password: '',
        full_name: '',
        email: '',
      });
    }
  }, [user, isEditing, reset]);

  const createUserMutation = useMutation({
    mutationFn: (data: UserCreate) => usersService.createUser(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast.success('Пользователь добавлен');
      release();
      goBack(navigate, '/admin');
    },
    onError: (err: unknown) => {
      showToast.failure(getApiErrorMessage(err, 'Не удалось добавить пользователя'));
    },
  });

  const setActive = useMutation({
    mutationFn: async (active: boolean) => {
      if (active) await usersService.updateUser(username!, { is_active: true });
      else await usersService.deleteUser(username!);
    },
    onSuccess: (_data, active) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast.success(active ? 'Пользователь активирован' : 'Пользователь деактивирован');
      release();
      goBack(navigate, '/admin');
    },
    onError: (err: unknown, active) => {
      showToast.failure(
        getApiErrorMessage(err, active ? 'Не удалось активировать пользователя' : 'Не удалось деактивировать пользователя'),
      );
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: ({ username, data }: { username: string; data: UserUpdate }) =>
      usersService.updateUser(username, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      showToast.success('Пользователь сохранён');
      release();
      goBack(navigate, '/admin');
    },
    onError: (err: unknown) => {
      showToast.failure(getApiErrorMessage(err, 'Не удалось сохранить пользователя'));
    },
  });

  const onSubmit = (formData: UserFormData) => {
    // The most-guessed list is asked about asynchronously, so the schema
    // can't know it: a password the server names is stopped here, under its
    // field, instead of going round trip for a bare toast.
    const typedPassword = formData.password ?? '';
    if (typedPassword && commonPassword) {
      setError('password', { type: 'validate', message: COMMON_PASSWORD_NOTE });
      onInvalidSubmit({ password: { type: 'validate', message: COMMON_PASSWORD_NOTE } });
      return;
    }
    const data: UserCreate | UserUpdate = {
      ...(isEditing ? {} : { username: formData.username, password: formData.password || '' }),
      ...(isEditing && formData.password?.trim() && { password: formData.password.trim() }),
      full_name: formData.full_name || '',
      email: formData.email || '',
      // is_active is deliberately not sent. Create hardcodes it to true
      // server-side and update only writes it when present, so omitting
      // it leaves an existing account's state untouched.
    };

    if (isEditing && username) {
      updateUserMutation.mutate({ username, data });
    } else {
      createUserMutation.mutate(data as UserCreate);
    }
  };

  if (adminLoading || (isEditing && isLoadingUser)) {
    return <LoadingSpinner />;
  }

  if (!isAdmin) {
    return (
      <div className="page-container">
        <div className="max-width-container">
          <EmptyState
            icon={ShieldAlert}
            heading="h1"
            title="Здесь нужны права администратора"
            description="Учётными записями управляет администратор"
            actionLabel="Назад в настройки"
            onAction={() => navigate('/settings')}
          />
        </div>
      </div>
    );
  }

  // Editing a person who is not in the list (a stale link, a name typed into the address): the form used to
  // open empty, and saving it sent the name and mail of nobody.
  if (isEditing && userFailed) {
    const status = isAxiosError(userError) ? userError.response?.status : undefined;
    return (
      <div className="page-container">
        <div className="max-width-container">
          {status === 404 ? (
            <EmptyState
              icon={UserRound}
              heading="h1"
              title="Такого пользователя нет"
              description="Возможно, его удалили или в адресе опечатка"
              actionLabel="Назад к пользователям"
              onAction={() => navigate('/admin')}
            />
          ) : (
            // A failed request is not the same as a person who isn't there: «Такого пользователя нет» after a
            // dropped connection invites creating a second account with the same login.
            <LoadError what="пользователя" onRetry={() => void refetchUser()} />
          )}
        </div>
      </div>
    );
  }

  if (isEditing && !user) {
    return (
      <div className="page-container">
        <div className="max-width-container">
          <EmptyState
            icon={UserRound}
            heading="h1"
            title="Такого пользователя нет"
            description="Возможно, его удалили или в адресе опечатка"
            actionLabel="Назад к пользователям"
            onAction={() => navigate('/admin')}
          />
        </div>
      </div>
    );
  }

  const isLoading = isSubmitting || createUserMutation.isPending || updateUserMutation.isPending;

  return (
    <div className="page-container">
      <div className="max-width-container">
        <div className="safe-area-padding" style={{ marginBottom: 'var(--spacing-lg)' }}>
          <div className="screen-head">
            <h1 className="screen-title display-headline">
              {isEditing ? 'Изменить пользователя' : 'Новый пользователь'}
            </h1>
          </div>
        </div>

        {/* A real form around the fields: Enter in any of them submits, as it does on every other form in the
            app. The fields used to sit outside one, behind a hidden submit button nothing could reach. */}
        <form onSubmit={handleSubmit(onSubmit, onInvalidSubmit)}>
          <div className="safe-area-padding">
          <Form
            layout="horizontal"
            mode="card"
            style={{
              '--prefix-width': '7em'
            } as React.CSSProperties}
          >
            <Form.Header>Учётные данные</Form.Header>
            {!isEditing && (
              <Controller
                name="username"
                control={control}
                render={({ field, fieldState: { error } }) => (
                  <Form.Item
                    label="Логин"
                    required
                    description={
                      error?.message ? (
                        <FieldError message={error.message} />
                      ) : (
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)' }}>
                          От 3 до 30 символов: латинские буквы, цифры, точка, дефис или подчёркивание, начиная с буквы или цифры
                        </span>
                      )
                    }
                  >
                    <Input
                      {...field}
                      id="username"
                      placeholder="Например, anna"
                      clearable
                      autoComplete="username"
                    />
                  </Form.Item>
                )}
              />
            )}

            <Controller
              name="password"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <>
                  {isEditing && (
                    <input
                      type="text"
                      value={username || ''}
                      autoComplete="username"
                      readOnly
                      style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: 0 }}
                      tabIndex={-1}
                      aria-hidden="true"
                    />
                  )}
                  <Form.Item
                    label={isEditing ? "Новый пароль" : "Пароль"}
                    required={!isEditing}
                    description={
                      error?.message ? (
                        <FieldError message={error.message} />
                      ) : commonPassword && field.value ? (
                        <FieldError message={COMMON_PASSWORD_NOTE} />
                      ) : isEditing && username !== currentUsername ? (
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)' }}>
                          {PASSWORD_RULES}. После смены пароля человеку придётся войти заново
                        </span>
                      ) : undefined
                    }
                  >
                    <Input
                      {...field}
                      id="password"
                      type="password"
                      placeholder={isEditing ? "Оставьте пустым" : "Не короче 8 символов"}
                      clearable
                      autoComplete="new-password"
                    />
                  </Form.Item>
                </>
              )}
            />

            <Form.Header>Профиль</Form.Header>

            <Controller
              name="full_name"
              control={control}
              render={({ field }) => (
                <Form.Item label="Имя">
                  <Input
                    {...field}
                    id="full_name"
                    placeholder="Необязательно"
                    clearable
                    autoComplete="name"
                  />
                </Form.Item>
              )}
            />

            <Controller
              name="email"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <Form.Item label="Почта" description={error?.message ? <FieldError message={error.message} /> : undefined}>
                  <Input
                    {...field}
                    id="email"
                    type="email"
                    placeholder="Необязательно"
                    clearable
                    autoComplete="email"
                  />
                </Form.Item>
              )}
            />
          </Form>

          <div className="form-sticky-action">
            <SpinnerButton loading={isLoading}>
              {isEditing ? 'Сохранить' : 'Добавить'}
            </SpinnerButton>
          </div>
          <div className="form-actions">
            <MdButton
              block
              variant="outlined"
              neutral
              size="large"
              type="button"
              onClick={() => goBack(navigate, '/admin')}
            >
              Отмена
            </MdButton>
          </div>
          </div>
        </form>

        {/* Users are never deleted, only deactivated (and back), and not your own account: the server refuses,
            and it would lock you out. It sat under «Сохранить» and «Отмена», so turning the account off looked
            like one more thing this form saves. It is apart, with its own question. */}
        {isEditing && user && user.username !== currentUsername && (
          <div className="safe-area-padding">
            {user.is_active === false ? (
              <MdButton
                block
                size="large"
                variant="text"
                loading={setActive.isPending}
                onClick={() => setActive.mutate(true)}
                style={{ '--md-text-button-label-text-color': 'var(--app-success-text)' } as React.CSSProperties}
              >
                Активировать
              </MdButton>
            ) : (
              <FormDangerButton
                label="Деактивировать"
                confirmTitle="Деактивация пользователя"
                confirmContent={`Пользователь «${user.username}» потеряет доступ к аккаунту и выйдет из него на всех устройствах, где сейчас открыт. Его можно будет активировать обратно в любой момент`}
                onConfirm={() => setActive.mutateAsync(false)}
              />
            )}
          </div>
        )}
      </div>
      {leaveDialog}
    </div>
  );
}
