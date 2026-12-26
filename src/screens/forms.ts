import type { FormParams } from '../app/routes';
import type { Database } from '../db/database';
import * as accounts from '../features/accounts';
import * as animals from '../features/animals';
import * as breeding from '../features/breeding';
import * as employees from '../features/employees';
import * as feeding from '../features/feeding';
import * as health from '../features/health';
import { saveSettings, type Settings } from '../features/settings';
import * as stock from '../features/stock';
import type { Translate } from '../i18n';
import type { Option } from '../ui/Fields';
import { monthOf } from '../utils/dates';
import { AppError } from '../utils/errors';
import { parseNumber } from '../utils/numbers';

/** What a form holds while open. Numbers stay as typed text until saving. */
export type Values = Record<string, string | number | null>;

export interface FieldSpec {
  name: string;
  type: 'text' | 'note' | 'phone' | 'number' | 'signed' | 'date' | 'chips' | 'select';
  /** Key under `fields`; defaults to `name`. */
  label?: string;
  /** Key under `hints`. */
  hint?: string;
  required?: boolean;
  options?: Option[];
  when?: (values: Values) => boolean;
}

export interface FormContext {
  db: Database;
  t: Translate;
  today: string;
  params: FormParams;
  settings: Settings;
}

interface LoadedForm {
  title: string;
  values: Values;
  fields: FieldSpec[];
  note?: string;
  save: (values: Values) => Promise<unknown>;
  remove?: () => Promise<unknown>;
  /** Replaces the usual delete question. */
  removeMessage?: string;
}
type FormLoader = (ctx: FormContext) => Promise<LoadedForm>;

export function numberFrom(value: string | number | null | undefined, field: string) {
  if (value == null || value === '') {
    return null;
  }
  const parsed = typeof value === 'number' ? value : parseNumber(value);
  if (parsed == null) {
    throw new AppError('invalidNumber', { field });
  }
  return parsed;
}

/** Turns the typed text of every visible field into the values the features expect. */
export function readValues<T>(fields: FieldSpec[], values: Values): T {
  const result: Values = {};
  for (const field of fields) {
    if (field.when && !field.when(values)) {
      result[field.name] = null;
      continue;
    }
    const value = values[field.name] ?? null;
    const numeric = field.type === 'number' || field.type === 'signed';
    const label = field.label ?? field.name;
    result[field.name] = numeric ? numberFrom(value, label) : value === '' ? null : value;
    if (field.required && result[field.name] == null) {
      throw new AppError('required', { field: label });
    }
  }
  return result as T;
}

const text = (n: number | null | undefined) => (n == null || n === 0 ? '' : String(n));

const choices = (t: Translate, group: string, values: readonly (string | number)[]): Option[] =>
  values.map(value => ({ value, label: t(`options.${group}.${value}`) }));

const animalLabel = (a: { tag: string; name: string | null }) =>
  a.name ? `${a.tag} · ${a.name}` : a.tag;

const shedOptions = async (db: Database): Promise<Option[]> =>
  (await animals.listSheds(db)).map(s => ({ value: s.id, label: s.name }));

const activeAnimals = async (db: Database, sex?: animals.Sex): Promise<Option[]> =>
  (await animals.listAnimals(db, { status: 'active', sex })).map(a => ({
    value: a.id,
    label: animalLabel(a),
  }));

const itemOptions = async (db: Database): Promise<Option[]> =>
  (await stock.listItems(db)).map(i => ({ value: i.id, label: i.name }));

const contactOptions = async (db: Database): Promise<Option[]> =>
  (await accounts.listContacts(db)).map(c => ({ value: c.id, label: c.name }));

function found<T>(row: T | null | undefined): T {
  if (!row) {
    throw new AppError('unknown');
  }
  return row;
}

/** Joins fields with saving, so each form lists its fields once. */
function define<T>(
  form: Omit<LoadedForm, 'save'> & { save: (input: T) => Promise<unknown> },
): LoadedForm {
  return { ...form, save: values => form.save(readValues<T>(form.fields, values)) };
}

