import type { QueryClient } from '@tanstack/react-query';
import { ACCOUNT_QUERY_KEY, accountService } from '../services/account.service';
import { serverVersionQuery } from '../services/api';
import { documentsListQuery } from '../services/documents.service';
import { eventTypesService } from '../services/eventTypes.service';
import { healthRecordsService, petWeightSummaryQuery, timelineInfiniteQuery } from '../services/healthRecords.service';
import { medicalCardQuery } from '../services/medicalCard.service';
import { medicationsListQuery, upcomingDosesQuery } from '../services/medications.service';
import type { Pet } from '../services/pets.service';
import { ensurePetFontLoaded, petFontOf } from './petLook';

const loaderCache = new Map<string, Promise<unknown>>();

function memoLoader<T>(key: string, loader: () => Promise<T>): () => Promise<T> {
  return () => {
    const cached = loaderCache.get(key) as Promise<T> | undefined;
    if (cached) return cached;
    const promise = loader().catch((err) => {
      // Remove failed loads so retry and chunk-reload recovery can attempt the import again.
      loaderCache.delete(key);
      throw err;
    });
    loaderCache.set(key, promise);
    return promise;
  };
}

/** Marks an error from a lazy route import so ErrorBoundary recognizes it even on Safari's "TypeError: Load failed". */
export function markChunkLoadError(err: unknown): Error {
  const error = err instanceof Error ? err : new Error(String(err));
  (error as Error & { isChunkLoadError?: boolean }).isChunkLoadError = true;
  return error;
}

/** Retries a lazy route loader (memoLoader clears failed promises on rejection) before failing as a chunk load error. */
export async function loadWithRetry<T>(loader: () => Promise<T>, attempts = 3, delayMs = 250): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await loader();
    } catch (err) {
      lastError = err;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }
  throw markChunkLoadError(lastError);
}

/** Clears cached dynamic import promises (intended for tests). */
export function _resetRouteLoaderCache(): void {
  loaderCache.clear();
}

export const loadLogin = memoLoader('Login', () => import('../pages/Login'));
export const loadRegister = memoLoader('Register', () => import('../pages/Register'));
export const loadForgotPassword = memoLoader('ForgotPassword', () => import('../pages/ForgotPassword'));
export const loadResetPassword = memoLoader('ResetPassword', () => import('../pages/ResetPassword'));
export const loadVerifyEmail = memoLoader('VerifyEmail', () => import('../pages/VerifyEmail'));
export const loadAccountEmail = memoLoader('AccountEmail', () => import('../pages/AccountEmail'));
export const loadAccountPassword = memoLoader('AccountPassword', () => import('../pages/AccountPassword'));
export const loadPrivacy = memoLoader('Privacy', () => import('../pages/Privacy'));
export const loadAccountDelete = memoLoader('AccountDelete', () => import('../pages/AccountDelete'));
export const loadDashboard = memoLoader('Dashboard', () => import('../pages/Dashboard'));
export const loadOnboarding = memoLoader('Onboarding', () => import('../pages/Onboarding'));
export const loadHealthRecordForm = memoLoader('HealthRecordForm', () => import('../pages/HealthRecordForm'));
export const loadAdminPanel = memoLoader('AdminPanel', () => import('../pages/AdminPanel'));
export const loadUserForm = memoLoader('UserForm', () => import('../pages/UserForm'));
export const loadSettings = memoLoader('Settings', () => import('../pages/Settings'));
export const loadPets = memoLoader('Pets', () => import('../pages/Pets'));
export const loadUserProfile = memoLoader('UserProfile', () => import('../pages/UserProfile'));
export const loadPetForm = memoLoader('PetForm', () => import('../pages/PetForm'));
export const loadPetLookSettings = memoLoader('PetLookSettings', () => import('../pages/PetLookSettings'));
export const loadFormDefaults = memoLoader('FormDefaults', () => import('../pages/FormDefaults'));
export const loadPetEvents = memoLoader('PetEvents', () => import('../pages/PetEvents'));
export const loadEventTypesSettings = memoLoader('EventTypesSettings', () => import('../pages/EventTypesSettings'));
export const loadMedicalCard = memoLoader('MedicalCard', () => import('../pages/MedicalCard'));
export const loadMedicalLinks = memoLoader('MedicalLinks', () => import('../pages/MedicalLinks'));
export const loadAssistantAccess = memoLoader('AssistantAccess', () => import('../pages/AssistantAccess'));
export const loadAssistantAccessForm = memoLoader('AssistantAccessForm', () => import('../pages/AssistantAccessForm'));
export const loadOAuthAuthorize = memoLoader('OAuthAuthorize', () => import('../pages/OAuthAuthorize'));
export const loadSharedMedicalCard = memoLoader('SharedMedicalCard', () => import('../pages/SharedMedicalCard'));
export const loadMedicalProfileForm = memoLoader('MedicalProfileForm', () => import('../pages/MedicalProfileForm'));
export const loadVisitPrepForm = memoLoader('VisitPrepForm', () => import('../pages/VisitPrepForm'));
export const loadMedicalRecordForm = memoLoader('MedicalRecordForm', () => import('../pages/MedicalRecordForm'));
export const loadEventTypeForm = memoLoader('EventTypeForm', () => import('../pages/EventTypeForm'));
export const loadMedicationsList = memoLoader('MedicationsList', () => import('../pages/MedicationsList'));
export const loadMedicationForm = memoLoader('MedicationForm', () => import('../pages/MedicationForm'));
export const loadDocumentsList = memoLoader('DocumentsList', () => import('../pages/DocumentsList'));
export const loadDocumentForm = memoLoader('DocumentForm', () => import('../pages/DocumentForm'));
export const loadHelp = memoLoader('Help', () => import('../pages/Help'));

