import type { Sql } from '../db/database';
import { AppError } from '../utils/errors';
import { listSheds, saveAnimal, saveShed, SEXES, SPECIES } from './animals';

export const CSV_COLUMNS = ['tag', 'name', 'species', 'sex', 'breed', 'birth_date', 'shed'] as const;
export const CSV_TEMPLATE = `${CSV_COLUMNS.join(',')}\nC-101,Rani,cow,female,Sahiwal,2022-03-15,Shed A\n`;

/** RFC 4180: quoted fields may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      rows.push([...row, field]);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field || row.length) {
    rows.push([...row, field]);
  }
  return rows.map(r => r.map(v => v.trim())).filter(r => r.some(Boolean));
}

export interface ImportResult {
  imported: number;
  errors: { row: number; error: AppError }[];
}

/** Adds every readable row and reports the rest. Row 1 is the header; unknown sheds are created. */
export async function importAnimals(db: Sql, csv: string, on: string): Promise<ImportResult> {
  const [header, ...rows] = parseCsv(csv);
  const names = (header ?? []).map(h => h.toLowerCase());
  for (const column of ['tag', 'species', 'sex']) {
    if (!names.includes(column)) {
      throw new AppError('csvMissingColumn', { column });
    }
  }
  return db.transaction(async tx => {
    const sheds = new Map((await listSheds(tx)).map(s => [s.name.toLowerCase(), s.id]));
    const result: ImportResult = { imported: 0, errors: [] };
    for (const [index, cells] of rows.entries()) {
      const cell = (name: string) => cells[names.indexOf(name)] ?? '';
      try {
        const species = SPECIES.find(s => s === cell('species').toLowerCase());
        const sex = SEXES.find(s => s === cell('sex').toLowerCase());
        if (!species || !sex) {
          throw new AppError('csvBadValue', { column: species ? 'sex' : 'species' });
        }
        const input = {
          tag: cell('tag'),
          species,
          sex,
          name: cell('name'),
          breed: cell('breed'),
          birth_date: cell('birth_date'),
        };
        const id = await saveAnimal(tx, input, on);
        const shed = cell('shed');
        if (shed) {
          let shedId = sheds.get(shed.toLowerCase());
          if (!shedId) {
            shedId = await saveShed(tx, { name: shed });
            sheds.set(shed.toLowerCase(), shedId);
          }
          await tx.run('UPDATE animals SET shed_id = ? WHERE id = ?', [shedId, id]);
        }
        result.imported++;
      } catch (error) {
        if (!(error instanceof AppError)) {
          throw error;
        }
        result.errors.push({ row: index + 2, error });
      }
    }
    return result;
  });
}
