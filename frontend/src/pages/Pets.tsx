import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MdDialog, MdImageViewer } from '../components/md';
import { AppPullToRefresh } from '../components/AppPullToRefresh';
import { Check, Pencil, Trash2, Cat, LogOut, Users } from 'lucide-react';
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
import { PetPhotoFill } from '../components/PetPhotoFill';
import { petAccentAttr, petCropOf, petFrameStyle, petLookOf } from '../utils/petLook';
import { PetCardSkeleton } from '../components/Skeletons';
import { SwipeableRow, type SwipeAction } from '../components/SwipeableRow';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/LoadError';
import { Fab } from '../components/Fab';
import { formatAmount } from '../utils/stock';
import { PetShareSheet } from '../components/PetShareSheet';
import { PetDeleteSummary } from '../components/PetDeleteSummary';
import { useHiddenRecords } from '../utils/deferredDelete';
import { prefetchRoute } from '../utils/routePrefetch';
import { showToast } from '../utils/toast';

export function Pets() {
  const navigate = useNavigate();
  const { pets, selectedPetId, selectPet, isLoading, isError, refetchPets } = usePet();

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
          marginBottom: 'var(--space-screen-head)',
        }}>
          <div className="screen-head">
            <h1 className="screen-title screen-title--display display-headline">
              Мои питомцы
            </h1>
          </div>
        </div>

        <div className="safe-area-padding">
          <PendingInvites />
        </div>

        {isLoading ? (
          <div className="safe-area-padding flat-list">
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
          <AppPullToRefresh
            onRefresh={async () => {
              await queryClient.invalidateQueries({ queryKey: ['pets'] });
              await queryClient.refetchQueries({ queryKey: ['pets'] });
            }}
          >
            <div className="safe-area-padding flat-list">
              {pets.map((pet) => (
                <PetCard
                  key={pet._id}
                  pet={pet}
                  isSelected={pets.length >= 2 && pet._id === selectedPetId}
                  canSelect={pets.length >= 2}
                  onSelect={() => {
                    if (pet._id !== selectedPetId) {
                      selectPet(pet);
                      showToast.success(`Выбран питомец: ${pet.name}`);
                    }
                  }}
                  onEdit={() => handleEditPet(pet)}
                  onDelete={() => handleDeleteClick(pet)}
                  onShare={() => setShareFor(pet._id)}
                  onImageTap={(url) => setImageViewer({ visible: true, image: url })}
                />
              ))}
            </div>
          </AppPullToRefresh>
        )}
      </div>

      {/* A pet is added from the bottom right, as everything else in the app. */}
      <Fab
        label="Добавить питомца"
        text="Питомец"
        onIntent={() => prefetchRoute('/pets/new', queryClient, null)}
        onClick={handleAddPet}
      />

      <MdDialog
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

      <MdImageViewer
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
  isSelected,
  canSelect,
  onSelect,
  onEdit,
  onDelete,
  onShare,
  onImageTap,
}: {
  pet: Pet;
  isSelected: boolean;
  canSelect: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onShare: () => void;
  onImageTap: (url: string) => void;
}) {
  const queryClient = useQueryClient();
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
      if (pet.latest_weight !== undefined) {
        return pet.latest_weight !== null
          ? {
              items: [
                {
                  _id: `pet-weight-${pet._id}`,
                  pet_id: pet._id,
                  type: 'weight',
                  date_time: '',
                  fields: { weight: pet.latest_weight },
                },
              ],
              page: 1,
              page_size: 1,
              total: 1,
            }
          : { items: [], page: 1, page_size: 1, total: 0 };
      }
      return undefined;
    },
    initialDataUpdatedAt: () => {
      const cardState = queryClient.getQueryState(['medical-card', pet._id]);
      if (cardState?.data) return cardState.dataUpdatedAt;
      const timelineState = queryClient.getQueryState(['timeline', pet._id]);
      if (timelineState?.data) return timelineState.dataUpdatedAt;
      if (pet.latest_weight !== undefined) return queryClient.getQueryState(['pets'])?.dataUpdatedAt;
      return undefined;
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
    <SwipeableRow leftAction={leftAction} rightAction={rightAction} itemLabel={pet.name} menuVisible>
      {/* Clean two-zone M3 card: top zone opens edit, bottom tonal pill bar gives direct access to Medical Card / Look / Share. */}
      <div
        role="button"
        tabIndex={0}
        className="card-soft card-soft--interactive"
        {...petAccentAttr(look)}
        aria-label={canSelect ? (isSelected ? `Выбранный питомец ${pet.name}` : `Выбрать питомца ${pet.name}`) : `Изменить питомца ${pet.name}`}
        aria-pressed={canSelect ? isSelected : undefined}
        style={{
          padding: 'var(--spacing-lg) 0',
          cursor: 'pointer',
          width: '100%',
          font: 'inherit',
          color: 'inherit',
          textAlign: 'left',
          borderRadius: 'var(--radius-md)',
          background: isSelected ? 'var(--md-sys-color-surface-container-low)' : undefined,
        }}
        onPointerEnter={() => prefetchRoute(`/pets/${pet._id}/edit`, queryClient, pet._id)}
        onPointerDown={() => prefetchRoute(`/pets/${pet._id}/edit`, queryClient, pet._id)}
        onFocus={() => prefetchRoute(`/pets/${pet._id}/edit`, queryClient, pet._id)}
        onClick={canSelect ? onSelect : onEdit}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (canSelect) onSelect();
            else onEdit();
          }
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-md)', paddingRight: '40px' }}>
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
              borderRadius: 'var(--radius-md)',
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
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-xs)',
                flexWrap: 'wrap',
                fontSize: 'var(--text-card-title)',
                lineHeight: 1.3,
                fontWeight: 600,
                overflowWrap: 'anywhere',
              }}
            >
              <span>{pet.name}</span>
              {isSelected && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 'var(--text-xs)',
                    fontWeight: 600,
                    lineHeight: 1.2,
                    color: 'var(--app-accent-deep)',
                    background: 'var(--app-accent-soft)',
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-pill)',
                  }}
                >
                  <Check size={12} strokeWidth={2.5} aria-hidden />
                  Выбран
                </span>
              )}
            </div>
            <div
              style={{
                fontSize: 'var(--text-sm)',
                lineHeight: 1.4,
                color: 'var(--md-sys-color-on-surface-variant)',
                overflowWrap: 'anywhere',
              }}
            >
              {[
                age,
                pet.breed?.toLowerCase(),
                genderLabel(pet.gender).toLowerCase(),
                lastWeight ? `${formatAmount(Number(lastWeight.fields?.weight))} кг` : '',
              ]
                .filter(Boolean)
                .join(', ') || speciesLabel(pet.species) || 'Возраст и порода не указаны'}
            </div>
            {pet.current_user_is_owner === false && pet.owner && (
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--md-sys-color-on-surface-variant)' }}>
                {`Доступ открыл: ${pet.member_names?.[pet.owner]?.trim() || pet.owner}`}
              </div>
            )}
            {pet.current_user_is_owner && pet.shared_with && pet.shared_with.length > 0 && (
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--md-sys-color-on-surface-variant)' }}>
                {`Доступ у: ${pet.shared_with.map((u) => pet.member_names?.[u]?.trim() || u).join(', ')}`}
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)', marginTop: 'var(--spacing-xs)', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="pet-summary__share tap-feedback touch-target"
                aria-label={`Изменить питомца ${pet.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit();
                }}
              >
                <Pencil size={14} strokeWidth={2} style={{ display: 'block', flexShrink: 0 }} aria-hidden />
                <span>Изменить</span>
              </button>
              {pet.current_user_is_owner && (
                <button
                  type="button"
                  className="pet-summary__share tap-feedback touch-target"
                  aria-label={`Доступ для семьи: ${pet.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onShare();
                  }}
                >
                  <Users size={15} strokeWidth={2} style={{ display: 'block', flexShrink: 0 }} aria-hidden />
                  <span>Семья</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </SwipeableRow>
  );
}