const animal: FormLoader = async ({ db, t, today, params: { id } }) => {
  const row = id ? found(await animals.getAnimal(db, id)) : null;
  const dams = (await animals.listAnimals(db, { sex: 'female' })).filter(a => a.id !== id);
  return define<animals.AnimalInput>({
    title: t(id ? 'forms.animalEdit' : 'forms.animalNew'),
    values: {
      species: 'cow',
      sex: 'female',
      ...(row as unknown as Values),
      purchase_price: text(row?.purchase_price),
    },
    fields: [
      { name: 'tag', type: 'text', required: true },
      { name: 'name', type: 'text' },
      { name: 'species', type: 'chips', required: true, options: choices(t, 'species', animals.SPECIES) },
      { name: 'sex', type: 'chips', required: true, options: choices(t, 'sex', animals.SEXES) },
      { name: 'birth_date', type: 'date' },
      { name: 'breed', type: 'text' },
      { name: 'shed_id', label: 'shed', type: 'select', options: await shedOptions(db) },
      { name: 'dam_id', label: 'dam', type: 'select', options: dams.map(a => ({ value: a.id, label: animalLabel(a) })) },
      { name: 'sire', type: 'text' },
      { name: 'purchase_price', type: 'number' },
      { name: 'purchase_date', type: 'date' },
      { name: 'notes', type: 'note' },
    ],
    save: input => animals.saveAnimal(db, input, today, id),
  });
};

const shed: FormLoader = async ({ db, t, params: { id } }) => {
  const row = id ? found((await animals.listSheds(db)).find(s => s.id === id)) : null;
  return define<{ name: string; capacity: number | null; notes: string | null }>({
    title: t(id ? 'forms.shedEdit' : 'forms.shedNew'),
    values: { name: row?.name ?? '', capacity: text(row?.capacity), notes: row?.notes ?? '' },
    fields: [
      { name: 'name', type: 'text', required: true },
      { name: 'capacity', type: 'number' },
      { name: 'notes', type: 'note' },
    ],
    save: input => animals.saveShed(db, input, id),
    remove: id ? () => animals.deleteShed(db, id) : undefined,
    removeMessage: t('sheds.delete'),
  });
};

type BreedingValues = breeding.BreedingInput & {
  calf1: string | null;
  calf1_sex: animals.Sex;
  calf2: string | null;
  calf2_sex: animals.Sex;
};
const breedingEvent: FormLoader = async ({ db, t, today, params: { animalId } }) => {
  const is = (...types: breeding.BreedingType[]) => (v: Values) =>
    types.includes(v.type as breeding.BreedingType);
  return define<BreedingValues>({
    title: t('forms.breeding'),
    values: {
      animal_id: animalId ?? null,
      type: 'heat',
      date: today,
      method: 'ai',
      result: 'pregnant',
      calf1_sex: 'female',
      calf2_sex: 'female',
    },
    fields: [
      { name: 'animal_id', label: 'animal', type: 'select', required: true, options: await activeAnimals(db, 'female') },
      { name: 'type', type: 'chips', required: true, options: choices(t, 'breeding', breeding.BREEDING_TYPES) },
      { name: 'date', type: 'date', required: true },
      { name: 'method', type: 'chips', options: choices(t, 'method', ['ai', 'natural']), when: is('insemination') },
      { name: 'sire', type: 'text', when: is('insemination') },
      { name: 'result', type: 'chips', required: true, hint: 'pregnantUnknown', options: choices(t, 'result', ['pregnant', 'open']), when: is('pregnancy_check') },
      { name: 'calf1', type: 'text', when: is('calving') },
      { name: 'calf1_sex', type: 'chips', options: choices(t, 'sex', animals.SEXES), when: v => is('calving')(v) && !!v.calf1 },
      { name: 'calf2', type: 'text', when: v => is('calving')(v) && !!v.calf1 },
      { name: 'calf2_sex', type: 'chips', options: choices(t, 'sex', animals.SEXES), when: v => is('calving')(v) && !!v.calf1 && !!v.calf2 },
      { name: 'technician', type: 'text', when: is('insemination', 'pregnancy_check') },
      { name: 'cost', type: 'number' },
      { name: 'notes', type: 'note' },
    ],
    save: ({ calf1, calf1_sex, calf2, calf2_sex, ...input }) => {
      const calves = [
        { tag: calf1, sex: calf1_sex },
        { tag: calf2, sex: calf2_sex },
      ].filter((c): c is { tag: string; sex: animals.Sex } => !!c.tag);
      return breeding.recordBreeding(db, { ...input, calves }, today);
    },
  });
};

