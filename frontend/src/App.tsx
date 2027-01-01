import { lazy, Suspense, useDeferredValue, useEffect } from 'react';
import { createBrowserRouter, RouterProvider, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { NotFound } from './components/NotFound';
import { setSentryUser } from './utils/observability';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { setSessionExpiredHandler } from './services/api';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Navbar } from './components/Navbar';
import { BottomTabBar } from './components/BottomTabBar';
import { PrivacyConsentGate } from './components/PrivacyConsentGate';
import { ScrollManager } from './components/ScrollManager';
import { DiagOverlay } from './components/DiagOverlay';
import { PetLookTheme } from './components/PetLookTheme';
import { ThemeProvider } from './components/ThemeProvider';
import { LoadingSpinner } from './components/LoadingSpinner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HapticListener } from './components/HapticListener';
import { RouteTransition } from './components/RouteTransition';
import { RouteProgressBar } from './components/RouteProgressBar';
import { RouteFocus } from './components/RouteFocus';
import { Snackbar } from './components/Snackbar';
import { UpdateBanner } from './components/UpdateBanner';
import { usePet } from './hooks/usePet';
import { useSession } from './hooks/useSession';
import { eventTypesService } from './services/eventTypes.service';
import { flushPendingIntakes, usePendingIntakes } from './utils/offlineIntakes';
import { isPublicPage } from './utils/publicPages';
import { returnState } from './utils/returnTo';
import { MedicalCardEntry, RequirePet } from './components/RequirePet';
import {
  loadAccountDelete,
  loadAccountEmail,
  loadAccountPassword,
  loadAdminPanel,
  loadAssistantAccess,
  loadAssistantAccessForm,
  loadDashboard,
  loadDocumentForm,
  loadDocumentsList,
  loadEventTypeForm,
  loadEventTypesSettings,
  loadForgotPassword,
  loadFormDefaults,
  loadHealthRecordForm,
  loadHelp,
  loadLogin,
  loadMedicalCard,
  loadMedicalLinks,
  loadMedicalProfileForm,
  loadMedicalRecordForm,
  loadMedicationForm,
  loadMedicationsList,
  loadOAuthAuthorize,
  loadOnboarding,
  loadPetEvents,
  loadPetForm,
  loadPetLookSettings,
  loadPets,
  loadPrivacy,
  loadRegister,
  loadResetPassword,
  loadSettings,
  loadSharedMedicalCard,
  loadUserForm,
  loadUserProfile,
  loadVerifyEmail,
  loadVisitPrepForm,
  prefetchRoute,
  prefetchRouteCode,
  prefetchTabBundle,
  shouldPrefetchTabs,
} from './utils/routePrefetch';

