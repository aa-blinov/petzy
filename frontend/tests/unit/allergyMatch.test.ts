import { describe, expect, it } from 'vitest';
import { findAllergyConflicts } from '../../src/utils/allergyMatch';

describe('findAllergyConflicts', () => {
  const allergies = [
    { substance: 'Амоксициллин', reaction: 'сыпь' },
    { substance: 'Курица', reaction: 'зуд' },
    { substance: 'Иод' },
  ];

  it('matches exact allergen case-insensitively and preserves reaction', () => {
    expect(findAllergyConflicts('амоксициллин', allergies)).toEqual([
      { substance: 'Амоксициллин', reaction: 'сыпь', matchedBy: 'direct' },
    ]);
  });

  it('matches Russian declensions and shared roots', () => {
    expect(findAllergyConflicts('Куриный гидролизат', allergies)).toEqual([
      { substance: 'Курица', reaction: 'зуд', matchedBy: 'synonym' },
    ]);
    expect(findAllergyConflicts('Амоксициллина тригидрат', allergies)).toEqual([
      { substance: 'Амоксициллин', reaction: 'сыпь', matchedBy: 'direct' },
    ]);
  });

  it('matches veterinary synonym drug classes', () => {
    expect(findAllergyConflicts('Синулокс 50 мг', allergies)).toEqual([
      { substance: 'Амоксициллин', reaction: 'сыпь', matchedBy: 'synonym' },
    ]);
    expect(findAllergyConflicts('Амоксиклав суспензия', allergies)).toEqual([
      { substance: 'Амоксициллин', reaction: 'сыпь', matchedBy: 'synonym' },
    ]);
  });

  it('returns empty list for unrelated medications or empty names', () => {
    expect(findAllergyConflicts('Дронтал Плюс', allergies)).toEqual([]);
    expect(findAllergyConflicts('', allergies)).toEqual([]);
  });

  it('does not false-positive on short unrelated strings', () => {
    expect(findAllergyConflicts('од', allergies)).toEqual([]);
    expect(findAllergyConflicts('ио', [{ substance: 'Ио' }])).toEqual([]);
  });

  it('deduplicates repeated allergen entries', () => {
    expect(
      findAllergyConflicts('Синулокс', [
        { substance: 'Амоксициллин', reaction: 'сыпь' },
        { substance: 'амоксициллин', reaction: 'отёк' },
      ]),
    ).toHaveLength(1);
  });
});
