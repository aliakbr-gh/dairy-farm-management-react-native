import type { Sql } from '../db/database';

export interface Settings {
  language: 'en' | 'ur';
  farmName: string;
  currency: string;
  milkRate: string;
  driveAutoBackup: 'on' | 'off';
  lastFileBackup: string;
  lastDriveBackup: string;
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'en',
  farmName: '',
  currency: 'Rs',
  milkRate: '',
  driveAutoBackup: 'off',
  lastFileBackup: '',
  lastDriveBackup: '',
};

export async function loadSettings(db: Sql): Promise<Settings> {
  const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM settings');
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map(r => [r.key, r.value])) };
}

export const saveSettings = (db: Sql, changes: Partial<Settings>) =>
  db.transaction(async tx => {
    for (const [key, value] of Object.entries(changes)) {
      await tx.run(
        'INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=excluded.value',
        [key, value],
      );
    }
  });
