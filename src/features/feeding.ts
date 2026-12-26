import type { Sql } from '../db/database';
import { AppError } from '../utils/errors';
import { round2 } from '../utils/numbers';
import { optionalText, requireDate, requirePositive, requireText } from '../utils/validate';
import { milkTotal } from './milk';
import { addMovement, listItems } from './stock';

export interface RationItem {
  item_id: number;
  name: string;
  unit: string;
  /** Per animal for one feeding. */
  quantity: number;
}

export interface Ration {
  id: number;
  name: string;
  notes: string | null;
  items: RationItem[];
  costPerAnimal: number;
}

export async function listRations(db: Sql): Promise<Ration[]> {
  const rations = await db.all<{ id: number; name: string; notes: string | null }>(
    'SELECT * FROM rations ORDER BY name COLLATE NOCASE',
  );
  const items = await db.all<{ ration_id: number; item_id: number; quantity: number }>(
    'SELECT * FROM ration_items ORDER BY id',
  );
  const stock = new Map((await listItems(db)).map(i => [i.id, i]));
  return rations.map(ration => {
    const own = items.filter(i => i.ration_id === ration.id);
    return {
      ...ration,
      items: own.map(i => ({
        item_id: i.item_id,
        quantity: i.quantity,
        name: stock.get(i.item_id)!.name,
        unit: stock.get(i.item_id)!.unit,
      })),
      costPerAnimal: round2(
        own.reduce((sum, i) => sum + i.quantity * stock.get(i.item_id)!.unit_cost, 0),
      ),
    };
  });
}

export function saveRation(
  db: Sql,
  input: {
    name: string;
    notes?: string | null;
    items: { item_id: number; quantity: number | null }[];
  },
  id?: number,
): Promise<number> {
  return db.transaction(async tx => {
    const name = requireText(input.name, 'name');
    if (input.items.length === 0) {
      throw new AppError('rationEmpty');
    }
    if (new Set(input.items.map(i => i.item_id)).size !== input.items.length) {
      throw new AppError('rationDuplicate');
    }
    if (await tx.get('SELECT id FROM rations WHERE name = ? AND id <> ?', [name, id ?? 0])) {
      throw new AppError('nameTaken', { name });
    }
    let rationId = id;
    if (rationId) {
      await tx.run('UPDATE rations SET name=?, notes=? WHERE id=?', [
        name,
        optionalText(input.notes),
        rationId,
      ]);
      await tx.run('DELETE FROM ration_items WHERE ration_id = ?', [rationId]);
    } else {
      rationId = (
        await tx.run('INSERT INTO rations (name, notes) VALUES (?,?)', [
          name,
          optionalText(input.notes),
        ])
      ).insertId;
    }
    for (const item of input.items) {
      await tx.run('INSERT INTO ration_items (ration_id, item_id, quantity) VALUES (?,?,?)', [
        rationId,
        item.item_id,
        requirePositive(item.quantity, 'quantity'),
      ]);
    }
    return rationId;
  });
}

/** Past feedings keep their cost and stock use. */
export const deleteRation = (db: Sql, id: number) => db.run('DELETE FROM rations WHERE id=?', [id]);

export interface FeedingInput {
  date: string;
  shed_id: number;
  ration_id: number;
  animal_count: number | null;
}

/** Feeds a shed: takes every ingredient out of stock, or changes nothing if one is short. */
export function applyRation(db: Sql, input: FeedingInput, on: string): Promise<number> {
  return db.transaction(async tx => {
    if (requireDate(input.date) > on) {
      throw new AppError('dateInFuture');
    }
    const count = Math.round(requirePositive(input.animal_count, 'animal_count'));
    const ration = (await listRations(tx)).find(r => r.id === input.ration_id);
    if (!ration) {
      throw new AppError('required', { field: 'ration' });
    }
    const { insertId } = await tx.run(
      'INSERT INTO feedings (date, shed_id, ration_id, animal_count) VALUES (?,?,?,?)',
      [input.date, input.shed_id, ration.id, count],
    );
    for (const item of ration.items) {
      await addMovement(
        tx,
        {
          item_id: item.item_id,
          type: 'consumption',
          date: input.date,
          quantity: item.quantity * count,
        },
        on,
        insertId,
      );
    }
    await tx.run(
      `UPDATE feedings SET cost = (SELECT ROUND(COALESCE(SUM(-quantity * unit_price), 0), 2)
       FROM stock_movements WHERE feeding_id = ?) WHERE id = ?`,
      [insertId, insertId],
    );
    return insertId;
  });
}

/** Also puts the feed back in stock. */
export const deleteFeeding = (db: Sql, id: number) =>
  db.run('DELETE FROM feedings WHERE id = ?', [id]);

export interface Feeding {
  id: number;
  date: string;
  shed_name: string | null;
  ration_name: string | null;
  animal_count: number;
  cost: number;
}

export const listFeedings = (db: Sql, from: string, to: string) =>
  db.all<Feeding>(
    `SELECT f.id, f.date, f.animal_count, f.cost, s.name AS shed_name, r.name AS ration_name
     FROM feedings f LEFT JOIN sheds s ON s.id = f.shed_id LEFT JOIN rations r ON r.id = f.ration_id
     WHERE f.date BETWEEN ? AND ? ORDER BY f.date DESC, f.id DESC`,
    [from, to],
  );

export interface FeedReport {
  cost: number;
  liters: number;
  costPerLiter: number | null;
  sheds: { shed: string | null; cost: number; feedings: number }[];
}

export async function feedReport(db: Sql, from: string, to: string): Promise<FeedReport> {
  const sheds = await db.all<{ shed: string | null; cost: number; feedings: number }>(
    `SELECT s.name AS shed, ROUND(SUM(f.cost), 2) AS cost, COUNT(*) AS feedings FROM feedings f
     LEFT JOIN sheds s ON s.id = f.shed_id WHERE f.date BETWEEN ? AND ?
     GROUP BY f.shed_id ORDER BY cost DESC`,
    [from, to],
  );
  const cost = round2(sheds.reduce((sum, s) => sum + s.cost, 0));
  const liters = await milkTotal(db, from, to);
  return { cost, liters, costPerLiter: liters ? round2(cost / liters) : null, sheds };
}
