// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DatePickerField } from '../../src/components/DatePickerField';
import { HELP_FAQ } from '../../src/content/help';

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../src/services/api', () => ({
  default: {
    delete: vi.fn(),
    defaults: { baseURL: '/api' },
  },
}));

describe('UX Round 14 polish fixes', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('prefills existing date when opening «Ввести цифрами» in DatePickerField', () => {
    render(
      <DatePickerField
        label="Дата визита"
        value="2026-12-23"
        onChange={vi.fn()}
      />,
    );

    const btn = [...document.querySelectorAll('md-text-button, md-filled-tonal-button, button')].find(
      (el) => (el.textContent || '').trim() === 'Ввести цифрами',
    );
    expect(btn).toBeTruthy();
    fireEvent.click(btn!);

    const input = screen.getAllByLabelText('Дата визита, цифрами').find((el) => el.tagName === 'INPUT') as HTMLInputElement;
    expect(input.value).toBe('23.12.2026');
  });

  it('confirms restoration with a toast when undoing deleteWithUndo', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const deferred = await import('../../src/utils/deferredDelete');
    const snackbar = await import('../../src/utils/snackbar');

    act(() => {
      deferred.deleteWithUndo({ id: 'e1', path: '/events/e1', message: 'Запись удалена', onDeleted: () => {} });
    });
    const bar = snackbar.getSnackbar();
    await act(async () => {
      await snackbar.runSnackbarAction(bar!.id);
    });
    expect(snackbar.getSnackbar()?.message).toBe('Запись возвращена');
  });

  it('matches actual button label and family permissions in help FAQ', () => {
    const addEntry = HELP_FAQ.find((entry) => entry.id === 'add-record');
    expect(addEntry?.body.join(' ')).toContain('«Записать»');
    expect(addEntry?.body.join(' ')).toContain('Владелец питомца');
  });

  it('keeps spacing, 44px links, unclipped wordmark, and non-overlapping document actions in CSS', () => {
    const docsCss = readFileSync(resolve(__dirname, '../../src/pages/DocumentsList.css'), 'utf8');
    expect(docsCss).toMatch(/\.docs__action-link\s*\{[^}]*margin:\s*0;/);
    expect(docsCss).toMatch(/\.docs__action-link\s*\{[^}]*font-size:\s*var\(--text-sm\);/);

    const medsCss = readFileSync(resolve(__dirname, '../../src/pages/MedicationsList.css'), 'utf8');
    expect(medsCss).toMatch(/\.med-card__aside-row\s*\{[^}]*margin-top:\s*var\(--spacing-sm\);/);

    const nextCss = readFileSync(resolve(__dirname, '../../src/components/NextDoseWidget.css'), 'utf8');
    expect(nextCss).toMatch(/\.feed-meds__compact-row\s*\{[^}]*margin-top:\s*var\(--spacing-sm\);/);
    expect(nextCss).not.toMatch(/\.feed-meds__compact-text\s*\{[^}]*text-overflow:\s*ellipsis;/);

    const globals = readFileSync(resolve(__dirname, '../../src/styles/globals.css'), 'utf8');
    expect(globals).toMatch(/\.tap-link\s*\{[^}]*min-height:\s*var\(--touch-min\);/);
    expect(globals).toMatch(/\.auth-shell__wordmark\s*\{[^}]*line-height:\s*1\.25;/);
    expect(globals).toMatch(/\.md-input__toggle\s*\{[^}]*margin:\s*-11px -10px -11px 0;/);
  });
});