const protocol: FormLoader = async ({ db, t, today, params: { animalId } }) =>
  define<{ animal_id: number; type: breeding.ProtocolType; start_date: string }>({
    title: t('forms.protocol'),
    note: t('hints.protocol'),
    values: { animal_id: animalId ?? null, type: 'ovsynch', start_date: today },
    fields: [
      { name: 'animal_id', label: 'animal', type: 'select', required: true, options: await activeAnimals(db, 'female') },
      { name: 'type', type: 'chips', required: true, options: choices(t, 'protocol', breeding.PROTOCOL_TYPES) },
      { name: 'start_date', type: 'date', required: true },
    ],
    save: input => breeding.startProtocol(db, input.animal_id, input.type, input.start_date),
  });

const healthRecord: FormLoader = async ({ db, t, today, params: { id, animalId } }) => {
  const row = id ? found(await health.getHealth(db, id)) : null;
  const options = await activeAnimals(db);
  // An old record may belong to an animal that has since left.
  if (row && !options.some(o => o.value === row.animal_id)) {
    options.push({ value: row.animal_id, label: row.tag });
  }
  return define<health.HealthInput>({
    title: t(id ? 'forms.healthEdit' : 'forms.healthNew'),
    values: {
      animal_id: animalId ?? null,
      type: 'illness',
      date: today,
      ...(row as unknown as Values),
      cost: text(row?.cost),
    },
    fields: [
      { name: 'animal_id', label: 'animal', type: 'select', required: true, options },
      { name: 'type', type: 'chips', required: true, options: choices(t, 'health', health.HEALTH_TYPES) },
      { name: 'title', label: 'illness', type: 'text', required: true },
      { name: 'date', type: 'date', required: true },
      { name: 'medicine', type: 'text' },
      { name: 'dose', type: 'text' },
      { name: 'vet', type: 'text' },
      { name: 'cost', type: 'number' },
      { name: 'next_due_date', type: 'date' },
      { name: 'withdrawal_until', type: 'date', hint: 'withdrawal' },
      { name: 'recovered_date', type: 'date', when: v => v.type === 'illness' || v.type === 'treatment' },
      { name: 'notes', type: 'note' },
    ],
    save: input => health.saveHealth(db, input, today, id),
    remove: id ? () => health.deleteHealth(db, id) : undefined,
  });
};

const sellAnimal: FormLoader = async ({ db, t, today, params }) =>
  define<{ date: string; price: number }>({
    title: t('forms.sell'),
    values: { date: today },
    fields: [
      { name: 'price', type: 'number', required: true },
      { name: 'date', type: 'date', required: true },
    ],
    save: ({ date, price }) => animals.sellAnimal(db, params.animalId!, date, price, today),
  });

const animalDeath: FormLoader = async ({ db, t, today, params }) =>
  define<{ date: string }>({
    title: t('forms.dead'),
    values: { date: today },
    fields: [{ name: 'date', type: 'date', required: true }],
    save: ({ date }) => animals.markDead(db, params.animalId!, date, today),
  });

