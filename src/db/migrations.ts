import type { Database } from './database';
import { AppError } from '../utils/errors';

/**
 * Each entry upgrades the schema by one version. Never edit a released entry: add a new one.
 * Backups record the version they were made with.
 */
const V1 = [
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,

  // Herd
  `CREATE TABLE sheds (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    capacity INTEGER, notes TEXT)`,
  `CREATE TABLE animals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT,
    species TEXT NOT NULL CHECK (species IN ('cow','buffalo','goat')),
    sex TEXT NOT NULL CHECK (sex IN ('female','male')),
    breed TEXT, birth_date TEXT, sire TEXT,
    dam_id INTEGER REFERENCES animals(id) ON DELETE SET NULL,
    shed_id INTEGER REFERENCES sheds(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','sold','dead')),
    status_date TEXT, sale_price REAL,
    purchase_date TEXT, purchase_price REAL, notes TEXT)`,
  `CREATE INDEX idx_animals_status ON animals(status, shed_id)`,
  `CREATE TABLE animal_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
    from_shed_id INTEGER REFERENCES sheds(id) ON DELETE SET NULL,
    to_shed_id INTEGER REFERENCES sheds(id) ON DELETE SET NULL,
    date TEXT NOT NULL)`,
  `CREATE INDEX idx_movements_animal ON animal_movements(animal_id)`,

  // Breeding and health
  `CREATE TABLE breeding_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN
      ('heat','insemination','pregnancy_check','calving','dry_off','abortion')),
    date TEXT NOT NULL,
    method TEXT CHECK (method IN ('ai','natural')),
    result TEXT CHECK (result IN ('pregnant','open')),
    sire TEXT, technician TEXT, cost REAL NOT NULL DEFAULT 0, notes TEXT)`,
  `CREATE INDEX idx_breeding_animal ON breeding_events(animal_id, date)`,
  `CREATE TABLE protocols (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('ovsynch','double_ovsynch','cidr')),
    start_date TEXT NOT NULL)`,
  `CREATE TABLE protocol_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    protocol_id INTEGER NOT NULL REFERENCES protocols(id) ON DELETE CASCADE,
    step TEXT NOT NULL, day INTEGER NOT NULL, due_date TEXT NOT NULL, done_date TEXT)`,
  `CREATE INDEX idx_steps_due ON protocol_steps(done_date, due_date)`,
  `CREATE TABLE health_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN
      ('illness','treatment','vaccination','deworming','vet_visit')),
    title TEXT NOT NULL, date TEXT NOT NULL, medicine TEXT, dose TEXT, vet TEXT,
    cost REAL NOT NULL DEFAULT 0, next_due_date TEXT, withdrawal_until TEXT,
    recovered_date TEXT, notes TEXT)`,
  `CREATE INDEX idx_health_animal ON health_records(animal_id, date)`,

  // Milk
  `CREATE TABLE milk_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    animal_id INTEGER NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    session TEXT NOT NULL CHECK (session IN ('morning','noon','evening')),
    liters REAL NOT NULL CHECK (liters > 0),
    fat REAL, protein REAL, scc REAL,
    UNIQUE (animal_id, date, session))`,
  `CREATE INDEX idx_milk_date ON milk_records(date)`,

  // Stock, equipment and feeding
  `CREATE TABLE stock_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    category TEXT NOT NULL CHECK (category IN
      ('feed','medicine','supplement','cleaning','other')),
    unit TEXT NOT NULL, min_quantity REAL NOT NULL DEFAULT 0, expiry_date TEXT, notes TEXT)`,
  `CREATE TABLE stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE RESTRICT,
    type TEXT NOT NULL CHECK (type IN ('purchase','sale','consumption','adjustment')),
    date TEXT NOT NULL, quantity REAL NOT NULL, unit_price REAL NOT NULL DEFAULT 0,
    feeding_id INTEGER REFERENCES feedings(id) ON DELETE CASCADE, notes TEXT)`,
  `CREATE INDEX idx_movements_item ON stock_movements(item_id, date)`,
  `CREATE INDEX idx_movements_feeding ON stock_movements(feeding_id)`,
  `CREATE TABLE rations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, notes TEXT)`,
  `CREATE TABLE ration_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ration_id INTEGER NOT NULL REFERENCES rations(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE RESTRICT,
    quantity REAL NOT NULL CHECK (quantity > 0),
    UNIQUE (ration_id, item_id))`,
  `CREATE TABLE feedings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL,
    shed_id INTEGER REFERENCES sheds(id) ON DELETE SET NULL,
    ration_id INTEGER REFERENCES rations(id) ON DELETE SET NULL,
    animal_count INTEGER NOT NULL CHECK (animal_count > 0),
    cost REAL NOT NULL DEFAULT 0)`,
  `CREATE INDEX idx_feedings_date ON feedings(date)`,
  `CREATE TABLE assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, serial TEXT,
    purchase_date TEXT, price REAL NOT NULL DEFAULT 0, warranty_until TEXT,
    service_interval_days INTEGER, notes TEXT)`,
  `CREATE TABLE asset_services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    date TEXT NOT NULL, cost REAL NOT NULL DEFAULT 0, notes TEXT)`,

  // Accounts
  `CREATE TABLE contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, address TEXT)`,
  `CREATE TABLE ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
    category TEXT NOT NULL, amount REAL NOT NULL CHECK (amount > 0), description TEXT,
    ref_type TEXT, ref_id INTEGER, UNIQUE (ref_type, ref_id))`,
  `CREATE INDEX idx_ledger_date ON ledger(date)`,
  `CREATE TABLE milk_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    liters REAL NOT NULL CHECK (liters > 0), rate REAL NOT NULL CHECK (rate > 0),
    amount REAL NOT NULL, notes TEXT)`,
  `CREATE INDEX idx_sales_date ON milk_sales(date)`,
  `CREATE TABLE invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE,
    contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT,
    date TEXT NOT NULL, due_date TEXT, notes TEXT)`,
  `CREATE TABLE invoice_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    description TEXT NOT NULL, quantity REAL NOT NULL, rate REAL NOT NULL, amount REAL NOT NULL)`,
  `CREATE TABLE invoice_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    date TEXT NOT NULL, amount REAL NOT NULL CHECK (amount > 0))`,

  // Employees
  `CREATE TABLE employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, role TEXT,
    wage_type TEXT NOT NULL CHECK (wage_type IN ('monthly','daily')),
    wage REAL NOT NULL, join_date TEXT, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('present','absent','half','leave')),
    hours REAL, UNIQUE (employee_id, date))`,
  `CREATE TABLE payslips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    month TEXT NOT NULL, days_paid REAL NOT NULL, base REAL NOT NULL,
    bonus REAL NOT NULL DEFAULT 0, deduction REAL NOT NULL DEFAULT 0, net REAL NOT NULL,
    paid_date TEXT, UNIQUE (employee_id, month))`,
  `CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    due_date TEXT, done_date TEXT, notes TEXT)`,

  // A posted ledger entry goes when its source goes, including through a cascade.
  ...(
    [
      ['breeding_events', "'breeding'"],
      ['health_records', "'health'"],
      ['stock_movements', "'stock'"],
      ['asset_services', "'asset_service'"],
      ['assets', "'asset'"],
      ['milk_sales', "'milk_sale'"],
      ['invoice_payments', "'invoice_payment'"],
      ['payslips', "'payslip'"],
      ['animals', "'animal_purchase','animal_sale'"],
    ] as const
  ).map(
    ([table, refs]) =>
      `CREATE TRIGGER trg_${table}_ledger AFTER DELETE ON ${table} BEGIN
        DELETE FROM ledger WHERE ref_type IN (${refs}) AND ref_id = OLD.id; END`,
  ),
];

export const MIGRATIONS: readonly string[][] = [V1];
export const SCHEMA_VERSION = MIGRATIONS.length;

export async function migrate(db: Database, migrations = MIGRATIONS): Promise<void> {
  await db.run('PRAGMA foreign_keys = ON');
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current > migrations.length) {
    throw new AppError('databaseTooNew');
  }
  for (let version = current; version < migrations.length; version++) {
    await db.transaction(async tx => {
      for (const statement of migrations[version]) {
        await tx.run(statement);
      }
      await tx.run(`PRAGMA user_version = ${version + 1}`);
    });
  }
}