export const TAB_PAGE_LOADERS = [
  loadDashboard,
  loadMedicationsList,
  loadDocumentsList,
  loadSettings,
  loadHealthRecordForm,
  loadMedicalCard,
];

function stripPath(path: string): string {
  const clean = path.split('?')[0].split('#')[0];
  return clean.length > 1 && clean.endsWith('/') ? clean.slice(0, -1) : clean || '/';
}

const MEDICAL_PET_ROUTE = /^\/pets\/([^/]+)\/(?:medical-card(?:\/[^/]+)?|medical-profile|visit-prep|medical-records(?:\/[^/]+)?)$/;

export function prefetchRouteCode(path: string): void {
  const p = stripPath(path);
  let loader: (() => Promise<unknown>) | undefined;

  if (p === '/') loader = loadDashboard;
  else if (p === '/medications') loader = loadMedicationsList;
  else if (p === '/medications/new' || /^\/medications\/[^/]+\/edit$/.test(p)) loader = loadMedicationForm;
  else if (p === '/documents') loader = loadDocumentsList;
  else if (p === '/documents/new' || /^\/documents\/[^/]+\/edit$/.test(p)) loader = loadDocumentForm;
  else if (p === '/medical-card' || /^\/pets\/[^/]+\/medical-card(?:\/[^/]+)?$/.test(p)) loader = loadMedicalCard;
  else if (/^\/pets\/[^/]+\/medical-profile$/.test(p)) loader = loadMedicalProfileForm;
  else if (/^\/pets\/[^/]+\/visit-prep$/.test(p)) loader = loadVisitPrepForm;
  else if (/^\/pets\/[^/]+\/medical-records\/(?:new|[^/]+)$/.test(p)) loader = loadMedicalRecordForm;
  else if (p === '/pets') loader = loadPets;
  else if (p === '/pets/new' || /^\/pets\/[^/]+\/edit$/.test(p)) loader = loadPetForm;
  else if (p.startsWith('/form/')) loader = loadHealthRecordForm;
  else if (p === '/settings') loader = loadSettings;
  else if (p === '/settings/medical-links') loader = loadMedicalLinks;
  else if (p === '/settings/assistants') loader = loadAssistantAccess;
  else if (p === '/settings/assistants/new') loader = loadAssistantAccessForm;
  else if (p === '/oauth/authorize') loader = loadOAuthAuthorize;
  else if (p === '/settings/email') loader = loadAccountEmail;
  else if (p === '/settings/password') loader = loadAccountPassword;
  else if (p === '/settings/delete-account') loader = loadAccountDelete;
  else if (p === '/pet-look') loader = loadPetLookSettings;
  else if (p === '/pet-events' || p === '/tiles-settings') loader = loadPetEvents;
  else if (p === '/form-defaults') loader = loadFormDefaults;
  else if (p === '/event-types') loader = loadEventTypesSettings;
  else if (p === '/event-types/new' || /^\/event-types\/[^/]+\/edit$/.test(p)) loader = loadEventTypeForm;
  else if (p.startsWith('/users/')) loader = loadUserProfile;
  else if (p === '/help') loader = loadHelp;
  else if (p === '/privacy' || p === '/consent') loader = loadPrivacy;
  else if (p === '/welcome') loader = loadOnboarding;
  else if (p === '/admin') loader = loadAdminPanel;
  else if (p === '/admin/users/new' || /^\/admin\/users\/[^/]+\/edit$/.test(p)) loader = loadUserForm;
  else if (p === '/login') loader = loadLogin;
  else if (p === '/register') loader = loadRegister;
  else if (p === '/forgot-password') loader = loadForgotPassword;
  else if (p === '/reset-password') loader = loadResetPassword;
  else if (p === '/verify-email') loader = loadVerifyEmail;
  else if (p.startsWith('/share/medical/')) loader = loadSharedMedicalCard;

  if (loader) void loader().catch(() => undefined);
}

