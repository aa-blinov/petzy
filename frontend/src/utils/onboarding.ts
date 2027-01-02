/** Per-user "I'm waiting for someone to share a pet with me" flag — lets a
 *  co-owner with zero pets of their own use the app without being sent back
 *  into onboarding on every visit to the dashboard. Why it was dismissed
 *  matters to the empty feed's wording: someone who chose «Посмотреть
 *  сначала» is not waiting for a shared pet, and must not be told so. */
export type OnboardingDismissReason = 'share' | 'browse';

const key = (username: string | null) => `petzy:onboardingDismissed:${username ?? ''}`;

export function isOnboardingDismissed(username: string | null): boolean {
  try {
    return localStorage.getItem(key(username)) !== null;
  } catch {
    return false;
  }
}

/** Why the знакомство was closed on this device, or null while it still shows. The stored '1' predates the
 *  reasons: back then the only way out was waiting for a shared pet, so it reads as 'share'. */
export function onboardingDismissReason(username: string | null): OnboardingDismissReason | null {
  try {
    const stored = localStorage.getItem(key(username));
    if (stored === 'browse') return 'browse';
    if (stored === 'share' || stored === '1') return 'share';
    return null;
  } catch {
    return null;
  }
}

export function dismissOnboarding(username: string | null, reason: OnboardingDismissReason = 'share'): void {
  try {
    localStorage.setItem(key(username), reason);
  } catch {
    // Private mode / blocked storage: the worst case is seeing onboarding again.
  }
}


/** Where a reload of the onboarding comes back to: the saved step if it is one of those that can be resumed and is in this
 *  flow, otherwise the first one. */
export function resumeIndex(steps: readonly string[], saved: string | null, resumable: readonly string[]): number {
  const at = saved ? steps.indexOf(saved) : -1;
  return at > 0 && resumable.includes(steps[at]) ? at : 0;
}

/** The person has had a pet in their list on this device. One who has none now, after that, was not sent away to
 *  «learn the app» again: the owner closed the access, or the pet was deleted, and onboarding would explain nothing. */
const hadKey = (username: string | null) => `petzy:hadPets:${username ?? ''}`;

export function rememberHavingPets(username: string | null): void {
  try {
    localStorage.setItem(hadKey(username), '1');
  } catch {
    // Private mode: the worst case is seeing onboarding again.
  }
}

export function hadPets(username: string | null): boolean {
  try {
    return localStorage.getItem(hadKey(username)) === '1';
  } catch {
    return false;
  }
}

export function clearOnboardingState(username: string | null): void {
  try {
    localStorage.removeItem(key(username));
    localStorage.removeItem(hadKey(username));
  } catch {
    // Private mode / blocked storage.
  }
}
