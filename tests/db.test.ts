import { Database } from '../src/db/database';
import { MIGRATIONS, migrate, SCHEMA_VERSION } from '../src/db/migrations';
import { createTestDb, memoryDriver } from './helpers/testDb';

const addShed = "INSERT INTO sheds (name) VALUES (?)";
const countSheds = async (db: Database) =>
  (await db.get<{ n: number }>('SELECT COUNT(*) n FROM sheds'))!.n;

describe('migrations', () => {
  it('creates the schema, records its version and can run again', async () => {
    const db = await createTestDb();
    await migrate(db);
    expect(await db.get('PRAGMA user_version')).toEqual({ user_version: SCHEMA_VERSION });
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
  });

  it('upgrades an older database and keeps its data', async () => {
    const db = await createTestDb();
    await db.run(addShed, ['A']);
    await migrate(db, [...MIGRATIONS, ['ALTER TABLE sheds ADD COLUMN extra TEXT']]);
    expect(await db.get('SELECT name, extra FROM sheds')).toEqual({ name: 'A', extra: null });
  });

  it('leaves the version unchanged when an upgrade fails half way', async () => {
    const db = await createTestDb();
    await expect(
      migrate(db, [...MIGRATIONS, ['CREATE TABLE half (id INTEGER)', 'NOT SQL']]),
    ).rejects.toThrow();
    expect(await db.get('PRAGMA user_version')).toEqual({ user_version: SCHEMA_VERSION });
    expect(await db.get("SELECT name FROM sqlite_master WHERE name = 'half'")).toBeNull();
  });

  it('refuses a database made by a newer app', async () => {
    const db = new Database(memoryDriver());
    await db.run('PRAGMA user_version = 999');
    await expect(migrate(db)).rejects.toMatchObject({ code: 'databaseTooNew' });
  });
});

describe('Database', () => {
  it('rolls back everything when a transaction throws', async () => {
    const db = await createTestDb();
    await expect(
      db.transaction(async tx => {
        await tx.run(addShed, ['A']);
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await countSheds(db)).toBe(0);
  });

  it('keeps an outside write out of a transaction that later rolls back', async () => {
    const db = await createTestDb();
    const failing = db.transaction(async tx => {
      await tx.run(addShed, ['inside']);
      await new Promise(resolve => setTimeout(() => resolve(null), 5));
      throw new Error('stop');
    });
    const outside = db.run(addShed, ['outside']);
    await expect(failing).rejects.toThrow('stop');
    await outside;
    expect(await db.all('SELECT name FROM sheds')).toEqual([{ name: 'outside' }]);
  });

  it('joins nested transactions', async () => {
    const db = await createTestDb();
    await expect(
      db.transaction(async tx => {
        await tx.transaction(inner => inner.run(addShed, ['nested']));
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await countSheds(db)).toBe(0);
  });

  it('notifies only after a committed write', async () => {
    const db = await createTestDb();
    const listener = jest.fn();
    const unsubscribe = db.subscribe(listener);
    await db.all('SELECT * FROM sheds');
    await db.transaction(async () => Promise.reject(new Error('x'))).catch(() => undefined);
    expect(listener).not.toHaveBeenCalled();
    await db.transaction(async tx => {
      await tx.run(addShed, ['A']);
      await tx.run(addShed, ['B']);
    });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    await db.run(addShed, ['C']);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
