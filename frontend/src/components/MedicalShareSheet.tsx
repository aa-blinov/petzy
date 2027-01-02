import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { MdBottomSheet, MdButton, MdSwitch, mdConfirm } from './md';

import { getApiErrorMessage } from '../utils/apiError';
import { formatShareEnd as formatEnd, medicalShareService, shareUrl, type CreatedShare } from '../services/medicalShare.service';
import { showToast } from '../utils/toast';
import { useAuth } from '../hooks/useAuth';
import { actorLabel } from '../utils/memberDisplay';
import { QrCodeSvg } from './QrCodeSvg';
import { Segmented } from './Segmented';
import { FormPetBadge } from './FormPetBadge';
import type { Pet } from '../services/pets.service';
import './MedicalShareSheet.css';

const DAYS = [
  { value: '1', label: '1 день' },
  { value: '7', label: '7 дней' },
  { value: '30', label: '30 дней' },
] as const;

/** How many links one pet may have working at once: MAX_ACTIVE_SHARES in web/medical_share.py. The number is shown next to
    the button, so the refusal «слишком много ссылок» never comes out of nowhere. */
export const MAX_ACTIVE_SHARES = 10;

/**
 * A link to the card for a vet: opens without signing in, only to read, for a day, a week or a month, and can be taken back at
 * once. The address is shown once, as it was made (the server keeps only a hash of its secret), then only the links that still
 * work are listed, each with «Отозвать».
 */
