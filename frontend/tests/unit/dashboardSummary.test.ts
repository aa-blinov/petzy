import { describe, expect, it } from 'vitest';
import { buildPetSummaryStats } from '../../src/utils/dashboardSummary';
import type { HealthRecord } from '../../src/services/healthRecords.service';

const makeRecord = (overrides: Partial<HealthRecord>): HealthRecord => ({
  _id: 'r1',
  pet_id: 'p1',
  date_time: '2027-01-01 09:00',
  fields: {},
  ...overrides,
});

describe('buildPetSummaryStats', () => {
  it('computes feeding grams, walk minutes, and latest weight for a dog', () => {
    const items: HealthRecord[] = [
      makeRecord({ _id: '1', record_type: 'feeding', date_time: '2027-01-01 08:30', fields: { food_weight: 195 } }),
      makeRecord({ _id: '2', record_type: 'feeding', date_time: '2027-01-01 13:00', fields: { food_weight: 201 } }),
      makeRecord({ _id: '3', record_type: 'walk', date_time: '2027-01-01 12:00', fields: { duration: 45 } }),
      makeRecord({ _id: '4', record_type: 'walk', date_time: '2026-12-31 18:00', fields: { duration: 60 } }),
      makeRecord({ _id: '5', record_type: 'weight', date_time: '2026-12-30 10:00', fields: { weight: 29.1 } }),
    ];

    expect(buildPetSummaryStats({ species: 'собака', latest_weight: 28.5 }, items, '2027-01-01')).toEqual([
      { label: 'Кормление сегодня', value: '396 г', actionPath: '/form/feeding', ariaLabel: 'Записать кормление' },
      { label: 'Выгул сегодня', value: '45 мин', actionPath: '/form/walk', ariaLabel: 'Записать выгул' },
      { label: 'Вес, 30.12.2026', value: '29,1 кг', actionPath: '/form/weight', ariaLabel: 'Записать вес' },
    ]);
  });

  it('uses interactive litter stat for cats with no walks', () => {
    const items: HealthRecord[] = [
      makeRecord({ _id: '1', record_type: 'feeding', date_time: '2027-01-01 09:00', fields: {} }),
      makeRecord({ _id: '2', record_type: 'litter', date_time: '2027-01-01 10:00', fields: {} }),
    ];

    expect(buildPetSummaryStats({ species: 'кошка', latest_weight: 4.6 }, items, '2027-01-01')).toEqual([
      { label: 'Кормление сегодня', value: '1 раз', actionPath: '/form/feeding', ariaLabel: 'Записать кормление' },
      { label: 'Лоток сегодня', value: '1 раз', actionPath: '/form/litter', ariaLabel: 'Записать смену лотка' },
      { label: 'Вес', value: '4,6 кг', actionPath: '/form/weight', ariaLabel: 'Записать вес' },
    ]);
  });

  it('shows calm empty states when there are no records today and no weight', () => {
    expect(buildPetSummaryStats({ species: 'собака' }, [], '2027-01-01')).toEqual([
      { label: 'Сегодня нет', value: 'Кормление', actionPath: '/form/feeding', ariaLabel: 'Записать кормление', empty: true },
      { label: 'Сегодня нет', value: 'Выгул', actionPath: '/form/walk', ariaLabel: 'Записать выгул', empty: true },
      { label: 'Вес не записан', value: 'Вес', actionPath: '/form/weight', ariaLabel: 'Записать вес', empty: true },
    ]);
  });

  it('shows interactive empty litter state for cats with no records today', () => {
    expect(buildPetSummaryStats({ species: 'кошка' }, [], '2027-01-01')[1]).toEqual({
      label: 'Сегодня нет',
      value: 'Лоток',
      actionPath: '/form/litter',
      ariaLabel: 'Записать смену лотка',
      empty: true,
    });
  });

  it('shows «Пока нет» for empty non-dog/non-cat daily count', () => {
    expect(buildPetSummaryStats({ species: 'хомяк' }, [], '2027-01-01')[1]).toEqual({
      label: 'Записей сегодня',
      value: 'Пока нет',
      empty: true,
    });
  });

  it('uses walk minutes fallback from fields.minutes when duration is absent', () => {
    const items: HealthRecord[] = [
      makeRecord({ _id: '1', record_type: 'walk', date_time: '2027-01-01 10:00', fields: { minutes: 30 } }),
    ];
    expect(buildPetSummaryStats({ species: 'dog' }, items, '2027-01-01')[1]).toEqual({
      label: 'Выгул сегодня',
      value: '30 мин',
      actionPath: '/form/walk',
      ariaLabel: 'Записать выгул',
    });
  });
});
