import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { MdBottomSheet, MdButton } from './md';
import { usePet } from '../hooks/usePet';
import { alertText, usePetAlerts } from '../hooks/usePetAlerts';
import { ArrowLeft, Check, ChevronDown } from 'lucide-react';
import { hapticFeedback } from '../utils/haptic';
import { PetImage } from './PetImage';
import { getSpecies, speciesLabel } from '../utils/species';
import type { Pet } from '../services/pets.service';
import { goBack, isMainTabPath, medicalCardPetId, parentOfRoute } from '../utils/navigation';
import { isPublicPage } from '../utils/publicPages';
import { petAccentAttr, petLookOf } from '../utils/petLook';
import { prefetchPetData, prefetchRoute, prefetchRouteCode } from '../utils/routePrefetch';

function petShareLine(pet: Pet): string | null {
  const display = (login: string) => pet.member_names?.[login] || login;
  if (pet.current_user_is_owner === false) {
    if (!pet.owner) return null;
    const count = pet.shared_with?.length ?? 0;
    const scope =
      count > 1
        ? `, всего участников: ${count + 1}`
        : count === 1
          ? ', видите вы и владелец'
          : '';
    return `Доступ открыл: ${display(pet.owner)}${scope}`;
  }
  const members = pet.shared_with ?? [];
  if (members.length === 0) return null;
  return `Доступ у: ${members.map(display).join(', ')}`;
}