export function prefetchRoute(path: string, queryClient: QueryClient, petId?: string | null): void {
  const p = stripPath(path);
  prefetchRouteCode(p);

  if (p === '/' && petId) {
    void queryClient.prefetchInfiniteQuery(timelineInfiniteQuery(petId));
    void queryClient.prefetchQuery(upcomingDosesQuery(petId));
    void queryClient.prefetchQuery(medicationsListQuery(petId));
  } else if (p === '/medications' && petId) {
    void queryClient.prefetchQuery(medicationsListQuery(petId));
  } else if (p === '/documents' && petId) {
    void queryClient.prefetchQuery(documentsListQuery(petId));
  } else if (p === '/medical-card' && petId) {
    void queryClient.prefetchQuery(medicalCardQuery(petId));
  } else if (p === '/settings') {
    void queryClient.prefetchQuery(serverVersionQuery());
    void queryClient.prefetchQuery({ queryKey: ACCOUNT_QUERY_KEY, queryFn: () => accountService.get() });
  } else if (p === '/settings/email') {
    void queryClient.prefetchQuery({ queryKey: ACCOUNT_QUERY_KEY, queryFn: () => accountService.get() });
  } else if (p === '/pets') {
    const cachedPets = queryClient.getQueryData<Pet[]>(['pets']) ?? [];
    for (const pet of cachedPets) {
      void queryClient.prefetchQuery(petWeightSummaryQuery(pet._id));
    }
  } else {
    const formMatch = /^\/form\/([^/]+)$/.exec(p);
    if (formMatch) {
      void queryClient.prefetchQuery({
        queryKey: ['event-types'],
        queryFn: () => eventTypesService.list(),
        staleTime: 5 * 60 * 1000,
      });
      if (petId) {
        const recordType = formMatch[1];
        void queryClient.prefetchQuery({
          queryKey: ['recent-values', petId, recordType],
          queryFn: () => healthRecordsService.getList(recordType, petId, 1, 12),
          staleTime: 60_000,
        });
      }
      return;
    }
    const medicalMatch = MEDICAL_PET_ROUTE.exec(p);
    const targetPetId = medicalMatch?.[1] ?? null;
    if (targetPetId) {
      void queryClient.prefetchQuery(medicalCardQuery(targetPetId));
    }
  }
}

export function prefetchPetData(queryClient: QueryClient, pet: Pet, currentPath: string): void {
  const p = stripPath(currentPath);
  const font = petFontOf(pet.look);
  if (font) void ensurePetFontLoaded(font);

  if (p === '/') {
    void queryClient.prefetchInfiniteQuery(timelineInfiniteQuery(pet._id));
    void queryClient.prefetchQuery(upcomingDosesQuery(pet._id));
    void queryClient.prefetchQuery(medicationsListQuery(pet._id));
  } else if (p === '/medications') {
    void queryClient.prefetchQuery(medicationsListQuery(pet._id));
  } else if (p === '/documents') {
    void queryClient.prefetchQuery(documentsListQuery(pet._id));
  } else if (p === '/medical-card' || MEDICAL_PET_ROUTE.test(p)) {
    void queryClient.prefetchQuery(medicalCardQuery(pet._id));
  }
}

export function shouldPrefetchTabs(
  selectedPetId: string | null,
  isAuthenticated: boolean | undefined,
  isLoginPage: boolean,
): boolean {
  return Boolean(selectedPetId) && !isLoginPage && isAuthenticated === true;
}

export function prefetchTabBundle(queryClient: QueryClient, petId: string): void {
  TAB_PAGE_LOADERS.forEach((load) => void load().catch(() => undefined));
  void queryClient.prefetchQuery(documentsListQuery(petId));
  void queryClient.prefetchQuery(medicationsListQuery(petId));
  void queryClient.prefetchQuery(medicalCardQuery(petId));
  void queryClient.prefetchQuery(upcomingDosesQuery(petId));
  void queryClient.prefetchInfiniteQuery(timelineInfiniteQuery(petId));
  void queryClient.prefetchQuery(serverVersionQuery());
}