// Lazy load pages for code splitting. Loaders live in utils/routePrefetch.ts so
// links, pickers and sheets share the same memoized dynamic import promises.
const Login = lazy(() => loadLogin().then(m => ({ default: m.Login })));
const Register = lazy(() => loadRegister().then(m => ({ default: m.Register })));
const ForgotPassword = lazy(() => loadForgotPassword().then(m => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => loadResetPassword().then(m => ({ default: m.ResetPassword })));
const VerifyEmail = lazy(() => loadVerifyEmail().then(m => ({ default: m.VerifyEmail })));
const AccountEmail = lazy(() => loadAccountEmail().then(m => ({ default: m.AccountEmail })));
const AccountPassword = lazy(() => loadAccountPassword().then(m => ({ default: m.AccountPassword })));
const PrivacyPolicy = lazy(() => loadPrivacy().then(m => ({ default: m.PrivacyPolicy })));
const PrivacyConsent = lazy(() => loadPrivacy().then(m => ({ default: m.PrivacyConsent })));
const AccountDelete = lazy(() => loadAccountDelete().then(m => ({ default: m.AccountDelete })));
// Start downloading the active route chunk during module evaluation instead of waiting for router render.
if (typeof window !== 'undefined') prefetchRouteCode(window.location.pathname);
const Dashboard = lazy(() => loadDashboard().then(m => ({ default: m.Dashboard })));
const Onboarding = lazy(() => loadOnboarding().then(m => ({ default: m.Onboarding })));
const HealthRecordForm = lazy(() => loadHealthRecordForm().then(m => ({ default: m.HealthRecordForm })));
const AdminPanel = lazy(() => loadAdminPanel().then(m => ({ default: m.AdminPanel })));
const UserForm = lazy(() => loadUserForm().then(m => ({ default: m.UserForm })));
const Settings = lazy(() => loadSettings().then(m => ({ default: m.Settings })));
const Pets = lazy(() => loadPets().then(m => ({ default: m.Pets })));
const UserProfile = lazy(() => loadUserProfile().then(m => ({ default: m.UserProfile })));
const PetForm = lazy(() => loadPetForm().then(m => ({ default: m.PetForm })));
const PetLookSettings = lazy(() => loadPetLookSettings().then(m => ({ default: m.PetLookSettings })));
const FormDefaults = lazy(() => loadFormDefaults().then(m => ({ default: m.FormDefaults })));
const PetEvents = lazy(() => loadPetEvents().then(m => ({ default: m.PetEvents })));
const EventTypesSettings = lazy(() => loadEventTypesSettings().then(m => ({ default: m.EventTypesSettings })));
const MedicalCard = lazy(() => loadMedicalCard().then(m => ({ default: m.MedicalCard })));
const MedicalLinks = lazy(() => loadMedicalLinks().then(m => ({ default: m.MedicalLinks })));
const AssistantAccess = lazy(() => loadAssistantAccess().then(m => ({ default: m.AssistantAccess })));
const AssistantAccessForm = lazy(() => loadAssistantAccessForm().then(m => ({ default: m.AssistantAccessForm })));
const OAuthAuthorize = lazy(() => loadOAuthAuthorize().then(m => ({ default: m.OAuthAuthorize })));
const SharedMedicalCard = lazy(() => loadSharedMedicalCard().then(m => ({ default: m.SharedMedicalCard })));
const MedicalProfileForm = lazy(() => loadMedicalProfileForm().then(m => ({ default: m.MedicalProfileForm })));
const VisitPrepForm = lazy(() => loadVisitPrepForm().then(m => ({ default: m.VisitPrepForm })));
const MedicalRecordForm = lazy(() => loadMedicalRecordForm().then(m => ({ default: m.MedicalRecordForm })));
const EventTypeForm = lazy(() => loadEventTypeForm().then(m => ({ default: m.EventTypeForm })));
const MedicationsList = lazy(() => loadMedicationsList().then(m => ({ default: m.MedicationsList })));
const MedicationForm = lazy(() => loadMedicationForm().then(m => ({ default: m.MedicationForm })));
const DocumentsList = lazy(() => loadDocumentsList().then(m => ({ default: m.DocumentsList })));
const DocumentForm = lazy(() => loadDocumentForm().then(m => ({ default: m.DocumentForm })));
const Help = lazy(() => loadHelp().then(m => ({ default: m.Help })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Don't retry on 401 (unauthorized)
        if (isAxiosError(error) && error.response?.status === 401) {
          return false;
        }
        return failureCount < 1; // Retry once for other errors
      },
      // Enable request deduplication - same queries will be deduplicated automatically
      staleTime: 30 * 1000, // Consider data fresh for 30 seconds to prevent duplicate requests
      gcTime: 5 * 60 * 1000, // Keep in cache for 5 minutes
    },
    mutations: {
      // The default («online») holds a save while the phone has no connection and sends it when the connection comes
      // back: the button spins, the person assumes it failed and enters the same thing again, and both arrive. Sent
      // at once instead: with no connection it fails at once, and says so (getApiErrorMessage).
      networkMode: 'always',
    },
  },
});

/**
 * Wires the axios interceptor's sign-out signal to a React Router
 * navigation, giving the app exactly one way to leave a protected page
 * when the session dies.
 *
 * Before this, api.ts did its own window.location.replace('/login')
 * while ProtectedRoute independently rendered <Navigate to="/login">.
 * Two redirects for one 401: sometimes the soft one won and the hard
 * one was skipped, sometimes both landed and the SPA rebooted on top
 * of the transition. That timing-dependent double redirect was the
 * flicker.
 */
function SessionExpiryBridge() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    setSessionExpiredHandler(() => {
      // Stop in-flight requests first so a late response can't
      // repopulate the cache we're about to drop.
      queryClient.cancelQueries();
      navigate('/login', { replace: true, state: returnState(window.location.pathname + window.location.search) });
      // Clear on the next macrotask, once the navigation has rendered
      // and the protected pages have unmounted. Clearing while their
      // queries still have active observers makes every one of them
      // refetch — a 401 storm on the way out. This timeout only defers
      // cache cleanup; it does not race the navigation above.
      setTimeout(() => queryClient.clear(), 0);
    });
    return () => setSessionExpiredHandler(null);
  }, [navigate, queryClient]);

  return null;
}

