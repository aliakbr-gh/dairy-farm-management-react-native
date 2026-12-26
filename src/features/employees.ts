import type { Sql } from '../db/database';
import { daysBetween, daysInMonth, monthOf, monthRange } from '../utils/dates';
import { AppError } from '../utils/errors';
import { round2 } from '../utils/numbers';
import {
  nonNegative,
  optionalDate,
  optionalText,
  requireDate,
  requirePositive,
  requireRange,
  requireText,
} from '../utils/validate';
import { postToLedger } from './ledger';

export const WAGE_TYPES = ['monthly', 'daily'] as const;
export type WageType = (typeof WAGE_TYPES)[number];
export const ATTENDANCE_STATUSES = ['present', 'half', 'absent', 'leave'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface Employee {
  id: number;
  name: string;
  phone: string | null;
  role: string | null;
  wage_type: WageType;
  wage: number;
  join_date: string | null;
  active: 0 | 1;
}

export const listEmployees = (db: Sql, activeOnly = false) =>
  db.all<Employee>(
    `SELECT * FROM employees ${activeOnly ? 'WHERE active = 1' : ''}
     ORDER BY active DESC, name COLLATE NOCASE`,
  );

export async function saveEmployee(
  db: Sql,
  input: {
    name: string;
    phone?: string | null;
    role?: string | null;
    wage_type: WageType;
    wage: number | null;
    join_date?: string | null;
    active?: boolean;
  },
  id?: number,
): Promise<number> {
  const values = [
    requireText(input.name, 'name'),
    optionalText(input.phone),
    optionalText(input.role),
    input.wage_type,
    requirePositive(input.wage, 'wage'),
    optionalDate(input.join_date, 'join_date'),
    input.active === false ? 0 : 1,
  ];
  if (id) {
    await db.run(
      'UPDATE employees SET name=?, phone=?, role=?, wage_type=?, wage=?, join_date=?, active=? WHERE id=?',
      [...values, id],
    );
    return id;
  }
  return (
    await db.run(
      'INSERT INTO employees (name, phone, role, wage_type, wage, join_date, active) VALUES (?,?,?,?,?,?,?)',
      values,
    )
  ).insertId;
}

export function deleteEmployee(db: Sql, id: number) {
  return db.transaction(async tx => {
    if (await tx.get('SELECT 1 AS x FROM payslips WHERE employee_id = ?', [id])) {
      throw new AppError('employeeHasPayslips');
    }
    await tx.run('DELETE FROM employees WHERE id = ?', [id]);
  });
}

export interface AttendanceRow {
  employee_id: number;
  name: string;
  status: AttendanceStatus | null;
  hours: number | null;
}

export const attendanceSheet = (db: Sql, date: string) =>
  db.all<AttendanceRow>(
    `SELECT e.id AS employee_id, e.name, a.status, a.hours FROM employees e
     LEFT JOIN attendance a ON a.employee_id = e.id AND a.date = ?
     WHERE (e.active = 1 AND (e.join_date IS NULL OR e.join_date <= ?)) OR a.id IS NOT NULL
     ORDER BY e.name COLLATE NOCASE`,
    [date, date],
  );

export function saveAttendance(
  db: Sql,
  date: string,
  rows: { employee_id: number; status: AttendanceStatus | null; hours?: number | null }[],
  on: string,
) {
  return db.transaction(async tx => {
    if (requireDate(date) > on) {
      throw new AppError('dateInFuture');
    }
    for (const row of rows) {
      if (!row.status) {
        await tx.run('DELETE FROM attendance WHERE employee_id=? AND date=?', [row.employee_id, date]);
        continue;
      }
      const worked = row.status === 'present' || row.status === 'half';
      await tx.run(
        `INSERT INTO attendance (employee_id, date, status, hours) VALUES (?,?,?,?)
         ON CONFLICT (employee_id, date) DO UPDATE SET status=excluded.status, hours=excluded.hours`,
        [row.employee_id, date, row.status, worked ? requireRange(row.hours, 0, 24, 'hours') : null],
      );
    }
  });
}

export interface AttendanceSummary {
  present: number;
  half: number;
  absent: number;
  leave: number;
  hours: number;
}

export async function attendanceSummary(
  db: Sql,
  employeeId: number,
  month: string,
): Promise<AttendanceSummary> {
  const { from, to } = monthRange(month);
  const rows = await db.all<{ status: AttendanceStatus; n: number; hours: number | null }>(
    `SELECT status, COUNT(*) AS n, SUM(hours) AS hours FROM attendance
     WHERE employee_id = ? AND date BETWEEN ? AND ? GROUP BY status`,
    [employeeId, from, to],
  );
  const summary: AttendanceSummary = { present: 0, half: 0, absent: 0, leave: 0, hours: 0 };
  for (const row of rows) {
    summary[row.status] = row.n;
    summary.hours = round2(summary.hours + (row.hours ?? 0));
  }
  return summary;
}

/**
 * Monthly staff are paid for the month less absences; leave and unmarked days are paid, days before
 * joining are not. Daily staff are paid only for days marked as worked.
 */
export function calculateWage(
  employee: Pick<Employee, 'wage_type' | 'wage' | 'join_date'>,
  attendance: Pick<AttendanceSummary, 'present' | 'half' | 'absent'>,
  month: string,
): { daysPaid: number; base: number } {
  if (employee.wage_type === 'daily') {
    const daysPaid = attendance.present + attendance.half * 0.5;
    return { daysPaid, base: round2(daysPaid * employee.wage) };
  }
  const total = daysInMonth(month);
  const { from } = monthRange(month);
  const beforeJoining = employee.join_date
    ? Math.min(total, Math.max(0, daysBetween(from, employee.join_date)))
    : 0;
  const daysPaid = Math.max(0, total - beforeJoining - attendance.absent - attendance.half * 0.5);
  return { daysPaid, base: round2((employee.wage * daysPaid) / total) };
}

export interface Payslip {
  id: number;
  employee_id: number;
  name: string;
  role: string | null;
  month: string;
  days_paid: number;
  base: number;
  bonus: number;
  deduction: number;
  net: number;
  paid_date: string | null;
}

const SLIP_SELECT =
  'SELECT p.*, e.name, e.role FROM payslips p JOIN employees e ON e.id = p.employee_id';

export const listPayslips = (db: Sql, month: string) =>
  db.all<Payslip>(`${SLIP_SELECT} WHERE p.month = ? ORDER BY e.name COLLATE NOCASE`, [month]);

export const getPayslip = (db: Sql, id: number) =>
  db.get<Payslip>(`${SLIP_SELECT} WHERE p.id = ?`, [id]);

/** Creates the month's payslip, or works it out again while it is still unpaid. */
export function savePayslip(
  db: Sql,
  input: { employee_id: number; month: string; bonus?: number | null; deduction?: number | null },
  on: string,
): Promise<number> {
  return db.transaction(async tx => {
    if (input.month > monthOf(on)) {
      throw new AppError('dateInFuture');
    }
    const employee = await tx.get<Employee>('SELECT * FROM employees WHERE id = ?', [
      input.employee_id,
    ]);
    if (!employee) {
      throw new AppError('required', { field: 'employee' });
    }
    const existing = await tx.get<Payslip>(
      'SELECT * FROM payslips WHERE employee_id = ? AND month = ?',
      [employee.id, input.month],
    );
    if (existing?.paid_date) {
      throw new AppError('payslipPaid');
    }
    const summary = await attendanceSummary(tx, employee.id, input.month);
    const { daysPaid, base } = calculateWage(employee, summary, input.month);
    const bonus = nonNegative(input.bonus, 'bonus');
    const deduction = nonNegative(input.deduction, 'deduction');
    const net = round2(base + bonus - deduction);
    if (net < 0) {
      throw new AppError('deductionTooLarge');
    }
    const values = [daysPaid, base, bonus, deduction, net];
    if (existing) {
      await tx.run('UPDATE payslips SET days_paid=?, base=?, bonus=?, deduction=?, net=? WHERE id=?', [
        ...values,
        existing.id,
      ]);
      return existing.id;
    }
    return (
      await tx.run(
        `INSERT INTO payslips (days_paid, base, bonus, deduction, net, employee_id, month)
         VALUES (?,?,?,?,?,?,?)`,
        [...values, employee.id, input.month],
      )
    ).insertId;
  });
}

export function payPayslip(db: Sql, id: number, date: string) {
  return db.transaction(async tx => {
    const slip = await getPayslip(tx, id);
    if (!slip || slip.paid_date) {
      throw new AppError('payslipPaid');
    }
    await tx.run('UPDATE payslips SET paid_date = ? WHERE id = ?', [requireDate(date), id]);
    await postToLedger(tx, 'payslip', id, {
      date,
      kind: 'expense',
      category: 'wages',
      amount: slip.net,
      description: `${slip.name} ${slip.month}`,
    });
  });
}

/** Also removes the wage expense if it was paid. */
export const deletePayslip = (db: Sql, id: number) =>
  db.run('DELETE FROM payslips WHERE id = ?', [id]);

export interface Task {
  id: number;
  title: string;
  employee_id: number | null;
  employee_name: string | null;
  due_date: string | null;
  done_date: string | null;
  notes: string | null;
}

export const listTasks = (db: Sql) =>
  db.all<Task>(
    `SELECT t.*, e.name AS employee_name FROM tasks t LEFT JOIN employees e ON e.id = t.employee_id
     ORDER BY t.done_date IS NOT NULL, t.done_date DESC, t.due_date IS NULL, t.due_date, t.id`,
  );

export async function saveTask(
  db: Sql,
  input: Pick<Task, 'title'> & Partial<Pick<Task, 'employee_id' | 'due_date' | 'notes'>>,
  id?: number,
): Promise<number> {
  const values = [
    requireText(input.title, 'title'),
    input.employee_id ?? null,
    optionalDate(input.due_date, 'due_date'),
    optionalText(input.notes),
  ];
  if (id) {
    await db.run('UPDATE tasks SET title=?, employee_id=?, due_date=?, notes=? WHERE id=?', [
      ...values,
      id,
    ]);
    return id;
  }
  return (
    await db.run('INSERT INTO tasks (title, employee_id, due_date, notes) VALUES (?,?,?,?)', values)
  ).insertId;
}

export const setTaskDone = (db: Sql, id: number, date: string | null) =>
  db.run('UPDATE tasks SET done_date = ? WHERE id = ?', [date, id]);

export const deleteTask = (db: Sql, id: number) => db.run('DELETE FROM tasks WHERE id = ?', [id]);
