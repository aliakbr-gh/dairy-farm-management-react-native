import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type { RawDriver, Row } from '../../src/db/database';

/** SQLite in memory: reloading the page starts again. */
export async function openDriver(): Promise<RawDriver> {
  const sqlite3 = await sqlite3InitModule();
  const db = new sqlite3.oo1.DB(':memory:');
  return {
    execute: async (sql, params = []) => {
      const rows = db.exec({
        sql,
        bind: params.length ? params : undefined,
        rowMode: 'object',
        returnValue: 'resultRows',
      }) as unknown as Row[];
      return {
        rows,
        insertId: Number(sqlite3.capi.sqlite3_last_insert_rowid(db.pointer!)),
        changes: db.changes(),
      };
    },
    close: async () => db.close(),
  };
}
