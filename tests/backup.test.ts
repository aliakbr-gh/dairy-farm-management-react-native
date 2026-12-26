import { DriveClient } from '../src/backup/drive';
import * as s from '../src/backup/snapshot';
import type { Database } from '../src/db/database';
import { addPayment, createInvoice, saveContact, saveMilkSale } from '../src/features/accounts';
import { listAnimals, saveAnimal, saveShed } from '../src/features/animals';
import { recordBreeding, startProtocol } from '../src/features/breeding';
import { payPayslip, saveAttendance, saveEmployee, savePayslip, saveTask } from '../src/features/employees';
import { applyRation, saveRation } from '../src/features/feeding';
import { saveHealth } from '../src/features/health';
import { saveMilkSheet } from '../src/features/milk';
import { saveSettings } from '../src/features/settings';
import { addMovement, addService, saveAsset, saveItem } from '../src/features/stock';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
const NOW = new Date('2026-06-15T10:30:00Z');

/** At least one row in every table, including a calf stored before its dam. */
async function fill(db: Database) {
  const shed_id = await saveShed(db, { name: 'شیڈ' });
  const calf = await saveAnimal(db, { tag: 'K', species: 'cow', sex: 'female' }, TODAY);
  const cow = await saveAnimal(db, { tag: 'C', species: 'cow', sex: 'female', purchase_price: 9, purchase_date: TODAY }, TODAY);
  await saveAnimal(db, { tag: 'K', species: 'cow', sex: 'female', dam_id: cow, shed_id }, TODAY, calf);
  await recordBreeding(db, { animal_id: cow, type: 'calving', date: TODAY, cost: 50 }, TODAY);
  await startProtocol(db, cow, 'cidr', TODAY);
  await saveHealth(db, { animal_id: cow, type: 'illness', title: "O'Fever; DROP", date: TODAY, cost: 5 }, TODAY);
  await saveMilkSheet(db, TODAY, 'morning', [{ animal_id: cow, liters: 9.5, fat: 4 }], TODAY);
  const item_id = await saveItem(db, { name: 'Wanda', category: 'feed', unit: 'kg' });
  await addMovement(db, { item_id, type: 'purchase', date: TODAY, quantity: 50, unit_price: 10 }, TODAY);
  const ration_id = await saveRation(db, { name: 'R', items: [{ item_id, quantity: 2 }] });
  await applyRation(db, { date: TODAY, shed_id, ration_id, animal_count: 3 }, TODAY);
  const asset_id = await saveAsset(db, { name: 'Pump', price: 10, purchase_date: TODAY });
  await addService(db, { asset_id, date: TODAY, cost: 3 }, TODAY);
  const contact_id = await saveContact(db, { name: 'Shop' });
  await saveMilkSale(db, { date: TODAY, contact_id, liters: 5, rate: 200 });
  const invoice_id = await createInvoice(db, { contact_id, date: TODAY, items: [{ description: 'x', quantity: 1, rate: 10 }] });
  await addPayment(db, { invoice_id, date: TODAY, amount: 4 });
  const employee_id = await saveEmployee(db, { name: 'A', wage_type: 'daily', wage: 100 });
  await saveAttendance(db, TODAY, [{ employee_id, status: 'present' }], TODAY);
  await payPayslip(db, await savePayslip(db, { employee_id, month: '2026-06' }, TODAY), TODAY);
  await saveTask(db, { title: 'T' });
  await saveSettings(db, { language: 'ur' });
}
const dump = (db: Database) =>
  Promise.all(s.TABLES.map(async t => [t, await db.all(`SELECT * FROM ${t} ORDER BY rowid`)] as const));
const withTables = (text: string, change: (snapshot: s.Snapshot) => void) => {
  const snapshot = JSON.parse(text) as s.Snapshot;
  change(snapshot);
  return JSON.stringify(snapshot);
};

