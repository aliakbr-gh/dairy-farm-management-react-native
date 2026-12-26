import type { Sql } from '../db/database';
import { addDays } from '../utils/dates';
import { AppError } from '../utils/errors';
import { round2 } from '../utils/numbers';
import {
  nonNegative,
  optionalDate,
  optionalText,
  requireDate,
  requirePositive,
  requireText,
} from '../utils/validate';
import { postToLedger } from './ledger';

export const STOCK_CATEGORIES = ['feed', 'medicine', 'supplement', 'cleaning', 'other'] as const;
export type StockCategory = (typeof STOCK_CATEGORIES)[number];
export const UNITS = ['kg', 'g', 'liter', 'ml', 'piece', 'bag', 'bottle', 'dose'] as const;
export const MOVEMENT_TYPES = ['purchase', 'sale', 'consumption', 'adjustment'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export interface StockItem {
  id: number;
  name: string;
  category: StockCategory;
  unit: string;
  min_quantity: number;
  expiry_date: string | null;
  notes: string | null;
  quantity: number;
  /** Average price paid over all purchases. */
  unit_cost: number;
  low: boolean;
}

export interface StockMovement {
  id: number;
  item_id: number;
  type: MovementType;
  date: string;
  quantity: number;
  unit_price: number;
  feeding_id: number | null;
  notes: string | null;
}

export async function listItems(db: Sql, id?: number): Promise<StockItem[]> {
  const rows = await db.all<Omit<StockItem, 'low'>>(
    `SELECT i.*, COALESCE(SUM(m.quantity), 0) AS quantity,
       COALESCE(SUM(CASE WHEN m.type='purchase' THEN m.quantity * m.unit_price END)
         / SUM(CASE WHEN m.type='purchase' THEN m.quantity END), 0) AS unit_cost
     FROM stock_items i LEFT JOIN stock_movements m ON m.item_id = i.id
     ${id ? 'WHERE i.id = ?' : ''} GROUP BY i.id ORDER BY i.name COLLATE NOCASE`,
    id ? [id] : [],
  );
  return rows.map(r => {
    const quantity = round2(r.quantity);
    return { ...r, quantity, low: r.min_quantity > 0 && quantity <= r.min_quantity };
  });
}

export async function getItem(db: Sql, id: number): Promise<StockItem> {
  const [item] = await listItems(db, id);
  if (!item) {
    throw new AppError('required', { field: 'item' });
  }
  return item;
}

export interface StockItemInput {
  name: string;
  category: StockCategory;
  unit: string;
  min_quantity?: number | null;
  expiry_date?: string | null;
  notes?: string | null;
}

export function saveItem(db: Sql, input: StockItemInput, id?: number): Promise<number> {
  return db.transaction(async tx => {
    const name = requireText(input.name, 'name');
    if (await tx.get('SELECT id FROM stock_items WHERE name = ? AND id <> ?', [name, id ?? 0])) {
      throw new AppError('nameTaken', { name });
    }
    const values = [
      name,
      input.category,
      requireText(input.unit, 'unit'),
      nonNegative(input.min_quantity, 'min_quantity'),
      optionalDate(input.expiry_date, 'expiry_date'),
      optionalText(input.notes),
    ];
    if (id) {
      await tx.run(
        'UPDATE stock_items SET name=?, category=?, unit=?, min_quantity=?, expiry_date=?, notes=? WHERE id=?',
        [...values, id],
      );
      return id;
    }
    return (
      await tx.run(
        'INSERT INTO stock_items (name, category, unit, min_quantity, expiry_date, notes) VALUES (?,?,?,?,?,?)',
        values,
      )
    ).insertId;
  });
}

export function deleteItem(db: Sql, id: number) {
  return db.transaction(async tx => {
    const used = await tx.get(
      `SELECT 1 AS x FROM stock_movements WHERE item_id = ?
       UNION SELECT 1 FROM ration_items WHERE item_id = ?`,
      [id, id],
    );
    if (used) {
      throw new AppError('itemInUse');
    }
    await tx.run('DELETE FROM stock_items WHERE id = ?', [id]);
  });
}

export interface MovementInput {
  item_id: number;
  type: MovementType;
  date: string;
  /** Always positive, except for an adjustment, which may take stock away. */
  quantity: number | null;
  /** Purchase or sale price. Use is valued at the average purchase price. */
  unit_price?: number | null;
  notes?: string | null;
}

export function addMovement(db: Sql, input: MovementInput, on: string, feedingId?: number) {
  return db.transaction(async tx => {
    const item = await getItem(tx, input.item_id);
    if (requireDate(input.date) > on) {
      throw new AppError('dateInFuture');
    }
    let quantity: number;
    if (input.type === 'adjustment') {
      quantity = input.quantity ?? 0;
      if (!quantity || !Number.isFinite(quantity)) {
        throw new AppError('required', { field: 'quantity' });
      }
    } else {
      quantity = requirePositive(input.quantity, 'quantity');
    }
    const incoming = input.type === 'purchase' || input.type === 'adjustment';
    const signed = incoming ? quantity : -quantity;
    if (round2(item.quantity + signed) < 0) {
      throw new AppError('notEnoughStock', {
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
      });
    }
    const traded = input.type === 'purchase' || input.type === 'sale';
    const price = traded ? nonNegative(input.unit_price, 'unit_price') : item.unit_cost;
    const { insertId } = await tx.run(
      `INSERT INTO stock_movements (item_id, type, date, quantity, unit_price, feeding_id, notes)
       VALUES (?,?,?,?,?,?,?)`,
      [item.id, input.type, input.date, signed, price, feedingId ?? null, optionalText(input.notes)],
    );
    if (traded) {
      await postToLedger(tx, 'stock', insertId, {
        date: input.date,
        kind: input.type === 'purchase' ? 'expense' : 'income',
        category: input.type === 'purchase' ? item.category : 'stock_sale',
        amount: quantity * price,
        description: item.name,
      });
    }
    return insertId;
  });
}

export function deleteMovement(db: Sql, id: number) {
  return db.transaction(async tx => {
    const movement = await tx.get<StockMovement>('SELECT * FROM stock_movements WHERE id = ?', [id]);
    if (!movement) {
      return;
    }
    if (movement.feeding_id) {
      throw new AppError('movementFromFeeding');
    }
    await tx.run('DELETE FROM stock_movements WHERE id = ?', [id]);
    const item = await getItem(tx, movement.item_id);
    if (item.quantity < 0) {
      throw new AppError('stockAlreadyUsed');
    }
  });
}

/** Newest first, with the stock left after each movement. */
export async function stockLedger(db: Sql, itemId: number) {
  const rows = await db.all<StockMovement>(
    'SELECT * FROM stock_movements WHERE item_id = ? ORDER BY date, id',
    [itemId],
  );
  let balance = 0;
  return rows
    .map(r => {
      balance = round2(balance + r.quantity);
      return { ...r, balance };
    })
    .reverse();
}

export interface Asset {
  id: number;
  name: string;
  serial: string | null;
  purchase_date: string | null;
  price: number;
  warranty_until: string | null;
  service_interval_days: number | null;
  notes: string | null;
  last_service: string | null;
  next_service: string | null;
}

export type AssetInput = Pick<Asset, 'name'> &
  Partial<Omit<Asset, 'id' | 'last_service' | 'next_service'>>;

export async function listAssets(db: Sql): Promise<Asset[]> {
  const rows = await db.all<Omit<Asset, 'next_service'>>(
    `SELECT a.*, (SELECT MAX(date) FROM asset_services s WHERE s.asset_id = a.id) AS last_service
     FROM assets a ORDER BY a.name COLLATE NOCASE`,
  );
  return rows.map(a => {
    const since = a.last_service ?? a.purchase_date;
    const next =
      since && a.service_interval_days ? addDays(since, a.service_interval_days) : null;
    return { ...a, next_service: next };
  });
}

export function saveAsset(db: Sql, input: AssetInput, id?: number): Promise<number> {
  return db.transaction(async tx => {
    const name = requireText(input.name, 'name');
    const price = nonNegative(input.price, 'price');
    const bought = price
      ? requireDate(input.purchase_date, 'purchase_date')
      : optionalDate(input.purchase_date, 'purchase_date');
    const interval = Math.round(nonNegative(input.service_interval_days, 'service_interval_days'));
    const values = [
      name,
      optionalText(input.serial),
      bought,
      price,
      optionalDate(input.warranty_until, 'warranty_until'),
      interval || null,
      optionalText(input.notes),
    ];
    let assetId = id;
    if (assetId) {
      await tx.run(
        `UPDATE assets SET name=?, serial=?, purchase_date=?, price=?, warranty_until=?,
         service_interval_days=?, notes=? WHERE id=?`,
        [...values, assetId],
      );
    } else {
      assetId = (
        await tx.run(
          `INSERT INTO assets (name, serial, purchase_date, price, warranty_until,
           service_interval_days, notes) VALUES (?,?,?,?,?,?,?)`,
          values,
        )
      ).insertId;
    }
    await postToLedger(
      tx,
      'asset',
      assetId,
      bought ? { date: bought, kind: 'expense', category: 'equipment', amount: price, description: name } : null,
    );
    return assetId;
  });
}

export const deleteAsset = (db: Sql, id: number) => db.run('DELETE FROM assets WHERE id = ?', [id]);

export function addService(
  db: Sql,
  input: { asset_id: number; date: string; cost?: number | null; notes?: string | null },
  on: string,
) {
  return db.transaction(async tx => {
    const asset = await tx.get<{ name: string }>('SELECT name FROM assets WHERE id = ?', [
      input.asset_id,
    ]);
    if (!asset) {
      throw new AppError('required', { field: 'asset' });
    }
    if (requireDate(input.date) > on) {
      throw new AppError('dateInFuture');
    }
    const cost = nonNegative(input.cost, 'cost');
    const { insertId } = await tx.run(
      'INSERT INTO asset_services (asset_id, date, cost, notes) VALUES (?,?,?,?)',
      [input.asset_id, input.date, cost, optionalText(input.notes)],
    );
    await postToLedger(tx, 'asset_service', insertId, {
      date: input.date,
      kind: 'expense',
      category: 'repair',
      amount: cost,
      description: asset.name,
    });
    return insertId;
  });
}

export const listServices = (db: Sql, assetId: number) =>
  db.all<{ id: number; date: string; cost: number; notes: string | null }>(
    'SELECT * FROM asset_services WHERE asset_id = ? ORDER BY date DESC, id DESC',
    [assetId],
  );

export const deleteService = (db: Sql, id: number) =>
  db.run('DELETE FROM asset_services WHERE id = ?', [id]);