export function MedicalShareSheet({
  visible,
  petId,
  petName,
  pet,
  canShareLink = true,
  onPdf,
  saving = false,
  onClose,
}: {
  visible: boolean;
  petId: string;
  petName: string;
  pet?: Pet | null;
  canShareLink?: boolean;
  onPdf?: () => void;
  saving?: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { username: currentUsername } = useAuth();
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [includeDocuments, setIncludeDocuments] = useState(false);
  const [made, setMade] = useState<CreatedShare | null>(null);

  const shares = useQuery({ queryKey: ['medical-shares', petId], queryFn: () => medicalShareService.list(petId), enabled: visible && canShareLink });
  const create = useMutation({
    mutationFn: () => medicalShareService.create(petId, Number(days) as 1 | 7 | 30, includeDocuments),
    onSuccess: (result) => {
      setMade(result);
      void queryClient.invalidateQueries({ queryKey: ['medical-shares', petId] });
    },
    onError: (err: unknown) => showToast.failure(getApiErrorMessage(err, 'Не удалось создать ссылку')),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => medicalShareService.revoke(petId, id),
    onSuccess: (_result, id) => {
      if (made?.share.id === id) setMade(null);
      void queryClient.invalidateQueries({ queryKey: ['medical-shares', petId] });
      showToast.success('Ссылка отозвана');
    },
    onError: (err: unknown) => showToast.failure(getApiErrorMessage(err, 'Не удалось отозвать ссылку')),
  });

  const url = made ? shareUrl(made.path) : '';
  // The list is what the limit counts: what the server keeps working, to the day it runs out.
  const active = shares.data?.length ?? 0;
  const listedShares = (shares.data ?? []).filter((s) => s.id !== made?.share.id);
  const full = active >= MAX_ACTIVE_SHARES;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      showToast.success('Ссылка скопирована');
    } catch {
      showToast.failure('Не удалось скопировать, выделите ссылку вручную');
    }
  };
  const send = async () => {
    try {
      await navigator.share({ title: `Медкарта: ${petName}`, url });
    } catch {
      /* closed without sending: nothing to say */
    }
  };
  const askRevoke = async (shareId: string) => {
    const sure = await mdConfirm({
      title: 'Отозвать ссылку?',
      'aria-label': 'Отозвать ссылку?',
      content: 'Врач, у которого она открыта, сразу потеряет доступ к карте. Новую ссылку можно сделать в любой момент',
      confirmText: 'Отозвать',
      cancelText: 'Оставить',
      danger: true,
      safeCancel: true,
    });
    if (sure) revoke.mutate(shareId);
  };
  const close = () => {
    setMade(null);
    setIncludeDocuments(false);
    onClose();
  };

  return (
    <MdBottomSheet visible={visible} onClose={close} maxHeight="85vh" label="Показать врачу">
      <h2 className="md-sheet__title">Показать врачу</h2>
        <FormPetBadge pet={pet} fallbackName={petName} canSwitch={false} className="form-pet-byline form-pet-byline--sheet" />

        {onPdf && (
          <div className="shsheet__group">
            <MdButton block variant="tonal" size="large" icon={<Download size={18} strokeWidth={2.2} />} loading={saving} disabled={saving} onClick={onPdf}>
              Скачать PDF
            </MdButton>
          </div>
        )}

        {canShareLink && !made && (
          <>
            <h3 className="shsheet__list-title" style={{ marginTop: 'var(--spacing-lg)' }}>Ссылка для врача</h3>
            <div className="shsheet__group" style={{ marginTop: 'var(--spacing-xs)' }}>
              <Segmented label="Сколько действует ссылка" value={days} options={DAYS.map((d) => ({ value: d.value, label: d.label }))} onChange={setDays} />
            </div>
            <div className="shsheet__toggle" onClick={() => setIncludeDocuments((v) => !v)}>
              <div className="shsheet__toggle-body">
                <div className="shsheet__toggle-title" id="share-include-docs-label">Файлы анализов и заключений</div>
              </div>
              <span onClick={(e) => e.stopPropagation()}>
                <MdSwitch
                  aria-labelledby="share-include-docs-label"
                  checked={includeDocuments}
                  onChange={setIncludeDocuments}
                />
              </span>
            </div>
            <div className="shsheet__preview" role="note">
              <div><strong>Срок:</strong> {days === '1' ? '1 день' : days === '7' ? '7 дней' : '30 дней'}</div>
              <div><strong>Что увидит врач:</strong> паспорт, аллергии, лекарства, вес, прививки, визиты и клиники</div>
              <div>
                <strong>Доступ:</strong>{' '}
                {includeDocuments
                  ? 'откроет любой по ссылке, без входа, только для чтения, с файлами анализов, без страховки'
                  : 'откроет любой по ссылке, без входа, только для чтения, без вложенных файлов и страховки'}
              </div>
            </div>
            {full && (
              <p className="shsheet__note">
                Активных ссылок: {active} из {MAX_ACTIVE_SHARES}
                {full ? ', отзовите ненужные, чтобы создать новую' : ''}
              </p>
            )}
            <MdButton block size="large" loading={create.isPending} disabled={create.isPending || full} onClick={() => create.mutate()}>
              Создать ссылку
            </MdButton>
          </>
        )}

        {canShareLink && made && (
          <div className="shsheet__made" role="group" aria-label="Новая ссылка">
            <QrCodeSvg value={url} size={128} label="QR-код ссылки для врача" className="shsheet__qr" />
            <p className="shsheet__url" data-testid="share-url">{url}</p>
            <p className="shsheet__note">Действует до {formatEnd(made.share.expires_at)}. Адрес показан один раз, новую ссылку можно создать в любой момент. Все активные ссылки всегда здесь и в разделе «Настройки», пункт «Ссылки на медкарту»</p>
            <div className="shsheet__actions">
              <MdButton block size="large" onClick={() => void copy()}>
                Скопировать
              </MdButton>
              {typeof navigator.share === 'function' && (
                <MdButton block variant="outlined" neutral size="large" onClick={() => void send()}>
                  Поделиться
                </MdButton>
              )}
              <div className="shsheet__actions-row">
                <MdButton block variant="text" neutral onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}>
                  Открыть как врач
                </MdButton>
                <MdButton
                  block
                  variant="outlined"
                  danger
                  loading={revoke.isPending && revoke.variables === made.share.id}
                  onClick={() => void askRevoke(made.share.id)}
                >
                  Отозвать ссылку
                </MdButton>
              </div>
            </div>
          </div>
        )}

        {listedShares.length > 0 && (
          <section className="shsheet__list" aria-label="Действующие ссылки">
            <h3 className="shsheet__list-title">
              {made
                ? `Другие действующие ссылки: ${listedShares.length} из ${MAX_ACTIVE_SHARES}`
                : `Действующих ссылок: ${active} из ${MAX_ACTIVE_SHARES}`}
            </h3>
            <ul>
              {listedShares.map((share) => {
                const who = share.username ? actorLabel(share.username, currentUsername, pet?.member_names) : 'бывший участник';
                return (
                <li key={share.id} className="shsheet__item">
                  <span>
                    До {formatEnd(share.expires_at)}
                    <span className="shsheet__by">
                      {`Кто: ${who}, ${formatEnd(share.created_at)}`}
                      {share.include_documents ? ', с файлами анализов' : ''}
                    </span>
                  </span>
                  <MdButton danger loading={revoke.isPending && revoke.variables === share.id} onClick={() => void askRevoke(share.id)}>
                    Отозвать
                  </MdButton>
                </li>
                );
              })}
            </ul>
          </section>
        )}
    </MdBottomSheet>
  );
}
