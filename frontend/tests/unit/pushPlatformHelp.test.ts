import { describe, expect, it } from 'vitest';
import { detectPushPlatform, pushPlatformHelp } from '../../src/utils/pushPlatformHelp';

describe('pushPlatformHelp', () => {
  it('detects iOS, Android, and desktop user agents', () => {
    expect(detectPushPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('ios');
    expect(detectPushPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('android');
    expect(detectPushPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('desktop');
  });

  it('returns detected guide first and remaining two guides in others', () => {
    const result = pushPlatformHelp('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    expect(result.current.id).toBe('ios');
    expect(result.current.steps.length).toBeGreaterThanOrEqual(3);
    expect(result.others.map((g) => g.id)).toEqual(['android', 'desktop']);
  });
});
