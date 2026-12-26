import type { Database } from '../src/db/database';
import * as a from '../src/features/accounts';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
let db: Database;
let buyer: number;
const pnl = () => a.profitAndLoss(db, '2026-06-01', '2026-06-30');
const invoice = (extra = {}) =>
  a.createInvoice(db, {
    contact_id: buyer,
    date: TODAY,
    items: [
      { description: 'Milk', quantity: 10.5, rate: 200 },
      { description: 'Ghee', quantity: 1, rate: 900 },
    ],
    ...extra,
  });

beforeEach(async () => {
  db = await createTestDb();
  buyer = await a.saveContact(db, { name: 'Shop' });
});

describe('ledger', () => {
  it('makes a profit and loss for the period only', async () => {
    const add = (date: string, kind: 'income' | 'expense', category: string, amount: number) =>
      a.saveEntry(db, { date, kind, category, amount });
    await add('2026-06-01', 'income', 'manure', 500.1);
    await add('2026-06-30', 'income', 'manure', 0.2);
    await add(TODAY, 'expense', 'fuel', 700);
    await add('2026-05-31', 'expense', 'fuel', 9999);
    expect(await pnl()).toEqual({
      income: [{ category: 'manure', amount: 500.3 }],
      expense: [{ category: 'fuel', amount: 700 }],
      totalIncome: 500.3,
      totalExpense: 700,
      net: -199.7,
    });
    expect(await a.monthlyTotals(db, '2026-06', 3)).toEqual([
      { month: '2026-04', income: 0, expense: 0 },
      { month: '2026-05', income: 0, expense: 9999 },
      { month: '2026-06', income: 500.3, expense: 700 },
    ]);
  });

  it('protects entries that belong to another record', async () => {
    await a.saveMilkSale(db, { date: TODAY, liters: 1, rate: 1 });
    const [entry] = await a.listLedger(db, TODAY, TODAY);
    await expect(a.deleteEntry(db, entry.id)).rejects.toThrow('entryIsAutomatic');
    await expect(a.saveEntry(db, { ...entry, amount: 5 }, entry.id)).rejects.toThrow('entryIsAutomatic');
  });

  it('refuses a zero amount', async () => {
    const input = { date: TODAY, kind: 'income', category: 'manure', amount: 0 } as const;
    await expect(a.saveEntry(db, input)).rejects.toThrow('mustBePositive');
  });
});

describe('milk sales', () => {
  it('keeps income equal to the sale', async () => {
    const id = await a.saveMilkSale(db, { date: TODAY, contact_id: buyer, liters: 40.5, rate: 180 });
    expect((await pnl()).totalIncome).toBe(7290);
    await a.saveMilkSale(db, { date: TODAY, liters: 10, rate: 180 }, id);
    expect((await pnl()).totalIncome).toBe(1800);
    await a.deleteMilkSale(db, id);
    expect((await pnl()).totalIncome).toBe(0);
  });
});

describe('invoices', () => {
  it('counts income only as payments arrive', async () => {
    const id = await invoice();
    expect(await a.getInvoice(db, id)).toMatchObject({ number: 'INV-0001', total: 3000, balance: 3000, status: 'unpaid' });
    expect((await pnl()).totalIncome).toBe(0);
    await a.addPayment(db, { invoice_id: id, date: TODAY, amount: 1000 });
    expect(await a.getInvoice(db, id)).toMatchObject({ balance: 2000, status: 'partial' });
    expect(await a.listContacts(db)).toMatchObject([{ balance: 2000 }]);
    await expect(a.addPayment(db, { invoice_id: id, date: TODAY, amount: 2000.01 })).rejects.toThrow('paymentTooLarge');
    await a.addPayment(db, { invoice_id: id, date: TODAY, amount: 2000 });
    expect(await a.getInvoice(db, id)).toMatchObject({ balance: 0, status: 'paid' });
    expect((await pnl()).income).toEqual([{ category: 'invoice', amount: 3000 }]);
  });

  it('numbers on from the highest and cleans up on delete', async () => {
    const first = await invoice();
    await invoice();
    await a.addPayment(db, { invoice_id: first, date: TODAY, amount: 5 });
    await a.deleteInvoice(db, first);
    expect((await pnl()).totalIncome).toBe(0);
    expect((await a.getInvoice(db, await invoice()))!.number).toBe('INV-0003');
  });

  it('checks its input and leaves nothing behind', async () => {
    await expect(invoice({ contact_id: null })).rejects.toThrow('required');
    await expect(invoice({ items: [] })).rejects.toThrow('invoiceEmpty');
    await expect(invoice({ due_date: '2026-06-01' })).rejects.toThrow('dateBeforeRecord');
    await expect(invoice({ items: [{ description: 'x', quantity: 1, rate: 0 }] })).rejects.toThrow('mustBePositive');
    expect(await a.listInvoices(db)).toEqual([]);
  });

  it('keeps customers that have invoices', async () => {
    await invoice();
    await expect(a.deleteContact(db, buyer)).rejects.toThrow('contactHasInvoices');
  });
});
