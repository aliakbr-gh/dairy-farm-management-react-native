import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp, useQuery } from '../app/AppContext';
import { useNav } from '../app/routes';
import { listMilkSales } from '../features/accounts';
import {
  cowPerformance,
  dailyMilk,
  milkSheet,
  milkTotal,
  saveMilkSheet,
  SESSIONS,
  type MilkSheetRow,
  type Session,
} from '../features/milk';
import { Button, IconButton } from '../ui/Button';
import { BarChart } from '../ui/Chart';
import { useAction, useFeedback } from '../ui/Feedback';
import { Chips, DateField, Input, MonthBar } from '../ui/Fields';
import { Plus } from '../ui/icons';
import { Badge, Card, Empty, List, Row, Screen, Section, Stats } from '../ui/Layout';
import { Txt } from '../ui/Text';
import { colors, space } from '../ui/theme';
import { monthOf, monthRange, today } from '../utils/dates';
import { parseNumber, round2 } from '../utils/numbers';
import { numberFrom } from './forms';
import { useLeaveGuard } from './FormScreen';

type MilkField = 'liters' | 'fat' | 'protein' | 'scc';
type Edits = Record<number, Partial<Record<MilkField, string>>>;

const defaultSession = (): Session => {
  const hour = new Date().getHours();
  return hour < 11 ? 'morning' : hour < 16 ? 'noon' : 'evening';
};

export function MilkEntryScreen() {
  const { db, t, f } = useApp();
  const { confirm } = useFeedback();
  const { run, busy } = useAction();
  const [date, setDate] = useState(today());
  const [session, setSession] = useState(defaultSession);
  const [all, setAll] = useState(false);
  const [quality, setQuality] = useState(false);
  const [edits, setEdits] = useState<Edits>({});
  const dirty = Object.keys(edits).length > 0;
  useLeaveGuard(dirty);
  const key = `${date} ${session}`;
  const { data } = useQuery(
    async q => ({ key, rows: await milkSheet(q, date, session, all) }),
    [date, session, all],
  );
  // Until the new sheet arrives, do not show the old session's figures under the new heading.
  const rows = data?.key === key ? data.rows : undefined;

  const valueOf = (row: MilkSheetRow, field: MilkField) =>
    edits[row.animal_id]?.[field] ?? (row[field] == null ? '' : String(row[field]));
  const edit = (id: number, field: MilkField, value: string) =>
    setEdits(old => ({ ...old, [id]: { ...old[id], [field]: value } }));
  const change = async (apply: () => void) => {
    if (
      !dirty ||
      (await confirm({ message: t('common.discardChanges'), action: t('common.discard'), danger: true }))
    ) {
      setEdits({});
      apply();
    }
  };
  const total = round2(
    (rows ?? []).reduce((sum, r) => sum + (parseNumber(valueOf(r, 'liters')) ?? 0), 0),
  );
  const save = () =>
    run(async () => {
      const entries = (rows ?? [])
        .filter(r => edits[r.animal_id])
        .map(r => ({
          animal_id: r.animal_id,
          liters: numberFrom(valueOf(r, 'liters'), 'liters'),
          fat: numberFrom(valueOf(r, 'fat'), 'fat'),
          protein: numberFrom(valueOf(r, 'protein'), 'protein'),
          scc: numberFrom(valueOf(r, 'scc'), 'scc'),
        }));
      await saveMilkSheet(db, date, session, entries, today());
      setEdits({});
    }, t('common.saved'));

  return (
    <Screen
      title={t('screens.milkEntry')}
      footer={
        <>
          <View style={styles.total}>
            <Txt v="small" color={colors.muted}>{t('common.total')}</Txt>
            <Txt v="heading">{f.number(total)} L</Txt>
          </View>
          <Button flex label={t('common.save')} onPress={save} busy={busy} disabled={!dirty} />
        </>
      }>
      <DateField required label={t('fields.date')} value={date}
        onChange={next => next && change(() => setDate(next))} />
      <Chips
        value={session}
        onChange={next => change(() => setSession(next))}
        options={SESSIONS.map(value => ({ value, label: t(`options.session.${value}`) }))}
      />
      <View style={styles.toggles}>
        <Button flex kind="secondary" label={t(all ? 'milk.showInMilk' : 'milk.showAll')}
          onPress={() => change(() => setAll(!all))} />
        <Button flex kind="secondary" label={t('milk.quality')} onPress={() => setQuality(!quality)} />
      </View>
      {rows?.length === 0 && <Empty text={t('milk.empty')} />}
      {rows?.map(row => (
        <Card key={row.animal_id}>
          <View style={styles.cow}>
            <View style={styles.fill}>
              <Txt v="strong">{row.name ? `${row.tag} · ${row.name}` : row.tag}</Txt>
              {row.previous != null && (
                <Txt v="small" color={colors.muted}>
                  {t('milk.previous', { liters: f.number(row.previous) })}
                </Txt>
              )}
            </View>
            <View style={styles.liters}>
              <Input numeric label={`${row.tag} ${t('fields.liters')}`} placeholder={t('fields.liters')}
                value={valueOf(row, 'liters')} onChange={v => edit(row.animal_id, 'liters', v)} />
            </View>
          </View>
          {row.withdrawalUntil && (
            <Badge tone="warn" label={t('milk.hold', { date: f.date(row.withdrawalUntil) })} />
          )}
          {quality && (
            <View style={styles.cow}>
              {(['fat', 'protein', 'scc'] as const).map(field => (
                <View key={field} style={styles.fill}>
                  <Input numeric label={`${row.tag} ${t(`fields.${field}`)}`}
                    placeholder={field === 'scc' ? 'SCC' : t(`fields.${field}`)}
                    value={valueOf(row, field)} onChange={v => edit(row.animal_id, field, v)} />
                </View>
              ))}
            </View>
          )}
        </Card>
      ))}
    </Screen>
  );
}

