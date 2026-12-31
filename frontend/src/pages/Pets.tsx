import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, ImageViewer, PullToRefresh } from 'antd-mobile';
import { Pencil, Scale, Trash2, Cat, LogOut, FileHeart, Palette, Share2 } from 'lucide-react';
import { type Pet } from '../services/pets.service';
import { petWeightSummaryQuery, type EventListResponse, type TimelinePage } from '../services/healthRecords.service';
import type { MedicalCard } from '../services/medicalCard.service';
import { usePet } from '../hooks/usePet';
import { useDeletePet, useLeavePet } from '../hooks/useDeletePet';
import { PendingInvites } from '../components/PendingInvites';
import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { computePetAge } from '../utils/relativeTime';
import { genderLabel } from '../utils/constants';
import { getSpecies, speciesLabel } from '../utils/species';
import { hapticFeedback } from '../utils/haptic';
import { PetPhotoFill } from '../components/PetPhotoFill';
import { petAccentAttr, petCropOf, petFrameStyle, petLookOf } from '../utils/petLook';
import { PetCardSkeleton } from '../components/Skeletons';
import { CardChevron } from '../components/CardChevron';
import { SwipeableRow, type SwipeAction } from '../components/SwipeableRow';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/LoadError';
import { UserAvatar } from '../components/UserAvatar';
import { Fab } from '../components/Fab';
import { formatAmount } from '../utils/stock';
import { PetShareSheet } from '../components/PetShareSheet';
import { PetDeleteSummary } from '../components/PetDeleteSummary';
import { useHiddenRecords } from '../utils/deferredDelete';
import { prefetchRoute } from '../utils/routePrefetch';

export function Pets() {
  const navigate = useNavigate();
  const { pets, isLoading, isError, refetchPets } = usePet();

  const [deleteDialog, setDeleteDialog] = useState<{ visible: boolean; pet: Pet | null }>({
    visible: false,
    pet: null,
  });
  const [imageViewer, setImageViewer] = useState<{ visible: boolean; image: string | null }>({
    visible: false,
    image: null,
  });

  const [shareFor, setShareFor] = useState<string | null>(null);

  const queryClient = useQueryClient();

  // A pet deleted a moment ago is already out of the list while «Отменить»
  // is still on offer. With it was the last one, the empty state would come
  // up under the bar and answer «no pets» about a deletion nobody has agreed
  // to yet, so the empty state waits until the bar is gone.
  const hiddenRecords = useHiddenRecords();

  const handleEditPet = (pet: Pet) => navigate(`/pets/${pet._id}/edit`);
  const handleAddPet = () => navigate('/pets/new');
  const handleDeleteClick = (pet: Pet) => setDeleteDialog({ visible: true, pet });

  const deletePet = useDeletePet();
  const leavePet = useLeavePet();
  // The same row action and question: the owner deletes the pet, anyone
  // else only stops seeing it.
  const confirmDelete = async () => {
    const pet = deleteDialog.pet;
    if (!pet) return;
    setDeleteDialog(prev => ({ ...prev, visible: false }));
    const remove = pet.current_user_is_owner ? deletePet : leavePet;
    await remove(pet).catch(() => undefined);
  };
  const leaving = !!deleteDialog.pet && !deleteDialog.pet.current_user_is_owner;
  // antd keeps the title a plain <div>: the name a screen reader says is set here, so both read the same.
  const deleteTitle = leaving ? 'Выйти из доступа?' : 'Удалить питомца?';

  return (
    <div className="page-container fab-page">
      <div className="max-width-container">
        <div className="safe-area-padding" style={{
          marginBottom: 'var(--spacing-lg)',
        }}>
          <div className="screen-head">
            <h1 className="screen-title display-headline" style={{ fontSize: 'var(--text-display)', margin: 0 }}>
              Мои питомцы
            </h1>
          </div>
        </div>

        <div className="safe-area-padding">
          <PendingInvites />
        </div>

        {isLoading ? (
          <div className="safe-area-padding" style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--spacing-md)',
            marginTop: 'var(--spacing-sm)',
          }}>
            <PetCardSkeleton />
            <PetCardSkeleton />
          </div>
        ) : isError ? (
          <LoadError what="питомцев" onRetry={refetchPets} />
        ) : pets.length === 0 && hiddenRecords.size === 0 ? (
          <EmptyState
            icon={Cat}
            title="Здесь будут ваши питомцы"
            description="Добавьте первого, и Petzy будет считать кормления, следить за весом и напоминать о лекарствах"
            actionLabel="Добавить питомца"
            onAction={handleAddPet}
          />
        ) : (
          <PullToRefresh
            onRefresh={async () => {
              hapticFeedback('medium');
              await queryClient.invalidateQueries({ queryKey: ['pets'] });
              await queryClient.refetchQueries({ queryKey: ['pets'] });
            }}
            headHeight={48}
          >
            <div className="safe-area-padding" style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--spacing-md)',
              marginTop: 'var(--spacing-sm)',
            }}>
              {pets.map((pet) => (
                <PetCard
                  key={pet._id}
                  pet={pet}
                  onEdit={() => handleEditPet(pet)}
                  onDelete={() => handleDeleteClick(pet)}
                  onShare={() => setShareFor(pet._id)}
                  onImageTap={(url) => setImageViewer({ visible: true, image: url })}
                />
              ))}
            </div>
          </PullToRefresh>
        )}
      </div>

      {/* A pet is added from the bottom right, as everything else in the app. */}
      <Fab
        label="Добавить питомца"
        onIntent={() => prefetchRoute('/pets/new', queryClient, null)}
        onClick={handleAddPet}
      />

      <Dialog
        visible={deleteDialog.visible}
        title={deleteTitle}
        aria-label={deleteTitle}
        content={
          !deleteDialog.pet
            ? ''
            : leaving
              ? `«${deleteDialog.pet.name}» пропадёт из вашего списка, а записи останутся у владельца. Он сможет пригласить вас снова`
              : <PetDeleteSummary pet={deleteDialog.pet} />
        }
        onClose={() => setDeleteDialog(prev => ({ ...prev, visible: false }))}
        afterClose={() => setDeleteDialog({ visible: false, pet: null })}
        actions={[
          {
            key: 'delete',
            text: leaving ? 'Выйти из доступа' : 'Удалить',
            danger: true,
            onClick: confirmDelete,
          },
          {
            key: 'cancel',
            text: 'Отмена',
            onClick: () => setDeleteDialog(prev => ({ ...prev, visible: false })),
          },
        ]}
      />

      <PetShareSheet visible={shareFor !== null} petId={shareFor} onClose={() => setShareFor(null)} />

      <ImageViewer
        image={imageViewer.image || ''}
        visible={imageViewer.visible}
        onClose={() => setImageViewer(prev => ({ ...prev, visible: false }))}
        afterClose={() => setImageViewer({ visible: false, image: null })}
      />
    </div>
  );
}


