import type { NavigateFunction } from 'react-router-dom';

export type TabKey = 'feed' | 'medications' | 'medical' | 'documents' | 'settings';

/** The bottom tab bar's sections: peers, not steps in a hierarchy. */
export const MAIN_TAB_PATHS = ['/', '/medications', '/documents', '/settings'];

/** The medical card is a tab of one pet: its own page is a tab, the screens it opens (the profile, a record) are not.
    An address of a part of the card is the same tab, scrolled to that part. */
const MEDICAL_CARD_PATH = /^\/pets\/([^/]+)\/medical-card(\/[^/]+)?\/?$/;

const MEDICAL_TAB_PATH = /^\/pets\/[^/]+\/(medical-|visit-prep)/;
const MEDICATIONS_TAB_PATH = /^\/medications(\/|$)/;
const DOCUMENTS_TAB_PATH = /^\/documents(\/|$)/;
const SETTINGS_TAB_PATH =
  /^\/(settings(\/|$)|form-defaults|tiles-settings|pet-events|pet-look|event-types|help|history|admin(\/|$)|pets(\/new|\/[^/]+\/edit)?$|users\/)/;

/** The id of the pet whose medical card this path is, or null. */
export function medicalCardPetId(pathname: string): string | null {
  return MEDICAL_CARD_PATH.exec(pathname)?.[1] ?? null;
}

/** Is this page one of the bottom bar's tabs (as opposed to a screen pushed onto one)? */
export function isMainTabPath(pathname: string): boolean {
  return MAIN_TAB_PATHS.includes(pathname) || medicalCardPetId(pathname) !== null;
}

/** Which bottom navigation tab owns this route, so sub-screens never leave the bar unselected. */
export function activeTabForPath(pathname: string): TabKey {
  if (MEDICAL_TAB_PATH.test(pathname) || pathname === '/medical-card') return 'medical';
  if (MEDICATIONS_TAB_PATH.test(pathname)) return 'medications';
  if (DOCUMENTS_TAB_PATH.test(pathname)) return 'documents';
  if (SETTINGS_TAB_PATH.test(pathname)) return 'settings';
  return 'feed';
}

/** Logical parent destination and label for a sub-screen's Top App Bar back button. */
export function parentOfRoute(pathname: string, selectedPetId: string | null): { path: string; label: string } | null {
  if (isMainTabPath(pathname) || pathname === '') return null;
  if (/^\/form(\/|$)/.test(pathname)) return { path: '/', label: 'Лента' };
  if (/^\/medications\/(new|[^/]+\/edit)\/?$/.test(pathname)) return { path: '/medications', label: 'Лекарства' };
  if (/^\/documents\/(new|[^/]+\/edit)\/?$/.test(pathname)) return { path: '/documents', label: 'Документы' };
  const medPet = /^\/pets\/([^/]+)\/(medical-records|medical-profile|visit-prep)(\/|$)/.exec(pathname)?.[1];
  if (medPet) return { path: `/pets/${medPet}/medical-card`, label: 'Медкарта' };
  if (/^\/pets\/(new|[^/]+\/edit)\/?$/.test(pathname)) return { path: '/pets', label: 'Мои питомцы' };
  if (/^\/event-types\/(new|[^/]+\/edit)\/?$/.test(pathname)) return { path: '/event-types', label: 'Типы записей' };
  if (/^\/settings\/assistants\/new\/?$/.test(pathname)) {
    return { path: '/settings/assistants', label: 'Доступ для ассистентов' };
  }
  if (/^\/admin\/users\//.test(pathname)) return { path: '/admin', label: 'Пользователи' };
  if (
    /^\/(pets|settings\/.+|pet-look|pet-events|tiles-settings|form-defaults|event-types|help|history|users\/.+|admin)\/?$/.test(
      pathname,
    )
  ) {
    return { path: '/settings', label: 'Настройки' };
  }
  return { path: selectedPetId ? '/' : '/', label: 'Назад' };
}

/**
 * Leave a form the same way the user arrived at it — by going back,
 * not by jumping to one hardcoded destination.
 *
 * Every form in the app (pet, medication, document, user, event type,
 * health record) is a step pushed onto whatever list screen opened it.
 * A form that instead hardcodes its own "next" route breaks in two
 * ways:
 *   - a form reachable from more than one screen (health records: the
 *     Dashboard's quick-add AND a History item's edit swipe both lead
 *     here) can only get one of them right — editing a record from the
 *     Dashboard used to always land on History, because the form had
 *     no idea it had been opened from `/` instead.
 *   - even a form with a single entry point leaves its own route
 *     sitting in history once the destination is pushed on top, so the
 *     first tap on the browser/Navbar back button returns to the
 *     now-stale form instead of leaving the list — a second tap was
 *     needed to actually get anywhere.
 *
 * `navigate(-1)` pops the form's own entry and lands exactly back on
 * whichever screen (and scroll position, filter, tab, …) opened it,
 * for every entry point at once, with no route to keep in sync by
 * hand. (The scroll position is put back by components/ScrollManager;
 * without it the list came back at the top.) `fallback` only matters when the form was opened with no earlier page
 * of this app (e.g. a deep link), which is what `hasPreviousAppPage` checks.
 */
export function goBack(navigate: NavigateFunction, fallback: string): void {
  if (hasPreviousAppPage()) {
    navigate(-1);
  } else {
    navigate(fallback, { replace: true });
  }
}

/**
 * Is there an earlier page of this app to go back to? The router numbers its own history entries (`idx`, 0 for the
 * page the tab opened on), and that is the test. `history.length` also counts the other sites in the tab: a form
 * opened from a link in another site used to send «Назад» back to that site.
 */
export function hasPreviousAppPage(): boolean {
  return (window.history.state?.idx ?? 0) > 0;
}
