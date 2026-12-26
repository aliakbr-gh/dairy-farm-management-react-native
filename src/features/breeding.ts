import type { Sql } from '../db/database';
import { addDays, daysBetween } from '../utils/dates';
import { AppError } from '../utils/errors';
import { nonNegative, optionalText, requireDate } from '../utils/validate';
import { requireActiveAnimal, saveAnimal, type Sex, type Species } from './animals';
import { postToLedger } from './ledger';

export const BREEDING_TYPES = [
  'heat',
  'insemination',
  'pregnancy_check',
  'calving',
  'dry_off',
  'abortion',
] as const;
export type BreedingType = (typeof BREEDING_TYPES)[number];

export const GESTATION_DAYS: Record<Species, number> = { cow: 283, buffalo: 310, goat: 150 };
export const HEAT_CYCLE_DAYS = 21;
export const PREGNANCY_CHECK_DAYS = 45;
export const DRY_OFF_BEFORE_CALVING_DAYS = 60;

export interface BreedingEvent {
  id: number;
  animal_id: number;
  type: BreedingType;
  date: string;
  method: 'ai' | 'natural' | null;
  result: 'pregnant' | 'open' | null;
  sire: string | null;
  technician: string | null;
  cost: number;
  notes: string | null;
}

export interface BreedingState {
  status: 'open' | 'inseminated' | 'pregnant';
  lactating: boolean;
  lactations: number;
  lastHeat: string | null;
  inseminatedOn: string | null;
  sire: string | null;
  lastCalving: string | null;
  expectedCalving: string | null;
}

/** Replays an animal's events, oldest first, to find where it stands now. */
export function breedingState(
  species: Species,
  events: Pick<BreedingEvent, 'type' | 'date' | 'result' | 'sire'>[],
): BreedingState {
  const state: BreedingState = {
    status: 'open',
    lactating: false,
    lactations: 0,
    lastHeat: null,
    inseminatedOn: null,
    sire: null,
    lastCalving: null,
    expectedCalving: null,
  };
  const clearService = () => {
    state.status = 'open';
    state.inseminatedOn = null;
    state.sire = null;
  };
  for (const event of events) {
    switch (event.type) {
      case 'heat':
        // A heat noted days after insemination means it did not take.
        if (
          state.status === 'inseminated' &&
          daysBetween(state.inseminatedOn!, event.date) > 3
        ) {
          clearService();
        }
        state.lastHeat = event.date;
        break;
      case 'insemination':
        state.status = 'inseminated';
        state.inseminatedOn = event.date;
        state.sire = event.sire;
        break;
      case 'pregnancy_check':
        if (event.result === 'pregnant') {
          state.status = 'pregnant';
        } else {
          clearService();
        }
        break;
      case 'calving':
        clearService();
        state.lactating = true;
        state.lactations++;
        state.lastCalving = event.date;
        state.lastHeat = null;
        break;
      case 'abortion':
        clearService();
        state.lastHeat = null;
        break;
      case 'dry_off':
        state.lactating = false;
        break;
    }
  }
  if (state.inseminatedOn) {
    state.expectedCalving = addDays(state.inseminatedOn, GESTATION_DAYS[species]);
  }
  return state;
}

export const listBreedingEvents = (db: Sql, animalId: number) =>
  db.all<BreedingEvent>(
    'SELECT * FROM breeding_events WHERE animal_id = ? ORDER BY date DESC, id DESC',
    [animalId],
  );

export interface HerdFemale {
  id: number;
  tag: string;
  name: string | null;
  species: Species;
  shed_id: number | null;
  state: BreedingState;
}

/** Breeding state of every active female, read with two queries however large the herd is. */
export async function herdFemales(db: Sql): Promise<HerdFemale[]> {
  const animals = await db.all<Omit<HerdFemale, 'state'>>(
    `SELECT id, tag, name, species, shed_id FROM animals
     WHERE status = 'active' AND sex = 'female' ORDER BY LENGTH(tag), tag`,
  );
  const events = await db.all<BreedingEvent>('SELECT * FROM breeding_events ORDER BY date, id');
  const byAnimal = new Map<number, BreedingEvent[]>();
  for (const event of events) {
    const list = byAnimal.get(event.animal_id);
    list ? list.push(event) : byAnimal.set(event.animal_id, [event]);
  }
  return animals.map(a => ({ ...a, state: breedingState(a.species, byAnimal.get(a.id) ?? []) }));
}

