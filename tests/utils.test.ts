import * as d from '../src/utils/dates';
import { formatNumber, parseNumber, round2 } from '../src/utils/numbers';
import * as v from '../src/utils/validate';

describe('dates', () => {
  it('adds days across months, years and leap days', () => {
    expect(d.addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(d.addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(d.addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(d.addDays('2026-01-01', 283)).toBe('2026-10-11');
  });
  it('measures days, months and ages', () => {
    expect(d.daysBetween('2026-01-01', '2027-01-01')).toBe(365);
    expect(d.daysBetween('2026-01-10', '2026-01-01')).toBe(-9);
    expect(d.addMonths('2026-12', 1)).toBe('2027-01');
    expect(d.addMonths('2026-01', -1)).toBe('2025-12');
    expect(d.monthRange('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(d.ageInMonths('2025-01-15', '2026-01-14')).toBe(11);
    expect(d.ageInMonths('2025-01-15', '2026-01-15')).toBe(12);
    expect(d.weekday('2026-12-27')).toBe(0);
  });
  it('rejects dates that do not exist', () => {
    expect(d.isValidDate('2026-02-29')).toBe(false);
    expect(d.isValidDate('2026-1-1')).toBe(false);
    expect(d.isValidDate(null)).toBe(false);
    expect(d.isValidDate('2026-02-28')).toBe(true);
  });
});

describe('numbers', () => {
  it('rounds money', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(-2.345)).toBe(-2.35);
    expect(Object.is(round2(-0.001), 0)).toBe(true);
  });
  it('reads Western, Urdu and Arabic digits', () => {
    expect(parseNumber('1,250.50')).toBe(1250.5);
    expect(parseNumber('۱۲٫۵')).toBe(12.5);
    expect(parseNumber('٣٤')).toBe(34);
    for (const bad of ['', 'abc', '1.2.3', '-', '.']) {
      expect(parseNumber(bad)).toBeNull();
    }
  });
  it('formats with separators', () => {
    expect(formatNumber(1234567.5)).toBe('1,234,567.5');
    expect(formatNumber(100)).toBe('100');
    expect(formatNumber(-0.001)).toBe('0');
    expect(formatNumber(-1500, 0)).toBe('-1,500');
  });
});

describe('validation', () => {
  it('names the field at fault', () => {
    expect(() => v.requireText('  ', 'tag')).toThrow(
      expect.objectContaining({ code: 'required', params: { field: 'tag' } }),
    );
    expect(v.requireText(' A1 ', 'tag')).toBe('A1');
    expect(() => v.requireDate('2026-13-01')).toThrow('invalidDate');
    expect(() => v.requirePositive(0, 'liters')).toThrow('mustBePositive');
    expect(() => v.requirePositive(NaN, 'liters')).toThrow('mustBePositive');
    expect(() => v.nonNegative(-1, 'cost')).toThrow('mustNotBeNegative');
    expect(v.nonNegative(null, 'cost')).toBe(0);
    expect(() => v.requireRange(16, 0, 15, 'fat')).toThrow('outOfRange');
    expect(v.requireRange(null, 0, 15, 'fat')).toBeNull();
  });
});
