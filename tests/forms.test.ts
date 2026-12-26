import type { Database } from '../src/db/database';
import { listMilkSales, saveContact } from '../src/features/accounts';
import { listAnimals, saveAnimal, saveShed } from '../src/features/animals';
import { listBreedingEvents } from '../src/features/breeding';
import { DEFAULT_SETTINGS } from '../src/features/settings';
import { getItem, saveItem } from '../src/features/stock';
import { i18n, type Translate } from '../src/i18n';
import { en } from '../src/i18n/en';
import { FORMS, numberFrom, readValues, type FormName, type Values } from '../src/screens/forms';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
let db: Database;
const open = (form: FormName, params = {}) =>
  FORMS[form]({
    db, today: TODAY, params: { form, ...params },
    settings: { ...DEFAULT_SETTINGS, milkRate: '210' },
    t: i18n.getFixedT('en') as unknown as Translate,
  });
const submit = async (form: FormName, values: Values, params = {}) => {
  const loaded = await open(form, params);
  return loaded.save({ ...loaded.values, ...values });
};

beforeEach(async () => {
  db = await createTestDb();
});

describe('reading values', () => {
  it('parses numbers, blanks and Urdu digits', () => {
    expect(numberFrom('', 'cost')).toBeNull();
    expect(numberFrom('۱۲٫۵', 'cost')).toBe(12.5);
    expect(() => numberFrom('12a', 'cost')).toThrow('invalidNumber');
  });
  it('ignores hidden fields and insists on required ones', () => {
    const fields = [
      { name: 'a', type: 'number' as const, when: () => false },
      { name: 'b', type: 'text' as const, required: true },
    ];
    expect(readValues(fields, { a: '5', b: 'x' })).toEqual({ a: null, b: 'x' });
    expect(() => readValues(fields, { b: '' })).toThrow('required');
  });
});

it('has a translated label for every field and hint of every form', async () => {
  const animalId = await saveAnimal(db, { tag: 'C', species: 'cow', sex: 'female' }, TODAY);
  await submit('employee', { name: 'A', wage: '100' });
  await saveContact(db, { name: 'Shop' });
  await db.run("INSERT INTO invoices (number, contact_id, date) VALUES ('INV-0001', 1, ?)", [TODAY]);
  for (const name of Object.keys(FORMS) as FormName[]) {
    const form = await open(name, { animalId, employeeId: 1, invoiceId: 1, assetId: 1 });
    expect(form.title).not.toMatch(/^forms\./);
    for (const field of form.fields) {
      expect(en.fields).toHaveProperty(field.label ?? field.name);
      if (field.hint) {
        expect(en.hints).toHaveProperty(field.hint);
      }
      field.options?.forEach(o => expect(o.label).not.toMatch(/^options\./));
    }
  }
});

it('adds, reopens and edits an animal', async () => {
  const shed_id = await saveShed(db, { name: 'A' });
  await submit('animal', { tag: 'C-1', shed_id, purchase_price: '1,500', purchase_date: TODAY });
  const [animal] = await listAnimals(db);
  expect(animal).toMatchObject({ tag: 'C-1', species: 'cow', purchase_price: 1500 });
  const form = await open('animal', { id: animal.id });
  expect(form.values).toMatchObject({ tag: 'C-1', purchase_price: '1500', shed_id });
  await form.save({ ...form.values, purchase_price: '' });
  expect((await listAnimals(db))[0].purchase_price).toBeNull();
});

it('records calving with twins, and drops what was typed for another event type', async () => {
  const animalId = await saveAnimal(db, { tag: 'C', species: 'cow', sex: 'female' }, TODAY);
  await submit('breedingEvent', { type: 'calving', calf1: 'K1', calf2: 'K2', calf2_sex: 'male', sire: 'typed earlier' }, { animalId });
  expect((await listAnimals(db)).map(a => [a.tag, a.sex])).toEqual([['C', 'female'], ['K1', 'female'], ['K2', 'male']]);
  await submit('breedingEvent', { type: 'heat', calf1: 'K3' }, { animalId });
  expect(await listAnimals(db)).toHaveLength(3);
  expect((await listBreedingEvents(db, animalId)).map(e => e.sire)).toEqual([null, null]);
});

it('takes stock away with a negative correction', async () => {
  const itemId = await saveItem(db, { name: 'W', category: 'feed', unit: 'kg' });
  await submit('stockMovement', { quantity: '10', unit_price: '5' }, { itemId });
  await submit('stockMovement', { type: 'adjustment', change: '-3', quantity: '99' }, { itemId });
  expect((await getItem(db, itemId)).quantity).toBe(7);
});

it('fills in the usual milk rate', async () => {
  await submit('milkSale', { liters: '10' });
  expect(await listMilkSales(db, TODAY, TODAY)).toMatchObject([{ rate: 210, amount: 2100 }]);
});