export interface BreedingInput {
  animal_id: number;
  type: BreedingType;
  date: string;
  method?: 'ai' | 'natural' | null;
  result?: 'pregnant' | 'open' | null;
  sire?: string | null;
  technician?: string | null;
  cost?: number | null;
  notes?: string | null;
  /** Calving only: calves born alive, each added to the herd. */
  calves?: { tag: string; sex: Sex }[];
}

export function recordBreeding(db: Sql, input: BreedingInput, on: string): Promise<number> {
  return db.transaction(async tx => {
    const animal = await requireActiveAnimal(tx, input.animal_id);
    const date = requireDate(input.date);
    if (animal.sex !== 'female') {
      throw new AppError('femaleOnly');
    }
    if (date > on) {
      throw new AppError('dateInFuture');
    }
    if (animal.birth_date && date < animal.birth_date) {
      throw new AppError('beforeBirth');
    }
    if (input.type === 'pregnancy_check' && !input.result) {
      throw new AppError('required', { field: 'result' });
    }
    const before = (await listBreedingEvents(tx, animal.id)).reverse().filter(e => e.date <= date);
    const state = breedingState(animal.species, before);
    if (input.type === 'dry_off' && !state.lactating) {
      throw new AppError('notLactating');
    }
    const cost = nonNegative(input.cost, 'cost');
    const served = input.type === 'insemination';
    const { insertId } = await tx.run(
      `INSERT INTO breeding_events (animal_id, type, date, method, result, sire, technician, cost, notes)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        animal.id,
        input.type,
        date,
        served ? input.method ?? 'ai' : null,
        input.type === 'pregnancy_check' ? input.result! : null,
        served ? optionalText(input.sire) : null,
        optionalText(input.technician),
        cost,
        optionalText(input.notes),
      ],
    );
    await postToLedger(tx, 'breeding', insertId, {
      date,
      kind: 'expense',
      category: 'breeding',
      amount: cost,
      description: animal.tag,
    });
    if (input.type === 'calving') {
      for (const calf of input.calves ?? []) {
        await saveAnimal(
          tx,
          {
            tag: calf.tag,
            sex: calf.sex,
            species: animal.species,
            breed: animal.breed,
            birth_date: date,
            sire: state.sire,
            dam_id: animal.id,
            shed_id: animal.shed_id,
          },
          on,
        );
      }
    }
    return insertId;
  });
}

/** Calves already added to the herd stay. */
export const deleteBreedingEvent = (db: Sql, id: number) =>
  db.run('DELETE FROM breeding_events WHERE id = ?', [id]);

/** Common published timings, used as reminders. A vet decides whether and how to treat. */
export const PROTOCOLS = {
  ovsynch: [
    [0, 'gnrh'],
    [7, 'pgf'],
    [9, 'gnrh'],
    [10, 'ai'],
  ],
  double_ovsynch: [
    [0, 'gnrh'],
    [7, 'pgf'],
    [10, 'gnrh'],
    [17, 'gnrh'],
    [24, 'pgf'],
    [26, 'gnrh'],
    [27, 'ai'],
  ],
  cidr: [
    [0, 'cidr_in'],
    [7, 'cidr_out'],
    [9, 'gnrh'],
    [10, 'ai'],
  ],
} as const;
export type ProtocolType = keyof typeof PROTOCOLS;
export const PROTOCOL_TYPES = Object.keys(PROTOCOLS) as ProtocolType[];

export interface ProtocolStep {
  id: number;
  protocol_id: number;
  type: ProtocolType;
  animal_id: number;
  tag: string;
  step: string;
  day: number;
  due_date: string;
  done_date: string | null;
}

export function startProtocol(db: Sql, animalId: number, type: ProtocolType, start: string) {
  return db.transaction(async tx => {
    const animal = await requireActiveAnimal(tx, animalId);
    requireDate(start);
    if (animal.sex !== 'female') {
      throw new AppError('femaleOnly');
    }
    const events = (await listBreedingEvents(tx, animalId)).reverse();
    // Prostaglandin ends a pregnancy, so never schedule it for a pregnant animal.
    if (breedingState(animal.species, events).status === 'pregnant') {
      throw new AppError('animalPregnant');
    }
    const running = await tx.get(
      `SELECT 1 AS x FROM protocols p JOIN protocol_steps s ON s.protocol_id = p.id
       WHERE p.animal_id = ? AND s.done_date IS NULL`,
      [animalId],
    );
    if (running) {
      throw new AppError('protocolRunning');
    }
    const { insertId } = await tx.run(
      'INSERT INTO protocols (animal_id, type, start_date) VALUES (?,?,?)',
      [animalId, type, start],
    );
    for (const [day, step] of PROTOCOLS[type]) {
      await tx.run(
        'INSERT INTO protocol_steps (protocol_id, step, day, due_date) VALUES (?,?,?,?)',
        [insertId, step, day, addDays(start, day)],
      );
    }
    return insertId;
  });
}

const STEP_SELECT = `SELECT s.*, p.type, p.animal_id, a.tag FROM protocol_steps s
  JOIN protocols p ON p.id = s.protocol_id JOIN animals a ON a.id = p.animal_id`;

export const listProtocolSteps = (db: Sql, animalId: number) =>
  db.all<ProtocolStep>(`${STEP_SELECT} WHERE p.animal_id = ? ORDER BY p.id DESC, s.day`, [animalId]);

export const setStepDone = (db: Sql, stepId: number, doneDate: string | null) =>
  db.run('UPDATE protocol_steps SET done_date = ? WHERE id = ?', [doneDate, stepId]);

export const deleteProtocol = (db: Sql, id: number) =>
  db.run('DELETE FROM protocols WHERE id = ?', [id]);

export type AgendaKind = 'heat' | 'pregnancy_check' | 'dry_off' | 'calving' | 'protocol';

export interface AgendaItem {
  kind: AgendaKind;
  date: string;
  animalId: number;
  tag: string;
  step?: string;
  protocol?: ProtocolType;
}

/** Everything expected to happen in breeding, by date. Feeds both the calendar and the alerts. */
export async function breedingAgenda(db: Sql, on: string): Promise<AgendaItem[]> {
  const items: AgendaItem[] = [];
  for (const { id, tag, state } of await herdFemales(db)) {
    const add = (kind: AgendaKind, date: string) => items.push({ kind, date, animalId: id, tag });
    if (state.status === 'open' && state.lastHeat) {
      let next = addDays(state.lastHeat, HEAT_CYCLE_DAYS);
      // Heat can come a few days late; after that, expect the following cycle.
      while (daysBetween(next, on) > 3) {
        next = addDays(next, HEAT_CYCLE_DAYS);
      }
      add('heat', next);
    }
    if (state.status === 'inseminated') {
      const returnHeat = addDays(state.inseminatedOn!, HEAT_CYCLE_DAYS);
      if (daysBetween(returnHeat, on) <= 3) {
        add('heat', returnHeat);
      }
      add('pregnancy_check', addDays(state.inseminatedOn!, PREGNANCY_CHECK_DAYS));
    }
    if (state.status === 'pregnant' && state.expectedCalving) {
      add('calving', state.expectedCalving);
      if (state.lactating) {
        add('dry_off', addDays(state.expectedCalving, -DRY_OFF_BEFORE_CALVING_DAYS));
      }
    }
  }
  const steps = await db.all<ProtocolStep>(
    `${STEP_SELECT} WHERE s.done_date IS NULL AND a.status = 'active'`,
  );
  for (const s of steps) {
    items.push({
      kind: 'protocol',
      date: s.due_date,
      animalId: s.animal_id,
      tag: s.tag,
      step: s.step,
      protocol: s.type,
    });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.tag.localeCompare(b.tag));
}
