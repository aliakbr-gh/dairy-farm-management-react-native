import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { i18n } from '../src/i18n';
import { en } from '../src/i18n/en';
import { createFormatter } from '../src/i18n/format';
import { ur } from '../src/i18n/ur';
import { AppError } from '../src/utils/errors';

type Tree = { [key: string]: string | Tree };
const flatten = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.assign({}, ...Object.entries(tree).map(([k, v]) =>
    typeof v === 'string' ? { [prefix + k]: v } : flatten(v, `${prefix}${k}.`)));
const [english, urdu] = [flatten(en), flatten(ur)];
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(f =>
    f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []);
const source = files('src').filter(f => !f.includes('i18n/')).map(f => readFileSync(f, 'utf8')).join('\n');

it('has the same keys and the same placeholders in both languages', () => {
  expect(Object.keys(urdu).sort()).toEqual(Object.keys(english).sort());
  const holes = (text: string) => (text.match(/{{\w+}}/g) ?? []).sort();
  for (const key of Object.keys(english)) {
    expect([key, holes(urdu[key])]).toEqual([key, holes(english[key])]);
  }
});

it('leaves nothing untranslated', () => {
  const same = Object.keys(english).filter(k => english[k] === urdu[k]);
  expect(same.sort()).toEqual(['language.en', 'language.ur']);
});

it('defines every key the code asks for', () => {
  const used = [...source.matchAll(/\bt\(\s*'([\w.]+)'/g)].map(m => m[1]);
  expect([...new Set(used)].filter(k => !(k in english))).toEqual([]);
});

it('explains every error the code can raise, naming real fields', () => {
  const codes = [...source.matchAll(/new AppError\(\s*'(\w+)'/g)].map(m => `errors.${m[1]}`);
  const fields = [...source.matchAll(/field: '(\w+)'/g)].map(m => `fields.${m[1]}`);
  const checks = [...source.matchAll(
    /(?:requireText|requireDate|optionalDate|requirePositive|nonNegative|requireRange|later)\([^;{]*?'(\w+)'\)/g,
  )].map(m => `fields.${m[1]}`);
  expect(codes.length).toBeGreaterThan(30);
  expect([...new Set([...codes, ...fields, ...checks])].filter(k => !(k in english))).toEqual([]);
});

describe('formatting', () => {
  const make = (language: 'en' | 'ur') =>
    createFormatter(i18n.getFixedT(language) as never, language, 'Rs');
  const f = make('en');

  it('writes money, dates and ages', () => {
    expect(f.money(1234.5)).toBe('Rs 1,234.5');
    expect(f.money(-1500)).toBe('-Rs 1,500');
    expect(f.date('2026-12-07')).toBe('7 Dec 2026');
    expect(make('ur').date('2026-12-07')).toBe('7 دسمبر 2026');
    expect(f.liters(12.5)).toBe('12.5 L');
    expect(f.age('2026-06-14', '2026-06-15')).toBe('1 day');
    expect(f.age('2026-06-01', '2026-06-15')).toBe('14 days');
    expect(f.age('2025-12-01', '2026-06-15')).toBe('6 mo');
    expect(f.age('2023-04-01', '2026-06-15')).toBe('3 y 2 mo');
  });
  it('writes due dates relative to today', () => {
    expect(['2026-06-15', '2026-06-16', '2026-06-20', '2026-06-14', '2026-06-10'].map(d => f.due(d, '2026-06-15')))
      .toEqual(['Today', 'Tomorrow', 'In 5 days', 'Due yesterday', '5 days late']);
  });
  it('names the field in errors and hides unexpected ones', () => {
    expect(f.error(new AppError('required', { field: 'tag' }))).toBe('Tag number is required.');
    expect(make('ur').error(new AppError('required', { field: 'tag' }))).toBe('ٹیگ نمبر لازمی ہے۔');
    expect(f.error(new Error('SQLITE_BUSY'))).toBe(en.errors.unknown);
  });
});