const stockItem: FormLoader = async ({ db, t, params: { id } }) => {
  const row = id ? await stock.getItem(db, id) : null;
  return define<stock.StockItemInput>({
    title: t(id ? 'forms.itemEdit' : 'forms.itemNew'),
    values: {
      category: 'feed',
      unit: 'kg',
      ...(row as unknown as Values),
      min_quantity: text(row?.min_quantity),
    },
    fields: [
      { name: 'name', type: 'text', required: true },
      { name: 'category', type: 'chips', required: true, options: choices(t, 'stockCategory', stock.STOCK_CATEGORIES) },
      { name: 'unit', type: 'chips', required: true, options: choices(t, 'unit', stock.UNITS) },
      { name: 'min_quantity', type: 'number' },
      { name: 'expiry_date', type: 'date' },
      { name: 'notes', type: 'note' },
    ],
    save: input => stock.saveItem(db, input, id),
    remove: id ? () => stock.deleteItem(db, id) : undefined,
  });
};

const stockMovement: FormLoader = async ({ db, t, today, params: { itemId } }) =>
  define<stock.MovementInput & { change: number | null }>({
    title: t('forms.movement'),
    values: { item_id: itemId ?? null, type: 'purchase', date: today },
    fields: [
      { name: 'item_id', label: 'item', type: 'select', required: true, options: await itemOptions(db) },
      { name: 'type', type: 'chips', required: true, options: choices(t, 'movement', stock.MOVEMENT_TYPES) },
      { name: 'quantity', type: 'number', required: true, when: v => v.type !== 'adjustment' },
      { name: 'change', label: 'quantity', type: 'signed', required: true, hint: 'adjustment', when: v => v.type === 'adjustment' },
      { name: 'unit_price', type: 'number', required: true, when: v => v.type === 'purchase' || v.type === 'sale' },
      { name: 'date', type: 'date', required: true },
      { name: 'notes', type: 'note' },
    ],
    save: ({ change, ...input }) =>
      stock.addMovement(db, { ...input, quantity: change ?? input.quantity }, today),
  });

const asset: FormLoader = async ({ db, t, params: { id } }) => {
  const row = id ? found((await stock.listAssets(db)).find(a => a.id === id)) : null;
  return define<stock.AssetInput>({
    title: t(id ? 'forms.assetEdit' : 'forms.assetNew'),
    values: {
      ...(row as unknown as Values),
      price: text(row?.price),
      service_interval_days: text(row?.service_interval_days),
    },
    fields: [
      { name: 'name', type: 'text', required: true },
      { name: 'serial', type: 'text' },
      { name: 'price', type: 'number' },
      { name: 'purchase_date', type: 'date' },
      { name: 'warranty_until', type: 'date' },
      { name: 'service_interval_days', type: 'number' },
      { name: 'notes', type: 'note' },
    ],
    save: input => stock.saveAsset(db, input, id),
  });
};

const assetService: FormLoader = async ({ db, t, today, params: { assetId } }) =>
  define<{ date: string; cost: number | null; notes: string | null }>({
    title: t('forms.service'),
    values: { date: today },
    fields: [
      { name: 'date', type: 'date', required: true },
      { name: 'cost', type: 'number' },
      { name: 'notes', type: 'note' },
    ],
    save: input => stock.addService(db, { ...input, asset_id: assetId! }, today),
  });

const feedShed: FormLoader = async ({ db, t, today }) => {
  const sheds = await animals.listSheds(db);
  const rations = await feeding.listRations(db);
  const first = sheds.find(s => s.animals > 0) ?? sheds[0];
  return define<feeding.FeedingInput>({
    title: t('forms.feeding'),
    values: {
      date: today,
      shed_id: first?.id ?? null,
      ration_id: rations[0]?.id ?? null,
      animal_count: text(first?.animals),
    },
    fields: [
      { name: 'shed_id', label: 'shed', type: 'select', required: true, options: sheds.map(s => ({ value: s.id, label: `${s.name} (${s.animals})` })) },
      { name: 'ration_id', label: 'ration', type: 'select', required: true, options: rations.map(r => ({ value: r.id, label: r.name })) },
      { name: 'animal_count', type: 'number', required: true },
      { name: 'date', type: 'date', required: true },
    ],
    save: input => feeding.applyRation(db, input, today),
  });
};

