import type { Database } from '../db/database';
import { loadSettings, saveSettings } from '../features/settings';
import type { DriveClient } from './drive';
import { backupFileName, createSnapshot, restoreSnapshot } from './snapshot';

export interface SafetyStore {
  write: (content: string) => Promise<void>;
}

/** Restores a backup after keeping a copy of the current data, so the step can be undone. */
export async function restoreWithSafetyCopy(
  db: Database,
  text: string,
  safety: SafetyStore,
  now: Date,
) {
  await safety.write(await createSnapshot(db, now));
  return restoreSnapshot(db, text);
}

export async function backupToDrive(db: Database, drive: DriveClient, now: Date): Promise<void> {
  await drive.upload(backupFileName(now), await createSnapshot(db, now));
  await saveSettings(db, { lastDriveBackup: now.toISOString() });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The daily Drive backup. Returns whether one was made. */
export async function autoBackup(
  db: Database,
  drive: DriveClient,
  isConnected: () => Promise<boolean>,
  now: Date,
): Promise<boolean> {
  const { driveAutoBackup, lastDriveBackup } = await loadSettings(db);
  const last = lastDriveBackup ? Date.parse(lastDriveBackup) : 0;
  // A last backup in the future means the clock was changed; do not wait for it.
  const recent = now.getTime() - last < DAY_MS && last <= now.getTime();
  if (driveAutoBackup !== 'on' || recent || !(await isConnected())) {
    return false;
  }
  // An empty app, such as after a reinstall, has nothing worth uploading.
  if (!(await db.get('SELECT id FROM animals LIMIT 1'))) {
    return false;
  }
  await backupToDrive(db, drive, now);
  return true;
}
