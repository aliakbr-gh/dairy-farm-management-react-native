import type { Sql } from '../db/database';
import { addMonths, monthRange } from '../utils/dates';
import { AppError } from '../utils/errors';
import { round2 } from '../utils/numbers';
import { optionalDate, optionalText, requireDate, requirePositive, requireText } from '../utils/validate';
import { postToLedger, type LedgerKind, type LedgerSource } from './ledger';

export const INCOME_CATEGORIES = ['milk_sale', 'animal_sale', 'manure', 'other_income'] as const;
export const EXPENSE_CATEGORIES = [
  'feed',
  'medicine',
  'health',
  'wages',
  'utilities',
  'fuel',
  'rent',
  'repair',
  'transport',
  'other_expense',
] as const;

export interface LedgerEntry {
  id: number;
  date: string;
  kind: LedgerKind;
  category: string;
  amount: number;
  description: string | null;
  /** Null for entries typed in by hand; the rest follow their source record. */
  ref_type: LedgerSource | null;
  ref_id: number | null;
}

export function saveEntry(
  db: Sql,
  input: {
    date: string;
    kind: LedgerKind;
    category: string;
    amount: number | null;
    description?: string | null;
  },
  id?: number,
): Promise<number> {
  return db.transaction(async tx => {
    const values = [
      requireDate(input.date),
      input.kind,
      requireText(input.category, 'category'),
      round2(requirePositive(input.amount, 'amount')),
      optionalText(input.description),
    ];
    if (id) {
      await assertManual(tx, id);
      await tx.run('UPDATE ledger SET date=?, kind=?, category=?, amount=?, description=? WHERE id=?', [
        ...values,
        id,
      ]);
      return id;
    }
    return (
      await tx.run(
        'INSERT INTO ledger (date, kind, category, amount, description) VALUES (?,?,?,?,?)',
        values,
      )
    ).insertId;
  });
}

async function assertManual(tx: Sql, id: number) {
  const entry = await tx.get<LedgerEntry>('SELECT * FROM ledger WHERE id = ?', [id]);
  if (entry?.ref_type) {
    throw new AppError('entryIsAutomatic');
  }
}

export function deleteEntry(db: Sql, id: number) {
  return db.transaction(async tx => {
    await assertManual(tx, id);
    await tx.run('DELETE FROM ledger WHERE id = ?', [id]);
  });
}

export const listLedger = (db: Sql, from: string, to: string) =>
  db.all<LedgerEntry>(
    'SELECT * FROM ledger WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC',
    [from, to],
  );

export interface CategoryTotal {
  category: string;
  amount: number;
}
export interface ProfitAndLoss {
  income: CategoryTotal[];
  expense: CategoryTotal[];
  totalIncome: number;
  totalExpense: number;
  net: number;
}

export async function profitAndLoss(db: Sql, from: string, to: string): Promise<ProfitAndLoss> {
  const rows = await db.all<CategoryTotal & { kind: LedgerKind }>(
    `SELECT kind, category, ROUND(SUM(amount), 2) AS amount FROM ledger
     WHERE date BETWEEN ? AND ? GROUP BY kind, category ORDER BY amount DESC`,
    [from, to],
  );
  const pick = (kind: LedgerKind) =>
    rows.filter(r => r.kind === kind).map(({ category, amount }) => ({ category, amount }));
  const total = (list: CategoryTotal[]) => round2(list.reduce((sum, r) => sum + r.amount, 0));
  const income = pick('income');
  const expense = pick('expense');
  const [totalIncome, totalExpense] = [total(income), total(expense)];
  return { income, expense, totalIncome, totalExpense, net: round2(totalIncome - totalExpense) };
}

/** Income and expense for `count` months ending with `lastMonth`, oldest first. */
export async function monthlyTotals(db: Sql, lastMonth: string, count: number) {
  const months = Array.from({ length: count }, (_, i) => addMonths(lastMonth, i - count + 1));
  const rows = await db.all<{ month: string; kind: LedgerKind; amount: number }>(
    `SELECT SUBSTR(date, 1, 7) AS month, kind, ROUND(SUM(amount), 2) AS amount FROM ledger
     WHERE date BETWEEN ? AND ? GROUP BY month, kind`,
    [monthRange(months[0]).from, monthRange(lastMonth).to],
  );
  const find = (month: string, kind: LedgerKind) =>
    rows.find(r => r.month === month && r.kind === kind)?.amount ?? 0;
  return months.map(month => ({
    month,
    income: find(month, 'income'),
    expense: find(month, 'expense'),
  }));
}

