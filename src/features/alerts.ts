import type { Sql } from '../db/database';
import { addDays, monthOf, monthRange } from '../utils/dates';
import { listInvoices, profitAndLoss } from './accounts';
import { breedingAgenda, herdFemales, type AgendaKind } from './breeding';
import { listTasks } from './employees';
import { dueHealth } from './health';
import { milkTotal } from './milk';
import { listAssets, listItems } from './stock';

export type AlertKind =
  | AgendaKind
  | 'health'
  | 'low_stock'
  | 'expiry'
  | 'service'
  | 'warranty'
  | 'invoice'
  | 'task';

export interface Alert {
  key: string;
  kind: AlertKind;
  /** Null when the alert is about a level, not a day. */
  date: string | null;
  subject: string;
  detail: string | null;
  protocol?: string;
  targetId: number;
}

/** How many days ahead each kind is announced. */
const LEAD_DAYS: Record<AlertKind, number> = {
  heat: 2,
  pregnancy_check: 3,
  dry_off: 7,
  calving: 14,
  protocol: 1,
  health: 7,
  low_stock: 0,
  expiry: 30,
  service: 7,
  warranty: 30,
  invoice: 3,
  task: 1,
};

export async function listAlerts(db: Sql, on: string): Promise<Alert[]> {
  const alerts: Alert[] = [];
  const add = (
    kind: AlertKind,
    date: string | null,
    subject: string,
    targetId: number,
    extra: { detail?: string | null; protocol?: string } = {},
  ) => {
    if (!date || date <= addDays(on, LEAD_DAYS[kind])) {
      const key = [kind, targetId, date, extra.detail].join(':');
      alerts.push({ key, kind, date, subject, detail: null, targetId, ...extra });
    }
  };
  for (const item of await breedingAgenda(db, on)) {
    add(item.kind, item.date, item.tag, item.animalId, {
      detail: item.step ?? null,
      protocol: item.protocol,
    });
  }
  for (const h of await dueHealth(db, addDays(on, LEAD_DAYS.health))) {
    add('health', h.next_due_date, h.tag, h.animal_id, { detail: h.title });
  }
  for (const item of await listItems(db)) {
    if (item.low) {
      add('low_stock', null, item.name, item.id, { detail: `${item.quantity} ${item.unit}` });
    }
    if (item.expiry_date && item.quantity > 0) {
      add('expiry', item.expiry_date, item.name, item.id);
    }
  }
  for (const asset of await listAssets(db)) {
    if (asset.next_service) {
      add('service', asset.next_service, asset.name, asset.id);
    }
    // An ended warranty needs no action, so only the coming end is announced.
    if (asset.warranty_until && asset.warranty_until >= on) {
      add('warranty', asset.warranty_until, asset.name, asset.id);
    }
  }
  for (const invoice of await listInvoices(db)) {
    if (invoice.balance > 0 && invoice.due_date) {
      add('invoice', invoice.due_date, invoice.contact_name, invoice.id, { detail: invoice.number });
    }
  }
  for (const task of await listTasks(db)) {
    if (!task.done_date && task.due_date) {
      add('task', task.due_date, task.title, task.id, { detail: task.employee_name });
    }
  }
  return alerts.sort((a, b) => (a.date ?? on).localeCompare(b.date ?? on));
}

export interface Dashboard {
  animals: number;
  lactating: number;
  pregnant: number;
  milkToday: number;
  milkYesterday: number;
  income: number;
  expense: number;
  net: number;
}

export async function dashboard(db: Sql, on: string): Promise<Dashboard> {
  const females = await herdFemales(db);
  const herd = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM animals WHERE status = 'active'",
  );
  const month = monthRange(monthOf(on));
  const pnl = await profitAndLoss(db, month.from, month.to);
  const yesterday = addDays(on, -1);
  return {
    animals: herd?.n ?? 0,
    lactating: females.filter(f => f.state.lactating).length,
    pregnant: females.filter(f => f.state.status === 'pregnant').length,
    milkToday: await milkTotal(db, on, on),
    milkYesterday: await milkTotal(db, yesterday, yesterday),
    income: pnl.totalIncome,
    expense: pnl.totalExpense,
    net: pnl.net,
  };
}
