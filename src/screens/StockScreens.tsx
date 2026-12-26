import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp, useQuery } from '../app/AppContext';
import { useNav, useParams } from '../app/routes';
import {
  deleteFeeding,
  deleteRation,
  feedReport,
  listFeedings,
  listRations,
  saveRation,
} from '../features/feeding';
import {
  deleteAsset,
  deleteMovement,
  deleteService,
  listAssets,
  listItems,
  listServices,
  stockLedger,
  STOCK_CATEGORIES,
  type StockCategory,
} from '../features/stock';
import { Button, IconButton } from '../ui/Button';
import { useAction, useFeedback } from '../ui/Feedback';
import { Chips, Input, MonthBar, SelectField, TextField } from '../ui/Fields';
import { Pencil, Plus, Trash } from '../ui/icons';
import { Badge, Card, Empty, Facts, List, Note, Row, Screen, Section, Stats } from '../ui/Layout';
import { Txt } from '../ui/Text';
import { colors, space } from '../ui/theme';
import { monthOf, monthRange, today } from '../utils/dates';
import { round2 } from '../utils/numbers';
import { numberFrom } from './forms';
import { useLeaveGuard } from './FormScreen';

/** Confirms, runs and reports a deletion. Resolves to whether it happened. */
function useDelete() {
  const { t } = useApp();
  const { confirm } = useFeedback();
  const { run } = useAction();
  return async (action: () => Promise<unknown>, message = t('common.deleteThis')) =>
    (await confirm({ message, action: t('common.delete'), danger: true })) &&
    run(action, t('common.deleted'));
}

