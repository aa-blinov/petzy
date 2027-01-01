import type { HealthRecord } from '../services/healthRecords.service';
import type { Pet } from '../services/pets.service';
import { pluralRu } from './relativeTime';
import { formatAmount } from './stock';
import { wallDate } from './timezone';

export interface PetSummaryStat {
  label: string;
  value: string;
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
  const feedingValue =
    totalGrams > 0
      ? `${formatAmount(totalGrams)} г`
      : feedings.length > 0
        ? `${feedings.length} ${pluralRu(feedings.length, 'раз', 'раза', 'раз')}`
        : 'Пока нет';

  const todayWalks = todayItems.filter((item) => item.record_type === 'walk');
  const tracksWalk =
    todayWalks.length > 0 ||
    (pet.tiles_settings?.visible?.walk !== false && (pet.species === 'собака' || pet.species === 'dog'));

  let secondStat: PetSummaryStat;
  if (tracksWalk) {
    const totalMinutes = todayWalks.reduce(
      (sum, item) => sum + (positiveNumber(item.fields?.duration ?? item.fields?.minutes) ?? 0),
      0,
    );
    secondStat = {
      label: 'Выгул',
      value:
        totalMinutes > 0
          ? `${formatAmount(totalMinutes)} мин`
          : todayWalks.length > 0
            ? `${todayWalks.length} ${pluralRu(todayWalks.length, 'раз', 'раза', 'раз')}`
            : 'Пока нет',
    };
  } else {
    secondStat = {
      label: 'Сегодня',
      value:
        todayItems.length > 0
          ? `${todayItems.length} ${pluralRu(todayItems.length, 'запись', 'записи', 'записей')}`
          : 'Пока нет',
    };
  }

  let latestWeight: number | null = null;
  for (const item of items) {
    if (item.record_type === 'weight') {
      const w = positiveNumber(item.fields?.weight);
      if (w !== null) {
        latestWeight = w;
        break;
      }
    }
  }
  if (latestWeight === null) {
    latestWeight = positiveNumber(pet.latest_weight);
  }

  return [
    { label: 'Кормление', value: feedingValue },
    secondStat,
    { label: 'Вес', value: latestWeight !== null ? `${formatAmount(latestWeight)} кг` : 'Не указан' },
  ];
}
