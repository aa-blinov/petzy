import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AuthShell } from '../components/AuthShell';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { SpinnerButton } from '../components/SpinnerButton';
import { MdButton, MdCheckboxField } from '../components/md';
import { oauthService } from '../services/oauth.service';
import { READ_ONLY_SCOPES, SCOPE_LABELS, TOKEN_SCOPES, type TokenScope } from '../services/personalTokens.service';
import { getApiErrorMessage } from '../utils/apiError';
import { showToast } from '../utils/toast';
import './OAuthAuthorize.css';

function canonicalSelected(list: TokenScope[]): TokenScope[] {
  const chosen = new Set(list);
  return TOKEN_SCOPES.filter((scope) => chosen.has(scope));
}

export function OAuthAuthorize() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const [override, setOverride] = useState<{ search: string; scopes: TokenScope[] } | null>(null);

  const info = useQuery({
    queryKey: ['oauth-authorize', location.search],
    queryFn: () => oauthService.inspectAuthorize(location.search),
    retry: false,
    staleTime: 0,
  });

  const selected =
    override && override.search === location.search
      ? override.scopes
      : canonicalSelected(info.data?.requested_scopes ?? []);

  const setSelected = (next: TokenScope[] | ((prev: TokenScope[]) => TokenScope[])) => {
    setOverride((current) => {
      const base =
        current && current.search === location.search
          ? current.scopes
          : canonicalSelected(info.data?.requested_scopes ?? []);
      return { search: location.search, scopes: typeof next === 'function' ? next(base) : next };
    });
  };

  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'deny') =>
      oauthService.decideAuthorize({
        client_id: params.get('client_id') ?? '',
        redirect_uri: params.get('redirect_uri') ?? '',
        response_type: params.get('response_type') ?? 'code',
        code_challenge: params.get('code_challenge') ?? '',
        code_challenge_method: params.get('code_challenge_method') ?? '',
        resource: params.get('resource') ?? undefined,
        scope: params.get('scope') ?? undefined,
        state: params.get('state') ?? undefined,
        decision,
        scopes: decision === 'approve' ? selected : undefined,
      }),
    onSuccess: (result) => {
      window.location.assign(result.redirect_to);
    },
    onError: (err: unknown) => {
      showToast.failure(getApiErrorMessage(err, 'Не удалось завершить авторизацию'));
    },
  });

  if (info.isPending) {
    return <LoadingSpinner />;
  }

  if (info.isError || !info.data) {
    const errorMessage = getApiErrorMessage(info.error, 'Запрос авторизации недействителен');
    return (
      <AuthShell
        title="Не удалось подключить"
        footer={
          <MdButton block size="large" onClick={() => navigate('/', { replace: true })}>
            На главную
          </MdButton>
        }
      >
        <div className="oauth-consent">
          <p className="oauth-consent__error" role="alert">
            {errorMessage}
          </p>
        </div>
      </AuthShell>
    );
  }

  const data = info.data;
  const toggleScope = (scope: TokenScope, checked: boolean) => {
    setSelected((prev) => TOKEN_SCOPES.filter((item) => (item === scope ? checked : prev.includes(item))));
  };

  return (
    <AuthShell
      title="Доступ для ассистента"
      align="top"
      footer={
        <>
          <SpinnerButton
            type="button"
            disabled={selected.length === 0 || decide.isPending}
            loading={decide.isPending && decide.variables === 'approve'}
            onClick={() => decide.mutate('approve')}
          >
            Разрешить доступ
          </SpinnerButton>
          <MdButton
            block
            variant="text"
            neutral
            disabled={decide.isPending}
            loading={decide.isPending && decide.variables === 'deny'}
            onClick={() => decide.mutate('deny')}
          >
            Отклонить
          </MdButton>
        </>
      }
    >
      <div className="oauth-consent">
        <p className="oauth-consent__lead">
          Приложение <span className="oauth-consent__client">{data.client_name}</span> просит доступ к вашему дневнику
        </p>

        <div className="oauth-consent__meta">
          <span>Аккаунт: {data.username}</span>
          <span>Возврат на: {data.redirect_host}</span>
          {data.offline_access && <span>Сможет автоматически обновлять доступ</span>}
        </div>

        <div className="oauth-consent__quick">
          <MdButton
            variant="outlined"
            size="small"
            onClick={() => setSelected([...TOKEN_SCOPES])}
            style={{ minHeight: 'var(--touch-min)' }}
          >
            Выбрать все
          </MdButton>
          <MdButton
            variant="outlined"
            size="small"
            onClick={() => setSelected([...READ_ONLY_SCOPES])}
            style={{ minHeight: 'var(--touch-min)' }}
          >
            Только чтение
          </MdButton>
        </div>

        <div role="group" aria-label="Разрешённые области" className="oauth-consent__scopes">
          {TOKEN_SCOPES.map((scope) => (
            <MdCheckboxField
              key={scope}
              checked={selected.includes(scope)}
              onChange={(checked) => toggleScope(scope, checked)}
            >
              {SCOPE_LABELS[scope]}
            </MdCheckboxField>
          ))}
        </div>

        <p className="oauth-consent__note">
          Доступ ограничен вашими питомцами. Отозвать подключение можно в любой момент в Настройках, раздел «Доступ для ассистентов»
        </p>
      </div>
    </AuthShell>
  );
}
