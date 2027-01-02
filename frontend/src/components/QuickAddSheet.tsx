/**
 * The feed's «+»: the pet's record types as tiles, plus the doors to the clinical records, the rest of the catalogue and the
 * settings of the window. It is the shared AddSheet, the same look as the medical card's and the Documents'.
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, FileText, Pill, SlidersHorizontal, Stethoscope } from 'lucide-react';

import { buildTiles, byTileOrder, isTileShown } from '../utils/tilesConfig';
import { buildEventDisplayConfigs } from '../utils/eventDisplay';
import { getSpecies, suggestedFirst } from '../utils/species';
import { useEventTypes } from '../hooks/useEventTypes';
import { usePetTilesSettings } from '../hooks/usePetTilesSettings';
import { usePet } from '../hooks/usePet';
import { loadHealthRecordForm, loadMedicalRecordForm, loadPetEvents } from '../utils/routePrefetch';
import { AddLink, AddSheet, AddTile, AddTiles } from './AddSheet';
import { FormPetBadge } from './FormPetBadge';

interface QuickAddSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function QuickAddSheet({ visible, onClose }: QuickAddSheetProps) {
  const navigate = useNavigate();
  const { selectedPetId, selectedPetName, getSelectedPet, selectPet } = usePet();
  const { tilesSettings } = usePetTilesSettings(selectedPetId);
  const { eventTypes } = useEventTypes();
  const displayConfigs = useMemo(() => buildEventDisplayConfigs(eventTypes), [eventTypes]);

  const tiles = byTileOrder(
    buildTiles(eventTypes).filter((t) => t.isTile !== false && isTileShown(tilesSettings, t.id, getSelectedPet?.species)),
    tilesSettings,
  );
  // The types this pet does not show as tiles: a one-off record of one of them is logged from here, without adding the type to
  // the pet first.
  // The ones that suit this kind of animal come first: a cat's list does not open on a terrarium's lamp.
  const others = suggestedFirst(
    buildTiles(eventTypes).filter((t) => t.isTile !== false && !isTileShown(tilesSettings, t.id, getSelectedPet?.species)),
    getSpecies(getSelectedPet?.species).suggested,
  );
  const [othersOpen, setOthersOpen] = useState(false);
  const isOwner = getSelectedPet?.current_user_is_owner !== false;
  useEffect(() => {
    if (!visible) return;
    void loadHealthRecordForm().catch(() => undefined);
    void loadMedicalRecordForm().catch(() => undefined);
    void loadPetEvents().catch(() => undefined);
  }, [visible]);
  // The list of the others closes with the sheet: the next opening starts with the pet's own tiles.
  const close = () => {
    setOthersOpen(false);
    onClose();
  };

  const renderTiles = (list: typeof tiles) => (
    <AddTiles>
      {list.map((tile) => (
        <AddTile
          key={tile.id}
          label={tile.title}
          icon={displayConfigs[tile.id]?.icon}
          color={tile.color}
          onClick={() => {
            close();
            navigate(`/form/${tile.id}`);
          }}
        />
      ))}
    </AddTiles>
  );

  return (
    <AddSheet
      visible={visible}
      onClose={close}
      maxHeight="85vh"
    >
      {selectedPetName && (
        <FormPetBadge
          pet={getSelectedPet}
          fallbackName={selectedPetName}
          canSwitch
          inlinePicker
          className="form-pet-byline form-pet-byline--sheet"
          onSelect={(p) => selectPet(p)}
        />
      )}
      {tiles.length === 0 && (
        // Every tile is hidden in the settings: said, with the way back, not an empty sheet.
        <div className="addsheet__note">
          <p style={{ margin: '0 0 var(--spacing-md)' }}>В окне «+» ничего нет: добавьте типы записей питомца</p>
          <AddLink
            onClick={() => {
              close();
              navigate('/pet-events');
            }}
          >
            Добавить типы записей
          </AddLink>
        </div>
      )}

      {tiles.length > 0 && <div className="addsheet__group-label">Ежедневный уход</div>}
      {renderTiles(tiles)}

      {/* Secondary actions grouped cleanly beneath a hairline divider with directional cues. */}
      {(selectedPetId || (tiles.length > 0 && (others.length > 0 || isOwner))) && (
        <div className="addsheet__links">
          {selectedPetId && (
            <>
              <div className="addsheet__group-label">Здоровье и документы</div>
              <div className="addsheet__med-group">
                <AddLink
                  icon={Pill}
                  trailing="chevron"
                  onClick={() => {
                    close();
                    navigate('/medications');
                  }}
                >
                  Лекарство: отметить или добавить
                </AddLink>
                <AddLink
                  icon={Stethoscope}
                  trailing="chevron"
                  onClick={() => {
                    close();
                    navigate(`/pets/${selectedPetId}/medical-records/new`);
                  }}
                >
                  Прививка, визит или обработка
                </AddLink>
                <AddLink
                  icon={FileText}
                  trailing="chevron"
                  onClick={() => {
                    close();
                    navigate('/documents/new');
                  }}
                >
                  Фото ветпаспорта, анализ или PDF
                </AddLink>
              </div>
            </>
          )}

          {tiles.length > 0 && others.length > 0 && !othersOpen && (
            <AddLink icon={ChevronDown} expanded={false} onClick={() => setOthersOpen(true)}>
              Другие записи
            </AddLink>
          )}

          {tiles.length > 0 && isOwner && (
            <AddLink
              icon={SlidersHorizontal}
              trailing="chevron"
              onClick={() => {
                close();
                navigate('/pet-events');
              }}
            >
              Настроить кнопки в меню «+»
            </AddLink>
          )}
        </div>
      )}

      {(othersOpen || (tiles.length === 0 && others.length > 0)) && (
        <>
          <h3 className="addsheet__subtitle">Другие записи</h3>
          {renderTiles(others)}
        </>
      )}
    </AddSheet>
  );
}
