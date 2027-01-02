import { useNavigate } from 'react-router-dom';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { MdButton, mdConfirm } from '../components/md';
import { Link2 } from 'lucide-react';

import { EmptyState } from '../components/EmptyState';
import { MAX_ACTIVE_SHARES } from '../components/MedicalShareSheet';
import { usePet } from '../hooks/usePet';
import { formatShareEnd, medicalShareService } from '../services/medicalShare.service';
import { usersService } from '../services/users.service';
import { getApiErrorMessage } from '../utils/apiError';
import { showToast } from '../utils/toast';
import { SkeletonList } from '../components/Skeletons';
import './MedicalLinks.css';

/**
 * Настройки → «Ссылки на медкарту»: every link to a card that works now, for every pet the person can see, in one place. A link is made
 * in the reading view of a card and is easy to forget; here it is seen and taken back, whichever pet it was made for.
 */
export function MedicalLinks() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pets, selectedPetId, isFetched } = usePet();

  const lists = useQueries({
    queries: pets.map((pet) => ({ queryKey: ['medical-shares', pet._id], queryFn: () => medicalShareService.list(pet._id), staleTime: 0 })),
  });
  // Who made a link is said by the name they go by when there is one, and by the login when there is not (or when the name
  // cannot be read: the profile opens only for people the pets are shared with).
  const makers = [...new Set(lists.flatMap((q) => (q.data ?? []).map((share) => share.username)).filter(Boolean))];
  const profiles = useQueries({
    queries: makers.map((login) => ({
      queryKey: ['user-profile', login],
      queryFn: () => usersService.getPublicProfile(login),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });
  const nameOf = (login: string) => profiles[makers.indexOf(login)]?.data?.full_name?.trim() || login;
  const revoke = useMutation({
    mutationFn: ({ petId, shareId }: { petId: string; shareId: string }) => medicalShareService.revoke(petId, shareId),
    onSuccess: (_result, { petId }) => {
      void queryClient.invalidateQueries({ queryKey: ['medical-shares', petId] });
      showToast.success('Ссылка отозвана');
    },
    onError: (err: unknown, { petId }) => {
      // The link may already be gone (another phone took it back, the server refused for another reason). Asking the list
      // again takes the row away when it is really gone, so the same link can never be pushed at twice.
      void queryClient.invalidateQueries({ queryKey: ['medical-shares', petId] });
      showToast.failure(getApiErrorMessage(err, 'Не удалось отозвать ссылку'));
    },
  });

  const ask = async (petId: string, shareId: string) => {
    const sure = await mdConfirm({
      title: 'Отозвать ссылку?',
      'aria-label': 'Отозвать ссылку?',
      content: 'Врач, у которого она открыта, сразу потеряет доступ к карте. Новую ссылку можно сделать в любой момент',
      confirmText: 'Отозвать',
      cancelText: 'Оставить',
      danger: true,
    });
    if (sure) revoke.mutate({ petId, shareId });
  };

  const rows = pets.map((pet, i) => ({ pet, query: lists[i] }));
  // Until the roster has come in, the count is not known yet: «0» then would be a lie for a moment.
  const loading = !isFetched || rows.some((r) => r.query.isPending);
  const total = rows.reduce((n, r) => n + (r.query.data?.length ?? 0), 0);
  const failed = rows.filter((r) => r.query.isError);

  return (
    <div className="page-container page-container--bottom-cta">
      <div className="max-width-container">
        <div className="safe-area-padding medlinks__head">
          <div className="screen-head">
            <h1 className="screen-title display-headline">Ссылки на медкарту</h1>
          </div>
          <p className="medlinks__lead">
            Общие ссылки на медкарты открываются без входа в приложение, отозвать любую может любой, у кого есть доступ к питомцу
          </p>
          {!loading && total > 0 && (
            <p className="medlinks__note" data-testid="medlinks-count">
              {`Действующих ссылок: ${total}`}
            </p>
          )}
        </div>

        <div className="safe-area-padding medlinks__body">
          {loading && <SkeletonList count={2} flush />}

          {failed.map(({ pet, query }) => (
            <p key={pet._id} className="medlinks__note" role="alert">
              Не удалось загрузить ссылки для {pet.name}.{' '}
              <button type="button" className="medlinks__retry" onClick={() => void query.refetch()}>
                Повторить
              </button>
            </p>
          ))}

          {isFetched && pets.length === 0 && (
            <EmptyState
              icon={Link2}
              title="Здесь будут ссылки на медкарты"
              description="Ссылку для врача делают в медкарте питомца: сначала добавьте питомца"
            />
          )}

          {pets.length > 0 && !loading && total === 0 && failed.length === 0 && (
            <EmptyState
              icon={Link2}
              title="Здесь будут ссылки на медкарты"
              description="Ссылку для врача делают в правом верхнем углу медкарты: на день, неделю или месяц"
            />
          )}

          {rows
            .filter((r) => (r.query.data?.length ?? 0) > 0)
            .map(({ pet, query }) => (
              <section key={pet._id} className="medlinks__pet" aria-label={pet.name}>
                <h2 className="section-header" style={{ marginBottom: 'var(--spacing-sm)' }}>{pet.name}</h2>
                <p className="medlinks__note" style={{ marginBottom: 'var(--spacing-sm)' }}>
                  Занято {query.data!.length} из {MAX_ACTIVE_SHARES} ссылок
                </p>
                <ul className="medlinks__list">
                  {query.data!.map((share) => (
                    <li key={share.id} className="medlinks__item">
                      <span>
                        До {formatShareEnd(share.expires_at)}
                        <span className="medlinks__by">
                          Кто: {share.username ? nameOf(share.username) : 'бывший участник'}, {formatShareEnd(share.created_at)}
                          {share.include_documents ? ', с файлами анализов' : ''}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="medlinks__revoke"
                        disabled={revoke.isPending && revoke.variables?.shareId === share.id}
                        onClick={() => void ask(pet._id, share.id)}
                      >
                        Отозвать
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        </div>

        {isFetched && pets.length === 0 && (
          <div className="safe-area-padding page-bottom-action">
            <MdButton block size="large" onClick={() => navigate('/pets/new')}>
              Добавить питомца
            </MdButton>
          </div>
        )}

        {pets.length > 0 && !loading && total === 0 && failed.length === 0 && selectedPetId && (
          <div className="safe-area-padding page-bottom-action">
            <MdButton block size="large" onClick={() => navigate(`/pets/${selectedPetId}/medical-card`)}>
              Открыть медкарту
            </MdButton>
          </div>
        )}
      </div>
    </div>
  );
}