/**
 * Once the app is idle after start, fetch the bottom tabs' code and the
 * selected pet's documents and medications, so the first tap on a tab
 * shows its screen straight away. Without this the first visit waited on
 * the page's chunk (the old screen and tab stayed put), then flashed a
 * blank page and a one-frame skeleton before the cards; later visits,
 * with everything cached, just faded in.
 */
/** Doses marked with no connection are sent by themselves: at start, at each sign-in, when the connection returns, when
 *  the app comes back to the front, and every half minute while any wait. */
function SendPendingIntakes() {
  const queryClient = useQueryClient();
  const pending = usePendingIntakes();
  const { isAuthenticated, username } = useSession();
  const waiting = pending.length > 0 && isAuthenticated !== false;

  useEffect(() => {
    if (!waiting) return;
    const send = () => void flushPendingIntakes(queryClient);
    send();
    const onVisible = () => document.visibilityState === 'visible' && send();
    window.addEventListener('online', send);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(send, 30_000);
    return () => {
      window.removeEventListener('online', send);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [waiting, username, queryClient]);

  return null;
}

function PrefetchActiveRoute() {
  const { pathname } = useLocation();
  const { selectedPetId } = usePet();
  const { isAuthenticated, isLoginPage } = useSession();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (isLoginPage || isAuthenticated === false) return;
    prefetchRoute(pathname, queryClient, selectedPetId);
    if (pathname === '/') {
      void queryClient.prefetchQuery({
        queryKey: ['event-types'],
        queryFn: () => eventTypesService.list(),
        staleTime: 5 * 60 * 1000,
      });
    }
  }, [pathname, selectedPetId, isAuthenticated, isLoginPage, queryClient]);

  return null;
}

function PrefetchTabs() {
  const { selectedPetId } = usePet();
  const { isAuthenticated, isLoginPage } = useSession();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!shouldPrefetchTabs(selectedPetId, isAuthenticated, isLoginPage) || !selectedPetId) return;
    let stopped = false;
    let fired = false;
    let idle: number | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe = () => {};

    const trigger = () => {
      if (stopped || fired) return;
      fired = true;
      unsubscribe();
      if (fallbackTimer) clearTimeout(fallbackTimer);
      const run = () => {
        if (!stopped) prefetchTabBundle(queryClient, selectedPetId);
      };
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run, { timeout: 800 });
      else fallbackTimer = setTimeout(run, 120);
    };

    const checkQuiet = () => {
      if (document.readyState === 'complete' && queryClient.isFetching() === 0) trigger();
    };

    // React to initial queries finishing instead of polling every 400 ms; still cap at 4 s.
    unsubscribe = queryClient.getQueryCache().subscribe(checkQuiet);
    window.addEventListener('load', checkQuiet, { once: true });
    fallbackTimer = setTimeout(trigger, 4_000);
    checkQuiet();

    return () => {
      stopped = true;
      unsubscribe();
      window.removeEventListener('load', checkQuiet);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [selectedPetId, isAuthenticated, isLoginPage, queryClient]);

  return null;
}

/** Errors in Sentry carry the signed-in login (none after signing out). */
function SentryUser() {
  const { username } = useSession();
  useEffect(() => {
    setSentryUser(username);
  }, [username]);
  return null;
}


