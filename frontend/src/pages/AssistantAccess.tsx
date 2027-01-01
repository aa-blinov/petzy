import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MdButton, mdConfirm } from '../components/md';
import { Bot } from 'lucide-react';

import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/LoadError';
import { SkeletonList } from '../components/Skeletons';
import { OAUTH_GRANTS_KEY, oauthService, type OAuthGrant } from '../services/oauth.service';
import {
  formatTokenTime,
  isWorking,
  PERSONAL_TOKENS_KEY,
  personalTokenService,
  SCOPE_LABELS,
  type PersonalToken,
} from '../services/personalTokens.service';
import { getApiErrorMessage } from '../utils/apiError';
import { showToast } from '../utils/toast';
import './AssistantAccess.css';

// The guide to connecting an assistant, in the public repository next to the server's code.
const MCP_GUIDE = 'https://github.com/aa-blinov/petzy/blob/master/mcp/README.md';

/** When a token stopped or stops working, said in one line: revoked, ended, or until when. */
function statusLine(token: PersonalToken): string {
  if (token.revoked_at) return `Отозван ${formatTokenTime(token.revoked_at)}`;
  if (isWorking(token)) return `Действует до ${formatTokenTime(token.expires_at)}`;
  return `Истёк ${formatTokenTime(token.expires_at)}`;
}

function grantStatusLine(grant: OAuthGrant): string {
  if (grant.revoked_at) return `Отозван ${formatTokenTime(grant.revoked_at)}`;
  return 'Подключён';
}

/**
 * Настройки → «Доступ для ассистентов»: connected OAuth 2.1 assistants and personal access tokens of this account.
 */
