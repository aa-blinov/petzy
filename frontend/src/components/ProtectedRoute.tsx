import { useEffect, useMemo, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { returnState } from '../utils/returnTo';
import { prefetchRouteCode } from '../utils/routePrefetch';
import { MdButton } from './md';
import { useSession } from '../hooks/useSession';
import { LoadingSpinner } from './LoadingSpinner';

interface ProtectedRouteProps {
  children: ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { isAuthenticated, isFetching, probeError, retryProbe } = useSession();
  const location = useLocation();
  // Keep navigation state reference-stable across re-renders while Login's lazy chunk loads;
  // passing a fresh object into <Navigate> re-triggered the redirect in a tight loop.
  const navState = useMemo(
    () => returnState(location.pathname + location.search),
    [location.pathname, location.search],
  );

  useEffect(() => {
    if (isAuthenticated === false) prefetchRouteCode('/login');
  }, [isAuthenticated]);

  // Known signed in — render, even if a background refetch is running.
  if (isAuthenticated === true) {
    return <>{children}</>;
  }

  // Known signed out (a 401, and only a 401). Router navigation is the
  // single sign-out path; api.ts no longer competes with a hard
  // window.location redirect.
  if (isAuthenticated === false) {
    return <Navigate to="/login" replace state={navState} />;
  }

  // Not known yet. If the probe failed for a reason other than 401 the
  // session may well be fine, so offer a retry instead of either
  // spinning forever or bouncing an authenticated user to /login.
  if (!isFetching && probeError) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          padding: 24,
          textAlign: 'center',
        }}
      >
        <p style={{ color: 'var(--app-text-secondary)', fontSize: 'var(--text-md)', margin: 0 }}>
          {/* Same words as the other screens use when the device itself is offline, so a dropped connection is not called a server fault. */}
          {navigator.onLine === false
            ? 'Нет связи с интернетом. Когда связь появится, нажмите «Повторить»'
            : 'Не удалось связаться с сервером'}
        </p>
        <MdButton variant="outlined" onClick={() => { void retryProbe(); }}>
          Повторить
        </MdButton>
      </div>
    );
  }

  return <LoadingSpinner />;
}
