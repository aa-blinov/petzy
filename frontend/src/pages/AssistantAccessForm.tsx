import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { MdButton, MdCheckboxField, MdForm, MdFormItem, MdInput } from '../components/md';
import { z } from 'zod';

import { FieldError } from '../components/FieldError';
import { Segmented } from '../components/Segmented';
import { SpinnerButton } from '../components/SpinnerButton';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import {
  formatTokenTime,
  PERSONAL_TOKENS_KEY,
  personalTokenService,
  READ_ONLY_SCOPES,
  SCOPE_LABELS,
  TOKEN_DAYS,
  TOKEN_SCOPES,
  type CreatedToken,
} from '../services/personalTokens.service';
import { getApiErrorMessage } from '../utils/apiError';
import { onInvalidSubmit } from '../utils/formErrors';
import { goBack } from '../utils/navigation';
import { showToast } from '../utils/toast';
import './AssistantAccess.css';

const schema = z.object({
  name: z.string().trim().min(1, 'Введите название').max(60, 'Не больше 60 символов'),
  scopes: z.array(z.enum(TOKEN_SCOPES)).min(1, 'Выберите хотя бы одну область'),
  days: z.union([z.literal(30), z.literal(90), z.literal(365)]),
});

type FormValues = z.infer<typeof schema>;

const DAY_OPTIONS = TOKEN_DAYS.map((days) => ({ value: String(days), label: `${days} дней` }));

/**
 * Настройки → «Доступ для ассистентов» → «Создать доступ». The secret is shown here once, after it is made: the server
 * keeps only its hash, so a token that is not copied before leaving cannot be had again, and leaving asks first.
 */
export function AssistantAccessForm() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [copied, setCopied] = useState(false);
  const {
    control,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', scopes: [], days: 90 },
  });

  const create = useMutation({
    mutationFn: (values: FormValues) =>
      personalTokenService.create({ name: values.name, scopes: values.scopes, expires_in_days: values.days }),
    onSuccess: (result) => {
      setCreated(result);
      void queryClient.invalidateQueries({ queryKey: PERSONAL_TOKENS_KEY });
    },
    onError: (err: unknown) => showToast.failure(getApiErrorMessage(err, 'Не удалось создать доступ')),
  });

  // Typed-in fields ask before they are left. So does a made token that was not copied: it is never shown again.
  const { dialog: leaveDialog } = useUnsavedChangesGuard(created ? !copied : isDirty);
  const finish = () => goBack(navigate, '/settings/assistants');

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.token);
      setCopied(true);
      showToast.success('Токен скопирован');
    } catch {
      showToast.failure('Не удалось скопировать, выделите токен вручную');
    }
  };

  const submit = handleSubmit(
    (values) => create.mutate(values),
    (invalid) => onInvalidSubmit(invalid),
  );

  return (
    <div className="page-container page-container--bottom-cta">
      <div className="max-width-container">
        <div className="safe-area-padding assist__head">
          <div className="screen-head">
            <h1 className="screen-title display-headline">
              {created ? 'Доступ создан' : 'Новый доступ'}
            </h1>
          </div>
        </div>

        {!created && (
          <div className="safe-area-padding assist__body">
            <MdForm layout="vertical" mode="card">
              <Controller
                name="name"
                control={control}
                render={({ field }) => (
                  <MdFormItem
                    label="Название"
                    description={errors.name ? <FieldError message={errors.name.message} /> : 'Чтобы узнать доступ в списке'}
                  >
                    <MdInput
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      placeholder="Например, ассистент для врача"
                    />
                  </MdFormItem>
                )}
              />
              <Controller
                name="scopes"
                control={control}
                render={({ field }) => (
                  <MdFormItem
                    className="form-item--plain"
                    label="Что может делать"
                    description={errors.scopes ? <FieldError message={errors.scopes.message} /> : undefined}
                  >
                    <div className="assist__quick">
                      <MdButton
                        variant="outlined"
                        size="small"
                        onClick={() => field.onChange([...TOKEN_SCOPES])}
                        style={{ minHeight: 'var(--touch-min)' }}
                      >
                        Выбрать все
                      </MdButton>
                      <MdButton
                        variant="outlined"
                        size="small"
                        onClick={() => field.onChange([...READ_ONLY_SCOPES])}
                        style={{ minHeight: 'var(--touch-min)' }}
                      >
                        Только чтение
                      </MdButton>
                    </div>
                    <div role="group" aria-label="Что может делать" className="assist__scopes-choice">
                      {TOKEN_SCOPES.map((scope) => (
                        <MdCheckboxField
                          key={scope}
                          checked={field.value.includes(scope)}
                          onChange={(checked) =>
                            field.onChange(TOKEN_SCOPES.filter((s) => (s === scope ? checked : field.value.includes(s))))
                          }
                        >
                          {SCOPE_LABELS[scope]}
                        </MdCheckboxField>
                      ))}
                    </div>
                  </MdFormItem>
                )}
              />
              <Controller
                name="days"
                control={control}
                render={({ field }) => (
                  <MdFormItem className="form-item--plain" label="Срок действия">
                    <div className="assist__days">
                      <Segmented
                        label="Срок действия"
                        value={String(field.value)}
                        options={DAY_OPTIONS}
                        onChange={(value) => field.onChange(Number(value) as FormValues['days'])}
                      />
                    </div>
                  </MdFormItem>
                )}
              />
            </MdForm>
            <p className="assist__note">Доступ не даёт больше ваших прав: питомцы, которых вы не видите, по нему тоже не открываются</p>
            <div className="form-actions page-bottom-action">
              <SpinnerButton type="button" loading={create.isPending} onClick={() => void submit()}>
                Создать доступ
              </SpinnerButton>
              <MdButton block variant="text" neutral onClick={finish}>
                Отмена
              </MdButton>
            </div>
          </div>
        )}

        {created && (
          <div className="safe-area-padding assist__body">
            <p className="assist__lead">
              Скопируйте токен и передайте его скрипту или ассистенту. Доступ действует до {formatTokenTime(created.expires_at)}
            </p>
            <p className="assist__token" data-testid="assistant-token">
              {created.token}
            </p>
            <p className="assist__warning" role="status">Токен показывается один раз, сохраните его сейчас</p>
            <div className="form-actions page-bottom-action">
              <MdButton block size="large" onClick={() => void copy()}>
                Скопировать
              </MdButton>
              <MdButton block variant="text" neutral onClick={finish}>
                Закрыть
              </MdButton>
            </div>
          </div>
        )}
      </div>
      {leaveDialog}
    </div>
  );
}
