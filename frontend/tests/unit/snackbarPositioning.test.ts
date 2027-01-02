import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Snackbar.css positioning', () => {
  const css = readFileSync(resolve(__dirname, '../../src/components/Snackbar.css'), 'utf8');

  it('moves transient snackbars to the top when a sticky form button or bottom sheet is present', () => {
    const fabRule = css.indexOf('body:has(.app-fab) .snackbar');
    const stickyRule = css.indexOf('body:has(.form-sticky-action) .snackbar:not(.snackbar--update)');
    const sheetRule = css.indexOf('body:has(.md-sheet) .snackbar:not(.snackbar--update)');

    expect(fabRule).toBeGreaterThan(-1);
    expect(stickyRule).toBeGreaterThan(fabRule);
    expect(sheetRule).toBeGreaterThan(fabRule);
    expect(css.slice(stickyRule)).toContain('bottom: auto;');
    expect(css.slice(stickyRule)).toContain('height: fit-content;');
  });
});
