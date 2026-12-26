import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useApp, useQuery } from '../app/AppContext';
import { useNav, useParams } from '../app/routes';
import { pickTextFile } from '../backup/files';
import {
  ANIMAL_STATUSES,
  categoryOf,
  deleteAnimal,
  getAnimal,
  listAnimals,
  listMovements,
  listSheds,
  reactivateAnimal,
  SPECIES,
  transferAnimals,
  type AnimalStatus,
  type Species,
} from '../features/animals';
import {
  breedingAgenda,
  breedingState,
  deleteBreedingEvent,
  deleteProtocol,
  herdFemales,
  listBreedingEvents,
  listProtocolSteps,
  setStepDone,
} from '../features/breeding';
import { CSV_COLUMNS, CSV_TEMPLATE, importAnimals, type ImportResult } from '../features/csvImport';
import { listHealth, withdrawals } from '../features/health';
import { lactations } from '../features/milk';
import { Button, IconButton } from '../ui/Button';
import { useAction, useFeedback } from '../ui/Feedback';
import { Chips, Input, MonthBar, SelectField } from '../ui/Fields';
import { Check, Pencil, Plus, Trash } from '../ui/icons';
import { Badge, Card, Empty, Facts, List, Note, Row, Screen, Section } from '../ui/Layout';
import { Txt } from '../ui/Text';
import { colors, radius, space, TOUCH } from '../ui/theme';
import { monthOf, today } from '../utils/dates';

export function HerdScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AnimalStatus>('active');
  const [species, setSpecies] = useState<Species | 'all'>('all');
  const now = today();
  const { data } = useQuery(
    async db => {
      const [animals, females] = [
        await listAnimals(db, { search, status, species: species === 'all' ? null : species }),
        await herdFemales(db),
      ];
      const states = new Map(females.map(x => [x.id, x.state]));
      return animals.map(a => ({ ...a, state: states.get(a.id) }));
    },
    [search, status, species],
  );
  const filtered = !!search || status !== 'active' || species !== 'all';
  return (
    <Screen
      root
      fixed
      title={t('tabs.herd')}
      actions={
        <IconButton
          icon={Plus}
          label={t('forms.animalNew')}
          color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'animal' })}
        />
      }>
      <List
        data={data}
        keyOf={a => a.id}
        empty={t(filtered ? 'herd.noMatch' : 'herd.empty')}
        header={
          <View style={styles.filters}>
            <Input
              label={t('common.search')}
              placeholder={`${t('common.search')}: ${t('fields.tag')}`}
              value={search}
              onChange={setSearch}
            />
            <Chips
              value={species}
              onChange={setSpecies}
              options={(['all', ...SPECIES] as const).map(value => ({
                value,
                label: value === 'all' ? t('common.all') : t(`options.species.${value}`),
              }))}
            />
            <Chips
              value={status}
              onChange={setStatus}
              options={ANIMAL_STATUSES.map(value => ({ value, label: t(`options.status.${value}`) }))}
            />
            <Txt v="small" color={colors.muted}>
              {t('herd.count', { n: data?.length ?? 0 })}
            </Txt>
          </View>
        }
        render={a => (
          <Row
            title={a.name ? `${a.tag} · ${a.name}` : a.tag}
            subtitle={[
              t(`options.species.${a.species}`),
              t(`options.category.${categoryOf(a, !!a.state?.lactations, now)}`),
              a.birth_date && a.status === 'active' ? f.age(a.birth_date, now) : null,
              a.shed_name,
            ]
              .filter(Boolean)
              .join(' · ')}
            badge={
              a.state && a.state.status !== 'open' ? (
                <Badge
                  tone={a.state.status === 'pregnant' ? 'good' : 'info'}
                  label={t(`options.reproduction.${a.state.status}`)}
                />
              ) : undefined
            }
            onPress={() => nav.navigate('Animal', { id: a.id })}
          />
        )}
      />
    </Screen>
  );
}