type EntryValues = {
  kind: 'income' | 'expense';
  income: string | null;
  expense: string | null;
  amount: number;
  date: string;
  description: string | null;
};
const ledgerEntry: FormLoader = async ({ db, t, today, params: { id } }) => {
  const row = id
    ? found(await db.get<accounts.LedgerEntry>('SELECT * FROM ledger WHERE id = ?', [id]))
    : null;
  return define<EntryValues>({
    title: t(id ? 'forms.entryEdit' : 'forms.entryNew'),
    values: {
      kind: row?.kind ?? 'expense',
      income: row?.kind === 'income' ? row.category : 'milk_sale',
      expense: row?.kind === 'expense' ? row.category : 'feed',
      amount: text(row?.amount),
      date: row?.date ?? today,
      description: row?.description ?? '',
    },
    fields: [
      { name: 'kind', type: 'chips', required: true, options: choices(t, 'kind', ['income', 'expense']) },
      { name: 'amount', type: 'number', required: true },
      { name: 'income', label: 'category', type: 'chips', required: true, options: choices(t, 'ledger', accounts.INCOME_CATEGORIES), when: v => v.kind === 'income' },
      { name: 'expense', label: 'category', type: 'chips', required: true, options: choices(t, 'ledger', accounts.EXPENSE_CATEGORIES), when: v => v.kind === 'expense' },
      { name: 'date', type: 'date', required: true },
      { name: 'description', type: 'text' },
    ],
    save: ({ income, expense, ...input }) =>
      accounts.saveEntry(db, { ...input, category: (income ?? expense)! }, id),
    remove: id ? () => accounts.deleteEntry(db, id) : undefined,
  });
};

const milkSale: FormLoader = async ({ db, t, today, settings, params: { id } }) => {
  const row = id ? found(await db.get<accounts.MilkSale>('SELECT * FROM milk_sales WHERE id = ?', [id])) : null;
  return define<Parameters<typeof accounts.saveMilkSale>[1]>({
    title: t(id ? 'forms.milkSaleEdit' : 'forms.milkSaleNew'),
    note: t('hints.milkSale'),
    values: {
      date: today,
      ...(row as unknown as Values),
      liters: text(row?.liters),
      rate: row ? text(row.rate) : settings.milkRate,
    },
    fields: [
      { name: 'liters', type: 'number', required: true },
      { name: 'rate', type: 'number', required: true },
      { name: 'date', type: 'date', required: true },
      { name: 'contact_id', label: 'customer', type: 'select', options: await contactOptions(db) },
      { name: 'notes', type: 'note' },
    ],
    save: input => accounts.saveMilkSale(db, input, id),
    remove: id ? () => accounts.deleteMilkSale(db, id) : undefined,
  });
};

const contact: FormLoader = async ({ db, t, params: { id } }) => {
  const row = id ? found((await accounts.listContacts(db)).find(c => c.id === id)) : null;
  return define<{ name: string; phone: string | null; address: string | null }>({
    title: t(id ? 'forms.contactEdit' : 'forms.contactNew'),
    values: { ...(row as unknown as Values) },
    fields: [
      { name: 'name', type: 'text', required: true },
      { name: 'phone', type: 'phone' },
      { name: 'address', type: 'note' },
    ],
    save: input => accounts.saveContact(db, input, id),
    remove: id ? () => accounts.deleteContact(db, id) : undefined,
  });
};

const payment: FormLoader = async ({ db, t, today, params: { invoiceId } }) => {
  const invoice = found(await accounts.getInvoice(db, invoiceId!));
  return define<{ amount: number; date: string }>({
    title: t('forms.payment'),
    values: { amount: text(invoice.balance), date: today },
    fields: [
      { name: 'amount', type: 'number', required: true },
      { name: 'date', type: 'date', required: true },
    ],
    save: input => accounts.addPayment(db, { ...input, invoice_id: invoice.id }),
  });
};

