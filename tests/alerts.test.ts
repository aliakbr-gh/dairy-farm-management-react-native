import type { Database } from '../src/db/database';
import { createInvoice, saveContact } from '../src/features/accounts';
import { dashboard, listAlerts } from '../src/features/alerts';
import { saveAnimal } from '../src/features/animals';
import { recordBreeding } from '../src/features/breeding';
import { saveTask, setTaskDone } from '../src/features/employees';
import { saveHealth } from '../src/features/health';
import { saveMilkSheet } from '../src/features/milk';
import { loadSettings, saveSettings } from '../src/features/settings';
import { addMovement, saveAsset, saveItem } from '../src/features/stock';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
let db: Database;
let cow: number;
const kinds = async (on = TODAY) => (await listAlerts(db, on)).map(a => a.kind);

beforeEach(async () => {
  db = await createTestDb();
  cow = await saveAnimal(db, { tag: 'C1', species: 'cow', sex: 'female' }, TODAY);
});

it('has nothing to say about an empty farm', async () => {
  expect(await listAlerts(await createTestDb(), TODAY)).toEqual([]);
});

it('announces calving two weeks ahead and keeps it when overdue', async () => {
  await recordBreeding(db, { animal_id: cow, type: 'insemination', date: '2025-09-19' }, TODAY);
  await recordBreeding(db, { animal_id: cow, type: 'pregnancy_check', date: '2025-11-10', result: 'pregnant' }, TODAY);
  // due 2026-06-29
  expect(await kinds('2026-06-14')).toEqual([]);
  expect(await kinds('2026-06-15')).toEqual(['calving']);
  expect(await kinds('2026-07-10')).toEqual(['calving']);
});

it('covers health, stock, equipment, invoices and tasks', async () => {
  await saveHealth(db, { animal_id: cow, type: 'vaccination', title: 'FMD', date: '2026-01-01', next_due_date: '2026-06-20' }, TODAY);
  const feed = await saveItem(db, { name: 'Wanda', category: 'feed', unit: 'kg', min_quantity: 5, expiry_date: '2026-07-01' });
  await addMovement(db, { item_id: feed, type: 'purchase', date: TODAY, quantity: 4, unit_price: 1 }, TODAY);
  await saveAsset(db, { name: 'Chiller', purchase_date: '2026-01-01', service_interval_days: 90, warranty_until: '2026-06-30' });
  await saveAsset(db, { name: 'Old pump', warranty_until: '2020-01-01' });
  const contact_id = await saveContact(db, { name: 'Shop' });
  await createInvoice(db, { contact_id, date: '2026-05-01', due_date: '2026-06-01', items: [{ description: 'x', quantity: 1, rate: 1 }] });
  const task = await saveTask(db, { title: 'Clean', due_date: TODAY });
  expect((await kinds()).sort()).toEqual(['expiry', 'health', 'invoice', 'low_stock', 'service', 'task', 'warranty']);
  await setTaskDone(db, task, TODAY);
  expect(await kinds()).not.toContain('task');
});

it('gives every alert its own key', async () => {
  await saveTask(db, { title: 'a', due_date: TODAY });
  await saveTask(db, { title: 'a', due_date: TODAY });
  const keys = (await listAlerts(db, TODAY)).map(a => a.key);
  expect(new Set(keys).size).toBe(2);
});

it('sums up the dashboard', async () => {
  await recordBreeding(db, { animal_id: cow, type: 'calving', date: '2026-06-01', cost: 300 }, TODAY);
  await saveMilkSheet(db, TODAY, 'morning', [{ animal_id: cow, liters: 9 }], TODAY);
  await saveMilkSheet(db, '2026-06-14', 'morning', [{ animal_id: cow, liters: 8 }], TODAY);
  expect(await dashboard(db, TODAY)).toEqual({
    animals: 1, lactating: 1, pregnant: 0, milkToday: 9, milkYesterday: 8, income: 0, expense: 300, net: -300,
  });
});

it('remembers settings over defaults', async () => {
  await saveSettings(db, { language: 'ur', farmName: 'گرین فارم' });
  expect(await loadSettings(db)).toMatchObject({ language: 'ur', farmName: 'گرین فارم', currency: 'Rs' });
});
