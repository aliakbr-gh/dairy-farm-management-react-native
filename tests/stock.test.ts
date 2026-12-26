import type { Database } from '../src/db/database';
import { deleteShed, saveAnimal, saveShed } from '../src/features/animals';
import * as f from '../src/features/feeding';
import { saveMilkSheet } from '../src/features/milk';
import * as s from '../src/features/stock';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
let db: Database;
let feed: number;
const move = (type: s.MovementType, quantity: number, unit_price?: number) =>
  s.addMovement(db, { item_id: feed, type, date: TODAY, quantity, unit_price }, TODAY);
const ledger = () => db.all('SELECT kind, category, amount FROM ledger ORDER BY id');

beforeEach(async () => {
  db = await createTestDb();
  feed = await s.saveItem(db, { name: 'Wanda', category: 'feed', unit: 'kg', min_quantity: 20 });
});

describe('stock', () => {
  it('derives quantity, average cost and the low flag', async () => {
    await move('purchase', 100, 10);
    await move('purchase', 100, 20);
    await move('consumption', 150);
    expect(await s.getItem(db, feed)).toMatchObject({ quantity: 50, unit_cost: 15, low: false });
    await move('sale', 30, 25);
    expect(await s.getItem(db, feed)).toMatchObject({ quantity: 20, low: true });
    expect((await s.stockLedger(db, feed)).map(r => r.balance)).toEqual([20, 50, 200, 100]);
    expect(await ledger()).toEqual([
      { kind: 'expense', category: 'feed', amount: 1000 },
      { kind: 'expense', category: 'feed', amount: 2000 },
      { kind: 'income', category: 'stock_sale', amount: 750 },
    ]);
  });

  it('never goes below zero', async () => {
    const id = await move('purchase', 10, 1);
    await expect(move('consumption', 11)).rejects.toMatchObject({ code: 'notEnoughStock' });
    await expect(move('adjustment', -11)).rejects.toThrow('notEnoughStock');
    await move('consumption', 5);
    await expect(s.deleteMovement(db, id)).rejects.toThrow('stockAlreadyUsed');
    expect(await s.getItem(db, feed)).toMatchObject({ quantity: 5 });
    expect(await ledger()).toHaveLength(1);
  });

  it('allows using up a fractional quantity exactly', async () => {
    await move('purchase', 0.1, 1);
    await move('purchase', 0.2, 1);
    await move('consumption', 0.3);
    expect((await s.getItem(db, feed)).quantity).toBe(0);
  });

  it('keeps items that have a history', async () => {
    await move('purchase', 1, 1);
    await expect(s.deleteItem(db, feed)).rejects.toThrow('itemInUse');
    await expect(s.saveItem(db, { name: 'wanda', category: 'feed', unit: 'kg' })).rejects.toThrow('nameTaken');
  });
});

describe('equipment', () => {
  it('plans services from the last one, or from purchase', async () => {
    const id = await s.saveAsset(db, { name: 'Chiller', price: 5000, purchase_date: '2026-01-01', service_interval_days: 90 });
    expect(await s.listAssets(db)).toMatchObject([{ next_service: '2026-04-01' }]);
    await s.addService(db, { asset_id: id, date: '2026-04-10', cost: 300 }, TODAY);
    expect(await s.listAssets(db)).toMatchObject([{ last_service: '2026-04-10', next_service: '2026-07-09' }]);
    expect(await ledger()).toEqual([
      { kind: 'expense', category: 'equipment', amount: 5000 },
      { kind: 'expense', category: 'repair', amount: 300 },
    ]);
    await s.deleteAsset(db, id);
    expect(await ledger()).toEqual([]);
  });
});

describe('feeding', () => {
  let shed: number;
  let salt: number;
  let ration: number;
  const apply = (animal_count = 10) =>
    f.applyRation(db, { date: TODAY, shed_id: shed, ration_id: ration, animal_count }, TODAY);

  beforeEach(async () => {
    shed = await saveShed(db, { name: 'A' });
    salt = await s.saveItem(db, { name: 'Salt', category: 'supplement', unit: 'kg' });
    await move('purchase', 100, 50);
    await s.addMovement(db, { item_id: salt, type: 'purchase', date: TODAY, quantity: 1, unit_price: 20 }, TODAY);
    ration = await f.saveRation(db, {
      name: 'Milkers',
      items: [{ item_id: feed, quantity: 4 }, { item_id: salt, quantity: 0.05 }],
    });
  });

  it('prices a ration and takes it from stock', async () => {
    expect(await f.listRations(db)).toMatchObject([{ name: 'Milkers', costPerAnimal: 201 }]);
    await apply();
    expect((await s.getItem(db, feed)).quantity).toBe(60);
    expect((await s.getItem(db, salt)).quantity).toBe(0.5);
    expect(await f.listFeedings(db, TODAY, TODAY)).toMatchObject([{ shed_name: 'A', cost: 2010 }]);
    expect(await ledger()).toHaveLength(2); // purchases only: feeding is not a second expense
  });

  it('changes nothing when one ingredient is short', async () => {
    await expect(apply(21)).rejects.toMatchObject({ code: 'notEnoughStock', params: { name: 'Salt' } });
    expect((await s.getItem(db, feed)).quantity).toBe(100);
    expect(await f.listFeedings(db, TODAY, TODAY)).toEqual([]);
  });

  it('returns stock when a feeding is deleted, and only that way', async () => {
    const id = await apply();
    const [movement] = await s.stockLedger(db, feed);
    await expect(s.deleteMovement(db, movement.id)).rejects.toThrow('movementFromFeeding');
    await f.deleteFeeding(db, id);
    expect((await s.getItem(db, feed)).quantity).toBe(100);
  });

  it('compares feed cost with milk', async () => {
    const cow = await saveAnimal(db, { tag: 'C', species: 'cow', sex: 'female' }, TODAY);
    await apply();
    expect((await f.feedReport(db, TODAY, TODAY)).costPerLiter).toBeNull();
    await saveMilkSheet(db, TODAY, 'morning', [{ animal_id: cow, liters: 20 }], TODAY);
    await deleteShed(db, shed);
    expect(await f.feedReport(db, TODAY, TODAY)).toEqual({
      cost: 2010, liters: 20, costPerLiter: 100.5, sheds: [{ shed: null, cost: 2010, feedings: 1 }],
    });
  });

  it('checks the recipe', async () => {
    await expect(f.saveRation(db, { name: 'x', items: [] })).rejects.toThrow('rationEmpty');
    const twice = [{ item_id: feed, quantity: 1 }, { item_id: feed, quantity: 2 }];
    await expect(f.saveRation(db, { name: 'x', items: twice })).rejects.toThrow('rationDuplicate');
    await expect(f.saveRation(db, { name: 'Milkers', items: [{ item_id: feed, quantity: 0 }] }, ration)).rejects.toThrow('mustBePositive');
    expect((await f.listRations(db))[0].items).toHaveLength(2);
  });
});
