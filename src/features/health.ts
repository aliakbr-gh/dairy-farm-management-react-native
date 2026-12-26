import type { Sql } from '../db/database';
import { AppError } from '../utils/errors';
import { nonNegative, optionalDate, optionalText, requireDate, requireText } from '../utils/validate';
import { getAnimal } from './animals';
import { postToLedger } from './ledger';

export const HEALTH_TYPES = ['illness', 'treatment', 'vaccination', 'deworming', 'vet_visit'] as const;
export type HealthType = (typeof HEALTH_TYPES)[number];

export interface HealthRecord {
  id: number;
  animal_id: number;
  tag: string;
  type: HealthType;
  title: string;
  date: string;
  medicine: string | null;
  dose: string | null;
  vet: string | null;
  cost: number;
  next_due_date: string | null;
  withdrawal_until: string | null;
  recovered_date: string | null;
  notes: string | null;
}

export type HealthInput = Pick<HealthRecord, 'animal_id' | 'type' | 'title' | 'date'> &
  Partial<Omit<HealthRecord, 'id' | 'tag'>>;

const SELECT = 'SELECT h.*, a.tag FROM health_records h JOIN animals a ON a.id = h.animal_id';

export function saveHealth(db: Sql, input: HealthInput, on: string, id?: number): Promise<number> {
  return db.transaction(async tx => {
    const animal = await getAnimal(tx, input.animal_id);
    if (!animal) {
      throw new AppError('required', { field: 'animal' });
    }
    const title = requireText(input.title, 'title');
    const date = requireDate(input.date);
    if (date > on) {
      throw new AppError('dateInFuture');
    }
    const later = (value: string | null | undefined, field: string) => {
      const checked = optionalDate(value, field);
      if (checked && checked < date) {
        throw new AppError('dateBeforeRecord', { field });
      }
      return checked;
    };
    const cost = nonNegative(input.cost, 'cost');
    const values = [
      animal.id,
      input.type,
      title,
      date,
      optionalText(input.medicine),
      optionalText(input.dose),
      optionalText(input.vet),
      cost,
      later(input.next_due_date, 'next_due_date'),
      later(input.withdrawal_until, 'withdrawal_until'),
      later(input.recovered_date, 'recovered_date'),
      optionalText(input.notes),
    ];
    let recordId = id;
    if (recordId) {
      await tx.run(
        `UPDATE health_records SET animal_id=?, type=?, title=?, date=?, medicine=?, dose=?, vet=?,
         cost=?, next_due_date=?, withdrawal_until=?, recovered_date=?, notes=? WHERE id=?`,
        [...values, recordId],
      );
    } else {
      recordId = (
        await tx.run(
          `INSERT INTO health_records (animal_id, type, title, date, medicine, dose, vet, cost,
           next_due_date, withdrawal_until, recovered_date, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          values,
        )
      ).insertId;
    }
    await postToLedger(tx, 'health', recordId, {
      date,
      kind: 'expense',
      category: 'health',
      amount: cost,
      description: `${animal.tag}: ${title}`,
    });
    return recordId;
  });
}

export const getHealth = (db: Sql, id: number) =>
  db.get<HealthRecord>(`${SELECT} WHERE h.id = ?`, [id]);

export const listHealth = (db: Sql, animalId?: number) =>
  db.all<HealthRecord>(
    `${SELECT} ${animalId ? 'WHERE h.animal_id = ?' : ''} ORDER BY h.date DESC, h.id DESC LIMIT 500`,
    animalId ? [animalId] : [],
  );

export const deleteHealth = (db: Sql, id: number) =>
  db.run('DELETE FROM health_records WHERE id = ?', [id]);

/** Next doses due by `until`. A later record of the same type and title settles the earlier one. */
export const dueHealth = (db: Sql, until: string) =>
  db.all<HealthRecord>(
    `${SELECT} WHERE a.status = 'active' AND h.next_due_date <= ? AND NOT EXISTS (
       SELECT 1 FROM health_records n WHERE n.animal_id = h.animal_id AND n.type = h.type
       AND n.title = h.title COLLATE NOCASE AND (n.date > h.date OR (n.date = h.date AND n.id > h.id)))
     ORDER BY h.next_due_date`,
    [until],
  );

/** Last day of milk withdrawal for each animal still inside one on `date`. */
export async function withdrawals(db: Sql, date: string): Promise<Map<number, string>> {
  const rows = await db.all<{ animal_id: number; until: string }>(
    `SELECT animal_id, MAX(withdrawal_until) AS until FROM health_records
     WHERE withdrawal_until >= ? AND date <= ? GROUP BY animal_id`,
    [date, date],
  );
  return new Map(rows.map(r => [r.animal_id, r.until]));
}
