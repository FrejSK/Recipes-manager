/** What one serving of a recipe is; null means an ordinary portion. Stored in D1 as the code. */
export const SERVINGS_UNITS = ['plate', 'bowl', 'cup', 'glass', 'tray', 'cake_tin', 'piece'] as const;
export type ServingsUnit = (typeof SERVINGS_UNITS)[number];

/** Slovak forms for 1, 2–4 and the rest (0, 5+). */
const FORMS: Record<ServingsUnit, readonly [string, string, string]> = {
  plate: ['tanier', 'taniere', 'tanierov'],
  bowl: ['miska', 'misky', 'misiek'],
  cup: ['hrnček', 'hrnčeky', 'hrnčekov'],
  glass: ['pohár', 'poháre', 'pohárov'],
  tray: ['plech', 'plechy', 'plechov'],
  cake_tin: ['tortová forma', 'tortové formy', 'tortových foriem'],
  piece: ['kus', 'kusy', 'kusov'],
};

export function servingsUnitLabel(unit: ServingsUnit, count = 1): string {
  const [one, few, many] = FORMS[unit];
  return count === 1 ? one : count >= 2 && count <= 4 ? few : many;
}

export function toServingsUnit(value: string | null): ServingsUnit | null {
  return SERVINGS_UNITS.find((u) => u === value) ?? null;
}
