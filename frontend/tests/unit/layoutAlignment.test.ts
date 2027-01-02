import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const srcRoot = resolve(process.cwd(), 'src');
const read = (rel: string) => readFileSync(resolve(srcRoot, rel), 'utf8');

describe('cross-screen layout alignment and anti-overload rules', () => {
  it('keeps form summary and disclosure rows flush and background-free', () => {
    const globals = read('styles/globals.css');
    expect(globals).toMatch(/\.form-when-summary\s*\{[^}]*padding:\s*var\(--spacing-sm\)\s+0;/);
    expect(globals).toMatch(/\.form-when-summary\s*\{[^}]*background:\s*transparent;/);
    expect(globals).toMatch(/\.form-when-summary\s*\{[^}]*border-top:\s*1px solid var\(--app-divider-color\);/);
    expect(globals).toMatch(/\.form-when-summary\s*\{[^}]*border-bottom:\s*1px solid var\(--app-divider-color\);/);
    expect(globals).toMatch(/\.form-when-summary__action\s*\{[^}]*padding:\s*0 0 0 var\(--spacing-sm\);/);
    expect(globals).toMatch(/\.form-disclosure\s*\{[^}]*padding:\s*var\(--spacing-xs\)\s+0;/);
    expect(globals).toMatch(/\.med-summary-line\s*\{[^}]*padding:\s*0;/);
    expect(globals).toMatch(/\.med-summary-line\s*\{[^}]*background:\s*transparent;/);
  });

  it('removes 4px horizontal margin offsets and stacked tinted boxes in sheets', () => {
    for (const rel of [
      'components/MedicalShareSheet.css',
      'components/PetShareSheet.css',
      'components/ProductPickerSheet.css',
    ]) {
      const css = read(rel);
      expect(css, rel).not.toMatch(/margin:\s*[^;]*\b4px\b/);
    }

    const medShare = read('components/MedicalShareSheet.css');
    expect(medShare).toMatch(/\.shsheet__toggle\s*\{[^}]*background:\s*transparent;/);
    expect(medShare).toMatch(/\.shsheet__preview\s*\{[^}]*background:\s*transparent;/);

    const addSheet = read('components/AddSheet.css');
    expect(addSheet).toMatch(/\.addsheet__med-group\s*\{[^}]*background:\s*transparent;/);
    expect(addSheet).toMatch(/\.addsheet__med-group\s*\{[^}]*padding:\s*0;/);
    expect(addSheet).toMatch(/\.addsheet__link\s*\{[^}]*padding:\s*0;/);
  });

  it('removes double horizontal insets inside forms and aligns inline pet sharing', () => {
    const petForm = read('pages/PetForm.tsx');
    expect(petForm).toMatch(/<section\s+className="safe-area-padding"\s+aria-label="Поделиться доступом"/);

    const medForm = read('pages/MedicationForm.tsx');
    expect(medForm).not.toContain("style={{ padding: '0 var(--spacing-md)' }}");
    expect(medForm).not.toContain("style={{ padding: '4px var(--spacing-sm)', fontSize: 'var(--text-xs)' }}");

    const healthForm = read('pages/HealthRecordForm.tsx');
    expect(healthForm).not.toContain("margin: '0 var(--spacing-md) var(--spacing-sm)'");

    const docForm = read('pages/DocumentForm.tsx');
    expect(docForm).not.toContain("padding: 'var(--spacing-sm) var(--spacing-lg) var(--spacing-md)'");

    const profileForm = read('pages/MedicalProfileForm.tsx');
    expect(profileForm).not.toContain("padding: '0 var(--spacing-lg)'");
  });

  it('avoids nested tinted inventory box inside NextDoseWidget and harmonizes allergy banner', () => {
    const nextDose = read('components/NextDoseWidget.tsx');
    expect(nextDose).not.toContain('surface-container-high');
    expect(nextDose).toContain('dose-card__link--muted');

    const medCard = read('pages/MedicalCard.css');
    expect(medCard).toMatch(/\.medcard__allergy-strip\s*\{[^}]*border:\s*none;[^}]*border-radius:\s*var\(--radius-lg\);/);
  });
});
