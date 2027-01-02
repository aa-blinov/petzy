import type { HealthRecord } from '../services/healthRecords.service';
import type { Pet } from '../services/pets.service';
import { pluralRu } from './relativeTime';
import { formatAmount } from './stock';
import { wallDate } from './timezone';

export interface PetSummaryStat {
  label: string;
  value: string;
  actionPath?: string;
  ariaLabel?: string;
  empty?: boolean;
}

function positiveNumber(raw: unknown): number | null {
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/** Three compact daily counters shown inside the Dashboard hero pet card. */
export function buildPetSummaryStats(
  pet: Pick<Pet, 'species' | 'tiles_settings' | 'latest_weight'>,
  items: HealthRecord[],
  todayStr: string,
): PetSummaryStat[] {
  const todayItems = items.filter((item) => wallDate(String(item.date_time ?? '')) === todayStr);

  const feedings = todayItems.filter((item) => item.record_type === 'feeding');
  const totalGrams = feedings.reduce((sum, item) => sum + (positiveNumber(item.fields?.food_weight) ?? 0), 0);
  const feedingEmpty = totalGrams <= 0 && feedings.length === 0;
  const feedingValue =
    totalGrams > 0
      ? `${formatAmount(totalGrams)} г`
      : feedings.length > 0
        ? `${feedings.length} ${pluralRu(feedings.length, 'раз', 'раза', 'раз')}`
        : 'Кормление';

  const todayWalks = todayItems.filter((item) => item.record_type === 'walk');
  const tracksWalk =
    todayWalks.length > 0 ||
    (pet.tiles_settings?.visible?.walk !== false && (pet.species === 'собака' || pet.species === 'dog'));
  const todayLitter = todayItems.filter((item) => item.record_type === 'litter');
  const isCat = pet.species === 'кошка' || pet.species === 'кот' || pet.species === 'cat';
  const tracksLitter = todayLitter.length > 0 || (pet.tiles_settings?.visible?.litter !== false && isCat);

  let secondStat: PetSummaryStat;
  if (tracksWalk) {
    const totalMinutes = todayWalks.reduce(
      (sum, item) => sum + (positiveNumber(item.fields?.duration ?? item.fields?.minutes) ?? 0),
      0,
    );
    const walkEmpty = totalMinutes <= 0 && todayWalks.length === 0;
    secondStat = {
      label: walkEmpty ? 'Сегодня нет' : 'Выгул сегодня',
      value:
        totalMinutes > 0
          ? `${formatAmount(totalMinutes)} мин`
          : todayWalks.length > 0
            ? `${todayWalks.length} ${pluralRu(todayWalks.length, 'раз', 'раза', 'раз')}`
            : 'Выгул',
      actionPath: '/form/walk',
      ariaLabel: 'Записать выгул',
      ...(walkEmpty ? { empty: true } : {}),
    };
  } else if (tracksLitter) {
    const litterEmpty = todayLitter.length === 0;
    secondStat = {
      label: litterEmpty ? 'Сегодня нет' : 'Лоток сегодня',
      value: litterEmpty
        ? 'Лоток'
        : `${todayLitter.length} ${pluralRu(todayLitter.length, 'раз', 'раза', 'раз')}`,
      actionPath: '/form/litter',
      ariaLabel: 'Записать смену лотка',
      ...(litterEmpty ? { empty: true } : {}),
    };
  } else {
    secondStat = {
      label: 'Записей сегодня',
      value:
        todayItems.length > 0
          ? `${todayItems.length} ${pluralRu(todayItems.length, 'запись', 'записи', 'записей')}`
          : 'Пока нет',
      ...(todayItems.length === 0 ? { empty: true } : {}),
    };
  }

  let latestWeight: number | null = null;
  let latestWeightDate: string | null = null;
  for (const item of items) {
    if (item.record_type === 'weight') {
      const w = positiveNumber(item.fields?.weight);
      if (w !== null) {
        latestWeight = w;
        const d = wallDate(String(item.date_time ?? ''));
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
          latestWeightDate = `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
        }
        break;
      }
    }
  }
  if (latestWeight === null) {
    latestWeight = positiveNumber(pet.latest_weight);
  }

  return [
    {
      label: feedingEmpty ? 'Сегодня нет' : 'Кормление сегодня',
      value: feedingValue,
      actionPath: '/form/feeding',
      ariaLabel: 'Записать кормление',
      ...(feedingEmpty ? { empty: true } : {}),
    },
    secondStat,
    {
      label: latestWeightDate ? `Вес, ${latestWeightDate}` : latestWeight === null ? 'Вес не записан' : 'Вес',
      value: latestWeight !== null ? `${formatAmount(latestWeight)} кг` : 'Вес',
      actionPath: '/form/weight',
      ariaLabel: 'Записать вес',
      ...(latestWeight === null ? { empty: true } : {}),
    },
  ];
}
