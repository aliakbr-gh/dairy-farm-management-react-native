/** Dates are plain `YYYY-MM-DD` strings in the farm's local time, so they sort and compare as text. */
const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export function toISO(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const today = (): string => toISO(new Date());

function toUTC(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

const fromUTC = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const ms = toUTC(value);
  return !Number.isNaN(ms) && fromUTC(ms) === value;
}

export const addDays = (iso: string, days: number): string =>
  fromUTC(toUTC(iso) + days * DAY_MS);

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((toUTC(to) - toUTC(from)) / DAY_MS);

export const monthOf = (iso: string): string => iso.slice(0, 7);

export function addMonths(month: string, count: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + count;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export const monthRange = (month: string): { from: string; to: string } => ({
  from: `${month}-01`,
  to: `${month}-${pad(daysInMonth(month))}`,
});

/** 0 = Sunday. */
export const weekday = (iso: string): number => new Date(toUTC(iso)).getUTCDay();

export function ageInMonths(birth: string, on: string): number {
  const [y1, m1, d1] = birth.split('-').map(Number);
  const [y2, m2, d2] = on.split('-').map(Number);
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}
