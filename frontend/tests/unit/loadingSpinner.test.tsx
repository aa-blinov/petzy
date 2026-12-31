import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { LoadingSpinner } from '../../src/components/LoadingSpinner';

afterEach(() => cleanup());

describe('LoadingSpinner', () => {
  it('delays fullscreen display by default and stays below fixed navigation bars', () => {
    render(<LoadingSpinner />);
    const el = screen.getByRole('status');
    expect(el.className).toContain('loading-spinner--delayed');
    expect(Number(el.style.zIndex)).toBeLessThan(100);
    expect(el.style.background).toContain('--pet-scene-bg');
  });

  it('skips the anti-flash delay when immediate is set', () => {
    render(<LoadingSpinner immediate />);
    const el = screen.getByRole('status');
    expect(el.className).not.toContain('loading-spinner--delayed');
  });

  it('does not apply fullscreen delay class when inline', () => {
    render(<LoadingSpinner fullscreen={false} />);
    const el = screen.getByRole('status');
    expect(el.className).not.toContain('loading-spinner--delayed');
  });
});
