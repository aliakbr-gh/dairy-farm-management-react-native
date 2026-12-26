import type { Database } from '../src/db/database';
import * as e from '../src/features/employees';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-30';
let db: Database;
let monthly: number;
let daily: number;
const mark = (employee_id: number, date: string, status: e.AttendanceStatus | null, hours?: number) =>
  e.saveAttendance(db, date, [{ employee_id, status, hours }], TODAY);

beforeEach(async () => {
  db = await createTestDb();
  monthly = await e.saveEmployee(db, { name: 'Aslam', wage_type: 'monthly', wage: 30000 });
  daily = await e.saveEmployee(db, { name: 'Bilal', wage_type: 'daily', wage: 1000 });
});

describe('attendance', () => {
  it('overwrites, clears and sums', async () => {
    await mark(daily, '2026-06-01', 'absent');
    await mark(daily, '2026-06-01', 'present', 8);
    await mark(daily, '2026-06-02', 'half', 4.5);
    await mark(daily, '2026-06-03', 'leave', 8);
    await mark(daily, '2026-06-04', 'absent');
    await mark(daily, '2026-06-04', null);
    expect(await e.attendanceSummary(db, daily, '2026-06')).toEqual({
      present: 1, half: 1, absent: 0, leave: 1, hours: 12.5,
    });
    expect(await e.attendanceSheet(db, '2026-06-01')).toMatchObject([
      { name: 'Aslam', status: null }, { name: 'Bilal', status: 'present' },
    ]);
  });

  it('refuses the future and impossible hours', async () => {
    await expect(mark(daily, '2026-07-01', 'present')).rejects.toThrow('dateInFuture');
    await expect(mark(daily, TODAY, 'present', 25)).rejects.toThrow('outOfRange');
  });
});

describe('wages', () => {
  const none = { present: 0, half: 0, absent: 0 };
  const staff = { wage_type: 'monthly', wage: 30000, join_date: null } as const;

  it('pays monthly staff less absences', () => {
    expect(e.calculateWage(staff, none, '2026-06')).toEqual({ daysPaid: 30, base: 30000 });
    expect(e.calculateWage(staff, { ...none, absent: 2, half: 1 }, '2026-06')).toEqual({ daysPaid: 27.5, base: 27500 });
  });
  it('pays from the joining day', () => {
    const joined = (join_date: string) => e.calculateWage({ ...staff, join_date }, none, '2026-06').daysPaid;
    expect(joined('2026-06-16')).toBe(15);
    expect(joined('2026-06-01')).toBe(30);
    expect(joined('2020-01-01')).toBe(30);
    expect(joined('2026-08-01')).toBe(0);
  });
  it('pays daily staff for days worked only', () => {
    expect(e.calculateWage({ ...staff, wage_type: 'daily', wage: 1000 }, { present: 20, half: 3, absent: 5 }, '2026-06')).toEqual({ daysPaid: 21.5, base: 21500 });
  });
});

describe('payslips', () => {
  const slip = (extra = {}) => e.savePayslip(db, { employee_id: monthly, month: '2026-06', ...extra }, TODAY);

  it('recalculates until paid, then posts the expense once', async () => {
    const id = await slip({ bonus: 1000, deduction: 500 });
    expect(await e.getPayslip(db, id)).toMatchObject({ base: 30000, net: 30500, paid_date: null });
    await mark(monthly, '2026-06-05', 'absent');
    expect(await slip({ deduction: 500 })).toBe(id);
    expect(await e.getPayslip(db, id)).toMatchObject({ base: 29000, bonus: 0, net: 28500 });
    expect(await db.all('SELECT * FROM ledger')).toEqual([]);
    await e.payPayslip(db, id, TODAY);
    expect(await db.all('SELECT category, amount FROM ledger')).toEqual([{ category: 'wages', amount: 28500 }]);
    await expect(e.payPayslip(db, id, TODAY)).rejects.toThrow('payslipPaid');
    await expect(slip()).rejects.toThrow('payslipPaid');
    await e.deletePayslip(db, id);
    expect(await db.all('SELECT * FROM ledger')).toEqual([]);
  });

  it('refuses impossible payslips', async () => {
    await expect(slip({ month: '2026-07' })).rejects.toThrow('dateInFuture');
    await expect(slip({ deduction: 30001 })).rejects.toThrow('deductionTooLarge');
  });

  it('keeps staff with a pay history', async () => {
    await slip();
    await expect(e.deleteEmployee(db, monthly)).rejects.toThrow('employeeHasPayslips');
    await e.deleteEmployee(db, daily);
    expect(await e.listEmployees(db)).toHaveLength(1);
  });
});

describe('tasks', () => {
  it('orders open tasks by date and finished ones last', async () => {
    await e.saveTask(db, { title: 'no date' });
    await e.saveTask(db, { title: 'late', due_date: '2026-07-02', employee_id: daily });
    const soon = await e.saveTask(db, { title: 'soon', due_date: '2026-07-01' });
    const titles = async () => (await e.listTasks(db)).map(t => t.title);
    expect(await titles()).toEqual(['soon', 'late', 'no date']);
    await e.setTaskDone(db, soon, TODAY);
    expect(await titles()).toEqual(['late', 'no date', 'soon']);
  });
});
