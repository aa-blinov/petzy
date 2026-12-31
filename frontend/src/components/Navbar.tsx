import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Popup } from 'antd-mobile';
import { usePet } from '../hooks/usePet';
import { alertText, usePetAlerts } from '../hooks/usePetAlerts';
import { CheckOutline, DownOutline, LeftOutline } from 'antd-mobile-icons';
import { hapticFeedback } from '../utils/haptic';
import { PetImage } from './PetImage';
import { getSpecies, speciesLabel } from '../utils/species';
import type { Pet } from '../services/pets.service';
import { goBack, isMainTabPath, medicalCardPetId } from '../utils/navigation';
import { isPublicPage } from '../utils/publicPages';
import { petAccentAttr, petLookOf } from '../utils/petLook';
import { prefetchPetData, prefetchRoute, prefetchRouteCode } from '../utils/routePrefetch';

export function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedPetName, selectPet, pets, selectedPetId, isFetched } = usePet();
  const [searchParams, setSearchParams] = useSearchParams();
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pendingNavigate, setPendingNavigate] = useState<string | null>(null);
  // A link from a notification names its pet (/?pet=<id>): that pet is chosen, then the address is cleaned.
  useEffect(() => {
    const wanted = searchParams.get('pet');
    if (!wanted || !isFetched) return;
    const pet = pets.find((p) => p._id === wanted);
    if (pet && pet._id !== selectedPetId) selectPet(pet);
    const rest = new URLSearchParams(searchParams);
    rest.delete('pet');
    setSearchParams(rest, { replace: true });
  }, [searchParams, setSearchParams, isFetched, pets, selectedPetId, selectPet]);
  const hiddenPage = isPublicPage(location.pathname) || location.pathname === '/welcome';
  // With one pet there is no switcher to mark; with several, something overdue on a pet that is not chosen is
  // shown on the switcher (a dot) and, once it is open, on that pet (in words).
  const alerts = usePetAlerts(pets, pets.length >= 2 && !hiddenPage);
  const elsewhere = pets.some((pet) => pet._id !== selectedPetId && alertText(alerts.get(pet._id)));

  const handlePetSelect = (pet: Pet) => {
    hapticFeedback('light');
    selectPet(pet);
    setPickerVisible(false);
    // On a pet's medical card the switcher changes the card to the other pet's, not only the pet chosen.
    if (medicalCardPetId(location.pathname)) navigate(`/pets/${pet._id}/medical-card`, { replace: true });
  };

  useEffect(() => {
    if (!pickerVisible) return;
    prefetchRouteCode('/pets');
    pets
      .filter((p) => p._id !== selectedPetId)
      .slice(0, 3)
      .forEach((p) => prefetchPetData(queryClient, p, location.pathname));
  }, [pickerVisible, pets, selectedPetId, queryClient, location.pathname]);

  // Back to the earlier page of the app, or the feed when this screen was opened straight from a link.
  const handleBack = () => goBack(navigate, '/');

  // Login and onboarding own the whole viewport
  if (isPublicPage(location.pathname) || location.pathname === '/welcome') {
    return null;
  }

  // Show back button only on pages that are not main tabs
  const isMainTab = isMainTabPath(location.pathname) || location.pathname === '';

  // The pet switcher only belongs on screens whose content is scoped to
  // one pet, or on the other main tabs for a consistent topbar — not on
  // secondary/form screens: in the admin panel it controls nothing, and
  // inside a form it silently repointed the record being edited at a
  // different animal. Settings has both reasons to carry it: it's a main
  // tab like the others, and one of its own rows (dashboard tile order)
  // is itself per-pet. So do the three settings screens that change one
  // pet (its look, its events, its form defaults) and the History screen,
  // which is that pet's records with no pet card under its header: the
  // name is shown even for the only pet, the picker from the second one.
  const PET_SCOPED_PATH = /^\/(history|pet-events|pet-look|form-defaults)$/;
  const showPetSwitcher = isMainTab || PET_SCOPED_PATH.test(location.pathname);
  const canSwitchPet = pets.length >= 2;

  const logo = (
    <div
      style={{
        fontFamily: 'var(--app-font-bubble)',
        fontSize: '28px',
        fontWeight: 700,
        background: 'var(--app-brand-gradient)',
        WebkitBackgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        letterSpacing: '-0.5px',
        display: 'flex',
        alignItems: 'center',
        filter: 'drop-shadow(var(--app-shadow-light))'
      }}
    >
      Petzy
    </div>
  );

  // Main tabs show the logo; every other screen gets a back button.
  const leftContent = isMainTab ? (
    logo
  ) : (
    <button type="button" className="app-navbar__back" aria-label="Назад" onClick={handleBack}>
      <LeftOutline aria-hidden />
    </button>
  );

  const rightContent = !showPetSwitcher ? null : (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end', height: '100%', minWidth: 0, maxWidth: '100%' }}>
      {/* Single-pet households get nothing on the tabs — the name already sits on the pet card right
          below, so a label there duplicated it. On the History screen there is no pet card, so the name
          is shown even for the only pet, and the picker appears from the second pet onwards, where the name
          finally carries information. */}
      {selectedPetName && (canSwitchPet || PET_SCOPED_PATH.test(location.pathname)) && (
        <>
          <button
            type="button"
            className="tap-feedback touch-target"
            onClick={
              canSwitchPet
                ? () => {
                    hapticFeedback('light');
                    setPickerVisible(true);
                  }
                : undefined
            }
            aria-label={canSwitchPet ? `${selectedPetName}, сменить питомца${elsewhere ? ', у другого питомца есть просроченное' : ''}` : selectedPetName}
            style={{
              position: 'relative',
              height: '36px',
              // A long name ("Сэр Бартоломью Пушистый Третий…") pushed the
              // logo off-screen and clipped from the left; cap the chip.
              maxWidth: '100%',
              minWidth: 0,
              padding: '0 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-sm)',
              cursor: 'pointer',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--app-page-background)',
              border: '1px solid var(--app-border-color)',
              transition: 'border-color var(--motion-duration-fast) var(--motion-ease-standard), background-color var(--motion-duration-fast) var(--motion-ease-standard)',
              boxShadow: 'inset 0 1px 2px var(--app-white-05), var(--app-shadow-light)',
              color: 'inherit',
              font: 'inherit',
            }}
          >
            <span
              style={{
                fontSize: 'var(--text-md)',
                fontWeight: 500,
                color: 'var(--app-text-color)',
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {selectedPetName}
            </span>
            {canSwitchPet && <DownOutline aria-hidden style={{ fontSize: '10px', color: 'var(--app-text-secondary)', flexShrink: 0 }} />}
            {elsewhere && <span className="app-switcher-dot" aria-hidden />}
          </button>

          <Popup
            visible={pickerVisible}
            onMaskClick={() => setPickerVisible(false)}
            onClose={() => setPickerVisible(false)}
            afterClose={() => {
              if (pendingNavigate) {
                navigate(pendingNavigate);
                setPendingNavigate(null);
              }
            }}
            bodyStyle={{
              borderTopLeftRadius: '16px',
              borderTopRightRadius: '16px',
              minHeight: '30vh',
              backgroundColor: 'var(--app-page-background)',
            }}
          >
            <div style={{ padding: 'var(--spacing-lg)' }}>
              <div style={{
                fontSize: 'var(--text-lg)',
                fontWeight: 500,
                marginBottom: 'var(--spacing-lg)',
                textAlign: 'center',
                color: 'var(--app-text-color)'
              }}>
                Выбрать питомца
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {pets.map(pet => (
                  <button
                    type="button"
                    key={pet._id}
                    className="tap-feedback"
                    onClick={() => handlePetSelect(pet)}
                    onPointerEnter={() => prefetchPetData(queryClient, pet, location.pathname)}
                    onPointerDown={() => prefetchPetData(queryClient, pet, location.pathname)}
                    aria-label={`Выбрать питомца ${pet.name}`}
                    aria-pressed={pet._id === selectedPetId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 16px',
                      backgroundColor: 'var(--app-card-background)',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      border: pet._id === selectedPetId ? '2px solid var(--app-primary-color)' : '1px solid var(--app-border-color)',
                      transition: 'border-color var(--motion-duration-fast) var(--motion-ease-standard), background-color var(--motion-duration-fast) var(--motion-ease-standard)',
                      color: 'inherit',
                      font: 'inherit',
                      textAlign: 'left',
                      width: '100%',
                    }}
                  >
                    {/* min-width 0 and a fixed avatar: a 100-character name squeezed
                        the photo into a sliver, and one long word ran past the edge. */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                      {pet.photo_url ? (
                        <PetImage
                          src={pet.photo_url}
                          alt={pet.name}
                          size={40}
                          species={pet.species}
                          style={{ borderRadius: 'var(--radius-md)', flexShrink: 0 }}
                        />
                      ) : (
                        <div {...petAccentAttr(petLookOf(pet))} style={{
                          width: '40px',
                          height: '40px',
                          flexShrink: 0,
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--app-accent-soft)',
                          color: 'var(--app-accent-deep)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}>
                          {(() => {
                            const Icon = getSpecies(pet.species).icon;
                            return <Icon size={22} strokeWidth={1.8} aria-hidden />;
                          })()}
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <span className="clamp-2" style={{ fontSize: 'var(--text-md)', fontWeight: 500, color: 'var(--app-text-color)' }}>{pet.name}</span>
                        <span className="truncate" style={{ fontSize: 'var(--text-xs)', color: 'var(--app-text-secondary)' }}>{pet.breed || speciesLabel(pet.species) || 'Питомец'}</span>
                        {alertText(alerts.get(pet._id)) && (
                          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--app-danger-text)' }}>{alertText(alerts.get(pet._id))}</span>
                        )}
                      </div>
                    </div>
                    {pet._id === selectedPetId && (
                      <CheckOutline style={{ fontSize: '20px', color: 'var(--adm-color-primary)', flexShrink: 0, marginLeft: 8 }} />
                    )}
                  </button>
                ))}
                <div
                  onPointerEnter={() => prefetchRoute('/pets', queryClient, selectedPetId)}
                  onPointerDown={() => prefetchRoute('/pets', queryClient, selectedPetId)}
                  onFocus={() => prefetchRoute('/pets', queryClient, selectedPetId)}
                >
                  <Button
                    block
                    fill="none"
                    color="primary"
                    onClick={() => {
                      hapticFeedback('light');
                      setPickerVisible(false);
                      setPendingNavigate('/pets');
                    }}
                    style={{ marginTop: '8px', fontSize: 'var(--text-md)' }}
                  >
                    Управление питомцами
                  </Button>
                </div>
              </div>
            </div>
          </Popup>
        </>
      )}
    </div>
  );

  return (
    <header style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 1000,
      backgroundColor: 'var(--app-card-background)',
      paddingTop: 'var(--safe-area-top)',
      boxShadow: 'var(--app-shadow)',
      // iPhone, a standalone app: a viewport left panned after the keyboard took the top bar up under the Dynamic
      // Island. It follows the same shift as the tab bar (utils/keyboard.ts), 0 almost always.
      translate: '0 var(--vv-shift-top, 0px)',
    }}>
      <div className="app-navbar">
        <div className="app-navbar__left">{leftContent}</div>
        <div className="app-navbar__right">{rightContent}</div>
      </div>
    </header>
  );
}
