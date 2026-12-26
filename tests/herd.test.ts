import type { Database } from '../src/db/database';
import * as a from '../src/features/animals';
import { CSV_TEMPLATE, importAnimals, parseCsv } from '../src/features/csvImport';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
const cow = { tag: 'C1', species: 'cow', sex: 'female' } as const;
const ledger = (db: Database) => db.all('SELECT kind, category, amount FROM ledger ORDER BY id');

let db: Database;
beforeEach(async () => {
  db = await createTestDb();
});

describe('animals', () => {
  it('saves, reads back and edits', async () => {
    const shed = await a.saveShed(db, { name: 'A' });
    const id = await a.saveAnimal(db, { ...cow, name: ' Rani ', shed_id: shed }, TODAY);
    expect(await a.getAnimal(db, id)).toMatchObject({ tag: 'C1', name: 'Rani', shed_name: 'A' });
    await a.saveAnimal(db, { ...cow, tag: 'C2' }, TODAY, id);
    expect(await a.getAnimal(db, id)).toMatchObject({ tag: 'C2', name: null, shed_name: null });
    expect(await a.listMovements(db, id)).toMatchObject([{ from_name: 'A', to_name: null }]);
  });

  it('keeps tags unique, ignoring case', async () => {
    const id = await a.saveAnimal(db, cow, TODAY);
    await expect(a.saveAnimal(db, { ...cow, tag: 'c1' }, TODAY)).rejects.toMatchObject({
      code: 'tagTaken',
    });
    await a.saveAnimal(db, { ...cow, name: 'same tag, same animal' }, TODAY, id);
  });

  it('checks the dam and the birth date', async () => {
    const bull = await a.saveAnimal(db, { ...cow, tag: 'B', sex: 'male' }, TODAY);
    const young = await a.saveAnimal(db, { ...cow, tag: 'Y', birth_date: '2026-01-01' }, TODAY);
    const calf = { ...cow, tag: 'K', birth_date: '2025-01-01' };
    await expect(a.saveAnimal(db, { ...calf, dam_id: bull }, TODAY)).rejects.toThrow('invalidDam');
    await expect(a.saveAnimal(db, { ...calf, dam_id: young }, TODAY)).rejects.toThrow('invalidDam');
    await expect(
      a.saveAnimal(db, { ...cow, birth_date: '2026-06-16' }, TODAY),
    ).rejects.toThrow('dateInFuture');
  });

  it('filters, and treats % in a search as text', async () => {
    await a.saveAnimal(db, { ...cow, name: 'Rani' }, TODAY);
    await a.saveAnimal(db, { tag: 'BF%1', species: 'buffalo', sex: 'male' }, TODAY);
    const tags = async (f: a.AnimalFilter) => (await a.listAnimals(db, f)).map(x => x.tag);
    expect(await tags({ search: 'ran' })).toEqual(['C1']);
    expect(await tags({ search: '%' })).toEqual(['BF%1']);
    expect(await tags({ species: 'buffalo', sex: 'male' })).toEqual(['BF%1']);
    expect(await tags({ status: 'sold' })).toEqual([]);
  });

  it('sorts tags naturally by length', async () => {
    for (const tag of ['10', '9', '100']) {
      await a.saveAnimal(db, { ...cow, tag }, TODAY);
    }
    expect((await a.listAnimals(db)).map(x => x.tag)).toEqual(['9', '10', '100']);
  });

  it('will not change the sex of an animal with a history', async () => {
    const id = await a.saveAnimal(db, cow, TODAY);
    await db.run("INSERT INTO milk_records (animal_id,date,session,liters) VALUES (?,?,'morning',5)", [id, TODAY]);
    await expect(a.saveAnimal(db, { ...cow, sex: 'male' }, TODAY, id)).rejects.toThrow('animalHasHistory');
  });

  it('works out the category', () => {
    const c = (sex: a.Sex, birth: string | null, calved = false) =>
      a.categoryOf({ sex, birth_date: birth }, calved, TODAY);
    expect(c('female', '2026-01-01')).toBe('calf');
    expect(c('female', '2024-01-01')).toBe('heifer');
    expect(c('female', '2024-01-01', true)).toBe('adult_female');
    expect(c('male', null)).toBe('adult_male');
  });
});