export interface Contact {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  /** What this customer still owes on invoices. */
  balance: number;
}

export const listContacts = (db: Sql) =>
  db.all<Contact>(
    `SELECT c.*, ROUND(
       COALESCE((SELECT SUM(i.amount) FROM invoice_items i JOIN invoices v ON v.id = i.invoice_id
         WHERE v.contact_id = c.id), 0)
       - COALESCE((SELECT SUM(p.amount) FROM invoice_payments p JOIN invoices v ON v.id = p.invoice_id
         WHERE v.contact_id = c.id), 0), 2) AS balance
     FROM contacts c ORDER BY c.name COLLATE NOCASE`,
  );

export async function saveContact(
  db: Sql,
  input: { name: string; phone?: string | null; address?: string | null },
  id?: number,
): Promise<number> {
  const values = [
    requireText(input.name, 'name'),
    optionalText(input.phone),
    optionalText(input.address),
  ];
  if (id) {
    await db.run('UPDATE contacts SET name=?, phone=?, address=? WHERE id=?', [...values, id]);
    return id;
  }
  return (await db.run('INSERT INTO contacts (name, phone, address) VALUES (?,?,?)', values))
    .insertId;
}

export function deleteContact(db: Sql, id: number) {
  return db.transaction(async tx => {
    if (await tx.get('SELECT 1 AS x FROM invoices WHERE contact_id = ?', [id])) {
      throw new AppError('contactHasInvoices');
    }
    await tx.run('DELETE FROM contacts WHERE id = ?', [id]);
  });
}

export interface MilkSale {
  id: number;
  date: string;
  contact_id: number | null;
  contact_name: string | null;
  liters: number;
  rate: number;
  amount: number;
  notes: string | null;
}

/** A milk sale paid in cash. Milk sold on credit belongs on an invoice. */
export function saveMilkSale(
  db: Sql,
  input: {
    date: string;
    contact_id?: number | null;
    liters: number | null;
    rate: number | null;
    notes?: string | null;
  },
  id?: number,
): Promise<number> {
  return db.transaction(async tx => {
    const date = requireDate(input.date);
    const liters = requirePositive(input.liters, 'liters');
    const rate = requirePositive(input.rate, 'rate');
    const amount = round2(liters * rate);
    const values = [date, input.contact_id ?? null, liters, rate, amount, optionalText(input.notes)];
    let saleId = id;
    if (saleId) {
      await tx.run(
        'UPDATE milk_sales SET date=?, contact_id=?, liters=?, rate=?, amount=?, notes=? WHERE id=?',
        [...values, saleId],
      );
    } else {
      saleId = (
        await tx.run(
          'INSERT INTO milk_sales (date, contact_id, liters, rate, amount, notes) VALUES (?,?,?,?,?,?)',
          values,
        )
      ).insertId;
    }
    const contact = await tx.get<{ name: string }>('SELECT name FROM contacts WHERE id = ?', [
      input.contact_id ?? 0,
    ]);
    await postToLedger(tx, 'milk_sale', saleId, {
      date,
      kind: 'income',
      category: 'milk_sale',
      amount,
      description: contact?.name ?? null,
    });
    return saleId;
  });
}

export const listMilkSales = (db: Sql, from: string, to: string) =>
  db.all<MilkSale>(
    `SELECT s.*, c.name AS contact_name FROM milk_sales s LEFT JOIN contacts c ON c.id = s.contact_id
     WHERE s.date BETWEEN ? AND ? ORDER BY s.date DESC, s.id DESC`,
    [from, to],
  );

export const deleteMilkSale = (db: Sql, id: number) =>
  db.run('DELETE FROM milk_sales WHERE id = ?', [id]);

export interface InvoiceItem {
  description: string;
  quantity: number;
  rate: number;
  amount: number;
}
export interface Invoice {
  id: number;
  number: string;
  contact_id: number;
  contact_name: string;
  date: string;
  due_date: string | null;
  notes: string | null;
  total: number;
  paid: number;
  balance: number;
  status: 'paid' | 'partial' | 'unpaid';
}
export interface InvoiceDetail extends Invoice {
  items: InvoiceItem[];
  payments: { id: number; date: string; amount: number }[];
}