export function AnimalScreen() {
  const { db, t, f } = useApp();
  const nav = useNav();
  const { id } = useParams<'Animal'>();
  const { confirm } = useFeedback();
  const { run, busy } = useAction();
  const now = today();
  const { data, failed } = useQuery(
    async q => {
      const animal = await getAnimal(q, id);
      if (!animal) {
        return null;
      }
      return {
        animal,
        events: await listBreedingEvents(q, id),
        steps: await listProtocolSteps(q, id),
        health: await listHealth(q, id),
        lactations: await lactations(q, id, now),
        moves: await listMovements(q, id),
        held: (await withdrawals(q, now)).get(id),
        calves: (await listAnimals(q)).filter(a => a.dam_id === id),
      };
    },
    [id, now],
  );
  if (!data) {
    return (
      <Screen title="">
        {(failed || data === null) && <Empty text={t('errors.animalNotFound')} />}
      </Screen>
    );
  }
  const { animal } = data;
  const active = animal.status === 'active';
  const female = animal.sex === 'female';
  const state = breedingState(animal.species, [...data.events].reverse());
  const ask = async (message: string, action: () => Promise<unknown>, done: string) =>
    (await confirm({ message, danger: true })) && run(action, done);
  const remove = async () => {
    const message = t('herd.deleteAnimal', { tag: animal.tag });
    if (await confirm({ message, danger: true, action: t('common.delete') })) {
      nav.goBack();
      await run(() => deleteAnimal(db, id), t('common.deleted'));
    }
  };
  const protocols = [...new Set(data.steps.map(s => s.protocol_id))];

  return (
    <Screen
      title={animal.name ? `${animal.tag} · ${animal.name}` : animal.tag}
      actions={
        <>
          <IconButton
            icon={Pencil}
            label={t('common.edit')}
            onPress={() => nav.navigate('Form', { form: 'animal', id })}
          />
          <IconButton icon={Trash} label={t('common.delete')} color={colors.danger} onPress={remove} />
        </>
      }>
      {data.held && <Note tone="warn" text={t('herd.holdMilk', { date: f.date(data.held) })} />}
      <View style={styles.badges}>
        <Badge label={t(`options.status.${animal.status}`)} tone={active ? 'good' : 'plain'} />
        {female && active && (
          <>
            <Badge label={t(`options.reproduction.${state.status}`)} tone="info" />
            {state.lactations > 0 && (
              <Badge label={t(state.lactating ? 'herd.inMilk' : 'herd.dry')} />
            )}
          </>
        )}
      </View>
      <Facts
        items={[
          [
            t('fields.type'),
            `${t(`options.species.${animal.species}`)} · ${t(`options.sex.${animal.sex}`)}`,
          ],
          [t('fields.breed'), animal.breed],
          [t('herd.age'), animal.birth_date && f.age(animal.birth_date, animal.status_date ?? now)],
          [t('fields.birth_date'), animal.birth_date && f.date(animal.birth_date)],
          [t('fields.shed'), animal.shed_name],
          [t('fields.dam'), animal.dam_tag],
          [t('fields.sire'), animal.sire],
          [t('herd.lastCalving'), state.lastCalving && f.date(state.lastCalving)],
          [
            t('herd.expectedCalving'),
            active && state.status === 'pregnant' && state.expectedCalving
              ? f.date(state.expectedCalving)
              : null,
          ],
          [t('fields.purchase_price'), animal.purchase_price && f.money(animal.purchase_price)],
          [t('fields.price'), animal.sale_price && f.money(animal.sale_price)],
          [t('fields.notes'), animal.notes],
        ].map(([label, value]) => [label as string, value ? String(value) : null])}
      />
      {active ? (
        <View style={styles.actions}>
          <Button flex kind="secondary" label={t('herd.sell')}
            onPress={() => nav.navigate('Form', { form: 'sellAnimal', animalId: id })} />
          <Button flex kind="secondary" label={t('herd.dead')}
            onPress={() => nav.navigate('Form', { form: 'animalDeath', animalId: id })} />
        </View>
      ) : (
        <Button kind="secondary" label={t('herd.reactivate')} busy={busy}
          onPress={() =>
            ask(t('herd.reactivateConfirm'), () => reactivateAnimal(db, id), t('common.saved'))
          } />
      )}

      {protocols.map(protocolId => {
        const steps = data.steps.filter(s => s.protocol_id === protocolId);
        return (
          <Section
            key={protocolId}
            title={t(`options.protocol.${steps[0].type}`)}
            action={
              <IconButton icon={Trash} label={t('herd.stopProtocol')} color={colors.danger}
                onPress={() =>
                  ask(t('common.deleteThis'), () => deleteProtocol(db, protocolId), t('common.deleted'))
                } />
            }>
            {steps.map(step => (
              <CheckRow
                key={step.id}
                checked={!!step.done_date}
                title={t(`options.step.${step.step}`)}
                subtitle={f.date(step.due_date)}
                onPress={() => run(() => setStepDone(db, step.id, step.done_date ? null : now))}
              />
            ))}
          </Section>
        );
      })}

      {female && (
        <Section title={t('herd.history')}>
          {active && (
            <View style={styles.actions}>
              <Button flex icon={Plus} label={t('herd.addEvent')}
                onPress={() => nav.navigate('Form', { form: 'breedingEvent', animalId: id })} />
              <Button flex kind="secondary" label={t('herd.startProtocol')}
                onPress={() => nav.navigate('Form', { form: 'protocol', animalId: id })} />
            </View>
          )}
          {data.events.length === 0 && <Txt color={colors.muted}>{t('herd.noHistory')}</Txt>}
          {data.events.map(e => (
            <Row
              key={e.id}
              title={t(`options.breeding.${e.type}`)}
              subtitle={[
                f.date(e.date),
                e.result && t(`options.result.${e.result}`),
                e.method && t(`options.method.${e.method}`),
                e.sire,
                e.notes,
              ].filter(Boolean).join(' · ')}
              value={e.cost ? f.money(e.cost) : undefined}
              action={
                <IconButton icon={Trash} label={t('common.delete')} color={colors.muted}
                  onPress={() =>
                    ask(t('common.deleteThis'), () => deleteBreedingEvent(db, e.id), t('common.deleted'))
                  } />
              }
            />
          ))}
        </Section>
      )}

      <Section title={t('herd.health')}>
        {active && (
          <Button kind="secondary" icon={Plus} label={t('herd.addHealth')}
            onPress={() => nav.navigate('Form', { form: 'healthRecord', animalId: id })} />
        )}
        {data.health.length === 0 && <Txt color={colors.muted}>{t('herd.noHealth')}</Txt>}
        {data.health.map(h => (
          <Row
            key={h.id}
            title={h.title}
            subtitle={[t(`options.health.${h.type}`), f.date(h.date), h.medicine]
              .filter(Boolean).join(' · ')}
            value={h.cost ? f.money(h.cost) : undefined}
            onPress={() => nav.navigate('Form', { form: 'healthRecord', id: h.id })}
          />
        ))}
      </Section>

      {data.lactations.length > 0 && (
        <Section title={t('herd.lactations')}>
          {data.lactations.map(l => (
            <Row
              key={l.number}
              title={t('herd.lactationNumber', { n: l.number })}
              subtitle={`${f.date(l.start)} · ${t('herd.lactationLine', {
                days: l.days,
                peak: f.number(l.peak),
              })}`}
              value={`${f.number(l.liters)} L`}
            />
          ))}
        </Section>
      )}
      {data.calves.length > 0 && (
        <Section title={t('herd.offspring')}>
          {data.calves.map(c => (
            <Row
              key={c.id}
              title={c.tag}
              subtitle={[t(`options.sex.${c.sex}`), c.birth_date && f.date(c.birth_date)]
                .filter(Boolean).join(' · ')}
              onPress={() => nav.push('Animal', { id: c.id })}
            />
          ))}
        </Section>
      )}
      {data.moves.length > 0 && (
        <Section title={t('herd.moves')}>
          <Card>
            {data.moves.map(m => (
              <Txt key={m.id} v="small">
                {f.date(m.date)}: {m.from_name ?? t('herd.noShed')} {'→'}{' '}
                {m.to_name ?? t('herd.noShed')}
              </Txt>
            ))}
          </Card>
        </Section>
      )}
    </Screen>
  );
}