const employee: FormLoader = async ({ db, t, params: { id } }) => {
  const row = id ? found((await employees.listEmployees(db)).find(e => e.id === id)) : null;
  return define<Parameters<typeof employees.saveEmployee>[1] & { working: 0 | 1 | null }>({
    title: t(id ? 'forms.employeeEdit' : 'forms.employeeNew'),
    values: {
      wage_type: 'monthly',
      ...(row as unknown as Values),
      wage: text(row?.wage),
      working: row?.active ?? 1,
    },
    fields: [
      { name: 'name', type: 'text', required: true },
      { name: 'role', type: 'text' },
      { name: 'phone', type: 'phone' },
      { name: 'wage_type', type: 'chips', required: true, options: choices(t, 'wageType', employees.WAGE_TYPES) },
      { name: 'wage', type: 'number', required: true },
      { name: 'join_date', type: 'date' },
      { name: 'working', label: 'active', type: 'chips', options: choices(t, 'active', [1, 0]), when: () => !!id },
    ],
    save: ({ working, ...input }) =>
      employees.saveEmployee(db, { ...input, active: working !== 0 }, id),
    remove: id ? () => employees.deleteEmployee(db, id) : undefined,
  });
};

const payslip: FormLoader = async ({ db, t, today, params }) => {
  const month = params.month ?? monthOf(today);
  const person = found((await employees.listEmployees(db)).find(e => e.id === params.employeeId));
  const row = (await employees.listPayslips(db, month)).find(p => p.employee_id === person.id);
  return define<{ bonus: number | null; deduction: number | null }>({
    title: `${t('forms.payslip')}: ${person.name}`,
    note: t(person.wage_type === 'monthly' ? 'hints.payslipMonthly' : 'hints.payslipDaily'),
    values: { bonus: text(row?.bonus), deduction: text(row?.deduction) },
    fields: [
      { name: 'bonus', type: 'number' },
      { name: 'deduction', type: 'number' },
    ],
    save: input => employees.savePayslip(db, { ...input, employee_id: person.id, month }, today),
  });
};

const task: FormLoader = async ({ db, t, params: { id } }) => {
  const row = id ? found((await employees.listTasks(db)).find(x => x.id === id)) : null;
  const staff = (await employees.listEmployees(db)).filter(e => e.active || e.id === row?.employee_id);
  return define<Parameters<typeof employees.saveTask>[1]>({
    title: t(id ? 'forms.taskEdit' : 'forms.taskNew'),
    values: { ...(row as unknown as Values) },
    fields: [
      { name: 'title', type: 'text', required: true },
      { name: 'employee_id', label: 'employee', type: 'select', options: staff.map(e => ({ value: e.id, label: e.name })) },
      { name: 'due_date', type: 'date' },
      { name: 'notes', type: 'note' },
    ],
    save: input => employees.saveTask(db, input, id),
    remove: id ? () => employees.deleteTask(db, id) : undefined,
  });
};

const farm: FormLoader = async ({ db, t, settings }) =>
  define<{ farmName: string | null; currency: string; milkRate: number | null }>({
    title: t('forms.farm'),
    values: {
      farmName: settings.farmName,
      currency: settings.currency,
      milkRate: settings.milkRate,
    },
    fields: [
      { name: 'farmName', type: 'text' },
      { name: 'currency', type: 'text', required: true },
      { name: 'milkRate', type: 'number' },
    ],
    save: input =>
      saveSettings(db, {
        farmName: input.farmName?.trim() ?? '',
        currency: input.currency.trim(),
        milkRate: text(input.milkRate),
      }),
  });

export const FORMS = {
  animal,
  shed,
  breedingEvent,
  protocol,
  healthRecord,
  sellAnimal,
  animalDeath,
  stockItem,
  stockMovement,
  asset,
  assetService,
  feedShed,
  ledgerEntry,
  milkSale,
  contact,
  payment,
  employee,
  payslip,
  task,
  farm,
};
export type FormName = keyof typeof FORMS;