export function StockItemsScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const [category, setCategory] = useState<StockCategory | 'all'>('all');
  const { data } = useQuery(db => listItems(db));
  const shown = data?.filter(i => category === 'all' || i.category === category);
  const value = round2((shown ?? []).reduce((sum, i) => sum + i.quantity * i.unit_cost, 0));
  return (
    <Screen
      fixed
      title={t('screens.stockItems')}
      actions={
        <IconButton icon={Plus} label={t('forms.itemNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'stockItem' })} />
      }>
      <List
        data={shown}
        keyOf={i => i.id}
        empty={t('stock.empty')}
        header={
          <View style={styles.header}>
            <Chips value={category} onChange={setCategory}
              options={(['all', ...STOCK_CATEGORIES] as const).map(c => ({
                value: c,
                label: c === 'all' ? t('common.all') : t(`options.stockCategory.${c}`),
              }))} />
            <Stats items={[{ label: t('stock.value'), value: f.money(value) }]} />
          </View>
        }
        render={i => (
          <Row
            title={i.name}
            subtitle={t(`options.stockCategory.${i.category}`)}
            badge={i.low ? <Badge tone="bad" label={t('stock.low')} /> : undefined}
            value={`${f.number(i.quantity)} ${t(`options.unit.${i.unit}`)}`}
            onPress={() => nav.navigate('StockItem', { id: i.id })}
          />
        )}
      />
    </Screen>
  );
}

export function StockItemScreen() {
  const { db, t, f } = useApp();
  const nav = useNav();
  const { id } = useParams<'StockItem'>();
  const remove = useDelete();
  const { data } = useQuery(
    async q => ({ item: (await listItems(q, id))[0], history: await stockLedger(q, id) }),
    [id],
  );
  if (!data?.item) {
    return <Screen title="">{data && <Empty text={t('common.nothingFound')} />}</Screen>;
  }
  const { item, history } = data;
  const unit = t(`options.unit.${item.unit}`);
  return (
    <Screen
      title={item.name}
      actions={
        <IconButton icon={Pencil} label={t('common.edit')}
          onPress={() => nav.navigate('Form', { form: 'stockItem', id })} />
      }>
      {item.low && <Note tone="bad" text={`${t('alerts.low_stock')}: ${f.number(item.quantity)} ${unit}`} />}
      <Facts
        items={[
          [t('stock.onHand'), `${f.number(item.quantity)} ${unit}`],
          [t('stock.averageCost'), item.unit_cost ? f.money(item.unit_cost) : null],
          [t('stock.value'), f.money(round2(item.quantity * item.unit_cost))],
          [t('fields.min_quantity'), item.min_quantity ? `${f.number(item.min_quantity)} ${unit}` : null],
          [t('fields.expiry_date'), item.expiry_date && f.date(item.expiry_date)],
          [t('fields.notes'), item.notes],
        ]}
      />
      <Button icon={Plus} label={t('forms.movement')}
        onPress={() => nav.navigate('Form', { form: 'stockMovement', itemId: id })} />
      <Section title={t('stock.history')}>
        {history.length === 0 && <Txt color={colors.muted}>{t('stock.noHistory')}</Txt>}
        {history.map(m => (
          <Row
            key={m.id}
            title={m.feeding_id ? t('modules.feeding') : t(`options.movement.${m.type}`)}
            subtitle={[
              f.date(m.date),
              t('stock.balance', { n: f.number(m.balance) }),
              m.notes,
            ].filter(Boolean).join(' · ')}
            value={f.number(m.quantity)}
            valueColor={m.quantity < 0 ? colors.danger : colors.primary}
            action={
              m.feeding_id ? undefined : (
                <IconButton icon={Trash} label={t('common.delete')} color={colors.muted}
                  onPress={() => remove(() => deleteMovement(db, m.id))} />
              )
            }
          />
        ))}
      </Section>
    </Screen>
  );
}

export function AssetsScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const now = today();
  const { data } = useQuery(listAssets);
  return (
    <Screen
      fixed
      title={t('screens.assets')}
      actions={
        <IconButton icon={Plus} label={t('forms.assetNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'asset' })} />
      }>
      <List
        data={data}
        keyOf={a => a.id}
        empty={t('stock.noAssets')}
        render={a => (
          <Row
            title={a.name}
            subtitle={a.next_service && `${t('stock.nextService')}: ${f.date(a.next_service)}`}
            badge={
              a.next_service && a.next_service < now ? (
                <Badge tone="bad" label={t('common.overdue')} />
              ) : undefined
            }
            onPress={() => nav.navigate('Asset', { id: a.id })}
          />
        )}
      />
    </Screen>
  );
}

export function AssetScreen() {
  const { db, t, f } = useApp();
  const nav = useNav();
  const { id } = useParams<'Asset'>();
  const remove = useDelete();
  const { data } = useQuery(
    async q => ({
      asset: (await listAssets(q)).find(a => a.id === id),
      services: await listServices(q, id),
    }),
    [id],
  );
  if (!data?.asset) {
    return <Screen title="">{data && <Empty text={t('common.nothingFound')} />}</Screen>;
  }
  const { asset, services } = data;
  return (
    <Screen
      title={asset.name}
      actions={
        <>
          <IconButton icon={Pencil} label={t('common.edit')}
            onPress={() => nav.navigate('Form', { form: 'asset', id })} />
          <IconButton icon={Trash} label={t('common.delete')} color={colors.danger}
            onPress={async () => {
              if (await remove(() => deleteAsset(db, id))) {
                nav.goBack();
              }
            }} />
        </>
      }>
      <Facts
        items={[
          [t('stock.nextService'), asset.next_service && f.date(asset.next_service)],
          [t('stock.lastService'), asset.last_service && f.date(asset.last_service)],
          [t('fields.price'), asset.price ? f.money(asset.price) : null],
          [t('fields.purchase_date'), asset.purchase_date && f.date(asset.purchase_date)],
          [t('fields.warranty_until'), asset.warranty_until && f.date(asset.warranty_until)],
          [t('fields.serial'), asset.serial],
          [t('fields.notes'), asset.notes],
        ]}
      />
      <Button icon={Plus} label={t('forms.service')}
        onPress={() => nav.navigate('Form', { form: 'assetService', assetId: id })} />
      <Section title={t('stock.services')}>
        {services.length === 0 && <Txt color={colors.muted}>{t('stock.noServices')}</Txt>}
        {services.map(s => (
          <Row
            key={s.id}
            title={f.date(s.date)}
            subtitle={s.notes}
            value={s.cost ? f.money(s.cost) : undefined}
            action={
              <IconButton icon={Trash} label={t('common.delete')} color={colors.muted}
                onPress={() => remove(() => deleteService(db, s.id))} />
            }
          />
        ))}
      </Section>
    </Screen>
  );
}

export function RationsScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const { data } = useQuery(listRations);
  return (
    <Screen
      fixed
      title={t('screens.rations')}
      actions={
        <IconButton icon={Plus} label={t('forms.rationNew')} color={colors.primary}
          onPress={() => nav.navigate('RationEdit', {})} />
      }>
      <List
        data={data}
        keyOf={r => r.id}
        empty={t('feeding.noRations')}
        render={r => (
          <Row
            title={r.name}
            subtitle={r.items
              .map(i => `${i.name} ${f.number(i.quantity, 3)} ${t(`options.unit.${i.unit}`)}`)
              .join(' · ')}
            value={t('feeding.perAnimal', { cost: f.money(r.costPerAnimal) })}
            onPress={() => nav.navigate('RationEdit', { id: r.id })}
          />
        )}
      />
    </Screen>
  );
}

interface Line {
  key: number;
  item_id: number | null;
  quantity: string;
}

export function RationEditScreen() {
  const { db, t } = useApp();
  const { id } = useParams<'RationEdit'>();
  const remove = useDelete();
  const { run, busy } = useAction();
  const [name, setName] = useState('');
  const [lines, setLines] = useState<Line[]>([{ key: 0, item_id: null, quantity: '' }]);
  const [dirty, setDirty] = useState(false);
  const leave = useLeaveGuard(dirty);
  const { data: items } = useQuery(q => listItems(q));

  useEffect(() => {
    if (id) {
      listRations(db).then(
        rations => {
          const ration = rations.find(r => r.id === id);
          if (ration) {
            setName(ration.name);
            setLines(
              ration.items.map((i, key) => ({ key, item_id: i.item_id, quantity: String(i.quantity) })),
            );
          }
        },
        () => undefined,
      );
    }
  }, [db, id]);

  const edit = (key: number, change: Partial<Line>) => {
    setLines(old => old.map(l => (l.key === key ? { ...l, ...change } : l)));
    setDirty(true);
  };
  const save = async () => {
    const saved = await run(
      () =>
        saveRation(
          db,
          {
            name,
            items: lines
              .filter(l => l.item_id)
              .map(l => ({ item_id: l.item_id!, quantity: numberFrom(l.quantity, 'quantity') })),
          },
          id,
        ),
      t('common.saved'),
    );
    if (saved) {
      leave();
    }
  };
  return (
    <Screen
      title={t(id ? 'forms.rationEdit' : 'forms.rationNew')}
      footer={
        <>
          {id && (
            <Button kind="dangerSoft" label={t('common.delete')}
              onPress={async () => (await remove(() => deleteRation(db, id))) && leave()} />
          )}
          <Button flex label={t('common.save')} onPress={save} busy={busy} />
        </>
      }>
      {items?.length === 0 && <Note tone="warn" text={t('feeding.needItems')} />}
      <TextField required label={t('fields.name')} value={name}
        onChange={v => {
          setName(v);
          setDirty(true);
        }} />
      <Section title={t('feeding.ingredients')}>
        {lines.map(line => {
          const unit = items?.find(i => i.id === line.item_id)?.unit;
          return (
            <Card key={line.key}>
              <SelectField label={t('fields.item')} required value={line.item_id}
                options={(items ?? []).map(i => ({ value: i.id, label: i.name }))}
                onChange={v => edit(line.key, { item_id: v as number })} />
              <View style={styles.line}>
                <View style={styles.fill}>
                  <Input numeric label={t('fields.quantity')} placeholder={t('fields.quantity')}
                    value={line.quantity} onChange={v => edit(line.key, { quantity: v })} />
                </View>
                {unit && <Txt>{t(`options.unit.${unit}`)}</Txt>}
                {lines.length > 1 && (
                  <IconButton icon={Trash} label={t('common.delete')} color={colors.danger}
                    onPress={() => {
                      setLines(old => old.filter(l => l.key !== line.key));
                      setDirty(true);
                    }} />
                )}
              </View>
            </Card>
          );
        })}
        <Button kind="secondary" icon={Plus} label={t('feeding.addIngredient')}
          onPress={() =>
            setLines(old => [
              ...old,
              { key: Math.max(...old.map(l => l.key)) + 1, item_id: null, quantity: '' },
            ])
          } />
      </Section>
    </Screen>
  );
}

export function FeedingsScreen() {
  const { db, t, f } = useApp();
  const nav = useNav();
  const remove = useDelete();
  const [month, setMonth] = useState(monthOf(today()));
  const { from, to } = monthRange(month);
  const { data } = useQuery(
    async q => ({
      report: await feedReport(q, from, to),
      log: await listFeedings(q, from, to),
      ready: (await listRations(q)).length > 0,
    }),
    [from, to],
  );
  return (
    <Screen title={t('screens.feedings')}>
      {data &&
        (data.ready ? (
          <Button icon={Plus} label={t('forms.feeding')}
            onPress={() => nav.navigate('Form', { form: 'feedShed' })} />
        ) : (
          <>
            <Note text={t('feeding.noRations')} />
            <Button icon={Plus} label={t('forms.rationNew')}
              onPress={() => nav.navigate('RationEdit', {})} />
          </>
        ))}
      <MonthBar month={month} onChange={setMonth} />
      {data && (
        <Stats
          items={[
            { label: t('feeding.cost'), value: f.money(data.report.cost) },
            { label: t('feeding.milk'), value: `${f.number(data.report.liters)} L` },
            {
              label: t('feeding.perLiter'),
              value: data.report.costPerLiter == null ? '–' : f.money(data.report.costPerLiter),
              tone: 'info',
            },
          ]}
        />
      )}
      {!!data?.report.sheds.length && (
        <Section title={t('feeding.byShed')}>
          <Facts
            items={data.report.sheds.map(s => [s.shed ?? t('herd.noShed'), f.money(s.cost)])}
          />
        </Section>
      )}
      <Section title={t('feeding.log')}>
        {data?.log.length === 0 && <Txt color={colors.muted}>{t('feeding.noFeedings')}</Txt>}
        {data?.log.map(x => (
          <Row
            key={x.id}
            title={[x.shed_name ?? t('herd.noShed'), x.ration_name].filter(Boolean).join(' · ')}
            subtitle={`${f.date(x.date)} · ${t('feeding.animals', { n: x.animal_count })}`}
            value={f.money(x.cost)}
            action={
              <IconButton icon={Trash} label={t('common.delete')} color={colors.muted}
                onPress={() => remove(() => deleteFeeding(db, x.id), t('feeding.deleteFeeding'))} />
            }
          />
        ))}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { gap: space.m, marginBottom: space.m },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});
