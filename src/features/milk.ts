import type { Sql } from '../db/database';
import { addDays, daysBetween } from '../utils/dates';
import { AppError } from '../utils/errors';
import { round2 } from '../utils/numbers';
import { nonNegative, requireDate, requireRange } from '../utils/validate';
import { herdFemales, listBreedingEvents } from './breeding';
import { withdrawals } from './health';

export const SESSIONS = ['morning', 'noon', 'evening'] as const;
export type Session = (typeof SESSIONS)[number];
const MAX_LITERS_PER_SESSION = 60;

export interface MilkEntry {
  animal_id: number;
  liters: number | null;
  fat?: number | null;
  protein?: number | null;
  scc?: number | null;
}

export interface MilkSheetRow extends MilkEntry {
  tag: string;
  name: string | null;
  fat: number | null;
  protein: number | null;
  scc: number | null;
  /** Same session the day before, to make typing mistakes stand out. */
  previous: number | null;
  withdrawalUntil: string | null;
}

/** Cows to milk: those in milk, plus any recorded in the last week even if no calving is on file. */
export async function milkSheet(
  db: Sql,
  date: string,
  session: Session,
  allFemales = false,
): Promise<MilkSheetRow[]> {
  const females = await herdFemales(db);
  const records = await db.all<MilkEntry & { date: string; session: Session }>(
    'SELECT * FROM milk_records WHERE date BETWEEN ? AND ?',
    [addDays(date, -7), date],
  );
  const held = await withdrawals(db, date);
  const recent = new Set(records.map(r => r.animal_id));
  const find = (id: number, on: string) =>
    records.find(r => r.animal_id === id && r.date === on && r.session === session);
  return females
    .filter(f => allFemales || f.state.lactating || recent.has(f.id))
    .map(f => {
      const now = find(f.id, date);
      return {
        animal_id: f.id,
        tag: f.tag,
        name: f.name,
        liters: now?.liters ?? null,
        fat: now?.fat ?? null,
        protein: now?.protein ?? null,
        scc: now?.scc ?? null,
        previous: find(f.id, addDays(date, -1))?.liters ?? null,
        withdrawalUntil: held.get(f.id) ?? null,
      };
    });
}

/** Saves one session. An empty or zero amount removes that cow's record. */
export function saveMilkSheet(
  db: Sql,
  date: string,
  session: Session,
  entries: MilkEntry[],
  on: string,
): Promise<void> {
  return db.transaction(async tx => {
    if (requireDate(date) > on) {
      throw new AppError('dateInFuture');
    }
    for (const entry of entries) {
      const liters = round2(nonNegative(entry.liters, 'liters'));
      if (!liters) {
        await tx.run('DELETE FROM milk_records WHERE animal_id=? AND date=? AND session=?', [
          entry.animal_id,
          date,
          session,
        ]);
        continue;
      }
      requireRange(liters, 0, MAX_LITERS_PER_SESSION, 'liters');
      const animal = await tx.get<{ sex: string }>('SELECT sex FROM animals WHERE id = ?', [
        entry.animal_id,
      ]);
      if (animal?.sex !== 'female') {
        throw new AppError('femaleOnly');
      }
      await tx.run(
        `INSERT INTO milk_records (animal_id, date, session, liters, fat, protein, scc)
         VALUES (?,?,?,?,?,?,?) ON CONFLICT (animal_id, date, session) DO UPDATE SET
         liters=excluded.liters, fat=excluded.fat, protein=excluded.protein, scc=excluded.scc`,
        [
          entry.animal_id,
          date,
          session,
          liters,
          requireRange(entry.fat, 0, 15, 'fat'),
          requireRange(entry.protein, 0, 10, 'protein'),
          requireRange(entry.scc, 0, 10_000, 'scc'),
        ],
      );
    }
  });
}

export interface DailyMilk {
  date: string;
  liters: number;
  cows: number;
}