export function CheckRow({
  checked,
  title,
  subtitle,
  onPress,
}: {
  checked: boolean;
  title: string;
  subtitle?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={title}
      onPress={onPress}
      style={styles.check}>
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked && <Check size={18} color={colors.onPrimary} />}
      </View>
      <View style={styles.fill}>
        <Txt v="strong" color={checked ? colors.muted : colors.text}>
          {title}
        </Txt>
        {!!subtitle && (
          <Txt v="small" color={colors.muted}>
            {subtitle}
          </Txt>
        )}
      </View>
    </Pressable>
  );
}

export function BreedingCalendarScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const now = today();
  const [month, setMonth] = useState(monthOf(now));
  const { data } = useQuery(db => breedingAgenda(db, now), [now]);
  // Late items belong to the current month: they still have to be done.
  const shown = data?.filter(
    i => monthOf(i.date) === month || (month === monthOf(now) && i.date < now),
  );
  return (
    <Screen fixed title={t('screens.calendar')}>
      <List
        data={shown}
        keyOf={i => `${i.kind}-${i.animalId}-${i.date}-${i.step}`}
        empty={t('calendar.empty')}
        header={
          <View style={styles.filters}>
            <MonthBar month={month} onChange={setMonth} />
            <Txt v="small" color={colors.muted}>
              {t('calendar.upcoming')}
            </Txt>
          </View>
        }
        render={i => (
          <Row
            title={`${f.date(i.date)} · ${i.tag}`}
            subtitle={
              i.step
                ? `${t(`options.protocol.${i.protocol}`)} · ${t(`options.step.${i.step}`)}`
                : t(`alerts.${i.kind}`)
            }
            badge={i.date < now ? <Badge tone="bad" label={t('common.overdue')} /> : undefined}
            onPress={() => nav.navigate('Animal', { id: i.animalId })}
          />
        )}
      />
    </Screen>
  );
}

