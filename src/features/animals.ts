import type { Sql, SqlValue } from '../db/database';
import { ageInMonths } from '../utils/dates';
import { AppError } from '../utils/errors';
import {
  nonNegative,
  optionalDate,
  optionalText,
  requireDate,
  requireText,
} from '../utils/validate';
import { postToLedger } from './ledger';

export const SPECIES = ['cow', 'buffalo', 'goat'] as const;
export type Species = (typeof SPECIES)[number];
export const SEXES = ['female', 'male'] as const;
export type Sex = (typeof SEXES)[number];
export const ANIMAL_STATUSES = ['active', 'sold', 'dead'] as const;
export type AnimalStatus = (typeof ANIMAL_STATUSES)[number];

export interface Animal {
  id: number;
  tag: string;
  name: string | null;
  species: Species;
  sex: Sex;
  breed: string | null;
  birth_date: string | null;
  sire: string | null;
  dam_id: number | null;
  dam_tag: string | null;
  shed_id: number | null;
  shed_name: string | null;
  status: AnimalStatus;
  status_date: string | null;
  sale_price: number | null;
  purchase_date: string | null;
  purchase_price: number | null;
  notes: string | null;
}

export interface AnimalInput {
  tag: string;
  species: Species;
  sex: Sex;
  name?: string | null;
  breed?: string | null;
  birth_date?: string | null;
  sire?: string | null;
  dam_id?: number | null;
  shed_id?: number | null;
  purchase_date?: string | null;
  purchase_price?: number | null;
  notes?: string | null;
}

export interface Shed {
  id: number;
  name: string;
  capacity: number | null;
  notes: string | null;
  animals: number;
}

const SELECT = `SELECT a.*, s.name AS shed_name, d.tag AS dam_tag FROM animals a
  LEFT JOIN sheds s ON s.id = a.shed_id LEFT JOIN animals d ON d.id = a.dam_id`;

export type Category = 'calf' | 'heifer' | 'adult_female' | 'adult_male';

/** Under 12 months is a calf; a female that has not calved yet is a heifer. */
export function categoryOf(
  animal: Pick<Animal, 'sex' | 'birth_date'>,
  hasCalved: boolean,
  on: string,
): Category {
  if (hasCalved) {
    return 'adult_female';
  }
  if (animal.birth_date && ageInMonths(animal.birth_date, on) < 12) {
    return 'calf';
  }
  return animal.sex === 'male' ? 'adult_male' : 'heifer';
}

export const getAnimal = (db: Sql, id: number) => db.get<Animal>(`${SELECT} WHERE a.id = ?`, [id]);

export async function requireActiveAnimal(db: Sql, id: number): Promise<Animal> {
  const animal = await getAnimal(db, id);
  if (!animal) {
    throw new AppError('animalNotFound');
  }
  if (animal.status !== 'active') {
    throw new AppError('animalNotActive', { tag: animal.tag });
  }
  return animal;
}

export interface AnimalFilter {
  search?: string;
  species?: Species | null;
  sex?: Sex | null;
  status?: AnimalStatus | null;
  shedId?: number | null;
}

export function listAnimals(db: Sql, filter: AnimalFilter = {}): Promise<Animal[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  const add = (clause: string, ...values: SqlValue[]) => {
    where.push(clause);
    params.push(...values);
  };
  const search = filter.search?.trim();
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    add("(a.tag LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\')", like, like);
  }
  if (filter.species) {
    add('a.species = ?', filter.species);
  }
  if (filter.sex) {
    add('a.sex = ?', filter.sex);
  }
  if (filter.status) {
    add('a.status = ?', filter.status);
  }
  if (filter.shedId) {
    add('a.shed_id = ?', filter.shedId);
  }
  return db.all<Animal>(
    `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY LENGTH(a.tag), a.tag COLLATE NOCASE`,
    params,
  );
}