describe('buying and selling', () => {
  it('posts, corrects and removes the purchase', async () => {
    const bought = { ...cow, purchase_price: 1000, purchase_date: '2026-06-01' };
    const id = await a.saveAnimal(db, bought, TODAY);
    await a.saveAnimal(db, { ...bought, purchase_price: 1500 }, TODAY, id);
    expect(await ledger(db)).toEqual([{ kind: 'expense', category: 'animal_purchase', amount: 1500 }]);
    await a.deleteAnimal(db, id);
    expect(await ledger(db)).toEqual([]);
  });

  it('needs a date when there is a price', async () => {
    await expect(a.saveAnimal(db, { ...cow, purchase_price: 5 }, TODAY)).rejects.toThrow('required');
  });

  it('sells once, and can undo', async () => {
    const id = await a.saveAnimal(db, cow, TODAY);
    await a.sellAnimal(db, id, TODAY, 2000, TODAY);
    expect(await ledger(db)).toEqual([{ kind: 'income', category: 'animal_sale', amount: 2000 }]);
    await expect(a.sellAnimal(db, id, TODAY, 1, TODAY)).rejects.toThrow('animalNotActive');
    await expect(a.markDead(db, id, TODAY, TODAY)).rejects.toThrow('animalNotActive');
    await a.reactivateAnimal(db, id);
    expect(await ledger(db)).toEqual([]);
    expect(await a.getAnimal(db, id)).toMatchObject({ status: 'active', sale_price: null });
  });
});

describe('sheds', () => {
  it('moves animals and logs it', async () => {
    const [s1, s2] = [await a.saveShed(db, { name: 'A' }), await a.saveShed(db, { name: 'B' })];
    const ids = [
      await a.saveAnimal(db, { ...cow, shed_id: s1 }, TODAY),
      await a.saveAnimal(db, { ...cow, tag: 'C2', shed_id: s2 }, TODAY),
    ];
    expect(await a.transferAnimals(db, ids, s2, TODAY)).toBe(1);
    expect(await a.listMovements(db, ids[0])).toMatchObject([{ from_name: 'A', to_name: 'B' }]);
    expect((await a.listSheds(db)).map(s => s.animals)).toEqual([0, 2]);
  });

  it('moves nobody when the shed would overflow', async () => {
    const small = await a.saveShed(db, { name: 'Small', capacity: 1 });
    const ids = [
      await a.saveAnimal(db, cow, TODAY),
      await a.saveAnimal(db, { ...cow, tag: 'C2' }, TODAY),
    ];
    await expect(a.transferAnimals(db, ids, small, TODAY)).rejects.toThrow('shedFull');
    expect((await a.listSheds(db))[0].animals).toBe(0);
  });

  it('keeps animals when their shed is deleted, and names unique', async () => {
    const shed = await a.saveShed(db, { name: 'A' });
    const id = await a.saveAnimal(db, { ...cow, shed_id: shed }, TODAY);
    await expect(a.saveShed(db, { name: 'a' })).rejects.toThrow('nameTaken');
    await a.deleteShed(db, shed);
    expect(await a.getAnimal(db, id)).toMatchObject({ shed_id: null, status: 'active' });
  });
});

describe('CSV import', () => {
  it('parses quotes, line endings and a byte order mark', () => {
    expect(parseCsv('\uFEFFa,"b,""c"""\r\n\r\n1,"x\ny"')).toEqual([
      ['a', 'b,"c"'],
      ['1', 'x\ny'],
    ]);
  });

  it('imports its own template', async () => {
    expect(await importAnimals(db, CSV_TEMPLATE, TODAY)).toEqual({ imported: 1, errors: [] });
    expect(await a.listAnimals(db)).toMatchObject([{ tag: 'C-101', shed_name: 'Shed A' }]);
  });

  it('keeps good rows and points at bad ones', async () => {
    const csv = 'Tag,Species,Sex,birth_date\n1,cow,female,\n1,cow,female,\n2,horse,male,\n3,goat,male,01/02/2024\n4,Goat,Male,';
    const result = await importAnimals(db, csv, TODAY);
    expect(result.imported).toBe(2);
    expect(result.errors.map(e => [e.row, e.error.code])).toEqual([
      [3, 'tagTaken'],
      [4, 'csvBadValue'],
      [5, 'invalidDate'],
    ]);
  });

  it('needs the key columns', async () => {
    await expect(importAnimals(db, 'name\nx', TODAY)).rejects.toMatchObject({
      code: 'csvMissingColumn',
    });
  });
});