export function AssistantAccess() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tokens = useQuery({ queryKey: PERSONAL_TOKENS_KEY, queryFn: () => personalTokenService.list() });
  const grants = useQuery({ queryKey: OAUTH_GRANTS_KEY, queryFn: () => oauthService.listGrants() });

  const revoke = useMutation({
    mutationFn: (id: string) => personalTokenService.revoke(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PERSONAL_TOKENS_KEY });
      showToast.success('Доступ отозван');
    },
    onError: (err: unknown) => {
      void queryClient.invalidateQueries({ queryKey: PERSONAL_TOKENS_KEY });
      showToast.failure(getApiErrorMessage(err, 'Не удалось отозвать доступ'));
    },
  });

  const remove = useMutation({
    mutationFn: (token: PersonalToken) => personalTokenService.remove(token),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PERSONAL_TOKENS_KEY });
      showToast.success('Доступ убран');
    },
    onError: (err: unknown) => {
      void queryClient.invalidateQueries({ queryKey: PERSONAL_TOKENS_KEY });
      showToast.failure(getApiErrorMessage(err, 'Не удалось убрать доступ'));
    },
  });

  const revokeGrant = useMutation({
    mutationFn: (id: string) => oauthService.revokeGrant(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: OAUTH_GRANTS_KEY });
      showToast.success('Подключение отозвано');
    },
    onError: (err: unknown) => {
      void queryClient.invalidateQueries({ queryKey: OAUTH_GRANTS_KEY });
      showToast.failure(getApiErrorMessage(err, 'Не удалось отозвать подключение'));
    },
  });

  const removeGrant = useMutation({
    mutationFn: (grant: OAuthGrant) => oauthService.removeGrant(grant),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: OAUTH_GRANTS_KEY });
      showToast.success('Подключение убрано');
    },
    onError: (err: unknown) => {
      void queryClient.invalidateQueries({ queryKey: OAUTH_GRANTS_KEY });
      showToast.failure(getApiErrorMessage(err, 'Не удалось убрать подключение'));
    },
  });

  const ask = async (token: PersonalToken) => {
    const sure = await mdConfirm({
      title: 'Отозвать доступ?',
      'aria-label': 'Отозвать доступ?',
      content: 'Скрипт или ассистент сразу потеряет доступ, вернуть его нельзя. Новый доступ можно сделать в любой момент',
      confirmText: 'Отозвать',
      cancelText: 'Оставить',
      danger: true,
    });
    if (sure) revoke.mutate(token.id);
  };

  const askRemove = async (token: PersonalToken) => {
    const sure = await mdConfirm({
      title: 'Убрать доступ из списка?',
      'aria-label': 'Убрать доступ из списка?',
      content: 'Доступ уже не работает. Запись о нём пропадёт из списка, вернуть её нельзя',
      confirmText: 'Убрать',
      cancelText: 'Оставить',
      danger: true,
    });
    if (sure) remove.mutate(token);
  };

  const askRevokeGrant = async (grant: OAuthGrant) => {
    const sure = await mdConfirm({
      title: 'Отозвать подключение?',
      'aria-label': 'Отозвать подключение?',
      content: 'Ассистент сразу потеряет доступ к дневнику. Подключить его заново можно в любой момент',
      confirmText: 'Отозвать',
      cancelText: 'Оставить',
      danger: true,
    });
    if (sure) revokeGrant.mutate(grant.id);
  };

  const askRemoveGrant = async (grant: OAuthGrant) => {
    const sure = await mdConfirm({
      title: 'Убрать подключение из списка?',
      'aria-label': 'Убрать подключение из списка?',
      content: 'Подключение уже отозвано. Запись о нём пропадёт из списка, вернуть её нельзя',
      confirmText: 'Убрать',
      cancelText: 'Оставить',
      danger: true,
    });
    if (sure) removeGrant.mutate(grant);
  };

  const tokenList = tokens.data ?? [];
  const grantList = grants.data ?? [];
  const isLoading = tokens.isPending || grants.isPending;
  const hasError = tokens.isError || grants.isError;
  const isEmpty = tokens.isSuccess && grants.isSuccess && tokenList.length === 0 && grantList.length === 0;
  const mcpAddress = `${window.location.origin}/mcp`;

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(mcpAddress);
      showToast.success('Адрес скопирован');
    } catch {
      showToast.failure('Не удалось скопировать, выделите адрес вручную');
    }
  };

  return (
    <div className="page-container page-container--bottom-cta">
      <div className="max-width-container">
        <div className="safe-area-padding assist__head">
          <div className="screen-head">
            <h1 className="screen-title display-headline">Доступ для ассистентов</h1>
          </div>
          <p className="assist__lead">
            Ассистента можно подключить через OAuth 2.1, вставив адрес сервера в Claude, ChatGPT или Cursor, либо вручную по личному токену ptz_
          </p>
          <div className="tonal-notice assist__address">
            <p className="assist__address-title">Адрес сервера для ассистента</p>
            <code className="assist__address-url">{mcpAddress}</code>
            <div className="assist__address-actions">
              <MdButton variant="text" size="small" onClick={copyAddress} style={{ minHeight: 'var(--touch-min)' }}>Скопировать адрес</MdButton>
              <a className="tap-link assist__address-link" href={MCP_GUIDE} target="_blank" rel="noreferrer">Как подключить</a>
            </div>
          </div>
        </div>

        <div className="safe-area-padding assist__body">
          {isLoading && <SkeletonList count={2} flush />}

          {hasError && (
            <LoadError
              what="доступы"
              onRetry={() => {
                if (tokens.isError) void tokens.refetch();
                if (grants.isError) void grants.refetch();
              }}
            />
          )}

          {isEmpty && (
            <EmptyState
              icon={Bot}
              title="Здесь будут доступы"
              description="Подключите ассистента через OAuth 2.1 по адресу выше или создайте личный токен для скрипта"
            />
          )}

          {grantList.length > 0 && (
            <section className="assist__section" aria-label="Подключённые ассистенты">
              <h2 className="assist__section-title">Подключённые ассистенты</h2>
              <ul className="assist__list" aria-label="Подключения OAuth">
                {grantList.map((grant) => (
                  <li key={grant.id} className="assist__item">
                    <div className="assist__text">
                      <span className="assist__name">{grant.client_name}</span>
                      <span className="assist__scopes">{grant.scopes.map((scope) => SCOPE_LABELS[scope]).join(', ')}</span>
                      <span className="assist__meta">Подключён {formatTokenTime(grant.created_at)}</span>
                      <span className="assist__meta">
                        {grant.last_used_at ? `Последний вход ${formatTokenTime(grant.last_used_at)}` : 'Последнего входа не было'}
                      </span>
                      <span className="assist__meta">{grantStatusLine(grant)}</span>
                    </div>
                    {grant.revoked_at === null ? (
                      <MdButton
                        variant="text"
                        size="small"
                        danger
                        loading={revokeGrant.isPending && revokeGrant.variables === grant.id}
                        onClick={() => void askRevokeGrant(grant)}
                        style={{ flexShrink: 0, minHeight: 'var(--touch-min)' }}
                      >
                        Отозвать
                      </MdButton>
                    ) : (
                      <MdButton
                        variant="text"
                        size="small"
                        danger
                        loading={removeGrant.isPending && removeGrant.variables?.id === grant.id}
                        onClick={() => void askRemoveGrant(grant)}
                        style={{ flexShrink: 0, minHeight: 'var(--touch-min)' }}
                      >
                        Убрать
                      </MdButton>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {tokenList.length > 0 && (
            <section className="assist__section" aria-label="Личные токены">
              <h2 className="assist__section-title">Личные токены</h2>
              <ul className="assist__list" aria-label="Личные доступы">
                {tokenList.map((token) => (
                  <li key={token.id} className="assist__item">
                    <div className="assist__text">
                      <span className="assist__name">{token.name}</span>
                      <span className="assist__scopes">{token.scopes.map((scope) => SCOPE_LABELS[scope]).join(', ')}</span>
                      <span className="assist__meta">Начинается с {token.prefix}</span>
                      <span className="assist__meta">Создан {formatTokenTime(token.created_at)}</span>
                      <span className="assist__meta">
                        {token.last_used_at ? `Последний вход ${formatTokenTime(token.last_used_at)}` : 'Последнего входа не было'}
                      </span>
                      <span className="assist__meta">{statusLine(token)}</span>
                    </div>
                    {isWorking(token) ? (
                      <MdButton
                        variant="text"
                        size="small"
                        danger
                        loading={revoke.isPending && revoke.variables === token.id}
                        onClick={() => void ask(token)}
                        style={{ flexShrink: 0, minHeight: 'var(--touch-min)' }}
                      >
                        Отозвать
                      </MdButton>
                    ) : (
                      <MdButton
                        variant="text"
                        size="small"
                        danger
                        loading={remove.isPending && remove.variables?.id === token.id}
                        onClick={() => void askRemove(token)}
                        style={{ flexShrink: 0, minHeight: 'var(--touch-min)' }}
                      >
                        Убрать
                      </MdButton>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="safe-area-padding page-bottom-action page-bottom-action--sticky">
          <MdButton block size="large" onClick={() => navigate('/settings/assistants/new')}>
            Создать доступ
          </MdButton>
        </div>
      </div>
    </div>
  );
}