/** One row per day in the range, including days with no milk. */
export async function dailyMilk(db: Sql, from: string, to: string): Promise<DailyMilk[]> {
  const rows = await db.all<DailyMilk>(
    `SELECT date, SUM(liters) AS liters, COUNT(DISTINCT animal_id) AS cows FROM milk_records
     WHERE date BETWEEN ? AND ? GROUP BY date`,
    [from, to],
  );
  const byDate = new Map(rows.map(r => [r.date, r]));
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => {
    const date = addDays(from, i);
    const row = byDate.get(date);
    return { date, liters: round2(row?.liters ?? 0), cows: row?.cows ?? 0 };
  });
}

export async function milkTotal(db: Sql, from: string, to: string): Promise<number> {
  const row = await db.get<{ liters: number | null }>(
    'SELECT SUM(liters) AS liters FROM milk_records WHERE date BETWEEN ? AND ?',
    [from, to],
  );
  return round2(row?.liters ?? 0);
}

export interface CowPerformance {
  animal_id: number;
  tag: string;
  name: string | null;
  liters: number;
  days: number;
  perDay: number;
  fat: number | null;
  protein: number | null;
  scc: number | null;
}

/** Best yield first. Quality is weighted by litres, so a small sample cannot skew it. */
export async function cowPerformance(db: Sql, from: string, to: string): Promise<CowPerformance[]> {
  const weighted = (c: string) =>
    `SUM(${c} * liters) / SUM(CASE WHEN ${c} IS NOT NULL THEN liters END) AS ${c}`;
  const rows = await db.all<Omit<CowPerformance, 'perDay'>>(
    `SELECT m.animal_id, a.tag, a.name, SUM(m.liters) AS liters, COUNT(DISTINCT m.date) AS days,
       ${weighted('fat')}, ${weighted('protein')}, ${weighted('scc')}
     FROM milk_records m JOIN animals a ON a.id = m.animal_id
     WHERE m.date BETWEEN ? AND ? GROUP BY m.animal_id`,
    [from, to],
  );
  const tidy = (n: number | null) => (n == null ? null : round2(n));
  return rows
    .map(r => ({
      ...r,
      liters: round2(r.liters),
      perDay: round2(r.liters / r.days),
      fat: tidy(r.fat),
      protein: tidy(r.protein),
      scc: tidy(r.scc),
    }))
    .sort((a, b) => b.perDay - a.perDay);
}

export interface Lactation {
  number: number;
  start: string;
  end: string | null;
  liters: number;
  days: number;
  peak: number;
}

/** Yield for each lactation of one animal, newest first. */
export async function lactations(db: Sql, animalId: number, on: string): Promise<Lactation[]> {
  const events = (await listBreedingEvents(db, animalId)).reverse();
  const calvings = events.filter(e => e.type === 'calving');
  const result: Lactation[] = [];
  for (const [i, calving] of calvings.entries()) {
    const next = calvings[i + 1]?.date;
    const dried = events.find(
      e => e.type === 'dry_off' && e.date >= calving.date && (!next || e.date < next),
    )?.date;
    const end = dried ?? (next ? addDays(next, -1) : null);
    const days = await dailyRows(db, animalId, calving.date, end ?? on);
    result.push({
      number: i + 1,
      start: calving.date,
      end,
      liters: round2(days.reduce((sum, d) => sum + d.liters, 0)),
      days: Math.max(0, daysBetween(calving.date, end ?? on)),
      peak: round2(Math.max(0, ...days.map(d => d.liters))),
    });
  }
  return result.reverse();
}

export const dailyRows = (db: Sql, animalId: number, from: string, to: string) =>
  db.all<{ date: string; liters: number }>(
    `SELECT date, SUM(liters) AS liters FROM milk_records
     WHERE animal_id = ? AND date BETWEEN ? AND ? GROUP BY date ORDER BY date`,
    [animalId, from, to],
  );