export async function listInvoices(db: Sql, id?: number): Promise<Invoice[]> {
  const rows = await db.all<Omit<Invoice, 'balance' | 'status'>>(
    `SELECT v.*, c.name AS contact_name,
       ROUND(COALESCE((SELECT SUM(amount) FROM invoice_items WHERE invoice_id = v.id), 0), 2) AS total,
       ROUND(COALESCE((SELECT SUM(amount) FROM invoice_payments WHERE invoice_id = v.id), 0), 2) AS paid
     FROM invoices v JOIN contacts c ON c.id = v.contact_id
     ${id ? 'WHERE v.id = ?' : ''} ORDER BY v.date DESC, v.id DESC`,
    id ? [id] : [],
  );
  return rows.map(r => {
    const balance = round2(r.total - r.paid);
    return { ...r, balance, status: balance <= 0 ? 'paid' : r.paid > 0 ? 'partial' : 'unpaid' };
  });
}

export async function getInvoice(db: Sql, id: number): Promise<InvoiceDetail | null> {
  const [invoice] = await listInvoices(db, id);
  if (!invoice) {
    return null;
  }
  const items = await db.all<InvoiceItem>(
    'SELECT description, quantity, rate, amount FROM invoice_items WHERE invoice_id=? ORDER BY id',
    [id],
  );
  const payments = await db.all<{ id: number; date: string; amount: number }>(
    'SELECT id, date, amount FROM invoice_payments WHERE invoice_id=? ORDER BY date, id',
    [id],
  );
  return { ...invoice, items, payments };
}

export function createInvoice(
  db: Sql,
  input: {
    contact_id: number | null;
    date: string;
    due_date?: string | null;
    notes?: string | null;
    items: { description: string; quantity: number | null; rate: number | null }[];
  },
): Promise<number> {
  return db.transaction(async tx => {
    if (!input.contact_id) {
      throw new AppError('required', { field: 'customer' });
    }
    const date = requireDate(input.date);
    const due = optionalDate(input.due_date, 'due_date');
    if (due && due < date) {
      throw new AppError('dateBeforeRecord', { field: 'due_date' });
    }
    if (input.items.length === 0) {
      throw new AppError('invoiceEmpty');
    }
    const last = await tx.get<{ n: number | null }>(
      "SELECT MAX(CAST(SUBSTR(number, 5) AS INTEGER)) AS n FROM invoices WHERE number LIKE 'INV-%'",
    );
    const number = `INV-${String((last?.n ?? 0) + 1).padStart(4, '0')}`;
    const { insertId } = await tx.run(
      'INSERT INTO invoices (number, contact_id, date, due_date, notes) VALUES (?,?,?,?,?)',
      [number, input.contact_id, date, due, optionalText(input.notes)],
    );
    for (const item of input.items) {
      const quantity = requirePositive(item.quantity, 'quantity');
      const rate = requirePositive(item.rate, 'rate');
      await tx.run(
        'INSERT INTO invoice_items (invoice_id, description, quantity, rate, amount) VALUES (?,?,?,?,?)',
        [insertId, requireText(item.description, 'description'), quantity, rate, round2(quantity * rate)],
      );
    }
    return insertId;
  });
}

export function addPayment(
  db: Sql,
  input: { invoice_id: number; date: string; amount: number | null },
): Promise<number> {
  return db.transaction(async tx => {
    const [invoice] = await listInvoices(tx, input.invoice_id);
    const amount = round2(requirePositive(input.amount, 'amount'));
    const date = requireDate(input.date);
    if (amount > invoice.balance) {
      throw new AppError('paymentTooLarge', { balance: invoice.balance });
    }
    const { insertId } = await tx.run(
      'INSERT INTO invoice_payments (invoice_id, date, amount) VALUES (?,?,?)',
      [invoice.id, date, amount],
    );
    await postToLedger(tx, 'invoice_payment', insertId, {
      date,
      kind: 'income',
      category: 'invoice',
      amount,
      description: `${invoice.number} ${invoice.contact_name}`,
    });
    return insertId;
  });
}

export const deletePayment = (db: Sql, id: number) =>
  db.run('DELETE FROM invoice_payments WHERE id = ?', [id]);

/** Also removes its payments and their income. */
export const deleteInvoice = (db: Sql, id: number) =>
  db.run('DELETE FROM invoices WHERE id = ?', [id]);