export function MilkReportScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const now = today();
  const [month, setMonth] = useState(monthOf(now));
  const { from, to } = monthRange(month);
  const { data } = useQuery(
    async db => ({
      days: await dailyMilk(db, from, to),
      cows: await cowPerformance(db, from, to),
      total: await milkTotal(db, from, to),
    }),
    [from, to],
  );
  const milked = data?.days.filter(d => d.liters > 0) ?? [];
  return (
    <Screen title={t('screens.milkReport')}>
      <MonthBar month={month} onChange={setMonth} />
      {data && milked.length === 0 && <Empty text={t('milk.noData')} />}
      {data && milked.length > 0 && (
        <>
          <Stats
            items={[
              { label: t('common.total'), value: `${f.number(data.total)} L`, tone: 'info' },
              { label: t('milk.average'), value: `${f.number(data.total / milked.length, 1)} L` },
            ]}
          />
          <Section title={t('milk.daily')}>
            <BarChart
              series={[{ label: t('modules.milk'), color: colors.info }]}
              bars={data.days.map(d => ({
                key: d.date,
                label: String(Number(d.date.slice(8))),
                values: [d.liters],
              }))}
            />
          </Section>
          <Section title={t('milk.perCow')}>
            {data.cows.map(c => (
              <Row
                key={c.animal_id}
                title={c.name ? `${c.tag} · ${c.name}` : c.tag}
                subtitle={[
                  t('milk.perDay', { liters: f.number(c.perDay) }),
                  c.fat != null || c.protein != null || c.scc != null
                    ? t('milk.qualityLine', {
                        fat: c.fat ?? '–',
                        protein: c.protein ?? '–',
                        scc: c.scc ?? '–',
                      })
                    : null,
                ].filter(Boolean).join(' · ')}
                value={`${f.number(c.liters)} L`}
                onPress={() => nav.navigate('Animal', { id: c.animal_id })}
              />
            ))}
          </Section>
        </>
      )}
    </Screen>
  );
}

export function MilkSalesScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const [month, setMonth] = useState(monthOf(today()));
  const { from, to } = monthRange(month);
  const { data } = useQuery(
    async db => ({
      sales: await listMilkSales(db, from, to),
      produced: await milkTotal(db, from, to),
    }),
    [from, to],
  );
  const sum = (field: 'liters' | 'amount') =>
    round2((data?.sales ?? []).reduce((total, s) => total + s[field], 0));
  return (
    <Screen
      fixed
      title={t('screens.milkSales')}
      actions={
        <IconButton icon={Plus} label={t('forms.milkSaleNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'milkSale' })} />
      }>
      <List
        data={data?.sales}
        keyOf={s => s.id}
        empty={t('milk.noSales')}
        header={
          <View style={styles.header}>
            <MonthBar month={month} onChange={setMonth} />
            <Stats
              items={[
                { label: t('milk.produced'), value: `${f.number(data?.produced ?? 0)} L` },
                { label: t('milk.sold'), value: `${f.number(sum('liters'))} L`, tone: 'info' },
                { label: t('fields.amount'), value: f.money(sum('amount')), tone: 'good' },
              ]}
            />
          </View>
        }
        render={s => (
          <Row
            title={s.contact_name ?? t('options.ledger.milk_sale')}
            subtitle={`${f.date(s.date)} · ${f.number(s.liters)} L × ${f.money(s.rate)}`}
            value={f.money(s.amount)}
            onPress={() => nav.navigate('Form', { form: 'milkSale', id: s.id })}
          />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  total: { justifyContent: 'center', minWidth: 90 },
  toggles: { flexDirection: 'row', gap: space.s },
  cow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  liters: { width: 110 },
  header: { gap: space.m, marginBottom: space.m },
});
