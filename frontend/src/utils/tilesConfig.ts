import type { TileColor } from './constants';
import type { EventType } from '../services/eventTypes.service';
import { getSpecies, type BuiltinEvent } from './species';

export interface TileConfig {
  id: string;
  title: string;
  color: TileColor;
  isTile?: boolean; // If false, won't show on Dashboard grid, QuickAddSheet or in Tiles Settings
  /** The family's own type: the add sheet says so, so it is not taken for a built-in one of the same name. */
  custom?: boolean;
}

/** The one tile not driven by the event-type registry — medications have
 *  their own domain (courses, doses, inventory), not a generic event. */
export const MEDICATIONS_TILE: TileConfig = {
  id: 'medications',
  title: 'Лекарства',
  color: 'purple',
  isTile: false,
};

/** Every quick-add tile: one per registered event type, plus medications.
 *  The registry is already sorted builtin-first then alphabetically, so
 *  this needs no further default ordering — `tiles_settings.order` (per
 *  pet) is what actually reorders/hides them at render time. */
export function buildTiles(eventTypes: EventType[]): TileConfig[] {
  return [
    ...eventTypes.map((t): TileConfig => ({ id: t.key, title: t.label, color: t.color, custom: !t.is_builtin })),
    MEDICATIONS_TILE,
  ];
}

/** The catalogue's groups, in the order they are listed. A type says which it is in (`category`); the family's own are «Свои». */
export const EVENT_CATEGORIES = [
  { key: 'food', label: 'Питание и вода' },
  { key: 'excretion', label: 'Туалет' },
  { key: 'health', label: 'Самочувствие и здоровье' },
  { key: 'care', label: 'Уход' },
  { key: 'activity', label: 'Активность' },
  { key: 'habitat', label: 'Среда обитания' },
  { key: 'custom', label: 'Свои' },
] as const;

/** The eight types every pet has always had on its «+». Anything added to the catalogue later is offered, not shown. */
export const ORIGINAL_EVENTS = ['feeding', 'weight', 'defecation', 'litter', 'asthma', 'eye_drops', 'ear_cleaning', 'tooth_brushing'] as const;

export interface TilesSettings {
  order: string[];
  visible: Record<string, boolean>;
}

/** Absent from `order` sorts last, absent from `visible` counts as shown
 *  (see TilesEditor) — so an empty default is enough: a pet with no saved
 *  preference just shows every tile in the registry's own order. */
export const DEFAULT_TILES_SETTINGS: TilesSettings = { order: [], visible: {} };

const SHOWN_UNLESS_SAID = new Set<string>(ORIGINAL_EVENTS);

/** Detects uncustomized backend DEFAULT_TILES_SETTINGS where every built-in type is flagged true. */
export function isAllBuiltinsDefault(settings: TilesSettings): boolean {
  return Object.values(settings.visible).filter(Boolean).length >= 25;
}

/**
 * Whether a type is on this pet's «+». Said either way in `visible`, that is the answer (except an uncustomized
 * backend default where every built-in key is true, which falls back to the species starter set when `species` is given).
 * Never said: with `species`, that species' starter set; without `species`, the original eight. Custom types and
 * medications are always shown unless explicitly hidden.
 */
export function isTileShown(settings: TilesSettings, id: string, species?: string | null): boolean {
  if (species && isAllBuiltinsDefault(settings)) {
    return getSpecies(species).events.includes(id as BuiltinEvent) || id.startsWith('custom_') || id === 'medications';
  }
  const said = settings.visible[id];
  if (said !== undefined) return said;
  if (species) {
    return getSpecies(species).events.includes(id as BuiltinEvent) || id.startsWith('custom_') || id === 'medications';
  }
  return SHOWN_UNLESS_SAID.has(id) || id.startsWith('custom_') || id === 'medications';
}

/** The ids by the order the pet chose; one it never placed comes after those it did. */
export function byTileOrder<T extends { id: string }>(items: T[], settings: TilesSettings): T[] {
  const rank = (id: string) => {
    const at = settings.order.indexOf(id);
    return at === -1 ? Number.MAX_SAFE_INTEGER : at;
  };
  return [...items].sort((a, b) => rank(a.id) - rank(b.id));
}
