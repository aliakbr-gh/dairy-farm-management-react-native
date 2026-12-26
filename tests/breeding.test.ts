import type { Database } from '../src/db/database';
import { listAnimals, saveAnimal, sellAnimal } from '../src/features/animals';
import * as b from '../src/features/breeding';
import * as h from '../src/features/health';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-06-15';
let db: Database;
let cow: number;
const record = (type: b.BreedingType, date: string, extra: Partial<b.BreedingInput> = {}) =>
  b.recordBreeding(db, { animal_id: cow, type, date, ...extra }, TODAY);
const state = async () => (await b.herdFemales(db)).find(f => f.id === cow)!.state;
const agenda = async (on = TODAY) => (await b.breedingAgenda(db, on)).map(i => [i.kind, i.date]);

beforeEach(async () => {
  db = await createTestDb();
  cow = await saveAnimal(db, { tag: 'C1', species: 'cow', sex: 'female', birth_date: '2022-01-01' }, TODAY);
});

describe('breeding state', () => {
  it('follows a full cycle', async () => {
    await record('insemination', '2025-01-01', { sire: 'HF-9' });
    expect(await state()).toMatchObject({ status: 'inseminated', expectedCalving: '2025-10-11' });
    await record('pregnancy_check', '2025-02-15', { result: 'pregnant' });
    expect(await state()).toMatchObject({ status: 'pregnant', lactating: false });
    await record('calving', '2025-10-10', { calves: [{ tag: 'K1', sex: 'female' }, { tag: 'K2', sex: 'male' }] });
    expect(await state()).toMatchObject({
      status: 'open', lactating: true, lactations: 1, lastCalving: '2025-10-10', expectedCalving: null,
    });
    expect((await listAnimals(db, { search: 'K' }))).toMatchObject([
      { tag: 'K1', dam_tag: 'C1', sire: 'HF-9', birth_date: '2025-10-10' },
      { tag: 'K2', sex: 'male' },
    ]);
    await record('dry_off', '2026-06-01');
    expect(await state()).toMatchObject({ lactating: false });
  });

  it('does not depend on the order of entry', async () => {
    await record('calving', '2026-01-01');
    await record('insemination', '2025-03-20');
    expect(await state()).toMatchObject({ status: 'open', lactating: true });
  });

  it('reads a later heat as a failed insemination, but not one on the same day', async () => {
    await record('insemination', '2026-05-01');
    await record('heat', '2026-05-01');
    expect((await state()).status).toBe('inseminated');
    await record('heat', '2026-05-22');
    expect((await state()).status).toBe('open');
  });

  it('uses the gestation of the species', () => {
    const event = { type: 'insemination', date: '2026-01-01', result: null, sire: null } as const;
    expect(b.breedingState('buffalo', [event]).expectedCalving).toBe('2026-11-07');
    expect(b.breedingState('goat', [event]).expectedCalving).toBe('2026-05-31');
  });
});

describe('recording', () => {
  it('refuses what cannot be true', async () => {
    const bull = await saveAnimal(db, { tag: 'B', species: 'cow', sex: 'male' }, TODAY);
    await expect(b.recordBreeding(db, { animal_id: bull, type: 'heat', date: TODAY }, TODAY)).rejects.toThrow('femaleOnly');
    await expect(record('heat', '2026-06-16')).rejects.toThrow('dateInFuture');
    await expect(record('heat', '2021-01-01')).rejects.toThrow('beforeBirth');
    await expect(record('dry_off', TODAY)).rejects.toThrow('notLactating');
    await expect(record('pregnancy_check', TODAY)).rejects.toThrow('required');
  });

  it('saves neither calving nor calves when a calf tag is taken', async () => {
    await expect(
      record('calving', TODAY, { calves: [{ tag: 'NEW', sex: 'male' }, { tag: 'C1', sex: 'male' }] }),
    ).rejects.toThrow('tagTaken');
    expect(await b.listBreedingEvents(db, cow)).toEqual([]);
    expect(await listAnimals(db)).toHaveLength(1);
  });

  it('posts the cost and removes it with the event', async () => {
    const id = await record('insemination', TODAY, { cost: 1500 });
    expect(await db.all('SELECT category, amount FROM ledger')).toEqual([{ category: 'breeding', amount: 1500 }]);
    await b.deleteBreedingEvent(db, id);
    expect(await db.all('SELECT * FROM ledger')).toEqual([]);
  });
});