export function saveAnimal(db: Sql, input: AnimalInput, on: string, id?: number): Promise<number> {
  return db.transaction(async tx => {
    const tag = requireText(input.tag, 'tag');
    const birth = optionalDate(input.birth_date, 'birth_date');
    if (birth && birth > on) {
      throw new AppError('dateInFuture');
    }
    if (await tx.get('SELECT id FROM animals WHERE tag = ? AND id <> ?', [tag, id ?? 0])) {
      throw new AppError('tagTaken', { tag });
    }
    if (input.dam_id) {
      const dam = await getAnimal(tx, input.dam_id);
      const invalid =
        !dam ||
        dam.id === id ||
        dam.sex !== 'female' ||
        dam.species !== input.species ||
        (birth && dam.birth_date && dam.birth_date >= birth);
      if (invalid) {
        throw new AppError('invalidDam');
      }
    }
    const price = nonNegative(input.purchase_price, 'purchase_price') || null;
    const bought = price
      ? requireDate(input.purchase_date, 'purchase_date')
      : optionalDate(input.purchase_date, 'purchase_date');
    const values: SqlValue[] = [
      tag,
      optionalText(input.name),
      input.species,
      input.sex,
      optionalText(input.breed),
      birth,
      optionalText(input.sire),
      input.dam_id ?? null,
      input.shed_id ?? null,
      bought,
      price,
      optionalText(input.notes),
    ];
    let animalId = id;
    if (animalId) {
      const before = await getAnimal(tx, animalId);
      if (!before) {
        throw new AppError('animalNotFound');
      }
      if (before.sex !== input.sex || before.species !== input.species) {
        const history = await tx.get(
          `SELECT 1 AS x FROM breeding_events WHERE animal_id = ?
           UNION SELECT 1 FROM milk_records WHERE animal_id = ?
           UNION SELECT 1 FROM animals WHERE dam_id = ?`,
          [animalId, animalId, animalId],
        );
        if (history) {
          throw new AppError('animalHasHistory');
        }
      }
      await tx.run(
        `UPDATE animals SET tag=?, name=?, species=?, sex=?, breed=?, birth_date=?, sire=?,
         dam_id=?, shed_id=?, purchase_date=?, purchase_price=?, notes=? WHERE id=?`,
        [...values, animalId],
      );
      if (before.shed_id !== (input.shed_id ?? null)) {
        await logMove(tx, animalId, before.shed_id, input.shed_id ?? null, on);
      }
    } else {
      const result = await tx.run(
        `INSERT INTO animals (tag, name, species, sex, breed, birth_date, sire, dam_id, shed_id,
         purchase_date, purchase_price, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        values,
      );
      animalId = result.insertId;
    }
    await postToLedger(
      tx,
      'animal_purchase',
      animalId,
      price && bought
        ? { date: bought, kind: 'expense', category: 'animal_purchase', amount: price, description: tag }
        : null,
    );
    return animalId;
  });
}

const logMove = (tx: Sql, id: number, from: number | null, to: number | null, date: string) =>
  tx.run(
    'INSERT INTO animal_movements (animal_id, from_shed_id, to_shed_id, date) VALUES (?,?,?,?)',
    [id, from, to, date],
  );

/** Removes the animal and its whole history. Sold or dead animals should be marked instead. */
export const deleteAnimal = (db: Sql, id: number) =>
  db.run('DELETE FROM animals WHERE id = ?', [id]);

export function sellAnimal(db: Sql, id: number, date: string, price: number, on: string) {
  return db.transaction(async tx => {
    const animal = await requireActiveAnimal(tx, id);
    checkExitDate(date, on);
    const amount = nonNegative(price, 'price');
    await tx.run("UPDATE animals SET status='sold', status_date=?, sale_price=? WHERE id=?", [
      date,
      amount,
      id,
    ]);
    await postToLedger(tx, 'animal_sale', id, {
      date,
      kind: 'income',
      category: 'animal_sale',
      amount,
      description: animal.tag,
    });
  });
}

export function markDead(db: Sql, id: number, date: string, on: string) {
  return db.transaction(async tx => {
    await requireActiveAnimal(tx, id);
    checkExitDate(date, on);
    await tx.run("UPDATE animals SET status='dead', status_date=? WHERE id=?", [date, id]);
  });
}

function checkExitDate(date: string, on: string) {
  if (requireDate(date) > on) {
    throw new AppError('dateInFuture');
  }
}

/** Undoes a sale or death entered by mistake, including its income. */
export function reactivateAnimal(db: Sql, id: number) {
  return db.transaction(async tx => {
    await tx.run(
      "UPDATE animals SET status='active', status_date=NULL, sale_price=NULL WHERE id=?",
      [id],
    );
    await postToLedger(tx, 'animal_sale', id, null);
  });
}

export const listSheds = (db: Sql) =>
  db.all<Shed>(
    `SELECT s.*, (SELECT COUNT(*) FROM animals a WHERE a.shed_id = s.id AND a.status = 'active')
     AS animals FROM sheds s ORDER BY s.name COLLATE NOCASE`,
  );

export function saveShed(
  db: Sql,
  input: { name: string; capacity?: number | null; notes?: string | null },
  id?: number,
): Promise<number> {
  return db.transaction(async tx => {
    const name = requireText(input.name, 'name');
    const capacity = nonNegative(input.capacity, 'capacity') || null;
    if (await tx.get('SELECT id FROM sheds WHERE name = ? AND id <> ?', [name, id ?? 0])) {
      throw new AppError('nameTaken', { name });
    }
    const values = [name, capacity, optionalText(input.notes)];
    if (id) {
      await tx.run('UPDATE sheds SET name=?, capacity=?, notes=? WHERE id=?', [...values, id]);
      return id;
    }
    return (await tx.run('INSERT INTO sheds (name, capacity, notes) VALUES (?,?,?)', values))
      .insertId;
  });
}

/** Animals in a deleted shed stay in the herd without a shed. */
export const deleteShed = (db: Sql, id: number) => db.run('DELETE FROM sheds WHERE id = ?', [id]);

/** Moves animals together. All move or none do. Returns how many changed shed. */
export function transferAnimals(db: Sql, ids: number[], toShedId: number, date: string) {
  return db.transaction(async tx => {
    requireDate(date);
    const shed = (await listSheds(tx)).find(s => s.id === toShedId);
    if (!shed) {
      throw new AppError('required', { field: 'shed' });
    }
    let moved = 0;
    for (const id of new Set(ids)) {
      const animal = await requireActiveAnimal(tx, id);
      if (animal.shed_id !== toShedId) {
        await tx.run('UPDATE animals SET shed_id = ? WHERE id = ?', [toShedId, id]);
        await logMove(tx, id, animal.shed_id, toShedId, date);
        moved++;
      }
    }
    if (shed.capacity && shed.animals + moved > shed.capacity) {
      throw new AppError('shedFull', { name: shed.name, capacity: shed.capacity });
    }
    return moved;
  });
}

export interface Movement {
  id: number;
  date: string;
  from_name: string | null;
  to_name: string | null;
}

export const listMovements = (db: Sql, animalId: number) =>
  db.all<Movement>(
    `SELECT m.id, m.date, f.name AS from_name, t.name AS to_name FROM animal_movements m
     LEFT JOIN sheds f ON f.id = m.from_shed_id LEFT JOIN sheds t ON t.id = m.to_shed_id
     WHERE m.animal_id = ? ORDER BY m.date DESC, m.id DESC`,
    [animalId],
  );
