import { describe, expect, it } from 'vitest';
import { canPrefetchAuthData } from '../../src/hooks/useSession';

describe('canPrefetchAuthData', () => {
  it('blocks speculative requests on login/public pages and when signed out', () => {
    expect(canPrefetchAuthData(true, true, true)).toBe(false);
    expect(canPrefetchAuthData(false, false, true)).toBe(false);
  });

  it('blocks speculative requests on a logged-out cold start without stored hint', () => {
    expect(canPrefetchAuthData(false, undefined, false)).toBe(false);
  });

  it('allows parallel requests when session hint exists or auth is confirmed', () => {
    expect(canPrefetchAuthData(false, undefined, true)).toBe(true);
    expect(canPrefetchAuthData(false, true, false)).toBe(true);
  });
});