describe('agenda', () => {
  it('expects the next heat and rolls a missed one forward', async () => {
    await record('heat', '2026-06-01');
    expect(await agenda()).toEqual([['heat', '2026-06-22']]);
    expect(await agenda('2026-06-25')).toEqual([['heat', '2026-06-22']]);
    expect(await agenda('2026-06-26')).toEqual([['heat', '2026-07-13']]);
  });

  it('asks for a pregnancy check until one is recorded', async () => {
    await record('insemination', '2026-04-01');
    expect(await agenda()).toEqual([['pregnancy_check', '2026-05-16']]);
    await record('pregnancy_check', '2026-05-20', { result: 'pregnant' });
    expect(await agenda()).toEqual([['calving', '2027-01-09']]);
  });

  it('adds dry-off for a pregnant animal in milk', async () => {
    await record('calving', '2025-12-01');
    await record('insemination', '2026-03-01');
    await record('pregnancy_check', '2026-04-20', { result: 'pregnant' });
    expect(await agenda()).toEqual([['dry_off', '2026-10-10'], ['calving', '2026-12-09']]);
  });

  it('ignores animals that left the farm', async () => {
    await record('insemination', '2026-06-01');
    await b.startProtocol(db, cow, 'cidr', TODAY);
    await sellAnimal(db, cow, TODAY, 1, TODAY);
    expect(await agenda()).toEqual([]);
  });
});

describe('protocols', () => {
  it('schedules steps and drops the finished ones', async () => {
    await b.startProtocol(db, cow, 'double_ovsynch', '2026-06-15');
    const steps = await b.listProtocolSteps(db, cow);
    expect(steps.map(s => [s.step, s.due_date])).toEqual([
      ['gnrh', '2026-06-15'], ['pgf', '2026-06-22'], ['gnrh', '2026-06-25'], ['gnrh', '2026-07-02'],
      ['pgf', '2026-07-09'], ['gnrh', '2026-07-11'], ['ai', '2026-07-12'],
    ]);
    await b.setStepDone(db, steps[0].id, TODAY);
    expect(await b.breedingAgenda(db, TODAY)).toHaveLength(6);
    await expect(b.startProtocol(db, cow, 'cidr', TODAY)).rejects.toThrow('protocolRunning');
    await b.deleteProtocol(db, steps[0].protocol_id);
    expect(await b.listProtocolSteps(db, cow)).toEqual([]);
  });

  it('refuses a pregnant animal', async () => {
    await record('insemination', '2026-04-01');
    await record('pregnancy_check', '2026-05-20', { result: 'pregnant' });
    await expect(b.startProtocol(db, cow, 'ovsynch', TODAY)).rejects.toThrow('animalPregnant');
  });
});

describe('health', () => {
  const vaccine = { type: 'vaccination', title: 'FMD', date: '2026-01-01', next_due_date: '2026-06-20' } as const;

  it('reminds until the next dose is recorded', async () => {
    await h.saveHealth(db, { animal_id: cow, ...vaccine }, TODAY);
    expect(await h.dueHealth(db, '2026-06-19')).toEqual([]);
    expect(await h.dueHealth(db, '2026-06-20')).toMatchObject([{ tag: 'C1', title: 'FMD' }]);
    await h.saveHealth(db, { animal_id: cow, type: 'vaccination', title: 'fmd', date: TODAY }, TODAY);
    expect(await h.dueHealth(db, '2026-12-31')).toEqual([]);
  });

  it('knows which milk to hold back', async () => {
    await h.saveHealth(db, { animal_id: cow, type: 'treatment', title: 'Mastitis', date: '2026-06-10', withdrawal_until: '2026-06-15' }, TODAY);
    expect(await h.withdrawals(db, '2026-06-15')).toEqual(new Map([[cow, '2026-06-15']]));
    expect((await h.withdrawals(db, '2026-06-16')).size).toBe(0);
    expect((await h.withdrawals(db, '2026-06-09')).size).toBe(0);
  });

  it('keeps the ledger in step when edited and deleted', async () => {
    const input = { animal_id: cow, type: 'illness', title: 'Fever', date: TODAY } as const;
    const id = await h.saveHealth(db, { ...input, cost: 500 }, TODAY);
    await h.saveHealth(db, { ...input, cost: 0 }, TODAY, id);
    expect(await db.all('SELECT * FROM ledger')).toEqual([]);
    await h.saveHealth(db, { ...input, cost: 700 }, TODAY, id);
    await h.deleteHealth(db, id);
    expect(await db.all('SELECT * FROM ledger')).toEqual([]);
  });

  it('refuses follow-up dates before the record', async () => {
    await expect(
      h.saveHealth(db, { animal_id: cow, ...vaccine, next_due_date: '2025-12-31' }, TODAY),
    ).rejects.toThrow('dateBeforeRecord');
  });
});