export function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedPetName, getSelectedPet, selectPet, pets, selectedPetId, isFetched } = usePet();
  const [searchParams, setSearchParams] = useSearchParams();
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pendingNavigate, setPendingNavigate] = useState<{ path: string; fromLabel?: string } | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [collapsedTitle, setCollapsedTitle] = useState(false);
  const [pageTitle, setPageTitle] = useState('');

  // Track scroll position for M3 Top App Bar tonal shift and collapsed sub-screen title.
  useEffect(() => {
    const update = () => {
      const y = window.scrollY || 0;
      const collapsed = y > 56;
      setScrolled(y > 4);
      setCollapsedTitle(collapsed);
      if (collapsed) {
        const h1 = document.querySelector('main h1');
        setPageTitle(h1 && !h1.classList.contains('sr-only') ? (h1.textContent?.trim() ?? '') : '');
      }
    };
    const raf = requestAnimationFrame(update);
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', update);
    };
  }, [location.pathname]);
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
  const hiddenPage = isPublicPage(location.pathname) || location.pathname === '/welcome' || location.pathname === '/oauth/authorize';
  // With one pet there is no switcher to mark; with several, overdue items on another pet are shown in words
  // inside the pet switcher sheet rather than in the top bar.
  const alerts = usePetAlerts(pets, pets.length >= 2 && !hiddenPage);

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

  const parent = parentOfRoute(location.pathname, selectedPetId);
  const stateFromLabel = (location.state as { fromLabel?: string } | null)?.fromLabel;
  // Back to the earlier page of the app, or the logical parent when this screen was opened straight from a link.
  const handleBack = () => goBack(navigate, parent?.path ?? '/');

  // Login, onboarding and OAuth consent own the whole viewport
  if (isPublicPage(location.pathname) || location.pathname === '/welcome' || location.pathname === '/oauth/authorize') {
    return null;
  }

  // Show back button only on pages that are not main tabs
  const isMainTab = isMainTabPath(location.pathname) || location.pathname === '';

  // The pet switcher only belongs on screens whose content is scoped to
  // one pet, or on the other main tabs for a consistent topbar — not on
  // secondary/form screens.
  const PET_SCOPED_PATH = /^\/(history|pet-events|pet-look|form-defaults)$/;
  const showPetSwitcher = isMainTab || PET_SCOPED_PATH.test(location.pathname);
  const canSwitchPet = pets.length >= 2;
  const backLabel = collapsedTitle && pageTitle ? pageTitle : (stateFromLabel ?? parent?.label ?? 'Назад');
  const SelectedSpeciesIcon = getSelectedPet ? getSpecies(getSelectedPet.species).icon : null;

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
      }}
    >
      Petzy
    </div>
  );

  // Main tabs show the logo; every other screen gets a labeled M3 back button.
  const leftContent = isMainTab ? (
    logo
  ) : (
    <button type="button" className="app-navbar__back" aria-label="Назад" onClick={handleBack}>
      <ArrowLeft size={22} strokeWidth={2} aria-hidden style={{ flexShrink: 0 }} />
      <span className="app-navbar__back-label" aria-hidden>
        {backLabel}
      </span>
    </button>
  );

  const rightContent = !showPetSwitcher ? null : (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end', height: '100%', minWidth: 0, maxWidth: '100%' }}>
      {selectedPetName && isFetched && (pets.length >= 1 || PET_SCOPED_PATH.test(location.pathname)) && (
        <>
          <button
            type="button"
            className={`app-navbar__pet tap-feedback touch-target${pets.length >= 1 ? '' : ' app-navbar__pet--static'}`}
            onClick={
              pets.length >= 1
                ? () => {
                    hapticFeedback('light');
                    setPickerVisible(true);
                  }
                : undefined
            }
            aria-label={canSwitchPet ? `${selectedPetName}, сменить питомца` : `${selectedPetName}, мои питомцы`}
          >
            {pets.length >= 1 && getSelectedPet && (
              <span className="app-navbar__pet-avatar" aria-hidden>
                {getSelectedPet.photo_url ? (
                  <PetImage
                    src={getSelectedPet.photo_url}
                    alt=""
                    size={24}
                    species={getSelectedPet.species}
                    style={{ width: 24, height: 24, borderRadius: 'var(--radius-round)' }}
                  />
                ) : (
                  SelectedSpeciesIcon && <SelectedSpeciesIcon size={14} strokeWidth={2} aria-hidden />
                )}
              </span>
            )}
            <span className="app-navbar__pet-name">{selectedPetName}</span>
            {pets.length >= 1 && <ChevronDown size={15} strokeWidth={2.2} aria-hidden style={{ color: 'var(--md-sys-color-on-surface-variant)', flexShrink: 0 }} />}
          </button>

          <MdBottomSheet
            visible={pickerVisible}
            onClose={() => setPickerVisible(false)}
            label={canSwitchPet ? 'Выбрать питомца' : 'Питомец'}
            afterClose={() => {
              if (pendingNavigate) {
                navigate(pendingNavigate.path, pendingNavigate.fromLabel ? { state: { fromLabel: pendingNavigate.fromLabel } } : undefined);
                setPendingNavigate(null);
              }
            }}
          >
            <h2 className="md-sheet__title">{canSwitchPet ? 'Выбрать питомца' : 'Питомец'}</h2>
            <p className="md-sheet__subtitle">{canSwitchPet ? 'Нажмите на питомца, чтобы переключиться' : 'Текущий питомец и доступ'}</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)' }}>
                {pets.map(pet => {
                  const selected = pet._id === selectedPetId;
                  return (
                    <button
                      type="button"
                      key={pet._id}
                      className={`app-navbar__pet-row tap-feedback${selected ? ' app-navbar__pet-row--selected' : ''}`}
                      onClick={() => handlePetSelect(pet)}
                      onPointerEnter={() => prefetchPetData(queryClient, pet, location.pathname)}
                      onPointerDown={() => prefetchPetData(queryClient, pet, location.pathname)}
                      aria-label={`Выбрать питомца ${pet.name}`}
                      aria-pressed={selected}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                        {pet.photo_url ? (
                          <PetImage
                            src={pet.photo_url}
                            alt={pet.name}
                            size={44}
                            species={pet.species}
                            style={{ borderRadius: 'var(--radius-md)', flexShrink: 0 }}
                          />
                        ) : (
                          <div {...petAccentAttr(petLookOf(pet))} style={{
                            width: '44px',
                            height: '44px',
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
                          <span className="clamp-2" style={{ fontSize: 'var(--text-md)', fontWeight: 500, color: 'var(--md-sys-color-on-surface)' }}>{pet.name}</span>
                          <span className="truncate" style={{ fontSize: 'var(--text-xs)', color: 'var(--md-sys-color-on-surface-variant)' }}>{pet.breed || speciesLabel(pet.species) || 'Питомец'}</span>
                          {petShareLine(pet) && (
                            <span className="truncate" style={{ fontSize: 'var(--text-xs)', color: 'var(--md-sys-color-on-surface-variant)' }}>{petShareLine(pet)}</span>
                          )}
                          {alertText(alerts.get(pet._id)) && (
                            <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--app-warning-text)' }}>{alertText(alerts.get(pet._id))}</span>
                          )}
                        </div>
                      </div>
                      {selected && (
                        <Check size={20} strokeWidth={2.4} style={{ color: 'var(--app-accent-deep)', flexShrink: 0, marginLeft: 8 }} aria-hidden />
                      )}
                    </button>
                  );
                })}
                <div
                  style={{ marginTop: 'var(--spacing-sm)' }}
                  onPointerEnter={() => prefetchRoute('/pets', queryClient, selectedPetId)}
                  onPointerDown={() => prefetchRoute('/pets', queryClient, selectedPetId)}
                  onFocus={() => prefetchRoute('/pets', queryClient, selectedPetId)}
                >
                  <MdButton
                    block
                    variant="outlined"
                    onClick={() => {
                      hapticFeedback('light');
                      setPickerVisible(false);
                      const fromLabel =
                        location.pathname === '/'
                          ? 'Лента'
                          : location.pathname.startsWith('/medications')
                            ? 'Лекарства'
                            : location.pathname === '/medical-card' || /^\/pets\/[^/]+\/medical-card/.test(location.pathname)
                              ? 'Медкарта'
                              : location.pathname.startsWith('/documents')
                                ? 'Документы'
                                : location.pathname.startsWith('/settings')
                                  ? 'Настройки'
                                  : undefined;
                      setPendingNavigate({ path: '/pets', fromLabel });
                    }}
                  >
                    Мои питомцы
                  </MdButton>
                </div>
              </div>
          </MdBottomSheet>
        </>
      )}
    </div>
  );

  return (
    <header
      className={`app-header${scrolled ? ' app-header--scrolled' : ''}`}
      style={{
        // iPhone, a standalone app: a viewport left panned after the keyboard took the top bar up under the Dynamic
        // Island. It follows the same shift as the tab bar (utils/keyboard.ts), 0 almost always.
        translate: '0 var(--vv-shift-top, 0px)',
      }}
    >
      <div className="app-navbar">
        <div className="app-navbar__left">{leftContent}</div>
        <div className="app-navbar__right">{rightContent}</div>
      </div>
    </header>
  );
}
