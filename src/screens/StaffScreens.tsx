import React, { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { useApp, useQuery } from '../app/AppContext';
import { useNav, useParams } from '../app/routes';
import {
  attendanceSheet,
  attendanceSummary,
  ATTENDANCE_STATUSES,
  deletePayslip,
  getPayslip,
  listEmployees,
  listPayslips,
  listTasks,
  payPayslip,
  saveAttendance,
  setTaskDone,
  type AttendanceStatus,
} from '../features/employees';
import { Button, IconButton } from '../ui/Button';
import { useAction, useFeedback } from '../ui/Feedback';
import { Chips, DateField, Input, MonthBar } from '../ui/Fields';
import { Pencil, Plus, Share as ShareIcon, Trash } from '../ui/icons';
import { Badge, Card, Empty, Facts, List, Row, Screen } from '../ui/Layout';
import { Txt } from '../ui/Text';
import { colors, space } from '../ui/theme';
import { monthOf, today } from '../utils/dates';
import { CheckRow } from './HerdScreens';
import { numberFrom } from './forms';
import { useLeaveGuard } from './FormScreen';

export function EmployeesScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const { data } = useQuery(db => listEmployees(db));
  return (
    <Screen
      fixed
      title={t('screens.employeeList')}
      actions={
        <IconButton icon={Plus} label={t('forms.employeeNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'employee' })} />
      }>
      <List
        data={data}
        keyOf={e => e.id}
        empty={t('staff.empty')}
        render={e => (
          <Row
            title={e.name}
            subtitle={[
              e.role,
              t(e.wage_type === 'monthly' ? 'staff.perMonth' : 'staff.perDay', {
                amount: f.money(e.wage),
              }),
            ].filter(Boolean).join(' · ')}
            badge={e.active ? undefined : <Badge label={t('options.active.0')} />}
            onPress={() => nav.navigate('Form', { form: 'employee', id: e.id })}
          />
        )}
      />
    </Screen>
  );
}

type Marks = Record<number, { status?: AttendanceStatus; hours?: string }>;

export function AttendanceScreen() {
  const { db, t } = useApp();
  const { confirm } = useFeedback();
  const { run, busy } = useAction();
  const [date, setDate] = useState(today());
  const [marks, setMarks] = useState<Marks>({});
  const dirty = Object.keys(marks).length > 0;
  useLeaveGuard(dirty);
  const { data } = useQuery(async q => ({ date, rows: await attendanceSheet(q, date) }), [date]);
  const rows = data?.date === date ? data.rows : undefined;
  const mark = (id: number, change: Marks[number]) =>
    setMarks(old => ({ ...old, [id]: { ...old[id], ...change } }));
  const changeDate = async (next: string) => {
    const message = t('common.discardChanges');
    if (!dirty || (await confirm({ message, action: t('common.discard'), danger: true }))) {
      setMarks({});
      setDate(next);
    }
  };
  const save = () =>
    run(async () => {
      const changed = (rows ?? []).filter(r => marks[r.employee_id]);
      await saveAttendance(
        db,
        date,
        changed.map(r => ({
          employee_id: r.employee_id,
          status: marks[r.employee_id].status ?? r.status,
          hours: numberFrom(marks[r.employee_id].hours ?? r.hours, 'hours'),
        })),
        today(),
      );
      setMarks({});
    }, t('common.saved'));
  return (
    <Screen
      title={t('screens.attendance')}
      footer={
        <Button flex label={t('common.save')} onPress={save} busy={busy} disabled={!dirty} />
      }>
      <DateField required label={t('fields.date')} value={date} onChange={v => v && changeDate(v)} />
      {rows?.length === 0 && <Empty text={t('staff.empty')} />}
      {!!rows?.some(r => !r.status) && (
        <Button kind="secondary" label={t('staff.allPresent')}
          onPress={() =>
            rows
              .filter(r => !r.status && !marks[r.employee_id]?.status)
              .forEach(r => mark(r.employee_id, { status: 'present' }))
          } />
      )}
      {rows?.map(row => {
        const own = marks[row.employee_id];
        const status = own?.status ?? row.status;
        return (
          <Card key={row.employee_id}>
            <View style={styles.person}>
              <Txt v="strong" style={styles.fill}>{row.name}</Txt>
              {(status === 'present' || status === 'half') && (
                <View style={styles.hours}>
                  <Input numeric label={`${row.name} ${t('fields.hours')}`} placeholder={t('fields.hours')}
                    value={own?.hours ?? (row.hours == null ? '' : String(row.hours))}
                    onChange={hours => mark(row.employee_id, { hours })} />
                </View>
              )}
            </View>
            <Chips value={status} onChange={next => mark(row.employee_id, { status: next })}
              options={ATTENDANCE_STATUSES.map(value => ({
                value,
                label: t(`options.attendance.${value}`),
              }))} />
          </Card>
        );
      })}
    </Screen>
  );
}

export function PayrollScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const [month, setMonth] = useState(monthOf(today()));
  const { data } = useQuery(
    async db => {
      const slips = await listPayslips(db, month);
      const staff = await listEmployees(db);
      return staff
        .map(e => ({ employee: e, slip: slips.find(s => s.employee_id === e.id) }))
        .filter(x => x.employee.active || x.slip);
    },
    [month],
  );
  return (
    <Screen fixed title={t('screens.payroll')}>
      <List
        data={data}
        keyOf={x => x.employee.id}
        empty={t('staff.empty')}
        header={
          <View style={styles.header}>
            <MonthBar month={month} onChange={setMonth} />
          </View>
        }
        render={({ employee, slip }) => (
          <Row
            title={employee.name}
            subtitle={
              slip
                ? slip.paid_date
                  ? t('staff.paidOn', { date: f.date(slip.paid_date) })
                  : t('staff.unpaid')
                : employee.role
            }
            value={slip ? f.money(slip.net) : undefined}
            badge={slip ? undefined : <Badge tone="info" label={t('staff.prepare')} />}
            onPress={() =>
              slip
                ? nav.navigate('Payslip', { id: slip.id })
                : nav.navigate('Form', { form: 'payslip', employeeId: employee.id, month })
            }
          />
        )}
      />
    </Screen>
  );
}

export function PayslipScreen() {
  const { db, t, f, settings } = useApp();
  const nav = useNav();
  const { id } = useParams<'Payslip'>();
  const { confirm } = useFeedback();
  const { run, busy } = useAction();
  const { data } = useQuery(
    async q => {
      const slip = await getPayslip(q, id);
      return slip && { slip, attendance: await attendanceSummary(q, slip.employee_id, slip.month) };
    },
    [id],
  );
  if (!data) {
    return <Screen title="">{data === null && <Empty text={t('common.nothingFound')} />}</Screen>;
  }
  const { slip, attendance } = data;
  const facts: [string, string][] = [
    [t('fields.employee'), slip.name],
    ...ATTENDANCE_STATUSES.map(
      s => [t(`options.attendance.${s}`), String(attendance[s])] as [string, string],
    ),
    [t('fields.hours'), attendance.hours ? f.number(attendance.hours) : ''],
    [t('staff.daysPaid'), f.number(slip.days_paid)],
    [t('staff.base'), f.money(slip.base)],
    [t('fields.bonus'), f.money(slip.bonus)],
    [t('fields.deduction'), f.money(-slip.deduction)],
    [t('staff.net'), f.money(slip.net)],
  ];
  const share = () => {
    const message = [
      settings.farmName || t('appName'),
      `${t('screens.payslip')}: ${f.month(slip.month)}`,
      ...facts.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
      slip.paid_date ? t('staff.paidOn', { date: f.date(slip.paid_date) }) : t('staff.unpaid'),
    ].join('\n');
    Share.share({ message }).catch(() => undefined);
  };
  const pay = async () => {
    const message = t('staff.payConfirm', { amount: f.money(slip.net), name: slip.name });
    if (await confirm({ message })) {
      await run(() => payPayslip(db, id, today()), t('common.saved'));
    }
  };
  const remove = async () => {
    const options = { message: t('staff.deletePayslip'), action: t('common.delete'), danger: true };
    if ((await confirm(options)) && (await run(() => deletePayslip(db, id), t('common.deleted')))) {
      nav.goBack();
    }
  };
  return (
    <Screen
      title={`${t('screens.payslip')} · ${f.month(slip.month)}`}
      actions={
        <>
          <IconButton icon={ShareIcon} label={t('common.share')} onPress={share} />
          {!slip.paid_date && (
            <IconButton icon={Pencil} label={t('common.edit')}
              onPress={() =>
                nav.navigate('Form', { form: 'payslip', employeeId: slip.employee_id, month: slip.month })
              } />
          )}
          <IconButton icon={Trash} label={t('common.delete')} color={colors.danger} onPress={remove} />
        </>
      }>
      <Facts items={facts} />
      {slip.paid_date ? (
        <View style={styles.person}>
          <Badge tone="good" label={t('staff.paidOn', { date: f.date(slip.paid_date) })} />
        </View>
      ) : (
        <Button label={t('staff.pay')} onPress={pay} busy={busy} />
      )}
    </Screen>
  );
}

export function TasksScreen() {
  const { db, t, f } = useApp();
  const nav = useNav();
  const { run } = useAction();
  const now = today();
  const { data } = useQuery(listTasks);
  return (
    <Screen
      fixed
      title={t('screens.tasks')}
      actions={
        <IconButton icon={Plus} label={t('forms.taskNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'task' })} />
      }>
      <List
        data={data}
        keyOf={x => x.id}
        empty={t('staff.noTasks')}
        render={x => (
          <View style={styles.person}>
            <View style={styles.fill}>
              <CheckRow
                checked={!!x.done_date}
                title={x.title}
                subtitle={[
                  x.employee_name,
                  x.due_date && (x.done_date ? f.date(x.due_date) : f.due(x.due_date, now)),
                ].filter(Boolean).join(' · ')}
                onPress={() => run(() => setTaskDone(db, x.id, x.done_date ? null : now))}
              />
            </View>
            <IconButton icon={Pencil} label={`${t('common.edit')} ${x.title}`}
              onPress={() => nav.navigate('Form', { form: 'task', id: x.id })} />
          </View>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { marginBottom: space.m },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  hours: { width: 100 },
});