function AppRoutes() {
  const location = useLocation();
  const deferredLocation = useDeferredValue(location);
  const bypassDefer = isPublicPage(location.pathname) || isPublicPage(deferredLocation.pathname);
  const displayLocation = bypassDefer ? location : deferredLocation;
  const isTransitioning = displayLocation.key !== location.key;

  return (
    <>
      <SessionExpiryBridge />
      <PrefetchActiveRoute />
      <PrefetchTabs />
      <SendPendingIntakes />
      <SentryUser />
      <PrivacyConsentGate />
      <Snackbar />
      <UpdateBanner />
      <PetLookTheme />
      <Navbar />
      <RouteProgressBar active={isTransitioning} />
      <RouteFocus pathname={displayLocation.pathname} />
      <DiagOverlay />
      <ScrollManager location={displayLocation} />
      <main id="main-content">
        <Suspense fallback={<LoadingSpinner />}>
          <RouteTransition pathname={displayLocation.pathname}>
            <Routes location={displayLocation}>
              <Route path="/login" element={<Login />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/share/medical/:token" element={<SharedMedicalCard />} />
              <Route path="/consent" element={<PrivacyConsent />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route
                path="/welcome"
                element={
                  <ProtectedRoute>
                    <Onboarding />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <Dashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/medical-card"
                element={
                  <ProtectedRoute>
                    <MedicalCardEntry />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets"
                element={
                  <ProtectedRoute>
                    <Pets />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets/new"
                element={
                  <ProtectedRoute>
                    <PetForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets/:id/edit"
                element={
                  <ProtectedRoute>
                    <PetForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets/:id/medical-card"
                element={
                  <ProtectedRoute>
                    <MedicalCard />
                  </ProtectedRoute>
                }
              />
              {/* An address of a part of the card opens the card itself and scrolls to that part. */}
              <Route
                path="/pets/:id/medical-card/:section"
                element={
                  <ProtectedRoute>
                    <MedicalCard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets/:id/medical-profile"
                element={
                  <ProtectedRoute>
                    <MedicalProfileForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets/:id/visit-prep"
                element={
                  <ProtectedRoute>
                    <VisitPrepForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets/:id/medical-records/new"
                element={
                  <ProtectedRoute>
                    <MedicalRecordForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pets/:id/medical-records/:recordId"
                element={
                  <ProtectedRoute>
                    <MedicalRecordForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/users/:username"
                element={
                  <ProtectedRoute>
                    <UserProfile />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/form/:type"
                element={
                  <ProtectedRoute>
                    <RequirePet what="Записи">
                      <HealthRecordForm />
                    </RequirePet>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/form/:type/:id"
                element={
                  <ProtectedRoute>
                    <HealthRecordForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute>
                    <AdminPanel />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/users/new"
                element={
                  <ProtectedRoute>
                    <UserForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/users/:username/edit"
                element={
                  <ProtectedRoute>
                    <UserForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/medications"
                element={
                  <ProtectedRoute>
                    {/* Без питомца список лекарств не о чем: пустое состояние страницы говорило бы «лекарств нет»,
                        а это совсем другое, и вкладка «Документы» на том же месте отличает одно от другого. */}
                    <RequirePet what="Лекарства">
                      <MedicationsList />
                    </RequirePet>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/medications/new"
                element={
                  <ProtectedRoute>
                    <RequirePet what="Лекарства">
                      <MedicationForm />
                    </RequirePet>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/medications/:id/edit"
                element={
                  <ProtectedRoute>
                    <MedicationForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/documents"
                element={
                  <ProtectedRoute>
                    <DocumentsList />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/documents/new"
                element={
                  <ProtectedRoute>
                    <RequirePet what="Документы">
                      <DocumentForm />
                    </RequirePet>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/documents/:id/edit"
                element={
                  <ProtectedRoute>
                    <DocumentForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <Settings />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/medical-links"
                element={
                  <ProtectedRoute>
                    <MedicalLinks />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/assistants"
                element={
                  <ProtectedRoute>
                    <AssistantAccess />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/assistants/new"
                element={
                  <ProtectedRoute>
                    <AssistantAccessForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/oauth/authorize"
                element={
                  <ProtectedRoute>
                    <OAuthAuthorize />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/email"
                element={
                  <ProtectedRoute>
                    <AccountEmail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/password"
                element={
                  <ProtectedRoute>
                    <AccountPassword />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/delete-account"
                element={
                  <ProtectedRoute>
                    <AccountDelete />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pet-look"
                element={
                  <ProtectedRoute>
                    <PetLookSettings />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/form-defaults"
                element={
                  <ProtectedRoute>
                    <FormDefaults />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/pet-events"
                element={
                  <ProtectedRoute>
                    <PetEvents />
                  </ProtectedRoute>
                }
              />
              {/* The old address of the screen (a link, a bookmark, an installed app that has not updated yet). */}
              <Route path="/tiles-settings" element={<Navigate to="/pet-events" replace />} />
              <Route
                path="/help"
                element={
                  <ProtectedRoute>
                    <Help />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/event-types"
                element={
                  <ProtectedRoute>
                    <EventTypesSettings />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/event-types/new"
                element={
                  <ProtectedRoute>
                    <EventTypeForm />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/event-types/:key/edit"
                element={
                  <ProtectedRoute>
                    <EventTypeForm />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </RouteTransition>
        </Suspense>
      </main>
      <BottomTabBar />
    </>
  );
}

function Shell() {
  return (
    <ThemeProvider>
      <HapticListener />
      <ErrorBoundary>
        <AppRoutes />
      </ErrorBoundary>
    </ThemeProvider>
  );
}

// A data router, not <BrowserRouter>: only it can hold a navigation back
// (useBlocker, see hooks/useUnsavedChangesGuard). One catch-all route hands
// every path to the <Routes> inside AppRoutes, so the route table itself
// stays where it was. Root path everywhere: no basename needed.
const router = createBrowserRouter([{ path: '*', element: <Shell /> }]);

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

export default App;
