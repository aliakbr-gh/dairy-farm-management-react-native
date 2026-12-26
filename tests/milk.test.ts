import type { Database } from '../src/db/database';
import { saveAnimal } from '../src/features/animals';
import { recordBreeding } from '../src/features/breeding';
import { saveHealth } from '../src/features/health';
import * as m from '../src/features/milk';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
let db: Database;
let c1: number;
let c2: number;
const milk = (date: string, session: m.Session, ...entries: m.MilkEntry[]) =>
  m.saveMilkSheet(db, date, session, entries, TODAY);

beforeEach(async () => {
  db = await createTestDb();
  c1 = await saveAnimal(db, { tag: 'C1', species: 'cow', sex: 'female' }, TODAY);
  c2 = await saveAnimal(db, { tag: 'C2', species: 'cow', sex: 'female' }, TODAY);
  await recordBreeding(db, { animal_id: c1, type: 'calving', date: '2026-06-01' }, TODAY);
});

describe('milk sheet', () => {
  it('lists cows in milk, and others on request or once milked', async () => {
    const tags = async (all?: boolean) =>
      (await m.milkSheet(db, TODAY, 'morning', all)).map(r => r.tag);
    expect(await tags()).toEqual(['C1']);
    expect(await tags(true)).toEqual(['C1', 'C2']);
    await milk('2026-06-14', 'evening', { animal_id: c2, liters: 5 });
    expect(await tags()).toEqual(['C1', 'C2']);
  });

  it('shows saved values, yesterday and withdrawal', async () => {
    await milk('2026-06-14', 'morning', { animal_id: c1, liters: 9 });
    await milk(TODAY, 'morning', { animal_id: c1, liters: 10, fat: 4 });
    await saveHealth(db, { animal_id: c1, type: 'treatment', title: 'x', date: TODAY, withdrawal_until: '2026-06-18' }, TODAY);
    expect(await m.milkSheet(db, TODAY, 'morning')).toMatchObject([
      { liters: 10, fat: 4, previous: 9, withdrawalUntil: '2026-06-18' },
    ]);
  });

  it('replaces on save and removes on empty', async () => {
    await milk(TODAY, 'morning', { animal_id: c1, liters: 10 });
    await milk(TODAY, 'morning', { animal_id: c1, liters: 12 });
    expect(await m.milkTotal(db, TODAY, TODAY)).toBe(12);
    await milk(TODAY, 'morning', { animal_id: c1, liters: null });
    expect(await m.milkTotal(db, TODAY, TODAY)).toBe(0);
  });

  it('saves nothing when one entry is wrong', async () => {
    const bull = await saveAnimal(db, { tag: 'B', species: 'cow', sex: 'male' }, TODAY);
    const good = { animal_id: c1, liters: 10 };
    await expect(milk(TODAY, 'noon', good, { animal_id: c2, liters: 600 })).rejects.toThrow('outOfRange');
    await expect(milk(TODAY, 'noon', good, { animal_id: c2, liters: -1 })).rejects.toThrow('mustNotBeNegative');
    await expect(milk(TODAY, 'noon', good, { animal_id: bull, liters: 1 })).rejects.toThrow('femaleOnly');
    await expect(milk('2026-06-16', 'noon', good)).rejects.toThrow('dateInFuture');
    expect(await m.milkTotal(db, '2026-01-01', '2026-12-31')).toBe(0);
  });
});

describe('reports', () => {
  it('totals days and fills gaps', async () => {
    await milk('2026-06-13', 'morning', { animal_id: c1, liters: 10.1 }, { animal_id: c2, liters: 5.2 });
    await milk('2026-06-13', 'evening', { animal_id: c1, liters: 8 });
    await milk(TODAY, 'morning', { animal_id: c1, liters: 9 });
    expect(await m.dailyMilk(db, '2026-06-13', TODAY)).toEqual([
      { date: '2026-06-13', liters: 23.3, cows: 2 },
      { date: '2026-06-14', liters: 0, cows: 0 },
      { date: TODAY, liters: 9, cows: 1 },
    ]);
  });

  it('ranks cows and weights quality by litres', async () => {
    await milk(TODAY, 'morning', { animal_id: c1, liters: 10, fat: 4 }, { animal_id: c2, liters: 20 });
    await milk(TODAY, 'evening', { animal_id: c1, liters: 5, fat: 5.5 });
    await milk('2026-06-14', 'evening', { animal_id: c1, liters: 5 });
    expect(await m.cowPerformance(db, '2026-06-01', TODAY)).toMatchObject([
      { tag: 'C2', perDay: 20, fat: null },
      { tag: 'C1', liters: 20, days: 2, perDay: 10, fat: 4.5 },
    ]);
  });

  it('splits yield by lactation', async () => {
    await recordBreeding(db, { animal_id: c1, type: 'calving', date: '2025-05-01' }, TODAY);
    await recordBreeding(db, { animal_id: c1, type: 'dry_off', date: '2026-04-01' }, TODAY);
    await milk('2025-06-01', 'morning', { animal_id: c1, liters: 7 });
    await milk('2026-06-02', 'morning', { animal_id: c1, liters: 10 });
    await milk('2026-06-02', 'evening', { animal_id: c1, liters: 6 });
    await milk('2026-06-03', 'evening', { animal_id: c1, liters: 6 });
    expect(await m.lactations(db, c1, TODAY)).toEqual([
      { number: 2, start: '2026-06-01', end: null, liters: 22, days: 14, peak: 16 },
      { number: 1, start: '2025-05-01', end: '2026-04-01', liters: 7, days: 335, peak: 7 },
    ]);
  });
});