describe('snapshot', () => {
  it('covers every table in the schema', async () => {
    const db = await createTestDb();
    const rows = await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    );
    expect(rows.map(r => r.name).sort()).toEqual([...s.TABLES].sort());
  });

  it('restores an identical copy over other data', async () => {
    const source = await createTestDb();
    await fill(source);
    const before = await dump(source);
    expect(before.filter(([, rows]) => rows.length === 0)).toEqual([]);
    const target = await createTestDb();
    await saveAnimal(target, { tag: 'OLD', species: 'goat', sex: 'male' }, TODAY);
    const info = await s.restoreSnapshot(target, await s.createSnapshot(source, NOW));
    expect(info).toMatchObject({ animals: 2, milkRecords: 1, createdAt: NOW.toISOString() });
    expect(await dump(target)).toEqual(before);
    await s.restoreSnapshot(target, await s.createSnapshot(target, NOW));
    expect(await dump(target)).toEqual(before);
  });

  it('goes on numbering new rows after a restore', async () => {
    const source = await createTestDb();
    await fill(source);
    const target = await createTestDb();
    await s.restoreSnapshot(target, await s.createSnapshot(source, NOW));
    await saveAnimal(target, { tag: 'NEW', species: 'cow', sex: 'male' }, TODAY);
    expect(await listAnimals(target)).toHaveLength(3);
  });

  it('handles more rows than fit in one statement', async () => {
    const source = await createTestDb();
    await source.transaction(async tx => {
      for (let i = 0; i < 2500; i++) {
        await tx.run("INSERT INTO tasks (title) VALUES (?)", [`t${i}`]);
      }
    });
    const target = await createTestDb();
    await s.restoreSnapshot(target, await s.createSnapshot(source, NOW));
    expect(await target.get('SELECT COUNT(*) n FROM tasks')).toEqual({ n: 2500 });
  });

  it('refuses bad files and keeps the current data', async () => {
    const db = await createTestDb();
    await fill(db);
    const before = await dump(db);
    const good = await s.createSnapshot(db, NOW);
    const cases: [string, string][] = [
      ['', 'backupDamaged'],
      [good.slice(0, -20), 'backupDamaged'],
      [good.replace('Wanda', 'Wands'), 'backupDamaged'],
      ['{"a":1}', 'notABackup'],
      ['null', 'notABackup'],
      [withTables(good, x => { x.schema = 999; }), 'backupTooNew'],
    ];
    for (const [text, code] of cases) {
      await expect(s.restoreSnapshot(db, text)).rejects.toMatchObject({ code });
    }
    expect(await dump(db)).toEqual(before);
  });

  it('rolls back when references are broken, even with a valid checksum', async () => {
    const source = await createTestDb();
    await source.run('PRAGMA foreign_keys = OFF');
    await source.run("INSERT INTO milk_records (animal_id,date,session,liters) VALUES (77,?,'noon',1)", [TODAY]);
    const target = await createTestDb();
    await fill(target);
    const before = await dump(target);
    await expect(s.restoreSnapshot(target, await s.createSnapshot(source, NOW))).rejects.toThrow('restoreFailed');
    expect(await dump(target)).toEqual(before);
  });

  it('names files by time', () => {
    expect(s.backupFileName(NOW)).toBe('dairy-farm-20260615-1030.json');
  });
});

describe('Google Drive', () => {
  const setup = (...responses: (Response | Error)[]) => {
    const http = jest.fn(async (_url: string, _init?: RequestInit) => {
      const next = responses.shift()!;
      if (next instanceof Error) {
        throw next;
      }
      return next;
    });
    const tokens = { getToken: jest.fn(async () => 'tok'), invalidate: jest.fn(async () => undefined) };
    return { http, tokens, drive: new DriveClient(tokens, http as unknown as typeof fetch) };
  };
  const file = { id: '1', name: 'a.json', createdTime: 'now', size: '12' };

  it('uploads in two steps with the content untouched', async () => {
    const { drive, http } = setup(
      new Response('', { headers: { location: 'https://upload/session' } }),
      Response.json(file),
    );
    expect(await drive.upload('a.json', '{"نام":1}')).toEqual({ ...file, size: 12 });
    expect(http.mock.calls[0][0]).toContain('uploadType=resumable');
    expect(JSON.parse(http.mock.calls[0][1]!.body as string)).toMatchObject({ name: 'a.json', appProperties: { app: 'dairy-farm-backup' } });
    expect(http.mock.calls[1]).toMatchObject(['https://upload/session', { method: 'PUT', body: '{"نام":1}' }]);
  });

  it('lists, downloads and deletes', async () => {
    const { drive, http } = setup(Response.json({ files: [file] }), new Response('data'), new Response(null, { status: 204 }));
    expect(await drive.list()).toEqual([{ ...file, size: 12 }]);
    expect(await drive.download('1')).toBe('data');
    await drive.remove('1');
    expect(http.mock.calls[2]).toMatchObject([expect.stringMatching(/files\/1$/), { method: 'DELETE' }]);
    expect((http.mock.calls[0][1]!.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('renews an expired token once', async () => {
    const ok = setup(new Response('', { status: 401 }), new Response('data'));
    expect(await ok.drive.download('1')).toBe('data');
    expect(ok.tokens.invalidate).toHaveBeenCalledTimes(1);
    const bad = setup(new Response('', { status: 401 }), new Response('', { status: 401 }));
    await expect(bad.drive.download('1')).rejects.toThrow('driveSignInAgain');
  });

  it('explains failures', async () => {
    const code = async (r: Response | Error) =>
      setup(r).drive.list().then(() => null, e => e.code);
    expect(await code(new TypeError('Network request failed'))).toBe('noInternet');
    expect(await code(new Response('storageQuotaExceeded', { status: 403 }))).toBe('driveFull');
    expect(await code(new Response('accessNotConfigured', { status: 403 }))).toBe('driveNoAccess');
    expect(await code(new Response('', { status: 500 }))).toBe('driveFailed');
  });
});
