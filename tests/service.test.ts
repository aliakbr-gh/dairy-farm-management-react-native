import type { DriveClient } from '../src/backup/drive';
import { autoBackup, restoreWithSafetyCopy } from '../src/backup/service';
import { createSnapshot, readSnapshot } from '../src/backup/snapshot';
import type { Database } from '../src/db/database';
import { listAnimals, saveAnimal } from '../src/features/animals';
import { loadSettings, saveSettings } from '../src/features/settings';
import { createTestDb } from './helpers/testDb';

const NOW = new Date('2026-06-15T10:00:00Z');
const animal = { tag: 'C', species: 'cow', sex: 'female' } as const;
let db: Database;
beforeEach(async () => {
  db = await createTestDb();
});

describe('restore', () => {
  it('keeps a copy of what it replaces', async () => {
    const empty = await createSnapshot(db, NOW);
    await saveAnimal(db, animal, '2026-06-15');
    let safety = '';
    await restoreWithSafetyCopy(db, empty, { write: async c => { safety = c; } }, NOW);
    expect(await listAnimals(db)).toEqual([]);
    expect(readSnapshot(safety).info.animals).toBe(1);
  });

  it('does not touch the data when the copy cannot be written', async () => {
    const empty = await createSnapshot(db, NOW);
    await saveAnimal(db, animal, '2026-06-15');
    const write = async () => Promise.reject(new Error('disk full'));
    await expect(restoreWithSafetyCopy(db, empty, { write }, NOW)).rejects.toThrow('disk full');
    expect(await listAnimals(db)).toHaveLength(1);
  });
});

describe('daily Drive backup', () => {
  const upload = jest.fn(async () => undefined);
  const run = (connected = true, now = NOW) =>
    autoBackup(db, { upload } as unknown as DriveClient, async () => connected, now);
  beforeEach(async () => {
    upload.mockClear();
    await saveAnimal(db, animal, '2026-06-15');
    await saveSettings(db, { driveAutoBackup: 'on' });
  });

  it('runs once a day', async () => {
    expect(await run()).toBe(true);
    expect((await loadSettings(db)).lastDriveBackup).toBe(NOW.toISOString());
    expect(await run(true, new Date('2026-06-16T09:59:00Z'))).toBe(false);
    expect(await run(true, new Date('2026-06-16T10:00:00Z'))).toBe(true);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('runs again after the clock was wrong', async () => {
    await saveSettings(db, { lastDriveBackup: '2030-01-01T00:00:00Z' });
    expect(await run()).toBe(true);
  });

  it('stays quiet when off, signed out or empty', async () => {
    expect(await run(false)).toBe(false);
    await saveSettings(db, { driveAutoBackup: 'off' });
    expect(await run()).toBe(false);
    await saveSettings(db, { driveAutoBackup: 'on' });
    await db.run('DELETE FROM animals');
    expect(await run()).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it('does not count a failed upload', async () => {
    upload.mockRejectedValueOnce(new Error('offline'));
    await expect(run()).rejects.toThrow('offline');
    expect((await loadSettings(db)).lastDriveBackup).toBe('');
  });
});
