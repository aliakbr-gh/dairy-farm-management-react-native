import type { Language, Translate } from './index';
import { ageInMonths, daysBetween } from '../utils/dates';
import { AppError } from '../utils/errors';
import { formatNumber } from '../utils/numbers';

/** Everything that turns stored values into text for the current language. */
export function createFormatter(t: Translate, language: Language, currency: string) {
  // Isolates a left-to-right run, so "-1,500" keeps its sign in front inside Urdu text.
  const ltr = (text: string) => (language === 'ur' ? `\u2066${text}\u2069` : text);
  const number = (value: number, decimals = 2) => ltr(formatNumber(value, decimals));
  const money = (value: number) =>
    ltr(`${value < 0 ? '-' : ''}${currency} ${formatNumber(Math.abs(value))}`.trim());
  const date = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return `${d} ${t(`months.${m}`)} ${y}`;
  };
  return {
    /** For text that must read left to right, such as a phone number. */
    ltr,
    number,
    money,
    date,
    liters: (value: number, decimals = 2) => t('time.liters', { n: number(value, decimals) }),
    month: (month: string) => {
      const [y, m] = month.split('-').map(Number);
      return `${t(`months.${m}`)} ${y}`;
    },
    due: (iso: string, on: string) => {
      const days = daysBetween(on, iso);
      if (days === 0) {
        return t('common.today');
      }
      if (days === 1) {
        return t('time.tomorrow');
      }
      if (days === -1) {
        return t('time.yesterday');
      }
      return days > 0 ? t('time.inDays', { n: days }) : t('time.daysAgo', { n: -days });
    },
    age: (birth: string, on: string) => {
      const total = ageInMonths(birth, on);
      const [y, m] = [Math.floor(total / 12), total % 12];
      if (total === 0) {
        const days = Math.max(0, daysBetween(birth, on));
        return days === 1 ? t('time.oneDay') : t('time.days', { n: days });
      }
      if (!y) {
        return t('time.months', { n: m });
      }
      return m ? t('time.yearsMonths', { y, m }) : t('time.years', { n: y });
    },
    error: (error: unknown) => {
      if (!(error instanceof AppError)) {
        return t('errors.unknown');
      }
      const params = { ...error.params };
      if (typeof params.field === 'string') {
        params.field = t(`fields.${params.field}`);
      }
      if (typeof params.unit === 'string') {
        params.unit = t(`options.unit.${params.unit}`);
      }
      return t(`errors.${error.code}`, params);
    },
  };
}
export type Formatter = ReturnType<typeof createFormatter>;
