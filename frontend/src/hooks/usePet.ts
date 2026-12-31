import { useMemo, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalStorage } from './useLocalStorage';
import { useSession } from './useSession';
import { petsService, type Pet } from '../services/pets.service';
import { showToast } from '../utils/toast';
import { useHiddenRecords } from '../utils/deferredDelete';

/** Pets the person was told about (or removed themselves): the notice of a vanished pet is said once, and never for
 *  one they deleted or left on purpose. */
const toldAbout = new Set<string>();
const TOLD_ABOUT_KEY = 'petzy.petsGone';
/** The memory outlives a reload of the page and a way back in history: the person who left a pet on their own is not
 *  told afterwards that «the owner closed the access». */
function rememberedGone(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(TOLD_ABOUT_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}
function remember(petId: string) {
  toldAbout.add(petId);
  try {
    window.sessionStorage.setItem(TOLD_ABOUT_KEY, JSON.stringify([...rememberedGone().add(petId)]));
  } catch {
    /* the in-memory set is enough */
  }
}
export function expectPetGone(petId: string) {
  remember(petId);
}
function tellPetIsGone(petId: string, name: string | null) {
  if (toldAbout.has(petId) || rememberedGone().has(petId)) return;
  remember(petId);
  showToast.info(`${name ? `«${name}»` : 'Питомец'} больше вам недоступен: владелец закрыл доступ или удалил питомца`);
}

export function usePet() {
  const [selectedPetId, setSelectedPetId] = useLocalStorage<string | null>('selectedPetId', null);
  const [selectedPetName, setSelectedPetName] = useLocalStorage<string | null>('selectedPetName', null);
  const queryClient = useQueryClient();
  const { isAuthenticated, isLoginPage } = useSession();

  // Use React Query to cache pets data - shared across all components
  // React Query automatically deduplicates requests with the same key
  // Use refetchOnMount: false to prevent refetching if data is already in cache
  const { data: allPets = [], isLoading, isFetched, isError, refetch } = useQuery({
    queryKey: ['pets'],
    queryFn: () => petsService.getPets(),
    // This hook renders inside the Navbar, which mounts on every route
    // including /login (its `return null` for the login page happens
    // after the hooks run). Unguarded, that fired an authenticated
    // GET /api/pets on the login screen — a guaranteed 401 plus a
    // refresh attempt every time anyone looked at the form.
    //
    // `isAuthenticated !== false` rather than `=== true` so the roster
    // still loads in parallel with the session probe on a protected
    // page; we only hold back once we positively know there's no
    // session.
    enabled: !isLoginPage && isAuthenticated !== false,
    staleTime: 30 * 1000, // Consider data fresh for 30 seconds (matches App.tsx default)
    gcTime: 5 * 60 * 1000, // Keep in cache for 5 minutes
    refetchOnMount: false, // Don't refetch if data is already in cache
    refetchOnWindowFocus: false, // Already set in App.tsx, but explicit here
  });

  // A pet deleted a moment ago, «Отменить» still on offer, is already gone from every list and switcher.
  const hiddenPets = useHiddenRecords();
  const pets = useMemo(() => (hiddenPets.size ? allPets.filter((p) => !hiddenPets.has(p._id)) : allPets), [allPets, hiddenPets]);

  /**
   * Update the selected pet's id+name in localStorage only — no query
   * cascade. Used by the auto-select path on first mount, where every
   * pet-scoped query for the new id hasn't been fetched yet (it will
   * run on first render of the consumer, keyed by the new id).
   */
  const setSelectedPet = useCallback((pet: Pet | null) => {
    if (pet) {
      setSelectedPetId(pet._id);
      setSelectedPetName(pet.name);
    } else {
      setSelectedPetId(null);
      setSelectedPetName(null);
    }
  }, [setSelectedPetId, setSelectedPetName]);

  /**
   * Switching the selected pet on user action must invalidate every
   * pet-scoped query so the dashboard, history, medications and next-dose
   * widget all refetch for the new pet. Without this, the navbar shows
   * the new pet's name but the rest of the UI keeps the previous pet's
   * data until the queries next go stale (~30 s).
   *
   * The predicate intentionally excludes the `['pets']` key itself — the
   * pet roster doesn't change when we switch which one is "active",
   * so refetching it just causes a render-storm across every `usePet`
   * consumer (Navbar, PetSummaryCard, NextDoseWidget, …) that would
   * otherwise be visible as flicker on the home page.
   */
  const selectPet = useCallback((pet: Pet | null) => {
    setSelectedPet(pet);
    if (!pet) return;
    queryClient.invalidateQueries({
      predicate: (q) => {
        if (!Array.isArray(q.queryKey)) return false;
        const matches = q.queryKey.some(
          (segment) =>
            typeof segment === 'string' &&
            (
              segment === 'medications' ||
              segment === 'documents' ||
              segment === 'history' ||
              segment === 'future-intakes' ||
              segment === 'dashboard' ||
              segment === 'timeline' ||
              segment.startsWith('pet-summary')
            ),
        );
        if (!matches) return false;
        // Preserve freshly prefetched data for the newly selected pet so switching is instant.
        if (q.queryKey.includes(pet._id) && q.state.dataUpdatedAt > 0 && Date.now() - q.state.dataUpdatedAt < 10_000) {
          return false;
        }
        return true;
      },
    });
  }, [queryClient, setSelectedPet]);

  // Auto-select first pet if none selected and pets are available.
  // Also recover from a stale selectedPetId — e.g. after a backend
  // restart with a fresh in-memory DB, the previous pet ID no longer
  // exists and the API returns 404 on every dashboard call. Clear it
  // so the auto-select path below takes over.
  //
  // Uses `setSelectedPet` (storage-only) instead of `selectPet` (full
  // cascade invalidation): on first mount there is no cached data for
  // the new pet id yet, so React Query will fetch every pet-scoped
  // query lazily on its first render — no manual invalidation needed,
  // and importantly no render-storm from re-invalidating the pet roster.
  useEffect(() => {
    if (pets.length === 0) {
      // Nothing left to choose, and the roster is really known (not a failed request): the chosen pet is gone, e.g.
      // the owner closed the access. Kept, every screen would ask the server for a pet that is no longer there.
      if (selectedPetId && isFetched && !isError) {
        tellPetIsGone(selectedPetId, selectedPetName);
        setSelectedPet(null);
      }
      return;
    }
    if (selectedPetId && !pets.find(p => p._id === selectedPetId)) {
      tellPetIsGone(selectedPetId, selectedPetName);
      setSelectedPet(pets[0]);
    } else if (!selectedPetId) {
      setSelectedPet(pets[0]);
    }
  }, [pets, selectedPetId, selectedPetName, isFetched, isError, setSelectedPet]);

  // The saved name follows the roster. A pet renamed in its form is the name the header and every form show from
  // then on, with no reload: PetForm invalidates the roster after a save. Written only when it differs, so it settles.
  useEffect(() => {
    const selected = pets.find((p) => p._id === selectedPetId);
    if (selected && selected.name !== selectedPetName) setSelectedPetName(selected.name);
  }, [pets, selectedPetId, selectedPetName, setSelectedPetName]);

  const getSelectedPet = useMemo((): Pet | null => {
    if (!selectedPetId) return null;
    return pets.find(p => p._id === selectedPetId) || null;
  }, [pets, selectedPetId]);

  return {
    selectedPetId,
    selectedPetName,
    pets,
    isLoading,
    // True once the roster has actually been fetched — `pets` defaults to
    // [] while the query is still pending or disabled, which is not the
    // same as "this user has no pets".
    isFetched,
    // The roster request failed and nothing is cached: «no pets» is not
    // known, so nothing may treat it as «this user has none».
    isError: isError && pets.length === 0,
    refetchPets: refetch,
    selectPet,
    getSelectedPet
  };
}
