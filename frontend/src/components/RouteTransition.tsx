/**
 * Wraps the route outlet so each page transitions cleanly on navigation.
 *
 * - Tab switches use a crisp, minimal fade without dimming.
 * - Forward pushes settle gently upward.
 * - Back/replace fades without vertical shift so scroll restoration stays steady.
 * - Switching sections inside the same medical card keeps the page mounted.
 * - Swiping right from the left edge triggers a back navigation.
 */

import { useState, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { classifyTransition, routeTransitionKey, type TransitionKind } from '../utils/routeTransition';

export function RouteTransition({ children, pathname: pathnameOverride }: { children: ReactNode; pathname?: string }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const pathname = pathnameOverride ?? location.pathname;
  const [nav, setNav] = useState<{ curr: string; kind: TransitionKind }>({
    curr: pathname,
    kind: 'none',
  });

  if (nav.curr !== pathname) {
    setNav({
      curr: pathname,
      kind: classifyTransition(nav.curr, pathname, navigationType),
    });
  }

  useSwipeBack();

  const modifier = nav.kind === 'none' ? '' : ` route-transition--${nav.kind}`;
  return (
    <div key={routeTransitionKey(pathname)} className={`route-transition${modifier}`}>
      {children}
    </div>
  );
}
