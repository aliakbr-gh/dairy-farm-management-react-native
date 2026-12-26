import React, { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { useApp, useQuery } from '../app/AppContext';
import { useNav, useParams } from '../app/routes';
import {
  createInvoice,
  deleteInvoice,
  deletePayment,
  getInvoice,
  listContacts,
  listInvoices,
  listLedger,
  monthlyTotals,
  profitAndLoss,
  type InvoiceDetail,
} from '../features/accounts';
import { Button, IconButton } from '../ui/Button';
import { BarChart } from '../ui/Chart';
import { useAction, useFeedback } from '../ui/Feedback';
import { DateField, MonthBar, SelectField, TextField } from '../ui/Fields';
import { Plus, Share as ShareIcon, Trash } from '../ui/icons';
import {
  Badge,
  Card,
  Empty,
  Facts,
  List,
  Note,
  Row,
  Screen,
  Section,
  Stats,
  type Tone,
} from '../ui/Layout';
import { Txt } from '../ui/Text';
import { colors, space } from '../ui/theme';
import { monthOf, monthRange, today } from '../utils/dates';
import { parseNumber, round2 } from '../utils/numbers';
import { numberFrom } from './forms';
import { useLeaveGuard } from './FormScreen';

export function LedgerScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const { toast } = useFeedback();
  const [month, setMonth] = useState(monthOf(today()));
  const { from, to } = monthRange(month);
  const { data } = useQuery(
    async db => ({ entries: await listLedger(db, from, to), pnl: await profitAndLoss(db, from, to) }),
    [from, to],
  );
  return (
    <Screen
      fixed
      title={t('screens.ledger')}
      actions={
        <IconButton icon={Plus} label={t('forms.entryNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'ledgerEntry' })} />
      }>
      <List
        data={data?.entries}
        keyOf={e => e.id}
        empty={t('accounts.empty')}
        header={
          <View style={styles.header}>
            <MonthBar month={month} onChange={setMonth} />
            <Stats
              items={[
                { label: t('options.kind.income'), value: f.money(data?.pnl.totalIncome ?? 0), tone: 'good' },
                { label: t('options.kind.expense'), value: f.money(data?.pnl.totalExpense ?? 0), tone: 'bad' },
              ]}
            />
          </View>
        }
        render={e => (
          <Row
            title={t(`options.ledger.${e.category}`)}
            subtitle={[f.date(e.date), e.description, e.ref_type && t('accounts.auto')]
              .filter(Boolean).join(' · ')}
            value={f.money(e.kind === 'income' ? e.amount : -e.amount)}
            valueColor={e.kind === 'income' ? colors.primary : colors.danger}
            onPress={() =>
              e.ref_type
                ? toast(t('accounts.fromSource'))
                : nav.navigate('Form', { form: 'ledgerEntry', id: e.id })
            }
          />
        )}
      />
    </Screen>
  );
}

export function ProfitLossScreen() {
  const { t, f, settings } = useApp();
  const [month, setMonth] = useState(monthOf(today()));
  const { from, to } = monthRange(month);
  const { data } = useQuery(
    async db => ({
      pnl: await profitAndLoss(db, from, to),
      months: await monthlyTotals(db, month, 6),
    }),
    [month],
  );
  const pnl = data?.pnl;
  const share = () => {
    if (pnl) {
      const lines = (list: typeof pnl.income) =>
        list.map(c => `  ${t(`options.ledger.${c.category}`)}: ${f.money(c.amount)}`);
      const message = [
        `${settings.farmName || t('appName')} · ${t('screens.pnl')} · ${f.month(month)}`,
        `${t('options.kind.income')}: ${f.money(pnl.totalIncome)}`,
        ...lines(pnl.income),
        `${t('options.kind.expense')}: ${f.money(pnl.totalExpense)}`,
        ...lines(pnl.expense),
        `${t(pnl.net < 0 ? 'accounts.loss' : 'accounts.net')}: ${f.money(Math.abs(pnl.net))}`,
      ].join('\n');
      Share.share({ message }).catch(() => undefined);
    }
  };
  return (
    <Screen
      title={t('screens.pnl')}
      actions={<IconButton icon={ShareIcon} label={t('common.share')} onPress={share} />}>
      <MonthBar month={month} onChange={setMonth} />
      {pnl && (
        <>
          <Card>
            <Txt color={colors.muted}>{t(pnl.net < 0 ? 'accounts.loss' : 'accounts.net')}</Txt>
            <Txt v="figure" color={pnl.net < 0 ? colors.danger : colors.primary}>
              {f.money(Math.abs(pnl.net))}
            </Txt>
          </Card>
          {(['income', 'expense'] as const).map(kind => (
            <Section key={kind} title={t(`options.kind.${kind}`)}>
              <Facts
                items={[
                  ...pnl[kind].map(
                    c => [t(`options.ledger.${c.category}`), f.money(c.amount)] as [string, string],
                  ),
                  [t('common.total'), f.money(kind === 'income' ? pnl.totalIncome : pnl.totalExpense)],
                ]}
              />
            </Section>
          ))}
          <Section title={t('accounts.sixMonths')}>
            <BarChart
              series={[
                { label: t('options.kind.income'), color: colors.primary },
                { label: t('options.kind.expense'), color: '#D9822B' },
              ]}
              bars={data.months.map(m => ({
                key: m.month,
                label: t(`months.${Number(m.month.slice(5))}`),
                values: [m.income, m.expense],
              }))}
            />
          </Section>
        </>
      )}
    </Screen>
  );
}

export function ContactsScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const { data } = useQuery(listContacts);
  return (
    <Screen
      fixed
      title={t('screens.contacts')}
      actions={
        <IconButton icon={Plus} label={t('forms.contactNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'contact' })} />
      }>
      <List
        data={data}
        keyOf={c => c.id}
        empty={t('accounts.noContacts')}
        render={c => (
          <Row
            title={c.name}
            subtitle={c.phone && f.ltr(c.phone)}
            badge={
              c.balance > 0 ? (
                <Badge tone="warn" label={t('accounts.owes', { amount: f.money(c.balance) })} />
              ) : undefined
            }
            onPress={() => nav.navigate('Form', { form: 'contact', id: c.id })}
          />
        )}
      />
    </Screen>
  );
}

const STATUS_TONE: Record<InvoiceDetail['status'], Tone> = {
  paid: 'good',
  partial: 'warn',
  unpaid: 'bad',
};

export function InvoicesScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const { data } = useQuery(db => listInvoices(db));
  const owed = round2((data ?? []).reduce((sum, i) => sum + i.balance, 0));
  return (
    <Screen
      fixed
      title={t('screens.invoices')}
      actions={
        <IconButton icon={Plus} label={t('forms.invoiceNew')} color={colors.primary}
          onPress={() => nav.navigate('InvoiceEdit')} />
      }>
      <List
        data={data}
        keyOf={i => i.id}
        empty={t('accounts.noInvoices')}
        header={
          <View style={styles.header}>
            <Stats items={[{ label: t('accounts.outstanding'), value: f.money(owed), tone: 'warn' }]} />
          </View>
        }
        render={i => (
          <Row
            title={i.contact_name}
            subtitle={`${i.number} · ${f.date(i.date)}`}
            badge={<Badge tone={STATUS_TONE[i.status]} label={t(`options.invoiceStatus.${i.status}`)} />}
            value={f.money(i.total)}
            onPress={() => nav.navigate('Invoice', { id: i.id })}
          />
        )}
      />
    </Screen>
  );
}

interface Line {
  key: number;
  description: string;
  quantity: string;
  rate: string;
}

export function InvoiceEditScreen() {
  const { db, t, f, settings } = useApp();
  const nav = useNav();
  const { run, busy } = useAction();
  const blank = (key: number): Line => ({
    key,
    description: key === 0 ? t('modules.milk') : '',
    quantity: '',
    rate: key === 0 ? settings.milkRate : '',
  });
  const [customer, setCustomer] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [due, setDue] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([blank(0)]);
  const [dirty, setDirty] = useState(false);
  const leave = useLeaveGuard(dirty);
  const { data: contacts } = useQuery(listContacts);
  const touch = <A extends unknown[]>(set: (...args: A) => void) => (...args: A) => {
    set(...args);
    setDirty(true);
  };
  const edit = (key: number, change: Partial<Line>) => {
    setLines(old => old.map(l => (l.key === key ? { ...l, ...change } : l)));
    setDirty(true);
  };
  const total = round2(
    lines.reduce(
      (sum, l) => sum + round2((parseNumber(l.quantity) ?? 0) * (parseNumber(l.rate) ?? 0)),
      0,
    ),
  );
  const save = async () => {
    const saved = await run(
      () =>
        createInvoice(db, {
          contact_id: customer,
          date,
          due_date: due,
          items: lines.map(l => ({
            description: l.description,
            quantity: numberFrom(l.quantity, 'quantity'),
            rate: numberFrom(l.rate, 'itemRate'),
          })),
        }),
      t('common.saved'),
    );
    if (saved) {
      leave();
    }
  };
  return (
    <Screen
      title={t('forms.invoiceNew')}
      footer={
        <>
          <View style={styles.total}>
            <Txt v="small" color={colors.muted}>{t('common.total')}</Txt>
            <Txt v="heading">{f.money(total)}</Txt>
          </View>
          <Button flex label={t('common.save')} onPress={save} busy={busy} />
        </>
      }>
      {contacts?.length === 0 && (
        <>
          <Note tone="warn" text={t('accounts.needContact')} />
          <Button kind="secondary" icon={Plus} label={t('forms.contactNew')}
            onPress={() => nav.navigate('Form', { form: 'contact' })} />
        </>
      )}
      <SelectField required label={t('fields.customer')} value={customer}
        options={(contacts ?? []).map(c => ({ value: c.id, label: c.name }))}
        onChange={touch(v => setCustomer(v as number))} />
      <DateField required label={t('fields.date')} value={date} onChange={touch(v => v && setDate(v))} />
      <DateField label={t('fields.due_date')} value={due} onChange={touch(setDue)} />
      <Section title={t('accounts.lines')}>
        {lines.map(line => (
          <Card key={line.key}>
            <TextField required label={t('fields.description')} value={line.description}
              onChange={v => edit(line.key, { description: v })} />
            <View style={styles.line}>
              <View style={styles.fill}>
                <TextField required numeric label={t('fields.quantity')} value={line.quantity}
                  onChange={v => edit(line.key, { quantity: v })} />
              </View>
              <View style={styles.fill}>
                <TextField required numeric label={t('fields.itemRate')} value={line.rate}
                  onChange={v => edit(line.key, { rate: v })} />
              </View>
              {lines.length > 1 && (
                <IconButton icon={Trash} label={t('common.delete')} color={colors.danger}
                  onPress={() => {
                    setLines(old => old.filter(l => l.key !== line.key));
                    setDirty(true);
                  }} />
              )}
            </View>
          </Card>
        ))}
        <Button kind="secondary" icon={Plus} label={t('accounts.addLine')}
          onPress={() => setLines(old => [...old, blank(Math.max(...old.map(l => l.key)) + 1)])} />
      </Section>
    </Screen>
  );
}

export function InvoiceScreen() {
  const { db, t, f, settings } = useApp();
  const nav = useNav();
  const { id } = useParams<'Invoice'>();
  const { confirm } = useFeedback();
  const { run } = useAction();
  const { data } = useQuery(q => getInvoice(q, id), [id]);
  if (!data) {
    return <Screen title="">{data === null && <Empty text={t('common.nothingFound')} />}</Screen>;
  }
  const facts: [string, string | null][] = [
    [t('fields.customer'), data.contact_name],
    [t('fields.date'), f.date(data.date)],
    [t('fields.due_date'), data.due_date && f.date(data.due_date)],
  ];
  const totals: [string, string][] = [
    [t('common.total'), f.money(data.total)],
    [t('accounts.paid'), f.money(data.paid)],
    [t('accounts.balance'), f.money(data.balance)],
  ];
  const share = () => {
    const line = ([label, value]: [string, string | null]) => value && `${label}: ${value}`;
    const message = [
      settings.farmName || t('appName'),
      `${t('screens.invoice')} ${data.number}`,
      ...facts.map(line),
      '',
      ...data.items.map(
        i => `${i.description}: ${f.number(i.quantity)} × ${f.money(i.rate)} = ${f.money(i.amount)}`,
      ),
      '',
      ...totals.map(line),
    ].filter(x => x !== null).join('\n');
    Share.share({ message }).catch(() => undefined);
  };
  const remove = async () => {
    const options = { message: t('accounts.deleteInvoice'), action: t('common.delete'), danger: true };
    if ((await confirm(options)) && (await run(() => deleteInvoice(db, id), t('common.deleted')))) {
      nav.goBack();
    }
  };
  const removePayment = async (paymentId: number) =>
    (await confirm({ message: t('common.deleteThis'), action: t('common.delete'), danger: true })) &&
    run(() => deletePayment(db, paymentId), t('common.deleted'));
  return (
    <Screen
      title={data.number}
      actions={
        <>
          <IconButton icon={ShareIcon} label={t('common.share')} onPress={share} />
          <IconButton icon={Trash} label={t('common.delete')} color={colors.danger} onPress={remove} />
        </>
      }>
      <View style={styles.badge}>
        <Badge tone={STATUS_TONE[data.status]} label={t(`options.invoiceStatus.${data.status}`)} />
      </View>
      <Facts items={facts} />
      <Section title={t('accounts.lines')}>
        {data.items.map((item, i) => (
          <Row key={i} title={item.description}
            subtitle={`${f.number(item.quantity)} × ${f.money(item.rate)}`}
            value={f.money(item.amount)} />
        ))}
      </Section>
      <Facts items={totals} />
      {data.balance > 0 && (
        <Button label={t('forms.payment')}
          onPress={() => nav.navigate('Form', { form: 'payment', invoiceId: id })} />
      )}
      <Section title={t('accounts.payments')}>
        {data.payments.length === 0 && <Txt color={colors.muted}>{t('accounts.noPayments')}</Txt>}
        {data.payments.map(p => (
          <Row key={p.id} title={f.date(p.date)} value={f.money(p.amount)}
            action={
              <IconButton icon={Trash} label={t('common.delete')} color={colors.muted}
                onPress={() => removePayment(p.id)} />
            } />
        ))}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { gap: space.m, marginBottom: space.m },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s },
  total: { justifyContent: 'center', minWidth: 110 },
  badge: { flexDirection: 'row' },
});
