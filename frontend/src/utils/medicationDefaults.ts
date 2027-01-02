/** Monday to Sunday, as the schedule keeps them (0 is Monday). */
export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** What a new course starts with: given every day (narrowing the week is the optional part) and begun today,
 *  as the record forms start from today. A course being edited starts from what is saved instead. */
export function newCourseDefaults(today: string): { days: number[]; started_on: string } {
  return { days: [...ALL_WEEKDAYS], started_on: today };
}

/** Default time for a new scheduled course so a course created midday doesn't appear overdue right away. */
export function defaultCourseTime(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 8 || hour >= 23) return '08:00';
  return `${String(hour + 1).padStart(2, '0')}:00`;
}
