import type { NavigationType } from 'react-router-dom';
import { activeTabForPath, isMainTabPath } from './navigation';

export type TransitionKind = 'none' | 'tab' | 'push' | 'pop';

const MEDICAL_CARD_SECTION = /^(\/pets\/[^/]+\/medical-card)\/[^/]+\/?$/;

/** Collapse medical card section anchors so jumping between sections doesn't remount the card. */
export function routeTransitionKey(pathname: string): string {
  const match = MEDICAL_CARD_SECTION.exec(pathname);
  return match ? match[1] : pathname;
}

export function classifyTransition(
  prevPath: string | null,
  nextPath: string,
  navType: NavigationType,
): TransitionKind {
  if (prevPath === null) return 'none';
  if (routeTransitionKey(prevPath) === routeTransitionKey(nextPath)) return 'none';
  if (isMainTabPath(prevPath) && isMainTabPath(nextPath)) return 'tab';
  if (isMainTabPath(nextPath) && navType === 'PUSH' && activeTabForPath(prevPath) !== activeTabForPath(nextPath)) {
    return 'tab';
  }
  return navType === 'PUSH' ? 'push' : 'pop';
}
