import type { Sql } from '../db/database';
import { round2 } from '../utils/numbers';

export type LedgerKind = 'income' | 'expense';

/** The records that post to the ledger by themselves. Triggers in the schema remove their entries. */
export type LedgerSource =
  | 'breeding'
  | 'health'
  | 'stock'
  | 'asset'
  | 'asset_service'
  | 'milk_sale'
  | 'invoice_payment'
  | 'payslip'
  | 'animal_purchase'
  | 'animal_sale';

export interface Posting {
  date: string;
  kind: LedgerKind;
  category: string;
  amount: number;
  description: string | null;
}

/** Makes the ledger entry for one source record match `posting`; a zero amount means no entry. */
export async function postToLedger(
  tx: Sql,
  source: LedgerSource,
  sourceId: number,
  posting: Posting | null,
): Promise<void> {
  await tx.run('DELETE FROM ledger WHERE ref_type = ? AND ref_id = ?', [source, sourceId]);
  const amount = round2(posting?.amount ?? 0);
  if (posting && amount > 0) {
    await tx.run(
      `INSERT INTO ledger (date, kind, category, amount, description, ref_type, ref_id)
       VALUES (?,?,?,?,?,?,?)`,
      [posting.date, posting.kind, posting.category, amount, posting.description, source, sourceId],
    );
  }
}