/**
 * Pet list row: photo (or species icon), name, meta chips. Tap opens the
 * edit form, swipe edits or deletes.
 */
function PetCard({
  pet,
  onEdit,
  onDelete,
  onShare,
  onImageTap,
}: {
  pet: Pet;
  onEdit: () => void;
  onDelete: () => void;
  onShare: () => void;
  onImageTap: (url: string) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectPet } = usePet();
  const age = computePetAge(pet.birth_date ?? '');
  const { icon: SpeciesIcon, gradient: speciesGradient } = getSpecies(pet.species);

  // Most recent weight for the chip — uses the same endpoint as the dashboard, seeded from cached card or feed.
  const weights = useQuery({
    ...petWeightSummaryQuery(pet._id),
    enabled: !!pet._id,
    initialData: (): EventListResponse | undefined => {
      const card = queryClient.getQueryData<MedicalCard>(['medical-card', pet._id]);
      if (card?.weight?.latest) {
        return {
          items: [
            {
              _id: `card-weight-${pet._id}`,
              pet_id: pet._id,
              type: 'weight',
              date_time: card.weight.latest.date,
              fields: { weight: card.weight.latest.value },
            },
          ],
          page: 1,
          page_size: 1,
          total: 1,
        };
      }
      const timeline = queryClient.getQueryData<InfiniteData<TimelinePage>>(['timeline', pet._id]);
      for (const page of timeline?.pages ?? []) {
        const hit = page.items.find((item) => item.record_type === 'weight' || item.type === 'weight');
        if (hit) return { items: [hit], page: 1, page_size: 1, total: 1 };
      }
      return undefined;
    },
    initialDataUpdatedAt: () => {
      const cardState = queryClient.getQueryState(['medical-card', pet._id]);
      if (cardState?.data) return cardState.dataUpdatedAt;
      const timelineState = queryClient.getQueryState(['timeline', pet._id]);
      return timelineState?.dataUpdatedAt;
    },
  });
  const lastWeight = weights.data?.items?.[0];

  // Swipe left → delete, swipe right → edit. Matches HistoryItem / MedicationsList.
  const leftAction: SwipeAction = {
    icon: <Pencil size={20} strokeWidth={2.4} />,
    label: 'Изменить',
    color: 'var(--app-accent)',
    onTrigger: onEdit,
  };
  // Only the owner can delete a pet (the backend refuses anyone else);
  // someone it's shared with gets «Выйти из доступа» in the same place instead.
  const rightAction: SwipeAction = pet.current_user_is_owner
    ? {
        icon: <Trash2 size={20} strokeWidth={2.4} />,
        label: 'Удалить',
        color: 'var(--app-danger-color)',
        onTrigger: onDelete,
      }
    : {
        icon: <LogOut size={20} strokeWidth={2.4} />,
        label: 'Выйти из доступа',
        color: 'var(--app-danger-color)',
        onTrigger: onDelete,
      };

  const Avatar = pet.photo_url ? 'button' : 'div';
  // The pet's look shows in its row too: the frame round the photo and the colour of the row, as on its card.
  const look = petLookOf(pet);
  const frame = petFrameStyle(look.frame, 72 / 112);

  return (
    <SwipeableRow leftAction={leftAction} rightAction={rightAction} itemLabel={pet.name}>
      {/* Clean two-zone M3 card: top zone opens edit, bottom tonal pill bar gives direct access to Medical Card / Look / Share. */}
      <button
        type="button"
        className="card-soft card-soft--interactive"
        {...petAccentAttr(look)}
        aria-label={`Изменить питомца ${pet.name}`}
        style={{ padding: '16px', cursor: 'pointer', width: '100%', font: 'inherit', color: 'inherit', textAlign: 'left' }}
        onPointerEnter={() => prefetchRoute(`/pets/${pet._id}/edit`, queryClient, pet._id)}
        onPointerDown={() => prefetchRoute(`/pets/${pet._id}/edit`, queryClient, pet._id)}
        onFocus={() => prefetchRoute(`/pets/${pet._id}/edit`, queryClient, pet._id)}
        onClick={onEdit}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-md)' }}>
          <Avatar
            {...(pet.photo_url
              ? {
                  type: 'button' as const,
                  onClick: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    onImageTap(pet.photo_url as string);
                  },
                  'aria-label': `Открыть фото ${pet.name}`,
                }
              : { 'aria-hidden': true })}
            style={{
              position: 'relative',
              flexShrink: 0,
              width: '72px',
              height: '72px',
              borderRadius: 'var(--md-sys-shape-corner-large)',
              overflow: 'hidden',
              padding: 0,
              border: 'none',
              background: 'none',
              cursor: pet.photo_url ? 'pointer' : 'default',
              ...frame.box,
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: 'var(--tile-brown)',
                backgroundImage: pet.photo_url ? undefined : speciesGradient,
              }}
            />
            {pet.photo_url ? (
              <PetPhotoFill
                src={pet.photo_url}
                alt={pet.name}
                size={72}
                species={pet.species}
                crop={petCropOf(look)}
                style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0, cursor: 'pointer', ...frame.image }}
              />
            ) : (
              <div
                aria-hidden
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--app-text-on-dark)',
                  opacity: 0.9,
                }}
              >
                <SpeciesIcon size={34} strokeWidth={1.5} style={{ display: 'block' }} />
              </div>
            )}
          </Avatar>

          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div
              className="display-headline"
              style={{
                fontSize: 'var(--text-card-title)',
                lineHeight: 1.3,
                fontWeight: 600,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                overflowWrap: 'anywhere',
              }}
            >
              {pet.name}
            </div>
            <div
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--md-sys-color-on-surface-variant)',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                overflowWrap: 'anywhere',
              }}
            >
              {[age, pet.breed?.toLowerCase(), genderLabel(pet.gender).toLowerCase()].filter(Boolean).join(', ') || speciesLabel(pet.species) || 'Возраст и порода не указаны'}
            </div>
            {(lastWeight || (pet.current_user_is_owner === false && pet.owner) || (pet.current_user_is_owner && pet.shared_with && pet.shared_with.length > 0)) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px', alignItems: 'center' }}>
                {lastWeight && (
                  <span
                    className="chip"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: 'var(--text-xs)',
                      borderRadius: 'var(--md-sys-shape-corner-small)',
                      background: 'var(--md-sys-color-surface-container-high)',
                      color: 'var(--md-sys-color-on-surface-variant)',
                    }}
                  >
                    <Scale size={13} strokeWidth={2.2} style={{ display: 'block' }} aria-hidden />
                    {formatAmount(Number(lastWeight.fields?.weight))} кг
                  </span>
                )}
                {pet.current_user_is_owner === false && pet.owner && (
                  <span
                    className="chip"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: 'var(--text-xs)',
                      borderRadius: 'var(--md-sys-shape-corner-small)',
                      background: 'var(--md-sys-color-surface-container-high)',
                      color: 'var(--md-sys-color-on-surface-variant)',
                    }}
                  >
                    <UserAvatar username={pet.owner} size={16} />
                    {`Владелец: ${pet.owner}`}
                  </span>
                )}
                {pet.current_user_is_owner && pet.shared_with && pet.shared_with.length > 0 && (
                  <span
                    className="chip"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: 'var(--text-xs)',
                      borderRadius: 'var(--md-sys-shape-corner-small)',
                      background: 'var(--md-sys-color-surface-container-high)',
                      color: 'var(--md-sys-color-on-surface-variant)',
                    }}
                  >
                    <div style={{ display: 'flex' }}>
                      {pet.shared_with.slice(0, 3).map((username, i) => (
                        <UserAvatar
                          key={username}
                          username={username}
                          size={16}
                          style={i > 0 ? { marginLeft: -4, border: '1.5px solid var(--app-card-background)' } : undefined}
                        />
                      ))}
                      {pet.shared_with.length > 3 && (
                        <span style={{ marginLeft: 'var(--spacing-xs)' }}>+{pet.shared_with.length - 3}</span>
                      )}
                    </div>
                    {`Общий доступ${pet.shared_with.length > 1 ? ` (${pet.shared_with.length})` : ''}`}
                  </span>
                )}
              </div>
            )}
          </div>
          <span style={{ alignSelf: 'center' }}><CardChevron /></span>
        </div>

        {/* Horizontal M3 tonal pill action row beneath a subtle divider */}
        <div
          style={{
            marginTop: 'var(--spacing-md)',
            paddingTop: 'var(--spacing-sm)',
            borderTop: '1px solid var(--md-sys-color-outline-variant)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px',
          }}
        >
          <button
            type="button"
            className="btn-tonal touch-target"
            onPointerEnter={() => prefetchRoute(`/pets/${pet._id}/medical-card`, queryClient, pet._id)}
            onPointerDown={() => prefetchRoute(`/pets/${pet._id}/medical-card`, queryClient, pet._id)}
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/pets/${pet._id}/medical-card`);
            }}
            style={{
              minHeight: 36,
              padding: '0 8px',
              gap: '4px',
              fontSize: 'var(--text-xs)',
              whiteSpace: 'nowrap',
            }}
          >
            <FileHeart size={13} strokeWidth={2.1} style={{ display: 'block' }} aria-hidden />
            Медкарта
          </button>
          {pet.current_user_is_owner && (
            <button
              type="button"
              className="tap-feedback touch-target"
              aria-label={`Оформление: ${pet.name}`}
              onPointerEnter={() => prefetchRoute('/pet-look', queryClient, pet._id)}
              onPointerDown={() => prefetchRoute('/pet-look', queryClient, pet._id)}
              onClick={(e) => {
                e.stopPropagation();
                selectPet(pet);
                navigate('/pet-look');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: 36,
                padding: '0 8px',
                gap: '4px',
                border: 'none',
                borderRadius: 'var(--md-sys-shape-corner-full)',
                background: 'transparent',
                color: 'var(--md-sys-color-on-surface-variant)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-xs)',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              <Palette size={13} strokeWidth={2.1} style={{ display: 'block' }} aria-hidden />
              Оформление
            </button>
          )}
          {pet.current_user_is_owner && (
            <button
              type="button"
              className="tap-feedback touch-target"
              aria-label={`Поделиться: ${pet.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onShare();
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: 36,
                padding: '0 8px',
                gap: '4px',
                border: 'none',
                borderRadius: 'var(--md-sys-shape-corner-full)',
                background: 'transparent',
                color: 'var(--md-sys-color-on-surface-variant)',
                fontFamily: 'inherit',
                fontSize: 'var(--text-xs)',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              <Share2 size={13} strokeWidth={2.1} style={{ display: 'block' }} aria-hidden />
              Поделиться
            </button>
          )}
        </div>
      </button>
    </SwipeableRow>
  );
}
