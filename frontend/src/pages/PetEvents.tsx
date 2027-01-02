/**
 * «Типы записей питомца»: which records the pet's «+» offers and in what order. The one place for it, and it is the pet's own:
 * a litter tray for a cat, a water change for a fish.
 *
 * The list is what is on the «+», in its order, with a handle to drag and a cross to take one off. The rest of the catalogue
 * is not a wall of switches but a sheet to pick from («Добавить тип записи»), searched and grouped, with what suits this kind of
 * animal first. Every change is saved at once, as it is made.
 */
import { createElement, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { MdButton, mdConfirm } from '../components/md';
import { GripVertical, LayoutGrid, Plus, X } from 'lucide-react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import { usePet } from '../hooks/usePet';
import { usePetTilesSettings } from '../hooks/usePetTilesSettings';
import { useEventTypes } from '../hooks/useEventTypes';
import { EmptyState } from '../components/EmptyState';
import { EventCatalogSheet } from '../components/EventCatalogSheet';
import { LoadError } from '../components/LoadError';
import { LoadingSpinner } from '../components/LoadingSpinner';
import type { EventType } from '../services/eventTypes.service';
import { buildTiles, byTileOrder, isAllBuiltinsDefault, isTileShown } from '../utils/tilesConfig';
import { defaultTilesFor, getSpecies } from '../utils/species';
import { getEventIcon } from '../utils/iconRegistry';
import { pastelColorMap } from '../utils/constants';
import { showToast } from '../utils/toast';
import { showSnackbar } from '../utils/snackbar';

function Row({ type, index, onRemove }: { type: EventType; index: number; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: type.key });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
        zIndex: isDragging ? 10 : 'auto',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        minHeight: 56,
        background: isDragging ? 'var(--pet-scene-bg, var(--app-page-background))' : 'transparent',
        borderTop: index > 0 ? '1px solid var(--app-divider-color)' : 'none',
      }}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Переместить: ${type.label}`}
        style={{ width: 44, height: 56, marginLeft: -12, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', color: 'var(--app-text-tertiary)', cursor: 'grab', touchAction: 'none' }}
      >
        <GripVertical size={20} strokeWidth={2} aria-hidden />
      </button>
      <span aria-hidden className="pill-icon pill-icon--feed" style={{ '--pill-bg': pastelColorMap[type.color] ?? 'var(--tile-blue)' } as CSSProperties}>
        {/* A fixed set of module-level icons: createElement, not a component made during render (see PetImage). */}
        {createElement(getEventIcon(type.icon), { size: 18, strokeWidth: 1.75 })}
      </span>
      <span style={{ flex: 1, minWidth: 0, padding: '0 12px', fontWeight: 500, overflowWrap: 'anywhere' }}>{type.label}</span>
      <button
        type="button"
        className="tap-feedback"
        aria-label={`Убрать из окна «+»: ${type.label}`}
        onClick={onRemove}
        style={{ width: 'var(--touch-min)', height: 'var(--touch-min)', marginRight: -10, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', color: 'var(--app-text-secondary)', cursor: 'pointer' }}
      >
        <X size={18} strokeWidth={2.2} aria-hidden />
      </button>
    </div>
  );
}

export function PetEvents() {
  const navigate = useNavigate();
  const { selectedPetId, getSelectedPet, isLoading: petsLoading, isError: petsError, refetchPets } = usePet();
  const { eventTypes } = useEventTypes();
  const { tilesSettings, saveSettings } = usePetTilesSettings(selectedPetId);
  const [catalogOpen, setCatalogOpen] = useState(false);
  // The events are the owner's to set (the server refuses anyone else): a member sees them, not a list that snaps back.
  const readOnly = getSelectedPet?.current_user_is_owner === false;
  const species = getSpecies(getSelectedPet?.species);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const typesByKey = useMemo(() => new Map(eventTypes.map((t) => [t.key, t])), [eventTypes]);
  const shown = useMemo(
    () =>
      byTileOrder(
        buildTiles(eventTypes).filter((t) => t.isTile !== false && isTileShown(tilesSettings, t.id, getSelectedPet?.species)),
        tilesSettings,
      )
        .map((t) => typesByKey.get(t.id))
        .filter((t): t is EventType => !!t),
    [eventTypes, tilesSettings, typesByKey, getSelectedPet?.species],
  );
  const shownKeys = shown.map((t) => t.key);
  const offered = useMemo(() => eventTypes.filter((t) => !shownKeys.includes(t.key)), [eventTypes, shownKeys]);

  // What was stored for the types that are not shown (and medications) keeps its place after those that are.
  const withRest = (keys: string[]) => [...keys, ...tilesSettings.order.filter((k) => !keys.includes(k))];

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = shownKeys.indexOf(String(active.id));
    const to = shownKeys.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    saveSettings({ ...tilesSettings, order: withRest(arrayMove(shownKeys, from, to)) });
  };

  const add = (key: string) => {
    const baseVisible = isAllBuiltinsDefault(tilesSettings) ? defaultTilesFor(getSelectedPet?.species).visible : tilesSettings.visible;
    saveSettings({ order: withRest([...shownKeys, key]), visible: { ...baseVisible, [key]: true } });
    showToast.success(`Добавлено: ${typesByKey.get(key)?.label ?? key}`);
  };

  // Taking an event off the «+» is undone the same way adding it is, with a bar and «Вернуть»: one tap on the
  // cross used to take it away for good, and the only way back was searching the whole catalogue for it.
  const remove = (key: string) => {
    const label = typesByKey.get(key)?.label ?? key;
    const baseVisible = isAllBuiltinsDefault(tilesSettings) ? defaultTilesFor(getSelectedPet?.species).visible : tilesSettings.visible;
    const without = { order: withRest(shownKeys), visible: { ...baseVisible, [key]: false } };
    saveSettings(without);
    showSnackbar({
      message: `Убрано из «+»: ${label}`,
      tone: 'success',
      action: {
        label: 'Вернуть',
        run: () => saveSettings({ order: withRest([...shownKeys, key]), visible: { ...baseVisible, [key]: true } }),
      },
    });
  };

  const resetToKind = async () => {
    const sure = await mdConfirm({
      'aria-label': 'Вернуть набор типов записей?',
      content: `Вернуть набор типов записей для ${species.forWhom}? Порядок и состав станут такими, какими были у нового питомца`,
      confirmText: 'Вернуть',
      cancelText: 'Оставить',
    });
    if (!sure) return;
    // The person's own events keep the place they had: returning the set for this kind of animal is about the
    // built-in ones, and it used to push a custom event they had taken off the «+» back into it.
    const defaults = defaultTilesFor(getSelectedPet?.species);
    const ownKeys = Object.keys(tilesSettings.visible).filter((k) => !(k in defaults.visible));
    saveSettings({
      order: [...defaults.order, ...ownKeys.filter((k) => tilesSettings.visible[k])],
      visible: { ...defaults.visible, ...Object.fromEntries(ownKeys.map((k) => [k, tilesSettings.visible[k]])) },
    });
  };

  return (
    <div className="page-container page-container--bottom-cta">
      <div className="max-width-container">
        <div className="safe-area-padding" style={{ marginBottom: 'var(--space-screen-head)' }}>
          <div className="screen-head">
            <h1 className="screen-title">Кнопки в меню «+»</h1>
          </div>
          {getSelectedPet && (
            <>
              <p className="pet-subline">
                Питомец: <strong className="pet-name">{getSelectedPet.name}</strong>
              </p>
              <p style={{ margin: 'var(--spacing-2xs) 0 0', fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--app-text-secondary)' }}>
                Какие записи предлагает «+» и в каком порядке
              </p>
            </>
          )}
        </div>

        {/* The pet's own settings come with the roster: «Пока ничего» must not be said about a
            pet whose events are still on the way, nor about a request that failed. */}
        {petsLoading ? (
          <LoadingSpinner />
        ) : petsError ? (
          <LoadError what="типы записей питомца" onRetry={() => void refetchPets()} />
        ) : !selectedPetId ? (
          <EmptyState icon={LayoutGrid} title="Сначала выберите питомца" description="Типы записей настраиваются отдельно для каждого питомца" actionLabel="К питомцам" onAction={() => navigate('/pets')} />
        ) : (
          <div className="safe-area-padding" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            {readOnly && (
              <p role="note" style={{ margin: '0 0 var(--spacing-md)', color: 'var(--app-text-secondary)' }}>
                Типы записей меняет владелец питомца
              </p>
            )}
            <div {...(readOnly ? { inert: '' } : {})} style={{ flex: 1, display: 'flex', flexDirection: 'column', ...(readOnly ? { opacity: 0.7 } : {}) }}>
              <h2 className="section-header" style={{ marginBottom: 'var(--space-section-title)' }}>
                В окне «+»: {shown.length}
              </h2>
              <div>
                {shown.length === 0 ? (
                  <p style={{ margin: 0, padding: 'var(--spacing-sm) 0', color: 'var(--app-text-secondary)' }}>Пока ничего. Добавьте типы записей, которые вы добавляете чаще всего</p>
                ) : (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                    <SortableContext items={shownKeys} strategy={verticalListSortingStrategy}>
                      <div>
                        {shown.map((type, index) => (
                          <Row key={type.key} type={type} index={index} onRemove={() => remove(type.key)} />
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                )}
              </div>

              <div className="page-bottom-action page-bottom-action--sticky">
                <MdButton
                  block
                  size="large"
                  icon={<Plus size={18} strokeWidth={2.4} />}
                  onClick={() => setCatalogOpen(true)}
                >
                  Добавить тип записи
                </MdButton>

                <button
                  type="button"
                  className="tap-feedback"
                  onClick={() => void resetToKind()}
                  style={{ width: '100%', minHeight: 'var(--touch-min)', margin: 'var(--spacing-sm) 0 0', background: 'none', border: 'none', font: 'inherit', fontSize: 'var(--text-sm)', fontWeight: 500, color: 'var(--app-text-secondary)', cursor: 'pointer' }}
                >
                  Вернуть набор для {species.forWhom}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <EventCatalogSheet
        visible={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        types={offered}
        suggested={species.suggested}
        speciesLabel={species.forWhom}
        onAdd={add}
      />
    </div>
  );
}
