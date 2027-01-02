import { describe, expect, it } from 'vitest';
import { buildVaccinationDocPrefill } from '../../src/utils/vaccinationDocPrefill';

describe('buildVaccinationDocPrefill', () => {
  it('uses document_date when present and leaves generic container titles blank', () => {
    expect(
      buildVaccinationDocPrefill({
        id: 'doc-1',
        title: 'Ветпаспорт',
        document_date: '2025-11-28',
        expires_at: '2026-11-28',
        filedDate: '2026-12-30',
      }),
    ).toEqual({
      title: '',
      date: '2025-11-28',
      next_due: '2026-11-28',
      document_ids: ['doc-1'],
    });
  });

  it('leaves Паспорт and Сертификат blank as vaccine name', () => {
    expect(
      buildVaccinationDocPrefill({
        id: 'doc-2',
        title: 'Паспорт, прививки 2025',
        document_date: null,
        expires_at: null,
        filedDate: '2026-12-20',
      }).title,
    ).toBe('');
    expect(
      buildVaccinationDocPrefill({
        id: 'doc-3',
        title: 'Сертификат вакцинации',
        document_date: null,
        expires_at: null,
        filedDate: '2026-12-20',
      }).title,
    ).toBe('');
  });

  it('keeps specific vaccine titles and blanks dates when already expired', () => {
    expect(
      buildVaccinationDocPrefill({
        id: 'doc-4',
        title: 'Нобивак DHPPi',
        document_date: '2025-10-01',
        expires_at: '2025-09-01',
        filedDate: '2026-12-20',
      }),
    ).toEqual({
      title: 'Нобивак DHPPi',
      date: '',
      next_due: '',
      document_ids: ['doc-4'],
    });
  });
});