export function HealthScreen() {
  const { t, f } = useApp();
  const nav = useNav();
  const { data } = useQuery(db => listHealth(db));
  return (
    <Screen
      fixed
      title={t('screens.health')}
      actions={
        <IconButton icon={Plus} label={t('forms.healthNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'healthRecord' })} />
      }>
      <List
        data={data}
        keyOf={h => h.id}
        empty={t('herd.noHealth')}
        render={h => (
          <Row
            title={`${h.tag} · ${h.title}`}
            subtitle={[
              t(`options.health.${h.type}`),
              f.date(h.date),
              h.next_due_date && `${t('fields.next_due_date')}: ${f.date(h.next_due_date)}`,
            ].filter(Boolean).join(' · ')}
            value={h.cost ? f.money(h.cost) : undefined}
            onPress={() => nav.navigate('Form', { form: 'healthRecord', id: h.id })}
          />
        )}
      />
    </Screen>
  );
}

export function ShedsScreen() {
  const { t } = useApp();
  const nav = useNav();
  const { data } = useQuery(listSheds);
  return (
    <Screen
      fixed
      title={t('screens.sheds')}
      actions={
        <IconButton icon={Plus} label={t('forms.shedNew')} color={colors.primary}
          onPress={() => nav.navigate('Form', { form: 'shed' })} />
      }>
      <List
        data={data}
        keyOf={s => s.id}
        empty={t('sheds.empty')}
        render={s => (
          <Row
            title={s.name}
            subtitle={
              s.capacity
                ? t('sheds.ofCapacity', { n: s.animals, capacity: s.capacity })
                : t('sheds.animals', { n: s.animals })
            }
            onPress={() => nav.navigate('Form', { form: 'shed', id: s.id })}
          />
        )}
      />
    </Screen>
  );
}

export function TransferScreen() {
  const { db, t } = useApp();
  const nav = useNav();
  const { run, busy } = useAction();
  const [target, setTarget] = useState<number | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const { data: sheds } = useQuery(listSheds);
  const { data: animals } = useQuery(q => listAnimals(q, { status: 'active' }));
  const movable = animals?.filter(a => a.shed_id !== target);
  const chosen = picked.filter(id => movable?.some(a => a.id === id));
  const toggle = (id: number) =>
    setPicked(old => (old.includes(id) ? old.filter(x => x !== id) : [...old, id]));
  const move = async () => {
    const done = t('transfer.moved', { n: chosen.length });
    if (await run(() => transferAnimals(db, chosen, target!, today()), done)) {
      nav.goBack();
    }
  };
  return (
    <Screen
      fixed
      title={t('screens.transfer')}
      footer={
        <Button flex label={t('transfer.move', { n: chosen.length })} busy={busy}
          disabled={!target || chosen.length === 0} onPress={move} />
      }>
      <List
        data={movable}
        keyOf={a => a.id}
        empty={t('common.nothingFound')}
        header={
          <View style={styles.filters}>
            {sheds?.length === 0 && <Note tone="warn" text={t('transfer.needShed')} />}
            <SelectField required label={t('transfer.moveTo')} value={target}
              onChange={v => setTarget(v as number)}
              options={(sheds ?? []).map(s => ({ value: s.id, label: s.name }))} />
            <Txt v="small" color={colors.muted}>{t('transfer.pick')}</Txt>
          </View>
        }
        render={a => (
          <CheckRow
            checked={picked.includes(a.id)}
            title={a.name ? `${a.tag} · ${a.name}` : a.tag}
            subtitle={a.shed_name ?? t('herd.noShed')}
            onPress={() => toggle(a.id)}
          />
        )}
      />
    </Screen>
  );
}

export function ImportAnimalsScreen() {
  const { db, t, f } = useApp();
  const { run, busy } = useAction();
  const [result, setResult] = useState<ImportResult>();
  const choose = () =>
    run(async () => {
      const csv = await pickTextFile();
      if (csv != null) {
        setResult(await importAnimals(db, csv, today()));
      }
    });
  return (
    <Screen title={t('screens.importAnimals')}>
      <Txt>{t('import.help')}</Txt>
      <Card>
        <Txt v="small" style={styles.code}>{CSV_COLUMNS.join(', ')}</Txt>
        <Txt v="small" color={colors.muted}>{t('import.example')}</Txt>
        <Txt v="small" style={styles.code}>{CSV_TEMPLATE.split('\n')[1]}</Txt>
      </Card>
      <Txt v="small" color={colors.muted}>{t('import.rules')}</Txt>
      <Button label={t('import.choose')} onPress={choose} busy={busy} />
      {result && (
        <Card>
          <Txt v="strong" color={colors.primary}>{t('import.result', { n: result.imported })}</Txt>
          {result.errors.length > 0 && (
            <Txt v="strong" color={colors.danger}>
              {t('import.problems', { n: result.errors.length })}
            </Txt>
          )}
          {result.errors.slice(0, 50).map(e => (
            <Txt key={e.row} v="small">
              {t('import.row', { n: e.row, problem: f.error(e.error) })}
            </Txt>
          ))}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  filters: { gap: space.m, marginBottom: space.m },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  actions: { flexDirection: 'row', gap: space.s },
  code: { writingDirection: 'ltr', textAlign: 'left' },
  check: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    backgroundColor: colors.surface,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.border,
  },
  box: {
    width: TOUCH / 2,
    height: TOUCH / 2,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
